// Favorite tiles' icons are drawn at the tile's full icon size, as in Arc: a site with only a 16 px icon
// and a site with a big one both fill the tile's 20 px. A tile asks chrome://favicon2 for the largest
// size there is (32 at 2x); rows keep 16. And they are sharp: a page that declares an
// apple-touch-icon besides its 16 px favicon (as Gmail does) gets that one on its tile, kept with its
// favicon (never from Google's favicon server).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function pngCentre(png) {
  let pos = 8, width = 0, height = 0, type = 0;
  const idat = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos), kind = png.toString('latin1', pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); type = data[9]; }
    if (kind === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3, stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      out[y * stride + x] = (v + pred) & 255;
    }
  }
  const i = (Math.floor(height / 2) * width + Math.floor(width / 2)) * bpp;
  return [out[i], out[i + 1], out[i + 2]];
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

test('a favorite tile shows the page\'s apple-touch-icon, not its 16 px favicon', async () => {
  const icons = { '/small.png': solidPng(16, [200, 30, 30]), '/touch.png': solidPng(180, [30, 30, 200]) };
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    if (icons[req.url]) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(icons[req.url]); return; }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url.startsWith('/mail')
      ? '<title>Mail</title><link rel="icon" href="/small.png" sizes="16x16"><link rel="apple-touch-icon" href="/touch.png"><h1>mail</h1>'
      : '<title>Plain</title><link rel="icon" href="/small.png" sizes="16x16"><h1>plain</h1>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const b = await launch([`${base}/mail`, `${base}/plain`]);
  // The colour in the middle of the image the UI page loaded from `src`, read back through DevTools.
  const colour = async (src) => {
    await b.cdp.send('Page.enable', {});
    await b.eval(`(async () => { const img = new Image(); img.src = ${JSON.stringify(src)}; await img.decode().catch(() => {}); return true; })()`);
    const { frameTree } = await b.cdp.send('Page.getFrameTree', {});
    const { content, base64Encoded } = await b.cdp.send('Page.getResourceContent', { frameId: frameTree.frame.id, url: src });
    return pngCentre(Buffer.from(content, base64Encoded ? 'base64' : 'binary'));
  };
  const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) < 40);
  try {
    await b.waitFor(`!!${todayRow('Mail')} && !!${todayRow('Plain')}`, 15000);
    for (const title of ['Mail', 'Plain']) {
      await b.waitFor(`(() => { const i = ${todayRow(title)}?.querySelector('.favicon img'); return !!i && (i.getAttribute('src') || '').startsWith('data:'); })()`, 15000);
      await b.drag(todayRow(title), `${SB}.getElementById('favorites')`);
      await b.waitFor(`!!${tileImg(title)}`);
    }
    // Mail: its tile switches to the big icon (a chrome://favicon2 address that asks for it).
    await b.waitFor(`(() => { const i = ${tileImg('Mail')}; return !!i && /meridianLarge=1/.test(i.getAttribute('src')) && i.complete && i.naturalWidth >= 64; })()`, 15000);
    const mail = await b.eval(`(() => { const i = ${tileImg('Mail')}; const r = i.getBoundingClientRect(); return { src: i.src, w: r.width, h: r.height, nw: i.naturalWidth }; })()`);
    assert.ok(Math.abs(mail.w - 20) < 0.5 && Math.abs(mail.h - 20) < 0.5, `still the tile's 20px: ${mail.w}x${mail.h}`);
    assert.ok(near(await colour(mail.src), [30, 30, 200]), 'the apple-touch-icon (blue), not the 16 px favicon (red)');
    assert.ok(hits.includes('/touch.png'), 'fetched from the page itself');
    // Plain: no bigger icon declared, its favicon stays.
    await sleep(1500);
    const plain = await b.eval(`${tileImg('Plain')}.getAttribute('src')`);
    assert.ok(plain.startsWith('data:') || !/meridianLarge=1&l=/.test(plain), plain.slice(0, 80));
  } finally {
    await b.close();
    server.close();
  }
});
