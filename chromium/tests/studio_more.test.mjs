// Studio's other screens: a chat's overview, every command (⇧⌘P), a question on the side, a second chat
// beside, Studio's settings, automations. A stand-in Claude Code answers: nothing reaches a real AI.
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
if (args[0] === 'plugin') {
  const home = process.env.HOME, state = path.join(home, 'plugins.json');
  const on = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : { 'lint@official': true };
  fs.appendFileSync(path.join(home, 'plugin-calls'), args.join(' ') + '\n');
  if (args[1] === 'list') out({ installed: Object.entries(on).map(([id, enabled]) => ({ id, version: '1.0.0', scope: 'user', enabled })), available: [{ pluginId: 'lint@official', name: 'lint', description: 'Finds slips', marketplaceName: 'official' }, { pluginId: 'maps@official', name: 'maps', description: 'Draws maps', marketplaceName: 'official' }, { pluginId: 'odd@other', name: 'odd', description: 'Wants a command', marketplaceName: 'other' }] });
  else if (args[2].startsWith('odd')) { process.stderr.write('This plugin runs a command: confirm it'); process.exit(1); }
  else { if (args[1] === 'uninstall') delete on[args[2]]; else on[args[2]] = args[1] !== 'disable'; fs.writeFileSync(state, JSON.stringify(on)); }
  process.exit(0);
}
if (args.includes('-p')) {
  let q = ''; process.stdin.on('data', (d) => { q += d; }); process.stdin.on('end', () => {
    fs.appendFileSync(path.join(process.env.HOME, 'asides.jsonl'), JSON.stringify({ args, q }) + '\n');
    const text = q.includes('every Friday') ? '{"name":"Friday notes","prompt":"Write the week up","every":"week","day":5,"at":"17:30"}' : 'It is about the **cart**.';
    out({ type: 'system', subtype: 'init', session_id: 'side' });
    out({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
    out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: 'side' });
  });
} else {
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const sid = path.basename(cwd) + '-' + process.pid;
fs.appendFileSync(path.join(cwd, '.models'), JSON.stringify(args.includes('--model') ? args[args.indexOf('--model') + 1] : '') + '\n');
const tdir = path.join(cwd, '.transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, sid + '.jsonl'); fs.writeFileSync(tpath, '');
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
async function shot(wb, name) {
  if (!process.env.MERIDIAN_SHOTS) return;
  fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
  for (const value of ['light', 'dark']) {
    await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await sleep(350);
    const r = await Promise.race([wb.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(4000).then(() => null)]);
    if (r?.data) fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `${name}-${value}.png`), Buffer.from(r.data, 'base64'));
  }
  await wb.cdp.send('Emulation.setEmulatedMedia', { features: [] });
}
const lines = (f) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
const has = (sel, words) => `(document.querySelector(${JSON.stringify(sel)})?.innerText || '').includes(${JSON.stringify(words)})`;
const MOD = process.platform === 'darwin' ? 4 : 2;

