// Workbench 1.8: ⇧⌘T (Ctrl+Shift+T off the Mac) reopens the chat closed last, with real key presses
// through AppKit and the browser (the browser's own ⇧⌘T reopens a closed tab everywhere else).
// A chat closed by hand says so in a toast with "Reopen"; for a minute its program goes on out of
// sight and comes back as it was; after that its session is started again (`claude --resume`) under
// its name, in its place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CMD = 1 << 20, SHIFT = 1 << 17;
const KEY_T = 17; // Mac key code

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-reopen-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  return { project, bin, cleanup: () => { for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true }); } };
}

async function openWorkbench(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) await wb.eval(`document.querySelector('#open-folder').click()`);
  await wb.waitFor('!!S.project');
  return wb;
}

async function startSession(wb, name) {
  const id = await wb.eval(`launch('claude').then((t) => t.id)`);
  await wb.waitFor(`(() => { const t = S.terms.find((x) => x.id === ${JSON.stringify(id)}); return t && termName(t) === ${JSON.stringify(name)}; })()`, 15000);
  return id;
}

// A real mouse click in the Workbench page (rows show their ⋯ on hover).
async function click(wb, expr) {
  const at = () => wb.waitFor(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  let p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await sleep(120);
  p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

const rowOf = (id) => `document.querySelector('#chats-view .chat-row[data-term=${JSON.stringify(id)}]')`;
const rowNames = `[...document.querySelectorAll('#chats-view .chat-row')].map((r) => r.querySelector('.chat-name').textContent)`;
const termText = (id) => `(() => { const t = S.terms.find((x) => x.id === ${JSON.stringify(id)}); if (!t) return ''; const b = t.xterm.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) s += b.getLine(i).translateToString(true) + '\\n'; return s; })()`;
const toasts = `[...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent)`;
const browserTabs = `${SB}.querySelectorAll('meridian-tab-row').length`;

async function closeFromMenu(wb, id) {
  await click(wb, `${rowOf(id)}?.querySelector('.chat-more')`);
  await wb.waitFor(`!!document.querySelector('.chat-menu')`);
  await click(wb, `[...document.querySelectorAll('.chat-menu .chat-menu-item')].find((b) => b.querySelector('.cm-label').textContent === 'Close')`);
}

test('⇧⌘T reopens the chat closed last: the same terminal within a minute, its resumed session after; a toast with Reopen', async () => {
  const f = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${f.project}`, `--meridian-agents-path=${f.bin}`, '--meridian-no-notify', '--meridian-test-keys'] });
  const press = () => b.shortcut(KEY_T, 'T', CMD | SHIFT);
  let wb;
  try {
    wb = await openWorkbench(b);
    const a = await startSession(wb, 'Alpha');
    const bb = await startSession(wb, 'Beta');
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(a)}, 'answer hello from alpha\\r'); return true; })()`);
    await wb.waitFor(`${termText(a)}.includes('OK answer hello from alpha')`, 10000);
    const tabs = await b.eval(browserTabs);

    // Closed from its ⋯ menu: no "Stop?" question, gone from the list, a toast says how to get it back.
    await closeFromMenu(wb, a);
    await wb.waitFor(`!${rowOf(a)}`);
    assert.equal(await wb.eval(`document.querySelector('#modal-overlay').hidden`), true, 'nothing to confirm');
    assert.deepEqual(await wb.eval(rowNames), ['Beta']);
    const mac = process.platform === 'darwin';
    await wb.waitFor(`${toasts}.includes(${JSON.stringify(`Closed “Alpha”. ${mac ? '⇧⌘T' : 'Ctrl+Shift+T'} brings it back.Reopen`)})`);
    // Its program goes on out of sight.
    assert.ok((await wb.eval(`window.workbench.ptyList().then((l) => l.map((x) => x.id))`)).includes(a));

    // ⇧⌘T: the same terminal, in its place, with what it had; the browser reopens no tab.
    await press();
    await wb.waitFor(`!!${rowOf(a)}`, 10000);
    assert.deepEqual(await wb.eval(rowNames), ['Alpha', 'Beta']);
    assert.equal(await wb.eval('S.activeTerm.id'), a);
    assert.ok((await wb.eval(termText(a))).includes('OK answer hello from alpha'), 'its history');
    await wb.waitFor(`${toasts}.includes('“Alpha” is back, with its history')`);
    await sleep(500);
    assert.equal(await b.eval(browserTabs), tabs, 'no browser tab reopened');
    // Still alive: it answers.
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(a)}, 'again\\r'); return true; })()`);
    await wb.waitFor(`${termText(a)}.includes('OK again')`, 10000);

    // Closed again (its × on the strip) and kept for less than a moment: its program stops, and ⇧⌘T
    // starts its session again, resumed, under its name, in its place.
    const sid = await wb.eval(`S.terms.find((t) => t.id === ${JSON.stringify(a)}).sessionId`);
    assert.ok(sid);
    await wb.eval('(() => { REOPEN.keepMs = 800; return true; })()');
    await click(wb, `[...document.querySelectorAll('#term-tab-list .ttab')][0]?.querySelector('.tab-close')`);
    await wb.waitFor(`!${rowOf(a)}`);
    await wb.waitFor(`window.workbench.ptyList().then((l) => !l.some((x) => x.id === ${JSON.stringify(a)}))`, 10000);
    await press();
    await wb.waitFor(`document.querySelectorAll('#chats-view .chat-row').length === 2`, 15000);
    const back = await wb.eval(`(() => { const t = S.terms[0]; return { id: t.id, name: termName(t), resumed: t.restoredFrom || '' }; })()`);
    assert.notEqual(back.id, a, 'a new terminal');
    assert.equal(back.name, 'Alpha');
    assert.equal(back.resumed, sid, 'its session resumed');
    assert.deepEqual(await wb.eval(rowNames), ['Alpha', 'Beta']);

    // Nothing left to reopen: the Workbench leaves ⇧⌘T to the browser (its last closed tab).
    await press();
    await sleep(800);
    assert.equal(await wb.eval(`document.querySelectorAll('#chats-view .chat-row').length`), 2);
  } finally {
    wb?.close();
    await b.close();
    f.cleanup();
  }
});
