// Agents over MCP in frames: a page that embeds another site's form (a payment form, a sign-in) in
// an iframe, which runs in its own process. get_interactive_elements lists that frame's elements
// too (with the frame's site), and click, type_text and press_key reach them with a real mouse and
// real keys; a frame covered by something else gets no real click. Read-only access still refuses.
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

// The other site's form: it tells the page what reached it (postMessage), real or not.
const PAY = `<title>Pay</title>
<style>body{margin:0;font:16px sans-serif} button,input{display:block;margin:12px}</style>
<input id=card aria-label="Card number">
<button id=pay>Pay now</button>
<script>
  const tell = (m) => parent.postMessage({ from: 'pay', ...m }, '*');
  document.getElementById('pay').addEventListener('click', (e) => tell({ kind: 'click', trusted: e.isTrusted }));
  const card = document.getElementById('card');
  card.addEventListener('input', () => tell({ kind: 'input', value: card.value }));
  card.addEventListener('keydown', (e) => tell({ kind: 'key', key: e.key, trusted: e.isTrusted }));
</script>`;

// The shop: its own button, the other site's form in a frame (moved and bordered), and a frame of
// its own (srcdoc, same process).
const SHOP = (payUrl) => `<title>Shop</title>
<style>body{margin:0;font:16px sans-serif} #pay{position:absolute;left:150px;top:120px;width:400px;height:220px;border:6px solid #888;padding:4px}
#own{position:absolute;left:150px;top:380px;width:300px;height:100px;border:0}
#cover{position:absolute;left:140px;top:110px;width:440px;height:260px;background:rgba(0,0,0,.2);display:none}</style>
<button id=top onclick="window.events.push({from:'shop',kind:'click'})">Shop button</button>
<iframe id=pay src="${payUrl}"></iframe>
<iframe id=own srcdoc="<button onclick=&quot;parent.postMessage({from:'own',kind:'click',trusted:event.isTrusted},'*')&quot;>Own frame button</button>"></iframe>
<div id=cover></div>
<script>
  window.events = [];
  addEventListener('message', (e) => window.events.push(e.data));
</script>`;

