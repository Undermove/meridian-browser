// The landing page on a phone: the bar, the hero button, the space labels, the touch hints, the send
// card in Download, the folding Questions and the footer.
import { test, expect } from './fixtures.mjs';

const PAGE = 'docs/index.html';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SEND_ICON = 'M4 12l16-8-6 16-2.5-6.5z';
const ARROW_ICON = 'M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14';

// Runs before the page's scripts: a share sheet that records what it gets, or none at all.
function stub(share) {
  window.__shared = [];
  Object.defineProperty(Navigator.prototype, 'share', {
    configurable: true,
    get: () => (share ? (d) => { window.__shared.push(d); return share === 'resolve' ? Promise.resolve() : Promise.reject(new Error('no')); } : undefined),
  });
}

const phone = (open, { width = 390, share } = {}) => open(PAGE, {
  userAgent: IPHONE, viewport: { width, height: 844 }, isMobile: true, hasTouch: true,
  init: { content: `(${stub})(${JSON.stringify(share || '')})` },
});
// A Mac with a mouse. 800px is under the kinetic mode's width, 1280px is in it.
const mac = (open, width = 1280) => open(PAGE, { viewport: { width, height: 900 } });

const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; });
const shown = (locator) => locator.evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));

test.describe('the bar', () => {
  test('a phone gets the brand, Questions and a Get it pill', async ({ open }) => {
    const page = await phone(open);
    expect(await shown(page.locator('.nav a'))).toEqual(['Meridian', 'Questions', 'Get it']);
    await expect(page.locator('#nav-go i svg path').first()).toHaveAttribute('d', SEND_ICON);
    // one flat piece: the loose parts are a pointer's toy
    for (const part of ['i', 'b']) expect(await page.locator(`#nav-go ${part}`).evaluate((e) => getComputedStyle(e).transform)).toBe('none');
    for (const a of await page.locator('.nav a:visible').all()) expect((await box(a)).h).toBeGreaterThanOrEqual(40);
  });

  for (const width of [320, 360, 430]) {
    test(`at ${width}px its parts stand side by side inside the screen`, async ({ open }) => {
      const page = await phone(open, { width });
      const bs = [];
      for (const a of await page.locator('.nav a:visible').all()) bs.push(await box(a));
      expect(bs).toHaveLength(3);
      expect(bs[0].l).toBeGreaterThanOrEqual(12);
      expect(bs[2].r).toBeLessThanOrEqual(width - 12);
      for (let i = 1; i < bs.length; i++) expect(bs[i].l).toBeGreaterThanOrEqual(bs[i - 1].r);
    });
  }

  test('a computer keeps Install and its Download button', async ({ open }) => {
    const page = await mac(open);
    expect(await shown(page.locator('.nav a'))).toEqual(['Meridian', 'Install', 'Questions', 'GitHub', 'Discord', 'Download']);
    await expect(page.locator('#nav-go i svg path').first()).toHaveAttribute('d', ARROW_ICON);
  });
});

