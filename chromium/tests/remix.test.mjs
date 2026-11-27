// Ремикс (behind the Remix flag): the site mixed with another open tab and a wish, with real clicks
// in the panel; the AI is a stand-in Anthropic API that answers with remixes the way the real one
// does (one JSON object: css, js, summary). Checked on the page itself: the remix's CSS and its
// script's restructuring, a chat step and its undo, «Мои ремиксы» on/off, and the picture guard (a
// round that collapses the site's pictures is rolled back and asked again).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const KEY = 'sk-ant-test-000000000000000000000000';
const H = 'app.$.tabstrip.handler_';
const SC = 'app.$.siteControl.shadowRoot';
const RP = 'app.$.remixPanel.shadowRoot';

const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="tomato"/></svg>';
const SHOP = `<!doctype html><title>Shop</title><body style="margin:0;font-family:Arial">
<header id=top style="height:48px;background:#eee">Shop</header>
<main style="display:grid;grid-template-columns:repeat(3,160px);gap:12px;padding:12px">
${[1, 2, 3, 4, 5, 6].map((i) => `<div class=card><div class=pic><img src="/pic.svg?${i}" width=120 height=120 alt=""></div><b>Pizza ${i}</b><button>Add</button></div>`).join('\n')}
</main>`;
const SOURCE = '<!doctype html><title>Tube</title><body style="margin:0;background:#0f0f0f;color:#fff"><header>Tube</header><p>Shelves of cards</p>';

function sites() {
  const serve = (html) => http.createServer((req, res) => {
    if (req.url.startsWith('/pic.svg')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(PIC); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html);
  });
  const shop = serve(SHOP), source = serve(SOURCE);
  return Promise.all([
    new Promise((r) => shop.listen(0, '127.0.0.1', r)),
    new Promise((r) => source.listen(0, '127.0.0.1', r)),
  ]).then(() => ({
    shop: `http://127.0.0.1:${shop.address().port}/`,
    // Another site: another host name.
    source: `http://localhost:${source.address().port}/`,
    close: () => { shop.close(); source.close(); },
  }));
}

const MIX = { name: 'Shop × Tube', summary: 'Карточки скруглены, над шапкой метка.',
  css: '.card{border-radius:20px !important;box-shadow:0 4px 12px rgba(0,0,0,.2) !important}',
  js: "remix.each('header', (el) => el.prepend(remix.h('span', {class: 'rmx-badge'}, 'Remix')));" };
const GLASS = { ...MIX, summary: 'Шапка стеклянная.', css: MIX.css + 'header{backdrop-filter:blur(8px) !important}' };
const COLLAPSE = { name: 'Flat', summary: 'Плоско.', css: '.pic{height:0 !important}.pic img{height:100% !important}.card{border-radius:4px !important}', js: '' };
const FIXED = { name: 'Flat', summary: 'Плоско, картинки на месте.', css: '.pic{aspect-ratio:1 !important}.card{border-radius:4px !important}', js: '' };

// The stand-in Anthropic API: a remix for each Remix turn, by what the turn says.
function standInApi() {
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
      const answer = /rolled back/.test(text) ? FIXED
        : /^Round \d/.test(text) ? { done: true, summary: 'Похоже.' }
        : /collapse/.test(text) ? COLLAPSE
        : /A change to the current remix/.test(text) ? GLASS
        : MIX;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [] } });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'end_turn' } });
      send('message_stop', {});
      res.end();
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, turns, base: `http://127.0.0.1:${server.address().port}` })));
}

const visiblePictures = `[...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.width >= 40 && r.height >= 40; }).length`;

