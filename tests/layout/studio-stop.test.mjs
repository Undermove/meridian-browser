// Studio's ■ stop while Claude works, in a real Chromium (headless shell): Claude Code fires no
// Stop hook on an interrupt (Esc), so the hooks keep saying «working». Pressing ■ makes the task
// idle at once (the send button back, no «Думаю после: …» line, no «Claude пока не ответил»), sends
// a second Esc only while its screen still runs the turn, and a later hook event brings «working»
// back. Also: a permission prompt that came only on its screen (an MCP tool) gets a card with
// buttons, and a message typed then isn't queued; the mode menu shows and sets Claude Code's real
// mode; the mode menu draws above the site's floating dock.
// No Claude: the hooks (SessionStatus), the pty and the terminal's screen are stubbed.
// Needs a Chromium headless shell: MERIDIAN_LAYOUT_CHROME, else Playwright's cached one; skips without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A value written into code the page runs: JSON with <, >, / and the JS line separators escaped, so
// nothing in it can close a script or break out of its string (CodeQL js/bad-code-sanitization).
const js = (v) => JSON.stringify(v).replace(/[<>/\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

const here = path.dirname(fileURLToPath(import.meta.url));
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

async function open() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-layout-'));
  const proc = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--allow-file-access-from-files', '--lang=ru', 'about:blank'], { stdio: 'ignore' });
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
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
    return r.result?.result?.value;
  };
  const close = async () => {
    try { ws.close(); } catch {}
    const gone = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await Promise.race([gone, sleep(3000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  };
  return { send, evaluate, close };
}

// A task whose last step (Write notes.md) is done and Claude still thinks, as the hooks say; the
// pty and the terminal's screen recorded / scripted by the test.
const SETUP = `(async () => {
  window.basename = (f) => String(f).split('/').pop();
  window.dirname = (f) => String(f).split('/').slice(0, -1).join('/');
  window.__ss = { t1: { state: 'working', text: '', tool: { name: 'Write', summary: 'notes.md' }, ask: null, turn: { files: [], failed: false, error: false }, since: 1 } };
  window.SessionStatus = { get: (id) => window.__ss[id] || { state: '' }, onChange() {} };
  window.__writes = [];
  wb.ptyWrite = (id, s) => window.__writes.push(s);
  window.__screen = ['✻ Thinking… (57s · ↓ 1.2k tokens · esc to interrupt)'];
  const screen = { buffer: { active: { get length() { return window.__screen.length; }, getLine: (i) => ({ translateToString: () => window.__screen[i] }) } } };
  S.terms[0].xterm = screen;
  S.terms.push({ id: 't2', kind: 'claude', studio: true, title: 'Новая', xterm: screen });
  ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.current = 't1';
  stBuild(); ST.el.hidden = false;
  const k = stTask(S.terms[0]);
  const at = new Date(Date.now() - 57000).toISOString();
  StudioTranscript.feed(k.model, [
    JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 's1', timestamp: at, message: { role: 'user', content: 'Сделай заметки' } }),
    JSON.stringify({ type: 'assistant', uuid: 'a1', sessionId: 's1', timestamp: at, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: S.project.path + '/notes.md', content: 'x' } }] } }),
    JSON.stringify({ type: 'user', uuid: 'r1', sessionId: 's1', timestamp: at, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'w1', content: 'ok' }] } }),
  ].join('\\n') + '\\n', { root: S.project.path });
  k.loaded = true;
  stTask(S.terms[1]).loaded = true;
  ST.mission.t1 = { status: 'thinking', asks: [] };
  stRender();
})()`;

const STATE = `(() => {
  stRender();
  const b = document.querySelector('#st-send');
  const k = stTask(S.terms[0]);
  return { status: stStatus(S.terms[0]), stop: b.classList.contains('stop'), title: b.title, live: !!document.querySelector('#st-feed .st-thinking'),
    liveText: document.querySelector('#st-feed .st-thinking')?.textContent || '', writes: window.__writes.slice(), confirmed: !!k.interrupted?.confirmed,
    interrupted: !!k.interrupted, stuck: !!document.querySelector('#st-feed [data-key="stuck"]') };
})()`;

const PRESS = `(() => { document.querySelector('#st-send').click(); })()`;

async function page() {
  const p = await open();
  await p.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false });
  await p.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
  try {
    for (let i = 0; i < 50 && (await p.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
    await p.evaluate(SETUP);
  } catch (err) { await p.close(); throw err; }
  return p;
}

const chrome = findChrome();
const opts = { skip: !chrome && 'no Chromium headless shell' };

test('■ with no Stop hook: idle at once, the send button back, the live line gone; a second Esc while the turn still runs', opts, async () => {
  const p = await page();
  try {
    let s = await p.evaluate(STATE);
    assert.equal(s.status, 'work');
    assert.equal(s.stop, true, 'the button is ■ while Claude works');
    assert.equal(s.live, true, 'the live line is there before');
    assert.match(s.liveText, /notes\.md/);

    await p.evaluate(PRESS);
    s = await p.evaluate(STATE);
    assert.deepEqual(s.writes, ['\x1b'], 'one Esc to the pty');
    assert.equal(s.status, 'idle', 'idle although the hooks still say working');
    assert.equal(s.stop, false, 'the send button is back');
    assert.equal(s.title, 'Отправить');
    assert.equal(s.live, false, 'no «Думаю после: …» line');

    // Its screen still runs the turn after 150 ms: Esc once more.
    await sleep(260);
    s = await p.evaluate(STATE);
    assert.deepEqual(s.writes, ['\x1b', '\x1b'], 'a second Esc while its screen still runs the turn');
    assert.equal(s.status, 'idle');

    // Claude Code stops: «Interrupted» and the prompt; a late event of the stopped turn doesn't count.
    await p.evaluate(`window.__screen = ['  ⎿  Interrupted · What should Claude do instead?', '', '> ', '  ? for shortcuts']`);
    await sleep(400);
    s = await p.evaluate(STATE);
    assert.equal(s.confirmed, true, 'confirmed on its screen');
    assert.equal(s.status, 'idle', 'still idle with the hooks still saying working');
    assert.equal(s.stop, false);
    assert.equal(s.live, false);
    assert.equal(s.writes.length, 2, 'no more Esc once stopped');
  } finally { await p.close(); }
});

test('a later hook event after ■ brings «working» back (button ■, the live line)', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(`window.__screen = ['> ']`);
    await p.evaluate(PRESS);
    await sleep(400);
    let s = await p.evaluate(STATE);
    assert.deepEqual(s.writes, ['\x1b'], 'no second Esc at the prompt (two there open «rewind»)');
    assert.equal(s.confirmed, true);
    assert.equal(s.status, 'idle');

    // New work: a hook event (a new tool call).
    await p.evaluate(`window.__ss.t1 = { ...window.__ss.t1, tool: { name: 'Read', summary: 'brief.md' } }`);
    s = await p.evaluate(STATE);
    assert.equal(s.interrupted, false, 'the stop is over');
    assert.equal(s.status, 'work');
    assert.equal(s.stop, true, 'the button is ■ again');
    assert.equal(s.live, true, 'the live line is back');
  } finally { await p.close(); }
});

test('■ on the first message: no «Claude пока не ответил» for that turn', opts, async () => {
  const p = await page();
  try {
    const r = await p.evaluate(`(async () => {
      const t = S.terms[1];
      ST.current = 't2';
      window.__ss.t2 = { state: 'working', text: '', tool: null, ask: null, turn: { files: [], failed: false, error: false }, since: 1 };
      stRender();
      const was = document.querySelector('#st-send').classList.contains('stop');
      const delivered = stEnsureDelivered(t, 'Сделай заметки');
      document.querySelector('#st-send').click();
      const started = Date.now();
      const res = await delivered;
      const k = stTask(t);
      k.stuck = k.stuck || false;
      stRender();
      return { was, res, ms: Date.now() - started, stuck: k.stuck, card: !!document.querySelector('#st-feed [data-key="stuck"]'), status: stStatus(t) };
    })()`);
    assert.equal(r.was, true);
    assert.equal(r.res, false, 'delivery stops watching');
    assert.ok(r.ms < 1000, `it stopped watching at once: ${r.ms} ms`);
    assert.equal(r.stuck, false);
    assert.equal(r.card, false, 'no «Claude пока не ответил» card');
    assert.equal(r.status, 'idle');
  } finally { await p.close(); }
});

// ---------------------------------------------------------------- a question that came only on its screen

// Claude Code's own prompt for an MCP tool (Meridian's open_tab), in its box, with the blank rows a
// tall terminal has under it. A fake Claude Code moves its ❯ on ↑/↓.
const MCP_PROMPT = `(() => {
  const opts = ['Yes', "Yes, and don't ask again for meridian - open_tab commands in /Users/d/Brand", 'No, and tell Claude what to do differently (esc)'];
  window.__on = 1;
  window.__draw = () => {
    window.__screen = ['⏺ meridian - open_tab (MCP)(url: "https://www.figma.com/")', '',
      '╭──────────────────────────────────────────────────────────────╮',
      '│ Tool use                                                     │',
      '│                                                              │',
      '│   meridian - open_tab(url: "https://www.figma.com/") (MCP)   │',
      '│   Open a new tab                                             │',
      '│                                                              │',
      '│ Do you want to proceed?                                      │',
      ...opts.map((o, i) => '│ ' + (window.__on === i + 1 ? '❯' : ' ') + ' ' + (i + 1) + '. ' + o),
      '╰──────────────────────────────────────────────────────────────╯',
      ...Array(30).fill('')];
  };
  window.__draw();
  wb.ptyWrite = (id, s) => {
    window.__writes.push(s);
    if (s === '\\x1b[B') { window.__on = Math.min(3, window.__on + 1); window.__draw(); }
    if (s === '\\x1b[A') { window.__on = Math.max(1, window.__on - 1); window.__draw(); }
  };
  window.__ss.t1 = { ...window.__ss.t1, state: 'needs', tool: { name: 'mcp__meridian__open_tab', summary: 'https://www.figma.com/' } };
  ST.mission.t1 = { status: 'waiting', asks: [] };
  stRender();
})()`;

const CARD = `(() => {
  stRender();
  const c = document.querySelector('#st-feed .st-screen-ask');
  return c && { title: c.querySelector('.st-ask-q').textContent.trim(), detail: c.querySelector('pre')?.textContent || '',
    btns: [...c.querySelectorAll('.st-ask-btns button')].map((b) => b.textContent.trim()), note: c.querySelector('.st-ask-note')?.textContent || '' };
})()`;

test('an MCP permission prompt with no ask from the hooks: a card from its screen, «Разрешить» answers it', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(MCP_PROMPT);
    const c = await p.evaluate(CARD);
    assert.ok(c, 'a card although asks[] is empty');
    assert.equal(c.title, 'Do you want to proceed?');
    assert.match(c.detail, /open_tab\(url: "https:\/\/www\.figma\.com\/"\)/);
    assert.match(c.detail, /1\. Yes\n2\. Yes, and don't ask again/);
    assert.deepEqual(c.btns, ['Разрешить', 'Запретить', 'Показать терминал']);
    await p.evaluate(`document.querySelector('[data-sa="allow"]').click()`);
    await sleep(300);
    assert.deepEqual(await p.evaluate('window.__writes'), ['\r'], 'Enter on «1. Yes» (allow once, not «don\'t ask again»)');
  } finally { await p.close(); }
});

