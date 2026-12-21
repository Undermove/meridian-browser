// The Meridian sidebar on Chromium: layout, switching, opening and closing tabs with the mouse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, tabEl, itemEl, SB } from './harness.mjs';

export const page = (t) => `data:text/html,<title>${t}</title><h1>${t}</h1>`;
const count = (n) => `${SB}.querySelectorAll('meridian-tab-row').length === ${n}`;

test('the sidebar holds the address field and a vertical list of tabs', async () => {
  const b = await launch([page('One'), page('Two')]);
  try {
    await b.waitFor(count(2));
    const rects = await b.eval(`[0, 1].map((i) => { const r = ${SB}.querySelectorAll('meridian-tab-row')[i].getBoundingClientRect(); return { x: r.x, y: r.y }; })`);
    assert.equal(rects[0].x, rects[1].x, 'tabs share a column');
    assert.ok(rects[1].y > rects[0].y, 'second tab is below the first');
    assert.equal(await b.eval(`app.shadowRoot.getElementById('sidebar').getBoundingClientRect().width`), 276);
    // On Windows the address field is in the one bar across the top, as in Arc there.
    const pillHome = process.platform === 'win32' ? 'winTopBar' : 'sidebar';
    assert.ok(await b.eval(`app.shadowRoot.getElementById('${pillHome}').contains(app.$.urlPill)`), `URL pill in #${pillHome}`);
    // The page card has the same margin on the right as at the top and bottom. On Windows it sits
    // right under the bar across the top (#main has no top padding there), as in Arc.
    const win = process.platform === 'win32';
    const m = await b.eval(`(() => { const r = app.$.contentRegion.getBoundingClientRect(); const above = ${win} ? app.shadowRoot.getElementById('winTopBar').getBoundingClientRect().bottom : 0; return { right: innerWidth - r.right, bottom: innerHeight - r.bottom, top: r.top - above }; })()`);
    assert.deepEqual(m, { right: 8, bottom: 8, top: win ? 0 : 8 });
    // Today lists the newest tab first, like Arc.
    assert.deepEqual((await b.tabs()).map((t) => t.title), ['Two', 'One']);
  } finally { await b.close(); }
});

test('clicking a tab in the sidebar switches to it', async () => {
  const b = await launch([page('One'), page('Two')]);
  try {
    await b.waitFor(count(2));
    const tabs = await b.tabs();
    const inactive = tabs.findIndex((t) => !t.active);
    await b.click(tabEl(inactive));
    await b.waitFor(`${tabEl(inactive)}.tab.isActive`);
    assert.equal((await b.tabs()).filter((t) => t.active).length, 1);
    const other = inactive === 0 ? 1 : 0;
    await b.click(tabEl(other));
    await b.waitFor(`${tabEl(other)}.tab.isActive`);
  } finally { await b.close(); }
});

test('the close button closes a tab', async () => {
  const b = await launch([page('One'), page('Two')]);
  try {
    await b.waitFor(count(2));
    await b.click(`${tabEl(0)}.shadowRoot.querySelector('.close')`);
    await b.waitFor(count(1));
    assert.equal((await b.tabs())[0].title, 'One');
  } finally { await b.close(); }
});

test('a middle click closes the Today tab under the pointer', async () => {
  const b = await launch([page('One'), page('Two')]);
  try {
    await b.waitFor(count(2));
    const tabs = await b.tabs();
    const active = tabs.find((t) => t.active);
    await b.click(tabEl(tabs.findIndex((t) => !t.active)), { button: 'middle' });
    await b.waitFor(count(1));
    assert.equal((await b.tabs())[0].id, active.id);
  } finally { await b.close(); }
});

