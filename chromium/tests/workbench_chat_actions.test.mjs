// A chat's ⋯ menu in the Workbench (on its row in the Chats list and on the strip over the terminal; a
// right click opens the same menu): Restart session, a confirmation first while the agent works; Restart
// shell for a shell. The MCP banner over each Claude Code chat started before Claude Code's MCP servers
// changed. "Open on phone": a QR code of the session's Remote Control link, the one Claude Code printed
// or wrote to its transcript; with Remote Control off, "Turn on and show the code" restarts it with
// --remote-control. Driven with the mouse (CDP mouse events at the elements). Stand-ins only: no real
// Claude Code runs, and the Claude config files are a fixture home's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Claude Code's stand-in: logs how it was started; a new session gets the next id (s1, s2, …), --resume
// continues one. Its hooks say a turn ran (UserPromptSubmit) and ended (Stop), unless the project has a
// file "busy" (then it keeps working). With --remote-control it prints Claude Code's line with the link
// (2.1.336's words), or only the footer badge when the project has a file "rc-quiet".
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const args = process.argv.slice(2);
const cwd = process.cwd();
fs.appendFileSync(path.join(cwd, 'claude.log'), JSON.stringify({ pid: process.pid, args }) + '\\n');
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
let sid;
if (args.includes('--resume')) sid = args[args.indexOf('--resume') + 1];
else {
  const counter = path.join(cwd, '.sessions');
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) + 1 : 1;
  fs.writeFileSync(counter, String(n));
  sid = 's' + n;
}
const hook = (name) => {
  for (const entry of (settings.hooks || {})[name] || []) {
    for (const h of entry.hooks) {
      try { execSync(h.command, { input: JSON.stringify({ hook_event_name: name, session_id: sid, cwd, permission_mode: 'default', prompt: 'hi', stop_hook_active: false }), stdio: ['pipe', 'ignore', 'ignore'] }); } catch {}
    }
  }
};
hook('UserPromptSubmit');
if (!fs.existsSync(path.join(cwd, 'busy'))) hook('Stop');
const status = { session_id: sid, session_name: 'Session ' + sid, model: { id: 'claude-sonnet-5', display_name: 'Sonnet 5' },
  workspace: { project_dir: cwd, current_dir: cwd }, context_window: { context_window_size: 200000, used_percentage: 5 } };
const env = { ...process.env };
delete env.CLAUDE_CONFIG_DIR;
try { execSync(settings.statusLine.command, { input: JSON.stringify(status), stdio: ['pipe', 'pipe', 'pipe'], env }); } catch {}
console.log('CLAUDE ' + sid);
if (args.includes('--remote-control')) {
  if (fs.existsSync(path.join(cwd, 'rc-quiet'))) console.log('  /rc active');
  else console.log('/remote-control is active \\u00b7 Continue here, on your phone, or at https://claude.ai/code/session_01MERIDIANTEST' + sid);
}
process.stdin.resume();
`;

function fixture() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-ca-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-ca-home-')));
  // Claude Code's own folder, as Meridian recognises one (an account).
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const runs = () => { try { return fs.readFileSync(path.join(project, 'claude.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify',
    `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, `--meridian-agent-home=${home}`, '--meridian-test-login-env=MERIDIAN_TEST=1'];
  return { project, home, bin, runs, args, env: { HOME: home }, cleanup: () => { for (const d of [project, home, bin]) fs.rmSync(d, { recursive: true, force: true }); } };
}

