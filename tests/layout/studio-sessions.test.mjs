// Studio's task list (1.5.3) in a real Chromium (headless shell), the Workbench stubbed
// (studio-sessions.html): every Claude Code session open in the Workbench is a task (one reopened there
// too); «Past tasks» brings an earlier one back with its chat; rename edits the name at the top; the
// strip's dots say what they mean and a task without a picture shows its letters; the columns fit the
// window in every task (the left splitter always there); hand edits and Claude's set_boost share one
// Boost and nothing is lost. No Claude, nothing sent anywhere.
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

// Two tasks Studio started, one session the person reopened in the Workbench (not Studio's).
const SETUP = (lang = 'ru', extra = '') => `(async () => {
  S.terms.push({ id: 't1', kind: 'claude', studio: true, sessionId: 's1', title: 'claude', custom: 'Перекрасить кнопки', root: S.project.root });
  S.terms.push({ id: 't2', kind: 'claude', studio: true, sessionId: 's2', title: 'claude', custom: 'Открой мою фигму и сделай сайт', root: S.project.root });
  HOST.transcripts.s1 = transcript('s1', 'Перекрась кнопки в оранжевый', 'Готово');
  HOST.transcripts.s2 = transcript('s2', 'Открой мою фигму', 'Смотрю фигму');
  ${extra}
  ST.on = true; ST.lang = ${js(lang)}; ST.view = 'studio'; ST.current = 't1'; ST.chosen = true; ST.offered = true;
  stBuild(); ST.el.hidden = false; document.body.classList.add('studio-on', 'studio-view');
  for (const t of S.terms) await stRead(t, stTask(t));
  stRender();
  await new Promise((r) => setTimeout(r, 50));
  return true;
})()`;
const rows = `[...document.querySelectorAll('#st-task-list [data-term]')].map((x) => x.dataset.term)`;
const chrome = findChrome();
const skip = !chrome && 'no Chromium headless shell';

test('a session reopened in the Workbench is a task in Studio; one that was Studio\'s gets its folder and name back', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP('ru', `
      localStorage.setItem('wb.studioTasks.' + S.project.root, JSON.stringify({ s9: { name: 'Лендинг кофейни', taskDir: '2026-11-20 Лендинг', at: 1 } }));
      S.terms.push({ id: 'w1', kind: 'claude', sessionId: 's8', title: 'claude', custom: 'Сессия из Workbench', root: S.project.root });
      S.terms.push({ id: 'w2', kind: 'claude', sessionId: 's9', title: 'claude', root: S.project.root });
      S.terms.push({ id: 'sh', kind: 'shell', title: 'zsh', root: S.project.root });
      HOST.transcripts.s8 = transcript('s8', 'Почини сборку', 'Починил');
      HOST.transcripts.s9 = transcript('s9', 'Сделай лендинг', 'Сделал');`));
    assert.deepEqual(await page.evaluate(rows), ['t1', 't2', 'w1', 'w2'], 'every Claude Code session open in the Workbench, no shell');
    await page.evaluate('stTick(), true');
    const w2 = await page.evaluate(`(() => { const t = S.terms.find((x) => x.id === 'w2'); return { studio: !!t.studio, taskDir: t.taskDir, name: stTitle(t) }; })()`);
    assert.deepEqual(w2, { studio: true, taskDir: '2026-11-20 Лендинг', name: 'Лендинг кофейни' });
    // Opening it shows its chat.
    await page.evaluate(`(() => { document.querySelector('#st-task-list [data-term="w1"]').click(); return true; })()`);
    await page.evaluate('stRender(), true');
    assert.match(await page.evaluate(`document.querySelector('#st-feed').innerText`), /Почини сборку[\s\S]*Починил/);
    assert.equal(await page.evaluate(`document.querySelector('#st-title').textContent`), 'Сессия из Workbench');
  } finally { await page.close(); }
});

