// Studio in a real Chromium (headless shell): the dock under the chat and the tour «Проведите меня
// по Студии» —
// every step pulses the real button and waits for it; no «Зерно», no Dodo, nothing sent to Claude.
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

async function open(lang = 'ru') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tour-'));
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

const SETUP = (lang) => `(() => {
  ST.on = true; ST.lang = ${js(lang)}; ST.view = 'studio'; ST.persona = 'designer';
  stBuild(); ST.el.hidden = false; document.body.classList.add('studio-on', 'studio-view');
  ST.offered = true; stRender(); return true;
})()`;

// Waits until `cond` (an expression) is truthy in the page.
async function until(page, cond, ms = 8000, what = cond) {
  for (let i = 0; i < ms / 100; i++) { if (await page.evaluate(cond)) return; await sleep(100); }
  throw new Error(`timed out: ${what}\n${await page.evaluate(`JSON.stringify({ step: ST.tour?.step, coach: ST_COACH.sel, notes: (stTourK()?.notes || []).map((n) => n.k + ':' + (n.html || n.text || n.steps?.join('/') || '').slice(0, 60)), toasts })`)}`);
}
const click = (sel) => `(() => { const b = document.querySelector(${js(sel)}); if (!b) return 'none'; if (b.disabled) return 'disabled'; b.click(); return 'ok'; })()`;
const coachOn = (sel) => `ST_COACH.sel === ${js(sel)} && !!document.querySelector(${js(sel)})?.classList.contains('st-coach')`;
const lastNote = `(() => { const n = (stTourK()?.notes || []).filter((x) => x.k === 'c').pop(); return n ? n.html : ''; })()`;

const chrome = findChrome();

for (const lang of ['ru', 'en']) {
  test(`the tour (${lang}): site → Tools → Contrast → Point and say → (Before/After) → System → Save as brand → «Claude can open your Figma» → end; no Remix`, { skip: !chrome && 'no Chromium headless shell' }, async () => {
    const page = await open(lang);
    try {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 560, height: 820, deviceScaleFactor: 1, mobile: false });
      await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
      await until(page, `typeof stTourStart === 'function'`);
      await page.evaluate(SETUP(lang));
      // The chip under the box starts it.
      assert.equal(await page.evaluate(click('#st-chips [data-tour-start]')), 'ok');
      await until(page, `ST.tour?.step === 'site' && !!document.querySelector('#st-feed [data-note-act="tour-site"]')`);
      const picks = await page.evaluate(`[...document.querySelectorAll('#st-feed [data-note-act="tour-site"]')].map((b) => b.textContent.trim())`);
      assert.equal(picks[0], lang === 'ru' ? 'Википедия' : 'Wikipedia');
      assert.ok(picks.some((p) => p === 'news.example.org'), 'an open tab is offered');
      assert.ok(await page.evaluate(`!!document.querySelector('#st-tour-url')`), 'an address field');
      // 1 site → the tools first (no AI)
      await page.evaluate(click('#st-feed [data-note-act="tour-site"]'));
      await until(page, `HOST.site.includes('wikipedia.org') && ${coachOn('#st-resultbar [data-rb="tools"]')}`);
      assert.match(await page.evaluate(lastNote), lang === 'ru' ? /инструмент/ : /designer tools/);
      assert.ok(await page.evaluate(`!document.querySelector('#st-resultbar').hidden`), 'the dock is there');
      const dock = await page.evaluate(`[...document.querySelectorAll('#st-resultbar .st-dock-row [data-rb]')].map((b) => b.dataset.rb)`);
      assert.deepEqual(dock, ['point', 'tools', 'site', 'close'], 'no Remix, no App in the dock');
      // 2 tools → contrast
      await page.evaluate(click('#st-resultbar [data-rb="tools"]'));
      await until(page, coachOn('#st-resultbar [data-rb="tool"][data-tool="contrast"]'));
      await page.evaluate(click('#st-resultbar [data-rb="tool"][data-tool="contrast"]'));
      await until(page, `HOST.calls.some((c) => c.demo === 'tool' && c.name === 'contrast')`);
      // 3 point and say (pointing on, then skipped: saying something starts a real Claude task)
      await until(page, coachOn('#st-resultbar [data-rb="point"]'), 12000);
      assert.match(await page.evaluate(`stTourK().notes.filter((n) => n.k === 'c').at(-2).html`), /2/);
      await page.evaluate(click('#st-resultbar [data-rb="point"]'));
      await until(page, `ST.pointing === true && HOST.calls.some((c) => c.point === 'start')`);
      assert.match(await page.evaluate(`(stTourK().notes.filter((n) => n.k === 'c').pop().hint || '')`), lang === 'ru' ? /крупнее/ : /bigger/);
      await page.evaluate(click('#st-feed [data-note-act="tour-skip"]'));
      // 4 (Before/After only after a change: none here) → system → save as brand
      await until(page, coachOn('#st-resultbar [data-rb="tool"][data-tool="system"]'));
      await page.evaluate(click('#st-resultbar [data-rb="tool"][data-tool="system"]'));
      await until(page, coachOn('#st-resultbar [data-rb="savebrand"]'));
      await page.evaluate(click('#st-resultbar [data-rb="savebrand"]'));
      await until(page, `ST.brand?.colors?.length === 2`);
      assert.ok(await page.evaluate(`HOST.calls.some((c) => c.write === 'brand.json')`));
      // 5 the end: Claude can open your Figma beside Studio; the tools in ordinary tabs
      await until(page, `!!document.querySelector('#st-feed [data-note-act="tour-end"]')`);
      assert.match(await page.evaluate(lastNote), /⇧⌘X|Ctrl\+Shift\+X/);
      assert.match(await page.evaluate(lastNote), /Figma/);
      await page.evaluate(click('#st-feed [data-note-act="tour-end"]'));
      await until(page, `!ST.tour && document.querySelectorAll('#st-feed [data-note-act="tour-try"]').length === 4`);
      // Never «Зерно», coffee, Dodo or a person's name in what the tour said; nothing went to Claude.
      const said = await page.evaluate(`document.querySelector('#st-feed').innerText`);
      assert.doesNotMatch(said, /Зерно|zerno|кофе|coffee|Додо|Dodo/i);
      assert.equal(await page.evaluate(`S.terms.length`), 0);
      // Laid out: nothing wider than the window, the dock inside the chat.
      const over = await page.evaluate(`[...document.querySelectorAll('#studio *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && e.offsetParent && !e.closest('#st-chips')).map((e) => e.className).slice(0, 5)`);
      assert.deepEqual(over, []);
      assert.equal(await page.evaluate(`[...document.querySelectorAll('.st-note-c')].every((n) => n.querySelector('.st-say')) && ST_COACH.sel === ''`), true);
    } finally { await page.close(); }
  });
}

