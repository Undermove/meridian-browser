// Crash reports with the person's say-so (crash_reports.h). The browser crashes for real
// (--crash-test), Crashpad writes the dump into the test profile, and the next start asks once:
// «Meridian неожиданно закрылся. Отправить отчёт разработчикам?». «Отправить» uploads that one
// dump, scrubbed, to Sentry's minidump endpoint, here a fake Sentry on this computer
// (--meridian-test-sentry-dsn); «Не отправлять» sends nothing. A build without a DSN (test
// profiles never use the build's) never asks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, APP, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CA = 'app.$.crashAsk';
const shown = `${CA}.open`;
const title = `${CA}.shadowRoot.querySelector('#title').textContent.trim()`;
const KEPT = new Set(['prod', 'ver', 'plat', 'channel', 'ptype', 'osarch']);

// A fake Sentry: what reached its minidump endpoint.
async function fakeSentry() {
  const uploads = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = Buffer.concat(chunks);
      if (req.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body);
      uploads.push({ method: req.method, url: req.url, type: req.headers['content-type'] || '', cookie: req.headers.cookie, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"id":"0123456789abcdef0123456789abcdef"}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { uploads, port: server.address().port, close: () => new Promise((r) => server.close(r)) };
}

// multipart/form-data: { fields: {name: value}, files: {name: Buffer} }.
function parseMultipart(body, type) {
  const boundary = /boundary=([^;]+)/.exec(type)?.[1];
  assert.ok(boundary, `a multipart upload (${type})`);
  const fields = {}, files = {};
  const sep = Buffer.from(`--${boundary}`);
  let at = body.indexOf(sep);
  while (at >= 0) {
    const start = at + sep.length;
    if (body.subarray(start, start + 2).toString() === '--') break;
    const next = body.indexOf(sep, start);
    const part = body.subarray(start + 2, next - 2);  // after \r\n, before \r\n
    const headEnd = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, headEnd).toString();
    const data = part.subarray(headEnd + 4);
    const name = /name="([^"]+)"/.exec(head)[1];
    if (/filename=/.test(head)) files[name] = data; else fields[name] = data.toString();
    at = next;
  }
  return { fields, files };
}

// The minidump's Crashpad annotations (process simple ones and every module's), name → values.
function annotations(dump) {
  const u32 = (o) => dump.readUInt32LE(o);
  const str = (rva) => dump.subarray(rva + 4, rva + 4 + u32(rva)).toString();
  assert.equal(u32(0), 0x504d444d, 'a minidump');
  const out = [];
  const dict = (rva) => { for (let i = 0, n = u32(rva); i < n; i++) out.push([str(u32(rva + 4 + i * 8)), str(u32(rva + 8 + i * 8))]); };
  for (let i = 0, n = u32(8), dir = u32(12); i < n; i++) {
    const e = dir + i * 12;
    if (u32(e) !== 0x43500001) continue;
    const info = u32(e + 8);
    if (u32(info + 36)) dict(u32(info + 40));
    if (!u32(info + 44)) continue;
    const list = u32(info + 48);
    for (let m = 0, mn = u32(list); m < mn; m++) {
      const mod = u32(list + 4 + m * 12 + 8);
      if (u32(mod + 4)) { const l = u32(mod + 8); for (let k = 0, kn = u32(l); k < kn; k++) out.push(['(list)', str(u32(l + 4 + k * 4))]); }
      if (u32(mod + 12)) dict(u32(mod + 16));
      if (u32(mod + 20)) { const a = u32(mod + 24); for (let k = 0, kn = u32(a); k < kn; k++) out.push([str(u32(a + 4 + k * 12)), str(u32(a + 12 + k * 12))]); }
    }
  }
  return out;
}

const dumps = (profile) => ['pending', 'completed', 'reports'].flatMap((d) => {
  const dir = path.join(profile, 'Crashpad', d);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.dmp')).map((f) => path.join(dir, f)) : [];
});

// The browser crashes on purpose at start (--crash-test): a real crash, its dump in the profile.
// No window, no watcher reopening it, nothing for macOS's own crash reporter.
async function crashBrowser(profile) {
  const before = dumps(profile).length;
  const proc = spawn(APP, [
    `--user-data-dir=${profile}`, '--crash-test', '--no-first-run', '--no-default-browser-check',
    '--use-mock-keychain', '--meridian-keep-keyboard-layout', '--meridian-no-crash-relaunch',
    ...(process.platform === 'darwin' ? ['--meridian-test-background'] : []),
  ], { stdio: 'ignore' });
  const exit = await Promise.race([
    new Promise((r) => proc.once('exit', (code, signal) => r({ code, signal }))),
    sleep(60000).then(() => { proc.kill('SIGKILL'); return null; }),
  ]);
  assert.ok(exit, 'the browser crashed (it was still running after a minute)');
  assert.notEqual(exit.code, 0, `the browser ended by a crash (${JSON.stringify(exit)})`);
  for (const end = Date.now() + 20000; Date.now() < end && dumps(profile).length <= before; await sleep(200));
  assert.equal(dumps(profile).length, before + 1, 'Crashpad wrote the crash into the test profile');
}

async function settled(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 20000);
}

// Its crash handler can hold the profile a moment after the browser has gone (on Windows the
// folder can't be removed yet): wait for it, and never let the cleanup hide what went wrong.
function removeProfile(profile) {
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch {}
}

