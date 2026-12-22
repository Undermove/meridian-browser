// Split view: two tabs side by side as two cards, a draggable divider, and back to one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { launch, SB, itemEl } from './harness.mjs';

const page = (t, bg) => `data:text/html,<title>${t}</title><body style="background:${bg}"><h1>${t}</h1>`;
const today = (n) => `${SB}.querySelectorAll('meridian-tab-row').length === ${n}`;
const CR = `app.$.contentRegion`;
const boxes = `(() => { const s = ${CR}.shadowRoot; const a = s.querySelector('.split-start').getBoundingClientRect(); const b = s.querySelector('.split-end').getBoundingClientRect(); return { a: [a.left, a.width], b: [b.left, b.width] }; })()`;

test('Open in Split View shows both tabs side by side; the divider resizes; ⌃⇧- unsplits', async () => {
  const b = await launch([page('Left', '%23fde'), page('Right', '%23def')]);
  try {
    await b.waitFor(today(2));
    // From the other tab's menu: split it with the active one.
    await b.menu(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => !r.tab.isActive)`, 'Open in Split View');
    await b.waitFor(`${CR}.hasAttribute('split')`);
    let r = await b.eval(boxes);
    assert.ok(r.a[1] > 300 && r.b[1] > 300, 'both halves have room');
    assert.ok(r.b[0] > r.a[0] + r.a[1], 'side by side, with a gap');
    assert.ok(Math.abs(r.a[1] - r.b[1]) < 4, 'half and half');

    // Drag the divider right; the new ratio is saved on the split.
    const h = await b.eval(`(() => { const r = ${CR}.shadowRoot.getElementById('splitHandle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h.x, y: h.y });
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: h.x, y: h.y, button: 'left', clickCount: 1 });
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h.x + 200, y: h.y, button: 'left', buttons: 1 });
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: h.x + 200, y: h.y, button: 'left', clickCount: 1 });
    await b.waitFor(`app.$.tabstrip.state_.splits[0]?.ratio > 0.55`);
    r = await b.eval(boxes);
    assert.ok(r.a[1] > r.b[1] + 300, 'left is wider now');

    await b.eval(`app.$.tabstrip.runCommand(8, 0)`);  // kUnsplit (⌃⇧-)
    await b.waitFor(`!${CR}.hasAttribute('split')`);
    assert.equal(await b.eval(`app.$.tabstrip.state_.splits.length`), 0);
    assert.equal((await b.tabs()).length, 2, 'both tabs stay open');
  } finally { await b.close(); }
});

// Arc: a tab dragged onto the middle of another in the sidebar makes a split, shown there as one
// row with both tabs; a click on either half shows the split; dragging a half out separates it.
test('a tab dropped onto another in the sidebar splits them into one row; dragged out, they separate', async () => {
  const b = await launch([page('Left', '%23fde'), page('Right', '%23def'), page('Third', '%23efd')]);
  const half = (t) => `[...${SB}.querySelectorAll('.split-row meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(t)})?.shadowRoot.querySelector('.row')`;
  const row = (t) => `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(t)})?.shadowRoot.querySelector('.row')`;
  const active = `[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.title`;
  try {
    await b.waitFor(today(3));
    await b.drag(row('Right'), row('Left'), { fy: 0.5 });
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 1`);
    assert.deepEqual(await b.eval(`[...${SB}.querySelectorAll('.split-row meridian-tab-row')].map((r) => r.tab.title)`), ['Left', 'Right'], 'one row, the dropped tab on the right');
    assert.equal(await b.eval(`${SB}.querySelectorAll('#today > meridian-tab-row').length`), 1, 'Third stays a row of its own');
    await b.waitFor(`${CR}.hasAttribute('split')`);
    assert.equal(await b.eval(active), 'Right', 'the dropped tab is the active one');
    const r = await b.eval(`(() => { const a = ${half('Left')}.getBoundingClientRect(), c = ${half('Right')}.getBoundingClientRect(); return { top: Math.abs(a.top - c.top), side: c.left > a.right - 1 }; })()`);
    assert.ok(r.top < 2 && r.side, 'the halves side by side in the row');

    // Away to Third, then a click on the split's left half: the split again, Left focused.
    await b.click(row('Third'));
    await b.waitFor(`!${CR}.hasAttribute('split')`);
    await b.click(half('Left'));
    await b.waitFor(`${CR}.hasAttribute('split') && ${active} === 'Left'`);
    assert.ok(await b.eval(`${SB}.querySelector('.split-row').classList.contains('active')`));

    // The right half dragged out above Third: no split, three rows.
    await b.drag(half('Right'), row('Third'), { fy: 0.1 });
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 0 && ${today(3)}`);
    await b.waitFor(`app.$.tabstrip.state_.splits.length === 0`);
    assert.equal((await b.tabs()).length, 3, 'every tab stays open');

    // Again, then the menu's Separate Split.
    await b.drag(row('Third'), row('Left'), { fy: 0.5 });
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 1`);
    await b.menu(half('Left'), 'Separate Split');
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 0 && app.$.tabstrip.state_.splits.length === 0`);
  } finally { await b.close(); }
});