test('each task has its own site beside Studio; switching opens it, pointing goes off; a new task is empty; «Убрать сайт»', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWords === 'function'`);
    await page.evaluate(`(() => {
      S.terms.push({ id: 'a', kind: 'claude', studio: true, custom: 'Википедия' }, { id: 'b', kind: 'claude', studio: true, custom: 'YouTube' });
      ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; stBuild(); ST.el.hidden = false; ST.offered = true;
      stTask(S.terms[0]).site = 'https://ru.wikipedia.org/'; stTask(S.terms[1]).site = 'https://www.youtube.com/';
      ST.current = 'a'; stRender(); return true; })()`);
    const row = (id) => `#st-task-list [data-term="${id}"]`;
    const sites = () => page.evaluate(`HOST.calls.filter((c) => c.type === 'studio-site').map((c) => c.url)`);
    await page.evaluate(`(async () => { await stPoint(true); return true; })()`);
    assert.equal(await page.evaluate(`ST.pointing`), true);
    await page.evaluate(click(row('b')));
    assert.equal((await sites()).at(-1), 'https://www.youtube.com/');
    assert.equal(await page.evaluate(`ST.pointing`), false, 'pointing off on a switch');
    await page.evaluate(click(row('a')));
    assert.equal((await sites()).at(-1), 'https://ru.wikipedia.org/');
    await page.evaluate(click(row('b')));
    assert.equal((await sites()).at(-1), 'https://www.youtube.com/');
    // A new task: no site of its own — the dock is gone and nothing stays beside Studio (item 16).
    await page.evaluate(click('#st-new'));
    assert.equal(await page.evaluate(`document.querySelector('#st-resultbar').hidden`), true);
    assert.equal(await page.evaluate(`HOST.calls.filter((c) => c.point && c.point !== 'site').at(-1)?.point`), 'close', 'the other task\'s page goes');
    assert.match(await page.evaluate(`document.querySelector('.st-hello-beside')?.textContent || ''`), /Figma/);
    // «Убрать сайт» in the dock.
    await page.evaluate(click(row('a')));
    await page.evaluate(click('#st-resultbar [data-rb="close"]'));
    assert.equal(await page.evaluate(`stTask(S.terms[0]).site`), '');
    // Delete with undo, rename in place.
    await page.evaluate(`(() => { stTaskDelete('b'); return true; })()`);
    assert.equal(await page.evaluate(`stTerms().length`), 1);
    await page.evaluate(click('.st-undo-toast button'));
    assert.equal(await page.evaluate(`stTerms().length`), 2);
  } finally { await page.close(); }
});

