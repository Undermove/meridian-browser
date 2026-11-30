// The deck (docs/index.html, kinetic mode): a link to a space two or more away does not scroll the page
// through the spaces between. The view pulls back into a stack of cards, one per space, the stack is
// dealt down to the destination, and its card grows back into the page.
import { test, expect, mutate } from './fixtures.mjs';
import { landed, freeze, state, crossY } from './scene-helpers.mjs';

const URL = 'docs/index.html';
const BIG = { width: 1280, height: 800 };
test.describe.configure({ timeout: 90000 });

// The page with its timers and frames run only by page.clock, so a flight can be stepped through.
async function load(open, options = {}) {
  const page = await open(null, { viewport: BIG, ...options });
  await page.clock.install();
  await page.goto(URL);
  await freeze(page);
  await page.clock.runFor(3000);
  return page;
}

const snap = (page) => page.evaluate(() => {
  const d = document.querySelector('.deck');
  const box = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v)); };
  return {
    y: Math.round(scrollY),
    decks: document.querySelectorAll('.deck').length,
    // the page under the deck: not drawn (html.dk-fly), and what is left of it for the eye
    off: document.documentElement.classList.contains('dk-fly'), page: +getComputedStyle(document.querySelector('main')).opacity,
    behind: d ? [getComputedStyle(d.querySelector('.dk-b')).backgroundColor, +d.querySelector('.dk-b').style.opacity] : null,
    opacity: d ? +getComputedStyle(d).opacity : null,
    cards: d ? [...d.querySelectorAll('.dk-s')].map((c) => ({
      shown: c.style.display !== 'none', opacity: +c.firstChild.style.opacity, box: box(c), head: box(c.querySelector('.fit')),
      z: +c.style.transform.match(/translate3d\([^,]+,[^,]+,\s*([-\d.]+)px/)[1],
    })) : [],
  };
});

// Steps the clock a frame at a time from the click until the deck has gone; one snapshot per frame.
async function fly(page, { wait = 0 } = {}) {
  const out = [];
  if (wait) await page.clock.runFor(wait);
  for (let n = 0; n < 400; n++) {
    await page.clock.runFor(16);
    const s = await snap(page);
    if (!s.decks) break;
    out.push(s);
  }
  expect(out.length, 'a deck flew').toBeGreaterThan(10);
  expect((await snap(page)).decks, 'and has gone').toBe(0);
  return out;
}

// Where a plain jump to `sel` leaves the page (a pinned space is entered a little way: its scroll margin).
// Puts space i (`sel`) on the screen as a plain jump does, and waits until the page has taken it in. The
// scroll event comes with the browser's next real frame, and only then is there a frame for the clock to run.
async function rest(page, sel, i) {
  await page.evaluate((sel) => new Promise((done) => {
    addEventListener('scroll', done, { once: true });
    document.querySelector(sel).scrollIntoView({ behavior: 'instant' });
  }), sel);
  await page.clock.runFor(200);
  await expect(page.locator('.nav')).toHaveClass(`nav s${i}`);
}

const restY = (page, sel) => page.evaluate((sel) => {
  const was = scrollY;
  document.querySelector(sel).scrollIntoView({ behavior: 'instant' });
  const y = Math.round(scrollY);
  scrollTo({ top: was, behavior: 'instant' });
  return y;
}, sel);
const headBox = (page, i) => page.evaluate((i) => {
  const b = document.querySelectorAll('.space')[i].querySelector('.fit').getBoundingClientRect();
  return [b.left, b.top, b.width, b.height].map((v) => Math.round(v));
}, i);
const near = (a, b, by) => a.every((v, k) => Math.abs(v - b[k]) <= by);
const SCREEN = [0, 0, BIG.width, BIG.height];