test.describe('the hero button', () => {
  test('on a phone it is one piece, as wide as the text, with its label on one line', async ({ open }) => {
    const page = await phone(open);
    const cta = page.locator('.hero .cta');
    await expect(cta.locator('.cl')).toHaveText('Send to my computer');
    for (const part of ['.ci', '.ci + span']) expect(await cta.locator(part).evaluate((e) => getComputedStyle(e).transform)).toBe('none');
    const [b, say, label] = [await box(cta), await box(page.locator('.hero .say')), await box(cta.locator('.cl'))];
    expect(Math.round(b.l)).toBe(16);
    expect(Math.round(b.r)).toBe(390 - 16);
    expect(b.t).toBeGreaterThan(say.b);
    // one line of a 20px label
    expect(label.h).toBeLessThan(30);
    // the tile and the label lie inside the one dark piece
    for (const part of ['.ci', '.cl', '.cs']) {
      const p = await box(cta.locator(part));
      expect(p.l).toBeGreaterThanOrEqual(b.l);
      expect(p.r).toBeLessThanOrEqual(b.r);
      expect(p.t).toBeGreaterThanOrEqual(b.t);
      expect(p.b).toBeLessThanOrEqual(b.b);
    }
    expect(await cta.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(27, 10, 3)');
  });

  test('on a computer it stays two loose parts', async ({ open }) => {
    const page = await mac(open);
    expect(await page.locator('.hero .cta .ci').evaluate((e) => getComputedStyle(e).transform)).not.toBe('none');
    expect(await page.locator('.hero .cta').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  });
});

// The drawing sits low in its box, so the section's usual bottom padding left a band of bare orange.
test('on a phone the hero ends close under its drawing', async ({ open }) => {
  const page = await phone(open);
  const [hero, asm] = [await box(page.locator('.hero')), await box(page.locator('#asm'))];
  expect(hero.b - asm.b).toBeLessThanOrEqual(44);
});

test('a space starts with its headline: nothing stands above it, on a phone or a computer', async ({ open }) => {
  for (const page of [await phone(open), await mac(open)]) {
    expect(await page.locator('.feat .txt').evaluateAll((ts) => ts.map((t) => t.firstElementChild.tagName))).toEqual(['H2', 'H2', 'H2', 'H2', 'H2', 'H2']);
  }
});

test.describe('the hints under the drawings', () => {
  test('speak of fingers on a touch screen', async ({ open }) => {
    const page = await phone(open);
    expect(await shown(page.locator('.swh span'))).toEqual(['Swipe the picture', 'Tap a tab to use it']);
  });

  test('speak of the trackpad and the mouse on a computer', async ({ open }) => {
    const page = await mac(open, 800);
    expect(await shown(page.locator('.swh span'))).toEqual(['Swipe sideways with two fingers', 'Click a tab to use it']);
  });
});

test.describe('AI: bring your own', () => {
  const MODELS = ['Claude API key', 'GitHub Copilot', 'Free local model'];

  test('a phone lists the three as chips under the drawing, not in the sentence', async ({ open }) => {
    const page = await phone(open);
    expect(await shown(page.locator('#ai .byo li'))).toEqual(MODELS);
    expect(await shown(page.locator('#ai .byo-s'))).toEqual([]);
    const [fig, chips] = [await box(page.locator('#aiw')), await box(page.locator('#ai .byo'))];
    expect(chips.t).toBeGreaterThanOrEqual(fig.b - 1);
    const tops = await page.locator('#ai .byo li').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
  });

  test('a computer keeps them in the sentence', async ({ open }) => {
    const page = await mac(open);
    expect(await shown(page.locator('#ai .byo li'))).toEqual([]);
    await expect(page.locator('#ai .say')).toHaveText('Summarize it, translate it, restyle it, or just ask, right from the command bar. Bring your Claude API key, GitHub Copilot or a free local model.');
  });
});

test.describe('Download on a phone', () => {
  const sendUrl = (page) => page.evaluate(() => location.origin + '/?ref=send');

  test('a send card stands in for the system tabs and the installer', async ({ open }) => {
    const page = await phone(open, { share: 'resolve' });
    await expect(page.locator('#snd')).toBeVisible();
    await expect(page.locator('#snd .card .h')).toHaveText('Meridian runs on your computer. Send yourself the link.');
    await expect(page.locator('#snd [data-cta] .cl')).toHaveText('Send to my computer');
    await expect(page.locator('#install .tabs')).toBeHidden();
    await expect(page.locator('#install .panel .cta:visible')).toHaveCount(0);
    expect(await shown(page.locator('#snd .runs b'))).toEqual(['Mac', 'Windows', 'Linux']);
    expect(await shown(page.locator('#snd .runs small'))).toEqual(['Apple silicon (M1 and newer). Signed by Apple.', 'Windows 10 and 11. May show a blue warning once.', 'Not out yet. It comes later.']);
    // Homebrew stays: one row, the command and its button
    await expect(page.locator('#brew')).toBeVisible();
    const [code, copy] = [await box(page.locator('#brew')), await box(page.locator('#copy'))];
    expect(code.h).toBeLessThanOrEqual(48);
    expect(copy.l).toBeGreaterThanOrEqual(code.r);
    expect(Math.abs((code.t + code.b) / 2 - (copy.t + copy.b) / 2)).toBeLessThanOrEqual(1);
    expect(copy.r).toBeLessThanOrEqual(390 - 16);
  });

  test("the card's button opens the share sheet", async ({ open }) => {
    const page = await phone(open, { share: 'resolve' });
    await page.locator('#snd [data-cta]').click();
    await expect.poll(() => page.evaluate(() => window.__shared)).toEqual([{ title: 'Meridian', text: 'Meridian browser', url: await sendUrl(page) }]);
    await expect(page.locator('#sendbox')).toBeHidden();
  });

  for (const [why, share] of [['the share sheet is cancelled', 'reject'], ['there is no share sheet', undefined]]) {
    test(`the send box opens inside the card when ${why}`, async ({ open }) => {
      const page = await phone(open, { share });
      // it starts under the hero button
      expect(await page.locator('#sendbox').evaluate((e) => !!e.closest('.hero'))).toBe(true);
      await page.locator('#snd [data-cta]').click();
      await expect(page.locator('#snd .card #sendbox')).toBeVisible();
      await expect(page.locator('#send-url')).toHaveValue(await sendUrl(page));
      const [card, sb] = [await box(page.locator('#snd .card')), await box(page.locator('#sendbox'))];
      expect(sb.l).toBeGreaterThanOrEqual(card.l);
      expect(sb.r).toBeLessThanOrEqual(card.r);
      expect(sb.b).toBeLessThanOrEqual(card.b);
      // light on the card's dark blue
      expect(await page.locator('#send-url').evaluate((e) => getComputedStyle(e).borderTopColor)).toBe('rgb(255, 240, 217)');
    });
  }

  test('the hero button still opens the send box under itself', async ({ open }) => {
    const page = await phone(open);
    await page.locator('.hero [data-cta]').click();
    await expect(page.locator('.hero #sendbox')).toBeVisible();
  });

  test('after the card has the send box, the hero button takes it back under itself', async ({ open }) => {
    const page = await phone(open, { share: 'reject' });
    await page.locator('#snd [data-cta]').click();
    await expect(page.locator('#snd .card #sendbox')).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.hero [data-cta]').click();
    await expect(page.locator('.hero #sendbox')).toBeVisible();
    expect(await page.locator('#sendbox').evaluate((e) => e.previousElementSibling.id)).toBe('cta-sub');
    const mid = () => page.locator('#sendbox').evaluate((el) => { const b = el.getBoundingClientRect(); return Math.round(b.top + b.height / 2 - innerHeight / 2); });
    await expect.poll(mid, { timeout: 10000 }).toBeLessThanOrEqual(2);
    expect(await mid()).toBeGreaterThanOrEqual(-2);
  });

  test('a phone wider than a phone layout (an iPad, a phone on its side) gets the card too', async ({ open }) => {
    const page = await open(PAGE, { userAgent: IPHONE, viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    await expect(page.locator('#snd')).toBeVisible();
    await expect(page.locator('#install .tabs')).toBeHidden();
  });

  // The scroll connection flies the tabs and the installer button between spaces, so they stay there.
  test('in the kinetic mode a touch computer keeps the tabs', async ({ open }) => {
    const page = await open(PAGE, { userAgent: IPHONE, viewport: { width: 1180, height: 820 }, hasTouch: true });
    await expect(page.locator('#snd')).toBeHidden();
    await expect(page.locator('#install .tabs')).toBeVisible();
  });

  test('a computer has no send card, at any width', async ({ open }) => {
    for (const width of [390, 800, 1280]) {
      const page = await mac(open, width);
      await expect(page.locator('#snd')).toBeHidden();
      await expect(page.locator('#install .tabs')).toBeVisible();
    }
  });
});

test.describe('Questions on a phone', () => {
  const state = (page) => page.locator('.qa article').evaluateAll((as) => as.map((a) => {
    const b = a.querySelector('h3 button');
    return [b && b.getAttribute('aria-expanded'), a.querySelector('p').getClientRects().length > 0];
  }));
  const only = (...open) => [0, 1, 2, 3, 4, 5].map((i) => [String(open.includes(i)), open.includes(i)]);

  test('they fold: the first starts open, the rest show only the question', async ({ open }) => {
    const page = await phone(open);
    expect(await state(page)).toEqual(only(0));
    await expect(page.locator('.qa h3 button')).toHaveText(["What's the catch?", 'What comes over from Arc?', 'Which computers does it run on?', 'What does Meridian know about me?', 'Why does Windows warn me about it?', "What's missing?"]);
    // the numbers stay
    expect(await page.locator('.qa h3').first().evaluate((h) => getComputedStyle(h, '::before').content)).toContain('counter(q');
  });

  test('a tap opens a question and another tap shuts it; the others stay as they are', async ({ open }) => {
    const page = await phone(open);
    await page.locator('.qa h3 button').nth(2).tap();
    expect(await state(page)).toEqual(only(0, 2));
    await page.locator('.qa h3 button').nth(0).tap();
    expect(await state(page)).toEqual(only(2));
    await page.locator('.qa h3 button').nth(2).tap();
    expect(await state(page)).toEqual(only());
  });

  test('the whole top of a card takes the tap, and the keyboard works', async ({ open }) => {
    const page = await phone(open);
    const card = page.locator('.qa article').nth(1);
    await card.scrollIntoViewIfNeeded();
    const b = await box(card);
    // its number, at the left edge, and its sign, at the right
    await page.touchscreen.tap(b.l + 14, b.t + 20);
    expect(await state(page)).toEqual(only(0, 1));
    await page.touchscreen.tap((await box(card)).r - 14, (await box(card)).t + 20);
    expect(await state(page)).toEqual(only(0));
    await page.locator('.qa h3 button').nth(3).focus();
    await page.keyboard.press('Enter');
    expect(await state(page)).toEqual(only(0, 3));
  });

  test('a shut card is a short row', async ({ open }) => {
    const page = await phone(open);
    const hs = await page.locator('.qa article').evaluateAll((as) => as.map((a) => a.offsetHeight));
    expect(hs[0]).toBeGreaterThan(120);
    for (const h of hs.slice(1)) expect(h).toBeLessThanOrEqual(84);
  });

  test('a computer shows every answer and has no buttons; turning the screen folds and unfolds', async ({ open }) => {
    const page = await mac(open, 800);
    const open6 = [0, 1, 2, 3, 4, 5].map(() => [null, true]);
    expect(await state(page)).toEqual(open6);
    await expect(page.locator('.qa h3').first()).toHaveText("What's the catch?");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => state(page)).toEqual(only(0));
    await page.locator('.qa h3 button').nth(4).click();
    expect(await state(page)).toEqual(only(0, 4));
    await page.setViewportSize({ width: 800, height: 900 });
    await expect.poll(() => state(page)).toEqual(open6);
    await expect(page.locator('.qa h3').nth(4)).toHaveText('Why does Windows warn me about it?');
    // folded again, it starts over
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => state(page)).toEqual(only(0));
  });
});

test.describe('the footer', () => {
  const GUIDES = ['Arc shuts down on December 22', 'Back up Arc', 'Move from Arc in one click', 'Arc alternative for Windows', 'Vertical tabs on Windows', 'A browser for AI coding agents', 'Arc alternatives compared'];
  const LINKS = ['GitHub', 'Releases', 'Privacy', 'Licenses', 'Report a problem'];

  test('on a phone the guides stand in two columns under their label, and no link breaks in two', async ({ open }) => {
    const page = await phone(open);
    const guides = page.locator('footer .fl').first();
    await expect(guides.locator('a')).toHaveText(GUIDES);
    const xs = await guides.locator('li').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect([...new Set(xs)].sort((a, b) => a - b)).toHaveLength(2);
    expect(xs.filter((x) => x === xs[0])).toHaveLength(4);
    const [label, first] = [await box(guides.locator('.label')), await box(guides.locator('li').first())];
    expect(label.b).toBeLessThanOrEqual(first.t);
    // no dots between them
    expect(await guides.locator('li').nth(1).evaluate((e) => getComputedStyle(e, '::before').content)).toBe('none');
    await expect(page.locator('footer .fnav a')).toHaveText(LINKS);
    for (const a of await page.locator('footer .fnav a').all()) expect(await a.evaluate((e) => e.getClientRects().length)).toBe(1);
  });

  test('on a computer the links run in a line with dots between', async ({ open }) => {
    const page = await mac(open);
    const guides = page.locator('footer .fl').first();
    await expect(guides.locator('a')).toHaveText(GUIDES);
    expect(await guides.locator('li').nth(1).evaluate((e) => getComputedStyle(e, '::before').content)).toBe('" · "');
    expect(await guides.locator('li').first().evaluate((e) => getComputedStyle(e, '::before').content)).toBe('none');
    const [label, first] = [await box(guides.locator('.label')), await box(guides.locator('li a').first())];
    expect(first.l).toBeGreaterThan(label.r);
    expect(Math.abs(first.t - label.t)).toBeLessThan(12);
  });
});

for (const width of [320, 360, 390, 430]) {
  test(`at ${width}px nothing to read or tap runs off the side of the screen`, async ({ open }) => {
    const page = await phone(open, { width });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.scrollingElement.scrollWidth)).toBe(width);
    // open every question, so the answers are measured too
    const shut = page.locator('.qa h3 button[aria-expanded=false]');
    while (await shut.count()) await shut.first().tap();
    const out = await page.evaluate((w) => [...document.querySelectorAll('.nav a, .txt > *, .txt h2 .l, .swh, .byo li, #snd *, .panel > *, .brew > *, .qa article, .qa p, footer *')]
      .filter((e) => e.getClientRects().length)
      .filter((e) => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > w + 0.5; })
      .map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().left)}..${Math.round(e.getBoundingClientRect().right)}`), width);
    expect(out).toEqual([]);
  });
}

test.describe('the bar while scrolling, without the scrolling mode', () => {
  const look = (page) => page.evaluate(() => {
    const nav = document.querySelector('.nav'), r = nav.getBoundingClientRect(), s = getComputedStyle(nav);
    return { top: r.top, left: r.left, right: innerWidth - r.right, cls: nav.className, bg: s.backgroundColor, position: s.position };
  });
  const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

  for (const [name, start] of [['a phone', (open) => phone(open)], ['a narrow Mac window', (open) => mac(open, 800)]]) {
    test(`on ${name} it stays at the top, a band in the colours of the section under it`, async ({ open }) => {
      const page = await start(open);
      expect(await look(page)).toMatchObject({ top: 0, left: 0, right: 0, position: 'fixed', cls: 'nav s0' });
      const spaces = await page.evaluate(() => [...document.querySelectorAll('.space')].map((s) => ({ y: Math.round(s.getBoundingClientRect().top + scrollY), bg: getComputedStyle(s).getPropertyValue('--bg').trim() })));
      expect(spaces).toHaveLength(9);
      for (const i of [3, 8, 1, 0]) {
        await page.evaluate((y) => scrollTo(0, y), spaces[i].y);
        await expect.poll(async () => { const b = await look(page); return [b.top, b.cls, b.bg]; }).toEqual([0, 'nav s' + i, rgb(spaces[i].bg)]);
      }
      // just short of a section, the bar still has the colours of the one before
      await page.evaluate((y) => scrollTo(0, y - 80), spaces[4].y);
      await expect.poll(async () => (await look(page)).cls).toBe('nav s3');
    });
  }

  test('in the scrolling mode the bar has no band of its own', async ({ open }) => {
    const page = await mac(open, 1280);
    expect(await look(page)).toMatchObject({ position: 'fixed', bg: 'rgba(0, 0, 0, 0)' });
  });
});
