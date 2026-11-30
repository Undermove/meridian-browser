// Studio's right («result») pane follows one rule (owner findings #28, #29, #31), in a real Chromium
// (headless shell) with the host stubbed (studio-tour.html): (a) an app Claude built is the live app
// beside Studio — here only its switch and «Открыть во вкладке», never screenshots; (b) «Было /
// Стало» only for an explicit pair (an edit of an existing site, or snapshots Claude named so), never
// two screens of a prototype; (c) a site open beside and nothing else is one line «host открыт
// справа» with «Скрыть сайт / Показать сайт», no empty browser frame; (d) snapshots stay in the files.
// No Claude: transcripts are fed by hand. Needs a Chromium headless shell (MERIDIAN_LAYOUT_CHROME, else
// Playwright's cached one); skips without.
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
const chrome = findChrome();

async function open() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-pane-'));
  const proc = spawn(chrome, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--allow-file-access-from-files', '--lang=ru', 'about:blank'], { stdio: 'ignore' });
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

// A wide Studio (the pane is on screen) with one task.
async function studio(page, prompt) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
  for (let i = 0; i < 50 && !(await page.evaluate(`typeof stBuild === 'function' && document.readyState === 'complete'`)); i++) await sleep(100);
  await page.evaluate(`(() => {
    S.terms.push({ id: 'a', kind: 'claude', studio: true, custom: ${js(prompt)} });
    ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; stBuild(); ST.el.hidden = false; ST.offered = true;
    ST.current = 'a'; stRender(); return true; })()`);
}
const L = (o) => JSON.stringify(o);
const u = (uuid, content, ts) => ({ type: 'user', uuid, sessionId: 's', timestamp: ts, message: { role: 'user', content } });
const a = (uuid, content, ts) => ({ type: 'assistant', uuid, sessionId: 's', timestamp: ts, message: { role: 'assistant', model: 'claude-sonnet-4-5', content } });
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// Claude takes a snapshot (named `name`, or not) at second `s`.
const shot = (id, s, name) => {
  const ts = `2026-11-30T10:00:${String(s).padStart(2, '0')}Z`;
  return [a(`a${id}`, [{ type: 'tool_use', id, name: 'mcp__meridian__screenshot', input: name ? { name } : {} }], ts),
    u(`r${id}`, [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } }] }], ts)];
};
const feed = (page, lines) => page.evaluate(`(() => { const t = S.terms[0]; const k = stTask(t); StudioTranscript.feed(k.model, ${js(lines.map(L).join('\n') + '\n')}, { root: '/tmp/task' }); stOnModel(t, k); stRender(); return true; })()`);
const pane = (page) => page.evaluate(`(() => { const p = document.querySelector('#st-result'); return { kind: p.querySelector('[data-pane]')?.dataset.pane || '', wipe: !!p.querySelector('.st-wipe'), imgs: p.querySelectorAll('img').length, frame: !!p.querySelector('.st-chrome, .st-r-site'), text: p.innerText.trim(), shown: getComputedStyle(p).display !== 'none' }; })()`);
const fileNames = (page) => page.evaluate(`[...document.querySelectorAll('.st-fc[data-kind="shot"] .st-fn')].map((e) => e.textContent)`);
const click = (page, sel) => page.evaluate(`(() => { const b = document.querySelector(${js(sel)}); if (!b) return 'none'; b.click(); return 'ok'; })()`);

test('(a) a prototype Claude runs: the live app beside Studio, the pane only its switch — two screens are never «Было / Стало»', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await studio(page, 'Прототип заказа');
    await feed(page, [u('p1', 'Сделай прототип приложения заказа', '2026-11-30T10:00:00Z'),
      a('a1', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm run dev' } }], '2026-11-30T10:00:01Z'),
      u('r1', [{ type: 'tool_result', tool_use_id: 'b1', content: 'Local:   http://localhost:5173/' }], '2026-11-30T10:00:02Z'),
      ...shot('s1', 3, 'home'), ...shot('s2', 5, 'cart')]);
    assert.equal(await page.evaluate(`HOST.calls.filter((c) => c.type === 'studio-site').at(-1)?.url`), 'http://localhost:5173/', 'the live app beside Studio');
    const p = await pane(page);
    assert.equal(p.shown, true);
    assert.equal(p.kind, 'app');
    assert.equal(p.wipe, false, 'home vs cart is not a before/after');
    assert.equal(p.imgs, 0, 'no screenshots in the pane');
    assert.match(p.text, /localhost:5173/);
    assert.match(p.text, /Открыть во вкладке/);
    assert.deepEqual(await fileNames(page), ['скриншот 2', 'скриншот 1'], 'snapshots in the files, not named Было/Стало');
    // Phone / full width from the pane.
    await page.evaluate(`(async () => { for (let i = 0; i < 30 && !HOST.calls.some((c) => c.demo === 'tool' && c.name === 'phone'); i++) await new Promise((r) => setTimeout(r, 100)); return true; })()`);
    const phones = await page.evaluate(`HOST.calls.filter((c) => c.demo === 'tool' && c.name === 'phone').length`);
    assert.equal(await click(page, '#st-result [data-place="full"]'), 'ok');
    for (let i = 0; i < 30 && (await page.evaluate(`HOST.calls.filter((c) => c.demo === 'tool' && c.name === 'phone').length`)) === phones; i++) await sleep(100);
    assert.equal(await page.evaluate(`document.querySelector('#st-result [data-place="full"]').getAttribute('aria-pressed')`), 'true');
    assert.equal(await page.evaluate(`HOST.calls.filter((c) => c.demo === 'tool' && c.name === 'phone').length`), phones + 1);
  } finally { await page.close(); }
});

