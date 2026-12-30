// The helpers an agent called, in Studio's chat: a line for each, and its work in the panel, to read. A stand-in
// Claude Code writes the records: nothing reaches a real AI.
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
let steps = 0;
async function turn(prompt) {
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  // Two helpers at once: one answers soon, the other works until the test lets it go.
  const dir = path.join(tdir, sid, 'subagents'); fs.mkdirSync(dir, { recursive: true });
  const names = ['Read the cart', 'Check the prices'].map((name, i) => ({ name, id: 'toolu_' + process.pid + '_' + ++steps, file: path.join(dir, 'agent-h' + i) }));
  const say = (h, type, content, more) => fs.appendFileSync(h.file + '.jsonl', JSON.stringify({ type, isSidechain: true, uuid: 'h' + ++n, sessionId: sid, timestamp: new Date().toISOString(), message: { role: type, content, ...more } }) + '\n');
  line('assistant', names.map((h) => ({ type: 'tool_use', id: h.id, name: 'Agent', input: { description: h.name, prompt: 'Task: ' + h.name, subagent_type: 'Explore' } })));
  for (const h of names) {
    fs.writeFileSync(h.file + '.meta.json', JSON.stringify({ toolUseId: h.id, description: h.name, agentType: 'Explore' }));
    say(h, 'user', 'Task: ' + h.name);
    say(h, 'assistant', [{ type: 'tool_use', id: h.id + 'r', name: 'Read', input: { file_path: path.join(cwd, 'cart.js') } }]);
  }
  const end = (h, words) => {
    say(h, 'user', [{ type: 'tool_result', tool_use_id: h.id + 'r', content: 'export const a = 1;' }]);
    say(h, 'assistant', [{ type: 'text', text: words }], { stop_reason: 'end_turn' });
    line('user', [{ type: 'tool_result', tool_use_id: h.id, content: words }]);
  };
  await new Promise((r) => setTimeout(r, 1200));
  end(names[0], 'The cart has one line');
  while (!fs.existsSync(path.join(cwd, '.go'))) await new Promise((r) => setTimeout(r, 100));
  end(names[1], 'The prices are right');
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

test('Studio: the helpers of a chat, each with its work', async () => {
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
    await say(wb, 'Look at the shop');
    const row = (name) => `[...document.querySelectorAll('#st-feed .st-hp')].find((r) => r.querySelector('b').textContent === ${JSON.stringify(name)})`;
    // One is done, the other still reads; the card is there without a click, and the panel stays closed.
    await wb.waitFor(`${row('Read the cart')}?.classList.contains('done') && ${row('Check the prices')}?.classList.contains('work') && !${row('Check the prices')}.disabled`, 30000);
    assert.match(await wb.eval(`${row('Check the prices')}.innerText`), /cart\.js/);
    assert.equal(await wb.eval('STP.tab'), '');
    // A click opens its work, to read; it goes on there by itself.
    await wb.eval(`${row('Check the prices')}.dataset.t = 'x'`);
    await click(wb, '#st-feed .st-hp[data-t="x"]');
    await wb.waitFor(`STP.tab === 'helper' && document.querySelectorAll('#st-pbody [data-step]').length === 1`, 10000);
    assert.equal(await wb.eval(`!!document.querySelector('#st-pbody textarea')`), false);
    const shots = async (name) => {
      if (!process.env.MERIDIAN_SHOTS) return;
      fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
      for (const value of ['light', 'dark']) {
        await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
        await sleep(1200);
        fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `${name}-${value}.png`), Buffer.from((await wb.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      }
    };
    await shots('helpers-work');
    fs.writeFileSync(path.join(repo, '.go'), '');
    await wb.waitFor(has('#st-pbody', 'The prices are right'), 15000);
    await wb.waitFor(`${row('Check the prices')}.classList.contains('done')`, 10000);
    await wb.waitFor(has('#st-feed', 'Did: Look at the shop'), 10000);
    await shots('helpers-done');
    // The other one, from the overview.
    await wb.eval(`stPanel('over')`);
    await click(wb, '#st-pbody .st-hp');
    await wb.waitFor(has('#st-pbody', 'The cart has one line'), 10000);
  } finally {
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
