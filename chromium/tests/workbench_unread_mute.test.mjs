// Workbench 1.8: Unread and Mute in the Chats list. A chat that finishes a turn or starts waiting while
// another chat is on screen gets a blue dot and a bold name until it is opened; its ⋯ menu has
// "Mark as Unread" / "Mark as Read". "Mute": no notifications, not counted on the app icon or in the
// Workbench's mark, a grey dot and 🔕 by the name. Both stay after the Workbench tab is closed and
// opened again (the chat's meta, kept with the running session).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { READ_LINES, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in Claude Code (Alpha, Beta…): `prompt` starts a turn, `stop` ends it, `perm` asks to run
// `dotnet test` (a permission prompt), an empty line answers it and ends the turn.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execSync, spawn } = require('child_process');
${READ_LINES}
const args = process.argv;
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const cwd = process.cwd();
const here = __dirname;
const counter = path.join(here, 'count');
const n = fs.existsSync(counter) ? parseInt(fs.readFileSync(counter, 'utf8'), 10) : 0;
fs.writeFileSync(counter, String(n + 1));
const name = ['Alpha', 'Beta', 'Gamma', 'Delta'][n % 4];
const sid = crypto.randomUUID();
const env = { ...process.env, HOME: path.join(here, 'home') };
delete env.CLAUDE_CONFIG_DIR;
function hook(event, fields = {}) {
  for (const entry of settings.hooks[event] || []) {
    for (const h of entry.hooks) {
      const data = JSON.stringify({ hook_event_name: event, session_id: sid, cwd, ...fields });
      if (event === 'PermissionRequest') { const p = spawn(h.command, { shell: true, stdio: ['pipe', 'ignore', 'inherit'], env }); p.stdin.end(data); }
      else { try { execSync(h.command, { input: data, stdio: ['pipe', 'inherit', 'inherit'], env }); } catch {} }
    }
  }
}
function status() {
  const st = { session_id: sid, session_name: name, model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, workspace: { project_dir: cwd, current_dir: cwd },
    context_window: { context_window_size: 200000, used_percentage: 12 } };
  try { execSync(settings.statusLine.command, { input: JSON.stringify(st), stdio: 'pipe', env }); } catch {}
}
hook('SessionStart', { model: 'claude-opus-5-5', source: 'startup' });
status();
process.stdout.write('READY ' + name + '\\n');
readLines((line) => {
  const cmd = line.trim();
  if (cmd === 'prompt') { hook('UserPromptSubmit'); hook('PreToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'npm run e2e' } }); }
  else if (cmd === 'stop') { hook('PostToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: {} }); hook('Stop'); }
  else if (cmd === 'perm') {
    hook('UserPromptSubmit');
    hook('PreToolUse', { tool_name: 'Bash', tool_use_id: 't2', tool_input: { command: 'dotnet test' } });
    hook('PermissionRequest', { tool_name: 'Bash', tool_use_id: 't2', tool_input: { command: 'dotnet test' } });
  } else if (cmd === '') { hook('PostToolUse', { tool_name: 'Bash', tool_use_id: 't2', tool_input: {} }); hook('Stop'); }
  status();
  process.stdout.write('OK ' + cmd + '\\n');
});
`;

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-unread-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  return { project, bin, cleanup: () => { for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true }); } };
}

// A real mouse click in the Workbench page, at the element's centre.
// Moved over it first (rows show their ⋯ on hover), aimed again once things settle.
async function click(wb, expr) {
  const at = () => wb.waitFor(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  let p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await sleep(120);
  p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

async function openWorkbench(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) await click(wb, `document.querySelector('#open-folder')`);
  await wb.waitFor('!!S.project');
  return wb;
}

async function closeWorkbenchTab(b) {
  const list = await (await fetch(`${b.base}/json/list`)).json();
  for (const t of list.filter((x) => x.type === 'page' && x.url.startsWith('chrome://workbench'))) await fetch(`${b.base}/json/close/${t.id}`);
  for (let i = 0; i < 50; i++) {
    const left = (await (await fetch(`${b.base}/json/list`)).json()).filter((x) => x.type === 'page' && x.url.startsWith('chrome://workbench'));
    if (!left.length) return;
    await sleep(100);
  }
  throw new Error('the Workbench tab did not close');
}

async function startSession(wb, name) {
  const id = await wb.eval(`launch('claude').then((t) => t.id)`);
  await wb.waitFor(`(() => { const t = S.terms.find((x) => x.id === ${JSON.stringify(id)}); return t && termName(t) === ${JSON.stringify(name)}; })()`, 15000);
  return id;
}

// What the agent does on its side (its hooks): a line into its terminal.
const agent = (wb, id, text) => wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(id)}, ${JSON.stringify(text + '\r')}); return true; })()`);
const row = (id) => `document.querySelector('#chats-view .chat-row[data-term=${JSON.stringify(id)}]')`;
const look = (wb, id) => wb.eval(`(() => { const r = ${row(id)}; if (!r) return null; const dot = r.querySelector('.chat-unread-dot');
  return { unread: r.classList.contains('unread'), dot: dot ? getComputedStyle(dot).backgroundColor : '', bold: getComputedStyle(r.querySelector('.chat-name')).fontWeight,
    bell: r.querySelector('.chat-bell')?.textContent || '' }; })()`);
const menuItems = (wb) => wb.eval(`[...document.querySelectorAll('.chat-menu .chat-menu-item .cm-label')].map((e) => e.textContent)`);
async function menuPick(wb, id, label) {
  await click(wb, `${row(id)}.querySelector('.chat-more')`);
  await wb.waitFor(`!!document.querySelector('.chat-menu')`);
  const items = await menuItems(wb);
  assert.ok(items.includes(label), `the ⋯ menu has “${label}”: ${items.join(' · ')}`);
  await click(wb, `[...document.querySelectorAll('.chat-menu .chat-menu-item')].find((b) => b.querySelector('.cm-label').textContent === ${JSON.stringify(label)})`);
  await wb.waitFor(`!document.querySelector('.chat-menu')`);
}
const wbRow = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.url.startsWith('chrome://workbench'))`;
const badgeText = `(() => { const b = ${wbRow}?.shadowRoot.querySelector('.wb-badge'); return b ? b.dataset.kind + ':' + b.textContent.trim() : 'none'; })()`;

test('Unread: a chat done or waiting out of sight has a blue dot and bold name until opened; Mark as Unread / Read; Mute: no notifications, no count, grey dot and 🔕; both survive the Workbench tab closing', async () => {
  const f = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${f.project}`, `--meridian-agents-path=${f.bin}`, '--meridian-no-notify'] });
  const mission = () => b.eval('app.$.tabstrip.handler_.getMissionState().then(({snapshotJson}) => JSON.parse(snapshotJson))');
  let wb;
  try {
    wb = await openWorkbench(b);
    const a = await startSession(wb, 'Alpha');
    const bb = await startSession(wb, 'Beta');
    await wb.waitFor(`document.querySelectorAll('#chats-view .chat-row').length === 2`);
    // Alpha on screen (a click on its row).
    await click(wb, row(a));
    await wb.waitFor(`S.activeTerm.id === ${JSON.stringify(a)}`);
    assert.deepEqual(await look(wb, bb), { unread: false, dot: '', bold: '400', bell: '' });

    // Beta finishes a turn while Alpha is on screen: unread — a blue dot and a bold name.
    await agent(wb, bb, 'prompt');
    await wb.waitFor(`${row(bb)}?.dataset.state === 'working'`, 10000);
    await agent(wb, bb, 'stop');
    await wb.waitFor(`${row(bb)}?.classList.contains('unread')`, 10000);
    const unread = await look(wb, bb);
    assert.equal(unread.bold, '700');
    // The blue of the theme it is in (--ss-blue), light or dark.
    const blue = await wb.eval(`(() => { const e = document.createElement('i'); e.style.color = 'var(--ss-blue)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; })()`);
    assert.equal(unread.dot, blue, 'blue');
    assert.equal((await look(wb, a)).unread, false, 'the chat on screen is not unread');

    // Opened: read.
    await click(wb, row(bb));
    await wb.waitFor(`!${row(bb)}.classList.contains('unread')`);
    assert.equal((await look(wb, bb)).dot, '');

    // Mark as Unread from its ⋯ menu (it stays unread while on screen), then Mark as Read.
    await menuPick(wb, bb, 'Mark as Unread');
    await wb.waitFor(`${row(bb)}.classList.contains('unread')`);
    await sleep(600);
    assert.equal((await look(wb, bb)).unread, true, 'stays unread while on screen');
    await menuPick(wb, bb, 'Mark as Read');
    await wb.waitFor(`!${row(bb)}.classList.contains('unread')`);
    // Mark as Unread on Beta, then Alpha opened and Beta opened again: read.
    await menuPick(wb, bb, 'Mark as Unread');
    await click(wb, row(a));
    await wb.waitFor(`S.activeTerm.id === ${JSON.stringify(a)}`);
    assert.equal((await look(wb, bb)).unread, true);
    await click(wb, row(bb));
    await wb.waitFor(`!${row(bb)}.classList.contains('unread')`);

    // Mute Alpha (Beta on screen): a toast says what it means, 🔕 by its name.
    await menuPick(wb, a, 'Mute');
    await wb.waitFor(`[...document.querySelectorAll('#toasts .toast')].some((t) => t.textContent === '“Alpha” is muted: no notifications, sounds or count on the icon')`);
    assert.equal((await look(wb, a)).bell, '🔕');
    // Alpha asks for permission out of sight: unread with a grey dot, but no notification, nothing on
    // the app icon (Mission Control's waiting count) and no mark on the Workbench's sidebar row.
    const before = (await mission()).notified.length;
    await agent(wb, a, 'perm');
    await wb.waitFor(`${row(a)}?.dataset.state === 'needs'`, 10000);
    await wb.waitFor(`${row(a)}.classList.contains('unread')`);
    const muted = await look(wb, a);
    assert.doesNotMatch(muted.dot, /rgb\((47, 123, 246|75, 143, 248)\)/, 'not blue');
    assert.equal(muted.bell, '🔕');
    await sleep(800);
    let s = await mission();
    assert.equal(s.counts.waiting, 0, 'not counted on the app icon');
    assert.equal(s.notified.length, before, 'no notification');
    assert.equal(await b.eval(badgeText), 'none', 'no mark on the Workbench row');
    // The same from Beta, not muted: counted and notified.
    await agent(wb, bb, 'perm');
    await b.waitFor(`${badgeText} === 'permission:1'`, 10000);
    for (let i = 0; i < 50 && (await mission()).counts.waiting !== 1; i++) await sleep(100);
    s = await mission();
    assert.equal(s.counts.waiting, 1);
    assert.equal(s.notified.length, before + 1);
    // Its menu says Unmute now.
    await click(wb, `${row(a)}.querySelector('.chat-more')`);
    await wb.waitFor(`!!document.querySelector('.chat-menu')`);
    assert.ok((await menuItems(wb)).includes('Unmute'));
    await wb.eval(`(() => { chatMenuClose(); return true; })()`);

    // The Workbench tab closed and opened again: the chats come back unread and muted as they were.
    await wb.eval(`(() => { chatSetUnread(S.terms.find((t) => t.id === ${JSON.stringify(bb)}), true); return true; })()`);
    await wb.waitFor(`${row(bb)}.classList.contains('unread')`);
    await sleep(500);
    wb.close();
    await closeWorkbenchTab(b);
    wb = await openWorkbench(b);
    await wb.waitFor(`document.querySelectorAll('#chats-view .chat-row').length === 2`, 15000);
    await wb.waitFor(`!!${row(a)} && !!${row(bb)}`);
    assert.equal((await look(wb, a)).bell, '🔕', 'still muted');
    assert.equal(await wb.eval(`S.terms.find((t) => t.id === ${JSON.stringify(a)}).muted`), true);
    // Beta was unread and isn't the one shown now (the last terminal is): still unread.
    const shown = await wb.eval('S.activeTerm.id');
    if (shown !== bb) assert.equal((await look(wb, bb)).unread, true, 'still unread');
  } finally {
    wb?.close();
    await b.close();
    f.cleanup();
  }
});
