// More on the connected scenes (docs/index.html): what the copies look like where they start, and what
// the page is left with when they hand back.
import { test, expect } from './fixtures.mjs';
import { landed, goTo, crossY, inFlight, ended } from './scene-helpers.mjs';

const URL = 'docs/index.html';
const BIG = { viewport: { width: 1280, height: 800 } };
test.describe.configure({ timeout: 90000 });

async function load(open) {
  const page = await open(URL, BIG);
  await landed(page);
  return page;
}

// Every shown holder that clips a strip out of its copy: the holder's width and the copy's.
const cuts = (page) => page.evaluate(() => [...document.querySelectorAll('.lkw > div')]
  .filter((h) => h.style.overflow === 'hidden' && h.querySelector('.lk-c'))
  .map((h) => [parseFloat(h.style.width), parseFloat(h.querySelector('.lk-c').style.width)]));

test('a part paired with one other is flown whole, never as a strip of one', async ({ open }) => {
  const page = await load(open);
  for (let k = 0; k < 7; k++) {
    await goTo(page, k, .5);
    await inFlight(page);
    for (const [holder, copy] of await cuts(page)) expect(holder, `crossing ${k}`).toBeLessThan(copy - 1);
  }
});

// Inline `position` of every element in Download, by index.
const positions = (page) => page.evaluate(() => [...document.querySelectorAll('#install, #install *')].map((e) => e.style.position).join(','));

test('a crossing gives each part back its own inline position', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 6, 0);
  await ended(page);
  const before = await positions(page);
  await goTo(page, 6, .5);
  await inFlight(page);
  // Download's heading has no position of its own: the page makes it relative to measure it
  expect(await page.evaluate(() => document.querySelector('#install h2').style.position)).toBe('relative');
  await goTo(page, 6, 0);
  await ended(page);
  expect(await positions(page)).toBe(before);
});

// Per part of Download with no position of its own: how far its copy lies from it, in px.
const offsets = (page) => page.evaluate(() => Object.fromEntries(['fit', 'say', 'tabs', 'cta', 'brew', 'real'].map((cls) => {
  const el = [...document.querySelectorAll('#install .' + cls)].find((e) => e.offsetWidth && !e.closest('[hidden]'));
  const h = [...document.querySelectorAll('.lkw > div')].find((e) => e.style.display !== 'none' && e.querySelector('.lk-c.' + cls));
  if (!h) return [cls, null];
  const a = h.getBoundingClientRect(), b = el.getBoundingClientRect();
  return [cls, Math.round(Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height)))];
})));

test('parts with no position of their own: their copies arrive on them', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 6, .5);
  await inFlight(page);
  await goTo(page, 6, .99);
  // (up to 2px off: .tabs and .brew have a 2px border, and a copy is placed by its part's padding box)
  const want = { fit: 0, say: 0, tabs: 2, cta: 0, brew: 2, real: 0 };
  await expect.poll(async () => Object.entries(await offsets(page)).every(([k, d]) => d !== null && d <= want[k] + 1), { timeout: 15000 }).toBe(true);
});

// After the import the finished window is drawn flat in #imp .flat2d, outside the scene, sides included.
test('after the import, both crossings at the import hide the whole flat window, its sides too', async ({ open }) => {
  const page = await load(open);
  await page.evaluate(() => document.querySelector('#imp').scrollIntoView({ behavior: 'instant' }));
  await page.locator('#imp .btn').click();
  await expect(page.locator('#imp .flat2d')).toHaveCount(1, { timeout: 15000 });
  for (const k of [1, 2]) {
    await goTo(page, k, 0);
    await ended(page);
    await goTo(page, k, .5);
    await inFlight(page);
    const shown = await page.evaluate(() => [...document.querySelectorAll('#imp .flat2d > *')].filter((e) => getComputedStyle(e).opacity !== '0').length);
    expect(shown, `crossing ${k}`).toBe(0);
  }
});

