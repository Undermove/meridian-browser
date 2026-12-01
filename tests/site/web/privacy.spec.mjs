// The privacy page: the guides' design at the site's root (site/pages/privacy.html, built by build_guide).
import { test, expect } from './fixtures.mjs';

const PAGE = 'docs/privacy.html';

test('the privacy page is a poster under the arc, a colour world a part, its points as cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await expect(page).toHaveTitle('Meridian — Privacy');
  expect(await page.locator('link[rel=canonical]').getAttribute('href')).toBe('https://meridianbrowser.app/privacy.html');
  await expect(page.locator('h1.fit')).toHaveText(/Privacy\s*yours stays yours/i);
  // (two lines, inside the arc)
  expect(await page.evaluate(() => { const h = document.querySelector('h1.fit').getBoundingClientRect(), a = document.querySelector('.arc').getBoundingClientRect(); return h.left > a.left && h.right < a.right && h.bottom <= a.bottom + 2; })).toBe(true);
  // the first words say what there is none of
  await expect(page.locator('.hero .lede, .hero p').first()).toContainText('No Meridian account. No Meridian server. No telemetry.');
  await expect(page.locator('.hero .lede, .hero p').first()).toContainText('It doesn\'t collect, send or sell any of your data.');
  // every part of the policy is there, each in a colour of its own
  const parts = page.locator('main > .space:not(.hero):has(> .in > .tx)').filter({ has: page.locator('h2.fit') });
  await expect(parts.locator('h2.fit')).toHaveText([/What stays on\s*your computer/i, /What goes over\s*the network/i, /This website/i, /AI features/i, /Children/i, /Questions/i]);
  expect(new Set(await parts.evaluateAll((ss) => ss.map((s) => getComputedStyle(s).backgroundColor))).size).toBe(6);
  // what stays and what goes: a card a point, each with a drawing before its title
  const cards = (re) => parts.filter({ has: page.locator('h2', { hasText: re }) }).locator('.feats > li');
  await expect(cards(/What stays/).locator('b')).toHaveText(['Your browsing', 'Cookies and keys', 'The Arc import']);
  await expect(cards(/What goes/).locator('b')).toHaveText(['The sites you visit', 'Filter lists', 'Downloads', 'An update check']);
  // (four, so the cards fill their rows; the first says which AI it can be)
  await expect(cards(/AI features/).locator('b')).toHaveText(['Your own AI', 'When you ask', 'The welcome tour', 'Agents']);
  await expect(cards(/AI features/).nth(0)).toContainText('never leaves your computer');
  await expect(cards(/AI features/).nth(1)).toContainText('keeps no copy anywhere else');
  await expect(cards(/AI features/).nth(2)).toContainText('Nothing changes until you confirm.');
  await expect(cards(/AI features/).nth(3)).toContainText('Settings → AI');
  expect(await page.locator('main .feats > li b').evaluateAll((bs) => bs.every((b) => /^url\("data:image\/svg/.test(getComputedStyle(b, '::before').maskImage || getComputedStyle(b, '::before').webkitMaskImage)))).toBe(true);
  // the words that matter are still the policy's own
  await expect(cards(/What stays/).nth(2)).toContainText('Nothing is uploaded.');
  await expect(cards(/What goes/).nth(3)).toContainText('Nothing about you or your browsing is sent.');
  await expect(parts.filter({ has: page.locator('h2', { hasText: /This website/ }) }).locator('.slip')).toContainText('It sets no cookies and doesn\'t store IP addresses or any personal identifier.');
  await expect(parts.filter({ has: page.locator('h2', { hasText: /Children/ }) })).toContainText('isn\'t directed at children under 13');
  expect(await parts.filter({ has: page.locator('h2', { hasText: /Questions/ }) }).locator('.links a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['https://github.com/Undermove/meridian-browser', 'https://github.com/Undermove/meridian-browser/issues']);
  await expect(page.locator('.updated')).toHaveText('Last updated: November 2026');
  // it lives at the root: its ways to the rest of the site go across, not up
  expect(await page.locator('a[href^="../"], link[href^="../"], img[src^="../"]').count()).toBe(0);
  expect(await page.locator('.tile').evaluateAll((ts) => ts.length > 3 && ts.every((t) => /^\.\/[\w-]+\/$/.test(t.getAttribute('href'))))).toBe(true);
  await page.locator('footer a', { hasText: 'Meridian' }).first().click();
  await expect(page).toHaveURL(/\/docs\/(index\.html)?$/);
});

test('what never gets in flies at the arc and bounces off, one after another', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const fig = page.locator('.arc .fig.shield');
  await expect(fig).toHaveAttribute('aria-hidden', 'true');
  await expect(fig.locator('span')).toHaveText(['Telemetry', 'Accounts', 'Our servers', 'Data sales', 'Tracking']);
  // each on a spoke of its own, the tile upright on it
  const shots = await fig.locator('div').evaluateAll((ds) => ds.map((d) => { const m = new DOMMatrix(getComputedStyle(d).transform), i = d.querySelector('i').getAnimations().find((a) => a.animationName === 'fend'), t = i.effect.getComputedTiming(); return { turn: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI), back: getComputedStyle(d.querySelector('span')).transform !== 'none', delay: t.delay, every: t.duration, on: t.iterations }; }));
  expect(shots.map((s) => s.turn)).toEqual([-42, -21, 0, 21, 42]);
  for (const s of shots) expect(s).toMatchObject({ back: true, every: 5000, on: Infinity });
  expect(new Set(shots.map((s) => s.delay)).size).toBe(5);
  expect(shots.map((s) => s.delay)).toEqual([...shots.map((s) => s.delay)].sort((a, b) => a - b));
  // At the hit a tile touches the arc's outer edge from outside, and never gets inside it. It
  // comes from far off, fast, a streak behind it; hit, it goes off spinning and is gone.
  const arc = await page.locator('.arc').boundingBox();
  const reach = (at) => fig.locator('div').first().evaluate((d, at) => { for (const a of [...d.getAnimations({ subtree: true }), ...document.querySelector('.shield b').getAnimations()]) { a.pause(); a.currentTime = a.effect.getComputedTiming().delay + at; } const i = d.querySelector('i'), s = d.querySelector('span'), r = s.getBoundingClientRect(), o = d.getBoundingClientRect(), b = getComputedStyle(document.querySelector('.shield b')); return { far: Math.hypot(r.left + r.width / 2 - o.left, r.top + r.height / 2 - o.top), seen: +getComputedStyle(i).opacity, streak: +getComputedStyle(i, '::before').opacity, burst: +getComputedStyle(d, '::before').opacity, glow: +b.opacity, spread: parseFloat(b.getPropertyValue('--sw')), turned: getComputedStyle(s).rotate, struck: getComputedStyle(s).textDecorationColor !== 'rgba(0, 0, 0, 0)' }; }, at);
  const edge = arc.width * 537 / 1100;
  const coming = await reach(600), hit = await reach(900), after = await reach(1100), off = await reach(2000), gone = await reach(3200);
  expect(coming.far).toBeGreaterThan(edge + arc.width * 0.12);
  expect(coming).toMatchObject({ seen: 1, burst: 0, glow: 0, struck: false });
  expect(coming.streak).toBeGreaterThan(0.4);
  expect(hit.seen).toBe(1);
  expect(hit.far).toBeGreaterThan(edge);
  expect(hit.far).toBeLessThan(edge + arc.width * 0.04);
  // the hit: sparks at the place, and a glow that runs out along the arc both ways from it
  expect(after.streak).toBe(0);
  expect(after.burst).toBeGreaterThan(0.2);
  expect(after.glow).toBeGreaterThan(0.2);
  expect(after.spread).toBeGreaterThan(hit.spread + 3);
  expect(after.struck).toBe(true);
  expect(off.far).toBeGreaterThan(hit.far + arc.width * 0.03);
  expect(off.turned).not.toBe('0deg');
  expect(gone).toMatchObject({ seen: 0, burst: 0, glow: 0 });
  // each glow is on the arc at its own tile's spoke, and the arc gives a little at every hit, one a second
  expect(await fig.locator('b').evaluateAll((bs) => bs.map((b) => [parseFloat(getComputedStyle(b).getPropertyValue('--a')), /radial-gradient/.test(getComputedStyle(b).maskImage || getComputedStyle(b).webkitMaskImage), b.getAnimations()[0].effect.getComputedTiming().delay]))).toEqual(shots.map((s) => [s.turn, true, s.delay]));
  expect(await page.locator('.arc > svg').evaluate((svg) => { const a = svg.getAnimations().find((x) => x.animationName === 'fendthump'), t = a.effect.getComputedTiming(); return [t.duration, t.iterations, t.delay]; })).toEqual([1000, Infinity, shots[0].delay + 900]);
  // with reduced motion they stand off the arc, struck out, clear of the bar and of the title
  const still = await open(PAGE, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const rest = await still.evaluate(() => { const nav = document.querySelector('header.nav').getBoundingClientRect(), o = document.querySelector('.shield div').getBoundingClientRect(), w = document.querySelector('.arc').getBoundingClientRect().width; return [...document.querySelectorAll('.shield span')].map((s) => { const r = s.getBoundingClientRect(); return { below: r.top >= nav.bottom || r.right < nav.left || r.left > nav.right, outside: Math.hypot(r.left + r.width / 2 - o.left, r.top + r.height / 2 - o.top) > w * 537 / 1100, struck: /line-through/.test(getComputedStyle(s).textDecorationLine), moving: s.getAnimations().length + s.parentElement.getAnimations().length, extras: +getComputedStyle(s.parentElement, '::before').opacity + +getComputedStyle(s.closest('div'), '::before').opacity + +getComputedStyle(document.querySelector('.shield b')).opacity }; }); });
  expect(rest).toEqual(Array(5).fill({ below: true, outside: true, struck: true, moving: 0, extras: 0 }));
  // on a phone nothing runs off the side
  const phone = await open(PAGE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
