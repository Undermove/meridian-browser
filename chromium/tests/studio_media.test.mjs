// Pictures, videos and pull requests in an answer in Studio's chat: a frame with arrows, the viewer, a card; nothing from the internet. A stand-in Claude Code
// answers: nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, SB } from './harness.mjs';
import { realGit, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE_CLAUDE = String.raw`const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const args = process.argv.slice(2), cwd = process.cwd();
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
if (args.includes('--version')) { console.log('2.1.358 (Claude Code)'); process.exit(0); }
if (args.includes('--help')) { console.log('--no-session-persistence --include-partial-messages'); process.exit(0); }
{
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const sid = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : path.basename(cwd) + '-' + process.pid;
fs.appendFileSync(path.join(cwd, '.models'), JSON.stringify(args.includes('--model') ? args[args.indexOf('--model') + 1] : '') + '\n');
const tdir = path.join(cwd, '.transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, sid + '.jsonl'); if (!fs.existsSync(tpath)) fs.writeFileSync(tpath, '');
const ev = (event, f) => JSON.stringify({ hook_event_name: event, session_id: sid, transcript_path: tpath, cwd, ...f });
function hook(event, f = {}) {
  for (const e of settings.hooks[event] || []) {
    const m = e.matcher || '*';
    if (m !== '*' && !m.split('|').includes(f.tool_name || '')) continue;
    for (const h of e.hooks) if (!h.command.includes('secret-guard --permission')) try { execSync(h.command, { input: ev(event, f), encoding: 'utf8' }); } catch {}
  }
}
let n = 0;
const line = (kind, content) => fs.appendFileSync(tpath, JSON.stringify({ type: kind, uuid: 'l' + ++n, sessionId: sid, timestamp: new Date().toISOString(), message: { role: kind, content } }) + '\n');
function turn(prompt) {
  fs.appendFileSync(path.join(cwd, '.prompts'), JSON.stringify(prompt) + '\n');
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  line('assistant', [{ type: 'text', text: fs.readFileSync(path.join(cwd, '.answer'), 'utf8') + '\n\nDid: ' + prompt }]);
  hook('Stop');
}
if (process.stdin.isTTY) process.stdin.setRawMode(true);
hook('SessionStart', { model: 'claude-opus-5-5', source: 'startup' });
process.stdout.write('READY\n');
let buf = '';
process.stdin.on('data', (d) => {
  buf += d.toString('utf8');
  if (!/[\r\n]$/.test(buf) || !buf.includes('\x1b[201~')) return;
  const text = buf.replace(/\x1b\[20[01]~/g, '').trim();
  buf = '';
  if (text) turn(text);
});
}
`;

// A PNG of one colour.
function png(w, h, rgb) {
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(zlib.crc32(b), b.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from(rgb))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

async function click(wb, sel) {
  const p = await wb.waitFor(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
}
async function key(wb, k, code, vk, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers });
}
const type = (wb, text) => wb.cdp.send('Input.insertText', { text });
async function say(wb, text) { await click(wb, '#st-input'); await type(wb, text); await click(wb, '#st-send'); }
const has = (sel, words) => `(document.querySelector(${JSON.stringify(sel)})?.innerText || '').includes(${JSON.stringify(words)})`;

test('Studio: pictures in an answer', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-read-')));
  const repo = path.join(home, 'shop'); fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'cart.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.*\n');
  fs.mkdirSync(path.join(repo, 'shots'));
  fs.writeFileSync(path.join(repo, 'shots/before.png'), png(1800, 900, [180, 80, 60]));
  fs.writeFileSync(path.join(repo, 'shots/after.png'), png(400, 800, [60, 90, 180]));
  fs.writeFileSync(path.join(home, 'secret.png'), png(10, 10, [1, 2, 3]));
  let asked = 0;
  const net = http.createServer((_, r) => { asked++; r.end(); });
  await new Promise((r) => net.listen(0, '127.0.0.1', r));
  const far = `http://127.0.0.1:${net.address().port}/chart.png`;
  fs.writeFileSync(path.join(repo, '.answer'), ['Look:', '', '![Before](shots/before.png)', '![After](shots/after.png)', '', `Net: ![chart](${far})`, '', '![Secret](../secret.png)', '', '![Lost](shots/lost.png)', '', 'And moving:', '', '![Demo](shots/demo.webm)', '', 'And this:', '', '![Not one](shots/fake.mp4)', '', ...Array.from({ length: 30 }, (_, i) => `Line ${i}\n`)].join('\n'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, stdio: 'ignore' });
  git('init', '-q'); git('remote', 'add', 'origin', 'git@github.com:acme/shop.git'); git('add', '-A', '-f'); git('commit', '-qm', 'start');
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE.replaceAll('process.env.HOME', JSON.stringify(home)));
  realGit(bin);
  const ghLog = path.join(home, 'gh.log');
  standIn(bin, 'gh', `require('fs').appendFileSync(${JSON.stringify(ghLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');
console.log(JSON.stringify({ title: 'Faster cart', url: 'https://github.com/acme/shop/pull/7', state: 'OPEN', isDraft: false, additions: 120, deletions: 8, changedFiles: 4,
  statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS', conclusion: '' }] }));`);
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, `--meridian-test-project=${repo}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, '--lang=en-US'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench');
    const size = (width, height) => wb.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await size(1360, 860);
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    await click(wb, '#open-folder');
    await wb.waitFor(`S.project?.root === ${JSON.stringify(repo)}`, 15000);
    await click(wb, '#st-switch-dock [data-view="studio"]');
    await wb.waitFor(has('.st-hello h2', 'shop'), 15000);
    // A real video, recorded here: 1.2 s, red first. In VP8 (plain WebM may be AV1); again if it came
    // back empty: on Windows the first recording of a run can end before its encoder has started.
    const record = () => b.eval(`(async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const x = c.getContext('2d'), r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' }), all = [];
      r.ondataavailable = (e) => all.push(e.data); let n = 0; const t = setInterval(() => { x.fillStyle = 'rgb(220,40,40)'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#fff'; x.fillRect(n++ * 8, 150, 60, 60); }, 33);
      r.start(); await new Promise((k) => setTimeout(k, 1200)); clearInterval(t); await new Promise((k) => { r.onstop = k; r.stop(); });
      const u = new Uint8Array(await new Blob(all).arrayBuffer()); let s = ''; for (const v of u) s += String.fromCharCode(v); return btoa(s); })()`);
    let movie = '';
    for (let i = 0; i < 3 && Buffer.from(movie, 'base64').length < 1000; i++) movie = await record();
    fs.writeFileSync(path.join(repo, 'shots/demo.webm'), Buffer.from(movie, 'base64'));
    fs.writeFileSync(path.join(repo, 'shots/fake.mp4'), 'not a video at all');
    await say(wb, 'First job');
    await wb.waitFor(has('#st-feed', 'Did: First job'), 25000);
    // Read when they come near the screen, into a frame that already has its height.
    const frame = `document.querySelector('#st-feed .st-pics .st-pic-f')`;
    const shown = `document.querySelector('#st-feed .st-pics img')?.naturalWidth || 0`;
    const tall = await wb.eval(`${frame}.offsetHeight`);
    assert.ok(tall > 200, `the frame is ${tall} high`);
    await wb.eval(`document.querySelector('#st-feed .st-pics').scrollIntoView({ block: 'center' })`);
    const top = await wb.eval(`document.querySelector('#st-feed').scrollTop`);
    await wb.waitFor(`(${shown}) === 1520`, 8000);
    await wb.waitFor(has('#st-feed .st-pic-none', 'lost.png'), 8000);
    assert.equal(await wb.eval(`${frame}.offsetHeight`), tall);
    assert.ok(Math.abs(await wb.eval(`document.querySelector('#st-feed').scrollTop`) - top) <= 1, 'the feed stays where it was read');
    // The next one by its arrow, back by the keyboard; the focus stays on the arrow.
    const label = `document.querySelector('#st-feed .st-pics figcaption').innerText.replace(/\\s+/g, ' ')`;
    assert.match(await wb.eval(label), /^Before 1/);
    await click(wb, '#st-feed [data-picgo="1"]');
    await wb.waitFor(`/^After 2/.test(${label}) && (${shown}) === 400`, 8000);
    await wb.waitFor(`document.activeElement.dataset.picgo === '1'`, 5000);
    assert.equal(await wb.eval(`${frame}.offsetHeight`), tall);
    await key(wb, 'ArrowLeft', 'ArrowLeft', 37);
    await wb.waitFor(`/^Before 1/.test(${label})`, 5000);
    // Large, in the viewer: the file itself; Esc closes it.
    await click(wb, '#st-feed .st-pic');
    await wb.waitFor(`document.querySelector('.st-viewer img')?.naturalWidth === 1800`, 8000);
    // It covers everything, the Studio / Workbench switch as well.
    const over = `(() => { const r = document.querySelector('#st-switch-dock').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 4, r.y + r.height / 2)?.closest('.st-viewer, #st-jump, #st-commands, #st-switch-dock')?.id; })()`;
    assert.equal(await wb.eval(over), '');
    if (process.env.MERIDIAN_SHOTS) { const r = await wb.cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${process.env.MERIDIAN_SHOTS}/viewer.png`, Buffer.from(r.data, 'base64')); }
    await key(wb, 'Escape', 'Escape', 27);
    await wb.waitFor(`!document.querySelector('.st-viewer')`, 5000);
    assert.equal(await wb.eval(over), 'st-switch-dock');
    // One from the internet is a link; one outside the project isn't shown.
    assert.equal(await wb.eval(`[...document.querySelectorAll('#st-feed a.st-a')].map((a) => a.textContent).join()`), 'chart');
    assert.equal(asked, 0);
    // A video: its first frame and ▶ here, nothing plays; a click plays it in the viewer.
    const demo = `document.querySelector('#st-feed .st-pics[data-pics$="demo.webm"]')`;
    await wb.eval(`${demo}.scrollIntoView({ block: 'center' })`);
    await wb.waitFor(`${demo}?.querySelector('img')?.naturalWidth === 640`, 10000);
    assert.equal(await wb.eval(`!!${demo}.querySelector('.st-pic-play') && !document.querySelector('#studio video')`), true);
    await wb.waitFor(has('#st-feed', 'The video didn’t open: fake.mp4'), 8000);
    if (process.env.MERIDIAN_SHOTS) {
      fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'video.png'), Buffer.from((await wb.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    await click(wb, '#st-feed .st-pics[data-pics$="demo.webm"] .st-pic');
    await wb.waitFor(`(() => { const v = document.querySelector('.st-viewer video'); return v && !v.error && v.videoWidth === 640 && v.currentTime > 0.2 && v.src.startsWith('chrome://workbench/media/') && !v.src.includes('demo'); })()`, 10000);
    await key(wb, 'Escape', 'Escape', 27);
    await wb.waitFor(`!document.querySelector('.st-viewer')`, 5000);
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-pics').length === 2`, 5000);
    // A pull request of this project: a card with its facts from gh; one of another project stays a link, and
    // gh isn't asked about it.
    fs.writeFileSync(path.join(repo, '.answer'), 'Done: [the PR](https://github.com/acme/shop/pull/7), like https://github.com/other/thing/pull/9.');
    await say(wb, 'Second job');
    await wb.waitFor(has('#st-feed', 'Did: Second job'), 25000);
    await wb.waitFor(has('#st-feed .st-pr', 'Faster cart'), 10000);
    const card = await wb.eval(`document.querySelector('#st-feed .st-pr').innerText.replace(/\\s+/g, ' ')`);
    for (const x of ['Open', '#7', '4 files', '+120', '−8', '1 check running']) assert.ok(card.includes(x), `${x} in: ${card}`);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed .st-pr').length`), 1);
    assert.deepEqual([...new Set(fs.readFileSync(ghLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)[2]))], ['https://github.com/acme/shop/pull/7']);
    if (process.env.MERIDIAN_SHOTS) for (const mode of ['light', 'dark']) {
      await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
      await sleep(400);
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `pr-${mode}.png`), Buffer.from((await wb.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    // A click opens it in the browser.
    await wb.eval(`(() => { window.prSent = []; const to = wb.toHost; wb.toHost = (m) => (m.type === 'link' ? window.prSent.push(m.url) : to(m)); })()`);
    await click(wb, '#st-feed .st-pr');
    assert.deepEqual(await wb.eval('window.prSent'), ['https://github.com/acme/shop/pull/7']);
  } finally {
    await b.close();
    net.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
