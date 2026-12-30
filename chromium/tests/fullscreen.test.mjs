// macOS full screen: the "exit full screen" hint shows at the top and goes away after a few
// seconds, as in Chrome. It stayed for as long as full screen lasted: the hide timer waited for
// presentation feedback that the WebUI window's full screen never sends.
// Arc in full screen: the sidebar stays as the person left it (shown, or hidden with ⌘S and sliding
// over the page from the left edge); a video (the page's own full screen) covers the whole screen,
// also when the window already is full screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launch, SB, NEEDS_SCREEN } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 'app.$.tabstrip';
const CMD = 1 << 20, CTRL = 1 << 18;
const toggleFullscreen = (b) => b.eval(`${T}.handler_.testKeyPress(3, 'f', ${CTRL | CMD})`);  // ⌃⌘F
const esc = (b) => b.eval(`${T}.handler_.testKeyPress(53, '\\u001b', 0)`);

// Where the sidebar and the page are, in the browser window.
const layout = (b) => b.eval(`(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), y: Math.round(r.y), h: Math.round(r.height) }; };
  const sb = app.shadowRoot.getElementById('sidebar');
  const st = getComputedStyle(sb);
  return {
    mode: app.fullscreenMode_, win: innerWidth, winH: innerHeight, screen: screen.width,
    // The sidebar is seen: laid out, opaque and inside the window.
    sidebarSeen: st.display !== 'none' && Number(st.opacity) > 0.5 && box(sb).w > 0 && box(sb).x >= 0,
    sidebar: box(sb), page: box(app.shadowRoot.querySelector('content-region')),
  };
})()`);

// A page goes full screen only from a focused view, and Chromium counts a view in a window that
// isn't the key window as unfocused; a test window usually isn't (another app is in front), a
// person's window always is. The harness's own --disable-features list comes first: this one wins.
const ARGS = ['--meridian-test-keys', '--disable-features=OptimizationGuideModelDownloading,' +
    'OptimizationGuideOnDeviceModel,RWHVMacHasFocusReturnsFalseForNonKeyWindow'];

// A page with a "video" and a button that puts it full screen (a click: a user gesture).
const VIDEO = 'data:text/html,' + encodeURIComponent('<title>Video</title><body style="margin:0">' +
    '<div id=v style="background:#c33;width:320px;height:180px"></div>' +
    '<button id=go style="position:fixed;left:300px;top:260px;width:200px;height:80px" onclick="v.requestFullscreen()">play</button>');
