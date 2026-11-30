// Regressions from beta5 (28.11) on a snapshot of the live dodopizza.ru/moscow (fixtures/remix/
// dodo-live.html.gz: 220 items, sauces and banners with ₽, the delivery-zone map), no real AI:
//  - the real Claude's beta5 answers (b5-*.json) were all rejected by the check («ИИ не дал ничего»):
//    the remix's own logo/avatars counted as lost pictures, 220 of 261 ₽ counted as lost prices;
//  - the owner's own try (owner-css-shorts.json, rebuilt from his screenshot): a CSS-only round kept,
//    pictures cut in half in tall «shorts» cards, an empty band, the B2B banner — both as a first mix
//    and as a chat message on such a remix.
// Run: nice -n 10 node --test chromium/tools/remix/engine/live.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E, browser, sourceBlueprint, openTarget } from './pageio.mjs';
import { serveSites } from '../../../tests/fixtures/remix/sites.mjs';
const { env: ENV } = process;

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = ENV.REMIX_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'remix-shots-'));
fs.mkdirSync(SHOTS, { recursive: true });
const answer = (name) => JSON.parse(fs.readFileSync(path.join(here, 'answers', name + '.json'), 'utf8')).answer;

let sites, b, ctx, yt;
before(async () => {
  sites = await serveSites();
  b = await browser();
  ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU', deviceScaleFactor: 1 });
  yt = (await sourceBlueprint(ctx, sites.youtube)).bp;
});
after(async () => { await b?.close(); sites?.close(); });

async function run(t, answers, { target = 'site', step = false, current = null, wish = 'как Ютуб', blueprints = [yt] } = {}) {
  const prompts = [];
  const base = await t.probe();
  const out = await E.runRemix({
    ask: async (p) => { prompts.push(p); return answers.shift() || '{"done": true}'; },
    apply: (r) => t.apply(r), probe: () => t.probe(), progress: () => {}, stopped: () => false,
  }, { wish, url: sites.dodoLive, title: 'Додо Пицца', target, step, current, before: base,
    sources: blueprints.length ? [{ kind: 'tab', title: 'YouTube', url: sites.youtube }] : [], blueprints });
  return { out, prompts, base };
}

const look = (page) => page.evaluate(() => {
  const thumbs = [...document.querySelectorAll('#remix-root .rmx-thumb')].map((e) => e.getBoundingClientRect()).filter((x) => x.width > 0);
  const cols = thumbs.length ? new Set(thumbs.filter((x) => Math.abs(x.top - thumbs[0].top) < 4).map((x) => Math.round(x.left))).size : 0;
  const rail = [...document.querySelectorAll('#remix-root .rmx-rail-item')];
  return {
    root: !!document.querySelector('#remix-root'), cols,
    chips: document.querySelectorAll('#remix-root .rmx-chip').length,
    railLabels: rail.map((r) => r.textContent.trim()),
    railIcons: new Set(rail.map((r) => r.querySelector('path')?.getAttribute('d'))).size,
    titles: [...document.querySelectorAll('#remix-root .rmx-title')].map((e) => e.textContent),
    priceWord: [...document.querySelectorAll('#remix-root button, #remix-root .rmx-badge')].some((e) => e.textContent.trim() === 'price'),
    rightEmpty: (() => { const g = document.querySelector('#remix-root .rmx-grid'); if (!g) return 1; const r = g.getBoundingClientRect(); const last = Math.max(...thumbs.map((x) => x.right)); return (r.right - last) / r.width; })(),
    adsShown: [...document.querySelectorAll('body *')].some((e) => !e.closest('#remix-root') && /cookie|для бизнеса/i.test(e.textContent || '') && e.children.length < 3 && e.getBoundingClientRect().width > 100 && e.getBoundingClientRect().right > 0 && getComputedStyle(e).display !== 'none' && e.offsetParent !== null),
  };
});

test('beta5 regression «Сайт»: the real Claude answers are kept (not «ИИ не дал ничего»), 3+ columns, chips, a labelled rail, no delivery map', async () => {
  const t = await openTarget(ctx, sites.dodoLive);
  await t.shot(path.join(SHOTS, 'b5-live-before.jpg'));
  const r = await run(t, [answer('b5-site-1'), answer('b5-site-2')]);
  await t.shot(path.join(SHOTS, 'b5-live-site-after.jpg'));
  assert.equal(r.out.error, '', r.out.error);
  assert.ok(r.out.remix?.js.includes('remix.layout('));
  const after = await t.probe();
  assert.deepEqual(E.verify(yt, after, r.base, false).hard, []);
  assert.equal(after.menu.items, 219, "220 cards minus the delivery map");
  assert.ok(after.menu.prices >= 219, `item prices ${after.menu.prices}`);
  const l = await look(t.page);
  assert.ok(l.cols >= 3, `columns ${l.cols}`);
  assert.ok(l.rightEmpty < 0.15, `right of the grid empty: ${l.rightEmpty}`);
  assert.ok(l.chips >= 5, `chips ${l.chips}`);
  assert.ok(l.railLabels.includes('Пиццы') && l.railIcons >= 5, JSON.stringify(l.railLabels) + ' icons ' + l.railIcons);
  assert.ok(!l.titles.some((x) => /Доставка пиццы/.test(x)), 'the delivery map is not a product');
  assert.equal(l.adsShown, false, 'cookie / B2B banners hidden');
  await t.page.close();
});

