// Light trackpad taps (macOS, chrome/browser/meridian/haptics.h) from Meridian's own UI only: a role
// picked in «Кто вы?» (generic), the designer lens landing on a new element (alignment), a colour
// picked (levelChange), Studio's «Было / Стало» wipe through the Workbench bridge (alignment). Never a
// burst (80 ms). A website reaches none of it. --meridian-test-haptics swaps the trackpad for a
// recorder (handler_.testHaptics()): nothing here touches the real one.
// The wipe's own drag logic: tests/layout/studio-haptics.test.mjs; the throttle: haptics_unittest.cc.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const MAC = process.platform === 'darwin';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TAPS = `app.$.tabstrip.handler_.testHaptics().then((r) => r.patterns)`;
// Settings › «Designer tools» on (off for a fresh profile with nobody picked in «Кто вы?»).
const H = 'app.$.tabstrip.handler_';
const designerTools = (b) => b.eval(`${H}.getSettings().then(({settings}) => ${H}.setSettings({...settings, designerTools: true})).then(() => true)`);
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Зерно</title>
<style>body{margin:0;font:14px -apple-system,sans-serif;background:#f6eee3;color:#2d2433}
.bt{display:inline-flex;align-items:center;height:40px;padding:0 18px;border-radius:20px;background:#5b3fa8;color:#fff;font-weight:600}</style>
<p id="lead" style="margin:20px;padding:20px;background:#fff">Небольшими партиями, в Москве.</p>
<span class="bt" id="btn" style="margin:20px">Выбрать зёрна</span>`;

async function serve() {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/page` };
}
const key = async (page, key, code, modifiers = 0, keyCode = 0) => {
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, modifiers, windowsVirtualKeyCode: keyCode });
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: keyCode });
};
const rect = (page, sel) => page.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
const mouse = (page, type, p) => page.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });

// Taps recorded so far (testHaptics() hands them over once); waits until `want` of them came.
async function tapsUntil(b, got, want, ms = 5000) {
  for (let i = 0; i < ms / 100; i++) {
    got.push(...(await b.eval(TAPS)));
    if (got.length >= want) return got;
    await sleep(100);
  }
  return got;
}

test('the browser UI: a known pattern taps once, an unknown one never, two at once are one (80 ms)', async () => {
  const b = await launch(['about:blank'], { args: ['--meridian-test-haptics'] });
  try {
    await b.waitFor(`!!app?.$?.tabstrip?.handler_`, 15000);
    await b.eval(TAPS);  // anything from the start
    await sleep(120);
    await b.eval(`(() => { const h = app.$.tabstrip.handler_; h.haptic('rumble'); h.haptic(''); h.haptic('alignment'); h.haptic('alignment'); h.haptic('levelChange'); return true; })()`);
    const got = await tapsUntil(b, [], 1);
    await sleep(300);
    got.push(...(await b.eval(TAPS)));
    assert.deepEqual(got, ['alignment'], 'one tap for a burst; unknown names play nothing');
    await sleep(120);
    await b.eval(`app.$.tabstrip.handler_.haptic('levelChange'), true`);
    assert.deepEqual(await tapsUntil(b, [], 1), ['levelChange'], 'after 80 ms the next one plays');
  } finally {
    await b.close();
  }
});

