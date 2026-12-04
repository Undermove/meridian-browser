// The Workbench's crash guard: two starts in a row that never got through their plugins put it in Safe
// Mode. A normal restart with several Workbench tabs (each restored and starting at once) is not that:
// on 04.12 one shared counter for every Workbench page took those starts for failed ones and the
// Workbench came back in Safe Mode after a plain quit and relaunch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const T = 'app.$.tabstrip';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = (p) => `chrome://workbench/?project=${encodeURIComponent(p)}`;
const PLUGIN = 'review-my-changes.js';

async function pages(b, projects) {
  return Promise.all(projects.map((p) => b.page(url(p), 20000)));
}
const settled = `typeof PRO !== 'undefined' && !!PRO.custom && !PRO.bootGuard`;
const state = `({ safe: PRO.custom.safeMode, plugin: PRO.plugins.get('${PLUGIN}')?.status || '', notice: document.querySelector('#notice')?.hidden === false ? document.querySelector('#notice .msg')?.textContent || '' : '' })`;

test('a normal restart with three Workbench tabs doesn’t start in Safe Mode', { skip: process.platform === 'win32' && 'POSIX temp folders' }, async () => {
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const projects = [1, 2, 3].map((n) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `meridian-sm${n}-`))));
  const args = ['--meridian-no-notify'];
  let b;
  try {
    b = await launch(['about:blank'], { profile, args });
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (const p of projects) await b.eval(`${T}.openUrl(${JSON.stringify(url(p))})`);
    let wbs = await pages(b, projects);
    for (const wb of wbs) await wb.waitFor(settled, 20000);
    // A plugin that runs in every Workbench page (Meridian's own example, approved when added).
    assert.equal(await wbs[0].eval(`window.workbench.customAddExample('${PLUGIN}').then((r) => r, (e) => 'ERR ' + e.message)`), true);
    for (const wb of wbs) await wb.waitFor(`PRO.plugins.get('${PLUGIN}')?.status === 'active'`, 15000).catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await Promise.all(wbs.map((w) => w.eval(state).catch((x) => x.message))))); });
    for (const wb of wbs) wb.close();
    await sleep(1500);

    // Quit and start again, twice (the second time is where a shared count of 2 would trip).
    for (const round of [1, 2]) {
      await b.quit();
      b = await launch([], { profile, args });
      wbs = await pages(b, projects);
      // Every restored Workbench tab started: none of them in Safe Mode, the plugin running.
      for (const [i, wb] of wbs.entries()) {
        // (A tab restored in the background may wait until it's shown.)
        if (!(await wb.waitFor(settled, 8000).catch(() => false))) {
          await b.eval(`(() => { const t = [...${T}.tabs_.values()].find((x) => x.url.startsWith(${JSON.stringify(url(projects[i]))})); ${T}.handler_.activateTab(t.id); return true; })()`);
          await wb.waitFor(settled, 20000);
        }
      }
      await sleep(1500);
      for (const wb of wbs) {
        const s = await wb.eval(state);
        assert.deepEqual({ safe: s.safe, plugin: s.plugin }, { safe: false, plugin: 'active' }, `round ${round}: ${JSON.stringify(s)}`);
        assert.doesNotMatch(s.notice, /didn’t finish starting/, `round ${round}`);
      }
      for (const wb of wbs) wb.close();
    }
  } finally {
    await b?.close();
    for (const d of [profile, ...projects]) fs.rmSync(d, { recursive: true, force: true });
  }
});

// The guard still works: a plugin that keeps the page from finishing its start (here it reloads the page
// while it loads, as a crash would) twice in a row: the third start is in Safe Mode, and says why.
test('a page whose plugins never let it finish starting comes up in Safe Mode on the third try', { skip: process.platform === 'win32' && 'POSIX temp folders' }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-sm-')));
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, '--meridian-no-notify', '--meridian-test-dialog-answer=Run this plugin'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval(`${T}.openUrl('chrome://workbench')`);
    let wb = await b.page('chrome://workbench');
    await wb.waitFor(settled, 20000);
    const root = await wb.eval(`window.workbench.customState().then((s) => s.root)`);
    // Reloads the page when it runs: at most three times (then it stays, so the test can look).
    fs.writeFileSync(path.join(root, 'plugins', 'boom.js'),
      `const n = Number(sessionStorage.getItem('boom') || 0); if (n < 3) { sessionStorage.setItem('boom', String(n + 1)); location.reload(); }\n`);
    await wb.waitFor(`PRO.custom?.plugins?.some((p) => p.file === 'boom.js')`, 15000);
    await wb.eval(`window.workbench.customApprovePlugins().then(() => true, () => true)`);
    wb.close();
    // The page reloads by itself; it settles in Safe Mode.
    const end = Date.now() + 30000;
    let s;
    while (Date.now() < end) {
      try {
        wb = await b.page('chrome://workbench', 2000);
        s = await wb.eval(`typeof PRO !== 'undefined' && PRO.custom ? ${state} : null`);
        wb.close();
        if (s?.safe && /didn’t finish starting twice/.test(s.notice)) break;
      } catch {}
      await sleep(200);
    }
    assert.equal(s?.safe, true, JSON.stringify(s));
    assert.match(s.notice, /didn’t finish starting twice in a row/);
    // Its first run (approved live) reloaded the page; two starts ran it and never finished; the third
    // is in Safe Mode and didn't run it.
    wb = await b.page('chrome://workbench');
    assert.equal(Number(await wb.eval(`sessionStorage.getItem('boom')`)), 3, 'Safe Mode on the third start');
    await wb.eval(`window.workbench.customSafeMode(false).then(() => true, () => true)`);
    wb.close();
  } finally {
    await b.close();
    fs.rmSync(project, { recursive: true, force: true });
  }
});
