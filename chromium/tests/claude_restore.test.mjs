// The Workbench's Claude Code tabs come back after the browser restarts (an update, say): each one
// opens again with `claude --resume <its session>`, in the permission mode it was in (bypass stays
// bypass), in the same order, with a name given by hand; a tab closed by hand stays closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in Claude Code: prints how it was started, then runs the status line from the --settings
// it was given, as Claude Code does after each answer. A new session gets the next id (s1, s2, …);
// --resume <id> continues that one.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const args = process.argv;
const after = (flag) => { const i = args.indexOf(flag); return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined; };
const settings = JSON.parse(fs.readFileSync(after('--settings'), 'utf8'));
const cwd = process.cwd();
const counter = path.join(cwd, '.sessions');
let sid;
const resume = after('--resume');
if (resume && !resume.startsWith('-')) {
  sid = resume;
  console.log('RESUMED ' + sid);
} else {
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) + 1 : 1;
  fs.writeFileSync(counter, String(n));
  sid = 's' + n;
  console.log('NEW ' + sid);
}
// The mode it runs in: the one it was started with, else the one the person switched to (⇧⇥):
// s1 bypass, s2 accept edits, s3 auto. Its hooks report it.
const modes = { s1: 'bypassPermissions', s2: 'acceptEdits', s3: 'auto' };
let mode = after('--permission-mode');
if (mode) console.log('MODE ' + mode);
else mode = modes[sid] || 'default';
for (const entry of (settings.hooks || {}).UserPromptSubmit || []) {
  for (const h of entry.hooks) {
    try { execSync(h.command, { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd, permission_mode: mode, prompt: 'hi' }), stdio: ['pipe', 'ignore', 'ignore'] }); } catch {}
  }
}
const status = { session_id: sid, session_name: 'Session ' + sid, model: { display_name: 'Opus 5.5' },
  workspace: { project_dir: cwd, current_dir: cwd }, context_window: { context_window_size: 200000, used_percentage: 10 } };
const env = { ...process.env, HOME: path.join(cwd, 'home'), USERPROFILE: path.join(cwd, 'home') };
delete env.CLAUDE_CONFIG_DIR;
try { execSync(settings.statusLine.command, { input: JSON.stringify(status), stdio: ['pipe', 'pipe', 'pipe'], env }); } catch {}
// It stays, as Claude Code does, whatever is typed (a restored tab is told to "continue").
process.stdin.resume();
`;

async function click(wb, expr) {
  const at = () => wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  let p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  // A hovered terminal tab shows its Remote Control badge, which moves its ✕: aimed again, as a
  // person's pointer would.
  await sleep(100);
  p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const key = (wb, k, code, vk, modifiers = 0) => Promise.all([]).then(async () => {
  await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
});
const tabNames = `[...document.querySelectorAll('#term-tab-list .ttab .name')].map((e) => e.textContent)`;
const termText = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join('\\n'); })()`;

async function openWorkbench(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
  let wb;
  try { wb = await b.page('chrome://workbench', 4000); } catch {
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
  }
  return wb;
}

