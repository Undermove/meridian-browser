// Studio's Files and its model picker, by real clicks and keys: the tree beside the file, ⌘P, tabs,
// a note on lines, files named in an answer, a chat in its own copy of the project; the model and
// effort a chat starts with and is switched to. A stand-in Claude Code: nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { realGit, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOD = process.platform === 'darwin' ? 4 : 2; // ⌘ or Ctrl
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// Answers with files' names, a table and a block of code; writes agent.txt where it works. /model and
// /effort are only written down.
const FAKE_CLAUDE = String.raw`const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const args = process.argv.slice(2), cwd = process.cwd();
if (args.includes('--help')) { console.log('Usage: claude [options]\n  --effort <level>  Effort level\n  --model <model>  Model\n  -n, --name <name>  Name\n'); process.exit(0); }
if (args.includes('--version')) { console.log('2.1.358 (Claude Code)'); process.exit(0); }
const out = process.env.HOME;
fs.appendFileSync(path.join(out, 'argv.log'), JSON.stringify({ args, cwd }) + '\n');
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const sid = 's-' + process.pid;
const tdir = path.join(out, 'transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, sid + '.jsonl'); fs.writeFileSync(tpath, '');
const run = (cmd, input) => { try { return execSync(cmd, { input, encoding: 'utf8' }); } catch (e) { return e.stdout || ''; } };
function hook(event, f = {}) {
  for (const e of settings.hooks[event] || []) for (const h of e.hooks) if (!h.command.includes('secret-guard --permission')) run(h.command, JSON.stringify({ hook_event_name: event, session_id: sid, transcript_path: tpath, cwd, ...f }));
}
let n = 0;
const line = (kind, content, model) => fs.appendFileSync(tpath, JSON.stringify({ type: kind, uuid: 'l' + ++n, sessionId: sid, timestamp: new Date().toISOString(), message: { role: kind, content, ...(model ? { model } : {}) } }) + '\n');
function turn(prompt) {
  fs.appendFileSync(path.join(out, 'prompts.log'), JSON.stringify(prompt) + '\n');
  if (prompt.startsWith('/')) return;
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  fs.writeFileSync(path.join(cwd, 'agent.txt'), 'written by the agent\n');
  line('assistant', [{ type: 'text', text: 'See \x60src/deep/util.js:3\x60 and \x60Math.max\x60.\n\n| Part | State |\n| --- | --- |\n| Menu | **ready** |\n\n\x60\x60\x60js\nconst a = 1;\n\x60\x60\x60' }], 'claude-opus-5-6');
  hook('Stop');
}
if (process.stdin.isTTY) process.stdin.setRawMode(true);
hook('SessionStart', { model: 'claude-opus-5-6', source: 'startup' });
process.stdout.write('READY\n');
let buf = '';
process.stdin.on('data', (d) => {
  buf += d.toString('utf8');
  if (!/[\r\n]$/.test(buf)) return;
  const text = buf.replace(/\x1b\[20[01]~/g, '').trim();
  buf = '';
  if (text) turn(text);
});
`;

async function click(wb, sel, count = 1) {
  // (A menu that is still opening moves under the pointer.)
  await wb.waitFor(`!document.querySelector(${JSON.stringify(sel)})?.closest('.st-tmenu')?.getAnimations().some((a) => a.playState === 'running')`);
  const p = await wb.waitFor(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  for (let c = 1; c <= count; c++) for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: c });
}
async function key(wb, k, code, vk, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers });
}
const type = (wb, text) => wb.cdp.send('Input.insertText', { text });
async function say(wb, text) { await click(wb, '#st-input'); await type(wb, text); await click(wb, '#st-send'); }
async function shot(wb, name) {
  if (!process.env.MERIDIAN_SHOTS) return;
  fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
  for (const [value, suffix] of [['light', ''], ['dark', '-dark']]) {
    await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await sleep(350);
    // (The first picture after a change of theme can miss layers not drawn anew yet.)
    await Promise.race([wb.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(4000)]);
    await sleep(150);
    const r = await Promise.race([wb.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(4000).then(() => null)]);
    if (r?.data) fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `${name}${suffix}.png`), Buffer.from(r.data, 'base64'));
  }
  await wb.cdp.send('Emulation.setEmulatedMedia', { features: [] });
}
const lines = (f) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const text = (sel) => `(document.querySelector(${JSON.stringify(sel)})?.innerText || '')`;
const TABS = `[...document.querySelectorAll('.st-f-tab')].map((e) => e.innerText.trim() + (e.classList.contains('passing') ? '~' : '') + (e.classList.contains('on') ? '*' : ''))`;
const shows = (s) => `STF.ed?.getModel()?.getValue().includes(${JSON.stringify(s)})`;

