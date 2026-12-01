// The header (site/nav/): one component for every page. The landing page is the reference: each
// other page's bar must have the same parts in the same places with the same styles.
import { test, expect } from './fixtures.mjs';

const HOME = 'docs/index.html';
// [page, the way back to the site's root, its words, its link to the other language]
const EN = { install: 'Install', faq: 'Questions', go: 'Download' };
const RU = { install: 'Установка', faq: 'Вопросы', go: 'Скачать' };
const PAGES = [
  ['docs/arc-shutdown/index.html', '../', EN, 'Русский'],
  ['docs/ru/arc-shutdown/index.html', '../../', RU, 'English'],
  ['docs/windows/index.html', '../', EN, 'Русский'],
  ['docs/ru/windows/index.html', '../../', RU, 'English'],
  ['docs/back-up-arc/index.html', '../', EN, null],
  ['docs/changelog.html', './', EN, 'Русский'],
  ['docs/ru/changelog.html', '../', RU, 'English'],
  ['docs/privacy.html', './', EN, null],
];
const SITE = 'https://meridianbrowser.app/';

const WIDE = { viewport: { width: 1440, height: 900 } };
const CALM = { ...WIDE, reducedMotion: 'reduce' };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

// The bar and each of its visible parts: where it is and how it is drawn.
const look = (page) => page.evaluate(() => {
  const nav = document.querySelector('header.nav'), s = getComputedStyle(nav), r = nav.getBoundingClientRect();
  const round = (n) => Math.round(n * 2) / 2;
  const part = (el) => {
    const c = getComputedStyle(el), b = el.getBoundingClientRect();
    return { top: round(b.top), h: round(b.height), fromRight: round(innerWidth - b.right), left: round(b.left), w: round(b.width), size: c.fontSize, weight: c.fontWeight, stretch: c.fontStretch, radius: c.borderRadius, turn: c.transform, wall: c.boxShadow === 'none' ? 'none' : c.boxShadow.replace(/rgba?\([^)]*\)|color\([^)]*\)/g, 'c'), opacity: c.opacity, deco: c.textDecorationLine, pad: c.padding };
  };
  const links = [...nav.querySelectorAll('a')].filter((a) => a.offsetParent);
  return {
    bar: { position: s.position, top: round(r.top), left: round(r.left), right: round(innerWidth - r.right), h: round(r.height), pad: s.padding, gap: s.gap, ground: s.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'none' : 'own', z: s.zIndex },
    words: links.map((a) => a.textContent.trim()),
    hrefs: Object.fromEntries(links.map((a) => [a.textContent.trim(), a.getAttribute('href')])),
    brand: part(nav.querySelector('.brand')),
    mark: part(nav.querySelector('.brand svg')),
    go: part(nav.querySelector('.go')),
    goI: part(nav.querySelector('.go i')),
    goB: part(nav.querySelector('.go b')),
    // the plain links, measured from the button's left edge so one more link shifts none of them
    links: Object.fromEntries([...nav.querySelectorAll('nav a')].filter((a) => a.offsetParent).map((a) => { const p = part(a); return [a.textContent.trim(), { ...p, left: undefined, fromRight: undefined, top: p.top, w: p.w }]; })),
    family: getComputedStyle(nav.querySelector('.brand')).fontFamily.includes('Anybody'),
    tones: [s.color, getComputedStyle(nav.querySelector('.go i')).backgroundColor],
  };
});

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  let last = '';
  await expect.poll(async () => { const now = JSON.stringify(await look(page)); const same = now === last; last = now; return same; }, { intervals: [250] }).toBe(true);
  return JSON.parse(last);
}

