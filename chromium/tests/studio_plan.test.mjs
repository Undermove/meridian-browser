// Studio's plan: the agent proposes one, it opens as a document, notes on its parts go back as one
// answer and the plan comes again, «Start» lets the agent work. A stand-in Claude Code that asks as the
// real one does (ExitPlanMode through the PermissionRequest hook): nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { realGit, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE_CLAUDE = String.raw`const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const args = process.argv.slice(2), cwd = process.cwd();
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const sid = path.basename(cwd) + '-' + process.pid;
const tdir = path.join(cwd, '.transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, sid + '.jsonl'); fs.writeFileSync(tpath, '');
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
function turn(prompt) {
  fs.appendFileSync(path.join(cwd, '.prompts'), JSON.stringify(prompt) + '\n');
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  if (prompt.includes('no plan')) { line('assistant', [{ type: 'text', text: 'Fine.' }]); hook('Stop'); return; }
  for (let v = 1; v < 6; v++) {
    const id = 'p' + ++n, input = { plan: '# Plan\n\n## A discount for the cart, version ' + v + '\n\nSmall and safe.\n\n1. Add \x60discount()\x60 to cart.js\n   - clamp to 0..100\n2. Test an empty cart\n\n\x60\x60\x60js\ntotal(items) * 0.9\n\x60\x60\x60\n', planFilePath: path.join(cwd, 'p.md') };
    line('assistant', [{ type: 'tool_use', id, name: 'ExitPlanMode', input }]);
    hook('PreToolUse', { tool_name: 'ExitPlanMode', tool_input: input, tool_use_id: id });
    const out = run(settings.hooks.PermissionRequest[0].hooks[0].command, ev('PermissionRequest', { tool_name: 'ExitPlanMode', tool_input: input }));
    fs.appendFileSync(path.join(cwd, '.answers'), JSON.stringify(out) + '\n');
    const d = JSON.parse(out || '{}').hookSpecificOutput?.decision;
    if (d?.behavior === 'deny') { line('user', [{ type: 'tool_result', tool_use_id: id, is_error: true, content: d.message }]); continue; }
    line('user', [{ type: 'tool_result', tool_use_id: id, content: 'User has approved your plan.' }]);
    line('assistant', [{ type: 'text', text: 'Built it, version ' + v + '.' }]);
    break;
  }
  hook('Stop');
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
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
}
async function key(wb, k, code, vk, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers });
}
const type = (wb, text) => wb.cdp.send('Input.insertText', { text });
async function say(wb, text) { await click(wb, '#st-input'); await type(wb, text); await click(wb, '#st-send'); }
async function shot(wb, name) {
  if (!process.env.MERIDIAN_SHOTS) return;
  fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
  for (const value of ['light', 'dark']) {
    await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await sleep(350);
    const r = await Promise.race([wb.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(4000).then(() => null)]);
    if (r?.data) fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `${name}-${value}.png`), Buffer.from(r.data, 'base64'));
  }
  await wb.cdp.send('Emulation.setEmulatedMedia', { features: [] });
}
const lines = (f) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
const has = (sel, words) => `(document.querySelector(${JSON.stringify(sel)})?.innerText || '').includes(${JSON.stringify(words)})`;

