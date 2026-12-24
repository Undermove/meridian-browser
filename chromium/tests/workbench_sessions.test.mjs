// Workbench chats live in the session host (1.7), not in Meridian: quitting Meridian, updating it or a
// crash doesn't stop what runs in them. The relaunched Workbench attaches to the same running programs,
// with what they printed meanwhile, and they keep going. "Quit and End Agents" ends them.
// 1.6 ended every terminal on a clean quit: the first test fails there.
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
const IDC_MERIDIAN_QUIT_END_AGENTS = 39735;
const TEXT = (i = 0) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, i) => { const l = b.getLine(i); return (l?.isWrapped ? '' : '\\n') + (l?.translateToString(true) || ''); }).join(''); })()`;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const lastTick = (text, tag = 'tick') => Math.max(-1, ...[...text.matchAll(new RegExp(`${tag}-(\\d+)`, 'g'))].map((m) => Number(m[1])));
const ancestors = (pid) => {
  const out = [];
  for (let p = pid; p > 1 && out.length < 12;) {
    const line = execFileSync('ps', ['-o', 'ppid=,comm=', '-p', String(p)], { encoding: 'utf8' }).trim();
    if (!line) break;
    const [, ppid, comm] = line.match(/^(\d+)\s+(.*)$/);
    out.push({ pid: p, comm });
    p = Number(ppid);
  }
  return out;
};
// Whatever a test left running in its profile's hosts (a failed assertion before Quit and End Agents).
const sweep = (profile) => { try { execFileSync('pkill', ['-f', `meridian-session-token=${fs.realpathSync(profile)}`]); } catch {} };
// Where the host's socket is (session_host.cc SessionSocket): in the profile's "Meridian Sessions", or,
// when that path is too long for a socket (104 bytes, as temp profiles are), a private folder in /tmp
// named by the profile path's FNV-1a hash.
function socketOf(profile, protocol = 1) {
  const dir = path.join(fs.realpathSync(profile), 'Meridian Sessions');
  const name = `/host-v${protocol}.sock`;
  if (Buffer.byteLength(dir + name) < 104) return dir + name;
  let h = 1469598103934665603n;
  for (const c of Buffer.from(fs.realpathSync(profile))) h = ((h ^ BigInt(c)) * 1099511628211n) & 0xffffffffffffffffn;
  const le = Buffer.alloc(8); le.writeBigUInt64LE(h);
  return `/tmp/meridian-sessions-${process.getuid()}/${le.toString('hex')}${name}`;
}

async function open(profile, project, extra = []) {
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${project}`, '--meridian-term-host-test', '--meridian-test-keys', ...extra] });
  await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
  // After a restart the Workbench's tab comes back by itself (with its project): that one.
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

