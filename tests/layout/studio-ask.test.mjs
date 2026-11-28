// Studio's permission and question cards, laid out by a real Chromium (headless shell) at three
// widths and with long text: the card is as tall as what it holds (nothing clipped), its stripe is
// not a stray pseudo-element, and the feed shows it whole above the composer, never under it.
// Needs a Chromium headless shell: MERIDIAN_LAYOUT_CHROME, else Playwright's cached one; skips without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const LONG = 'Мне нужно сделать две картинки, чтобы я сравнил их сайд бай сайд: старый логотип и новый, в одном размере, на одном фоне, с подписями под каждой и без лишних отступов вокруг. '.repeat(3);

// A session with a long chat before the card, then the card: a permission (Write) or a question.
const SETUP = (kind) => `(async () => {
  ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.current = 't1';
  stBuild(); ST.el.hidden = false;
  const k = stTask(S.terms[0]);
  const lines = [];
  const at = '2026-11-27T10:00:00Z';
  for (let i = 0; i < 6; i++) {
    lines.push(JSON.stringify({ type: 'user', uuid: 'u' + i, sessionId: 's1', timestamp: at, message: { role: 'user', content: ${JSON.stringify(LONG)} } }));
    lines.push(JSON.stringify({ type: 'assistant', uuid: 'a' + i, sessionId: 's1', timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: ${JSON.stringify(LONG)} }] } }));
  }
  const q = { questions: [{ question: ${JSON.stringify(LONG.slice(0, 160))} + '?', header: 'Картинки', multiSelect: false, options: [
    { label: 'Старый и новый логотип рядом, в одном размере', description: ${JSON.stringify(LONG.slice(0, 120))} },
    { label: 'Две версии баннера' }, { label: 'Что-то другое — опишу сам' }] }] };
  if (${JSON.stringify(kind)} === 'question') lines.push(JSON.stringify({ type: 'assistant', uuid: 'aq', sessionId: 's1', timestamp: at, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: q }] } }));
  StudioTranscript.feed(k.model, lines.join('\\n') + '\\n', { root: S.project.path });
  k.loaded = true;
  ST.mission.t1 = { status: 'needs', asks: [${JSON.stringify(kind)} === 'question'
    ? { id: 'ask-q', tool: 'AskUserQuestion', summary: JSON.stringify(q).slice(0, 2000), answerable: false }
    : { id: 'ask-w', tool: 'Write', summary: '/Users/d/Brand/drafts/' + 'compare-old-and-new-logo-side-by-side-'.repeat(4) + 'final.html', answerable: true, canAlways: true }] };
  stRender();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const n of document.querySelectorAll('.st-in')) n.classList.remove('st-in');
  stRenderFeed(S.terms[0]);
  await new Promise((r) => setTimeout(r, 50));
})()`;

const MEASURE = `(() => {
  const card = document.querySelector('#st-feed .st-ask');
  const feed = document.querySelector('#st-feed').getBoundingClientRect();
  const comp = document.querySelector('.st-composer').getBoundingClientRect();
  const r = card.getBoundingClientRect();
  const out = [];
  for (const d of card.querySelectorAll('*')) {
    const b = d.getBoundingClientRect();
    if (!b.width && !b.height) continue;
    if (b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1) out.push(d.className || d.tagName);
  }
  return { top: r.top, bottom: r.bottom, height: r.height, width: r.width, scrollH: card.scrollHeight, clientH: card.clientHeight,
    feedTop: feed.top, feedBottom: feed.bottom, compTop: comp.top, outside: out, before: getComputedStyle(card, '::before').content,
    shadow: getComputedStyle(card).boxShadow, opts: card.querySelectorAll('.st-opt').length, title: card.querySelector('.st-ask-q').textContent.trim(),
    btns: [...card.querySelectorAll('.st-ask-btns button')].map((b) => b.textContent.trim()) };
})()`;