test('a middle click closes a pinned tab, a double middle click removes the same pin', async () => {
  const b = await launch([page('One'), page('Two'), page('Three')]);
  const middle = (title, clickCount = 1) => b.click(itemEl(title), { button: 'middle', clickCount });
  const unloaded = (title) => `${itemEl(title)}?.shadowRoot.querySelector('.row.unloaded')`;
  try {
    await b.waitFor(`${tabEl(0)}?.tab.title === 'Three' && ${tabEl(1)}?.tab.title === 'Two'`);
    for (const title of ['Three', 'Two']) {
      await b.menu(tabEl(0), 'Pin Tab');
      await b.waitFor(`!!${itemEl(title)}?.tab_`);
    }
    await middle('Three');
    await b.waitFor(`!!${unloaded('Three')}`);
    // The row under the pointer can change between presses.
    await middle('Two', 2);
    await b.waitFor(`!!${unloaded('Two')}`);
    assert.equal((await b.pinned()).length, 2);

    await middle('Three');
    await middle('Three', 2);
    await b.waitFor(`!${itemEl('Three')}`);
    assert.deepEqual((await b.pinned()).map((p) => p.title), ['Two']);

    await b.click(itemEl('Two'));
    await b.waitFor(`!!${itemEl('Two')}?.tab_`);
    await middle('Two');
    await middle('Two', 2);
    await b.waitFor(`!${itemEl('Two')}`);
    await b.waitFor(count(1));
    assert.deepEqual((await b.tabs()).map((t) => t.title), ['One']);
  } finally { await b.close(); }
});

test('a loading page pulses its row and runs a bar along the URL pill', async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') {
      setTimeout(() => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Slow</title>done'); }, 2500);
    } else {
      res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Fast</title>x');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const b = await launch([`${base}/fast`]);
  try {
    await b.waitFor(count(1));
    await b.eval(`app.$.tabstrip.tabStripService_.createTabAt(null, ${JSON.stringify(`${base}/slow`)}).then(() => true)`);
    await b.waitFor(`!!${tabEl(0)}.shadowRoot.querySelector('.row.loading')`);
    await b.waitFor(`app.shadowRoot.getElementById('urlPill').classList.contains('loading')`);
    await b.waitFor(`${tabEl(0)}.tab.title === 'Slow' && !${tabEl(0)}.shadowRoot.querySelector('.row.loading')`);
    await b.waitFor(`!app.shadowRoot.getElementById('urlPill').classList.contains('loading')`);
  } finally { await b.close(); server.close(); }
});

test('hovering a link shows its address at the bottom of the page', async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Links</title><a href="https://example.org/some/where" style="display:block;font-size:80px;padding:60px">a link</a>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const b = await launch([`http://127.0.0.1:${server.address().port}/links`]);
  try {
    await b.waitFor(`${tabEl(0)}?.tab.title === 'Links'`);
    // The pointer over the page itself (the tab's own DevTools target): the
    // UI target's input never reaches guest pages.
    const t = (await (await fetch(`${b.base}/json/list`)).json()).find((x) => x.type === 'page' && x.url.endsWith('/links'));
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => ws.onopen = r);
    let id = 0;
    const move = (x, y) => ws.send(JSON.stringify({ id: ++id, method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y } }));
    const bubble = `app.shadowRoot.getElementById('statusBubble')`;
    // Keep moving until the page has laid out and reports the link.
    for (let i = 0; i < 20 && !(await b.eval(`${bubble}.textContent.includes('example.org/some/where')`)); i++) {
      move(100 + i, 100);
      await new Promise((r) => setTimeout(r, 250));
    }
    await b.waitFor(`!${bubble}.hidden && ${bubble}.textContent.includes('example.org/some/where')`);
    move(700, 550);
    await b.waitFor(`${bubble}.hidden`);
    ws.close();
  } finally { await b.close(); server.close(); }
});