// Opened at the top, every crossing has been seen at rest at its start.
test('from rest at its start, a jump to 70% of a crossing starts from the first scene', async ({ open }) => {
  const page = await load(open);
  const y = await crossY(page, 3, .7);
  await page.evaluate((y) => {
    window.__shown = {};
    const tick = () => {
      for (const h of document.querySelectorAll('.lkw > div')) {
        const c = h.style.display !== 'none' && h.querySelector('.lk-c');
        if (c) for (const k of c.classList) window.__shown[k] = true;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    scrollTo({ top: y, behavior: 'instant' });
  }, y);
  await inFlight(page);
  // Today's tray is the first scene's
  await expect.poll(() => page.evaluate(() => !!window.__shown.tray)).toBe(true);
});

// The import button is a puck: its side is a stack of discs standing under its face. A flat copy cannot
// show them, so in flight the button was a thin disc that grew a side only when the real one took over.
// (.68 and .32: well into the flight, where every other part is a slab a few pixels deep)
for (const [name, k, r] of [['arriving from the spaces', 1, .68], ['leaving for Today', 2, .32]]) {
  test(`the import button flies as a puck (${name}): its side is as deep as the real one's, in its colour`, async ({ open }) => {
    const page = await load(open);
    // the real button, at rest: how far its lowest disc shows below its face, as a share of its width
    // (with no crossing in flight: a part hidden for its copy is flattened, discs and all)
    await goTo(page, 1, 1);
    await ended(page);
    const real = await page.evaluate(() => {
      const b = document.querySelector('#imp .btn'), s = [...b.querySelectorAll(':scope > s')].pop();
      const rb = b.getBoundingClientRect(), rs = s.getBoundingClientRect();
      return { depth: Math.hypot(rs.left - rb.left, rs.top - rb.top) / rb.width, colour: getComputedStyle(s).backgroundColor, face: getComputedStyle(b).backgroundColor };
    });
    expect(real.depth).toBeGreaterThan(.1);
    await goTo(page, k, r);
    await inFlight(page);
    // its copy, once it is drawn as the button: the six layers under it are its side
    const copy = () => page.evaluate(() => {
      const h = [...document.querySelectorAll('.lkw > div')].find((e) => e.style.display !== 'none' && e.querySelector('button.lk-c.btn'));
      if (!h) return null;
      const walls = []; for (let e = h.previousElementSibling; e && !e.children.length && walls.length < 6; e = e.previousElementSibling) walls.push(e);
      const rh = h.getBoundingClientRect(), far = walls.map((w) => { const rw = w.getBoundingClientRect(); return Math.hypot(rw.left - rh.left, rw.top - rh.top); });
      return { depth: Math.max(...far) / rh.width, colour: walls[0].style.background, shown: walls.every((w) => w.style.display !== 'none'), discs: h.querySelectorAll('button.lk-c.btn > s').length };
    });
    await expect.poll(async () => (await copy())?.shown, { timeout: 15000 }).toBe(true);
    const seen = await copy();
    // (it was a slab a few pixels deep, a third of the real side at most)
    expect(seen.depth).toBeGreaterThan(real.depth * .85);
    expect(seen.depth).toBeLessThan(real.depth * 1.15);
    expect(seen.colour).toBe(real.colour);
    // the discs themselves are left out of the copy: lying flat on its face, they painted it their colour
    expect(seen.discs).toBe(0);
  });
}

// A copy is a flat redrawing of a part that stands in 3D, so the two never match to the pixel. Swapped
// in one frame, every side wall and line of text is seen to change. The hand-over is a dissolve: the
// copies come in over the real scene, and only then does the real scene go out under them.
// Per frame: how solid `part` is drawn (with its scene), how solid the copies are, and the frame's time.
const dissolve = (page, part) => page.evaluate((part) => {
  window.__d = [];
  // (a part of a 3D scene is faded by the box round its scene; a flat part, as in Download, by itself)
  const el = document.querySelector(part), scene = el.closest('.scene'), layer = document.querySelector('.lkw');
  cancelAnimationFrame(window.__dt);
  const tick = (now) => {
    window.__d.push([+getComputedStyle(el).opacity * (scene ? +getComputedStyle(scene.parentElement).opacity : 1), layer.children.length ? +getComputedStyle(layer).opacity : 0, now]);
    window.__dt = requestAnimationFrame(tick);
  };
  window.__dt = requestAnimationFrame(tick);
}, part);
// Scrolled as a hand does it, a little at a time: a jump (a link, a reload) is not handed over at all.
async function wheelTo(page, to) {
  await page.mouse.move(640, 400);
  for (let y = await page.evaluate(() => scrollY); y !== to;) {
    const by = Math.max(-40, Math.min(40, to - y));
    y += by;
    await page.mouse.wheel(0, by);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
  }
}
function seamless(log) {
  log.forEach(([real, copies, at], n) => {
    // never both half-there: the sky would show through the scene
    expect(Math.max(real, copies), `frame ${n}: real ${real}, copies ${copies}`).toBeGreaterThan(.999);
    if (!n) return;
    const [r0, c0, t0] = log[n - 1], most = .05 + 20 * (at - t0) / 1000;
    expect(Math.abs(real - r0), `frame ${n}: the real part went from ${r0} to ${real} in ${at - t0}ms`).toBeLessThan(most);
    expect(Math.abs(copies - c0), `frame ${n}: the copies went from ${c0} to ${copies} in ${at - t0}ms`).toBeLessThan(most);
  });
}
for (const [name, k, part, from, to] of [['the split view, left for the AI window', 4, '#spl #pl', 0, .2], ['the AI window, left backwards for the split view', 4, '#aiw #aipg', 1, .8], ['Download, left backwards for the vault', 6, '#install .panel .cta', 1, .8]]) {
  test(`${name}, dissolves into its copies, and out of them on the way back`, async ({ open }) => {
    const page = await load(open);
    await goTo(page, k, from);
    await ended(page);
    await dissolve(page, part);
    await wheelTo(page, await crossY(page, k, to));
    await inFlight(page);
    await expect.poll(() => page.evaluate(() => window.__d.at(-1).slice(0, 2))).toEqual([0, 1]);
    let log = await page.evaluate(() => window.__d);
    expect(log[0].slice(0, 2)).toEqual([1, 0]);
    seamless(log);
    // and back: the real scene comes in under the copies before they go
    await dissolve(page, part);
    await wheelTo(page, await crossY(page, k, from));
    await ended(page);
    await expect.poll(() => page.evaluate(() => window.__d.at(-1).slice(0, 2))).toEqual([1, 0]);
    log = await page.evaluate(() => window.__d);
    expect(log[0].slice(0, 2)).toEqual([0, 1]);
    seamless(log);
  });
}

// A hard flick carries the page past where a pinned scene lets go while the scene is still being handed
// over. Its copies stay on it for as long as it shows; held where it was pinned, they are a second window.
for (const [name, part, from, to] of [['left for the next', '#spl .scene > .base', 0, .14], ['left backwards', '#aiw .scene > .base', 1, .86]]) {
  test(`a flick lets go of a pinned scene (${name}) mid hand-over: its copies stay on it while it shows`, async ({ open }) => {
    const page = await load(open);
    await goTo(page, 4, from);
    await ended(page);
    const y = await crossY(page, 4, to);
    const seen = await page.evaluate(([part, y]) => new Promise((done) => {
      const el = document.querySelector(part), wrap = el.closest('.scene').parentElement;
      const mid = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
      const rest = mid(el), out = { rest, both: 0, moved: 0, apart: 0 };
      scrollTo({ top: y, behavior: 'instant' });
      const tick = () => {
        const copy = [...document.querySelectorAll('.lkw > div')].find((h) => h.style.display !== 'none' && h.querySelector('.lk-c.base'));
        const solid = el.classList.contains('lk-hide') ? 0 : +getComputedStyle(wrap).opacity;
        if (copy && !solid) return done(out);
        if (copy) {
          out.both++;
          out.moved = Math.max(out.moved, Math.abs(mid(el) - rest));
          out.apart = Math.max(out.apart, Math.abs(mid(copy.querySelector('.lk-c')) - mid(el)) * solid);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }), [part, y]);
    // the scene was let go while it still showed under its copies (seen in at least one frame: how many
    // frames the fade lasts depends on the machine, not on the page)
    expect(seen.both).toBeGreaterThan(0);
    expect(seen.moved).toBeGreaterThan(30);
    expect(seen.apart).toBeLessThan(2);
    // Once it is gone, they ease over to where the scene was pinned.
    await expect.poll(() => page.evaluate((rest) => {
      const copy = [...document.querySelectorAll('.lkw > div')].find((h) => h.style.display !== 'none' && h.querySelector('.lk-c.base'));
      const r = copy.querySelector('.lk-c').getBoundingClientRect();
      return Math.abs(r.top + r.height / 2 - rest);
    }, seen.rest), { timeout: 15000 }).toBeLessThan(15);
  });
}

// The hero's copies keep the little scrolling done before they take over. After a jump far into the
// crossing that is most of a screen, and the window would start its break-up from above its place.
test('after a jump from the top into crossing 0, the hero window comes apart where it stood', async ({ open }) => {
  const page = await load(open);
  await page.mouse.move(640, 400);
  const plateY = () => page.evaluate(() => { const r = document.querySelector('#asm .pl').getBoundingClientRect(); return r.top + r.height / 2; });
  // at rest first: the window leans after the pointer for a moment
  let last = null, rest = null;
  await expect.poll(async () => { [last, rest] = [rest, await plateY()]; return rest === last; }, { intervals: [300], timeout: 15000 }).toBe(true);
  const y = await crossY(page, 0, .5);
  // where the plate's copy is drawn on the first frame it is shown
  const first = await page.evaluate((y) => new Promise((done) => {
    const tick = () => {
      const copy = [...document.querySelectorAll('.lkw > div')].find((h) => h.style.display !== 'none' && h.querySelector('.lk-c.pl'));
      if (!copy) return requestAnimationFrame(tick);
      const r = copy.querySelector('.lk-c').getBoundingClientRect();
      done(r.top + r.height / 2);
    };
    requestAnimationFrame(tick);
    scrollTo({ top: y, behavior: 'instant' });
  }), y);
  // (carried along with the page it would be drawn `y` higher, over 150px)
  expect(y).toBeGreaterThan(150);
  expect(Math.abs(first - rest)).toBeLessThan(12);
});

// The next scene can change while it is still far off (it wakes as it comes into view). The copies are
// taken again just before the first part changes face, so they fly as it looks by then.
test('a scene that changes after its crossing starts is flown as it looks by mid-way', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 0, 0);
  await ended(page);
  // one of the spaces scene's two sidebars, marked (its copies carry the mark too)
  await page.evaluate(() => [...document.querySelectorAll('#swp .sb')].filter((e) => getComputedStyle(e).visibility !== 'hidden')[1].setAttribute('data-mark', ''));
  const marked = () => page.evaluate(() => document.querySelectorAll('.lkw [data-mark]').length);
  await goTo(page, 0, .1);
  await inFlight(page);
  expect(await marked()).toBeGreaterThan(0);
  // it goes before any part has changed
  await page.evaluate(() => document.querySelector('#swp [data-mark]').style.setProperty('visibility', 'hidden', 'important'));
  await goTo(page, 0, .6);
  await expect.poll(marked, { timeout: 15000 }).toBe(0);
  await inFlight(page);
});

// The copies are handed back only once each has glided all the way onto its part: handed back short,
// the real part would be seen to hop into place.
test('at the end of a crossing the copies hand back right on their parts', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 6, .5);
  await inFlight(page);
  // Per frame, where the copy of Download's heading is drawn; once the copies are gone, how far the last
  // one drawn lay from the heading.
  const off = page.evaluate(() => new Promise((done) => {
    let last = null;
    const tick = () => {
      const h = [...document.querySelectorAll('.lkw > div')].find((e) => e.style.display !== 'none' && e.querySelector('.lk-c.fit'));
      if (h) last = h.getBoundingClientRect();
      if (!document.querySelector('.lkw').children.length && last) {
        const b = document.querySelector('#install h2').getBoundingClientRect();
        return done(Math.max(Math.abs(last.left - b.left), Math.abs(last.top - b.top), Math.abs(last.width - b.width), Math.abs(last.height - b.height)));
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  await goTo(page, 6, 1);
  expect(await off).toBeLessThan(1);
});

// A copy's six side walls are made just before its holder. The spaces scene's floor plate draws its side
// as its face darkened by a filter, so the copy's walls are that darker colour too.
test('a copy\'s sides are its part\'s face darkened the way the real side is', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 0, 0);
  await ended(page);
  const br = await page.evaluate(() => {
    const pl = document.querySelector('#swp .pl');
    pl.setAttribute('data-mark', '');
    return +getComputedStyle(pl, '::after').filter.match(/brightness\(([\d.]+)\)/)[1];
  });
  expect(br).toBeLessThan(1);
  await goTo(page, 0, .5);
  await inFlight(page);
  // its face and its walls, as 0-255 channels (the browser gives the mix as color(srgb …))
  const found = await page.evaluate(() => {
    const rgb = (c) => { const m = c.match(/rgb\(([^)]+)\)/); if (m) return m[1].split(/,\s*/).map(Number); return c.match(/color\(srgb ([^)]+)\)/)[1].split(' ').slice(0, 3).map((v) => v * 255); };
    const h = [...document.querySelectorAll('.lkw > div')].find((e) => e.querySelector('.lk-c[data-mark]'));
    const w = [];
    for (let e = h.previousElementSibling; w.length < 6; e = e.previousElementSibling) w.push(rgb(getComputedStyle(e).backgroundColor));
    return { face: rgb(getComputedStyle(document.querySelector('#swp .pl')).backgroundColor), walls: w };
  });
  for (const w of found.walls) for (let i = 0; i < 3; i++) expect(Math.abs(w[i] - found.face[i] * br)).toBeLessThan(2);
});

// The valuables with nothing to turn into in Download ride inside the box: none is left behind.
test('every valuable in the vault flies, the ones without a partner inside the box', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 6, 0);
  await ended(page);
  const things = await page.evaluate(() => [...document.querySelectorAll('#pvw .it')].filter((e) => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').length);
  expect(things).toBeGreaterThan(3);
  await goTo(page, 6, .5);
  await inFlight(page);
  expect(await page.evaluate(() => document.querySelectorAll('.lkw .lk-c.it').length)).toBe(things);
});

// Shown copies' boxes on screen, by the class their part has (`cls`) or not.
const boxes = (page) => page.evaluate(() => [...document.querySelectorAll('.lkw > div')]
  .filter((h) => h.style.display !== 'none' && h.querySelector('.lk-c'))
  .map((h) => { const r = h.getBoundingClientRect(); return { cls: [...h.querySelector('.lk-c').classList], x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; }));

test('Today into the split view: the tray lies under the hand of cards', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 3, .5);
  await inFlight(page);
  await expect.poll(async () => {
    const all = await boxes(page), tray = all.filter((b) => b.cls.includes('tray') || b.cls.includes('base'));
    if (tray.length !== 1) return false;
    return all.filter((b) => b !== tray[0]).every((b) => b.y < tray[0].y - 100);
  }, { timeout: 15000 }).toBe(true);
});

