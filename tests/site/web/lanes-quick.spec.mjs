// The comparison guide's lanes, crossed fast: the name tile keeps up with the pointer.
import { test, expect } from './fixtures.mjs';

test('swept across all six lanes in a moment, the tile is on the last one, settled, under half a second on', async ({ page }) => {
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
  // (the moves are a quarter of a second at most; the old spring took six tenths from the last lane)
  await expect.poll(settled, { timeout: 450, intervals: [30] }).toEqual({ lane: '5', lead: '5', colour: face, name: 'Yab', moving: 0 });
  // nothing in the tile is redrawn through a filter on the way: a blur or a glare every frame is what made it drag
  expect(await fig.locator('li span, li em').evaluateAll((es) => es.every((e) => getComputedStyle(e).filter === 'none'))).toBe(true);
});

test('moved along a lane with a move in every frame, the tile goes with the pointer and is not held back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/arc-alternatives/index.html');
  const fig = page.locator('.arc .fig.lanes');
  await page.evaluate(() => document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).forEach((a) => a.finish()));
  const arc = await page.locator('.arc').boundingBox();
  const on = (deg, lane) => { const r = arc.width * (528.5 - 21 * lane) / 1100, t = deg * Math.PI / 180; return [arc.x + arc.width / 2 + r * Math.sin(t), arc.y + arc.height - r * Math.cos(t)]; };
  await page.mouse.move(...on(-40, 2));
  await expect.poll(() => fig.evaluate((el) => getComputedStyle(el).getPropertyValue('--arm'))).toBe('1');
  await expect.poll(() => fig.locator('li span').evaluate((s) => getComputedStyle(s).opacity)).toBe('1');
  // A real mouse reports more often than the screen is drawn. Here the lane hears of a move in
  // every frame, for 60 frames, a degree on each time; the bead's angle is read in the same frame.
  const behind = await fig.evaluate((el, [cx, cy, r]) => new Promise((done) => {
    const hit = el.querySelector('g:nth-child(3) .hit'), li = el.querySelector('li'), out = [];
    let n = 0;
    const step = () => {
      const o = li.getBoundingClientRect();
      if (n) out.push(Math.abs(Math.atan2(o.left - cx, cy - o.top) * 180 / Math.PI - (-40 + n)));
      if (n === 60) return done(out);
      n += 1;
      const t = (-40 + n) * Math.PI / 180;
      hit.dispatchEvent(new PointerEvent('pointermove', { clientX: cx + r * Math.sin(t), clientY: cy - r * Math.cos(t), bubbles: true }));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), [arc.x + arc.width / 2, arc.y + arc.height, arc.width * (528.5 - 21 * 2) / 1100]);
  // The angle is eased by the script, a frame at a time, not by a transition: a transition starts
  // again at each move, and in a browser where that holds it back the tile stays put till the pointer rests.
  expect(await fig.locator('ul').evaluate((el) => getComputedStyle(el).transitionProperty)).toBe('--ln, --lf, --tc');
  // never more than a few degrees behind once it is going
  expect(Math.max(...behind.slice(10))).toBeLessThan(6);
  // and when the pointer stops it is under it
  await expect.poll(async () => { const bead = await fig.locator('li').boundingBox(); return Math.abs(Math.atan2(bead.x - (arc.x + arc.width / 2), arc.y + arc.height - bead.y) * 180 / Math.PI - 20) < 0.3; }).toBe(true);
});
