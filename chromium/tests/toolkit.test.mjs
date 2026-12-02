// The designer toolkit (in every build, no flag): a portable page script in an isolated world
// (chrome/browser/meridian/toolkit/). Since 1.5.7 one Settings switch, «Designer tools»: untouched it is
// on for the developer and designer personas («Кто вы?») and off for everyone else; the tests below
// that use the tools switch it on as a person would. ⌘⇧X opens its dock, a lens click copies the
// colour through the browser's clipboard, the page menu has its items, stress text lengthens and
// restores the page's text. ⌥ shows the lens only while the tools are open; the first lens comes with
// a hint, once per profile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, NEEDS_FRAMES } from './harness.mjs';

const MAC = process.platform === 'darwin';
const IDS = { lens: 39730, shot: 39731, png: 39732, images: 39733 };  // IDC_MERIDIAN_TOOLKIT_*
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Зерно</title>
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
// The editor's picture (in the toolkit's closed shadow root: found through DevTools' DOM).
async function inToolkit(page, selector) {
  await page.cdp.send('DOM.enable');
  const { root } = await page.cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const find = (n) => n.nodeName === 'MERIDIAN-TOOLKIT' ? n : (n.children || []).map(find).find(Boolean) || null;
  const shadow = find(root)?.shadowRoots?.[0];
  if (!shadow) return null;
  const { nodeId } = await page.cdp.send('DOM.querySelector', { nodeId: shadow.nodeId, selector });
  if (!nodeId) return null;
  const { object } = await page.cdp.send('DOM.resolveNode', { nodeId });
  return object?.objectId || null;
}
const callOn = async (page, objectId, fn) => (await page.cdp.send('Runtime.callFunctionOn', { objectId, returnByValue: true, functionDeclaration: fn })).result.value;
// A real click (window mouse events) at the middle of an element of the toolkit.
async function clickIn(page, selector) {
  const id = await inToolkit(page, selector);
  if (!id) return false;
  const p = await callOn(page, id, 'function () { const r = this.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }');
  for (const [type, button] of [['mouseMoved', 'none'], ['mousePressed', 'left'], ['mouseReleased', 'left']]) {
    await page.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button, clickCount: 1 });
  }
  return true;
}
// Settings › «Designer tools», as the switch saves it.
const H = 'app.$.tabstrip.handler_';
const designerTools = (b, on = true) => b.eval(`${H}.getSettings().then(({settings}) => ${H}.setSettings({...settings, designerTools: ${on}})).then(() => true)`);
const rect = (page, sel) => page.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);

