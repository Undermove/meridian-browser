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
if (args.includes('--help')) { console.log('Usage: claude [options]\n  --effort <level>  Effort level\n  --model <model>  Model\n  -n, --name <name>  Name\n  --fork-session  A new session\n'); process.exit(0); }
if (args.includes('--version')) { console.log('2.1.358 (Claude Code)'); process.exit(0); }
// The test's home (bin/claude is in it). Not HOME: on Windows a stand-in gets the person's own.
const out = path.dirname(__dirname);
fs.appendFileSync(path.join(out, 'argv.log'), JSON.stringify({ args, cwd }) + '\n');
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const from = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : '';
const sid = from && !args.includes('--fork-session') ? from : require('crypto').randomUUID();
const tdir = path.join(out, 'transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, sid + '.jsonl'); if (!fs.existsSync(tpath)) fs.writeFileSync(tpath, from ? fs.readFileSync(path.join(tdir, from + '.jsonl'), 'utf8').replaceAll(from, sid) : '');
const run = (cmd, input) => { try { return execSync(cmd, { input, encoding: 'utf8' }); } catch (e) { return e.stdout || ''; } };
function hook(event, f = {}) {
  for (const e of settings.hooks[event] || []) for (const h of e.hooks) if (!h.command.includes('secret-guard --permission')) run(h.command, JSON.stringify({ hook_event_name: event, session_id: sid, transcript_path: tpath, cwd, ...f }));
}
let n = 0;
const line = (kind, content, model) => fs.appendFileSync(tpath, JSON.stringify({ type: kind, uuid: process.pid + 'l' + ++n, sessionId: sid, timestamp: new Date().toISOString(), message: { role: kind, content, ...(model ? { model } : {}) } }) + '\n');
function turn(prompt) {
  fs.appendFileSync(path.join(out, 'prompts.log'), JSON.stringify(prompt) + '\n');
  // A command, as Claude Code writes it down: what was typed, then what it answered.
  if (prompt.startsWith('/')) {
    const sys = (subtype, content) => fs.appendFileSync(tpath, JSON.stringify({ type: 'system', subtype, content, isMeta: false, uuid: process.pid + 'l' + ++n, sessionId: sid, timestamp: new Date().toISOString() }) + '\n');
    sys('local_command', '<command-name>' + prompt.split(' ')[0] + '</command-name>\n<command-message>x</command-message>\n<command-args>' + prompt.split(' ').slice(1).join(' ') + '</command-args>');
    if (prompt === '/remote-control') sys('bridge_status', '/remote-control is active · Continue here, on your phone, or at https://claude.ai/code/session_test');
    else sys('local_command', '<local-command-stdout>\x1b[2mDone: ' + prompt + '\x1b[22m</local-command-stdout>');
    return;
  }
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  const edit = (file, was, now) => { const f = path.join(cwd, file); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(was, now)); const id = process.pid + 't' + ++n; line('assistant', [{ type: 'tool_use', id, name: 'Edit', input: { file_path: f, old_string: was, new_string: now } }]); line('user', [{ type: 'tool_result', tool_use_id: id, content: 'ok' }]); };
  if (prompt.startsWith('edit')) {
    if (prompt.endsWith('one')) edit('README.md', '# App', '# App one\nmore'); else edit('src/main.js', '42', '43');
    line('assistant', [{ type: 'text', text: 'Edited.' }]);
    return hook('Stop');
  }
  // Asks before it goes on; what was said is written down.
  if (prompt === 'ask') {
    const said = run(settings.hooks.PermissionRequest[0].hooks[0].command, JSON.stringify({ hook_event_name: 'PermissionRequest', session_id: sid, transcript_path: tpath, cwd, tool_name: 'Bash', tool_input: { command: 'npm test' } }));
    fs.appendFileSync(path.join(out, 'answers.log'), JSON.stringify(said) + '\n');
    line('assistant', [{ type: 'text', text: 'Asked.' }]);
    return hook('Stop');
  }
  // Works until the test says so.
  if (prompt === 'work') {
    const wait = setInterval(() => { if (!fs.existsSync(path.join(out, 'go-on'))) return; clearInterval(wait); line('assistant', [{ type: 'text', text: 'Worked.' }]); hook('Stop'); }, 100);
    return;
  }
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
  // (A form is sent by the character of Enter, as from a real keyboard, not by the bare key.)
  const text = k === 'Enter' && !modifiers ? { text: '\r' } : {};
  await wb.cdp.send('Input.dispatchKeyEvent', { type: text.text ? 'keyDown' : 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers, ...text });
  await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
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
  // The person's own command and skill.
  fs.mkdirSync(path.join(home, '.claude', 'commands'), { recursive: true });
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'notes'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
  fs.writeFileSync(path.join(home, '.claude', 'commands', 'mine.md'), '---\ndescription: What I do every day\n---\nDo it\n');
  fs.writeFileSync(path.join(home, '.claude', 'skills', 'notes', 'SKILL.md'), '---\nname: notes\n---\nNotes\n');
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
    await wb.waitFor(`[...document.querySelectorAll('#st-mention [data-mention]')].map((e) => e.dataset.mention).sort().join() .startsWith('/agents,/compact,/config,/context,')`, 10000);
    const listed = await wb.eval(`Object.fromEntries([...document.querySelectorAll('#st-mention [data-mention]')].map((e) => [e.dataset.mention, e.querySelector('small')?.innerText || '']))`);
    for (const c of ['/remote-control', '/review', '/security-review', '/ship-it', '/mine', '/notes']) assert.ok(c in listed, `${c} is in the list: ${Object.keys(listed)}`);
    assert.equal(listed['/mine'], 'What I do every day');
    assert.equal(listed['/notes'], 'your command');
    assert.equal(listed['/ship-it'], 'the repository’s command');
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
    // A file made while the search is open is found too.
    fs.writeFileSync(path.join(cwd, 'agent-later.txt'), 'later');
    await wb.eval('(STF.changed(), true)');
    await wb.waitFor(`!!document.querySelector('.st-fhit[data-ffile="agent-later.txt"]')`, 10000);
    fs.rmSync(path.join(cwd, 'agent-later.txt'));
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

test('A command answers in the chat; what waits can go now, be changed or removed; under an answer, the files it changed', async () => {
  const { b, wb, home } = await start();
  const prompts = () => lines(path.join(home, 'prompts.log'));
  const waitPrompts = async (n) => { for (let i = 0; i < 100 && prompts().length < n; i++) await sleep(100); return prompts(); };
  try {
    await say(wb, 'edit one');
    await wb.waitFor(`${text('#st-feed')}.includes('Edited.')`, 30000);
    await say(wb, 'edit two');
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-turn-files').length === 2`, 15000);
    assert.match(await wb.eval(text('.st-turn-files')), /Files changed: 1\s+\+2\s+−1\s*Review/);
    await shot(wb, 'answer-files');
    // «Review» of the first answer: its file alone, then everything.
    const files = `[...document.querySelectorAll('#st-pbody .st-df-n')].map((e) => e.innerText.trim()).sort().join()`;
    await click(wb, '.st-turn-files');
    await wb.waitFor(`${files} === 'README.md' && ${text('.st-dturn')}.includes('edit one')`);
    await shot(wb, 'answer-review');
    await click(wb, '[data-dturn-all]');
    await wb.waitFor(`${files} === 'README.md,src/main.js' && !document.querySelector('.st-dturn')`);

    // The command and its answer, with the link to press.
    await say(wb, '/remote-control');
    await wb.waitFor(`[...document.querySelectorAll('#st-feed .st-msg-user')].at(-1)?.innerText.trim() === '/remote-control'`, 15000);
    await wb.waitFor(`!!document.querySelector('#st-feed a[href="https://claude.ai/code/session_test"]')`);
    await say(wb, '/context');
    await wb.waitFor(`${text('#st-feed')}.includes('Done: /context')`, 15000);
    assert.doesNotMatch(await wb.eval(text('#st-feed')), /\[2m/);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed .st-work.running').length`), 0);
    await shot(wb, 'command-answer');
    // A file's card is named by the file, not by its path (on Windows C:\…\notes.md).
    const cards = await wb.eval(`[...document.querySelectorAll('#st-feed .st-fc .st-fn')].map((e) => e.textContent)`);
    assert.ok(cards.length && cards.every((c) => !/[\\\/]/.test(c)), `cards: ${cards}`);

    // Three messages while it works: one is changed, one removed, one goes at once.
    const sent = (await waitPrompts(4)).length;
    await say(wb, 'work');
    await waitPrompts(sent + 1);
    await wb.waitFor(`stStatus(stCurrent()) === 'work'`, 10000);
    for (const m of ['first', 'second', 'third']) await say(wb, m);
    const waiting = `[...document.querySelectorAll('.st-msg-user.queued .st-q-text')].map((e) => e.innerText).join()`;
    await wb.waitFor(`${waiting} === 'first,second,third'`);
    await shot(wb, 'queue');
    const act = (i, what) => click(wb, `.st-msg-user.queued:nth-child(${i} of .queued) [data-q-act="${what}"]`);
    await act(2, 'drop');
    await wb.waitFor(`${waiting} === 'first,third'`);
    await act(1, 'edit');
    await wb.waitFor(`${waiting} === 'third' && document.querySelector('#st-input').value === 'first'`);
    await type(wb, ' again');
    await click(wb, '#st-send');
    await wb.waitFor(`${waiting} === 'third,first again'`);
    await act(1, 'now');
    await wb.waitFor(`${waiting} === 'first again'`);
    assert.equal((await waitPrompts(sent + 2)).at(-1), 'third');
    // Another model picked meanwhile: it goes before the message that waits, on a line of its own.
    await wb.eval(`(stmPick('llm', 'opus'), true)`);
    // Done: what still waits goes by itself.
    fs.writeFileSync(path.join(home, 'go-on'), '');
    await waitPrompts(sent + 4);
    assert.deepEqual(prompts().slice(sent), ['work', 'third', '/model opus', 'first again']);
    await wb.waitFor(`!document.querySelector('.st-msg-user.queued')`);

    // A second chat; the first is pinned: on top, in its own group.
    await click(wb, '#st-new');
    await say(wb, 'edit once more');
    await wb.waitFor(`document.querySelectorAll('#st-task-list [data-term]').length === 2 && ${text('#st-feed')}.includes('Edited.')`, 30000);
    const rows = `[...document.querySelectorAll('#st-task-list [data-term] .st-task-name')].map((e) => e.innerText)`;
    const firstId = await wb.eval(`stTerms().find((t) => stTitle(t) === 'edit one').id`);
    const menu = async (id, what) => { await click(wb, `[data-tmenu="${id}"]`); await click(wb, `[data-chat="${id}"][data-chat-act="${what}"]`); };
    await menu(firstId, 'pin');
    await wb.waitFor(`document.querySelector('#st-task-list > :first-child')?.dataset.state === 'pinned' && ${rows}[0] === 'edit one'`);
    await shot(wb, 'pinned');
    // ⌘J: by words said in the chat; ⌘1: the first of the list.
    await key(wb, 'j', 'KeyJ', 74, MOD);
    await wb.waitFor(`document.activeElement?.matches('#st-jump input') && document.querySelectorAll('[data-j]').length >= 2`);
    await shot(wb, 'jump');
    await type(wb, 'first again');
    await wb.waitFor(`document.querySelectorAll('[data-j]').length === 1 && ${text('.st-j-row.on')}.includes('edit one')`);
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`!document.querySelector('#st-jump') && ST.current === ${JSON.stringify(firstId)}`);
    await key(wb, '2', 'Digit2', 50, MOD);
    await wb.waitFor(`ST.current !== ${JSON.stringify(firstId)}`);
    // Back in the long one: to the previous message and the next.
    await key(wb, '1', 'Digit1', 49, MOD);
    await wb.waitFor(`ST.current === ${JSON.stringify(firstId)} && document.querySelectorAll('#st-feed .st-msg-user').length > 4`);
    await wb.eval(`document.querySelector('#st-feed').scrollTop = 1e6`);
    const at = await wb.eval(`document.querySelector('#st-feed').scrollTop`);
    await key(wb, 'ArrowUp', 'ArrowUp', 38, MOD);
    await wb.waitFor(`document.querySelector('#st-feed').scrollTop < ${at} || ${at} === 0`);
    // Unread: a mark until it's opened.
    await menu(firstId, 'unread');
    await wb.waitFor(`document.querySelector('.st-task[data-term="${firstId}"]').classList.contains('done') && ST.current !== ${JSON.stringify(firstId)}`);
    await click(wb, `.st-task[data-term="${firstId}"] .st-task-name`);
    await wb.waitFor(`!document.querySelector('.st-task[data-term="${firstId}"]').classList.contains('done')`);
  } finally { await b.close(); }
});

test('Permission by its number, «no» with words; files into the message; going back names the files; a branch of the chat', async () => {
  const { b, wb, home, repo } = await start();
  const prompts = () => lines(path.join(home, 'prompts.log'));
  const answers = () => lines(path.join(home, 'answers.log'));
  const until = async (get, n) => { for (let i = 0; i < 150 && get().length < n; i++) await sleep(100); return get(); };
  try {
    await say(wb, 'edit one');
    await wb.waitFor(`${text('#st-feed')}.includes('Edited.')`, 30000);
    // 1: once.
    await say(wb, 'ask');
    await wb.waitFor(`!!document.querySelector('.st-perm [data-answer="allow"]')`, 15000);
    await shot(wb, 'ask');
    await wb.eval(`document.activeElement?.blur()`);
    await key(wb, '1', 'Digit1', 49);
    assert.match((await until(answers, 1))[0], /allow/);
    await wb.waitFor(`stStatus(stCurrent()) !== 'work' && stStatus(stCurrent()) !== 'needs'`, 10000);
    // Something typed: «No» says it goes along, and it does.
    await say(wb, 'ask');
    await wb.waitFor(`!!document.querySelector('.st-perm [data-answer="deny"]')`, 15000);
    await click(wb, '#st-input');
    await type(wb, 'use yarn');
    await wb.waitFor(`${text('.st-perm [data-answer="deny"]')}.includes('do what I wrote')`);
    await shot(wb, 'ask-instead');
    await click(wb, '.st-perm [data-answer="deny"]');
    // (Once, in a full run on Windows, the «no» didn't reach the agent; it didn't happen again in 12
    // runs under load, each answered in about 0.13 s. If it does, the card's state says where it stopped.)
    const denied = await until(answers, 2);
    const card = denied.length < 2 ? await wb.eval(`JSON.stringify({ perm: !!document.querySelector('.st-perm'), classes: document.querySelector('.st-perm')?.className || '', answered: stTask(stCurrent()).answered.length, status: stStatus(stCurrent()) })`) : '';
    assert.match(denied[1] || '', /deny/, `no answer reached the agent; the card: ${card}`);
    // (The agent has its answer a moment before the chat has written it down.)
    await wb.waitFor(`stTask(stCurrent()).answered.length === 2`);
    // Each answer stands under the message it was about.
    assert.deepEqual(await wb.eval(`stTask(stCurrent()).answered.map((a) => [a.choice, stTask(stCurrent()).model.turns[a.turn].prompt])`), [['allow', 'ask'], ['deny', 'ask']]);
    assert.deepEqual(await wb.eval(`stTask(stCurrent()).answered.map((a) => a.turn)`), [1, 2]);
    for (let i = 0; i < 100 && prompts().at(-1) !== 'use yarn'; i++) await sleep(100);
    assert.equal(prompts().at(-1), 'use yarn');
    assert.equal(await wb.eval(`document.querySelector('#st-input').value`), '');

    // A file dropped in the middle of the chat, not on the box: it goes with the message.
    const dropped = path.join(home, 'dropped.txt');
    fs.writeFileSync(dropped, 'from the desktop');
    const at = await wb.eval(`(() => { const r = document.querySelector('#st-feed').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const data = { items: [], files: [dropped], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver']) await wb.cdp.send('Input.dispatchDragEvent', { type, ...at, data });
    await wb.waitFor(`document.querySelector('#st-form').classList.contains('drop')`);
    await wb.cdp.send('Input.dispatchDragEvent', { type: 'drop', ...at, data });
    await wb.waitFor(`${text('.st-attached')}.includes('dropped.txt') && !document.querySelector('#st-form').classList.contains('drop')`);
    await say(wb, 'look at it');
    for (let i = 0; i < 100 && !prompts().at(-1).startsWith('look at it'); i++) await sleep(100);
    assert.equal(fs.readFileSync(/- (.*dropped\.txt)$/m.exec(prompts().at(-1))[1], 'utf8'), 'from the desktop');
    await wb.waitFor(`stStatus(stCurrent()) !== 'work'`, 10000);

    // Any file goes with the message, by a path that opens.
    await wb.eval(`stAttach([new File(['a,b\\n1,2\\n'], 'data.csv', { type: 'text/csv' })], false)`);
    await wb.waitFor(`${text('.st-attached')}.includes('data.csv')`);
    await say(wb, 'read it');
    for (let i = 0; i < 100 && !prompts().at(-1).startsWith('read it'); i++) await sleep(100);
    const file = /- (.*data\.csv)$/m.exec(prompts().at(-1))[1];
    assert.equal(fs.readFileSync(file, 'utf8'), 'a,b\n1,2\n');
    assert.match(prompts().at(-1), /Files for the task/);

    // Going back to the first message: which file goes back.
    await wb.waitFor(`stStatus(stCurrent()) !== 'work' && !!document.querySelector('[data-edit="0"]')`, 10000);
    await click(wb, '[data-edit="0"]');
    await wb.waitFor(`/README\\.md\\s*\\+1\\s*−2/.test(${text('.st-undo-files')})`, 15000);
    // One answer changed files: said once.
    assert.equal(await wb.eval(`document.querySelectorAll('.st-turn-files, .st-changes').length`), 1);
    await shot(wb, 'go-back');
    await click(wb, '[data-edit-cancel]');

    // A branch: the same conversation in a session of its own.
    const id = await wb.eval('ST.current'), sid = await wb.eval('stSession(stCurrent())');
    await click(wb, `[data-tmenu="${id}"]`);
    await shot(wb, 'chat-menu');
    await click(wb, `[data-chat="${id}"][data-chat-act="fork"]`);
    await wb.waitFor(`ST.current && ST.current !== ${JSON.stringify(id)} && ${text('#st-feed')}.includes('use yarn')`, 30000);
    const { args } = lines(path.join(home, 'argv.log')).at(-1);
    assert.ok(args.includes('--fork-session'), args.join(' '));
    assert.equal(args[args.indexOf('--resume') + 1], sid);
    await wb.waitFor(`stSession(stCurrent()) && stSession(stCurrent()) !== ${JSON.stringify(sid)}`, 10000);
    assert.equal(await wb.eval(text('.st-task.active .st-task-name')), 'edit one (2)');
    await say(wb, 'edit two');
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-turn-files').length === 2`, 15000);
    assert.equal(await wb.eval(`ST.tasks.get(${JSON.stringify(id)}).model.turns.some((x) => x.prompt === 'edit two')`), false);

    // «@» and another chat's name: what was said there goes along as a file.
    await wb.waitFor(`stStatus(stCurrent()) !== 'work'`, 10000);
    await click(wb, '#st-input');
    await type(wb, 'compare @edit');
    await wb.waitFor(`!!document.querySelector('[data-mention^="chat:"]')`);
    await shot(wb, 'mention-chat');
    await click(wb, '[data-mention^="chat:"]');
    await wb.waitFor(`${text('.st-attached')}.includes('edit one.md')`);
    assert.equal(await wb.eval(`document.querySelector('#st-input').value`), 'compare ');
    await click(wb, '#st-send');
    for (let i = 0; i < 100 && !prompts().at(-1).startsWith('compare'); i++) await sleep(100);
    const chat = fs.readFileSync(/- (.*edit one\.md)$/m.exec(prompts().at(-1))[1], 'utf8');
    assert.ok(chat.includes('use yarn') && !chat.includes('edit two'), chat);

    // Committed: the commit can be sent.
    const remote = path.join(home, 'remote.git');
    execFileSync('git', ['init', '-q', '--bare', remote]);
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: repo, encoding: 'utf8' });
    git('remote', 'add', 'origin', remote); git('push', '-qu', 'origin', 'HEAD');
    git('config', 'user.name', 't'); git('config', 'user.email', 't@example.com'); git('config', 'commit.gpgsign', 'false');
    await click(wb, '.st-changes [data-panel="diff"]');
    await wb.waitFor(`!!document.querySelector('[data-dcommit] input')`);
    await click(wb, '[data-dcommit] input');
    await type(wb, 'Agent edits');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`${text('[data-dpush]')}.includes('1')`, 15000);
    await shot(wb, 'push');
    await click(wb, '[data-dpush]');
    await wb.waitFor(`!document.querySelector('[data-dpush]')`, 15000);
    assert.equal(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: remote, encoding: 'utf8' }).trim(), 'Agent edits');
  } finally { await b.close(); }
});

