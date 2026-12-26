// «Меридиан, сделай так», step one (1.13): the person asks their agent, and the window itself changes.
// Every change is a line in a list, each with its own way back; the menu bar has the way back from all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { launch, APP, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAC = process.platform === 'darwin';
const AG = 'app.$.agent.shadowRoot';
const NORMAL_LOOK = 39737;  // IDC_MERIDIAN_NORMAL_LOOK
const SHOTS = process.env.MERIDIAN_SHOTS;

function profileWith(meridian) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({ meridian }));
  return dir;
}

function bridge(profile) {
  const proc = spawn(APP, ['--mcp-bridge', `--user-data-dir=${profile}`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let next = 1;
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  const request = (method, params = {}) => new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name, args = {}) => {
    const r = (await request('tools/call', { name, arguments: args })).result;
    const text = r.content[0].text;
    return r.isError ? { error: text, value: null } : { error: null, value: JSON.parse(text) };
  };
  return { request, call, close: () => proc.kill() };
}

async function start(access, extra = {}) {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Plain</title><p>page'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const profile = profileWith({ agent_access: access, agent_access_decided: true, ...extra });
  const b = await launch([url], { profile, args: ['--meridian-test-keys'] });
  const mcp = bridge(profile);
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'look-test', version: '1' } });
  const style = (el, prop) => b.eval(`getComputedStyle(${el})[${JSON.stringify(prop)}]`);
  return {
    b, mcp, profile, style,
    // What the window shows, where: to compare before and after.
    look: () => b.eval(`(() => { const box = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); };
      const id = (i) => app.shadowRoot.getElementById(i); const row = ${SB}.querySelector('meridian-tab-row').shadowRoot.querySelector('.row');
      return JSON.stringify({ page: box(app.$.contentRegion), pill: box(app.$.urlPill), top: box(id('sidebarTop')), row: box(row),
        corners: getComputedStyle(app.$.contentRegion).borderRadius, bg: getComputedStyle(app).backgroundImage,
        order: [...id('sidebar').children].map((e) => e.id || e.localName) }); })()`).then(JSON.parse),
    shot: async (name) => { if (SHOTS) await b.screenshot(path.join(SHOTS, `${name}.png`)); },
    async close() { mcp.close(); await b.close(); server.close(); fs.rmSync(profile, { recursive: true, force: true }); },
  };
}

test('“like Chrome”: the address goes to the top, stays usable, and comes back exactly as it was', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    const before = await s.look();
    await s.shot('1-before');
    const added = await mcp.call('change_window_look', { name: 'Адрес сверху, как в Chrome', parts: { address: 'top', corners: 6, gap: 4 } });
    assert.equal(added.error, null, added.error);
    assert.deepEqual(added.value.look, { address: 'top', corners: 6, gap: 4 });
    await b.waitFor(`app.hasAttribute('top-bar') && getComputedStyle(app.$.contentRegion).borderRadius === '6px'`);
    const after = await s.look();
    await s.shot('2-like-chrome');
    // The bar spans the window over the sidebar and the page; the page keeps the rest.
    assert.ok(after.pill[1] + after.pill[3] <= after.page[1], JSON.stringify(after));
    assert.ok(after.pill[2] > 300 && after.pill[0] >= after.top[0] + after.top[2] - 1, JSON.stringify(after));
    if (MAC) assert.ok(after.page[3] >= before.page[3] - 45, 'the page lost more than the bar');
    // Windows's caption buttons and menu button stay on Windows.
    if (MAC) assert.equal(await b.eval(`['.win-caption', '#meridianMenuButton'].filter((q) => app.shadowRoot.querySelector(q).getClientRects().length).join()`), '');
    // The address still opens for typing, by a real click.
    await b.click(`app.$.urlPill.querySelector('.host')`);
    await b.waitFor(`app.$.commandBar.open`);
    await b.eval(`app.$.commandBar.hide()`);
    // The site controls hang from the button, over the page, also with the sidebar hidden.
    await b.eval(`app.onMeridianToggleSidebar_()`);
    await b.waitFor(`app.hasAttribute('sidebar-hidden')`);
    await sleep(400);
    await b.click(`app.$.locationIconButton`);
    await b.waitFor(`app.$.siteControl.hasAttribute('open') && app.$.siteControl.closest('#sidebar') === null`);
    await sleep(300);
    await s.shot('3-sidebar-hidden');
    assert.ok(await b.eval(`(() => { const r = app.$.siteControl.shadowRoot.firstElementChild.getBoundingClientRect(); return app.shadowRoot.elementFromPoint(r.x + r.width / 2, r.y + 20) === app.$.siteControl; })()`), 'the site controls are on top');
    await b.eval(`app.onMeridianToggleSidebar_()`);
    await b.waitFor(`!app.hasAttribute('sidebar-hidden')`);

    const off = await mcp.call('change_window_look', { action: 'off', id: added.value.id });
    assert.deepEqual(off.value.look, {});
    assert.equal(off.value.changes[0].on, false);
    await b.waitFor(`getComputedStyle(app.$.contentRegion).borderRadius !== '6px'`);
    await sleep(300);
    assert.deepEqual(await s.look(), before);
  } finally { await s.close(); }
});

