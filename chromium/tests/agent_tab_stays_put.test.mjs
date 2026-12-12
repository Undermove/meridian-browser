// The owner, repeatedly (29.11): tabs an agent opens show as tabs of their own, then all of a sudden
// go over the Workbench (agents took to pinning their tabs in a folder because of it). The rule: a tab
// that showed as an ordinary tab stays where it is unless the person moves it; agents drive it but
// never re-home it. A tab an agent opens is an ordinary tab (like ⌘T's), never a Peek, whatever is on
// screen; a tab a page opens may be a Peek only from its first moment, never later.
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

function bridge(profile, name = 'test-client') {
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
  const call = async (tool, args = {}) => {
    const r = (await request('tools/call', { name: tool, arguments: args })).result;
    const c = r.content[0];
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return { error: r.isError ? c.text : null, value: !r.isError ? parse(c.text) : null };
  };
  const ready = request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name, version: '1' }, capabilities: {} });
  return { request, call, ready, close: () => proc.kill() };
}

// 127.0.0.1 and localhost are different sites; /slow answers after 4 s.
function sites() {
  const server = http.createServer((req, res) => {
    const title = req.url.replace(/\W/g, '') || 'Home';
    const send = () => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<title>${title}</title><h1>${title}</h1><a id=out target=_blank href="#">out</a>`);
    };
    if (req.url.startsWith('/slow')) setTimeout(send, 4000); else send();
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    server,
    url: (p) => `http://127.0.0.1:${server.address().port}${p}`,
    other: (p) => `http://localhost:${server.address().port}${p}`,
  })));
}

const where = (b) => b.eval(`(() => { const s = app.$.tabstrip.state_;
  return { peek: ${CR}.hasAttribute('peek'), peeks: s.tabs.filter((t) => t.peek).length,
    today: [...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab?.title || r.textContent.trim()) }; })()`);
const showWorkbench = (b) => b.eval(`(() => { const all = []; const walk = (root) => { for (const el of root.querySelectorAll('meridian-item')) { all.push(el); walk(el.shadowRoot); } }; walk(${SB}); const w = all.find((el) => /Workbench/i.test(el.item.title)); w?.shadowRoot.querySelector('.row')?.click(); return !!w; })()`);

