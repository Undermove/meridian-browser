// The Today scene (#tdy) at its two hand-overs: arriving from the import (crossing 2) and leaving for the
// split view (crossing 3). Just inside a hand-over only the flat copies show and nothing has moved yet, so
// every tab's copy must look like the tab: the same two-tone side, no cut lines, the same place.

import { test, expect } from './fixtures.mjs';
import { landed, goTo, ended, press } from './scene-helpers.mjs';

const BIG = { viewport: { width: 1280, height: 800 } };
// (.06 of a crossing at each end is the hand-over; the parts start to move at about .07)
const LEAVE = [3, .066], ARRIVE = [2, .934];

async function load(open) {
  const page = await open(null, BIG);
  await page.goto('docs/index.html');
  await landed(page);
  return page;
}

// The Today tabs and their copies, as drawn. A copy's side is six flat layers stepping down from its
// face; `near` and `far` are the colours seen a quarter and three quarters of the way down it: of the
// layers reaching that far, the one painted last.
const look = (page) => page.evaluate(() => {
  const layer = document.querySelector('.lkw'), kids = [...layer.children];
  const rgb = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (m) return m[1].split(/[ ,/]+/).slice(0, 3).map(Number);
    const s = c.match(/color\(srgb ([^)]+)\)/);
    return s ? s[1].split(/[ ,/]+/).slice(0, 3).map((v) => Math.round(v * 255)) : null;
  };
  const placed = (e) => { const t = e.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\) matrix\(([^)]+)\)/); return { d: Math.hypot(+t[1], +t[2]), m: t[3].split(',').map(Number) }; };
  const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => +v.toFixed(1)); };
  const tabs = [...document.querySelectorAll('#tdy .tb')].map((el) => {
    const bg = rgb(getComputedStyle(el).backgroundColor), dim = (p) => +getComputedStyle(el, p).filter.match(/brightness\(([\d.]+)\)/)[1];
    return { name: el.getAttribute('aria-label'), box: box(el), near: bg.map((v) => Math.round(v * dim('::before'))), far: bg.map((v) => Math.round(v * dim('::after'))) };
  });
  const copies = kids.filter((h) => h.style.display !== 'none' && h.querySelector('.lk-k.tdy .lk-c')).map((h) => {
    const c = h.querySelector('.lk-c'), i = kids.indexOf(h), H = placed(h), w = parseFloat(h.style.width);
    const walls = kids.slice(i - 6, i).filter((e) => !e.children.length && e.style.display !== 'none').sort((a, b) => (+getComputedStyle(a).zIndex - +getComputedStyle(b).zIndex) || (kids.indexOf(a) - kids.indexOf(b)));
    const deep = Math.max(0, ...walls.map((e) => placed(e).d));
    const at = (s) => { const e = walls.filter((e) => placed(e).d >= deep * s - .01).pop(); return e ? rgb(getComputedStyle(e).backgroundColor) : null; };
    return { name: c.getAttribute('aria-label') || c.tagName, strip: h.style.overflow === 'hidden', box: box(h), deep, near: at(.25), far: at(.75),
      // the two ends of its top edge on screen
      from: [H.m[4], H.m[5]], to: [H.m[4] + H.m[0] * w, H.m[5] + H.m[1] * w], along: [H.m[0], H.m[1]],
      half: parseFloat(h.style.height) / 2, wallRound: walls.map((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius)) };
  });
  return { layer: layer.style.opacity, scene: document.querySelector('#tdy .tdyf').style.opacity, tabs, copies };
});

// Only the copies show: they are fully in, and the real scene is fully out under them.
async function copiesOnly(page, [k, r]) {
  await goTo(page, k, r);
  await expect.poll(async () => { const s = await look(page); return [s.layer, s.scene === '' ? null : +s.scene]; }, { timeout: 15000 }).toEqual(['1', 0]);
  return look(page);
}
const close = (a, b) => a && b && a.every((v, k) => Math.abs(v - b[k]) <= 2);

