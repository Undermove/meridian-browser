// restartSession(t): one Claude Code or Codex tab started again in place. Its process is stopped, then
// the same session is resumed in the same tab spot (`claude --resume <id>` with the same permission
// mode, model and Remote Control; `codex resume <id>`), under the same name, and the tab that was in
// front stays in front. Called here directly; the chat's ⋯ menu that uses it: workbench_chat_actions.test.mjs.
// Stand-ins only: no real Claude Code or Codex runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Logs how it was started and its pid; reports its session, mode and model through the status line
// and the hooks, as Claude Code does. A new session is s1.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const args = process.argv.slice(2);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const cwd = process.cwd();
fs.appendFileSync(path.join(cwd, 'claude.log'), JSON.stringify({ pid: process.pid, args }) + '\\n');
const settings = JSON.parse(fs.readFileSync(after('--settings'), 'utf8'));
const sid = after('--resume') || 's1';
const mode = after('--permission-mode') || 'acceptEdits';
const model = after('--model') || 'claude-sonnet-5';
const env = { ...process.env, HOME: path.join(cwd, 'home'), USERPROFILE: path.join(cwd, 'home') };
delete env.CLAUDE_CONFIG_DIR;
for (const entry of (settings.hooks || {}).UserPromptSubmit || []) {
  for (const h of entry.hooks) {
    try { execSync(h.command, { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd, permission_mode: mode, prompt: 'hi' }), stdio: ['pipe', 'ignore', 'ignore'] }); } catch {}
  }
}
const status = { session_id: sid, session_name: 'Session ' + sid, model: { id: model, display_name: model },
  workspace: { project_dir: cwd, current_dir: cwd }, context_window: { context_window_size: 200000, used_percentage: 5 } };
try { execSync(settings.statusLine.command, { input: JSON.stringify(status), stdio: ['pipe', 'pipe', 'pipe'], env }); } catch {}
console.log('CLAUDE ' + args.filter((a) => !a.startsWith('{') && !a.includes('/') && !a.includes('\\\\')).join(' '));
process.stdin.resume();
`;
const FAKE_CODEX = `const fs = require('fs'), path = require('path');
fs.appendFileSync(path.join(process.cwd(), 'codex.log'), JSON.stringify({ pid: process.pid, args: process.argv.slice(2) }) + '\\n');
console.log('CODEX ' + process.argv.slice(2, 4).join(' '));
process.stdin.resume();
`;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('restartSession restarts a Claude Code or Codex tab in place with the same session and flags', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rs-')));
  fs.mkdirSync(path.join(project, 'home'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  standIn(bin, 'codex', FAKE_CODEX);
  const runs = (name) => { try { return fs.readFileSync(path.join(project, name), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    const tabs = `S.terms.map((t) => [t.kind, t.sessionId || '', t.custom || ''])`;

    // A Claude Code tab (session s1, accept edits, Sonnet), a Codex tab, then a shell tab in front.
    await wb.eval(`launch('claude').then((t) => !!t)`);
    await wb.waitFor(`S.terms[0]?.sessionId === 's1' && S.terms[0].permissionMode === 'acceptEdits' && S.terms[0].model === 'claude-sonnet-5'`, 15000);
    await wb.eval(`(saveTermName(S.terms[0], 'Checkout'), true)`);
    // Remote Control on, as typing /remote-control there records it.
    await wb.eval(`(S.terms[0].remote = true, true)`);
    await wb.eval(`launch('codex').then((t) => !!t)`);
    await wb.waitFor(`S.terms[1]?.kind === 'codex'`, 15000);
    // (Codex tells its session id through its notify hook after a turn: given here.)
    await wb.eval(`(S.terms[1].sessionId = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', true)`);
    await wb.eval(`launch('shell').then((t) => !!t)`);
    await wb.waitFor(`S.terms.length === 3 && S.activeTerm === S.terms[2]`);
    for (let i = 0; i < 100 && !(runs('claude.log').length && runs('codex.log').length); i++) await sleep(100);
    const firstClaude = runs('claude.log')[0];
    const firstCodex = runs('codex.log')[0];
    assert.ok(firstClaude && firstCodex, JSON.stringify(await wb.eval(`S.terms.map((t) => { const b = t.xterm.buffer.active; return [t.kind, [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join('|').slice(0, 400)]; })`)));
    const ptys = await wb.eval(`wb.ptyList().then((l) => l.length)`);

    // Claude Code: stopped, then resumed with its flags, in the same spot; the shell stays in front.
    const r1 = await wb.eval(`restartSession(S.terms[0]).then((t) => !!t && S.terms.indexOf(t))`);
    assert.equal(r1, 0, 'the new tab is where the old one was');
    for (let i = 0; i < 50 && runs('claude.log').length < 2; i++) await sleep(100);
    const again = runs('claude.log')[1];
    assert.ok(again, 'started again');
    assert.equal(alive(firstClaude.pid), false, 'the old process is gone');
    const a = again.args;
    assert.equal(a[a.indexOf('--resume') + 1], 's1');
    assert.equal(a[a.indexOf('--permission-mode') + 1], 'acceptEdits');
    assert.equal(a[a.indexOf('--model') + 1], 'claude-sonnet-5');
    assert.ok(a.includes('--remote-control'), a.join(' '));
    assert.deepEqual(await wb.eval(tabs), [['claude', 's1', 'Checkout'], ['codex', '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', ''], ['shell', '', '']]);
    assert.equal(await wb.eval(`S.activeTerm === S.terms[2]`), true, 'the tab in front stays in front');
    assert.equal(await wb.eval(`S.terms[0].remote === true && S.terms[0].permissionMode === 'acceptEdits'`), true);
    // Still one process per tab, and remembered for a restart under the same session.
    await wb.waitFor(`wb.ptyList().then((l) => l.filter((x) => !x.exited).length === ${ptys})`, 10000);
    await wb.waitFor(`wb.claudeSessions().then((l) => l.some((s) => s.id === 's1' && s.name === 'Checkout' && s.mode === 'acceptEdits' && s.remote === true))`, 10000);

    // Codex, from the front: `codex resume <id>`, still in front, still second.
    await wb.eval(`(activateTerm(S.terms[1]), true)`);
    const r2 = await wb.eval(`restartSession(S.terms[1]).then((t) => !!t && S.terms.indexOf(t))`);
    assert.equal(r2, 1);
    for (let i = 0; i < 50 && runs('codex.log').length < 2; i++) await sleep(100);
    assert.deepEqual(runs('codex.log')[1]?.args.slice(0, 2), ['resume', '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b']);
    assert.equal(alive(firstCodex.pid), false, 'the old Codex is gone');
    assert.equal(await wb.eval(`S.activeTerm === S.terms[1] && S.activeTerm.kind === 'codex'`), true);

    // Not a session tab: nothing happens.
    assert.equal(await wb.eval(`restartSession(S.terms[2]).then((t) => t)`), null);
    assert.equal(await wb.eval(`S.terms.length`), 3);
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
