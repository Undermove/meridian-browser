// The guide pages (docs/<slug>/index.html, built from site/guide_template.html): poster headings
// sized by the page's script, the dates on the hero's arc, and the phone layout.
import { test, expect } from './fixtures.mjs';

const PAGE = 'docs/arc-shutdown/index.html';
const LH = 0.88;

// Per heading: its width, its limits, and per line the text's width and font size.
const measure = (page) => page.evaluate(() => [...document.querySelectorAll('.fit')].map((h) => {
  const style = getComputedStyle(h);
  return {
    tag: h.tagName,
    W: h.clientWidth,
    cap: parseFloat(style.getPropertyValue('--cap')),
    maxH: parseFloat(style.maxHeight),
    lines: [...h.children].map((l) => ({ w: l.getBoundingClientRect().width, size: parseFloat(l.style.fontSize) })),
  };
}));

// The script fits on load and again when the fonts settle: wait until two reads agree.
async function settled(page) {
  let last = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await measure(page));
    const same = now === last;
    last = now;
    return same;
  }, { intervals: [300] }).toBe(true);
  return JSON.parse(last);
}

// Lines come out close to the target, not to the pixel.
const near = (a, b) => Math.abs(a / b - 1) < 0.015;

function checkFit(heads) {
  expect(heads.length).toBeGreaterThan(3);
  for (const h of heads) {
    // what the lines would be before the whole heading is shrunk to its max height
    const k = Math.min(1, h.maxH / h.lines.reduce((sum, l) => sum + l.size * LH, 0) || 1);
    const shrunk = h.lines.reduce((sum, l) => sum + l.size * LH, 0) > h.maxH - 1;
    for (const l of h.lines) {
      expect(l.size).toBeGreaterThan(10);
      expect(l.size).toBeLessThanOrEqual(h.cap + 0.01);
      expect(l.w).toBeLessThanOrEqual(h.W + 2);
      // a line fills the heading, unless it stopped at the cap or the heading was shrunk as a whole
      if (!shrunk && l.size < h.cap - 0.5) expect(near(l.w, h.W), `${h.tag} line ${l.w} of ${h.W}`).toBe(true);
    }
    expect(h.lines.reduce((sum, l) => sum + l.size * LH, 0)).toBeLessThanOrEqual(h.maxH + 1);
    expect(k).toBeLessThanOrEqual(1);
  }
}

test('every poster line is sized to its heading', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const heads = await settled(page);
  checkFit(heads);
  // the body's headings have room: at least one line of each fills the column exactly
  for (const h of heads.filter((x) => x.tag === 'H2')) expect(h.lines.some((l) => near(l.w, h.W))).toBe(true);
  expect(errors).toEqual([]);
});

test('a title too tall for the arc shrinks as a whole, its lines staying one width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  // four short lines: filling the width would make them far taller than the arc allows, in any font
  await page.evaluate(() => {
    for (const l of document.querySelectorAll('h1.fit .l')) l.textContent = 'Arc shut';
    dispatchEvent(new Event('resize'));
  });
  const h1 = (await settled(page)).find((h) => h.tag === 'H1');
  const height = h1.lines.reduce((sum, l) => sum + l.size * LH, 0);
  expect(height).toBeLessThanOrEqual(h1.maxH + 1);
  expect(height).toBeGreaterThan(h1.maxH - 2);
  for (const l of h1.lines) {
    expect(near(l.w, h1.lines[0].w)).toBe(true);
    expect(l.w).toBeLessThan(h1.W - 20);
  }
});

test('the headings are fitted again when the window changes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const wide = await settled(page);
  await page.setViewportSize({ width: 820, height: 900 });
  const narrow = await settled(page);
  checkFit(narrow);
  const h2 = (heads) => heads.filter((h) => h.tag === 'H2')[1];
  expect(h2(narrow).W).toBeLessThan(h2(wide).W);
  expect(h2(narrow).lines[0].size).toBeLessThan(h2(wide).lines[0].size);
});

test('the dates sit on the arc, in order from left to right', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect.getComputedTiming().iterations !== Infinity).forEach((x) => x.finish()));
  const { pins, arc } = await page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, w: r.width, h: r.height }; };
    return { pins: [...document.querySelectorAll('.pin')].map((p) => ({ text: p.textContent, ...box(p) })), arc: box(document.querySelector('.arc')) };
  });
  expect(pins.map((p) => p.text)).toEqual(['Oct 22', 'Nov 23', 'Dec 15', 'Dec 22']);
  // the arc: a half circle of radius 520 in a box 1100 wide, centred on the middle of the box's bottom edge
  const cx = arc.left + arc.w / 2, cy = arc.top + arc.h, r = arc.w * 520 / 1100;
  for (const p of pins) expect(Math.abs(Math.hypot(p.x - cx, p.y - cy) - r)).toBeLessThan(3);
  for (let i = 1; i < pins.length; i++) expect(pins[i].x).toBeGreaterThan(pins[i - 1].x + 40);
  await expect(page.locator('.pin.hot')).toHaveText('Dec 22');
});

test('on a phone the title stands under the arc and nothing runs off the side', async ({ open }) => {
  const page = await open(PAGE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  checkFit(await settled(page));
  const m = await page.evaluate(() => {
    const top = (s) => document.querySelector(s).getBoundingClientRect();
    return { sw: document.documentElement.scrollWidth, iw: innerWidth, arcBottom: top('.arc').bottom, titleTop: top('.tt').top,
      nav: [...document.querySelectorAll('.nav > a')].filter((a) => a.offsetParent).map((a) => Math.round(a.getBoundingClientRect().top + a.getBoundingClientRect().height / 2)),
      h1: top('h1.fit').width };
  });
  expect(m.sw).toBeLessThanOrEqual(m.iw);
  expect(m.titleTop).toBeGreaterThanOrEqual(m.arcBottom);
  expect(m.h1).toBeGreaterThan(m.iw * 0.85);
  // the bar stays on one row
  expect(Math.max(...m.nav) - Math.min(...m.nav)).toBeLessThan(8);
});

test('the hero holds the title and the lede; the note on how the facts were checked sits by the sources', async ({ page }) => {
  await page.goto(PAGE);
  // no small print in the hero: no trail above the title, no "facts checked" note
  await expect(page.locator('.hero .mono')).toHaveCount(0);
  await expect(page.locator('.hero .updated')).toHaveCount(0);
  await expect(page.locator('.tt > *')).toHaveCount(1);
  // the opening sentence has a line to itself
  expect((await page.locator('.hero .lede').innerText()).split('\n')).toEqual([
    'The Browser Company is finishing their Arc.',
    'Here are the dates, what stops working, and how to take your spaces, tabs and logins with you.']);
  const note = page.locator('.last .updated');
  await expect(note).toContainText('Facts checked on November 20, 2026');
  const order = await page.evaluate(() => document.querySelector('.last .updated').compareDocumentPosition(document.querySelector('.src')) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(order).toBeTruthy();
});

// Where the page's entrance stands: the arc's line, and each date's scale and start time.
const entrance = (page) => page.evaluate(() => {
  const line = document.querySelector('.arc .line');
  return {
    offset: parseFloat(getComputedStyle(line).strokeDashoffset),
    // those that run on the clock; the timeline's follow scrolling instead
    running: document.getAnimations().filter((a) => a.timeline === document.timeline && a.playState === 'running').length,
    pins: [...document.querySelectorAll('.pin')].map((p) => {
      const m = new DOMMatrix(getComputedStyle(p).transform);
      const s = getComputedStyle(p), after = getComputedStyle(p, '::after'), before = getComputedStyle(p, '::before');
      return { delay: parseFloat(s.animationDelay), dur: parseFloat(s.animationDuration), scale: Math.hypot(m.a, m.b), sy: Math.hypot(m.c, m.d), y: m.f, seen: s.opacity, hot: p.classList.contains('hot'), ring: [after.animationName, after.opacity], loose: before.content };
    }),
  };
});
const finished = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)).then(() => {}));

test('the arc draws itself from the left, and each date lands as the line reaches it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  // frozen at the very start: nothing of the line is drawn, no date has landed
  await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline).forEach((a) => { a.pause(); a.currentTime = 0; }));
  const start = await entrance(page);
  expect(start.offset).toBe(100);
  for (const p of start.pins.filter((p) => !p.hot)) expect(p.scale).toBe(0);
  // the one that matters is not a pop like the rest: it waits unseen, big, above its place
  const hot = start.pins.findIndex((p) => p.hot);
  expect(hot).toBe(3);
  expect(start.pins[hot].seen).toBe('0');
  expect(start.pins[hot].scale).toBeGreaterThan(2.5);
  // the dates start in order, left to right, all while the line is being drawn
  const draw = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.arc .line')); return { delay: parseFloat(s.animationDelay), dur: parseFloat(s.animationDuration) }; });
  // (the one that matters sets off early: its fall ends where a pop begins)
  const lands = start.pins.map((p) => p.delay + (p.hot ? p.dur * 0.42 : 0));
  for (let i = 1; i < lands.length; i++) expect(lands[i]).toBeGreaterThan(lands[i - 1]);
  expect(start.pins[0].delay).toBeGreaterThan(draw.delay);
  expect(start.pins.at(-1).delay).toBeLessThan(draw.delay + draw.dur);
  // a date lands when the line is at it: as the third date starts, the line's end is at its place on the arc
  await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline).forEach((a) => { a.currentTime = 0; }));
  const mid = start.pins[2].delay * 1000;
  await page.evaluate((t) => document.getAnimations().filter((a) => a.timeline === document.timeline).forEach((a) => { a.currentTime = t; }), mid);
  const half = await entrance(page);
  // (a date at `deg` on the half circle is turned by 90 - deg, and the line starts at 180)
  const deg = 90 - await page.locator('.pin').nth(2).evaluate((el) => parseFloat(el.style.getPropertyValue('--r')));
  expect(Math.abs(half.offset - 100 * deg / 180)).toBeLessThan(3);
  expect(half.pins[1].scale).toBeGreaterThan(0.5);
  // the last one is still in the air
  expect(half.pins[3].scale).toBeGreaterThan(1.5);
  // it comes down and hits as the line reaches its place: flattened against the arc at that moment,
  // lower than it started. Only then does the ring leave it
  const at = (ms) => page.evaluate((t) => document.getAnimations().filter((a) => a.timeline === document.timeline).forEach((a) => { a.currentTime = t; }), ms);
  const fall = start.pins[hot].delay * 1000, impact = fall + start.pins[hot].dur * 420;
  await at(impact - 60);
  const falling = (await entrance(page)).pins[hot];
  expect(falling.seen).toBe('1');
  expect(falling.scale).toBeGreaterThan(1);
  expect(falling.ring).toEqual(['ring', '0']);
  // nothing else comes off it
  expect(falling.loose).toBe('none');
  const lights = () => page.locator('.arch').evaluate((el) => parseFloat(getComputedStyle(el).opacity));
  expect(await lights()).toBe(1);
  // the dashes past the date are not there before the hit
  expect(await page.locator('.arc .trail').evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  await at(impact);
  const struck = await entrance(page), hit = struck.pins[hot];
  const place = 90 - await page.locator('.pin.hot').evaluate((el) => parseFloat(el.style.getPropertyValue('--r')));
  expect(Math.abs(struck.offset - 100 * place / 180)).toBeLessThan(3);
  // wider than it is, and much shorter
  expect(hit.scale).toBeGreaterThan(1);
  expect(hit.sy).toBeLessThan(0.75);
  expect(hit.y).toBeGreaterThan(falling.y);
  await at(impact + 120);
  const burst = (await entrance(page)).pins[hot];
  expect(parseFloat(burst.ring[1])).toBeGreaterThan(0.3);
  // nothing festive: no yellow in the hit, and the lights go down for a moment, as when the power fails
  const tones = await page.locator('.pin.hot').evaluate((p) => [getComputedStyle(p, '::after').borderTopColor, getComputedStyle(p, '::after').outlineColor, getComputedStyle(p.querySelector('b')).backgroundColor].join(' '));
  expect(tones).not.toMatch(/255, 212, 31|255, 241, 168/);
  await at(impact + 45);
  expect(await lights()).toBeLessThan(0.5);
  // let it run out: the whole line, every date at full size, the title shown
  await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect.getComputedTiming().iterations !== Infinity).forEach((a) => a.finish()));
  const end = await entrance(page);
  expect(end.offset).toBe(0);
  for (const p of end.pins) expect(Math.abs(p.scale - 1)).toBeLessThan(0.001);
  // nothing of the hit is left behind
  expect([end.pins[hot].seen, end.pins[hot].ring[1]]).toEqual(['1', '0']);
  expect(await lights()).toBe(1);
  // what stays: past that date the line is broken and dim. A point on the arc before it is whole;
  // after it, the line is cut into dashes
  const arc = await page.locator('.arc svg').evaluate((svg) => { const s = getComputedStyle(svg); return { mask: s.maskImage || s.webkitMaskImage, cut: parseFloat(s.getPropertyValue('--cut')) }; });
  expect(arc.cut).toBeCloseTo(100 * (180 - place) / 180, 1);
  // the rail itself ends at the date; what runs on is a row of plain dashes, drawn apart from it, that fade out
  expect(arc.mask).toMatch(/^linear-gradient\(.*, conic-gradient\(/);
  expect(arc.mask).not.toMatch(/repeating/);
  const trail = await page.locator('.arc .trail').evaluate((el) => { const s = getComputedStyle(el); return { dashes: /repeating-conic-gradient/.test(s.backgroundImage), ring: /radial-gradient/.test(s.maskImage || s.webkitMaskImage), seen: s.opacity, hidden: el.getAttribute('aria-hidden') }; });
  expect(trail).toEqual({ dashes: true, ring: true, seen: '1', hidden: 'true' });
  expect(await page.locator('h1.fit .l').evaluateAll((ls) => ls.map((l) => getComputedStyle(l).opacity))).toEqual(['1', '1', '1', '1']);
});

test('the backup guide\'s lede sets each sentence on a line of its own', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/back-up-arc/index.html');
  expect((await page.locator('.hero .lede').innerText()).split('\n')).toEqual([
    'Arc stops working on December 22, 2026.',
    'This checklist covers what you can save, what you can\'t, and the order to do it in.',
  ]);
  // and each fits its line
  expect(await page.locator('.hero .lede').evaluate((p) => { const r = document.createRange(); r.selectNodeContents(p); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; })).toBe(2);
});

for (const [path, lines] of [
  ['docs/save-arc-boosts/index.html', ['Arc can\'t export Boosts, and after December 22 you can\'t open them.', 'If you wrote your own, here\'s how to keep them.']],
  ['docs/export-arc-easels/index.html', ['Easels live in your Arc account, and after December 22 they won\'t open.', 'No other browser imports them, but exporting takes a minute.']],
  ['docs/windows/index.html', ['Meridian runs on Windows 10 and 11, with the sidebar you know from Arc.', 'It imports your Arc spaces, tabs and logins.']],
  ['docs/import-from-arc/index.html', ['Meridian rebuilds your Arc sidebar from the data already on your computer.', 'Spaces, pinned tabs and folders come over as they were, and you stay signed in.']],
  ['docs/developers/index.html', ["Claude Code, Codex or any MCP agent can read and drive Meridian.", "You choose what they can do."]],
]) {
  test(`${path}: the lede sets each sentence on a line of its own`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    expect((await page.locator('.hero .lede').innerText()).split('\n')).toEqual(lines);
    expect(await page.locator('.hero .lede').evaluate((p) => { const r = document.createRange(); r.selectNodeContents(p); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; })).toBe(2);
  });
}

test('the arc is a rail: a face with a highlight on a side wall, day ticks inside it, its feet fading out', async ({ open }) => {
  // a guide with a bare arc has it whole, feet faded all the same
  for (const [path, broken] of [[PAGE, true], ['docs/developers/index.html', false]]) {
    const page = await open(path, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const m = await page.locator('.arc svg').evaluate((svg) => {
      const s = getComputedStyle(svg), q = (c) => svg.querySelector(c), box = (c) => q(c).getBoundingClientRect(), st = (c) => getComputedStyle(q(c));
      return {
        order: [...svg.children].map((c) => c.getAttribute('class')),
        mask: s.maskImage || s.webkitMaskImage,
        drop: box('.wall').top - box('.line').top, wall: st('.wall').stroke, face: st('.line').stroke,
        shine: [box('.shine').top - box('.line').top, parseFloat(st('.shine').strokeWidth) < parseFloat(st('.line').strokeWidth) / 4],
        ticks: { n: Math.round(q('.ticks').getAttribute('pathLength') / st('.ticks').strokeDasharray.split(',').map(parseFloat).reduce((a, b) => a + b)), inside: box('.ticks').width < box('.line').width - 60, dim: parseFloat(st('.ticks').opacity) },
        pins: document.querySelectorAll('.pin').length, hot: !!document.querySelector('.pin.hot'),
      };
    });
    // drawn back to front: the wall, the face, its highlight, the ticks, the glint
    expect(m.order).toEqual(['wall', 'line', 'shine', 'lane', 'ticks', 'glint']);
    // (the lane's lights are for the ride only)
    await expect(page.locator('.arc .lane')).toBeHidden();
    expect(m.drop).toBeGreaterThan(5);
    expect(m.drop).toBeLessThan(20);
    expect(m.wall).not.toBe(m.face);
    // (along the face's outer edge: the face is 34 wide about its own path)
    expect(Math.abs(m.shine[0])).toBeLessThan(17);
    expect(m.shine[1]).toBe(true);
    expect(m.ticks.n).toBe(60);
    expect(m.ticks.inside).toBe(true);
    expect(m.ticks.dim).toBeLessThan(0.5);
    expect([m.pins > 0, m.hot]).toEqual([broken, broken]);
    // the feet fade into the page instead of ending in a cut
    expect(m.mask).toMatch(/^linear-gradient\(/);
    expect(await page.locator('.arc .trail').isVisible()).toBe(broken);
    // the ticks are a dial of days: they are there only when the arc has dates on it
    expect(await page.locator('.arc .ticks').evaluate((t) => getComputedStyle(t).display !== 'none')).toBe(broken);
  }
});

test('with reduced motion the hero is simply there', async ({ open }) => {
  const page = await open(PAGE, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const now = await entrance(page);
  expect(now.running).toBe(0);
  expect(now.offset).toBe(0);
  for (const p of now.pins) expect(Math.abs(p.scale - 1)).toBeLessThan(0.001);
  await expect(page.locator('.arc .glint')).toBeHidden();
});

test('the timeline sets each date as a big number on a rail, and is whole once scrolled to', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const stops = page.locator('.timeline > li');
  await expect(stops).toHaveCount(5);
  // read as text, a date is still the whole date
  expect(await stops.locator('b').allInnerTexts().then((ts) => ts.map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase())))
    .toEqual(['october 22 2026', 'november 23 2026', 'december 15 2026', 'december 22 2026', 'within 30 days after deactivation']);
  await page.locator('.timeline').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect.poll(() => stops.evaluateAll((ls) => ls.map((l) => getComputedStyle(l).opacity))).toEqual(['1', '1', '1', '1', '1']);
  const m = await stops.evaluateAll((ls) => ls.map((l) => {
    const b = l.querySelector('b'), r = l.getBoundingClientRect();
    // the day: the <b>'s own text, outside its small words
    const day = [...b.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())[0];
    const range = document.createRange(); range.selectNode(day);
    return { top: r.top, left: r.left, day: range.getBoundingClientRect().height, small: parseFloat(getComputedStyle(b.querySelector('small')).fontSize),
      rail: getComputedStyle(l, '::before').transform, end: l.classList.contains('end'), stop: getComputedStyle(l, '::after').backgroundColor };
  }));
  // one row, left to right; the day stands far above its small words
  for (let i = 1; i < m.length; i++) expect(m[i].left).toBeGreaterThan(m[i - 1].left + 150);
  for (const s of m) { expect(s.day).toBeGreaterThan(60); expect(s.small).toBeLessThan(16); }
  // every piece of the rail is drawn to its full length
  for (const s of m) expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(s.rail);
  // the stop the rest lead to is the red one
  expect(m.map((s) => s.end)).toEqual([false, false, false, true, false]);
  expect(m[3].stop).toBe('rgb(255, 63, 31)');
  expect(m[0].stop).not.toBe('rgb(255, 63, 31)');
});

test('on a phone the timeline is one column and stays inside the page', async ({ open }) => {
  const page = await open(PAGE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.locator('.timeline').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const boxes = await page.locator('.timeline > li').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top }; }));
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].top).toBeGreaterThan(boxes[i - 1].top + 60);
  for (const b of boxes) { expect(b.left).toBeGreaterThanOrEqual(0); expect(b.right).toBeLessThanOrEqual(390); }
});