test('(b) «Было / Стало» only for an explicit pair: an edit of the site, or snapshots Claude named before/after', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await studio(page, 'Шапка магазина');
    await page.evaluate(`(() => { const k = stTask(S.terms[0]); k.site = 'https://shop.example.com/'; k.siteOpened = true; stRender(); return true; })()`);
    // Two snapshots of an existing site, no edit between them: no wipe.
    await feed(page, [u('p1', 'Посмотри шапку', '2026-11-30T10:00:00Z'), ...shot('s1', 2), ...shot('s2', 4)]);
    let p = await pane(page);
    assert.equal(p.wipe, false, 'two snapshots alone are no pair');
    assert.equal(p.kind, 'site');
    // An edit (point and say sent) between snapshots: the last one before it and the last after.
    await page.evaluate(`(() => { stEditMark(stTask(S.terms[0]), Date.parse('2026-11-30T10:00:05Z')); stRender(); return true; })()`);
    await feed(page, [...shot('s3', 8), ...shot('s4', 9)]);
    p = await pane(page);
    assert.equal(p.wipe, true, 'an edit of the site has a before and an after');
    assert.deepEqual(await page.evaluate(`(() => { const k = stTask(S.terms[0]); const x = stBeforeAfter(k); return [k.model.shots.indexOf(x.before), k.model.shots.indexOf(x.after)]; })()`), [1, 3]);
    assert.deepEqual(await fileNames(page), ['Стало', 'скриншот 3', 'Было', 'скриншот 1']);
  } finally { await page.close(); }
  const page2 = await open();
  try {
    await studio(page2, 'Сравнить');
    await page2.evaluate(`(() => { const k = stTask(S.terms[0]); k.site = 'https://shop.example.com/'; k.siteOpened = true; stRender(); return true; })()`);
    await feed(page2, [u('p1', 'Сравни', '2026-11-30T10:00:00Z'), ...shot('s1', 2, 'before.png'), ...shot('s2', 3, 'menu'), ...shot('s3', 4, 'after.png')]);
    assert.equal((await pane(page2)).wipe, true, 'named before/after');
    assert.deepEqual(await fileNames(page2), ['Стало', 'скриншот 2', 'Было']);
  } finally { await page2.close(); }
});

test('(c) the site beside Studio and nothing else: one line «host открыт справа», «Скрыть сайт» / «Показать сайт», no empty frame', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await studio(page, 'Додо');
    await page.evaluate(`(() => { const k = stTask(S.terms[0]); k.site = 'https://dodopizza.ru/'; stOpenSite(k); stRender(); return true; })()`);
    let p = await pane(page);
    assert.equal(p.kind, 'site');
    assert.equal(p.frame, false, 'no fake browser frame with a globe');
    assert.match(p.text, /^dodopizza\.ru открыт справа/);
    assert.match(p.text, /Скрыть сайт/);
    const lineH = await page.evaluate(`document.querySelector('#st-result [data-pane="site"]').getBoundingClientRect().height`);
    assert.ok(lineH < 70, `one compact line (${lineH}px)`);
    await click(page, '#st-result [data-r="hide"]');
    assert.equal(await page.evaluate(`HOST.calls.at(-1)?.point`), 'close', 'the tab beside goes');
    p = await pane(page);
    assert.match(p.text, /Показать сайт/);
    assert.equal(await page.evaluate(`stTask(S.terms[0]).site`), 'https://dodopizza.ru/', 'the task keeps its site');
    await click(page, '#st-result [data-r="show"]');
    assert.equal(await page.evaluate(`HOST.calls.filter((c) => c.type === 'studio-site').at(-1)?.url`), 'https://dodopizza.ru/');
    assert.match((await pane(page)).text, /открыт справа/);
  } finally { await page.close(); }
});

test('(d) snapshots stay in «Файлы задачи»: one snapshot of the site, or a screenshot file, is not put in the pane', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await studio(page, 'Снимок');
    await page.evaluate(`(() => { const k = stTask(S.terms[0]); k.site = 'https://shop.example.com/'; k.siteOpened = true; stRender(); return true; })()`);
    await feed(page, [u('p1', 'Сделай снимок', '2026-11-30T10:00:00Z'), ...shot('s1', 2)]);
    let p = await pane(page);
    assert.equal(p.imgs, 0);
    assert.equal(p.kind, 'site');
    assert.deepEqual(await fileNames(page), ['скриншот 1'], 'the snapshot is in the files');
    // No site: a screenshot file Claude saved stays in the files too; a picture it made is shown.
    await page.evaluate(`(() => { const k = stTask(S.terms[0]); k.site = ''; k.siteOpened = false; k.model.shots.length = 0;
      k.model.files.set('screenshot-1.png', { key: 'screenshot-1.png', rel: 'screenshot-1.png', abs: '/tmp/task/screenshot-1.png', created: true, at: Date.now(), image: true, page: false, times: 1 });
      stRender(); return true; })()`);
    p = await pane(page);
    assert.equal(p.imgs, 0);
    assert.equal(p.text, '');
    await page.evaluate(`(() => { const k = stTask(S.terms[0]); k.model.files.set('palette.png', { key: 'palette.png', rel: 'palette.png', abs: '/tmp/task/palette.png', created: true, at: Date.now() + 1, image: true, page: false, times: 1 }); stRender(); return true; })()`);
    assert.match((await pane(page)).text, /palette\.png/);
  } finally { await page.close(); }
});