// Arc: clicking a tab the sidebar already shows leaves the list where it is. A pinned tab that
// isn't loaded yet (after the import, after a restart) shows in Today for a moment while it
// opens; the list used to follow it there and back, leaving the clicked row at the top.
test('clicking a visible tab, pinned and not loaded or in Today, doesn’t scroll the sidebar', async () => {
  const http = await import('node:http');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  // Pages that take a moment, as real ones do.
  const server = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<title>${req.url.slice(1)}</title><p>x`); }, 300));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${server.address().port}/${p}`;
  const pinned = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, title: `P${i}`, url: url(`P${i}`) }));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-noscroll-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Meridian Sidebar.json'), JSON.stringify({
    version: 1, activeSpace: 's1', mainProfileName: '', profiles: [], favorites: [],
    spaces: [{ id: 's1', name: 'Work', color: '#888888', color2: '', icon: '', pinned }],
  }));
  const b = await launch(Array.from({ length: 25 }, (_, i) => url(`today${i}`)), { profile });
  const scroller = `${SB}.getElementById('spacePage')`;
  // The rows the list shows whole, top to bottom: [title, top relative to the list].
  const shown = () => b.eval(`(() => {
    const v = ${scroller}.getBoundingClientRect();
    const rows = [];
    const deep = (root) => { for (const it of root?.querySelectorAll('meridian-item') || []) { const r = it.shadowRoot.querySelector('.row'); if (r) rows.push([it.item.title, r]); deep(it.shadowRoot); } };
    deep(${SB});
    for (const t of ${SB}.querySelectorAll('meridian-tab-row')) rows.push([t.tab.title, t.shadowRoot.querySelector('.row')]);
    return rows.map(([t, r]) => [t, r.getBoundingClientRect()]).filter(([, r]) => r.top >= v.top && r.bottom <= v.bottom).sort((a, c) => a[1].top - c[1].top).map(([t, r]) => [t, Math.round(r.top - v.top)]);
  })()`);
  const settled = async () => { let last = '', same = 0; for (let i = 0; i < 40 && same < 5; i++) { await new Promise((r) => setTimeout(r, 150)); const now = JSON.stringify([await b.eval(`${scroller}.scrollTop`), await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.title`)]); same = now === last ? same + 1 : 0; last = now; } };
  const rowOf = (title) => `(() => { const deep = (root) => { for (const it of root?.querySelectorAll('meridian-item') || []) { if (it.item.title === ${JSON.stringify(title)}) return it.shadowRoot.querySelector('.row'); const inner = deep(it.shadowRoot); if (inner) return inner; } return null; }; return deep(${SB}) || [...${SB}.querySelectorAll('meridian-tab-row')].find((t) => t.tab.title === ${JSON.stringify(title)})?.shadowRoot.querySelector('.row'); })()`;
  try {
    await b.waitFor(`app.$.tabstrip.state_?.spaces[0]?.pinned.length === 40 && ${SB}.querySelectorAll('meridian-tab-row').length === 25`);
    await b.waitFor(`[...app.$.tabstrip.tabs_.values()].every((t) => /^today/.test(t.title))`, 15000);
    for (const [where, scrollTop, pick] of [['pinned', 400, /^P\d+$/], ['pinned again', 700, /^P\d+$/], ['Today', 2000, /^today\d+$/]]) {
      await b.eval(`${scroller}.scrollTop = ${scrollTop}`);
      await settled();
      const before = await shown();
      // One in the lower half of what is shown, not the active one.
      const candidates = before.filter(([t]) => pick.test(t));
      const [title, top] = candidates[Math.floor(candidates.length * 3 / 4)];
      const scrolled = await b.eval(`${scroller}.scrollTop`);
      await b.click(rowOf(title));
      await b.waitFor(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url.endsWith('/${title}')`);
      await settled();
      assert.equal(await b.eval(`${scroller}.scrollTop`), scrolled, `${where}: the list stayed (clicked ${title} at ${top})`);
      assert.deepEqual((await shown()).find(([t]) => t === title), [title, top], `${where}: the clicked row stayed in its place`);
    }
  } finally { await b.close(); server.closeAllConnections(); server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// Arc: after a click, ⌘⌥↓ to the next tab still brings it into sight (a tab cut off at the bottom
// of the list). The list stays put only for the row that was clicked.
test('click a pinned tab near the bottom, then ⌘⌥↓ at once: the next one, cut off, scrolls into sight', async () => {
  const http = await import('node:http');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const server = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<title>${req.url.slice(1)}</title><p>x`); }, 300));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${server.address().port}/${p}`;
  const pinned = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, title: `P${i}`, url: url(`P${i}`) }));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-clickdown-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Meridian Sidebar.json'), JSON.stringify({
    version: 1, activeSpace: 's1', mainProfileName: '', profiles: [], favorites: [],
    spaces: [{ id: 's1', name: 'Work', color: '#888888', color2: '', icon: '', pinned }],
  }));
  const b = await launch([url('today')], { profile, args: ['--meridian-test-keys'] });
  const CMD = 1 << 20, OPT = 1 << 19;
  const scroller = `${SB}.getElementById('spacePage')`;
  const rowOf = (title) => `(() => { const deep = (root) => { for (const it of root?.querySelectorAll('meridian-item') || []) { if (it.item.title === ${JSON.stringify(title)}) return it.shadowRoot.querySelector('.row'); const inner = deep(it.shadowRoot); if (inner) return inner; } return null; }; return deep(${SB}); })()`;
  const place = (title) => b.eval(`(() => { const v = ${scroller}.getBoundingClientRect(), r = ${rowOf(title)}.getBoundingClientRect(); return { top: r.top - v.top, bottom: r.bottom - v.top, height: v.height }; })()`);
  const active = `[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url`;
  try {
    await b.waitFor(`app.$.tabstrip.state_?.spaces[0]?.pinned.length === 40 && !!${rowOf('P20')}`);
    // P20 whole, just above the bottom; P21 half cut off.
    const p21 = await place('P21');
    await b.eval(`${scroller}.scrollTop += ${Math.round(p21.top + (p21.bottom - p21.top) / 2 - p21.height)}`);
    await new Promise((r) => setTimeout(r, 300));
    const p20 = await place('P20');
    assert.ok(p20.bottom <= p20.height && (await place('P21')).bottom > p20.height, 'P20 shown whole, P21 cut off');
    await b.click(rowOf('P20'));
    await b.waitFor(`${active}?.endsWith('/P20')`);
    await b.eval(`app.$.tabstrip.handler_.testKeyPress(125, '\\uF701', ${CMD | OPT})`);
    await b.waitFor(`${active}?.endsWith('/P21')`);
    await new Promise((r) => setTimeout(r, 800));
    const after = await place('P21');
    assert.ok(after.top >= -1 && after.bottom <= after.height + 1, `P21 in sight: ${JSON.stringify(after)}`);
  } finally { await b.close(); server.closeAllConnections(); server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('the floating sidebar stays while the pointer is on the window buttons, and goes once it leaves them', { skip: process.platform !== 'darwin' && 'macOS window buttons' }, async () => {
  const b = await launch(['about:blank']);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    assert.equal(await b.eval(`app.$.tabstrip.handler_.isPointerOverWindowControls !== undefined`), true);
    await b.eval(`(() => { app.sidebarHidden_ = true; app.sidebarPeek_ = true; window.__over = true; app.$.tabstrip.pointerOverWindowControls = async () => window.__over; app.onSidebarMouseleave_(); })()`);
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(await b.eval(`app.sidebarPeek_`), true, 'stays on the buttons');
    await b.eval(`(() => { window.__over = false; })()`);
    await b.waitFor(`app.sidebarPeek_ === false`, 3000);
    // Back on the sidebar in time: it stays.
    await b.eval(`(() => { app.sidebarPeek_ = true; window.__over = true; app.onSidebarMouseleave_(); app.onSidebarMouseenter_(); window.__over = false; })()`);
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(await b.eval(`app.sidebarPeek_`), true, 'came back to the sidebar');
  } finally { await b.close(); }
});
