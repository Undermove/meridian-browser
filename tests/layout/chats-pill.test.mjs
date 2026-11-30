// The Workbench sessions list's context pill (10% / 8% …), in a real Chromium (headless shell) with the
// real markup and every stylesheet in the page's own order (workbench.css, chats.css, studio.css): at the
// narrowest list (160 px), the default (290) and wide (480), each pill is one box inside its row, right
// under the time, its bar inside the pill, and the row's text gives way (ellipsis) instead of the pill.
// (tests/unit/chats-layout.test.js checks more of the panel but needs Playwright; this needs none.)
// Needs a Chromium headless shell: MERIDIAN_LAYOUT_CHROME, else Playwright's cached one; skips without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEV = path.join(here, '../../src/renderer/dev');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.MERIDIAN_LAYOUT_CHROME) return process.env.MERIDIAN_LAYOUT_CHROME;
  const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  try {
    for (const d of fs.readdirSync(cache).filter((x) => x.startsWith('chromium_headless_shell-')).sort().reverse()) {
      for (const sub of fs.readdirSync(path.join(cache, d))) {
        const bin = path.join(cache, d, sub, 'chrome-headless-shell');
        if (fs.existsSync(bin)) return bin;
      }
    }
  } catch {}
  return '';
}

// The page: workbench.html's body, its stylesheets, chats.js and session-status.js; the rest stood in
// for (the gauge is context-insights.js's termUsageBadge, built the same way).
function pageFile(dir) {
  const html = fs.readFileSync(path.join(DEV, 'workbench.html'), 'utf8');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<!-- xterm'));
  const url = (f) => pathToFileURL(path.join(DEV, f)).href;
  const file = path.join(dir, 'chats.html');
  fs.writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${url('workbench.css')}"><link rel="stylesheet" href="${url('chats.css')}"><link rel="stylesheet" href="${url('studio.css')}">
</head><body>${body}
<script src="${pathToFileURL(path.join(DEV, '../icons.js')).href}"></script>
<script>
const wb = { platform: 'darwin', onHostCommand(fn) { window.__host = fn; }, toHost() {}, termLastAnswer: async () => '', ptyWrite() {}, menu: async () => null };
const $ = (s, root = document) => root.querySelector(s);
const MEM = new Map(); const load = (k) => (MEM.has(k) ? MEM.get(k) : null); const store = (k, v) => MEM.set(k, v);
const AGENT_UI = { claude: { label: 'Claude Code', mark: 'Cl', color: '#d97757' }, codex: { label: 'Codex', mark: 'Cx', color: '#3c3c46' }, shell: { label: 'Shell', mark: '$', color: '#7a808c' } };
function agentMark(kind) { const m = document.createElement('span'); m.className = 'mark'; m.style.setProperty('--mark', AGENT_UI[kind].color); m.textContent = AGENT_UI[kind].mark; return m; }
const termIsClaude = (t) => t.kind === 'claude';
const termName = (t) => t.custom || t.name;
function saveTermName(t, name) { t.custom = name; }
function termRcBadge() { const el = document.createElement('span'); el.className = 'tab-rc on'; el.textContent = 'RC'; return el; }
function termUsageBadge(t) {
  if (t.pct == null) return null;
  const box = document.createElement('span'); box.className = 'tab-usage';
  const b = document.createElement('span'); b.className = 'ctx-badge ' + (t.pct < 50 ? 'ok' : t.pct < 80 ? 'warn' : 'bad');
  b.style.setProperty('--p', t.pct + '%'); b.textContent = t.pct + '%'; box.appendChild(b); return box;
}
const S = { project: { root: '/p' }, terms: [], activeTerm: null };
function renderTermTabs() { if (typeof chatsAfterTabs === 'function') chatsAfterTabs(); }
function activateTerm(t) { S.activeTerm = t; renderTermTabs(); }
function launch() {}
</script>
<script src="${url('session-status.js')}"></script><script src="${url('chats.js')}"></script></body></html>`);
  return file;
}

async function open(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chats-pill-'));
  const proc = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
  let port = '';
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try { port = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {}
  }
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0;
  const waiting = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
    return r.result?.result?.value;
  };
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.navigate', { url: pathToFileURL(file).href });
  for (let i = 0; i < 50 && (await evaluate('typeof chatsStart === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
  const close = async () => {
    try { ws.close(); } catch {}
    const gone = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await Promise.race([gone, sleep(3000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  };
  return { evaluate, close };
}

const chrome = findChrome();
test('the context pill stays one box inside its row, under the time, at 160, 290 and 480 px', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chats-pill-page-'));
  const page = await open(pageFile(tmp));
  try {
    let first = true;
    for (const width of [160, 290, 480]) {
      const m = await page.evaluate(`(() => {
        document.querySelector('#main').hidden = false; document.querySelector('#welcome').hidden = true;
        store('treeW', '${width}'); document.documentElement.style.setProperty('--tree-w', '${width}px');
        S.terms = [{ id: '1', kind: 'claude', name: 'Claude Code', pct: 10 }, { id: '2', kind: 'claude', name: 'Claude Code', pct: 8 },
          { id: '3', kind: 'claude', name: 'Работа: Выполнение задач по очереди и ещё длиннее', pct: 100, rc: 'on' }, { id: '4', kind: 'codex', name: 'Codex: ревью', pct: 55 }];
        S.activeTerm = S.terms[0];
        ${first ? 'chatsStart();' : 'chatsAfterTabs();'}
        SessionStatus.report({ on: true, onScreen: '1', order: ['1', '2', '3', '4'] });
        window.__host({ type: 'mission', sessions: { 1: { status: 'idle', since: Date.now() - 420000 }, 2: { status: 'thinking', since: Date.now() - 60000 }, 3: { status: 'idle', since: Date.now() - 900000 }, 4: { status: 'idle', since: Date.now() - 60000 } } });
        return [...document.querySelectorAll('.chat-row')].map((row) => {
          const r = row.getBoundingClientRect(), pill = row.querySelector('.tab-usage'), b = row.querySelector('.ctx-badge');
          const p = pill.getBoundingClientRect(), bb = b.getBoundingClientRect(), when = row.querySelector('.chat-when').getBoundingClientRect();
          const bar = getComputedStyle(b, '::before');
          return { row: [r.left, r.right], pill: [p.left, p.right, p.top], badge: [bb.left, bb.right, bb.width], when: [when.right, when.bottom],
            bar: { left: parseFloat(bar.left), w: parseFloat(bar.width), pos: bar.position }, text: b.textContent, name: row.querySelector('.chat-name'),
            nameClips: (() => { const n = row.querySelector('.chat-name'); return getComputedStyle(n).textOverflow === 'ellipsis' && n.getBoundingClientRect().right <= p.right + 0.5; })() };
        }).map((x) => ({ ...x, name: undefined }));
      })()`);
      first = false;
      assert.equal(m.length, 4, `${width}: four rows`);
      for (const x of m) {
        const what = `${width}px ${x.text}: ${JSON.stringify(x)}`;
        assert.ok(x.pill[0] >= x.row[0] - 0.5 && x.pill[1] <= x.row[1] + 0.5, `the pill inside its row: ${what}`);
        assert.ok(Math.abs(x.badge[0] - x.pill[0]) < 0.5 && Math.abs(x.badge[1] - x.pill[1]) < 0.5, `one box: ${what}`);
        assert.ok(x.bar.pos === 'absolute' && x.bar.left >= 2 && x.bar.left + x.bar.w <= x.badge[2] - 2, `its bar inside it: ${what}`);
        assert.ok(Math.abs(x.pill[1] - x.when[0]) <= 1 && x.pill[2] >= x.when[1] - 1, `right under the time: ${what}`);
        assert.ok(x.nameClips, `the name gives way: ${what}`);
      }
      const scroll = await page.evaluate(`document.querySelector('#tree-pane').scrollLeft + document.querySelector('#chats-view').scrollLeft`);
      assert.equal(scroll, 0, `${width}: nothing scrolls sideways`);
    }
  } finally { await page.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