test('Small things: «@» where there are no files, a link on code, names in Russian, a file changed while Files is away, pins', async () => {
  const { b, wb, home, repo } = await start();
  try {
    // A link whose text is code: its name, not a number.
    assert.equal(await wb.eval("(() => { const d = document.createElement('div'); d.innerHTML = stInline('See [`app.js`](src/app.js), [`docs`](https://example.com/a) and `b.js`'); return d.innerText + '|' + d.querySelectorAll('button').length + d.querySelectorAll('a').length; })()"), 'See app.js, docs and b.js|21');

    // A Russian name in a diff is itself.
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo });
    fs.writeFileSync(path.join(repo, 'план.md'), 'one\n');
    git('add', 'план.md'); git('commit', '-qm', 'plan');
    fs.writeFileSync(path.join(repo, 'план.md'), 'two\n');
    assert.deepEqual(await wb.eval(`window.workbench.git(['diff', 'HEAD', '--relative', '--no-color', '--no-ext-diff', '--no-renames', '--', 'план.md']).then((x) => stParseDiff(x.stdout).map((f) => f.path.normalize('NFC')))`), ['план.md']);

    // A file on screen, changed while another tab of the panel is open: new when Files is back.
    await wb.eval(`(stfGo('README.md'), true)`);
    await wb.waitFor(`STF.ed?.getModel()?.getValue().includes('# App')`, 20000);
    await wb.eval(`(stPanel('diff'), true)`);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Changed meanwhile\n');
    await wb.waitFor(`stfPlace().stale === true`, 15000);
    await wb.eval(`(stPanel('files'), true)`);
    await wb.waitFor(`STF.ed?.getModel()?.getValue().includes('Changed meanwhile')`, 10000);

    // Nothing to offer: asked once, not again and again.
    await wb.eval(`(() => { window.__asked = 0; const w = window.workbench; w.git = async () => ({ code: 0, stdout: '' }); w.fileNames = async () => { window.__asked++; return { files: [] }; }; stfPlace().names = null; return true; })()`);
    await click(wb, '#st-input');
    await type(wb, '@zz');
    await sleep(1000);
    assert.ok(await wb.eval('window.__asked') <= 2, `asked ${await wb.eval('window.__asked')} times`);
    await wb.eval(`(() => { const i = document.querySelector('#st-input'); i.value = ''; i.dispatchEvent(new Event('input')); return true; })()`);

    // A pin is kept by the session, never by the terminal's number.
    await say(wb, 'edit one');
    await wb.waitFor(`${text('#st-feed')}.includes('Edited.')`, 30000);
    await wb.eval(`(stPin(stCurrent()), true)`);
    assert.equal(await wb.eval('stPinned(stCurrent())'), true);
    assert.deepEqual(await wb.eval(`[JSON.parse(localStorage.getItem('wb.studioPins')), stSession(stCurrent())]`).then(([pins, sid]) => [pins, !!sid, pins[0] === sid]), [[await wb.eval('stSession(stCurrent())')], true, true]);
  } finally { await b.close(); }
});

