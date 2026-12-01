import { test, expect } from './fixtures.mjs';

test('the changelog is one page, in English, with no language to choose', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('docs/changelog.html');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  await expect(page.locator('[data-set-lang], .lang, .lang-link, [lang="ru"], link[hreflang]')).toHaveCount(0);
  expect(await page.evaluate(() => /[\u0400-\u04FF]/.test(document.documentElement.outerHTML))).toBe(false);
  await expect(page.locator('.release').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('the bar stays at the top', () => {
  const look = (page, sel) => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { top: r.top, left: r.left, right: innerWidth - r.right, position: s.position, bg: s.backgroundColor }; });

  for (const file of ['docs/changelog.html']) {
    test(`${file}: fixed, full width, with a ground of its own, and the page starts below it`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(file);
      const sel = 'header.nav';
      const first = 'header h1';
      const h = await page.locator(sel).evaluate((el) => el.getBoundingClientRect().height);
      expect(await page.locator(first).evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(h);
      await page.evaluate(() => scrollTo(0, 900));
      const b = await look(page, sel);
      expect(b).toMatchObject({ top: 0, left: 0, right: 0, position: 'fixed' });
      expect(b.bg).not.toBe('rgba(0, 0, 0, 0)');
      // the brand is still in it
      await expect(page.locator(`${sel} .brand`)).toBeInViewport();
      // and on top: nothing of the page covers it
      expect(await page.locator(`${sel} .brand`).evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })).toBe(true);
    });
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
    expect(lines.map((l) => l.name)).toEqual(['1.5', '1.4', '1.3', '1.2', '1.1', '1.0', '0.6']);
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

  for (const [hash, id] of [['', 'v1.5.4'], ['#v1.2.0', 'v1.2.0']]) {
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
  expect(await page.locator('.side').evaluateAll((els) => els.map((el) => el.textContent.replace(/[\d.\s]/g, '')))).toEqual(Array(7).fill(''));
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
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const utc = (text) => { const [m, d, y] = text.replace(',', '').split(' '); return Date.UTC(+y, MONTHS.indexOf(m), +d); };

  test('the title is still read as two words', async ({ page }) => {
    await page.goto('docs/changelog.html');
    await expect(page.getByRole('heading', { level: 1, name: "What's new", exact: true })).toBeVisible();
    await expect(page.locator('h1 .fat i')).toHaveText(['n', 'e', 'w']);
  });

  test('the hero counts the releases and the days they took', async ({ page }) => {
    await page.goto('docs/changelog.html');
    const dates = await page.locator('.release .date').allTextContents();
    const days = (utc(dates[0]) - utc(dates.at(-1))) / 864e5 + 1;
    await expect(page.locator('.hero .tally')).toHaveText(`${dates.length} releases in ${days} days`);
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
    for (const sel of ['h1 .fat i', '.tickets a', '.hero .tally']) {
      for (const o of await page.locator(sel).evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity))) expect(o).toBe('1');
    }
  });

  test('a phone has no rail', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('docs/changelog.html');
    for (const shown of await page.locator('.rail').evaluateAll((els) => els.map((el) => el.getClientRects().length > 0))) expect(shown).toBe(false);
  });
});
