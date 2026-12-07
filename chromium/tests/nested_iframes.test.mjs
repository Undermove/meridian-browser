// A frame inside a cross-site iframe that navigates (ads and embeds do this all the time).
//
// RenderFrameHostManager::CommitPending handed the new view of every frame with no proxy to its
// parent to the tab's SurfaceEmbedConnector, meant for the tab's main frame only. A frame inside
// an out-of-process iframe that commits in that iframe's process (with RenderDocument, every
// same-site navigation after the first) has no such proxy, and its view is the iframe's. So the
// tab's connector took the iframe's view: the iframe was laid out at the size of the whole tab, and
// its own CrossProcessFrameConnector kept a pointer the view no longer knew about. When the
// iframe's renderer went away, the view was freed and that pointer left dangling; the page then
// hiding the iframe crashed the browser (EXC_BAD_ACCESS at 0xefefefefefeff06f in
// CrossProcessFrameConnector::OnVisibilityChanged, the 1.7.0 crash of 07.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 'app.$.tabstrip';
const REPORTS = path.join(os.homedir(), 'Library/Logs/DiagnosticReports');

// a.test embeds b.test/b (300×200, out of process). b.test/b embeds b.test/d and, once that has
// loaded, sends it to two more b.test pages, one after the other, as a rotating ad does. The iframe
// tells the page its size on every resize, so the page knows the size the iframe was laid out at.
function site() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const port = server.address().port;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (u.pathname === '/a') {
      return res.end(`<!doctype html><title>Article</title><body style="margin:0"><h1>An article</h1>
        <iframe id=b style="width:300px;height:200px;border:0" src="http://b.test:${port}/b"></iframe>
        <script>window.sizes = []; addEventListener('message', (e) => sizes.push(e.data));</script>`);
    }
    if (u.pathname === '/b') {
      return res.end(`<!doctype html><title>Ad</title><body style="margin:0">An ad
        <iframe id=d style="width:100px;height:50px;border:0" src="/d?1"></iframe>
        <script>
          const tell = () => parent.postMessage(innerWidth + 'x' + innerHeight, '*');
          addEventListener('resize', tell); addEventListener('load', tell);
          const d = document.getElementById('d');
          let n = 1;
          d.onload = () => { if (n < 3) setTimeout(() => { d.src = '/d?' + (++n); }, 300); else { tell(); parent.postMessage('rotated', '*'); } };
        </script>`);
    }
    res.end(`<!doctype html><title>Creative</title>creative ${u.search}`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    url: (p) => `http://a.test:${server.address().port}/${p}`,
    close: () => { server.closeAllConnections(); server.close(); },
  })));
}

// Crash reports the browser with this pid wrote (macOS writes them a few seconds after; their
// paths are anonymized, so the pid tells ours from the person's own Meridian).
function reportsOf(pid) {
  if (!fs.existsSync(REPORTS)) return [];
  return fs.readdirSync(REPORTS).filter((n) => /^Meridian-.*\.ips$/.test(n)).filter((n) => {
    try { return JSON.parse(fs.readFileSync(path.join(REPORTS, n), 'utf8').split('\n').slice(1).join('\n')).pid === pid; } catch { return false; }
  });
}

// The tab with the article open, once the ad has rotated its creative twice.
async function opened() {
  const s = await site();
  const b = await launch([s.url('a')], { args: ['--host-resolver-rules=MAP *.test 127.0.0.1'] });
  b.alive = () => b.proc.exitCode === null && b.proc.signalCode === null;
  try {
    await b.waitFor(`[...${T}.tabs_.values()].some((t) => t.url.endsWith('/a') && !t.isLoading)`, 15000);
    const page = await b.page(s.url('a') + '$');
    await page.waitFor(`sizes.includes('rotated')`, 15000);
    await sleep(1000);  // a resize the rotation caused arrives after it
    return { s, b, page };
  } catch (err) {
    await b.close(); s.close();
    throw err;
  }
}

test('a frame inside a cross-site iframe navigates: the iframe stays laid out at its own size', async () => {
  const { s, b, page } = await opened();
  try {
    // (0x0: before the iframe's first layout.)
    const sizes = [...new Set(JSON.parse(await page.eval(`JSON.stringify(sizes)`)).filter((x) => x !== 'rotated' && x !== '0x0'))];
    assert.deepEqual(sizes, ['300x200'],
      `the iframe was laid out at another size than its own 300×200 (the tab's view was the iframe's): ${sizes}`);
  } finally {
    await b.close();
    s.close();
  }
});

test('a frame inside a cross-site iframe navigated, then the iframe\'s renderer dies: the page hides the iframe, the browser stays up', async () => {
  const { s, b, page } = await opened();
  try {
    // The iframe's renderer goes away (a crash, an out-of-memory kill). A test makes that happen
    // over the DevTools protocol: there is no person's way to crash one renderer.
    const iframe = (await (await fetch(`${b.base}/json/list`)).json()).find((t) => t.type === 'iframe' && t.url.includes('b.test'));
    assert.ok(iframe, 'the ad is an out-of-process iframe');
    const ws = new WebSocket(iframe.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.send(JSON.stringify({ id: 1, method: 'Page.crash' }));
    await sleep(1500);
    ws.close();
    assert.ok(b.alive(), 'the browser went down with the iframe\'s renderer');

    // The page hides and shows the iframe (a closed ad slot, a collapsed section).
    for (let i = 0; i < 4 && b.alive(); i++) {
      await page.eval(`(() => { const f = document.getElementById('b'); f.style.display = f.style.display ? '' : 'none'; return true; })()`).catch(() => {});
      await sleep(400);
    }
    assert.ok(b.alive(), `the browser crashed when the page hid the iframe whose renderer had gone (${b.proc.signalCode})`);
    assert.equal(await page.eval('document.title'), 'Article');
    assert.equal(await b.eval('1 + 1'), 2);
  } finally {
    await b.close();
    s.close();
  }
  // Nothing written by this browser to the crash reports, either.
  await sleep(3000);
  assert.deepEqual(reportsOf(b.proc.pid), [], 'a crash report from this run');
});