test('«Запретить» on the screen card moves its pointer to «No», then Enter', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(MCP_PROMPT);
    await p.evaluate(`document.querySelector('[data-sa="deny"]').click()`);
    await sleep(600);
    assert.deepEqual(await p.evaluate('window.__writes'), ['\x1b[B', '\x1b[B', '\r']);
  } finally { await p.close(); }
});

test('a prompt it can\'t read still gets a card with the buttons (Enter / Esc)', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(`(() => { window.__screen = ['something only the terminal shows']; window.__ss.t1.state = 'needs'; ST.mission.t1 = { status: 'waiting', asks: [] }; })()`);
    const c = await p.evaluate(CARD);
    assert.ok(c);
    assert.equal(c.title, 'Claude ждёт вашего ответа');
    assert.deepEqual(c.btns, ['Разрешить', 'Запретить', 'Показать терминал']);
    await p.evaluate(`document.querySelector('[data-sa="deny"]').click()`);
    await sleep(200);
    assert.deepEqual(await p.evaluate('window.__writes'), ['\x1b']);
  } finally { await p.close(); }
});

test('typed while a question waits: not queued, stays in the box, «answer first» said', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(MCP_PROMPT);
    await p.evaluate(`(() => { document.querySelector('#st-input').value = 'и ещё сделай синий'; document.querySelector('#st-send').click(); })()`);
    await sleep(100);
    const r = await p.evaluate(`({ queue: stTask(S.terms[0]).queue.length, box: document.querySelector('#st-input').value, queued: !!document.querySelector('#st-feed .queued') })`);
    assert.equal(r.queue, 0, 'nothing queued');
    assert.equal(r.queued, false);
    assert.equal(r.box, 'и ещё сделай синий');
    assert.equal(await p.evaluate('window.__writes.length'), 0, 'nothing typed into Claude Code');
    const c = await p.evaluate(CARD);
    assert.match(c.note, /Сначала ответьте Claude на вопрос/);
  } finally { await p.close(); }
});

