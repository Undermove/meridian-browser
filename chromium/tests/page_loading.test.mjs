// A page that takes its time says so (#134): the line in the address pill, and along the top of the
// page when the sidebar is hidden and the pill with it. A loaded page has neither.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { launch } from './harness.mjs';

test('Loading: a line in the address pill, or over the page when the sidebar is hidden', async () => {
  const waiting = [];
  const s = http.createServer((req, res) => {
    if (req.url === '/slow') { waiting.push(() => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Slow</title>done'); }); return; }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Quick</title>hi');
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const b = await launch([`${url}/`]);
  const line = `(() => { const e = app.shadowRoot.getElementById('pageLoading'); if (!e) return ''; const c = getComputedStyle(e); return c.display === 'none' ? 'hidden' : c.opacity === '1' ? 'shown' : 'coming'; })()`;
  const pill = `app.shadowRoot.getElementById('urlPill').classList.contains('loading')`;
  try {
    await b.waitFor(`app.$.tabstrip.tabs_.size > 0 && !${pill}`, 15000);
    const top = await b.eval(`app.hasAttribute('top-bar')`);
    const page = await b.page(`${url}/`);
    await page.eval(`(location.href = '/slow', true)`);
    await b.waitFor(pill, 10000);
    assert.equal(await b.eval(line), 'hidden', 'the pill is there: one line is enough');
    if (process.env.MERIDIAN_SHOTS) { await new Promise((r) => setTimeout(r, 300)); await b.screenshot(`${process.env.MERIDIAN_SHOTS}/page-loading-pill.png`); }
    await b.eval(`app.shadowRoot.getElementById('sidebarToggle').click()`);
    await b.waitFor(`app.hasAttribute('sidebar-hidden')`);
    if (!top) await b.waitFor(`${line} === 'shown'`, 5000);
    if (process.env.MERIDIAN_SHOTS) { await new Promise((r) => setTimeout(r, 450)); for (const i of [1, 2, 3]) { await b.screenshot(`${process.env.MERIDIAN_SHOTS}/page-loading-${i}.png`); await new Promise((r) => setTimeout(r, 170)); } }
    for (const go of waiting.splice(0)) go();
    await b.waitFor(`!${pill} && ${line} === ''`, 10000);
    page.close();
  } finally {
    for (const go of waiting) go();
    await b.close();
    s.closeAllConnections();
    s.close();
  }
});
