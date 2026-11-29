// The owner, 29.11 (Telegram Web through the MCP agent tools): with the Meridian window covered by
// another app or minimized, the agent's tab ran requestAnimationFrame at 3-4 a second although it said
// "visible", clicks reported "the element was covered", modals didn't close, screenshots failed.
// The tab on screen is drawn inside the window's own page (webui_browser); a covered window hid that
// page, which stopped drawing the tab. While an agent works in a tab its window's page keeps drawing.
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
import { launch, APP, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AWAKE = 12; // --meridian-test-agent-awake-seconds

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

// A page like a web app's: a modal over it whose Close button only takes it away on the next frames
// (as animated modals do), and a list of chats that switch on click.
const PAGE = `<!doctype html><title>Agent</title>
<style>#modal{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center}
#modal div{background:#fff;padding:40px}</style>
<h1 id=chat>chat 1</h1><button id=c2 onclick="document.getElementById('chat').textContent='chat 2'">chat 2</button>
<div id=modal><div>A modal <button id=close>Close</button></div></div>
<script>document.getElementById('close').onclick = () => requestAnimationFrame(() =>
  requestAnimationFrame(() => document.getElementById('modal').remove()));</script>`;

function sites() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url.startsWith('/agent') ? PAGE : `<title>Mine</title><h1>${req.url}</h1>`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    server, url: (p) => `http://127.0.0.1:${server.address().port}${p}`,
  })));
}

// requestAnimationFrame callbacks the page gets in one second.
const RAF = `new Promise((r) => { let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); };
  requestAnimationFrame(f); setTimeout(() => r(n), 3000); })`;

test('an agent\'s tab keeps ~60 frames a second, clicks and screenshots in a covered or minimized window; the person\'s tabs stay hidden', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/mine')], {
    profile, args: ['--meridian-test-window-visibility', `--meridian-test-agent-awake-seconds=${AWAKE}`],
  });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });

    // The agent's tab, on screen in its window.
    const opened = await mcp.call('open_tab', { url: s.url('/agent'), activate: true });
    assert.equal(opened.error, null);
    const id = opened.value.tab_id;
    const page = await b.page(s.url('/agent'));
    const mine = await b.page(s.url('/mine'));
    const onScreen = await page.eval(RAF);
    console.log('rAF/s on screen:', onScreen);

    for (const state of ['occluded', 'hidden']) {
      const set = await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('${state}')`);
      assert.equal(set.visibility, state, `the test hook made the window ${state} (is the switch on?)`);
      await mcp.call('read_page', { tab_id: id }); // the agent at work
      await sleep(300);

      const rate = await page.eval(RAF);
      console.log(`rAF/s, window ${state}:`, rate);
      assert.ok(rate >= 30, `window ${state}: the agent's tab draws (${rate} frames in 1 s, was 3-4)`);
      assert.equal(await page.eval('document.visibilityState'), 'visible');
      // The person's own tab in that window: no frames for it (battery).
      assert.equal(await mine.eval('document.visibilityState'), 'hidden', `window ${state}: the person's tab stays hidden`);

      // A click closes a modal that needs frames to go; another switches the chat.
      if (state === 'occluded') {
        const click = await mcp.call('click', { tab_id: id, selector: '#close' });
        assert.equal(click.error, null, click.error);
        assert.ok(!click.value.note, `the click reached the page by mouse: ${click.value.note}`);
        await page.waitFor('!document.getElementById("modal")', 3000);
      }
      const sw = await mcp.call('click', { tab_id: id, selector: '#c2' });
      assert.equal(sw.error, null, sw.error);
      assert.ok(!sw.value.note, `window ${state}: not "covered": ${sw.value.note}`);
      await page.waitFor('document.getElementById("chat").textContent === "chat 2"', 3000);
      await page.eval('document.getElementById("chat").textContent = "chat 1"');

      const shot = await mcp.call('screenshot', { tab_id: id });
      assert.equal(shot.error, null, `window ${state}: screenshot: ${shot.error}`);
      assert.ok((shot.value?.data || '').length > 1000, `window ${state}: a real image`);
    }

    // The agent leaves the tab alone: after its awake time the window draws nothing while covered.
    await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('occluded')`);
    await sleep((AWAKE + 3) * 1000);
    assert.equal(await page.eval('document.visibilityState'), 'hidden', 'no agent: the covered window\'s tab is hidden again');
    const idle = await page.eval(RAF);
    console.log('rAF/s, covered, agent gone:', idle);
    assert.ok(idle <= 5, `no agent: no frames for a covered window (${idle})`);

    await b.eval(`app.$.tabstrip.handler_.testSetWindowVisibility('visible')`);
    assert.equal(await page.eval('document.visibilityState'), 'visible');
    await page.close();
    await mine.close();
  } finally {
    mcp?.close();
    await b.close();
    fs.rmSync(profile, { recursive: true, force: true });
    s.server.close();
  }
});