test('a date is two loose tiles, month and day, that click together under the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect.getComputedTiming().iterations !== Infinity).forEach((a) => a.finish()));
  const pin = page.locator('.pin').nth(2);
  await expect(pin.locator('i')).toHaveText('Dec');
  await expect(pin.locator('b')).toHaveText('15');
  const pose = () => pin.evaluate((p) => ['i', 'b'].map((t) => {
    const el = p.querySelector(t), m = new DOMMatrix(getComputedStyle(el).transform);
    return { turn: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI), shift: Math.hypot(m.e, m.f), h: el.offsetHeight, size: parseFloat(getComputedStyle(el).fontSize) };
  }));
  const loose = await pose();
  // apart: turned against each other and nudged off the line
  expect(loose[0].turn).toBeLessThan(0);
  expect(loose[1].turn).toBeGreaterThan(0);
  expect(loose[0].shift).toBeGreaterThan(1);
  // one height, so they close into one tag; the day is set far larger than the month
  expect(Math.abs(loose[1].h - loose[0].h)).toBeLessThanOrEqual(1);
  expect(loose[1].size).toBeGreaterThan(loose[0].size * 1.5);
  await pin.hover();
  await expect.poll(async () => (await pose()).map((t) => [t.turn, Math.round(t.shift)])).toEqual([[0, 0], [0, 0]]);
  // each tile stands on its own side wall
  expect(await pin.locator('b').evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
});

for (const [name, file] of [['English', PAGE]]) {
  for (const width of [1440, 1024]) {
    test(`each stop's title is one line (${name}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(file);
      const titles = await page.locator('.timeline strong').evaluateAll((ts) => ts.map((t) => ({ text: t.textContent, h: t.getBoundingClientRect().height, line: parseFloat(getComputedStyle(t).lineHeight) })));
      expect(titles).toHaveLength(5);
      for (const t of titles) expect(t.h, t.text).toBeLessThan(t.line * 1.5);
    });
  }
}

test('what goes away: a card each, its name struck out, with what to do about it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const cards = page.locator('.lost > li');
  await expect(cards.locator('b')).toHaveText(['Arc itself', 'Easels', 'Boosts']);
  await expect(cards.locator('em')).toHaveText(['Gone on December 22', 'Export first', 'No export']);
  // high in the window, where every card has come all the way in and its bar has run out
  await page.locator('.lost').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect.poll(() => cards.evaluateAll((ls) => ls.map((l) => getComputedStyle(l).opacity))).toEqual(['1', '1', '1']);
  const m = await cards.evaluateAll((ls) => ls.map((l) => {
    const b = l.querySelector('b'), bar = getComputedStyle(b, '::after'), r = l.getBoundingClientRect();
    return { top: r.top, name: b.getBoundingClientRect().width, bar: parseFloat(bar.width) * new DOMMatrix(bar.transform).a, barH: parseFloat(bar.height),
      card: getComputedStyle(l).backgroundColor, shadow: getComputedStyle(l).boxShadow, tilt: new DOMMatrix(getComputedStyle(l).transform).b };
  }));
  for (let i = 1; i < m.length; i++) expect(m[i].top).toBeGreaterThan(m[i - 1].top + 80);
  for (const c of m) {
    // the bar runs the whole name, and a little past it
    expect(c.bar).toBeGreaterThan(c.name);
    expect(c.barH).toBeGreaterThan(5);
    expect(c.card).toBe('rgb(59, 4, 19)');
    expect(c.shadow).not.toBe('none');
  }
  // the cards lean, and not all the same way
  expect(Math.sign(m[0].tilt)).not.toBe(Math.sign(m[1].tilt));
  // what Dia lacks: a row of struck-out names
  const gone = page.locator('.gone > li');
  await expect(gone).toHaveCount(7);
  expect(new Set(await gone.evaluateAll((ls) => ls.map((l) => getComputedStyle(l).textDecorationLine)))).toEqual(new Set(['line-through']));
});

test('on a phone the cards of what goes away stay inside the page', async ({ open }) => {
  const page = await open(PAGE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.locator('.lost').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const boxes = await page.locator('.lost > li, .lost b, .lost em, .gone > li').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
  for (const [left, right] of boxes) { expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(390); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('how to export: a card per system, its steps as keys in order, the last one lit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const cards = page.locator('.paths > li');
  await expect(cards.locator('b')).toHaveText(['macOS', 'Windows', 'Easels']);
  await expect(cards.nth(0).locator('kbd')).toHaveText(['Arc', 'Settings…', 'Advanced', 'Export Data']);
  await expect(cards.nth(1).locator('kbd')).toHaveText(['Settings', 'Advanced', 'Export Spaces and tabs', 'Export Data']);
  // read as text, a path still has its arrows
  expect((await cards.nth(0).locator('.path').innerText()).replace(/\s+/g, ' ')).toBe('Arc › Settings… › Advanced › Export Data');
  await page.locator('.paths').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const keys = cards.nth(0).locator('kbd');
  await expect.poll(() => keys.evaluateAll((ks) => ks.map((k) => getComputedStyle(k).opacity))).toEqual(['1', '1', '1', '1']);
  const m = await keys.evaluateAll((ks) => ks.map((k) => { const r = k.getBoundingClientRect(), s = getComputedStyle(k); return { left: r.left, mid: r.top + r.height / 2, bg: s.backgroundColor, wall: s.boxShadow }; }));
  // one row, left to right, each key on a side wall
  for (let i = 1; i < m.length; i++) { expect(m[i].left).toBeGreaterThan(m[i - 1].left + 30); expect(Math.abs(m[i].mid - m[0].mid)).toBeLessThan(3); }
  for (const k of m) expect(k.wall).not.toBe('none');
  // the last key is the one to press: the section's yellow, on a dark card
  expect(m.at(-1).bg).toBe('rgb(255, 212, 31)');
  expect(new Set(m.slice(0, -1).map((k) => k.bg)).has('rgb(255, 212, 31)')).toBe(false);
  expect(await cards.evaluateAll((ls) => ls.map((l) => getComputedStyle(l).backgroundColor))).toEqual(Array(3).fill('rgb(6, 44, 46)'));
  // the keys are a picture of where to click, not buttons: under the pointer they stay as they are
  for (const key of [keys.nth(1), keys.last()]) {
    const still = () => key.evaluate((k) => { const s = getComputedStyle(k); return [s.transform, s.boxShadow, s.cursor]; });
    const rest = await still();
    await key.hover();
    await page.waitForTimeout(300);
    expect(await still()).toEqual(rest);
    expect(rest[2]).toBe('auto');
  }
});

for (const path of [PAGE, 'docs/back-up-arc/index.html']) {
  test(`${path}: every path of keys fits one row of its card on a desktop window`, async ({ page }) => {
    // (narrower than about 1160px the text column cannot hold the longest path in one row at a size to read)
    for (const width of [1920, 1440, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const rows = await page.locator('.paths .path').evaluateAll((ps) => ps.map((p) => {
        const card = p.closest('li').getBoundingClientRect(), keys = [...p.querySelectorAll('kbd')].map((k) => k.getBoundingClientRect());
        return { mids: keys.map((k) => Math.round(k.top + k.height / 2)), inside: keys.every((k) => k.left >= card.left && k.right <= card.right - 16), size: parseFloat(getComputedStyle(p.querySelector('kbd')).fontSize), h: Math.round(p.getBoundingClientRect().height) };
      }));
      expect(rows.length).toBeGreaterThanOrEqual(2);
      for (const r of rows) {
        expect(new Set(r.mids).size, `${width}: ${r.mids}`).toBe(1);
        expect(r.inside).toBe(true);
        // still easy to read
        expect(r.size).toBeGreaterThanOrEqual(12.5);
        expect(r.size).toBeLessThanOrEqual(16);
      }
      // the cards' paths are set in one size: the longest decides
      expect(new Set(rows.map((r) => r.size)).size).toBe(1);
    }
  });
}

test('on a phone the export keys wrap inside their card', async ({ open }) => {
  const page = await open(PAGE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.locator('.paths').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const boxes = await page.locator('.paths > li, .paths kbd').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
  for (const [left, right] of boxes) { expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(390); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// The bar: where it is, its class, and its colours.
const bar = (page) => page.evaluate(() => {
  const nav = document.querySelector('.nav'), r = nav.getBoundingClientRect(), s = getComputedStyle(nav);
  return { top: r.top, left: r.left, right: innerWidth - r.right, cls: nav.className, bg: s.backgroundColor, ink: s.color, position: s.position };
});

test('as a band, the bar stays at the top of the window and takes the colours of the section under it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // without motion the bar is a band at any width (header.spec.mjs has the floating one)
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(PAGE);
  expect(await bar(page)).toMatchObject({ top: 0, left: 0, right: 0, position: 'fixed', cls: 'nav s6' });
  // every section in turn, its top edge just above the bar's middle
  const sections = await page.evaluate(() => [...document.querySelectorAll('main > .space, body > footer')].map((s) => {
    const c = getComputedStyle(s);
    return { y: Math.round(s.getBoundingClientRect().top + scrollY), cls: s.className.match(/\bs\d\b/)[0], bg: c.getPropertyValue('--bg').trim(), ink: c.getPropertyValue('--ink').trim() };
  }));
  expect(sections.map((s) => s.cls)).toEqual(['s6', 's3', 's2', 's4', 's0', 's7', 's7']);
  const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  for (const s of sections.slice(0, -1)) {
    await page.evaluate((y) => scrollTo(0, y), s.y);
    await expect.poll(async () => (await bar(page)).cls).toBe('nav ' + s.cls);
    // (the colours ease over: wait them out)
    await expect.poll(async () => { const b = await bar(page); return [b.top, b.bg, b.ink]; }).toEqual([0, rgb(s.bg), rgb(s.ink)]);
  }
  // one pixel short of a section, the bar still has the colours of the one before
  await page.evaluate((y) => scrollTo(0, y - 60), sections[2].y);
  await expect.poll(async () => (await bar(page)).cls).toBe('nav s3');
});

test('pulled down past the top (a phone\'s rubber band), the bar keeps the first section\'s colours', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(PAGE);
  // nothing is under the bar's middle: stand in for the overscroll by pushing the page down
  await page.evaluate(() => { document.body.style.paddingTop = '300px'; dispatchEvent(new Event('scroll')); });
  expect((await bar(page)).cls).toBe('nav s6');
  expect(errors).toEqual([]);
});

test('a link to a place on the page stops below the bar, not under it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
  expect(pad).toBeGreaterThanOrEqual(await page.evaluate(() => document.querySelector('.nav').getBoundingClientRect().height));
});

test('moving over: a tile for each thing that comes along, then the download and where to compare', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const tiles = page.locator('.moves > li');
  await expect(tiles).toHaveText(['Spaces and their colors', 'Pinned tabs', 'Folders', 'Favorites', 'Open tabs', 'Logins', 'Saved passwords', 'History', 'Boosts']);
  await page.locator('.moves').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect.poll(() => tiles.evaluateAll((ls) => [...new Set(ls.map((l) => getComputedStyle(l).opacity))])).toEqual(['1']);
  const m = await tiles.evaluateAll((ls) => ls.map((l) => { const s = getComputedStyle(l), t = new DOMMatrix(s.transform); return { wall: s.boxShadow, bg: s.backgroundColor, turn: Math.sign(Math.round(Math.atan2(t.b, t.a) * 1800 / Math.PI)) }; }));
  for (const t of m) expect(t.wall).not.toBe('none');
  // loose: not all turned the same way, and in two tones
  expect(new Set(m.map((t) => t.turn)).size).toBeGreaterThan(1);
  expect(new Set(m.map((t) => t.bg)).size).toBe(2);
  await expect(page.locator('.tags')).toHaveCount(0);
  // in order down the section: the tiles, the download, the links
  const tops = await page.evaluate(() => ['.moves', '.s0 .cta', '.s0 .links'].map((s) => document.querySelector(s).getBoundingClientRect().top));
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  const links = page.locator('.s0 .links a');
  expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../arc-alternatives/']);
  // a link is a card on a side wall, the full row wide, with a loose arrow key at its right end
  const turn = (t) => { const [a, b] = t === 'none' ? [1, 0] : t.slice(7).split(',').map(Number); return Math.round(Math.atan2(b, a) * 180 / Math.PI); };
  const card = () => links.first().evaluate((a) => {
    const s = getComputedStyle(a), k = getComputedStyle(a, '::after'), r = a.getBoundingClientRect(), row = a.closest('.tx').getBoundingClientRect();
    return { y: new DOMMatrix(s.transform).f, wall: s.boxShadow, face: s.backgroundColor, wide: r.width / row.width, h: r.height, key: k.transform, keyFace: k.backgroundColor, keyWall: k.boxShadow, ink: s.color };
  });
  const rest = await card();
  expect(rest.y).toBe(0);
  expect(rest.wall).toMatch(/0px 8px 0px 0px/);
  expect(rest.face).not.toBe('rgba(0, 0, 0, 0)');
  expect(rest.wide).toBeGreaterThan(0.98);
  expect(rest.h).toBeGreaterThan(80);
  expect(rest.keyFace).toBe(rest.ink);
  expect(rest.keyWall).not.toBe('none');
  expect(turn(rest.key)).not.toBe(0);
  // the question before it is a tag stuck over the card's top corner, turned a little
  const ask = await page.locator('.s0 .ask').evaluate((p) => { const r = p.getBoundingClientRect(), s = getComputedStyle(p); return { top: r.top, bottom: r.bottom, w: r.width, t: s.transform, face: s.backgroundColor, text: p.textContent }; });
  const top = await links.first().evaluate((a) => a.getBoundingClientRect().top);
  expect(ask.text).toBe('Comparing options?');
  expect(ask.top).toBeLessThan(top);
  expect(ask.bottom).toBeGreaterThan(top + 4);
  expect(ask.w).toBeLessThan(320);
  expect(turn(ask.t)).not.toBe(0);
  expect(ask.face).toBe(rest.ink);
  // under the pointer the card rises on a taller wall, its key snaps straight, and the tag rides up with it
  const tagY = () => page.locator('.s0 .ask').evaluate((p) => Math.round(new DOMMatrix(getComputedStyle(p).transform).f));
  expect(await tagY()).toBe(0);
  await links.first().hover();
  await expect.poll(async () => { const c = await card(); return [c.y < -2, turn(c.key), /0px 1[0-9]px 0px 0px/.test(c.wall)]; }).toEqual([true, 0, true]);
  await expect.poll(tagY).toBeLessThan(-2);
  // the tag is part of the card to the pointer: over it, the card is still the thing under the pointer
  const over = await page.locator('.s0 .ask').evaluate((p) => { const r = p.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.bottom - 5).closest('a')?.getAttribute('href'); });
  expect(over).toBe('../arc-alternatives/');
  // at the card's very edge it does not slip out from under the pointer and back
  const box = await links.first().boundingBox();
  await page.mouse.move(box.x + 200, box.y + box.height - 1);
  await page.waitForTimeout(500);
  const edge = [];
  for (let i = 0; i < 6; i++) { edge.push((await card()).y < -2); await page.waitForTimeout(60); }
  expect(edge).toEqual(Array(6).fill(true));
  // pressed, it goes down onto its wall, tag and all
  await page.mouse.move(box.x + 200, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await card()).y).toBeGreaterThan(4);
  await expect.poll(tagY).toBeGreaterThan(4);
  // let go off the card: nothing is followed
  await page.mouse.move(box.x + 200, box.y - 200);
  await page.mouse.up();
  expect(page.url()).toContain('arc-shutdown');
});

for (const [path, lang, heads] of [
  ['docs/arc-alternatives/index.html', 'English', [['Browser', 'Engine', 'Desktop', 'Mobile', 'Open source', 'Arc import', 'Price'], ['Browser', 'Spaces', 'Pinned tabs', 'Folders', 'Split view']]],
]) {
  test(`the comparison holds both tables, the basics and then spaces and pinned tabs, and when to pick another browser (${lang})`, async ({ page }) => {
    await page.goto(path);
    const tables = page.locator('table');
    expect(await tables.evaluateAll((ts) => ts.map((t) => [...t.querySelectorAll('th')].map((th) => th.textContent)))).toEqual(heads);
    for (const t of await tables.all()) await expect(t.locator('td.us')).toHaveText('Meridian');
    // each system is named beside its own answer: the names in one column, the answers in the next, a system a line
    await page.setViewportSize({ width: 1440, height: 900 });
    const systems = await tables.first().locator('tr').evaluateAll((rs) => rs.slice(1).map((r) => [2, 3].map((c) => { const dl = r.cells[c].querySelector('dl.sys'), ts = [...dl.querySelectorAll('dt')], ds = [...dl.querySelectorAll('dd')], box = (e) => e.getBoundingClientRect(); return { names: ts.map((t) => t.textContent), column: new Set(ts.map((t) => Math.round(box(t).left))).size === 1 && new Set(ds.map((d) => Math.round(box(d).left))).size === 1, beside: ts.every((t, n) => box(t).right < box(ds[n]).left && box(t).bottom > box(ds[n]).top && box(t).top < box(ds[n]).bottom), lines: ds.every((d, n) => d.textContent.trim() && (!n || box(d).top >= box(ds[n - 1]).bottom)), small: parseFloat(getComputedStyle(ts[0]).fontSize) < parseFloat(getComputedStyle(ds[0]).fontSize) }; })));
    for (const [desk, pocket] of systems) {
      expect(desk).toEqual({ names: ['Mac', 'Windows', 'Linux'], column: true, beside: true, lines: true, small: true });
      expect(pocket).toEqual({ names: ['iOS', 'Android'], column: true, beside: true, lines: true, small: true });
    }
    // on a desktop the whole table is in view: nothing to scroll sideways for
    expect(await tables.first().evaluate((t) => t.parentElement.scrollWidth <= t.parentElement.clientWidth)).toBe(true);
    // and a browser's name stays clear of the next cell's words
    expect(await tables.first().locator('tr').evaluateAll((rs) => rs.slice(1).map((r) => { const a = document.createRange(), b = document.createRange(); a.selectNodeContents(r.cells[0]); b.selectNodeContents(r.cells[1]); return b.getBoundingClientRect().left - a.getBoundingClientRect().right > 8; }))).toEqual(Array(6).fill(true));
    // what an import brings is a tag a thing, in one order down the column, with a small note under them
    const order = ['Spaces', 'Profiles', 'Pinned tabs', 'Folders', 'GitHub Live Folders', 'Favorites', 'Tabs', 'Open tabs', 'Archived tabs', 'Split views', 'Bookmarks', 'History', 'Logins', 'Sign-ins', 'Passwords', 'Cards', 'Cookies', 'Extensions', 'Themes', 'Boosts', 'Air Traffic Control rules'];
    const brought = await tables.first().locator('tr').evaluateAll((rs) => rs.slice(1).map((r) => { const c = r.cells[5], ts = [...c.querySelectorAll('.tags i')], note = c.querySelector('small'); return { tags: ts.map((t) => t.textContent), whole: ts.every((t) => t.getClientRects().length === 1 && getComputedStyle(t).backgroundColor !== 'rgba(0, 0, 0, 0)' && t.getBoundingClientRect().right <= c.getBoundingClientRect().right), note: note ? [note.textContent.length > 10, !ts.length || note.getBoundingClientRect().top >= Math.max(...ts.map((t) => t.getBoundingClientRect().bottom)), parseFloat(getComputedStyle(note).fontSize) < 15] : null }; }));
    expect(brought.map((b) => b.tags.length)).toEqual([2, 11, 13, 6, 12, 12]);
    for (const b of brought) { expect(b.whole).toBe(true); expect(b.tags).toEqual(order.filter((o) => b.tags.includes(o))); }
    expect(brought.map((b) => b.note)).toEqual([[true, true, true], [true, true, true], null, [true, true, true], [true, true, true], [true, true, true]]);
    // a licence is a small line under its chip, starting at the chip's left edge
    const lines = (n) => { const r = document.createRange(); r.selectNodeContents(n); return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; };
    expect(await tables.first().locator('.pair').evaluateAll((ps) => ps.map((p) => { const c = p.querySelector('.yes').getBoundingClientRect(), n = p.querySelector('small').getBoundingClientRect(); return [p.querySelector('small').textContent, Math.abs(c.left - n.left) < 1.5, n.top >= c.bottom, n.width < c.width]; }))).toEqual(['MPL-2.0', 'GPL-3.0', 'MPL-2.0', 'Apache-2.0', 'MIT'].map((l) => [l, true, true, true]));
    // a note under a price is small and two lines at most
    expect(await tables.first().locator('td > .yes + small').evaluateAll((ns, src) => { const lines = new Function(`return ${src}`)(); return ns.map((n) => [n.getBoundingClientRect().top >= n.previousElementSibling.getBoundingClientRect().bottom, parseFloat(getComputedStyle(n).fontSize) < 15, lines(n) <= 2]); }, lines.toString())).toEqual([[true, true, true], [true, true, true]]);
    // a line under a browser's name is one line, from its icon's edge
    expect(await tables.first().locator('td:first-child small').evaluateAll((ns) => ns.map((n) => { const i = n.parentElement.querySelector('img').getBoundingClientRect(), q = document.createRange(); q.selectNodeContents(n); return [Math.abs(q.getBoundingClientRect().left - i.left) < 2, q.getBoundingClientRect().top >= i.bottom, new Set([...q.getClientRects()].map((x) => Math.round(x.top))).size]; }))).toEqual([[true, true, 1], [true, true, 1]]);
    // on a phone the wide table scrolls sideways and keeps its rows short
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await tables.first().evaluate((t) => [t.parentElement.scrollWidth > t.parentElement.clientWidth, Math.max(...[...t.rows].map((r) => r.getBoundingClientRect().height)) < 260, document.documentElement.scrollWidth <= 390])).toEqual([true, true, true]);
    // the advice from the spaces guide came along: one list for other browsers, one for Meridian
    await expect(page.locator('.tx > ul:not(.sources) > li > b').filter({ hasText: 'Linux' })).toHaveCount(1);
    await expect(page.locator('a[href*="arc-alternatives-spaces"]')).toHaveCount(0);
  });
}

for (const [path, lang] of [[PAGE, 'English']]) {
  test(`each system Meridian runs on has its icon to the left of its name (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const os = page.locator('.s0 .tx p .os');
    await expect(os).toHaveText(['macOS', 'Windows']);
    const m = await os.evaluateAll((els) => els.map((el) => {
      const icon = el.querySelector('svg').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el.lastChild);
      const word = range.getBoundingClientRect();
      return { w: icon.width, h: icon.height, gap: word.left - icon.right, mid: (icon.top + icon.bottom) / 2, top: word.top, bottom: word.bottom, size: parseFloat(getComputedStyle(el).fontSize), fill: getComputedStyle(el.querySelector('svg')).fill, ink: getComputedStyle(el).color, hidden: el.querySelector('svg').getAttribute('aria-hidden') };
    }));
    for (const o of m) {
      // about a letter tall, just left of the word and on its line, in the text's colour
      expect(o.h).toBeGreaterThan(o.size * 0.7);
      expect(o.h).toBeLessThan(o.size * 1.1);
      expect(o.w).toBeGreaterThan(o.size * 0.6);
      expect(o.gap).toBeGreaterThan(2);
      expect(o.gap).toBeLessThan(o.size * 0.5);
      expect(o.mid).toBeGreaterThan(o.top);
      expect(o.mid).toBeLessThan(o.bottom);
      expect(o.fill).toBe(o.ink);
      expect(o.hidden).toBe('true');
    }
    expect(m[0].w).not.toBe(m[1].w);
    // Windows is still the link to its guide, icon and all
    expect(await os.nth(1).evaluate((el) => el.closest('a')?.getAttribute('href'))).toBe('../windows/');
  });
}

