// The owner, 29.12 (YouTube Studio through the MCP): in a tab the agent works in that was on the screen
// and went to the background, the calendar opened but its days took no click, menus stood still and
// the tools warned that the page isn't rendering. Viz waited for the window to draw the tab and held
// it to 1-2 frames a second. While an agent works in a tab it now draws at full speed there too, with
// the frames of other sites in it; left alone, it is held back again. The person's own tabs always are.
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

const CAL = `<!doctype html><title>Cal</title><button id=trigger style="margin:40px">29 Dec</button><p id=picked></p>
<div id=pop style="display:none;position:fixed;left:40px;top:90px;width:280px;transform:scale(0);opacity:0;transition:transform .2s,opacity .2s;background:#fff;border:1px solid">
<button class=day id=d30 style="width:40px;height:40px">30</button><button class=day style="width:40px;height:40px">31</button></div>
<script>
trigger.onclick = () => { pop.style.display='block'; requestAnimationFrame(() => requestAnimationFrame(() => { pop.style.transform='scale(1)'; pop.style.opacity=1; })); };
document.querySelectorAll('.day').forEach((d) => d.onclick = (e) => { picked.textContent = d.textContent + (e.isTrusted ? ' real' : ' synthetic'); pop.style.display='none'; });
</script>`;
// Tells the page around it how many frames it drew in the last second.
const FRAME = `<title>Frame</title><p id=p>From another site</p><script>
let n = 0; const f = () => { p.textContent = ++n; requestAnimationFrame(f); }; requestAnimationFrame(f);
setInterval(() => { parent.postMessage(n, '*'); n = 0; }, 1000);
</script>`;

function sites() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    const other = `http://localhost:${server.address().port}/frame`;
    res.end(req.url.startsWith('/cal') ? `${CAL}<iframe src="${other}"></iframe><script>onmessage = (e) => { window.frameRate = e.data; };</script>` : req.url === '/frame' ? FRAME : `<title>Mine</title><h1>${req.url}</h1>`);
  });
  return new Promise((r) => server.listen(0, () => r({ server, url: (p) => `http://127.0.0.1:${server.address().port}${p}` })));
}

const RAF = `new Promise((r) => { let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); };
  requestAnimationFrame(f); setTimeout(() => r(n), 3000); })`;

for (const first of ['on the screen', 'in the background']) {
  test(`an agent's tab opened ${first}: in the background it draws, a calendar opens and its day is picked`, async () => {
    const s = await sites();
    const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
    const b = await launch([s.url('/mine')], { profile, realFrames: true, args: [`--meridian-test-agent-awake-seconds=${AWAKE}`] });
    let mcp;
    try {
      await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
      for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
      mcp = bridge(profile);
      await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
      const { value: { tab_id } } = await mcp.call('open_tab', { url: s.url('/cal'), activate: first === 'on the screen' });
      const page = await b.page(s.url('/cal'));
      if (first === 'on the screen') await mcp.call('open_tab', { url: s.url('/other'), activate: true });
      // The agent left the tab alone for longer than its awake time.
      await sleep((AWAKE + 2) * 1000);
      for (const [selector, done] of [['#trigger', `pop.getBoundingClientRect().width > 270`], ['#d30', `picked.textContent === '30 real'`]]) {
        const r = await mcp.call('click', { tab_id, selector });
        assert.equal(r.error, null, r.error);
        assert.equal(r.value.warning, undefined, 'no «isn\'t rendering»');
        await page.waitFor(done, 3000);
      }
      await sleep(1500);
      const rates = { page: await page.eval(RAF), frame: await page.eval('window.frameRate') };
      console.log(first, 'frames a second:', rates);
      assert.ok(rates.page >= 20, `the page draws (${rates.page})`);
      assert.ok(rates.frame >= 20, `the frame of another site draws (${rates.frame})`);
      assert.equal((await mcp.call('screenshot', { tab_id })).error, null);
      // Left alone: no longer drawn at full speed.
      await sleep((AWAKE + 3) * 1000);
      const left = await page.eval(RAF);
      console.log(first, 'left alone:', left);
      assert.ok(left <= 10, `left alone it rests (${left})`);
      await page.close();
    } finally {
      mcp?.close();
      await b.close();
      fs.rmSync(profile, { recursive: true, force: true });
      s.server.close();
    }
  });
}
