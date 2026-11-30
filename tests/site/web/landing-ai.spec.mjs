import { test, expect, mutate } from './fixtures.mjs';
import { load as loadAt, freeze } from './scene-helpers.mjs';

const load = (open, options = {}, before) => loadAt(open, '#aiw', { before, ...options });

// The sheets lying on the page (not the halves of a turning flap).
const faces = (page) => page.locator('#aipg > .face').evaluateAll((els) => els.map((e) => e.className));
// The turning flap: its front (the old page's top half), its back (the new page's bottom half), its time.
const flap = (page) => page.locator('#aipg > .flap').evaluateAll((els) => els.map((e) => [...[...e.children].map((c) => c.className), e.style.getPropertyValue('--ms')]));
const button = (page, a) => page.locator(`#aiw .ab[data-a="${a}"]`);

const BLUE = '#1447C8', ORANGE = '#FFB36B', LIME = '#C9F02E', CREAM = '#FFFCF6';
// Bottom to top: each sheet's colour, how high it lies and how far it is turned.
const deck = (page) => page.locator('#aiw .edn').evaluateAll((els) => els
  .map((e) => [e.style.getPropertyValue('--c'), +e.style.getPropertyValue('--z'), e.style.getPropertyValue('--r')])
  .sort((a, b) => a[1] - b[1]));
const colours = async (page) => (await deck(page)).map((s) => s[0]);

test('the page starts as written, with no button down', async ({ open }) => {
  const page = await load(open);
  expect(await faces(page)).toEqual(['face f-base']);
  expect(await flap(page)).toEqual([]);
  await expect(page.locator('#aipg .face .thin')).toHaveText('The morning paper');
  await expect(page.locator('#aipg .face .big')).toHaveText('Morning');
  await expect(page.locator('#aiq')).toHaveText('Ask about this page');
  await expect(page.locator('#aiw .ab.on')).toHaveCount(0);
  // the stack is the next versions in order: the next one lies on top
  expect(await deck(page)).toEqual([[BLUE, 16, '-3.9deg'], [ORANGE, 20, '-2.6deg'], [LIME, 24, '-1.3deg']]);
});

test('Summarize is one flap: the top half turns down and the page is three points', async ({ open }) => {
  const page = await load(open);
  const aiw = page.locator('#aiw');
  await button(page, 'sum').click();
  // the button goes down and the flap starts in the same frame
  await expect(button(page, 'sum')).toHaveClass(/\bon\b/);
  await expect(aiw).toHaveClass(/\bbusy\b/);
  // under the flap: the new page's top half; in front of it: the old page's bottom half
  expect(await faces(page)).toEqual(['face f-base bot', 'face f-sum top']);
  expect(await flap(page)).toEqual([['face f-base hi', 'face f-sum lo', '420ms']]);
  expect(await colours(page)).toEqual([BLUE, ORANGE, LIME]);

  await page.clock.runFor(419);
  expect(await flap(page)).toHaveLength(1);
  await page.clock.runFor(1);
  expect(await faces(page)).toEqual(['face f-sum']);
  expect(await flap(page)).toEqual([]);
  await expect(page.locator('#aipg .bl')).toHaveText(['The night train leaves at 21:40', 'Three stops, two nights', 'Breakfast from six']);
  await expect(page.locator('#aiq')).toHaveText('Summarize this page');
  await expect(aiw).not.toHaveClass(/\bbusy\b/);
  await expect(aiw).toHaveClass(/\bpop\b/);
  // the lime sheet became the page; the cream one went under the stack and the others moved up
  expect(await deck(page)).toEqual([[CREAM, 16, '-3.9deg'], [BLUE, 20, '-2.6deg'], [ORANGE, 24, '-1.3deg']]);
  await page.clock.runFor(600);
  await expect(aiw).not.toHaveClass(/\bpop\b/);
});

