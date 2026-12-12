// Agents in the background (1.7.2). Workbench chats go on in the session host after Meridian quits
// (workbench_sessions.test.mjs); now quitting while they work asks first, in the window: «Агенты
// доделают работу без вас», with the chats, "Stop and quit" and "Quit, keep them working" (Return).
// "Don't ask again" makes the answer the setting (Settings → Workbench "When I quit Meridian"), and
// the setting decides without the sheet. While Meridian is closed the host shows the working chats
// by the clock (the Meridian Agents helper's status item) and says in a notification when one
// finished; the icon goes when nothing works any more. 1.7.0 quit at once: the first test fails there.
//
// A test's Meridian (temp profile) builds the status item's menu and the notifications but puts
// nothing on the screen: the host reports what it would show (its 'U' answer, read here as Meridian
// reads it), and presses menu items as the helper does ('I').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 'app.$.tabstrip';
const ST = 'app.$.settings.shadowRoot';
const SHEET = 'app.shadowRoot.getElementById("agentsQuit")';
const SH = `${SHEET}.shadowRoot`;
const CMD = 1 << 20;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sweep = (profile) => { try { execFileSync('pkill', ['-f', `meridian-session-token=${fs.realpathSync(profile)}`]); } catch {} };
const skip = process.platform !== 'darwin' && 'the status item and the quit sheet are the Mac app\'s';

// The session host's socket and token (session_host.cc SessionSocket, TokenFile).
function socketOf(profile, protocol = 1) {
  const dir = path.join(fs.realpathSync(profile), 'Meridian Sessions');
  const name = `/host-v${protocol}.sock`;
  if (Buffer.byteLength(dir + name) < 104) return dir + name;
  let h = 1469598103934665603n;
  for (const c of Buffer.from(fs.realpathSync(profile))) h = ((h ^ BigInt(c)) * 1099511628211n) & 0xffffffffffffffffn;
  const le = Buffer.alloc(8); le.writeBigUInt64LE(h);
  return `/tmp/meridian-sessions-${process.getuid()}/${le.toString('hex')}${name}`;
}
const frame = (type, body = '') => {
  const b = Buffer.from(body, 'utf8');
  const out = Buffer.alloc(5 + b.length);
  out.writeUInt32LE(b.length + 1, 0); out.write(type, 4, 'latin1'); b.copy(out, 5);
  return out;
};
const fields = (kv) => Object.entries(kv).map(([k, v]) => `${k}=${Buffer.from(v).toString('base64')}\n`).join('');
const parseFields = (body) => Object.fromEntries(body.split('\n').filter(Boolean).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), Buffer.from(l.slice(i + 1), 'base64').toString('utf8')]; }));
// One request to the host, as Meridian makes it: hello with its token, then `type`. The answer's body.
function ask(profile, type, body = '') {
  const token = fs.readFileSync(path.join(fs.realpathSync(profile), 'Meridian Sessions', 'host-v1.token'), 'utf8').trim();
  return new Promise((resolve, reject) => {
    const s = net.createConnection(socketOf(profile));
    let buf = Buffer.alloc(0); let step = 0;
    s.on('connect', () => s.write(frame('H', fields({ token, protocol: '1' }))));
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const n = buf.readUInt32LE(0); const t = String.fromCharCode(buf[4]); const b = buf.subarray(5, 4 + n).toString('utf8');
        buf = buf.subarray(4 + n);
        if (t !== 'O') { s.destroy(); return reject(new Error(`host said ${t}: ${b}`)); }
        if (step++ === 0) { s.write(frame(type, body)); continue; }
        s.end(); resolve(b);
      }
    });
    s.on('error', reject);
    setTimeout(() => { s.destroy(); reject(new Error('host timeout')); }, 5000);
  });
}
const hostStatus = async (profile) => JSON.parse(parseFields(await ask(profile, 'U')).json);
const press = (profile, what) => ask(profile, 'I', fields({ press: what }));
async function waitHost(profile, fn, ms = 15000, show = '') {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) {
    try { last = await hostStatus(profile); if (fn(last)) return last; } catch (e) { last = String(e); }
    await sleep(250);
  }
  throw new Error(`host never got there ${show}: ${JSON.stringify(last, null, 1)}`);
}

