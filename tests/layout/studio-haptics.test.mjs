// Studio's «Было / Стало» wipe in a real Chromium (headless shell): dragging the handle with the
// mouse taps the trackpad (wb.haptic, 'alignment') when it crosses the middle and when it reaches
// an edge — never in a burst (80 ms). The browser side (haptics.h) has its own unit tests.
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
const chrome = findChrome();
const PIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('the wipe: the middle and the edges tap (alignment); a jiggle at the middle never taps faster than every 80 ms', { skip: !chrome && 'no Chromium headless shell' }, async () => {
  const page = await open('ru');
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 820, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: pathToFileURL(path.join(here, 'studio-tour.html')).href });
    await until(page, `typeof stWipeHtml === 'function'`);
    await page.evaluate(SETUP('ru'));
    const box = await page.evaluate(`(() => {
      HOST.taps = [];
      HOST.tapAt = [];
      wb.haptic = (p) => { HOST.taps.push(p); HOST.tapAt.push(performance.now()); };
      const res = document.querySelector('#st-result');
      // The result pane as when a task has two snapshots (shown whatever the layout around it).
      for (let n = res; n && n !== document.body; n = n.parentElement) { n.hidden = false; if (getComputedStyle(n).display === 'none') n.style.display = 'block'; }
      res.innerHTML = stWipeHtml({ src: ${js(PIX)} }, { src: ${js(PIX)} });
      const w = res.querySelector('.st-wipe');
      w.style.cssText += ';position:fixed;left:100px;top:200px;width:400px;height:200px;z-index:99999';
      const r = w.getBoundingClientRect();
      return { x: r.left, y: r.top + r.height / 2, w: r.width, hit: document.elementFromPoint(r.left + 100, r.top + 100)?.closest('.st-wipe') === w };
    })()`);
    assert.ok(box.hit, 'the wipe is under the mouse');
    const mouse = (type, pct) => page.send('Input.dispatchMouseEvent', { type, x: box.x + (box.w * pct) / 100, y: box.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const taps = () => page.evaluate('HOST.taps.slice()');
    // Grab at 25 %: no tap yet (it was at the middle).
    await mouse('mousePressed', 25);
    await sleep(150);
    assert.deepEqual(await taps(), []);
    // Drag on the left: still nothing.
    for (const p of [20, 10, 5]) { await mouse('mouseMoved', p); await sleep(30); }
    assert.deepEqual(await taps(), []);
    // The left edge (and past it): one tap.
    await mouse('mouseMoved', 0); await mouse('mouseMoved', -10);
    await sleep(150);
    assert.deepEqual(await taps(), ['alignment']);
    // Across the middle: one tap.
    for (const p of [20, 40, 60]) { await mouse('mouseMoved', p); }
    await sleep(150);
    assert.deepEqual(await taps(), ['alignment', 'alignment']);
    // A jiggle across the middle (six crossings, as fast as the mouse goes): fewer taps than
    // crossings, and never two within 80 ms.
    for (const p of [45, 55, 45, 55, 45, 55]) { await mouse('mouseMoved', p); }
    await sleep(150);
    const jiggle = (await taps()).length - 2;
    assert.ok(jiggle < 6, `the jiggle tapped ${jiggle} times`);
    const at = await page.evaluate('HOST.tapAt.slice()');
    for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 80, `taps ${Math.round(at[i] - at[i - 1])} ms apart`);
    // The right edge: one tap.
    await mouse('mouseMoved', 100); await mouse('mouseMoved', 110);
    await sleep(150);
    assert.equal((await taps()).length, 2 + jiggle + 1);
    await mouse('mouseReleased', 110);
    assert.ok((await taps()).every((p) => p === 'alignment'));
    assert.equal(await page.evaluate(`document.querySelector('.st-wipe').style.getPropertyValue('--x')`), '100%');
  } finally { await page.close(); }
});
