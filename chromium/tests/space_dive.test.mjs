// Space Dive (macOS, Apple silicon): Settings › Space Dive turns it on, and its first run goes as in
// the approved mockup: what's new, the two permissions (System Settings through Meridian Agents,
// noticed by polling) while it prepares, the shortcut, done. Preparing runs hands/prepare.sh and
// the sidecar runs under Meridian Agents, started again when it ends and stopped when it's off.
// Stand-ins here: a quick prepare script and a sidecar that answers the socket like the real one
// (hands/src/meridian_hands/server.py); macOS permissions come from a file
// (--meridian-test-agent-permissions). Nothing is downloaded, no window shows, the real
// ~/Library/Application Support/Meridian is never touched (the home is the temp profile's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import readline from 'node:readline';
import { launch, APP } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const supported = process.platform === 'darwin' && process.arch === 'arm64';
const SET = `app.$.settings.shadowRoot`;
const q = (sel) => `${SET}.querySelector(${JSON.stringify(sel)})`;

// Two seconds of "runtime" then "model" progress, then what Ready() looks for.
const FAKE_PREPARE = `#!/bin/bash
H="$1"; SRC="$2"
echo "$MERIDIAN_PARENT_PID" > "$H/prepare.parent"
for i in 1 2 3 4 5 6 7 8 9 10; do
  ph=runtime; [ $i -gt 5 ] && ph=model
  printf '{"phase":"%s","done":%d,"total":100,"error":""}' $ph $((i*10)) > "$H/prepare.json.tmp"
  mv "$H/prepare.json.tmp" "$H/prepare.json"
  sleep 0.3
done
mkdir -p "$H/venv/bin" "$H/models/Dexter-1-0.8B"
: > "$H/venv/bin/python"
echo test > "$H/ready"
printf '{"phase":"done","done":100,"total":100,"error":""}' > "$H/prepare.json"
`;

// The sidecar's socket ops that Meridian uses (status, bar), and its pid and arguments for the test.
const fakeSidecar = (dir) => `#!${process.execPath}
const net = require('net'), fs = require('fs');
const arg = (k) => process.argv[process.argv.indexOf(k) + 1];
const sock = arg('--socket');
let toggles = 0;
fs.writeFileSync(${JSON.stringify(path.join(dir, 'sidecar.json'))}, JSON.stringify({ pid: process.pid, ppid: process.ppid, argv: process.argv.slice(2) }));
try { fs.unlinkSync(sock); } catch {}
net.createServer((c) => {
  let buf = '';
  c.on('data', (d) => {
    buf += d;
    if (!buf.includes('\\n')) return;
    const req = JSON.parse(buf.split('\\n')[0]);
    let out = { error: 'unknown op' };
    if (req.op === 'status') out = { name: 'Space Dive', loaded: false, busy: false, ui: true, bar_toggles: toggles, permissions: { screen: true, ax: true } };
    if (req.op === 'bar') { toggles++; out = { ok: true }; }
    if (req.op === 'do') { c.write(JSON.stringify({ event: { kind: 'plan', say: 'on it' } }) + '\\n'); out = { result: { outcome: 'done', say: 'Done: ' + req.goal, allow: !!req.allow_consequential } }; }
    c.end(JSON.stringify(out) + '\\n');
  });
}).listen(sock);
setInterval(() => { try { process.kill(Number(arg('--parent-pid')), 0); } catch { process.exit(0); } }, 1000);
`;

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(fn, ms = 10000, what = 'condition') {
  for (let t = Date.now(); Date.now() - t < ms; await sleep(150)) { const v = await fn(); if (v) return v; }
  throw new Error(`timed out waiting for ${what}`);
}