async function open(profile, project, extra = []) {
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${project}`, '--meridian-term-host-test', '--meridian-test-keys', ...extra] });
  await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
  let wb = await b.page('chrome://workbench', 4000).catch(() => null);
  if (!wb) {
    await b.eval(`${T}.openUrl('chrome://workbench')`);
    wb = await b.page('chrome://workbench');
  }
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) {
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(project)}`);
  }
  return { b, wb };
}

const type = (wb, i, text) => wb.eval(`(() => { S.terms[${i}].xterm.input(${JSON.stringify(text)}); return true; })()`);

// A chat whose program says it works (OSC 7501, as Claude Code, Codex and others can), named as a
// person names a tab; `doneAfter` seconds later it says it's done. Its shell's pid.
async function workingChat(wb, project, name, doneAfter = 600) {
  const i = await wb.eval('S.terms.length');
  fs.writeFileSync(path.join(project, 'work.sh'),
    `printf '\\033]7501;state=working\\033\\\\'\nsleep "$1"\nprintf '\\033]7501;state=done\\033\\\\'\nsleep 600\n`);
  await wb.eval(`launch('shell').then((t) => !!t)`);
  await wb.waitFor(`S.terms.length === ${i + 1} && !!S.activeTerm`);
  await wb.waitFor(`(() => { const t = S.terms[${i}]; const b = t.xterm.buffer.active; return b.getLine(b.cursorY + b.viewportY)?.translateToString(true).trim().length > 0; })()`, 15000);
  await wb.eval(`(() => { const t = S.terms[${i}]; t.custom = ${JSON.stringify(name)}; syncTermMeta(t); renderTermTabs(); return true; })()`);
  await type(wb, i, `echo PID-$$; sh work.sh ${doneAfter}\r`);
  await wb.waitFor(`(() => { const b = S.terms[${i}].xterm.buffer.active; return Array.from({ length: b.length }, (_, j) => b.getLine(j)?.translateToString(true) || '').join('\\n').match(/PID-\\d+/); })()`, 10000);
  const text = await wb.eval(`(() => { const b = S.terms[${i}].xterm.buffer.active; return Array.from({ length: b.length }, (_, j) => b.getLine(j)?.translateToString(true) || '').join('\\n'); })()`);
  return Number(text.match(/PID-(\d+)/)[1]);
}

const quitKey = (b) => b.eval(`${T}.handler_.testKeyPress(12, 'q', ${CMD})`).catch(() => {});
const returnKey = (b) => b.eval(`${T}.handler_.testKeyPress(36, '\\r', 0)`).catch(() => {});
const exited = (b, ms = 20000) => Promise.race([
  new Promise((r) => (b.proc.exitCode !== null || b.proc.signalCode !== null) ? r(true) : b.proc.once('exit', () => r(true))),
  sleep(ms).then(() => false),
]);
const sheetOpen = (b) => b.eval(`!!${SHEET}?.open`);
// What the sheet shows: its words and its rows.
const sheet = (b) => b.eval(`(() => { const r = ${SH}; return { title: r.getElementById('title').textContent.trim(), body: r.getElementById('body').textContent.trim(), rows: [...r.querySelectorAll('.chat')].map((c) => [c.querySelector('.name').textContent.trim(), c.querySelector('em').textContent.trim(), c.dataset.state]), plus: r.getElementById('plus').textContent.trim(), minus: r.getElementById('minus').textContent.trim(), dont: r.querySelector('.chk span').textContent.trim(), stop: r.getElementById('stopQuit').textContent.trim(), keep: r.getElementById('keepQuit').textContent.trim(), focused: r.activeElement?.id || '' }; })()`);
async function shot(b, name) {
  if (!process.env.MERIDIAN_SHOTS) return;
  await sleep(400);
  const { data } = await b.cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
  fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, name), Buffer.from(data, 'base64'));
}