test('after a restart the Workbench opens its Claude Code tabs again, resumed in their permission mode, in order, with their names; one closed by hand stays closed', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-cr-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'];
  let b, wb;
  try {
    b = await launch(['about:blank'], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project');
    // Three Claude Code sessions, each from the launcher.
    for (const n of [1, 2, 3]) {
      await wb.eval(`launch('claude').then((t) => !!t)`);
      await wb.waitFor(`${tabNames}.length === ${n} && ${tabNames}[${n - 1}] === 'Session s${n}'`, 15000);
    }
    // The second one renamed by hand. With the Chats list on, the strip over the terminal shows only
    // the session on screen: picked in the list first, then its name double-clicked on the strip.
    await click(wb, `document.querySelector('.chat-row[data-term="' + S.terms[1].id + '"]')`);
    await wb.waitFor(`S.activeTerm === S.terms[1]`);
    const p = await wb.eval(`(() => { const r = document.querySelectorAll('#term-tab-list .ttab')[1].querySelector('.name').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    assert.ok(p.x > 0 && p.y > 0, 'the name is on screen');
    for (const c of [1, 2]) {
      await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: c });
      await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: c });
    }
    await wb.waitFor(`!!document.querySelector('#term-tab-list .ttab input.rename')`);
    await key(wb, 'a', 'KeyA', 65, process.platform === 'darwin' ? 4 : 2); // ⌘A, Ctrl+A
    await wb.cdp.send('Input.insertText', { text: 'Login bug' });
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(`JSON.stringify(${tabNames}) === JSON.stringify(['Session s1', 'Login bug', 'Session s3'])`);
    // The third one closed by hand: picked in the list, its ✕ on the strip (nothing to confirm: ⇧⌘T
    // would bring it back for a minute).
    await click(wb, `document.querySelector('.chat-row[data-term="' + S.terms[2].id + '"]')`);
    await wb.waitFor(`S.activeTerm === S.terms[2]`);
    await click(wb, `document.querySelectorAll('#term-tab-list .ttab')[2].querySelector('.tab-close')`);
    await wb.waitFor(`${tabNames}.length === 2`);
    // The tab's address names the project, so the restored tab opens it again.
    assert.ok((await wb.eval('location.href')).includes('project='), 'the Workbench address names its project');
    await sleep(1500);  // the session is saved

    // The browser quits (as for an update) and starts again.
    wb.close();
    await b.quit();
    b = await launch([], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor('!!S.project', 15000);
    await wb.waitFor(`${tabNames}.length === 2`, 20000);
    await wb.waitFor(`JSON.stringify(${tabNames}) === JSON.stringify(['Session s1', 'Login bug'])`, 15000);
    await wb.waitFor(`${termText(0)}.includes('RESUMED s1')`, 10000);
    await wb.waitFor(`${termText(1)}.includes('RESUMED s2')`, 10000);
    // In the permission mode each was in.
    assert.ok((await wb.eval(termText(0))).includes('MODE bypassPermissions'), 'the first is in bypass again');
    assert.ok((await wb.eval(termText(1))).includes('MODE acceptEdits'), 'the second accepts edits again');
    assert.equal(fs.readFileSync(path.join(project, '.sessions'), 'utf8'), '3', 'no new session was started');
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    for (const d of [project, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('the Workbench page reloaded (several times, quickly) shows its running chats again and never starts them a second time', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-cr-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  // Each start of the stand-in leaves a line: a second copy of a chat shows here.
  const starts = path.join(project, '.starts');
  standIn(bin, 'claude', `require('fs').appendFileSync(${JSON.stringify(starts)}, process.argv.slice(2).join(' ') + '\\n');\n` + FAKE_CLAUDE);
  // In the session host, as on a person's Mac (tests keep terminals in the browser unless asked).
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-term-host-test'];
  let b, wb;
  try {
    b = await launch(['about:blank'], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project');
    for (const n of [1, 2]) {
      await wb.eval(`launch('claude').then((t) => !!t)`);
      await wb.waitFor(`${tabNames}.length === ${n} && ${tabNames}[${n - 1}] === 'Session s${n}'`, 15000);
    }
    await sleep(1500);  // the sessions are saved
    // Reloaded three times in a row (as a crash, ⌘R or an update of its page does).
    for (let i = 0; i < 3; i++) {
      await wb.cdp.send('Page.reload', {});
      await sleep(i < 2 ? 150 : 0);
    }
    wb.close();
    wb = await b.page('chrome://workbench');
    await wb.waitFor('!!S.project && !S.termsLoading', 15000);
    await wb.waitFor(`${tabNames}.length === 2`, 15000);
    await sleep(3000);  // a restore that went wrong would have started its copies by now
    assert.equal(await wb.eval(`${tabNames}.length`), 2, 'two chats, not four');
    const lines = fs.readFileSync(starts, 'utf8').trim().split('\n');
    assert.equal(lines.filter((l) => l.includes('--resume')).length, 0, `no chat started again: ${lines.join(' | ')}`);
    assert.ok((await wb.eval(termText(0))).includes('NEW s1'), 'the first chat is the running one');
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    try { (await import('node:child_process')).execFileSync('pkill', ['-f', `meridian-session-token=${fs.realpathSync(profile)}`]); } catch {}
    for (const d of [project, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