test.describe('a far link', () => {
  test('never shows the page part-way: it moves once, under the deck', async ({ open }) => {
    const page = await load(open);
    const to = await restY(page, '#install');
    await page.locator('nav a[href="#install"]').click();
    const trip = await fly(page);
    // the page is at the top or at Download, nowhere between
    for (const s of trip) expect([0, to], `scrollY ${s.y}`).toContain(s.y);
    expect(trip.at(-1).y).toBe(to);
    // and while it is at the top and at Download, the deck goes from clear to solid and back
    const moved = trip.findIndex((s) => s.y === to);
    expect(trip[moved].opacity).toBe(1);
    expect(trip[moved - 1].opacity).toBe(1);
    // The jump holds the browser up for a moment. It is made while one card lies flat and still, before the
    // stack opens: a hold is not seen there.
    for (const c of trip[moved].cards) expect(c.box).toEqual(SCREEN);
    expect(trip[moved + 1].cards[0].box).toEqual(SCREEN);
    expect(trip[0].opacity).toBeLessThan(1);
    expect(trip.at(-1).opacity).toBeLessThan(1);
  });

  // The jump is a dozen screens of page to draw at once, and the browser dropped a piece of a card for a
  // frame while it did. So the page is not drawn while the cards cover it.
  test('the page is not drawn while the cards cover it, and is back before they clear', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#install"]').click();
    const trip = await fly(page);
    for (const s of trip) {
      expect(s.page, 'main is drawn exactly when the page is not switched off').toBe(s.off ? 0 : 1);
      // it can be seen through the deck: drawn
      if (s.opacity < 1) expect(s.off).toBe(false);
    }
    // off when it moves, and for most of the flight
    const moved = trip.findIndex((s) => s.y !== 0);
    expect(trip[moved].off).toBe(true);
    expect(trip[moved - 1].off).toBe(true);
    expect(trip.filter((s) => s.off).length).toBeGreaterThan(trip.length * .6);
    // back on a few frames before the cards start to clear, with the last card flat on the screen
    const on = trip.findLastIndex((s) => s.off) + 1, clears = trip.findIndex((s, n) => n > moved && s.opacity < 1);
    expect(clears - on).toBeGreaterThanOrEqual(2);
    for (const s of trip.slice(on)) expect(s.cards[7].box).toEqual(SCREEN);
    expect(await page.evaluate(() => [document.documentElement.classList.contains('dk-fly'), getComputedStyle(document.querySelector('main')).opacity])).toEqual([false, '1']);
  });

  test('behind the stack the colour of the page left fades to the dark, and the colour of the page ahead comes up', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#install"]').click();
    const trip = await fly(page);
    const [from, to] = await page.evaluate(() => [0, 7].map((i) => getComputedStyle(document.querySelectorAll('.sky i')[i]).backgroundColor));
    // solid in the page's own colour whenever the page shows through the deck
    for (const s of trip.filter((s) => s.opacity < 1)) expect(s.behind).toEqual([s.y === 0 ? from : to, 1]);
    // clear in the middle, and it changes colour only while it is
    expect(trip.some((s) => s.behind[1] === 0)).toBe(true);
    const turn = trip.findIndex((s) => s.behind[0] === to);
    expect(trip[turn].behind[1]).toBe(0);
    expect(trip[turn - 1].behind).toEqual([from, 0]);
  });

  test('holds one card per space, with the space\'s colours and headline', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#faq"]').click();
    await page.clock.runFor(100);
    const cards = await page.evaluate(() => [...document.querySelectorAll('.deck .dk-s')].map((c) => ({
      cls: c.className, text: c.querySelector('.fit').textContent.replace(/\s+/g, '').toLowerCase(),
      bg: getComputedStyle(c.querySelector('.dk-in')).backgroundColor, ink: getComputedStyle(c.querySelector('.fit')).color,
    })));
    const spaces = await page.evaluate(() => [...document.querySelectorAll('.space')].map((s, i) => ({
      cls: `dk-s s${i}`, text: s.querySelector('.fit').textContent.replace(/\s+/g, '').toLowerCase(),
      bg: getComputedStyle(document.querySelectorAll('.sky i')[i]).backgroundColor, ink: getComputedStyle(s).color,
    })));
    expect(cards).toEqual(spaces);
    expect(cards).toHaveLength(9);
    // every card is drawn at half size, the two that fill the screen at each end too
    expect(await page.evaluate(() => [...document.querySelectorAll('.deck .dk-s')].map((c) => +getComputedStyle(c).getPropertyValue('--k')))).toEqual(Array(9).fill(.5));
    // a drawing: nothing in it is read out or reached with Tab
    expect(await page.evaluate(() => { const d = document.querySelector('.deck'); return [d.getAttribute('aria-hidden'), d.querySelectorAll('a, button, [id], lk-pt').length]; })).toEqual(['true', 0]);
  });

  // A card redrawn while the deck flies (its shape, a shade, a part of it restyled) costs the browser nine
  // cards a frame at retina size: it falls behind, and cards show late or not at all. Moving and fading a
  // card redraws nothing.
  test('in flight a card is only moved and faded: nothing on it is restyled or rebuilt', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#faq"]').click();
    expect(await page.evaluate(() => [...document.querySelectorAll('.deck .dk-s')].map((c) => [...c.children].map((e) => e.className).join())))
      .toEqual(Array(9).fill('dk-f'));
    await page.evaluate(() => {
      window.__seen = new Set();
      const note = (m) => {
        const e = m.target, who = e.nodeType === 1 ? e.className.split(' ')[0] : 'text';
        if (m.type !== 'attributes' || m.attributeName !== 'style') return window.__seen.add(`${who}: ${m.type} ${m.attributeName || ''}`);
        for (const prop of e.style) window.__seen.add(`${who}: ${prop}`);
      };
      new MutationObserver((ms) => ms.forEach(note)).observe(document.querySelector('.deck'), { attributes: true, childList: true, characterData: true, subtree: true });
    });
    await fly(page);
    expect([...await page.evaluate(() => [...window.__seen])].sort()).toEqual(['deck: --to', 'deck: opacity', 'dk-b: background-color', 'dk-b: opacity', 'dk-cam: transform', 'dk-f: opacity', 'dk-s: transform']);
  });

  // The browser draws a card when it first shows. One that first shows as it flies in arrives late, so for
  // the first tenth of the flight every card lies in the stack, on the screen, at 1%; none is ever less.
  test('every card is on the screen from the start, and never quite gone', async ({ open }) => {
    const page = await load(open);
    await rest(page, '#faq', 8);
    await page.locator('a.brand').click();
    const trip = await fly(page);
    const first = trip.filter((s) => s.y !== 0 && s.opacity < 1);
    expect(first.length).toBeGreaterThan(3);
    for (const s of first) for (const c of s.cards) expect(c.box).toEqual(SCREEN);
    for (const s of trip) for (const c of s.cards) expect(c.opacity).toBeGreaterThanOrEqual(.01);
    // Closed, the stack lies in one plane, and the last card would be drawn over the rest: no two cards that
    // show are ever that close in depth.
    for (const s of trip) {
      const zs = s.cards.filter((c) => c.opacity > .01).map((c) => c.z).sort((a, b) => a - b);
      for (let n = 1; n < zs.length; n++) expect(zs[n] - zs[n - 1], `depths of the cards showing: ${zs}`).toBeGreaterThan(5);
    }
  });

  test('the stack opens from the top: the gap under each card opens a moment after the gap above it', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#faq"]').click();
    const trip = await fly(page);
    // the frame in which card k first hangs clear of the card above it
    const opened = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => trip.findIndex((s) => s.cards[k - 1].z - s.cards[k].z > 5));
    for (let k = 1; k < 8; k++) expect(opened[k], `the gap over card ${k + 1} after the one over card ${k}`).toBeGreaterThanOrEqual(opened[k - 1]);
    expect(opened[7]).toBeGreaterThan(opened[0] + 3);
  });

  test('the first card lies on the page it covers, and the last on the page it uncovers', async ({ open }) => {
    const page = await load(open);
    const from = await headBox(page, 0);
    await page.locator('nav a[href="#install"]').click();
    const trip = await fly(page);
    const at = await headBox(page, 7);
    // whenever the page shows through the deck, a card fills the screen with its headline on the real one
    const clear = trip.filter((s) => s.opacity < 1);
    expect(clear.length).toBeGreaterThan(4);
    for (const s of clear) {
      const [i, real] = s.y === 0 ? [0, from] : [7, at];
      expect(s.cards[i].box, `card ${i}`).toEqual(SCREEN);
      expect(near(s.cards[i].head, real, 2), `headline ${s.cards[i].head} on ${real}`).toBe(true);
      // and no other card shows with it (the rest are kept at 1%, so the browser has them drawn)
      expect(s.cards.filter((c) => c.opacity > .01)).toHaveLength(1);
      expect(s.cards.filter((c) => c.opacity === .01)).toHaveLength(8);
    }
    // in between, the view has pulled well back from it and the whole stack shows
    const far = trip.filter((s) => s.cards[7].shown && s.cards[7].box[2] < BIG.width * .75);
    expect(far.length).toBeGreaterThan(10);
    expect(far.some((s) => s.cards.filter((c) => c.shown && c.opacity > .9).length >= 5)).toBe(true);
  });

  test('from a page scrolled a little, the first card\'s headline is where the page has it now', async ({ open }) => {
    const page = await load(open);
    await page.evaluate(() => new Promise((done) => { addEventListener('scroll', done, { once: true }); scrollTo({ top: 70, behavior: 'instant' }); }));
    await page.clock.runFor(100);
    const real = await headBox(page, 0);
    await page.locator('nav a[href="#faq"]').click();
    await page.clock.runFor(16);
    const s = await snap(page);
    expect(s.opacity).toBeLessThan(1);
    expect(near(s.cards[0].head, real, 2), `headline ${s.cards[0].head} on ${real}`).toBe(true);
  });

  test('going down, the cards above the destination are dealt off in turn', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#install"]').click();
    const trip = await fly(page);
    // the frame in which card k is first gone, for the cards passed (0…6)
    // (while the stack is open: closed, every card but the one filling the screen is put away)
    const gone = [0, 1, 2, 3, 4, 5, 6].map((k) => trip.findIndex((s) => s.cards[8].opacity === 1 && s.cards[k].opacity < .05));
    for (let k = 0; k < 7; k++) expect(gone[k], `card ${k} leaves`).toBeGreaterThan(0);
    for (let k = 1; k < 7; k++) expect(gone[k], `card ${k} after card ${k - 1}`).toBeGreaterThan(gone[k - 1]);
    // the destination and what lies under it never leave
    for (const s of trip.filter((s) => s.cards[7].box[2] < BIG.width * .56)) {
      expect(s.cards[7].opacity).toBe(1);
      expect(s.cards[8].opacity).toBe(1);
    }
  });

  test('going up, the cards come back onto the stack in turn, and the page ends at the top', async ({ open }) => {
    const page = await load(open);
    await rest(page, '#faq', 8);
    const from = await page.evaluate(() => Math.round(scrollY));
    await page.locator('a.brand').click();
    const trip = await fly(page);
    for (const s of trip) expect([0, from]).toContain(s.y);
    expect(trip.at(-1).y).toBe(0);
    expect(trip[0].cards[8].box).toEqual(SCREEN);
    expect(trip.at(-1).cards[0].box).toEqual(SCREEN);
    // card 7 is back first, card 0 last
    const back = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => trip.findIndex((s) => s.cards[k].opacity > .95));
    for (let k = 0; k < 7; k++) expect(back[k], `card ${k} after card ${k + 1}`).toBeGreaterThan(back[k + 1]);
  });

  test('ends like a plain link: the address, the top bar and where Tab goes next', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#install"]').focus();
    await page.keyboard.press('Enter');
    await fly(page);
    expect(new globalThis.URL(page.url()).hash).toBe('#install');
    await page.clock.runFor(100);
    await expect(page.locator('.nav')).toHaveClass('nav s7');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('#install'))).toBe(true);
    // Back returns to the address the page had
    await page.goBack();
    expect(new globalThis.URL(page.url()).hash).toBe('');
  });

  test('leaves no scene part-way through a crossing behind', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#install"]').click();
    const seen = [];
    for (let n = 0; n < 400; n++) {
      await page.clock.runFor(16);
      const s = await snap(page);
      if (!s.decks) break;
      if (s.y && s.opacity < 1) seen.push(await state(page));
    }
    expect(seen.length).toBeGreaterThan(2);
    for (const s of seen) expect([s.copies, s.hidden, s.paired]).toEqual([0, 0, 0]);
  });

  // A little way from "Say the word" to "Private" the scenes' parts are in the air, Download's crossing is
  // the next one along, and the page still counts as in "Say the word" (two spaces from Download).
  test('pressed while two scenes are changing hands, it still uncovers a whole page', async ({ open }) => {
    const page = await load(open);
    await page.evaluate((y) => new Promise((done) => { addEventListener('scroll', done, { once: true }); scrollTo({ top: y, behavior: 'instant' }); }), await crossY(page, 5, .2));
    for (let n = 0; n < 40 && !(await state(page)).shownCopies; n++) await page.clock.runFor(16);
    expect((await state(page)).shownCopies).toBeGreaterThan(0);
    await page.locator('nav a[href="#install"]').click();
    expect(await page.evaluate(() => [document.querySelectorAll('.deck').length, document.querySelectorAll('.deck lk-pt').length])).toEqual([1, 0]);
    const seen = [];
    for (let n = 0; n < 400; n++) {
      await page.clock.runFor(16);
      const s = await snap(page);
      if (!s.decks) break;
      if (s.opacity < 1 && n > 20) seen.push(await state(page));
    }
    expect(seen.length).toBeGreaterThan(2);
    for (const s of seen) expect([s.copies, s.hidden, s.paired]).toEqual([0, 0, 0]);
  });

  // Between "Private" and Download the scroll connection flies Download's headline, and hangs marks in it.
  test('a headline in flight is copied onto its card without the marks hung in it', async ({ open }) => {
    const page = await load(open);
    await page.evaluate((y) => new Promise((done) => { addEventListener('scroll', done, { once: true }); scrollTo({ top: y, behavior: 'instant' }); }), await crossY(page, 6, .5));
    for (let n = 0; n < 40 && !(await state(page)).shownCopies; n++) await page.clock.runFor(16);
    expect(await page.evaluate(() => document.querySelectorAll('.space .fit > lk-pt').length)).toBeGreaterThan(0);
    await page.locator('a.brand').click();
    expect(await page.evaluate(() => [document.querySelectorAll('.deck').length, document.querySelectorAll('.deck lk-pt').length])).toEqual([1, 0]);
    expect((await fly(page)).at(-1).y).toBe(0);
  });

  test('works a second time for the same link, with its address already in the bar', async ({ open }) => {
    const page = await load(open);
    const to = await restY(page, '#install');
    await page.locator('nav a[href="#install"]').click();
    await fly(page);
    await rest(page, '#top', 0);
    expect(new globalThis.URL(page.url()).hash).toBe('#install');
    await page.locator('nav a[href="#install"]').click();
    const trip = await fly(page);
    expect(trip.at(-1).y).toBe(to);
    for (const s of trip) expect([0, to]).toContain(s.y);
  });

  test('a second link pressed in flight is not followed', async ({ open }) => {
    const page = await load(open);
    const to = await restY(page, '#install');
    await page.locator('nav a[href="#install"]').focus();
    await page.keyboard.press('Enter');
    await page.clock.runFor(300);
    await page.evaluate(() => document.querySelector('nav a[href="#faq"]').click());
    await page.evaluate(() => document.querySelector('a.brand').click());
    expect((await snap(page)).decks).toBe(1);
    const trip = await fly(page);
    expect(trip.at(-1).y).toBe(to);
    expect(new globalThis.URL(page.url()).hash).toBe('#install');
  });

  // The browser is busy for a fifth of a second when the page jumps. Run by the clock, the flight would be
  // that much further on in the next frame: the stack seen open before it was seen to open.
  test('a frame that comes late holds the flight where it was: it does not skip it on', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#faq"]').click();
    const whole = (await fly(page)).length;
    await page.locator('a.brand').click();
    for (let n = 0; n < 30; n++) await page.clock.runFor(16);
    // one frame, 400 ms late
    await page.clock.fastForward(400);
    await page.clock.runFor(16);
    // the flight still has all its frames to play, but for the three (50 ms) a late frame may count for
    const left = (await fly(page)).length;
    expect(30 + left).toBeGreaterThan(whole - 6);
  });

  test('a longer way takes longer, but never as long as two seconds', async ({ open }) => {
    const page = await load(open);
    await page.locator('nav a[href="#faq"]').click();
    const long = (await fly(page)).length;
    await page.locator('a.brand').click();
    await fly(page);
    await rest(page, '#import', 2);
    await page.locator('a.brand').click();
    const short = (await fly(page)).length;
    // (50 ms more for each space passed: six more spaces, some 18 frames)
    expect(long - short).toBeGreaterThan(12);
    expect(short * 16).toBeGreaterThan(900);
    expect(long * 16).toBeLessThan(2000);
  });
});

