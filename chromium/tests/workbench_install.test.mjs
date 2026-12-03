// A missing agent is one click from installed, never a dead end of text ("Not installed — npm
// install -g @google/gemini-cli"): the Workbench's "Agents on this computer" list and its agent menu
// have an Install button that runs the agent's own install command (from Meridian's list, never
// from the page) in a terminal you watch, then looks again. Without npm the button opens the
// maker's install page instead. Every agent shows a drawn mark, no letter tiles.
// A stand-in npm installs as the real one does: into npm's global folder, or into --prefix (the
// program in <prefix>/bin). Meridian gives it the person's own ~/.local, so a global folder only an
// administrator may write (a Mac's /usr/local/lib/node_modules) no longer stops the install with
// EACCES, code 243.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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

// bin: claude (installed) and, with `npm`, a stand-in npm. It knows the packages in `known` (the
// Gemini CLI by default) and puts their program in <prefix>/bin; its global folder (`global`, else
// a folder of its own) may be one the person can't write. `home` is the test's home folder.
function agents({ npm, known = { '@google/gemini-cli': 'gemini' }, global = null }) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const spare = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-spare-'));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-home-')));
  global ||= fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-npm-global-'));
  standIn(bin, 'claude', `console.log("AGENT claude"); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  for (const name of Object.values(known)) {
    standIn(spare, name, `console.log("AGENT ${name}"); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  }
  if (npm) {
    standIn(bin, 'npm', `const fs = require('fs'), path = require('path');
      const args = process.argv.slice(2);
      fs.appendFileSync(${JSON.stringify(path.join(home, 'npm.log'))}, args.join(' ') + '\\n');
      const known = ${JSON.stringify(known)};
      const at = args.indexOf('--prefix');
      const prefix = at >= 0 ? args[at + 1] : ${JSON.stringify(global)};
      const pkg = args.filter((a, i) => i > 1 && a !== '--prefix' && i !== at + 1).pop();
      if (args[0] !== 'install' || args[1] !== '-g' || !known[pkg]) { console.error('npm error 404 Not Found: ' + pkg); process.exit(1); }
      const dir = path.join(prefix, 'lib', 'node_modules', pkg);
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (e) {
        console.error('npm error code EACCES\\nnpm error syscall mkdir\\nnpm error path ' + path.dirname(dir));
        process.exit(243);
      }
      fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true });
      const name = known[pkg];
      for (const f of fs.readdirSync(${JSON.stringify(spare)})) if (f.startsWith(name)) {
        fs.copyFileSync(path.join(${JSON.stringify(spare)}, f), path.join(prefix, 'bin', f));
        fs.chmodSync(path.join(prefix, 'bin', f), 0o755);
      }
      console.log('added 1 package in 1s (stand-in npm)');`);
  }
  return { bin, spare, home, global, local: path.join(home, '.local', 'bin') };
}

const LETTERS = `[...document.querySelectorAll('.mark')].filter((m) => m.textContent.trim()).map((m) => m.textContent.trim())`;

