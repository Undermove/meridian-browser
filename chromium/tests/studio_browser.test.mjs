// The agent in the browser, in Studio's chat: asked once, then a picture after each action of the agent in its
// own tab, never of a page with a filled password. A stand-in Claude Code works: nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { APP, launch, SB } from './harness.mjs';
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
let bridge = null, asks = 0;
const waits = new Map();
function rpc(method, params) {
  if (!bridge) {
    bridge = require('child_process').spawn(fs.existsSync(process.env.HOME + '/app.path') ? fs.readFileSync(process.env.HOME + '/app.path', 'utf8') : process.env.HOME + '/app', ['--mcp-bridge', '--user-data-dir=' + fs.readFileSync(path.join(cwd, '.profile'), 'utf8')], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, CLAUDE_CODE_SESSION_ID: sid } });
    require('readline').createInterface({ input: bridge.stdout }).on('line', (l) => { const m = JSON.parse(l); waits.get(m.id)?.(m); });
  }
  const id = ++asks;
  return new Promise((r) => { waits.set(id, r); bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
}
let steps = 0;
async function turn(prompt) {
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  if (!bridge) await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code', version: '1' }, capabilities: {} });
  for (const [name, input] of JSON.parse(fs.readFileSync(path.join(cwd, '.acts'), 'utf8'))) {
    const id = 'toolu_' + process.pid + '_' + ++steps;
    line('assistant', [{ type: 'tool_use', id, name: 'mcp__meridian__' + name, input }]);
    const r = (await rpc('tools/call', { name, arguments: input, _meta: { 'claudecode/toolUseId': id } })).result;
    fs.appendFileSync(path.join(cwd, '.results'), JSON.stringify(r).slice(0, 400) + '\n');
    line('user', [{ type: 'tool_result', tool_use_id: id, is_error: !!r.isError, content: 'ok' }]);
    await new Promise((x) => setTimeout(x, 1500));
  }
  line('assistant', [{ type: 'text', text: 'Did: ' + prompt }]);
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

test('Studio: what the agent did in the browser', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-read-')));
  const repo = path.join(home, 'shop'); fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'cart.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.*\n');
  const net = http.createServer((q, r) => {
    r.writeHead(200, { 'content-type': 'text/html' });
    r.end(q.url.startsWith('/login') ? '<title>Sign in</title><p>Sign in</p><input type="password" value="hunter2">'
      : `<title>Shop</title><body style="background:#cde;margin:0"><button id="buy" style="position:absolute;left:200px;top:120px;width:120px;height:40px" onclick="document.body.style.background='#fc6'">Buy</button>`);
  });
  await new Promise((r) => net.listen(0, '127.0.0.1', r));
  const at = (p) => `http://127.0.0.1:${net.address().port}${p}`;
  const acts = (list) => fs.writeFileSync(path.join(repo, '.acts'), JSON.stringify(list));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, stdio: 'ignore' });
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'start');
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE.replaceAll('process.env.HOME', JSON.stringify(home)));
  realGit(bin);
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  fs.writeFileSync(path.join(repo, '.profile'), profile);
  // (Windows makes links only for an administrator: there the stand-in reads where the app is.)
  if (process.platform === 'win32') fs.writeFileSync(path.join(home, 'app.path'), APP);
  else fs.symlinkSync(APP, path.join(home, 'app'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { agent_access: 'full' } }));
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
    // Before an answer nothing is taken; the question comes with the first work in the browser.
    const kept = path.join(profile, 'Default', 'StudioFrames');
    acts([['open_tab', { url: at('/shop') }]]);
    await say(wb, 'Look at the shop');
    await wb.waitFor(has('#st-feed', 'Did: Look at the shop'), 30000);
    await wb.waitFor(has('#st-feed .st-br-ask', 'what the agent does in the browser'), 8000);
    assert.equal(fs.existsSync(kept), false);
    await click(wb, '#st-feed [data-brkeep="on"]');
    await wb.waitFor(`!document.querySelector('.st-br-ask')`, 5000);

    // Then one after each action, the last on top, with the place of the click.
    acts([['open_tab', { url: at('/shop') }], ['click', { selector: '#buy' }]]);
    await say(wb, 'Buy it');
    await wb.waitFor(has('#st-feed', 'Did: Buy it'), 30000);
    const br = `[...document.querySelectorAll('#st-feed .st-br')].at(-1)`;
    await wb.waitFor(`${br}?.dataset.n === '2' && ${br}.querySelector('img')?.naturalWidth > 200`, 15000)
      .catch(async (e) => { const page = await wb.eval(`(async () => { const k = stTask(stCurrent()); return JSON.stringify({ keep: STB.keep, frames: k.frames, chat: k.model.sessionId, marks: [...(k.frameMarks || [])], pics: [...STB.pics].map(([a, x]) => [a, x.length]), card: ${br}?.outerHTML.slice(0, 700), now: await wb.studioFrames('list', k.model.sessionId, '').catch((x) => String(x)) }); })()`); throw new Error(`${e.message}\npage: ${page}\n${fs.readFileSync(path.join(repo, '.results'), 'utf8')}\nkept: ${fs.existsSync(kept) ? fs.readdirSync(kept, { recursive: true }).join(', ') : 'nothing'}`); });
    assert.match(await wb.eval(`${br}.innerText`), /2 of 2/);
    const colour = `(() => { const i = ${br}.querySelector('img'), c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(i, i.naturalWidth - 9, i.naturalHeight - 9, 1, 1, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => Math.round(v / 17).toString(16)).join(''); })()`;
    assert.equal(await wb.eval(colour), 'fc6');
    const dot = await wb.eval(`(() => { const d = ${br}.querySelector('.st-br-dot').style, i = ${br}.querySelector('img'); return { x: parseFloat(d.left), y: parseFloat(d.top), w: i.naturalWidth, h: i.naturalHeight }; })()`);
    assert.ok(dot.x > 5 && dot.x < 50 && dot.y > 5 && dot.y < 50, JSON.stringify(dot));
    await click(wb, '#st-feed .st-br [data-brgo="-1"]');
    await wb.waitFor(`${br}.dataset.i === '0' && (${colour}) === 'cde'`, 8000);
    await key(wb, 'ArrowRight', 'ArrowRight', 39);
    await wb.waitFor(`${br}.dataset.i === '1' && (${colour}) === 'fc6'`, 8000);
    if (process.env.MERIDIAN_SHOTS) {
      fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
      for (const value of ['light', 'dark']) {
        await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
        await sleep(2500);
        fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `browser-${value}.png`), Buffer.from((await wb.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      }
    }

    // A page with a filled password: no picture of it.
    const files = () => fs.readdirSync(kept, { recursive: true }).filter((f) => f.endsWith('.jpg')).length;
    assert.equal(files(), 2);
    acts([['open_tab', { url: at('/login') }]]);
    await say(wb, 'Sign in');
    await wb.waitFor(has('#st-feed', 'Did: Sign in'), 30000);
    await sleep(3000);
    assert.equal(files(), 2);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed .st-br').length`), 1);

    // All of them go from Studio's settings.
    await wb.eval('stPrefsOpen()');
    await wb.waitFor(`document.querySelector('[data-brset="on"]')?.getAttribute('aria-checked') === 'true'`, 5000);
    await click(wb, '[data-brclear]');
    for (let i = 0; i < 50 && fs.existsSync(kept); i++) await sleep(100);
    assert.equal(fs.existsSync(kept), false);
  } finally {
    await b.close();
    net.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
