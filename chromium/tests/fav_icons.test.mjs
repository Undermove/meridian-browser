// Favorite tiles' icons are drawn at the tile's full icon size, as in Arc: a site with only a 16 px icon
// and a site with a big one both fill the tile's 20 px. A tile asks chrome://favicon2 for the largest
// size there is (32 at 2x); rows keep 16.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { launch, SB } from './harness.mjs';

// A square PNG of one colour.
function solidPng(size, [r, g, b]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([len, Buffer.from(type), data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const todayRow = (title) => `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(title)})?.shadowRoot.querySelector('.row')`;
const tileImg = (title) => `[...${SB}.querySelectorAll('meridian-fav')].find((f) => f.item?.title === ${JSON.stringify(title)})?.shadowRoot.querySelector('.fav img')`;

test('favorite tiles draw their icons at the full tile size, a 16 px icon as much as a big one', async () => {
  const icons = { '/small.png': solidPng(16, [200, 30, 30]), '/big.png': solidPng(128, [30, 30, 200]) };
  const server = http.createServer((req, res) => {
    if (icons[req.url]) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(icons[req.url]); return; }
    const big = req.url.startsWith('/big');
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<title>${big ? 'Big' : 'Small'}</title><link rel="icon" href="/${big ? 'big' : 'small'}.png"${big ? ' sizes="128x128"' : ' sizes="16x16"'}><h1>hi</h1>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const b = await launch([`${base}/small`, `${base}/big`]);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2 && !!${todayRow('Small')} && !!${todayRow('Big')}`, 15000);
    // The asked size follows the drawn size.
    const urls = await b.eval(`(() => { const s = app.$.tabstrip; return [s.faviconFor({ url: 'https://example.com/' }, null), s.faviconFor({ url: 'https://example.com/' }, null, 32)]; })()`);
    assert.match(urls[0], /[?&]size=16&scaleFactor=2x/, 'rows: 16');
    assert.match(urls[1], /[?&]size=32&scaleFactor=2x/, 'tiles: 32');

    // Both sites as favorites, once their icons have arrived.
    for (const title of ['Small', 'Big']) {
      await b.waitFor(`(() => { const i = ${todayRow(title)}?.querySelector('.favicon img'); return !!i && i.complete && i.naturalWidth > 0 && (i.getAttribute('src') || '').startsWith('data:'); })()`, 15000);
      await b.drag(todayRow(title), `${SB}.getElementById('favorites')`);
      await b.waitFor(`!!${tileImg(title)}`);
    }
    for (const title of ['Small', 'Big']) {
      await b.waitFor(`(() => { const i = ${tileImg(title)}; return !!i && i.complete && i.naturalWidth > 0; })()`, 15000);
      const g = await b.eval(`(() => { const i = ${tileImg(title)}; const r = i.getBoundingClientRect(); return { src: i.getAttribute('src'), w: r.width, h: r.height, nw: i.naturalWidth }; })()`);
      assert.ok(g.src.startsWith('data:') || /size=32&/.test(g.src), `${title}: the tile asks for 32: ${g.src}`);
      assert.ok(Math.abs(g.w - 20) < 0.5 && Math.abs(g.h - 20) < 0.5, `${title}: drawn at the tile's full 20px (from ${g.nw} real pixels), not ${g.w}x${g.h}`);
    }
  } finally {
    await b.close();
    server.close();
  }
});