test('Studio: a plan as a document, notes on it, a new version, and the start', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-plan-')));
  const repo = path.join(home, 'shop'); fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'cart.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.*\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, stdio: 'ignore' });
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'start');
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, `--meridian-test-project=${repo}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, '--lang=en-US'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench');
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    await click(wb, '#open-folder');
    await wb.waitFor(`S.project?.root === ${JSON.stringify(repo)}`, 15000);
    await click(wb, '#st-switch-dock [data-view="studio"]');
    await wb.waitFor(has('.st-hello h2', 'shop'), 15000);
    await say(wb, 'Add a discount');

    // The card says what the plan is about; the plan doesn't open by itself.
    await wb.waitFor(has('.st-plan-card', 'A discount for the cart, version 1'), 25000);
    assert.equal(await wb.eval(`ST.el.classList.contains('st-panel-open')`), false);
    await shot(wb, 'plan-card');
    await click(wb, '.st-plan-card [data-plan="open"]');
    await wb.waitFor(has('#st-pbody .st-pl', 'clamp to 0..100'), 5000);
    assert.equal(await wb.eval(`document.querySelector('.st-ptabs [data-ptab="plan"]').getAttribute('aria-selected')`), 'true');
    assert.equal(await wb.eval(`document.querySelector('.st-pl-li > span').textContent`), '1.');

    // A note on a part: typed text stays while Studio redraws; Esc drops it, Enter keeps it.
    await click(wb, '[data-plb="5"]');
    await wb.waitFor(`document.activeElement?.closest('[data-plnote]')`, 5000);
    await type(wb, 'draft');
    await wb.eval('stRender()');
    assert.equal(await wb.eval(`document.querySelector('[data-plnote] textarea').value`), 'draft');
    await key(wb, 'Escape', 'Escape', 27);
    await wb.waitFor(`!document.querySelector('[data-plnote]')`, 5000);
    await click(wb, '[data-plb="5"]');
    await wb.waitFor(`document.activeElement?.closest('[data-plnote]')`, 5000);
    await type(wb, 'and one item');
    await key(wb, 'Enter', 'Enter', 13);
    await wb.waitFor(has('.st-pl-note', 'and one item'), 5000);
    await shot(wb, 'plan-note');

    // The notes and the words in the box go together; the plan comes again without them.
    await click(wb, '#st-input');
    await type(wb, 'Keep it short');
    await click(wb, '.st-pl-foot [data-plan="notes"]');
    await wb.waitFor(has('#st-pbody .st-pl', 'version 2'), 15000);
    assert.equal(await wb.eval(`document.querySelectorAll('.st-pl-note').length`), 0);
    assert.equal(await wb.eval(`document.querySelector('#st-input').value`), '');
    const first = JSON.parse(lines(path.join(repo, '.answers'))[0]).hookSpecificOutput.decision;
    assert.equal(first.behavior, 'deny');
    for (const s of ['Test an empty cart', 'and one item', 'Keep it short']) assert.ok(first.message.includes(s), s);

    // Words sent from the box alone answer the plan too, they don't wait behind it.
    await wb.waitFor(has('.st-plan-card', 'version 2'), 10000);
    await say(wb, 'Name it sale');
    await wb.waitFor(has('#st-pbody .st-pl', 'version 3'), 15000);
    assert.ok(JSON.parse(lines(path.join(repo, '.answers'))[1]).hookSpecificOutput.decision.message.includes('Name it sale'));

    // ⌘↵ starts: edits go ahead without questions.
    // (The document comes from the record, a moment before the question itself.)
    await wb.waitFor(has('.st-plan-card', 'version 3'), 10000);
    await key(wb, 'Enter', 'Enter', 13, process.platform === 'darwin' ? 4 : 2);
    await wb.waitFor(has('#st-feed', 'Built it, version 3.'), 15000);
    const last = JSON.parse(lines(path.join(repo, '.answers'))[2]).hookSpecificOutput.decision;
    assert.equal(last.behavior, 'allow');
    assert.deepEqual(last.updatedPermissions, [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]);
    await wb.waitFor(has('.st-pl-foot', 'The plan is accepted'), 5000);
    assert.equal(lines(path.join(repo, '.prompts')).length, 1, 'answers to a plan are not messages');
    await shot(wb, 'plan-done');

    // «Start, but ask about edits».
    await say(wb, 'Another one');
    await click(wb, '.st-plan-card [data-plan="ask"]');
    await wb.waitFor(has('#st-feed', 'Built it, version 1.'), 15000);
    assert.equal(JSON.parse(lines(path.join(repo, '.answers'))[3]).hookSpecificOutput.decision.updatedPermissions[0].mode, 'default');
  } catch (e) {
    // What was on screen when it stopped.
    const wb = await b.page('chrome://workbench').catch(() => null);
    const seen = await wb?.eval(`JSON.stringify({ input: document.querySelector('#st-input')?.value, sending: ST.sending, asked: document.querySelector('dialog[open], .modal, .sheet')?.innerText, feed: document.querySelector('#st-feed')?.innerText, panel: document.querySelector('#st-pbody')?.innerText, toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText), terms: S.terms.map((t) => [t.kind, t.sessionId, String(t.exited), stStatus(t), stScreen(t, 12)]) })`).catch((x) => String(x));
    console.log(`# seen: ${String(seen).slice(0, 1500)}`);
    throw e;
  } finally {
    await b.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
