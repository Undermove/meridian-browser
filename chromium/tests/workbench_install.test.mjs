// A missing agent is one click from installed, never a dead end of text ("Not installed — npm
// install -g @google/gemini-cli"): the Workbench's "Agents on this computer" list and its agent menu
// have an Install button that runs the agent's own install command (from Meridian's list, never
// from the page) in a terminal you watch, then looks again. Without npm the button opens the
// maker's install page instead. Every agent shows a drawn mark, no letter tiles.
// A stand-in npm "installs" a stand-in gemini next to itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const WIN = process.platform === 'win32';

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()`);
  assert.ok(p.w > 0, `${expr} is on screen`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

// bin: claude (installed) and, with `npm`, an npm that puts gemini in bin when asked for the Gemini CLI.
function agents({ npm }) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const spare = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-spare-'));
  standIn(bin, 'claude', `console.log("AGENT claude"); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  standIn(spare, 'gemini', `console.log("AGENT gemini"); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  if (npm) {
    standIn(bin, 'npm', `const fs = require('fs'), path = require('path');
      const args = process.argv.slice(2);
      if (args.join(' ') !== 'install -g @google/gemini-cli') { console.error('unexpected: ' + args.join(' ')); process.exit(2); }
      for (const f of fs.readdirSync(${JSON.stringify(spare)})) fs.copyFileSync(path.join(${JSON.stringify(spare)}, f), path.join(${JSON.stringify(bin)}, f));
      for (const f of fs.readdirSync(${JSON.stringify(bin)})) if (f.startsWith('gemini')) fs.chmodSync(path.join(${JSON.stringify(bin)}, f), 0o755);
      console.log('added 1 package in 1s (stand-in npm)');`);
  }
  return { bin, spare };
}

const LETTERS = `[...document.querySelectorAll('.mark')].filter((m) => m.textContent.trim()).map((m) => m.textContent.trim())`;

test('Workbench: Install on “Agents on this computer” runs the install in a terminal there, then the agent is found', { skip: WIN && 'stand-in npm is npm.exe; Meridian looks for npm.cmd on Windows' }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wi-')));
  const { bin, spare } = agents({ npm: true });
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden && !!S.info?.agents`, 15000);
    // Gemini missing: a button, not the command as text; marks, no letters.
    await wb.waitFor(`!!document.querySelector('.agent-row[data-kind="gemini"] [data-install]')`, 5000);
    assert.equal(await wb.eval(`document.querySelector('.agent-row[data-kind="gemini"] [data-install]').textContent`), 'Install');
    assert.doesNotMatch(await wb.eval(`document.querySelector('.agent-row[data-kind="gemini"]').textContent`), /npm install/);
    assert.deepEqual(await wb.eval(LETTERS), [], 'no letter tiles');
    assert.equal(await wb.eval(`document.querySelectorAll('#welcome-agents .mark svg').length`), await wb.eval(`document.querySelectorAll('#welcome-agents .agent-row').length`));

    await click(wb, `document.querySelector('.agent-row[data-kind="gemini"] [data-install]')`);
    // A terminal under the list, running the install; then the list says Installed.
    await wb.waitFor(`!document.getElementById('welcome-install').hidden`, 5000);
    await wb.waitFor(`/Gemini is installed/.test(document.querySelector('.install-title').textContent)`, 20000);
    await wb.waitFor(`document.querySelector('.agent-row[data-kind="gemini"] .state')?.textContent === 'Installed'`, 5000);
    assert.equal(await wb.eval('!!S.info.agents.gemini.installed'), true);
    assert.ok(fs.readdirSync(bin).some((f) => f.startsWith('gemini')), 'npm ran');

    // With a project open: the agent menu's Install opens a Workbench terminal tab (Codex here).
    // Codex has no stand-in npm command: the installer fails, and the menu still offers Install.
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project', 10000);
    await click(wb, `document.getElementById('agent-pick')`);
    await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row[data-kind="gemini"]')`, 5000);
    const menu = await wb.eval(`[...document.querySelectorAll('.am-row')].map((r) => [r.dataset.kind, !!r.querySelector('[data-install]'), !!r.querySelector('.mark svg')])`);
    assert.deepEqual(menu.find((r) => r[0] === 'gemini'), ['gemini', false, true], 'Gemini installed now');
    assert.deepEqual(menu.find((r) => r[0] === 'codex'), ['codex', true, true], 'Codex: Install');
    assert.deepEqual(await wb.eval(LETTERS), [], 'no letter tiles in the menu');
    await click(wb, `document.querySelector('.am-row[data-kind="codex"] [data-install]')`);
    await wb.waitFor(`S.terms.some((t) => t.kind === 'install:codex')`, 10000);
    await wb.waitFor(`!!S.terms.find((t) => t.kind === 'install:codex')?.exited`, 20000);
    assert.equal(await wb.eval('!!S.info.agents.codex.installed'), false);
    // Its tab shows Codex's mark; the welcome screen's Gemini install didn't become a tab.
    assert.deepEqual(await wb.eval(`S.terms.map((t) => t.kind)`), ['install:codex']);
    assert.equal(await wb.eval(`document.querySelector('.ttab .mark')?.dataset.kind`), 'codex', 'the install tab shows Codex’s mark');
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, bin, spare]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('Workbench: without npm, Install… opens the agent’s own install page', async () => {
  const { bin, spare } = agents({ npm: false });
  const b = await launch(['about:blank'], { args: [`--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!!S.info?.agents?.gemini?.needs`, 15000);
    assert.equal(await wb.eval(`document.querySelector('.agent-row[data-kind="gemini"] [data-install]').textContent`), 'Install…');
    await click(wb, `document.querySelector('.agent-row[data-kind="gemini"] [data-install]')`);
    const page = await b.page('https://github.com/google-gemini/gemini-cli', 10000);
    page.close();
    assert.equal(await wb.eval('S.installs.size'), 0, 'no terminal for a command that can’t run');
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [bin, spare]) fs.rmSync(d, { recursive: true, force: true });
  }
});

