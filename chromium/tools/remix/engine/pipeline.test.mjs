// Ремикс «Додо × YouTube» end to end WITHOUT a real AI: the engine's rounds (runRemix — the same
// code the Remix panel runs) on local stand-ins of dodopizza.ru/moscow and youtube.com/@YouTube/videos
// in headless Chrome, the AI replaced by answers on file:
//  - real-*.json: what the real Claude Code answered on 27.11 (CSS only — the weak remix);
//  - good-*.json: the answer the new brief asks for (remix.layout from the source's blueprint + CSS).
// Checks: the source's blueprint; the empty-source warning before anything is spent; a strong remix
// (top bar with search, left rail, chips, a grid of 16:9 cards) over Dodo's real items, prices and
// pictures with working buttons (the site's own dialog and cart); the weak real answers caught by
// the check and rebuilt from the blueprint; dark-on-dark fixed; lost prices rolled back; holes
// reported; «Мобильная» as a YouTube-like app in a phone.
// Run: nice -n 10 node --test chromium/tools/remix/engine/pipeline.test.mjs
// Pictures: $REMIX_SHOTS (default: a temp dir, printed).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E, browser, sourceBlueprint, openTarget } from './pageio.mjs';
import { serveSites, PRICE_COUNT } from '../../../tests/fixtures/remix/sites.mjs';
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
  yt = await sourceBlueprint(ctx, sites.youtube, path.join(SHOTS, '0-youtube-source.jpg'));
  console.log('# pictures in', SHOTS);
});
after(async () => { await b?.close(); sites?.close(); });

// The rounds with a stand-in AI: `answers` in order; every prompt is kept.
async function mix(t, answers, { target = 'site', wish = 'как Ютуб', before: base } = {}) {
  const prompts = [];
  const progress = [];
  const t0 = Date.now();
  const before = base || await t.probe();
  const out = await E.runRemix({
    ask: async (prompt) => { prompts.push(prompt); return answers.shift() || '{"done": true}'; },
    apply: (r) => t.apply(r),
    probe: () => t.probe(),
    progress: (l) => progress.push(l),
    stopped: () => false,
  }, {
    wish, url: sites.dodo, title: 'Додо Пицца', target, step: false, current: null, before,
    sources: [{ kind: 'tab', title: 'YouTube - YouTube', url: sites.youtube }], blueprints: [yt.bp],
  });
  return { out, prompts, progress, before, ms: Date.now() - t0 };
}

const cols = (page) => page.evaluate(() => {
  const r = [...document.querySelectorAll('#remix-root .rmx-thumb')].map((e) => e.getBoundingClientRect()).filter((x) => x.width > 0);
  return new Set(r.filter((x) => Math.abs(x.top - r[0].top) < 4).map((x) => Math.round(x.left))).size;
});

test('the source: YouTube channel blueprint — top bar with search, left rail, chips, 4 columns of 16:9 thumbnails', () => {
  const bp = yt.bp;
  assert.ok(bp.header?.search, 'top bar with a search box');
  assert.equal(bp.header.h, 56);
  assert.ok(bp.rail && bp.rail.w >= 200, 'left rail');
  assert.ok(bp.chips && bp.chips.radius >= 8, 'chips');
  assert.equal(bp.grid.cols, 4);
  assert.ok(Math.abs(bp.grid.aspect - 16 / 9) < 0.05, `16:9 (${bp.grid.aspect})`);
  assert.equal(bp.grid.radius, 12);
  assert.equal(bp.grid.title.size, 16);
  assert.equal(bp.font, 'Roboto');
  assert.ok(E.sourceSanity(bp, sites.youtube).ok);
  const text = E.blueprintText(bp, false);
  assert.match(text, /search box/);
  assert.match(text, /4 columns/);
});

test('an almost empty source (YouTube home without a login) is caught before anything is spent', async () => {
  const home = await sourceBlueprint(ctx, sites.youtubeHome, path.join(SHOTS, '0-youtube-home-empty.jpg'));
  const s = E.sourceSanity(home.bp, 'https://www.youtube.com/');
  assert.equal(s.ok, false);
  assert.match(s.text, /почти пусто/);
  assert.match(s.suggest, /youtube\.com\/@YouTube\/videos/);
});

