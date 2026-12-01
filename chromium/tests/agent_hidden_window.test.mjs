// The owner, 01.12 (publishing 1.5.5 to Discord through the MCP): with the Meridian window covered
// while he worked in another app, the Discord tab ran no frames at all; press_key Enter did nothing
// (the editor sends on the next frames), the screenshot said "couldn't capture the tab", and the
// tools said "pressed" anyway. The other agent tests run with frames on a timer and windows that are
// never backgrounded; this one runs with frames as people get them (realFrames) and acts on the tab
// the first time after the agent left it alone (its awake time ran out), as the owner did.
//
// Never covers or minimizes a real window: the window is made to look covered / minimized to the
// browser through the test hook (--meridian-test-window-visibility), as its occlusion checker does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { launch, APP, SB, NEEDS_FRAMES } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AWAKE = 6; // --meridian-test-agent-awake-seconds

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
    return { error: r.isError ? c.text : null, value: !r.isError ? (c.type === 'image' ? c : parse(c.text)) : null };
  };
  return { request, call, close: () => proc.kill() };
}

// An editor like Discord's: Enter sends on the next frames, a click focuses on the next frame.
const PAGE = `<!doctype html><title>Chat</title>
<div id=ed contenteditable style="border:1px solid;min-height:40px"></div><ol id=sent></ol>
<script>
const ed = document.getElementById('ed');
ed.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const text = ed.textContent;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const li = document.createElement('li'); li.textContent = text || '(empty)'; document.getElementById('sent').append(li); ed.textContent = '';
  }));
});
</script>`;

function sites() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url.startsWith('/chat') ? PAGE : `<title>Mine</title><h1>${req.url}</h1>`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    server, url: (p) => `http://127.0.0.1:${server.address().port}${p}`,
  })));
}

const RAF = `new Promise((r) => { let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); };
  requestAnimationFrame(f); setTimeout(() => r(n), 3000); })`;

test('with real frames, the first action on an agent tab in a covered or minimized window lands; screenshots work', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/mine')], {
    profile, realFrames: true, args: ['--meridian-test-window-visibility', `--meridian-test-agent-awake-seconds=${AWAKE}`],
  });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const opened = await mcp.call('open_tab', { url: s.url('/chat'), activate: true });
    assert.equal(opened.error, null);
    const tab_id = opened.value.tab_id;
    const page = await b.page(s.url('/chat'));
    console.log('rAF/s on screen:', await page.eval(RAF));
    let n = 0;
    for (const state of ['occluded', 'hidden']) {
      const set = await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('${state}')`);
      assert.equal(set.visibility, state, 'the test hook (is the switch on?)');
      // The agent left the tab alone for longer than its awake time.
      await sleep((AWAKE + 3) * 1000);
      console.log(`rAF/s, ${state}, agent away:`, await page.eval(RAF));
      // Then: type, Enter, at once, as an agent does.
      const typed = await mcp.call('type_text', { tab_id, selector: '#ed', value: `hello ${state}` });
      assert.equal(typed.error, null, typed.error);
      const pressed = await mcp.call('press_key', { tab_id, key: 'Enter' });
      assert.equal(pressed.error, null, pressed.error);
      n++;
      await page.waitFor(`document.querySelectorAll('#sent li').length === ${n}`, 4000).catch(() => {});
      const sent = await page.eval(`[...document.querySelectorAll('#sent li')].map((l) => l.textContent)`);
      console.log(`${state}: sent`, sent, 'press_key said', JSON.stringify(pressed.value));
      assert.equal(sent.at(-1), `hello ${state}`, `${state}: Enter sent the message`);
      const rate = await page.eval(RAF);
      console.log(`rAF/s, ${state}, agent at work:`, rate);
      assert.ok(rate >= 30, `${state}: the agent's tab draws (${rate})`);
      const shot = await mcp.call('screenshot', { tab_id });
      assert.equal(shot.error, null, `${state}: screenshot: ${shot.error}`);
      await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('visible')`);
    }
    await page.close();
  } finally {
    mcp?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
    s.server.close();
  }
});

// A page that can't draw (here: keeping it awake is switched off, the window looks covered): the agent
// is told so, instead of "pressed" as if all were fine; the screenshot says why it failed.
test('a page that draws nothing: input says so in a warning, the screenshot gives the reason', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/mine')], {
    profile, realFrames: true, args: ['--meridian-test-window-visibility', '--meridian-test-agent-no-keep-awake'],
  });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const opened = await mcp.call('open_tab', { url: s.url('/chat'), activate: true });
    const tab_id = opened.value.tab_id;
    const page = await b.page(s.url('/chat'));
    await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('occluded')`);
    await page.waitFor(`document.visibilityState === 'hidden'`, 10000);
    const pressed = await mcp.call('press_key', { tab_id, key: 'Enter' });
    assert.equal(pressed.error, null, pressed.error);
    assert.match(pressed.value.warning || '', /isn't rendering \(its window is hidden or minimized, or the screen is locked or asleep\)/);
    // A hidden tab can still be drawn off screen for a screenshot while the display is on; when it
    // can't (screen locked), the error says why.
    const shot = await mcp.call('screenshot', { tab_id });
    if (shot.error) assert.match(shot.error, /^couldn't capture the tab: the page isn't rendering/);
    else assert.ok((shot.value?.data || '').length > 1000, 'a real image');
    // Drawing again: no warning.
    await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('visible')`);
    await page.waitFor(`document.visibilityState === 'visible'`, 10000);
    if (!NEEDS_FRAMES) {
      const again = await mcp.call('press_key', { tab_id, key: 'Enter' });
      assert.equal(again.value.warning, undefined, again.value.warning);
    }
    await page.close();
  } finally {
    mcp?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
    s.server.close();
  }
});
