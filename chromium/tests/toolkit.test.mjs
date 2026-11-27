// The designer toolkit (behind meridian.toolkit.enabled / --enable-meridian-toolkit, off by default):
// a portable page script in an isolated world (chrome/browser/meridian/toolkit/). Off: nothing of it
// in pages or menus. On: ⌘⇧X opens its dock, a lens click copies the colour through the browser's
// clipboard, the page menu has its items, stress text lengthens and restores the page's text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, APP } from './harness.mjs';

const MAC = process.platform === 'darwin';
const IDS = { lens: 39730, shot: 39731, png: 39732, images: 39733 };  // IDC_MERIDIAN_TOOLKIT_*
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = `<!doctype html><meta charset="utf-8"><title>Зерно</title>
<style>body{margin:0;font:14px -apple-system,sans-serif;background:#f6eee3;color:#2d2433}
.bt{display:inline-flex;align-items:center;height:40px;padding:0 18px;border-radius:20px;background:#5b3fa8;color:#fff;font-weight:600}
nav{display:flex;gap:20px;padding:20px;width:420px}</style>
<nav><a>Кофе</a><a>Обжарка</a><a>Кофейни</a><a>Доставка</a></nav>
<p id="lead" style="margin:20px">Небольшими партиями, в Москве.</p>
<span class="bt" id="btn" style="margin:20px">Выбрать зёрна</span>`;

