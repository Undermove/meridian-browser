// After Meridian restarts, each Claude Code chat comes back with `claude --resume <id>` and goes on by
// itself. 1.7.0 typed "continue" (and a "/rename <name>") into the terminal on a timer: Claude Code,
// slow to load a long session, wasn't ready, and the words stayed in its input unsent (07.12: chats
// sat at "> continue"; the person's next message became "/rename Meridian MacOS\ncontinue …").
// Now nothing is typed: "continue" is the first prompt and the name is --name, on the command line.
// A chat that survived in the session host isn't started again and gets nothing typed either.
// The stand-in is slow to show its prompt, as Claude Code resuming a long session is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';
import { READ_LINES, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The session host is macOS's for now: on Windows the terminals live in the browser.
const skipHost = process.platform === 'win32' && 'the session host is macOS only for now';
const T = 'app.$.tabstrip';

// A stand-in Claude Code: --help lists --name as Claude Code's does; each run writes its arguments
// (.argv-claude-<n>); a new session is s1, s2…, a resumed one keeps its id. It shows nothing for 2.5 s
// (loading), then its input box (a rule, then ❯), and logs each line typed into it (.typed-<sid>),
// with the first prompt from its command line too. It prints its terminal's size at start and on
// SIGWINCH (SIZE-<cols>-<rows>).
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path'), cp = require('child_process');
${READ_LINES}
const args = process.argv.slice(2);
if (args.includes('--help')) {
  process.stdout.write('Usage: claude [options] [command] [prompt]\\n  -n, --name <name>  Set a display name for this session\\n  -r, --resume [value]  Resume\\n');
  process.exit(0);
}
const cwd = process.cwd();
const n = fs.readdirSync(cwd).filter((f) => f.startsWith('.argv-claude-')).length + 1;
fs.writeFileSync(path.join(cwd, '.argv-claude-' + n), JSON.stringify(args));
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const counter = path.join(cwd, '.sessions');
let sid;
if (args.includes('--resume')) sid = args[args.indexOf('--resume') + 1];
else {
  const k = fs.existsSync(counter) ? parseInt(fs.readFileSync(counter, 'utf8'), 10) + 1 : 1;
  fs.writeFileSync(counter, String(k));
  sid = 's' + k;
}
const size = () => process.stdout.write('SIZE-' + process.stdout.columns + '-' + process.stdout.rows + '\\n');
process.stdout.on('resize', size);
size();
const home = path.join(cwd, 'home');
const env = { ...process.env, HOME: home, USERPROFILE: home };
delete env.CLAUDE_CONFIG_DIR;
for (const entry of (settings.hooks || {}).SessionStart || []) {
  for (const h of entry.hooks) cp.spawnSync(h.command, { shell: true, input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, cwd }), encoding: 'utf8', stdio: ['pipe', 'inherit', 'inherit'] });
}
const status = { session_id: sid, session_name: 'Session ' + sid, model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
  workspace: { project_dir: cwd, current_dir: cwd }, context_window: { context_window_size: 200000, used_percentage: 10 } };
