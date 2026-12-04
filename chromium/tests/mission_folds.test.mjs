// Mission Control 1.6 (variant B of mission-control.html): a session's subagents fold under it. Folded,
// the row says how many and how they're doing ("2 subagents · 1 working · 1 done") and those at work or
// waiting still show under it; the chevron unfolds them all, and Mission Control remembers it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn, realGit } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const MC = 'app.$.mission.shadowRoot';
const labels = `[...${MC}.querySelectorAll('#tree .row')].map((r) => r.querySelector('.label').textContent.trim() + (r.classList.contains('peek') ? ' (peek)' : ''))`;

test('Mission Control: subagents fold under their session with a summary; those at work show anyway; the chevron unfolds', { skip: process.platform === 'win32' && 'the stand-in Claude Code is a Node script run by a shebang' }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-mcf-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    const alpha = await wb.eval(`launch('claude').then((t) => t.id)`);
    await wb.waitFor(`termName(S.terms[0]) === 'Alpha'`, 15000);
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(alpha)}, 'subagents\\r'); return true; })()`);

    // ⇧⌘M: folded, with the summary; the working one shows, the finished one doesn't.
    await b.eval('app.$.tabstrip.runCommand(17, 0)');
    await b.waitFor(`${MC}.querySelector('#tree .row.closed .kids')?.textContent.replace(/\\s+/g, ' ').trim() === '2 subagents 1 working 1 done'`, 15000);
    const kids = await b.eval(`${MC}.querySelector('#tree .row.closed .kids').textContent.replace(/\\s+/g, ' ').trim()`);
    assert.equal(kids, '2 subagents 1 working 1 done');
    assert.deepEqual(await b.eval(labels), ['Alpha', 'Fix the parser (peek)']);

    // The chevron: all of them, and it stays so.
    await b.click(`${MC}.querySelector('#tree .row.closed .disc')`);
    await b.waitFor(`${MC}.querySelectorAll('#tree .row').length === 3`);
    assert.deepEqual(await b.eval(labels), ['Alpha', 'Read the docs', 'Fix the parser']);
    assert.equal(await b.eval(`!!${MC}.querySelector('#tree .row.open .disc') && !${MC}.querySelector('#tree .kids')`), true);
    await b.eval('app.$.mission.hide()');
    await b.eval('app.$.tabstrip.runCommand(17, 0)');
    await b.waitFor(`${MC}.querySelectorAll('#tree .row').length === 3`);
    // Folded again.
    await b.click(`${MC}.querySelector('#tree .row.open .disc')`);
    await b.waitFor(`${MC}.querySelectorAll('#tree .row').length === 2 && !!${MC}.querySelector('#tree .row.closed')`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