async function videoFullscreen(b, page) {
  // Loaded, and laid out at the page card's size (a click before that misses).
  await page.waitFor(`document.readyState === 'complete' && !!document.getElementById('go')`);
  const card = (await layout(b)).page.w;
  await page.waitFor(`innerWidth === ${card}`);
  const r = await page.eval(`(() => { const x = go.getBoundingClientRect(); return { x: x.x + x.width / 2, y: x.y + x.height / 2 }; })()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.cdp.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}
// The same value for half a second.
async function settled(b, fn, ok, what, ms = 8000) {
  let last, since = 0;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const v = await fn();
    if (!ok(v)) { since = 0; last = v; continue; }
    if (!since) since = Date.now();
    if (Date.now() - since >= 500) return v;
    last = v;
  }
  assert.fail(`${what}: ${JSON.stringify(last)}`);
}

test('full screen: the exit hint shows, then goes away by itself', { skip: NEEDS_SCREEN }, async () => {
  const b = await launch(['data:text/html,<title>P</title>page'], { args: ['--meridian-test-keys', '--meridian-test-bubbles'] });
  const hint = async () => (await b.eval(`${T}.handler_.testBubbles('').then((r) => r.bubbles)`))
      .includes('SubtleNotificationView');
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval(`${T}.handler_.testCommand(34030)`);  // IDC_FULLSCREEN: macOS's own Space
    let shown = false;
    for (const end = Date.now() + 3000; Date.now() < end && !shown; await sleep(200)) shown = await hint();
    assert.ok(shown, 'the hint shows');
    let gone = false;
    for (const end = Date.now() + 10000; Date.now() < end && !gone; await sleep(250)) gone = !(await hint());
    assert.ok(gone, 'and goes away within 10 s');
    await b.eval(`${T}.handler_.testCommand(34030)`);
    await sleep(1500);
  } finally { await b.close(); }
});

// Where the sidebar ends up, not its slide: with the Mac's screen locked a full screen window draws
// no frames, and a sliding sidebar stays where it started.
const noSlide = (b) => b.eval(`(() => { const s = document.createElement('style');
  s.textContent = '#sidebar { transition: none !important; }'; app.shadowRoot.append(s); })()`);
// The class of the window the close/minimize/zoom buttons are in; empty while they are hidden.
const controls = (b) => b.eval(`${T}.handler_.testWindowState().then((s) => s.controls ?? '')`);
const sidebarKey = (b) => b.eval(`${T}.handler_.testKeyPress(1, 's', ${CMD})`);  // ⌘S

test('full screen keeps the sidebar where it was: shown stays shown beside the page, ⌘S still hides it', { skip: NEEDS_SCREEN }, async () => {
  const b = await launch([VIDEO], { args: ARGS });
  const move = (x, y) => b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    const windowed = await layout(b);
    assert.ok(windowed.sidebarSeen && windowed.page.x > 200, `windowed: the sidebar beside the page: ${JSON.stringify(windowed)}`);
    await move(windowed.win / 2, 300);  // the pointer over the page: at the left edge, a hidden sidebar slides out
    await noSlide(b);

    await toggleFullscreen(b);
    await settled(b, () => layout(b), (l) => l.mode === 'browser' && l.win === l.screen && l.sidebarSeen && l.page.x > 200,
        'full screen: the sidebar still beside the page');

    await sidebarKey(b);
    await settled(b, () => layout(b), (l) => l.mode === 'browser' && !l.sidebarSeen && l.page.x < 20, '⌘S in full screen hides it');
    await sidebarKey(b);
    await settled(b, () => layout(b), (l) => l.mode === 'browser' && l.sidebarSeen && l.page.x > 200, 'and ⌘S brings it back');

    await toggleFullscreen(b);
    const back = await settled(b, () => layout(b), (l) => l.mode === '' && l.sidebarSeen && l.page.x > 200,
        'out of full screen: the sidebar in its place');
    assert.equal(back.win, windowed.win);
  } finally { await b.close(); }
});

test('a sidebar hidden with ⌘S stays hidden in full screen; the left edge slides it over the page; it stays hidden after', { skip: NEEDS_SCREEN }, async () => {
  const b = await launch([VIDEO], { args: ARGS });
  const move = (x, y) => b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    const windowed = await layout(b);
    await move(windowed.win / 2, 300);  // the pointer over the page, not at the edge
    await noSlide(b);
    await sidebarKey(b);
    await settled(b, () => layout(b), (l) => l.mode === '' && !l.sidebarSeen && l.page.x < 20, '⌘S hides the sidebar');
    assert.equal(await controls(b), '', 'windowed, they hide with the sidebar, as in Arc');

    await toggleFullscreen(b);
    const full = await settled(b, () => layout(b), (l) => l.mode === 'browser' && l.win === l.screen && !l.sidebarSeen && l.page.x < 20,
        'full screen: still hidden, the page from the left edge');
    assert.ok(full.page.w > full.win - 40, `the page across the screen: ${JSON.stringify(full)}`);
    // The window's close, minimize and zoom buttons stay for the bar macOS slides down at the top of
    // the screen (with the sidebar hidden they went too, and the bar came down empty).
    if (process.platform === 'darwin') assert.ok((await controls(b)).length, `full screen: the window buttons are there for macOS's top bar`);

    await move(2, 300);
    const peek = await settled(b, () => layout(b), (l) => l.sidebarSeen, 'the left edge brings the sidebar');
    assert.ok(peek.page.x < 20 && peek.page.w > peek.win - 40, `over the page, which stays put: ${JSON.stringify(peek)}`);
    await move(peek.win / 2, 300);
    await settled(b, () => layout(b), (l) => !l.sidebarSeen, 'away from it, it goes');

    await toggleFullscreen(b);
    await settled(b, () => layout(b), (l) => l.mode === '' && !l.sidebarSeen && l.page.x < 20, 'out of full screen: still hidden');
    await settled(b, () => controls(b), (c) => c === '', 'and the window buttons hide again');
    assert.equal(await b.eval(`localStorage.getItem('meridian.sidebarHidden')`), '1');
  } finally { await b.close(); }
});