async function start() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-files-')));
  const repo = path.join(home, 'app');
  fs.mkdirSync(path.join(repo, 'src', 'deep'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.github'));
  fs.writeFileSync(path.join(repo, 'src', 'main.js'), 'export function main() {\n  const answer = 42;\n  return answer;\n}\n');
  fs.writeFileSync(path.join(repo, 'src', 'deep', 'util.js'), '// one\n// two\nexport const three = 3;\n// four\n');
  fs.writeFileSync(path.join(repo, '.github', 'ci.yml'), 'on: push\n');
  fs.mkdirSync(path.join(repo, '.claude', 'commands'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.claude', 'commands', 'ship-it.md'), 'Ship it\n');
  fs.writeFileSync(path.join(repo, 'dot.png'), Buffer.from(PNG, 'base64'));
  fs.writeFileSync(path.join(repo, 'README.md'), '# App\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'ignored.log\n');
  fs.writeFileSync(path.join(repo, 'ignored.log'), 'x\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, stdio: 'ignore' });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'start');
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, `--meridian-test-project=${repo}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, '--lang=en-US'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench');
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    await click(wb, '#open-folder');
    await wb.waitFor(`S.project?.root === ${JSON.stringify(repo)}`, 15000);
    await click(wb, '#st-switch-dock [data-view="studio"]');
    await wb.waitFor(`${text('.st-hello h2')}.includes('app')`, 15000);
    return { b, wb, home, repo };
  } catch (e) { await b.close(); throw e; }
}

test('Files: the tree beside the file, ⌘P, passing and kept tabs, pictures, a note on lines before the chat starts', async () => {
  const { b, wb, home } = await start();
  try {
    // ⌘P opens it with the cursor in «Find a file»; git's list, so nothing it ignores.
    await click(wb, '#st-input');
    await key(wb, 'p', 'KeyP', 80, MOD);
    await wb.waitFor(`document.activeElement?.id === 'st-f-find'`);
    await type(wb, 'utl');
    await wb.waitFor(`document.querySelector('.st-fhit.on')?.dataset.ffile === 'src/deep/util.js'`, 10000);
    assert.equal(await wb.eval(`stfPlace().names.includes('ignored.log')`), false);
    await shot(wb, 'files-1-find');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(shows('three = 3'), 20000);
    assert.deepEqual(await wb.eval(TABS), ['util.js*']);
    // The tree shows where it lies; hidden folders are there, .git is not.
    assert.equal(await wb.eval(`document.querySelector('[data-fdir="src/deep"]').getAttribute('aria-expanded')`), 'true');
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#st-f-tree > [style="--d:0"]')].map((e) => e.innerText.trim())`), ['.claude', '.github', 'src', '.gitignore', 'dot.png', 'ignored.log', 'README.md']);

    // One click: the passing tab, one for all; two clicks keep it.
    await click(wb, '[data-ffile="README.md"]');
    await wb.waitFor(shows('# App'));
    await click(wb, '[data-ffile="dot.png"]');
    await wb.waitFor(`document.querySelector('.st-f-img img')?.naturalWidth === 1`);
    assert.deepEqual(await wb.eval(TABS), ['util.js', 'dot.png~*']);
    await click(wb, '[data-ffile="src/main.js"]', 2);
    await wb.waitFor(shows('answer = 42'));
    assert.deepEqual(await wb.eval(TABS), ['util.js', 'main.js*']);
    // Coloured, numbered, and not to be typed into.
    await wb.waitFor(`new Set([...document.querySelectorAll('#st-f-editor .view-line span span')].map((e) => e.className)).size > 1`, 10000);
    assert.equal(await wb.eval(`STF.ed.getOption(monaco.editor.EditorOption.readOnly)`), true);

    // A click on a line's number: a note that goes with the first message.
    const n = `[...document.querySelectorAll('#st-f-editor .line-numbers')].find((e) => e.textContent.trim() === '2')`;
    await wb.waitFor(`!!${n}`);
    await wb.eval(`${n}.id = 'line-two'`);
    await click(wb, '#line-two');
    await wb.waitFor(`document.activeElement?.matches('#st-f-note textarea')`);
    await type(wb, 'Make it 43');
    await shot(wb, 'files-2-note');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`${text('#st-chips')}.includes('main.js:2')`);
    await say(wb, 'Fix my note');
    for (let i = 0; i < 200 && !lines(path.join(home, 'prompts.log')).length; i++) await sleep(100);
    assert.match(lines(path.join(home, 'prompts.log'))[0], /src\/main\.js:2 \(`const answer = 42;`\): Make it 43\s+Fix my note$/);
    await wb.waitFor(`document.querySelector('#st-title').textContent === 'Fix my note'`);
    // The agent wrote a file: it is in the tree by itself.
    await wb.waitFor(`!!document.querySelector('[data-ffile="agent.txt"]')`, 15000);

    // In the answer: a file's name opens it at its line, `Math.max` is only code; a table, a block.
    await wb.waitFor(`!!document.querySelector('#st-feed [data-openfile="src/deep/util.js"]')`, 20000);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed [data-openfile]').length`), 1);
    assert.equal(await wb.eval(`document.querySelector('#st-feed .st-tbl td b').textContent`), 'ready');
    assert.equal(await wb.eval(`document.querySelector('#st-feed .st-pre pre').textContent`), 'const a = 1;');
    await click(wb, '[data-pclose]');
    await click(wb, '#st-feed [data-openfile="src/deep/util.js"]');
    await wb.waitFor(`${shows('three = 3')} && STF.ed.getPosition().lineNumber === 3`, 10000);
    await shot(wb, 'files-3-answer');
    // Closing the tab on screen shows its neighbour.
    await click(wb, '.st-f-tab.on [data-fclose]');
    await wb.waitFor(`${shows('answer = 42')}`);
    // A narrow panel: the file takes it all, the list comes on a click.
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await shot(wb, 'files-4-narrow');
  } finally { await b.close(); }
});

