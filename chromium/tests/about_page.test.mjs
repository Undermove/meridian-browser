// chrome://settings/help: Meridian's own version and its own updater. The stock About page talks
// to Chromium's updater service, which no Meridian build ships (the page said "An error occurred
// while checking for updates: 0") and prints the Chromium base version ("159.0.8154.34 Developer
// Build"). Here the page shows Meridian's release number (kVersion, the same one the sidebar
// reports as the current version) and the status comes from Meridian's updater, whose "Restart to
// update" is the page's Relaunch button: it quits and swaps the app in, as the sidebar's does
// (update.test.mjs covers that one; a stand-in app in a temp folder is swapped, never this build).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ZIP = 'Meridian-9.9.9-mac-arm64.zip';
// The stand-in release key; Meridian gets its public half (raw, base64).
const KEY = crypto.generateKeyPairSync('ed25519');
const PUB = KEY.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');

// The About page element, wherever settings keeps it (settings-ui > ... >
// settings-about-page, through shadow roots).
const EL = `(() => { const walk = (root) => { for (const el of root.querySelectorAll('*')) { if (el.localName === 'settings-about-page') return el; if (el.shadowRoot) { const f = walk(el.shadowRoot); if (f) return f; } } return null; }; return walk(document); })()`;
// The page's own view of things: the update event its handler sent it, the
// version line and the Relaunch button.
const ABOUT = `(() => { const el = ${EL}; if (!el) return null; const e = el.currentUpdateStatusEvent_; return { version: el.shadowRoot.querySelector('div.secondary')?.textContent.trim(), status: e ? e.status : null, updateVersion: e ? (e.version || '') : null, message: e ? (e.message || '') : null, relaunch: !el.shadowRoot.querySelector('#relaunch')?.hidden }; })()`;

// The About page in a tab, and its state.
async function openAbout(b) {
  await b.eval(`app.$.tabstrip.openUrl('chrome://settings/help')`);
  const page = await b.page('chrome://settings');
  return { page, state: () => page.eval(ABOUT) };
}

// A CDP click at the element's centre, as a person's (harness.mjs's click,
// for a page tab instead of the browser's own UI).
async function click(page, elExpr) {
  const r = await page.eval(`(() => { const el = ${elExpr}; if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`);
  assert.ok(r, 'the element is on screen');
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.cdp.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

// A stand-in GitHub serving an older release: "up to date", nothing to
// download, no network beyond the loopback.
async function oldRelease() {
  const s = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ tag_name: 'v0.0.1' }));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { s, feed: `http://127.0.0.1:${s.address().port}/feed` };
}

// The swap moves the old app away, then the new one in: between the two there is no file to read.
const versionOf = (app) => { try { return fs.readFileSync(path.join(app, 'Contents', 'version'), 'utf8'); } catch { return ''; } };
// A Meridian.app with the real bundle id, the version package.sh writes into it, and a marker
// saying which one it is.
function fakeApp(dir, version, appVersion = '0.5.0') {
  const app = path.join(dir, 'Meridian.app');
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.meridian.browser</string></dict></plist>`);
  fs.writeFileSync(path.join(app, 'Contents', 'version'), version);
  fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'meridian-version'), `${appVersion}\n`);
  return app;
}

// A stand-in GitHub with a newer release: the zip, its SHA256SUMS signed with
// the release key (as update.test.mjs's, so the two pages agree).
async function release({ tag = 'v9.9.9' } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-update-')));
  fakeApp(path.join(dir, 'build'), 'new', tag.replace(/^v/, ''));
  const zip = path.join(dir, ZIP);
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', path.join(dir, 'build', 'Meridian.app'), zip]);
  const sum = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  const sums = `${'1'.repeat(64)}  ${ZIP.replace('.zip', '.dmg')}\n${sum}  ${ZIP}\n`;
  const sig = crypto.sign(null, Buffer.from(sums), KEY.privateKey).toString('base64') + '\n';
  const s = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${s.address().port}`;
    if (req.url === '/feed') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ tag_name: tag, html_url: `${base}/page`, assets: [
        { name: ZIP, browser_download_url: `${base}/zip` },
        { name: 'SHA256SUMS.txt', browser_download_url: `${base}/sums` },
        { name: 'SHA256SUMS.txt.sig', browser_download_url: `${base}/sig` },
      ] }));
    } else if (req.url === '/zip') {
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': fs.statSync(zip).size });
      res.end(fs.readFileSync(zip));
    } else if (req.url === '/sums') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(sums);
    } else if (req.url === '/sig') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(sig);
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>Release</title>');
    }
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { dir, s, feed: `http://127.0.0.1:${s.address().port}/feed` };
}