test('the bubble shows only the person\'s words and a chip; hand changes, selectors and paste wrappers go only to Claude', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWords === 'function'`);
    const shown = await page.evaluate(`(() => {
      S.terms.push({ id: 'a', kind: 'claude', studio: true, custom: 'YouTube' });
      ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; stBuild(); ST.el.hidden = false; ST.offered = true; ST.current = 'a';
      const k = stTask(S.terms[0]); k.site = 'https://www.youtube.com/';
      k.handNotes = [{ who: 'div:nth-of-type(5) > ytd-rich-item-renderer', what: ['цвет #000000'], sels: ['div:nth-of-type(5) > ytd-rich-item-renderer'] }];
      let typed = '';
      window.stType = (t, text) => { typed = text; };
      stSend(S.terms[0], 'Сделай карточки крупнее');
      const at = '2026-11-29T20:00:00Z';
      const line = JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 's1', timestamp: at, message: { role: 'user', content: '<pasted_content id="d0ef">' + typed + '</pasted_content id="d0ef">' } });
      StudioTranscript.feed(k.model, line + '\\n', { root: '/x' });
      stRender();
      const b = document.querySelector('#st-feed .st-msg-user');
      return { text: b.innerText, typed, chip: b.querySelector('.st-said-chip summary')?.innerText || '' };
    })()`);
    assert.match(shown.typed, /nth-of-type/, 'Claude gets the selectors');
    assert.doesNotMatch(shown.text.split('\n')[0], /nth-of-type|pasted_content|#000000|I changed|поправил/);
    assert.match(shown.text, /^Сделай карточки крупнее/);
    assert.match(shown.chip, /Правки руками: 1 элемент на youtube\.com/);
  } finally { await page.close(); }
});

test('«Телефон рядом» says it opened only when the phone is there; else it says it did not', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  for (const works of [false, true]) {
    const page = await open('ru');
    try {
      await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
      await until(page, `typeof stDemo === 'function'`);
      await page.evaluate(SETUP('ru'));
      await page.evaluate(`(() => { HOST.site = 'https://ru.wikipedia.org/'; HOST.phoneWorks = ${works}; stDemo('phone'); return true; })()`);
      await until(page, `!!document.querySelector('#st-feed [data-demo-act="all"]')`, 12000);
      const text = await page.evaluate(`document.querySelector('#st-feed').innerText`);
      if (works) { assert.doesNotMatch(text, /не открылся/); assert.match(text, /Переключайте iPhone/); }
      else { assert.match(text, /Телефон не открылся/); assert.doesNotMatch(text, /Переключайте iPhone/); }
    } finally { await page.close(); }
  }
});

test('the dock folds into «Инструменты ▸» (never gone without a way back)', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWords === 'function'`);
    await page.evaluate(`(() => {
      S.terms.push({ id: 'a', kind: 'claude', studio: true, custom: 'Задача' });
      ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; stBuild(); ST.el.hidden = false; ST.offered = true;
      stTask(S.terms[0]).site = 'https://ru.wikipedia.org/';
      ST.current = 'a'; stTaskSwitched(); stRender(); return true; })()`);
    await until(page, `!!document.querySelector('#st-resultbar [data-rb="close"]')`);
    // «Убрать сайт»: the dock folds into one button; it (and ⌥⌘K / Ctrl+Alt+K) brings the site back.
    await page.evaluate(click('#st-resultbar [data-rb="close"]'));
    assert.equal(await page.evaluate(`stTask(S.terms[0]).site`), '');
    assert.equal(await page.evaluate(`document.querySelector('#st-resultbar').hidden`), false, 'the dock is still there, folded');
    assert.match(await page.evaluate(`document.querySelector('#st-resultbar [data-rb="reopen"]').innerText`), /Инструменты/);
    await page.evaluate(click('#st-resultbar [data-rb="reopen"]'));
    assert.equal(await page.evaluate(`stTask(S.terms[0]).site`), 'https://ru.wikipedia.org/');
    assert.ok(await page.evaluate(`!!document.querySelector('#st-resultbar [data-rb="tools"]')`), 'the whole dock is back');
    await page.evaluate(click('#st-resultbar [data-rb="close"]'));
    await page.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', altKey: true, metaKey: isMac, ctrlKey: !isMac, bubbles: true })); return true; })()`);
    assert.equal(await page.evaluate(`stTask(S.terms[0]).site`), 'https://ru.wikipedia.org/');
  } finally { await page.close(); }
});