async function serve() {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/page` };
}
const rightClick = async (page, x, y) => {
  for (const [type, button] of [['mouseMoved', 'none'], ['mousePressed', 'right'], ['mouseReleased', 'right']]) {
    await page.cdp.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 });
  }
};
const menuIds = async (page, pick, x = 60, y = 60) => {
  fs.rmSync(pick + '.ids', { force: true });
  fs.writeFileSync(pick, 'list');
  await rightClick(page, x, y);
  for (let i = 0; i < 50 && !fs.existsSync(pick + '.ids'); i++) await sleep(100);
  return fs.readFileSync(pick + '.ids', 'utf8').split('\n').filter(Boolean).map(Number);
};
const key = async (page, key, code, modifiers = 0, keyCode = 0) => {
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, modifiers, windowsVirtualKeyCode: keyCode });
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: keyCode });
};
const rect = (page, sel) => page.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);

test('toolkit off: no host element, no menu items', async () => {
  const { server, url } = await serve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-toolkit-off-'));
  const pick = path.join(dir, 'pick');
  const b = await launch([url], { args: ['--meridian-test-keys', `--meridian-test-context-menu-command=@${pick}`] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await key(page, 'X', 'KeyX', MAC ? 4 | 8 : 2 | 8, 88);  // ⌘⇧X / Ctrl+Shift+X
    await sleep(800);
    assert.equal(await page.eval(`!!document.querySelector('meridian-toolkit')`), false, 'no toolkit in the page');
    const ids = await menuIds(page, pick);
    for (const id of Object.values(IDS)) assert.ok(!ids.includes(id), `no toolkit item ${id}: ${ids.join(', ')}`);
    page.close();
  } finally { await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('toolkit on: dock, lens click copies the colour, menu items, stress text restores', async () => {
  const { server, url } = await serve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-toolkit-on-'));
  const pick = path.join(dir, 'pick');
  const saved = MAC ? execFileSync('pbpaste') : null;  // the person's clipboard comes back afterwards
  const b = await launch([url], { args: ['--enable-meridian-toolkit', `--meridian-test-context-menu-command=@${pick}`] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await sleep(500);  // DOMContentLoaded injection
    // ⌘⇧X: the dock (a top-layer host element; its UI is in a closed shadow root).
    await key(page, 'X', 'KeyX', MAC ? 4 | 8 : 2 | 8, 88);
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`);
    // L, then a click on the button: its background goes to the clipboard through the browser.
    await key(page, 'l', 'KeyL', 0, 76);
    const btn = await rect(page, '#btn');
    for (const [type, button] of [['mouseMoved', 'none'], ['mousePressed', 'left'], ['mouseReleased', 'left']]) {
      await page.cdp.send('Input.dispatchMouseEvent', { type, x: btn.x, y: btn.y, button, clickCount: 1 });
    }
    if (MAC) {
      let got = '';
      for (let i = 0; i < 40 && got !== '#5B3FA8'; i++) { await sleep(100); got = execFileSync('pbpaste').toString(); }
      assert.equal(got, '#5B3FA8', 'the lens click copied the colour');
    }
    // The page still didn't get the click (the lens owns the pointer): no navigation, no error.
    await key(page, 'Escape', 'Escape', 0, 27); await key(page, 'Escape', 'Escape', 0, 27);
    // Stress text: the page's text gets longer, Esc brings it back exactly.
    await key(page, 't', 'KeyT', 0, 84);
    await page.waitFor(`document.getElementById('btn').textContent.length > 'Выбрать зёрна'.length`);
    await key(page, 'Escape', 'Escape', 0, 27);
    await page.waitFor(`document.getElementById('btn').textContent === 'Выбрать зёрна'`);
    // The page menu has the toolkit's items; "Images under cursor" runs in the page.
    await page.eval('getSelection().removeAllRanges(), true');
    const ids = await menuIds(page, pick, btn.x, btn.y);
    for (const id of [IDS.lens, IDS.shot, IDS.images]) assert.ok(ids.includes(id), `toolkit item ${id}: ${ids.join(', ')}`);
    // With text selected the menu is the selection's (Copy, Search for…: no page group): the items too, once.
    await page.eval(`getSelection().selectAllChildren(document.getElementById('lead')), true`);
    const lead = await rect(page, '#lead');
    const selected = await menuIds(page, pick, lead.x, lead.y);
    assert.ok(selected.includes(50150), `the selection's menu (IDC_CONTENT_CONTEXT_COPY): ${selected.join(', ')}`);
    for (const id of [IDS.lens, IDS.shot, IDS.images]) assert.equal(selected.filter((x) => x === id).length, 1, `toolkit item ${id} once with a selection: ${selected.join(', ')}`);
    await page.eval('getSelection().removeAllRanges(), true');
    fs.writeFileSync(pick, String(IDS.lens));
    await rightClick(page, btn.x, btn.y);
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`);
    // Synthetic events from the page itself don't drive the toolkit (even with its dock up).
    await key(page, 'Escape', 'Escape', 0, 27); await key(page, 'Escape', 'Escape', 0, 27); await key(page, 'Escape', 'Escape', 0, 27);
    await key(page, 'X', 'KeyX', MAC ? 4 | 8 : 2 | 8, 88);
    await sleep(200);
    await page.eval(`dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true })), true`);
    await sleep(400);
    assert.equal(await page.eval(`document.getElementById('btn').textContent`), 'Выбрать зёрна', 'untrusted keys are ignored');
    page.close();
  } finally {
    if (saved) execFileSync('pbcopy', { input: saved });
    await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The path a person takes, not the test's shortcuts: no --enable-meridian-toolkit (the pref is on in
// the profile, as Settings would set it, or the app is Meridian Beta where it is on by itself), keys
// as real NSEvents through the browser window (b.shortcut), the mouse through the window too (the
// page isn't the keyboard's focus: the address bar is). The owner's beta3 did nothing on exactly
// this path while the tests above (keys typed into the page over DevTools) were green.
test('the real path: ⇧⌘X from the window, ⌥ held while moving, the lens button, the menu acts where clicked', { skip: !MAC && 'real NSEvents are Mac-only' }, async () => {
  const { server, url } = await serve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-toolkit-real-'));
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  if (!/Meridian Beta\.app/.test(APP)) {
    fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { toolkit: { enabled: true } } }));
  }
  const pick = path.join(dir, 'pick');
  const saved = execFileSync('pbpaste');
  const b = await launch([url], { profile, args: ['--meridian-test-keys', `--meridian-test-context-menu-command=@${pick}`] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await sleep(600);
    const host = () => page.eval(`!!document.querySelector('meridian-toolkit')`);
    // Where the page sits in the window: the content region of the browser's own page.
    const region = await b.eval(`(() => { const r = app.$.contentRegion.getBoundingClientRect(); return { x: r.x, y: r.y }; })()`);
    const btn = await rect(page, '#btn');
    const win = { x: region.x + btn.x, y: region.y + btn.y };
    const mouse = (type, x, y, extra = {}) => b.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'none', clickCount: 0, ...extra });
    // The keyboard in the address bar (⌘L), not in the page.
    await b.shortcut(37, 'l');
    await sleep(300);
    // ⇧⌘X as an NSEvent: the dock opens in the page; again: it closes.
    // (The toolkit's core comes into a page that just loaded a moment later: until then the key
    // has nothing to toggle, so the first ⇧⌘X is tried again for a few seconds.)
    for (let i = 0; i < 10 && !(await host()); i++) {
      await b.shortcut(7, 'x', (1 << 20) | (1 << 17));
      for (let j = 0; j < 8 && !(await host()); j++) await sleep(100);
    }
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 5000);
    await b.shortcut(7, 'x', (1 << 20) | (1 << 17));
    await page.waitFor(`!document.querySelector('meridian-toolkit')`, 5000);
    // ⌥ held (the page never gets the key): moving over the page shows the lens; letting go hides it.
    // First Esc closes the address bar's edit popup ⌘L opened: while it is open the page gets no
    // mouse at all (as for a person — the popup is over the page until it closes).
    await b.shortcut(53, '\u001b', 0);
    await sleep(300);
    for (let i = 0; i < 8; i++) { await mouse('mouseMoved', win.x + i * 3, win.y, { modifiers: 1 }); await sleep(60); }
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 3000);
    await mouse('mouseMoved', win.x + 30, win.y);
    await page.waitFor(`!document.querySelector('meridian-toolkit')`, 3000);
    // The lens button by the address (shown because the toolkit is on).
    assert.equal(await b.eval(`!app.shadowRoot.getElementById('designerToolsButton').hidden`), true, 'the lens button shows');
    await b.click(`app.shadowRoot.getElementById('designerToolsButton')`);
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 5000);
    await b.click(`app.shadowRoot.getElementById('designerToolsButton')`);
    await page.waitFor(`!document.querySelector('meridian-toolkit')`, 5000);
    // A real right click on the button through the window; «Линза: этот элемент» picks the BUTTON
    // (not whatever sits at the window's point), so ⌘C copies its colour.
    fs.writeFileSync(pick, String(IDS.lens));
    for (const [type, button] of [['mouseMoved', 'none'], ['mousePressed', 'right'], ['mouseReleased', 'right']]) {
      await b.cdp.send('Input.dispatchMouseEvent', { type, x: win.x, y: win.y, button, clickCount: 1 });
    }
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 5000);
    await page.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await key(page, 'c', 'KeyC', 4, 67);
    let got = '';
    for (let i = 0; i < 40 && got !== '#5B3FA8'; i++) { await sleep(100); got = execFileSync('pbpaste').toString(); }
    assert.equal(got, '#5B3FA8', 'the lens took the right-clicked button');
    page.close();
  } finally {
    execFileSync('pbcopy', { input: saved });
    await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
});
