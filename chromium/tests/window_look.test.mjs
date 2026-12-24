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
      [{ name: 'x', parts: { css: '* { display: none }' } }, /no such part: css/],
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
