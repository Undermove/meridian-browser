// The Site Control Center (the sliders at the end of the URL pill): what the site may do, with real
// clicks, read back from Chromium's own site settings; and the Arc-style menus of the sidebar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { startServer } from './server.mjs';

const SC = `app.$.siteControl.shadowRoot`;
const info = (b) => b.eval(`app.$.tabstrip.handler_.getSiteInfo().then((r) => r.info)`);

test('Site Control Center: ads, a permission, zoom and the address; a click outside closes it', async () => {
  const site = await startServer();
  const b = await launch([site.url('/p/Shop')]);
  try {
    await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host').textContent === '127.0.0.1'`);
    await b.click(`app.$.locationIconButton`);
    await b.waitFor(`app.$.siteControl.open && ${SC}.getElementById('adsRow')`);
    // It opens under the sliders, inside the window.
    const r = await b.eval(`(() => { const c = ${SC}.getElementById('card').getBoundingClientRect(); const s = app.$.locationIconButton.getBoundingClientRect(); return { top: c.top, below: s.bottom, left: c.left, right: c.right, w: innerWidth }; })()`);
    assert.ok(r.top > r.below && r.left >= 8 && r.right <= r.w - 8, JSON.stringify(r));
    assert.equal(await b.eval(`${SC}.querySelector('.sec + #adsRow') ? ${SC}.getElementById('adsRow').previousElementSibling.textContent.trim() : ''`), '127.0.0.1');

    // Ads: blocked by default; off for this site, and back.
    assert.equal((await info(b)).adblock, true);
    await b.click(`${SC}.getElementById('adsRow')`);
    await b.waitFor(`${SC}.getElementById('adsRow').textContent.includes('Off for this site')`);
    assert.equal((await info(b)).adblock, false);
    await b.click(`${SC}.getElementById('adsRow')`);
    await b.waitFor(`${SC}.getElementById('adsRow').classList.contains('on')`);

    // Pop-ups: blocked by default; allowing them shows as Allowed.
    const popups = `${SC}.querySelector('.row.permission[data-type="popups"]')`;
    assert.match(await b.eval(`${popups}.textContent`), /Blocked \(default\)/);
    await b.click(popups);
    await b.waitFor(`${popups}.textContent.includes('Allowed')`);
    assert.equal((await info(b)).permissions.find((p) => p.type === 'popups').setting, 'allow');

    // Zoom in, then back to 100% from the number.
    await b.click(`${SC}.querySelector('.zoom-btn[data-step="1"]')`);
    await b.waitFor(`${SC}.querySelector('.zoom-value').textContent.trim() === '110%'`);
    await b.click(`${SC}.querySelector('.zoom-value')`);
    await b.waitFor(`${SC}.querySelector('.zoom-value').textContent.trim() === '100%'`);

    // Copy Link puts the page's address on the clipboard.
    await b.click(`${SC}.querySelector('.q[data-action="copy"]')`);
    await b.waitFor(`${SC}.querySelector('.q[data-action="copy"]').textContent.includes('Copied')`);

    // A click on the page side closes it: the page's own process would get the click, so a layer
    // of the controls lies over it.
    assert.ok(await b.eval(`(() => { const r = app.$.contentRegion.getBoundingClientRect(); return app.shadowRoot.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === app.$.siteControl; })()`), 'the page is covered while the controls are open');
    // (A corner of it: on Windows the controls hang from the top bar, over the page's middle.)
    const corner = await b.eval(`(() => { const r = app.$.contentRegion.getBoundingClientRect(); return { x: r.right - 30, y: r.bottom - 30 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await b.cdp.send('Input.dispatchMouseEvent', { type, x: corner.x, y: corner.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    }
    await b.waitFor(`!app.$.siteControl.open`);
    // A new tab has no site controls.
    await b.eval(`app.$.tabstrip.openUrl('')`);
    await b.waitFor(`app.$.locationIconButton.hidden`);
  } finally { await b.close(); await site.close(); }
});

test('sidebar menus look like Arc’s: a header, icons, shortcuts, and a submenu that stays in the window', async () => {
  const b = await launch(['about:blank']);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    const rows = `${SB}.querySelector('#menu meridian-menu').shadowRoot`;
    // The space dot is at the very bottom: the menu opens upward, inside the window.
    const dot = await b.point(`${SB}.querySelector('.space-dot.active')`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await b.cdp.send('Input.dispatchMouseEvent', { type, x: dot.x, y: dot.y, button: type === 'mouseMoved' ? 'none' : 'right', clickCount: 1 });
    }
    await b.waitFor(`${rows}.querySelector('.menu-header')`);
    await b.waitFor(`(() => { const r = ${SB}.getElementById('menu').getBoundingClientRect(); return r.height > 100 && r.bottom <= innerHeight - 6 && r.top >= 6; })()`);
    assert.ok(await b.eval(`${rows}.querySelectorAll('.menu-item svg').length >= 6`), 'rows have icons');
    // Colour opens a submenu of swatches beside it.
    const colour = await b.point(`[...${rows}.querySelectorAll('.menu-item')].find((m) => m.textContent.includes('Colour'))`);
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: colour.x, y: colour.y, button: 'none' });
    await b.waitFor(`${SB}.querySelector('#submenu meridian-menu')?.shadowRoot.querySelectorAll('.menu-swatch').length === 7`);
    await b.waitFor(`(() => { const r = ${SB}.getElementById('submenu').getBoundingClientRect(); return r.right <= innerWidth - 6 && r.bottom <= innerHeight - 6; })()`);
    // Escape closes the submenu, then the menu.
    await b.key('Escape', 'Escape', 27);
    await b.waitFor(`!${SB}.getElementById('submenu')`);
    await b.key('Escape', 'Escape', 27);
    await b.waitFor(`${SB}.getElementById('menu').hidden`);
  } finally { await b.close(); }
});

test('extensions from Arc: listed in Settings with Add…, and counted in the Site Control Center', async () => {
  // A fixture Arc folder (never the real one) with two Web Store extensions and a theme.
  const arc = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-arc-'));
  const ext = (id, manifest) => {
    const dir = path.join(arc, 'User Data', 'Default', 'Extensions', id, '1.0');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  };
  const darkReader = 'e'.repeat(32);
  ext('c'.repeat(32), { name: 'uBlock Origin Lite' });
  ext(darkReader, { name: 'Dark Reader' });
  ext('f'.repeat(32), { name: 'Blue', theme: {} });
  const site = await startServer();
  const b = await launch([site.url('/p/Page')], { args: [`--meridian-arc-dir=${arc}`] });
  const ST = 'app.$.settings.shadowRoot';
  try {
    await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host').textContent === '127.0.0.1'`);
    await b.click(`app.$.locationIconButton`);
    await b.waitFor(`${SC}.getElementById('arcExtensions')?.textContent.includes('2 extensions from Arc')`);
    await b.click(`${SC}.getElementById('arcExtensions')`);
    await b.waitFor(`app.$.settings.open && ${ST}.querySelectorAll('.row.arc-ext').length === 2`);
    assert.deepEqual(await b.eval(`[...${ST}.querySelectorAll('.row.arc-ext .row-label')].map((e) => e.textContent.trim())`), ['Dark Reader', 'uBlock Origin Lite']);
    // Add… opens the extension's Web Store page in a tab.
    await b.eval(`${ST}.querySelector('.row.arc-ext[data-id="${darkReader}"]').scrollIntoView({ block: 'center' })`);
    await b.click(`${ST}.querySelector('.row.arc-ext[data-id="${darkReader}"] .btn')`);
    // (In the EU a fresh profile meets Google's consent page first, with the store page to continue to.)
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.url.startsWith('https://chromewebstore.google.com/') || /^https:\\/\\/consent\\.google\\.com\\/.*continue=https:\\/\\/chromewebstore\\.google\\.com\\//.test(r.tab.url))`, 15000);
  } finally { await b.close(); await site.close(); fs.rmSync(arc, { recursive: true, force: true }); }
});