test('Studio: overview, commands, a side question, two chats, settings, automations', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-more-')));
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
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    await click(wb, '#open-folder');
    await wb.waitFor(`S.project?.root === ${JSON.stringify(repo)}`, 15000);
    await click(wb, '#st-switch-dock [data-view="studio"]');
    await wb.waitFor(has('.st-hello h2', 'shop'), 15000);
    await say(wb, 'First job');
    await wb.waitFor(has('#st-feed', 'Did: First job'), 25000);
    const first = await wb.eval('ST.current');

    // The overview: what this chat made. Nothing opened by itself before the click.
    assert.equal(await wb.eval(`ST.el.classList.contains('st-panel-open')`), false);
    await wb.eval(`stPanel('over')`);
    await wb.waitFor(has('#st-pbody', 'notes.md'), 5000);
    await shot(wb, 'overview');

    // Every command: found by a word, run by Enter; Esc closes.
    await key(wb, 'P', 'KeyP', 80, MOD | 8);
    await wb.waitFor(`document.activeElement?.closest('#st-commands')`, 5000);
    await shot(wb, 'commands');
    await type(wb, 'automations');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`document.querySelector('#st-autos')`, 5000);
    assert.equal(await wb.eval(`!!document.querySelector('#st-commands')`), false);

    // An automation: made, run now in a chat of its own, its run kept; the person's chat stays.
    await click(wb, '[data-au="add"]');
    await wb.waitFor(`document.activeElement?.name === 'name'`, 15000);
    await type(wb, 'Morning');
    await click(wb, '[name="prompt"]');
    await type(wb, 'Summarise yesterday');
    await shot(wb, 'automation-form');
    await wb.eval(`(() => { const e = document.querySelector('[data-au-form] [name="llm"]'); e.value = 'haiku'; return true; })()`);
    await click(wb, '[data-au-form] .st-btn.pri');
    await wb.waitFor(has('.st-au-card', 'Morning'), 5000);
    await click(wb, '[data-au="run"]');
    await wb.waitFor(`(document.querySelectorAll('.st-au-card [data-au="open"]:not([disabled])').length === 1)`, 40000);
    await shot(wb, 'automations');
    assert.deepEqual(lines(path.join(repo, '.prompts')), ['First job', 'Summarise yesterday']);
    assert.equal(await wb.eval('ST.current'), first);
    assert.equal(JSON.parse(fs.readFileSync(path.join(repo, '.models'), 'utf8').trim().split('\n').at(-1)), 'haiku', 'its own model');
    // Due by the clock: once, in the same chat.
    // (Not while its last run still works: that one is skipped as busy. Its id comes before it's done.)
    await wb.waitFor(`(() => { const id = JSON.parse(localStorage.getItem('wb.studioAutomations'))[0].session, t = S.terms.find((x) => stSession(x) === id); return !!t && !['work', 'needs'].includes(stStatus(t)); })()`, 20000);
    await wb.eval(`(() => { const l = JSON.parse(localStorage.getItem('wb.studioAutomations')); l[0].next = Date.now() - 1000; localStorage.setItem('wb.studioAutomations', JSON.stringify(l)); })()`);
    await wb.eval('Promise.all([stAutoTick(), stAutoTick()]).then(() => true)');
    await wb.waitFor(`JSON.parse(localStorage.getItem('wb.studioAutomations'))[0].runs.length === 2`, 20000);
    assert.notEqual(await wb.eval(`JSON.parse(localStorage.getItem('wb.studioAutomations'))[0].runs[0].state`), 'busy');
    for (let i = 0; i < 40 && lines(path.join(repo, '.prompts')).length < 3; i++) await sleep(250);
    await sleep(1500);
    assert.deepEqual(lines(path.join(repo, '.prompts')), ['First job', 'Summarise yesterday', 'Summarise yesterday']);
    assert.equal(await wb.eval(`new Set(JSON.parse(localStorage.getItem('wb.studioAutomations'))[0].runs.map((r) => r.session)).size`), 1);
    assert.ok(await wb.eval(`JSON.parse(localStorage.getItem('wb.studioAutomations'))[0].next > Date.now()`));
    // Said in words: the form comes filled in, nothing is saved before the person does.
    await click(wb, '[data-au-say] input');
    await type(wb, 'every Friday evening write the week up');
    await click(wb, '[data-au-say] .st-btn');
    await wb.waitFor(`document.querySelector('[data-au-form] [name="name"]')?.value === 'Friday notes'`, 30000);
    assert.deepEqual(await wb.eval(`(() => { const f = document.querySelector('[data-au-form]'); return [f.every.value, f.day.value, f.at.value, f.prompt.value]; })()`), ['week', '5', '17:30', 'Write the week up']);
    assert.equal(await wb.eval(`JSON.parse(localStorage.getItem('wb.studioAutomations')).length`), 1);
    await click(wb, '[data-au-form] [data-au="cancel"]');
    await click(wb, '[data-au="close"]');
    await wb.waitFor(`!document.querySelector('#st-autos')`, 5000);

    // A question on the side: the chat's words go with it, the agent gets nothing.
    await click(wb, '[data-pmore]');
    await click(wb, '[data-more="aside"]');
    await wb.waitFor(`document.activeElement?.closest('[data-asform]')`, 5000);
    await type(wb, 'What is it about?');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(has('#st-pbody', 'It is about the cart.'), 30000);
    await shot(wb, 'aside');
    const asked = lines(path.join(home, 'asides.jsonl')).at(-1);
    for (const s of ['First job', 'What is it about?']) assert.ok(asked.q.includes(s), s);
    assert.equal(asked.args[asked.args.indexOf('--tools') + 1], '');
    assert.equal(lines(path.join(repo, '.prompts')).length, 3);

    // The other chat beside: written to from there; then they change places.
    await click(wb, '[data-pmore]');
    await click(wb, '[data-more="side"]');
    await click(wb, '#st-pbody [data-side]');
    await wb.waitFor(has('#st-pbody', 'Did: Summarise yesterday'), 10000);
    await click(wb, '[data-sideform] textarea');
    await type(wb, 'Hello beside');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(has('#st-pbody', 'Did: Hello beside'), 15000);
    assert.equal(await wb.eval(has('#st-feed', 'Hello beside')), false);
    await shot(wb, 'beside');
    // Under the first chat, and back.
    const at = (sel) => wb.eval(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    await click(wb, '[data-sideplace]');
    let [top, low] = [await at('.st-chat'), await at('.st-stage')];
    assert.ok(low.y >= top.y + top.h - 2 && low.h > 100 && Math.abs(low.x - top.x) < 2 && Math.abs(low.w - top.w) < 3, JSON.stringify([top, low]));
    await shot(wb, 'below');
    await click(wb, '[data-sideplace]');
    [top, low] = [await at('.st-chat'), await at('.st-stage')];
    assert.ok(low.x >= top.x + top.w - 2, JSON.stringify([top, low]));
    await click(wb, '[data-sidemain]');
    await wb.waitFor(has('#st-feed', 'Did: Hello beside'), 5000);
    await wb.waitFor(has('#st-pbody', 'Did: First job'), 5000);
    await wb.eval(`stPanel('')`);

    // A working shell in the panel, then two; back in the Workbench they are where they were.
    await wb.eval(`stPanel('term')`);
    await click(wb, '[data-stt-add]');
    await wb.waitFor(`STT.placed.length === 1 && STT.placed[0].el.closest('#st-pt-host') && STT.placed[0].xterm.cols > 20`, 15000);
    await wb.waitFor(`document.activeElement?.closest('#st-pt-host')`, 5000);
    await sleep(800);
    // (On Windows the shell is cmd: no $((…)) there; `call` reads %n% after set has made it.)
    await type(wb, process.platform === 'win32' ? 'set /a n=40+2 >nul && call echo two-%n%' : 'echo two-$((40+2))');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`stScreen(STT.placed[0], 60).includes('two-42')`, 15000);
    await click(wb, '[data-stt-split]');
    await wb.waitFor(`STT.placed.length === 2 && STT.placed.every((x) => x.el.offsetWidth > 100)`, 15000);
    await shot(wb, 'terminals');
    await wb.eval(`stShow('workbench')`);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-pt-host .term').length`), 0);
    await wb.eval(`stShow('studio')`);
    await wb.waitFor(`STT.placed.length === 2`, 5000);
    await click(wb, '.st-pt-x');
    await wb.waitFor(`document.querySelectorAll('.st-pt-tab').length === 1`, 5000);
    await wb.eval(`stPanel('')`);

    // Settings: Enter makes a new line once ⌘↵ sends.
    await click(wb, '#st-prefs-btn');
    await click(wb, '[data-pref="send"][data-v="mod"]');
    await wb.waitFor(`document.querySelector('.st-ps-project h3')`, 10000);
    // The project's rules and variables: made here, their values never shown.
    await click(wb, '[data-part="rules"] summary');
    await click(wb, '[data-mkrules]');
    await wb.waitFor(`['CLAUDE.md', 'AGENTS.md'].every((f) => document.querySelector('[data-rule="' + f + '"]'))`, 10000);
    await click(wb, '[data-part="vars"] summary');
    await click(wb, '[data-var=""]');
    await wb.waitFor(`document.activeElement?.id === 'sec-name'`, 5000);
    await type(wb, 'SHOP_KEY');
    await click(wb, '#sec-value');
    await type(wb, 'cart-value-9');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(has('[data-part="vars"]', 'SHOP_KEY'), 10000);
    assert.equal(await wb.eval(`document.querySelector('#st-prefs').innerHTML.includes('cart-value-9')`), false);
    await shot(wb, 'settings');
    await click(wb, '[data-rule="AGENTS.md"]');
    await wb.waitFor(`!document.querySelector('#st-prefs') && STP.tab === 'files' && stfPlace().active === 'AGENTS.md' && stfPlace().tabs.find((x) => x.rel === 'AGENTS.md').state === 'text'`, 10000);
    await wb.eval(`stPanel('')`);
    await click(wb, '#st-prefs-btn');
    await wb.waitFor(`document.querySelector('[data-plugins]')`, 10000);
    // Plugins: found, asked about, installed, switched off; one that wants a command run isn't.
    await click(wb, '[data-plugins]');
    await wb.waitFor(has('#st-plugins', 'Draws maps'), 30000);
    await type(wb, 'map');
    await wb.waitFor(`document.querySelectorAll('.st-pg-row').length === 1`, 5000);
    await shot(wb, 'plugins');
    await click(wb, '[data-pg="install"][data-id="maps@official"]');
    await wb.waitFor(`[...document.querySelectorAll('button')].some((x) => x.offsetWidth && x.closest('.modal, dialog, .overlay, #modal') && x.innerText === 'Install')`, 5000);
    assert.equal(lines(path.join(home, 'plugins.json')).length, 0, 'asked first');
    await wb.eval(`[...document.querySelectorAll('button')].find((x) => x.offsetWidth && x.closest('.modal, dialog, .overlay, #modal') && x.innerText === 'Install').click()`);
    await click(wb, '[data-pg="disable"][data-id="maps@official"]');
    await wb.waitFor(`document.querySelector('[data-pg="enable"][data-id="maps@official"]')`, 20000);
    assert.ok(!fs.readFileSync(path.join(home, 'plugin-calls'), 'utf8').includes('--yes'));
    await wb.waitFor(`typeof wb.studioPlugins === 'function'`);
    assert.match(await wb.eval(`wb.studioPlugins('install', '--yes').then(() => 'ran', (e) => e.message)`), /Not a plugin/);
    assert.match(await wb.eval(`wb.studioPlugins('install', 'odd@other').then(() => 'ran', (e) => e.message)`), /runs a command/);
    assert.equal(await wb.eval(`wb.studioAwake(true).then(() => wb.studioAwake(false))`), true);
    await click(wb, '[data-pg="back"]');
    await key(wb, 'Escape', 'Escape', 27);
    await wb.waitFor(`!document.querySelector('#st-prefs')`, 5000);
    const before = lines(path.join(repo, '.prompts')).length;
    await click(wb, '#st-input');
    await type(wb, 'By the other key');
    await key(wb, 'Enter', 'Enter', 13);
    await sleep(600);
    assert.equal(lines(path.join(repo, '.prompts')).length, before);
    await key(wb, 'Enter', 'Enter', 13, MOD);
    await wb.waitFor(has('#st-feed', 'Did: By the other key'), 15000);

    // ⌘F: the browser's search gets the whole conversation, the agent's steps unfolded.
    const steps = `document.querySelectorAll('#st-feed details:not([open]), #st-feed [aria-expanded="false"]').length`;
    const folded = await wb.eval(steps);
    await key(wb, 'f', 'KeyF', 70, MOD);
    await wb.waitFor(`stTask(stCurrent()).findAll === true && stTask(stCurrent()).shownTurns === Infinity && ${steps} < ${folded || 1}`, 5000);

    // A past chat deleted: asked first, its record in the Trash, not in the list any more.
    const slug = repo.replace(/[^a-zA-Z0-9]/g, '-');
    const past = path.join(home, '.claude', 'projects', slug); fs.mkdirSync(past, { recursive: true });
    fs.writeFileSync(path.join(past, 'old-chat-zz.jsonl'), JSON.stringify({ type: 'user', message: { role: 'user', content: 'An old one' }, sessionId: 'old-chat-zz' }) + '\n');
    await click(wb, '#st-past');
    await wb.waitFor(has('#st-past-menu', 'An old one'), 10000);
    await wb.eval(`document.querySelector('[data-pastdel="old-chat-zz"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    await wb.waitFor(`[...document.querySelectorAll('button')].some((x) => x.offsetWidth && x.innerText === 'Delete' && x.closest('.modal, dialog, .overlay, #modal'))`, 5000);
    assert.ok(fs.existsSync(path.join(past, 'old-chat-zz.jsonl')));
    await wb.eval(`[...document.querySelectorAll('button')].find((x) => x.offsetWidth && x.innerText === 'Delete' && x.closest('.modal, dialog, .overlay, #modal')).click()`);
    for (let i = 0; i < 100 && fs.existsSync(path.join(past, 'old-chat-zz.jsonl')); i++) await sleep(100);
    assert.equal(fs.existsSync(path.join(past, 'old-chat-zz.jsonl')), false);
    fs.rmSync(path.join(os.homedir(), '.Trash', 'old-chat-zz.jsonl'), { force: true });
  } catch (e) {
    // What was on screen when it stopped.
    const wb = await b.page('chrome://workbench').catch(() => null);
    const seen = await wb?.eval(`JSON.stringify({ input: document.querySelector('#st-input')?.value, sending: ST.sending, asked: document.querySelector('dialog[open], .modal, .sheet')?.innerText, feed: document.querySelector('#st-feed')?.innerText, panel: document.querySelector('#st-pbody')?.innerText, toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText), terms: S.terms.map((t) => [t.kind, t.sessionId, String(t.exited), stStatus(t), stScreen(t, 12)]) })`).catch((x) => String(x));
    console.log(`# seen: ${String(seen).slice(0, 1500)}`);
    throw e;
  } finally {
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
