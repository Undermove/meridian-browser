// Reading a chat in Studio: the feed stays where it is being read while the agent works, and nothing
// lies over it in a small window. A stand-in Claude Code answers: nothing reaches a real AI.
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
  const id = 't' + ++n, input = { file_path: path.join(cwd, 'notes.md'), content: '# Notes\n' };
  line('assistant', [{ type: 'tool_use', id, name: 'Write', input }]);
  fs.writeFileSync(input.file_path, input.content);
  line('user', [{ type: 'tool_result', tool_use_id: id, content: 'ok' }]);
  const long = Array.from({ length: 30 }, (_, i) => (i + 1) + '. Point ' + (i + 1) + ' of ' + prompt).join('\n');
  if (!prompt.includes('slowly')) { line('assistant', [{ type: 'text', text: 'Did: ' + prompt + '\n\n' + long }]); return hook('Stop'); }
  // Steps with a remark after each, until the test lets it end.
  let i = 0;
  const timer = setInterval(() => {
    if (fs.existsSync(path.join(cwd, '.end'))) { clearInterval(timer); line('assistant', [{ type: 'text', text: 'Did: ' + prompt }]); return hook('Stop'); }
    if (++i > 12) return;
    line('assistant', [{ type: 'text', text: 'Remark ' + i }]);
    line('assistant', [{ type: 'tool_use', id: 'r' + ++n, name: 'Read', input: { file_path: path.join(cwd, 'cart.js') } }]);
    line('user', [{ type: 'tool_result', tool_use_id: 'r' + n, content: 'ok' }]);
  }, 250);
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

test('Reading a chat in Studio: the page stays where it is read, nothing lies over the chat, in a low window too', async () => {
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
    await wb.waitFor(has('#st-feed', 'Point 30 of First job'), 25000);
    // Numbers stay numbers.
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#st-feed ol')].map((l) => [l.children.length, l.lastElementChild.value])`), [[30, 30]]);

    // The agent works; the person has gone back up to the first answer. Remarks come and go below,
    // the work folds at the end: the line being read doesn't move by a pixel.
    await say(wb, 'Go slowly');
    await wb.waitFor(`/Remark \\d/.test(document.querySelector('#st-feed').innerText)`, 25000);
    const where = `document.querySelectorAll('#st-feed ol li')[9].getBoundingClientRect().top`;
    await wb.eval(`document.querySelectorAll('#st-feed ol li')[9].scrollIntoView({ block: 'start' })`);
    const was = await wb.eval(where);
    await wb.waitFor(`/Remark (8|9|1\\d)/.test(document.querySelector('#st-feed').innerText)`, 15000);
    assert.equal(await wb.eval(where), was, 'while it works');

    await wb.waitFor(has('#st-feed', 'Remark 12'), 15000);
    fs.writeFileSync(path.join(repo, '.end'), '');
    await wb.waitFor(has('#st-feed', 'Did: Go slowly'), 15000);
    await sleep(400);
    assert.equal(await wb.eval(where), was, 'when it has ended');

    // Said something from up there: the feed goes to it and follows the answer.
    // (What moved it, for a failure's message.)
    await wb.eval(`(() => { window.__moves = []; const f = document.querySelector('#st-feed'); f.addEventListener('scroll', () => __moves.push([Math.round(f.scrollTop), f.scrollHeight, f.clientHeight, ST.away])); })()`);
    await say(wb, 'Second job');
    await wb.waitFor(has('#st-feed', 'Point 30 of Second job'), 25000);
    await sleep(400);
    const at = await wb.eval(`(() => { const f = document.querySelector('#st-feed'); return { below: f.scrollHeight - f.scrollTop - f.clientHeight, top: f.scrollTop, height: f.scrollHeight, room: f.clientHeight, away: ST.away, feedTop: ST.feedTop, feedRoom: ST.feedRoom, moves: window.__moves }; })()`);
    assert.ok(at.below < 60, `follows the answer: ${JSON.stringify(at)}`);

    // Said from up there while it still works: the message waits its turn, the feed goes down all the same.
    const below = `(() => { const f = document.querySelector('#st-feed'); return f.scrollHeight - f.scrollTop - f.clientHeight; })()`;
    fs.rmSync(path.join(repo, '.end'));
    await say(wb, 'Go slowly once more');
    await wb.waitFor(`stStatus(stCurrent()) === 'work' && /once more/.test(document.querySelector('#st-feed').innerText)`, 25000);
    await wb.eval(`document.querySelectorAll('#st-feed ol li')[9].scrollIntoView({ block: 'start' })`);
    await wb.waitFor('ST.away === true');
    await say(wb, 'Third job');
    await wb.waitFor(`${below} < 60`, 5000);
    fs.writeFileSync(path.join(repo, '.end'), '');
    await wb.waitFor(has('#st-feed', 'Point 30 of Third job'), 25000);
    await sleep(400);
    assert.ok(await wb.eval(below) < 60, 'follows the answer to a message that waited');

    // Growing above the line being read (an earlier part comes in): it still stays.
    await wb.eval(`[...document.querySelectorAll('#st-feed ol')].pop().children[14].scrollIntoView({ block: 'start' })`);
    const held = await wb.eval(`(() => {
      const f = document.querySelector('#st-feed'), li = [...f.querySelectorAll('ol')].pop().children[14], top = li.getBoundingClientRect().top;
      const k = stTask(stCurrent()); k.model.turns[0].items.push({ type: 'text', text: 'One more line.\\n\\nAnd another.' });
      stRenderFeed(stCurrent());
      return [f.innerText.includes('And another.'), Math.abs([...f.querySelectorAll('ol')].pop().children[14].getBoundingClientRect().top - top)]; })()`);
    assert.equal(held[0], true); assert.ok(held[1] < 1.5, `moved by ${held[1]} px`);

    // Nothing lies over the answer or the field, whatever the window's size.
    for (const [w, h] of [[1360, 860], [1000, 480], [700, 420]]) {
      await size(w, h);
      await wb.eval(`document.querySelector('#st-feed').scrollTop = 1e6`);
      await sleep(500);
      const over = await wb.eval(`(() => {
        const f = document.querySelector('#st-feed'), r = f.getBoundingClientRect(), bad = [];
        const c = document.querySelector('#st-input').getBoundingClientRect();
        for (let y = r.top + 20; y < r.bottom - 4; y += 12) for (const x of [r.left + 30, r.left + r.width / 2, r.right - 30]) {
          const e = document.elementFromPoint(x, y); if (e && !f.contains(e)) bad.push([Math.round(x), Math.round(y), e.id || e.className]);
        }
        const e = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
        if (e?.id !== 'st-input') bad.push(['field', e?.id || e?.className]);
        return { bad: bad.slice(0, 5), room: Math.round(r.height), low: c.bottom <= innerHeight }; })()`);
      assert.deepEqual(over.bad, [], `${w}×${h}`);
      assert.ok(over.room >= 150 && over.low, `${w}×${h}: ${over.room} px for the chat`);
    }
  } finally {
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