test('the page has one wall, in the colour of the sheet showing', async ({ open }) => {
  const page = await load(open);
  const walls = () => page.locator('#aipg > .fw').evaluateAll((els) => els.map((e) => e.style.getPropertyValue('--a')));
  expect(await walls()).toEqual([CREAM]);
  await button(page, 'tr').click();
  await page.clock.runFor(1000);
  expect(await walls()).toEqual([ORANGE]);
  // each sheet lies a hair above the one before it
  await expect(page.locator('#aipg > .face')).toHaveAttribute('style', /translateZ\(1\.15px\)/);
});

test('Restyle from the start riffles through three flaps, one version each', async ({ open }) => {
  const page = await load(open);
  await button(page, 're').click();
  expect(await flap(page)).toEqual([['face f-base hi', 'face f-sum lo', '250ms']]);
  await page.clock.runFor(250);
  expect(await faces(page)).toEqual(['face f-sum bot', 'face f-tr top']);
  expect(await flap(page)).toEqual([['face f-sum hi', 'face f-tr lo', '250ms']]);
  expect(await colours(page)).toEqual([CREAM, BLUE, ORANGE]);
  await expect(page.locator('#aiw')).toHaveClass(/\bbusy\b/);
  await page.clock.runFor(250);
  expect(await flap(page)).toEqual([['face f-tr hi', 'face f-re lo', '250ms']]);
  expect(await colours(page)).toEqual([LIME, CREAM, BLUE]);
  await page.clock.runFor(250);
  expect(await faces(page)).toEqual(['face f-re']);
  expect(await colours(page)).toEqual([ORANGE, LIME, CREAM]);
  await expect(page.locator('#aipg .face .thin')).toHaveText('Sheet 01 · The morning paper');
  await expect(page.locator('#aiq')).toHaveText('Make it a blueprint');
  await expect(page.locator('#aiw')).not.toHaveClass(/\bbusy\b/);
});

test('pressing the same button again turns on to the page as written', async ({ open }) => {
  const page = await load(open);
  await button(page, 'tr').click();
  // two flaps, 300 ms each
  expect((await flap(page))[0][2]).toBe('300ms');
  await page.clock.runFor(600);
  await expect(page.locator('#aipg .face .thin')).toHaveText('Le journal du matin');
  await expect(page.locator('#aipg .face .big')).toHaveText('Matin');
  expect(await colours(page)).toEqual([LIME, CREAM, BLUE]);

  await button(page, 'tr').click();
  await expect(page.locator('#aiq')).toHaveText('Ask about this page');
  await expect(page.locator('#aiw .ab.on')).toHaveCount(0);
  // forward only, like a departure board: French, blueprint, as written
  expect(await flap(page)).toEqual([['face f-tr hi', 'face f-re lo', '300ms']]);
  await page.clock.runFor(600);
  expect(await faces(page)).toEqual(['face f-base']);
  expect(await colours(page)).toEqual([BLUE, ORANGE, LIME]);
});

test('a press while the page is changing is ignored', async ({ open }) => {
  const page = await load(open);
  await button(page, 're').click();
  await button(page, 'sum').click();
  await page.clock.runFor(800);
  expect(await faces(page)).toEqual(['face f-re']);
  await expect(page.locator('#aiq')).toHaveText('Make it a blueprint');
  await expect(page.locator('#aiw .ab.on')).toHaveAttribute('data-a', 're');
  expect(await colours(page)).toEqual([ORANGE, LIME, CREAM]);

  // once it has settled, the next press is taken
  await button(page, 'sum').click();
  await page.clock.runFor(800);
  expect(await faces(page)).toEqual(['face f-sum']);
});

