// The window moves by the top of the page, as Arc's does: a title bar nobody sees, with the sidebar
// hidden (⌘S) and shown. It is the gap above the page plus the page's own top 12px (~20px in all):
// the gap alone (8px) was too thin to grab. Asked the way AppKit asks on a mouse down
// (-[NSView hitTest:] on the window's content view: no view there = the frame view takes the press =
// the window moves), not by reading CSS. A press under the zone still reaches the page, and a double
// click in the zone (10px into the page) does what the title bar's does (System Settings › Desktop & Dock › "Double-click a window's title
// bar to"). macOS only: Windows has its own title bar row.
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

test('the gap and the page\'s top ~12px drag the window (sidebar hidden and shown); the page keeps the click below; a double click there acts as the title bar', { skip: !MAC && 'macOS: the window has no title bar row of its own' }, async () => {
  // A page whose very top is a button: any press the strip took from it would show.
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Top</title><body style="margin:0"><button id="top" style="display:block;width:100%;height:60px;margin:0" onclick="window.clicks=(window.clicks||0)+1">top</button>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const b = await launch([url], { args: ['--meridian-test-keys'] });
  try {
    const page = await b.page(url);
    await page.waitFor(`!!document.getElementById('top')`);
    const card = async () => b.eval(`(() => { const r = app.$.contentRegion.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width }; })()`);
    const hit = (x, y) => b.eval(`${H}.testWindowHit(${Math.round(x)}, ${Math.round(y)}).then((r) => r.what)`);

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
      assert.ok(r.top >= 6, `a strip above the page (${where}): ${r.top}px`);
      // The gap and the page's top: a few px under the window's edge, the gap's middle, and 3 and
      // 10px into the page move the window.
      for (const y of [3, Math.floor(r.top / 2), Math.floor(r.top) - 1, Math.floor(r.top) + 3, Math.floor(r.top) + 10]) {
        assert.match(await hit(mid, y), /^drag /, `y=${y} drags the window (${where})`);
      }
      // Under the zone, the page: the press is the page's, and a click lands on its button.
      assert.match(await hit(mid, r.top + 16), /^page /, `y=${r.top + 16} is the page's (${where})`);
      const before = await page.eval('window.clicks || 0');
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.cdp.send('Input.dispatchMouseEvent', { type, x: r.width / 2, y: 20, button: 'left', clickCount: 1 });
      }
      await page.waitFor(`(window.clicks || 0) === ${before + 1}`, 3000);
    }

    // A double click 10px into the page: the title bar's action, through AppKit (sidebar still hidden).
    const action = titleBarAction();
    const r = await card();
    const dy = Math.round(r.top + 10);
    if (action !== 'Minimize') {
      const { before, after } = await b.eval(`${H}.testWindowDoubleClick(${Math.round(r.left + r.width / 2)}, ${dy})`);
      assert.ok(before && after, 'the window answered');
      if (action === 'None') assert.equal(after, before, 'nothing, as the title bar');
      else assert.notEqual(after, before, `the window zooms, as a title bar double click does (${before} → ${after})`);
      // Back as it was (zoom toggles).
      if (after !== before) await b.eval(`${H}.testWindowDoubleClick(${Math.round(r.left + r.width / 2)}, ${dy})`);
    }
  } finally {
    await b.close();
    server.close();
  }
});
