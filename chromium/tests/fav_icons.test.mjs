// Favorite tiles' icons are sharp: a tile asks chrome://favicon2 for its drawn size (32 at 2x), rows
// keep 16, and a tile never draws an icon larger than its real pixels (a small icon or the fallback stays
// crisp, a bit smaller in the middle of the tile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, SB } from './harness.mjs';

const page = (t) => `data:text/html,<title>${t}</title><h1>${t}</h1>`;
const todayRow = (title) => `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(title)})?.shadowRoot.querySelector('.row')`;

test('favorite tiles ask for icons at their size and never draw them larger than they are', async () => {
  const b = await launch([page('One'), page('Two')]);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2`);
    // The asked size follows the drawn size.
    const urls = await b.eval(`(() => { const s = app.$.tabstrip; return [s.faviconFor({ url: 'https://example.com/' }, null), s.faviconFor({ url: 'https://example.com/' }, null, 32)]; })()`);
    assert.match(urls[0], /[?&]size=16&scaleFactor=2x/, 'rows: 16');
    assert.match(urls[1], /[?&]size=32&scaleFactor=2x/, 'tiles: 32');
    // Rows still ask for 16.
    const rowSrc = await b.eval(`${todayRow('Two')}.querySelector('.favicon img').getAttribute('src')`);
    assert.ok(rowSrc.startsWith('data:') || /size=16&/.test(rowSrc), rowSrc);

    // A favorite: its tile's icon, once loaded, is drawn at most at its real size.
    await b.drag(todayRow('One'), `${SB}.getElementById('favorites')`);
    await b.waitFor(`${SB}.querySelectorAll('meridian-fav').length === 1`);
    const img = `${SB}.querySelector('meridian-fav').shadowRoot.querySelector('.fav img')`;
    await b.waitFor(`(() => { const i = ${img}; return !!i && i.complete && i.naturalWidth > 0; })()`, 15000);
    const g = await b.eval(`(() => { const i = ${img}; const r = i.getBoundingClientRect(); return { src: i.getAttribute('src'), w: r.width, h: r.height, nw: i.naturalWidth, dpr: devicePixelRatio }; })()`);
    assert.ok(g.src.startsWith('data:') || /size=32&/.test(g.src), `tile asks for 32: ${g.src}`);
    assert.ok(g.w * g.dpr <= g.nw + 0.5, `drawn ${g.w}px at ${g.dpr}x from ${g.nw} real pixels`);
    assert.ok(g.w <= 20 && g.w > 0 && Math.abs(g.w - g.h) < 0.5, `square, at most the tile's 20px: ${g.w}x${g.h}`);
  } finally { await b.close(); }
});