test('Files of a chat in its own copy are the copy\'s; model and effort: a chat starts with them and is switched by /model and /effort', async () => {
  const { b, wb, home, repo } = await start();
  try {
    // Before the chat: Opus, extra high, by clicks.
    await click(wb, '#st-llm [data-llm-open]');
    await wb.waitFor(`document.querySelectorAll('#st-llm [data-llm]').length === 4`);
    await click(wb, '#st-llm [data-effort="xhigh"]');
    await shot(wb, 'model-1-menu');
    await click(wb, '#st-llm [data-llm="opus"]');
    await wb.waitFor(`${text('#st-llm')}.trim() === 'Opus · Extra high'`);
    if (await wb.eval(`document.querySelector('[data-copyon]')?.getAttribute('aria-checked') !== 'true' && !COPY.on`)) await click(wb, '[data-copyon]');
    await wb.waitFor('COPY.on');
    // «/»: the repository's own commands and Claude Code's.
    await click(wb, '#st-input');
    await type(wb, '/');
    await wb.waitFor(`[...document.querySelectorAll('#st-mention [data-mention]')].map((e) => e.dataset.mention).sort().join() === '/compact,/init,/review,/security-review,/ship-it'`, 10000);
    await shot(wb, 'slash');
    await type(wb, 'sh');
    await wb.waitFor(`document.querySelector('#st-mention .on')?.dataset.mention === '/ship-it'`);
    await key(wb, 'Tab', 'Tab', 9);
    await wb.waitFor(`document.querySelector('#st-input').value === '/ship-it '`);
    await wb.eval(`document.querySelector('#st-input').select()`);
    await key(wb, 'Backspace', 'Backspace', 8);
    // «@» finds a file or a folder by its name; the list's Enter doesn't send.
    await click(wb, '#st-input');
    await type(wb, 'Hello @');
    await type(wb, 'util');
    await wb.waitFor(`document.querySelector('#st-mention .on')?.dataset.mention === 'src/deep/util.js'`, 10000);
    await shot(wb, 'mention');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`document.querySelector('#st-input').value === 'Hello @src/deep/util.js ' && document.querySelector('#st-mention').hidden`);
    await click(wb, '#st-send');
    await wb.waitFor(`!!document.querySelector('#st-feed [data-openfile]')`, 30000);
    const { args, cwd } = lines(path.join(home, 'argv.log'))[0];
    assert.equal(args[args.indexOf('--model') + 1], 'opus');
    assert.equal(args[args.indexOf('--effort') + 1], 'xhigh');
    assert.notEqual(cwd, repo);
    // It answered: the version is known.
    await wb.waitFor(`${text('#st-llm')}.trim() === 'Opus 5.6 · Extra high'`, 10000);

    // agent.txt is only in the copy: Files shows it, and says whose files these are.
    assert.equal(fs.existsSync(path.join(repo, 'agent.txt')), false);
    await key(wb, 'p', 'KeyP', 80, MOD);
    await type(wb, 'agent');
    await wb.waitFor(`document.querySelector('.st-fhit.on')?.dataset.ffile === 'agent.txt'`, 10000);
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(shows('written by the agent'), 20000);
    assert.match(await wb.eval(text('#st-f-copy')), /copy of the project/);

    // In the running chat: a version typed by hand, and another effort.
    await click(wb, '#st-llm [data-llm-open]');
    // (Claude Code saves /model as the default: said before the pick.)
    assert.match(await wb.eval(text('.st-m-keeps')), /new chats too/);
    await shot(wb, 'model-2-running');
    await click(wb, '#st-llm [data-llmother]');
    await wb.waitFor(`document.activeElement?.matches('.st-m-other input')`);
    await type(wb, 'claude-sonnet-5-6');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`${text('#st-llm')}.trim().startsWith('Sonnet 5.6')`);
    await click(wb, '#st-llm [data-llm-open]');
    await click(wb, '#st-llm [data-effort="low"]');
    for (let i = 0; i < 100 && lines(path.join(home, 'prompts.log')).length < 3; i++) await sleep(100);
    assert.deepEqual(lines(path.join(home, 'prompts.log')).slice(1), ['/model claude-sonnet-5-6', '/effort low']);
  } finally { await b.close(); }
});