// Settings › AI: the agents and the Connect list draw marks (the maker's or the neutral tile), no letters.
test('Settings › AI: every agent row and Connect row has a drawn mark, no letter tiles', async () => {
  const { bin, spare } = agents({ npm: false });
  for (const a of ['codex', 'copilot', 'opencode', 'cursor-agent', 'qwen']) standIn(bin, a, 'process.exit(0)');
  const b = await launch(['about:blank'], { args: [`--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  const ST = 'app.$.settings.shadowRoot';
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(13, 0)');
    await b.waitFor(`app.$.settings.open && !!${ST}.querySelector('[data-id="ai"]')`);
    await b.click(`${ST}.querySelector('[data-id="ai"]')`);
    await b.waitFor(`!!${ST}.getElementById('aiRows') && ${ST}.querySelectorAll('#aiRows .row .mark').length >= 3`, 15000);
    const marks = await b.eval(`[...${ST}.querySelectorAll('.mark')].filter((m) => m.offsetParent || m.closest('details')).map((m) => ({ id: m.closest('[id]')?.id || '', svg: !!m.querySelector('svg.agent-logo'), text: m.textContent.trim() }))`);
    const rows = marks.filter((m) => /^(ai-|connect-|more-)/.test(m.id));
    assert.ok(rows.length >= 5, JSON.stringify(marks));
    assert.deepEqual(rows.filter((m) => !m.svg || m.text), [], 'rows without a drawn mark, or with letters');
    // The makers that allow it: their own mark.
    assert.equal(await b.eval(`${ST}.querySelector('#ai-cursor .agent-logo')?.dataset.logo`), 'cursor');
  } finally {
    await b.close();
    for (const d of [bin, spare]) fs.rmSync(d, { recursive: true, force: true });
  }
});
