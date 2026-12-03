// ⌘W shows the closed tab's neighbour in the sidebar, as Arc does: the one below it in its list,
// else the one above; Today to Today, a pinned tab to a pinned tab (folders included), and only
// when its list has no other open tab, the nearest open tab of the space's sidebar. Never the
// tab that opened it (Chromium's choice), the strip's neighbour, nor another space's tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CMD = 1 << 20;
const T = 'app.$.tabstrip';

// Pages titled by their path, each with a link that opens /<path>-child in a new tab.
function site() {
  const server = http.createServer((req, res) => {
    const p = req.url.slice(1);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<title>${p}</title><a id="l" href="/${p}-child" target="_blank">child</a>`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    url: (p) => `http://127.0.0.1:${server.address().port}/${p}`,
    close: () => { server.closeAllConnections(); server.close(); },
  })));
}

test('⌘W shows the tab below in the sidebar (else above), in its own list and space', async () => {
  const s = await site();
  const b = await launch([s.url('t1')], { args: ['--meridian-test-keys'] });
  const active = () => b.eval(`[...${T}.tabs_.values()].find((t) => t.isActive)?.title`);
  const idOf = (title) => b.eval(`[...${T}.tabs_.values()].find((t) => t.title === ${JSON.stringify(title)})?.id`);
  const today = () => b.eval(`[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title)`);
  const space = () => b.eval(`${T}.state_.activeSpaceId`);
  const open = async (p) => {
    await b.eval(`${T}.openUrl(${JSON.stringify(s.url(p))})`);
    await b.waitFor(`[...${T}.tabs_.values()].find((t) => t.isActive)?.title === ${JSON.stringify(p)}`);
  };
  const toSpace = async (id) => {
    await b.eval(`${T}.handler_.activateSpace(${JSON.stringify(id)})`);
    await b.waitFor(`${T}.state_.activeSpaceId === ${JSON.stringify(id)}`);
  };
  const select = async (title) => {
    await b.eval(`${T}.tabStripService_.activateTab(${JSON.stringify(await idOf(title))})`);
    await b.waitFor(`[...${T}.tabs_.values()].find((t) => t.isActive)?.title === ${JSON.stringify(title)}`);
  };
  // A link clicked in `title`'s page: a new tab that `title` opened.
  const child = async (title) => {
    const p = await b.page(s.url(title) + '$');
    await p.cdp.send('Runtime.evaluate', { expression: `document.getElementById('l').click()`, userGesture: true });
    await p.close();
    await b.waitFor(`[...${T}.tabs_.values()].find((t) => t.isActive)?.title === ${JSON.stringify(title + '-child')}`);
  };
  const pin = async (title, parentId = '') => {
    await b.eval(`${T}.handler_.pinTab(${JSON.stringify(await idOf(title))}, { container: ${T}.state_.activeSpaceId, parentId: ${JSON.stringify(parentId)}, index: -1 }, '')`);
    await b.waitFor(`${T}.state_.tabs.some((t) => t.itemId && ${T}.tabs_.get(t.tabId)?.title === ${JSON.stringify(title)})`);
  };
  let personal;
  // ⌘W on the active tab; then the tab shown must be `expected`, in Personal.
  const close = async (expected) => {
    const closing = await active();
    await b.shortcut(13, 'w', CMD);  // ⌘W, a real key press
    await b.waitFor(`[...${T}.tabs_.values()].find((t) => t.isActive)?.title !== ${JSON.stringify(closing)}`);
    await sleep(400);
    assert.equal(await active(), expected, `closing ${closing} shows ${expected} (Today: ${await today()})`);
    assert.equal(await space(), personal, `still in Personal after closing ${closing}`);
  };
  try {
    await b.waitFor(`${T}.state_ && [...${T}.tabs_.values()].some((t) => t.title === 't1')`);
    personal = await space();
    const { spaceId: work } = await b.eval(`${T}.handler_.createSpace('Work', '', '', '')`);

    // Pinned: P1, folder Box (F1, F2), P2.
    for (const p of ['P1', 'F1', 'F2', 'P2']) await open(p);
    await pin('P1');
    const { itemId: box } = await b.eval(`${T}.handler_.addFolder({ container: ${T}.state_.activeSpaceId, parentId: '', index: -1 }, 'Box')`);
    await pin('F1', box);
    await pin('F2', box);
    await pin('P2');
    assert.deepEqual((await b.pinned()).map((p) => p.title), ['P1', 'Box', 'F1', 'F2', 'P2']);

    // Today, with Work's tabs between Personal's in the window's one tab strip.
    await toSpace(work);
    await open('w1');
    await toSpace(personal);
    await open('t2');
    await toSpace(work);
    await open('w2');
    await toSpace(personal);
    await open('t3');
    // Opened from links: t1-child (right after t1 in the strip, at the top of Today) and
    // P1-child, opened by the pinned P1.
    await select('t1');
    await child('t1');
    await select('P1');
    await child('P1');
    assert.deepEqual(await today(), ['P1-child', 't1-child', 't3', 't2', 't1']);

    // Today: the one below; the bottom one goes up. (close(x): ⌘W, then x is shown.)
    await close('t1-child');  // P1-child: not its opener, the pinned P1
    await close('t3');        // t1-child: not its opener t1, nor t2 after it in the strip
    await select('t2');
    await close('t1');        // t2: not t3, its next Personal tab in the strip
    await close('t3');        // t1, the last row: the one above
    assert.deepEqual(await today(), ['t3']);

    // Pinned tabs, folders included: the next open pinned tab below, else above.
    await select('F1');
    await close('F2');  // F1, in the folder: F2 below it
    await close('P2');  // F2, the folder's last: P2 below the folder
    await close('P1');  // P2, the last pinned row: the open one above (F1, F2 are closed)
    // P1, the space's last open pinned tab: the nearest open tab of the sidebar, Today's t3.
    await close('t3');

    // Personal's last tab: Personal stays, with a new tab; Work's tabs stay where they are.
    const workTabs = () => b.eval(`${T}.state_.tabs.filter((t) => t.spaceId === ${JSON.stringify(work)}).length`);
    const inWork = await workTabs();
    await b.shortcut(13, 'w', CMD);
    await b.waitFor(`${T}.state_.tabs.find((t) => t.tabId === [...${T}.tabs_.values()].find((x) => x.isActive)?.id)?.spaceId === ${JSON.stringify(personal)}`);
    await sleep(400);
    assert.equal(await space(), personal, 'still in Personal after its last tab');
    assert.equal(await workTabs(), inWork, 'Work keeps its tabs');
  } finally { await b.close(); s.close(); }
});
