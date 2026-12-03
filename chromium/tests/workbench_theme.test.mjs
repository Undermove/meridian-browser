// The Workbench follows Meridian's light or dark, all of it (feedback 03.12): with the Calm look the
// page stayed light under a dark Meridian while its terminal and the Ask panel went dark, and the
// «Studio | Workbench» switch drew its dark pill behind dark words, unreadable. Now the look has a
// dark side too, its editor follows, and the picked button reads in both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const H = 'app.$.tabstrip.handler_';
const SHOTS = process.env.MERIDIAN_SHOTS_DIR || '';

// A colour as getComputedStyle gives it (rgb(), rgba() or color(srgb …)) -> [r, g, b, a], 0–255.
const RGBA = `(c) => {
  let m = c.match(/^rgba?\\(([^)]+)\\)/);
  if (m) { const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  m = c.match(/^color\\(srgb ([^)]+)\\)/);
  if (m) { const p = m[1].split(/[ \\/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; }
  return [0, 0, 0, 0];
}`;

// What the page looks like: the scheme it gets, its background's lightness, the editor's theme, and
// the switch's picked button (its words against the pill under them).
const looks = (wb) => wb.eval(`(() => {
  const rgba = ${RGBA};
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const bodyBg = rgba(getComputedStyle(document.body).backgroundColor);
  const on = document.querySelector('#st-switch-dock .st-switch button.on');
  const pill = document.querySelector('#st-switch-dock .st-pill');
  const words = rgba(getComputedStyle(on).color);
  const under = rgba(getComputedStyle(pill).backgroundColor);
  return {
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    body: Math.round(lum(bodyBg) * 100) / 100,
    topbar: Math.round(lum(rgba(getComputedStyle(document.getElementById('topbar')).color)) * 100) / 100,
    editor: editorThemeName(),
    switchContrast: Math.round(contrast(words, under) * 10) / 10,
    picked: on.dataset.view,
  };
})()`);

async function shot(wb, name) {
  const { data } = await wb.cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
}

async function appearance(b, value) {
  await b.eval(`${H}.getSettings().then(({ settings }) => { ${H}.setSettings({ ...settings, appearance: '${value}' }); return true; })`);
}

test('Workbench and its Studio | Workbench switch follow Meridian’s light and dark, the Calm look too', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wbtheme-')));
  fs.writeFileSync(path.join(project, 'README.md'), '# Hi\n');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`,
    `--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-test-persona=developer'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`);
    await appearance(b, 'light');
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!!S.project || (document.querySelector('#welcome') && !document.querySelector('#welcome').hidden)`, 15000);
    if (!(await wb.eval('!!S.project'))) await wb.eval(`document.querySelector('#open-folder').click(), true`);
    await wb.waitFor('!!S.project', 15000);
    // A developer: the Workbench is the picked side of the switch, as on the screenshot.
    await wb.waitFor(`document.querySelector('#st-switch-dock .st-switch button.on')?.dataset.view === 'workbench'`, 15000);
    await wb.eval(`setPreset('calm', { quiet: true }).then(() => true)`);
    await wb.waitFor(`document.body.dataset.look === 'soft'`);

    // Light: a light page with dark words, a light editor.
    await wb.waitFor(`!matchMedia('(prefers-color-scheme: dark)').matches`, 10000);
    const light = await looks(wb);
    assert.equal(light.editor, 'meridian-light');
    assert.ok(light.body > 0.8, `light page: ${JSON.stringify(light)}`);
    assert.ok(light.switchContrast >= 4.5, `the picked button reads: ${JSON.stringify(light)}`);
    if (SHOTS) await shot(wb, 'workbench-calm-light.png');

    // Dark in Meridian's settings: the whole page goes dark, the Calm look and its editor too.
    await appearance(b, 'dark');
    await wb.waitFor(`matchMedia('(prefers-color-scheme: dark)').matches`, 10000);
    await new Promise((r) => setTimeout(r, 500));
    const dark = await looks(wb);
    assert.equal(dark.editor, 'meridian-dark');
    assert.ok(dark.body < 0.05, `dark page: ${JSON.stringify(dark)}`);
    assert.ok(dark.topbar > 0.5, `light words in the top bar: ${JSON.stringify(dark)}`);
    assert.ok(dark.switchContrast >= 4.5, `the picked button reads: ${JSON.stringify(dark)}`);
    if (SHOTS) await shot(wb, 'workbench-calm-dark.png');

    // The default look too, and back to light.
    await wb.eval(`setPreset('', { quiet: true }).then(() => true)`);
    await new Promise((r) => setTimeout(r, 300));
    const plain = await looks(wb);
    assert.ok(plain.body < 0.05 && plain.switchContrast >= 4.5, JSON.stringify(plain));
    await appearance(b, 'light');
    await wb.waitFor(`!matchMedia('(prefers-color-scheme: dark)').matches`, 10000);
    await new Promise((r) => setTimeout(r, 300));
    const back = await looks(wb);
    assert.ok(back.body > 0.8 && back.switchContrast >= 4.5 && back.editor === 'meridian-light', JSON.stringify(back));
  } finally {
    try { wb?.close(); } catch {}
    await appearance(b, 'system').catch(() => {});
    await b.close();
    for (const d of [project, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
