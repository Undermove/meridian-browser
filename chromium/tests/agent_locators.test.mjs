// Agents over MCP: locators (role and name) that keep naming an element across calls and reloads,
// also in another site's frame, and the compact forms of get_interactive_elements and read_page for
// small contexts.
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
    const c = r.content[0];
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return { error: r.isError ? c.text : null, value: !r.isError ? parse(c.text) : null };
  };
  return { request, call, close: () => proc.kill() };
}

const FORM = `<title>Form</title>
<style>body{margin:0;font:16px sans-serif} .tall{height:3000px}</style>
<h1>Order</h1>
<p>First paragraph on screen.</p>
<label>Name <input id=name></label>
<button onclick="window.log.push('save-1')">Save</button>
<button onclick="window.log.push('save-2')">Save</button>
<div tabindex=0 style="width:40px;height:40px"></div>
<a href="#next">Next page</a>
<div class=tall></div>
<p>Far below the window.</p>
<iframe src="OTHER" style="width:300px;height:120px;border:0"></iframe>
<script>window.log = []; if (location.hash === '#moved') document.body.prepend(Object.assign(document.createElement('button'), {textContent: 'New thing'}));</script>`;

const OTHER = `<title>Other</title><button onclick="parent.postMessage('other-clicked', '*')">Confirm</button>`;

function sites() {
  const listen = (handler, host) => new Promise((r) => { const server = http.createServer(handler); server.listen(0, host, () => r(server)); });
  return (async () => {
    const other = await listen((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(OTHER); }, 'localhost');
    const otherUrl = `http://localhost:${other.address().port}/other`;
    const main = await listen((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(req.url.startsWith('/form') ? FORM.replace('OTHER', otherUrl) : '<title>Home</title><p>Home</p>');
    }, '127.0.0.1');
    return { url: (p) => `http://127.0.0.1:${main.address().port}${p}`, otherOrigin: `http://localhost:${other.address().port}`, close: () => { other.close(); main.close(); } };
  })();
}

async function start(s, meridian, first = '/') {
  const profile = profileWith(meridian);
  const b = await launch([s.url(first)], { profile, args: ['--meridian-test-agent-awake-seconds=2'] });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
  return { b, mcp, done: async () => { mcp.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

test('locators name elements by role and name, survive a reload, and reach into frames', async () => {
  const s = await sites();
  const { b, mcp, done } = await start(s, { agent_access: 'full' });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    let page = await b.page(s.url('/form'));
    await page.waitFor(`document.readyState === 'complete'`);
    let list;
    for (let i = 0; i < 30; i++) {
      list = (await mcp.call('get_interactive_elements', { tab_id })).value;
      if (Array.isArray(list) && list.some((e) => e.frame)) break;
      await sleep(200);
    }
    const locs = list.map((e) => e.locator);
    assert.ok(locs.includes('textbox "Name"'), JSON.stringify(locs));
    assert.ok(locs.includes('button "Save"') && locs.includes('button "Save" nth=1'), JSON.stringify(locs));
    assert.ok(locs.includes('link "Next page"'), JSON.stringify(locs));
    assert.ok(locs.includes(`frame "${s.otherOrigin}" >> button "Confirm"`), JSON.stringify(locs));

    // The second Save, by its locator.
    let r = await mcp.call('click', { tab_id, locator: 'button "Save" nth=1' });
    assert.ok(!r.error, r.error);
    assert.deepEqual(await page.eval('window.log'), ['save-2']);
    r = await mcp.call('type_text', { tab_id, locator: 'textbox "Name"', value: 'Ann' });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.field_now, 'Ann');

    // After a reload (and something new at the top, which moves every index), the same locator.
    await mcp.call('navigate', { tab_id, url: s.url('/form#moved') });
    await mcp.call('history_nav', { tab_id, action: 'reload' });
    page.close();
    page = await b.page(s.url('/form'));
    await page.waitFor(`document.readyState === 'complete' && !!document.querySelector('button')`);
    r = await mcp.call('click', { tab_id, locator: 'button "Save"' });
    assert.ok(!r.error, r.error);
    assert.deepEqual(await page.eval('window.log'), ['save-1']);

    // In the other site's frame.
    await page.eval(`window.got = []; addEventListener('message', (e) => window.got.push(e.data))`);
    r = await mcp.call('click', { tab_id, locator: `frame "${s.otherOrigin}" >> button "Confirm"` });
    assert.ok(!r.error, r.error);
    await page.waitFor(`window.got.includes('other-clicked')`, 5000);

    // What's wrong with a bad one.
    assert.match((await mcp.call('click', { tab_id, locator: 'button "Nope"' })).error || '', /nothing on the page matches/);
    assert.match((await mcp.call('click', { tab_id, locator: 'button "Save" nth=5' })).error || '', /nth=5/);
    assert.match((await mcp.call('click', { tab_id, locator: 'Save' })).error || '', /a locator looks like/);
    assert.match((await mcp.call('click', { tab_id, locator: 'frame "http://nowhere.test" >> button "x"' })).error || '', /no frame from/);
    page.close();
  } finally { await done(); s.close(); }
});

test('compact element list and the visible text only, for small contexts', async () => {
  const s = await sites();
  const { b, mcp, done } = await start(s, { agent_access: 'read' }, '/form');
  try {
    const tab_id = (await mcp.call('list_tabs')).value.find((t) => t.url === s.url('/form')).id;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`document.readyState === 'complete'`);
    await sleep(500);
    const c = (await mcp.call('get_interactive_elements', { tab_id, compact: true })).value;
    assert.equal(typeof c.elements, 'string', JSON.stringify(c));
    const lines = c.elements.trim().split('\n');
    assert.match(lines[0], /^0 textbox "Name"$/);
    assert.ok(lines.some((l) => /^\d+ button "Save" nth=1$/.test(l)), c.elements);
    assert.ok(c.empty_skipped >= 1, `the empty focusable box is left out: ${JSON.stringify(c)}`);
    const short = (await mcp.call('get_interactive_elements', { tab_id, compact: true, max_chars: 200 })).value;
    assert.ok(short.elements.length <= 200 && short.left_out >= 1, JSON.stringify(short));
    const visible = (await mcp.call('read_page', { tab_id, visible_only: true })).value;
    assert.match(visible.text, /First paragraph on screen/);
    assert.ok(!visible.text.includes('Far below the window'), visible.text);
    const all = (await mcp.call('read_page', { tab_id })).value;
    assert.match(all.text, /Far below the window/);
    page.close();
  } finally { await done(); s.close(); }
});