// Arc: while a tab is held over another, an empty half shows where it will land, left or right.
test('holding a tab over another shows the empty half it will take, on the side it is dropped', async () => {
  const b = await launch([page('Anchor', '%23fde'), page('Moved', '%23def')]);
  const row = (t) => `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(t)})?.shadowRoot.querySelector('.row')`;
  const ghost = `app.shadowRoot.getElementById('splitGhost')`;
  const seen = (side) => async () => {
    await b.waitFor(`${ghost}.classList.contains('show') && ${ghost}.dataset.side === '${side}'`);
    await b.waitFor(`getComputedStyle(${ghost}).opacity > 0.9`);
    const r = await b.eval(`(() => { const g = ${ghost}.getBoundingClientRect(), p = ${CR}.getBoundingClientRect(); return { text: ${ghost}.textContent.trim(), slot: ${row('Anchor')}.classList.contains('split-${side}'), width: g.width / p.width, onLeft: g.left < p.left + p.width / 4 }; })()`);
    assert.equal(r.text, 'Moved', 'names the tab being moved');
    assert.ok(r.slot, 'the row shows the empty half too');
    assert.ok(Math.abs(r.width - 0.5) < 0.03, 'half of the page');
    assert.equal(r.onLeft, side === 'left');
  };
  const titles = `[...${SB}.querySelectorAll('.split-row meridian-tab-row')].map((r) => r.tab.title)`;
  try {
    await b.waitFor(today(2));
    await b.drag(row('Moved'), row('Anchor'), { fx: 0.2, fy: 0.5, beforeDrop: seen('left') });
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 1`);
    assert.deepEqual(await b.eval(titles), ['Moved', 'Anchor'], 'dropped on the left half');
    await b.waitFor(`!${ghost}.classList.contains('show')`);

    await b.menu(`${SB}.querySelector('.split-row meridian-tab-row') && [...${SB}.querySelectorAll('.split-row meridian-tab-row')][0].shadowRoot.querySelector('.row')`, 'Separate Split');
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 0`);
    await b.drag(row('Moved'), row('Anchor'), { fx: 0.8, fy: 0.5, beforeDrop: seen('right') });
    await b.waitFor(`${SB}.querySelectorAll('.split-row').length === 1`);
    assert.deepEqual(await b.eval(titles), ['Anchor', 'Moved'], 'dropped on the right half');
  } finally { await b.close(); }
});

