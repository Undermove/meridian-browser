// The Private scene's box (docs/index.html) and its flying copies: through both hand-overs the copies lie
// on the real parts, so nothing is seen to jump as one takes over from the other.

import { test, expect } from './fixtures.mjs';
import { landed, crossY, jump, goTo, state, ended } from './scene-helpers.mjs';

const BIG = { viewport: { width: 1280, height: 800 } };
test.describe.configure({ timeout: 90000 });

async function load(open) {
  const page = await open(null, BIG);
  await page.goto('docs/index.html');
  await landed(page);
  return page;
}

// How far each shown copy of a part of the box lies from its real part: the largest difference between
// the two outlines' edges on screen, in px, by part. (Read while the real scene still shows: a hidden
// part's children measure as lying flat on it.)
const apart = (page) => page.evaluate(() => {
  const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const name = (e) => (e.classList.contains('lockd') ? 'lock' : e.classList.contains('pp') ? 'floor' : e.classList.contains('wl') ? 'wall' : e.classList.contains('it') ? e.textContent.trim() : null);
  const real = {}, off = {};
  for (const e of document.querySelectorAll('#pvs > *')) { const n = name(e); if (n) (real[n] = real[n] || []).push(box(e)); }
  const seen = {};
  for (const h of document.querySelectorAll('.lkw > div')) {
    const c = h.querySelector('.lk-c'), n = c && h.style.display !== 'none' && h.querySelector('.pvw') ? name(c) : null;
    if (!n) continue;
    const k = seen[n] = (seen[n] || 0) + 1, r = real[n][k - 1], b = box(h);
    off[n] = Math.max(off[n] || 0, ...b.map((v, i) => Math.abs(v - r[i])));
  }
  return off;
});
// the copies are in, and the real scene still shows under them (HAND: a place in the hand-over where both hold)
const HAND = .034;
const both = (page) => page.evaluate(() => [+document.querySelector('.lkw').style.opacity > .9, +(document.querySelector('.pvf').style.opacity || 1) > .5, document.querySelectorAll('#pvs > .lk-hide').length]);
const PARTS = ['Cards', 'History', 'Logins', 'Passwords', 'Tabs', 'floor', 'lock', 'wall'];

for (const [name, k, from, r] of [['leaving for Download', 6, 0, HAND], ['arriving from the AI scene', 5, 0, 1 - HAND], ['going back to the AI scene', 5, 1, 1 - HAND]]) {
  test(`${name}: the copies of the box's wall lie on the wall`, async ({ open }) => {
    const page = await load(open);
    await goTo(page, k, from);
    await ended(page);
    await goTo(page, k, r);
    await expect.poll(() => both(page), { timeout: 20000 }).toEqual([true, true, 0]);
    const off = await apart(page);
    expect(Object.keys(off).sort()).toEqual(PARTS);
    expect(off.wall).toBeLessThan(1.5);
    expect(off.floor).toBeLessThan(1.5);
    expect(off.lock).toBeLessThan(1.5);
  });
}

test('a blow under way when the copies take over: the box and what is in it stand still under them', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 5, 1);
  await ended(page);
  const y = await crossY(page, 6, HAND);
  // the crossing starts just after a tracker has hit: the box is knocked and the blocks are being thrown
  await page.evaluate((y) => new Promise((done) => new MutationObserver((m, o) => { o.disconnect(); setTimeout(() => { scrollTo({ top: y, behavior: 'instant' }); done(); }, 90); })
    .observe(document.querySelector('#pvn'), { childList: true, characterData: true, subtree: true })), y);
  await expect.poll(() => both(page), { timeout: 20000 }).toEqual([true, true, 0]);
  // long enough for a thrown block to slide a good way, and for a tracker already sent to land its blow
  const worst = {};
  const n0 = await page.locator('#pvn').textContent();
  for (let i = 0; i < 12; i++) {
    const off = await apart(page);
    for (const p in off) worst[p] = Math.max(worst[p] || 0, off[p]);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
  }
  expect(Object.keys(worst).sort()).toEqual(PARTS);
  for (const p of PARTS) expect(worst[p], p).toBeLessThan(1.5);
  expect(await page.locator('#pvn').textContent()).toBe(n0);

  // handed back, the scene goes on: the trackers return
  await jump(page, (await crossY(page, 5, 1)) + 40);
  await ended(page);
  expect((await state(page)).pvwHold).toBe(false);
  await expect.poll(async () => +(await page.locator('#pvn').textContent()), { timeout: 15000 }).toBeGreaterThan(+n0);
});