test('quitting while a chat works asks first; Return keeps it working, by the clock until it finishes', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  let shell = 0;
  let { b, wb } = await open(profile, project);
  try {
    // A vault secret: the chat gets it, and (09.12) shows it again once Meridian takes it back.
    await wb.eval(`window.workbench.vaultSet({ name: 'DEMO_TOKEN', value: 'demo-value-123', scope: 'global' })`);
    shell = await workingChat(wb, project, 'Fix Google sign-in', 14);
    assert.deepEqual(await wb.eval(`S.terms[0].secrets`), ['DEMO_TOKEN']);
    await sleep(1500);  // its report reached Mission Control

    // ⌘Q: the sheet, not a quit.
    await quitKey(b);
    await b.waitFor(`!!${SHEET}?.open`, 10000);
    const s = await sheet(b);
    assert.equal(s.title, 'Your agents will finish without you');
    assert.equal(s.body, 'Meridian looks after your agents’ work: close the browser and they keep going in the background. 1 busy right now.');
    assert.deepEqual(s.rows, [['Fix Google sign-in', 'working', 'working']]);
    assert.equal(s.plus, 'Nothing is lost: agents outlive closing the window, updates, even a browser crash.');
    assert.match(s.minus, /^While they work, they use your plan’s limits/);
    assert.equal(s.dont, 'Don’t ask again (change it in Settings → Workbench)');
    assert.equal(s.stop, 'Stop and quit');
    assert.equal(s.keep, 'Quit, keep them working');
    assert.equal(s.focused, 'keepQuit', 'Return is "Quit, keep them working"');
    assert.equal(b.proc.exitCode, null, 'Meridian is still open while it asks');
    await shot(b, 'agents-quit-sheet.png');

    // Return: Meridian quits, the chat goes on.
    await returnKey(b);
    assert.ok(await exited(b), 'Meridian quit after Return');
    await sleep(1000);
    assert.ok(alive(shell), 'the chat is still running');
    // By the clock: the host shows it (Meridian is gone, the chat works).
    let st = await waitHost(profile, (h) => h.browsers === 0 && h.ack?.shown === true, 15000, '(the icon)');
    assert.equal(st.helper, true, 'the host runs under Meridian Agents, which shows the icon');
    assert.equal(st.ack.title, '1');
    assert.deepEqual(st.ack.items.slice(0, 2), ['Meridian is looking after 1 agent | The browser is closed, the work goes on.', 'Fix Google sign-in\tworking']);
    assert.ok(st.ack.items.includes('Open Meridian'));
    assert.ok(st.ack.items.includes('Stop all agents…'));
    assert.ok(st.ack.items.includes('The icon goes away when the agents finish or you open Meridian.'));
    assert.equal(st.ack.onScreen, false, "a test's Meridian puts nothing on the screen");

    // A row opens Meridian on that chat (with the profile it ran with).
    const id = st.chats.find((c) => c.name === 'Fix Google sign-in').id;
    await press(profile, `row:${id}`);
    st = await waitHost(profile, (h) => h.helperLog.some((l) => l.type === 'opened'));
    const opened = st.helperLog.find((l) => l.type === 'opened');
    assert.match(opened.app, /Meridian\.app$/);
    assert.ok(opened.args.includes(`--meridian-open-chat=${id}`), JSON.stringify(opened.args));
    assert.ok(opened.args.some((a) => a.startsWith('--user-data-dir=')), JSON.stringify(opened.args));

    // It finishes: a notification, and the icon goes by itself.
    st = await waitHost(profile, (h) => h.chats.some((c) => c.state === 'done') && h.ack?.shown === false, 30000, '(done)');
    const note = st.helperLog.find((l) => l.type === 'notified');
    assert.ok(note, 'a notification was made');
    assert.equal(note.title, 'Agent finished: Fix Google sign-in');
    assert.equal(note.button, 'Open');
    assert.ok(alive(shell), 'the chat itself goes on (its program still runs)');
    await b.close();

    // Opened again: the chat is there, and the sheet doesn't come for a chat that only waits.
    ({ b, wb } = await open(profile, project));
    await wb.waitFor('S.terms.length === 1', 15000);
    assert.deepEqual(await wb.eval(`S.terms[0].secrets`), ['DEMO_TOKEN'], 'its vault secrets show again');
    await waitHost(profile, (h) => h.browsers === 1 && h.ack?.shown === false);
  } finally {
    if (shell && alive(shell)) process.kill(shell, 'SIGKILL');
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('Stop and quit ends the chats; "Don\'t ask again" becomes the setting, which then decides without the sheet', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const shells = [];
  let { b, wb } = await open(profile, project);
  try {
    shells.push(await workingChat(wb, project, 'Review PR #214'));
    await sleep(1500);
    // Esc: Meridian stays open.
    await quitKey(b);
    await b.waitFor(`!!${SHEET}?.open`, 10000);
    await b.key('Escape', 'Escape', 27);
    await b.waitFor(`!${SHEET}.open`);
    await sleep(800);
    assert.equal(b.proc.exitCode, null, 'Esc keeps Meridian open');

    // Again: "Don't ask again", then Stop and quit.
    await quitKey(b);
    await b.waitFor(`!!${SHEET}?.open`, 10000);
    await b.click(`${SH}.getElementById('remember')`);
    await b.waitFor(`${SH}.getElementById('remember').checked`);
    await b.click(`${SH}.getElementById('stopQuit')`);
    assert.ok(await exited(b), 'Meridian quit');
    for (let i = 0; i < 50 && alive(shells[0]); i++) await sleep(200);
    assert.equal(alive(shells[0]), false, 'Stop and quit ended the chat');
    await b.close();

    // The answer is the setting now: Settings → Workbench shows "Stop them".
    ({ b, wb } = await open(profile, project));
    assert.equal(await b.eval(`${T}.handler_.getSettings().then((r) => r.settings.agentsOnQuit)`), 'stop');
    await b.eval(`${T}.runCommand(13, 0)`);
    await b.waitFor(`app.$.settings.open && !!${ST}.getElementById('member')`);
    await b.click(`[...${ST}.querySelectorAll('.tab')].find((t) => t.dataset.id === 'ai')`);
    await b.waitFor(`!!${ST}.getElementById('agentsOnQuitRow')`);
    await b.eval(`${ST}.getElementById('agentsOnQuitRow').scrollIntoView({ block: 'center' })`);
    const row = await b.eval(`(() => { const r = ${ST}.getElementById('agentsOnQuitRow'); const toggle = (id) => { const el = ${ST}.getElementById(id); return [el.closest('.row').querySelector('.row-label').textContent.trim(), el.checked]; }; return { label: r.querySelector('.row-label').textContent.trim(), segs: [...r.querySelectorAll('.seg')].map((s) => [s.textContent.trim(), s.classList.contains('on')]), notify: toggle('agentsNotifyClosed'), icon: toggle('agentsMenuIcon') }; })()`);
    assert.equal(row.label, 'When I quit Meridian');
    assert.deepEqual(row.segs, [['Agents keep working', false], ['Ask', false], ['Stop them', true]]);
    assert.deepEqual(row.notify, ['Notify while Meridian is closed', true]);
    assert.deepEqual(row.icon, ['Icon by the clock', true]);
    await shot(b, 'agents-settings.png');
    await b.key('Escape', 'Escape', 27);
    await b.waitFor(`!app.$.settings.open`);

    // "Stop them": ⌘Q ends the working chat without asking.
    shells.push(await workingChat(wb, project, 'Update README'));
    await sleep(1500);
    await quitKey(b);
    assert.ok(await exited(b), 'Meridian quit without the sheet');
    for (let i = 0; i < 50 && alive(shells[1]); i++) await sleep(200);
    assert.equal(alive(shells[1]), false, '"Stop them" ended the chat');
    await b.close();

    // "Agents keep working", picked in Settings: ⌘Q quits at once and the chat goes on.
    ({ b, wb } = await open(profile, project));
    await b.eval(`${T}.runCommand(13, 0)`);
    await b.waitFor(`app.$.settings.open && !!${ST}.getElementById('member')`);
    await b.click(`[...${ST}.querySelectorAll('.tab')].find((t) => t.dataset.id === 'ai')`);
    await b.waitFor(`!!${ST}.getElementById('agentsOnQuit-keep')`);
    await b.eval(`${ST}.getElementById('agentsOnQuitRow').scrollIntoView({ block: 'center' })`);
    await b.click(`${ST}.getElementById('agentsOnQuit-keep')`);
    await b.waitFor(`${T}.handler_.getSettings().then((r) => r.settings.agentsOnQuit === 'keep')`);
    await b.key('Escape', 'Escape', 27);
    await b.waitFor(`!app.$.settings.open`);
    shells.push(await workingChat(wb, project, 'Long job'));
    await sleep(1500);
    await quitKey(b);
    assert.ok(await exited(b), 'Meridian quit without the sheet');
    await sleep(1000);
    assert.ok(alive(shells[2]), '"Agents keep working" kept the chat');
    // By the clock; "Stop all agents…" asks, Cancel keeps them, Stop ends them.
    await waitHost(profile, (h) => h.ack?.shown === true);
    await press(profile, 'stop-all');
    let st = await waitHost(profile, (h) => h.ack?.confirm === true);
    assert.ok(st.ack.items.includes('Stop 1 agent? What it’s done stays, and you can continue the chat later. | [Cancel] | [Stop]'), JSON.stringify(st.ack.items));
    await press(profile, 'stop-cancel');
    await waitHost(profile, (h) => h.ack?.confirm === false && h.ack?.shown === true);
    assert.ok(alive(shells[2]), 'Cancel kept it');
    await press(profile, 'stop-all');
    await waitHost(profile, (h) => h.ack?.confirm === true);
    await press(profile, 'stop-confirm');
    for (let i = 0; i < 50 && alive(shells[2]); i++) await sleep(200);
    assert.equal(alive(shells[2]), false, 'Stop all agents ended it');
  } finally {
    for (const pid of shells) if (pid && alive(pid)) process.kill(pid, 'SIGKILL');
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('no chat working: ⌘Q quits at once, no sheet', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  let shell = 0;
  const { b, wb } = await open(profile, project);
  try {
    // A shell at its prompt: nothing works in it.
    await wb.eval(`launch('shell').then((t) => !!t)`);
    await wb.waitFor('S.terms.length === 1 && !!S.activeTerm');
    await type(wb, 0, 'echo PID-$$\r');
    await wb.waitFor(`(() => { const b = S.terms[0].xterm.buffer.active; return Array.from({ length: b.length }, (_, j) => b.getLine(j)?.translateToString(true) || '').join('\\n').match(/PID-\\d+/); })()`, 15000);
    shell = Number((await wb.eval(`(() => { const b = S.terms[0].xterm.buffer.active; return Array.from({ length: b.length }, (_, j) => b.getLine(j)?.translateToString(true) || '').join('\\n'); })()`)).match(/PID-(\d+)/)[1]);
    let sawSheet = false;
    const watch = setInterval(() => sheetOpen(b).then((v) => { sawSheet ||= v; }).catch(() => {}), 50);
    await quitKey(b);
    const quit = await exited(b);
    clearInterval(watch);
    assert.ok(quit, 'Meridian quit');
    assert.equal(sawSheet, false, 'no sheet');
  } finally {
    if (shell && alive(shell)) process.kill(shell, 'SIGKILL');
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});
