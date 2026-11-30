// Reloading the landing page (docs/index.html) part-way down. The page puts itself back where it was: in
// kinetic mode under the deck of cards, dealt from the top down to the space it was in; elsewhere at once.
// It is never scrolled back there through the spaces between.
import { test, expect, mutate } from './fixtures.mjs';
import { landed } from './scene-helpers.mjs';

const URL = 'docs/index.html';
const BIG = { width: 1280, height: 800 };
test.describe.configure({ timeout: 90000 });

// Runs before the page's own scripts on every load: every scroll position, and one sample a frame.
function watch() {
  window.__ys = [];
  window.__frames = [];
  addEventListener('scroll', () => window.__ys.push(Math.round(scrollY)));
  const tick = () => {
    const d = document.querySelector('.deck'), main = document.querySelector('main');
    if (main) {
      const box = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width].map((v) => Math.round(v)); };
      window.__frames.push({
        y: Math.round(scrollY), deck: !!d, deckOpacity: d ? +getComputedStyle(d).opacity : null,
        page: +getComputedStyle(main).opacity,
        drop: !!document.querySelector('h1.fit .l').style.transition,
        heads: d ? [...d.querySelectorAll('.fit')].map(box) : null,
        real: [...document.querySelectorAll('.space')].map((s) => box(s.querySelector('.fit'))),
        flat: d ? [...d.querySelectorAll('.dk-s')].map((c) => { const b = c.getBoundingClientRect(); return Math.round(b.width) === innerWidth && Math.round(b.left) === 0; }) : null,
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function load(open, options = {}) {
  const page = await open(URL, { viewport: BIG, init: watch, ...options });
  await landed(page).catch(() => {});
  return page;
}
// Scrolls to `y` past the top of `sel` and waits for the page to take it in.
async function park(page, sel, y) {
  await page.evaluate(([sel, y]) => scrollTo({ top: document.querySelector(sel).getBoundingClientRect().top + scrollY + y, behavior: 'instant' }), [sel, y]);
  await page.waitForTimeout(600);
  return page.evaluate(() => Math.round(scrollY));
}
async function settled(page) {
  await page.waitForFunction(() => document.querySelector('h1.fit').classList.contains('go'));
  await page.waitForFunction(() => !document.querySelector('.deck') && !document.documentElement.classList.contains('dk-fly'), null, { timeout: 15000 });
  await page.waitForTimeout(300);
}
const frames = (page) => page.evaluate(() => window.__frames);
const near = (a, b, by) => a.every((v, k) => Math.abs(v - b[k]) <= by);

test('reloaded in Download, the page comes back under the deck and is never scrolled there', async ({ open }) => {
  const page = await load(open);
  const y = await park(page, '#install', 180);
  await page.reload();
  await settled(page);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(y);
  // one move, straight there
  expect([...new Set(await page.evaluate(() => window.__ys))]).toEqual([y]);
  const fs = await frames(page);
  const flight = fs.filter((f) => f.deck);
  expect(flight.length).toBeGreaterThan(20);
  // the page is never seen at the top: hidden from the first frame, until the cards cover it
  for (const f of fs.filter((f) => f.y === 0)) expect(f.deck ? f.deckOpacity === 1 || f.page === 0 : f.page === 0).toBe(true);
  // the hero's headline is out of view: it does not drop in (the page ignores layout changes while it does)
  expect(fs.some((f) => f.drop)).toBe(false);
  // it begins with the first card flat on the screen, deals down, and ends with Download's
  expect(flight[0].deckOpacity).toBe(1);
  expect(flight[0].flat.every(Boolean)).toBe(true);
  expect(flight.some((f) => !f.flat[7])).toBe(true);
  // as the last card clears, its headline lies on the real one, where the page was left
  const clear = flight.filter((f) => f.deckOpacity < 1);
  expect(clear.length).toBeGreaterThan(2);
  for (const f of clear) {
    expect(f.y).toBe(y);
    expect(near(f.heads[7], f.real[7], 2), `${f.heads[7]} on ${f.real[7]}`).toBe(true);
  }
  // nothing is left of it, and the hero's headline did not drop in off screen
  expect(await page.evaluate(() => [document.querySelectorAll('.deck').length, document.documentElement.className, document.querySelector('.nav').className])).toEqual([0, 'kin', 'nav s7']);
});

// The deck is built once the fonts are in, so the headlines on the cards have their sizes. Until then the
// page would stand at the top for all to see: it is hidden from its first frame. The fonts come in when
// the test says so (after the page has been drawn a few times), not after a fixed time: a slow machine
// may take longer than any such time just to parse the page.
function heldFonts() {
  let release;
  const ready = new Promise((r) => { release = r; });
  window.__fontsIn = () => release();
  Object.defineProperty(document, 'fonts', { value: { ready, addEventListener() {} } });
}
test('while the fonts load, nothing of the page is shown at the top', async ({ open }) => {
  const page = await open(URL, { viewport: BIG, init: [watch, heldFonts] });
  await page.evaluate(() => window.__fontsIn());
  await landed(page).catch(() => {});
  const y = await park(page, '#install', 180);
  await page.reload();
  // the page is all there and has been drawn, the fonts still not in
  await page.waitForFunction(() => document.readyState === 'complete' && window.__frames.length >= 3);
  expect(await page.evaluate(() => !!document.querySelector('.deck'))).toBe(false);
  await page.evaluate(() => window.__fontsIn());
  await settled(page);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(y);
  const fs = await frames(page);
  // Every frame before the deck is dealt (the fonts still loading), wherever the page stands then: a
  // slow machine may already have it scrolled back down, or draw only a frame or two in the wait.
  const dealt = fs.findIndex((f) => f.deck);
  expect(dealt).toBeGreaterThan(0);
  const waiting = fs.slice(0, dealt);
  for (const f of waiting) expect(f.page).toBe(0);
});

// Download is still on its way up to where it is held: its headline is lower on the screen than at rest.
test('reloaded with Download not yet at rest, the last card has the headline where the page has it', async ({ open }) => {
  const page = await load(open);
  const y = await park(page, '#install', -100);
  await page.reload();
  await settled(page);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(y);
  // (few frames: the scenes on both sides of the band start changing hands under the card as it clears)
  const clear = (await frames(page)).filter((f) => f.deck && f.deckOpacity < 1);
  expect(clear.length).toBeGreaterThan(0);
  for (const f of clear) expect(near(f.heads[7], f.real[7], 2), `${f.heads[7]} on ${f.real[7]}`).toBe(true);
  // lower than where it is held at rest
  expect(clear[0].real[7][1]).toBeGreaterThan(200);
});

test('reloaded twice, it comes back to the same place both times', async ({ open }) => {
  const page = await load(open);
  const y = await park(page, '#today', 300);
  for (let n = 0; n < 2; n++) {
    await page.reload();
    await settled(page);
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(y);
    expect((await frames(page)).filter((f) => f.deck).length).toBeGreaterThan(20);
  }
});

test('reloaded in the first space, it is put back at once: no deck, and the headline drops in', async ({ open }) => {
  const page = await load(open);
  await page.evaluate(() => scrollTo({ top: 60, behavior: 'instant' }));
  await page.waitForTimeout(400);
  await page.reload();
  await landed(page);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(60);
  const fs = await frames(page);
  expect(fs.filter((f) => f.deck)).toHaveLength(0);
  expect(fs.every((f) => f.page === 1)).toBe(true);
  expect(fs.some((f) => f.drop)).toBe(true);
});

for (const [name, options] of [['on a narrow screen', { viewport: { width: 800, height: 800 } }], ['with reduced motion', { reducedMotion: 'reduce' }]]) {
  test(`${name} it is put back at once, with no deck`, async ({ open }) => {
    const page = await load(open, options);
    const y = await park(page, '#install', 100);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('h1.fit').classList.contains('go'));
    await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(y);
    expect([...new Set(await page.evaluate(() => window.__ys))]).toEqual([y]);
    const fs = await frames(page);
    expect(fs.filter((f) => f.deck)).toHaveLength(0);
    expect(fs.every((f) => f.page === 1)).toBe(true);
  });
}

test('opened afresh, the page starts at the top whatever it remembers', async ({ open }) => {
  const page = await load(open);
  await park(page, '#install', 100);
  await page.goto('about:blank');
  await page.goto(URL);
  await landed(page);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect((await frames(page)).filter((f) => f.deck)).toHaveLength(0);
});

test('back from another page, it returns to where it was left', async ({ open }) => {
  const page = await load(open);
  const y = await park(page, '#split', 200);
  // (a page that cannot be kept alive in the back/forward cache, so Back loads this one again)
  await page.goto('docs/changelog.html');
  await page.evaluate(() => addEventListener('unload', () => {}));
  await page.goBack();
  await settled(page);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(y);
});

test('without storage the page still loads, at the top', async ({ open }) => {
  const page = await load(open, { init: [watch, () => { Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('no storage'); } }); }] });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await park(page, '#install', 100);
  await page.reload();
  await landed(page);
  expect(errors).toEqual([]);
  expect((await frames(page)).filter((f) => f.deck)).toHaveLength(0);
});