const chrome = findChrome();
for (const kind of ['permission', 'question']) {
  for (const [w, h] of [[760, 640], [1100, 760], [1600, 900]]) {
    test(`${kind} card at ${w}px: whole, unclipped, above the composer`, { skip: !chrome && 'no Chromium headless shell' }, async () => {
      const page = await open();
      try {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await page.send('Page.enable');
        await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
        for (let i = 0; i < 50 && (await page.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
        await page.evaluate(SETUP(kind));
        const m = await page.evaluate(MEASURE);
        if (process.env.MERIDIAN_LAYOUT_SHOTS) {
          const shot = await page.send('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, `${kind}-${w}.png`), Buffer.from(shot.result.data, 'base64'));
        }
        assert.ok(m.height > 70, `card is a strip: ${m.height}px`);
        assert.ok(m.scrollH <= m.clientH + 1, `card clips its content: ${m.scrollH} > ${m.clientH}`);
        assert.deepEqual(m.outside, [], 'parts of the card stick out of it');
        assert.equal(m.before, 'none', 'a pseudo-element stripe again');
        assert.ok(m.top >= m.feedTop - 1, `card starts above the feed: ${m.top} < ${m.feedTop}`);
        assert.ok(m.bottom <= m.compTop + 1, `card goes under the composer: ${m.bottom} > ${m.compTop}`);
        assert.ok(m.bottom <= m.feedBottom + 1, 'card is cut by the feed');
        if (kind === 'question') {
          assert.equal(m.opts, 3, 'the options are buttons');
          assert.match(m.title, /^Мне нужно сделать две картинки/);
        } else {
          assert.match(m.title, /^Claude хочет создать файл compare-old/);
          assert.deepEqual(m.btns, ['Разрешить', 'Разрешить всегда для этой задачи', 'Нет']);
        }
      } finally { await page.close(); }
    });
  }
}

// A new task in Studio's own folder: no folder talk, the composer with suggestions, one small link to
// the person's own files; a task's menu («Показать в Finder») opens whole on screen.
test('new task: no folder question, the own-files link, the task menu on screen', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
    for (let i = 0; i < 50 && (await page.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
    const m = await page.evaluate(`(async () => {
      ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.current = ''; ST.info = { home: S.project.path };
      S.terms[0].custom = 'Две картинки';
      S.project.root = S.project.path;
      stBuild(); ST.el.hidden = false;
      stRender();
      const own = document.querySelector('#st-own');
      const text = document.querySelector('#studio').innerText;
      ST.menuFor = 't1';
      stRender();
      const menu = document.querySelector('.st-tmenu').getBoundingClientRect();
      return { own: own.hidden ? '' : own.innerText.trim(), chips: document.querySelectorAll('#st-chips .st-chip[data-starter]').length, folderTalk: /Выберите папку|Pick a folder/.test(text),
        menu: document.querySelector('.st-tmenu').innerText.trim(), inView: menu.left >= 0 && menu.right <= innerWidth && menu.bottom <= innerHeight && menu.height > 20,
        sub: document.querySelector('#st-sub').textContent };
    })()`);
    if (process.env.MERIDIAN_LAYOUT_SHOTS) {
      await page.evaluate(`(() => { ST.menuFor = ''; stRender(); return true; })()`);
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, 'new-task.png'), Buffer.from(shot.result.data, 'base64'));
    }
    assert.equal(m.own, 'Работать с моими файлами…');
    assert.ok(m.chips > 0);
    assert.equal(m.folderTalk, false);
    assert.equal(m.menu, 'Показать в Finder');
    assert.equal(m.inView, true);
    assert.equal(m.sub, '', 'no filler caption');
  } finally { await page.close(); }
});

// The task list's splitter (drag, kept, double-click back), and the segmented controls' sliding pill.
test('task list resizes by its splitter; segmented controls slide a pill instead of jumping', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1300, height: 760, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
    for (let i = 0; i < 50 && (await page.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
    await page.evaluate(`(() => { ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.current = 't1'; stBuild(); ST.el.hidden = false; stRender(); return true; })()`);
    const at = await page.evaluate(`(() => { const r = document.querySelector('#st-tsplit').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: document.querySelector('.st-tasks').getBoundingClientRect().width }; })()`);
    assert.ok(Math.abs(at.w - 210) < 2, `starts at 210 (${at.w})`);
    const mouse = (type, x) => page.send('Input.dispatchMouseEvent', { type, x, y: at.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    await mouse('mousePressed', at.x);
    await mouse('mouseMoved', at.x + 90);
    await mouse('mouseReleased', at.x + 90);
    const after = await page.evaluate(`({ w: document.querySelector('.st-tasks').getBoundingClientRect().width, kept: localStorage.getItem('wb.studioTasksWidth') })`);
    assert.ok(Math.abs(after.w - 300) < 3, `dragged to ~300 (${after.w})`);
    assert.equal(after.kept, String(Math.round(after.w)));
    // Not past its bounds.
    await page.evaluate(`stSetTasksWidth(Math.min(ST_TASKS_MAX, 9999), true), true`);
    assert.equal(await page.evaluate(`document.querySelector('.st-tasks').getBoundingClientRect().width`), 420);
    // Double-click: back to 210, nothing kept.
    const at2 = await page.evaluate(`(() => { const r = document.querySelector('#st-tsplit').getBoundingClientRect(); return { x: r.x + r.width / 2 }; })()`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: at2.x, y: at.y, button: 'left', clickCount });
    assert.equal(await page.evaluate(`Math.round(document.querySelector('.st-tasks').getBoundingClientRect().width)`), 210);
    assert.equal(await page.evaluate(`localStorage.getItem('wb.studioTasksWidth')`), null);

    // The pill: one element that moves (transform over 220 ms), under the picked button.
    await sleep(100);
    const pill = await page.evaluate(`(() => { const box = document.querySelector('.st-ctabs .st-seg'); const p = box.querySelector('.st-pill'); const cs = getComputedStyle(p); return { has: !!p, dur: cs.transitionDuration, prop: cs.transitionProperty, x: box.style.getPropertyValue('--pill-x'), on: box.querySelector('button.on').offsetLeft }; })()`);
    assert.equal(pill.has, true);
    assert.match(pill.prop, /transform/);
    assert.match(pill.dur, /0\.22s/);
    assert.equal(pill.x, `${pill.on}px`);
    await page.evaluate(`(() => { const b = [...document.querySelectorAll('.st-ctabs .st-seg button')]; b[0].classList.remove('on'); b[1].classList.add('on'); return true; })()`);
    await sleep(50);
    const moved = await page.evaluate(`(() => { const box = document.querySelector('.st-ctabs .st-seg'); return { x: box.style.getPropertyValue('--pill-x'), on: box.querySelector('button.on').offsetLeft }; })()`);
    assert.equal(moved.x, `${moved.on}px`, 'the pill follows the picked button');
    assert.notEqual(moved.x, pill.x);
    // (No Cards | Task switch any more: one view.)
    assert.equal(await page.evaluate(`!!document.querySelector('.st-viewseg')`), false);
    // The Studio | Workbench switch: one element at the top bar's right edge, with its pill.
    await page.evaluate('(stSwitchInTopbar(), true)');
    assert.equal(await page.evaluate(`!!document.querySelector('#st-switch-dock .st-switch .st-pill') && !document.querySelector('.st-head .st-switch')`), true);
    assert.equal(await page.evaluate(`(() => { const r = document.querySelector('#st-switch-dock .st-switch').getBoundingClientRect(); return Math.round(innerWidth - r.right); })()`), 12);
  } finally { await page.close(); }
});

// Keys on the waiting card: ↵ allows (not while typing in the box), Esc says no; a question's options by number.
test('waiting cards answer keys: ↵ allows, Esc says no, 1–3 pick an option; never while typing', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
    for (let i = 0; i < 50 && (await page.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
    await page.evaluate(SETUP('permission'));
    const key = (k) => page.evaluate(`(() => { document.activeElement?.blur?.(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);
    await page.evaluate(`(() => { window.__answers = []; wb.studioAnswer = async (id, c) => { window.__answers.push(c); return true; }; return true; })()`);
    // Typing in the box: Enter is the box's, not the card's.
    await page.evaluate(`(() => { const i = document.querySelector('#st-input'); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    assert.deepEqual(await page.evaluate('window.__answers'), []);
    await key('Escape');
    await sleep(100);
    assert.deepEqual(await page.evaluate('window.__answers'), ['deny']);
    // A question: «2» picks the second option (one question, one answer: that sends it).
    await page.evaluate(SETUP('question'));
    await page.evaluate(`(() => { window.__answers = []; wb.studioAnswer = async (id, c) => { window.__answers.push(c); return true; }; return true; })()`);
    await key('2');
    await sleep(100);
    const got = await page.evaluate('window.__answers');
    assert.equal(got.length, 1);
    assert.match(got[0], /^answers:/);
    assert.match(got[0], /Две версии баннера/);
  } finally { await page.close(); }
});

// The first-run tour: the site (an open tab), a mood, Remix asked with that mood as its wish, done
// when a «Remix…» Boost appears; «Put the site back» restores the Boosts as they were; Esc ends it.
test('first-run tour: site → mood → Remix with the wish → done; back restores; esc ends', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
    for (let i = 0; i < 50 && (await page.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
    await page.evaluate(`(() => {
      S.terms = []; ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.persona = 'designer'; ST.info = { chosen: true, home: '/x' };
      window.__host = []; window.__restored = null; let remixed = false;
      wb.studioTabs = async () => [{ url: 'https://www.zerno.coffee/', title: 'Зерно', active: true }, { url: 'https://example.org/', title: 'Example', active: false }];
      wb.toHost = (m) => { window.__host.push(m); if (m.type === 'studio-remix') setTimeout(() => { remixed = true; }, 300); };
      wb.studioBoost = async (op, host, list) => { if (op === 'restore') { window.__restored = list; return []; } return remixed ? [{ id: 'r1', name: 'Remix: Спокойнее' }] : []; };
      try { localStorage.removeItem('wb.studioTourDone'); } catch {}
      stBuild(); ST.el.hidden = false; stRender(); return stTourWanted(); })()`).then((wanted) => assert.equal(wanted, true));
    await page.evaluate('stTourStart().then(() => true)');
    const step = () => page.evaluate(`({ cls: document.querySelector('#st-tour')?.className || '', text: document.querySelector('#st-tour')?.innerText || '', url: document.querySelector('#st-tour .st-tour-in')?.value })`);
    let s = await step();
    assert.match(s.cls, /full/);
    assert.match(s.text, /Давайте сразу на вашем сайте/);
    assert.equal(s.url, 'https://www.zerno.coffee/', 'the active tab, filled in');
    await sleep(350);  // (after the fade-in)
    if (process.env.MERIDIAN_LAYOUT_SHOTS) fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, 'tour-1-site.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    // The site: Go → it opens beside Studio; a mood next.
    await page.evaluate(`document.querySelector('#st-tour form[data-tour-form] button').click(), true`);
    s = await step();
    assert.match(s.cls, /coach/);
    assert.match(s.text, /Какое настроение\?/);
    assert.deepEqual(await page.evaluate('window.__host'), [{ type: 'studio-site', url: 'https://www.zerno.coffee/' }]);
    await page.evaluate(`document.querySelector('[data-tour-mood="calm"]').click(), true`);
    s = await step();
    assert.match(s.text, /Ремикс перекрашивает сайт/);
    const remix = (await page.evaluate('window.__host')).find((m) => m.type === 'studio-remix');
    assert.match(remix.wish, /спокойнее/i);
    for (let i = 0; i < 40 && !/Студия ваша/.test((await step()).text); i++) await sleep(100);
    s = await step();
    assert.match(s.text, /Студия ваша/);
    // (The starters are on the welcome behind it, not repeated in the card.)
    assert.equal(await page.evaluate(`document.querySelectorAll('#st-tour .st-idea').length`), 0);
    assert.equal(await page.evaluate(`document.querySelectorAll('#st-chips .st-chip[data-starter]').length`), 3);
    if (process.env.MERIDIAN_LAYOUT_SHOTS) fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, 'tour-4-done.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    // Put the site back: the Boosts as they were (none).
    await page.evaluate(`document.querySelector('[data-tour="back"]').click(), true`);
    assert.deepEqual(await page.evaluate('window.__restored'), []);
    // The card never covers the composer's send or the task list (it sits bottom-left over the canvas).
    const ok = await page.evaluate(`(() => { const t = document.querySelector('#st-tour').getBoundingClientRect(); return t.left >= 0 && t.bottom <= innerHeight && t.width <= 380; })()`);
    assert.equal(ok, true);
    // Esc ends it, once and for all.
    await page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true`);
    assert.equal(await page.evaluate(`!!document.querySelector('#st-tour')`), false);
    assert.equal(await page.evaluate(`localStorage.getItem('wb.studioTourDone')`), '1');
    assert.equal(await page.evaluate('stTourWanted()'), false);
  } finally { await page.close(); }
});

test('«Попробуйте»: the shelf fits the empty table at any width; a toolkit demo tells its story and ends', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open();
  try {
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-ask.html')).href });
    for (let i = 0; i < 50 && (await page.evaluate('typeof stBuild === "function" && document.readyState')) !== 'complete'; i++) await sleep(100);
    const fit = async (w, h) => {
      await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(150);
      return page.evaluate(`(() => { const r = document.querySelector('#st-result').getBoundingClientRect(); const tiles = [...document.querySelectorAll('#st-result .st-demo')];
        return { n: tiles.length, inside: tiles.every((t) => { const b = t.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1 && b.width > 150; }),
          wide: document.querySelector('#st-result').scrollWidth <= document.querySelector('#st-result').clientWidth + 1, feed: !!document.querySelector('#st-feed .st-hello'),
          chips: document.querySelectorAll('#st-chips .st-chip[data-starter]').length }; })()`);
    };
    await page.evaluate(`(() => { ST.on = true; ST.lang = 'ru'; ST.view = 'studio'; ST.current = ''; ST.chosen = true; ST.info = { home: S.project.path }; S.project.root = S.project.path;
      stBuild(); ST.el.hidden = false; stRender(); return true; })()`);
    for (const [w, h] of [[1440, 900], [1180, 800], [1900, 1100]]) {
      const m = await fit(w, h);
      assert.equal(m.n, 6, `${w}: six demos`);
      assert.equal(m.inside, true, `${w}: every tile inside the table`);
      assert.equal(m.wide, true, `${w}: no sideways scroll`);
      assert.equal(m.feed, true);
      assert.equal(m.chips, 3);
      if (process.env.MERIDIAN_LAYOUT_SHOTS) fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, `shelf-${w}.png`), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    }
    // A demo: the example opens beside (studio-site, a file:// page), the tool runs on it, the chat tells what happened.
    await page.evaluate(`(() => { window.__demo = []; window.__host = [];
      wb.studioDemo = async (op, name) => { window.__demo.push([op, name]); return op === 'example' ? '/App/Resources/workbench/examples/zerno.html' : true; };
      wb.studioPoint = async (op) => (op === 'site' ? { open: window.__host.length > 0, url: 'file:///App/Resources/workbench/examples/zerno.html' } : true);
      wb.toHost = (m) => { window.__host.push(m); };
      document.querySelector('#st-result .st-demo[data-demo="system"]').click(); return true; })()`);
    for (let i = 0; i < 60 && !(await page.evaluate(`!!document.querySelector('#st-feed [data-demo-act="all"]')`)); i++) await sleep(100);
    const d = await page.evaluate(`({ text: document.querySelector('#st-feed').innerText, host: window.__host, demo: window.__demo, shelf: !!document.querySelector('#st-result .st-shelf'), chips: document.querySelectorAll('#st-chips .st-chip[data-starter]').length })`);
    assert.match(d.text, /Забрать систему сайта/);
    assert.match(d.text, /⇧⌘X, потом G/);
    assert.deepEqual(d.host, [{ type: 'studio-site', url: 'file:///App/Resources/workbench/examples/zerno.html' }]);
    assert.deepEqual(d.demo.at(-1), ['tool', 'system']);
    assert.equal(d.shelf, false, 'the shelf steps aside while a demo runs');
    assert.equal(d.chips, 0);
    if (process.env.MERIDIAN_LAYOUT_SHOTS) fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, 'demo-system.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    // Remix says what it spends and waits for «Смешать».
    await page.evaluate(`document.querySelector('#st-feed [data-demo-act="all"]').click(), document.querySelector('#st-result .st-demo[data-demo="remix"]').click(), true`);
    await sleep(100);
    const r = await page.evaluate(`({ text: document.querySelector('#st-feed').innerText, go: !!document.querySelector('[data-demo-act="remix-go"]'), remix: window.__host.filter((m) => m.type === 'studio-remix').length })`);
    assert.match(r.text, /2 запроса, около минуты/);
    assert.equal(r.go, true);
    assert.equal(r.remix, 0, 'nothing spent before «Смешать»');
    // «Все примеры»: the shelf is back.
    await page.evaluate(`document.querySelector('#st-feed [data-demo-act="all"]').click(), true`);
    assert.equal(await page.evaluate(`document.querySelectorAll('#st-result .st-demo').length`), 6);
    // Beside a site (narrow Studio, no table): the same demos as a list under the welcome.
    await page.send('Emulation.setDeviceMetricsOverride', { width: 760, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    const mini = await page.evaluate(`(() => { const rows = [...document.querySelectorAll('#st-feed .st-demo-row')]; const f = document.querySelector('#st-feed').getBoundingClientRect();
      return { n: rows.filter((r) => r.getBoundingClientRect().width > 0).length, inside: rows.every((r) => { const b = r.getBoundingClientRect(); return b.left >= f.left && b.right <= f.right + 1; }), table: getComputedStyle(document.querySelector('#st-result')).display }; })()`);
    assert.deepEqual(mini, { n: 6, inside: true, table: 'none' });
    if (process.env.MERIDIAN_LAYOUT_SHOTS) fs.writeFileSync(path.join(process.env.MERIDIAN_LAYOUT_SHOTS, 'shelf-narrow.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  } finally { await page.close(); }
});
