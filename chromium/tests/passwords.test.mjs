// Passwords in Meridian (the approved mockup, meridian-mockups/passwords.html): a strong password
// suggested under a new-password field, "Save password?" from the key in the address pill that
// says the password stays in Meridian on this computer and not in Google Password Manager, the
// three steps that move passwords to Google by a CSV in Downloads, and Settings › Passwords.
// --meridian-test-passwords=allow answers the system's prompt (Touch ID or the computer's
// password) that comes before a password is shown or exported: tests never bring it up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PW = `app.$.passwords.shadowRoot`;
const SET = `app.$.settings.shadowRoot`;
const MAC = process.platform === 'darwin';

function site() {
  return http.createServer((req, res) => {
    if (req.method === 'POST') req.resume();
    res.writeHead(200, { 'content-type': 'text/html' });
    if (req.url === '/done') {
      res.end('<title>Account created</title><h1>Account created</h1>');
    } else if (req.url === '/signup') {
      res.end(`<title>Set up</title><form action="/done" method="post">
        <input name="u" id="u" autocomplete="username" value="admin">
        <input type="password" name="p" id="p" autocomplete="new-password">
        <input type="password" name="p2" id="p2" autocomplete="new-password">
        <button id="go">Create account</button></form>`);
    } else {
      res.end(`<title>Login</title><form action="/done" method="post">
        <input name="u" id="u" autocomplete="username">
        <input type="password" name="p" id="p" autocomplete="current-password">
        <button id="go">Sign in</button></form>`);
    }
  });
}

async function open(page) {
  const s = site();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://localhost:${s.address().port}/${page}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const downloads = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-dl-')));
  fs.mkdirSync(path.join(profile, 'Default'));
  // No leak check (it asks Google, and the offer waits for it); downloads into a temp folder.
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({
    profile: { password_manager_leak_detection: false },
    download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true },
  }));
  const b = await launch([url], { profile, args: ['--meridian-test-bubbles', '--meridian-test-keys', '--meridian-test-passwords=allow', '--lang=en-US'] });
  const tab = await b.page(url);
  await tab.waitFor(`!!document.getElementById('p')`);
  const done = async () => {
    await b.close(); s.closeAllConnections(); s.close();
    for (const d of [profile, downloads]) fs.rmSync(d, { recursive: true, force: true });
  };
  return { b, tab, url, downloads, done };
}

// Typing like a person (Chromium offers to save only what was typed), then Enter.
async function signIn(tab, user, pass) {
  const type = async (id, text) => {
    await tab.eval(`(document.getElementById('${id}').focus(), true)`);
    await tab.cdp.send('Input.insertText', { text });
  };
  if (user) await type('u', user);
  await type('p', pass);
  await enter(tab);
}