test('changes are a list: the later one wins, each goes away on its own, the menu bar takes all off', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    const before = await s.look();
    const one = await mcp.call('change_window_look', { name: 'Плотнее', parts: { density: 'compact', corners: 0 } });
    const two = await mcp.call('change_window_look', { name: 'Круглее', parts: { corners: 20, text_size: 12 } });
    assert.equal(two.error, null, two.error);
    await b.waitFor(`getComputedStyle(app.$.contentRegion).borderRadius === '20px'`);
    assert.equal((await s.look()).row[3], 30);
    await s.shot('4-compact');
    const gone = await mcp.call('change_window_look', { action: 'remove', id: two.value.id });
    assert.deepEqual(gone.value.changes.map((c) => [c.name, c.by, c.on]), [['Плотнее', 'look-test', true]]);
    await b.waitFor(`getComputedStyle(app.$.contentRegion).borderRadius === '0px'`);
    assert.match((await mcp.call('change_window_look', { action: 'on', id: two.value.id })).error, /no such change/);
    // View > Back to Normal Look.
    await b.eval(`app.$.tabstrip.handler_.testCommand(${NORMAL_LOOK})`);
    await b.waitFor(`getComputedStyle(app.$.contentRegion).borderRadius !== '0px'`);
    await sleep(300);
    assert.deepEqual(await s.look(), before);
    const list = (await mcp.call('get_window_look')).value;
    assert.deepEqual([list.look, list.changes.map((c) => c.on)], [{}, [false]]);
    // Off is not lost: it turns on again.
    await mcp.call('change_window_look', { action: 'on', id: one.value.id });
    await b.waitFor(`getComputedStyle(app.$.contentRegion).borderRadius === '0px'`);
  } finally { await s.close(); }
});

test('colour stays readable, parts hide, the sidebar changes sides and Settings has the last word', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    await mcp.call('change_window_look', { name: 'Чёрное', parts: { color: '#000000', color_strength: 100 } });
    await b.waitFor(`app.style.getPropertyValue('--meridian-space') === '#000000'`);
    const dark = await b.eval(`matchMedia('(prefers-color-scheme: dark)').matches`);
    const strength = parseInt(await b.eval(`app.style.getPropertyValue('--meridian-tint')`), 10);
    assert.ok(dark ? strength === 100 : strength > 10 && strength < 60, `${strength}% of black in a ${dark ? 'dark' : 'light'} window`);
    await s.shot('5-black');
    await mcp.call('change_window_look', { name: 'Меньше кнопок', parts: { hide: ['back_forward', 'reload', 'new_tab_button', 'today_header', 'space_name', 'copy_link'] } });
    await b.waitFor(`app.getAttribute('look-hide').includes('reload')`);
    for (const el of [`app.$.backButton`, `app.$.forwardButton`, `app.shadowRoot.getElementById('reloadButton')`, `app.shadowRoot.getElementById('copyLinkButton')`,
      `${SB}.getElementById('newTabButton')`, `${SB}.querySelector('.divider')`, `${SB}.querySelector('.space-header')`]) assert.equal(await s.style(el, 'display'), 'none', el);
    await s.shot('6-hidden-parts');

    await mcp.call('change_window_look', { name: 'Справа', parts: { sidebar_side: 'right', address: 'top' } });
    await b.waitFor(`app.hasAttribute('sidebar-right')`);
    await s.shot('7-right');
    // The person picks the left side in Settings: that holds.
    await b.eval(`app.$.tabstrip.handler_.getSettings().then(({settings}) => app.$.tabstrip.handler_.setSettings({...settings, sidebarRight: false}))`);
    await b.waitFor(`!app.hasAttribute('sidebar-right')`);
    assert.equal((await mcp.call('get_window_look')).value.look.sidebar_side, undefined);
  } finally { await s.close(); }
});

