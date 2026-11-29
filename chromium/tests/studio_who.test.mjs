// 1.5.3: Studio is off on a release build. A new profile's first-run tour asks «Кто вы?»: a designer
// or a manager gets Studio, a developer doesn't. A profile that went through the tour before (an
// update) sees no question and no Studio until Settings › AI › Studio is switched on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const OB = `app.$.onboarding.shadowRoot`;
const step = `app.$.onboarding.open && ${OB}.getElementById('root').dataset.step`;
const SHOW_SETTINGS = 13;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function emptyDirs() {
  const none = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-noarc-'));
  return { none, args: ['--meridian-test-who', '--meridian-onboarding', `--meridian-arc-dir=${none}`, `--meridian-chrome-dir=${none}`, '--lang=en-US'] };
}

async function studioOn(b) {
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  for (let i = 0; i < 50; i++) {
    const info = await wb.eval('window.workbench.studioInfo ? window.workbench.studioInfo() : null').catch(() => null);
    if (info) return !!info.enabled;
    await sleep(200);
  }
  throw new Error('no studioInfo');
}

async function pickInTour(b, persona) {
  await b.waitFor(`${step} === 'hello'`);
  await b.click(`${OB}.getElementById('next')`);
  await b.waitFor(`${step} === 'hero'`);
  await b.eval(`(() => { const o = app.$.onboarding; o.heroPersona_ = ${JSON.stringify(persona)}; o.requestUpdate(); })()`);
  await sleep(200);
  await b.click(`${OB}.getElementById('next')`);
  await b.waitFor(`${step} !== 'hero'`);
  // The rest of the tour skipped: its end opens Studio or the Workbench as picked.
  await b.eval('app.$.onboarding.onSkipClick_()');
  await b.waitFor('!app.$.onboarding.open');
}

for (const [persona, expected] of [['designer', true], ['manager', true], ['developer', false]]) {
  test(`first run of a new profile: «Кто вы?» is asked; ${persona} → Studio ${expected ? 'on' : 'off'}`, async () => {
    const d = emptyDirs();
    const b = await launch(['about:blank'], { args: d.args });
    try {
      await pickInTour(b, persona);
      if (expected) {
        // The tour's end opens Studio itself: on screen over the whole tab, not the Workbench under a «Studio» switch.
        const st = await b.page('chrome://workbench', 20000);
        await st.waitFor(`document.body.classList.contains('studio-view') && (() => { const r = document.querySelector('#studio').getBoundingClientRect(); return r.top === 0 && r.height >= innerHeight - 1 && document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('#studio'); })()`, 15000);
      }
      assert.equal(await studioOn(b), expected);
    } finally {
      await b.close();
      fs.rmSync(d.none, { recursive: true, force: true });
    }
  });
}

test('an updated profile (tour done before): no «Кто вы?», Studio off; the Settings switch turns it on', async () => {
  const d = emptyDirs();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { onboarded: true } }));
  const b = await launch(['about:blank'], { profile, args: d.args.filter((a) => a !== '--meridian-onboarding') });
  try {
    await sleep(1500);
    assert.equal(await b.eval('!!app.$.onboarding.open'), false, 'no tour for an updated profile');
    assert.equal(await studioOn(b), false);
    // Settings › AI › Workbench › Studio, clicked as the person does.
    const ST = 'app.$.settings.shadowRoot';
    await b.eval(`app.$.tabstrip.runCommand(SHOW_SETTINGS, 0)`.replace('SHOW_SETTINGS', String(SHOW_SETTINGS)));
    await b.waitFor(`app.$.settings.open && !!${ST}.getElementById('member')`);
    await b.eval(`[...${ST}.querySelectorAll('.tab')].find((t) => t.dataset.id === 'ai').click()`);
    await b.waitFor(`!!${ST}.getElementById('ai')`);
    await b.waitFor(`!!${ST}.getElementById('studioEnabled')`);
    assert.equal(await b.eval(`${ST}.getElementById('studioEnabled').checked`), false);
    await b.eval(`${ST}.getElementById('studioEnabled').click()`);
    await b.waitFor(`app.$.tabstrip.handler_.getSettings().then((r) => r.settings.studioEnabled)`);
    await sleep(500);
    const tabs = await b.page('chrome://workbench');
    await tabs.eval('location.reload()');
    await sleep(1500);
    assert.equal(await tabs.eval('window.workbench.studioInfo().then((i) => !!i.enabled)'), true);
  } finally {
    await b.close();
    fs.rmSync(d.none, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