// A real mouse click (CDP, at the element's centre) in the Workbench page.
async function clickIn(p, expr) {
  const r = await p.eval(`(() => { const e = (${expr}).getBoundingClientRect(); return { x: e.x + e.width / 2, y: e.y + e.height / 2 }; })()`);
  for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await p.cdp.send('Input.dispatchMouseEvent', { type: t, x: r.x, y: r.y, button: t === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

// Typed into the terminal's xterm, as a person types (the page's own key path to the pty).
const type = (wb, i, text) => wb.eval(`(() => { S.terms[${i}].xterm.input(${JSON.stringify(text)}); return true; })()`);

async function shellWithTicks(wb, i, tag) {
  await wb.eval(`launch('shell').then((t) => !!t)`);
  await wb.waitFor(`S.terms.length === ${i + 1} && !!S.activeTerm`);
  await wb.waitFor(`${TEXT(i)}.trim().length > 0`, 15000);  // the prompt
  await type(wb, i, `echo PID-$$; i=0; while true; do echo ${tag}-$i; i=$((i+1)); sleep 0.3; done\r`);
  await wb.waitFor(`${TEXT(i)}.includes('${tag}-3')`, 15000);
  return Number((await wb.eval(TEXT(i))).match(/PID-(\d+)/)[1]);
}

const skip = process.platform === 'win32' && 'Windows terminals stay in the browser (no session host yet)';

test('a chat running a long command keeps running through Quit, and the relaunched Workbench shows it going on', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  let shell = 0;
  let { b, wb } = await open(profile, project);
  try {
    shell = await shellWithTicks(wb, 0, 'tick');
    await wb.eval(`(() => { const t = S.terms[0]; t.custom = 'long job'; syncTermMeta(t); renderTermTabs(); return true; })()`);
    await sleep(500);
    const before = lastTick(await wb.eval(TEXT(0)));

    // Meridian quits (as ⌘Q does): the command goes on.
    await b.quit();
    await sleep(2500);
    assert.ok(alive(shell), 'the command is still running after Meridian quit');
    // It runs outside Meridian: in the session host, under Meridian Agents (macOS permissions).
    const chain = ancestors(shell);
    assert.ok(!chain.some((p) => /\/MacOS\/Meridian$/.test(p.comm) && !/session-host/.test(p.comm) && p.pid === b.proc.pid), `the browser isn't its ancestor: ${JSON.stringify(chain)}`);
    if (process.platform === 'darwin') assert.ok(chain.some((p) => /Meridian Agents/.test(p.comm)), `under Meridian Agents: ${JSON.stringify(chain)}`);
    await b.close();

    // Relaunched: the same shell, the same command still printing, what it printed meanwhile shown.
    ({ b, wb } = await open(profile, project));
    await wb.waitFor('S.terms.length === 1', 15000);
    await wb.waitFor(`${TEXT(0)}.includes('this session kept running')`, 10000);
    const back = await wb.eval(TEXT(0));
    assert.ok(back.includes(`PID-${shell}`), 'the scrollback from before the quit is there');
    assert.ok(lastTick(back) > before + 5, `it went on while Meridian was closed (${before} → ${lastTick(back)})`);
    await wb.waitFor(`(${lastTick.toString()})(${TEXT(0)}) > ${lastTick(back) + 2}`, 10000);
    assert.equal(await wb.eval('S.terms[0].custom'), 'long job', 'the tab keeps its name');
    // And it still listens: ^C, then a command in the same shell.
    await type(wb, 0, '\x03');
    await sleep(300);
    await type(wb, 0, 'echo ALIVE-$$\r');
    await wb.waitFor(`${TEXT(0)}.includes('ALIVE-${shell}')`, 10000);
    // Nothing was resumed anew: one terminal, the same one.
    assert.equal(await wb.eval('S.terms.length'), 1);

    // Quit and End Agents ends it, and Meridian quits.
    await b.eval(`${T}.handler_.testCommand(${IDC_MERIDIAN_QUIT_END_AGENTS})`).catch(() => {});  // (the browser quits under it)
    for (let i = 0; i < 50 && alive(shell); i++) await sleep(200);
    assert.equal(alive(shell), false, 'Quit and End Agents ends the chat');
    for (let i = 0; i < 75 && b.proc.exitCode === null && b.proc.signalCode === null; i++) await sleep(200);
    assert.ok(b.proc.exitCode !== null || b.proc.signalCode !== null, 'Meridian quit');
  } finally {
    if (shell && alive(shell)) process.kill(shell, 'SIGKILL');
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('after an update to a new session protocol, the old host keeps its chat and new chats start on a new host', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const dir = path.join(profile, 'Meridian Sessions');
  const pids = [];
  let { b, wb } = await open(profile, project);
  try {
    pids.push(await shellWithTicks(wb, 0, 'old'));
    assert.ok(fs.existsSync(path.join(dir, 'host-v1.token')), 'the chat runs on a protocol 1 host');
    await b.quit();
    await b.close();

    // The "updated" Meridian speaks protocol 2.
    ({ b, wb } = await open(profile, project, ['--meridian-test-session-protocol=2']));
    await wb.waitFor('S.terms.length === 1', 15000);
    const old = lastTick(await wb.eval(TEXT(0)), 'old');
    await wb.waitFor(`(${lastTick.toString()})(${TEXT(0)}, 'old') > ${old + 2}`, 10000);
    assert.ok(alive(pids[0]), 'the update ended nothing');
    pids.push(await shellWithTicks(wb, 1, 'new'));
    assert.ok(fs.existsSync(path.join(dir, 'host-v2.token')), 'the new chat started a protocol 2 host');
    const hostOf = (pid) => ancestors(pid).find((p) => /Meridian$/.test(p.comm) && p.pid !== b.proc.pid)?.pid;
    assert.notEqual(hostOf(pids[0]), hostOf(pids[1]), 'two hosts: the old one serves the old chat');

    // The old chat ends: its host has nothing left and goes, the new one stays.
    // As a person does: the old chat picked in the Chats list, then its tab's ×.
    const oldId = await wb.eval('S.terms[0].id');
    await clickIn(wb, `document.querySelector('.chat-row[data-term="${oldId}"]')`);
    await wb.waitFor(`S.activeTerm?.id === '${oldId}'`);
    // (A chat closed by hand lives on for ⇧⌘T a minute, chat-reopen.js: not here.)
    await wb.eval('(() => { REOPEN.keepMs = 0; return true; })()');
    await clickIn(wb, `document.querySelector('#term-tab-list .ttab.active .tab-close')`);
    await wb.waitFor('S.terms.length === 1', 10000);
    for (let i = 0; i < 50 && alive(pids[0]); i++) await sleep(200);
    assert.equal(alive(pids[0]), false, 'closing the tab ended the old chat');
    for (let i = 0; i < 60 && fs.existsSync(socketOf(profile, 1)); i++) await sleep(250);
    assert.equal(fs.existsSync(socketOf(profile, 1)), false, 'the old host ended with its last session');
    assert.ok(alive(pids[1]), 'the new chat runs on');
  } finally {
    for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL');
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('only someone with the token reaches the session host: private folder, socket and token', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const dir = path.join(profile, 'Meridian Sessions');
  let shell = 0;
  const { b, wb } = await open(profile, project);
  try {
    shell = await shellWithTicks(wb, 0, 'tick');
    const mode = (p) => fs.lstatSync(p).mode & 0o777;
    assert.equal(mode(dir), 0o700, 'the folder is private');
    assert.equal(mode(socketOf(profile)), 0o600, 'the socket is private');
    assert.equal(mode(path.dirname(socketOf(profile))), 0o700, "the socket's folder is private");
    assert.equal(mode(path.join(dir, 'host-v1.token')), 0o600, 'the token is private');
    const frame = (type, body) => { const b2 = Buffer.from(body); const h = Buffer.alloc(5); h.writeUInt32LE(b2.length + 1); h[4] = type.charCodeAt(0); return Buffer.concat([h, b2]); };
    const ask = (token, then) => new Promise((resolve) => {
      const s = net.connect(socketOf(profile));
      let got = Buffer.alloc(0);
      s.on('connect', () => { s.write(frame('H', `token=${Buffer.from(token).toString('base64')}\n`)); if (then) s.write(frame(then, '')); });
      s.on('data', (d) => { got = Buffer.concat([got, d]); });
      s.on('close', () => resolve(got));
      s.on('error', () => resolve(got));
      setTimeout(() => s.destroy(), 3000);
    });
    // A wrong token: dropped without a word, the list never sent.
    const wrong = await ask('0'.repeat(64), 'L');
    assert.equal(wrong.length, 0, 'nothing for a wrong token');
    // The right one: the host answers and lists the chat.
    const token = fs.readFileSync(path.join(dir, 'host-v1.token'), 'utf8').trim();
    const right = await ask(token, 'L');
    assert.ok(right.length > 5 && String.fromCharCode(right[4]) === 'O', 'the host answers its token');
  } finally {
    if (shell && alive(shell)) process.kill(shell, 'SIGKILL');
    await b.close();
    sweep(profile);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

// Three agents' chats and a fourth closed by hand; Meridian quits, and one of the three is killed
// meanwhile. Relaunched, the two still running are the same ones, and the killed one is resumed in its
// place. (Until 1.12.1 it was forgotten without a word: saved chats came back only when none ran.)
const FAKE_CLAUDE = `#!/usr/bin/python3
import json, os, subprocess, sys
args = sys.argv[1:]
sid = args[args.index('--resume') + 1]
open('started.log', 'a').write(sid + ' ' + str(os.getpid()) + '\\n')
settings = json.load(open(args[args.index('--settings') + 1]))
cwd = os.getcwd()
s = {'session_id': sid, 'session_name': 'Chat ' + sid, 'transcript_path': os.path.join(cwd, sid + '.jsonl'),
  'model': {'id': 'claude-sonnet-5', 'display_name': 'Sonnet'}, 'workspace': {'project_dir': cwd, 'current_dir': cwd}}
subprocess.run(settings['statusLine']['command'], shell=True, input=json.dumps(s), text=True, capture_output=True)
print('READY ' + sid, flush=True)
for line in sys.stdin: pass
`;
test('a chat killed while Meridian was away comes back in its place, next to the ones still running', { skip }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  fs.writeFileSync(path.join(bin, 'claude'), FAKE_CLAUDE, { mode: 0o755 });
  const extra = [`--meridian-agents-path=${bin}`];
  const started = () => fs.readFileSync(path.join(project, 'started.log'), 'utf8').trim().split('\n').map((l) => l.split(' ')).map(([id, pid]) => ({ id, pid: Number(pid) }));
  const ids = `S.terms.map((t) => t.sessionId).join()`;
  let { b, wb } = await open(profile, project, extra);
  try {
    for (const id of ['s1', 's2', 's3', 's4']) {
      await wb.eval(`launch('claude', { resumeId: '${id}' }).then((t) => !!t)`);
      await wb.waitFor(`S.terms.some((t) => t.sessionId === '${id}') && ${TEXT(Number(id[1]) - 1)}.includes('READY ${id}')`, 15000);
    }
    await wb.eval(`killTerm(S.terms[3]).then(() => true)`);
    await wb.waitFor(`${ids} === 's1,s2,s3'`);
    await sleep(500);
    const first = started();
    await b.quit();
    await sleep(1500);
    assert.ok(alive(first[1].pid), 'the chats go on after Meridian quit');
    process.kill(first[1].pid, 'SIGKILL');
    await sleep(500);
    await b.close();

    ({ b, wb } = await open(profile, project, extra));
    await wb.waitFor(`${ids} === 's1,s2,s3'`, 20000);
    await wb.waitFor(`${TEXT(1)}.includes('READY s2')`, 15000);
    await sleep(1500);
    assert.equal(await wb.eval(ids), 's1,s2,s3', 'no second copy, and the one closed by hand stays closed');
    const again = started().slice(first.length);
    assert.deepEqual(again.map((x) => x.id), ['s2'], 'only the killed one started again');
    assert.ok(alive(first[0].pid) && alive(first[2].pid), 'the others are the same programs');
    // And it is remembered: the next save has all three.
    assert.equal(await wb.eval(`wb.claudeSessions().then((l) => l.map((s) => s.id).join())`), 's1,s2,s3');
  } finally {
    await b.eval(`${T}.handler_.testCommand(${IDC_MERIDIAN_QUIT_END_AGENTS})`).catch(() => {});
    await sleep(1000);
    if (fs.existsSync(path.join(project, 'started.log'))) for (const { pid } of started()) if (alive(pid)) process.kill(pid, 'SIGKILL');
    await b.close();
    sweep(profile);
    for (const d of [profile, project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