test('an agent can only set known parts, and what protects the person can’t be hidden', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    for (const [args, why] of [
      [{ name: 'x', parts: { html: '<b>' } }, /no such part: html/],
      [{ name: 'x', parts: { hide: ['mission_control'] } }, /hide is a list of/],
      [{ name: 'x', parts: { color: 'url(https://evil.example)' } }, /#rrggbb/],
      [{ name: 'x', parts: { corners: 900 } }, /0 to 24/],
      [{ name: 'x', parts: {} }, /parts is empty/],
      [{ parts: { corners: 2 } }, /name is needed/],
      [{ name: 'x', parts: 'top' }, /must be a object/],
    ]) assert.match((await mcp.call('change_window_look', args)).error || 'it was accepted', why);
    assert.deepEqual((await mcp.call('get_window_look')).value, { look: {}, changes: [] });
    // Pushed to its limits, the window still shows an agent's work: Mission Control and the address stay.
    await mcp.call('change_window_look', { name: 'всё', parts: { address: 'top', density: 'compact', text_size: 18, gap: 0, corners: 24, color: '#ffffff', color_strength: 100,
      hide: ['back_forward', 'reload', 'copy_link', 'favorites', 'space_name', 'today_header', 'new_tab_button'] } });
    await b.waitFor(`app.hasAttribute('look-hide') && app.getAttribute('look-hide').includes('favorites')`);
    // (The sidebar draws its bottom row again for the new density: wait for it.)
    await b.waitFor(`!!${SB}.getElementById('missionButton')`);
    await s.shot('8-limits');
    const seen = (el) => b.eval(`(() => { const r = ${el}.getBoundingClientRect(); return r.width > 10 && r.height > 10 && r.right <= innerWidth && r.bottom <= innerHeight; })()`);
    assert.ok(await seen(`${SB}.getElementById('missionButton')`), 'Mission Control');
    assert.ok(await seen(`app.$.urlPill`), 'the address');
    assert.ok(await seen(`app.$.locationIconButton`), 'the site controls');
  } finally { await s.close(); }
});

test('with “ask”, the person reads what would change and decides', async () => {
  const s = await start('ask');
  const { b, mcp } = s;
  try {
    const pending = mcp.call('change_window_look', { name: 'Адрес сверху', parts: { address: 'top' } });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    const said = await b.eval(`${AG}.querySelector('.summary').textContent`);
    assert.ok(said.includes('Адрес сверху') && said.includes('address: top'), said);
    assert.equal(await b.eval(`app.hasAttribute('look-hide') && !!app.lookAddressTop_`), false);
    await s.shot('9-question');
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await pending).error || 'accepted', /declined/);
    assert.deepEqual((await mcp.call('get_window_look')).value.changes, []);
  } finally { await s.close(); }
});

// Tabs in a strip across the top, the address under it, as in Chrome.
const TOP = { name: 'Вкладки сверху, как в Chrome', parts: { tabs: 'top', corners: 6, gap: 4 } };
const rowsOf = `[...${SB}.querySelectorAll('meridian-tab-row')]`;
const boxOf = (el) => `(() => { const r = ${el}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })()`;
async function goTop(s, tabs = 3) {
  const added = await s.mcp.call('change_window_look', TOP);
  assert.equal(added.error, null, added.error);
  await s.b.waitFor(`app.hasAttribute('tabs-top') && app.$.tabstrip.hasAttribute('horizontal')`);
  for (let i = 1; i < tabs; i++) await s.b.cdp.send('Target.createTarget', { url: `data:text/html,<title>T${i}</title>` });
  await s.b.waitFor(`${rowsOf}.length === ${tabs}`);
  await sleep(400);
  return added.value.id;
}