for (const [path, up, words, other] of PAGES) {
  const ru = words === RU;
  test(`${path}: the bar has the landing page's parts, pointing back at it`, async ({ open }) => {
    const page = await open(path, WIDE);
    const l = await settle(page);
    expect(l.words).toEqual(['Meridian', words.install, words.faq, 'GitHub', 'Discord', ...(other ? [other] : []), words.go]);
    expect(l.hrefs.Meridian).toBe(up);
    expect(l.hrefs[words.install]).toBe(up + '#install');
    expect(l.hrefs[words.faq]).toBe(up + '#faq');
    expect(l.hrefs[words.go]).toBe(up + '#install');
    expect(l.hrefs.GitHub).toBe('https://github.com/Undermove/meridian-browser');
    expect(l.hrefs.Discord).toBe('https://discord.gg/kuQRHfG39r');
    // the same page in the other language, where there is one
    const twin = path.replace('docs/', SITE).replace('index.html', '');
    if (other) expect(l.hrefs[other]).toBe(ru ? twin.replace('/ru/', '/') : twin.replace(SITE, SITE + 'ru/'));
    await expect(page.locator('header.nav .lang-link')).toHaveCount(other ? 1 : 0);
    if (other) await expect(page.locator('header.nav .lang-link')).toHaveAttribute('hreflang', ru ? 'en' : 'ru');
    await expect(page.locator('header.nav')).toHaveCount(1);
    await expect(page.locator('header.nav nav')).toHaveAttribute('aria-label', ru ? 'Главное' : 'Main');
  });

  // Russian words have other widths and another face: the English pages are compared to the pixel
  if (ru) {
    test(`${path}: on a phone, the bar keeps the link to English beside the brand and nothing runs off the side`, async ({ open }) => {
      for (const width of [390, 360, 320]) {
        const page = await open(path, { ...PHONE, viewport: { width, height: 780 } });
        const l = await settle(page);
        expect(l.words).toEqual(['Meridian', 'English', 'Скачать']);
        const sides = await page.evaluate(() => [...document.querySelectorAll('header.nav a')].filter((a) => a.offsetParent).map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right)]; }));
        for (const [left, right] of sides) { expect(left).toBeGreaterThanOrEqual(width < 360 ? 12 : 16); expect(right).toBeGreaterThanOrEqual(width < 360 ? 12 : 16); }
      }
    });
    continue;
  }

  for (const [name, options] of [['wide', WIDE], ['with reduced motion', CALM], ['on a phone', PHONE]]) {
    test(`${path}: ${name}, the bar is drawn as the landing page's`, async ({ open }) => {
      const home = await settle(await open(HOME, options));
      const here = await settle(await open(path, options));
      expect(here.family).toBe(true);
      expect(here.bar).toEqual(home.bar);
      expect(here.brand).toEqual(home.brand);
      expect(here.mark).toEqual(home.mark);
      if (options !== PHONE) {
        // the same button in the same place, and each link the landing page has drawn the same way
        expect(here.go).toEqual(home.go);
        expect(here.goI).toEqual(home.goI);
        expect(here.goB).toEqual(home.goB);
        for (const word of ['Install', 'Questions', 'GitHub', 'Discord']) expect(here.links[word], word).toEqual(home.links[word]);
        // the link to the other language is drawn as the others are
        if (other) expect({ ...here.links[other], w: 0 }).toEqual({ ...home.links.Discord, w: 0 });
      } else {
        // a flat pill of the landing page's height. There it says "Get it"; here it is the arrow alone
        expect({ ...here.go, w: 0, left: 0 }).toEqual({ ...home.go, w: 0, left: 0 });
        expect(here.goI.turn).toBe('none');
        expect(here.goB.h).toBe(0);
        // one link beside the brand, as on the landing page: the other language if there is one
        expect(here.words).toEqual(['Meridian', other ?? 'Questions', 'Download']);
        // nothing runs off the side, down to the narrowest phone
        for (const width of [390, 360]) {
          const page = await open(path, { ...PHONE, viewport: { width, height: 780 } });
          const sides = await page.evaluate(() => [...document.querySelectorAll('header.nav a')].filter((a) => a.offsetParent).map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right)]; }));
          for (const [left, right] of sides) { expect(left).toBeGreaterThanOrEqual(16); expect(right).toBeGreaterThanOrEqual(16); }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
      }
    });
  }
}

test('on a page of colour spaces the floating bar has no ground and takes the ink of the space under it', async ({ open }) => {
  const page = await open('docs/arc-shutdown/index.html', WIDE);
  const top = await settle(page);
  expect(top.bar).toMatchObject({ position: 'fixed', top: 22, left: 28, right: 28, ground: 'none' });
  await expect(page.locator('html')).toHaveClass(/\bkin\b/);
  const spaces = await page.evaluate(() => [...document.querySelectorAll('main > .space')].map((s) => ({ y: s.offsetTop, cls: s.className.match(/\bs\d\b/)[0], ink: getComputedStyle(s).color })));
  for (const s of spaces.slice(1, 4)) {
    await page.evaluate((y) => scrollTo({ top: y + 10, behavior: 'instant' }), s.y);
    await expect(page.locator('header.nav')).toHaveClass('nav ' + s.cls);
    await expect.poll(async () => (await look(page)).tones).toEqual([s.ink, s.ink]);
  }
});

test('the bar changes its look with the window, as the landing page\'s does', async ({ open }) => {
  const page = await open('docs/arc-shutdown/index.html', WIDE);
  expect((await settle(page)).bar.ground).toBe('none');
  await page.setViewportSize({ width: 800, height: 900 });
  await expect.poll(async () => (await look(page)).bar).toMatchObject({ top: 0, left: 0, right: 0, ground: 'own' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await look(page)).bar).toMatchObject({ top: 22, left: 28, right: 28, ground: 'none' });
});

test('What\'s new floats the bar too: over the night it is cream, over the ticker dark, over a line that line\'s ink', async ({ open }) => {
  const page = await open('docs/changelog.html', WIDE);
  const top = await settle(page);
  expect(top.bar).toMatchObject({ position: 'fixed', top: 22, left: 28, right: 28, ground: 'none' });
  await expect(page.locator('html')).toHaveClass(/\bkin\b/);
  const cream = 'rgb(255, 240, 217)', night = 'rgb(18, 14, 34)';
  expect(top.tones).toEqual([cream, cream]);
  // the page's first words start below the bar
  expect(await page.locator('header h1').evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(22 + top.bar.h);
  const under = async (sel, tones) => {
    await page.locator(sel).evaluate((el) => scrollTo({ top: el.getBoundingClientRect().top + scrollY - 20, behavior: 'instant' }));
    await expect.poll(async () => (await look(page)).tones).toEqual(tones);
  };
  await under('.ticker', [night, night]);
  for (const id of ['line-1-5', 'line-1-4', 'line-0-6']) {
    const ink = await page.locator(`[id="${id}"]`).evaluate((el) => getComputedStyle(el).color);
    await under(`[id="${id}"]`, [ink, ink]);
  }
  // back at the top it is cream again
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(async () => (await look(page)).tones).toEqual([cream, cream]);
  // a narrow window lays it flat, with a ground
  await page.setViewportSize({ width: 800, height: 900 });
  await expect.poll(async () => (await look(page)).bar).toMatchObject({ top: 0, left: 0, right: 0, ground: 'own' });
});