// Items 16, 3, 17–18, P1: beside Studio is what the task works on; the app as a card with its frame;
// files open in a viewer; a first message that got no answer says so.
test('beside Studio follows the task (Figma → the app it runs), the app card switches phone/full width, files open, a silent start says so', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 820, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWords === 'function'`);
    await page.evaluate(`(() => {
      S.terms.push({ id: 'a', kind: 'claude', studio: true, custom: 'Макет в приложение' });
      ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; stBuild(); ST.el.hidden = false; ST.offered = true;
      ST.current = 'a'; stRender(); return true; })()`);
    const L = (o) => JSON.stringify(o);
    const feed = (lines) => page.evaluate(`(() => { const t = S.terms[0]; const k = stTask(t); StudioTranscript.feed(k.model, ${js(lines.map(L).join('\n') + '\n')}, { root: '/tmp/task' }); stOnModel(t, k); stRender(); return true; })()`);
    const u = (uuid, content) => ({ type: 'user', uuid, sessionId: 's', timestamp: '2026-11-30T00:00:00Z', message: { role: 'user', content } });
    const a = (uuid, content) => ({ type: 'assistant', uuid, sessionId: 's', timestamp: '2026-11-30T00:00:01Z', message: { role: 'assistant', model: 'claude-sonnet-4-5', content } });
    const sites = () => page.evaluate(`HOST.calls.filter((c) => c.type === 'studio-site').map((c) => c.url)`);
    // Claude reads the Figma file: Figma beside Studio, and a card «Открыть в Figma».
    await feed([u('p1', 'Сделай из макета в Figma рабочее приложение'), a('a1', [{ type: 'tool_use', id: 't1', name: 'mcp__figma__get_design_context', input: { fileKey: 'AbC123xyz' } }])]);
    assert.equal((await sites()).at(-1), 'https://www.figma.com/design/AbC123xyz/');
    assert.ok(await page.evaluate(`!!document.querySelector('#st-feed [data-place="figma"]')`), 'Открыть в Figma');
    // It runs the app: beside Studio switches to it by itself, in a phone frame (a phone app by default).
    await feed([u('r1', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]), a('a2', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm run dev' } }]), u('r2', [{ type: 'tool_result', tool_use_id: 't2', content: 'Local:   http://localhost:5173/' }])]);
    assert.equal((await sites()).at(-1), 'http://localhost:5173/');
    assert.equal(await page.evaluate(`HOST.calls.filter((c) => c.point === 'close').length`), 1, 'the Figma copy Studio opened goes');
    await until(page, `HOST.calls.some((c) => c.demo === 'tool' && c.name === 'phone')`, 6000, 'the phone frame');
    const card = await page.evaluate(`document.querySelector('#st-feed [data-key="place-app"]')?.innerText || ''`);
    assert.match(card, /Приложение запущено/); assert.match(card, /localhost:5173/);
    assert.equal(await page.evaluate(`document.querySelector('[data-place="phone"]').getAttribute('aria-pressed')`), 'true');
    // «На всю ширину»: the phone toggles off.
    const phones = await page.evaluate(`HOST.calls.filter((c) => c.demo === 'tool' && c.name === 'phone').length`);
    await page.evaluate(click('#st-feed [data-place="full"]'));
    await until(page, `HOST.calls.filter((c) => c.demo === 'tool' && c.name === 'phone').length === ${phones + 1}`);
    assert.equal(await page.evaluate(`document.querySelector('[data-place="full"]').getAttribute('aria-pressed')`), 'true');
    // A page Claude only read (WebFetch) doesn't take the place.
    await feed([a('a3', [{ type: 'tool_use', id: 't3', name: 'WebFetch', input: { url: 'https://docs.example.com/' } }]), u('r3', [{ type: 'tool_result', tool_use_id: 't3', content: 'docs' }])]);
    assert.equal((await sites()).at(-1), 'http://localhost:5173/');
    // Its notes: a clear caption; a click opens them to read, with «Показать в Finder».
    await page.evaluate(`(() => { const k = stTask(S.terms[0]); k.model.files.set('notes.md', { key: 'notes.md', rel: 'notes.md', abs: '/tmp/task/notes.md', created: true, at: Date.now(), image: false, page: false, times: 1 }); k.thumbs.set('notes.md', { sig: 'notes.md|1', lines: [50], text: '# Что сделано\\nЭкран заказа в одну кнопку.' }); stRender(); return true; })()`);
    assert.match(await page.evaluate(`document.querySelector('.st-fc[data-file="notes.md"]')?.innerText || ''`), /Заметки Claude/);
    await page.evaluate(click('.st-fc[data-file="notes.md"]'));
    await until(page, `!!document.querySelector('.st-viewer')`);
    assert.match(await page.evaluate(`document.querySelector('.st-viewer').innerText`), /Экран заказа в одну кнопку/);
    await page.evaluate(click('.st-viewer [data-vw="reveal"]'));
    assert.ok(await page.evaluate(`HOST.calls.some((c) => c.reveal === 'notes.md')`));
    await page.evaluate(click('.st-viewer [data-vw="close"]'));
    assert.equal(await page.evaluate(`!!document.querySelector('.st-viewer')`), false);
    // P1: a new task whose first message got no answer says so and can send it again.
    await page.evaluate(`(() => { S.terms.push({ id: 'b', kind: 'claude', studio: true, custom: 'пинг' }); const k = stTask(S.terms[1]); k.stuck = true; k.firstText = 'пинг'; ST.current = 'b'; stRender(); return true; })()`);
    assert.match(await page.evaluate(`document.querySelector('#st-feed [data-key="stuck"]')?.innerText || ''`), /не ответил/);
    await page.evaluate(click('#st-feed [data-stuck="again"]'));
    assert.ok(await page.evaluate(`HOST.calls.some((c) => c.pty === 'b' && String(c.data).includes('пинг'))`), 'sent again');
    // The model picker: Opus / Sonnet / Haiku, a tick at the current one.
    await page.evaluate(click('#st-model [data-llm-open]'));
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#st-model [data-llm]')].map((b) => b.dataset.llm + ':' + b.getAttribute('aria-checked'))`), ['opus:false', 'sonnet:true', 'haiku:false']);
  } finally { await page.close(); }
});