// A real mouse click on an element of the Workbench page: moved over it first (rows show their ⋯ on
// hover), aimed again once things settle.
async function click(wb, expr, { button = 'left' } = {}) {
  const at = () => wb.waitFor(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  let p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await sleep(120);
  p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button, clickCount: 1 });
}
const row = (i) => `document.querySelector('.chat-row[data-term="' + S.terms[${i}].id + '"]')`;
const rowMore = (i) => `${row(i)}?.querySelector('.chat-more')`;
const stripMore = `document.querySelector('#term-tab-list .ttab.active .tab-more')`;
const menuItems = `[...document.querySelectorAll('.chat-menu .chat-menu-item')].map((b) => b.querySelector('.cm-label').textContent + (b.disabled ? ' (off)' : ''))`;
const menuItem = (label) => `[...document.querySelectorAll('.chat-menu .chat-menu-item')].find((b) => b.querySelector('.cm-label').textContent === ${JSON.stringify(label)})`;
const modalButton = (label) => `[...document.querySelectorAll('#modal-overlay:not([hidden]) #modal button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})`;
const termText = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join('\\n'); })()`;

async function openProject(f) {
  const b = await launch(['about:blank'], { args: f.args, env: f.env });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
  await click(wb, `document.querySelector('#open-folder')`);
  await wb.waitFor('!!S.project');
  return { b, wb };
}

// A new Claude Code chat with the Chats list's +, as a person starts one (saying yes to where it sends
// what you type, the first time).
async function newChat(wb, n) {
  // «+» opens the agents (with «Own copy of the project», off): Claude Code.
  await click(wb, `document.querySelector('#chats-new')`);
  await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row[data-kind="claude"] .am-main:not(:disabled)')`, 10000);
  await click(wb, `document.querySelector('.am-row[data-kind="claude"] .am-main')`);
  const consent = await wb.waitFor(`S.terms.length === ${n} || (!document.querySelector('#modal-overlay').hidden && !!document.querySelector('#modal [data-a="ok"]'))`, 15000);
  if (consent && !(await wb.eval(`S.terms.length === ${n}`))) await click(wb, `document.querySelector('#modal [data-a="ok"]')`);
  await wb.waitFor(`S.terms.length === ${n} && S.terms[${n - 1}].sessionId === 's${n}'`, 15000);
}

test('a chat’s ⋯ menu restarts its session in place, asking first while it works; a shell restarts as a shell', async () => {
  const f = fixture();
  let b, wb;
  try {
    ({ b, wb } = await openProject(f));
    await newChat(wb, 1);
    await wb.waitFor(`SessionStatus.get(S.terms[0].id).state && SessionStatus.get(S.terms[0].id).state !== 'working'`, 15000);

    // The row's ⋯ (shown on hover): Rename, Mark as Unread, Mute, Restart session, Open on phone, Chat settings…, Close.
    await click(wb, rowMore(0));
    await wb.waitFor(`!!document.querySelector('.chat-menu')`);
    assert.deepEqual(await wb.eval(menuItems), ['Rename', 'Mark as Unread', 'Mute', 'Restart session', 'Open on phone', 'Chat settings…', 'Close']);
    // The ⋯ sits where the time and ⌘1 are: they step aside, nothing shows from under it.
    assert.deepEqual(await wb.eval(`(() => { const m = ${rowMore(0)}.getBoundingClientRect(); return [...${row(0)}.querySelectorAll('.chat-when, .chat-key')].filter((e) => { const r = e.getBoundingClientRect(); return e.textContent && getComputedStyle(e).visibility === 'visible' && r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom; }).map((e) => e.textContent); })()`), [], 'nothing under the ⋯');
    // Not working: restarted at once, the same session resumed in the same place.
    await click(wb, menuItem('Restart session'));
    await wb.waitFor(`!document.querySelector('.chat-menu')`);
    for (let i = 0; i < 100 && f.runs().length < 2; i++) await sleep(100);
    assert.equal(f.runs().length, 2, 'started again');
    let a = f.runs()[1].args;
    assert.equal(a[a.indexOf('--resume') + 1], 's1');
    assert.equal(await wb.eval(`document.querySelector('#modal-overlay').hidden`), true, 'nothing asked');
    await wb.waitFor(`S.terms.length === 1 && S.terms[0].sessionId === 's1' && !S.terms[0].restarting`, 10000);
    // Its turn over: the stand-in has run its hooks (slower to start on Windows) and says so, and the
    // Stop hook has come in, so it isn't working.
    await wb.waitFor(`${termText(0)}.includes('CLAUDE s1')`, 15000);
    await wb.waitFor(`SessionStatus.get(S.terms[0].id)?.state && SessionStatus.get(S.terms[0].id).state !== 'working'`, 15000);

    // Busy from now on: the next run keeps working. Restarted from the strip over the terminal.
    fs.writeFileSync(path.join(f.project, 'busy'), '');
    await click(wb, stripMore);
    await wb.waitFor(`!!document.querySelector('.chat-menu')`);
    await click(wb, menuItem('Restart session'));
    for (let i = 0; i < 100 && f.runs().length < 3; i++) await sleep(100);
    assert.equal(f.runs().length, 3);
    await wb.waitFor(`S.terms.length === 1 && SessionStatus.get(S.terms[0].id).state === 'working'`, 15000);

    // Working: a right click on its row, Restart session, and it asks first. Cancel keeps it running.
    await click(wb, row(0), { button: 'right' });
    await wb.waitFor(`!!document.querySelector('.chat-menu')`);
    await click(wb, menuItem('Restart session'));
    await wb.waitFor(`!document.querySelector('#modal-overlay').hidden`);
    assert.equal(await wb.eval(`document.querySelector('#modal h3').textContent`), 'Stop “Session s1” and restart?');
    await click(wb, modalButton('Cancel'));
    await sleep(1500);
    assert.equal(f.runs().length, 3, 'Cancel restarts nothing');
    // Stop and restart does.
    await click(wb, row(0), { button: 'right' });
    await click(wb, menuItem('Restart session'));
    await click(wb, modalButton('Stop and restart'));
    for (let i = 0; i < 100 && f.runs().length < 4; i++) await sleep(100);
    assert.equal(f.runs().length, 4);
    a = f.runs()[3].args;
    assert.equal(a[a.indexOf('--resume') + 1], 's1');

    // A shell: Restart shell (no phone), a new shell in its place.
    await click(wb, `document.querySelector('#term-new')`);
    await wb.waitFor(`S.terms.length === 2 && S.terms[1].kind === 'shell' && S.activeTerm === S.terms[1]`);
    const before = await wb.eval(`S.terms[1].id`);
    await click(wb, stripMore);
    await wb.waitFor(`!!document.querySelector('.chat-menu')`);
    assert.deepEqual(await wb.eval(menuItems), ['Rename', 'Mark as Unread', 'Mute', 'Restart shell', 'Close']);
    await click(wb, menuItem('Restart shell'));
    await wb.waitFor(`S.terms.length === 2 && S.terms[1].kind === 'shell' && S.terms[1].id !== ${JSON.stringify(before)}`, 10000);
    // (On Windows the console host clears the screen as the new shell starts, so the note is gone.)
    if (process.platform !== 'win32') await wb.waitFor(`${termText(1)}.includes('Shell restarted.')`);
    assert.equal(await wb.eval(`wb.ptyList().then((l) => !l.some((x) => x.id === ${JSON.stringify(before)} && !x.exited))`), true, 'the old shell is gone');
    assert.equal(await wb.eval(`S.terms[0].kind === 'claude' && S.terms[0].sessionId === 's1'`), true);
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    f.cleanup();
  }
});