test('toolkit on: dock, lens click copies the colour, menu items, stress text restores', async () => {
  const { server, url } = await serve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-toolkit-on-'));
  const pick = path.join(dir, 'pick');
  const saved = MAC ? execFileSync('pbpaste') : null;  // the person's clipboard comes back afterwards
  const b = await launch([url], { args: [`--meridian-test-context-menu-command=@${pick}`] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await designerTools(b);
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

// The path a person takes, not the test's shortcuts: a fresh profile and no switch, keys as real
// NSEvents through the browser window (b.shortcut), the mouse through the window too (the
// page isn't the keyboard's focus: the address bar is). The owner's beta3 did nothing on exactly
// this path while the tests above (keys typed into the page over DevTools) were green.
test('the real path: ⇧⌘X from the window, ⌥ held while moving, the lens button, the menu acts where clicked', { skip: !MAC && 'real NSEvents are Mac-only' }, async () => {
  const { server, url } = await serve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-toolkit-real-'));
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  const pick = path.join(dir, 'pick');
  const saved = execFileSync('pbpaste');
  const b = await launch([url], { profile, args: ['--meridian-test-keys', `--meridian-test-context-menu-command=@${pick}`] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await designerTools(b);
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
    // ⌥ held (the page never gets the key): with the tools closed, moving over the page shows nothing.
    // First Esc closes the address bar's edit popup ⌘L opened: while it is open the page gets no
    // mouse at all (as for a person — the popup is over the page until it closes).
    await b.shortcut(53, '\u001b', 0);
    await sleep(300);
    for (let i = 0; i < 8; i++) { await mouse('mouseMoved', win.x + i * 3, win.y, { modifiers: 1 }); await sleep(60); }
    await sleep(400);
    assert.equal(await host(), false, 'no lens while the tools are closed');
    await mouse('mouseMoved', win.x + 30, win.y);
    // Open (⇧⌘X): ⌥ held while moving shows the lens; letting go of ⌥ hides it, the dock stays.
    await b.shortcut(7, 'x', (1 << 20) | (1 << 17));
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 5000);
    const lensUp = async () => !!(await inToolkit(page, '.loupe'));
    for (let i = 0; i < 8; i++) { await mouse('mouseMoved', win.x + i * 3, win.y, { modifiers: 1 }); await sleep(60); }
    for (let i = 0; i < 30 && !(await lensUp()); i++) await sleep(100);
    assert.ok(await lensUp(), 'the lens while the tools are open');
    await mouse('mouseMoved', win.x + 30, win.y);
    for (let i = 0; i < 30 && (await lensUp()); i++) await sleep(100);
    assert.equal(await lensUp(), false, 'let go of ⌥: the lens goes');
    await b.shortcut(7, 'x', (1 << 20) | (1 << 17));
    await page.waitFor(`!document.querySelector('meridian-toolkit')`, 5000);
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

// Settings › «Designer tools» (1.5.7): untouched it follows «Кто вы?» (developer, designer: on; manager,
// everyday, nobody picked yet: off); switched by hand, it stays as set whatever is picked later. Off:
// no ⇧⌘X, no lens button, no page menu items. ⌥ alone never shows the lens with the tools closed; the
// first lens comes with a hint (what it is, how it goes, where to switch it off), once per profile.
test('Designer tools: off for a fresh profile, on for a designer, a hand-set switch wins; ⌥ only while open; the first lens has a hint once', { skip: !MAC && 'real NSEvents are Mac-only' }, async () => {
  const { server, url } = await serve();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-toolkit-switch-'));
  const pick = path.join(dir, 'pick');
  const b = await launch([url], { args: ['--meridian-test-keys', '--meridian-test-who', '--lang=en-US', `--meridian-test-context-menu-command=@${pick}`] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await sleep(600);
    const on = () => b.eval(`${H}.getSettings().then(({settings}) => settings.designerTools)`);
    const button = () => b.eval(`!app.shadowRoot.getElementById('designerToolsButton').hidden`);
    const host = () => page.eval(`!!document.querySelector('meridian-toolkit')`);
    const shiftCmdX = () => b.eval(`${H}.testKeyPress(7, 'X', ${(1 << 17) | (1 << 20)})`);
    const btn = await rect(page, '#btn');

    // A fresh profile, nobody picked: off. ⇧⌘X does nothing, no button, no page menu items.
    assert.equal(await on(), false, 'off with no persona');
    assert.equal(await button(), false, 'no lens button');
    await shiftCmdX();
    await sleep(1200);
    assert.equal(await host(), false, '⇧⌘X does nothing');
    const ids = await menuIds(page, pick, btn.x, btn.y);
    for (const id of [IDS.lens, IDS.shot, IDS.images]) assert.equal(ids.includes(id), false, `no toolkit item ${id}`);
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });

    // A designer (picked later in «Кто вы?»): on, the button shows.
    await b.eval(`${H}.setStudioPersona('designer', false), true`);
    await b.waitFor(`!app.shadowRoot.getElementById('designerToolsButton').hidden`, 5000);
    assert.equal(await on(), true, 'on for a designer');
    // Switched off by hand: a developer picked afterwards leaves it off.
    await designerTools(b, false);
    await b.waitFor(`app.shadowRoot.getElementById('designerToolsButton').hidden`, 5000);
    await b.eval(`${H}.setStudioPersona('developer', false), true`);
    await sleep(500);
    assert.equal(await on(), false, 'the hand-set switch wins');
    // The switch in Settings › General.
    await b.eval(`app.$.tabstrip.runCommand(13, 0)`);
    const ST = 'app.$.settings.shadowRoot';
    await b.waitFor(`app.$.settings.open && !!${ST}.querySelector('[data-id="general"]')`);
    await b.click(`${ST}.querySelector('[data-id="general"]')`);
    await b.waitFor(`!!${ST}.getElementById('designerTools')`);
    assert.equal(await b.eval(`${ST}.getElementById('designerTools').closest('.row').querySelector('.row-label').textContent.trim()`), 'Designer tools');
    await b.click(`${ST}.getElementById('designerTools')`);
    await b.waitFor(`!app.shadowRoot.getElementById('designerToolsButton').hidden`, 5000);
    assert.equal(await on(), true, 'switched on in Settings');
    await b.eval(`app.$.settings.hide(), true`);

    // ⌥ held with the tools closed: nothing at all.
    await page.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btn.x, y: btn.y, button: 'none' });
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Alt', code: 'AltLeft', modifiers: 1, windowsVirtualKeyCode: 18 });
    await sleep(600);
    await page.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btn.x + 4, y: btn.y, button: 'none', modifiers: 1 });
    await sleep(300);
    assert.equal(await host(), false, 'no lens with the tools closed');
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18 });
    // ⌥⌥ (the latch) with the tools closed: nothing either.
    for (let i = 0; i < 2; i++) await key(page, 'Alt', 'AltLeft', 0, 18);
    await sleep(400);
    assert.equal(await host(), false, '⌥⌥ does nothing with the tools closed');

    // Open: ⌥ held shows the lens, with the hint the first time.
    await shiftCmdX();
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 5000);
    await page.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btn.x, y: btn.y, button: 'none' });
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Alt', code: 'AltLeft', modifiers: 1, windowsVirtualKeyCode: 18 });
    let hint = null;
    for (let i = 0; i < 40 && !hint; i++) { await sleep(100); hint = await inToolkit(page, '.lhint'); }
    assert.ok(await inToolkit(page, '.loupe'), 'the lens while open');
    assert.ok(hint, 'the first lens has its hint');
    const words = await callOn(page, hint, 'function () { return this.textContent; }');
    assert.match(words, /Designer's lens/);
    assert.match(words, /sizes and spacing/i);
    assert.match(words, /Release ⌥/);
    assert.match(words, /⇧⌘X/);
    assert.match(words, /Settings › Designer tools/);
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18 });
    // Closed and opened again (and in a new page): the lens comes without the hint.
    await shiftCmdX();
    await page.waitFor(`!document.querySelector('meridian-toolkit')`, 5000);
    await page.eval('location.reload(), true');
    await page.waitFor(`document.readyState === 'complete'`);
    await sleep(600);
    await shiftCmdX();
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 5000);
    await key(page, 'l', 'KeyL', 0, 76);
    for (let i = 0; i < 20 && !(await inToolkit(page, '.loupe')); i++) await sleep(100);
    await sleep(800);
    assert.equal(await inToolkit(page, '.lhint'), null, 'the hint shows once per profile');

    // Off again in Settings: the open tools close in the page, ⇧⌘X does nothing.
    await designerTools(b, false);
    await page.waitFor(`!document.querySelector('meridian-toolkit')`, 5000);
    await shiftCmdX();
    await sleep(1000);
    assert.equal(await host(), false, '⇧⌘X does nothing once switched off');
  } finally {
    await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
});

