// The owner, 29.11: an agent working from the Workbench opens a tab; he moves it out as a tab of its
// own, and it goes back into the Workbench (agents took to pinning their tabs in a folder because of
// it). Once the person moved a tab out it is theirs: the agent may still drive it (navigate, read,
// click, run JavaScript, activate), but it never moves it back over or beside the Workbench.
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
const CR = `app.$.contentRegion`;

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

// 127.0.0.1 and localhost are different sites to the browser.
function sites() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    const title = req.url.replace(/\W/g, '') || 'Home';
    res.end(`<title>${title}</title><h1>${title}</h1><button id=b onclick="document.title='clicked'">b</button>`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    server, other: (p) => `http://localhost:${server.address().port}${p}`,
  })));
}

// Every tab: Peek or not, pinned item, in a split; and the tab rows in Today.
const where = (b) => b.eval(`(() => { const s = app.$.tabstrip.state_;
  return { peek: ${CR}.hasAttribute('peek'), peeks: s.tabs.filter((t) => t.peek).length,
    today: [...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab?.title || r.textContent.trim()) }; })()`);

test('a tab an agent opened over the Workbench, moved out by the person, stays out while the agent keeps driving it', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch(['about:blank'], { profile });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    // The Workbench, as ⇧⌘E opens it (a pinned tab), on screen.
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    await b.page('chrome://workbench');
    await sleep(500);
    const base = (await where(b)).today.length;
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });

    // The agent opens its tab while the (pinned) Workbench is on screen.
    const opened = await mcp.call('open_tab', { url: s.other('/agentpage'), activate: true });
    assert.equal(opened.error, null);
    const id = opened.value.tab_id;
    await sleep(800);
    const first = await where(b);
    console.log('after open_tab:', JSON.stringify(first));

    // The person moves it out: Open as Tab when it is a Peek over the Workbench.
    if (first.peek) {
      await b.click(`${CR}.shadowRoot.querySelector('#peekBar button[data-action="expand"]')`);
      await b.waitFor(`!${CR}.hasAttribute('peek')`);
    }
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === ${base + 1}`);
    const out = await where(b);
    assert.equal(out.peeks, 0, 'moved out: not a Peek');

    // The agent keeps working in it: every kind of action, a few rounds, with the Workbench shown
    // again in between (as when the person goes back to the agent's terminal).
    for (let round = 0; round < 3; round++) {
      const shown = await b.eval(`(() => { const all = []; const walk = (root) => { for (const el of root.querySelectorAll('meridian-item')) { all.push(el); walk(el.shadowRoot); } }; walk(${SB}); const w = all.find((el) => /Workbench/i.test(el.item.title)); w?.shadowRoot.querySelector('.row')?.click(); return all.map((el) => el.item.title); })()`);
      if (round === 0) console.log('pinned items:', JSON.stringify(shown));
      await sleep(300);
      for (const [tool, args] of [
        ['navigate', { tab_id: id, url: s.other(`/next${round}`) }],
        ['read_page', { tab_id: id }],
        ['run_javascript', { tab_id: id, code: 'return document.title' }],
        ['click', { tab_id: id, selector: '#b' }],
        ['activate_tab', { tab_id: id }],
        ['screenshot', { tab_id: id }],
        ['get_interactive_elements', { tab_id: id }],
        ['highlight', { tab_id: id, selector: '#b', note: 'Press this' }],
        ['hover', { tab_id: id, selector: '#b' }],
        ['scroll', { tab_id: id, direction: 'down' }],
        ['type_text', { tab_id: id, selector: '#b', text: 'x' }],
        ['press_key', { tab_id: id, key: 'Tab' }],
        ['clear_highlights', { tab_id: id }],
        ['list_tabs', {}],
        ['organize_tab', { tab_id: id, action: 'unpin' }],
      ]) {
        const r = await mcp.call(tool, args);
        if (r.error) console.log(`${tool}: ${r.error}`.slice(0, 160));
        await sleep(200);
        const now = await where(b);
        assert.equal(now.peeks, 0, `round ${round}, after ${tool}: the person's tab went back over the Workbench (${JSON.stringify(now)})`);
        assert.equal(now.today.length, base + 1, `round ${round}, after ${tool}: still the one Today tab (${JSON.stringify(now)})`);
      }
      // A new tab of the agent's may go where agents' tabs go; the person's stays out.
      const more = await mcp.call('open_tab', { url: s.other(`/another${round}`) });
      assert.equal(more.error, null);
      await sleep(500);
      const after = await where(b);
      assert.ok(after.today.length >= base + 1, `round ${round}: the person's tab is still in Today (${JSON.stringify(after)})`);
      await mcp.call('close_tab', { tab_id: more.value.tab_id });
    }
  } finally {
    mcp?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
    s.server.close();
  }
});
