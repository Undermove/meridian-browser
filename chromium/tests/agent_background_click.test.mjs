// Agents over MCP: the first click in a tab the agent has just opened in the background reaches the
// page. On Windows the reply said «clicked: One» while the page got nothing, and only the second
// click worked (run_steps then went on as if it had).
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

const PAGE = `<title>Buttons</title>
<button id=one onclick="window.clicks = (window.clicks || 0) + 1">One</button>
<input id=q aria-label="Search">`;

function site() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url.startsWith('/form') ? PAGE : '<title>Home</title><p>Home</p>');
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

test('the first click in a tab just opened in the background reaches the page', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s);
  try {
    for (let round = 1; round <= 3; round++) {
      const { tab_id } = (await mcp.call('open_tab', { url: s.url(`/form?${round}`) })).value;
      // At once, as run_steps does: no wait, no look at the page first.
      const r = await mcp.call('click', { tab_id, selector: '#one' });
      assert.ok(!r.error, r.error);
      assert.equal(r.value.clicked, 'One');
      const page = await b.page(s.url(`/form?${round}`));
      assert.equal(await page.eval('window.clicks || 0'), 1, `round ${round}: the page got the first click`);
      // And in run_steps, from a fresh background tab.
      const { tab_id: t2 } = (await mcp.call('open_tab', { url: s.url(`/form?steps${round}`) })).value;
      const steps = await mcp.call('run_steps', { tab_id: t2, steps: [
        { tool: 'click', args: { selector: '#one' } },
        { tool: 'type_text', args: { selector: '#q', value: 'hi' } },
      ] });
      assert.ok(!steps.error, steps.error);
      const p2 = await b.page(s.url(`/form?steps${round}`));
      assert.equal(await p2.eval('window.clicks || 0'), 1, `round ${round}: run_steps' first click reached the page`);
      assert.equal(await p2.eval(`document.getElementById('q').value`), 'hi');
    }
  } finally { await done(); s.server.close(); }
});