// Studio (a pinned tab) and the site it opens beside it are a split like any other: one row, in
// Pinned, both halves; the site isn't listed again under Today. Closing the site leaves the pinned
// tab on its own (patch 0448).
test('a pinned tab split with a Today tab is one row in Pinned; closing the Today tab leaves the pinned one', async () => {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<title>${req.url.slice(1)}</title>`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${server.address().port}/${p}`;
  const b = await launch([url('Studio'), url('Site')]);
  const pinnedRow = `${SB}.querySelector('#pinned .split-row')`;
  const site = `${pinnedRow}?.querySelector('meridian-tab-row')`;
  try {
    await b.waitFor(today(2));
    await b.menu(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === 'Studio')`, 'Pin Tab');
    await b.waitFor(`!!${itemEl('Studio')} && ${today(1)}`);
    await b.click(`${itemEl('Studio')}.shadowRoot.querySelector('.row')`);
    await b.waitFor(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.title === 'Studio'`);
    await b.menu(`[...${SB}.querySelectorAll('#today meridian-tab-row')].find((r) => r.tab.title === 'Site')`, 'Open in Split View');
    await b.waitFor(`${CR}.hasAttribute('split') && !!${pinnedRow}`);
    const row = await b.eval(`(() => { const r = ${pinnedRow}; const halves = [...r.children].map((e) => e.localName + ':' + (e.item?.title || e.tab?.title)); const [x, y] = [...r.children].map((e) => e.getBoundingClientRect());
      return { halves, side: Math.abs(x.top - y.top) < 2 && y.left >= x.right - 1, half: [...r.children].every((e) => e.hasAttribute('half')), active: r.classList.contains('active') }; })()`);
    assert.deepEqual(row.halves.slice().sort(), ['meridian-item:Studio', 'meridian-tab-row:Site']);
    assert.ok(row.side, 'the halves side by side');
    assert.ok(row.half && row.active);
    assert.equal(await b.eval(`${SB}.querySelectorAll('#today meridian-tab-row').length`), 0, 'the site is not in Today twice');
    assert.equal(await b.eval(`${SB}.querySelectorAll('.split-row').length`), 1, 'one split row');
    // Closing the site: Studio stays, pinned, a row of its own.
    await b.menu(`${site}.shadowRoot.querySelector('.row')`, 'Close Tab');
    await b.waitFor(`!${pinnedRow} && !${CR}.hasAttribute('split')`);
    assert.ok(await b.eval(`!!${itemEl('Studio')} && !${itemEl('Studio')}.hasAttribute('half')`));
    assert.equal(await b.eval(`app.$.tabstrip.state_.spaces[0].pinned.length`), 1);
    assert.ok(await b.eval(`[...app.$.tabstrip.tabs_.values()].some((t) => t.url === ${JSON.stringify(url('Studio'))})`), 'Studio stays open');
  } finally { await b.close(); server.close(); }
});

// Focus moving from one half to the other left the first one on screen but hidden to itself: its
// animations, timers and video stopped (Studio beside a site, any split).
test('both halves of a split stay visible to their pages, whichever has the focus; away from the split, neither', async () => {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>${req.url.slice(1)}</title><h1>${req.url.slice(1)}</h1>`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = (t) => `http://127.0.0.1:${server.address().port}/${t}`;
  const b = await launch([url('Left'), url('Right'), url('Third')]);
  const row = (t) => `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(t)})?.shadowRoot.querySelector('.row')`;
  const active = `[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.title`;
  try {
    await b.waitFor(today(3));
    await b.waitFor(`!!${row('Left')} && !!${row('Right')} && !!${row('Third')}`);
    const left = await b.page(url('Left'));
    const right = await b.page(url('Right'));
    const seen = async () => [await left.eval('document.visibilityState'), await right.eval('document.visibilityState')];
    const settle = async (want, why) => {
      let now;
      for (let i = 0; i < 20; i++) { now = await seen(); if (now.join() === want.join()) break; await new Promise((r) => setTimeout(r, 200)); }
      // And stays so.
      await new Promise((r) => setTimeout(r, 500));
      assert.deepEqual(await seen(), want, why);
    };
    await b.drag(row('Right'), row('Left'), { fy: 0.5 });
    await b.waitFor(`${CR}.hasAttribute('split')`);
    await settle(['visible', 'visible'], 'a new split');
    for (const t of ['Left', 'Right', 'Left']) {
      await b.click(row(t));
      await b.waitFor(`${active} === ${JSON.stringify(t)}`);
      await settle(['visible', 'visible'], `${t} has the focus`);
    }
    await b.click(row('Third'));
    await b.waitFor(`${active} === 'Third'`);
    await settle(['hidden', 'hidden'], 'another tab in front');
    await b.click(row('Right'));
    await b.waitFor(`${active} === 'Right'`);
    await settle(['visible', 'visible'], 'back to the split');
  } finally { await b.close(); server.close(); }
});