test('after the import, its page comes to the middle of the screen before it turns into Today', async ({ open }) => {
  const page = await load(open);
  await page.evaluate(() => document.querySelector('#imp').scrollIntoView({ behavior: 'instant' }));
  await page.locator('#imp .btn').click();
  await expect(page.locator('#imp .flat2d')).toHaveCount(1, { timeout: 15000 });
  await goTo(page, 2, 0);
  await ended(page);
  // the scene has come apart, and no part has set off yet
  await goTo(page, 2, .32);
  // the page is held at the middle of the screen (640, 396 at 1280x800), with the rest ringed round it
  await expect.poll(async () => {
    const p = (await boxes(page)).find((b) => b.cls.includes('fpage'));
    return !!p && Math.abs(p.x - 640) < 15 && Math.abs(p.y - 396) < 15;
  }, { timeout: 15000 }).toBe(true);
});

// Where two pieces cut from one part meet, their corners square up (--lkj goes to 0) as they join.
test('the two halves of the AI page square their inner corners as they join', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 4, .5);
  await inFlight(page);
  const joins = () => page.evaluate(() => [...document.querySelectorAll('.lkw > div')]
    .filter((h) => h.style.overflow === 'hidden' && h.querySelector('.lk-c.pp')).map((h) => h.style.getPropertyValue('--lkj')));
  await goTo(page, 4, .985);
  await expect.poll(joins, { timeout: 15000 }).toEqual(['0.000', '0.000']);
});

