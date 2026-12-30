import fs from 'node:fs';
import { test, expect } from './fixtures.mjs';

// The newest release: the first one of the page's source, so a release changes no test.
const LATEST = /<section class="release" id="v([\d.]+)">/.exec(fs.readFileSync(new URL('../../../site/pages/changelog.html', import.meta.url), 'utf8'))[1];
const LINE = LATEST.split('.').slice(0, 2).join('.');

const SITE = 'https://meridianbrowser.app/';
const cyrillic = (page) => page.evaluate(() => /[\u0400-\u04FF]/.test(document.body.innerText));

test('the English changelog is in English, and its header links to the Russian one', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('docs/changelog.html');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  await expect(page.locator('a.lang-link')).toHaveAttribute('href', SITE + 'ru/changelog.html');
  await expect(page.locator('a.lang-link')).toHaveText('Русский');
  expect(await page.locator('link[rel="alternate"][hreflang]').evaluateAll((ls) => ls.map((l) => [l.hreflang, l.href])))
    .toEqual([['en', SITE + 'changelog.html'], ['ru', SITE + 'ru/changelog.html'], ['x-default', SITE + 'changelog.html']]);
  // nothing else in it is Russian
  expect(await page.evaluate(() => { const b = document.body.cloneNode(true); b.querySelector('.lang-link').remove(); return /[\u0400-\u04FF]/.test(b.innerText); })).toBe(false);
  await expect(page.locator('.release').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Russian changelog is the same page in Russian, with every release', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('docs/ru/changelog.html');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('ru');
  await expect(page).toHaveTitle('Что нового в Meridian');
  await expect(page.locator('a.lang-link')).toHaveAttribute('href', SITE + 'changelog.html');
  await expect(page.locator('a.lang-link')).toHaveText('English');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', SITE + 'ru/changelog.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Что нового', exact: true })).toBeVisible();
  await expect(page.locator('h1 .fat i')).toHaveText(['н', 'о', 'в', 'о', 'г', 'о']);
  // the title stays in its half of the hero, clear of the newest releases
  const [title, slabs] = await page.evaluate(() => [document.querySelector('h1 .fat').getBoundingClientRect().right, document.querySelector('.tickets').getBoundingClientRect().left]);
  expect(title).toBeLessThan(slabs);
  // the same releases as the English page, each with its Russian words
  const ids = (p) => p.locator('.release').evaluateAll((els) => els.map((r) => r.id));
  const en = await page.context().newPage();
  await en.goto('docs/changelog.html');
  expect(await ids(page)).toEqual(await ids(en));
  expect(await page.locator('.release .summary').evaluateAll((ps) => ps.filter((p) => !/[\u0400-\u04FF]/.test(p.textContent)).length)).toBe(0);
  await expect(page.locator('.hero .tickets a').first().locator('i')).toHaveText('Последняя');
  // the rail of a line is named in Russian too
  await expect(page.locator('.rail').first()).toHaveAttribute('aria-label', `Релизы ${LINE}`);
  await expect(en.locator('.rail').first()).toHaveAttribute('aria-label', `Releases of ${LINE}`);
  expect(await page.locator('.jump').evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Версии"');
  expect(await page.locator('.release').first().locator('.rhead').evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Что нового в Meridian"');
  // the page's own links stay on it; the shared files and the home page are one folder up
  expect(await page.locator('.hero .tickets a').first().getAttribute('href')).toBe(`#v${LATEST}`);
  expect(await page.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')).filter((h) => !h.startsWith('http')))).toEqual(['../#install', '../', '../privacy.html']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
  expect(errors).toEqual([]);
});

test('the Russian changelog does not scroll sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('docs/ru/changelog.html');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  expect(await cyrillic(page)).toBe(true);
});

test('the bar stays at the top, over the page, and the brand is never covered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('docs/changelog.html');
  for (const y of [0, 900, 5000]) {
    await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
    expect(await page.locator('header.nav').evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    await expect(page.locator('header.nav .brand')).toBeInViewport();
    expect(await page.locator('header.nav .brand').evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })).toBe(true);
  }
});