// ---------------------------------------------------------------- the mode menu

// A fake Claude Code: ⇧Tab cycles asks first → accept edits → plan → auto, its footer redrawn a
// moment later, in a tall terminal (blank rows under the footer).
const MODE_CC = (start) => `(() => {
  const order = ['ask', 'edits', 'plan', 'auto'];
  const foot = { ask: '  ? for shortcuts', edits: '  ⏵⏵ accept edits on (shift+tab to cycle)', plan: '  ⏸ plan mode on (shift+tab to cycle)', auto: '  ⏵⏵ auto mode on (shift+tab to cycle)' };
  window.__mode = ${js(start)};
  window.__draw = () => { window.__screen = ['⏺ Готово: notes.md', '', '╭────╮', '│ >  │', '╰────╯', foot[window.__mode], ...Array(45).fill('')]; };
  window.__draw();
  wb.ptyWrite = (id, s) => {
    window.__writes.push(s);
    if (s === '\\x1b[Z') setTimeout(() => { window.__mode = order[(order.indexOf(window.__mode) + 1) % order.length]; window.__draw(); }, 60);
  };
  window.__ss.t1.state = 'idle';
  ST.mission.t1 = { status: 'idle', asks: [] };
  ST.autoSeen = true;
  stRender();
})()`;