test('Ремикс: mix with another tab and a wish, a chat step and its undo, «Мои ремиксы», and a round that loses the pictures is rolled back', async () => {
  const s = await sites();
  const api = await standInApi();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: {} }));
  const b = await launch([s.source, s.shop], { profile, args: [`--meridian-ai-base-url=${api.base}`] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2`);
    assert.deepEqual(await b.eval(`${H}.setAiKey(${JSON.stringify(KEY)})`), { ok: true, error: '' });
    await b.eval(`localStorage.setItem('meridian.remix', '1')`);
    const page = await b.page(s.shop);
    await page.waitFor(`document.readyState === 'complete' && ${visiblePictures} === 6`);

    // The shop's tab is the one in front (the other site opened first and has the window).
    const shopRow = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.url.startsWith(${JSON.stringify(s.shop)}))`;
    if (!(await b.eval(`${shopRow}.tab.isActive`))) await b.click(`${shopRow}.shadowRoot.querySelector('.row')`);
    // The shop's controls: «Ремикс» (marked as new) opens the panel.
    await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host')?.textContent === '127.0.0.1'`);
    await b.click('app.$.locationIconButton');
    await b.waitFor(`app.$.siteControl.open && !!${SC}.getElementById('remixHint')`);
    assert.match(await b.eval(`${SC}.getElementById('remixHint').textContent`), /Ремикс/);
    await b.click(`${SC}.getElementById('remixHint')`);
    await b.waitFor(`app.$.remixPanel.open && !!${RP}.getElementById('mix')`);

    // Quiet: one primary action; the other tab as a chip; no «Мобильная» for a site without an app.
    assert.equal(await b.eval(`${RP}.querySelectorAll('.primary').length`), 1);
    assert.equal(await b.eval(`!!${RP}.querySelector('.target')`), false);
    assert.equal(await b.eval(`${RP}.getElementById('mix').disabled`), true, 'nothing to mix with yet');
    await b.click(`${RP}.querySelector('.chip[data-url^="http://localhost"]')`);
    await b.click(`${RP}.getElementById('wish')`);
    await b.type('как Tube');
    await b.waitFor(`!${RP}.getElementById('mix').disabled`);
    await b.click(`${RP}.getElementById('mix')`);

    // Two rounds (the second says done); the remix on the page: CSS live, the script after a reload.
    await page.waitFor(`getComputedStyle(document.querySelector('.card')).borderTopLeftRadius === '20px' && !!document.querySelector('header .rmx-badge')`, 30000);
    await b.waitFor(`!app.$.remixPanel.busy_ && !!app.$.remixPanel.remix_`, 30000);
    const first = api.turns.find((t) => /Remix this site/.test(t.text));
    assert.ok(first, 'a Remix turn reached the AI');
    assert.match(first.system, /Meridian Remix/);
    assert.ok(first.images >= 2, `the page and the source tab as pictures (${first.images})`);
    assert.match(first.text, /TARGET PAGE \(measured\)/);
    assert.match(first.text, /SOURCE TAB 1 \(measured style\)/);
    assert.equal(await page.eval(visiblePictures), 6, 'the pictures stay');
    assert.match(await b.eval(`${RP}.querySelector('.msg.ai')?.textContent || ''`), /Карточки скруглены/);

    // A chat step, then its undo.
    await b.click(`${RP}.getElementById('say')`);
    await b.type('сделай шапку стеклянной');
    await b.click(`${RP}.getElementById('send')`);
    await page.waitFor(`getComputedStyle(document.querySelector('header')).backdropFilter.includes('blur')`, 30000);
    await b.waitFor(`!app.$.remixPanel.busy_ && !!${RP}.getElementById('undoStep')`, 30000);
    await b.click(`${RP}.getElementById('undoStep')`);
    await page.waitFor(`getComputedStyle(document.querySelector('header')).backdropFilter === 'none'`, 15000);
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.card')).borderTopLeftRadius`), '20px', 'the mix stays');

    // «Мои ремиксы» behind «…»: off shows the site as it was, on brings the remix back.
    await b.click(`${RP}.getElementById('more')`);
    await b.click(`${RP}.querySelector('.menu [data-view="list"]')`);
    await b.waitFor(`${RP}.querySelectorAll('.item').length === 1`);
    await b.click(`${RP}.querySelector('.item .switch')`);
    await page.waitFor(`getComputedStyle(document.querySelector('.card')).borderTopLeftRadius === '0px' && !document.querySelector('.rmx-badge')`, 15000);
    await b.click(`${RP}.querySelector('.item .switch')`);
    await page.waitFor(`getComputedStyle(document.querySelector('.card')).borderTopLeftRadius === '20px'`, 15000);

    // The picture guard: a new remix whose first round collapses the pictures' boxes is rolled back,
    // the AI hears which pictures went, and its fixed answer keeps all six.
    await b.click(`${RP}.getElementById('more')`);
    await b.click(`${RP}.querySelector('.menu [data-view="new"]')`);
    await b.click(`${RP}.getElementById('wish')`);
    await b.type('collapse it flat');
    await b.click(`${RP}.getElementById('mix')`);
    await b.waitFor(`!app.$.remixPanel.busy_ && app.$.remixPanel.remix_?.name === 'Remix: Flat'`, 45000);
    const retry = api.turns.find((t) => /rolled back/.test(t.text));
    assert.ok(retry, 'the AI was told the round was rolled back');
    assert.match(retry.text, /of the site's 6 pictures/);
    await page.waitFor(`getComputedStyle(document.querySelector('.card')).borderTopLeftRadius === '4px'`, 15000);
    assert.equal(await page.eval(visiblePictures), 6, 'all pictures visible after the guard');
  } finally {
    await b.close();
    api.server.close();
    s.close();
  }
});