test.describe('the releases', () => {
  test('stand in one colour world per minor line, each named by its line', async ({ page }) => {
    await page.goto('docs/changelog.html');
    const lines = await page.locator('.line').evaluateAll((els) => els.map((el) => ({
      name: el.querySelector('.ln').textContent.trim(),
      ids: [...el.querySelectorAll('.release')].map((r) => r.id),
      bg: getComputedStyle(el).backgroundColor,
    })));
    // one line per minor version, never two for one
    expect(new Set(lines.map((l) => l.name)).size).toBe(lines.length);
    // a new minor version opens its own line, newest first, and the Versions list leads to each
    const key = (v) => v.split('.').map(Number).reduce((a, n) => a * 1000 + n, 0);
    expect(lines.map((l) => key(l.name))).toEqual(lines.map((l) => key(l.name)).toSorted((a, b) => b - a));
    expect(await page.locator('.jump a').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.textContent.trim()])))
      .toEqual(lines.map((l) => ['#line-' + l.name.replace('.', '-'), l.name]));
    for (const l of lines) for (const id of l.ids) expect(id.slice(1).split('.').slice(0, 2).join('.')).toBe(l.name);
    // every release is in a line, none lost
    expect(lines.flatMap((l) => l.ids)).toEqual(await page.locator('.release').evaluateAll((els) => els.map((r) => r.id)));
    expect(new Set(lines.map((l) => l.bg)).size).toBe(lines.length);
  });

  test('the hero shows the three newest releases, each a link to its entry', async ({ page }) => {
    await page.goto('docs/changelog.html');
    const ids = (await page.locator('.release').evaluateAll((els) => els.map((r) => r.id))).slice(0, 3);
    const tickets = await page.locator('.hero .tickets a').evaluateAll((els) => els.map((a) => ({ href: a.getAttribute('href'), v: a.querySelector('b').textContent.trim() })));
    expect(tickets.map((t) => t.href)).toEqual(ids.map((id) => '#' + id));
    expect(tickets.map((t) => 'v' + t.v)).toEqual(ids);
  });

  test('the hero\'s slabs lie level in a tidy stack, none over another, and only the newest is loud', async ({ page }) => {
    for (const size of [{ width: 1280, height: 800 }, { width: 375, height: 800 }]) {
      await page.setViewportSize(size);
      await page.goto('docs/changelog.html');
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => !(a.timeline instanceof ViewTimeline) && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished)));
      const slabs = await page.locator('.hero .tickets a').evaluateAll((els) => els.map((a) => { const r = a.getBoundingClientRect(), s = getComputedStyle(a); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, turn: s.transform, bg: s.backgroundColor }; }));
      for (const s of slabs) expect(s.turn).toBe('none');
      for (let i = 1; i < slabs.length; i++) {
        expect(slabs[i].top).toBeGreaterThanOrEqual(slabs[i - 1].bottom);
        expect([slabs[i].left, slabs[i].right]).toEqual([slabs[0].left, slabs[0].right]);
      }
      expect(slabs[1].bg).toBe(slabs[2].bg);
      expect(slabs[0].bg).not.toBe(slabs[1].bg);
      // and the stack ends above the ticker
      expect(slabs.at(-1).bottom).toBeLessThanOrEqual(await page.locator('.ticker').evaluate((el) => el.getBoundingClientRect().top + 40));
    }
  });

  for (const [hash, id] of [['', `v${LATEST}`], ['#v1.2.0', 'v1.2.0']]) {
    test(`${hash || 'no address'}: ${id} is the one lifted out, under "What's new in Meridian"`, async ({ page }) => {
      await page.goto('docs/changelog.html' + hash);
      const looks = await page.locator('.release').evaluateAll((els) => els.map((r) => ({ id: r.id, tag: getComputedStyle(r.querySelector('.rhead'), '::before').content })));
      expect(looks.filter((l) => l.tag.includes("What's new in Meridian")).map((l) => l.id)).toEqual([id]);
    });
  }

  test('a phone does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('docs/changelog.html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  });
});

test('a line\'s side holds its number and nothing written under it', async ({ page }) => {
  await page.goto('docs/changelog.html');
  await expect(page.locator('.lnote')).toHaveCount(0);
  expect(await page.locator('.side').evaluateAll((els) => els.map((el) => el.textContent.replace(/[\d.\s]/g, '')))).toEqual(Array(await page.locator('.line').count()).fill(''));
});

test('a line\'s number is full size by the time it sticks, and stays so down the line', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('docs/changelog.html');
  const line = page.locator('[id="line-0-6"]');
  const look = () => line.locator('.ln').evaluate((el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { top: Math.round(r.top), width: Math.round(r.width), scale: s.scale, opacity: s.opacity }; });
  const seen = [];
  // from just stuck to deep in the line
  for (const part of [.02, .2, .5, .8]) {
    await line.evaluate((el, part) => scrollTo({ top: el.getBoundingClientRect().top + scrollY + el.offsetHeight * part, behavior: 'instant' }), part);
    await expect.poll(async () => (await look()).top).toBe(96);
    seen.push(await look());
  }
  for (const s of seen) expect(s).toEqual({ ...seen[0], scale: '1', opacity: '1' });
});

