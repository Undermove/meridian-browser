// Studio's own view: repositories with their chats on the left, a plain chat with the agent's work
// folded, and a panel with the changes, where a click on a line leaves a note for the next message.
// A stand-in Claude Code (JavaScript, so on Windows too): nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { realGit, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Every message: reads game.js, makes the explosion bigger, answers. «push» asks for permission first.
const FAKE_CLAUDE = String.raw`const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const args = process.argv.slice(2), cwd = process.cwd();
fs.appendFileSync(path.join(cwd, '.argv'), JSON.stringify(args) + '\n');
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const sid = path.basename(cwd) + '-' + process.pid;
const tdir = path.join(cwd, '.transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, sid + '.jsonl'); fs.writeFileSync(tpath, '');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const say = (s) => process.stdout.write(s + '\n');
const ev = (event, f) => JSON.stringify({ hook_event_name: event, session_id: sid, transcript_path: tpath, cwd, ...f });
const run = (cmd, input) => { try { return execSync(cmd, { input, encoding: 'utf8' }); } catch (e) { return e.stdout || ''; } };
function hook(event, f = {}) {
  for (const e of settings.hooks[event] || []) {
    const m = e.matcher || '*';
    if (m !== '*' && !m.split('|').includes(f.tool_name || '')) continue;
    for (const h of e.hooks) if (!h.command.includes('secret-guard --permission')) run(h.command, ev(event, f));
  }
}
let n = 0;
const line = (kind, content) => fs.appendFileSync(tpath, JSON.stringify({ type: kind, uuid: 'l' + ++n, sessionId: sid, timestamp: new Date().toISOString(), message: { role: kind, content } }) + '\n');
function tool(name, input, act) {
  const id = 't' + ++n;
  line('assistant', [{ type: 'tool_use', id, name, input }]);
  hook('PreToolUse', { tool_name: name, tool_input: input, tool_use_id: id });
  sleep(700);
  if (act) act(id);
  line('user', [{ type: 'tool_result', tool_use_id: id, content: 'ok' }]);
  hook('PostToolUse', { tool_name: name, tool_input: input, tool_use_id: id, tool_response: {} });
}
let boom = 12;
function turn(prompt) {
  fs.appendFileSync(path.join(cwd, '.prompts'), JSON.stringify(prompt) + '\n');
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  line('assistant', [{ type: 'text', text: 'Let me see how it works now.' }]);
  const file = path.join(cwd, 'game.js');
  tool('Read', { file_path: file });
  if (prompt.includes('push')) {
    const inp = { command: 'git push origin main' };
    tool('Bash', inp, (id) => {
      const out = run(settings.hooks.PermissionRequest[0].hooks[0].command, ev('PermissionRequest', { tool_name: 'Bash', tool_input: inp }));
      fs.writeFileSync(path.join(cwd, '.answer'), out);
      say('ANSWER ' + JSON.stringify(out));
    });
    line('assistant', [{ type: 'text', text: 'Pushed.' }]);
  } else {
    const input = { file_path: file, old_string: 'spawn(' + boom + ')', new_string: 'spawn(' + boom * 10 + ')' };
    tool('Edit', input, () => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(input.old_string, input.new_string)));
    boom *= 10;
    line('assistant', [{ type: 'text', text: 'The explosion is **bigger** now.' }]);
  }
  hook('Stop');
  say('DONE');
}
if (process.stdin.isTTY) process.stdin.setRawMode(true);
hook('SessionStart', { model: 'claude-opus-5-5', source: 'startup' });
say('READY');
let buf = '';
process.stdin.on('data', (d) => {
  buf += d.toString('utf8');
  if (!/[\r\n]$/.test(buf) || !buf.includes('\x1b[201~')) return;
  const text = buf.replace(/\x1b\[20[01]~/g, '').trim();
  buf = '';
  if (text) turn(text);
});
`;