// Keys as the browser sees them, with the key's own code (nativeVirtualKeyCode): one the browser keeps
// for itself (⌥⌘↑, ⇧⌘M) never comes to the page then, as with a real keyboard.
test('Keys: chats above and below, back and forward, a new one, a closed one back, the panel’s tabs; none of them is the browser’s', async () => {
  const { b, wb } = await start();
  const NATIVE = { ArrowUp: 126, ArrowDown: 125, BracketLeft: 33, BracketRight: 30, KeyO: 31, KeyT: 17, Comma: 43, Period: 47, Backslash: 42, Slash: 44 };
  const VK = { ArrowUp: 38, ArrowDown: 40, BracketLeft: 219, BracketRight: 221, KeyO: 79, KeyT: 84, Comma: 188, Period: 190, Backslash: 220, Slash: 191 };
  const CH = { BracketLeft: 'х', BracketRight: 'ъ', KeyO: 'Щ', KeyT: 'Е', Comma: 'Б', Period: 'Ю', Backslash: '/', Slash: '.' }; // (A Russian layout.)
  const press = async (code, modifiers) => {
    const o = { key: CH[code] || code, code, windowsVirtualKeyCode: VK[code], nativeVirtualKeyCode: process.platform === 'darwin' ? NATIVE[code] : VK[code], modifiers };
    for (const type of ['rawKeyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, ...o });
  };
  const ALT = 1, SHIFT = 8;
  try {
    const ids = [];
    for (const what of ['edit one', 'edit two']) {
      await press('KeyO', MOD | SHIFT);
      await wb.waitFor(`ST.current === '' && document.activeElement?.id === 'st-input'`);
      await say(wb, what);
      await wb.waitFor(`!!ST.current && ${text('#st-feed')}.includes('Edited.')`, 30000);
      ids.push(await wb.eval('ST.current'));
    }
    const shown = (id) => wb.waitFor(`ST.current === ${JSON.stringify(id)}`, 5000);
    const list = await wb.eval(`[...document.querySelectorAll('#st-task-list [data-term]')].map((e) => e.dataset.term)`);
    assert.deepEqual([...list].sort(), [...ids].sort());
    // Down stops at the last one, up at the first; also with words in the field.
    await click(wb, '#st-input'); await type(wb, 'half a thought');
    await press('ArrowDown', ALT); await press('ArrowDown', ALT); await shown(list[1]);
    await press('ArrowUp', ALT); await shown(list[0]);
    await press('ArrowUp', ALT); await shown(list[0]);
    // Back and forward.
    await press('BracketLeft', MOD); await shown(list[1]);
    await press('BracketRight', MOD); await shown(list[0]);
    // The panel: opens, its tabs both ways, the whole width and back.
    await press('Period', MOD | SHIFT);
    await wb.waitFor(`!!STP.tab`);
    const tab = await wb.eval('STP.tab');
    await press('Period', MOD | SHIFT); await wb.waitFor(`STP.tab !== ${JSON.stringify(tab)}`);
    await press('Comma', MOD | SHIFT); await wb.waitFor(`STP.tab === ${JSON.stringify(tab)}`);
    await press('Backslash', MOD | SHIFT); await wb.waitFor(`document.querySelector('#studio').classList.contains('st-panel-wide')`);
    await press('Backslash', MOD | SHIFT); await wb.waitFor(`!document.querySelector('#studio').classList.contains('st-panel-wide')`);
    // Deleted, and back at once.
    await wb.eval(`stTaskDelete(${JSON.stringify(list[0])})`);
    await wb.waitFor(`document.querySelectorAll('#st-task-list [data-term]').length === 1 && !!document.querySelector('.st-undo-toast.show')`);
    await press('KeyT', MOD | SHIFT);
    await wb.waitFor(`document.querySelectorAll('#st-task-list [data-term]').length === 2`);
    // The list of commands names the keys; the browser takes none of them.
    await press('Slash', MOD | ALT);
    await wb.waitFor(`!!document.querySelector('#st-commands')`);
    await shot(wb, 'keys');
    const named = await wb.eval(`[...document.querySelectorAll('#st-commands kbd')].map((e) => e.textContent)`);
    assert.ok(named.length >= 12, named.join(' '));
    assert.ok(!named.some((k) => ['⌥⌘↑', '⌥⌘↓', '⇧⌘M', 'Ctrl+Alt+↑', 'Ctrl+Alt+↓', 'Ctrl+Shift+M'].includes(k)), named.join(' '));
    assert.equal(await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url.startsWith('chrome://workbench') ?? true`), true);
  } finally { await b.close(); }
});