test('good answer: Dodo really looks like YouTube, over its real items, prices and pictures, and its buttons work (1 AI turn)', async () => {
  const t = await openTarget(ctx, sites.dodo);
  await t.shot(path.join(SHOTS, '1-dodo-before.jpg'));
  const r = await mix(t, [answer('good-site')]);
  console.log(`# good: ${r.ms} ms without the AI, ${r.out.asked} turn(s), reloads ${t.reloads}`);
  await t.shot(path.join(SHOTS, '2-good-after.jpg'));
  await t.shot(path.join(SHOTS, '2-good-after-full.jpg'), { fullPage: true });
  assert.equal(r.out.error, '');
  assert.equal(r.out.asked, 1, 'one AI turn: nothing left to fix');
  assert.equal(r.out.blueprint, false, 'the AI\'s own script, not the fallback');
  assert.deepEqual(r.out.left, []);
  // What the AI was told: the source's blueprint and the target's real content.
  assert.match(r.prompts[0], /BLUEPRINT: top bar 56px #ffffff with a search box/);
  assert.match(r.prompts[0], /TARGET CONTENT \(remix\.data\(\)\): 32 items in groups Часто заказывают \(4\), Пиццы \(12\), Комбо \(4\)/);
  // The page.
  const after = await t.probe();
  const v = E.verify(yt.bp, after, r.before, false);
  assert.deepEqual(v, { hard: [], structure: [], soft: [] });
  assert.equal(await t.page.locator('#remix-root .rmx-header input[type=search]').count(), 1);
  assert.equal(await t.page.locator('#remix-root .rmx-rail .rmx-rail-item').count(), 7);
  assert.equal(await t.page.locator('#remix-root .rmx-chip').count(), 7);
  assert.equal(await cols(t.page), 4);
  assert.equal(after.prices, PRICE_COUNT, 'every price');
  assert.ok(after.visible >= r.before.visible, `pictures ${r.before.visible} → ${after.visible}`);
  assert.equal(after.contrast.bad, 0);
  assert.match(await t.page.locator('#remix-root .rmx-group[data-title="Пиццы"] .rmx-card').first().innerText(), /от 589 ₽[\s\S]*Пепперони[\s\S]*Пикантная пепперони/);
  // A card opens the site's own product dialog; its button adds to the site's cart; the header shows it.
  await t.page.locator('#remix-root .rmx-card .rmx-thumb').first().click();
  await t.page.locator('.modal .add').waitFor({ state: 'visible' });
  await t.shot(path.join(SHOTS, '3-good-product-dialog.jpg'));
  await t.page.locator('.modal .add').click();
  await t.page.waitForFunction(() => /Корзина\D*1/.test(document.querySelector('#remix-root .rmx-cart')?.innerText || ''));
  // Search and chips filter the cards here.
  await t.page.locator('#remix-root .rmx-search input').fill('чиз');
  assert.equal(await t.page.locator('#remix-root .rmx-card:visible').count(), 1);
  await t.page.locator('#remix-root .rmx-search input').fill('');
  await t.page.locator('#remix-root .rmx-chip', { hasText: 'Напитки' }).click();
  assert.equal(await t.page.locator('#remix-root .rmx-card:visible').count(), 4);
  await t.page.locator('#remix-root .rmx-chip', { hasText: 'Все' }).click();
  assert.deepEqual(t.errors, []);
  await t.page.close();
});

test('the real 27.11 answers (CSS only) are caught: no rail, no 16:9 grid → round 2 hears it → still CSS → rebuilt from the blueprint', async () => {
  const t = await openTarget(ctx, sites.dodo);
  const r = await mix(t, [answer('real-1-mix'), answer('real-2-check')]);
  console.log(`# real: ${r.ms} ms without the AI, ${r.out.asked} turn(s), blueprint ${r.out.blueprint}`);
  assert.equal(r.out.asked, 2, 'at most two AI turns');
  assert.match(r.prompts[1], /^Round 2/);
  const found = r.prompts[1].slice(r.prompts[1].indexOf('THE BROWSER FOUND:'));
  console.log('# round 2 heard:', found.replace(/\n/g, ' | ').slice(0, 900));
  assert.match(found, /left rail 264px/);
  assert.equal(r.out.blueprint, true);
  assert.match(r.out.summary, /по чертежу источника: шапка с поиском, левая колонка, чипы, сетка в 4 колонки/);
  assert.match(r.out.remix.js, /^remix\.layout\(/);
  assert.ok(r.out.remix.css.includes('Roboto'), 'the AI\'s CSS stays');
  const after = await t.probe();
  assert.deepEqual(E.verify(yt.bp, after, r.before, false).structure, []);
  assert.equal(await cols(t.page), 4);
  assert.equal(after.prices, PRICE_COUNT);
  await t.shot(path.join(SHOTS, '4-real-answers-rebuilt.jpg'));
  await t.page.close();
});

test('dark text on dark cards (the real retry\'s `article h3 {color:#0f0f0f}`) is made readable', async () => {
  const t = await openTarget(ctx, sites.dodo);
  await t.apply(E.parseAnswer(answer('real-3-retry')));
  await t.page.locator('#combo').scrollIntoViewIfNeeded();
  await t.page.waitForTimeout(600);
  const look = await t.page.evaluate(() => [...document.querySelectorAll('article.special h3 a')].map((h) => getComputedStyle(h).color));
  assert.deepEqual(look, ['rgb(241, 241, 241)', 'rgb(241, 241, 241)'], 'light titles on the dark and the blue card');
  const after = await t.probe();
  assert.equal(after.contrast.bad, 0);
  await t.shot(path.join(SHOTS, '5-contrast-fixed.jpg'));
  await t.page.close();
});

test('a round that hides the prices is rolled back and the AI hears why', async () => {
  const t = await openTarget(ctx, sites.dodo);
  const hide = JSON.stringify({ name: 'Без цен', summary: '-', css: '.hmKidb{display:none !important}', js: '' });
  const r = await mix(t, [hide, answer('good-site')]);
  assert.match(r.prompts[1], /only 0 of the site's 32 prices visible, so it was rolled back/);
  assert.equal((await t.probe()).prices, PRICE_COUNT);
  assert.equal(r.out.remix.name, 'Додо × YouTube');
  await t.page.close();
});

test('an empty band left by a remix is reported to the AI', async () => {
  const t = await openTarget(ctx, sites.dodo);
  const hole = JSON.stringify({ name: 'Дыра', summary: '-', css: '#pizzas{margin-top:900px !important}', js: '' });
  const r = await mix(t, [hole, answer('good-site')]);
  assert.match(r.prompts[1], /empty bands with nothing in them: \d+px at y=/);
  assert.equal(r.out.remix.name, 'Додо × YouTube');
  await t.page.close();
});

test('«Мобильная» with YouTube: a YouTube-like Dodo app in a phone (top bar, chips, one card per row, tab bar)', async () => {
  const t = await openTarget(ctx, sites.dodo);
  const r = await mix(t, [answer('good-mobile')], { target: 'mobile' });
  await t.shot(path.join(SHOTS, '6-mobile-after.jpg'));
  assert.match(r.prompts[0], /MOBILE APP/);
  assert.equal(r.out.asked, 1);
  assert.deepEqual(r.out.left, []);
  const s = (await t.probe()).structure;
  assert.equal(s.w, 370, 'the phone');
  assert.ok(s.header && s.tabbar && s.chips, JSON.stringify(s));
  assert.equal(s.grid.cols, 1);
  assert.ok(Math.abs(s.grid.aspect - 16 / 9) < 0.05);
  // The tab bar's cart is the site's cart.
  await t.page.locator('#remix-root .rmx-card .rmx-thumb').first().click();
  await t.page.locator('.modal .add').click();
  await t.page.locator('#remix-root .rmx-tab', { hasText: 'Корзина' }).click();
  assert.equal(await t.page.evaluate(() => window.__cartOpened), 1);
  await t.page.close();
});

test('«Мобильная» from the real CSS-only answer still becomes the app (blueprint, mobile)', async () => {
  const t = await openTarget(ctx, sites.dodo);
  const r = await mix(t, [answer('real-3-retry'), answer('real-3-retry')], { target: 'mobile' });
  assert.equal(r.out.blueprint, true);
  assert.match(r.out.summary, /лента карточек, нижняя панель/);
  const s = (await t.probe()).structure;
  assert.ok(s.tabbar && s.grid?.cols === 1);
  await t.shot(path.join(SHOTS, '7-mobile-from-real.jpg'));
  await t.page.close();
});
