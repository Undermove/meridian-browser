// The Workbench's top bar holds one agent control (the maker's mark, the name, a caret), whatever
// the window's width and however many agents are installed: its menu lists them all. Each one starts
// from there and becomes the control's agent; an OpenCode session shows in Mission Control under its
// tab's name. (It used to be a row of letter tiles that went into a "More" menu on a small screen.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const AGENTS = ['claude', 'codex', 'gemini', 'copilot', 'opencode', 'cursor-agent', 'qwen', 'amp', 'goose', 'droid', 'grok'];

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()`);
  assert.ok(p.w > 0, `${expr} is on screen`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

// The agent control's menu, clicked again if it didn't open.
async function openMenu(wb) {
  for (let i = 0; ; i++) {
    await click(wb, `document.getElementById('agent-pick')`);
    try { await wb.waitFor(`!document.getElementById('popover').hidden && document.querySelectorAll('.am-row').length > 3`, 2000); return; } catch (e) { if (i === 3) throw e; }
  }
}

test('Workbench top bar: one agent control on a small screen; its menu starts each agent', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wl-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  // Every agent "installed": a stand-in that says which it is and waits.
  for (const a of AGENTS) {
    standIn(bin, a, `console.log("AGENT ${a}"); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  }
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--window-size=900,700'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    await wb.waitFor(`!!S.info?.agents?.droid?.installed`, 10000);
    // One control in the bar, with a drawn mark (no letter tiles), on screen in full.
    const bar = await wb.eval(`(() => { const b = document.getElementById('launcher'); const p = document.getElementById('agent-pick'); const r = p.getBoundingClientRect(); return { n: b.children.length, text: p.textContent.trim(), svg: !!p.querySelector('.mark svg'), letters: p.querySelector('.mark').textContent.trim(), inView: r.right <= innerWidth && r.width > 0 }; })()`);
    assert.deepEqual(bar, { n: 1, text: 'Claude Code', svg: true, letters: '', inView: true });

    // The menu: every installed agent, each with its mark; Droid starts from it and becomes the control's.
    await openMenu(wb);
    const rows = await wb.eval(`[...document.querySelectorAll('.am-row')].map((r) => [r.dataset.kind, !!r.querySelector('.mark svg'), r.querySelector('.mark').textContent.trim()])`);
    assert.deepEqual(rows.map((r) => r[0]), ['claude', 'codex', 'gemini', 'copilot', 'opencode', 'cursor', 'qwen', 'amp', 'goose', 'droid', 'grok', 'shell']);
    assert.ok(rows.every((r) => r[1] && !r[2]), `marks, no letters: ${JSON.stringify(rows)}`);
    await click(wb, `document.querySelector('.am-row[data-kind="droid"] .am-main')`);
    await wb.waitFor(`document.getElementById('popover').hidden`);
    await wb.waitFor(`S.terms.some((t) => t.kind === 'droid')`, 10000);
    await wb.waitFor(`document.getElementById('agent-pick').textContent.trim() === 'Droid'`, 5000);

    // OpenCode starts too, and shows in Mission Control under its tab's name.
    await openMenu(wb);
    await click(wb, `document.querySelector('.am-row[data-kind="opencode"] .am-main')`);
    await wb.waitFor(`S.terms.some((t) => t.kind === 'opencode')`, 10000);
    const name = await wb.eval(`termName(S.terms.find((t) => t.kind === 'opencode'))`);
    const state = () => b.eval('app.$.tabstrip.handler_.getMissionState().then(({snapshotJson}) => JSON.parse(snapshotJson))');
    let node;
    for (let i = 0; i < 50 && !node; i++) {
      node = (await state()).nodes.find((n) => n.kind === 'session' && /OpenCode/.test(n.sublabel || n.label) && n.label === name);
      if (!node) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(node, `OpenCode is in Mission Control as “${name}”: ${JSON.stringify((await state()).nodes.map((n) => [n.label, n.sublabel]))}`);

  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
