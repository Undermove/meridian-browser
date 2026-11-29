// Studio 1.5.3 in a real Chromium (headless shell): the dock under the chat, the Remix panel
// «С чем смешать?», words in the chat that do the same, and the tour «Проведите меня по Студии» —
// every step pulses the real button and waits for it; no «Зерно», no Dodo, nothing sent to Claude.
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
  ST.on = true; ST.lang = ${JSON.stringify(lang)}; ST.view = 'studio'; ST.persona = 'designer';
  stBuild(); ST.el.hidden = false; document.body.classList.add('studio-on', 'studio-view');
  ST.offered = true; stRender(); return true;
})()`;

// Waits until `cond` (an expression) is truthy in the page.
async function until(page, cond, ms = 8000, what = cond) {
  for (let i = 0; i < ms / 100; i++) { if (await page.evaluate(cond)) return; await sleep(100); }
  throw new Error(`timed out: ${what}\n${await page.evaluate(`JSON.stringify({ step: ST.tour?.step, coach: ST_COACH.sel, notes: (stTourK()?.notes || []).map((n) => n.k + ':' + (n.html || n.text || n.steps?.join('/') || '').slice(0, 60)), toasts })`)}`);
}
const click = (sel) => `(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'none'; if (b.disabled) return 'disabled'; b.click(); return 'ok'; })()`;
const coachOn = (sel) => `ST_COACH.sel === ${JSON.stringify(sel)} && !!document.querySelector(${JSON.stringify(sel)})?.classList.contains('st-coach')`;
const lastNote = `(() => { const n = (stTourK()?.notes || []).filter((x) => x.k === 'c').pop(); return n ? n.html : ''; })()`;

const chrome = findChrome();

for (const lang of ['ru', 'en']) {
  test(`the tour (${lang}): site → Remix → App → Point and say → Before/After → Tools → Contrast → System → Save as brand → the Brand tab → end`, { skip: !chrome && 'no Chromium headless shell' }, async () => {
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
      assert.ok(picks.includes('news.example.org'), 'an open tab is offered');
      assert.ok(await page.evaluate(`!!document.querySelector('#st-tour-url')`), 'an address field');
      // 1 site
      await page.evaluate(click('#st-feed [data-note-act="tour-site"]'));
      await until(page, `HOST.site.includes('wikipedia.org') && ${coachOn('#st-resultbar [data-rb="remix"]')}`);
      assert.match(await page.evaluate(lastNote), lang === 'ru' ? /Ремикс/ : /Remix/);
      assert.ok(await page.evaluate(`!document.querySelector('#st-resultbar').hidden`), 'the dock is there');
      const dock = await page.evaluate(`[...document.querySelectorAll('#st-resultbar .st-dock-row [data-rb]')].map((b) => b.dataset.rb)`);
      assert.deepEqual(dock, ['remix', 'point', 'tools', 'site']);
      // 2 Remix: the panel, a popular source, «Смешать»
      await page.evaluate(click('#st-resultbar [data-rb="remix"]'));
      await until(page, `!document.querySelector('#st-rxp').hidden && ${coachOn('#st-rx-pop')}`);
      const pop = await page.evaluate(`[...document.querySelectorAll('#st-rx-pop [data-s]')].map((b) => b.dataset.s)`);
      assert.deepEqual(pop, ['youtube', 'apple', 'airbnb', 'spotify', 'notion']);
      await until(page, `!!document.querySelector('#st-rxp [data-rx="tab"]')`, 3000, 'open tabs in the panel');
      assert.equal(await page.evaluate(`document.querySelector('#st-rx-go').disabled`), true);
      await page.evaluate(click('#st-rx-pop [data-s="youtube"]'));
      await until(page, coachOn('#st-rx-go'));
      await page.evaluate(click('#st-rx-go'));
      await until(page, `HOST.calls.some((c) => c.type === 'studio-remix')`);
      const rx = await page.evaluate(`JSON.parse(HOST.calls.find((c) => c.type === 'studio-remix').wish)`);
      assert.deepEqual(rx, { studio: 1, wish: '', popular: ['youtube'], tabs: [], target: 'site' });
      assert.ok(await page.evaluate(`!!document.querySelector('#st-feed .st-steps .st-step')`), 'the mixing steps in the chat');
      // 3 the app
      await until(page, coachOn('#st-resultbar [data-rb="app"]'), 12000);
      await page.evaluate(click('#st-resultbar [data-rb="app"]'));
      await until(page, `HOST.calls.filter((c) => c.type === 'studio-remix').length === 2`);
      assert.equal(await page.evaluate(`JSON.parse(HOST.calls.filter((c) => c.type === 'studio-remix')[1].wish).target`), 'mobile');
      // 4 point and say (pointing on, then skipped: saying something starts a real Claude task)
      await until(page, coachOn('#st-resultbar [data-rb="point"]'), 12000);
      await page.evaluate(click('#st-resultbar [data-rb="point"]'));
      await until(page, `ST.pointing === true && HOST.calls.some((c) => c.point === 'start')`);
      assert.match(await page.evaluate(`(stTourK().notes.filter((n) => n.k === 'c').pop().hint || '')`), lang === 'ru' ? /крупнее/ : /bigger/);
      await page.evaluate(click('#st-feed [data-note-act="tour-skip"]'));
      // 5 Before / After
      await until(page, coachOn('#st-resultbar [data-rb="ba"]'));
      await page.evaluate(click('#st-resultbar [data-rb="ba"]'));
      await until(page, `HOST.calls.some((c) => c.boost === 'restore')`);
      // 6 tools → contrast
      await until(page, coachOn('#st-resultbar [data-rb="tools"]'));
      await page.evaluate(click('#st-resultbar [data-rb="tools"]'));
      await until(page, coachOn('#st-resultbar [data-rb="tool"][data-tool="contrast"]'));
      await page.evaluate(click('#st-resultbar [data-rb="tool"][data-tool="contrast"]'));
      await until(page, `HOST.calls.some((c) => c.demo === 'tool' && c.name === 'contrast')`);
      // 7 system → save as brand → the Brand tab
      await until(page, coachOn('#st-resultbar [data-rb="tool"][data-tool="system"]'));
      assert.match(await page.evaluate(`stTourK().notes.filter((n) => n.k === 'c').at(-2).html`), /2/);
      await page.evaluate(click('#st-resultbar [data-rb="tool"][data-tool="system"]'));
      await until(page, coachOn('#st-resultbar [data-rb="savebrand"]'));
      await page.evaluate(click('#st-resultbar [data-rb="savebrand"]'));
      await until(page, coachOn('.st-ctabs [data-pane="brand"]'));
      assert.equal(await page.evaluate(`ST.brand?.colors?.length`), 2);
      assert.ok(await page.evaluate(`HOST.calls.some((c) => c.write === 'brand.json')`));
      // 8 the end: where Remix and the tools are in ordinary tabs
      await until(page, `!!document.querySelector('#st-feed [data-note-act="tour-end"]')`);
      assert.match(await page.evaluate(lastNote), /⇧⌘X/);
      await page.evaluate(click('#st-feed [data-note-act="tour-end"]'));
      await until(page, `!ST.tour && document.querySelectorAll('#st-feed [data-note-act="tour-try"]').length === 3`);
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

test('words in the chat do what the buttons do; anything else is for Claude', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWords === 'function'`);
    await page.evaluate(SETUP('ru'));
    // «сделай Википедию в стиле YouTube»: Wikipedia opens beside Studio and is mixed with YouTube.
    assert.equal(await page.evaluate(`stWords('сделай Википедию в стиле YouTube')`), true);
    await until(page, `HOST.calls.some((c) => c.type === 'studio-remix')`);
    assert.match(await page.evaluate(`HOST.site`), /ru\.wikipedia\.org/);
    assert.deepEqual(await page.evaluate(`JSON.parse(HOST.calls.find((c) => c.type === 'studio-remix').wish).popular`), ['youtube']);
    await until(page, `!!ST.side?.remix && !ST.rxRun`, 12000);
    assert.equal(await page.evaluate(`stWords('сделай мобильное приложение')`), true);
    await until(page, `HOST.calls.filter((c) => c.type === 'studio-remix').length === 2`);
    await until(page, `!ST.rxRun`, 12000);
    assert.equal(await page.evaluate(`stWords('проверь контраст')`), true);
    assert.ok(await page.evaluate(`HOST.calls.some((c) => c.demo === 'tool' && c.name === 'contrast')`));
    assert.equal(await page.evaluate(`stWords('забери бренд')`), true);
    await until(page, `ST.brand?.colors?.length === 2`);
    // «смешай X и Y»: X opens beside Studio, mixed with Y.
    assert.equal(await page.evaluate(`stWords('смешай github.com и Spotify')`), true);
    await until(page, `HOST.calls.filter((c) => c.type === 'studio-remix').length === 3`);
    assert.match(await page.evaluate(`HOST.site`), /github\.com/);
    assert.equal(await page.evaluate(`stWords('Поменяй цвет кнопки «Купить» на зелёный и сделай шапку плотнее')`), false);
    assert.equal(await page.evaluate(`S.terms.length`), 0);
  } finally { await page.close(); }
});
