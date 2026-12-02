// Studio through whichever agent the person has (1.5.7), in a real Chromium (headless shell), the
// Workbench stubbed (studio-sessions.html): with only OpenCode installed a task starts with OpenCode;
// the switcher under the box lists the installed agents (Claude Code's models under it) and the ones
// to install under «Ещё…»; another agent in a running task starts a new task; an agent that gets
// Studio's rules only with its first message gets them there, and the chat never shows them; each
// agent's record (Codex, OpenCode…) is read as its own format; an agent without one (Cursor) shows
// what its screen says. Stand-in agents: no CLI runs, nothing is sent anywhere.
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

async function open({ width = 1280, height = 820, lang = 'ru' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-sessions-'));
  const proc = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--allow-file-access-from-files', `--lang=${lang}`, 'about:blank'], { stdio: 'ignore' });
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
  const close = async () => {
    try { ws.close(); } catch {}
    const gone = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await Promise.race([gone, sleep(3000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  };
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-sessions.html')).href });
  for (let i = 0; i < 50 && (await evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
  const key = async (key, code = key, text) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, ...(text && type === 'keyDown' ? { text } : {}), windowsVirtualKeyCode: key === 'Enter' ? 13 : key === 'Escape' ? 27 : 0 });
  };
  const typeText = (text) => send('Input.insertText', { text });
  const clickAt = async (sel) => {
    const r = await evaluate(`(() => { const b = document.querySelector(${js(sel)})?.getBoundingClientRect(); return b && b.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })()`);
    if (!r) throw new Error(`nothing to click: ${sel}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  };
  return { send, evaluate, close, key, typeText, clickAt };
}

// The Workbench as the agents' stand-ins: what is installed, a launch that records how it was asked
// (kind, model, folder) and hands back a terminal whose screen the test writes, the pty's input,
// and each terminal's record in its agent's own format.
const SETUP = (agents, extra = '') => `(async () => {
  localStorage.clear();
  window.basename = (f) => String(f).split('/').pop();
  window.dirname = (f) => String(f).split('/').slice(0, -1).join('/');
  S.info = { agents: ${js(agents)} };
  S.signIns = {};
  window.__writes = [];
  window.__screens = {};
  window.__records = {};
  window.__intro = {};
  wb.ptyWrite = (id, s) => window.__writes.push({ id, s });
  wb.studioTaskFolder = async () => 'Кнопка';
  wb.studioTranscript = async (id, offset, mode) => {
    const r = window.__records[id];
    if (!r) return { size: 0, next: 0, text: '', reset: false, format: (S.terms.find((t) => t.id === id) || {}).kind === 'cursor' ? '' : 'claude' };
    if (mode === 'before') return { start: 0, text: '', format: r.format };
    if (offset >= r.text.length) return { size: r.text.length, next: r.text.length, text: '', reset: false, format: r.format };
    return { size: r.text.length, next: r.text.length, start: 0, text: r.text.slice(offset), reset: false, format: r.format };
  };
  const screenOf = (id) => ({ buffer: { active: { get length() { return (window.__screens[id] || []).length; }, getLine: (i) => ({ translateToString: () => window.__screens[id][i] }) } } });
  window.launch = async (kind, o = {}) => {
    HOST.launched.push({ kind, ...o });
    const id = kind + (++HOST.seq);
    window.__screens[id] = ['  ' + kind + ' 1.0', '', '  > '];
    const t = { id, kind, title: kind, exited: false, root: S.project.root, studio: !!o.studio, taskDir: o.taskDir || '', xterm: screenOf(id) };
    if (window.__intro[kind]) t.studioIntro = window.__intro[kind];
    // Claude Code's hooks say it started (the others report nothing: Studio reads their screen).
    if (kind === 'claude') ST.mission[id] = { status: 'idle', asks: [] };
    S.terms.push(t);
    return t;
  };
  ${extra}
  ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.current = ''; ST.chosen = true; ST.offered = true;
  stBuild(); ST.el.hidden = false; document.body.classList.add('studio-on', 'studio-view');
  stRender();
  return true;
})()`;

async function until(page, cond, ms = 8000) {
  for (let i = 0; i < ms / 100; i++) { if (await page.evaluate(cond)) return; await sleep(100); }
  throw new Error(`timed out: ${cond}\n${await page.evaluate('JSON.stringify({ launched: HOST.launched, writes: window.__writes, toasts })')}`);
}
const click = (sel) => `(() => { const b = document.querySelector(${js(sel)}); if (!b) return 'none'; b.click(); return 'ok'; })()`;
const say = (text) => `(() => { const i = document.querySelector('#st-input'); i.value = ${js(text)}; stSubmit(); return true; })()`;
const who = `document.querySelector('#st-model [data-llm-open]')?.textContent.trim() || ''`;
const menu = `[...document.querySelectorAll('#st-model [data-agent], #st-model [data-llm], #st-model [data-who-install]')].map((b) => (b.dataset.agent ? 'agent:' + b.dataset.agent : b.dataset.llm ? 'llm:' + b.dataset.llm : 'install:' + b.dataset.whoInstall) + (b.getAttribute('aria-checked') === 'true' ? '*' : ''))`;
const typed = (id) => `window.__writes.filter((w) => w.id === ${js(id)}).map((w) => w.s).join('')`;

const chrome = findChrome();
const skip = !chrome && 'no Chromium headless shell';

test('only OpenCode on this computer: a task starts with OpenCode, its record is the chat, the words name it', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP({ opencode: { installed: true }, claude: { installed: false } }));
    assert.match(await page.evaluate(who), /^OpenCode/);
    await page.evaluate(say('Сделай кнопку светлее'));
    await until(page, `HOST.launched.length === 1 && S.terms.length === 1`);
    const asked = await page.evaluate('HOST.launched[0]');
    assert.equal(asked.kind, 'opencode');
    assert.equal(asked.studio, true);
    assert.equal(asked.taskDir, 'Кнопка');
    assert.equal(asked.model, undefined, 'its own model');
    // Typed into its terminal once its screen settled; OpenCode gets the rules from its config, not here.
    await until(page, `${typed('opencode1')}.includes('Сделай кнопку светлее')`);
    assert.doesNotMatch(await page.evaluate(typed('opencode1')), /meridian-studio/);
    // Working on its screen: the send button stops it with Esc.
    await page.evaluate(`window.__screens.opencode1 = ['  > Сделай кнопку светлее', '', '  ⠋ Working…  esc interrupt']; stRender(); true`);
    assert.equal(await page.evaluate(`stStatus(S.terms[0])`), 'work');
    // Its record: what the chat shows, under OpenCode's name.
    await page.evaluate(`window.__records.opencode1 = { format: 'opencode', text: [
      { id: 'p1', role: 'user', model: '', at: Date.now(), part: { type: 'text', text: 'Сделай кнопку светлее' } },
      { id: 'p2', role: 'assistant', model: 'anthropic/claude-sonnet-4-5', at: Date.now(), part: { type: 'tool', callID: 'c1', tool: 'edit', state: { status: 'completed', input: { filePath: S.project.root + '/Кнопка/index.html' }, output: 'ok' } } },
      { id: 'p3', role: 'assistant', model: 'anthropic/claude-sonnet-4-5', at: Date.now(), part: { type: 'text', text: 'Готово: кнопка светлее.' } },
    ].map((x) => JSON.stringify(x)).join('\\n') + '\\n' };
    window.__screens.opencode1 = ['  Готово: кнопка светлее.', '', '  > ']; true`);
    await page.evaluate(`(async () => { const t = S.terms[0]; const k = stTask(t); k.loaded = false; await stRead(t, k); stRender(); return true; })()`);
    const feed = await page.evaluate(`document.querySelector('#st-feed').innerText`);
    assert.match(feed, /Сделай кнопку светлее/);
    assert.match(feed, /Готово: кнопка светлее\./);
    assert.match(feed, /OpenCode/, 'the answer is OpenCode\'s');
    assert.doesNotMatch(feed, /Claude/, 'no «Claude» in an OpenCode task');
    assert.match(await page.evaluate(who), /OpenCode · claude-sonnet-4-5/, 'the model it answered with');
    assert.equal(await page.evaluate(`stStatus(S.terms[0])`), 'idle');
    // Its file is the task's.
    assert.ok(await page.evaluate(`stTask(S.terms[0]).model.files.has('Кнопка/index.html')`));
  } finally { await page.close(); }
});

test('the switcher: installed agents in order, Claude Code\'s models under it, the rest under «Ещё…»; another agent starts a new task', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP({ claude: { installed: true }, codex: { installed: true }, opencode: { installed: true }, gemini: { installed: false } }));
    assert.match(await page.evaluate(who), /^Claude · Sonnet/, 'Claude Code first when it is here');
    await page.evaluate(click('#st-model [data-llm-open]'));
    assert.deepEqual(await page.evaluate(menu), ['agent:claude*', 'llm:opus', 'llm:sonnet*', 'llm:haiku', 'agent:codex', 'agent:opencode']);
    await page.evaluate(click('#st-model [data-who-more]'));
    const more = await page.evaluate(menu);
    assert.ok(more.includes('install:gemini') && more.includes('install:cursor'), 'the ones to install');
    assert.ok(!more.includes('install:codex'), 'not the installed ones');
    // Opus for the next task: Claude Code starts with it (its flag, no «/model» typed).
    await page.evaluate(click('#st-model [data-llm="opus"]'));
    await page.evaluate(say('Перекрась кнопки'));
    await until(page, `HOST.launched.length === 1`);
    assert.deepEqual(await page.evaluate(`(({ kind, model }) => ({ kind, model }))(HOST.launched[0])`), { kind: 'claude', model: 'opus' });
    await until(page, `${typed('claude1')}.includes('Перекрась кнопки')`);
    assert.doesNotMatch(await page.evaluate(typed('claude1')), /\/model/);
    // Codex while Claude's task is open: a new task with Codex, the message box kept.
    await page.evaluate(click('#st-model [data-llm-open]'));
    assert.match(await page.evaluate(`document.querySelector('#st-model [data-agent="codex"]').innerText`), /новую задачу/);
    await page.evaluate(click('#st-model [data-agent="codex"]'));
    assert.equal(await page.evaluate('ST.current'), '');
    assert.ok(await page.evaluate(`toasts.includes('Новая задача — Codex')`));
    assert.match(await page.evaluate(who), /^Codex/);
    await page.evaluate(say('Сделай лендинг'));
    await until(page, `HOST.launched.length === 2`);
    assert.equal(await page.evaluate('HOST.launched[1].kind'), 'codex');
    assert.equal(await page.evaluate('HOST.launched[1].model'), undefined, 'Codex keeps its own model');
    // Remembered for the next task, also after a reload of the page.
    assert.equal(await page.evaluate(`localStorage.getItem('meridian.studio.agent')`), 'codex');
    // Claude Code's own controls (its permission modes, «Изменить») are for Claude Code only.
    await page.evaluate(`window.__records[S.terms[1].id] = { format: 'codex', text: ${js([
      { timestamp: '2026-12-01T10:00:00Z', ordinal: 0, type: 'session_meta', payload: { id: 'c-1', cwd: '/Users/d/Studio/Кнопка' } },
      { timestamp: '2026-12-01T10:00:01Z', ordinal: 1, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Сделай лендинг' }] } },
      { timestamp: '2026-12-01T10:00:02Z', ordinal: 2, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Сделал.' }] } },
    ].map((x) => JSON.stringify(x)).join('\n') + '\n')} };
    (async () => { const t = S.terms[1]; const k = stTask(t); k.loaded = false; await stRead(t, k); stRender(); return true; })()`);
    assert.match(await page.evaluate(`document.querySelector('#st-feed').innerText`), /Сделал\./);
    assert.equal(await page.evaluate(`document.querySelector('#st-mode').hidden`), true, 'no Claude Code modes for Codex');
    assert.equal(await page.evaluate(`!!document.querySelector('#st-feed .st-edit')`), false, 'no «Изменить» for Codex');
  } finally { await page.close(); }
});

test('an agent that gets Studio\'s rules only with its first message gets them there; the chat shows the person\'s words', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP({ gemini: { installed: true } }, `window.__intro.gemini = 'STUDIO RULES: keep the originals.';`));
    assert.match(await page.evaluate(who), /^Gemini/);
    await page.evaluate(say('Сделай баннер'));
    await until(page, `${typed('gemini1')}.includes('Сделай баннер')`);
    const sent = await page.evaluate(typed('gemini1'));
    assert.match(sent, /<meridian-studio>\nSTUDIO RULES: keep the originals\.\n<\/meridian-studio>\n\nСделай баннер/);
    // Its record has the rules in the message; the chat doesn't.
    await page.evaluate(`window.__records.gemini1 = { format: 'gemini', text: [
      { sessionId: 'g', startTime: new Date().toISOString(), kind: 'main' },
      { id: 'g1', timestamp: new Date().toISOString(), type: 'user', content: [{ text: ${js('<meridian-studio>\nSTUDIO RULES: keep the originals.\n</meridian-studio>\n\nСделай баннер')} }] },
      { id: 'g2', timestamp: new Date().toISOString(), type: 'gemini', content: 'Баннер готов.', model: 'gemini-2.5-pro' },
    ].map((x) => JSON.stringify(x)).join('\\n') + '\\n' };
    (async () => { const t = S.terms[0]; const k = stTask(t); k.loaded = false; await stRead(t, k); stRender(); return true; })()`);
    const feed = await page.evaluate(`document.querySelector('#st-feed').innerText`);
    assert.match(feed, /Сделай баннер/);
    assert.match(feed, /Баннер готов\./);
    assert.doesNotMatch(feed, /STUDIO RULES|meridian-studio/);
    // A question on its screen (it reports none to Mission Control): a card that answers it there.
    await page.evaluate(`window.__screens.gemini1 = ['Allow execution of: rm -rf build?', '', '● 1. Yes, allow once', '  2. Yes, allow always', '  3. No, suggest changes (esc)']; stRender(); true`);
    assert.equal(await page.evaluate(`stStatus(S.terms[0])`), 'needs');
    assert.ok(await page.evaluate(`!!document.querySelector('#st-feed .st-screen-ask')`));
  } finally { await page.close(); }
});

test('Cursor keeps no record on this computer: its chat is the person\'s messages and what its screen answers', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP({ cursor: { installed: true } }, `window.__intro.cursor = 'RULES';`));
    await page.evaluate(say('Найди битые ссылки'));
    await until(page, `${typed('cursor1')}.includes('Найди битые ссылки')`);
    await page.evaluate(`window.__screens.cursor1 = ['│ > Найди битые ссылки │', '', '  Generating…  ctrl+c to stop']; stRender(); true`);
    assert.equal(await page.evaluate(`stStatus(S.terms[0])`), 'work');
    // ■ stops it with its own key (Ctrl+C).
    await page.evaluate(`document.querySelector('#st-input').value = ''; stRender(); document.querySelector('#st-send').click(); true`);
    assert.ok((await page.evaluate(typed('cursor1'))).endsWith('\x03'));
    await page.evaluate(`window.__screens.cursor1 = ['│ > Найди битые ссылки │', '', '  Битых ссылок две: /about и /team.', '', '│ → │', ' / for commands']; stTask(S.terms[0]).interrupted = null; true`);
    await page.evaluate(`(async () => { const t = S.terms[0]; await stRead(t, stTask(t)); stRender(); return true; })()`);
    const feed = await page.evaluate(`document.querySelector('#st-feed').innerText`);
    assert.match(feed, /Найди битые ссылки/);
    assert.doesNotMatch(feed, /RULES/);
    assert.match(feed, /Битых ссылок две: \/about и \/team\./);
    assert.match(feed, /как на экране агента/);
  } finally { await page.close(); }
});