// A first start, a crash, the next start with its question open.
async function crashAndAsk({ lang, dsn }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const args = [`--lang=${lang}`, ...(dsn ? [`--meridian-test-sentry-dsn=${dsn}`] : [])];
  try {
    // The first start: nothing to ask about.
    let b = await launch(['about:blank'], { profile, args });
    await settled(b);
    await sleep(3000);
    assert.equal(await b.eval(shown), false, 'no crash yet, no question');
    await b.quit();

    await crashBrowser(profile);

    // The next start asks.
    b = await launch(['about:blank'], { profile, args });
    try {
      await settled(b);
      await b.waitFor(shown, 15000);
      return { b, profile };
    } catch (e) { await b.close(); throw e; }
  } catch (e) { removeProfile(profile); throw e; }
}

test('«Отправить» uploads that crash\'s dump, scrubbed, with the versions and the system; asked once', async () => {
  const sentry = await fakeSentry();
  const dsn = `http://testkey@127.0.0.1:${sentry.port}/42`;
  const { b, profile } = await crashAndAsk({ lang: 'ru-RU', dsn });
  try {
    // The browser in Russian (macOS takes the language from the system, not --lang: the page's
    // language is set as a Russian Meridian's is).
    await b.eval(`(() => { document.documentElement.lang = 'ru'; ${CA}.requestUpdate(); return true; })()`);
    await b.waitFor(`${title} === 'Meridian неожиданно закрылся. Отправить отчёт разработчикам?'`, 5000, title);
    assert.deepEqual(await b.eval(`[...${CA}.shadowRoot.querySelectorAll('footer button')].map((x) => x.textContent.trim())`), ['Не отправлять', 'Отправить']);
    const details = await b.eval(`${CA}.shadowRoot.querySelector('#details').textContent`);
    assert.match(details, /снимок части памяти/, 'the small print says what a dump may hold');
    assert.equal(sentry.uploads.length, 0, 'nothing sent before the answer');

    await b.click(`${CA}.shadowRoot.querySelector('#send')`);
    await b.waitFor(`!${shown}`);
    for (const end = Date.now() + 20000; Date.now() < end && !sentry.uploads.length; await sleep(200));
    assert.equal(sentry.uploads.length, 1, 'one report reached Sentry');
    const up = sentry.uploads[0];
    assert.equal(up.method, 'POST');
    assert.equal(up.url, '/api/42/minidump/?sentry_key=testkey');
    assert.equal(up.cookie, undefined, 'no cookies');
    const { fields, files } = parseMultipart(up.body, up.type);
    assert.deepEqual(Object.keys(files), ['upload_file_minidump']);
    assert.match(fields['sentry[release]'], /^meridian@\d+\.\d+\.\d+$/);
    assert.equal(fields['sentry[tags][chromium]'], fs.readFileSync(new URL('../CHROMIUM_VERSION', import.meta.url), 'utf8').trim());
    assert.match(fields['sentry[tags][os]'], /\S+ \d/);
    assert.deepEqual(Object.keys(fields).sort(), ['sentry[release]', 'sentry[tags][chromium]', 'sentry[tags][os]']);

    // The dump: the browser's, its annotations blanked but the kept ones; no profile path, no URL.
    const dump = files.upload_file_minidump;
    const notes = annotations(dump);
    assert.ok(notes.some(([k, v]) => k === 'ptype' && v === 'browser'), JSON.stringify(notes));
    const leaked = notes.filter(([k, v]) => v && !KEPT.has(k));
    assert.deepEqual(leaked, [], 'only the kept annotations have values');
    for (const [, v] of notes) {
      assert.ok(!v.includes(profile) && !/https?:\/\//.test(v), `no profile path or URL: ${v}`);
    }

    // Asked once: the next start doesn't ask again, and nothing more is sent.
    await b.quit();
    const again = await launch(['about:blank'], { profile, args: ['--lang=ru-RU', `--meridian-test-sentry-dsn=${dsn}`] });
    try {
      await settled(again);
      await sleep(4000);
      assert.equal(await again.eval(shown), false, 'not asked twice about one crash');
      assert.equal(sentry.uploads.length, 1);
    } finally { await again.close(); }
  } finally { await b.close(); await sentry.close(); removeProfile(profile); }
});

test('«Не отправлять» sends nothing, and isn\'t asked again', async () => {
  const sentry = await fakeSentry();
  const dsn = `http://testkey@127.0.0.1:${sentry.port}/42`;
  const { b, profile } = await crashAndAsk({ lang: 'en-US', dsn });
  try {
    assert.equal(await b.eval(title), 'Meridian closed unexpectedly. Send a report to the developers?');
    await b.click(`${CA}.shadowRoot.querySelector('#dontSend')`);
    await b.waitFor(`!${shown}`);
    await sleep(5000);
    assert.equal(sentry.uploads.length, 0, 'nothing reached Sentry');
    await b.quit();
    const again = await launch(['about:blank'], { profile, args: ['--lang=en-US', `--meridian-test-sentry-dsn=${dsn}`] });
    try {
      await settled(again);
      await sleep(4000);
      assert.equal(await again.eval(shown), false, 'not asked again');
      assert.equal(sentry.uploads.length, 0);
    } finally { await again.close(); }
  } finally { await b.close(); await sentry.close(); removeProfile(profile); }
});

test('without a DSN Meridian never asks', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  try {
    let b = await launch(['about:blank'], { profile, args: ['--lang=en-US'] });
    await settled(b);
    await b.quit();
    await crashBrowser(profile);
    b = await launch(['about:blank'], { profile, args: ['--lang=en-US'] });
    try {
      await settled(b);
      await sleep(5000);
      assert.equal(await b.eval(shown), false, 'no question without a Sentry project');
    } finally { await b.close(); }
  } finally { removeProfile(profile); }
});
