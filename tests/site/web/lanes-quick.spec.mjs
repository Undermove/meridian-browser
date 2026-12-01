// The comparison guide's lanes, crossed fast: the name tile keeps up with the pointer.
import { test, expect } from './fixtures.mjs';

test('swept across all six lanes in a moment, the tile is on the last one, settled, a third of a second on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/arc-alternatives/index.html');
  const fig = page.locator('.arc .fig.lanes');
  await page.evaluate(() => document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).forEach((a) => a.finish()));
  const arc = await page.locator('.arc').boundingBox();
  const on = (deg, lane) => { const r = arc.width * (528.5 - 21 * lane) / 1100, t = deg * Math.PI / 180; return [arc.x + arc.width / 2 + r * Math.sin(t), arc.y + arc.height - r * Math.cos(t)]; };
  await page.mouse.move(...on(10, 0));
  // (the moves take time only once the tile has been up a moment)
  await expect.poll(() => fig.evaluate((el) => getComputedStyle(el).getPropertyValue('--arm'))).toBe('1');
  await expect.poll(() => fig.locator('li span').evaluate((s) => getComputedStyle(s).opacity)).toBe('1');
  for (let lane = 1; lane <= 5; lane++) { await page.mouse.move(...on(10, lane)); await page.waitForTimeout(25); }
  const settled = () => fig.evaluate((el) => { const ul = el.querySelector('ul'), c = getComputedStyle(ul), w = el.querySelector('b').getBoundingClientRect(); return { lane: c.getPropertyValue('--ln'), lead: c.getPropertyValue('--lf'), colour: getComputedStyle(el.querySelector('li span')).backgroundColor, name: [...el.querySelectorAll('i')].filter((i) => Math.abs(i.getBoundingClientRect().top - w.top) < 1).map((i) => i.textContent).join(), moving: ul.getAnimations().length }; });
  const face = await fig.locator('g:nth-child(6) .f').evaluate((f) => getComputedStyle(f).stroke);
  await expect.poll(settled, { timeout: 330, intervals: [30] }).toEqual({ lane: '5', lead: '5', colour: face, name: 'Yab', moving: 0 });
  // nothing in the tile is redrawn through a filter on the way: a blur or a glare every frame is what made it drag
  expect(await fig.locator('li span, li em').evaluateAll((es) => es.every((e) => getComputedStyle(e).filter === 'none'))).toBe(true);
});