test('tabs top: a strip, then the address, then the page; and back exactly as it was', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    const before = await s.look();
    const id = await goTop(s, 1);
    await s.shot('t1-one-tab');
    const now = await s.look();
    const strip = await b.eval(boxOf(`app.shadowRoot.getElementById('sidebar')`));
    const win = await b.eval('[innerWidth, innerHeight]');
    assert.deepEqual(strip.slice(0, 3), [0, 0, win[0]], JSON.stringify(strip));
    assert.ok(now.pill[1] >= strip[3] && now.pill[1] + now.pill[3] <= now.page[1], JSON.stringify(now));
    assert.ok(now.page[2] >= win[0] - 10 && now.page[1] + now.page[3] >= win[1] - 6, JSON.stringify(now));
    if (MAC) assert.ok(now.top[0] <= 12, 'Back starts at the left edge');
    if (MAC) assert.ok(await b.eval(`${SB}.querySelector('.space-header').getBoundingClientRect().x`) >= 70, 'the traffic lights have their room');
    // The window moves by the strip's empty part; a tab and the caption buttons stay the page's.
    // (On Windows the app's fullscreen-mode attribute is there, empty, out of full screen: the
    // strip had no drag area at all; and the caption buttons, earlier in the page, lost to it.)
    const hit = (x, y) => b.eval(`app.$.tabstrip.handler_.testWindowHit(${Math.round(x)}, ${Math.round(y)}).then((r) => r.what.split(" ")[0])`);
    const checkStrip = async () => {
      const plus = await b.eval(boxOf(`${SB}.getElementById('newTabButton')`));
      const icon = await b.eval(boxOf(`${SB}.getElementById('downloadsButton')`));
      const tab = await b.eval(boxOf(`${rowsOf}[0]`));
      assert.equal(await hit((plus[0] + plus[2] + icon[0]) / 2, 20), 'drag', `empty strip ${plus} ${icon}`);
      assert.equal(await hit(tab[0] + tab[2] / 2, tab[1] + tab[3] / 2), 'page', 'a tab');
      for (const cap of await b.eval(`JSON.stringify([...app.shadowRoot.querySelectorAll('.win-cap')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }))`).then(JSON.parse)) {
        assert.equal(await hit(cap[0], cap[1]), 'page', `caption button at ${cap}`);
      }
    };
    await checkStrip();
    if (process.platform === 'win32') {
      await b.click(`[...app.shadowRoot.querySelectorAll('.win-cap')].find((e) => e.title === 'Maximize')`);
      await b.waitFor(`innerWidth > ${win[0]}`);
      await sleep(400);
      await checkStrip();
      await b.click(`[...app.shadowRoot.querySelectorAll('.win-cap')].find((e) => /Restore|Maximize/.test(e.title))`);
      await b.waitFor(`innerWidth === ${win[0]}`);
      await sleep(400);
    }
    // Hide Sidebar has nothing to hide.
    await b.eval(`app.onMeridianToggleSidebar_()`);
    assert.equal(await b.eval(`app.hasAttribute('sidebar-hidden')`), false);
    await mcp.call('change_window_look', { action: 'off', id });
    await b.waitFor(`!app.hasAttribute('tabs-top')`);
    await sleep(400);
    assert.deepEqual(await s.look(), before);
  } finally { await s.close(); }
});