for (const lang of ['ru', 'en']) {
  test(`«Past tasks» (${lang}) lists earlier tasks (Studio's own and Claude Code's of the folder) and reopens one with its chat`, { skip }, async () => {
    const page = await open({ lang });
    try {
      await page.evaluate(SETUP(lang, `
        localStorage.setItem('wb.studioTasks.' + S.project.root, JSON.stringify({
          s1: { name: 'Перекрасить кнопки', taskDir: '2026-11-29 Кнопки', at: Date.now() },
          s5: { name: 'Баннер к пятнице', taskDir: '2026-11-28 Баннер', at: Date.now() - 3600e3 } }));
        HOST.sessions = [{ id: 's6', title: 'Старый чат в папке', modified: Date.now() - 86400e3 }, { id: 's5', title: 'дубль', modified: 0 }];
        HOST.transcripts.s5 = transcript('s5', 'Сделай баннер к пятнице', 'Баннер готов');`));
      assert.equal(await page.evaluate(`document.querySelector('#st-past').textContent.trim()`), lang === 'ru' ? 'Прошлые задачи' : 'Past tasks');
      await page.clickAt('#st-past');
      await page.evaluate(`new Promise((r) => { const w = () => document.querySelector('#st-past-menu') ? r() : setTimeout(w, 30); w(); })`);
      const items = await page.evaluate(`[...document.querySelectorAll('#st-past-menu [data-past]')].map((b) => [b.dataset.past, b.querySelector('b').textContent])`);
      assert.deepEqual(items, [['s5', 'Баннер к пятнице'], ['s6', 'Старый чат в папке']], 'open ones left out, no duplicates, newest first');
      await page.clickAt('#st-past-menu [data-past="s5"]');
      await page.evaluate(`new Promise((r) => { const w = () => HOST.launched.length ? r() : setTimeout(w, 30); w(); })`);
      assert.deepEqual(await page.evaluate('HOST.launched'), [{ kind: 'claude', resumeId: 's5', studio: true, taskDir: '2026-11-28 Баннер', name: 'Баннер к пятнице' }]);
      assert.equal(await page.evaluate('!!document.querySelector("#st-past-menu")'), false, 'the menu closed');
      const cur = await page.evaluate('ST.current');
      await page.evaluate(`stRead(stCurrent(), stTask(stCurrent())).then(() => { stRender(); return true; })`);
      assert.equal(await page.evaluate(`S.terms.find((t) => t.id === ${js(cur)}).sessionId`), 's5');
      assert.ok((await page.evaluate(rows)).includes(cur), 'in the task list');
      assert.match(await page.evaluate(`document.querySelector('#st-feed').innerText`), /Сделай баннер к пятнице[\s\S]*Баннер готов/);
      assert.equal(await page.evaluate(`document.querySelector('#st-title').textContent`), 'Баннер к пятнице');
      // Nothing earlier: the menu says so.
      await page.evaluate(`localStorage.clear(); HOST.sessions = []; true`);
      await page.clickAt('#st-past');
      await page.evaluate(`new Promise((r) => { const w = () => document.querySelector('#st-past-menu') ? r() : setTimeout(w, 30); w(); })`);
      assert.equal(await page.evaluate(`document.querySelector('#st-past-menu').innerText.trim()`), lang === 'ru' ? 'Прошлых задач пока нет' : 'No past tasks yet');
    } finally { await page.close(); }
  });
}

test('rename: the name at the top is the field (whole name selected, Enter saves, Esc cancels, empty keeps); the strip\'s Rename opens it', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP());
    const title = `document.querySelector('#st-title')`;
    assert.equal(await page.evaluate(`${title}.classList.contains('st-ttl-can') && ${title}.title`), 'Нажмите, чтобы переименовать');
    await page.clickAt('#st-title');
    const sel = await page.evaluate(`(() => { const i = document.querySelector('#st-title-edit'); const r = i.getBoundingClientRect(); return { focus: document.activeElement === i, value: i.value, from: i.selectionStart, to: i.selectionEnd, w: r.width, hidden: ${title}.hidden }; })()`);
    assert.deepEqual({ ...sel, w: sel.w > 200 }, { focus: true, value: 'Перекрасить кнопки', from: 0, to: 'Перекрасить кнопки'.length, w: true, hidden: true });
    await page.typeText('Кнопки бренда');
    await page.key('Enter');
    assert.equal(await page.evaluate(`${title}.textContent`), 'Кнопки бренда', 'typed over the old name, not before it');
    assert.equal(await page.evaluate(`S.terms[0].custom`), 'Кнопки бренда');
    assert.equal(await page.evaluate(`document.querySelector('#st-title-edit').hidden && !${title}.hidden`), true);
    // Esc: as it was.
    await page.clickAt('#st-title');
    await page.typeText('Что-то другое');
    await page.key('Escape', 'Escape');
    assert.equal(await page.evaluate(`S.terms[0].custom + '|' + ${title}.textContent`), 'Кнопки бренда|Кнопки бренда');
    // Empty: the old name stays.
    await page.clickAt('#st-title');
    await page.key('Backspace', 'Backspace');
    await page.key('Enter');
    assert.equal(await page.evaluate(`S.terms[0].custom`), 'Кнопки бренда');
    // The strip (narrow list): «…» → Rename opens the same field, for that task, and no field in the strip.
    await page.evaluate(`stSetTasksWidth(80, false), ST.menuFor = 't2', stRender(), true`);
    assert.equal(await page.evaluate(`document.querySelector('#studio').classList.contains('st-rail')`), true);
    await page.clickAt('.st-tmenu [data-rename="t2"]');
    const r2 = await page.evaluate(`(() => { const i = document.querySelector('#st-title-edit'); return { cur: ST.current, focus: document.activeElement === i, value: i.value, all: i.selectionEnd - i.selectionStart === i.value.length, inList: !!document.querySelector('#st-task-list input') }; })()`);
    assert.deepEqual(r2, { cur: 't2', focus: true, value: 'Открой мою фигму и сделай сайт', all: true, inList: false });
    await page.typeText('Фигма → сайт');
    await page.key('Enter');
    assert.equal(await page.evaluate(`stTitle(S.terms[1])`), 'Фигма → сайт');
  } finally { await page.close(); }
});

