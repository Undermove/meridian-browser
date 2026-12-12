// A Workbench terminal and the program in it must agree on the width. Claude Code draws its screen for
// the columns its pty reports; xterm shows that many. When they differ (the pty still at an old width),
// Claude Code's lines break in the middle of words and single letters pile up in a column (07.12, a
// chat reattached after a relaunch at 80 columns in a 124-column terminal). The pty gets xterm's size
// whenever a terminal is shown or attached, and a program that came back gets a redraw (SIGWINCH)
// even when the size is the same.
// A probe stands in for Claude Code: it prints the pty's size on SIGWINCH and on Enter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 'app.$.tabstrip';
const skip = process.platform === 'win32' && 'the probe is a bash script (ConPTY resizes are covered by workbench_terminal)';
const TEXT = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, i) => { const l = b.getLine(i); return (l?.isWrapped ? '' : '\\n') + (l?.translateToString(true) || ''); }).join(''); })()`;
const sweep = (profile) => { try { execFileSync('pkill', ['-f', `meridian-session-token=${fs.realpathSync(profile)}`]); } catch {} };

// The probe: "SIZE-<n>-<cols>-<rows>" each time, numbered, from the pty itself (stty).
const PROBE = `#!/bin/bash
n=0
p() { n=$((n+1)); set -- $(stty size </dev/tty); printf 'SIZE-%s-%s-%s\\n' "$n" "$2" "$1"; }
trap p WINCH
p
while :; do IFS= read -r _ && p; done
`;

function project() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  fs.writeFileSync(path.join(dir, 'probe.sh'), PROBE, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'a file to open\n');
  return dir;
}

async function open(profile, dir, extra = []) {
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${dir}`, '--meridian-test-keys', ...extra] });
  await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
  let wb = await b.page('chrome://workbench', 4000).catch(() => null);
  if (!wb) {
    await b.eval(`${T}.openUrl('chrome://workbench')`);
    wb = await b.page('chrome://workbench');
  }
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) {
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(dir)}`);
  }
  return { b, wb };
}

// A shell tab running the probe; its index in S.terms.
async function probeTab(wb, dir) {
  const i = await wb.eval(`launch('shell').then((t) => S.terms.indexOf(t))`);
  await wb.waitFor(`${TEXT(i)}.trim().length > 0`, 15000);  // the prompt
  await wb.eval(`(() => { S.terms[${i}].xterm.input(${JSON.stringify(`${dir}/probe.sh\r`)}); return true; })()`);
  await wb.waitFor(`/SIZE-1-/.test(${TEXT(i)})`, 15000);
  return i;
}

const lastSize = (text) => {
  const all = [...text.matchAll(/SIZE-(\d+)-(\d+)-(\d+)/g)];
  const m = all[all.length - 1];
  return m ? { n: Number(m[1]), cols: Number(m[2]), rows: Number(m[3]) } : null;
};

// What the pty says its size is now (Enter makes the probe print it), next to xterm's.
async function sizes(wb, i) {
  // Settled: xterm's size the same for a while.
  let prev = '';
  for (let k = 0; k < 20; k++) {
    const now = await wb.eval(`JSON.stringify([S.terms[${i}].xterm.cols, S.terms[${i}].xterm.rows])`);
    if (now === prev) break;
    prev = now;
    await sleep(300);
  }
  await sleep(500);  // a delayed size put back (a redraw) lands by now
  const before = lastSize(await wb.eval(TEXT(i)))?.n || 0;
  await wb.eval(`(() => { window.workbench.ptyWrite(S.terms[${i}].id, '\\r'); return true; })()`);
  await wb.waitFor(`((${lastSize.toString()})(${TEXT(i)})?.n || 0) > ${before}`, 10000);
  const pty = lastSize(await wb.eval(TEXT(i)));
  const xterm = await wb.eval(`({ cols: S.terms[${i}].xterm.cols, rows: S.terms[${i}].xterm.rows })`);
  return { pty: { cols: pty.cols, rows: pty.rows }, xterm };
}
const same = (s, what) => assert.deepEqual(s.pty, s.xterm, `${what}: the pty is ${s.pty.cols}×${s.pty.rows}, xterm shows ${s.xterm.cols}×${s.xterm.rows}`);

async function windowOf(b) {
  const tab = await b.page('chrome://workbench');
  const { windowId } = await tab.cdp.send('Browser.getWindowForTarget');
  return (bounds) => tab.cdp.send('Browser.setWindowBounds', { windowId, bounds });
}

// A real mouse click (CDP, at the element's centre) in the Workbench page.
async function clickIn(p, expr) {
  const r = await p.eval(`(() => { const e = (${expr}).getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2 }; })()`);
  for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await p.cdp.send('Input.dispatchMouseEvent', { type: t, x: r.x, y: r.y, button: t === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}
const termTab = (i) => `document.querySelector('.chat-row[data-term="' + S.terms[${i}].id + '"] .chat-name')`;

// The Workbench's tab closed (its terminals park in the browser or stay in the host), then opened again.
async function reopenWorkbench(b, wb, dir, count = 1) {
  wb.close();
  const list = await (await fetch(`${b.base}/json/list`)).json();
  for (const t of list.filter((x) => x.type === 'page' && x.url.startsWith('chrome://workbench'))) await fetch(`${b.base}/json/close/${t.id}`);
  for (let i = 0; i < 50; i++) {
    const left = (await (await fetch(`${b.base}/json/list`)).json()).filter((x) => x.type === 'page' && x.url.startsWith('chrome://workbench'));
    if (!left.length) break;
    await sleep(100);
  }
  await sleep(1500);
  await b.eval(`${T}.openUrl('chrome://workbench')`);
  const next = await b.page('chrome://workbench');
  await next.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await next.eval('!!S.project'))) {
    await clickIn(next, `document.querySelector('#open-folder')`);
    await next.waitFor(`S.project?.root === ${JSON.stringify(dir)}`);
  }
  await next.waitFor(`S.terms.length === ${count}`, 15000);
  return next;
}

test('a terminal shown again after the window changed in the background, and with the editor opened and closed above it, has the pty at its size', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const dir = project();
  const { b, wb } = await open(profile, dir);
  try {
    const a = await probeTab(wb, dir);
    const c = await probeTab(wb, dir);
    same(await sizes(wb, c), 'a new tab');
    // The other tab in front; the window narrower and lower while this one is hidden.
    await clickIn(wb, termTab(a));
    await wb.waitFor(`S.activeTerm === S.terms[${a}]`);
    const win = await windowOf(b);
    await win({ windowState: 'normal' }).catch(() => {});
    await win({ left: 0, top: 0, width: 1000, height: 700 });
    same(await sizes(wb, a), 'the tab in front after the window changed');
    await clickIn(wb, termTab(c));
    await wb.waitFor(`S.activeTerm === S.terms[${c}]`);
    same(await sizes(wb, c), 'the hidden tab, shown again');
    // The editor above it: a file opened, closed; the terminal hidden and shown with its button.
    await wb.eval(`openFile('notes.txt').then(() => true)`);
    same(await sizes(wb, c), 'with a file open above');
    await clickIn(wb, `document.querySelector('#term-toggle')`);
    await wb.waitFor(`document.querySelector('#term-area').classList.contains('collapsed')`);
    await win({ left: 0, top: 0, width: 1280, height: 860 });
    await sleep(800);
    await clickIn(wb, `document.querySelector('#term-toggle')`);
    await wb.waitFor(`!document.querySelector('#term-area').classList.contains('collapsed')`);
    same(await sizes(wb, c), 'shown again after the window grew while it was hidden');
  } finally {
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Every terminal, the ones behind the one in front too: a hidden one gets output (Claude Code redraws
// itself) and must lay it out at the pty's width.
async function allSame(wb, what) {
  const n = await wb.eval('S.terms.length');
  for (let i = 0; i < n; i++) same(await sizes(wb, i), `${what}, tab ${i + 1} of ${n}${(await wb.eval(`S.activeTerm === S.terms[${i}]`)) ? ' (in front)' : ' (behind)'}`);
}
// A program that came back is told to redraw (SIGWINCH) at xterm's size, even if the size is the same:
// after the marker the browser writes, the probe printed its size again, xterm's.
async function redrawn(wb, i, marker) {
  const after = `((${TEXT(i)}).split(${JSON.stringify(marker)}).slice(1).join(''))`;
  await wb.waitFor(`(() => { const m = [...${after}.matchAll(/SIZE-\\d+-(\\d+)-(\\d+)/g)].pop(); return !!m && Number(m[1]) === S.terms[${i}].xterm.cols && Number(m[2]) === S.terms[${i}].xterm.rows; })()`, 5000)
    .catch(async () => assert.fail(`tab ${i + 1}: its program wasn't told to redraw at xterm's size after it came back (${JSON.stringify((await wb.eval(after)).slice(-200))}, xterm ${await wb.eval(`S.terms[${i}].xterm.cols + '×' + S.terms[${i}].xterm.rows`)})`));
}

test('chats reattached after Meridian quit and reopened (session host) have the pty at xterm\'s size, the ones behind too, and redraw', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const dir = project();
  let { b, wb } = await open(profile, dir, ['--meridian-term-host-test']);
  try {
    await probeTab(wb, dir);
    await probeTab(wb, dir);
    await allSame(wb, 'before the quit');
    await b.quit();
    await b.close();
    // Reopened: the same probes, attached again; the last one in front, the first behind it.
    ({ b, wb } = await open(profile, dir, ['--meridian-term-host-test']));
    await wb.waitFor('S.terms.length === 2', 15000);
    await wb.waitFor(`${TEXT(0)}.includes('kept running') && ${TEXT(1)}.includes('kept running')`, 10000);
    for (const i of [0, 1]) await redrawn(wb, i, 'kept running');
    await allSame(wb, 'reattached after the relaunch');
    // The window changes while the Workbench is in a background tab, then it is in front again.
    const win = await windowOf(b);
    await b.eval(`${T}.openUrl('about:blank')`);
    await sleep(800);
    await win({ windowState: 'normal' }).catch(() => {});
    await win({ left: 0, top: 0, width: 1000, height: 700 });
    await sleep(800);
    await wb.cdp.send('Page.bringToFront');
    await allSame(wb, 'the Workbench tab in front again after the window changed');
    // The Workbench tab closed and opened again (its terminals parked meanwhile).
    wb = await reopenWorkbench(b, wb, dir, 2);
    await allSame(wb, 'the Workbench tab opened again');
  } finally {
    await b.eval(`${T}.handler_.testCommand(39735)`).catch(() => {});  // Quit and End Agents
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('terminals parked while the Workbench tab was closed (no session host) have the pty at xterm\'s size when they come back', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const dir = project();
  let { b, wb } = await open(profile, dir);
  try {
    await probeTab(wb, dir);
    await probeTab(wb, dir);
    await allSame(wb, 'before');
    wb = await reopenWorkbench(b, wb, dir, 2);
    for (const i of [0, 1]) await redrawn(wb, i, 'kept running while the Workbench was closed');
    await allSame(wb, 'the Workbench tab opened again');
    const win = await windowOf(b);
    // Narrower while it is in front: every tab follows.
    await win({ windowState: 'normal' }).catch(() => {});
    await win({ left: 0, top: 0, width: 1000, height: 700 });
    await allSame(wb, 'the window narrower');
  } finally {
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