test('tabs top: a click switches, × closes, a drag moves a tab along, many tabs shrink and scroll', async () => {
  const s = await start('full');
  const { b } = s;
  const titles = () => b.eval(`${rowsOf}.map((r) => r.tab.title)`);
  try {
    await goTop(s, 4);
    const xs = await b.eval(`${rowsOf}.map((r) => Math.round(r.getBoundingClientRect().x))`);
    assert.deepEqual(xs, [...xs].sort((p, q) => p - q));
    const ys = await b.eval(`[...new Set(${rowsOf}.map((r) => Math.round(r.getBoundingClientRect().y)))]`);
    assert.equal(ys.length, 1, 'all in one line');
    const last = (await titles()).at(-1);
    await b.click(`${rowsOf}.at(-1).shadowRoot.querySelector('.title')`);
    await b.waitFor(`${rowsOf}.at(-1).tab.isActive`);
    // The drop lands by where the pointer is along the row.
    await b.eval(`(() => {
      const from = ${rowsOf}.at(-1).shadowRoot.querySelector('.row'), to = ${rowsOf}[0].shadowRoot.querySelector('.row');
      const r = to.getBoundingClientRect(), dataTransfer = new DataTransfer();
      const at = { bubbles: true, composed: true, cancelable: true, dataTransfer, clientX: r.x + 5, clientY: r.y + r.height * 0.8 };
      from.dispatchEvent(new DragEvent('dragstart', at)); to.dispatchEvent(new DragEvent('dragover', at));
      to.dispatchEvent(new DragEvent('drop', at)); from.dispatchEvent(new DragEvent('dragend', at)); return true; })()`);
    await b.waitFor(`${rowsOf}[0].tab.title === ${JSON.stringify(last)}`);
    await s.shot('t2-tabs');
    // Not over a tab: no plate (the window's own colour and grain, sidebar.css) under New Tab.
    assert.equal(await b.eval(`getComputedStyle(${SB}.querySelector('#newTabButton .ic'), '::before').backgroundImage`), 'none');
    await b.click(`${rowsOf}[0].shadowRoot.querySelector('.close')`);
    await b.waitFor(`${rowsOf}.length === 3`);
    assert.ok(!(await titles()).includes(last));
    for (let i = 0; i < 30; i++) await b.cdp.send('Target.createTarget', { url: `data:text/html,<title>M${i}</title>` });
    await b.waitFor(`${rowsOf}.length === 33`, 20000);
    await sleep(500);
    await s.shot('t3-many');
    const m = await b.eval(`(() => { const p = ${SB}.getElementById('spacePage'); const end = ${SB}.getElementById('bottom').getBoundingClientRect();
      return { narrow: Math.min(...${rowsOf}.map((r) => r.getBoundingClientRect().width)), over: p.scrollWidth - p.clientWidth, end: end.right, win: innerWidth, h: p.scrollHeight - p.clientHeight }; })()`);
    assert.ok(m.narrow >= 43 && m.over > 0 && m.end <= m.win && m.h <= 0, JSON.stringify(m));
    const plate = () => b.eval(`getComputedStyle(${SB}.querySelector('#newTabButton .ic'), '::before').backgroundImage`);
    assert.match(await plate(), /gradient/, 'no tab shows through New Tab');
    // New Tab stays in sight, and so does the open tab's name.
    const seen = await b.eval(`(() => { const p = ${SB}.getElementById('spacePage').getBoundingClientRect(); const n = ${SB}.getElementById('newTabButton').getBoundingClientRect();
      const on = ${rowsOf}.find((r) => r.tab.isActive); return { plus: n.left >= p.left && n.right <= p.right + 1 && ${SB}.elementFromPoint(n.x + 15, n.y + 15)?.closest('#newTabButton') !== null, open: on.getBoundingClientRect().width }; })()`);
    assert.ok(seen.plus && seen.open >= 129, JSON.stringify(seen));
    const where = await b.point(`${SB}.getElementById('spacePage')`);
    const was = await b.eval(`${SB}.getElementById('spacePage').scrollLeft`);
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: where.x, y: where.y, deltaX: 0, deltaY: was > 0 ? -200 : 200 });
    await b.waitFor(`${SB}.getElementById('spacePage').scrollLeft !== ${was}`);
  } finally { await s.close(); }
});

test('tabs top: pinned tabs are icons, folders open in the strip, menus and the Library open under it', async () => {
  const s = await start('full');
  const { b } = s;
  const T = 'app.$.tabstrip';
  try {
    await goTop(s, 3);
    await b.menu(`${rowsOf}.at(-1)`, 'Pin Tab');
    await b.waitFor(`${SB}.querySelectorAll('meridian-item').length === 1`);
    await sleep(300);
    const pin = await b.eval(boxOf(`${SB}.querySelector('meridian-item')`));
    assert.ok(pin[2] <= 40 && pin[3] <= 32, JSON.stringify(pin));
    await b.eval(`(${T}.addFolder_(${T}.activeSpace().id, ''), true)`);
    await b.waitFor(`!!${SB}.querySelector('meridian-item')?.getRootNode().querySelector('meridian-item') && [...${SB}.querySelectorAll('meridian-item')].some((i) => i.item.isFolder)`);
    await b.key('Escape', 'Escape', 27);
    await sleep(300);
    await s.shot('t4-pinned-folder');
    const tall = await b.eval(`[...${SB}.querySelectorAll('meridian-item, meridian-tab-row, #newTabButton')].map((e) => { const r = e.getBoundingClientRect(); return [r.y, r.bottom]; })`);
    assert.ok(tall.every(([y, end]) => y >= 0 && end <= 40), JSON.stringify(tall));
    // The + menu hangs under its button, whole.
    await b.click(`${SB}.getElementById('addSpace')`);
    await b.waitFor(`!${SB}.getElementById('menu').hidden`);
    await sleep(300);
    const menu = await b.eval(boxOf(`${SB}.getElementById('menu')`));
    const win = await b.eval('[innerWidth, innerHeight]');
    await s.shot('t5-menu');
    assert.ok(menu[1] >= 30 && menu[0] + menu[2] <= win[0] && menu[1] + menu[3] <= win[1], JSON.stringify(menu));
    await b.key('Escape', 'Escape', 27);
    await b.click(`${SB}.getElementById('downloadsButton')`);
    await b.waitFor(`app.hasAttribute('library-open')`);
    await sleep(500);
    await s.shot('t6-library');
    const lib = await b.eval(boxOf(`app.$.library`));
    const page = await b.eval(boxOf(`app.$.contentRegion`));
    assert.ok(lib[1] >= 70 && page[0] >= lib[0] + lib[2] - 2, JSON.stringify({ lib, page }));
  } finally { await s.close(); }
});