test('the strip: a task without a picture shows its letters; each dot says what it means', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP());
    await page.evaluate(`stSetTasksWidth(80, false); ST.mission.t2 = { status: 'needs', asks: [{ id: 'a', tool: 'Bash', summary: 'ls', answerable: true }] }; stTask(S.terms[0]).seen = false; ST.current = ''; stRender(); true`);
    const m = await page.evaluate(`[...document.querySelectorAll('#st-task-list .st-task')].map((r) => { const ph = r.querySelector('.st-ph'); const b = ph?.getBoundingClientRect(); const d = r.querySelector('.st-dot');
      return { ph: ph?.textContent, w: Math.round(b?.width || 0), dot: d.className.replace('st-dot ', ''), tip: d.title }; })`);
    assert.deepEqual(m, [{ ph: 'ПК', w: 40, dot: 'done', tip: 'Готово — вы ещё не смотрели' }, { ph: 'ОМ', w: 40, dot: 'needs', tip: 'Ждёт вашего ответа' }]);
    // In the wide list: names, no letters.
    await page.evaluate(`stSetTasksWidth(210, false), true`);
    assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.st-ph')).display`), 'none');
  } finally { await page.close(); }
});

// What sits where: the list, the left splitter, the chat, the result.
const LAYOUT = `(() => {
  const q = (s) => { const el = document.querySelector(s); const b = el?.getBoundingClientRect(); return b && getComputedStyle(el).display !== 'none' && b.width ? { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) } : null; };
  return { vw: innerWidth, tasks: q('.st-tasks'), tsplit: q('#st-tsplit'), chat: q('.st-chat'), stage: q('.st-stage'), dock: q('.st-composer'), scroll: document.querySelector('.st-body').scrollWidth - document.querySelector('.st-body').clientWidth };
})()`;
function fits(m, what) {
  assert.ok(m.tasks && m.chat, `${what}: ${js(m)}`);
  assert.ok(m.tsplit, `${what}: the left splitter is there: ${js(m)}`);
  assert.ok(Math.abs(m.tsplit.l + 4 - m.tasks.r) <= 1, `${what}: the splitter on the list's edge: ${js(m)}`);
  assert.ok(m.chat.l >= m.tasks.r - 1 && m.chat.r <= m.vw + 1, `${what}: the chat inside the window: ${js(m)}`);
  assert.ok(m.dock.r <= m.vw + 1, `${what}: the composer inside the window: ${js(m)}`);
  if (m.stage) assert.ok(m.stage.l >= m.chat.r - 1 && m.stage.r <= m.vw + 1 && m.stage.w >= 279, `${what}: the result whole: ${js(m)}`);
  assert.equal(m.scroll, 0, `${what}: nothing scrolls sideways`);
}

for (const w of [1280, 1440, 1728]) {
  test(`columns fit at ${w}px in every task, with widths saved too wide, and the left splitter drags`, { skip }, async () => {
    const page = await open({ width: w });
    try {
      await page.evaluate(`localStorage.setItem('wb.studioTasksWidth', '420'); localStorage.setItem('wb.studioChatWidth', '1500'); true`);
      await page.evaluate(SETUP('ru', `ST.mission.t2 = { status: 'needs', asks: [{ id: 'a', tool: 'Bash', summary: 'x'.repeat(400), answerable: true }] };`));
      for (const id of ['t1', 't2']) {
        await page.evaluate(`ST.current = ${js(id)}; stTaskSwitched(); stRender(); new Promise((r) => setTimeout(() => r(true), 120))`);
        const m = await page.evaluate(LAYOUT);
        fits(m, `${id} at ${w}`);
        assert.ok(m.stage, `${id} at ${w}: the result pane is shown`);
      }
      // Drag the left splitter narrower: the list follows, in this task too.
      const before = (await page.evaluate(LAYOUT)).tasks.w;
      const s = (await page.evaluate(LAYOUT)).tsplit;
      for (const [type, x] of [['mouseMoved', s.l + 4], ['mousePressed', s.l + 4], ['mouseMoved', s.l - 196], ['mouseReleased', s.l - 196]]) {
        await page.send('Input.dispatchMouseEvent', { type, x, y: 300, button: type === 'mouseMoved' && x === s.l + 4 ? 'none' : 'left', buttons: type === 'mouseMoved' && x !== s.l + 4 ? 1 : 0, clickCount: 1 });
      }
      const after = await page.evaluate(LAYOUT);
      assert.ok(after.tasks.w < before - 100, `the list got narrower: ${before} → ${after.tasks.w}`);
      fits(after, `after the drag at ${w}`);
    } finally { await page.close(); }
  });
}

