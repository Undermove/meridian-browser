// Workbench 1.8: comments on lines of a diff. Hover a line of the changed side and press "+" (or its
// number), write a comment; a second on another line; "✕" takes one away. A bar under the diff says
// "2 comments on this file" and sends them to a chat (the one that changed the file is picked) as ONE
// message with the file, each line and its code: the chat gets it, the comments and bar are gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, SB } from './harness.mjs';
import { standIn, realGit } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-lc-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  const git = (...a) => execFileSync('git', a, { cwd: project, stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 'T');
  fs.mkdirSync(path.join(project, 'src'));
  fs.writeFileSync(path.join(project, 'src/b.js'), 'function signIn() {\n  return api.post("/login");\n}\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  return { project, bin };
}

async function mouse(wb, p, type = 'click') {
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  if (type === 'move') return;
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await mouse(wb, p);
}
// Where the "+" of a line of the changed side is.
const glyph = (wb, line) => wb.eval(`(() => { const ed = S.diffEditor.getModifiedEditor(); ed.revealLine(${line}); const r = ed.getDomNode().getBoundingClientRect(); const L = ed.getLayoutInfo(); const v = ed.getScrolledVisiblePosition({ lineNumber: ${line}, column: 1 }); return { x: r.left + L.glyphMarginLeft + Math.min(9, L.glyphMarginWidth / 2), y: r.top + v.top + v.height / 2 }; })()`);
async function typeInto(wb, text) {
  for (const ch of text) await wb.cdp.send('Input.dispatchKeyEvent', { type: 'char', text: ch });
}

test('Comments on lines of a diff go to the chat as one message', async () => {
  const { project, bin } = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  const typed = (who) => { try { return fs.readFileSync(path.join(bin, `input-${who}.log`), 'utf8'); } catch { return ''; } };
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    const alpha = await wb.eval(`launch('claude').then((t) => t.id)`);
    await wb.waitFor(`(() => { const t = S.terms.find((x) => x.id === ${JSON.stringify(alpha)}); return t && termName(t) === 'Alpha'; })()`, 15000);
    await wb.eval(`launch('claude').then(() => true)`);
    await wb.waitFor(`S.terms.filter((t) => termName(t) === 'Beta').length === 1`, 15000);
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(alpha)}, 'edit src/b.js\\r'); return true; })()`);
    await wb.waitFor(`CHG.changed?.has('src/b.js')`, 15000);

    // The diff of src/b.js.
    await wb.eval(`(() => { const f = [...SCM.changes, ...SCM.staged].find((x) => x.path === 'src/b.js'); scmShowDiff(f, false); return true; })()`);
    await wb.waitFor(`!document.querySelector('#diff-pane')?.hidden && S.diffEditor?.getModifiedEditor().getModel()?.getLineCount() >= 3`, 15000);
    await sleep(500);

    // Hovering a line shows "+"; pressing it opens a box under the line.
    await mouse(wb, await glyph(wb, 2), 'move');
    await wb.waitFor(`!!document.querySelector('#diff-pane .lc-plus')`, 5000);
    await mouse(wb, await glyph(wb, 2));
    await wb.waitFor(`document.activeElement?.matches('.lc-box textarea')`, 5000);
    assert.equal(await wb.eval(`document.querySelector('.lc-box .lc-where').textContent`), 'line 2');
    await typeInto(wb, 'Handle a failed request');
    await click(wb, `document.querySelector('.lc-box .lc-add')`);
    await wb.waitFor(`!document.querySelector('.lc-box') && document.querySelectorAll('#diff-pane .lc-note').length === 1`);
    assert.equal(await wb.eval(`document.querySelector('#diff-pane .lc-bar .lc-sum').textContent`), '1 comment on this file');

    // A second one, on line 1; ⌘Enter adds it.
    await mouse(wb, await glyph(wb, 1));
    await wb.waitFor(`document.activeElement?.matches('.lc-box textarea')`, 5000);
    await typeInto(wb, 'Rename to logIn');
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: process.platform === 'darwin' ? 4 : 2 });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wb.waitFor(`document.querySelectorAll('#diff-pane .lc-note').length === 2`, 5000);
    // A third, then "✕" takes it away.
    await mouse(wb, await glyph(wb, 3));
    await wb.waitFor(`document.activeElement?.matches('.lc-box textarea')`, 5000);
    await typeInto(wb, 'drop me');
    await click(wb, `document.querySelector('.lc-box .lc-add')`);
    await wb.waitFor(`document.querySelectorAll('#diff-pane .lc-note').length === 3`);
    await mouse(wb, await wb.eval(`(() => { const x = [...document.querySelectorAll('#diff-pane .lc-note')].find((n) => n.textContent.includes('drop me')).querySelector('.lc-x').getBoundingClientRect(); return { x: x.x + x.width / 2, y: x.y + x.height / 2 }; })()`));
    await wb.waitFor(`document.querySelectorAll('#diff-pane .lc-note').length === 2`, 5000);
    assert.equal(await wb.eval(`document.querySelector('#diff-pane .lc-send').textContent`), 'Send 2 comments');
    if (process.env.LC_SHOT) { await mouse(wb, await glyph(wb, 3)); await sleep(400); fs.writeFileSync(process.env.LC_SHOT, Buffer.from((await wb.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); await wb.eval(`(() => { LC.open = null; lcDraw(); return true; })()`); }

    // The chat that changed the file is the one picked; Beta is there too.
    assert.equal(await wb.eval(`document.querySelector('#diff-pane .lc-to').value`), alpha);
    assert.ok((await wb.eval(`[...document.querySelectorAll('#diff-pane .lc-to option')].map((o) => o.textContent).join('|')`)).includes('Beta'));

    // Send: one message to Alpha with the file, the lines and the code.
    await click(wb, `document.querySelector('#diff-pane .lc-send')`);
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(alpha)}`, 5000);
    for (let i = 0; i < 60 && !typed('Alpha').includes('Please address these'); i++) await sleep(100);
    const got = typed('Alpha');
    assert.ok(got.includes('Comments on the changes in src/b.js:'), got);
    assert.ok(got.includes('- line 1 (`function signIn() {`): Rename to logIn'), got);
    assert.ok(got.includes('- line 2 (`return api.post("/login");`): Handle a failed request'), got);
    assert.ok(!got.includes('drop me'), got);
    assert.ok(!typed('Beta').includes('Comments on'), 'nothing went to Beta');
    // Sent comments are gone.
    await wb.waitFor(`!document.querySelector('#diff-pane .lc-bar') && !document.querySelector('#diff-pane .lc-note')`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
