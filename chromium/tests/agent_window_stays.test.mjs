// A friend on Windows (01.01): he gives an agent a task and works in another app; each time the agent
// clicks a link that opens a tab, Meridian's window comes up over everything. The page's new tab "shows"
// the window as if the person had clicked. Here: what an agent's click opens leaves the person's tab on
// screen; on Windows also the window in front (MERIDIAN_FOREGROUND_CHECK=1: it takes the real screen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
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
    assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
    try { return JSON.parse(r.content[0].text); } catch { return r.content[0].text; }
  };
  return { request, call, close: () => proc.kill() };
}

const WORK = `<title>Work</title>
<a id=blank target=_blank href="/blank">a new tab</a>
<a id=plain target=_blank rel=opener href="/plain">a new tab with an opener</a>
<button id=open onclick="window.open('/opened')">window.open</button>
<button id=late onclick="setTimeout(() => window.open('/late'), 700)">window.open, later</button>
<button id=focus onclick="window.focus()">window.focus</button>
<a id=inside href="/inside">the same tab</a>`;

async function start() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    const name = req.url.slice(1);
    res.end(name === 'work' ? WORK : `<title>${name}</title><h1>${name}</h1>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${server.address().port}${p}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { agent_access: 'full', agent_allow_js: true } }));
  const b = await launch([url('/mine')], { profile });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
  const rows = () => b.eval(`[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => ({ title: r.tab?.title, active: !!r.tab?.isActive }))`);
  return { b, mcp, url, rows, done: async () => { mcp.close(); await b.close(); server.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

// [selector, the tab it opens]
const CLICKS = [['#blank', 'blank'], ['#plain', 'plain'], ['#open', 'opened'], ['#late', 'late'], ['#focus', null]];

test('what an agent\'s click opens stays behind: the person\'s tab is still on screen; the person\'s own click still shows its tab', async () => {
  const { b, mcp, url, rows, done } = await start();
  try {
    const { tab_id } = await mcp.call('open_tab', { url: url('/work') });
    for (const [selector, opens] of CLICKS) {
      await mcp.call('click', { tab_id, selector });
      if (opens) {
        await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab?.title === '${opens}')`, 10000, `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab?.title)`);
      }
      await sleep(400);
      const now = await rows();
      assert.equal(now.find((r) => r.active)?.title, 'mine', `${selector}: the person's tab stays on screen (${JSON.stringify(now)})`);
    }
    // The person goes to the agent's tab and clicks there: an ordinary new tab, in front.
    await b.click(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab?.title === 'Work').shadowRoot.querySelector('.row')`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab?.title === 'Work')?.tab.isActive`);
    const before = (await rows()).length;
    const work = await b.page(url('/work'));
    const at = await work.eval(`(() => { const r = document.querySelector('#blank').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await work.cdp.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].length === ${before + 1}`, 10000);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab?.isActive)?.tab.title === 'blank'`, 10000,
      `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => [r.tab?.title, r.tab?.isActive])`);
  } finally {
    await done();
  }
});

// The process whose window is in front, and the order of the two windows.
const front = () => execFileSync('powershell', ['-NoProfile', '-Command', `
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); }'
$p = 0; [void][W]::GetWindowThreadProcessId([W]::GetForegroundWindow(), [ref]$p); (Get-Process -Id $p).ProcessName`], { encoding: 'utf8' }).trim();

test('Windows: another app stays in front while an agent opens tabs and follows links', { skip: process.platform !== 'win32' || !process.env.MERIDIAN_FOREGROUND_CHECK }, async () => {
  const { mcp, url, done } = await start();
  // Our own window over Meridian's, started after it: a small form, closed at the end.
  const other = spawn('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'the other app'; $f.Add_Shown({ $f.Activate() }); [void]$f.ShowDialog()`]);
  try {
    for (let i = 0; i < 40 && front() !== 'powershell'; i++) await sleep(250);
    assert.equal(front(), 'powershell', 'the other app is in front to begin with');
    for (const activate of [false, true]) {
      // The agent's tab in the background, then the one on screen.
      const { tab_id } = await mcp.call('open_tab', { url: url('/work'), activate });
      assert.equal(front(), 'powershell', `open_tab (activate: ${activate})`);
      for (const [selector] of [...CLICKS, ['#inside']]) {
        if (activate) await mcp.call('activate_tab', { tab_id });
        await mcp.call('click', { tab_id, selector });
        await sleep(1200);
        assert.equal(front(), 'powershell', `${selector} (the agent's tab on screen: ${activate})`);
      }
    }
  } finally {
    other.kill();
    await done();
  }
});
