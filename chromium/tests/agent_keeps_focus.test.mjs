// An agent works in one tab while the person types in another: the person's typing stays where it was.
// The agent's click used to count as the person's own, so the browser gave the focus to the agent's tab
// and the keys went nowhere until the person clicked again.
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

const PAGE = `<title>Form</title>
<button id=one onclick="window.clicks = (window.clicks || 0) + 1">One</button>
<input id=q aria-label="Search">`;

function site() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url.startsWith('/form') ? PAGE : '<title>Home</title><textarea id=mine autofocus></textarea>');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: (p) => `http://127.0.0.1:${server.address().port}${p}` })));
}

async function start(s) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { agent_access: 'full' } }));
  const b = await launch([s.url('/home')], { profile });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
  return { b, mcp, done: async () => { mcp.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

// What each agent action does to the focus of what the person is typing in.
const actions = (tab_id) => [
  ['click', { tab_id, selector: '#one' }],
  ['click', { tab_id, selector: '#q' }],
  ['type_text', { tab_id, selector: '#q', value: 'agent' }],
  ['press_key', { tab_id, key: 'a' }],
  ['hover', { tab_id, selector: '#one' }],
  ['scroll', { tab_id, direction: 'down' }],
  ['screenshot', { tab_id }],
];

test('typing in a page goes on while an agent works in another tab', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s);
  try {
    const mine = await b.page(s.url('/home'));
    await b.waitFor(`!!app.shadowRoot.activeElement || !!document.activeElement`);
    await mine.eval(`document.getElementById('mine').focus()`);
    await b.activateTab?.(0);
    const lost = [];
    let typed = '';
    const check = async (what) => {
      typed += 'x';
      await b.type('x');
      await sleep(150);
      const now = await mine.eval(`document.getElementById('mine').value`);
      const focus = await mine.eval('document.hasFocus()');
      if (now !== typed || !focus) { lost.push(`${what}: value=${now} hasFocus=${focus}`); typed = now; }
    };
    await check('before');
    const opened = await mcp.call('open_tab', { url: s.url('/form') });
    await check('open_tab');
    const { tab_id } = opened.value;
    for (const [name, args] of actions(tab_id)) {
      const r = await mcp.call(name, args);
      assert.ok(!r.error, `${name}: ${r.error}`);
      await check(name);
    }
    const page = await b.page(s.url('/form'));
    await page.eval(`(window.focus(), document.getElementById('one').focus(), document.getElementById('q').focus(), 1)`);
    await check('the page focuses itself');
    assert.equal(await page.eval('window.clicks'), 1);
    assert.equal(await page.eval(`document.getElementById('q').value`), 'agenta');
    await mcp.call('navigate', { tab_id, url: s.url('/form?2') });
    await check('navigate');
    await mcp.call('close_tab', { tab_id });
    await check('close_tab');
    assert.deepEqual(lost, []);
  } finally { await done(); s.server.close(); }
});

test('typing in Ask goes on while an agent works in the page beside it', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s);
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form'), activate: true })).value;
    const page = await b.page(s.url('/form'));
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2`);
    await b.eval(`app.$.ask.toggle()`);
    const input = `app.$.ask.shadowRoot.querySelector('#input')`;
    await b.waitFor(`!!${input}`);
    await b.eval(`${input}.focus()`);
    await b.type('a');
    await b.waitFor(`${input}.value === 'a'`);
    for (const [name, args] of actions(tab_id)) {
      const r = await mcp.call(name, args);
      assert.ok(!r.error, `${name}: ${r.error}`);
      const before = await b.eval(`${input}.value`);
      await b.type('b');
      await sleep(150);
      assert.equal(await b.eval(`${input}.value`), before + 'b', `${name}: the letter went to Ask`);
    }
    assert.equal(await page.eval('window.clicks'), 1);
    assert.equal(await page.eval(`document.getElementById('q').value`), 'agenta');
  } finally { await done(); s.server.close(); }
});