test('a Claude Code chat started before its MCP servers changed shows a banner; Later hides it, Restart session clears it', async () => {
  const f = fixture();
  const config = path.join(f.home, '.claude.json');
  const writeConfig = (user, local = {}) => fs.writeFileSync(config, JSON.stringify({ numStartups: 4, mcpServers: user, projects: { [f.project]: { mcpServers: local } } }));
  writeConfig({ meridian: { command: 'm' } });
  let b, wb;
  const banner = `(document.querySelector('#term-banner')?.textContent.replace(/\\s+/g, ' ').trim() || '')`;
  try {
    ({ b, wb } = await openProject(f));
    await newChat(wb, 1);
    await wb.waitFor(`!!S.terms[0].mcpSeen`, 10000);
    assert.equal(await wb.eval(banner), '');

    // "figma" added to Claude Code's servers (as `claude mcp add -s user` or Meridian's Connect does).
    writeConfig({ meridian: { command: 'm' }, figma: { type: 'http', url: 'http://127.0.0.1:3845/mcp' } });
    await wb.waitFor(`${banner}.startsWith('MCP “figma” connected.')`, 15000);
    assert.equal(await wb.eval(`document.querySelector('#term-banner p').textContent.replace(/\\s+/g, ' ').trim()`), 'MCP “figma” connected. This session started before it, so Claude doesn’t see it yet. A restart keeps the conversation.');
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#term-banner button')].map((b) => b.textContent)`), ['Restart session', 'Later']);
    // Over the terminal, not on it: the terminal starts under the banner.
    assert.equal(await wb.eval(`(() => { const a = document.querySelector('#term-banner').getBoundingClientRect(), t = S.activeTerm.el.getBoundingClientRect(); return t.top >= a.bottom - 1; })()`), true);
    // A chat started after it has no banner; the first one still has.
    await newChat(wb, 2);
    await wb.waitFor(`!!S.terms[1].mcpSeen && S.activeTerm === S.terms[1]`, 10000);
    await sleep(500);
    assert.equal(await wb.eval(banner), '');
    await click(wb, row(0));
    await wb.waitFor(`${banner}.startsWith('MCP “figma” connected.')`);
    // Later: gone for this chat, also after switching away and back.
    await click(wb, `document.querySelector('#term-banner [data-a="later"]')`);
    await wb.waitFor(`${banner} === ''`);
    await click(wb, row(1));
    await click(wb, row(0));
    await sleep(500);
    assert.equal(await wb.eval(banner), '');

    // A server for this project only (`claude mcp add`'s local scope): both chats started before it.
    writeConfig({ meridian: { command: 'm' }, figma: { type: 'http' } }, { github: { command: 'gh' } });
    await wb.waitFor(`${banner}.startsWith('MCP “github” connected.')`, 15000);
    await click(wb, row(1));
    await wb.waitFor(`${banner}.startsWith('MCP “github” connected.')`);
    // The project's own .mcp.json too.
    fs.writeFileSync(path.join(f.project, '.mcp.json'), JSON.stringify({ mcpServers: { db: { command: 'db' } } }));
    await wb.waitFor(`${banner}.startsWith('MCP “db” and “github” connected.')`, 15000);
    // Restart session from the banner: the same session again, and no banner.
    const n = f.runs().length;
    await click(wb, `document.querySelector('#term-banner [data-a="restart"]')`);
    for (let i = 0; i < 100 && f.runs().length < n + 1; i++) await sleep(100);
    const a = f.runs()[n].args;
    assert.equal(a[a.indexOf('--resume') + 1], 's2');
    await wb.waitFor(`S.terms.length === 2 && S.terms[1].sessionId === 's2' && !!S.terms[1].mcpSeen`, 10000);
    await click(wb, row(1));
    await sleep(500);
    assert.equal(await wb.eval(banner), '');
    // The first chat still has its banner, for what came after its Later.
    await click(wb, row(0));
    await wb.waitFor(`${banner}.startsWith('MCP “db” and “github” connected.')`);
    // A change that isn't to the servers (Claude Code rewrites its config all the time): nothing new.
    await click(wb, `document.querySelector('#term-banner [data-a="later"]')`);
    const cfg = JSON.parse(fs.readFileSync(config, 'utf8'));
    fs.writeFileSync(config, JSON.stringify({ ...cfg, numStartups: 9 }));
    await sleep(2500);
    assert.equal(await wb.eval(banner), '');
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    f.cleanup();
  }
});