test.describe('no deck', () => {
  const decks = (page) => page.evaluate(() => document.querySelectorAll('.deck').length);

  test('for the space next door: the page scrolls there itself', async ({ open }) => {
    const page = await load(open);
    await rest(page, '#install', 7);
    const to = await restY(page, '#faq');
    await page.locator('nav a[href="#faq"]').click();
    await page.clock.runFor(100);
    expect(await decks(page)).toBe(0);
    await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(to);
    expect(new globalThis.URL(page.url()).hash).toBe('#faq');
  });

  for (const [name, options] of [['on a narrow screen', { viewport: { width: 800, height: 800 } }], ['with reduced motion', { reducedMotion: 'reduce' }]]) {
    test(`${name}: the link jumps as it always did`, async ({ open }) => {
      const page = await load(open, options);
      const to = await restY(page, '#install');
      await page.locator('nav a[href="#install"]').click();
      expect(await decks(page)).toBe(0);
      await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(to);
      await page.clock.runFor(100);
      expect(await decks(page)).toBe(0);
    });
  }

  test('for a link opened in a new tab (⌘-click)', async ({ open }) => {
    const page = await load(open);
    const popup = page.context().waitForEvent('page');
    await page.locator('nav a[href="#faq"]').click({ modifiers: ['ControlOrMeta'] });
    await (await popup).close();
    await page.clock.runFor(100);
    expect(await decks(page)).toBe(0);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('for a link that leads nowhere on the page', async ({ open }) => {
    const page = await load(open);
    await page.evaluate(() => {
      for (const href of ['#', '#nope']) document.querySelector('nav').append(Object.assign(document.createElement('a'), { href, textContent: 'x', className: 'probe' }));
      // something on the page that is not in a space
      document.querySelector('.grain').id = 'grainy';
      document.querySelector('nav').append(Object.assign(document.createElement('a'), { href: '#grainy', textContent: 'x', className: 'probe' }));
    });
    for (const a of await page.locator('nav a.probe').all()) { await a.click(); await page.clock.runFor(50); expect(await decks(page)).toBe(0); }
  });
});

// The big download buttons start the download and show the install steps 400 ms later.
test('the download button flies to the install steps too, and leaves the address alone', async ({ open }) => {
  const page = await load(open);
  await page.route('https://github.com/Undermove/meridian-browser/releases/latest/download/**', (r) => r.fulfill({ status: 204 }));
  const to = await restY(page, '#install');
  await page.locator('#nav-go').click();
  await page.clock.runFor(399);
  expect((await snap(page)).decks).toBe(0);
  const trip = await fly(page);
  for (const s of trip) expect([0, to]).toContain(s.y);
  expect(trip.at(-1).y).toBe(to);
  expect(new globalThis.URL(page.url()).hash).toBe('');
});

test('on a narrow screen the download button jumps to the install steps as it always did', async ({ open }) => {
  const page = await load(open, { viewport: { width: 800, height: 800 } });
  await page.route('https://github.com/Undermove/meridian-browser/releases/latest/download/**', (r) => r.fulfill({ status: 204 }));
  const to = await restY(page, '#install');
  await page.locator('[data-cta]').first().click();
  // (the button is below the fold here: the click itself has scrolled it into view)
  const was = await page.evaluate(() => Math.round(scrollY));
  expect(was).toBeLessThan(to - 1000);
  await page.clock.runFor(399);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(was);
  await page.clock.runFor(1);
  expect(await page.evaluate(() => [Math.round(scrollY), document.querySelectorAll('.deck').length])).toEqual([to, 0]);
});

test('red: with the deck switched off, a far link drags the page through every space between', async ({ open }) => {
  const page = await open(null, { viewport: BIG });
  await mutate(page, URL, 'if (trip) return true;', 'return false;');
  await page.goto(URL);
  await landed(page);
  const to = await restY(page, '#install');
  await page.evaluate(() => { window.__ys = new Set(); addEventListener('scroll', () => window.__ys.add(Math.round(scrollY))); });
  await page.locator('nav a[href="#install"]').click();
  await expect.poll(() => page.evaluate(() => Math.round(scrollY)), { timeout: 15000 }).toBe(to);
  expect(await page.evaluate((to) => [...window.__ys].filter((y) => y > 50 && y < to - 50).length, to)).toBeGreaterThan(5);
});
