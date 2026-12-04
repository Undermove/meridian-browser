// Workbench 1.6: Jump to chat (⌘J, Ctrl+J off the Mac) and ⌘1…⌘9 (Ctrl+1…9), with real key presses
// through AppKit and the browser (the browser has these keys for Ask and its tabs everywhere else).
// Typing filters the chats; Enter opens the chosen one; when nothing matches, Enter starts a new Claude
// Code chat whose first message is what was typed; ⌘↩ does that at any time; Esc closes and gives the
// focus back. The Chats list shows ⌘1…⌘9 by the chats they switch to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const MAC = process.platform === 'darwin';
const CMD = 1 << 20; // ⌘ on the Mac, Ctrl elsewhere (harness shortcut())
const KEYS = { j: 38, 1: 18, 2: 19, 3: 20, 7: 26 }; // Mac key codes
const RETURN = 36, ESC = 53;

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-jump-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  return { project, bin };
}

async function openWorkbench(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
  await wb.eval(`document.querySelector('#open-folder').click()`);
  await wb.waitFor('!!S.project');
  return wb;
}

async function startSession(wb, name) {
  const id = await wb.eval(`launch('claude').then((t) => t.id)`);
  await wb.waitFor(`(() => { const t = S.terms.find((x) => x.id === ${JSON.stringify(id)}); return t && termName(t) === ${JSON.stringify(name)}; })()`, 15000);
  return id;
}

test('Jump to chat: ⌘J filters and opens a chat, starts a new one with the typed text; ⌘1…⌘9 switch chats', async () => {
  const { project, bin } = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-test-keys'] });
  const typed = (who) => { try { return fs.readFileSync(path.join(bin, `input-${who}.log`), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  // A key as a person presses it: a real NSEvent on the Mac; elsewhere a key into the Workbench page.
  const press = async (code, ch, mods = CMD) => {
    if (MAC) return b.eval(`app.$.tabstrip.handler_.testKeyPress(${code}, ${JSON.stringify(ch)}, ${mods})`);
    return b.shortcut(code, ch, mods);
  };
  let wb;
  try {
    wb = await openWorkbench(b);
    const alpha = await startSession(wb, 'Alpha');
    const beta = await startSession(wb, 'Beta');
    const gamma = await startSession(wb, 'Gamma');
    // The Chats list shows the keys.
    const mod = MAC ? '⌘' : 'Ctrl+';
    await wb.waitFor(`document.querySelectorAll('#chats-view .chat-row .chat-key').length === 3`);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#chats-view .chat-row')].map((r) => r.querySelector('.chat-key').textContent)`), [`${mod}1`, `${mod}2`, `${mod}3`]);
    assert.equal(await wb.eval(`S.activeTerm.id`), gamma);

    // ⌘1 from the terminal (focused, as after starting a chat): Alpha. ⌘2: Beta.
    await wb.eval(`(() => { document.querySelector('#term-host .xterm:not(.hidden) .xterm-helper-textarea, #term-host .xterm-helper-textarea')?.focus(); return true; })()`);
    await press(KEYS[1], '1');
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(alpha)}`);
    await press(KEYS[2], '2');
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(beta)}`);
    // The Workbench stays the active tab; the browser's ⌘1 (first tab) didn't run.
    assert.equal(await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url.startsWith('chrome://workbench')`), true);
    // ⌘7 with three chats isn't the Workbench's: nothing changes here.
    await press(KEYS[7], '7');
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await wb.eval(`S.activeTerm?.id`), beta);

    // ⌘J: the box, its field focused; Ask (the browser's ⌘J elsewhere) doesn't open.
    await press(KEYS.j, 'j');
    await wb.waitFor(`document.activeElement?.id === 'jump-q'`);
    assert.equal(await wb.eval(`document.querySelectorAll('#jump .jump-row').length`), 3);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#jump .jump-row .jump-name')].map((e) => e.textContent)`), ['Alpha', 'Beta', 'Gamma']);
    // Typing filters; Enter opens the one found.
    await wb.cdp.send('Input.insertText', { text: 'gam' });
    await wb.waitFor(`document.querySelectorAll('#jump .jump-row').length === 2`); // Gamma + "New Claude Code chat"
    assert.equal(await wb.eval(`document.querySelector('#jump .jump-row.sel .jump-name').textContent`), 'Gamma');
    assert.equal(await wb.eval(`document.querySelector('#jump .jump-new .jump-name').textContent`), 'New Claude Code chat: “gam”');
    await press(RETURN, '\r', 0);
    await wb.waitFor(`!document.querySelector('#jump') && S.activeTerm?.id === ${JSON.stringify(gamma)}`);

    // Esc closes and gives the focus back to where it was.
    await wb.eval(`(() => { document.querySelector('#jump-btn').focus(); return true; })()`);
    await press(KEYS.j, 'j');
    await wb.waitFor(`document.activeElement?.id === 'jump-q'`);
    await press(ESC, '\x1b', 0);
    await wb.waitFor(`!document.querySelector('#jump') && document.activeElement?.id === 'jump-btn'`);

    // Nothing matches: Enter starts a new Claude Code chat, the text its first message.
    await press(KEYS.j, 'j');
    await wb.waitFor(`document.activeElement?.id === 'jump-q'`);
    await wb.cdp.send('Input.insertText', { text: 'fix the login page' });
    await wb.waitFor(`document.querySelector('#jump .jump-group')?.textContent === 'No chat matches'`);
    await press(RETURN, '\r', 0);
    await wb.waitFor(`S.terms.length === 4`, 15000);
    for (let i = 0; i < 100 && !typed('Delta').includes('fix the login page'); i++) await new Promise((r) => setTimeout(r, 150));
    assert.ok(typed('Delta').includes('fix the login page'), 'sent as its first message');
    await wb.waitFor(`termName(S.activeTerm) === 'Delta'`, 10000);

    // ⌘↩ starts one even when a chat matches.
    await press(KEYS.j, 'j');
    await wb.waitFor(`document.activeElement?.id === 'jump-q'`);
    await wb.cdp.send('Input.insertText', { text: 'alpha' });
    await wb.waitFor(`document.querySelector('#jump .jump-row.sel .jump-name')?.textContent === 'Alpha'`);
    await press(RETURN, '\r', CMD);
    await wb.waitFor(`S.terms.length === 5`, 15000);
    for (let i = 0; i < 100 && !typed('Epsilon').includes('alpha'); i++) await new Promise((r) => setTimeout(r, 150));
    assert.ok(typed('Epsilon').includes('alpha'));

    // The button in the Chats list's head opens it too (a real click).
    await wb.waitFor(`!!document.querySelector('#jump-btn')`);
    const p = await wb.eval(`(() => { const r = document.querySelector('#jump-btn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await wb.waitFor(`document.activeElement?.id === 'jump-q'`);
    assert.equal(await wb.eval(`document.querySelectorAll('#jump .jump-row').length`), 5);
    await press(ESC, '\x1b', 0);
    await wb.waitFor(`!document.querySelector('#jump')`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