for (const [path, lang] of [[PAGE, 'English']]) {
  test(`a link that follows a sentence stands on a line of its own (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const links = page.locator('.tx a.next');
    expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../export-arc-easels/', '../save-arc-boosts/', '../import-from-arc/']);
    const m = await links.evaluateAll((as) => as.map((a) => {
      const before = document.createRange();
      before.selectNodeContents(a.previousSibling);
      const text = [...before.getClientRects()], link = a.getBoundingClientRect(), box = a.parentElement.getBoundingClientRect();
      return { below: link.top - Math.max(...text.map((r) => r.top)), left: link.left - box.left, wide: link.width / box.width, after: a.nextSibling?.textContent.trim() || '', lines: a.getClientRects().length };
    }));
    for (const l of m) {
      // a full line under the top of the last line of text (the cards are turned, so not to the pixel)
      expect(l.below).toBeGreaterThan(20);
      expect(l.left).toBeLessThan(1);
      // as wide as its words, not the whole row, so only the words can be clicked
      expect(l.wide).toBeLessThan(0.9);
      expect(l.after).toBe('');
      expect(l.lines).toBe(1);
    }
  });
}

test('the closing section: the sources as a card under the note on how they were checked, and guides as tiles that press', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  const card = page.locator('.fin');
  await expect(card.locator('.updated')).toHaveText('Facts checked on November 20, 2026, against arc.net, Arc\'s help center and 9to5Mac.');
  await expect(card.locator('.sources > li')).toHaveCount(4);
  expect(await card.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe('0px');
  const tiles = page.locator('.tile');
  await expect(tiles).toHaveCount(7);
  await tiles.first().scrollIntoViewIfNeeded();
  await expect.poll(() => tiles.evaluateAll((ts) => [...new Set(ts.map((t) => getComputedStyle(t.parentElement).opacity))])).toEqual(['1']);
  // each tile has an icon of its own: a badge on a side wall in the tile's ink, turned loose, that
  // sticks out over the tile's top edge, above the name and clear of the arrow
  const icons = await tiles.evaluateAll((ts) => ts.map((t) => {
    const svg = t.querySelector('svg'), i = svg.getBoundingClientRect(), box = t.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(t.lastChild);
    const name = range.getBoundingClientRect();
    const s = getComputedStyle(svg);
    const m = new DOMMatrix(s.transform), tile = getComputedStyle(t);
    const soft = getComputedStyle(svg.querySelector('path.f')), shape = getComputedStyle(svg.querySelector('path:last-child'));
    return { d: svg.querySelector('path:last-child').getAttribute('d'), soft: [soft.stroke, soft.fill], solid: [shape.stroke, shape.fill], shift: svg.querySelector('path.f').getAttribute('transform'), same: svg.querySelector('path.f').getAttribute('d') === svg.querySelector('path:last-child').getAttribute('d'), size: [s.width, s.height], left: i.left - box.left, out: box.top - i.top, toName: name.top - i.bottom, toArrow: box.right - 16 - 40 - i.right, stroke: s.stroke, fill: s.fill, face: s.backgroundColor, wall: s.boxShadow, turn: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI), ink: tile.color, bg: tile.backgroundColor, hidden: svg.getAttribute('aria-hidden') };
  }));
  expect(new Set(icons.map((i) => i.d)).size).toBe(icons.length);
  for (const i of icons) {
    expect(i.size).toEqual(['60px', '60px']);
    expect(i.left).toBeLessThan(40);
    expect(i.out).toBeGreaterThan(6);
    expect(i.toName).toBeGreaterThanOrEqual(10);
    expect(i.toArrow).toBeGreaterThan(40);
    expect([i.face, i.stroke, i.hidden]).toEqual([i.ink, i.bg, 'true']);
    // a solid shape in the tile's colour, its edges rounded by a line of the same colour
    expect(i.solid).toEqual([i.bg, i.bg]);
    expect(i.wall).not.toBe('none');
    // on its own shadow: the same shape in a duller tone, set off down and to the right
    expect(i.same).toBe(true);
    expect(i.shift).toBe('translate(1.4 1.4)');
    expect(i.soft[0]).toBe(i.soft[1]);
    expect([i.bg, i.ink]).not.toContain(i.soft[1]);
    expect(i.turn).not.toBe(0);
  }
  expect(new Set(icons.map((i) => i.turn)).size).toBeGreaterThan(1);
  const look = () => tiles.first().evaluate((t) => ({ y: new DOMMatrix(getComputedStyle(t).transform).f, wall: getComputedStyle(t).boxShadow }));
  const rest = await look();
  expect(rest.y).toBe(0);
  expect(rest.wall).toMatch(/0px 8px 0px 0px/);
  await tiles.first().hover();
  // pressed: the face goes down onto its wall
  await expect.poll(async () => (await look()).y).toBeGreaterThan(4);
  // and its badge stands up straight, a little bigger. Its icon stays as drawn: nothing in it moves
  const badge = () => tiles.first().locator('svg').evaluate((svg) => { const m = new DOMMatrix(getComputedStyle(svg).transform); return { turn: Math.round(Math.atan2(m.b, m.a) * 1800 / Math.PI), scale: Math.round(Math.hypot(m.a, m.b) * 100), draws: [...svg.querySelectorAll('path')].map((p) => getComputedStyle(p).animationName + ' ' + getComputedStyle(p).strokeDasharray).join() }; });
  await expect.poll(badge).toEqual({ turn: 0, scale: 110, draws: 'none none,none none' });
  // the footer carries the brand
  await expect(page.locator('body > footer .brand')).toHaveText('Meridian');
});

test('on a phone a tile\'s icon stays above its name', async ({ open }) => {
  const page = await open(PAGE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const tiles = page.locator('.tile');
  await tiles.last().scrollIntoViewIfNeeded();
  const gaps = await tiles.evaluateAll((ts) => ts.map((t) => {
    const range = document.createRange();
    range.selectNodeContents(t.lastChild);
    return range.getBoundingClientRect().top - t.querySelector('svg').getBoundingClientRect().bottom;
  }));
  expect(gaps).toHaveLength(7);
  for (const g of gaps) expect(g).toBeGreaterThanOrEqual(10);
});

test('the note on when a guide was updated names the day, not a version of the app', async ({ page }) => {
  for (const [path, note] of [['docs/windows/index.html', 'Updated November 20, 2026.'], ['docs/import-from-arc/index.html', 'Updated November 20, 2026.']]) {
    await page.goto(path);
    await expect(page.locator('.updated')).toHaveText(note);
  }
});

test('a guide with no sources still shows how it was checked, and one with neither shows no card', async ({ page }) => {
  await page.goto('docs/developers/index.html');
  await expect(page.locator('.fin .updated')).toBeVisible();
  await expect(page.locator('.fin .src')).toBeHidden();
  await page.evaluate(() => { document.querySelector('.fin .updated').textContent = ''; });
  await expect(page.locator('.fin')).toBeHidden();
});

// The backup guide (docs/back-up-arc/): a checklist to tick off, then a section per step.
const BACKUP = 'docs/back-up-arc/index.html';
const spin = (t) => { const [a, b] = t === 'none' ? [1, 0] : t.slice(7).split(',').map(Number); return Math.round(Math.atan2(b, a) * 180 / Math.PI); };

test('the short checklist is one card of steps, each with a number key that goes down into a tick', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BACKUP);
  const steps = page.locator('.steps').first().locator('> li');
  await expect(steps).toHaveCount(6);
  await expect(steps.first()).toHaveText('Export your spaces and tabs from Arc\'s settings.');
  await page.locator('.steps').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const card = await page.locator('.steps').first().evaluate((el) => { const s = getComputedStyle(el), sec = getComputedStyle(el.closest('.space')); return { face: s.backgroundColor, wall: s.boxShadow, ink: sec.color }; });
  expect(card.face).toBe(card.ink);
  expect(card.wall).not.toBe('none');
  const key = (i) => steps.nth(i).locator('label').evaluate((l) => { const k = getComputedStyle(l, '::before'), t = getComputedStyle(l.querySelector('span')); return { shows: k.content, turn: k.transform, y: new DOMMatrix(k.transform).f, face: k.backgroundColor, wall: k.boxShadow, struck: t.textDecorationLine, dim: parseFloat(t.opacity), on: l.querySelector('input').checked, tick: (() => { const a = getComputedStyle(l, '::after'), m = new DOMMatrix(a.transform); return { size: Math.round(Math.hypot(m.a, m.b) * 100), drawn: /^url\("data:image\/svg\+xml/.test(a.maskImage || a.webkitMaskImage), ink: a.backgroundColor }; })(), ink: getComputedStyle(l.closest('.steps')).backgroundColor, old: getComputedStyle(l.parentElement, '::before').content }; });
  const rest = [await key(0), await key(1)];
  // loose number keys on walls, turned against each other; the plain list's own numbers are gone
  expect(rest.map((k) => k.shows)).toEqual(['counter(n)', 'counter(n)']);
  expect(rest.map((k) => k.old)).toEqual(['none', 'none']);
  expect(Math.sign(spin(rest[0].turn))).toBe(-Math.sign(spin(rest[1].turn)));
  expect(rest[0].wall).toMatch(/0px 6px 0px 0px/);
  expect([rest[0].struck, rest[0].dim, rest[0].on]).toEqual(['none', 1, false]);
  // the tick is a drawing of its own, not a letter, in the card's colour: there, but shrunk to nothing until its step is ticked
  expect(rest[0].tick).toEqual({ size: 0, drawn: true, ink: rest[0].ink });
  // the rows are set apart by a gap, with no rule between them: the rounded ground a row gets under the
  // pointer would run into a straight line
  const rows = await steps.evaluateAll((ls) => ls.map((l) => { const r = l.querySelector('label').getBoundingClientRect(), s = getComputedStyle(l); return { top: r.top, bottom: r.bottom, rule: s.borderTopWidth, round: parseFloat(getComputedStyle(l.querySelector('label')).borderRadius) }; }));
  for (let i = 1; i < rows.length; i++) { expect(rows[i].rule).toBe('0px'); expect(rows[i].top - rows[i - 1].bottom).toBeGreaterThanOrEqual(4); }
  expect(rows[0].round).toBeGreaterThan(10);
  // ticked with the pointer anywhere on the row: the key goes down, lights up and shows a tick; the step is struck out
  await steps.nth(0).locator('span').click();
  await expect.poll(async () => { const k = await key(0); return [k.on, k.shows, spin(k.turn), k.y > rest[0].y, k.face !== rest[0].face, k.struck, k.dim < 0.7, k.tick.size]; }).toEqual([true, '""', 0, true, true, 'line-through', true, 100]);
  expect((await key(1)).on).toBe(false);
  // and from the keyboard: each step is a real checkbox
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  // (a key turned the other way sits straight too once ticked)
  await expect.poll(async () => { const k = await key(1); return [k.on, spin(k.turn), k.tick.size]; }).toEqual([true, 0, 100]);
  expect(await steps.nth(1).locator('label').evaluate((l) => getComputedStyle(l, '::before').outlineStyle)).not.toBe('none');
  // unticked again
  await steps.nth(0).locator('span').click();
  await expect.poll(async () => { const k = await key(0); return [k.on, k.shows, k.struck, k.tick.size]; }).toEqual([false, 'counter(n)', 'none', 0]);
});

test('the backup steps: things to keep in mind as slips with a tag, onward links as cards, what the import copies as tiles, the deadlines on a rail', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BACKUP);
  const sections = page.locator('main > .space');
  const by = (n) => sections.filter({ has: page.locator('h2', { hasText: new RegExp('^' + n + '\\.') }) });
  // 1: the keys, then a note with its tag stuck over the slip's top edge
  await expect(by(1).locator('.paths > li')).toHaveCount(2);
  const note = await by(1).locator('.slip').evaluate((p) => { const r = p.getBoundingClientRect(), t = p.querySelector('b').getBoundingClientRect(), s = getComputedStyle(p), sec = getComputedStyle(p.closest('.space')); return { tag: p.querySelector('b').textContent, text: p.lastChild.textContent, over: [t.top < r.top, t.bottom > r.top], face: s.backgroundColor, ground: sec.backgroundColor, wall: s.boxShadow, tagFace: getComputedStyle(p.querySelector('b')).backgroundColor, words: s.color, ink: sec.color }; });
  expect(note.tag).toBe('No logins inside');
  expect(note.text).toBe('Keep the file somewhere outside Arc, such as a cloud drive or a backup disk. It doesn\'t include your logins.');
  expect(note.over).toEqual([true, true]);
  expect(note.face).not.toBe(note.ground);
  expect(note.wall).not.toBe('none');
  expect(note.tagFace).toBe(note.ink);
  expect(note.words).toBe(note.ink);
  // 2, 3, 6: a paragraph and a card to the guide that goes deeper
  const cards = async (n) => by(n).locator('.links a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]));
  expect(await cards(2)).toEqual([['How to export your Easels', '../export-arc-easels/']]);
  expect(await cards(3)).toEqual([['Step by step: how to save your Arc Boosts', '../save-arc-boosts/']]);
  expect(await cards(6)).toEqual([['The full timeline: what happens on December 22', '../arc-shutdown/']]);
  for (const n of [2, 3, 6]) expect(await by(n).locator('.tx > p a').count()).toBe(0);
  // short paragraphs, a thought each
  const words = async (n) => by(n).locator('.tx > p:not(.slip)').allTextContents();
  expect(await words(2)).toEqual(['Easels live in your Arc account, so they stop opening when Arc shuts down.', 'Arc\'s Easel export saves all of them as one ZIP. Do it before December 22.']);
  expect(await words(3)).toEqual(['Arc can\'t export Boosts. If you wrote your own, open each one and copy its code into a file.', 'Some browsers can read Boosts straight from Arc on your computer, and Meridian\'s import is one of them. Check what your next browser does before you count on it.']);
  expect(await words(4)).toEqual(['Your logins aren\'t in the export file. Your next browser has to read them from Arc on your computer, so move them while Arc is still installed.', 'Check what that browser imports before you rely on it.', 'Meridian\'s import copies:']);
  // 6: what to go through is a list to tick off, as at the top
  expect(await words(6)).toEqual(['Open your new browser next to Arc and go through:', 'Do this well before December 22, so there\'s time to fix anything that\'s missing.']);
  await expect(by(6).locator('.steps > li')).toHaveText(['Your spaces', 'Your most-used logins', 'Any folder you\'d hate to lose']);
  // 4: what the import copies, a tile each, a promise, and two ways on
  await expect(by(4).locator('.moves > li')).toHaveText(['Logins', 'Saved passwords', 'Cards', 'History', 'Boosts', 'Your sidebar']);
  await expect(by(4).locator('.slip b')).toHaveText('Stays on your computer');
  expect(await cards(4)).toEqual([['What Meridian\'s import brings over', '../import-from-arc/'], ['What each Arc alternative says it brings over', '../arc-alternatives/']]);
  // 5: the two dates and what follows, on a rail; the day Arc stops is the stop the rest lead to
  const stops = by(5).locator('.timeline > li');
  expect(await stops.evaluateAll((ls) => ls.map((l) => [l.querySelector('b').innerText.replace(/\s+/g, ' ').toLowerCase(), l.className]))).toEqual([['december 15 2026', ''], ['december 22 2026', 'end'], ['within 30 days after deactivation', '']]);
  await expect(by(5)).toHaveClass(/\bwide\b/);
});

test('on a phone the backup guide\'s checklist, notes and cards stay inside the page', async ({ open }) => {
  const page = await open(BACKUP, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const out = await page.evaluate(() => [...document.querySelectorAll('.steps, .steps label, .slip, .slip b, .links a')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length);
  expect(out).toBe(0);
});

// The Boosts guide (docs/save-arc-boosts/).
test('the Boosts guide: Arc\'s answer as a quote card, shortcuts as keys, the copying as steps to tick, the ways on as cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/save-arc-boosts/index.html');
  const sections = page.locator('main > .space');
  const by = (re) => sections.filter({ has: page.locator('h2', { hasText: re }) });
  // what Arc says: the question as a tag, the answer in the poster face on a dark card on a wall
  const quote = await by(/^What Arc says/).locator('.quote').evaluate((q) => {
    const s = getComputedStyle(q), sec = getComputedStyle(q.closest('.space')), a = getComputedStyle(q.querySelector('p')), t = q.querySelector('b').getBoundingClientRect(), r = q.getBoundingClientRect();
    return { ask: q.querySelector('b').textContent, answer: q.querySelector('p').textContent, by: q.querySelector('cite').textContent, face: s.backgroundColor, ink: sec.color, wall: s.boxShadow, size: parseFloat(a.fontSize), caps: a.textTransform, over: [t.top < r.top, t.bottom > r.top], tag: q.tagName };
  });
  expect(quote).toMatchObject({ tag: 'BLOCKQUOTE', ask: 'Can I save my Boosts?', answer: 'No. Boosts can\'t be exported from Arc', by: 'Arc Help Center', caps: 'uppercase', over: [true, true] });
  expect(quote.face).toBe(quote.ink);
  expect(quote.wall).not.toBe('none');
  expect(quote.size).toBeGreaterThan(34);
  await expect(by(/^What Arc says/).locator('.tx > p')).toHaveText(['Arc adds that you won\'t be able to get to them after it is sunset on December 22, 2026.', 'So the only way to keep a Boost is to copy it out yourself while Arc still works.']);
  // 1 and 3: the shortcut as keys, the last one lit
  for (const [re, keys] of [[/^1\./, ['⌘T', 'View Boosts']], [/^3\./, ['⌘T', 'Share Boost']]]) {
    await expect(by(re).locator('.path > kbd')).toHaveText(keys);
    expect(await by(re).locator('.path > kbd').evaluateAll((ks) => new Set(ks.map((k) => Math.round(k.getBoundingClientRect().top))).size)).toBe(1);
  }
  await expect(by(/^1\./).locator('.slip b')).toHaveText(['Quick to remake', 'Worth saving']);
  // 2: three steps to tick off, and what to do about Zap
  const steps = by(/^2\./).locator('.steps > li');
  // each step: what to do in bold, then how, on a line of its own
  expect(await steps.evaluateAll((ls) => ls.map((l) => l.querySelector('span').innerText.split('\n')))).toEqual([
    ['Open the Boost.', 'Go to its site, then open it in Arc\'s Boosts editor.'],
    ['Copy its code.', 'Paste the CSS and the JavaScript into plain text files named after the site: github.com.css and github.com.js.'],
    ['Store the files outside Arc.', 'A cloud drive, a notes app or a backup disk will do.'],
  ]);
  // file names read as file names on the dark card
  const name = await steps.nth(1).locator('code').first().evaluate((c) => { const s = getComputedStyle(c); return [s.fontFamily.includes('DM Mono'), s.backgroundColor !== 'rgba(0, 0, 0, 0)', s.whiteSpace]; });
  expect(name).toEqual([true, true, 'nowrap']);
  await steps.nth(1).locator('span').first().click();
  expect(await steps.evaluateAll((ls) => ls.map((l) => l.querySelector('input').checked))).toEqual([false, true, false]);
  await expect(by(/^2\./).locator('.slip b')).toHaveText('Made with Zap?');
  // 3: a thought a paragraph, and what the backup really is
  await expect(by(/^3\./).locator('.tx > p:not(.slip)')).toHaveText(['Arc can share a Boost as a link, but Arc serves those links.', 'Use one to send a Boost to a friend today. Don\'t count on it as a backup for next year.']);
  expect(await by(/^3\./).locator('.slip').evaluate((p) => [p.querySelector('b').textContent, p.lastChild.textContent])).toEqual(['The real backup', 'The text files holding your Boosts\' code.']);
  // 4: a card per way, a sentence a line
  const lines = (loc) => loc.evaluateAll((els) => els.map((el) => el.innerText.split('\n')));
  expect(await lines(by(/^4\./).locator('.paths > li > span'))).toEqual([
    ['CSS goes into a style extension, such as Stylus.', 'JavaScript goes into a userscript manager, such as Violentmonkey.'],
    ['Meridian has Boosts too.', 'Its import reads your Arc Boosts from Arc\'s files on your computer, while Arc is still installed.'],
  ]);
  expect((await by(/^4\./).locator('.slip').innerText()).split('\n').slice(1)).toEqual(['Keep those text files, whatever browser you pick.', 'They\'re a spare copy you can always go back to.']);
  // (said without doubting anyone's import, ours included)
  expect(await page.locator('main').innerText()).not.toMatch(/don't bet|anyone's import/i);
  // 4: a card per way, a warning, and two cards on
  await expect(by(/^4\./).locator('.paths > li > b')).toHaveText(['Any Chromium browser', 'Meridian']);
  await expect(by(/^4\./).locator('.slip b')).toHaveText('Keep your own copy');
  expect(await by(/^4\./).locator('.links a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]))).toEqual([['What Meridian\'s import brings over', '../import-from-arc/'], ['The full Arc backup checklist', '../back-up-arc/']]);
  // no plain ruled lists are left, and nothing sends the reader off to a step by its number
  expect(await page.locator('main .tx > ol:not(.steps), main .tx > ul:not([class])').count()).toBe(0);
  expect(await page.locator('main').innerText()).not.toMatch(/\bstep \d/i);
});

test('on a phone the Boosts guide\'s cards stay inside the page', async ({ open }) => {
  for (const path of ['docs/save-arc-boosts/index.html']) {
    const page = await open(path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => [...document.querySelectorAll('.quote, .quote b, .quote p, .steps, .slip, .slip b, .links a, .paths li, .paths kbd')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length)).toBe(0);
  }
});

// The download section a guide gets when its body does not place the button itself.
for (const [path, says, costs] of [
  ['docs/save-arc-boosts/index.html', 'Meridian brings your Arc sidebar over in one click.', 'Free and open source · macOS and Windows'],
]) {
  test(`${path}: the download section says what Meridian does; what it costs is on the button, once`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(page.locator('.band p')).toHaveText(says);
    await expect(page.locator('.band .cta small')).toHaveText(costs);
    // two even lines, no word left alone on the last
    const rows = await page.locator('.band p').evaluate((p) => { const r = document.createRange(); r.selectNodeContents(p); const by = {}; for (const x of r.getClientRects()) by[Math.round(x.top)] = (by[Math.round(x.top)] || 0) + x.width; return Object.values(by); });
    expect(rows.length).toBeLessThanOrEqual(2);
    expect(Math.min(...rows) / Math.max(...rows)).toBeGreaterThan(0.55);
  });
}

// The Easels guide (docs/export-arc-easels/).
test('the Easels guide: the export as a path of keys, what it leaves out as struck-out cards, the ways on as cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/export-arc-easels/index.html');
  const by = (re) => page.locator('main > .space').filter({ has: page.locator('h2', { hasText: re }) });
  // the export: one row of keys, the last one lit, then what you get
  await expect(by(/^Export all/).locator('.path kbd')).toHaveText(['Library', 'Easels', 'Export All Easels', 'Export']);
  expect(await by(/^Export all/).locator('.path kbd').evaluateAll((ks) => new Set(ks.map((k) => Math.round(k.getBoundingClientRect().top))).size)).toBe(1);
  await expect(by(/^Export all/).locator('.slip b')).toHaveText(['What you get', 'Where to keep it']);
  expect(await by(/^Export all/).locator('.slip').evaluateAll((ps) => ps.map((p) => p.innerText.split('\n').slice(1)))).toEqual([['A ZIP file named Arc Easels, stamped with the date and time.', 'Inside, each Easel you made is a web page, with one more page to browse them all.'], ['Outside Arc, such as on a cloud drive.']]);
  expect(await by(/^What the export/).locator('.lost span').evaluateAll((ss) => ss.map((s) => s.innerText.split('\n')))).toEqual([['The ZIP holds only the Easels you made.', 'If someone shared one you care about, ask them to export it. Or save it as an image, as shown below.'], ['The ZIP doesn\'t say who you shared your Easels with.']]);
  // the keys, then the slips: no line of plain words between them
  await expect(by(/^Export all/).locator('.tx > p:not(.slip)')).toHaveCount(0);
  await expect(by(/^Export all/).locator('code')).toHaveText('Arc Easels');
  // what is left out: a card each, the name struck out, with what to do about it
  const lost = by(/^What the export/).locator('.lost > li');
  expect(await lost.evaluateAll((ls) => ls.map((l) => [l.querySelector('b').textContent, l.querySelector('em').textContent]))).toEqual([['Others\' Easels', 'Ask their owner'], ['Your share list', 'Not saved']]);
  expect(await lost.evaluateAll((ls) => ls.every((l) => { const c = l.getBoundingClientRect(), b = l.querySelector('b').getBoundingClientRect(); return b.left >= c.left && b.right <= c.right && getComputedStyle(l.querySelector('b'), '::after').content !== 'none'; }))).toBe(true);
  // a name is one line, so the stroke goes through it and not between two lines
  const oneLine = (pg) => pg.locator('.lost > li b').evaluateAll((bs) => bs.map((b) => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
  expect(await oneLine(page)).toEqual([1, 1]);
  // one Easel as an image
  await expect(by(/^Save one/).locator('.path kbd')).toHaveText(['Share', 'Share Via…']);
  await expect(by(/^Save one/).locator('.tx > p')).toHaveText(['Find the Share icon in the Easel\'s bottom-right corner.', 'Share Via… then saves the Easel as a PNG.']);
  // why now
  await expect(by(/^Why now/).locator('.tx > p:not(.slip)')).toHaveText(['Arc\'s help center says Easels are stored with your Arc account.', 'Arc accounts are deactivated on December 22, 2026. After that, you can\'t get to your Easels.']);
  await expect(by(/^Why now/).locator('.slip')).toHaveText('Not in Dia eitherDia doesn\'t take Easels over from Arc.');
  await expect(by(/^Why now/).locator('.slip b')).toHaveText('Not in Dia either');
  expect(await by(/^Why now/).locator('.links a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]))).toEqual([['The full Arc backup checklist', '../back-up-arc/'], ['Save your Boosts, which Arc can\'t export', '../save-arc-boosts/']]);
  expect(await page.locator('main .tx > ol:not(.steps), main .tx > ul:not([class])').count()).toBe(0);
});

test('the Easels guide fits a phone', async ({ open }) => {
  for (const path of ['docs/export-arc-easels/index.html']) {
    const phone = await open(path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await phone.locator('.lost > li b').evaluateAll((bs) => bs.map((b) => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }))).toEqual([1, 1]);
    // and stays inside its card
    expect(await phone.locator('.lost > li').evaluateAll((ls) => ls.every((l) => l.querySelector('b').getBoundingClientRect().right <= l.getBoundingClientRect().right - 12))).toBe(true);
    expect(await phone.evaluate(() => [...document.querySelectorAll('.lost li, .lost b, .lost em, .slip, .slip b, .links a, .paths li, .paths kbd')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length)).toBe(0);
  }
});

test('the Windows guide\'s hero holds four loose window panes that click into one window under the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ['docs/windows/index.html']) {
    await page.goto(path);
    await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect.getComputedTiming().iterations !== Infinity).forEach((a) => a.finish()));
    const fig = page.locator('.arc .fig.panes');
    await expect(fig).toHaveAttribute('aria-hidden', 'true');
    const look = () => fig.locator('i').evaluateAll((ps) => ps.map((p) => { const s = getComputedStyle(p), m = new DOMMatrix(s.transform), r = p.getBoundingClientRect(); return { face: s.backgroundColor, wall: s.boxShadow, turn: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI), moved: Math.round(Math.hypot(m.e, m.f)), bar: getComputedStyle(p, '::before').content, x: r.left + r.width / 2, y: r.top + r.height / 2, seen: s.opacity }; }));
    const rest = await look();
    expect(rest).toHaveLength(4);
    // a colour each, on a wall, with a sidebar drawn in; loose: turned both ways and pushed apart
    // the Windows mark's four colours, in its order: red and green above, blue and yellow below
    expect(rest.map((p) => p.face)).toEqual(['rgb(242, 80, 34)', 'rgb(127, 186, 0)', 'rgb(0, 164, 239)', 'rgb(255, 185, 0)']);
    for (const p of rest) { expect(p.wall).not.toBe('none'); expect(p.bar).not.toBe('none'); expect(p.turn).not.toBe(0); expect(p.moved).toBeGreaterThan(3); expect(p.seen).toBe('1'); }
    expect(new Set(rest.map((p) => Math.sign(p.turn))).size).toBe(2);
    // two by two
    expect(rest[0].x).toBeLessThan(rest[1].x); expect(rest[2].x).toBeLessThan(rest[3].x); expect(rest[0].y).toBeLessThan(rest[2].y);
    // the arc is a timeline: with no dates to show, this guide puts nothing on it, day ticks included
    await expect(page.locator('.pin')).toHaveCount(0);
    await expect(page.locator('.arc .ticks')).toBeHidden();
    // inside the arc, under its top and clear of the title
    const box = await fig.boundingBox(), title = await page.locator('h1.fit').boundingBox(), arc = await page.locator('.arc').boundingBox();
    expect(box.y).toBeGreaterThan(arc.y + 40);
    expect(box.y + box.height * 1.15).toBeLessThan(title.y);
    expect(Math.abs(box.x + box.width / 2 - (arc.x + arc.width / 2))).toBeLessThan(2);
    expect(box.width).toBeGreaterThan(120);
    // under the pointer they square up into one window
    await fig.hover();
    await expect.poll(async () => (await look()).map((p) => [p.turn, p.moved])).toEqual(Array(4).fill([0, 0]));
  }
  // a guide that names no figure has none
  await page.goto(PAGE);
  await expect(page.locator('.fig')).toHaveCount(0);
});

test('the panes fly in as the arc is drawn, are simply there without motion, and fit a phone', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/windows/index.html');
  await page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline).forEach((a) => { a.pause(); a.currentTime = 0; }));
  const state = () => page.locator('.fig.panes i').evaluateAll((ps) => ps.map((p) => { const s = getComputedStyle(p); return [s.opacity, s.animationName, parseFloat(s.animationDelay)]; }));
  const start = await state();
  expect(start.map((p) => p.slice(0, 2))).toEqual(Array(4).fill(['0', 'pane']));
  // one after another, while the line is being drawn
  for (let i = 1; i < 4; i++) expect(start[i][2]).toBeGreaterThan(start[i - 1][2]);
  expect(start[3][2]).toBeLessThan(1.65);
  const calm = await open('docs/windows/index.html', { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  expect(await calm.locator('.fig.panes i').evaluateAll((ps) => ps.map((p) => getComputedStyle(p).opacity))).toEqual(['1', '1', '1', '1']);
  const phone = await open('docs/windows/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const b = await phone.locator('.fig.panes').boundingBox(), arc = await phone.locator('.arc').boundingBox();
  expect(b.x).toBeGreaterThan(arc.x); expect(b.y).toBeGreaterThan(arc.y); expect(b.y + b.height * 1.2).toBeLessThanOrEqual(arc.y + arc.height);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// The Windows guide's body (docs/windows/).
test('the Windows guide: features as cards with their keys, the import as steps and tiles, the install as a download and the way past SmartScreen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/windows/index.html');
  const by = (re) => page.locator('main > .space').filter({ has: page.locator('h2', { hasText: re }) });
  // what you get: a card a feature, two to a row, in two tones, each on a wall and turned a little
  const feats = by(/^What you get/).locator('.feats > li');
  await expect(feats.locator('b')).toHaveText(['Spaces', 'Pinned tabs', 'Command bar', 'Split view', 'Built on Chromium', 'Updates itself']);
  const m = await feats.evaluateAll((ls) => ls.map((l) => { const s = getComputedStyle(l), r = l.getBoundingClientRect(), t = new DOMMatrix(s.transform); return { top: Math.round(r.top / 20), left: Math.round(r.left), face: s.backgroundColor, wall: s.boxShadow, turn: Math.sign(Math.atan2(t.b, t.a)), keys: [...l.querySelectorAll('.keys > kbd')].map((k) => k.textContent) }; }));
  expect(new Set(m.map((c) => c.left)).size).toBe(2);
  expect(m[0].top).toBe(m[1].top);
  expect(new Set(m.map((c) => c.face)).size).toBe(2);
  expect(new Set(m.map((c) => c.turn)).size).toBe(2);
  for (const c of m) expect(c.wall).not.toBe('none');
  expect(m.map((c) => c.keys)).toEqual([['Alt+1…9', 'Ctrl+Alt+←/→'], ['Ctrl+S'], ['Ctrl+T'], ['Ctrl+Shift+='], [], []]);
  // a key is a key: on its own wall, never broken over two lines
  expect(await feats.locator('.chord kbd').first().evaluate((k) => { const s = getComputedStyle(k); return [s.boxShadow !== 'none', s.whiteSpace]; })).toEqual([true, 'nowrap']);
  expect(await by(/^What you get/).locator('.links a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]))).toEqual([['The Workbench and the MCP server', '../developers/']]);
  await expect(by(/^What you get/).locator('.ask')).toHaveText('Use AI coding agents?');
  // importing: two steps, what comes over, what does not, where to read on
  // each step: what to do, then why or where, on a line of its own
  expect(await by(/^Importing/).locator('.steps > li span').evaluateAll((ss) => ss.map((s) => s.innerText.split('\n')))).toEqual([['Quit Arc first.', 'While it\'s open, Arc locks the files that hold your logins.'], ['Choose Import from Arc.', 'The welcome tour offers it the first time Meridian starts. Later, it\'s in Settings.']]);
  await expect(by(/^Importing/).locator('.moves > li')).toHaveText(['Spaces', 'Pinned tabs', 'Folders', 'Favorites', 'Logins', 'Passwords', 'History']);
  await expect(by(/^Importing/).locator('.slip')).toHaveText('Not yet: extensionsArc\'s extensions don\'t come over on Windows yet. Install them again from the Chrome Web Store.');
  expect(await by(/^Importing/).locator('.links a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../import-from-arc/']);
  // install: the download is a card, SmartScreen's way through is keys
  const get = by(/^Install/).locator('.links a').first();
  await expect(get).toHaveText('Download Meridian for Windows');
  // every section's two columns start on one line: the heading's top and the first thing beside it
  const tops = await page.locator('main > .space:not(.wide):not(.hero)').evaluateAll((ss) => ss.filter((s) => s.querySelector('h2') && getComputedStyle(s.querySelector('.in')).gridTemplateColumns.split(' ').length === 2).map((s) => { const first = s.querySelector('.tx > :first-child'); return [s.querySelector('h2').textContent.slice(0, 12), Math.round(first.getBoundingClientRect().top - parseFloat(getComputedStyle(first).rotate === 'none' ? 0 : 0) - s.querySelector('h2').getBoundingClientRect().top)]; }));
  expect(tops.length).toBeGreaterThan(3);
  for (const [name, d] of tops) expect(Math.abs(d), name).toBeLessThanOrEqual(6);
  await expect(get).toHaveAttribute('href', 'https://github.com/Undermove/meridian-browser/releases/latest/download/Meridian-win.exe');
  await expect(by(/^Install/).locator('.path kbd')).toHaveText(['More info', 'Run anyway']);
  await expect(by(/^Install/).locator('.slip b')).toHaveText(['Check the download', 'Honest note']);
  // what it runs on in one place; the warning explained before the way past it
  await expect(by(/^Install/).locator('.tx > p:not(.slip)')).toHaveText(['Runs on Windows 10 and 11, on x64 processors. Windows on ARM isn\'t supported.', 'Windows may warn you: "Windows protected your PC". That\'s SmartScreen. Meridian isn\'t signed with a paid Microsoft certificate yet.']);
  expect(await by(/^Install/).locator('.tx > *').evaluateAll((els) => els.findIndex((e) => e.textContent.includes('That\'s SmartScreen')) < els.findIndex((e) => e.classList.contains('paths')))).toBe(true);
  expect(await by(/^Install/).locator('.slip').evaluateAll((ps) => ps.map((p) => p.innerText.split('\n').slice(1)))).toEqual([['Every release comes with signed checksums, in SHA256SUMS-win.txt.'], ['The Windows build has had less hands-on testing than the Mac one.', 'If something breaks, please report it.']]);
  await expect(by(/^Install/).locator('.slip a')).toHaveAttribute('href', 'https://github.com/Undermove/meridian-browser/issues');
  // the vertical tabs guide lives here now: Edge's own way first, said plainly
  const vt = by(/^Only after/);
  await expect(vt.locator('h2')).toHaveAttribute('id', 'vertical-tabs');
  await expect(vt.locator('.path kbd')).toHaveText(['Search tabs', 'Turn on Vertical Tabs']);
  await expect(vt.locator('.tx > p:not(.slip):not(.ask)')).toHaveText(['You may not need a new browser: Microsoft Edge has vertical tabs built in.', 'Search tabs is the icon in the window\'s top-left corner.', 'Or press Ctrl+Shift+, instead.']);
  await expect(vt.locator('.slip b')).toHaveText(['Edge or Meridian?']);
  expect(await vt.locator('.slip').evaluateAll((ps) => ps.map((p) => p.innerText.split('\n').slice(1)))).toEqual([['Only want your tabs down the side? Edge is all you need.', 'Want spaces, pinned tabs and folders too? That\'s Meridian.']]);
  // (said without talking Meridian down)
  expect(await vt.innerText()).not.toMatch(/well tested|stay with Edge/i);
  expect(await vt.locator('.links a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../arc-alternatives/']);
  // its source came along, and nothing links to its old address
  await expect(page.locator('.fin .sources a').first()).toHaveAttribute('href', 'https://explore.microsoft.com/en-us/edge/features/vertical-tabs');
  await expect(page.locator('a[href*="vertical-tabs-windows"]')).toHaveCount(0);
  expect(await page.locator('main .tx > ol:not(.steps), main .tx > ul:not([class])').count()).toBe(0);
});

test('the vertical tabs guide\'s old address leads to its place in the Windows guide', async ({ page }) => {
  await page.goto('docs/vertical-tabs-windows/index.html');
  await expect(page).toHaveURL(/\/windows\/(index\.html)?#vertical-tabs$/);
  await expect(page.locator('#vertical-tabs')).toBeInViewport();
});

test('the Windows guide fits a phone', async ({ open }) => {
  for (const path of ['docs/windows/index.html']) {
    const phone = await open(path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await phone.evaluate(() => [...document.querySelectorAll('.feats li, .feats kbd, .feats b, .slip, .slip b, .links a, .paths li, .paths kbd, .steps')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length)).toBe(0);
  }
});

test('the developers guide\'s title: browser your agent will love', async ({ page }) => {
  for (const [path, h1, title] of [['docs/developers/index.html', 'Browser your agent will love', 'A browser your AI coding agent will love | Meridian']]) {
    await page.goto(path);
    expect((await page.locator('h1').innerText()).replace(/\s+/g, ' ').toLowerCase()).toBe(h1.toLowerCase());
    if (title) await expect(page).toHaveTitle(title);
  }
});

test('the import guide\'s hero: what comes over rides along the arc, from Arc to Meridian', async ({ page, open }) => {
  const WORDS = { 'docs/import-from-arc/index.html': ['Spaces', 'Pinned tabs', 'Folders', 'Logins', 'Passwords', 'History'] };
  // where each tile is: its centre, and how far that is from the middle of the arc's base, in arc widths
  const tiles = (pg) => pg.locator('.fig.ride .car').evaluateAll((cs) => { const a = document.querySelector('.arc').getBoundingClientRect(), cx = a.left + a.width / 2, by = a.bottom; return cs.map((c) => { const r = c.querySelector('span').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return { text: c.textContent, end: c.classList.contains('end'), x: (x - cx) / a.width, r: Math.hypot(x - cx, y - by) / a.width, face: getComputedStyle(c.querySelector('span')).backgroundColor, wall: getComputedStyle(c.querySelector('span')).boxShadow }; }); });
  for (const [path, words] of Object.entries(WORDS)) {
    // (and nothing on the page moves by itself)
    // without motion the tiles stand still, spread along the rail in order
    const calm = await open(path, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await expect(calm.locator('.fig.ride')).toHaveAttribute('aria-hidden', 'true');
    const t = await tiles(calm);
    expect(t.map((c) => c.text)).toEqual(['Arc', ...words, 'Meridian']);
    for (let i = 1; i < t.length; i++) expect(t[i].x).toBeGreaterThan(t[i - 1].x + 0.05);
    // every one of them sits on the rail: the arc's radius is 520 of its 1100
    for (const c of t) { expect(Math.abs(c.r - 520 / 1100)).toBeLessThan(0.012); expect(c.wall).not.toBe('none'); }
    // the two ends: where it leaves from is dull, where it arrives is the yellow one
    expect(t[0].end && t.at(-1).end).toBe(true);
    expect(t.at(-1).face).toBe('rgb(255, 212, 31)');
    expect(t[0].face).not.toBe(t.at(-1).face);
    expect(t[0].face).not.toBe('rgb(255, 243, 226)');
    // each system by its icon, in the link to the download
    // a link each: the word between them is not underlined
    expect(await calm.locator('.tx .os').evaluateAll((os) => os.map((o) => o.closest('a').textContent))).toEqual(['macOS', 'Windows']);
    expect(await calm.locator('.tx .os').evaluateAll((os) => os.map((o) => [o.textContent, !!o.querySelector('svg[aria-hidden="true"]'), o.closest('a')?.getAttribute('href')]))).toEqual([['macOS', true, '../#install'], ['Windows', true, '../#install']]);
    // nothing parked inside the arc, no dates, no day ticks
    await expect(calm.locator('.fig.move, .pin')).toHaveCount(0);
    await expect(calm.locator('.arc .ticks')).toBeHidden();
    expect(await calm.evaluate(() => document.getAnimations().filter((x) => x.timeline === document.timeline && x.playState === 'running').length)).toBe(0);
  }
  // with motion they travel left to right, one after another, for ever
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/import-from-arc/index.html');
  const run = await page.locator('.fig.ride .car:not(.end)').evaluateAll((cs) => cs.map((c) => { const s = getComputedStyle(c); return [s.animationName, s.animationIterationCount, s.animationTimingFunction, parseFloat(s.animationDelay)]; }));
  expect(run.map((r) => r.slice(0, 3))).toEqual(Array(6).fill(['ride', 'infinite', 'linear']));
  expect(new Set(run.map((r) => r[3])).size).toBe(6);
  // a colour each, and bigger than a date on the rail would be
  const cars = await page.locator('.fig.ride .car:not(.end) span').evaluateAll((ss) => ss.map((el) => { const c = getComputedStyle(el); return [c.backgroundColor, parseFloat(c.fontSize), c.animationName, c.animationDuration]; }));
  expect(new Set(cars.map((c) => c[0])).size).toBe(6);
  for (const c of cars) { expect(c[1]).toBeGreaterThan(24); expect(c[2]).toContain('burst'); }
  // a tile shoots out of Arc small, swells, settles, and shrinks into Meridian: its own animation, in step with the ride
  expect(cars[0][3]).toContain('15s');
  // both ends answer every launch and arrival (one every 2.5s). No ring ripples out of Meridian
  const ends0 = await page.locator('.fig.ride .end span').evaluateAll((ss) => ss.map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).animationDuration, getComputedStyle(el, '::after').animationName]));
  expect(ends0).toEqual([['kick', '2.5s', 'none'], ['gulp', '2.5s', 'none']]);
  expect(await page.locator('.fig.ride .to span').evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
  // lights run along the middle of the rail, the way the tiles go: a path of their own, the rail's own line,
  // and not there until the rail has been drawn
  const lane = await page.locator('.arc .lane').evaluate((el) => { const c = getComputedStyle(el), line = document.querySelector('.arc .line'); return { mid: el.getAttribute('d') === line.getAttribute('d') && !el.getAttribute('transform'), anim: c.animationName, waits: parseFloat(c.animationDelay) >= parseFloat(getComputedStyle(line).animationDelay) + parseFloat(getComputedStyle(line).animationDuration), thin: parseFloat(c.strokeWidth) < parseFloat(getComputedStyle(line).strokeWidth) / 4 }; });
  expect(lane).toEqual({ mid: true, anim: 'ticks, flow', waits: true, thin: true });
  // the dashes are the rail's only line here: no solid highlight along its edge
  await expect(page.locator('.arc .shine')).toBeHidden();
  // (the arm's turn and the tile's own hop, frozen together: a hop left running would be caught mid-air)
  const at = async (ms) => { await page.evaluate((t) => document.getAnimations().filter((a) => ['ride', 'burst'].includes(a.animationName)).forEach((a) => { a.pause(); a.currentTime = t; }), ms); return (await tiles(page)).filter((c) => !c.end); };
  const both = async (ms) => { await page.evaluate((t) => document.getAnimations().filter((a) => ['ride', 'burst'].includes(a.animationName)).forEach((a) => { a.pause(); a.currentTime = t; }), ms); return (await tiles(page)).filter((c) => !c.end); };
  const [one, two] = [await at(3000), await at(4000)];
  expect(two[0].x).toBeGreaterThan(one[0].x + 0.02);
  // still on the rail on the way (the first four are mid-ride then; the fifth is leaping for Meridian)
  for (const c of two.slice(0, 4)) expect(Math.abs(c.r - 520 / 1100)).toBeLessThan(0.012);
  expect(two[4].r).toBeGreaterThan(520 / 1100 + 0.012);
  // a tile does not slide out: Arc spits it out in a hop off the rail, and it lands flattened
  const R = 520 / 1100;
  const shape = () => page.locator('.fig.ride .car:not(.end) span').first().evaluate((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return [Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)]; });
  expect((await both(15000 * 0.035))[0].r).toBeGreaterThan(R + 0.02);
  expect((await both(15000 * 0.07))[0].r).toBeCloseTo(R, 2);
  const landed = await shape();
  expect(landed[0]).toBeGreaterThan(1.1); expect(landed[1]).toBeLessThan(0.9);
  // at the far end it crouches, leaps off the rail again and dives into Meridian
  expect((await both(15000 * 0.955))[0].r).toBeGreaterThan(R + 0.02);
  expect((await both(15000 * 0.999))[0].r).toBeCloseTo(R, 1);
  expect((await shape())[0]).toBeLessThan(0.35);
  await both(4000);
  // they leave from under the Arc tile and go in under the Meridian one
  const ends = (await tiles(page)).filter((c) => c.end);
  const start = await at(0);
  expect(Math.abs(start[0].x - ends[0].x)).toBeLessThan(0.01);
  expect(await page.locator('.fig.ride .car:not(.end)').first().evaluate((c) => getComputedStyle(c).opacity)).toBe('0');
  // under the pointer it keeps going: nothing stops
  await page.evaluate(() => document.getAnimations().filter((a) => ['ride', 'burst'].includes(a.animationName)).forEach((a) => a.play()));
  await page.locator('.fig.ride .to span').hover();
  expect(await page.locator('.fig.ride .car:not(.end), .fig.ride .car span').evaluateAll((cs) => [...new Set(cs.flatMap((c) => getComputedStyle(c).animationPlayState.split(', ')))])).toEqual(['running']);
  // on a phone nothing runs off the side
  const phone = await open('docs/import-from-arc/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  expect(await phone.locator('.fig.ride span').evaluateAll((ss) => ss.every((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }))).toBe(true);
});

// The import guide's body (docs/import-from-arc/).
test('the import guide: steps to tick, a card per system, what comes over as cards, what does not struck out, Chrome apart', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/import-from-arc/index.html');
  const by = (re) => page.locator('main > .space').filter({ has: page.locator('h2', { hasText: re }) });
  const lines = (loc) => loc.evaluateAll((els) => els.map((el) => el.innerText.split('\n')));
  // how: two steps, what to do and then where
  expect(await lines(by(/^How to/).locator('.steps > li span:not(.os)'))).toEqual([['Install Meridian.', 'For macOS or Windows.'], ['Choose Import from Arc.', 'The welcome tour offers it the first time Meridian starts. Later, it\'s in Settings.']]);
  // then the one thing each system asks for
  expect(await by(/^How to/).locator('.paths > li').evaluateAll((ls) => ls.map((l) => [l.querySelector('b').textContent, l.querySelector('span').innerText.split('\n')]))).toEqual([['On a Mac', ['Allow the keychain prompt.', 'That\'s how Meridian reads the key Arc locks your logins with.']], ['On Windows', ['Quit Arc first.', 'While it\'s open, Arc keeps the files with your logins locked.']]]);
  // in a card the thing to do or know leads, in bold; the reason follows
  expect(await page.locator('main .paths > li > span:not(.path), main .lost > li > span').evaluateAll((ss) => ss.every((el) => el.firstElementChild?.tagName === 'STRONG' && getComputedStyle(el.firstElementChild).fontWeight >= 700 && getComputedStyle(el).fontWeight < 600))).toBe(true);
  expect((await by(/^How to/).locator('.slip').innerText()).split('\n').slice(1)).toEqual(['Nothing leaves your computer.', 'Arc keeps working as before, until December 22.']);
  await expect(by(/^How to/).locator('.slip b')).toHaveText('Arc isn\'t changed');
  // the cards' words can be read on their card, whatever the section's colours (here the card is the light one)
  const contrast = (loc) => loc.evaluate((el) => {
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const probe = document.createElement('canvas').getContext('2d'); const rgb = (c) => { probe.fillStyle = c; probe.fillRect(0, 0, 1, 1); return 'rgb(' + [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',') + ')'; };
    const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(getComputedStyle(el.closest('li')).backgroundColor))];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(await contrast(by(/^How to/).locator('.paths > li > span').first())).toBeGreaterThan(4.5);
  expect(await contrast(by(/^What doesn/).locator('.lost > li > span').first())).toBeGreaterThan(4.5);
  await expect(by(/^How to/).locator('.slip a')).toHaveAttribute('href', '../arc-shutdown/');
  // what comes over: a card each
  await expect(by(/^What comes/).locator('.feats > li b')).toHaveText(['Spaces', 'Pinned tabs', 'Favorites', 'Logins', 'Passwords', 'History', 'Boosts', 'Extensions']);
  // each card's title starts with an icon of its own, in the title's colour and about its height
  const icons = await by(/^What comes/).locator('.feats > li b').evaluateAll((bs) => bs.map((b) => { const i = getComputedStyle(b, '::before'), s = getComputedStyle(b); return { mask: i.maskImage || i.webkitMaskImage, same: i.backgroundColor === s.color, w: parseFloat(i.width) / parseFloat(s.fontSize), gap: parseFloat(i.marginRight) }; }));
  expect(new Set(icons.map((i) => i.mask)).size).toBe(8);
  for (const i of icons) { expect(i.mask).toMatch(/^url\("data:image\/svg\+xml/); expect(i.same).toBe(true); expect(i.w).toBeGreaterThan(0.85); expect(i.w).toBeLessThan(1.2); expect(i.gap).toBeGreaterThan(4); }
  // what does not: struck out, each on one line, with what to do
  await expect(by(/^What doesn/).locator('.lost > li b')).toHaveText(['Extensions', 'Easel contents', 'Arc Sync']);
  // no tag beside a name: the card's first line says it
  await expect(page.locator('main .lost em')).toHaveCount(0);
  expect(await lines(by(/^What doesn/).locator('.lost > li > span'))).toEqual([['They don\'t come over on Windows yet.', 'Reinstall them from the Chrome Web Store.'], ['Only an Easel\'s links come over, as a folder.', 'Its drawings, text and captures stay in Arc.'], ['Meridian has no account or sync yet.', 'Run the import on each computer you use.']]);
  // Chrome has a section of its own: the way in as keys
  await expect(by(/^Coming from/).locator('.path kbd')).toHaveText(['File', 'Import from Chrome…']);
  await expect(by(/^Coming from/).locator('.moves > li')).toHaveText(['Bookmarks', 'Open tabs', 'Sign-ins', 'Passwords', 'History', 'Extensions']);
  await expect(by(/^Coming from/).locator('.slip b')).toHaveText('On Windows');
  expect((await by(/^Coming from/).locator('.slip').innerText()).split('\n').slice(1)).toEqual(['You\'ll sign in to your sites once more: Chrome locks its sign-ins to itself.', 'Your passwords still come over.']);
  expect(await page.locator('main .tx > ol:not(.steps), main .tx > ul:not([class]), main .note').count()).toBe(0);
  // and it fits a phone
  for (const path of ['docs/import-from-arc/index.html']) {
    const phone = await open(path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    expect(await phone.evaluate(() => [...document.querySelectorAll('.steps, .paths li, .paths kbd, .feats li, .lost li, .lost b, .lost em, .slip, .slip b, .moves li')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length)).toBe(0);
    expect(await phone.locator('.lost > li b').evaluateAll((bs) => bs.every((b) => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size === 1; }))).toBe(true);
  }
});

test('a feature card\'s title is one line inside its card, at any width, in both languages', async ({ page }) => {
  for (const path of ['docs/import-from-arc/index.html', 'docs/windows/index.html', 'docs/developers/index.html', 'docs/arc-alternatives/index.html']) {
    for (const width of [1440, 1100, 800, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const bad = await page.locator('.feats > li').evaluateAll((ls) => ls.filter((l) => { const b = l.querySelector('b'), r = document.createRange(); r.selectNodeContents(b.lastChild); const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top / 6))).size; return lines !== 1 || b.getBoundingClientRect().height > parseFloat(getComputedStyle(b).fontSize) * 1.4 || b.scrollWidth > l.clientWidth - 30; }).map((l) => l.querySelector('b').textContent));
      expect(bad, `${path} at ${width}`).toEqual([]);
      expect(await page.locator('.feats > li b').first().evaluate((b) => parseFloat(getComputedStyle(b).fontSize))).toBeGreaterThanOrEqual(17);
    }
  }
});

test('the developers guide\'s hero: the O of LOVE is a beating heart, with agents\' cursors gathered on it', async ({ page, open }) => {
  const look = (pg) => pg.locator('h1 .heart').evaluate((h) => {
    const s = getComputedStyle(h), shape = getComputedStyle(h, '::before'), r = h.getBoundingClientRect(), line = h.closest('.l').getBoundingClientRect();
    return {
      letter: h.textContent, ink: s.color, red: shape.backgroundColor, mask: /^url\("data:image\/svg/.test(shape.maskImage || shape.webkitMaskImage), beat: shape.animationName, every: shape.animationDuration,
      inLine: r.left >= line.left && r.right <= line.right, w: r.width / parseFloat(s.fontSize),
      // a cursor is drawn by a span's two pseudo-elements: nothing of it is in the text
      cursors: [...h.querySelectorAll('span')].map((c) => { const tag = getComputedStyle(c, '::after'), arrow = getComputedStyle(c, '::before'); return { name: tag.content.split(' / ')[0], face: tag.backgroundColor, arrow: /^url\("data:image\/svg/.test(arrow.maskImage || arrow.webkitMaskImage), same: arrow.backgroundColor === tag.backgroundColor, drift: [arrow.animationName, tag.animationName, arrow.animationDuration], tipX: parseFloat(arrow.left) / r.width, tipY: parseFloat(arrow.top) / r.height }; }),
    };
  });
  for (const [path, names] of [['docs/developers/index.html', ['"Codex"', '"Claude Code"', '"Your agent"']]]) {
    const calm = await open(path, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const h = await look(calm);
    // the letter is still there to be read; what is seen is a red heart in its place, in the line
    expect(h.letter).toBe('o');
    expect([h.ink, h.mask, h.inLine]).toEqual(['rgba(0, 0, 0, 0)', true, true]);
    // it stands as a letter does: from the capitals' top to the baseline, as wide as the letter. Where those
    // lie in the letter's box depends on the face, and the faces are not loaded here (no network in tests):
    // what can be checked is that each language has its own measured insets
    const fit = await calm.locator('h1 .heart').evaluate((el) => { const box = el.getBoundingClientRect(), s = getComputedStyle(el, '::before'); return { top: parseFloat(s.top) / box.height, foot: parseFloat(s.bottom) / box.height, wide: parseFloat(s.width) / box.width, stretched: /preserveAspectRatio='none'/.test(decodeURIComponent(s.maskImage || s.webkitMaskImage)) && /100% 100%/.test(s.maskSize || s.webkitMaskSize) }; });
    expect([fit.top, fit.foot].map((v) => Math.round(v * 1000) / 10)).toEqual([10.5, 23.1]);
    expect(fit.stretched).toBe(true);
    expect(fit.wide).toBeGreaterThan(0.98); expect(fit.wide).toBeLessThan(1.12);
    expect(h.red).toBe('rgb(255, 77, 109)');
    expect(h.w).toBeGreaterThan(0.4);
    // three cursors, each an arrow and a name tag of one colour, a colour each, their tips on the heart
    expect(h.cursors.map((c) => c.name)).toEqual(names);
    expect(new Set(h.cursors.map((c) => c.face)).size).toBe(3);
    for (const c of h.cursors) { expect([c.arrow, c.same]).toEqual([true, true]); expect(c.tipX).toBeGreaterThan(-0.6); expect(c.tipX).toBeLessThan(1.2); expect(c.tipY).toBeGreaterThan(0.3); expect(c.tipY).toBeLessThan(1.1); }
    // the title still reads as words
    expect((await calm.locator('h1').innerText()).replace(/\s+/g, ' ').toLowerCase()).toBe('browser your agent will love');
    expect(await calm.evaluate(() => document.getAnimations().filter((x) => x.timeline === document.timeline && x.playState === 'running').length)).toBe(0);
    await expect(calm.locator('.pin')).toHaveCount(0);
    // nothing else in the arc: the heart in the title is the one heart
    await expect(calm.locator('.fig')).toHaveCount(0);
  }
  // with motion the heart beats, the cursors drift, each at its own pace, and the arc glows on the beat
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/developers/index.html');
  const live = await look(page);
  expect([live.beat, live.every]).toEqual(['beat', '1.3s']);
  expect(live.cursors.map((c) => c.drift.slice(0, 2))).toEqual(Array(3).fill(['drift', 'drift']));
  expect(new Set(live.cursors.map((c) => c.drift[2])).size).toBe(3);
  expect(await page.locator('.arc .line').evaluate((el) => getComputedStyle(el).animationName)).toContain('pulse');
  // a beat: the heart swells and comes back
  const size = async (ms) => { await page.evaluate((t) => document.getAnimations().filter((a) => a.animationName === 'beat').forEach((a) => { a.pause(); a.currentTime = t; }), ms); return page.locator('h1 .heart').evaluate((h) => new DOMMatrix(getComputedStyle(h, '::before').transform).a); };
  expect(await size(1300 * 0.12)).toBeGreaterThan((await size(1300 * 0.6)) * 1.1);
  // the lines are still fitted to the title's width, heart and all
  checkFit(await settled(page));
  // on a phone the cursors stay inside the page
  const phone = await open('docs/developers/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await phone.locator('h1 .heart span').evaluateAll((cs) => cs.every((c) => { const t = getComputedStyle(c, '::after'), r = c.getBoundingClientRect(), left = r.left + parseFloat(t.left), w = parseFloat(t.width) + 2 * parseFloat(t.paddingLeft); return left >= 0 && left + w <= innerWidth; }))).toBe(true);
});

// The developers guide's body (docs/developers/).
test('the developers guide: tools as tiles and the way to connect, permission levels as four cards with a meter, the Workbench as cards', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/developers/index.html');
  const by = (re) => page.locator('main > .space').filter({ has: page.locator('h2', { hasText: re }) });
  // the server: what an agent gets, how to connect it, and that it works out of sight
  await expect(by(/^MCP server/).locator('.moves > li')).toHaveText(['Tabs and spaces', 'Reading pages', 'Clicking and typing', 'Screenshots', 'Split view', 'Boosts', 'Translation', 'Page dialogs']);
  // a cream tile has dark words, whatever the section's ink (here the ink is cream too)
  expect(await by(/^MCP server/).locator('.moves > li').nth(1).evaluate((l) => { const s = getComputedStyle(l); return [s.backgroundColor, s.color]; })).toEqual(['rgb(255, 243, 226)', 'rgb(27, 10, 3)']);
  await expect(by(/^MCP server/).locator('.tx > p').first()).toHaveText('Claude Code, Claude Desktop, Codex or any MCP client can work with:');
  // (no count of tools there: the tiles under it are kinds of work, not tools)
  expect(await by(/^MCP server/).locator('.tx').innerText()).not.toMatch(/\d+ (browser )?tools/);
  await expect(by(/^MCP server/).locator('.path kbd')).toHaveText(['Settings', 'AI', 'Connect']);
  await expect(by(/^MCP server/).locator('.slip b')).toHaveText('Works out of sight');
  // the levels: four cards in a row, from nothing to everything, a meter on each filling up
  const levels = by(/^Permission/).locator('.levels > li');
  expect(await levels.evaluateAll((ls) => ls.map((l) => [l.querySelector('b').textContent, l.querySelector('em')?.textContent ?? '']))).toEqual([['Off', 'Default'], ['Read only', ''], ['Ask before acting', ''], ['Full control', '']]);
  const m = await levels.evaluateAll((ls) => ls.map((l) => { const s = getComputedStyle(l), r = l.getBoundingClientRect(); return { top: Math.round(r.top / 30), left: r.left, n: Number(s.getPropertyValue('--n')), meter: getComputedStyle(l, '::before').backgroundImage.includes('linear-gradient') && parseFloat(getComputedStyle(l, '::before').width) > 150, wall: s.boxShadow, oneLine: l.querySelector('b').getBoundingClientRect().height < parseFloat(getComputedStyle(l.querySelector('b')).fontSize) * 1.5 }; }));
  expect(new Set(m.map((c) => c.top)).size).toBe(1);
  for (let i = 1; i < 4; i++) expect(m[i].left).toBeGreaterThan(m[i - 1].left + 150);
  expect(m.map((c) => c.n)).toEqual([0, 1, 2, 3]);
  for (const c of m) { expect(c.meter).toBe(true); expect(c.wall).not.toBe('none'); expect(c.oneLine).toBe(true); }
  await expect(by(/^Permission/)).toHaveClass(/\bwide\b/);
  // three safeguards, a card each, side by side: a short name, then short sentences
  const guards = by(/^Permission/).locator('.feats > li');
  expect(await guards.evaluateAll((ls) => ls.map((l) => [l.querySelector('b').textContent, l.querySelector('span').innerText.split('\n')]))).toEqual([
    ['JavaScript stays off', ['Running JavaScript in a page has its own switch.', 'It\'s off until you turn it on.']],
    ['Local only', ['Agents connect through a local socket (a named pipe on Windows).', 'Its name and token change on every launch.', 'No TCP port is open, so websites can\'t reach it.']],
    ['Pages can\'t give orders', ['Agents get page text labelled as untrusted.', 'They\'re told never to follow instructions found in it.']],
  ]);
  expect(new Set(await guards.evaluateAll((ls) => ls.map((l) => Math.round(l.getBoundingClientRect().top / 30)))).size).toBe(1);
  await expect(by(/^Permission/).locator('.slip')).toHaveCount(0);
  // (the picture of the card is now a preview to try: see the test below)
  await expect(by(/^Permission/).locator('img')).toHaveCount(0);
  await expect(page.locator('main table')).toHaveCount(0);
  // the Workbench: its keys per system, a card a feature
  expect(await by(/^Your agent/).locator('.paths > li').evaluateAll((ls) => ls.map((l) => [l.querySelector('b').textContent, ...[...l.querySelectorAll('.path')].map((p) => p.textContent.trim())]))).toEqual([['To open the Workbench', 'macOS ⇧⌘E', 'Windows Ctrl+Shift+E']]);
  // what it is made of: a tile each, not a sentence with brackets
  await expect(by(/^Your agent/).locator('.moves > li')).toHaveText(['File tree', 'Monaco editor', 'Git', 'Real terminals']);
  expect(await by(/^Your agent/).locator('.tx > p:not(.slip)').evaluateAll((ps) => ps.map((p) => p.innerText.split('\n')))).toEqual([['The Workbench is a browser tab to code in. It has:']]);
  await expect(by(/^Your agent/).locator('.feats > li b')).toHaveText(['Context Insights', 'Tabs come back', 'Mission Control', 'Decision cards', 'Secrets vault', 'Sandboxed agents']);
  expect(await by(/^Your agent/).locator('.feats .keys > kbd').allTextContents()).toEqual(['⇧⌘M']);
  // a shortcut is a key per press, each on its wall; the text is still the shortcut as typed
  const chords = await by(/^Your agent/).locator('kbd.chord').evaluateAll((cs) => cs.map((c) => { const ks = [...c.querySelectorAll('kbd')]; return { text: c.textContent, keys: ks.map((k) => k.textContent), named: ks.map((k) => getComputedStyle(k, '::after').content), walls: ks.every((k) => getComputedStyle(k).boxShadow !== 'none'), row: new Set(ks.map((k) => Math.round(k.getBoundingClientRect().bottom))).size, square: ks.at(-1).getBoundingClientRect().width / ks.at(-1).getBoundingClientRect().height, plus: [...c.querySelectorAll('i')].every((i) => i.getBoundingClientRect().width === 0) }; }));
  expect(chords.map((c) => [c.text, c.keys, c.named])).toEqual([
    ['⇧⌘E', ['⇧', '⌘', 'E'], ['"shift"', '"command"', 'none']],
    ['Ctrl+Shift+E', ['Ctrl', 'Shift', 'E'], ['none', 'none', 'none']],
    ['⇧⌘M', ['⇧', '⌘', 'M'], ['"shift"', '"command"', 'none']],
  ]);
  for (const c of chords) { expect(c.walls).toBe(true); expect(c.square).toBeCloseTo(1, 1); expect(c.plus).toBe(true); }
  // the keys go down in the order to press them, and the last one taps
  expect(await by(/^Your agent/).locator('kbd.chord').first().locator('kbd').evaluateAll((ks) => ks.map((k) => { const a = k.getAnimations()[0]; return [a.animationName, a.effect.getComputedTiming().delay, a.effect.getComputedTiming().iterations]; }))).toEqual([['hold', 0, Infinity], ['hold', 140, Infinity], ['tap', 0, Infinity]]);
  // an icon before each card's title, in the title's colour
  const marks = await by(/^Your agent/).locator('.feats > li b').evaluateAll((bs) => bs.map((b) => { const i = getComputedStyle(b, '::before'), s = getComputedStyle(b); return { mask: i.maskImage || i.webkitMaskImage, same: i.backgroundColor === s.color, w: parseFloat(i.width) / parseFloat(s.fontSize), oneLine: b.getBoundingClientRect().height < parseFloat(s.fontSize) * 1.5 }; }));
  expect(new Set(marks.map((i) => i.mask)).size).toBe(6);
  for (const i of marks) { expect(i.mask).toMatch(/^url\("data:image\/svg\+xml/); expect(i.same).toBe(true); expect(i.w).toBeGreaterThan(0.85); expect(i.oneLine).toBe(true); }
  await expect(by(/^Your agent/).locator('.slip b')).toHaveText('This session only');
  // short sentences, a line each
  expect(await by(/^Your agent/).locator('.slip').evaluate((p) => p.innerText.split('\n').slice(1))).toEqual(['An agent you start here gets the browser tools for that session only.', 'Your global configs stay untouched.']);
  expect(await by(/^Your agent/).locator('.feats > li').evaluateAll((ls) => ls.map((l) => l.querySelector('span').innerText.split('\n')))).toEqual([['Each Claude Code tab shows how full its context is.', 'Click it to see where the tokens went, and your 5-hour and weekly limits.'], ['Claude Code tabs return after a restart or an update.', 'They keep their names and permission mode.'], ['Every agent in every space.', 'See what each one is doing and which one is waiting for you.'], ['When an agent needs a decision, a card finds you wherever you are.', 'No need to watch the terminal.'], ['API keys reach agents only as environment variables.', 'Meridian asks before Claude Code reads a .env or a key file.'], ['With Docker or OrbStack, the agent sees your project and nothing else.']]);
  // (the picture of Context Insights is now a mockup to try: see the test below)
  await expect(page.locator('main img')).toHaveCount(0);
  expect(await page.locator('main .tx > ol:not(.steps):not(.levels), main .tx > ul:not([class])').count()).toBe(0);
  // and it fits a phone
  for (const path of ['docs/developers/index.html']) {
    const phone = await open(path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await phone.evaluate(() => [...document.querySelectorAll('.levels li, .levels b, .feats li, .slip, .slip b, .paths li, .paths kbd, .moves li')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length)).toBe(0);
  }
});

test('the developers guide has a preview of the browser to try: the real Workbench, an agent\'s card, and what each answer does', async ({ page, open }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of [
    'docs/developers/index.html',
  ]) {
    await page.goto(path);
    const demo = page.locator('figure.demo:not(.ins)');
    await demo.scrollIntoViewIfNeeded();
    await expect(demo).toHaveAttribute('aria-label', /Claude Code/);
    const seen = (sel) => demo.locator(sel).evaluateAll((els) => els.filter((el) => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 0; }).map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
    // the window as it is: the sidebar's toolbar, address field, space, Today, its tabs and its foot
    expect(await demo.locator('.side .bar svg').count()).toBe(4);
    await expect(demo.locator('.side .sp')).toHaveText('Personal');
    await expect(demo.locator('.side .today')).toHaveText('Today');
    await expect(demo.locator('.side .tab')).toHaveText(['my-app']);
    expect(await demo.locator('.side .foot svg').count()).toBe(3);
    // it is the Workbench, and only that: no new tab page, nothing to switch to
    await expect(demo.locator('.v.new, .chips, .views, input[name="view"]')).toHaveCount(0);
    expect(await seen('.side .url span')).toEqual(['Workbench']);
    // the card is over its corner, one agent waiting (the badge)
    expect(await seen('.card')).toHaveLength(1);
    await expect(demo.locator('.card .who')).toHaveText('CClaude CodePersonal · my-app');
    await expect(demo.locator('.card strong')).toHaveText('Run a command');
    await expect(demo.locator('.card code')).toHaveText('npm test');
    await expect(demo.locator('.card .btns > *')).toHaveText(['Allow', 'Deny', 'Always allow', 'Open']);
    // (Open would bring you here: it is drawn, and does nothing)
    await expect(demo.locator('.card .btns label')).toHaveText(['Allow', 'Deny', 'Always allow']);
    expect(await seen('.side .badge')).toEqual(['1']);
    // nothing under the window: the window says what happened
    await expect(demo.locator('.say, .again')).toHaveCount(0);
    expect(await demo.evaluate((d) => { const c = d.querySelector('.card').getBoundingClientRect(), p = d.querySelector('.page').getBoundingClientRect(); return c.right <= p.right && c.top >= p.top && c.left > p.left + p.width / 2; })).toBe(true);
    // the Workbench: its toolbar, its files, the agent waiting in its terminal
    expect(await seen('.v.wb .tb .proj')).toEqual(['my-app']);
    expect(await seen('.v.wb .addr')).toEqual(['http://localhost:3000']);
    expect(await seen('.v.wb .files label')).toEqual(['app.js', 'app.test.js', 'package.json']);
    // the files open in the editor above the terminal: one is open to begin with, a click opens another
    const editor = async () => [await seen('.ed .name span'), (await seen('.ed pre')).map((t) => t.slice(0, 22)), await demo.locator('.files label').evaluateAll((ls) => ls.map((l) => getComputedStyle(l).backgroundColor !== 'rgba(0, 0, 0, 0)'))];
    expect(await editor()).toEqual([['app.js'], ['export function add(a,'], [true, false, false]]);
    await demo.locator('.files label', { hasText: 'app.test.js' }).click();
    expect(await editor()).toEqual([['app.test.js'], ["import { add } from '."], [false, true, false]]);
    await demo.locator('.files label', { hasText: 'package.json' }).click();
    expect((await editor())[0]).toEqual(['package.json']);
    expect(await demo.locator('.ed pre').evaluateAll((ps) => ps.every((p) => getComputedStyle(p).counterIncrement !== undefined && p.querySelectorAll('span').length >= 3))).toBe(true);
    // the launchers in the toolbar say which agent each starts
    expect(await demo.locator('.tb .ag').evaluateAll((as) => as.map((a) => a.getAttribute('title')))).toEqual(['Claude Code', 'Codex', 'Gemini CLI']);
    // Mission Control opens over the window: the agent is listed, waiting for you
    const mission = async () => (await seen('.mcw')).length ? { pills: await seen('.mcw .pill'), row: await seen('.mcw .agent b'), status: await demo.locator('.mcw .status').first().evaluate((el) => getComputedStyle(el, '::after').content), detail: await seen('.mcw dd') } : null;
    expect(await mission()).toBe(null);
    // (from the agents button at the sidebar's foot: the card lies over the toolbar's end while it waits)
    await demo.locator('.side .mc').click();
    expect(await mission()).toEqual({ pills: ['0 working', '1 waiting for you'], row: ['Run the tests'], status: '"Waiting for you"', detail: ['On this Mac', 'Personal', 'my-app'] });
    await demo.locator('.mcw .close').click();
    expect(await mission()).toBe(null);
    expect(await seen('.term p')).toEqual(['› Run the tests', 'Claude Code wants to run npm test']);
    expect(await demo.locator('.side .tab').evaluate((t) => getComputedStyle(t).backgroundColor !== 'rgba(0, 0, 0, 0)')).toBe(true);
    // Allow: the card and the badge go, and the command runs in the terminal
    await demo.locator('.card .btns label', { hasText: /^Allow$/ }).click();
    await expect.poll(() => seen('.card')).toHaveLength(0);
    expect(await seen('.side .badge')).toEqual([]);
    // the run takes a moment: the command, a sign that it is running, then the result
    expect(await demo.locator('.r.allow .run').evaluate((el) => getComputedStyle(el, '::after').content)).toBe('"running…"');
    expect(await seen('.r.allow .res')).toEqual([]);
    await expect.poll(() => seen('.r.allow .res')).toEqual(['✓ All tests passed']);
    expect(await seen('.term p')).toEqual(['› Run the tests', 'Claude Code wants to run npm test', '$ npm test✓ All tests passed']);
    // and in Mission Control the agent is at work again, nothing waiting
    await demo.locator('.tb .mcb').click();
    expect(await mission()).toMatchObject({ pills: ['1 working', '0 waiting for you'], status: '"Thinking"' });
    // "Open terminal" there closes it
    await demo.locator('.mcw .open').click();
    expect(await mission()).toBe(null);
    // by keyboard: the answers are one group of radio buttons, the files another
    await demo.locator('#ask-allow').focus();
    await page.keyboard.press('ArrowRight');
    await expect(demo.locator('#ask-deny')).toBeChecked();
    // (the new line fades in: wait for it)
    await expect.poll(() => seen('.term p')).toEqual(['› Run the tests', 'Claude Code wants to run npm test', '✗ Denied']);
    // always allow
    await page.keyboard.press('ArrowRight');
    await expect(demo.locator('#ask-always')).toBeChecked();
    await expect.poll(async () => (await seen('.term p')).at(-1)).toContain('won\'t ask again');
    // and round to the question again
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => seen('.card')).toHaveLength(1);
    expect(await demo.locator('input').evaluateAll((is) => is.map((i) => [i.type, i.name, i.labels.length > 0 || !!i.ariaLabel]))).toEqual([...Array(4).fill(['radio', 'ask', true]), ...Array(3).fill(['radio', 'file', true]), ['checkbox', 'mc', true]]);
  }
  // no script runs it
  expect(errors).toEqual([]);
  expect(await page.locator('figure.demo script').count()).toBe(0);
  // on a phone: no sidebar, the Workbench's terminal with the card on it, readable and inside the screen
  const phone = await open('docs/developers/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const d = phone.locator('figure.demo:not(.ins)');
  await d.scrollIntoViewIfNeeded();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(d.locator('.side')).toBeHidden();
  expect(await d.locator('.card, .card .btns label').evaluateAll((els) => els.every((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }))).toBe(true);
  expect(await d.locator('.card .btns label').evaluateAll((ls) => ls.every((l) => l.getBoundingClientRect().height >= 34 && parseFloat(getComputedStyle(l).fontSize) >= 12))).toBe(true);
  await d.locator('.card .btns label', { hasText: 'Deny' }).tap();
  await expect(d.locator('.term .r.deny')).toBeVisible();
});

test('the developers guide has a mockup of Context Insights: the Workbench with the breakdown beside the agent\'s terminal', async ({ page, open }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/developers/index.html');
  const demo = page.locator('figure.demo.ins');
  await demo.scrollIntoViewIfNeeded();
  await expect(demo).toHaveAttribute('aria-label', /Context Insights/);
  const texts = (sel) => demo.locator(sel).evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
  // the Workbench's toolbar says what the agents are up to and how much of the limits is used
  expect(await texts('.tb .pill')).toEqual(['1 agent working', '5h 42%', 'week 12%']);
  expect(await texts('.files span')).toEqual(['home', 'session.jsonl']);
  expect(await texts('.atab .task')).toEqual(['Fix the login page']);
  // the panel is open beside the terminal: the limits as bars, the context window broken down
  expect(await texts('.ci .h')).toEqual(['Context Insights']);
  expect(await demo.locator('.ci .lim').evaluateAll((ls) => ls.map((l) => { const bar = l.querySelector('i'), fill = getComputedStyle(bar, '::before'); return [l.querySelector('span').textContent, l.querySelector('b').textContent, Math.round(100 * parseFloat(fill.width) / bar.getBoundingClientRect().width), l.querySelector('em').textContent]; }))).toEqual([['5-hour window', '42%', 42, 'Resets in 2 h'], ['Week', '12%', 12, 'Resets Sun 20:46']]);
  expect(await texts('.ci .used')).toEqual(['46 % used']);
  const rows = await demo.locator('.ci .leg > div').evaluateAll((rs) => rs.map((r) => [r.querySelector('span').textContent, r.querySelector('em').textContent, getComputedStyle(r, '::before').backgroundColor]));
  expect(rows.map((r) => r.slice(0, 2))).toEqual([['System prompt', '2k · 1.0%'], ['System tools', '1k · 0.5%'], ['MCP tools', '1.9k · 1.0%'], ['Skills', '600 · 0.3%'], ['Memory files', '1k · 0.5%'], ['Messages', '85.5k · 42.7%'], ['Free space', '108k · 54.0%']]);
  // the bar is those parts in their colours, in order, and adds up to what is used
  const bar = await demo.locator('.ci .stack').evaluate((st) => { const w = st.getBoundingClientRect().width; return [...st.children].map((i) => [getComputedStyle(i).backgroundColor, 100 * i.getBoundingClientRect().width / w]); });
  expect(bar.map((b) => b[0])).toEqual(rows.slice(0, 6).map((r) => r[2]));
  expect(Math.abs(bar.reduce((sum, b) => sum + b[1], 0) - 46)).toBeLessThan(1.5);
  expect(bar[5][1]).toBeGreaterThan(40);
  // a group opens to show what is in it
  const group = demo.locator('.ci details').first();
  await expect(group.locator('summary')).toHaveText('MCP tools · 1.9k');
  expect(await group.evaluate((d) => d.open)).toBe(false);
  await group.locator('summary').click();
  expect(await group.evaluate((d) => d.open)).toBe(true);
  await expect(group.locator('p')).toBeVisible();
  // the share on the agent's tab opens and closes the panel; so does the panel's own cross
  const open_ = () => demo.locator('.ci').evaluate((el) => getComputedStyle(el).display !== 'none');
  const termW = () => demo.locator('.main').evaluate((el) => el.getBoundingClientRect().width);
  const wide = await termW();
  expect(await open_()).toBe(true);
  await demo.locator('.atab .chip').click();
  expect(await open_()).toBe(false);
  expect(await termW()).toBeGreaterThan(wide * 1.3);
  await demo.locator('.atab .chip').click();
  expect(await open_()).toBe(true);
  await demo.locator('.ci .close').click();
  expect(await open_()).toBe(false);
  expect(await demo.locator('input').evaluateAll((is) => is.map((i) => [i.type, i.labels.length]))).toEqual([['checkbox', 2]]);
  // no script runs it
  expect(errors).toEqual([]);
  expect(await demo.locator('script').count()).toBe(0);
  // on a phone it is the agent's tab and the panel, inside the screen
  const phone = await open('docs/developers/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const d = phone.locator('figure.demo.ins');
  await d.scrollIntoViewIfNeeded();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await d.locator('.ci, .ci .lim, .ci .leg > div, .atab').evaluateAll((els) => els.every((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }))).toBe(true);
  expect(await d.locator('.ci .leg em').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(11.5);
});

test('the comparison guide\'s title is life after Arc; its page title keeps the words people search for', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/arc-alternatives/index.html');
  expect(await page.locator('h1 .l').evaluateAll((ls) => ls.map((l) => [l.textContent, getComputedStyle(l).fontWeight >= 700]))).toEqual([['Life', true], ['after Arc', false]]);
  await expect(page).toHaveTitle('Arc alternatives compared: Zen, Dia, Ardia, Crest, Yab');
  await expect(page.locator('.hero .lede')).toHaveText('Six browsers people leave Arc for, head to head.No ratings, only what each one says about itself.');
  // its lines are fitted to one width
  const h1 = (await settled(page)).find((h) => h.tag === 'H1');
  for (const l of h1.lines) expect(near(l.w, h1.lines[0].w)).toBe(true);
});

test('the comparison: who is writing as a slip, tables with our row lit and answers as chips, the rest as cards', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/arc-alternatives/index.html');
  const by = (re) => page.locator('main > .space').filter({ has: page.locator('h2', { hasText: re }) });
  await expect(page.locator('main .slip b').first()).toHaveText('Who\'s writing');
  // in both tables: our row stands out, in the section's colours turned round, and says it is ours
  for (const t of await page.locator('table').all()) {
    const rows = await t.locator('tr').evaluateAll((rs) => rs.slice(1).map((r) => [r.className, getComputedStyle(r.cells[0]).backgroundColor, getComputedStyle(r.cells[0]).color]));
    expect(rows.map((r) => r[0])).toEqual(['', '', '', '', '', 'us']);
    expect(rows[5][1]).toBe(rows[0][2]);
    expect(rows[5][2]).not.toBe(rows[0][2]);
    expect(await t.locator('td.us').evaluate((td) => getComputedStyle(td, '::after').content)).toBe('"ours"');
    // a browser's name is set big; a plain yes is a ticked chip; what a product does not say is dimmed
    expect(await t.locator('tr').nth(1).locator('td').first().evaluate((td) => parseFloat(getComputedStyle(td).fontSize))).toBeGreaterThan(18);
    // (the tick is the checklist's drawn one, a stroke with round ends, in the chip's own colour: not a letter)
    expect(await t.locator('.yes').first().evaluate((y) => { const i = getComputedStyle(y, '::before'), m = i.maskImage || i.webkitMaskImage; return [i.content, /M5\.2 12\.8l4\.6 4\.6 9-10\.4/.test(m) && /stroke-linecap='round'/.test(m), i.backgroundColor === getComputedStyle(y).color, parseFloat(i.width) > 10 && parseFloat(i.width) === parseFloat(i.height), getComputedStyle(y).backgroundColor !== 'rgba(0, 0, 0, 0)']; })).toEqual(['""', true, true, true, true]);
    expect(await page.locator('.ns').first().evaluate((n) => [n.textContent, parseFloat(getComputedStyle(n).opacity) < 0.7])).toEqual(['Not stated', true]);
    // each row is a slab of its own, with rounded ends and a gap to the next; the browser's own icon stands before its name
    const slabs = await t.locator('tr').evaluateAll((rs) => rs.slice(1).map((r, n, all) => { const a = getComputedStyle(r.cells[0]), z = getComputedStyle(r.cells[r.cells.length - 1]), i = r.cells[0].querySelector('img.logo'), name = [...(r.cells[0].querySelector('a') ?? r.cells[0]).childNodes].find((c) => c.nodeType === 3), range = document.createRange(); range.selectNodeContents(name); return { ends: [parseFloat(a.borderTopLeftRadius), parseFloat(a.borderBottomLeftRadius), parseFloat(z.borderTopRightRadius), parseFloat(z.borderBottomRightRadius)], face: a.backgroundColor, wall: a.boxShadow, logo: i.getAttribute('src').match(/([\w-]+)\.\w+$/)[1], alt: i.alt, before: i.getBoundingClientRect().right <= range.getBoundingClientRect().left, loaded: i.complete && i.naturalWidth > 0, gap: n ? r.cells[0].getBoundingClientRect().top - all[n - 1].cells[0].getBoundingClientRect().bottom : 9 }; }));
    expect(slabs.map((s) => s.logo)).toEqual(['zen', 'dia', 'ardia', 'crest', 'yab', 'icon']);
    for (const s of slabs) { for (const e of s.ends) expect(e).toBeGreaterThanOrEqual(14); expect(s.face).not.toBe('rgba(0, 0, 0, 0)'); expect(s.wall).not.toBe('none'); expect(s).toMatchObject({ alt: '', before: true, loaded: true }); expect(s.gap).toBeGreaterThan(4); }
    // a yes is a solid chip on a wall, in its row's colours turned round; "not stated" is a dashed outline
    expect(await t.locator('tr').nth(3).locator('.yes').first().evaluate((y) => { const s = getComputedStyle(y), td = getComputedStyle(y.closest('td')); return [s.color === td.backgroundColor, s.backgroundColor !== td.backgroundColor, s.boxShadow !== 'none']; })).toEqual([true, true, true]);
    expect(await t.locator('tr.us .yes').first().evaluate((y) => { const s = getComputedStyle(y), td = getComputedStyle(y.closest('td')); return [s.color === td.backgroundColor, s.boxShadow !== 'none']; })).toEqual([true, true]);
    expect(await page.locator('.ns').first().evaluate((n) => getComputedStyle(n).borderTopStyle)).toBe('dashed');
  }
  // every cell still says what it said
  expect(await page.locator('table').first().locator('tr').nth(1).locator('td').allTextContents()).toEqual(['Zen', 'Firefox', 'MacYesWindowsYesLinuxYes', 'iOSNoAndroidNo', 'YesMPL-2.0', 'SpacesProfilesSince version 1.24b.', 'Free']);
  expect(await page.locator('table').first().locator('tr').nth(2).locator('td').allTextContents()).toEqual(['Diaby Arc\'s makers', 'Chromium', 'MacYes Apple siliconWindowsYes 11LinuxNot stated', 'iOSNot statedAndroidNot stated', 'Not stated', 'SpacesPinned tabsFoldersGitHub Live FoldersFavoritesOpen tabsBookmarksHistoryPasswordsCookiesExtensionsSpaces become profiles. No Boosts or Easels.', 'FreePaid plans at $10and $100 a month']);
  expect(await page.locator('table').first().locator('tr').nth(5).locator('td').allTextContents()).toEqual(['YabYet Another Browser', 'WebKit, Chromium optional', 'MacYes macOS 15.4+WindowsNoLinuxNot stated', 'iOSiPhone betaAndroidAndroid alpha', 'YesApache-2.0', 'SpacesPinned tabsFoldersFavoritesOpen tabsSplit viewsBookmarksHistorySign-insPasswordsCardsExtensionsEasels don\'t come over.', 'FreeAI on your Claudeor ChatGPT plan']);
  expect(await page.locator('table').nth(1).locator('tr').nth(1).locator('td').allTextContents()).toEqual(['Zen', 'Yes called Workspaces', 'Yes with Essentials', 'Yes', 'Yes up to 4 pages']);
  expect(await page.locator('table').nth(1).locator('tr').nth(2).locator('td').allTextContents()).toEqual(['Dia', 'Profiles instead. Arc spaces import as profiles.', 'Yes', 'As pinned tab groups, not nested', 'Yes']);
  expect(await page.locator('table').nth(1).locator('tr').nth(4).locator('td').allTextContents()).toEqual(['Crest', 'Yes with Sub-Spaces', 'Yes', 'Yes', 'Yes 2 to 4 pages']);
  // the notes, when another one is the better pick, and where ours fits: a card each
  await expect(by(/^Notes/).locator('.feats > li b')).toHaveText(['Zen', 'Crest', 'Ardia', 'Dia', 'Meridian']);
  await expect(page.getByText('If you want')).toHaveCount(0);
  await expect(by(/^Where another/).locator('.feats > li b')).toHaveText(['Firefox\'s engine', 'Linux', 'Synced tabs', 'On your phone', 'The official route', 'No built-in AI', 'The Mac\'s own engine']);
  // where several browsers each have their own answer, the card says them a line a browser: the name, then its answer
  const who = await by(/^Where another/).locator('.feats dl.who').evaluateAll((ls) => ls.map((l) => { const ts = [...l.querySelectorAll('dt')], ds = [...l.querySelectorAll('dd')], box = (e) => e.getBoundingClientRect(); return { card: l.closest('li').querySelector('b').textContent, names: ts.map((t) => t.textContent), beside: ts.every((t, n) => box(t).right < box(ds[n]).left && box(t).top < box(ds[n]).bottom && box(t).bottom > box(ds[n]).top), lines: ds.every((d, n) => d.textContent.trim() && (!n || box(d).top >= box(ds[n - 1]).bottom)), column: Math.max(...ds.map((d) => box(d).left)) - Math.min(...ds.map((d) => box(d).left)) < 3, bold: ts.every((t) => +getComputedStyle(t).fontWeight >= 700), inside: ds.every((d) => box(d).right <= box(l.closest('li')).right) }; }));
  expect(who).toEqual([
    { card: 'Synced tabs', names: ['Zen', 'Dia', 'Crest', 'Yab', 'Meridian'], beside: true, lines: true, column: true, bold: true, inside: true },
    { card: 'On your phone', names: ['Crest', 'Yab', 'Ardia', 'Meridian'], beside: true, lines: true, column: true, bold: true, inside: true },
  ]);
  await expect(by(/^Where Meridian/).locator('.feats > li b')).toHaveText(['Boosts come across', 'Arc\'s small features', 'Import on Windows', 'AI coding agents']);
  // each of ours has a drawing of its own before the title, in the title's colour
  const drawn = await by(/^Where Meridian/).locator('.feats > li').evaluateAll((ls) => ls.map((l) => { const b = l.querySelector('b'), i = getComputedStyle(b, '::before'); return [l.className, /^url\("data:image\/svg/.test(i.maskImage || i.webkitMaskImage), i.backgroundColor === getComputedStyle(b).color, parseFloat(i.width) > 15]; }));
  expect(drawn).toEqual(['i-bolt', 'i-star', 'i-box', 'i-ask'].map((c) => [c, true, true, true]));
  expect(new Set(await by(/^Where Meridian/).locator('.feats > li b').evaluateAll((bs) => bs.map((b) => getComputedStyle(b, '::before').maskImage || getComputedStyle(b, '::before').webkitMaskImage))).size).toBe(4);
  expect(await by(/^Where Meridian/).locator('.feats a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../import-from-arc/', '../windows/', '../developers/']);
  await expect(by(/^Where Meridian/).locator('.ask')).toHaveText('Leaving Arc soon?');
  expect(await by(/^Where Meridian/).locator('.links a').evaluateAll((as) => as.map((a) => [a.textContent, a.getAttribute('href')]))).toEqual([['What happens on December 22', '../arc-shutdown/'], ['Back up your Arc data', '../back-up-arc/']]);
  expect(await page.locator('main .tx > ul:not([class])').count()).toBe(0);
  // on a phone the tables scroll inside their cards and nothing else runs off the side
  const phone = await open('docs/arc-alternatives/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await phone.locator('.tablewrap').evaluateAll((ws) => ws.every((w) => w.scrollWidth > w.clientWidth && w.getBoundingClientRect().right <= innerWidth))).toBe(true);
  // scrolled sideways, the names stay at the card's left edge
  expect(await phone.locator('.tablewrap').first().evaluate((w) => { w.scrollLeft = 260; const c = w.querySelector('tr:nth-child(3) td'), r = c.getBoundingClientRect(), o = w.getBoundingClientRect(); return [w.scrollLeft > 200, Math.round(r.left - o.left) <= 12, getComputedStyle(c).backgroundColor !== 'rgba(0, 0, 0, 0)']; })).toEqual([true, true, true]);
});

test('the comparison guide\'s cards carry the icons of the browsers they are about, before the title', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/arc-alternatives/index.html');
  const by = (re) => page.locator('main > .space').filter({ has: page.locator('h2', { hasText: re }) });
  const logos = (re) => by(re).locator('.feats > li').evaluateAll((ls) => ls.map((l) => [l.querySelector('b').textContent, [...l.querySelectorAll('b img.logo')].map((i) => i.getAttribute('src').match(/([\w-]+)\.\w+$/)[1])]));
  expect(await logos(/^Notes/)).toEqual([['Zen', ['zen']], ['Crest', ['crest']], ['Ardia', ['ardia']], ['Dia', ['dia']], ['Meridian', ['icon']]]);
  expect(await logos(/^Where another/)).toEqual([['Firefox\'s engine', ['zen']], ['Linux', ['zen', 'ardia']], ['Synced tabs', ['zen', 'dia', 'crest', 'yab']], ['On your phone', ['crest', 'yab', 'ardia']], ['The official route', ['dia']], ['No built-in AI', ['ardia']], ['The Mac\'s own engine', ['yab']]]);
  // each is there, as tall as the title's letters, to its left on its line, and says nothing to a screen reader
  const imgs = await page.locator('.feats b img.logo').evaluateAll((is) => Promise.all(is.map(async (i) => { await i.decode(); const r = i.getBoundingClientRect(), b = i.closest('b'), s = parseFloat(getComputedStyle(b).fontSize), range = document.createRange(); range.selectNodeContents(b.lastChild); const t = range.getBoundingClientRect(); return { loaded: i.naturalWidth > 0, alt: i.getAttribute('alt'), size: i.offsetWidth / s, square: i.offsetWidth === i.offsetHeight, left: r.right <= t.left + 1, line: r.top < t.bottom && r.bottom > t.top, round: parseFloat(getComputedStyle(i).borderRadius) > 2, wall: getComputedStyle(i).boxShadow }; })));
  expect(imgs).toHaveLength(18);
  for (const i of imgs) expect(i).toMatchObject({ loaded: true, alt: '', square: true, left: true, line: true, round: true });
  for (const i of imgs) { expect(i.size).toBeGreaterThan(1); expect(i.size).toBeLessThan(1.4); }
  // several lie one over the next, so the title keeps its line
  expect(await by(/^Where another/).locator('.feats > li').nth(2).locator('img.logo').evaluateAll((is) => is.map((i) => i.getBoundingClientRect()).every((r, n, rs) => n === 0 || (r.left < rs[n - 1].right && r.left > rs[n - 1].left)))).toBe(true);
});

test('the comparison guide\'s hero: the arc is six lanes, one a browser, that arrive together; a lane pointed at shows its name', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('docs/arc-alternatives/index.html');
  const fig = page.locator('.arc .fig.lanes');
  await expect(fig).toHaveAttribute('aria-hidden', 'true');
  // the lanes stand in for the one rail
  await expect(page.locator('.arc > svg')).toBeHidden();
  const lanes = await fig.locator('g').evaluateAll((gs) => gs.map((g) => { const f = getComputedStyle(g.querySelector('.f')), w = getComputedStyle(g.querySelector('.w')), a = g.querySelector('.f').getAnimations()[0].effect.getComputedTiming(), run = g.querySelector('.run').getAnimations()[0]; return { face: f.stroke, wall: w.stroke, ends: Math.round(a.delay + a.duration), starts: Math.round(a.delay), lap: [run.animationName, run.effect.getComputedTiming().delay, run.effect.getComputedTiming().duration, run.effect.getComputedTiming().iterations] }; }));
  expect(lanes).toHaveLength(6);
  expect(new Set(lanes.map((l) => l.face)).size).toBe(6);
  for (const l of lanes) expect(l.wall).not.toBe(l.face);
  // the outer lane is the arc's own colour, the title's
  expect(lanes[0].face).toBe(await page.locator('h1.fit').evaluate((h) => getComputedStyle(h).color));
  // they set off one after another and arrive together
  expect(lanes.map((l) => l.starts)).toEqual([...lanes.map((l) => l.starts)].sort((a, b) => a - b));
  expect(new Set(lanes.map((l) => l.starts)).size).toBe(6);
  expect(new Set(lanes.map((l) => l.ends)).size).toBe(1);
  // then a light runs each lane, all six abreast, for ever
  expect(new Set(lanes.map((l) => JSON.stringify(l.lap))).size).toBe(1);
  expect(lanes[0].lap[0]).toBe('lap');
  expect(lanes[0].lap[3]).toBe(Infinity);
  // no name shows until a lane is pointed at
  const names = fig.locator('li i');
  await expect(fig.locator('li')).toHaveCount(1);
  await expect(names).toHaveText(['Meridian', 'Zen', 'Dia', 'Ardia', 'Crest', 'Yab']);
  // (ours, then the table's rows in their order)
  expect(await page.locator('main table').first().locator('tr td:first-child').evaluateAll((cs) => cs.map((c) => [...(c.querySelector('a') ?? c).childNodes].find((n) => n.nodeType === 3).textContent.trim()))).toEqual(['Zen', 'Dia', 'Ardia', 'Crest', 'Yab', 'Meridian']);
  // one tile carries them all, a row each: the browser's own icon, then its name
  expect(await names.locator('img').evaluateAll((is) => Promise.all(is.map(async (i) => { await i.decode(); return [i.getAttribute('src').match(/([\w-]+)\.\w+$/)[1], i.alt, i.naturalWidth > 0]; })))).toEqual(['icon', 'zen', 'dia', 'ardia', 'crest', 'yab'].map((n) => [n, '', true]));
  // where the tile stands (its bead, on the lane), whether it is up, and the row in its window
  const shown = () => fig.locator('li').evaluateAll((ls) => ls.filter((l) => getComputedStyle(l.querySelector('span')).opacity === '1').map((l) => {
    const r = l.getBoundingClientRect(), s = l.querySelector('span'), t = s.getBoundingClientRect(), w = l.querySelector('b').getBoundingClientRect();
    const rows = [...l.querySelectorAll('i')].filter((i) => Math.abs(i.getBoundingClientRect().top - w.top) < 1);
    const em = rows[0]?.querySelector('em'), i = em?.querySelector('img').getBoundingClientRect(), words = document.createRange();
    if (em) words.selectNodeContents(em);
    const n = words.getBoundingClientRect();
    return { name: rows.map((x) => x.textContent).join(), x: r.left, y: r.top, over: t.bottom <= r.top, mid: Math.abs(t.left + t.width / 2 - r.left) < 3, icon: !!i && i.left >= t.left && i.right < t.left + t.width / 2, fits: n.left >= t.left && n.right <= t.right && t.width - n.width < 1.3 * parseFloat(getComputedStyle(s).fontSize), colour: getComputedStyle(s).backgroundColor, bead: getComputedStyle(l, '::before').opacity };
  }));
  await page.evaluate(() => document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).forEach((a) => a.finish()));
  expect(await shown()).toEqual([]);
  // the pointer on a lane: that lane's name, its bead on the lane near the pointer, its tile over the bead
  const arc = await page.locator('.arc').boundingBox();
  const on = (deg, lane) => { const r = arc.width * (528.5 - 21 * lane) / 1100, t = deg * Math.PI / 180; return [arc.x + arc.width / 2 + r * Math.sin(t), arc.y + arc.height - r * Math.cos(t)]; };
  for (const [deg, lane, name] of [[-35, 2, 'Dia'], [0, 0, 'Meridian'], [62, 5, 'Yab'], [-70, 3, 'Ardia'], [25, 1, 'Zen'], [43, 4, 'Crest']]) {
    const [x, y] = on(deg, lane);
    await page.mouse.move(x, y);
    // (it glides there along the bend and springs up: wait for it to settle)
    // the bead is under the pointer itself, at any angle: nothing snaps it to a step
    await expect.poll(async () => (await shown()).map((s) => [s.name, Math.hypot(s.x - x, s.y - y) < 4, s.over, s.mid, s.icon, s.fits, s.colour, s.bead]), `${name} at ${deg}`).toEqual([[name, true, true, true, true, true, lanes[lane].face, '1']]);
    // the lane pointed at stays whole and the others step back
    expect(await fig.locator('g .f').evaluateAll((fs) => fs.map((f) => parseFloat(getComputedStyle(f).opacity) < 1))).toEqual(lanes.map((_, n) => n !== lane));
  }
  // the name moves along the bend with the pointer: its angle is a property, eased a little so it trails
  const angle = () => fig.locator('ul').evaluate((el) => Math.round(parseFloat(getComputedStyle(el).getPropertyValue('--a')) * 10) / 10);
  expect(await fig.locator('ul').evaluate((el) => [getComputedStyle(el).transitionProperty, parseFloat(getComputedStyle(el).transitionDuration) > 0.05])).toEqual(['--a, --ln, --lf, --tc', true]);
  expect(await angle()).toBe(43);
  // along a lane it follows every move, however small
  const [bx] = on(43, 4), [cx, cy] = on(44.3, 4);
  await page.mouse.move(cx, cy);
  await expect.poll(async () => (await shown()).map((s) => Math.round(s.x - bx))).toEqual([Math.round(cx - bx)]);
  expect(Math.round(cx - bx)).toBeGreaterThan(5);
  expect(await angle()).toBe(44.3);
  // From lane to lane the tile stays up: nothing fades or springs up a second time. The tile
  // itself goes over: its lane, a quick lead for it to lean after, and its colour all ease.
  // (transitionrun, not a look at what runs now: the lead is over in 140 ms)
  await fig.locator('ul').evaluate((el) => { window.ran = []; el.addEventListener('transitionrun', (e) => window.ran.push(`${e.target.localName}${e.pseudoElement} ${e.propertyName}`)); });
  const ran = () => page.evaluate(() => [...new Set(window.ran.splice(0))].sort());
  await page.mouse.move(...on(43, 1));
  await expect.poll(async () => (await shown()).map((s) => [s.name, s.fits, s.colour])).toEqual([['Zen', true, lanes[1].face]]);
  // (the rows' widths ease too: the plate grows or shrinks to the new name)
  expect(await ran()).toEqual(['i grid-template-columns', 'ul --a', 'ul --lf', 'ul --ln', 'ul --tc']);
  expect(await fig.locator('ul').evaluate((el) => getComputedStyle(el).transitionDuration.split(', ').map(parseFloat).every((d) => d > 0.1))).toBe(true);
  // off the lanes it goes, where it stood
  await page.mouse.move(arc.x + arc.width / 2, arc.y + arc.height * 0.6);
  await expect.poll(shown).toEqual([]);
  // (nothing is put back later, so nothing can be late: a tile coming up is never where it last stood)
  expect(await fig.locator('ul').evaluate((el) => [el.dataset.n, getComputedStyle(el).getPropertyValue('--ln'), getComputedStyle(el).transitionDelay.split(', ').every((d) => parseFloat(d) === 0)])).toEqual(['1', '1', true]);
  expect(await angle()).toBe(43);
  // onto a lane from nowhere it is there at once, on that lane with that name: no way over to see
  await ran();
  await page.mouse.move(...on(-25, 3));
  expect(await fig.locator('ul').evaluate((el) => ['--ln', '--lf'].map((p) => getComputedStyle(el).getPropertyValue(p)))).toEqual(['3', '3']);
  expect(await angle()).toBe(-25);
  await expect.poll(async () => (await shown()).map((s) => [s.name, s.fits, s.colour])).toEqual([['Ardia', true, lanes[3].face]]);
  expect((await ran()).filter((r) => !/^(span|img|li::before|li::after) (opacity|transform|scale)$/.test(r))).toEqual([]);
  await page.mouse.move(arc.x + arc.width / 2, arc.y + arc.height * 0.6);
  await expect.poll(shown).toEqual([]);
  expect(await fig.locator('g .f').evaluateAll((fs) => fs.every((f) => getComputedStyle(f).opacity === '1'))).toBe(true);
  // with reduced motion the lanes are whole and no light runs
  const still = await open('docs/arc-alternatives/index.html', { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  expect(await still.locator('.lanes .f').evaluateAll((ps) => ps.map((p) => parseFloat(getComputedStyle(p).strokeDashoffset)))).toEqual([0, 0, 0, 0, 0, 0]);
  expect(await still.locator('.lanes .run').evaluateAll((ps) => ps.every((p) => p.getAnimations().length === 0 && getComputedStyle(p).display === 'none'))).toBe(true);
  // on a phone it stays inside the page
  const phone = await open('docs/arc-alternatives/index.html', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