// The split view becomes the AI window: its two pages open like wings, turn into the two halves of the one
// page while they are wide apart, and clap shut. Shut, they are one page: the right half starts exactly
// where the left one ends, at the same size and tilt, with no rounding left at the seam.
// Per half (left first): its matrix on screen, its width before the matrix, and --lkj.
const halves = (page) => page.evaluate(() => [...document.querySelectorAll('.lkw > div')]
  .filter((h) => h.style.overflow === 'hidden' && h.style.display !== 'none' && h.querySelector('.lk-c.pp'))
  .map((h) => { const m = new DOMMatrix(getComputedStyle(h).transform); return { m: [m.a, m.b, m.c, m.d, m.e, m.f], w: parseFloat(h.style.width), join: +h.style.getPropertyValue('--lkj') }; })
  .sort((p, q) => p.m[4] - q.m[4]));
test('split view into the AI window: the two halves clap shut into one seamless page', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 4, .3);
  await inFlight(page);
  await goTo(page, 4, .66);
  // how far the right half is from where the left one ends, and how unlike the two are in size and tilt
  const seam = async () => {
    const h = await halves(page);
    if (h.length !== 2) return null;
    const [l, r] = h;
    return { gap: Math.hypot(r.m[4] - (l.m[4] + l.m[0] * l.w), r.m[5] - (l.m[5] + l.m[1] * l.w)), unlike: Math.max(...[0, 1, 2, 3].map((k) => Math.abs(l.m[k] - r.m[k]))), join: Math.max(l.join, r.join) };
  };
  await expect.poll(async () => { const s = await seam(); return s && s.gap < 1 && s.unlike < .004 && s.join < .01; }, { timeout: 15000 }).toBe(true);
  // and it stays one page all the way into the AI window: sampled every frame while it settles there
  const y = await crossY(page, 4, .95);
  const worst = await page.evaluate((y) => new Promise((done) => {
    scrollTo({ top: y, behavior: 'instant' });
    let n = 0, worst = 0, last = '', same = 0;
    const tick = () => {
      const hs = [...document.querySelectorAll('.lkw > div')].filter((h) => h.style.overflow === 'hidden' && h.style.display !== 'none' && h.querySelector('.lk-c.pp'))
        .map((h) => { const m = new DOMMatrix(getComputedStyle(h).transform); return [m.a, m.b, m.e, m.f, parseFloat(h.style.width)]; }).sort((p, q) => p[2] - q[2]);
      if (hs.length === 2) worst = Math.max(worst, Math.hypot(hs[1][2] - (hs[0][2] + hs[0][0] * hs[0][4]), hs[1][3] - (hs[0][3] + hs[0][1] * hs[0][4])));
      const now = JSON.stringify(hs.map((h) => h.map(Math.round)));
      same = now === last ? same + 1 : 0; last = now;
      if (same > 30 || ++n > 900) done(worst); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), y);
  // (sprung, tipped and lifted each by itself, the halves stood up to 40px apart on the way)
  expect(worst).toBeLessThan(1.5);
});

