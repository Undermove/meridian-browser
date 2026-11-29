// Remix is out of the 1.5.3 release (its code stays, behind the 'meridian.remix' flag and on in
// Meridian Beta): a release build with Studio on shows no way into it — no «Ремикс» row in the
// site's controls, no panel from Studio or a command, no Remix chip for the designer in «Кто вы?».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { serveSites } from './fixtures/remix/sites.mjs';

const SC = 'app.$.siteControl.shadowRoot';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('release: no entry point into Remix, Studio on or off', async () => {
  const s = await serveSites();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: {} }));
  const b = await launch([s.dodo], { profile });
  try {
    const page = await b.page(s.dodo);
    await page.waitFor(`document.readyState === 'complete'`);
    // Not Meridian Beta (that one keeps Remix on): the build under test is a release.
    assert.equal(await b.eval(`(() => { try { return localStorage.getItem('meridian.remix'); } catch { return null; } })()`), null, 'no flag set');
    for (const studio of [false, true]) {
      await b.eval(`app.$.tabstrip.handler_.getSettings().then(({settings}) => app.$.tabstrip.handler_.setSettings({...settings, studioEnabled: ${studio}}))`).catch(() => {});
      await sleep(400);
      // The site's controls on the site's tab: Boosts and the rest, no «Ремикс».
      const row = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.url.startsWith(${JSON.stringify(s.dodo)}))`;
      await b.waitFor(`!!${row}`, 15000);
      if (!(await b.eval(`${row}.tab.isActive`))) await b.click(`${row}.shadowRoot.querySelector('.row')`);
      await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host')?.textContent === '127.0.0.1'`, 15000);
      await b.click('app.$.locationIconButton');
      await b.waitFor(`app.$.siteControl.open`);
      await sleep(300);
      assert.equal(await b.eval(`!!${SC}.getElementById('remixHint')`), false, `no Remix row (Studio ${studio ? 'on' : 'off'})`);
      assert.doesNotMatch(await b.eval(`${SC}.textContent`), /Ремикс|Remix/, 'no Remix words in the controls');
      await b.eval(`app.closeSiteControl_()`);
      // Studio's ask and the command: no panel, nothing glows.
      await b.eval(`app.$.remixPanel.show([], '', { wish: 'как YouTube', run: true })`);
      await b.eval(`app.$.remixPanel.show([], '')`);
      await sleep(400);
      assert.equal(await b.eval(`!!app.$.remixPanel.open`), false, 'no Remix panel');
    }
    // «Кто вы?»: the designer's features without Remix.
    const chips = await b.eval(`(async () => { const p = document.createElement('meridian-hero-picker'); p.selected = 'designer'; document.body.append(p); await p.updateComplete;
      const t = [...p.shadowRoot.querySelectorAll('.chips > *')].map((c) => c.textContent.trim()); p.remove(); return t; })()`);
    assert.ok(chips.length >= 2, `the designer's chips are there (${chips})`);
    assert.ok(chips.every((c) => !/Ремикс|Remix/.test(c)), `no Remix chip (${chips})`);
  } finally { await b.close(); s.close(); }
});