test.describe('the poster is alive', () => {
  test('the title is still read as two words', async ({ page }) => {
    await page.goto('docs/changelog.html');
    await expect(page.getByRole('heading', { level: 1, name: "What's new", exact: true })).toBeVisible();
    await expect(page.locator('h1 .fat i')).toHaveText(['n', 'e', 'w']);
  });

  test('nothing is stuck on the title', async ({ page }) => {
    await page.goto('docs/changelog.html');
    await expect(page.locator('.tally')).toHaveCount(0);
    expect(await page.locator('h1').evaluate((el) => el.textContent.replace(/\s/g, ''))).toBe("What'snew");
  });

  test('a line with several releases lists them under its number, each a link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('docs/changelog.html');
    const lines = await page.locator('.line').evaluateAll((els) => els.map((el) => ({
      ids: [...el.querySelectorAll('.release')].map((r) => r.id),
      rail: [...el.querySelectorAll('.side .rail a')].map((a) => ({ href: a.getAttribute('href'), text: a.textContent })),
      shown: el.querySelector('.side .rail').getClientRects().length > 0,
    })));
    for (const l of lines) {
      expect(l.rail).toEqual(l.ids.map((id) => ({ href: '#' + id, text: id.slice(1) })));
      expect(l.shown).toBe(l.ids.length > 1);
    }
  });

  test('the rail marks the release being read, one at a time', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('docs/changelog.html');
    const current = () => page.locator('.rail a[aria-current]').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
    expect(await current()).toEqual([]);
    for (const id of ['v1.5.2', 'v0.6.9', 'v1.5.3']) {
      await page.locator(`[id="${id}"]`).evaluate((el) => scrollTo({ top: el.getBoundingClientRect().top + scrollY - innerHeight * .2, behavior: 'instant' }));
      await expect.poll(current).toEqual(['#' + id]);
    }
    // the marked one is in view beside its entry
    await expect(page.locator('.rail a[aria-current]')).toBeInViewport();
  });

  test('a click in the rail goes to that release', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('docs/changelog.html');
    // deep in the line, its number stuck and full size above the keys
    await page.locator('[id="v0.6.9"]').evaluate((el) => scrollTo({ top: el.getBoundingClientRect().top + scrollY, behavior: 'instant' }));
    await expect.poll(() => page.locator('[id="line-0-6"] .ln').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(96);
    // no key is under the number's letters
    expect(await page.locator('[id="line-0-6"] .rail a').evaluateAll((els) => els.filter((a) => { const r = a.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + 3) !== a; }).map((a) => a.textContent))).toEqual([]);
    await page.locator('.rail a[href="#v0.6.28"]').click();
    await expect(page.locator('[id="v0.6.28"]')).toBeInViewport();
    await expect(page).toHaveURL(/#v0\.6\.28$/);
  });

  test('the slabs lean after the pointer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('docs/changelog.html');
    const lean = () => page.locator('.hero').evaluate((el) => [el.style.getPropertyValue('--px'), el.style.getPropertyValue('--py')].map(Number));
    const flat = await page.locator('.tickets').evaluate((el) => getComputedStyle(el).transform);
    await page.mouse.move(1200, 150);
    let [x, y] = await lean();
    expect(x).toBeGreaterThan(.3);
    expect(y).toBeLessThan(0);
    await expect.poll(() => page.locator('.tickets').evaluate((el) => getComputedStyle(el).transform)).not.toBe(flat);
    await page.mouse.move(80, 600);
    [x, y] = await lean();
    expect(x).toBeLessThan(-.3);
    expect(y).toBeGreaterThan(0);
  });

  test('with reduced motion nothing follows the pointer', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('docs/changelog.html');
    await page.mouse.move(1200, 150);
    expect(await page.locator('.hero').evaluate((el) => el.style.getPropertyValue('--px'))).toBe('');
    // and the page is all there: nothing waits for an animation to show
    for (const sel of ['h1 .fat i', '.tickets a', '.jump li']) {
      for (const o of await page.locator(sel).evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity))) expect(o).toBe('1');
    }
  });

  test('a phone has no rail', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('docs/changelog.html');
    for (const shown of await page.locator('.rail').evaluateAll((els) => els.map((el) => el.getClientRects().length > 0))) expect(shown).toBe(false);
  });
});
