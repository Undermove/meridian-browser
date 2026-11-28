// Ремикс (behind the Remix flag), the owner's acceptance test «замиксовать сайт Додо Пиццы с Ютубом»
// on local stand-ins (fixtures/remix/sites.mjs: a Dodo menu page shaped like dodopizza.ru, a YouTube
// channel «Videos» page, YouTube's empty home), with real clicks in the panel. The AI is a stand-in
// Anthropic API that answers the way the new brief asks (tools/remix/engine/answers/*.json: the
// layout kit over the site's real items + CSS), or with what the real Claude answered on 27.11.
// Checked on the page itself: an empty source is caught before any AI turn; Dodo rebuilt like
// YouTube (top bar with search, left rail, chips, 4 columns of 16:9 cards) with every price and
// picture, and the site's own dialog and cart behind the cards; a chat step and its undo;
// «Мои ремиксы» on/off; a round that hides the prices is rolled back and re-asked; «Мобильная» with
// the YouTube tab = a YouTube-like Dodo app in a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, SB } from './harness.mjs';
import { serveSites, PRICE_COUNT } from './fixtures/remix/sites.mjs';

const KEY = 'sk-ant-test-000000000000000000000000';
const H = 'app.$.tabstrip.handler_';
const SC = 'app.$.siteControl.shadowRoot';
const RP = 'app.$.remixPanel.shadowRoot';
const here = path.dirname(fileURLToPath(import.meta.url));
const answer = (name) => JSON.parse(fs.readFileSync(path.join(here, '../tools/remix/engine/answers', name + '.json'), 'utf8')).answer;

const GOOD = answer('good-site');
const MOBILE = answer('good-mobile');
const DARK_HEADER = JSON.stringify({ ...JSON.parse(GOOD), summary: 'Шапка тёмная.',
  css: JSON.parse(GOOD).css + '\n#remix-root .rmx-header{background:#0f0f0f !important}' });
const NO_PRICES = JSON.stringify({ name: 'Без цен', summary: 'Убрал цены.', css: '.hmKidb{display:none !important}', js: '' });

// The stand-in Anthropic API: a remix for each Remix turn, by what the turn says.
function standInApi(pick = null) {
  const turns = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => body += c);
    req.on('end', () => {
      const json = JSON.parse(body || '{}');
      if (!json.stream) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'H' }], stop_reason: 'max_tokens' }));
      }
      const last = json.messages[json.messages.length - 1];
      const parts = Array.isArray(last.content) ? last.content : [{ type: 'text', text: last.content }];
      const text = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
      turns.push({ system: String(json.system || ''), text, images: parts.filter((p) => p.type === 'image').length });
      const reply = pick ? pick(text) : /MOBILE APP/.test(text) ? MOBILE
        : /A change to the current remix/.test(text) ? DARK_HEADER
        : /без цен/.test(text) && !/rolled back/.test(text) ? NO_PRICES
        : GOOD;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [] } });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'end_turn' } });
      send('message_stop', {});
      res.end();
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, turns, base: `http://127.0.0.1:${server.address().port}` })));
}

const cols = `(() => { const r = [...document.querySelectorAll('#remix-root .rmx-thumb')].map((e) => e.getBoundingClientRect()).filter((x) => x.width > 0);
  return r.length ? new Set(r.filter((x) => Math.abs(x.top - r[0].top) < 4).map((x) => Math.round(x.left))).size : 0; })()`;
const prices = `document.querySelectorAll('#remix-root .rmx-badge').length`;
// Columns that fit the page as it is (Meridian's sidebar takes part of the window): as many 220-px
// cards as fit, at least 3; no page wider than the window.
const fits = `(() => { const g = document.querySelector('#remix-root .rmx-grid'); if (!g) return false;
  const cs = getComputedStyle(g), gap = parseFloat(cs.columnGap) || 0, w = g.getBoundingClientRect().width;
  const want = Math.max(1, Math.floor((w + gap) / (220 + gap)));
  return ${cols} === want && want >= 3 && document.documentElement.scrollWidth <= innerWidth + 2; })()`;

