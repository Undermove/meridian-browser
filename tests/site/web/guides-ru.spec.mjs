// The Russian guides (docs/ru/<slug>/index.html, built from site/guides/ru/ in the same template):
// each is its English guide in Russian, part for part, and they lead to each other.
import { test, expect } from './fixtures.mjs';

const SITE = 'https://meridianbrowser.app/';
const SLUGS = ['arc-shutdown', 'save-arc-boosts', 'export-arc-easels', 'import-from-arc', 'windows', 'developers', 'arc-alternatives'];
const CYRILLIC = /[Ѐ-ӿ]/;

// What a guide is made of: its sections and how many of each part they hold, the drawing in its
// hero, the dates on its arc, and where its links go off the site.
const parts = (page) => page.evaluate(() => {
  const count = (sel) => document.querySelectorAll(sel).length;
  return {
    sections: count('main > .space'),
    cta: count('main .cta'),
    figure: document.querySelector('.fig')?.className ?? null,
    pins: count('.pins .pin'),
    hot: count('.pins .pin.hot'),
    heads: count('.tx h2, main > .space > .in > h2.fit') ,
    each: Object.fromEntries(['.timeline > li', '.lost > li', '.gone > li', '.feats > li', '.levels > li', '.steps > li', '.paths > li', '.paths kbd',
      '.moves > li', '.links > li', '.slip', '.quote', '.ask', 'a.next', 'table', 'tr', '.tags i', '.sys dt', '.yes', '.ns', '.no', '.os', '.sources > li',
      'figure.demo', '[id]:not(input)', '.heart'].map((s) => [s, count(s)])),
    off: [...document.querySelectorAll('main a[href^="http"]')].map((a) => a.getAttribute('href')).filter((h) => !h.startsWith('https://meridianbrowser.app/')).sort(),
  };
});