// A real click in the page (a field focused from script gets no suggestion).
async function clickIn(tab, id) {
  const r = await tab.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await tab.cdp.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

async function enter(tab) {
  await tab.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await tab.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
}

// Keys for the suggestion under the field, as real macOS key presses (AppKit, the browser, then
// the page, as a person's): the browser takes them before the page does.
const MAC_KEYS = { ArrowUp: [126, '\uF700'], ArrowDown: [125, '\uF701'], Enter: [36, '\r'] };
const press = (b, key) => b.eval(`app.$.tabstrip.handler_.testKeyPress(${MAC_KEYS[key][0]}, ${JSON.stringify(MAC_KEYS[key][1])}, 0)`);

// A picture of the popup (from the compositor, not the screen), to see it change.
const shotHash = async (b) => {
  const png = await b.eval(`app.$.tabstrip.handler_.testFloatingWindowShot().then((r) => r.pngBase64)`);
  let h = 0; for (let i = 0; i < png.length; i++) h = (h * 31 + png.charCodeAt(i)) | 0;
  return png.length ? h : null;
};
const bubbles = (b) => b.eval(`app.$.tabstrip.handler_.testBubbles('').then((r) => r.bubbles)`);
const toasts = (b) => b.eval(`[...${PW}.querySelectorAll('.toast')].map((t) => t.textContent.replace(/\\s+/g, ' ').trim())`);
const text = (b, sel) => b.eval(`(${sel})?.textContent.replace(/\\s+/g, ' ').trim()`);

test('Passwords: "Save password?" comes from the key in the pill, says where it goes, and Save keeps it in Meridian', async () => {
  const { b, tab, done } = await open('login');
  try {
    await signIn(tab, 'dima', 'correct-horse-7');
    await b.waitFor(`${PW}.querySelector('#bubble')`, 15000);
    // Meridian's own bubble, not Chromium's.
    assert.ok(!(await bubbles(b)).includes('PasswordSaveUpdateView'), 'no Chromium bubble');
    // From the key in the address pill.
    assert.equal(await b.eval(`!app.shadowRoot.querySelector('#passwordKeyButton').hidden`), true);
    const where = await text(b, `${PW}.querySelector('.where')`);
    assert.match(where, MAC ? /Saved in Meridian on this Mac — not in Google Passwords/ : /Saved in Meridian on this computer — not in Google Passwords/);
    assert.match(where, /can’t sync with Google/);
    assert.equal(await text(b, `${PW}.querySelector('.b-val')`), 'localhost');
    assert.equal(await b.eval(`${PW}.querySelector('#username').value`), 'dima');
    // The password hidden, then shown with the eye.
    assert.match(await text(b, `${PW}.querySelector('#password')`), /^•+$/);
    await b.click(`${PW}.querySelector('#eye')`);
    await b.waitFor(`${PW}.querySelector('#password').textContent === 'correct-horse-7'`);
    // Save: a toast, the key stays.
    await b.click(`${PW}.querySelector('#save')`);
    await b.waitFor(`!${PW}.querySelector('#bubble')`);
    await b.waitFor(`[...${PW}.querySelectorAll('.toast')].some((t) => t.textContent.includes('Password saved in Meridian'))`);
    // Show: Settings › Passwords, the new one marked.
    await b.click(`${PW}.querySelector('.t-act')`);
    await b.waitFor(`app.$.settings.open && ${SET}.querySelector('#passwords .prow')`);
    assert.equal(await text(b, `${SET}.querySelector('#passwordsCount')`), '1 password in Meridian');
    assert.match(await text(b, `${SET}.querySelector('#passwords .pw-hero p')`), MAC ? /Only on this Mac/ : /Only on this computer/);
    assert.equal(await text(b, `${SET}.querySelector('.prow .p-site')`), 'localhostnew');
    assert.equal(await text(b, `${SET}.querySelector('.prow .p-user')`), 'dima');
    // The eye shows it (after the system's prompt; the test switch answers it).
    assert.match(await text(b, `${SET}.querySelector('.prow .p-pass')`), /^•+$/);
    await b.click(`${SET}.querySelector('.prow .pw-eye')`);
    await b.waitFor(`${SET}.querySelector('.prow .p-pass').textContent.trim() === 'correct-horse-7'`);
    // Search.
    await b.click(`${SET}.querySelector('#passwordSearch')`);
    await b.eval(`(() => { const i = ${SET}.querySelector('#passwordSearch'); i.value = 'nothing-like-it'; i.dispatchEvent(new Event('input')); })()`);
    await b.waitFor(`${SET}.querySelector('.pw-empty')?.textContent.includes('Nothing found')`);
    tab.close();
  } finally {
    await done();
  }
});

test('Passwords: Not now saves nothing; the key brings the offer back while the page is there', async () => {
  const { b, tab, done } = await open('login');
  try {
    await signIn(tab, 'someone', 'not-saved-123');
    await b.waitFor(`${PW}.querySelector('#bubble')`, 15000);
    // A click elsewhere closes it; the key in the pill opens it again.
    await b.click(`app.$.tabstrip`);
    await b.waitFor(`!${PW}.querySelector('#bubble')`);
    await b.click(`app.shadowRoot.querySelector('#passwordKeyButton')`);
    await b.waitFor(`${PW}.querySelector('#bubble')`);
    await b.click(`${PW}.querySelector('#notNow')`);
    await b.waitFor(`[...${PW}.querySelectorAll('.toast')].some((t) => t.textContent.includes('Password not saved'))`);
    assert.equal(await b.eval(`app.$.tabstrip.handler_.listPasswords().then((r) => r.passwords.length)`), 0);
    tab.close();
  } finally {
    await done();
  }
});

// The keys go in as macOS events (testKeyPress); the suggestion itself is the same everywhere.
test('Passwords: a strong password is suggested under a new-password field, Another one, Use; it is saved as it is used', { skip: !MAC && 'key presses as macOS events' }, async () => {
  const { b, tab, done } = await open('signup');
  try {
    await sleep(1000);
    await clickIn(tab, 'p');
    const shown = async () => (await bubbles(b)).includes('PasswordGenerationPopupViewViews');
    for (let i = 0; i < 50 && !(await shown()); i++) await sleep(100);
    assert.ok(await shown(), `the suggestion shows: ${JSON.stringify(await bubbles(b))}`);
    // "Another one" (the arrow keys reach it, as the mouse does): the popup stays.
    const before = await shotHash(b);
    await press(b, 'ArrowUp');
    await press(b, 'Enter');
    await sleep(300);
    assert.ok(await shown(), 'still there after Another one');
    for (let i = 0; i < 30 && (await shotHash(b)) === before; i++) await sleep(100);
    assert.notEqual(await shotHash(b), before, `another password in the popup (${before})`);
    assert.equal(await tab.eval(`document.getElementById('p').value`), '');
    // Use: both fields filled with the same strong password.
    await press(b, 'ArrowDown');
    await press(b, 'Enter');
    await tab.waitFor(`document.getElementById('p').value.length >= 12`);
    const pass = await tab.eval(`document.getElementById('p').value`);
    assert.equal(await tab.eval(`document.getElementById('p2').value`), pass);
    assert.match(pass, /[A-Z]/); assert.match(pass, /[a-z]/); assert.match(pass, /[0-9]/);
    // Submitted: saved already, so only the toast (no bubble), and the key.
    await tab.eval(`(document.getElementById('go').click(), true)`);
    await b.waitFor(`[...${PW}.querySelectorAll('.toast')].some((t) => t.textContent.includes('Password saved in Meridian'))`, 15000);
    assert.equal(await b.eval(`!!${PW}.querySelector('#bubble')`), false);
    await b.waitFor(`!app.shadowRoot.querySelector('#passwordKeyButton').hidden`);
    const list = await b.eval(`app.$.tabstrip.handler_.listPasswords().then((r) => r.passwords.map((p) => p.username))`);
    assert.deepEqual(list, ['admin']);
    tab.close();
  } finally {
    await done();
  }
});

test('Passwords: Also add to Google Passwords: saved in Meridian, then a CSV, Google’s page, and the file deleted', async () => {
  const { b, tab, downloads, done } = await open('login');
  try {
    await signIn(tab, 'dima', 'to-google-42');
    await b.waitFor(`${PW}.querySelector('#bubble')`, 15000);
    await b.click(`${PW}.querySelector('#alsoGoogle')`);
    await b.waitFor(`${PW}.querySelector('#sheet')`);
    // Saved in Meridian first.
    assert.equal(await b.eval(`app.$.tabstrip.handler_.listPasswords().then((r) => r.passwords.length)`), 1);
    // Step 1: just this password, the default.
    assert.equal(await b.eval(`${PW}.querySelector('#scopeOne').classList.contains('on')`), true);
    assert.equal(await b.eval(`${PW}.querySelector('#step1').classList.contains('current')`), true);
    assert.equal(await b.eval(`${PW}.querySelector('#openGoogle').disabled`), true);
    await b.click(`${PW}.querySelector('#export')`);
    await b.waitFor(`${PW}.querySelector('#path')`);
    const file = path.join(downloads, 'Meridian Passwords.csv');
    assert.ok(fs.existsSync(file), 'the CSV is in Downloads');
    const csv = fs.readFileSync(file, 'utf8');
    assert.match(csv, /^name,url,username,password/);
    assert.match(csv, /dima,to-google-42/);
    assert.equal(csv.trim().split('\n').length, 2, 'one password');
    // Only this user may read it (as Chromium's own export), not the umask's 0644.
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    if (MAC && downloads.startsWith(os.homedir())) assert.match(await text(b, `${PW}.querySelector('#path')`), /^~\//);
    // Step 2: Google's page in a new tab.
    await b.click(`${PW}.querySelector('#openGoogle')`);
    await b.waitFor(`${PW}.querySelector('#step2').classList.contains('done')`);
    await b.waitFor(`[...${'app.$.tabstrip.shadowRoot'}.querySelectorAll('meridian-tab-row')].some((r) => (r.tab.url || '').startsWith('https://passwords.google.com/'))`, 15000);
    // Step 3, then delete the file.
    await b.click(`${PW}.querySelector('#imported')`);
    await b.waitFor(`${PW}.querySelector('#step3').classList.contains('done')`);
    await b.click(`${PW}.querySelector('#deleteFile')`);
    await b.waitFor(`${PW}.querySelector('.warn .done-line')`);
    assert.ok(!fs.existsSync(file), 'the CSV is gone');
    await b.click(`${PW}.querySelector('#sheetDone')`);
    await b.waitFor(`!${PW}.querySelector('#sheet')`);
    tab.close();
  } finally {
    await done();
  }
});

test('Passwords: Settings › Passwords › Export for Google Passwords takes all of them', async () => {
  const { b, tab, downloads, done } = await open('login');
  try {
    await signIn(tab, 'first', 'pass-one-11');
    await b.waitFor(`${PW}.querySelector('#bubble')`, 15000);
    await b.click(`${PW}.querySelector('#save')`);
    await b.waitFor(`!${PW}.querySelector('#bubble')`);
    await b.eval(`app.$.settings.show(app.$.tabstrip.spaces(), 'passwords')`);
    await b.waitFor(`${SET}.querySelector('#passwords .prow')`);
    await b.click(`${SET}.querySelector('#exportPasswords')`);
    await b.waitFor(`${PW}.querySelector('#sheet')`);
    // No "Just this password" from Settings: all of them.
    assert.equal(await b.eval(`!!${PW}.querySelector('#scopeOne')`), false);
    assert.equal(await text(b, `${PW}.querySelector('#scopeAll .r-sub')`), '1 in Meridian');
    await b.click(`${PW}.querySelector('#export')`);
    await b.waitFor(`${PW}.querySelector('#path')`);
    assert.match(fs.readFileSync(path.join(downloads, 'Meridian Passwords.csv'), 'utf8'), /first,pass-one-11/);
    // Esc closes the steps, Settings stays.
    await b.key('Escape');
    await b.waitFor(`!${PW}.querySelector('#sheet')`);
    tab.close();
  } finally {
    await done();
  }
});
