// Starting an agent that works with an AI on the internet (Claude Code, Codex…) from the Workbench:
// Meridian first says where what you type and the project's files go. Cancel starts nothing; Start
// starts it (and asks again in a new Workbench); Always is remembered. A plain shell doesn't ask.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()`);
  assert.ok(p.w > 0, `${expr} is on screen`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

// The top bar's agent control: its menu, open.
async function openMenu(wb) {
  if (await wb.eval(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row')`)) return;
  await click(wb, `document.getElementById('agent-pick')`);
  await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row[data-kind="claude"]')`, 5000);
}

test('Workbench: Meridian asks before an online agent starts; Cancel, Start, Always', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wc-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', `console.log("AGENT claude"); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-test-ai-consent'] });
  let wb;
  // The agent menu's Claude Code row (the top bar's control opens the menu first: openMenu).
  const claudeButton = `document.querySelector('.am-row[data-kind="claude"] .am-main')`;
  const modalText = `document.getElementById('modal-overlay')?.hidden === false ? document.getElementById('modal-overlay').textContent : ''`;
  const claudeTerms = `S.terms.filter((t) => t.kind === 'claude').length`;
  const openWorkbench = async () => {
    wb = await b.page('chrome://workbench');
    // After a reload the page's HTML (its welcome shown) comes before its scripts: wait for them.
    await wb.waitFor(`!window.leaving && typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
    if (!(await wb.eval('!!S.project'))) {
      await wb.eval(`document.querySelector('#open-folder').click()`);
      await wb.waitFor('!!S.project');
    }
    await wb.waitFor(`!!S.info?.agents?.claude?.installed && !!document.getElementById('agent-pick')`, 10000);
  };
  // Reloads the page. The old one still answers for a moment: marked, so openWorkbench waits for the new.
  const leave = async () => {
    await wb.eval('window.leaving = true, location.reload(), true').catch(() => {});
    wb.close();
  };
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    await openWorkbench();

    // Claude Code: the question first, nothing started.
    await openMenu(wb); await click(wb, claudeButton);
    await wb.waitFor(`${modalText}.includes('Anthropic (Claude)')`);
    assert.equal(await wb.eval(claudeTerms), 0);
    await click(wb, `document.querySelector('#modal-overlay [data-a="cancel"]')`);
    await wb.waitFor(`document.getElementById('modal-overlay').hidden`);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(await wb.eval(claudeTerms), 0, 'Cancel starts nothing');

    // News about the agents arriving while the button is pressed (the bar draws again) loses no click.
    const at = await wb.eval(`(() => { const r = document.getElementById('agent-pick').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const mouse = (type) => wb.cdp.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await mouse('mousePressed');
    await wb.eval('renderLauncher(), true');
    await mouse('mouseReleased');
    await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row')`, 5000);

    // Start: it starts; the next one doesn't ask; not remembered past a restart.
    await openMenu(wb); await click(wb, claudeButton);
    await wb.waitFor(`${modalText}.includes('Anthropic (Claude)')`);
    await click(wb, `document.querySelector('#modal-overlay [data-a="ok"]')`);
    await wb.waitFor(`${claudeTerms} === 1`);
    await openMenu(wb); await click(wb, claudeButton);
    await wb.waitFor(`${claudeTerms} === 2`);
    assert.equal(await wb.eval(modalText), '');
    assert.equal(await wb.eval(`window.workbench.aiConsent('codex')`), '', 'another agent is still asked about');

    // A yes holds until the browser restarts, in every Workbench and in Ask.
    await leave();
    await openWorkbench();
    assert.equal(await wb.eval(`window.workbench.aiConsent('claude')`), 'always', 'said yes in this run');

    // Taken back in Settings it asks again; Always is remembered for this agent.
    await b.eval(`app.$.tabstrip.handler_.forgetAiConsent('claude-code'), true`);
    await wb.waitFor(`window.workbench.aiConsent('claude').then((s) => s === '')`);
    await leave();
    await openWorkbench();
    await openMenu(wb); await click(wb, claudeButton);
    await wb.waitFor(`${modalText}.includes('Anthropic (Claude)')`);
    await click(wb, `document.querySelector('#modal-overlay [data-a="always"]')`);
    await wb.waitFor(`${claudeTerms} >= 1`);
    await wb.waitFor(`window.workbench.aiConsent('claude').then((s) => s === 'always')`);
    await leave();
    await openWorkbench();
    const n = await wb.eval(claudeTerms);
    await openMenu(wb); await click(wb, claudeButton);
    await wb.waitFor(`${claudeTerms} === ${n + 1}`);
    assert.equal(await wb.eval(modalText), '', 'Always: no question');
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
