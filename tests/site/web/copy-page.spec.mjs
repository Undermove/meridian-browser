// The "Copy page" button of every guide: it fetches the guide's Markdown version (index.md, linked in
// the head) and puts it on the clipboard.
import fs from 'node:fs';
import { test, expect } from './fixtures.mjs';

const PERMISSIONS = ['clipboard-read', 'clipboard-write'];
const GUIDES = ['docs/arc-shutdown/index.html', 'docs/arc-alternatives/index.html'];
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());

for (const guide of GUIDES) {
  test(`${guide}: the button copies the page's Markdown, says so, and goes back`, async ({ open }) => {
    const page = await open('', { permissions: PERMISSIONS });
    await page.clock.install();
    await page.goto(guide);
    const md = fs.readFileSync(guide.replace('index.html', 'index.md'), 'utf8');
    expect(await page.locator('link[rel=alternate][type="text/markdown"]').getAttribute('href')).toBe('index.md');
    const button = page.locator('.hero .copy');
    await expect(button).toHaveText('Copy page');
    // it sits under the lede
    expect(await page.evaluate(() => document.querySelector('.lede').nextElementSibling.className)).toBe('copy');
    await button.click();
    await expect(button).toHaveText('Copied');
    await expect(button).toHaveClass('copy done');
    expect(await clipboard(page)).toBe(md);
    expect(md.startsWith('# ')).toBe(true);
    await page.clock.fastForward(2000);
    await expect(button).toHaveText('Copy page');
    await expect(button).toHaveClass('copy');
  });

  test(`${guide}: when the file or the clipboard fails, nothing happens`, async ({ open }) => {
    const errors = [];
    const page = await open('', { permissions: PERMISSIONS });
    page.on('pageerror', (e) => errors.push(e.message));
    const button = page.locator('.hero .copy');
    const quiet = async () => {
      await button.click();
      await page.waitForTimeout(150);
      await expect(button).toHaveText('Copy page');
      await expect(button).toHaveClass('copy');
      expect(await clipboard(page)).toBe('before');
    };
    // the file is not there (a server's error page is not the guide)
    await page.route('**/*.md', (route) => route.fulfill({ status: 404, body: 'Not found' }));
    await page.goto(guide);
    await page.evaluate(() => navigator.clipboard.writeText('before'));
    await quiet();
    // the request fails
    await page.unroute('**/*.md');
    await page.route('**/*.md', (route) => route.abort());
    await quiet();
    // the file comes, the clipboard refuses
    await page.unroute('**/*.md');
    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('denied')); });
    await button.click();
    await page.waitForTimeout(150);
    await expect(button).toHaveText('Copy page');
    expect(errors).toEqual([]);
  });
}

test('a Russian guide says it in Russian', async ({ open }) => {
  const page = await open('docs/ru/arc-shutdown/index.html', { permissions: PERMISSIONS });
  const button = page.locator('.hero .copy');
  await expect(button).toHaveText('Скопировать страницу');
  await button.click();
  await expect(button).toHaveText('Скопировано');
  expect(await clipboard(page)).toBe(fs.readFileSync('docs/ru/arc-shutdown/index.md', 'utf8'));
});

test('the privacy page links its Markdown at its own address', async ({ page }) => {
  await page.goto('docs/privacy.html');
  expect(await page.locator('link[rel=alternate][type="text/markdown"]').getAttribute('href')).toBe('privacy.md');
  await expect(page.locator('.hero .copy')).toHaveText('Copy page');
});
