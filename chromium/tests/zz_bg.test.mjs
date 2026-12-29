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
    res.end(req.url.startsWith('/cal') ? CAL : req.url.startsWith('/chat') ? PAGE : `<title>Mine</title><h1>${req.url}</h1>`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    server, url: (p) => `http://127.0.0.1:${server.address().port}${p}`,
  })));
}

const CAL = `<!doctype html><title>Cal</title><button id=trigger style="margin:40px">29 Dec</button><p id=picked></p>
<div id=pop style="display:none;position:fixed;left:40px;top:90px;width:280px;transform:scale(0);opacity:0;transition:transform .2s,opacity .2s;background:#fff;border:1px solid">
<button class=day id=d30 style="width:40px;height:40px">30</button><button class=day style="width:40px;height:40px">31</button></div>
<script>
trigger.onclick = () => { pop.style.display='block'; requestAnimationFrame(() => requestAnimationFrame(() => { pop.style.transform='scale(1)'; pop.style.opacity=1; })); };
document.querySelectorAll('.day').forEach((d) => d.onclick = (e) => { picked.textContent = d.textContent + (e.isTrusted ? ' real' : ' synthetic'); pop.style.display='none'; });
</script>`;
const RAF = `new Promise((r) => { let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); };
  requestAnimationFrame(f); setTimeout(() => r(n), 3000); })`;

test('bg', async () => {
  const s = await sites();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/mine')], { profile, realFrames: true });
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    mcp = bridge(profile);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    for (const mode of ['bg', 'active-then-bg', 'active']) {
      const o = await mcp.call('open_tab', { url: s.url('/cal-' + mode), activate: mode !== 'bg' });
      const tab_id = o.value.tab_id;
      const page = await b.page(s.url('/cal-' + mode));
      await sleep(1000);
      if (mode === 'active-then-bg') { await mcp.call('open_tab', { url: s.url('/other'), activate: true }); await sleep(1000); }
      const st = async (l) => console.log(mode, l, 'raf', await page.eval(RAF), await page.eval(`document.visibilityState+' '+innerWidth+'x'+innerHeight+' '+JSON.stringify(pop.getBoundingClientRect())+' picked='+picked.textContent`));
      await st('start');
      console.log(mode, 'open', JSON.stringify(await mcp.call('click', { tab_id, selector: '#trigger' })).slice(0, 500));
      await sleep(600); await st('opened');
      console.log(mode, 'day', JSON.stringify(await mcp.call('click', { tab_id, selector: '#d30' })).slice(0, 500));
      await st('picked'); await page.close();
    }
  } finally { mcp?.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); s.server.close(); }
});