for (const fromFullscreen of [false, true]) {
  test(`a video full screen covers the whole screen${fromFullscreen ? ' from macOS full screen too' : ''}; Esc goes back`, { skip: NEEDS_SCREEN }, async () => {
    const b = await launch([VIDEO], { args: ARGS });
    try {
      await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
      const page = await b.page('data:text/html');
      if (fromFullscreen) {
        await toggleFullscreen(b);
        await settled(b, () => layout(b), (l) => l.mode === 'browser' && l.win === l.screen, 'macOS full screen');
      }
      await videoFullscreen(b, page);
      const video = await settled(b, () => layout(b), (l) => l.mode === 'tab' && l.win === l.screen && !l.sidebarSeen && l.page.x === 0 && l.page.w === l.win,
          'the video: only the page, edge to edge');
      // Top to bottom too: nothing over it (Windows's top bar went once) and no room kept above it.
      assert.deepEqual([video.page.y, video.page.h], [0, video.winH], 'the page is as tall as the window, from its top');
      assert.equal(await page.eval('innerWidth'), video.win, 'the page is as wide as the screen');
      assert.ok(await page.eval('!!document.fullscreenElement'));

      await esc(b);
      await page.waitFor('!document.fullscreenElement');
      if (fromFullscreen) {
        const l = await settled(b, () => layout(b), (x) => x.mode === 'browser' && x.win === x.screen && x.sidebarSeen && x.page.x > 200,
            'Esc: back to full screen, the sidebar beside the page');
        assert.ok(l.page.x + l.page.w > l.win - 40);
        await toggleFullscreen(b);
      }
      await settled(b, () => layout(b), (l) => l.mode === '' && l.sidebarSeen && l.page.x > 200, 'and to the window with its sidebar');
    } finally { await b.close(); }
  });
}

// Windows, browser full screen (F11): the page from the top of the screen; the top bar waits above
// it and comes down over the page when the pointer rests at the top edge (150 ms), not on a pass,
// not with a button held, not while the page holds the pointer; it goes back up when the pointer
// leaves it, unless its menu is open. Its Maximize button leaves full screen, as in Chrome.
const WIN = { skip: process.platform !== 'win32' ? 'Windows only' : NEEDS_SCREEN };
const bar = (b) => b.eval(`(() => { const e = app.shadowRoot.getElementById('winTopBar'); const r = e.getBoundingClientRect();
  const cap = app.shadowRoot.querySelector('.win-cap[title]'); const c = cap.getBoundingClientRect();
  return { peek: app.hasAttribute('top-peek'), seen: getComputedStyle(e).visibility === 'visible' && r.bottom > 0,
    top: Math.round(r.top), bottom: Math.round(r.bottom), capSeen: getComputedStyle(cap).visibility === 'visible' && c.top >= 0 && c.bottom > 0 };
})()`);
async function browserFullscreen(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await toggleFullscreen(b);
  return settled(b, () => layout(b), (l) => l.mode === 'browser' && l.win === l.screen, 'browser full screen');
}
const mouse = (b, type, x, y, buttons = 0) => b.cdp.send('Input.dispatchMouseEvent',
    { type, x, y, button: type === 'mouseMoved' ? (buttons ? 'left' : 'none') : 'left', buttons, clickCount: 1 });
// The pointer goes up to the top edge on its way, as a person's does, and rests there.
async function toTop(b, x, buttons = 0) {
  for (const y of [200, 60, 20, 1]) { await mouse(b, 'mouseMoved', x, y, buttons); await sleep(16); }
}

test('Windows F11: the page from the top, the bar comes down at the top edge and goes back up', WIN, async () => {
  const b = await launch(['data:text/html,<title>P</title><body style="background:%23e4e4e4"><h1>Page</h1>'], { args: ARGS });
  try {
    await mouse(b, 'mouseMoved', 700, 500);
    const full = await browserFullscreen(b);
    // The page from the top of the screen, the gap above it as below it (macOS's full screen too).
    assert.equal(full.page.y, full.winH - full.page.y - full.page.h, `as much room above the page as below: ${JSON.stringify(full)}`);
    assert.ok(full.page.y <= 8, `no room kept for the bar: ${JSON.stringify(full)}`);
    await settled(b, () => bar(b), (x) => !x.peek && !x.seen && x.bottom <= 0, 'the bar is above the screen');
    // Rest at the top edge: it comes down over the page, the page stays where it is.
    await toTop(b, full.win / 2);
    const down = await settled(b, () => bar(b), (x) => x.peek && x.seen && x.top === 0 && x.capSeen, 'the bar came down');
    assert.equal((await layout(b)).page.y, full.page.y, 'over the page: the page does not move');
    assert.ok(down.bottom >= 30, JSON.stringify(down));
    if (process.env.MERIDIAN_SHOTS) {
      for (const value of ['light', 'dark']) {
        await b.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
        await sleep(400);
        await b.screenshot(path.join(process.env.MERIDIAN_SHOTS, `f11-bar-${value}.png`));
      }
      await b.cdp.send('Emulation.setEmulatedMedia', { features: [] });
    }
    // The pointer back on the page: it goes up again.
    await mouse(b, 'mouseMoved', full.win / 2, 500);
    await settled(b, () => bar(b), (x) => !x.peek && !x.seen, 'and goes back up');
    // Without motion, it comes and goes without sliding.
    await b.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await b.eval(`getComputedStyle(app.shadowRoot.getElementById('winTopBar')).transitionDuration`), '0s');
    await b.cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await toggleFullscreen(b);
    const back = await settled(b, () => layout(b), (l) => l.mode === '', 'out of full screen');
    assert.ok(back.page.y > 30, `windowed, the bar takes its room again: ${JSON.stringify(back)}`);
    assert.ok((await bar(b)).seen);
  } finally { await b.close(); }
});

