// «Кто вы сегодня?» in the first-run tour fits any window: four blob-stickers in one row, scaled to
// the room there is; nothing scrolls, no head is cut, nothing runs under the tour's button, the
// hero's words and chips are whole, a chip's preview never covers those words, and no text on
// screen is under 12 px. One screenshot per window size (MERIDIAN_SHOT_DIR, else a temp folder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.MERIDIAN_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-hero-shots-'));
const OB = `app.$.onboarding.shadowRoot`;
const PICKER = `${OB}.querySelector('meridian-hero-picker')`;

// What the step looks like now, measured in the window.
const MEASURE = `(() => {
  const ob = ${OB};
  const picker = ${PICKER};
  const r = picker.shadowRoot;
  const page = ob.querySelector('.page.step-hero');
  const stage = ob.querySelector('.stage').getBoundingClientRect();
  const next = ob.querySelector('#next').getBoundingClientRect();
  const s = parseFloat(picker.style.getPropertyValue('--s'));
  const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const cards = [...r.querySelectorAll('.bs')].map((bs) => ({ card: box(bs), art: box(bs.querySelector('img.bs-hero')) }));
  const info = box(r.querySelector('.info'));
  const say = box(r.querySelector('.say'));
  const chips = [...r.querySelectorAll('.chips .chip')].map(box);
  // Text as it shows (the stickers' names are inside the zoomed row).
  let smallest = 99, where = '';
  for (const el of r.querySelectorAll('h2, .lead, .say, .chip, .calm, .note, .bs-guess')) {
    const px = parseFloat(getComputedStyle(el).fontSize) * (el.closest('.row') ? s : 1);
    if (px < smallest) { smallest = px; where = el.className || el.tagName; }
  }
  for (const el of r.querySelectorAll('.bs-name')) { const px = el.getBoundingClientRect().height ? parseFloat(getComputedStyle(el).fontSize) * s : 99; if (px < smallest) { smallest = px; where = 'bs-name'; } }
  const pb = page.getBoundingClientRect();
  const out = [];
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { if (el.closest && el.closest('.glow')) continue; const x = el.getBoundingClientRect(); if (x.width && (x.right > pb.right + 1 || x.bottom > pb.bottom + 1)) out.push((el.tagName + '.' + el.className).slice(0, 40) + ' ' + Math.round(x.right - pb.right) + '/' + Math.round(x.bottom - pb.bottom)); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(page);
  return { out: out.slice(0, 6), w: innerWidth, h: innerHeight, s, stage: box(ob.querySelector('.stage')), next: box(ob.querySelector('#next')),
    scroll: page.scrollHeight - page.clientHeight, scrollX: page.scrollWidth - page.clientWidth, cards, info, say, chips, smallest, where };
})()`;

// A chip's preview: open, measured against the hero's words, closed.
const POP = `(() => {
  const r = ${PICKER}.shadowRoot;
  r.querySelector('.chips .chip').click();
  return new Promise((done) => setTimeout(() => {
    const pop = r.querySelector('.pop'); const say = r.querySelector('.say');
    const a = pop.getBoundingClientRect(), b = say.getBoundingClientRect();
    const over = !(a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right);
    const inWin = a.top >= 0 && a.left >= 0 && a.right <= innerWidth;
    r.querySelector('.pop-x').click();
    done({ over, inWin, pop: [a.left, a.top, a.right, a.bottom].map(Math.round) });
  }, 400));
})()`;

const SIZES = [[1024, 640], [1280, 800], [1440, 900], [1728, 1117], ['full'], [900, 700]];

test('«Кто вы сегодня?» fits every window: one row of stickers, scaled; no scroll, no cut heads, nothing under the button, the preview never over the words, text ≥ 12 px', async () => {
  const b = await launch(['about:blank'], { args: ['--meridian-test-who', '--lang=en-US'] });
  try {
    await b.waitFor(`!!app?.$?.onboarding?.show`, 15000);
    await b.eval(`app.$.onboarding.show('tour').then(() => true)`);
    await b.waitFor(`${OB}.querySelector('#root')?.dataset.step === 'hello'`);
    await b.eval(`${OB}.querySelector('#next').click(), true`);
    await b.waitFor(`${PICKER}?.shadowRoot?.querySelectorAll('.bs').length === 4`);
    // The window, through its tab (the window's own UI isn't a target it maps).
    const tab = await b.page('about:blank');
    const { windowId } = await tab.cdp.send('Browser.getWindowForTarget');
    const win = (method, params) => tab.cdp.send(method, { windowId, ...params });
    const report = [];
    for (const size of SIZES) {
      if (size[0] === 'full') {
        // The whole screen (macOS full screen itself would open a Space on the person's screen).
        const scr = await b.eval('({ w: screen.width, h: screen.height })');
        await win('Browser.setWindowBounds', { bounds: { windowState: 'normal' } }).catch(() => {});
        await win('Browser.setWindowBounds', { bounds: { left: 0, top: 0, width: scr.w, height: scr.h } });
      } else {
        await win('Browser.setWindowBounds', { bounds: { windowState: 'normal' } }).catch(() => {});
        await win('Browser.setWindowBounds', { bounds: { left: 0, top: 0, width: size[0], height: size[1] } });
      }
      await sleep(1600);
      const m = await b.eval(MEASURE);
      const name = size[0] === 'full' ? 'full' : `${size[0]}x${size[1]}`;
      await b.screenshot(path.join(SHOTS, `hero-${name}.png`));
      report.push(`${name}: window ${m.w}×${m.h}, scale ${m.s}, smallest text ${m.smallest.toFixed(1)} px`);
      const at = `${name} (${m.w}×${m.h}, scale ${m.s})`;
      assert.ok(m.scroll <= 1 && m.scrollX <= 1, `${at}: the step scrolls (${m.scroll}, ${m.scrollX}): ${m.out.join(', ')}`);
      const tops = m.cards.map((c) => Math.round(c.card.t));
      assert.ok(Math.max(...tops) - Math.min(...tops) < 40, `${at}: not one row: ${tops}`);
      for (const [i, c] of m.cards.entries()) {
        assert.ok(c.art.t >= m.stage.t - 1, `${at}: hero ${i}'s head is cut (${c.art.t} < ${m.stage.t})`);
        assert.ok(c.card.l >= -1 && c.card.r <= m.w + 1, `${at}: sticker ${i} off the window sideways`);
        assert.ok(c.card.b <= m.info.t + 1, `${at}: sticker ${i} runs over the words (${c.card.b} > ${m.info.t})`);
      }
      assert.ok(m.info.b <= m.next.t - 2, `${at}: the words run under the button (${m.info.b} > ${m.next.t})`);
      assert.ok(m.chips.length >= 2 && m.chips.every((c) => c.b <= m.next.t - 2), `${at}: the chips aren't whole above the button`);
      const pop = await b.eval(POP);
      assert.equal(pop.over, false, `${at}: the preview covers the hero's words (${pop.pop})`);
      assert.ok(pop.inWin, `${at}: the preview is off the window (${pop.pop})`);
      assert.ok(m.smallest >= 11.95, `${at}: ${m.where} shows at ${m.smallest.toFixed(1)} px`);
    }
    console.error(`hero layout (shots in ${SHOTS}):\n  ${report.join('\n  ')}`);
  } finally {
    await b.close();
  }
});