// One page torn in two: both halves appear at the same moment. One after the other, half a page hangs
// beside a page of the split view.
test('split view into the AI window: both pages turn into their halves in the same frame', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 4, .3);
  await inFlight(page);
  const y = await crossY(page, 4, .66);
  const first = await page.evaluate((y) => new Promise((done) => {
    scrollTo({ top: y, behavior: 'instant' });
    let n = 0;
    const tick = () => {
      n++;
      const shown = [...document.querySelectorAll('.lkw > div')].filter((h) => h.style.overflow === 'hidden' && h.style.display !== 'none' && h.querySelector('.lk-c.pp')).length;
      if (shown || n > 600) return done(shown);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), y);
  expect(first).toBe(2);
});

// After a hard flick the parts glide to their new places; they are never put there in one step.
test('a flick mid-way moves the copies a little per frame, not all at once', async ({ open }) => {
  const page = await load(open);
  await goTo(page, 1, .45);
  await inFlight(page);
  // at rest first (this figure does not move by itself)
  let last = '';
  await expect.poll(async () => {
    const now = await page.evaluate(() => [...document.querySelectorAll('.lkw > div')].map((e) => e.style.transform).join());
    const same = now === last;
    last = now;
    return same;
  }, { intervals: [500], timeout: 15000 }).toBe(true);
  const y = await crossY(page, 1, .75);
  // the largest move of one copy between two frames, over 40 frames from the flick
  const most = await page.evaluate((y) => new Promise((done) => {
    const at = () => new Map([...document.querySelectorAll('.lkw > div')].filter((h) => h.style.display !== 'none' && h.querySelector('.lk-c'))
      .map((h) => { const r = h.getBoundingClientRect(); return [h, [r.left + r.width / 2, r.top + r.height / 2]]; }));
    let last = at(), n = 0, m = 0;
    scrollTo({ top: y, behavior: 'instant' });
    const tick = () => {
      const now = at();
      for (const [h, [x, yy]] of now) { const p = last.get(h); if (p) m = Math.max(m, Math.hypot(x - p[0], yy - p[1])); }
      last = now;
      if (++n < 40) requestAnimationFrame(tick); else done(m);
    };
    requestAnimationFrame(tick);
  }), y);
  // (about 50px a frame at most; put in place in one step, over 300)
  expect(most).toBeLessThan(150);
});