cp.spawnSync(settings.statusLine.command, { shell: true, input: JSON.stringify(status), encoding: 'utf8', env });
const log = path.join(cwd, '.typed-' + sid);
fs.appendFileSync(log, '');
const first = args.includes('--') ? args[args.indexOf('--') + 1] : '';
if (first) fs.appendFileSync(log, 'ARG ' + first + '\\n');
const box = () => process.stdout.write('\\u2500'.repeat(40) + '\\n\\u276f ');
setTimeout(() => {
  process.stdout.write((args.includes('--resume') ? 'RESUMED ' : 'NEW ') + sid + '\\n');
  box();
  readLines((line) => {
    fs.appendFileSync(log, 'TYPED ' + line + '\\n');
    process.stdout.write('GOT ' + line.trim() + '\\n');
    box();
  });
}, 2500);
`;

const termText = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join('\\n'); })()`;
const argvOf = (project, n) => JSON.parse(fs.readFileSync(path.join(project, `.argv-claude-${n}`), 'utf8'));
const argvCount = (project) => fs.readdirSync(project).filter((f) => f.startsWith('.argv-claude-')).length;
const typed = (project, sid) => { try { return fs.readFileSync(path.join(project, `.typed-${sid}`), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const sweep = (profile) => { try { execFileSync('pkill', ['-f', `meridian-session-token=${fs.realpathSync(profile)}`]); } catch {} };

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-wr-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'];
  return { project, bin, profile, args };
}

async function openWorkbench(b) {
  await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
  let wb = await b.page('chrome://workbench', 4000).catch(() => null);
  if (!wb) {
    await b.eval(`${T}.openUrl('chrome://workbench')`);
    wb = await b.page('chrome://workbench');
  }
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) {
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
  }
  return wb;
}

// Two named Claude Code chats, each with its prompt up.
async function twoNamedChats(wb) {
  for (const [i, name] of [[0, 'Meridian MacOS'], [1, 'Видео про кофейни']]) {
    await wb.eval(`launch('claude').then((t) => !!t)`);
    await wb.waitFor(`S.terms[${i}]?.sessionId === 's${i + 1}'`, 15000);
    await wb.waitFor(`${termText(i)}.includes('NEW s${i + 1}')`, 15000);
    await wb.eval(`(saveTermName(S.terms[${i}], ${JSON.stringify(name)}), renderTermTabs(), true)`);
  }
  // The names reach Claude Code (/rename, typed once each prompt is up) and the saved list.
  await wb.waitFor(`(S.savedSessions.get(S.project.root) || '').includes('Видео про кофейни')`, 10000);
}

test('chats resumed after a restart get "continue" and their names on the command line, nothing typed into them, at xterm\'s size', async () => {
  const { project, bin, profile, args } = setup();
  let b, wb;
  try {
    b = await launch(['about:blank'], { profile, args });
    wb = await openWorkbench(b);
    await twoNamedChats(wb);
    for (const sid of ['s1', 's2']) {
      for (let i = 0; i < 50 && !typed(project, sid).some((l) => l.startsWith('TYPED /rename')); i++) await sleep(200);
    }
    // Typed into a ready prompt, each name went in as one line, taken.
    assert.deepEqual(typed(project, 's1'), ['TYPED /rename Meridian MacOS']);
    assert.deepEqual(typed(project, 's2'), ['TYPED /rename Видео про кофейни']);
    await sleep(1500);

    // Meridian quits (an update) and starts again: no session host here, so both are resumed.
    wb.close();
    await b.quit();
    const runs = argvCount(project);
    b = await launch([], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor('S.terms.length === 2', 20000);
    await wb.waitFor(`${termText(0)}.includes('RESUMED s1') && ${termText(1)}.includes('RESUMED s2')`, 20000);

    // Their command lines: the name as --name, "continue" as the first prompt, after "--".
    for (const [k, sid, name] of [[1, 's1', 'Meridian MacOS'], [2, 's2', 'Видео про кофейни']]) {
      const argv = argvOf(project, runs + k);
      assert.equal(argv[argv.indexOf('--resume') + 1], sid);
      assert.equal(argv[argv.indexOf('--name') + 1], name, `${sid} is named on its command line: ${JSON.stringify(argv)}`);
      assert.deepEqual(argv.slice(-2), ['--', 'continue'], `${sid}: "continue" is its prompt: ${JSON.stringify(argv)}`);
    }
    // Nothing typed into either, before its prompt showed or after.
    await sleep(4000);
    for (const sid of ['s1', 's2']) {
      assert.deepEqual(typed(project, sid).filter((l) => l !== 'TYPED /rename Meridian MacOS' && l !== 'TYPED /rename Видео про кофейни'), ['ARG continue'], `${sid}: only its command line's prompt`);
    }
    // Their input is empty: the person's next keystrokes are theirs alone.
    await wb.eval(`(() => { window.workbench.ptyWrite(S.terms[0].id, 'hello\\r'); return true; })()`);
    await wb.waitFor(`${termText(0)}.includes('GOT hello')`, 10000);
    assert.equal(typed(project, 's1').at(-1), 'TYPED hello');

    // Each one's pty at its xterm's size, the one behind the other too (it printed its size last).
    for (const i of [0, 1]) {
      await wb.waitFor(`(() => { const m = [...${termText(i)}.matchAll(/SIZE-(\\d+)-(\\d+)/g)].pop(); return !!m && Number(m[1]) === S.terms[${i}].xterm.cols && Number(m[2]) === S.terms[${i}].xterm.rows; })()`, 5000)
        .catch(async () => assert.fail(`chat ${i + 1}: the program's size (${[...(await wb.eval(termText(i))).matchAll(/SIZE-\d+-\d+/g)].pop()}) isn't xterm's (${await wb.eval(`S.terms[${i}].xterm.cols + '×' + S.terms[${i}].xterm.rows`)})`));
    }
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    for (const d of [project, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('a chat that kept running in the session host through a relaunch is not started again and gets nothing typed', { skip: skipHost }, async () => {
  const { project, bin, profile, args: base } = setup();
  const args = [...base, '--meridian-term-host-test'];
  let b, wb;
  try {
    b = await launch(['about:blank'], { profile, args });
    wb = await openWorkbench(b);
    await twoNamedChats(wb);
    for (const sid of ['s1', 's2']) {
      for (let i = 0; i < 50 && !typed(project, sid).some((l) => l.startsWith('TYPED /rename')); i++) await sleep(200);
    }
    const before = { s1: typed(project, 's1'), s2: typed(project, 's2') };
    await sleep(1500);
    wb.close();
    await b.quit();
    const runs = argvCount(project);
    b = await launch([], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor('S.terms.length === 2', 20000);
    await wb.waitFor(`${termText(0)}.includes('kept running') && ${termText(1)}.includes('kept running')`, 15000);
    await sleep(5000);
    assert.equal(argvCount(project), runs, 'not started again');
    assert.deepEqual({ s1: typed(project, 's1'), s2: typed(project, 's2') }, before, 'nothing typed into them');
  } finally {
    await b?.eval(`${T}.handler_.testCommand(39735)`).catch(() => {});  // Quit and End Agents
    try { wb?.close(); } catch {}
    await b?.close();
    sweep(profile);
    for (const d of [project, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
