// The Customize panel: three looks in a row (Familiar, Calm, Minimal; «As it was» takes them off),
// «Your changes» as one list (Meridian's «Review my changes» only offered as an example under it, added
// with one click; switch, rename, «Undo this change» with Return; a signed style of user.css is its own row,
// switched off live and undone from its file), and under it «Write yourself a plugin»: the request goes to Claude Code (a stand-in here),
// its row builds itself in the list and turns into the plugin it wrote. File names only under
// "Advanced". settings.json moves the tab bars to the left as real vertical lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { READ_LINES, realGit, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in Claude Code that echoes each line typed into it; asked for a tests button, it writes one
// into plugins/ of the folder it runs in (the customization folder), as Claude Code would.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path');
${READ_LINES}
const say = (s) => process.stdout.write(s + '\\n');
say('READY');
readLines((line) => {
  if (!line.trim()) return;
  say('GOT ' + line.trim());
  if (line.includes('runs the tests')) {
    setTimeout(() => {
      fs.writeFileSync(path.join('plugins', 'run-tests.js'), "workbenchPlugin({ id: 'run-tests', name: 'Run tests' }, (api) => { api.toolbar.add({ id: 'run', label: 'Tests', onClick: () => api.terminal.run('npm test') }); });\\n");
      say('Added plugins/run-tests.js');
    }, 1500);
  } else if (line.includes('status bar blue')) {
    // A style, not a plugin: signed with the name the request asks for, as AGENTS.md says.
    const name = line.match(/with the name "([^"]+)"/)[1];
    setTimeout(() => {
      fs.appendFileSync('user.css', '/* @change id="status-blue" name="' + name + '" by="claude" at="2026-11-30T12:00" */\\n#statusbar { background: rgb(0, 0, 200); }\\n/* @end */\\n');
      say('Styled the status bar');
    }, 1500);
  }
});
`;

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const termText = `(() => { const t = S.activeTerm; if (!t) return ''; const b = t.xterm.buffer.active; return [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join('\\n'); })()`;
const panel = `document.querySelector('#side-body .panel')`;
const rows = `[...document.querySelectorAll('#side-body .panel .plugin-list .prow:not(.building)')]`;
// «⋯» on a row, until its menu is open (a reload of the list can land between press and release).
async function openMenu(wb, row) {
  for (let i = 0; i < 4; i++) {
    await click(wb, `${row}.querySelector('.more')`);
    try { await wb.waitFor(`!!document.querySelector('#side-body .plugin-menu')`, 1500); return; } catch {}
  }
  throw new Error(`no menu for ${row}`);
}
async function hover(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
}

test('the Customize panel: reversible looks; every change in one list to switch and undo; a plugin written right there', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-cp-')));
  // A git repository with one uncommitted file: the built-in Review button shows only then.
  const { execFileSync } = await import('node:child_process');
  execFileSync('git', ['init', '-q'], { cwd: project });
  fs.writeFileSync(path.join(project, 'index.html'), '<h1>hi</h1>\n');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  let b, wb;
  try {
    b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-test-dialog-answer=Run this plugin|Use it'] });
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project');
    await click(wb, `document.querySelector('#btn-customize')`);
    await wb.waitFor(`!!${panel}?.querySelector('.custom-looks')`);

    // The first screen: three looks, no plugins yet (nothing put in by itself), Meridian's example
    // offered under the list, the field.
    assert.deepEqual(await wb.eval(`[...${panel}.querySelectorAll('.custom-looks .look')].map((l) => l.dataset.preset)`), ['familiar', 'calm', 'minimal']);
    await wb.waitFor(`!!${panel}.querySelector('.pexample[data-file="review-my-changes.js"]')`);
    assert.equal(await wb.eval(`${rows}.length`), 0);
    assert.equal(await wb.eval(`[...document.querySelectorAll('#plugin-toolbar .plugin-btn')].length`), 0, 'no Review button nobody asked for');
    // Add: in the list, on and running, with Undo in its toast.
    await click(wb, `${panel}.querySelector('.pexample[data-file="review-my-changes.js"] .add')`);
    await wb.waitFor(`PRO.plugins.get('review-my-changes.js')?.status === 'active'`, 15000);
    await wb.waitFor(`${rows}.map((r) => r.querySelector('.pname').textContent).join() === 'Review my changes' && !${panel}.querySelector('.pexample')`, 10000);
    assert.match(await wb.eval(`[...document.querySelectorAll('#toasts .toast-action')].map((t) => t.textContent).join('|')`), /Added “Review my changes”\s*Undo/);
    // (its toast goes before the looks' own toasts are read below)
    await wb.waitFor(`![...document.querySelectorAll('#toasts .toast-action')].some((t) => /Added “Review my changes”/.test(t.textContent))`, 15000);
    // Its button in the top bar says what it does and how many changes there are.
    const review = await wb.waitFor(`(() => { const b = [...document.querySelectorAll('#plugin-toolbar .plugin-btn')].find((x) => /Review changes|Проверить изменения/.test(x.textContent)); return b ? { text: b.textContent, title: b.title } : null; })()`, 15000);
    assert.match(review.text, /\(1\)/);
    assert.match(review.title, /uncommitted|незакоммиченные/);
    // No dev server seen yet: no address field, no «Open site».
    assert.deepEqual(await wb.eval(`[document.querySelector('#dev-site').hidden, document.querySelector('#preview-form').hidden]`), [true, true]);
    // A terminal prints a dev server's address: one button opens it.
    await wb.eval(`(() => { devServerSeen('\\x1b[32m  ➜  Local:   http://localhost:5173/\\x1b[0m\\r\\n'); return true; })()`);
    assert.match(await wb.eval(`document.querySelector('#dev-site').hidden ? '' : document.querySelector('#dev-label').textContent`), /localhost:5173/);
    assert.equal(await wb.eval(`!!${panel}.querySelector('.plugin-write input')`), true);
    // No file names (they are under Advanced, closed), nothing of the old panel.
    const first = await wb.eval(`(() => { const c = ${panel}.cloneNode(true); c.querySelector('details.advanced')?.remove(); return c.textContent; })()`);
    for (const word of ['plugins/', 'user.css', 'settings.json', 'hello-button', '.js', 'History', 'Undo last change', 'Not possible', 'approved', 'Launchers', 'More ideas', 'Say what to change']) assert.ok(!first.includes(word), `"${word}" is not on the first screen`);
    assert.equal(await wb.eval(`${panel}.querySelector('details.advanced').open`), false);
    assert.match(await wb.eval(`${panel}.querySelector('details.advanced').textContent`), /user\.css/);

    // Calm: one click on (marked, the left pane stays); «As it was» takes it off; the person's files
    // are untouched.
    const customRoot = await wb.eval('PRO.custom.root');
    const settingsFile = path.join(customRoot, 'settings.json');
    const settingsBefore = fs.readFileSync(settingsFile, 'utf8');
    await click(wb, `${panel}.querySelector('.look[data-preset="calm"]')`);
    await wb.waitFor(`document.body.dataset.look === 'soft' && !document.querySelector('#tree-pane').hidden && ${panel}.querySelector('.look.on')?.dataset.preset === 'calm'`);
    // Calm's editor follows Meridian's light or dark, as the rest of the look does (workbench_theme).
    assert.equal(await wb.eval('PRO.settings.editor.theme'), 'auto');
    assert.equal(await wb.eval('PRO.settings.editor.minimap'), false);
    assert.doesNotMatch(await wb.eval('PRO.settings.editor.fontFamily'), /mono/i, 'a regular (not code) font');
    assert.match(await wb.eval(`document.querySelector('#toasts .toast-action')?.textContent || ''`), /Calm applied/);
    assert.equal(fs.readFileSync(settingsFile, 'utf8'), settingsBefore, 'settings.json is not changed');
    await click(wb, `${panel}.querySelector('.look-back')`);
    await wb.waitFor(`document.body.dataset.look === 'default' && !document.querySelector('#tree-pane').hidden && getComputedStyle(document.querySelector('#statusbar')).display !== 'none'`);
    // Minimal: no status bar, the left pane stays; Undo in its toast takes it back.
    await click(wb, `${panel}.querySelector('.look[data-preset="minimal"]')`);
    await wb.waitFor(`!document.querySelector('#tree-pane').hidden && document.body.classList.contains('wb-no-statusbar') && document.body.dataset.look === 'minimal'`);
    await click(wb, `document.querySelector('#toasts .toast-action button')`);
    await wb.waitFor(`!document.body.classList.contains('wb-no-statusbar') && document.body.dataset.look === 'default'`);
    // Familiar: a desktop editor's layout (files left, tabs on top, status bar, minimap).
    await click(wb, `${panel}.querySelector('.look[data-preset="familiar"]')`);
    await wb.waitFor(`PRO.settings.editor.minimap === true && PRO.settings.layout.editorTabs === 'top' && !document.querySelector('#tree-pane').hidden`);
    await click(wb, `${panel}.querySelector('.look-back')`);
    await wb.waitFor(`activePreset() === ''`);

    // Write a plugin right there: Claude Code opens in the customization folder and gets the request;
    // a row builds itself at the end of the list and turns into the plugin it wrote.
    await click(wb, `${panel}.querySelector('.plugin-write input')`);
    await wb.cdp.send('Input.insertText', { text: 'A button that runs the tests' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wb.waitFor(`${panel}?.querySelector('.plugin-list .prow.building .pname')?.textContent === 'A button that runs the tests'`, 10000);
    await wb.waitFor(`S.project?.root === PRO.custom.root && S.activeTerm?.kind === 'claude'`, 15000);
    await wb.waitFor(`${termText}.includes('GOT A button that runs the tests')`, 20000);
    await wb.waitFor(`!${panel}?.querySelector('.prow.building') && !!${panel}?.querySelector('.prow[data-file="run-tests.js"]')`, 20000);
    assert.equal(await wb.eval(`${panel}.querySelector('.prow[data-file="run-tests.js"] .pname').textContent`), 'Run tests');
    assert.match(await wb.eval(`[...document.querySelectorAll('#toasts .toast-action')].map((t) => t.textContent).join('|')`), /Added “Run tests”\s*Undo/);
    // New code runs after one OK in Meridian's own dialog (answered by the test switch).
    await click(wb, `${panel}.querySelector('.prow[data-file="run-tests.js"] .allow')`);
    await wb.waitFor(`PRO.plugins.get('run-tests.js')?.status === 'active' && !${panel}.querySelector('.prow[data-file="run-tests.js"] .allow')`, 15000);
    assert.ok(await wb.eval(`[...document.querySelectorAll('#plugin-toolbar .plugin-btn')].some((b) => b.textContent.includes('Tests'))`));

    // Switch it off and on.
    await click(wb, `${panel}.querySelector('.prow[data-file="run-tests.js"] .sw')`);
    await wb.waitFor(`PRO.custom.disabled.includes('run-tests.js') && ![...document.querySelectorAll('#plugin-toolbar .plugin-btn')].some((b) => b.textContent.includes('Tests'))`, 10000);
    await click(wb, `${panel}.querySelector('.prow[data-file="run-tests.js"] .sw')`);
    await wb.waitFor(`!PRO.custom.disabled.includes('run-tests.js') && PRO.plugins.get('run-tests.js')?.status === 'active'`, 10000);

    // Rename: «⋯» → Rename (after the two new items, as before), typed, Return; the code stays.
    const named = fs.readFileSync(path.join(customRoot, 'plugins', 'run-tests.js'), 'utf8');
    await openMenu(wb, `${panel}.querySelector('.prow[data-file="run-tests.js"]')`);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#side-body .plugin-menu-item')].map((b) => b.textContent)`), ['Show what it changes', 'Undo this change', 'Rename', 'Open its code']);
    await click(wb, `${panel}.querySelector('.plugin-menu-item.rename')`);
    await wb.waitFor(`document.activeElement?.classList.contains('plugin-rename')`);
    await wb.cdp.send('Input.insertText', { text: 'Tests, please' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wb.waitFor(`PRO.custom.names?.['run-tests.js'] === 'Tests, please' && ${panel}.querySelector('.prow[data-file="run-tests.js"] .pname')?.textContent === 'Tests, please'`, 10000);
    assert.equal(fs.readFileSync(path.join(customRoot, 'plugins', 'run-tests.js'), 'utf8'), named);

    // Undo this change: «⋯» → the plugin goes; Return in its toast brings it back and it runs again
    // (same bytes, same approval).
    const code = fs.readFileSync(path.join(customRoot, 'plugins', 'run-tests.js'), 'utf8');
    await openMenu(wb, `${panel}.querySelector('.prow[data-file="run-tests.js"]')`);
    await click(wb, `${panel}.querySelector('.plugin-menu-item.undo')`);
    await wb.waitFor(`!${panel}.querySelector('.prow[data-file="run-tests.js"]') && [...document.querySelectorAll('#toasts .toast-action')].some((t) => /Undone: Tests, please\s*Return/.test(t.textContent))`, 10000);
    assert.equal(fs.existsSync(path.join(customRoot, 'plugins', 'run-tests.js')), false);
    await click(wb, `[...document.querySelectorAll('#toasts .toast-action')].find((t) => /Undone/.test(t.textContent)).querySelector('button')`);
    await wb.waitFor(`PRO.plugins.get('run-tests.js')?.status === 'active' && ${panel}.querySelector('.prow[data-file="run-tests.js"] .pname')?.textContent === 'Tests, please'`, 15000);
    assert.equal(fs.readFileSync(path.join(customRoot, 'plugins', 'run-tests.js'), 'utf8'), code);
    // Our own changes don't ask «Undo?» again.
    await sleep(1500);
    assert.ok(!(await wb.eval(`[...document.querySelectorAll('#toasts .toast-action')].some((t) => /Customization changed|Removed/.test(t.textContent))`)));

    // A signed style written into user.css (as an agent would): a card says so, its row is in the
    // list, its switch takes the style off at once and back on; Undo takes the block out of the file
    // and Return puts it back.
    const cssFile = path.join(customRoot, 'user.css');
    const cssBefore = fs.readFileSync(cssFile, 'utf8');
    const block = '/* @change id="blue-status" name="Blue status bar" by="claude" at="2026-11-30T11:29" */\n#statusbar { outline: 3px solid rgb(1, 2, 3); }\n/* @end */\n';
    // (after this page's own Undo and Return above have gone quiet)
    await wb.waitFor(`Date.now() > (PRO.quietUntil || 0) + 300`, 10000);
    fs.writeFileSync(cssFile, cssBefore + block);
    await wb.waitFor(`document.querySelector('#notice .cc-name')?.textContent === 'Blue status bar' && !document.querySelector('#notice').hidden`, 15000);
    // Written outside Meridian, the style waits for the person's approval (Meridian's own dialog)
    // before it changes the page: it could hide or imitate the Workbench's buttons.
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#notice button')].map((b) => b.textContent)`), ['Use it', 'Undo', 'Show in Customize']);
    const outline = `getComputedStyle(document.querySelector('#statusbar')).outlineColor`;
    await sleep(500);
    assert.notEqual(await wb.eval(outline), 'rgb(1, 2, 3)', 'not applied before approval');
    await click(wb, `[...document.querySelectorAll('#notice button')].find((b) => b.textContent === 'Use it')`);
    await wb.waitFor(`${outline} === 'rgb(1, 2, 3)' && !PRO.custom.cssPending`, 10000);
    await wb.eval(`(openPanel('customize'), true)`);
    const blueRow = `${panel}.querySelector('.prow[data-key="style:blue-status"]')`;
    await wb.waitFor(`${blueRow}?.querySelector('.pkind')?.textContent === 'Style'`, 10000);
    await click(wb, `${blueRow}.querySelector('.sw')`);
    await wb.waitFor(`${outline} !== 'rgb(1, 2, 3)' && PRO.custom.disabled.includes('style:blue-status')`, 10000);
    assert.equal(fs.readFileSync(cssFile, 'utf8'), cssBefore + block, 'switching off leaves the file as it is');
    await click(wb, `${blueRow}.querySelector('.sw')`);
    await wb.waitFor(`${outline} === 'rgb(1, 2, 3)' && !PRO.custom.disabled.includes('style:blue-status')`, 10000);
    await openMenu(wb, blueRow);
    await click(wb, `${panel}.querySelector('.plugin-menu-item.undo')`);
    await wb.waitFor(`!${panel}.querySelector('.prow[data-key="style:blue-status"]') && ${outline} !== 'rgb(1, 2, 3)'`, 10000);
    assert.equal(fs.readFileSync(cssFile, 'utf8'), cssBefore);
    await click(wb, `[...document.querySelectorAll('#toasts .toast-action')].find((t) => /Undone: Blue status bar/.test(t.textContent)).querySelector('button')`);
    await wb.waitFor(`!!${blueRow} && ${outline} === 'rgb(1, 2, 3)'`, 10000);
    assert.equal(fs.readFileSync(cssFile, 'utf8'), cssBefore + block);
    await sleep(1500);
    assert.ok(await wb.eval(`document.querySelector('#notice').hidden || !document.querySelector('#notice .cc-name')`), 'no card for our own Undo and Return');

    // The same session gets the next request. Claude makes it a style, not a plugin: the request asked
    // for a signed block named after it, so the building row turns into that style's row.
    await click(wb, `${panel}.querySelector('.plugin-write input')`);
    await wb.cdp.send('Input.insertText', { text: 'Make the status bar blue' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wb.waitFor(`${termText}.includes('GOT Make the status bar blue')`, 20000);
    assert.equal(await wb.eval(`S.terms.filter((t) => t.kind === 'claude').length`), 1);
    assert.match((await wb.eval(termText)).replace(/\n/g, ''), /sign this change with the name "Make the status bar blue"/);
    const styleRow = `${panel}.querySelector('.prow[data-key="style:status-blue"]')`;
    await wb.waitFor(`!${panel}.querySelector('.prow.building') && ${styleRow}?.querySelector('.pname').textContent === 'Make the status bar blue' && ${styleRow}.querySelector('.pkind').textContent === 'Style'`, 20000);
    assert.match(await wb.eval(`[...document.querySelectorAll('#toasts .toast-action')].map((t) => t.textContent).join('|')`), /Added “Make the status bar blue”\s*Undo/);
    // Claude wrote it: approved first ("Review…" on the notice), then it applies.
    await wb.waitFor(`document.querySelector('#notice .msg')?.textContent.includes('user.css is waiting for your approval')`, 10000);
    await click(wb, `[...document.querySelectorAll('#notice button')].find((b) => b.textContent.includes('Review'))`);
    await wb.waitFor(`getComputedStyle(document.querySelector('#statusbar')).backgroundColor === 'rgb(0, 0, 200)'`, 10000);
    // A field whose request Claude doesn't answer: the row can be stopped.
    await click(wb, `${panel}.querySelector('.plugin-write input')`);
    await wb.cdp.send('Input.insertText', { text: 'Something else' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wb.waitFor(`!!${panel}.querySelector('.prow.building')`, 10000);
    await click(wb, `${panel}.querySelector('.prow.building .stop')`);
    await wb.waitFor(`!${panel}.querySelector('.prow.building')`);

    // settings.json: the tab bars on the left, as vertical lists.
    await wb.eval(`launch('shell').then((t) => !!t)`);
    const settings = JSON.parse(settingsBefore);
    settings.layout = { ...settings.layout, terminalTabs: 'left', editorTabs: 'left' };
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
    await wb.waitFor(`document.body.dataset.termTabs === 'left' && document.body.dataset.editorTabs === 'left'`, 10000);
    await sleep(300);
    const geo = await wb.eval(`(() => {
      const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const tabs = [...document.querySelectorAll('.wb-term-tab')].map((e) => e.getBoundingClientRect()).filter((t) => t.width > 0);
      return { bar: r('.wb-term-tabs'), host: r('#term-host'), ebar: r('.wb-editor-tabs'), ehost: r('#editor-host'), tabs: tabs.map((t) => ({ x: t.x, y: t.y, w: t.width })) };
    })()`);
    assert.ok(geo.bar.w > 120 && geo.bar.w < 260 && geo.bar.h > 60, `the terminal tab bar is a column: ${JSON.stringify(geo.bar)}`);
    assert.ok(geo.host.x >= geo.bar.x + geo.bar.w - 1, 'the terminals are to its right');
    // With Chats (always on since 1.5.6) the list shows the active terminal; the rest are in Chats.
    assert.ok(geo.tabs.length >= 1, 'a tab in the column');
    for (const t of geo.tabs) assert.ok(t.x >= geo.bar.x - 1 && t.x + t.w <= geo.bar.x + geo.bar.w + 1, `the tab is in the column: ${JSON.stringify(geo)}`);
    for (let i = 1; i < geo.tabs.length; i++) assert.ok(geo.tabs[i].y > geo.tabs[i - 1].y && Math.abs(geo.tabs[i].x - geo.tabs[i - 1].x) < 2, `the tabs are stacked: ${JSON.stringify(geo.tabs)}`);
    assert.ok(geo.ehost.x >= geo.ebar.x + geo.ebar.w - 1 && geo.ebar.w > 120, 'the editor tab bar is on the left too');
    // And back.
    fs.writeFileSync(settingsFile, settingsBefore);
    await wb.waitFor(`document.body.dataset.termTabs === 'top' && document.body.dataset.editorTabs === 'top'`, 10000);
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    for (const d of [project, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