// (The page's picture and the phone in sight need new frames: not while the screen is locked.)
test('toolkit on: ⌘⇧2 takes the whole page (sticky header once, bottom bar never); the phone opens beside', { skip: NEEDS_FRAMES }, async () => {
  const { server, url } = await serve();
  const b = await launch([url], { args: [] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    await designerTools(b);
    // A sticky header (magenta), a bar fixed at the bottom (cyan), a page of ~15 screens. Their
    // styles are in a sheet, so anything inline afterwards is the toolkit's.
    await page.eval(`(() => {
      document.head.insertAdjacentHTML('beforeend', '<style>#hdr{position:sticky;top:0;height:120px;background:#ff00ff;z-index:2}#bar{position:fixed;left:0;right:0;bottom:0;height:60px;background:#00ffff}#tall{height:11000px;background:linear-gradient(#f6eee3,#5b3fa8)}</style>');
      document.body.insertAdjacentHTML('afterbegin', '<header id="hdr"></header>');
      document.body.insertAdjacentHTML('beforeend', '<div id="tall"></div><div id="bar"></div>');
      return true; })()`);
    await sleep(500);
    const want = await page.eval(`({ w: document.documentElement.clientWidth, h: document.scrollingElement.scrollHeight })`);
    await page.eval('scrollTo(0, 120), true');
    await key(page, '2', 'Digit2', MAC ? 4 | 8 : 2 | 8, 50);
    let canvas = null;
    for (let i = 0; i < 120 && !canvas; i++) { await sleep(250); canvas = await inToolkit(page, '.editor canvas'); }
    assert.ok(canvas, 'the editor shows the whole page');
    assert.equal(await page.eval('Math.round(scrollY)'), 120, 'the scroll position is restored');
    assert.equal(await page.eval(`[...document.querySelectorAll('*')].filter(e => e.tagName !== 'MERIDIAN-TOOLKIT' && ['position', 'visibility', 'opacity', 'scroll-behavior', 'scrollbar-width'].some(k => e.style.getPropertyValue(k))).length`), 0, 'fixed/sticky changes are undone');
    // Down the picture: the header once, the bottom bar never, the page's own proportions (a
    // picture of repeated screens has the right size but the header again every screen).
    const got = await callOn(page, canvas, `function () {
      const d = this.getContext('2d').getImageData(Math.round(this.width * 0.3), 0, 1, this.height).data;
      const runs = (on) => { let n = 0, was = false; for (let i = 0; i < d.length; i += 4) { const is = on(d[i], d[i + 1], d[i + 2]); if (is && !was) n++; was = is; } return n; };
      return { w: this.width, h: this.height, header: runs((r, g, b) => r > 200 && g < 70 && b > 200), bar: runs((r, g, b) => r < 70 && g > 200 && b > 200) };
    }`);
    assert.equal(got.header, 1, `the sticky header shows once: ${JSON.stringify(got)}`);
    assert.equal(got.bar, 0, `the bottom bar doesn't show: ${JSON.stringify(got)}`);
    assert.ok(Math.abs(got.h / got.w - want.h / want.w) / (want.h / want.w) < 0.03, `the picture has the page's proportions: ${JSON.stringify({ got, want })}`);
    await key(page, 'Escape', 'Escape', 0, 27);
    // The phone: the dock's phone button (a real click), then a second tab with the same URL,
    // emulated as an iPhone (UA, touch, viewport). Its panel is one row: devices, QR, «···», close.
    if (!(await inToolkit(page, '.dock'))) await key(page, 'X', 'KeyX', MAC ? 4 | 8 : 2 | 8, 88);
    for (let i = 0; i < 20 && !(await inToolkit(page, '[data-t="phone"]')); i++) await sleep(150);
    assert.ok(await clickIn(page, '[data-t="phone"]'), 'the dock has the phone');
    const evalIn = (wsUrl, expr) => new Promise((resolve) => {
      const ws = new WebSocket(wsUrl);
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }));
      ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { ws.close(); resolve(d.result?.result?.value); } };
      ws.onerror = () => resolve(undefined);
    });
    let phone = null;
    for (let i = 0; i < 60 && !phone; i++) {
      await sleep(250);
      const list = (await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page' && t.url.startsWith(url));
      for (const t of list) {
        const info = await evalIn(t.webSocketDebuggerUrl, `JSON.stringify({ ua: navigator.userAgent, touch: navigator.maxTouchPoints, w: innerWidth, sw: screen.width, page: document.documentElement.scrollWidth })`);
        if (info && /iPhone/.test(JSON.parse(info).ua)) { phone = JSON.parse(info); break; }
      }
    }
    assert.ok(phone, 'a phone tab with an iPhone user agent');
    assert.equal(phone.touch, 5, 'touch is emulated');
    assert.equal(phone.sw, 393, 'the iPhone 16 Pro screen');
    // The page's nav is 460px wide (420 + padding): on Windows a phone lays the page out that
    // wide (as a phone does with a page wider than its screen); on the Mac at the screen's width.
    assert.ok(phone.w === 393 || phone.w === phone.page, `the iPhone 16 Pro viewport (${phone.w}, page ${phone.page})`);
    const panel = await inToolkit(page, '.dock .dpi');
    assert.ok(panel, 'the phone panel is up');
    assert.deepEqual(await callOn(page, panel, `function () { return [...this.children].map((e) => e.dataset.ph || e.className || e.tagName); }`),
      ['seg', 'qr', 'more', 'close'], 'one quiet row: devices, QR, «···», close');
    page.close();
  } finally { await b.close(); server.close(); }
});
