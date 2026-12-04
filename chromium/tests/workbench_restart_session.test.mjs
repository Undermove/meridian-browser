// restartSession(t): one Claude Code or Codex tab started again in place. Its process is stopped, then
// the same session is resumed in the same tab spot (`claude --resume <id>` with the same permission
// mode, model and Remote Control; `codex resume <id>`), under the same name, and the tab that was in
// front stays in front. No button yet (the UI comes from a mockup later): the page calls it.
// Stand-ins only: no real Claude Code or Codex runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Logs how it was started and its pid; reports its session, mode and model through the status line
// and the hooks, as Claude Code does. A new session is s1.
const FAKE_CLAUDE = `#!/usr/bin/python3
import json, os, subprocess, sys
args = sys.argv[1:]
cwd = os.getcwd()
open(os.path.join(cwd, 'claude.log'), 'a').write(json.dumps({'pid': os.getpid(), 'args': args}) + '\\n')
settings = json.load(open(args[args.index('--settings') + 1]))
sid = args[args.index('--resume') + 1] if '--resume' in args else 's1'
mode = args[args.index('--permission-mode') + 1] if '--permission-mode' in args else 'acceptEdits'
model = args[args.index('--model') + 1] if '--model' in args else 'claude-sonnet-5'
env = dict(os.environ, HOME=os.path.join(cwd, 'home'))
env.pop('CLAUDE_CONFIG_DIR', None)
for entry in settings.get('hooks', {}).get('UserPromptSubmit', []):
  for h in entry['hooks']:
    subprocess.run(h['command'], shell=True, input=json.dumps({'hook_event_name': 'UserPromptSubmit', 'session_id': sid, 'cwd': cwd, 'permission_mode': mode, 'prompt': 'hi'}), text=True)
status = {'session_id': sid, 'session_name': 'Session ' + sid, 'model': {'id': model, 'display_name': model},
          'workspace': {'project_dir': cwd, 'current_dir': cwd}, 'context_window': {'context_window_size': 200000, 'used_percentage': 5}}
subprocess.run(settings['statusLine']['command'], shell=True, input=json.dumps(status), text=True, capture_output=True, env=env)
print('CLAUDE ' + ' '.join(a for a in args if not a.startswith('{') and '/' not in a), flush=True)
for line in sys.stdin: pass
`;
const FAKE_CODEX = `#!/usr/bin/python3
import json, os, sys
open(os.path.join(os.getcwd(), 'codex.log'), 'a').write(json.dumps({'pid': os.getpid(), 'args': sys.argv[1:]}) + '\\n')
print('CODEX ' + ' '.join(sys.argv[1:3]), flush=True)
for line in sys.stdin: pass
`;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('restartSession restarts a Claude Code or Codex tab in place with the same session and flags', { skip: process.platform === 'win32' && 'the stand-ins are POSIX scripts' }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rs-')));
  fs.mkdirSync(path.join(project, 'home'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  fs.writeFileSync(path.join(bin, 'claude'), FAKE_CLAUDE, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'codex'), FAKE_CODEX, { mode: 0o755 });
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
    // No button of its own yet.
    assert.equal(await wb.eval(`!!document.querySelector('[data-a="restart-session"], .restart-session')`), false);
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
