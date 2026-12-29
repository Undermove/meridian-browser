// Agents drive the Workbench over Meridian's MCP (meridianbrowser.app/workbench-mcp): list its tabs and
// terminals, open a terminal in a project, split, read the screen and the output, type, and wait for
// output, a status or the end. Through the real bridge (`Meridian --mcp-bridge`), as Claude Code calls it.
// Read-only access refuses what types or opens. 1.6 had none of these tools: these fail there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { launch, APP } from './harness.mjs';
import { oscReport } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 'app.$.tabstrip';
// What the agent types, for the shell the terminal runs: a POSIX shell, or PowerShell on Windows. Each
// command's output differs from its own text, so a match is the output, not the echo of what was typed.
const WINDOWS = process.platform === 'win32';
const SAY_42 = WINDOWS ? `echo ('MCP-' + 6*7)` : 'echo MCP-$((6*7))';
const TICKS = WINDOWS ? `foreach ($i in 1..3) { echo "tick-$i"; sleep -m 300 }` : 'for i in 1 2 3; do echo tick-$i; sleep 0.3; done';

function profileWith(meridian) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({ meridian }));
  return dir;
}

function bridge(profile) {
  const proc = spawn(APP, ['--mcp-bridge', `--user-data-dir=${profile}`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let next = 1;
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  const request = (method, params = {}) => new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name, args = {}) => {
    const r = (await request('tools/call', { name, arguments: args })).result;
    const c = r.content[0];
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return { error: r.isError ? c.text : null, value: !r.isError ? parse(c.text) : null };
  };
  return { request, call, close: () => proc.kill() };
}

// A Workbench with the project open and one shell in it, and an MCP client.
async function start(meridian) {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const profile = profileWith(meridian);
  // A home of its own for the shells: the person's .zshrc takes a second, over ten on a busy Mac.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-home-'));
  fs.writeFileSync(path.join(home, '.zshrc'), '');
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${project}`], env: { HOME: home } });
  await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
  await b.eval(`${T}.openUrl('chrome://workbench')`);
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) {
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
  }
  await wb.eval(`launch('shell').then((t) => t.id)`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
  return { b, wb, mcp, project, done: async () => { mcp.close(); wb.close(); await b.close(); for (const d of [profile, project, home]) fs.rmSync(d, { recursive: true, force: true }); } };
}

const ok = (r) => { assert.ok(!r.error, r.error); return r.value; };

test('an agent opens, splits, types into, reads and waits on Workbench terminals over MCP', async () => {
  const { wb, mcp, project, done } = await start({ agent_access: 'full' });
  try {
    // The tools are offered.
    const tools = (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    for (const name of ['workbench_list', 'workbench_open', 'workbench_split', 'workbench_read', 'workbench_send', 'workbench_wait']) assert.ok(tools.includes(name), `${name} is offered`);

    // The Workbench tab, its project and its shell.
    let list = ok(await mcp.call('workbench_list')).workbench_tabs;
    assert.equal(list.length, 1);
    assert.equal(list[0].project, project);
    assert.equal(list[0].terminals.length, 1);
    const first = list[0].terminals[0];
    assert.equal(first.kind, 'shell');
    assert.equal(first.running, true);
    assert.match(first.terminal_id, /^\d+:t\d+$/);

    // A new terminal in the project, named, running a command; its output is waited for.
    const runner = ok(await mcp.call('workbench_open', { project, kind: 'shell', name: 'Runner', command: SAY_42 }));
    assert.equal(runner.name, 'Runner');
    await wb.waitFor(`S.terms.length === 2 && termName(S.terms[1]) === 'Runner'`);
    let w = ok(await mcp.call('workbench_wait', { terminal_id: runner.terminal_id, until: 'output', pattern: 'MCP-\\d+', since: 0, timeout_ms: 15000 }));
    assert.equal(w.matched, true, JSON.stringify(w));
    assert.equal(w.match, 'MCP-42');

    // Typed, then the answer from that point on.
    const { position } = ok(await mcp.call('workbench_send', { terminal_id: runner.terminal_id, text: TICKS, submit: true }));
    w = ok(await mcp.call('workbench_wait', { terminal_id: runner.terminal_id, until: 'output', pattern: 'tick-3', since: position, timeout_ms: 15000 }));
    assert.equal(w.matched, true, JSON.stringify(w));
    assert.match(w.output, /tick-1[\s\S]*tick-2[\s\S]*tick-3/);
    // Nothing more comes: a timeout, not an error.
    w = ok(await mcp.call('workbench_wait', { terminal_id: runner.terminal_id, until: 'output', pattern: 'never-printed', timeout_ms: 600 }));
    assert.equal(w.matched, false);

    // The screen as shown, and the output as plain text (no escape sequences).
    const screen = ok(await mcp.call('workbench_read', { terminal_id: runner.terminal_id }));
    assert.match(screen.text, /tick-3/);
    assert.ok(screen.rows > 0 && screen.cols > 0 && screen.cursor);
    const output = ok(await mcp.call('workbench_read', { terminal_id: runner.terminal_id, mode: 'output', lines: 20 }));
    assert.match(output.text, /tick-2\ntick-3/);
    assert.ok(!output.text.includes('\x1b'), 'plain text');

    // Split: the two side by side on the page, then a third opened under the first.
    ok(await mcp.call('workbench_split', { terminal_id: first.terminal_id, other_terminal_id: runner.terminal_id }));
    await wb.waitFor(`document.querySelector('#term-host').dataset.split === 'right' && [...document.querySelectorAll('#term-host .term')].filter((e) => !e.classList.contains('hidden')).length === 2`);
    const widths = await wb.eval(`[...document.querySelectorAll('#term-host .term:not(.hidden)')].map((e) => Math.round(e.getBoundingClientRect().width))`);
    const host = await wb.eval(`Math.round(document.querySelector('#term-host').getBoundingClientRect().width)`);
    assert.ok(widths.every((x) => x < host * 0.6), `each takes about half: ${widths} of ${host}`);
    const third = ok(await mcp.call('workbench_split', { terminal_id: first.terminal_id, direction: 'down', kind: 'shell' }));
    await wb.waitFor(`S.terms.length === 3 && document.querySelector('#term-host').dataset.split === 'down'`);

    // A status: a program in it reports "needs you" (OSC 7501), and the wait sees it.
    ok(await mcp.call('workbench_send', { terminal_id: third.terminal_id, text: oscReport(project, 'state=blocked:kind=question', 30), submit: true }));
    w = ok(await mcp.call('workbench_wait', { terminal_id: third.terminal_id, until: 'status', status: 'needs_you', timeout_ms: 15000 }));
    assert.equal(w.matched, true, JSON.stringify(w));
    list = ok(await mcp.call('workbench_list')).workbench_tabs;
    const t3 = list[0].terminals.find((t) => t.terminal_id === third.terminal_id);
    assert.equal(t3.status, 'needs_you');
    assert.equal(t3.program_status?.kind, 'question');

    // Ctrl-C, then the end: exit is waited for, with its code.
    ok(await mcp.call('workbench_send', { terminal_id: runner.terminal_id, text: 'exit 3', submit: true }));
    w = ok(await mcp.call('workbench_wait', { terminal_id: runner.terminal_id, until: 'exit', timeout_ms: 15000 }));
    assert.equal(w.matched, true);
    assert.equal(w.running, false);
    assert.equal(w.exit_code, 3);

    // Mistakes are errors, not hangs.
    assert.match((await mcp.call('workbench_read', { terminal_id: '1:t99' })).error, /no such Workbench terminal/);
    assert.match((await mcp.call('workbench_send', { terminal_id: runner.terminal_id, text: 'x' })).error, /ended/);
    assert.match((await mcp.call('workbench_wait', { terminal_id: first.terminal_id, until: 'output', pattern: '(' })).error, /pattern/);
  } finally {
    await done();
  }
});

test('read-only agent access lists and reads the Workbench but may not type into it or open terminals', async () => {
  const { wb, mcp, project, done } = await start({ agent_access: 'read' });
  try {
    const list = ok(await mcp.call('workbench_list')).workbench_tabs;
    const id = list[0].terminals[0].terminal_id;
    ok(await mcp.call('workbench_read', { terminal_id: id, mode: 'output' }));
    assert.match((await mcp.call('workbench_send', { terminal_id: id, text: 'touch pwned', submit: true })).error, /read-only/);
    assert.match((await mcp.call('workbench_open', { project })).error, /read-only/);
    assert.match((await mcp.call('workbench_split', { terminal_id: id })).error, /read-only/);
    await sleep(500);
    assert.equal(await wb.eval('S.terms.length'), 1);
    assert.equal(fs.existsSync(path.join(project, 'pwned')), false);
  } finally {
    await done();
  }
});
