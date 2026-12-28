// The new Studio shows itself once: the invitation by the switch, the console's letters gathering
// into the practice Studio, the person's own note on a line, then the real Studio. With reduced
// motion the same path without the flight; «Not now» and Esc end it for good.
//   MERIDIAN_SHOTS=<dir>: pictures of each step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.MERIDIAN_SHOTS;
async function shot(wb, name) {
  if (!SHOTS) return;
  const { data } = await wb.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  fs.writeFileSync(path.join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
}
async function click(wb, sel) {
  await wb.waitFor(`!!document.querySelector(${JSON.stringify(sel)})?.getClientRects().length`);
  const [x, y] = await wb.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
const key = async (wb, k, code) => { for (const type of ['keyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); };
// White words on the button's own ground: 1 would be white on white.
const contrast = (wb, sel) => wb.eval(`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const lum = (v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; if (d[3] < 250) return 1; return [0.2126, 0.7152, 0.0722].reduce((n, k, i) => { const x = d[i] / 255; return n + k * (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); }, 0); };
  const [a, b] = [lum(s.color), lum(s.backgroundColor)]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); })()`);
const did = (wb) => wb.eval(`stShownAll().map((x) => x.did)`);

async function open(fn) {
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, '--meridian-no-notify', '--meridian-test-intro'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on`, 20000);
    await fn(wb);
  } finally {
    wb?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
const reload = async (wb) => {
  await wb.eval(`(window.stiOld = true, location.reload(), true)`).catch(() => {});
  await wb.waitFor(`!window.stiOld && typeof ST === 'object' && ST.on`, 20000);
};

test('the invitation, the letters into the practice Studio, a note by hand, the real Studio; once', async () => {
  await open(async (wb) => {
    await wb.waitFor(`!!document.querySelector('.sti-card')`, 10000);
    await sleep(700);
    await shot(wb, 'intro-card-0');
    // It covers neither the switch nor the keyboard.
    assert.equal(await wb.eval(`(() => { const a = document.querySelector('.sti-card').getBoundingClientRect(), s = document.querySelector('#st-switch-dock').getBoundingClientRect(); return a.top >= s.bottom && a.right <= innerWidth && !document.querySelector('.sti-card').contains(document.activeElement); })()`), true);
    assert.ok(await contrast(wb, '.sti-card [data-sti="show"]') >= 3, 'the main button is seen');
    if (SHOTS) for (let i = 1; i < 9; i++) { await sleep(420); await shot(wb, `intro-card-${i}`); }
    await click(wb, '.sti-card [data-sti="show"]');
    if (SHOTS) for (let i = 0; i < 16; i++) { await shot(wb, `intro-play-${String(i).padStart(2, '0')}`); await sleep(120); }
    await wb.waitFor(`document.querySelector('#st-intro').dataset.beat === '0'`, 15000);
    assert.equal(await wb.eval(`document.querySelector('.sti-card')`), null);
    await sleep(700);
    await shot(wb, 'intro-tour-0');
    await click(wb, '#st-intro [data-sti="next"]');
    await sleep(900);
    await shot(wb, 'intro-tour-1');
    await click(wb, '#st-intro [data-sti="next"]');
    // The third goes on by itself.
    await wb.waitFor(`document.querySelector('#st-intro').dataset.beat === '3'`, 8000);
    await shot(wb, 'intro-tour-3');
    await click(wb, '#st-intro .st-dl .A');
    await wb.waitFor(`document.activeElement?.matches('.sti-note textarea')`);
    await wb.cdp.send('Input.insertText', { text: 'Even more <sparks>' });
    await click(wb, '.sti-note [type="submit"]');
    if (SHOTS) for (let i = 0; i < 4; i++) { await shot(wb, `intro-note-${i}`); await sleep(90); }
    await wb.waitFor(`document.querySelector('.sti-chip').textContent === 'game.js:2 · Even more <sparks>'`);
    await sleep(800);
    await shot(wb, 'intro-tour-4');
    assert.ok(await contrast(wb, '.sti-chip') >= 3, 'the note is seen in the message');
    // Nothing of it was real: no chat, no terminal.
    assert.equal(await wb.eval(`S.terms.length`), 0);
    await click(wb, '#st-intro [data-sti="next"]');
    await wb.waitFor(`!document.querySelector('#st-intro') && ST.view === 'studio'`);
    assert.deepEqual(await did(wb), ['invited', 'done']);
    await reload(wb);
    await sleep(2500);
    assert.equal(await wb.eval(`document.querySelector('.sti-card, #st-intro')`), null, 'once');
  });
});

test('reduced motion: no flight, nothing goes on by itself; Esc ends it; it fits a narrow window', async () => {
  await open(async (wb) => {
    await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'dark' }] });
    await reload(wb);
    await wb.waitFor(`!!document.querySelector('.sti-card.calm')`, 10000);
    await shot(wb, 'intro-calm-card');
    await click(wb, '.sti-card [data-sti="show"]');
    await wb.waitFor(`document.querySelector('#st-intro').dataset.beat === '0'`, 1000);
    await sleep(4600);
    assert.equal(await wb.eval(`document.querySelector('#st-intro').dataset.beat`), '0');
    for (const beat of [1, 2, 3]) { await click(wb, '#st-intro [data-sti="next"]'); await wb.waitFor(`document.querySelector('#st-intro').dataset.beat === '${beat}'`); }
    await shot(wb, 'intro-calm-tour');
    for (const [w, h] of [[760, 700], [420, 700]]) {
      await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(200);
      await shot(wb, `intro-narrow-${w}`);
      assert.deepEqual(await wb.eval(`[...document.querySelectorAll('.sti-bar, .sti-bar button, .st-dl .A')].map((e) => e.getBoundingClientRect()).filter((r) => r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight).length`), 0, `${w}px`);
    }
    await key(wb, 'Escape', 27);
    await wb.waitFor(`!document.querySelector('#st-intro')`);
    assert.deepEqual(await did(wb), ['invited', 'skipped']);
  });
});

test('in the sidebar: a card for those Studio is for; a click goes straight into the introduction; put away, it stays away', async () => {
  const start = async (mode, onboarded = true) => {
    const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
    fs.mkdirSync(path.join(profile, 'Default'));
    fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { onboarded, mode, last_version: '99.0.0' } }));
    const args = [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, '--meridian-no-notify', '--meridian-test-intro'];
    const up = async () => { const b = await launch(['about:blank'], { profile, args }); await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000); return b; };
    return { b: await up(), up, end: (b) => b.close().finally(() => fs.rmSync(profile, { recursive: true, force: true })) };
  };
  const CARD = `${SB}.querySelector('#studioIntro')`;
  await Promise.all([
    (async () => {
      const s = await start('developer');
      let wb;
      try {
        await s.b.waitFor(`!!${CARD}`, 10000);
        assert.equal(await s.b.eval(`(() => { const r = ${CARD}.getBoundingClientRect(), w = ${CARD}.querySelector('.si-words b'); return r.width > 120 && r.height < 70 && w.scrollWidth <= w.clientWidth + 1; })()`), true, 'small, its words whole');
        await s.b.eval(`${CARD}.querySelector('.si-go').click()`);
        wb = await s.b.page('chrome://workbench');
        // (Its first beats go on by themselves: a busy computer may show the second already.)
        await wb.waitFor(`Number(document.querySelector('#st-intro')?.dataset.beat ?? -1) >= 0`, 45000);
        assert.equal(await wb.eval(`new URL(location.href).searchParams.get('intro')`), null, 'a reload would not play it again');
        await s.b.waitFor(`!${CARD}`, 5000);
        assert.deepEqual(await did(wb), ['sidebar', 'opened']);
        assert.equal(await wb.eval(`document.querySelector('.sti-card')`), null, 'no second invitation');
        // The browser keeps it, for the list of what was shown.
        await key(wb, 'Escape', 27);
        await wb.waitFor(`wb.studioInfo().then((i) => i.shown.map((x) => x.did).join() === 'sidebar,opened,skipped' && i.shown.every((x) => x.at > 1.7e12))`, 5000);
      } finally { wb?.close(); await s.end(s.b); }
    })(),
    (async () => {
      const s = await start('developer');
      let b = s.b;
      try {
        await b.waitFor(`!!${CARD}`, 10000);
        await b.eval(`${CARD}.querySelector('.si-close').click()`);
        await b.waitFor(`!${CARD}`, 5000);
        await b.quit();
        b = await s.up();
        await sleep(1500);
        assert.equal(await b.eval(`!!${CARD}`), false, 'not after a restart either');
      } finally { await s.end(b); }
    })(),
  ]);
  // Everyday browsing: Studio isn't for them.
  const s = await start('everyday');
  try { await sleep(1500); assert.equal(await s.b.eval(`!!${CARD}`), false); } finally { await s.end(s.b); }
});
