// The import button (docs/index.html, #imp .btn) is a puck: words turn round its rim and a key stands on
// its face. Its flying copy must look like it where the two change places.
import { test, expect } from './fixtures.mjs';
import { landed, goTo, inFlight, ended } from './scene-helpers.mjs';


const BIG = { viewport: { width: 1440, height: 846 } };
test.describe.configure({ timeout: 90000 });

async function load(open) {
  const page = await open(null, BIG);
  await page.goto('docs/index.html');
  await landed(page);
  return page;
}

// The real button and its shown copy, read in one go: how far the rim's words are turned (degrees), where
// the key and the face lie on screen, and the side each key shows.
const puck = (page) => page.evaluate(() => {
  const turned = (e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return Math.atan2(m.b, m.a) * 180 / Math.PI; };
  const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; };
  const btn = document.querySelector('#imp .btn'), layer = document.querySelector('.lkw');
  const copy = [...layer.querySelectorAll('.lk-c.btn')].find((e) => e.closest('.lkw > div').style.display !== 'none');
  if (!copy) return null;
  const key = copy.querySelector('.key5'), holder = copy.closest('.lkw > div');
  return {
    copies: +layer.style.opacity, scene: +document.querySelector('#imp .scene').parentElement.style.opacity,
    real: { rim: turned(btn.querySelector('.rim')), key: box(btn.querySelector('.key5')), under: getComputedStyle(btn.querySelector('.key5'), '::after').backgroundColor },
    copy: { rim: turned(copy.querySelector('.rim')), face: box(holder), key: getComputedStyle(key).opacity === '0' ? null : box(key), side: getComputedStyle(key).boxShadow },
  };
});
// The middle of a hand-over: the copies are in full and the real scene still shows through them.
async function both(page) {
  await expect.poll(async () => { const p = await puck(page); return !!p && p.copies === 1 && p.scene > .3 && p.scene < 1; }, { timeout: 15000 }).toBe(true);
}
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('the words on the button\'s rim lie where the real ones do as its copy takes over', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 2, 0);
  await ended(page);
  // (the words have turned well away from where a fresh copy would start them)
  await expect.poll(async () => Math.abs(await page.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('#imp .btn .rim')).transform); return Math.atan2(m.b, m.a) * 180 / Math.PI; })), { timeout: 15000 }).toBeGreaterThan(20);
  await goTo(page, 2, .04);
  await both(page);
  for (let n = 0; n < 3; n++) { const p = await puck(page); expect(apart(p.real.rim, p.copy.rim)).toBeLessThan(.5); }
  // and they go on turning with the real ones while the copy flies
  await goTo(page, 2, .15);
  await inFlight(page);
  await expect.poll(async () => (await puck(page))?.scene, { timeout: 15000 }).toBe(0);
  const a = await puck(page);
  expect(apart(a.real.rim, a.copy.rim)).toBeLessThan(.5);
  await expect.poll(async () => { const p = await puck(page); return p ? apart(p.copy.rim, a.copy.rim) : 0; }, { timeout: 15000 }).toBeGreaterThan(2);
});

test('the words on the rim lie where the real ones do as the button\'s copy lands', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 1, .5);
  await inFlight(page);
  await goTo(page, 1, .96);
  await both(page);
  for (let n = 0; n < 3; n++) { const p = await puck(page); expect(apart(p.real.rim, p.copy.rim)).toBeLessThan(.5); }
});

test('the key stands on the button\'s copy as on the real one: as high, and with its side', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 2, 0);
  await ended(page);
  await goTo(page, 2, .04);
  await both(page);
  const p = await puck(page);
  expect(Math.abs(p.copy.key.x - p.real.key.x)).toBeLessThan(.6);
  expect(Math.abs(p.copy.key.y - p.real.key.y)).toBeLessThan(.6);
  expect(p.copy.side).toContain(p.real.under);
  // and it stays up once the real scene has gone: lying flat, the key is in the very middle of the face
  await goTo(page, 2, .15);
  await inFlight(page);
  await expect.poll(async () => (await puck(page))?.scene, { timeout: 15000 }).toBe(0);
  const q = await puck(page);
  expect(q.copy.face.y - q.copy.key.y).toBeGreaterThan(q.copy.face.w * .03);
  expect(q.copy.side).toContain(q.real.under);
});