test('Ремикс «Додо × YouTube»: empty source caught, YouTube-like Dodo over its real menu, chat step and undo, «Мои ремиксы», price guard, «Мобильная»', async () => {
  const s = await serveSites();
  const api = await standInApi();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: {} }));
  const b = await launch([s.youtubeHome, s.youtube, s.dodo], { profile, args: [`--meridian-ai-base-url=${api.base}`] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 3`);
    assert.deepEqual(await b.eval(`${H}.setAiKey(${JSON.stringify(KEY)})`), { ok: true, error: '' });
    await b.eval(`localStorage.setItem('meridian.remix', '1')`);
    const page = await b.page(s.dodo);
    await page.waitFor(`document.readyState === 'complete' && document.querySelectorAll('article').length === 28`);

    // Dodo's tab in front; its controls: «Ремикс» opens the panel.
    const dodoRow = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.url.startsWith(${JSON.stringify(s.dodo)}))`;
    if (!(await b.eval(`${dodoRow}.tab.isActive`))) await b.click(`${dodoRow}.shadowRoot.querySelector('.row')`);
    await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host')?.textContent === '127.0.0.1'`);
    await b.click('app.$.locationIconButton');
    await b.waitFor(`app.$.siteControl.open && !!${SC}.getElementById('remixHint')`);
    await b.click(`${SC}.getElementById('remixHint')`);
    await b.waitFor(`app.$.remixPanel.open && !!${RP}.getElementById('mix')`);
    assert.equal(await b.eval(`${RP}.querySelectorAll('.primary').length`), 1);
    assert.equal(await b.eval(`${RP}.querySelectorAll('.target button').length`), 2, '«Сайт | Мобильная» on any site');
    assert.equal(await b.eval(`${RP}.getElementById('mix').disabled`), true, 'nothing to mix with yet');

    // 1. The empty YouTube home: said before any AI turn, with where to go instead.
    const chip = (u) => `${RP}.querySelector('.chip[data-url="${u}"]')`;
    await b.click(chip(s.youtubeHome));
    await b.click(`${RP}.getElementById('mix')`);
    await b.waitFor(`!!${RP}.getElementById('warning')`, 20000);
    assert.match(await b.eval(`${RP}.getElementById('warning').textContent`), /(почти пусто|almost empty)[\s\S]*youtube\.com\/@YouTube\/videos/);
    assert.equal(api.turns.length, 0, 'no AI turn for an empty source');

    // 2. The channel page instead: one AI turn, and Dodo is YouTube now.
    await b.click(chip(s.youtubeHome));
    assert.equal(await b.eval(`!!${RP}.getElementById('warning')`), false, 'the warning goes with the chip');
    await b.click(chip(s.youtube));
    await b.click(`${RP}.getElementById('wish')`);
    await b.type('как Ютуб');
    const t0 = Date.now();
    await b.click(`${RP}.getElementById('mix')`);
    await page.waitFor(`!!document.querySelector('#remix-root .rmx-header input[type=search]') && ${fits}`, 45000);
    await b.waitFor(`!app.$.remixPanel.busy_ && !!app.$.remixPanel.remix_`, 45000);
    console.log(`# mix with the stand-in: ${Date.now() - t0} ms`);
    assert.equal(api.turns.length, 1, 'one AI turn: the check found nothing to fix');
    const first = api.turns[0];
    assert.match(first.system, /Meridian Remix[\s\S]*remix\.layout\(spec\)/);
    assert.ok(first.images >= 2, `the page and the source tab as pictures (${first.images})`);
    assert.match(first.text, /BLUEPRINT: top bar 56px #ffffff with a search box/);
    assert.match(first.text, /TARGET CONTENT \(remix\.data\(\)\): 32 items/);
    assert.match(first.text, /TARGET PAGE \(measured\)/);
    assert.equal(await page.eval(`!!document.querySelector('#remix-root .rmx-rail')`), true);
    assert.equal(await page.eval(`document.querySelectorAll('#remix-root .rmx-chip').length`), 7);
    assert.equal(await page.eval(prices), PRICE_COUNT, 'every price');
    assert.match(await b.eval(`${RP}.querySelector('.msg.ai')?.textContent || ''`), /как канал YouTube/);
    // The site's own dialog and cart behind a card.
    await page.eval(`document.querySelector('#remix-root .rmx-group[data-title="Пиццы"] .rmx-thumb').dispatchEvent(new MouseEvent('click', {bubbles: true}))`);
    await page.waitFor(`!!document.querySelector('.modal .add')`, 10000);
    await page.eval(`document.querySelector('.modal .add').click()`);
    await page.waitFor(`/Корзина\\D*1/.test(document.querySelector('#remix-root .rmx-cart').textContent)`, 10000);

    // 3. A chat step, then its undo.
    await b.click(`${RP}.getElementById('say')`);
    await b.type('сделай шапку тёмной');
    await b.click(`${RP}.getElementById('send')`);
    await page.waitFor(`getComputedStyle(document.querySelector('#remix-root .rmx-header')).backgroundColor === 'rgb(15, 15, 15)'`, 30000);
    await b.waitFor(`!app.$.remixPanel.busy_ && !!${RP}.getElementById('undoStep')`, 30000);
    await b.click(`${RP}.getElementById('undoStep')`);
    await page.waitFor(`getComputedStyle(document.querySelector('#remix-root .rmx-header')).backgroundColor === 'rgb(255, 255, 255)'`, 15000);

    // 4. «Мои ремиксы»: off shows the site as it was, on brings the remix back.
    await b.click(`${RP}.getElementById('more')`);
    await b.click(`${RP}.querySelector('.menu [data-view="list"]')`);
    await b.waitFor(`${RP}.querySelectorAll('.item').length === 1`);
    await b.click(`${RP}.querySelector('.item .switch')`);
    await page.waitFor(`!document.querySelector('#remix-root') && document.querySelectorAll('article').length === 28`, 15000);
    await b.click(`${RP}.querySelector('.item .switch')`);
    await page.waitFor(fits, 15000);
    await b.click(`${RP}.querySelector('.item .switch')`);
    await page.waitFor(`!document.querySelector('#remix-root')`, 15000);

    // 5. The price guard: a round that hides the prices is rolled back, the AI hears it, its fix stays.
    await b.click(`${RP}.getElementById('more')`);
    await b.click(`${RP}.querySelector('.menu [data-view="new"]')`);
    await b.click(chip(s.youtube));
    await b.click(`${RP}.getElementById('wish')`);
    await b.type('без цен');
    await b.click(`${RP}.getElementById('mix')`);
    await b.waitFor(`!app.$.remixPanel.busy_ && app.$.remixPanel.remix_?.name === 'Remix: Без цен'`, 60000);
    const heard = api.turns.find((t) => /prices visible, so it was rolled back/.test(t.text));
    assert.ok(heard, 'the AI was told the round was rolled back');
    await page.waitFor(`${prices} === ${PRICE_COUNT}`, 15000);

    // 6. «Мобильная» with the YouTube tab: a YouTube-like Dodo app in a phone (any site, not the canned app).
    await b.click(`${RP}.getElementById('more')`);
    await b.click(`${RP}.querySelector('.menu [data-view="new"]')`);
    await b.click(chip(s.youtube));
    await b.click(`${RP}.querySelector('.target [data-target="mobile"]')`);
    await b.click(`${RP}.getElementById('mix')`);
    await page.waitFor(`!!document.querySelector('#remix-root .rmx-phone .rmx-tabbar') && document.querySelector('#remix-root .rmx-phone').getBoundingClientRect().width === 390`, 45000);
    await b.waitFor(`!app.$.remixPanel.busy_`, 45000);
    assert.ok(api.turns.some((t) => /MAKE: a MOBILE APP/.test(t.text) && /BLUEPRINT/.test(t.text)), 'the mobile turn had the YouTube blueprint');
    assert.equal(await page.eval(cols), 1, 'one card per row');
    assert.equal(await page.eval(prices), PRICE_COUNT);
  } finally {
    await b.close();
    api.server.close();
    s.close();
  }
});

