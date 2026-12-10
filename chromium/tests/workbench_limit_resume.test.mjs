// A Workbench chat stopped by its usage limit goes on by itself when the limit resets: the tab says
// when ("⏸ 15:00"), its settings say so with Don't continue, and then Meridian types "continue".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Claude Code's stand-in: a new session s1, s2…; it prints the project's file "say" (Claude Code's limit
// message) and logs whatever is typed into it to typed.log.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const args = process.argv.slice(2);
const cwd = process.cwd();
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const counter = path.join(cwd, '.sessions');
const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) + 1 : 1;
fs.writeFileSync(counter, String(n));
const sid = 's' + n;
const hook = (name) => {
  for (const entry of (settings.hooks || {})[name] || []) {
    for (const h of entry.hooks) {
      try { execSync(h.command, { input: JSON.stringify({ hook_event_name: name, session_id: sid, cwd, permission_mode: 'default', prompt: 'hi', stop_hook_active: false }), stdio: ['pipe', 'ignore', 'ignore'] }); } catch {}
    }
  }
};
hook('UserPromptSubmit');
hook('Stop');
const status = { session_id: sid, session_name: 'Session ' + sid, model: { id: 'claude-sonnet-5', display_name: 'Sonnet 5' },
  workspace: { project_dir: cwd, current_dir: cwd }, context_window: { context_window_size: 200000, used_percentage: 5 } };
const env = { ...process.env };
delete env.CLAUDE_CONFIG_DIR;
try { execSync(settings.statusLine.command, { input: JSON.stringify(status), stdio: ['pipe', 'pipe', 'pipe'], env }); } catch {}
console.log('CLAUDE ' + sid);
const say = path.join(cwd, 'say-' + sid);
if (fs.existsSync(say)) console.log(fs.readFileSync(say, 'utf8'));
process.stdin.on('data', (d) => fs.appendFileSync(path.join(cwd, 'typed-' + sid + '.log'), d));
`;

function fixture() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-lr-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-lr-home-')));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const typed = (sid) => { try { return fs.readFileSync(path.join(project, `typed-${sid}.log`), 'utf8'); } catch { return ''; } };
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify',
    `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, `--meridian-agent-home=${home}`, '--meridian-test-login-env=MERIDIAN_TEST=1'];
  return { project, typed, args, env: { HOME: home }, cleanup: () => { for (const d of [project, home, bin]) fs.rmSync(d, { recursive: true, force: true }); } };
}

async function click(wb, expr) {
  const p = await wb.waitFor(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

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

async function newChat(wb, n) {
  // «+» opens the agents (with «Own copy of the project», off): Claude Code.
  await click(wb, `document.querySelector('#chats-new')`);
  await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('.am-row[data-kind="claude"] .am-main:not(:disabled)')`, 10000);
  await click(wb, `document.querySelector('.am-row[data-kind="claude"] .am-main')`);
  const consent = await wb.waitFor(`S.terms.length === ${n} || (!document.querySelector('#modal-overlay').hidden && !!document.querySelector('#modal [data-a="ok"]'))`, 15000);
  if (consent && !(await wb.eval(`S.terms.length === ${n}`))) await click(wb, `document.querySelector('#modal [data-a="ok"]')`);
  await wb.waitFor(`S.terms.length === ${n} && S.terms[${n - 1}].sessionId === 's${n}'`, 15000);
}

const pill = (i) => `document.querySelectorAll('#term-tab-list .ttab')[${i}]?.querySelector('.tab-paused')?.textContent || ''`;

test('a chat stopped by its usage limit shows when it goes on; Don’t continue cancels; at the reset Meridian types continue', async () => {
  const f = fixture();
  let b, wb;
  try {
    // s1: stopped until a time an hour or so ahead. s2: "try again in 0 minutes", so it goes on now.
    const later = new Date(Date.now() + 2 * 3600e3);
    const h12 = later.getHours() % 12 || 12, ap = later.getHours() < 12 ? 'am' : 'pm';
    fs.writeFileSync(path.join(f.project, 'say-s1'), `\x1b[31m⎿  You've hit your limit · resets ${h12}${ap} (Asia/Tbilisi)\x1b[0m`);
    fs.writeFileSync(path.join(f.project, 'say-s2'), "Claude usage limit reached. You've hit your usage limit, try again in 0 minutes.");
    ({ b, wb } = await openProject(f));
    await wb.eval('LIMIT.grace = 0');

    await newChat(wb, 1);
    // The clock as the page writes it (its locale, not node's).
    const clock = await wb.eval(`limitClock(${new Date(later.getFullYear(), later.getMonth(), later.getDate(), later.getHours(), 0).getTime()})`);
    await wb.waitFor(`(${pill(0)}).includes(${JSON.stringify(clock)})`, 15000);
    assert.equal(await wb.eval(pill(0)), `⏸ ${clock}`);
    // Its settings: when, and Don't continue.
    await click(wb, `document.querySelector('#term-tab-list .ttab.active .tab-settings')`);
    await wb.waitFor(`!!document.querySelector('[data-row="limit"]')`, 5000);
    assert.match(await wb.eval(`document.querySelector('[data-row="limit"]').textContent`), new RegExp(`Continues at ${clock}`));
    await click(wb, `document.querySelector('[data-a="nolimit"]')`);
    await wb.waitFor(`!(${pill(0)})`, 5000);
    assert.equal(await wb.eval(`LIMIT.at.size`), 0, 'nothing left to type');

    // s2: the limit has reset already, so a few seconds later "continue" is typed into it.
    await newChat(wb, 2);
    await wb.waitFor(`!!(${pill(1)})`, 15000);
    for (let i = 0; i < 150 && !f.typed('s2').includes('continue'); i++) await sleep(100);
    assert.match(f.typed('s2'), /continue/, 'Meridian typed continue');
    await wb.waitFor(`!(${pill(1)})`, 5000);
    assert.equal(f.typed('s1'), '', 'the cancelled one got nothing');
  } finally {
    await b?.close();
    f.cleanup();
  }
});