test('Workbench: Install on “Agents on this computer” runs the install in a terminal there, then the agent is found', { skip: WIN && 'stand-in npm is npm.exe; Meridian looks for npm.cmd on Windows' }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wi-')));
  const { bin, spare, home, global, local } = agents({ npm: true });
  // The PATH as a login shell has it: ~/.local/bin, where the install puts the program.
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}${path.delimiter}${local}`, `--meridian-test-home=${home}`, '--meridian-no-notify'] });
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
    assert.ok(fs.readdirSync(local).some((f) => f.startsWith('gemini')), 'npm put it in ~/.local/bin');
    assert.match(fs.readFileSync(path.join(home, 'npm.log'), 'utf8'), new RegExp(`^install -g --prefix ${home}/\\.local @google/gemini-cli$`, 'm'));

    // With a project open: the agent menu's Install opens a Workbench terminal tab (Codex here).
    // The stand-in npm doesn't know Codex: the installer fails, and the menu still offers Install.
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
    for (const d of [project, bin, spare, home, global]) fs.rmSync(d, { recursive: true, force: true });
  }
});

// Feedback 03.12: Install Codex stopped with «npm error EACCES … mkdir '/usr/local/lib/node_modules/
// @openai'» and «the installer stopped with code 243». npm's global folder here is one the person
// can't write, as on that Mac: the install goes into ~/.local anyway, and Codex is found and runs.
test('Workbench: Install Codex with npm’s global folder not writable: it goes into ~/.local, no root needed', { skip: (WIN && 'npm’s global folder is the person’s own on Windows') || process.getuid?.() === 0 }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wi-')));
  const global = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-npm-global-'));
  fs.mkdirSync(path.join(global, 'lib', 'node_modules'), { recursive: true });
  fs.chmodSync(path.join(global, 'lib', 'node_modules'), 0o555);
  fs.chmodSync(path.join(global, 'lib'), 0o555);
  const { bin, spare, home, local } = agents({ npm: true, known: { '@openai/codex': 'codex' }, global });
  // As it was: npm's own global install can't write there.
  const before = spawnSync(path.join(bin, 'npm'), ['install', '-g', '@openai/codex'], { encoding: 'utf8' });
  assert.equal(before.status, 243, before.stderr);
  assert.match(before.stderr, /EACCES/);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}${path.delimiter}${local}`, `--meridian-test-home=${home}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden && !!S.info?.agents`, 15000);
    assert.equal(await wb.eval('!!S.info.agents.codex.installed'), false);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project', 10000);
    await click(wb, `document.getElementById('agent-pick')`);
    await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row[data-kind="codex"] [data-install]')`, 5000);
    await click(wb, `document.querySelector('.am-row[data-kind="codex"] [data-install]')`);
    await wb.waitFor(`S.terms.some((t) => t.kind === 'install:codex')`, 10000);
    await wb.waitFor(`!!S.terms.find((t) => t.kind === 'install:codex')?.exited`, 20000);
    const shown = await wb.eval(`(() => { const t = S.terms.find((t) => t.kind === 'install:codex'); const buf = t.xterm.buffer.active; let s = ''; for (let i = 0; i < buf.length; i++) s += buf.getLine(i).translateToString(true) + '\\n'; return s; })()`);
    assert.doesNotMatch(shown, /EACCES|code 243/, shown);
    assert.match(shown, /added 1 package/, shown);
    // Into the person's own folder, never npm's global one.
    assert.deepEqual(fs.readdirSync(path.join(global, 'lib', 'node_modules')), []);
    assert.ok(fs.existsSync(path.join(home, '.local', 'lib', 'node_modules', '@openai', 'codex')));
    assert.ok(fs.readdirSync(local).some((f) => f.startsWith('codex')));
    // Found, and it starts in a tab of its own.
    await wb.waitFor('!!S.info.agents.codex.installed', 15000);
    assert.equal(await wb.eval('S.info.agents.codex.path'), path.join(local, 'codex'));
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    fs.chmodSync(path.join(global, 'lib'), 0o755);
    fs.chmodSync(path.join(global, 'lib', 'node_modules'), 0o755);
    for (const d of [project, bin, spare, home, global]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('Workbench: without npm, Install… opens the agent’s own install page', async () => {
  const { bin, spare, home, global } = agents({ npm: false });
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
    for (const d of [bin, spare, home, global]) fs.rmSync(d, { recursive: true, force: true });
  }
});

// Settings › AI: the agents and the Connect list draw marks (the maker's or the neutral tile), no letters.
test('Settings › AI: every agent row and Connect row has a drawn mark, no letter tiles', async () => {
  const { bin, spare, home, global } = agents({ npm: false });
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
    for (const d of [bin, spare, home, global]) fs.rmSync(d, { recursive: true, force: true });
  }
});