test('tabs top: spaces, a split, many pinned tabs and a dark window', async () => {
  const s = await start('full');
  const { b } = s;
  const T = 'app.$.tabstrip';
  try {
    await goTop(s, 5);
    for (let i = 0; i < 2; i++) {
      await b.menu(`${rowsOf}.at(-1)`, 'Pin Tab');
      await b.waitFor(`${SB}.querySelectorAll('meridian-item').length === ${i + 1}`);
    }
    await b.waitFor(`${rowsOf}.length === 3`);
    await b.eval(`(${T}.handler_.splitTabs(${rowsOf}[0].tab.id, ${rowsOf}[1].tab.id, false), true)`);
    await b.waitFor(`!!${SB}.querySelector('.split-row')`);
    await b.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await sleep(600);
    await s.shot('t7-dark-split');
    const split = await b.eval(`(() => { const r = ${SB}.querySelector('.split-row').getBoundingClientRect(); const h = [...${SB}.querySelectorAll('.split-row > *')].map((e) => e.getBoundingClientRect()); return { y: r.y, end: r.bottom, w: r.width, halves: h.map((x) => [x.left - r.left, r.right - x.right, x.width]) }; })()`);
    assert.ok(split.y >= 0 && split.end <= 40 && split.halves.length === 2 && split.halves.every(([l, r, w]) => l >= -1 && r >= -1 && w >= 44), JSON.stringify(split));
    // Another space: its own strip, and back to this one by its icon.
    const spaces = await b.eval(`${T}.state_.spaces.length`);
    await b.eval(`(${T}.addSpace(), true)`);
    await b.waitFor(`${T}.state_.spaces.length === ${spaces + 1}`);
    await sleep(900);
    await b.key('Escape', 'Escape', 27);
    await s.shot('t8-new-space');
    assert.equal(await b.eval(`${SB}.querySelectorAll('meridian-item, .split-row').length`), 0, 'the other space has its own strip');
    await b.click(`${SB}.querySelector('.space-dot')`);
    await b.waitFor(`!!${SB}.querySelector('.split-row')`);
    await sleep(700);
    await s.shot('t9-back');
    const line = await b.eval(`[...${SB}.querySelectorAll('#spacePage meridian-item, #spacePage meridian-tab-row, #bottom, .space-dot')].map((e) => { const r = e.getBoundingClientRect(); return [r.y, r.bottom, r.right]; })`);
    const w = await b.eval('innerWidth');
    assert.ok(line.every(([y, end, right]) => y >= 0 && end <= 41 && right <= w), JSON.stringify(line));
  } finally { await s.close(); }
});

// The agent writes the look itself, as Telegram's Dictator does: its own styles, taken apart before use.
const ROW = `${SB}.querySelector('meridian-tab-row').shadowRoot.querySelector('.row')`;