for (const slug of SLUGS) {
  test(`${slug}: the Russian guide is the English one in Russian, part for part`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`docs/${slug}/index.html`);
    const en = await parts(page);
    await page.goto(`docs/ru/${slug}/index.html`);
    const ru = await parts(page);
    expect(ru).toEqual(en);
    expect(errors).toEqual([]);
  });

  test(`${slug}: the Russian guide is in Russian, says so, and leads to the English one`, async ({ page }) => {
    await page.goto(`docs/ru/${slug}/index.html`);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('ru');
    expect(await page.title()).toMatch(CYRILLIC);
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'ru_RU');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}ru/${slug}/`);
    expect(await page.locator('link[rel="alternate"][hreflang]').evaluateAll((ls) => ls.map((l) => [l.hreflang, l.href])))
      .toEqual([['en', `${SITE}${slug}/`], ['ru', `${SITE}ru/${slug}/`], ['x-default', `${SITE}${slug}/`]]);
    await expect(page.locator('header.nav .lang-link')).toHaveAttribute('href', `${SITE}${slug}/`);
    // the faces with Cyrillic
    expect(await page.locator('link[rel="stylesheet"]').getAttribute('href')).toContain('family=Roboto+Flex');
    // every heading, every card and the closing words are Russian; the template's English is gone
    for (const sel of ['h1', 'main > .space h2.fit', '.lede', '.updated', 'footer p']) {
      for (const text of await page.locator(sel).allInnerTexts()) expect(text, sel).toMatch(CYRILLIC);
    }
    const body = await page.locator('body').innerText();
    for (const en of ['More guides', 'Download Meridian', 'Free and open source', 'Not affiliated', 'Report a problem', 'Skip to the guide']) expect(body).not.toContain(en);
    // the other guides are the Russian ones, under their Russian names, next to it
    const tiles = await page.locator('.tiles a').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.textContent]));
    expect(tiles.map(([href]) => href).sort()).toEqual(SLUGS.filter((s) => s !== slug).map((s) => `../${s}/`).sort());
    for (const [, name] of tiles) expect(name).toMatch(CYRILLIC);
  });

  test(`${slug}: the English guide leads to the Russian one`, async ({ page }) => {
    await page.goto(`docs/${slug}/index.html`);
    await expect(page.locator('header.nav .lang-link')).toHaveAttribute('href', `${SITE}ru/${slug}/`);
    await expect(page.locator('header.nav .lang-link')).toHaveText('Русский');
    expect(await page.locator('link[rel="alternate"][hreflang="ru"]').getAttribute('href')).toBe(`${SITE}ru/${slug}/`);
  });

  test(`${slug}: the Russian guide fits a phone and its headings fill their column`, async ({ open }) => {
    const page = await open(`docs/ru/${slug}/index.html`, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const heads = await page.evaluate(() => [...document.querySelectorAll('.fit')].map((h) => [h.clientWidth, ...[...h.children].map((l) => l.getBoundingClientRect().width)]));
    for (const [W, ...lines] of heads) for (const w of lines) expect(w).toBeLessThanOrEqual(W + 2);
  });
}

test('the Russian guides without a page of their own lead to the English one, one folder up', async ({ page }) => {
  await page.goto('docs/ru/arc-shutdown/index.html');
  // the backup checklist is in English only; the other guides are next door
  expect(await page.locator('main a[href*="back-up-arc"]').getAttribute('href')).toBe('../../back-up-arc/');
  expect(await page.locator('main a.next').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../export-arc-easels/', '../save-arc-boosts/', '../import-from-arc/']);
  // the home page, its download and the shared files are the site's
  expect(await page.locator('main .cta').getAttribute('href')).toBe('../../#install');
  expect(await page.locator('header.nav .brand').getAttribute('href')).toBe('../../');
  expect(await page.locator('link[rel="alternate icon"]').getAttribute('href')).toBe('../../icon.png');
});

test('the Russian dates on the arc are tiles in Russian, the one that matters lit', async ({ page }) => {
  await page.goto('docs/ru/arc-shutdown/index.html');
  expect(await page.locator('.pins .pin').evaluateAll((ps) => ps.map((p) => p.textContent))).toEqual(['22 окт', '23 нояб', '15 дек', '22 дек']);
  await expect(page.locator('.pins .pin.hot')).toHaveText('22 дек');
  await expect(page.locator('.pins .pin.warn')).toHaveText('15 дек');
});

test('the Russian import guide\'s hero: what comes over rides the arc in Russian', async ({ page }) => {
  await page.goto('docs/ru/import-from-arc/index.html');
  await expect(page.locator('.fig.ride .car span')).toHaveText(['Arc', 'Спейсы', 'Вкладки', 'Папки', 'Логины', 'Пароли', 'История', 'Meridian']);
});

test('the Russian Boosts guide quotes Arc in Russian quote marks', async ({ page }) => {
  await page.goto('docs/ru/save-arc-boosts/index.html');
  const marks = await page.locator('.quote p').evaluate((p) => [getComputedStyle(p, '::before').content, getComputedStyle(p, '::after').content]);
  expect(marks).toEqual(['"«"', '"»"']);
});

test('the Russian developers guide\'s heart: the О of ПОЛЮБИТ, with the third cursor named in Russian', async ({ open }) => {
  const page = await open('docs/ru/developers/index.html', { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const h = await page.locator('h1 .heart').evaluate((el) => {
    const s = getComputedStyle(el, '::before'), box = el.getBoundingClientRect();
    return { letter: el.textContent, top: parseFloat(s.top) / box.height, foot: parseFloat(s.bottom) / box.height,
      names: [...el.querySelectorAll('span')].map((c) => getComputedStyle(c, '::after').content.split(' / ')[0]) };
  });
  expect(h.letter).toBe('о');
  // the insets measured for Roboto Flex, the Russian title's face
  expect([h.top, h.foot].map((v) => Math.round(v * 1000) / 10)).toEqual([17.6, 20.8]);
  expect(h.names).toEqual(['"Codex"', '"Claude Code"', '"Ваш агент"']);
  expect((await page.locator('h1').innerText()).replace(/\s+/g, ' ').toLowerCase()).toBe('этот браузер ваш агент полюбит');
});

test('the Russian comparison: Russian heads, our row marked in Russian, the basics in view on a desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/ru/arc-alternatives/index.html');
  const tables = page.locator('table');
  expect(await tables.evaluateAll((ts) => ts.map((t) => [...t.querySelectorAll('th')].map((th) => th.textContent)))).toEqual([
    ['Браузер', 'Движок', 'Компьютер', 'Телефон', 'Открытый код', 'Импорт из Arc', 'Бесплатно'],
    ['Браузер', 'Спейсы', 'Закреплённые вкладки', 'Папки', 'Сплит-вью'],
  ]);
  for (const t of await tables.all()) {
    await expect(t.locator('td.us')).toHaveText('Meridian');
    expect(await t.locator('td.us').evaluate((td) => getComputedStyle(td, '::after').content)).toBe('"наш"');
  }
  // the tests have no web faces, and Cyrillic falls back to a wider one: a few pixels to scroll at most
  expect(await tables.first().evaluate((t) => t.parentElement.scrollWidth - t.parentElement.clientWidth)).toBeLessThanOrEqual(12);
  // the same browsers in the same order as the English table
  expect(await tables.first().locator('tr td:first-child').evaluateAll((tds) => tds.map((td) => (td.querySelector('a') ?? td).textContent))).toEqual(['Zen', 'Dia', 'Ardia', 'Crest', 'Yab', 'Meridian']);
});

test('the Russian Context Insights mockup tells what to click in Russian', async ({ page }) => {
  await page.goto('docs/ru/developers/index.html');
  await expect(page.locator('figure.demo.ins figcaption')).toHaveText('Нажмите 46% на вкладке агента, чтобы открыть или закрыть разбивку.');
  await expect(page.locator('figure.demo.ins')).toHaveAttribute('aria-label', /^Макет/);
});
