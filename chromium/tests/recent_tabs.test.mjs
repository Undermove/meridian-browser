// Ctrl+Tab as in Arc (#374): a quick press goes back to the last tab and the next quick press returns;
// holding Ctrl, each Tab goes one tab further back in the order they were used. Ctrl+⇧Tab goes the
// other way. ⌘⌥↓/↑ still step through the sidebar's order. And the command bar's Return really puts
// its answer on the clipboard (#134: "Copied", yet nothing there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const page = (t) => `data:text/html,<title>${t}</title><h1>${t}</h1>`;
const activeTitle = `[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.title`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CTRL = 1 << 18, SHIFT = 1 << 17, CMD = 1 << 20, OPT = 1 << 19;
const TAB = [48, '\t'], DOWN = [125, ''], K = { 1: [18, '1'], 2: [19, '2'], 3: [20, '3'], 4: [21, '4'] };

test('Ctrl+Tab: a quick press goes back and forth between the last two tabs; held, it goes further back', { skip: process.platform !== 'darwin' && 'Mac key events' }, async () => {
  // Ctrl is held while this file exists (the browser asks the keyboard otherwise).
  const ctrl = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-ctrl-')), 'held');
  const b = await launch([page('A'), page('B'), page('C'), page('D')], { args: ['--meridian-test-keys', `--meridian-test-ctrl-held-file=${ctrl}`] });
  const press = ([code, ch], mods) => b.eval(`app.$.tabstrip.handler_.testKeyPress(${code}, ${JSON.stringify(ch)}, ${mods})`);
  // A press as a person makes it: Ctrl down, Tab (n times), Ctrl up.
  const ctrlTab = async (n = 1, mods = CTRL) => {
    fs.writeFileSync(ctrl, '');
    for (let i = 0; i < n; i++) { await press(TAB, mods); await sleep(80); }
    fs.rmSync(ctrl, { force: true });
    await sleep(200);
  };
  const go = async (title) => { await b.waitFor(`${activeTitle} === ${JSON.stringify(title)}`); await sleep(150); };
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 4`);
    // Used in this order: A, B, C, D (Today lists them newest first: D C B A, so ⌘4 is A).
    await press(K[4], CMD); await go('A');
    await press(K[3], CMD); await go('B');
    await press(K[2], CMD); await go('C');
    await press(K[1], CMD); await go('D');

    await ctrlTab(); await go('C');
    await ctrlTab(); await go('D');
    // Held: two Tabs, two tabs back (D → C → B), not through the sidebar's order.
    await ctrlTab(2); await go('B');
    // B is now the last one used, D the one before: a quick press goes back to D.
    await ctrlTab(); await go('D');
    await ctrlTab(); await go('B');
    // Ctrl+⇧Tab from the other end: the tab used longest ago (A).
    await ctrlTab(1, CTRL | SHIFT); await go('A');
    // ⌘⌥↓ still steps through the sidebar (D C B A: after A, wraps to D).
    await press(DOWN, CMD | OPT); await go('D');
  } finally {
    await b.close();
    fs.rmSync(path.dirname(ctrl), { recursive: true, force: true });
  }
});

// The system clipboard, as text (macOS: pbpaste/pbcopy; Windows: PowerShell).
const WIN = process.platform === 'win32';
const readClip = () => (WIN ? execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw']) : execFileSync('pbpaste')).toString().replace(/\r?\n$/, '');
const writeClip = (t) => (WIN ? execFileSync('powershell', ['-NoProfile', '-Command', '$input | Set-Clipboard'], { input: t }) : execFileSync('pbcopy', { input: t }));

test('the command bar’s Return puts the answer on the clipboard, not only says Copied', { skip: !['darwin', 'win32'].includes(process.platform) && 'no clipboard tool' }, async () => {
  const saved = readClip();  // the person's clipboard comes back afterwards
  writeClip('before');
  const BAR = 'app.$.commandBar';
  const b = await launch(['about:blank']);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.click(`${SB}.getElementById('newTabButton')`);
    await b.waitFor(`${BAR}.open`);
    await b.waitFor(`${BAR}.$.address.matches(':focus-within')`);
    await b.type('6*7');
    await b.key('ArrowRight', 'ArrowRight', 39);
    await b.waitFor(`${BAR}.shadowRoot.getElementById('quick')?.querySelector('.quick-value')?.textContent.trim() === '42'`);
    await b.key('Enter', 'Enter', 13);
    let text = '';
    for (let i = 0; i < 30 && text !== '42'; i++) { await sleep(100); text = readClip(); }
    assert.equal(text, '42');
  } finally {
    await b.close();
    writeClip(saved);
  }
});