test('«Кто вы?»: choosing a role taps (generic)', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-haptics-studio-'));
  // «Кто вы?» is in the tour only for tests that ask for it (the harness leaves it out otherwise).
  const b = await launch(['about:blank'], { args: ['--meridian-test-haptics', '--meridian-test-who', '--meridian-studio', '--lang=en-US', `--meridian-test-studio-home=${home}`, '--meridian-no-notify'] });
  try {
    await b.waitFor(`!!app?.$?.onboarding?.show`, 15000);
    await b.eval(`app.$.onboarding.show('tour').then(() => true)`);
    await b.waitFor(`app.$.onboarding.shadowRoot.querySelector('#root')?.dataset.step === 'hello'`);
    await b.eval(`app.$.onboarding.shadowRoot.querySelector('#next').click(), true`);
    const picker = `app.$.onboarding.shadowRoot.querySelector('meridian-hero-picker')`;
    await b.waitFor(`${picker}?.shadowRoot?.querySelectorAll('.bs').length === 4`);
    await sleep(200);
    assert.deepEqual(await b.eval(TAPS), [], 'nothing before a pick');
    await b.click(`${picker}.shadowRoot.querySelector('.bs[data-id="manager"]')`);
    assert.deepEqual(await tapsUntil(b, [], 1), ['generic']);
    await sleep(150);
    await b.click(`${picker}.shadowRoot.querySelector('.bs[data-id="developer"]')`);
    const got = await tapsUntil(b, [], 1);
    assert.deepEqual(got, ['generic'], 'each pick taps once');
  } finally {
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('the designer lens: a new element under it taps (alignment), the same one doesn\'t; a colour picked taps (levelChange)', async () => {
  const { server, url } = await serve();
  const saved = MAC ? execFileSync('pbpaste') : null;  // the lens click copies the colour; the person's clipboard comes back
  const b = await launch([url], { args: ['--meridian-test-haptics'] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await designerTools(b);
    await sleep(500);  // DOMContentLoaded injection
    await key(page, 'X', 'KeyX', MAC ? 4 | 8 : 2 | 8, 88);
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`);
    await key(page, 'l', 'KeyL', 0, 76);
    await sleep(300);
    await b.eval(TAPS);
    const btn = await rect(page, '#btn'), lead = await rect(page, '#lead');
    await mouse(page, 'mouseMoved', btn);
    assert.deepEqual(await tapsUntil(b, [], 1), ['alignment'], 'onto the button');
    // Moving within the same element: no more taps.
    await mouse(page, 'mouseMoved', { x: btn.x + 3, y: btn.y });
    await mouse(page, 'mouseMoved', { x: btn.x - 3, y: btn.y + 1 });
    await sleep(500);
    assert.deepEqual(await b.eval(TAPS), [], 'the same element taps once');
    await mouse(page, 'mouseMoved', lead);
    assert.deepEqual(await tapsUntil(b, [], 1), ['alignment'], 'onto the paragraph');
    // A sweep across both, back and forth faster than 80 ms: never a burst.
    for (let i = 0; i < 6; i++) await mouse(page, 'mouseMoved', i % 2 ? lead : btn);
    await sleep(500);
    const sweep = await b.eval(TAPS);
    assert.ok(sweep.length < 6, `a sweep over 6 elements tapped ${sweep.length} times`);
    // A colour picked: the click copies it and taps.
    await sleep(150);
    await mouse(page, 'mouseMoved', btn);
    await sleep(150);
    await b.eval(TAPS);
    await mouse(page, 'mousePressed', btn);
    await mouse(page, 'mouseReleased', btn);
    const got = await tapsUntil(b, [], 1);
    assert.ok(got.includes('levelChange'), `a picked colour taps levelChange: ${got.join(', ')}`);
    page.close();
  } finally {
    if (saved) execFileSync('pbcopy', { input: saved });
    await b.close(); server.close();
  }
});

test('Studio\'s wipe: the Workbench bridge taps (alignment); unknown names don\'t', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-haptics-studio-'));
  const b = await launch(['about:blank'], { args: ['--meridian-test-haptics', '--meridian-studio', '--meridian-test-persona=designer', `--meridian-test-studio-home=${home}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`!!app?.$?.tabstrip?.handler_`, 15000);
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');  // the Workbench (Studio in it)
    wb = await b.page('chrome://workbench', 15000);
    await wb.waitFor(`typeof window.workbench?.haptic === 'function' && typeof StudioHaptics === 'object'`, 15000);
    await b.eval(TAPS);
    await sleep(120);
    await wb.eval(`window.workbench.haptic('boom'), window.workbench.haptic('alignment'), true`);
    const got = await tapsUntil(b, [], 1);
    await sleep(300);
    got.push(...(await b.eval(TAPS)));
    assert.deepEqual(got, ['alignment']);
  } finally {
    wb?.close();
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a website can\'t reach the taps: no chrome.send, no Workbench bridge, no toolkit queue in its world', async () => {
  const { server, url } = await serve();
  const b = await launch([url], { args: ['--meridian-test-haptics'] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await designerTools(b);
    await sleep(500);
    await key(page, 'X', 'KeyX', MAC ? 4 | 8 : 2 | 8, 88);  // the toolkit is up in its own world
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`);
    await sleep(300);
    await b.eval(TAPS);
    const reach = await page.eval(`(() => {
      const out = { send: typeof (window.chrome && chrome.send), workbench: typeof window.workbench, toolkit: typeof window.__meridianToolkit, core: typeof window.__meridianToolkitCore, mojo: typeof window.Mojo };
      try { chrome.send('send', ['haptic', ['generic']]); out.sent = true; } catch { out.sent = false; }
      // A page's own events don't drive the toolkit (trusted only): no lens tap from them.
      const btn = document.getElementById('btn');
      for (const t of ['pointermove', 'mousemove']) btn.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: 30, clientY: 30 }));
      return out;
    })()`);
    assert.deepEqual(reach, { send: 'undefined', workbench: 'undefined', toolkit: 'undefined', core: 'undefined', mojo: 'undefined', sent: false });
    await sleep(800);
    assert.deepEqual(await b.eval(TAPS), [], 'nothing tapped');
    page.close();
  } finally {
    await b.close(); server.close();
  }
});
