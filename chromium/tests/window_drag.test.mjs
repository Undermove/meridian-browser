// The window moves by its top, as Arc's does: a title bar nobody sees, as tall as the traffic
// lights' row (~40px), across the whole width, with the sidebar hidden (⌘S) and shown. The gap above
// the page and the sidebar's top around its buttons are plain title bar. The page's own top in that
// band is the smart part: a press that moves while held drags the window, a click without moving
// still reaches the page (its button gets mousedown, mouseup and click). Under the band everything is
// the page's, and a double click in the band does what the title bar's does (System Settings ›
// Desktop & Dock › "Double-click a window's title bar to").
//
// Asked the way AppKit asks: -[NSView hitTest:] for the plain parts (no view there = the frame takes
// the press = the window moves), and real mouse events through -[NSWindow sendEvent:] for the smart
// part (testWindowPress). The window drag a press starts is counted, not done: macOS would follow the
// person's real mouse. Nothing here moves the cursor or brings the window forward. macOS only:
// Windows has its own title bar row (1.5.7's strip stays there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { launch } from './harness.mjs';

const H = 'app.$.tabstrip.handler_';
const MAC = process.platform === 'darwin';

// The person's own choice for a title bar double click ("Maximize" when never changed).
function titleBarAction() {
  try { return execFileSync('defaults', ['read', '-g', 'AppleActionOnDoubleClick'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'Maximize'; }
}

test('the top ~40px move the window (sidebar hidden and shown): a drag there moves it, a click there is the page\'s; under it, the page; a double click there acts as the title bar', { skip: !MAC && 'macOS: the window has no title bar row of its own' }, async (t) => {
  // A page whose very top is a button: any press the band took from it would show.
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Top</title><body style="margin:0"><button id="top" style="display:block;width:100%;height:120px;margin:0"'
      + ' onmousedown="window.downs=(window.downs||0)+1" onmouseup="window.ups=(window.ups||0)+1"'
      + ' onclick="window.clicks=(window.clicks||0)+1">top</button>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const b = await launch([url], { args: ['--meridian-test-keys'] });
  try {
    const page = await b.page(url);
    await page.waitFor(`!!document.getElementById('top')`);
    const card = async () => b.eval(`(() => { const r = app.$.contentRegion.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width }; })()`);
    const hit = (x, y) => b.eval(`${H}.testWindowHit(${Math.round(x)}, ${Math.round(y)}).then((r) => r.what)`);
    const press = (x, y, dx, dy) => b.eval(`${H}.testWindowPress(${Math.round(x)}, ${Math.round(y)}, ${dx}, ${dy}).then((r) => r.what)`);
    const counts = () => page.eval(`({ downs: window.downs || 0, ups: window.ups || 0, clicks: window.clicks || 0 })`);

    let band = 0;
    for (const hidden of [false, true]) {
      if (hidden) {
        await b.eval(`app.$.tabstrip.runCommand(5, 0)`);  // ⌘S
        await b.waitFor(`app.hasAttribute('sidebar-hidden')`);
      }
      // Settled: the card where it stays (the sidebar slides away).
      let r = await card();
      for (let i = 0; i < 20; i++) { await new Promise((res) => setTimeout(res, 100)); const n = await card(); if (n.left === r.left && n.top === r.top) break; r = n; }
      const mid = r.left + r.width / 2;
      const where = hidden ? 'sidebar hidden' : 'sidebar shown';
      // The page's part reaches the window once laid out.
      let what = '';
      for (let i = 0; i < 50 && !/^grab /.test(what); i++) { what = await hit(mid, 20); if (!/^grab /.test(what)) await new Promise((res) => setTimeout(res, 100)); }
      assert.match(what, /^grab /, `y=20 is the page's smart top (${where}): ${what}`);
      band = Number(/band=(\d+)/.exec(what)?.[1]);
      // The traffic lights' row: Meridian asks for a 40px title bar, the lights in its middle.
      assert.ok(band >= 36 && band <= 44, `the band is the traffic lights' row: ${band}px`);
      t.diagnostic(`band ${band}px, page top ${r.top}px (${where})`);
      assert.ok(r.top >= 6 && r.top < 20, `a strip above the page (${where}): ${r.top}px`);

      // ~5px: the gap above the page, plain title bar.
      assert.match(await hit(mid, 5), /^drag /, `y=5 drags the window (${where})`);
      // The sidebar's own top, under its row of buttons: plain title bar too.
      if (!hidden) {
        const side = await b.eval(`(() => { const s = app.shadowRoot.getElementById('sidebar').getBoundingClientRect(); return { left: s.left, width: s.width }; })()`);
        assert.match(await hit(side.left + side.width / 2, band - 3), /^drag /, `the sidebar's top drags the window`);
      }
      // ~20px and ~35px (on the page): a press that moves drags the window, and the page gets nothing.
      for (const y of [20, 35]) {
        assert.match(await hit(mid, y), /^grab /, `y=${y} is the smart top (${where})`);
        const before = await counts();
        assert.equal(await press(mid, y, 0, 20), 'window', `a drag from y=${y} moves the window (${where})`);
        assert.equal(await press(mid + 40, y, -15, 6), 'window', `a sideways drag from y=${y} moves it too (${where})`);
        await new Promise((res) => setTimeout(res, 300));
        assert.deepEqual(await counts(), before, `the page got none of the drags from y=${y} (${where})`);
      }
      // A click at ~20px (no move, or a 2px wobble): the page's button gets the down, the up and the click.
      for (const [dx, dy] of [[0, 0], [2, 1]]) {
        const before = await counts();
        assert.equal(await press(mid, 20, dx, dy), 'page', `a click at y=20 is no drag (${where}, moved ${dx},${dy})`);
        await page.waitFor(`(window.clicks || 0) === ${before.clicks + 1}`, 3000);
        const after = await counts();
        assert.equal(after.downs, before.downs + 1, 'the page got the mousedown');
        assert.equal(after.ups, before.ups + 1, 'the page got the mouseup');
      }
      // Just under the band: the page's, a press that moves included (it selects, drags, as a page does).
      const under = band + 4;
      assert.match(await hit(mid, under), /^page /, `y=${under} is the page's (${where})`);
      const before = await counts();
      assert.equal(await press(mid, under, 0, 20), 'page', `a drag from y=${under} is the page's (${where})`);
      await page.waitFor(`(window.downs || 0) === ${before.downs + 1}`, 3000);
    }

    // A double click at ~20px, on the page: the title bar's action, through AppKit (sidebar still hidden).
    const action = titleBarAction();
    const r = await card();
    const x = Math.round(r.left + r.width / 2);
    if (action !== 'Minimize') {
      const before = await counts();
      const { before: was, after } = await b.eval(`${H}.testWindowDoubleClick(${x}, 20)`);
      assert.ok(was && after, 'the window answered');
      if (action === 'None') assert.equal(after, was, 'nothing, as the title bar');
      else assert.notEqual(after, was, `the window zooms, as a title bar double click does (${was} → ${after})`);
      await new Promise((res) => setTimeout(res, 300));
      assert.equal((await counts()).downs, before.downs, 'the double click\'s second press is not the page\'s');
      // Back as it was (zoom toggles).
      if (after !== was) await b.eval(`${H}.testWindowDoubleClick(${x}, 20)`);
    }
  } finally {
    await b.close();
    server.close();
  }
});