const MODE = `(() => {
  stRender();
  const b = document.querySelector('#st-mode .st-mode-btn');
  const checked = document.querySelector('#st-mode [aria-checked="true"]');
  return { btn: b?.textContent.trim() || '', checked: checked?.dataset.mode || '', real: window.__mode };
})()`;

test('the mode menu: shows Claude Code\'s real mode, a pick applies it, the check follows', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(MODE_CC('auto'));
    const modes = await p.evaluate('STW().cc.modes');
    let m = await p.evaluate(MODE);
    assert.equal(m.btn, modes.auto, 'the button says Auto (its footer is far above the buffer\'s end)');
    await p.evaluate(`document.querySelector('#st-mode [data-mode-open]').click()`);
    m = await p.evaluate(MODE);
    assert.equal(m.checked, 'auto', 'the check is on Auto, as the button says');
    await p.evaluate(`document.querySelector('#st-mode [data-mode="plan"]').click()`);
    for (let i = 0; i < 40 && (await p.evaluate('window.__mode')) !== 'plan'; i++) await sleep(100);
    await sleep(300);
    m = await p.evaluate(MODE);
    assert.equal(m.real, 'plan', 'Claude Code is in plan mode');
    assert.equal((await p.evaluate('window.__writes')).length, 3, 'auto → asks → edits → plan: three ⇧Tab, no overshoot');
    assert.equal(m.btn, modes.plan);
    await p.evaluate(`document.querySelector('#st-mode [data-mode-open]').click()`);
    assert.equal((await p.evaluate(MODE)).checked, 'plan');
  } finally { await p.close(); }
});

test('the mode menu draws above the site\'s floating dock (pointer / loupe / open / ×)', opts, async () => {
  const p = await page();
  try {
    await p.evaluate(MODE_CC('ask'));
    const r = await p.evaluate(`(async () => {
      document.querySelector('#st-mode [data-mode-open]').click();
      stRender();
      // (Rendered after: Studio's own render hides the dock with no site beside it.)
      const dock = document.querySelector('#st-resultbar');
      dock.hidden = false;
      dock.innerHTML = '<button>pointer</button><button>loupe</button><button>open</button><button>×</button>';
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const menu = document.querySelector('#st-mode .st-mode-menu');
      const m = menu.getBoundingClientRect();
      // The dock over the menu, wherever the layout put them.
      const o = dock.offsetParent.getBoundingClientRect();
      Object.assign(dock.style, { left: (m.left - o.left) + 'px', top: (m.top - o.top) + 'px', bottom: 'auto', width: m.width + 'px', height: m.height + 'px', transform: 'none', maxWidth: 'none' });
      await new Promise((r) => requestAnimationFrame(r));
      const d = dock.getBoundingClientRect();
      const out = [];
      for (const b of menu.querySelectorAll('button')) {
        const x = b.getBoundingClientRect();
        const at = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
        if (!menu.contains(at)) out.push(b.dataset.mode + ':' + (at?.closest('#st-resultbar') ? 'dock' : at?.tagName));
      }
      return { out, overlap: d.top < m.bottom && d.bottom > m.top && d.left < m.right && d.right > m.left, items: menu.querySelectorAll('button').length };
    })()`);
    assert.ok(r.overlap, 'the dock does overlap the menu in this setup');
    assert.equal(r.items, 4);
    assert.deepEqual(r.out, [], 'menu items covered by the dock');
  } finally { await p.close(); }
});