// Remix cut from 1.5.3: no trace of it in Studio's UI, and every message goes to Claude.
test('no Remix in Studio: not in the dock, not in the examples; words like «в стиле», «приложение», «ремикс» go to Claude', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWords === 'function'`);
    await page.evaluate(SETUP('ru'));
    const shelf = await page.evaluate(`[...document.querySelectorAll('[data-demo]')].map((b) => b.dataset.demo)`);
    assert.ok(shelf.length > 0, 'examples are there');
    assert.ok(!shelf.includes('remix') && !shelf.includes('app'), JSON.stringify(shelf));
    assert.doesNotMatch(await page.evaluate(`document.querySelector('#studio').innerText`), /Ремикс|Remix|Мобильное приложение из сайта/);
    for (const t of ['сделай Википедию в стиле YouTube', 'сделай ремикс', 'сделай мобильное приложение из википедии', 'проверь контраст', 'Открой мою Figma']) {
      assert.equal(await page.evaluate(`stWords(${js(t)})`), false, t);
    }
    // A task with a site: the dock has no Remix and no App.
    await page.evaluate(`(() => { S.terms.push({ id: 'a', kind: 'claude', studio: true, custom: 'x' }); stTask(S.terms[0]).site = 'https://ru.wikipedia.org/'; ST.current = 'a'; stRender(); return true; })()`);
    const dock = await page.evaluate(`[...document.querySelectorAll('#st-resultbar [data-rb]')].map((b) => b.dataset.rb)`);
    assert.ok(dock.includes('point') && !dock.includes('remix') && !dock.includes('app'), JSON.stringify(dock));
  } finally { await page.close(); }
});
