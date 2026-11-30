// The AI scene (docs/index.html, #aiw): its newspaper page is put together from two flying halves in
// the crossing from the split view, and it lies on a press bed that must hand over to its flat copy.
import { test, expect } from './fixtures.mjs';
import { landed, goTo, inFlight, ended, press } from './scene-helpers.mjs';


const BIG = { viewport: { width: 1440, height: 846 } };
test.describe.configure({ timeout: 90000 });

async function load(open) {
  const page = await open(null, BIG);
  await page.goto('docs/index.html');
  await landed(page);
  return page;
}

// The shown copies of a scene's pages: which strip of the page each is (the copy's shift inside its
// holder), and where the holder's middle lies on screen.
const pages = (page, scene) => page.evaluate((scene) => [...document.querySelectorAll('.lkw > div')]
  .filter((h) => h.style.display !== 'none' && h.querySelector('.lk-c.pp') && h.querySelector('.lk-c').closest(scene))
  .map((h) => { const r = h.getBoundingClientRect(); return { strip: h.querySelector('.lk-c').style.left, x: Math.round(r.left + r.width / 2) }; })
  .sort((a, b) => parseFloat(b.strip) - parseFloat(a.strip)), scene);

test.describe('the split view left with split view off', () => {
  async function splitOff(open) {
    const page = await load(open);
    await goTo(page, 3, 1);
    await ended(page);
    await press(page.locator('#keys'));
    await expect(page.locator('#pr')).toHaveCSS('visibility', 'hidden');
    return page;
  }

  test('the one page is torn in two, a wing for each half of the newspaper', async ({ open }) => {
    const page = await splitOff(open);
    await goTo(page, 4, .2);
    await inFlight(page);
    await expect.poll(async () => (await pages(page, '.splv')).map((p) => p.strip)).toEqual(['0px', '-380px']);
    // the hidden right page takes no part
    expect(await page.evaluate(() => ['#pl', '#pr'].map((s) => document.querySelector(s).hasAttribute('data-lk')))).toEqual([true, false]);
  });

  test('both halves of the newspaper fly in, the right one on the right', async ({ open }) => {
    const page = await splitOff(open);
    await goTo(page, 4, .7);
    await expect.poll(async () => (await pages(page, '.aiw')).map((p) => p.strip), { timeout: 15000 }).toEqual(['0px', '-380px']);
    // (held open at .7: the halves lie side by side, about a half's width apart)
    await expect.poll(async () => { const [l, r] = await pages(page, '.aiw'); return r.x - l.x; }).toBeGreaterThan(150);
  });
});

test('split view on: the two pages still become the two halves, left and right', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 4, .7);
  await expect.poll(async () => (await pages(page, '.aiw')).map((p) => p.strip), { timeout: 15000 }).toEqual(['0px', '-380px']);
  await expect.poll(async () => { const [l, r] = await pages(page, '.aiw'); return r.x - l.x; }).toBeGreaterThan(150);
  expect(await page.evaluate(() => ['#pl', '#pr'].map((s) => document.querySelector(s).hasAttribute('data-lk')))).toEqual([true, true]);
});

test.describe('the press bed under the newspaper', () => {
  // How high a thing stands in the scene, and how deep its side goes below it.
  const heights = (page) => page.evaluate(() => {
    const z = (e, pseudo) => new DOMMatrix(getComputedStyle(e, pseudo).transform).m43;
    const base = document.querySelector('#aiw .base'), pg = document.querySelector('#aipg');
    return {
      bed: [...base.querySelectorAll('.bed')].map((e) => [z(e), z(e) + z(e, '::after')]),
      editions: [...base.querySelectorAll('.edn')].map((e) => [z(e), z(e) + z(e, '::after')]),
      page: [z(pg), z(pg) + z(pg.querySelector('.fw'))],
    };
  });

  test('bed, three editions and the page stand one on another, none inside the next', async ({ open }) => {
    const page = await load(open);
    const h = await heights(page);
    expect(h.bed.length).toBe(1);
    expect(h.editions.length).toBe(3);
    // from the plate's face (0) up: each thing's underside is above the top of the one below it
    const stack = [...h.bed, ...h.editions, h.page];
    let top = 0;
    for (const [face, under] of stack) { expect(under).toBeGreaterThanOrEqual(top); expect(face).toBeGreaterThan(under); top = face; }
  });

  test('a restyled page still lies above the editions', async ({ open }) => {
    const page = await load(open);
    await goTo(page, 4, 1);
    await ended(page);
    await press(page.locator('#aiw .ab[data-a="re"]'));
    await expect(page.locator('#aipg .face')).toHaveCount(1);
    await expect(page.locator('#aipg .face')).toHaveClass(/f-re/);
    const h = await heights(page);
    expect(h.editions.length).toBe(3);
    expect(h.page[1]).toBeGreaterThanOrEqual(Math.max(...h.editions.map((e) => e[0])));
  });

  // The real plate and its shown flat copy: how far each thing on the copy lies from the real one on
  // screen (left, top, width, height), and how the copy draws their sides.
  const plate = (page) => page.evaluate(() => {
    const real = document.querySelector('#aiw .base');
    const hold = [...document.querySelectorAll('.lkw > div')].find((h) => h.style.display !== 'none' && h.querySelector('.lk-c.base') && h.querySelector('.lk-c').closest('.aiw'));
    if (!hold) return null;
    const copy = hold.querySelector('.lk-c');
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
    const off = (a, b) => Math.max(...box(a).map((v, k) => Math.abs(v - box(b)[k])));
    const on = (root) => [root, ...root.querySelectorAll('.bed, .edn, .bed > i')];
    const things = on(copy), reals = on(real);
    return {
      copies: +document.querySelector('.lkw').style.opacity, scene: +real.closest('.aif').style.opacity,
      count: things.length,
      off: Math.max(...things.map((e, k) => off(e, reals[k]))),
      sides: [...copy.querySelectorAll('.bed, .edn')].map((e) => [getComputedStyle(e, '::after').content, getComputedStyle(e).boxShadow !== 'none']),
    };
  });

  for (const [name, k, r] of [['arriving from the split view', 4, .975], ['leaving for the private scene', 5, .025]]) {
    test(`${name}: the flat copy of the plate lies on the real one, with everything on it`, async ({ open }) => {
      const page = await load(open);
      if (k === 5) { await goTo(page, 4, 1); await ended(page); }
      await goTo(page, k, r);
      // both are showing: the copies and the real scene change places here
      await expect.poll(async () => { const p = await plate(page); return !!p && p.copies > 0 && p.scene > 0; }, { timeout: 15000 }).toBe(true);
      // settled: the copy has glided home
      await expect.poll(async () => (await plate(page)).off, { timeout: 15000 }).toBeLessThan(1.5);
      const p = await plate(page);
      // the plate, the bed, three editions and the bed's three marks
      expect(p.count).toBe(8);
      // flat, a side wall would lie on its face: the copy has none and draws each side as a hard shadow
      expect(p.sides).toEqual([['none', true], ['none', true], ['none', true], ['none', true]]);
    });
  }
});
