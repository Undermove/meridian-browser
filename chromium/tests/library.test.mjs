// The Library, as Arc's: the sidebar's own corner button opens it (hovering it first shows the
// latest downloads), and it takes the sidebar's place only — the page stays, beside it. A rail of
// sections (Media, Downloads, Easels, Spaces, Boosts, Archived Tabs) and a column with a search
// ("Search Media…"), Filter on Downloads and Archived Tabs, newest first in groups by day; Spaces
// lay their cards out wider. ← (Exit Library) and Esc return. Downloads are every finished one
// Chromium keeps, not only this session's; "Remove from list" leaves the file where it is.
// MERIDIAN_LIBRARY_SHOTS=<dir>: screenshots of each section there (to compare with Arc's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, SB } from './harness.mjs';

const H = 'app.$.tabstrip.handler_';
const L = 'app.$.library.shadowRoot';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A real 8×8 PNG (a red square), so the preview is a picture of the file.
function png() {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 8 }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array(8).fill([255, 0, 0]).flat())])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function server() {
  const s = http.createServer((req, res) => {
    if (req.url === '/photo.png') {
      res.writeHead(200, { 'content-type': 'image/png', 'content-disposition': 'attachment; filename="photo.png"' });
      res.end(png());
    } else if (req.url === '/notes.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="notes.pdf"' });
      res.end('%PDF-1.4\n%fake\n');
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<title>Page ${req.url}</title><h1>${req.url}</h1>`);
    }
  });
  return s;
}

function profileWithDownloads() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-dl-')));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: dir, prompt_for_download: false, directory_upgrade: true },
  }));
  return { profile, dir };
}

const text = (b, sel) => b.eval(`(${sel})?.textContent.replace(/\\s+/g, ' ').trim()`);
const names = (b) => b.eval(`[...${L}.querySelectorAll('#list .item .i-name')].map((e) => e.textContent.trim())`);
const rect = (b, sel) => b.eval(`(() => { const r = (${sel}).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
const SHOTS = process.env.MERIDIAN_LIBRARY_SHOTS;
async function shot(b, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await sleep(400);
  await b.screenshot(path.join(SHOTS, `${name}.png`));
}
const hover = async (b, sel) => b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(await b.point(sel)) });
// The page's place (the active tab's webview) — it stays while the Library is open.
const PAGE = `app.$.contentRegion.activeWebview`;

async function typeSearch(b, value) {
  await b.click(`${L}.querySelector('#search')`);
  await b.eval(`(() => { const i = ${L}.querySelector('#search'); i.select(); return true; })()`);
  await b.type(value);
}

test('Library: the corner button (latest downloads on hover), in the sidebar\'s place; Media, Downloads with a filter and search; Remove from list keeps the file', async () => {
  const s = server();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${s.address().port}${p}`;
  const { profile, dir } = profileWithDownloads();
  let b = await launch([url('/home')], { profile, args: ['--lang=en-US'] });
  try {
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Page /home')`);
    for (const f of ['/photo.png', '/notes.pdf']) {
      await b.eval(`app.$.tabstrip.openUrl(${JSON.stringify(url(f))})`);
      for (let i = 0; i < 100 && !fs.existsSync(path.join(dir, f.slice(1))); i++) await sleep(100);
    }
    await b.waitFor(`${H}.getLibraryDownloads().then((r) => r.downloads.length === 2)`, 15000);

    // No extra button: the sidebar's own bottom-left corner is the Library's.
    assert.equal(await b.eval(`${SB}.getElementById('bottom').firstElementChild.id`), 'downloadsButton');
    assert.equal(await b.eval(`!!${SB}.getElementById('libraryButton')`), false);
    assert.equal(await b.eval(`${SB}.getElementById('downloadsButton').title`), 'Library');
    // Hovering it first shows the latest downloads above the bottom bar…
    await hover(b, `${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`!${SB}.getElementById('downloads').hidden`);
    await b.waitFor(`[...${SB}.querySelectorAll('#downloads .dl-name')].map((e) => e.textContent).join() === 'notes.pdf,photo.png'`);
    // …and moving off it puts them away.
    await hover(b, `${SB}.getElementById('newTabButton')`);
    await b.waitFor(`${SB}.getElementById('downloads').hidden`);

    // A click: the Library, in the sidebar's place; the page stays beside it.
    const pageBefore = await rect(b, `app.$.contentRegion`);
    await b.click(`${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`app.$.library.open && app.hasAttribute('library-open')`);
    await b.waitFor(`${SB}.getElementById('downloads').hidden`);
    await b.point(`app.$.library`);  // once it has slid in
    const lib = await rect(b, `app.$.library`);
    const page = await rect(b, `app.$.contentRegion`);
    assert.equal(lib.x, 0);
    assert.ok(lib.w >= 380 && lib.w <= 440, `the rail and a sidebar-wide column: ${lib.w}`);
    assert.ok(page.w > 600 && page.x >= lib.x + lib.w, `the page stays, beside it: ${JSON.stringify({ lib, page, pageBefore })}`);
    assert.equal(await b.eval(`getComputedStyle(${SB}.getElementById('bottom')).visibility`), 'hidden');
    // The rail: icon over label, Media picked; its search says what it searches.
    assert.deepEqual(await b.eval(`[...${L}.querySelectorAll('#rail .sec')].map((r) => r.querySelector('.title').textContent.trim() + (r.querySelector('svg') ? '' : ' (no icon)'))`),
      ['Media', 'Downloads', 'Easels', 'Spaces', 'Boosts', 'Archived Tabs']);
    assert.equal(await b.eval(`${L}.querySelector('#rail .sec.active').dataset.section`), 'media');
    assert.equal(await b.eval(`${L}.querySelector('#search').placeholder`), 'Search Media…');
    assert.equal(await b.eval(`!!${L}.querySelector('#filter')`), false);
    // Media: two columns, the picture as a picture of the file.
    await b.waitFor(`${L}.querySelector('.media-grid .tile img.art')?.src.startsWith('data:image/png;base64,')`, 10000);
    assert.equal(await b.eval(`getComputedStyle(${L}.querySelector('.media-grid')).gridTemplateColumns.split(' ').length`), 2);
    await shot(b, 'media');
    await typeSearch(b, 'zzz');
    await b.waitFor(`${L}.querySelector('#list .empty')?.textContent.includes('Nothing found')`);
    await typeSearch(b, '');

    // Downloads: grouped by day, the newest first; Filter beside the search.
    await b.click(`${L}.querySelector('#rail .sec[data-section="downloads"]')`);
    await b.waitFor(`${L}.querySelector('#search').placeholder === 'Search Downloads…'`);
    assert.deepEqual(await b.eval(`[...${L}.querySelectorAll('#list .group-h')].map((e) => e.textContent)`), ['Today']);
    assert.deepEqual(await names(b), ['notes.pdf', 'photo.png']);
    assert.equal(await text(b, `${L}.querySelector('#list .item .i-sub')`), 'PDF from 127.0.0.1');
    await shot(b, 'downloads');
    await b.click(`${L}.querySelector('#filter')`);
    await b.waitFor(`${L}.querySelector('#menu')`);
    await b.click(`[...${L}.querySelectorAll('#menu .m-row')].find((r) => r.textContent.trim() === 'Images')`);
    await b.waitFor(`${L}.querySelector('#filter').textContent.includes('Images')`);
    assert.deepEqual(await names(b), ['photo.png']);
    await b.click(`${L}.querySelector('#filter')`);
    await b.click(`[...${L}.querySelectorAll('#menu .m-row')].find((r) => r.textContent.trim() === 'All')`);
    await b.waitFor(`${L}.querySelectorAll('#list .item').length === 2`);
    await typeSearch(b, 'notes');
    await b.waitFor(`${L}.querySelectorAll('#list .item').length === 1`);
    assert.deepEqual(await names(b), ['notes.pdf']);
    await typeSearch(b, '');
    await b.waitFor(`${L}.querySelectorAll('#list .item').length === 2`);
    // Remove from list (the row's "…"): gone from the Library, the file stays.
    const row = `[...${L}.querySelectorAll('#list .item')].find((r) => r.textContent.includes('notes.pdf'))`;
    await hover(b, row);
    await b.click(`${row}.querySelector('.i-more')`);
    await b.waitFor(`${L}.querySelector('#menuForget')`);
    assert.deepEqual(await b.eval(`[...${L}.querySelectorAll('#menu .m-row')].map((r) => r.textContent.trim())`),
      ['Open', process.platform === 'darwin' ? 'Show in Finder' : 'Show in folder', 'Open the page', 'Copy link', 'Remove from list']);
    await b.click(`${L}.querySelector('#menuForget')`);
    await b.waitFor(`${L}.querySelectorAll('#list .item').length === 1`);
    assert.match(await text(b, `${L}.querySelector('#toast')`), /Removed “notes.pdf” from the list; the file stays/);
    assert.ok(fs.existsSync(path.join(dir, 'notes.pdf')), 'the file is still there');
    // Esc: back to the sidebar, as it was.
    await b.key('Escape');
    await b.waitFor(`!app.$.library.open && !app.hasAttribute('library-open')`);
    assert.equal(await b.eval(`getComputedStyle(${SB}.getElementById('bottom')).visibility`), 'visible');
    assert.deepEqual(await rect(b, `app.$.contentRegion`), pageBefore);
    await b.quit();

    // The next run: the Library still has it (Chromium's download history, not only this run's).
    b = await launch([], { profile, args: ['--lang=en-US'] });
    await b.waitFor(`${H}.getLibraryDownloads().then((r) => r.downloads.map((d) => d.name).join() === 'photo.png')`, 15000);
    await b.click(`${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`app.$.library.open`);
    await b.click(`${L}.querySelector('#rail .sec[data-section="downloads"]')`);
    await b.waitFor(`${L}.querySelectorAll('#list .item').length === 1`);
    // ← says "Exit Library" on hover, and returns.
    await hover(b, `${L}.querySelector('#back')`);
    await b.waitFor(`getComputedStyle(${L}.querySelector('#back .tip')).opacity === '1'`);
    assert.equal(await text(b, `${L}.querySelector('#back .tip')`), 'Exit Library');
    await b.click(`${L}.querySelector('#back')`);
    await b.waitFor(`!app.$.library.open && !app.hasAttribute('library-open')`);
  } finally {
    await b.close(); s.closeAllConnections(); s.close();
    for (const d of [profile, dir]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('Library: Spaces as wide cards (open a pinned tab in its space, New Space), Boosts edited and switched off and on, Archived Tabs reopened, Easels said honestly', async () => {
  const s = server();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${s.address().port}${p}`;
  const b = await launch([url('/home')], { args: ['--lang=en-US'] });
  try {
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Page /home')`);
    const T = 'app.$.tabstrip';
    // A second space with a pinned link; a Boost; a closed tab in the archive.
    const { spaceId } = await b.eval(`${H}.createSpace('Work', '', '#5b9bd5', '')`);
    await b.eval(`${H}.addPinnedLink({container: ${JSON.stringify(spaceId)}, parentId: '', index: -1}, 'Tracker', ${JSON.stringify(url('/tracker'))})`);
    const boost = { id: '', host: '127.0.0.1', name: 'Calm page', enabled: true, css: 'body{background:#eee}', js: '', zaps: [], hue: 0, font: '', tint: -1, tintStrength: 60, tint2: -1, dark: false, brightness: 100, contrast: 100, saturation: 100, size: 100, textCase: '' };
    await b.eval(`${H}.setBoost(${JSON.stringify(boost)})`);
    await b.eval(`${T}.openUrl(${JSON.stringify(url('/read-later'))})`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Page /read-later')`);
    await b.eval(`(() => { const t = [...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === 'Page /read-later'); ${T}.tabStripService_.closeNodes([t.tab.id]); return true; })()`);
    await b.waitFor(`${H}.searchArchive('').then((r) => r.tabs.some((t) => t.title === 'Page /read-later'))`, 10000);

    // From the command bar's Library too.
    await b.eval(`app.onCommandBarFeature_(new CustomEvent('x', { detail: 'library' }))`);
    await b.waitFor(`app.$.library.open`);

    // Easels: Meridian has none, and says where Arc's went.
    await b.click(`${L}.querySelector('#rail .sec[data-section="easels"]')`);
    assert.equal(await b.eval(`${L}.querySelector('#search').placeholder`), 'Search Easels…');
    assert.match(await text(b, `${L}.querySelector('.note.easels')`), /Meridian has no Easels.*Easels from Arc came over as folders of links/);

    // Spaces: a card per space, side by side, wider than the column (the page makes room);
    // a click on a pinned tab opens it in its space.
    const narrow = await rect(b, `app.$.library`);
    await b.click(`${L}.querySelector('#rail .sec[data-section="spaces"]')`);
    await b.waitFor(`${L}.querySelectorAll('.scard').length === 2`);
    await b.waitFor(`app.$.library.getBoundingClientRect().width > ${narrow.w + 100}`);
    await b.point(`app.$.library`);
    const lib = await rect(b, `app.$.library`);
    const page = await rect(b, `app.$.contentRegion`);
    assert.ok(page.x >= lib.x + lib.w && page.w > 300, `the page beside the cards: ${JSON.stringify({ lib, page })}`);
    assert.deepEqual(await b.eval(`[...${L}.querySelectorAll('.scard .s-name')].map((e) => e.textContent.trim())`).then((n) => n.slice(1)), ['Work']);
    const profile = await b.eval(`${T}.state_.profiles.find((p) => p.id === (${T}.state_.spaces.find((x) => x.id === ${JSON.stringify(spaceId)}).profileId || ''))?.name || 'Main'`);
    assert.equal(await text(b, `${L}.querySelectorAll('.scard')[1].querySelector('.s-prof')`), profile);
    await shot(b, 'spaces');
    await b.click(`[...${L}.querySelectorAll('.scard .row')].find((r) => r.textContent.includes('Tracker'))`);
    await b.waitFor(`!app.$.library.open && ${T}.state_.activeSpaceId === ${JSON.stringify(spaceId)}`);
    await b.waitFor(`(() => { const s = ${T}.state_; const item = s.spaces.find((x) => x.id === ${JSON.stringify(spaceId)}).pinned.find((i) => i.title === 'Tracker'); return s.tabs.some((t) => t.itemId === item.id); })()`, 10000);

    // New Space (the + after the cards): a new space, named right there in the sidebar.
    await b.click(`${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`app.$.library.open`);
    await b.click(`${L}.querySelector('#rail .sec[data-section="spaces"]')`);
    await b.click(`${L}.querySelector('#newSpace')`);
    await b.waitFor(`!app.$.library.open && ${T}.state_.spaces.length === 3 && !!${T}.renaming_`, 10000);
    await b.key('Escape');

    // Boosts: icon, name and site; off from its "…" (dimmed), on again; a click edits it.
    await b.click(`${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`app.$.library.open`);
    await b.click(`${L}.querySelector('#rail .sec[data-section="boosts"]')`);
    await b.waitFor(`${L}.querySelector('#list .item.boost')`);
    assert.equal(await b.eval(`${L}.querySelector('#search').placeholder`), 'Search Boosts…');
    assert.equal(await text(b, `${L}.querySelector('#list .item.boost .i-name')`), 'Calm page');
    assert.equal(await text(b, `${L}.querySelector('#list .item.boost .i-sub')`), '127.0.0.1');
    await shot(b, 'boosts');
    const more = `${L}.querySelector('#list .item.boost .i-more')`;
    await hover(b, `${L}.querySelector('#list .item.boost')`);
    await b.click(more);
    await b.click(`${L}.querySelector('#menuToggleBoost')`);
    await b.waitFor(`${H}.getBoosts().then((r) => r.boosts[0].enabled === false)`);
    await b.waitFor(`${L}.querySelector('#list .item.boost').classList.contains('off')`);
    await b.click(`${L}.querySelector('#list .item.boost')`, { button: 'right' });
    await b.waitFor(`${L}.querySelector('#menuToggleBoost')?.textContent.trim() === 'Turn On'`);
    await b.click(`${L}.querySelector('#menuToggleBoost')`);
    await b.waitFor(`${H}.getBoosts().then((r) => r.boosts[0].enabled === true)`);
    await b.click(`${L}.querySelector('#list .item.boost .i-text')`);
    await b.waitFor(`!app.$.library.open && app.$.boostEditor.open`, 10000)
      .catch(async (e) => assert.fail(`${e.message}: ${JSON.stringify(await b.eval(`${H}.getBoost().then((r) => ({ host: r.state.host, lib: app.$.library.open, ed: app.$.boostEditor.open, url: app.$.tabstrip.state_.tabs.map((t) => t.url) }))`))}`));
    await b.eval(`app.$.boostEditor.close(), true`);

    // Archived Tabs: by day, icon, title and address; Filter by space; a click reopens it.
    await b.click(`${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`app.$.library.open`);
    await b.click(`${L}.querySelector('#rail .sec[data-section="archived"]')`);
    await b.waitFor(`${L}.querySelector('#list .item.arch')`);
    assert.equal(await b.eval(`${L}.querySelector('#search').placeholder`), 'Search Archive…');
    assert.ok(await b.eval(`!!${L}.querySelector('#filter')`));
    assert.deepEqual(await b.eval(`[...${L}.querySelectorAll('#list .group-h')].map((e) => e.textContent)`), ['Today']);
    assert.equal(await text(b, `${L}.querySelector('#list .item.arch .i-name')`), 'Page /read-later');
    assert.equal(await text(b, `${L}.querySelector('#list .item.arch .i-sub')`), url('/read-later').replace('http://', ''));
    await shot(b, 'archived');
    await b.click(`${L}.querySelector('#list .item.arch')`);
    await b.waitFor(`!app.$.library.open`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.url === ${JSON.stringify(url('/read-later'))})`, 10000);
  } finally {
    await b.close(); s.closeAllConnections(); s.close();
  }
});