test('Windows F11: a pass over the top edge, or a held button, does not bring the bar', WIN, async () => {
  const b = await launch(['data:text/html,<title>P</title><body style="height:3000px"><h1>Page</h1>'], { args: ARGS });
  try {
    await mouse(b, 'mouseMoved', 700, 500);
    const full = await browserFullscreen(b);
    // On its way somewhere else (a site's own menu at the top): through the edge and away.
    await toTop(b, full.win / 2);
    await sleep(40);
    await mouse(b, 'mouseMoved', full.win / 2, 60);
    await sleep(700);
    assert.equal((await bar(b)).peek, false, 'a pass does not bring it');
    // A selection dragged up to the edge.
    await mouse(b, 'mousePressed', full.win / 2, 400, 1);
    await toTop(b, full.win / 2, 1);
    await sleep(700);
    assert.equal((await bar(b)).peek, false, 'not with the button held');
    await mouse(b, 'mouseReleased', full.win / 2, 1, 0);
  } finally { await b.close(); }
});

test('Windows F11: while the page holds the pointer (a game), the top edge does not bring the bar', WIN, async () => {
  const b = await launch(['data:text/html,<title>Game</title><body style="margin:0;height:100vh;background:%23234"><h1>Game</h1>'], { args: ARGS });
  try {
    await mouse(b, 'mouseMoved', 700, 500);
    const full = await browserFullscreen(b);
    const page = await b.page('data:text/html');
    await mouse(b, 'mousePressed', full.win / 2, 400);
    await mouse(b, 'mouseReleased', full.win / 2, 400);
    const locked = await page.cdp.send('Runtime.evaluate', { userGesture: true, awaitPromise: true, returnByValue: true,
      expression: `document.body.requestPointerLock().then(() => !!document.pointerLockElement, (e) => String(e))` });
    assert.equal(locked.result.value, true, `the page holds the pointer: ${JSON.stringify(locked.result)}`);
    await toTop(b, full.win / 2);
    await sleep(700);
    assert.equal((await bar(b)).peek, false, 'the edge hears nothing');
    await page.eval('document.exitPointerLock()');
  } finally { await b.close(); }
});

test('Windows F11: the bar stays while its menu is open; Maximize leaves full screen, F11 still works', WIN, async () => {
  const b = await launch(['data:text/html,<title>P</title><h1>Page</h1>'], { args: ARGS });
  try {
    await mouse(b, 'mouseMoved', 700, 500);
    const windowed = await layout(b);
    const full = await browserFullscreen(b);
    await toTop(b, full.win / 2);
    await settled(b, () => bar(b), (x) => x.peek && x.seen, 'the bar came down');
    await b.eval(`app.shadowRoot.getElementById('meridianMenuButton').click()`);
    await b.waitFor(`app.$.tabstrip.menuOpen()`);
    await mouse(b, 'mouseMoved', full.win / 2, 600);
    await sleep(1200);
    assert.equal((await bar(b)).peek, true, 'its menu open: it stays');
    await b.eval(`app.shadowRoot.getElementById('meridianMenuButton').click()`);  // the button again closes it
    await b.waitFor(`!app.$.tabstrip.menuOpen()`);
    await settled(b, () => bar(b), (x) => !x.peek, 'the menu closed: it goes back up');
    // Maximize in full screen: says so, and leaves it for the window as it was.
    await toTop(b, full.win / 2);
    await settled(b, () => bar(b), (x) => x.peek && x.capSeen, 'down again');
    assert.equal(await b.eval(`app.shadowRoot.querySelectorAll('.win-cap')[1].title`), 'Exit full screen');
    await b.eval(`app.shadowRoot.querySelectorAll('.win-cap')[1].click()`);
    const back = await settled(b, () => layout(b), (l) => l.mode === '' && l.win === windowed.win, 'Maximize: out of full screen, the window as it was');
    assert.ok(back.page.y > 30);
    assert.equal(await b.eval(`app.shadowRoot.querySelectorAll('.win-cap')[1].title`), 'Maximize');
    await toggleFullscreen(b);
    await settled(b, () => layout(b), (l) => l.mode === 'browser' && l.page.y <= 8, 'F11 again: full screen, the page from the top');
    await toggleFullscreen(b);
  } finally { await b.close(); }
});