// On Windows the page keeps Chromium's updater block («disabled»); update_win.test.mjs covers
// Meridian's updater there.
test('About page: Meridian’s version and its updater’s word, not Chromium’s', { skip: process.platform === 'win32' && 'the Windows page keeps Chromium’s updater block' }, async () => {
  const rel = await oldRelease();
  const b = await launch(['about:blank'], { args: [`--meridian-update-feed=${rel.feed}`] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    const { page, state } = await openAbout(b);
    // The version the sidebar reports for this build (kVersion).
    const current = await b.eval(`app.$.tabstrip.handler_.getUpdateState().then((r) => r.state.current)`);
    let st;
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(150)) {
      st = await state();
      if (st && st.status === 'updated') break;
    }
    // Up to date — the old page stopped at "An error occurred while checking
    // for updates: 0 (error code 0)".
    assert.ok(st && st.status === 'updated', `up to date, got ${JSON.stringify(st)}`);
    assert.equal(st.message, '');
    // The version line is Meridian's release number, not the Chromium build
    // it sits on ("Версия: 159.0.8154.34 (Сборка для разработчиков) (arm64)").
    // (The "Версия: " prefix is localized; the number is not.)
    assert.ok(!/\d+\.\d+\.\d+\.\d+/.test(st.version), `no Chromium base version in "${st.version}"`);
    assert.ok(st.version.includes(current), `"${st.version}" shows ${current}`);
    // Nothing to relaunch into.
    assert.equal(st.relaunch, false);
    page.close();
  } finally {
    await b.close(); rel.s.closeAllConnections(); rel.s.close();
  }
});

test('About page: a ready update offers Relaunch, which installs it', { skip: process.platform !== 'darwin' && 'macOS only (update_win.test.mjs is the Windows one)' }, async () => {
  const rel = await release();
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-apps-')));
  const installed = fakeApp(home, 'old');
  const b = await launch(['about:blank'], { args: [`--meridian-update-feed=${rel.feed}`, `--meridian-test-update-key=${PUB}`, `--meridian-test-update-target=${installed}`] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    // The background check stages the update (the sidebar covers this in
    // update.test.mjs); the About page must agree with it.
    const update = () => b.eval(`app.$.tabstrip.handler_.getUpdateState().then((r) => r.state)`);
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(150)) {
      if ((await update()).status === 5) break;
    }
    const { page, state } = await openAbout(b);
    let st;
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(150)) {
      st = await state();
      if (st && st.status === 'nearly_updated') break;
    }
    assert.ok(st && st.status === 'nearly_updated', `the update is ready, got ${JSON.stringify(st)}`);
    assert.equal(st.updateVersion, '9.9.9');
    assert.equal(st.relaunch, true);
    // Relaunch: Meridian quits (as ⌘Q does, so the session is saved) and the
    // swap script replaces the stand-in app with the staged one.
    await click(page, `${EL}.shadowRoot.querySelector('#relaunch')`);
    for (let i = 0; i < 100 && b.proc.exitCode === null && b.proc.signalCode === null; i++) await sleep(150);
    assert.ok(b.proc.exitCode !== null || b.proc.signalCode !== null, 'Meridian quit');
    for (let i = 0; i < 50 && versionOf(installed) !== 'new'; i++) await sleep(100);
    assert.equal(fs.readFileSync(path.join(installed, 'Contents', 'version'), 'utf8'), 'new');
    // The old copy goes a moment after the new one is in place.
    for (let i = 0; i < 50 && fs.existsSync(installed + '.previous'); i++) await sleep(100);
    assert.equal(fs.existsSync(installed + '.previous'), false);
    // Its last word comes just after that.
    const said = () => fs.readFileSync(path.join(b.profile, 'Meridian Update', 'swap.log'), 'utf8');
    for (let i = 0; i < 50 && !/updated/.test(said()); i++) await sleep(100);
    assert.match(said(), /updated/);
  } finally {
    await b.close(); rel.s.closeAllConnections(); rel.s.close();
    for (const d of [rel.dir, home]) fs.rmSync(d, { recursive: true, force: true });
  }
});
