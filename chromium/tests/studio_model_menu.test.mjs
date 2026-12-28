// Studio's model menu holds still while it is open: scrolled down, it stays there (agents' logos
// name their gradients anew each time, and that alone used to draw the menu again every tick, back
// at its top).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { realGit, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('Studio: the open model menu is not drawn again by itself and keeps where it was scrolled', async () => {
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  const proj = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-proj-')));
  fs.writeFileSync(path.join(proj, 'a.txt'), 'x\n');
  standIn(bin, 'claude', `if (process.argv.includes('--version')) console.log('2.1.0 (Claude Code)'); else setInterval(() => {}, 1000);`);
  realGit(bin);
  const b = await launch(['about:blank'], { profile, args: [`--meridian-agents-path=${bin}`, `--meridian-test-project=${proj}`, `--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    // Low enough that the menu, with the agents to install, has to scroll.
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 500, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on`, 20000);
    await wb.eval(`(stShow('studio'), stRender(), true)`);
    await wb.waitFor(`!!document.querySelector('#st-model [data-llm-open]')?.getClientRects().length`, 15000);
    await wb.eval(`(ST.llmMenu = true, ST.whoMore = true, stRender(), true)`);
    await wb.waitFor(`!!document.querySelector('.st-who-menu [data-who-install]')`);
    const [scroll, client] = await wb.eval(`(() => { const m = document.querySelector('.st-who-menu'); return [m.scrollHeight, m.clientHeight]; })()`);
    assert.ok(scroll > client, `the menu scrolls (${scroll} > ${client})`);
    await wb.eval(`(() => { const m = document.querySelector('.st-who-menu'); window.stMenuEl = m; m.scrollTop = m.scrollHeight; window.stMenuTop = m.scrollTop; return true; })()`);
    // Several ticks (700 ms each).
    await sleep(4000);
    const r = await wb.eval(`(() => { const m = document.querySelector('.st-who-menu'); return { same: m === window.stMenuEl, top: m.scrollTop, was: window.stMenuTop }; })()`);
    assert.ok(r.was > 0, 'it was scrolled down');
    assert.equal(r.same, true, 'the same menu, not drawn again');
    assert.equal(r.top, r.was, 'still where it was scrolled');
    // A real change still draws it: closed.
    await wb.eval(`(ST.llmMenu = false, stRender(), true)`);
    await wb.waitFor(`!document.querySelector('.st-who-menu')`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [profile, bin, proj]) fs.rmSync(d, { recursive: true, force: true });
  }
});