test('a site permission applies only to the site the person saw', async () => {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Here</title><p>here</p>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const b = await launch([url]);
  const info = async () => (await b.eval(`app.$.tabstrip.handler_.getSiteInfo()`)).info;
  const ads = async (origin, setting) => { await b.eval(`app.$.tabstrip.handler_.setSitePermission(${JSON.stringify(origin)}, 'ads', ${JSON.stringify(setting)})`); return (await info()).adblock; };
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.waitFor(`app.$.tabstrip.handler_.getSiteInfo().then((r) => !!r.info.origin)`);
    const { origin, adblock } = await info();
    assert.equal(await ads('https://another-site.example', adblock ? 'allow' : 'ask'), adblock, 'another site: refused');
    assert.equal(await ads(origin, adblock ? 'allow' : 'ask'), !adblock, 'the site shown: applied');
  } finally { await b.close(); server.close(); }
});

// "Clear site data": the site's cookies and storage go, the page reloads, and the row is ready again.
// (The remover only answered observers registered with it: the page never reloaded and the call
// never returned.)
test('Site Control Center: Clear site data empties the site\'s storage and reloads the page', async () => {
  const site = await startServer();
  const b = await launch([site.url('/p/Shop')]);
  try {
    await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host').textContent === '127.0.0.1'`);
    const page = await b.page(site.url('/p/Shop'));
    await page.eval(`(document.cookie = 'kept=1; max-age=3600', localStorage.setItem('kept', '1'), window.__before = 1, true)`);
    assert.equal(await page.eval(`document.cookie.includes('kept=1') && localStorage.getItem('kept')`), '1');
    await b.click(`app.$.locationIconButton`);
    await b.waitFor(`app.$.siteControl.open && ${SC}.getElementById('clearRow')`);
    await b.click(`${SC}.getElementById('clearRow')`);
    await b.waitFor(`${SC}.getElementById('clearRow').classList.contains('confirm')`);
    const done = b.eval(`(async () => { await app.$.siteControl.onClearClick_(); return 'returned'; })()`);
    assert.equal(await Promise.race([done, new Promise((r) => setTimeout(() => r('hung'), 15000))]), 'returned');
    // Reloaded: the page's own variable is gone, and so are its cookie and storage.
    await page.waitFor(`window.__before === undefined && document.readyState === 'complete'`, 15000);
    assert.equal(await page.eval(`document.cookie.includes('kept=1') || !!localStorage.getItem('kept')`), false);
    page.close();
  } finally { await b.close(); await site.close(); }
});