function sites() {
  const listen = (handler, host) => new Promise((r) => {
    const server = http.createServer(handler);
    server.listen(0, host, () => r(server));
  });
  return (async () => {
    // Two sites: 127.0.0.1 and localhost (another site, so its frame gets its own process).
    const pay = await listen((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAY); }, 'localhost');
    const payUrl = `http://localhost:${pay.address().port}/pay`;
    const shop = await listen((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(req.url.startsWith('/shop') ? SHOP(payUrl) : '<title>Home</title><p>Home</p>');
    }, '127.0.0.1');
    const url = (p) => `http://127.0.0.1:${shop.address().port}${p}`;
    return { url, payOrigin: `http://localhost:${pay.address().port}`, close: () => { pay.close(); shop.close(); } };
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

test('elements of another site\'s frame are listed and take a real click, typing and keys', async () => {
  const s = await sites();
  const { b, mcp, done } = await start(s, { agent_access: 'full' });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/shop') })).value;
    const page = await b.page(s.url('/shop'));
    await page.waitFor(`document.readyState === 'complete'`);
    const events = () => page.eval(`JSON.stringify(window.events)`).then(JSON.parse);
    const waitEvent = async (pred, what) => {
      for (let i = 0; i < 50; i++) {
        const e = (await events()).find(pred);
        if (e) return e;
        await sleep(100);
      }
      assert.fail(`${what} never reached the frame: ${JSON.stringify(await events())}`);
    };

    // The list: the page's own button first, then the frames' (with their site).
    let list;
    for (let i = 0; i < 30; i++) {
      list = (await mcp.call('get_interactive_elements', { tab_id })).value;
      if (Array.isArray(list) && list.some((e) => e.label === 'Pay now')) break;
      await sleep(200);
    }
    const find = (label) => list.find((e) => e.label === label);
    assert.ok(find('Shop button'), JSON.stringify(list));
    assert.equal(find('Shop button').frame, undefined);
    const pay = find('Pay now');
    const card = find('Card number');
    assert.ok(pay && card, JSON.stringify(list));
    assert.equal(pay.frame, s.payOrigin);
    assert.ok(find('Own frame button'), `the page's own (srcdoc) frame: ${JSON.stringify(list)}`);
    assert.ok(!('rect' in pay), 'no internal boxes in the answer');
    assert.deepEqual(list.map((e) => e.i), list.map((_, k) => k), 'indexes run on over the frames');

    // A real click in the other site's frame.
    let r = await mcp.call('click', { tab_id, element_index: pay.i });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.frame, s.payOrigin);
    assert.equal(r.value.note, undefined, `a real mouse, not the element's own events: ${JSON.stringify(r.value)}`);
    assert.equal((await waitEvent((e) => e.from === 'pay' && e.kind === 'click', 'the click')).trusted, true);

    // Typing into its field, then a real Enter there.
    r = await mcp.call('type_text', { tab_id, element_index: card.i, value: '4242 4242' });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.field_now, '4242 4242');
    await waitEvent((e) => e.from === 'pay' && e.kind === 'input' && e.value === '4242 4242', 'the typing');
    r = await mcp.call('press_key', { tab_id, key: 'Enter' });
    assert.ok(!r.error, r.error);
    assert.equal((await waitEvent((e) => e.from === 'pay' && e.kind === 'key' && e.key === 'Enter', 'Enter')).trusted, true);

    // The page's own frame (same process) and the page itself.
    r = await mcp.call('click', { tab_id, element_index: find('Own frame button').i });
    assert.ok(!r.error, r.error);
    assert.equal((await waitEvent((e) => e.from === 'own', 'the own frame click')).trusted, true);
    r = await mcp.call('click', { tab_id, element_index: find('Shop button').i });
    assert.ok(!r.error, r.error);
    await waitEvent((e) => e.from === 'shop', 'the shop click');

    // Something over the frame: no real click goes through it.
    await page.eval(`document.getElementById('cover').style.display = 'block'`);
    const before = (await events()).filter((e) => e.from === 'pay' && e.kind === 'click' && e.trusted).length;
    r = await mcp.call('click', { tab_id, element_index: pay.i });
    assert.ok(!r.error, r.error);
    assert.match(r.value.note || '', /covered/);
    const clicks = (await waitEvent((e) => e.from === 'pay' && e.kind === 'click' && e.trusted === false, 'the fallback click'));
    assert.ok(clicks);
    assert.equal((await events()).filter((e) => e.from === 'pay' && e.kind === 'click' && e.trusted).length, before, 'no real click went through the cover');
    await page.eval(`document.getElementById('cover').style.display = 'none'`);

    // only_visible: the frame's elements are inside the window.
    const visible = (await mcp.call('get_interactive_elements', { tab_id, only_visible: true })).value;
    assert.ok(visible.some((e) => e.label === 'Pay now'), JSON.stringify(visible));

    // The frame reloads: its old index says so instead of clicking something else.
    await page.eval(`document.getElementById('pay').src = document.getElementById('pay').src + '?again'`);
    await sleep(1500);
    r = await mcp.call('click', { tab_id, element_index: pay.i });
    assert.match(r.error || '', /stale|gone|get_interactive_elements/);
    page.close();
  } finally { await done(); s.close(); }
});

test('read-only access: no click in a frame either', async () => {
  const s = await sites();
  const { mcp, done } = await start(s, { agent_access: 'read' }, '/shop');
  try {
    const tabs = (await mcp.call('list_tabs')).value;
    const tab_id = tabs.find((t) => t.url === s.url('/shop'))?.id;
    assert.ok(tab_id, JSON.stringify(tabs));
    let list;
    for (let i = 0; i < 30; i++) {
      list = (await mcp.call('get_interactive_elements', { tab_id })).value;
      if (Array.isArray(list) && list.some((e) => e.label === 'Pay now')) break;
      await sleep(200);
    }
    const pay = list.find((e) => e.label === 'Pay now');
    assert.ok(pay, `reading works at read-only: ${JSON.stringify(list)}`);
    assert.match((await mcp.call('click', { tab_id, element_index: pay.i })).error || '', /read-only/);
    assert.match((await mcp.call('type_text', { tab_id, element_index: pay.i, value: 'x' })).error || '', /read-only/);
  } finally { await done(); s.close(); }
});