for (const [name, at] of [['leaving for the split view', LEAVE], ['arriving from the import', ARRIVE]]) {
  test(`${name}, a tab's copy has the tab's own two-tone side`, async ({ open }) => {
    const page = await load(open);
    await goTo(page, at[0], at[1] < .5 ? 0 : 1);
    await ended(page);
    const s = await copiesOnly(page, at);
    const rows = s.copies.filter((c) => s.tabs.some((t) => t.name === c.name));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const c of rows) {
      const t = s.tabs.find((x) => x.name === c.name);
      expect(c.deep, c.name).toBeGreaterThan(3);
      expect(close(c.near, t.near), `${c.name}: upper band ${c.near}, the tab's ${t.near}`).toBe(true);
      expect(close(c.far, t.far), `${c.name}: lower band ${c.far}, the tab's ${t.far}`).toBe(true);
    }
  });
}

test('arriving from the import, the strips a tab is put together from leave no line between them', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 2, 1);
  await ended(page);
  const s = await copiesOnly(page, ARRIVE);
  const cut = {};
  s.copies.filter((c) => c.strip).forEach((c) => (cut[c.name] = cut[c.name] || []).push(c));
  // (the rows of the import's sidebar close up several to a tab, so some tabs arrive in strips)
  expect(Object.keys(cut).filter((n) => n !== 'EM').length).toBeGreaterThan(0);
  for (const [n, strips] of Object.entries(cut)) {
    strips.sort((a, b) => a.from[0] - b.from[0]);
    strips.slice(1).forEach((c, k) => {
      const a = strips[k], len = Math.hypot(...a.along);
      // how far the left strip runs under the right one, along the tab's own edge, in screen pixels
      const under = ((a.to[0] - c.from[0]) * a.along[0] + (a.to[1] - c.from[1]) * a.along[1]) / len;
      expect(under, `${n}: strip ${k} under strip ${k + 1}`).toBeGreaterThan(.4);
      expect(under, `${n}: strip ${k} under strip ${k + 1}`).toBeLessThan(2);
    });
  }
});

test('arriving from the import, the "Pinned" tag keeps its round ends', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 2, 1);
  await ended(page);
  const s = await copiesOnly(page, ARRIVE);
  const tag = s.copies.filter((c) => c.name === 'EM').sort((a, b) => a.from[0] - b.from[0]);
  // the favourites become the tag, a strip each
  expect(tag.length).toBeGreaterThan(1);
  // the layers under its first strip are rounded like the pill, or their corners stand out past its end
  expect(tag[0].wallRound.length).toBe(6);
  for (const r of tag[0].wallRound) expect(r).toBeGreaterThanOrEqual(tag[0].half - .5);
});

test('a tab still gliding to its place when the scene breaks up is copied where it comes to rest', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 3, 0);
  await ended(page);
  // using an archived tab sends it back up the stack and every tab under it down a step (0.7 s)
  const old = page.locator('#tdy .tb.old').first(), name = await old.getAttribute('aria-label');
  await press(old);
  await expect(page.locator(`#tdy .tb[aria-label="${name}"]`)).not.toHaveClass(/\bold\b/);
  const s = await copiesOnly(page, LEAVE);
  // the real tabs, out of sight, once they have stopped
  let rest = null, last = null;
  await expect.poll(async () => { [last, rest] = [rest, JSON.stringify((await look(page)).tabs.map((t) => t.box))]; return rest === last; }, { intervals: [900], timeout: 15000 }).toBe(true);
  const tabs = (await look(page)).tabs;
  for (const t of tabs) {
    const c = s.copies.find((x) => x.name === t.name);
    expect(c, t.name).toBeTruthy();
    expect(Math.hypot(c.box[0] - t.box[0], c.box[1] - t.box[1]), `${t.name}: copy ${c.box}, tab ${t.box}`).toBeLessThan(1.5);
  }
});
