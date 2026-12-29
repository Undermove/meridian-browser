// What a command printed and why it failed, under its step in Studio's chat. A stand-in Claude Code
// answers: nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  const run = (command, content, f = {}) => {
    const id = 't' + ++n;
    line('assistant', [{ type: 'tool_use', id, name: 'Bash', input: { command } }]);
    line('user', [{ type: 'tool_result', tool_use_id: id, content, ...f }]);
  };
  run('npm run list', Array.from({ length: 40 }, (_, i) => '\x1b[32mrow ' + (i + 1) + '\x1b[0m <i>x</i>').join('\n'));
  run('npm test', 'Exit code 1\n> shop@1.0.0 test\nError: cart is empty\n    at cart.js:3', { is_error: true });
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

test('Studio: a command’s output opens under its step, a failed one says why', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-read-')));
  const repo = path.join(home, 'shop'); fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'cart.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.*\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, stdio: 'ignore' });
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'start');
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE.replaceAll('process.env.HOME', JSON.stringify(home)));
  realGit(bin);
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
    await say(wb, 'First job');
    await wb.waitFor(has('#st-feed', 'Did: First job'), 25000);
    // Folded: the answer only.
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed .st-step').length`), 0);
    await click(wb, '#st-feed .st-work-h');
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-step').length === 2`, 5000);
    // The failed one says why at once; the other keeps quiet.
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#st-feed .st-step')].map((s) => s.querySelector('.st-step-why')?.textContent || '')`), ['', 'Error: cart is empty']);
    assert.equal(await wb.eval(`!!document.querySelector('#st-feed .st-out')`), false);

    await click(wb, '#st-feed .st-step .st-st');
    const text = `document.querySelector('#st-feed .st-out pre')?.textContent`;
    await wb.waitFor(`!!${text}`, 5000);
    let seen = (await wb.eval(text)).split('\n');
    assert.deepEqual([seen.length, seen[0], seen.at(-1)], [12, 'row 29 <i>x</i>', 'row 40 <i>x</i>']);
    // All of it, on its button; a click in the text (to select it) doesn't fold the step.
    await click(wb, '#st-feed [data-wholeout]');
    await wb.waitFor(`${text}.startsWith('row 1 ')`, 5000);
    await click(wb, '#st-feed .st-out pre');
    seen = (await wb.eval(text)).split('\n');
    assert.equal(seen.length, 40);
    // It stays inside the chat's column.
    assert.ok(await wb.eval(`(() => { const o = document.querySelector('#st-feed .st-out').getBoundingClientRect(), f = document.querySelector('#st-feed').getBoundingClientRect(); return o.width > 200 && o.right <= f.right && document.querySelector('#st-feed').scrollWidth <= document.querySelector('#st-feed').clientWidth; })()`));
    // Folded again by its own line.
    await click(wb, '#st-feed .st-step .st-st');
    await wb.waitFor(`!document.querySelector('#st-feed .st-out')`, 5000);
  } finally {
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
