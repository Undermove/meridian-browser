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

  for (const file of ['docs/changelog.html', 'docs/privacy.html']) {
    test(`${file}: fixed, full width, with a ground of its own, and the page starts below it`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(file);
      const sel = 'header.nav';
      const first = file.endsWith('privacy.html') ? 'h1' : 'header h1';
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