async function click(wb, sel) {
  const p = await wb.waitFor(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
}
async function key(wb, k, code, vk, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers });
}
async function say(wb, text) {
  await click(wb, '#st-input');
  await wb.cdp.send('Input.insertText', { text });
  await click(wb, '#st-send');
}
async function shot(wb, name) {
  if (!process.env.MERIDIAN_SHOTS) return;
  fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
  for (const [value, suffix] of [['light', ''], ['dark', '-dark']]) {
    await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await sleep(350); // (colours fade over)
    // (A locked screen draws no new frames: no picture then, and no test hanging on it.)
    const r = await Promise.race([wb.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(4000).then(() => null)]);
    if (r?.data) fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `${name}${suffix}.png`), Buffer.from(r.data, 'base64'));
  }
  await wb.cdp.send('Emulation.setEmulatedMedia', { features: [] });
}
const lines = (f) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
const text = (sel) => `(document.querySelector(${JSON.stringify(sel)})?.innerText || '')`;

test('Studio: chats by repository, the work folded, changes with a note on a line, the chat that waits one click away', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-view-')));
  const [alpha, beta] = ['alpha', 'beta'].map((n) => {
    const d = path.join(home, n);
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'game.js'), 'function explode() {\n  spawn(12);\n  shake();\n}\n');
    fs.writeFileSync(path.join(d, '.gitignore'), '.*\n');
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: d, stdio: 'ignore' });
    git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'start');
    return d;
  });
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin); // (on Windows a test's PATH has no git)
  // The person used Claude Code in beta: «Add a repository» offers it.
  const log = path.join(home, '.claude', 'projects', '-x-beta', 'b1.jsonl');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, `${JSON.stringify({ type: 'user', cwd: beta, sessionId: 'b1', message: { role: 'user', content: 'hi' } })}\n`);
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const args = [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, `--meridian-test-project=${alpha}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, '--lang=en-US'];
  const b = await launch(['about:blank'], { profile, args });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    // The Workbench's folder is the one Studio shows.
    await click(wb, '#open-folder');
    await wb.waitFor(`S.project?.root === ${JSON.stringify(alpha)}`, 15000);
    await click(wb, '#st-switch-dock [data-view="studio"]');
    // Nothing of the designer's Studio is left in sight.
    assert.equal(await wb.eval(`document.querySelectorAll('[data-pane="brand"], [data-starter], [data-demo], [data-tour-start]').length`), 0);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(alpha)} && ${text('.st-hello h2')}.includes('alpha')`, 15000);
    await wb.waitFor(`!!document.querySelector('[data-copyon]')`, 10000);
    await shot(wb, 'view-1-new');

    // A message starts the person's own agent there: none of Studio's folder rules.
    await say(wb, 'Make the explosion bigger');
    // At work: its latest remark and one line of what it does, not the whole log; a click opens the log.
    await wb.waitFor(`!!document.querySelector('.st-work.running .st-now')`, 20000);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed .st-step').length`), 0);
    assert.ok(await wb.eval(`document.querySelectorAll('#st-feed > .st-say').length`) <= 1);
    assert.match(await wb.eval(text('.st-work.running')), /\d+ steps?/);
    assert.equal(await wb.eval(`!!document.querySelector('.st-thinking')`), false, 'said once');
    await shot(wb, 'view-2-working');
    await wb.eval(`document.querySelector('.st-work.running .st-work-h')?.click()`);
    assert.ok(await wb.eval(`!document.querySelector('.st-work.running') || document.querySelectorAll('.st-work.running .st-step').length > 0`));
    await wb.waitFor(`${text('#st-feed')}.includes('The explosion is bigger now.')`, 20000);
    await wb.waitFor(`!document.querySelector('.st-work.running')`, 10000);
    assert.equal(lines(path.join(alpha, '.argv')).length, 1);
    assert.doesNotMatch(JSON.stringify(lines(path.join(alpha, '.argv'))[0]), /original files/);
    // Done: one line for the work, the answer, the changes.
    assert.match(await wb.eval(text('.st-work')), /^Worked for \d+s · 2 steps$/);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-feed .st-step').length`), 0);
    await wb.waitFor(`/Files changed: 1\\s*\\+1\\s*−1/.test(${text('.st-changes')})`, 10000);
    await click(wb, '.st-work-h');
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-step').length === 2 && ${text('.st-work-b')}.includes('Let me see how it works now.')`);
    await click(wb, '.st-work-h');
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-step').length === 0`);

    // Changes: git's lines with their numbers; a note on one goes with the next message.
    await click(wb, '.st-changes [data-panel="diff"]');
    await wb.waitFor(`${text('#st-pbody .st-dl .A')}.includes('spawn(120)')`);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('.st-dl > button')].map((x) => x.className + x.firstElementChild.textContent)`), ['1', 'D2', 'A2', '3', '4']);
    await click(wb, '#st-pbody .st-dl .A');
    await wb.waitFor(`document.activeElement?.matches('.st-dnote textarea')`);
    await wb.cdp.send('Input.insertText', { text: 'Even more' });
    await shot(wb, 'view-3-note');
    await click(wb, '.st-dnote [type="submit"]');
    await wb.waitFor(`${text('#st-chips')}.includes('game.js:2')`);
    await say(wb, 'And test it');
    for (let i = 0; i < 100 && lines(path.join(alpha, '.prompts')).length < 2; i++) await sleep(100);
    assert.match(lines(path.join(alpha, '.prompts'))[1], /game\.js:2 \(`spawn\(120\);`\): Even more\s+And test it$/);
    await wb.waitFor(`${text('#st-pbody')}.includes('spawn(1200)')`, 20000);
    assert.equal(await wb.eval(`document.querySelectorAll('#st-chips .st-linenote').length`), 0);

    // Side by side: the old line beside the new; folded; and the choice stays.
    await click(wb, '[data-dopt="split"]');
    await wb.waitFor(`[...document.querySelectorAll('.st-drow')].some((r) => r.querySelector('.D')?.innerText.includes('spawn(12)') && r.querySelector('.A')?.innerText.includes('spawn(1200)'))`);
    await shot(wb, 'view-3b-split');
    // ⇧⌘\: the panel over the chat, and back. (⇧⌘M is the browser’s.)
    await key(wb, '\\', 'Backslash', 220, (process.platform === 'darwin' ? 4 : 2) | 8);
    await wb.waitFor(`getComputedStyle(document.querySelector('.st-chat')).display === 'none' && document.querySelector('.st-stage').getBoundingClientRect().width > 900`);
    await shot(wb, 'view-3c-wide');
    await click(wb, '[data-pwide]');
    await wb.waitFor(`getComputedStyle(document.querySelector('.st-chat')).display !== 'none'`);
    await click(wb, '[data-dopt="split"]');
    await click(wb, '[data-dfold="game.js"]');
    await wb.waitFor(`!document.querySelector('.st-dl')`);
    await click(wb, '[data-dall=""]');
    await wb.waitFor(`!!document.querySelector('.st-dl')`);
    // Commit: this file only, whatever else is staged; then the person's own edit is undone, asked first.
    const git = (...a) => execFileSync('git', ['-C', alpha, ...a], { encoding: 'utf8' });
    git('config', 'user.name', 't'); git('config', 'user.email', 't@example.com'); git('config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(alpha, 'mine.txt'), 'mine\n');
    git('add', 'mine.txt');
    await click(wb, '[data-dcommit] input');
    await wb.cdp.send('Input.insertText', { text: 'Bigger explosion' });
    await click(wb, '[data-dcommit] [type="submit"]');
    for (let i = 0; i < 100 && !git('log', '--format=%s').includes('Bigger'); i++) await sleep(100);
    assert.equal(git('show', '--name-only', '--format=%s', 'HEAD').trim().replace(/\s+/g, ' '), 'Bigger explosion game.js');
    assert.match(git('status', '--porcelain'), /^A {2}mine\.txt$/m);
    fs.writeFileSync(path.join(alpha, 'game.js'), 'broken\n');
    await wb.eval('stDiffAgain()');
    await click(wb, '[data-dundo="game.js"]');
    await click(wb, '.modal-actions [data-a="cancel"]');
    assert.equal(fs.readFileSync(path.join(alpha, 'game.js'), 'utf8'), 'broken\n');
    await click(wb, '[data-dundo="game.js"]');
    await click(wb, '.modal-actions [data-a="ok"]');
    for (let i = 0; i < 100 && fs.readFileSync(path.join(alpha, 'game.js'), 'utf8') === 'broken\n'; i++) await sleep(100);
    assert.match(fs.readFileSync(path.join(alpha, 'game.js'), 'utf8'), /spawn\(1200\)/);

    // The other tabs: the files to read, the terminal as it is.
    await click(wb, '[data-ptab="files"]');
    await click(wb, '[data-ffile="game.js"]');
    await wb.waitFor(`STF.ed?.getModel()?.getValue().includes('spawn(1200)') && ${text('#st-f-editor .view-lines')}.includes('1200')`, 20000);
    await click(wb, '[data-ptab="term"]');
    await wb.waitFor(`${text('.st-p-term pre')}.includes('DONE')`);
    await click(wb, '[data-ptab="site"]');
    await wb.waitFor(`${text('.st-psite')}.includes('no site yet')`);
    await click(wb, '[data-pclose]');
    await wb.waitFor(`getComputedStyle(document.querySelector('.st-stage')).display === 'none'`);

    // A second repository, its own chat; this one asks for permission while the first is on screen.
    await click(wb, '#st-add');
    const recent = `#pop-recents .recent[data-path=${JSON.stringify(beta)}]`;
    await click(wb, recent);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(beta)}`, 15000);
    await click(wb, `[data-gnew=${JSON.stringify(beta)}]`);
    await wb.waitFor(`${text('.st-hello h2')}.includes('beta')`);
    await say(wb, 'Now push it');
    await wb.waitFor(`ST.current && S.terms.find((t) => t.id === ST.current)?.root === ${JSON.stringify(beta)}`, 15000);
    await wb.waitFor(`document.querySelector('#st-title').textContent.includes('push')`);
    const LIST = `[...document.querySelectorAll('.st-ghead, #st-task-list .st-task')].map((e) => (e.matches('.st-ghead') ? '# ' : '') + e.querySelector('.st-gname, .st-task-name').textContent)`;
    assert.deepEqual(await wb.eval(LIST), ['# alpha', 'Make the explosion bigger', '# beta', 'Now push it']);
    await wb.waitFor(`!!document.querySelector('.st-perm')`, 20000);
    await click(wb, '.st-task[title="Make the explosion bigger"]');
    await wb.waitFor(`S.project.root === ${JSON.stringify(alpha)} && ${text('#st-feed')}.includes('And test it')`, 15000);
    await wb.waitFor(`${text('#st-need')} === 'Waiting for you: 1'`);
    await shot(wb, 'view-4-waiting');

    // By state: the repository's name stays under each chat.
    await click(wb, '#st-group');
    assert.deepEqual(await wb.eval(LIST), ['# Waiting for you', 'Now push it', '# Earlier', 'Make the explosion bigger']);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('.st-task-t small')].map((e) => e.textContent)`), ['beta', 'alpha']);
    await click(wb, '#st-group');

    // «Waiting for you» goes there, repository and all; «Allow» lets it go on.
    await click(wb, '#st-need');
    await wb.waitFor(`S.project.root === ${JSON.stringify(beta)} && !!document.querySelector('.st-perm')`, 15000);
    await shot(wb, 'view-5-ask');
    await click(wb, '.st-perm [data-answer="allow"]');
    await wb.waitFor(`${text('#st-feed')}.includes('Pushed.') && document.querySelector('#st-need').hidden`, 20000);
    assert.match(fs.readFileSync(path.join(beta, '.answer'), 'utf8'), /allow/);
    assert.equal(await wb.eval(`document.querySelectorAll('.st-changes').length`), 0, 'it changed no file');

    // A chat in its own copy: the project's file stays as it is until its changes are brought in, from Studio.
    await click(wb, `[data-gnew=${JSON.stringify(alpha)}]`);
    await wb.waitFor(`${text('.st-hello h2')}.includes('alpha')`, 15000);
    const before = fs.readFileSync(path.join(alpha, 'game.js'), 'utf8');
    await click(wb, '[data-copyon]');
    await say(wb, 'Make the explosion bigger in a copy');
    await wb.waitFor(`!!document.querySelector('.st-changes [data-bring-card]')`, 30000);
    assert.equal(fs.readFileSync(path.join(alpha, 'game.js'), 'utf8'), before, 'the project is untouched');
    await click(wb, '.st-changes [data-panel="diff"]');
    await wb.waitFor(`!!document.querySelector('.st-df-n')`);
    assert.equal(await wb.eval(text('.st-df header .st-df-n')), 'game.js', 'named from the copy’s folder');
    await click(wb, '.st-changes [data-bring-card]');
    await wb.waitFor(`!!document.querySelector('.copy-modal')`);
    await click(wb, '.copy-modal [data-a="cancel"]');
    // The chat's menu has it too, and the phone.
    await click(wb, '.st-task.active .st-tmore');
    await wb.waitFor(`!!document.querySelector('.st-tmenu [data-bring]') && !!document.querySelector('.st-tmenu [data-phone]')`);
    await click(wb, '.st-tmenu [data-phone]');
    await wb.waitFor(`!!document.querySelector('.phone-modal')`);
    await wb.eval(`(document.querySelector('.phone-modal [data-a="cancel"], .phone-modal [data-a="done"]').click(), true)`);

    // Nothing clipped or side by side where it doesn't fit.
    await wb.eval(`(stPanel('diff'), true)`);
    for (const [w, h] of [[1360, 860], [1000, 760], [760, 760], [420, 760]]) {
      await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#studio .st-head > *, #studio .st-tasks, #studio .st-chat, #studio .st-stage, #studio .st-composer, #studio .st-ptabs, #st-switch-dock')].map((e) => [e.id || e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < -0.5 || r.right > innerWidth + 0.5)).map(([n]) => n)`), [], `at ${w}px`);
      await shot(wb, `view-6-${w}`);
    }
    // More panel tabs than room, a narrow chat: the buttons keep their shape and place, the shown tab is in sight.
    for (const w of [1360, 990]) {
      await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 810, deviceScaleFactor: 1, mobile: false });
      await wb.eval(`(stPanel('aside'), true)`);
      await sleep(400);
      assert.deepEqual(await wb.eval(`(() => {
        const r = (e) => e.getBoundingClientRect(), bad = [];
        const form = r(document.querySelector('#st-form'));
        for (const e of document.querySelectorAll('#st-form .st-input-row button')) if (r(e).width && (r(e).right > form.right || r(e).height > 30.5)) bad.push('composer: ' + (e.id || e.className));
        const send = r(document.querySelector('#st-send'));
        if (Math.abs(send.width - send.height) > 0.5) bad.push('send ' + send.width + 'x' + send.height);
        const tabs = r(document.querySelector('.st-ptabs'));
        for (const e of document.querySelectorAll('.st-ptabs > .st-link')) if (r(e).width && r(e).right > tabs.right) bad.push('panel: ' + e.title);
        const list = r(document.querySelector('.st-ptablist')), on = r(document.querySelector('.st-ptabs [data-ptab].on'));
        if (on.left < list.left - 0.5 || on.right > list.right + 0.5) bad.push('the shown tab is cut');
        return bad;
      })()`), [], `the panel's tabs and the message box at ${w}px`);
      await shot(wb, `view-7-${w}`);
    }
  } catch (err) {
    if (wb) {
      await shot(wb, 'view-failed').catch(() => {});
      console.log(await wb.eval(`JSON.stringify({ mission: ST.mission, screen: stTerms().map((t) => stScreen(t, 12)) })`).catch(() => ''));
    }
    throw err;
  } finally {
    wb?.close();
    await b.close();
    for (const d of [home, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
