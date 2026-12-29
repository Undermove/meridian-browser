// Since 1.5.6 Studio is in every build, for everyone. A new profile's first-run tour asks «Кто вы?»:
// a designer or a manager lands in Studio, a developer in the Workbench (Studio one switch away). A
// profile that went through the tour before (an update) has Studio too, and Settings has no switch
// for it.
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
  return { none, args: ['--meridian-test-who', '--meridian-onboarding', `--meridian-arc-dir=${none}`, `--meridian-chrome-dir=${none}`, `--meridian-agents-path=${none}`, '--lang=en-US'] };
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
  await b.waitFor(`${step} === 'hello'`, 10000, `(() => { const o = app.$.onboarding, t = app.$.tabstrip; return JSON.stringify({ open: o.open, step: o.shadowRoot.getElementById('root')?.dataset.step, asked: t.onboardingShown_, wanted: t.state_?.onboarding, little: t.state_?.little, seen: document.visibilityState }); })()`);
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
  test(`first run of a new profile: «Кто вы?» is asked; ${persona} → ${expected ? 'Studio opens' : 'the Workbench, Studio still there'}`, async () => {
    const d = emptyDirs();
    const b = await launch(['about:blank'], { args: d.args });
    try {
      await pickInTour(b, persona);
      if (expected) {
        // The tour's end opens Studio itself: on screen over the whole tab, not the Workbench under a «Studio» switch.
        const st = await b.page('chrome://workbench', 20000);
        await st.waitFor(`document.body.classList.contains('studio-view') && (() => { const r = document.querySelector('#studio').getBoundingClientRect(); return r.top === 0 && r.height >= innerHeight - 1 && document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('#studio'); })()`, 15000);
      }
      assert.equal(await studioOn(b), true);
    } finally {
      await b.close();
      fs.rmSync(d.none, { recursive: true, force: true });
    }
  });
}

test('an updated profile (tour done before): no tour, Studio there; Settings has no Studio switch', async () => {
  const d = emptyDirs();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  // Even one that turned Studio off in 1.5.5's Settings.
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { onboarded: true, studio: { enabled: false } } }));
  const b = await launch(['about:blank'], { profile, args: d.args.filter((a) => a !== '--meridian-onboarding') });
  try {
    await sleep(1500);
    assert.equal(await b.eval('!!app.$.onboarding.open'), false, 'no tour for an updated profile');
    assert.equal(await studioOn(b), true);
    const ST = 'app.$.settings.shadowRoot';
    await b.eval(`app.$.tabstrip.runCommand(${SHOW_SETTINGS}, 0)`);
    await b.waitFor(`app.$.settings.open && !!${ST}.getElementById('member')`);
    await b.eval(`[...${ST}.querySelectorAll('.tab')].find((t) => t.dataset.id === 'ai').click()`);
    await b.waitFor(`!!${ST}.getElementById('workbenchGroup')`);
    assert.equal(await b.eval(`!!${ST}.getElementById('studioEnabled')`), false, 'no Studio switch');
  } finally {
    await b.close();
    fs.rmSync(d.none, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