test('beside a site (Studio narrow): the list keeps its width and its splitter, the chat fits whatever it holds', { skip }, async () => {
  const page = await open({ width: 820 });
  try {
    await page.evaluate(`localStorage.setItem('wb.studioTasksWidth', '84'); true`);
    await page.evaluate(SETUP('ru', `HOST.transcripts.s2 = transcript('s2', 'Открой мою фигму ' + 'https://www.figma.com/design/' + 'A'.repeat(300), 'Смотрю');`));
    for (const id of ['t1', 't2']) {
      await page.evaluate(`ST.current = ${js(id)}; stTaskSwitched(); stRender(); new Promise((r) => setTimeout(() => r(true), 120))`);
      const m = await page.evaluate(LAYOUT);
      fits(m, `${id} narrow`);
      assert.equal(m.stage, null, 'the site is the result: no pane');
      assert.ok(m.tasks.w < 100, `the strip stays a strip: ${m.tasks.w}`);
    }
  } finally { await page.close(); }
});

test('hand edits and Claude\'s set_boost share one Boost; the old «Studio · host» Boost folds in; nothing is lost', { skip }, async () => {
  const page = await open();
  try {
    await page.evaluate(SETUP('ru', `
      HOST.boosts['dodopizza.ru'] = [
        { id: 'my', host: 'dodopizza.ru', name: 'My Boost', enabled: true, css: '' },
        { id: 'studio-hand-dodopizza.ru', host: 'dodopizza.ru', name: 'Studio · dodopizza.ru', enabled: true, css: '.btn { background-color: #ff6900 !important; }' }];`));
    await page.evaluate(`(async () => { const k = stTask(S.terms[0]); k.site = 'https://dodopizza.ru/'; await stBoostSnapshot(k, 'dodopizza.ru'); return true; })()`);
    let list = await page.evaluate(`HOST.boosts['dodopizza.ru']`);
    assert.deepEqual(list.map((b) => b.name), ['My Boost'], 'one Boost: the old one folded in');
    assert.match(list[0].css, /\/\* Studio · hand edits \*\/\n\.btn \{ background-color: #ff6900 !important; \}/);
    // A hand change (point and say) adds to it.
    await page.evaluate(`stHand(S.terms[0], stTask(S.terms[0]), [{ sel: '.menu', name: 'Меню' }], { 'padding-top': '24px' }).then(() => true)`);
    list = await page.evaluate(`HOST.boosts['dodopizza.ru']`);
    assert.equal(list.length, 1);
    assert.match(list[0].css, /#ff6900[\s\S]*\.menu \{ padding-top: 24px !important; \}/, 'the earlier hand change stays');
    // What Claude's get_boost shows is that same Boost; Claude's set_boost writes CSS without the block…
    await page.evaluate(`HOST.boosts['dodopizza.ru'][0].css = 'h1 { color: red; }'; true`);
    await page.evaluate(`(() => {
      const k = stTask(S.terms[0]);
      const at = '2026-11-27T10:01:00Z';
      StudioTranscript.feed(k.model, [JSON.stringify({ type: 'assistant', uuid: 'b1', sessionId: 's1', timestamp: at, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'sb1', name: 'mcp__meridian__set_boost', input: { css: 'h1 { color: red; }' } }] } }),
        JSON.stringify({ type: 'user', uuid: 'b2', sessionId: 's1', timestamp: at, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'sb1', content: 'ok' }] } })].join('\\n') + '\\n', { root: S.project.root });
      stOnModel(S.terms[0], k); return true; })()`);
    await page.evaluate(`new Promise((r) => { const w = () => HOST.boosts['dodopizza.ru'][0].css.includes('hand edits') ? r(true) : setTimeout(w, 30); setTimeout(w, 0); })`);
    list = await page.evaluate(`HOST.boosts['dodopizza.ru']`);
    assert.equal(list.length, 1);
    assert.match(list[0].css, /#ff6900[\s\S]*padding-top: 24px[\s\S]*\/\* \/Studio · hand edits \*\/\nh1 \{ color: red; \}/, 'the hand block back, Claude\'s rule kept after it');
    // Claude hears where they are.
    assert.match(await page.evaluate(`stHandPrompt(stTask(S.terms[0]))`), /get_boost[\s\S]*Studio · hand edits/);
  } finally { await page.close(); }
});