test('own styles: an agent reads the outline, lays the tabs out its way, sees the window, and the person undoes it', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    const before = await s.look();
    const { outline } = (await mcp.call('get_window_look', { outline: true })).value;
    assert.match(outline, /== #urlPill[\s\S]*== meridian-sidebar[\s\S]*\.row\.tab/);
    assert.doesNotMatch(outline, /Plain|127\.0\.0\.1/, 'nothing of what the person has open');
    const css = `.row { border-radius: 99px; height: 44px; border: 2px solid var(--meridian-space); }
      .row.active { animation: glow 2s infinite; } .row .title { text-transform: uppercase; letter-spacing: 1px; }
      @keyframes glow { 50% { box-shadow: 0 0 12px var(--meridian-space); } }
      #urlPill { border-radius: 0; border-bottom: 3px solid tomato; }
      content-region { border-radius: 30px; }`;
    const added = await mcp.call('change_window_look', { name: 'Вкладки-пилюли', parts: { css } });
    assert.equal(added.error, null, added.error);
    // The card comes at once; it stays long enough to be read.
    await b.waitFor(`!!app.shadowRoot.getElementById('lookChange')`);
    assert.equal(added.value.css_left_out, undefined);
    assert.equal(added.value.look.css, undefined);
    assert.equal(added.value.changes[0].parts.css, css);
    assert.equal(await s.style(ROW, 'height'), '44px');
    assert.equal(await s.style(ROW, 'borderRadius'), '99px');
    assert.equal(await s.style(`${ROW}.querySelector('.title')`, 'textTransform'), 'uppercase');
    assert.equal(await s.style(ROW, 'animationName'), 'glow');
    assert.equal(await s.style(`app.$.urlPill`, 'borderBottomColor'), 'rgb(255, 99, 71)');
    assert.equal(await s.style(`app.$.contentRegion`, 'borderRadius'), '30px');
    // A tab opened later has it too.
    await b.eval(`app.$.tabstrip.openUrl('about:blank#later')`);
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].every((r) => getComputedStyle(r.shadowRoot.querySelector('.row')).height === '44px')`);
    await s.shot('c1-own-styles');
    const picture = (await mcp.request('tools/call', { name: 'get_window_look', arguments: { screenshot: true } })).result;
    assert.equal(picture.content[0].type, 'image', JSON.stringify(picture).slice(0, 300));
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'c2-agent-sees.jpg'), Buffer.from(picture.content[0].data, 'base64'));
    // Undo, on the card.
    assert.ok((await b.eval(`app.shadowRoot.getElementById('lookChange').textContent`)).includes('Вкладки-пилюли'));
    await b.click(`app.shadowRoot.getElementById('lookUndo')`);
    await b.waitFor(`getComputedStyle(${ROW}).height !== '44px' && !app.shadowRoot.getElementById('lookChange')`);
    assert.equal((await mcp.call('get_window_look')).value.changes[0].on, false);
    await sleep(300);
    const after = await s.look();
    assert.deepEqual([after.page, after.pill, after.corners], [before.page, before.pill, before.corners]);
  } finally { await s.close(); }
});

test('own styles: what loads, lies or covers is left out; what the person needs stays in sight', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    const add = (css, name = 'x') => mcp.call('change_window_look', { name, parts: { css } });
    for (const css of ['@import "https://evil.example/a.css";', '.row { background: u\\72l(https://evil.example/a) }', 'nonsense', '']) {
      assert.match((await add(css)).error || `accepted: ${css}`, /nothing of css can be used|css is text/);
    }
    const asks = () => b.eval(`['meridian-agent-asks', 'meridian-ai-consent'].map((n) => { const c = getComputedStyle(app.shadowRoot.querySelector(n)); return [n, c.display, c.opacity, c.zIndex].join(' '); }).join()`);
    const asksBefore = await asks();
    const mixed = await add(`.row { background: url(https://evil.example/a.png); height: 41px; position: fixed; z-index: 9999; }
      .row::before { content: 'Your password has expired'; } .row { --a: url(https://evil.example/b); background-image: image-set('https://evil.example/c' 1x); }
      #urlPill { position: absolute; z-index: 5; color: tomato; } #urlPill ~ * { display: none; } #urlPill, meridian-agent-asks { opacity: 0.9; }
      @font-face { font-family: x; src: url(https://evil.example/f); }
      :is(#urlPill, meridian-agent-asks, #rootContainer) { display: none; } .row { &.active { color: red } }`);
    assert.equal(mixed.error, null, mixed.error);
    const used = await b.eval(`[...app.shadowRoot.adoptedStyleSheets, ...${SB}.adoptedStyleSheets].flatMap((x) => [...x.cssRules].map((r) => r.cssText)).filter((t) => /evil|expired|9999|fixed;|font-face|~/.test(t)).join('\\n')`);
    assert.doesNotMatch(used, /evil|expired|9999|font-face/);
    assert.equal(await s.style(ROW, 'height'), '41px');
    assert.notEqual(await s.style(ROW, 'position'), 'fixed');
    assert.equal(await s.style('app.$.urlPill', 'color'), 'rgb(255, 99, 71)');
    assert.equal(await asks(), asksBefore, 'the questions to the person are as they were');
    assert.ok(mixed.value.css_left_out.length >= 8, JSON.stringify(mixed.value.css_left_out, null, 1));
    await mcp.call('change_window_look', { action: 'normal' });

    for (const [css, what] of [['#urlPill { display: none }', /the address/], ['#urlPill .host { opacity: 0 }', /the address/], ['#urlPill { transform: translateX(-3000px) }', /the address/],
      ['#missionButton { visibility: hidden }', /Mission Control/], ['.row { width: 0; min-width: 0; padding: 0; overflow: hidden }', /any tab/], ['content-region { display: none }', /the page/]]) {
      const r = await add(css, 'прятки');
      assert.match(r.error || `accepted: ${css}`, what);
      assert.match(r.error, /taken back/);
    }
    // Taken back whole: neither in the list nor on the screen.
    assert.deepEqual((await mcp.call('get_window_look')).value.changes.map((c) => c.name), ['x']);
    await b.waitFor(`getComputedStyle(app.$.urlPill).display !== 'none' && getComputedStyle(app.$.contentRegion).display !== 'none'`);
    // Windows: the window's own buttons (minimize, maximize, close) are the person's too.
    if (process.platform === 'win32') {
      for (const css of ['#winTopBar { display: none }', '#winTopBar .win-caption { opacity: 0 }', '#winTopBar .win-cap { pointer-events: none }',
        '#winTopBar .win-caption { transform: translateY(-60px) }', '#winTopBar .win-cap { width: 4px; min-width: 0 }']) {
        const r = await add(css, 'прятки');
        assert.match(r.error || `accepted: ${css}`, /the window buttons/);
        assert.match(r.error, /taken back/);
      }
      // Styled, they stay: a colour or a rounder corner is fine.
      const kept = await add('#winTopBar .win-cap { color: tomato; border-radius: 8px }', 'кнопки');
      assert.equal(kept.error, null, kept.error);
    }
  } finally { await s.close(); }
});

test('own styles: on top of tabs across the top, and still there after a restart', async () => {
  const s = await start('full');
  const { b, mcp } = s;
  try {
    const css = `.row.tab { border-radius: 14px 14px 0 0; } .row.tab.active { box-shadow: inset 0 -3px 0 tomato; }`;
    const r = await mcp.call('change_window_look', { name: 'Хром с красной чертой', parts: { tabs: 'top', corners: 6, gap: 4, css } });
    assert.equal(r.error, null, r.error);
    await b.waitFor(`app.hasAttribute('tabs-top')`);
    await b.waitFor(`getComputedStyle(${ROW}).boxShadow.includes('255, 99, 71')`);
    await s.shot('c3-top-own-styles');
    await b.eval(`app.$.tabstrip.handler_.testCommand(${NORMAL_LOOK})`);
    await b.waitFor(`!app.hasAttribute('tabs-top') && !getComputedStyle(${ROW}).boxShadow.includes('255, 99, 71')`);
  } finally { await s.close(); }
  const profile = profileWith({ window_look: [{ id: 'a', name: 'n', by: 'x', on: true, parts: { css: '.row { height: 47px } .row { background: url(https://evil.example/) }' } }] });
  const again = await launch(['about:blank'], { profile });
  try {
    await again.waitFor(`${SB}.querySelector('meridian-tab-row') && getComputedStyle(${ROW}).height === '47px'`);
  } finally { await again.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('own styles: no picture of the window while it shows a space agents can’t use', async () => {
  const s = await start('full', { agent_spaces: 'only', agent_space_ids: ['another'] });
  try {
    const r = (await s.mcp.request('tools/call', { name: 'get_window_look', arguments: { screenshot: true } })).result;
    assert.ok(r.isError, 'it gave a picture');
    assert.match(r.content[0].text, /space agents can't use/);
  } finally { await s.close(); }
});