test('beta5 regression «Мобильная»: kept, a phone, no literal «price»', async () => {
  const t = await openTarget(ctx, sites.dodoLive);
  const r = await run(t, [answer('b5-mobile-1'), answer('b5-mobile-2')], { target: 'mobile' });
  await t.shot(path.join(SHOTS, 'b5-live-mobile-after.jpg'));
  assert.equal(r.out.error, '', r.out.error);
  const l = await look(t.page);
  assert.equal(l.cols, 1);
  assert.equal(l.priceWord, false);
  const s = (await t.probe()).structure;
  assert.ok(s.tabbar && s.header, JSON.stringify(s));
  await t.page.close();
});

test('owner 13:31, first mix: a CSS-only «shorts» answer still rebuilds the page like YouTube, pictures whole', async () => {
  const t = await openTarget(ctx, sites.dodoLive);
  const r = await run(t, [answer('owner-css-shorts'), answer('owner-css-shorts')], { wish: 'Смешай так чтобы был сайт в виде этого ютуба' });
  await t.shot(path.join(SHOTS, 'owner-first-mix-after.jpg'));
  assert.equal(r.out.error, '');
  assert.match(r.out.remix.js, /^remix\.layout\(/, 'the layout under the AI\'s CSS');
  const after = await t.probe();
  assert.equal(after.cropped || 0, 0, `cut pictures: ${after.cut}`);
  assert.deepEqual(E.verify(yt, after, r.base, false).structure, []);
  assert.equal(after.gaps.length, 0, JSON.stringify(after.gaps));
  const l = await look(t.page);
  assert.ok(l.cols >= 3 && l.chips >= 5);
  await t.page.close();
});

test('owner 13:31, chat message on a CSS-only remix: rebuilds (the page isn\'t YouTube-like yet)', async () => {
  const t = await openTarget(ctx, sites.dodoLive);
  const css = E.parseAnswer(answer('owner-css-shorts'));
  const current = { name: css.name, css: css.css, js: '' };
  await t.apply(current);
  const r = await run(t, [answer('owner-css-shorts')], { step: true, current, wish: 'Смешай так чтобы был сайт в виде этого ютуба' });
  assert.equal(r.out.error, '');
  assert.match(r.out.remix.js, /remix\.layout\(/);
  assert.equal((await look(t.page)).root, true);
  await t.page.close();
});

test('cut pictures are rolled back and the person is told why', async () => {
  const t = await openTarget(ctx, sites.dodoLive);
  const css = E.parseAnswer(answer('owner-css-shorts'));
  const cut = JSON.stringify({ ...css, css: css.css.replace(/\[class\*=stories\][^\n]*/, '') });
  const r = await run(t, [cut, cut], { blueprints: [], wish: 'карточки как шортс' });
  assert.equal(r.out.remix, null);
  assert.match(r.out.error, /^Ремикс получился, но картинки обрезаны\. Показать как есть или попробовать ещё раз\?$/);
  assert.match(r.out.details, /^Вариантов: 2\. Проверка: картинки обрезались/);
  assert.ok(r.out.rejected, '«Показать всё равно» has the variant');
  await t.page.close();
});

// beta5.1 on the build: a 996-px page (1280 window minus Meridian's sidebar) got 2 columns and a grid
// 1160 px wide — the answer's `repeat(2,minmax(0,420px))` and its fixed rail/margins. The grid must fit
// any window and take as many columns as fit.
const gridFit = (page) => page.evaluate(() => {
  const g = document.querySelector('#remix-root .rmx-grid');
  const cards = [...g.querySelectorAll('.rmx-card')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
  const cols = new Set(cards.filter((r) => Math.abs(r.top - cards[0].top) < 4).map((r) => Math.round(r.left))).size;
  const cs = getComputedStyle(g), gap = parseFloat(cs.columnGap) || 0, min = parseFloat(getComputedStyle(g.closest('.rmx-app')).getPropertyValue('--rmx-card-min')) || 220;
  const w = g.getBoundingClientRect().width;
  return { cols, expected: Math.max(1, Math.floor((w + gap) / (min + gap))), wide: document.documentElement.scrollWidth - innerWidth,
    gridRight: Math.round(g.getBoundingClientRect().right), vw: innerWidth };
});

for (const width of [900, 996, 1280, 1600]) {
  test(`the grid fits a ${width}px window with the real beta5 answer: no overflow, as many columns as fit (≥3)`, async () => {
    const c = await b.newContext({ viewport: { width, height: 800 }, locale: 'ru-RU', deviceScaleFactor: 1 });
    const t = await openTarget(c, sites.dodoLive);
    const a = E.parseAnswer(answer('b5-site-2'));
    await t.apply({ name: a.name, css: a.css, js: a.js });
    await t.page.waitForTimeout(400);
    const f = await gridFit(t.page);
    await t.shot(path.join(SHOTS, `fit-${width}.jpg`));
    assert.ok(f.wide <= 2, `page wider than the window: ${JSON.stringify(f)}`);
    assert.ok(f.gridRight <= f.vw, JSON.stringify(f));
    assert.equal(f.cols, f.expected, JSON.stringify(f));
    assert.ok(f.cols >= 3, JSON.stringify(f));
    await c.close();
  });
}