test('Space Dive: Settings turns it on; what\'s new, permissions while it prepares, the shortcut; the sidecar runs under Meridian Agents and comes back', { skip: !supported }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-dive-')));
  const profile = path.join(tmp, 'p');
  fs.mkdirSync(profile);
  const home = path.join(profile, 'hands');
  const perms = path.join(tmp, 'perms.json');
  fs.writeFileSync(perms, JSON.stringify({ screen: false, ax: false, fda: false }));
  const prep = path.join(tmp, 'prepare.sh');
  fs.writeFileSync(prep, FAKE_PREPARE, { mode: 0o755 });
  const side = path.join(tmp, 'sidecar.js');
  fs.writeFileSync(side, fakeSidecar(tmp), { mode: 0o755 });
  const b = await launch(['about:blank'], { profile, args: ['--lang=en-US', `--meridian-test-agent-permissions=${perms}`,
    `--meridian-test-space-dive-prepare=${prep}`, `--meridian-test-space-dive-sidecar=${side}`] });
  try {
    await b.waitFor('!!app.$.settings');
    await b.eval(`app.$.settings.show([], 'spacedive')`);
    await b.waitFor(`!!${q('#diveOn')}`, 10000);
    assert.equal(await b.eval(`${q('#diveOn')}.checked`), false, 'off at first');
    assert.equal(fs.existsSync(home), false, 'nothing prepared before it is on');

    // On: what's new first. Preparing has started already.
    await b.click(q('#diveOn'));
    await b.waitFor(`${q('#diveSheet')}?.dataset.step === 'intro'`);
    assert.match(await b.eval(`${q('#diveSheet')}.textContent.replace(/\\s+/g, ' ')`), /New in Meridian · Space Dive/);
    await b.click(q('#diveTry'));
    await b.waitFor(`${q('#diveSheet')}?.dataset.step === 'perms'`);
    // The ring moves while the permissions wait.
    await b.waitFor(`${q('#divePrep')}?.dataset.phase === 'runtime' || ${q('#divePrep')}?.dataset.phase === 'model'`, 10000);
    assert.equal(await b.eval(`${q('#divePermsNext')}.disabled`), true, 'Next waits for both permissions');

    // Screen Recording: asked through Meridian Agents (logged by the test switch), noticed by polling.
    await b.click(`${SET}.querySelector('.dive-step.cur button[data-kind="screen"]')`);
    await until(() => fs.existsSync(perms + '.log') && fs.readFileSync(perms + '.log', 'utf8').includes('screen'), 5000, 'screen asked');
    fs.writeFileSync(perms, JSON.stringify({ screen: true, ax: false, fda: false }));
    await b.waitFor(`${SET}.querySelector('.dive-step.ok[data-kind="screen"]')`, 6000);
    await b.click(`${SET}.querySelector('.dive-step.cur button[data-kind="ax"]')`);
    await until(() => fs.readFileSync(perms + '.log', 'utf8').includes('ax'), 5000, 'ax asked');
    fs.writeFileSync(perms, JSON.stringify({ screen: true, ax: true, fda: false }));
    await b.waitFor(`!${q('#divePermsNext')}.disabled`, 6000);

    // Prepared: the sidecar runs under Meridian Agents, with Meridian's pid to watch.
    const s1 = await until(() => readJson(path.join(tmp, 'sidecar.json')), 15000, 'the sidecar');
    assert.equal(fs.readFileSync(path.join(home, 'prepare.parent'), 'utf8').trim(), String(b.proc.pid));
    const parent = execFileSync('ps', ['-o', 'comm=', '-p', String(s1.ppid)], { encoding: 'utf8' }).trim();
    assert.equal(parent, path.join(home, "Meridian Space Dive.app/Contents/MacOS/Meridian Space Dive"), "under its own top-level copy");
    assert.equal(s1.argv[s1.argv.indexOf('--parent-pid') + 1], String(b.proc.pid));

    // The shortcut: pressed in the page, or "Press it for me" (the sidecar shows its bar).
    await b.click(q('#divePermsNext'));
    await b.waitFor(`${q('#diveSheet')}?.dataset.step === 'hotkey'`);
    await b.waitFor(`!!${q('#divePressForMe')}`);
    await b.click(q('#divePressForMe'));
    await b.waitFor(`${q('#diveKeys')}.classList.contains('hit')`);
    await b.click(q('#diveHotkeyNext'));
    await b.waitFor(`${q('#diveSheet')}?.dataset.step === 'done'`);
    assert.match(await b.eval(`${q('#diveSheet')}.textContent.replace(/\\s+/g, ' ')`), /Space Dive is ready/);
    await b.click(q('#diveDone'));
    await b.waitFor(`!${q('#diveSheet')}`);
    // Seen once: on again later goes straight to work.
    assert.deepEqual(readJson(path.join(home, 'settings.json')), { enabled: true, introSeen: true, hotkeySeen: true });
    assert.equal(await b.eval(`!!${q('#diveSetUp')}`), false, 'nothing left to set up');

    // The sidecar ends: it comes back.
    process.kill(s1.pid, 'SIGKILL');
    const s2 = await until(() => { const s = readJson(path.join(tmp, 'sidecar.json')); return s && s.pid !== s1.pid && alive(s.pid) && s; }, 10000, 'a new sidecar');

    // Off: it stops (and stays stopped).
    await b.click(q('#diveOn'));
    await until(() => !alive(s2.pid), 8000, 'the sidecar to stop');
    await sleep(2500);
    assert.equal(readJson(path.join(tmp, 'sidecar.json')).pid, s2.pid, 'not started again while off');

    // Advanced › Delete: the runtime and the model go, the first run stays seen.
    await b.eval(`(${SET}.querySelector('.dive-adv').open = true, true)`);
    await b.click(q('#diveDelete'));
    await b.click(q('#diveDeleteYes'));
    await until(() => !fs.existsSync(path.join(home, 'ready')) && !fs.existsSync(path.join(home, 'venv')), 5000, 'the delete');
    assert.deepEqual(fs.readdirSync(home), ['settings.json']);
  } finally {
    await b.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Space Dive: on at the last run, it prepares and starts again with the browser', { skip: !supported }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-dive-')));
  const profile = path.join(tmp, 'p');
  fs.mkdirSync(path.join(profile, 'hands'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'hands', 'settings.json'), JSON.stringify({ enabled: true, introSeen: true, hotkeySeen: true }));
  const prep = path.join(tmp, 'prepare.sh');
  fs.writeFileSync(prep, FAKE_PREPARE, { mode: 0o755 });
  const side = path.join(tmp, 'sidecar.js');
  fs.writeFileSync(side, fakeSidecar(tmp), { mode: 0o755 });
  const b = await launch(['about:blank'], { profile, args: ['--lang=en-US',
    `--meridian-test-space-dive-prepare=${prep}`, `--meridian-test-space-dive-sidecar=${side}`] });
  let pid = 0;
  try {
    const s = await until(() => readJson(path.join(tmp, 'sidecar.json')), 15000, 'the sidecar');
    pid = s.pid;
    assert.ok(alive(pid));
  } finally {
    await b.close();
  }
  // Meridian gone: the sidecar goes too (it watches --parent-pid).
  await until(() => !alive(pid), 8000, 'the sidecar to end with Meridian');
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Meridian's MCP, as Claude Code calls it (`Meridian --mcp-bridge`).
function bridge(profile) {
  const proc = spawn(APP, ['--mcp-bridge', `--user-data-dir=${profile}`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let next = 1;
  readline.createInterface({ input: proc.stdout }).on('line', (line) => { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  const request = (method, params = {}) => new Promise((resolve) => { const id = next++; waiting.set(id, resolve); proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const call = async (name, args = {}) => {
    const r = (await request('tools/call', { name, arguments: args })).result;
    const t = r.content[0].text;
    return r.isError ? { error: t } : { value: JSON.parse(t) };
  };
  return { request, call, close: () => proc.kill() };
}

test('Space Dive: agents ask for it over MCP (computer_do), and hear when it is off', { skip: !supported }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-dive-')));
  const profile = path.join(tmp, 'p');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { agent_access: 'full', agent_access_decided: true } }));
  const prep = path.join(tmp, 'prepare.sh');
  fs.writeFileSync(prep, FAKE_PREPARE, { mode: 0o755 });
  const side = path.join(tmp, 'sidecar.js');
  fs.writeFileSync(side, fakeSidecar(tmp), { mode: 0o755 });
  const b = await launch(['about:blank'], { profile, args: ['--lang=en-US',
    `--meridian-test-space-dive-prepare=${prep}`, `--meridian-test-space-dive-sidecar=${side}`] });
  const mcp = bridge(profile);
  try {
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const tools = (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    assert.ok(tools.includes('computer_do'), 'computer_do is offered');
    // Off: a plain answer, not a hang.
    assert.match((await mcp.call('computer_do', { goal: 'Turn on Dark Mode' })).error, /Space Dive isn.t running/);
    // On: the goal goes to the sidecar, its result comes back.
    await b.waitFor('!!app.$.settings');
    await b.eval(`app.$.settings.show([], 'spacedive')`);
    await b.click(q('#diveOn'));
    await until(() => readJson(path.join(tmp, 'sidecar.json')), 15000, 'the sidecar');
    const r = await mcp.call('computer_do', { goal: 'Turn on Dark Mode' });
    assert.deepEqual(r.value, { outcome: 'done', say: 'Done: Turn on Dark Mode', allow: false });
  } finally {
    mcp.close();
    await b.close();
    // Meridian gone: the sidecar and the Space Dive copy running it end too. Until they have, launchd
    // holds them as orphans, which the space guard after the test would take for an app macOS started.
    const s = readJson(path.join(tmp, 'sidecar.json'));
    if (s) await until(() => !alive(s.pid) && !alive(s.ppid), 8000, 'the sidecar to end with Meridian');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