// Shared by the regressions below: Dodo's tab in front, its «Ремикс» panel open.
async function openPanel(b, url) {
  const row = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.url.startsWith(${JSON.stringify(url)}))`;
  if (!(await b.eval(`${row}.tab.isActive`))) await b.click(`${row}.shadowRoot.querySelector('.row')`);
  await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host')?.textContent === '127.0.0.1'`);
  await b.click('app.$.locationIconButton');
  await b.waitFor(`app.$.siteControl.open && !!${SC}.getElementById('remixHint')`);
  assert.equal(await b.eval(`!!${SC}.querySelector('#remixHint .remix-mark svg')`), true, 'the Remix mark');
  await b.click(`${SC}.getElementById('remixHint')`);
  await b.waitFor(`app.$.remixPanel.open && !!${RP}.getElementById('mix')`);
}

async function start(urls, pick) {
  const s = await serveSites();
  const api = await standInApi(pick);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: {} }));
  const b = await launch(urls(s), { profile, args: [`--meridian-ai-base-url=${api.base}`] });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === ${urls(s).length}`);
  assert.deepEqual(await b.eval(`${H}.setAiKey(${JSON.stringify(KEY)})`), { ok: true, error: '' });
  await b.eval(`localStorage.setItem('meridian.remix', '1')`);
  return { s, api, b, done: async () => { await b.close(); api.server.close(); s.close(); } };
}

test('Ремикс with no other tab open: «Популярные» YouTube works from its bundled blueprint', async () => {
  const { s, api, b, done } = await start((s) => [s.dodo]);
  try {
    const page = await b.page(s.dodo);
    await page.waitFor(`document.querySelectorAll('article').length === 28`);
    await openPanel(b, s.dodo);
    assert.deepEqual(await b.eval(`[...${RP}.querySelectorAll('.chips.popular .chip')].map((c) => c.textContent.trim().replace(/^\\S+\\s*/, ''))`).then((x) => x.length >= 4), true);
    await b.click(`${RP}.querySelector('.chips.popular .chip[data-id="youtube"]')`);
    await b.click(`${RP}.getElementById('mix')`);
    await page.waitFor(`!!document.querySelector('#remix-root .rmx-header input[type=search]')`, 45000);
    await b.waitFor(`!app.$.remixPanel.busy_ && !!app.$.remixPanel.remix_`, 45000);
    assert.match(api.turns[0].text, /SOURCE 1 \(no picture: its blueprint below\): the website "YouTube"[\s\S]*BLUEPRINT: top bar 56px/);
  } finally { await done(); }
});

test('beta5 regressions on live dodopizza.ru (snapshot): the real Claude answers are kept; the owner\'s CSS-only answer still rebuilds; no «ИИ не дал ничего»', async () => {
  const B5 = [answer('b5-site-1'), answer('b5-site-2')];
  let n = 0;
  const { s, api, b, done } = await start((s) => [s.youtube, s.dodoLive], () => (n++ < 2 ? B5[n - 1] : answer('owner-css-shorts')));
  try {
    const page = await b.page(s.dodoLive);
    await page.waitFor(`document.querySelectorAll('article').length > 200`);
    await openPanel(b, s.dodoLive);
    await b.click(`${RP}.querySelector('.chip[data-url="${s.youtube}"]')`);
    await b.click(`${RP}.getElementById('wish')`);
    await b.type('как Ютуб');
    await b.click(`${RP}.getElementById('mix')`);
    await b.waitFor(`!app.$.remixPanel.busy_ && (!!app.$.remixPanel.remix_ || !!app.$.remixPanel.error_)`, 90000);
    assert.equal(await b.eval(`app.$.remixPanel.error_`), '');
    await page.waitFor(`document.querySelectorAll('#remix-root .rmx-card').length > 200`, 15000);
    assert.equal(await page.eval(fits), true, 'columns fit the page, at least 3, no overflow');
    assert.equal(await page.eval(`[...document.querySelectorAll('#remix-root .rmx-title')].some((e) => /Доставка пиццы/.test(e.textContent))`), false);
    // The owner's message as a chat step on it (stand-in answers with CSS only): still the rebuilt page.
    await b.click(`${RP}.getElementById('say')`);
    await b.type('Смешай так чтобы был сайт в виде этого ютуба');
    await b.click(`${RP}.getElementById('send')`);
    await b.waitFor(`!app.$.remixPanel.busy_`, 60000);
    assert.equal(await b.eval(`app.$.remixPanel.error_`), '');
    await page.waitFor(`!!document.querySelector('#remix-root .rmx-rail')`, 15000);
    assert.ok(api.turns.length <= 3);
  } finally { await done(); }
});