// The QR code on screen: the modules the page drew (its SVG path) are the ones the browser made for
// the link, and that code reads back as the link (zbarimg, where it's installed: the picture is made
// here from the modules, since a locked screen draws no frames to capture).
async function qrSays(wb) {
  const { url, d, size, bits } = await wb.eval(`(async () => { const box = document.querySelector('#modal .qr-box'); const code = await wb.remoteControlQr(box.dataset.url);
    return { url: box.dataset.url, d: box.querySelector('svg path').getAttribute('d'), size: code.size, bits: code.bits }; })()`);
  const drawn = new Set();
  for (const [, x, y, run] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = 0; i < Number(run); i++) drawn.add(`${Number(x) - 4 + i},${Number(y) - 4}`);
  const made = new Set();
  for (let i = 0; i < bits.length; i++) if (bits[i] === '1') made.add(`${i % size},${Math.floor(i / size)}`);
  assert.deepEqual([...drawn].sort(), [...made].sort(), 'the page draws the modules the browser made');
  let zbar = '';
  for (const p of ['/usr/local/bin/zbarimg', '/opt/homebrew/bin/zbarimg', '/usr/bin/zbarimg']) if (fs.existsSync(p)) zbar = p;
  if (!zbar) return url;
  const k = 6, n = (size + 8) * k;
  const px = Buffer.alloc(n * n, 255);
  for (const m of made) {
    const [x, y] = m.split(',').map(Number);
    for (let dy = 0; dy < k; dy++) px.fill(0, ((y + 4) * k + dy) * n + (x + 4) * k, ((y + 4) * k + dy) * n + (x + 5) * k);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-qr-'));
  const file = path.join(dir, 'qr.pgm');
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`P5 ${n} ${n} 255\n`), px]));
  try { return execFileSync(zbar, ['--raw', '-q', file], { encoding: 'utf8' }).trim(); } catch { return ''; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('Open on phone shows a QR code of the chat’s Remote Control link; with Remote Control off, it turns it on with a restart first', async () => {
  const f = fixture();
  // The chats' transcript (every chat's, in this test): at first it says nothing of Remote Control.
  const transcript = path.join(f.home, 'transcript.jsonl');
  const hi = JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } });
  fs.writeFileSync(transcript, hi + '\n');
  f.args.push(`--meridian-test-transcript=${transcript}`);
  let b, wb;
  try {
    ({ b, wb } = await openProject(f));
    await newChat(wb, 1);
    await wb.waitFor(`SessionStatus.get(S.terms[0].id).state && SessionStatus.get(S.terms[0].id).state !== 'working'`, 15000);

    // Remote Control off: the modal says so, and offers to turn it on.
    await click(wb, stripMore);
    await click(wb, menuItem('Open on phone'));
    await wb.waitFor(`!document.querySelector('#modal-overlay').hidden && !!document.querySelector('#modal .phone-off')`);
    assert.equal(await wb.eval(`document.querySelector('#modal h3').textContent`), 'Open on your phone');
    assert.match(await wb.eval(`document.querySelector('#modal .phone-off').textContent`), /^Remote Control is off for this chat\. Turning it on restarts the session with the same conversation\.$/);
    assert.equal(await wb.eval(`!!document.querySelector('#modal svg.qr')`), false, 'no code while it is off');
    await click(wb, modalButton('Turn on and show the code'));
    // Restarted with --remote-control, the same session; then the code of the link it printed.
    for (let i = 0; i < 100 && f.runs().length < 2; i++) await sleep(100);
    const a = f.runs()[1].args;
    assert.ok(a.includes('--remote-control'), a.join(' '));
    assert.equal(a[a.indexOf('--resume') + 1], 's1');
    await wb.waitFor(`document.querySelector('#modal .qr-box')?.dataset.url === 'https://claude.ai/code/session_01MERIDIANTESTs1'`, 20000);
    assert.equal(await wb.eval(`${modalButton('Copy link')}.disabled`), false);
    assert.equal(await qrSays(wb), 'https://claude.ai/code/session_01MERIDIANTESTs1', 'the QR code on screen is the link');
    assert.match(await wb.eval(`document.querySelector('#modal .phone ol').textContent`), /It opens Session s1 in the Claude app/);
    await click(wb, modalButton('Done'));
    await wb.waitFor(`document.querySelector('#modal-overlay').hidden`);

    // A chat whose Remote Control is on but whose screen never says so (a custom status line hides
    // the footer badge, or the line scrolled away): Claude Code wrote it to the transcript, so the
    // chat shows RC on, and Open on phone shows the transcript's link straight away.
    fs.writeFileSync(transcript, [hi, JSON.stringify({ type: 'system', subtype: 'bridge_status', content: '/remote-control is active · Continue here, on your phone, or at https://claude.ai/code/session_01FROMTRANSCRIPT', url: 'https://claude.ai/code/session_01FROMTRANSCRIPT' })].join('\n') + '\n');
    fs.writeFileSync(path.join(f.project, 'rc-quiet'), '');
    await newChat(wb, 2);
    await wb.waitFor(`S.terms.at(-1).rc === 'on'`, 20000);
    await click(wb, stripMore);
    await click(wb, menuItem('Open on phone'));
    await wb.waitFor(`document.querySelector('#modal .qr-box')?.dataset.url === 'https://claude.ai/code/session_01FROMTRANSCRIPT'`, 20000);
    assert.equal(await qrSays(wb), 'https://claude.ai/code/session_01FROMTRANSCRIPT');
    await click(wb, modalButton('Done'));
    // Switched off with /remote-control: the transcript says so too, and RC goes off.
    fs.appendFileSync(transcript, JSON.stringify({ type: 'system', subtype: 'local_command', content: '<local-command-stdout>Remote Control disconnected.</local-command-stdout>' }) + '\n');
    await wb.eval(`(S.terms.at(-1).rcAsked = 0, termRcScan(S.terms.at(-1)))`);
    await wb.waitFor(`S.terms.at(-1).rc === 'off'`, 10000);
    // Only Claude Code's own links become a code.
    assert.equal(await wb.eval(`wb.remoteControlQr('https://example.com/x').then(() => 'made', (e) => e.message)`), 'Not a Remote Control link');
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    f.cleanup();
  }
});