test('the flap turns its top edge up and over, and its back is the right way up when it lands', async ({ open }) => {
  const page = await load(open);
  // pressed and read in one go: the turn runs on real time
  const got = await page.evaluate(() => {
    document.querySelector('#aiw .ab[data-a="sum"]').click();
    const f = document.querySelector('#aipg > .flap'), a = f.getAnimations().find((x) => x.animationName === 'aiflap');
    const at = (t) => { a.pause(); a.currentTime = t; const m = new DOMMatrix(getComputedStyle(f).transform); return [Math.round(m.m22 * 100) / 100, Math.round(m.m23 * 100) / 100]; };
    const lo = new DOMMatrix(getComputedStyle(f.querySelector('.lo')).transform);
    return { time: a.effect.getTiming().duration, start: at(0), quarter: at(420 * .4), end: at(420), back: [lo.m22, Math.round(lo.m33)], shift: getComputedStyle(f.querySelector('.lo > .fin')).top, origin: getComputedStyle(f).transformOrigin };
  });
  expect(got.time).toBe(420);
  expect(got.start).toEqual([1, 0]);
  // on the way the top edge stands above the page (z grows as y shrinks: m23 < 0)
  expect(got.quarter[1]).toBeLessThan(-.3);
  expect(got.end).toEqual([-1, 0]);
  // the back is printed upside down on the flap, and shows the lower half of the new page
  expect(got.back).toEqual([-1, -1]);
  expect(got.shift).toBe('-180px');
  expect(got.origin).toBe('380px 180px');
});

test('the command bar rises clear of the flap while the page changes', async ({ open }) => {
  const page = await load(open);
  const z = () => page.locator('#aiw .cb').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m43);
  expect(await z()).toBe(110);
  await button(page, 'sum').click();
  // the flap's edge passes under the bar's back (y -160) at 136: the bar's 14px side must be above that
  await expect.poll(z).toBeGreaterThanOrEqual(150);
  await page.clock.runFor(500);
  await expect.poll(z).toBe(110);
});

test('the sheet that goes under the stack slides out from beneath it', async ({ open }) => {
  const page = await load(open);
  await button(page, 'sum').click();
  await page.clock.runFor(420);
  // where each sheet's move starts from: the cream one from flat under the stack, not from the top
  const from = await page.locator('#aiw .edn').evaluateAll((els) => Object.fromEntries(els.map((e) => {
    const t = e.getAnimations().find((a) => a.transitionProperty === 'transform');
    const m = new DOMMatrix(t.effect.getKeyframes()[0].transform);
    return [e.dataset.e, [m.m43, Math.round(Math.atan2(m.m12, m.m11) * 1800 / Math.PI) / 10]];
  })));
  expect(from).toEqual({ base: [16, 0], re: [16, -3.9], tr: [20, -2.6] });
});

test('when the last flap lands the stack is knocked and settles', async ({ open }) => {
  const page = await load(open);
  await button(page, 'sum').click();
  await page.clock.runFor(420);
  await expect(page.locator('#aiw')).toHaveClass(/\bpop\b/);
  const names = await page.locator('#aiw .edn').evaluateAll((els) => els.map((e) => e.getAnimations().map((a) => a.animationName).includes('aijolt')));
  expect(names).toEqual([true, true, true]);
});

test('reduced motion: the page and the stack change at once, with no flap', async ({ open }) => {
  const page = await load(open, { reducedMotion: 'reduce' });
  await button(page, 're').click();
  expect(await flap(page)).toEqual([]);
  expect(await faces(page)).toEqual(['face f-re']);
  expect(await colours(page)).toEqual([ORANGE, LIME, CREAM]);
  await page.clock.runFor(300);
  await expect(page.locator('#aiq')).toHaveText('Make it a blueprint');
  await expect(page.locator('#aiw')).not.toHaveClass(/\bbusy\b/);
  expect(await page.locator('#aiw .edn').evaluateAll((els) => els.flatMap((e) => e.getAnimations()).length)).toBe(0);
});

test('the buttons work at the default viewport too', async ({ page }) => {
  await page.clock.install();
  await page.goto('docs/index.html');
  await freeze(page);
  const y = await page.locator('#ai').evaluate((s) => s.offsetTop + 200);
  await page.evaluate((v) => scrollTo(0, v), y);
  await button(page, 'tr').click();
  await page.clock.runFor(800);
  await expect(page.locator('#aipg .face .thin')).toHaveText('Le journal du matin');
});

test('red: the question follows the text in the code', async ({ open }) => {
  const page = await load(open, {}, (p) => mutate(p, 'docs/index.html', "'Translate to French'", "'Traduis'"));
  await button(page, 'tr').click();
  await page.clock.runFor(800);
  await expect(page.locator('#aiq')).not.toHaveText('Translate to French');
  await expect(page.locator('#aiq')).toHaveText('Traduis');
});