test('tabs an agent opens over the Workbench stay ordinary tabs: over time, next calls, a space switch; on disconnect its untouched tabs close, a new session opens its own', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch(['about:blank'], { profile });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)'); // the Workbench (⇧⌘E), a pinned tab, on screen
    await b.page('chrome://workbench');
    await sleep(500);
    const base = (await where(b)).today.length;
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.ready;

    const ids = [];
    for (const activate of [true, false]) {
      await showWorkbench(b);
      await sleep(300);
      const r = await mcp.call('open_tab', { url: s.other(`/agent${ids.length}`), activate });
      assert.equal(r.error, null);
      ids.push(r.value.tab_id);
      await sleep(500);
    }
    let check = async (when) => {
      const now = await where(b);
      assert.equal(now.peeks, 0, `${when}: an agent's tab went over another tab (${JSON.stringify(now)})`);
      for (const i of [0, 1]) assert.ok(now.today.some((t) => t.includes(`agent${i}`)), `${when}: agent${i} is in Today (${JSON.stringify(now)})`);
    };
    await check('right after open_tab');
    await sleep(4000);
    await check('4 s later');

    // The agent keeps working, the Workbench on screen in between.
    for (const [tool, args] of [
      ['read_page', { tab_id: ids[0] }], ['activate_tab', { tab_id: ids[1] }], ['run_javascript', { tab_id: ids[1], code: 'return 1' }],
      ['navigate', { tab_id: ids[0], url: s.other('/agent0b') }], ['list_tabs', {}],
    ]) {
      await showWorkbench(b);
      await mcp.call(tool, args);
      await sleep(400);
      await check(`after ${tool}`);
    }

    // The person switches to a third tab the agent opened: theirs from now on.
    const p = await mcp.call('open_tab', { url: s.other('/agentP') });
    assert.equal(p.error, null);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab?.title === 'agentP')`);
    await b.click(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab?.title === 'agentP').shadowRoot.querySelector('.row')`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab?.title === 'agentP')?.tab.isActive`);

    // The agent disconnects (the bridge ends): Meridian closes the tabs it opened, the person's
    // touched one stays. agent1 was only activated by the agent itself (activate_tab above), which
    // doesn't make it the person's.
    mcp.close();
    await b.waitFor(`![...${SB}.querySelectorAll('meridian-tab-row')].some((r) => /^agent[01]/.test(r.tab?.title || ''))`, 15000,
      `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab?.title)`);
    let now = await where(b);
    assert.ok(now.today.includes('agentP'), `the tab the person switched to stays (${JSON.stringify(now)})`);
    assert.equal(now.peeks, 0);

    // A new agent session opens its own tabs, ordinary tabs again.
    mcp = bridge(profile, 'test-client-2');
    await mcp.ready;
    for (const activate of [true, false]) {
      await showWorkbench(b);
      await sleep(300);
      const r = await mcp.call('open_tab', { url: s.other(`/agent${ids.length}`), activate });
      assert.equal(r.error, null);
      ids.push(r.value.tab_id);
      await sleep(500);
    }
    ids.splice(0, 2);  // ids[0], ids[1]: the new session's agent2, agent3
    check = async (when) => {
      const now = await where(b);
      assert.equal(now.peeks, 0, `${when}: an agent's tab went over another tab (${JSON.stringify(now)})`);
      for (const i of [2, 3]) assert.ok(now.today.some((t) => t.includes(`agent${i}`)), `${when}: agent${i} is in Today (${JSON.stringify(now)})`);
      assert.ok(now.today.includes('agentP'), `${when}: the person's tab is in Today (${JSON.stringify(now)})`);
    };
    await showWorkbench(b);
    await mcp.call('activate_tab', { tab_id: ids[0] });
    await mcp.call('read_page', {});
    await sleep(500);
    await check('after a new agent session');

    // A space switch and back.
    const spaces = (await mcp.call('list_spaces')).value;
    const list = Array.isArray(spaces) ? spaces : spaces?.spaces || [];
    const first = (list.find((x) => x.active) || list[0])?.id;
    const made = await mcp.call('create_space', { name: 'Elsewhere' });
    const other = made.value?.space_id || made.value?.id;
    if (first && other) {
      const t = await mcp.call('open_tab', { url: s.url('/there'), space_id: other });
      assert.equal(t.error, null);
      await sleep(500);
      await mcp.call('activate_tab', { tab_id: ids[1] });
      await mcp.call('open_tab', { url: s.other('/agent4'), space_id: first });
      await sleep(800);
      await check('after a space switch and back');
    } else {
      console.log('space switch skipped:', JSON.stringify({ spaces, made }));
    }
    const final = await where(b);
    assert.ok(final.today.length >= base + 2, `the agent's tabs are still in Today (${JSON.stringify(final)})`);
  } finally {
    mcp?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
    s.server.close();
  }
});

test('a tab a pinned site opens with a slow page is decided at once and never moves later', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/home')], { profile });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.ready;
    const home = (await mcp.call('list_tabs')).value;
    const homeTab = JSON.stringify(home).match(/"id":"?(\d+)"?[^}]*\/home/)?.[1];
    assert.ok(homeTab, `the home tab in list_tabs: ${JSON.stringify(home).slice(0, 300)}`);
    assert.equal((await mcp.call('organize_tab', { tab_id: homeTab, action: 'pin' })).error, null);
    await sleep(500);
    const page = await b.page(s.url('/home'));
    // The person clicks a target=_blank link to another site whose page takes 4 s.
    await page.cdp.send('Runtime.evaluate', {
      expression: `(() => { const a = document.getElementById('out'); a.href = ${JSON.stringify(s.other('/slow'))}; a.click(); })()`,
      userGesture: true,
    });
    await sleep(1000);
    const early = await where(b);
    await sleep(6000); // the slow page committed meanwhile
    const late = await where(b);
    console.log('early:', JSON.stringify(early), 'late:', JSON.stringify(late));
    assert.equal(late.peeks, early.peeks, `the new tab changed its place after it showed (${JSON.stringify({ early, late })})`);
    assert.equal(late.today.length, early.today.length, `Today changed by itself (${JSON.stringify({ early, late })})`);
    await page.close();
  } finally {
    mcp?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
    s.server.close();
  }
});
