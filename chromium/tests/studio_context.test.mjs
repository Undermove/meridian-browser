// Studio: what fills a chat's context, as a vessel of grains (studio-context.js); the «+» of the message
// field; the plugins from the list of chats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { READ_LINES, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Claude Code's stand-in: says how full its context is (its status line) and waits for lines.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path'), cp = require('child_process');
const args = process.argv.slice(2);
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const cwd = process.cwd(), now = Date.now() / 1000;
const say = () => cp.spawnSync(settings.statusLine.command, { shell: true, encoding: 'utf8', input: JSON.stringify({
  session_id: 's1', session_name: 'Fix the login page', transcript_path: path.join(cwd, 'session.jsonl'),
  model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, workspace: { project_dir: cwd, current_dir: cwd },
  context_window: { context_window_size: 200000, used_percentage: 46, current_usage: { input_tokens: 10, cache_creation_input_tokens: 2000, cache_read_input_tokens: 89990, output_tokens: 300 } },
  rate_limits: { five_hour: { used_percentage: 41.5, resets_at: now + 7200 }, seven_day: { used_percentage: 12, resets_at: now + 3 * 86400 } },
}) });
say();
process.stdout.write('READY\\n');
${READ_LINES}
readLines((l) => { fs.appendFileSync(path.join(cwd, 'typed.log'), JSON.stringify(l) + '\\n'); say(); });
`;
// Its record: tools, rules and skills; files read, one of them twice; filled to 150k, compacted, 92k now.
function transcript() {
  const t0 = Date.now() - 3 * 3600e3, at = (s) => new Date(t0 + s * 1000).toISOString();
  const out = [], L = (o) => out.push(JSON.stringify(o));
  L({ type: 'api-request-shape', shape: { system: [{ type: 'text', text: 's'.repeat(17000) }], tools: [
    { name: 'Read', description: 'r'.repeat(52000), input_schema: {} },
    { name: 'mcp__meridian__screenshot', description: 'm'.repeat(18000), input_schema: {} },
    { name: 'mcp__figma__get_file', description: 'm'.repeat(9000), input_schema: {} },
  ] } });
  L({ type: 'attachment', attachment: { type: 'instructions', files: [{ path: '/project/CLAUDE.md', type: 'Project', content: 'c'.repeat(14000) }, { path: '/home/.claude/CLAUDE.md', type: 'User', content: 'c'.repeat(5000) }] } });
  L({ type: 'attachment', attachment: { type: 'skill_listing', content: 'k'.repeat(11000), isInitial: true } });
  L({ type: 'user', timestamp: at(0), message: { role: 'user', content: 'Fix the login page' } });
  let n = 0;
  const req = (s, tokens, content = []) => L({ type: 'assistant', requestId: `r${++n}`, timestamp: at(s), isSidechain: false, message: { id: `m${n}`, model: 'claude-opus-5-5', role: 'assistant', content, usage: { input_tokens: 5, cache_creation_input_tokens: 900, cache_read_input_tokens: tokens - 905, output_tokens: 300 } } });
  const read = (s, tokens, name, input, size) => { req(s, tokens, [{ type: 'tool_use', id: `u${n}`, name, input }]); L({ type: 'user', timestamp: at(s + 1), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `u${n - 1}`, content: 'a'.repeat(size) }] } }); };
  read(30, 34000, 'Read', { file_path: '/project/src/login.tsx' }, 40000);
  read(300, 45000, 'Bash', { command: 'npm test' }, 60000);
  read(900, 62000, 'Read', { file_path: '/project/src/session.ts' }, 90000);
  read(1800, 88000, 'Read', { file_path: '/project/src/login.tsx' }, 40000);
  for (let i = 0; i < 8; i++) req(2400 + i * 400, 100000 + i * 6500);
  L({ type: 'system', subtype: 'compact_boundary', timestamp: at(6000), compactMetadata: { trigger: 'auto', preTokens: 150000, postTokens: 40000 } });
  for (let i = 0; i < 9; i++) req(6200 + i * 450, 40000 + i * 6500);
  return `${out.join('\n')}\n`;
}
async function click(wb, sel) {
  const p = await wb.waitFor(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
}
const move = (wb, x, y) => wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
async function shot(wb, name, dark = false) {
  if (!process.env.MERIDIAN_SHOTS) return;
  if (dark) { await wb.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sleep(400); await wb.cdp.send('Page.captureScreenshot', { format: 'png' }); }
  const r = await wb.cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(process.env.MERIDIAN_SHOTS, { recursive: true });
  fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `${name}.png`), Buffer.from(r.data, 'base64'));
  if (dark) await wb.cdp.send('Emulation.setEmulatedMedia', { features: [] });
}
async function start() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-cx-')));
  fs.writeFileSync(path.join(project, 'session.jsonl'), transcript());
  fs.writeFileSync(path.join(project, 'notes.md'), '# Notes\n');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench');
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 960, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    await wb.eval(`launch('claude').then((t) => { window.CHAT = t.id; return true; })`);
    await wb.eval(`stShow('studio')`);
    await wb.eval(`stOpenChat(CHAT)`);
    return { b, wb, project, done: async () => { await b.close(); for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true }); } };
  } catch (e) { await b.close(); throw e; }
}
const grains = (what) => `document.querySelectorAll('.st-cx-jar i${what}').length`;

test('Context: a click on its percent pours what fills it; a part lights its grains and opens; the line shows how full it was', async () => {
  const { wb, project, done } = await start();
  try {
    await wb.waitFor(`document.querySelector('[data-cxopen]')?.innerText.includes('46%')`, 20000);
    await shot(wb, 'cx-0-before');
    await click(wb, '[data-cxopen]');
    await wb.waitFor(`!!document.querySelector('.st-cx-jar')`, 15000);
    // Held at moments of the fall.
    if (process.env.MERIDIAN_SHOTS) for (const ms of [120, 300, 480, 700, 1000]) {
      await wb.eval(`document.getAnimations().filter((a) => a.animationName?.startsWith('st-cx')).forEach((a) => { a.pause(); a.currentTime = ${ms}; })`);
      await shot(wb, `cx-1-fall-${String(ms).padStart(4, '0')}`);
    }
    await wb.eval(`document.getAnimations().filter((a) => a.animationName?.startsWith('st-cx')).forEach((a) => a.finish())`);
    await wb.waitFor(`document.querySelector('.st-cx header b').textContent === '46%'`);
    // 46 % of two hundred grains, each part in its own colour and none left out.
    assert.equal(await wb.eval(grains(':not([data-k=""])')), 92);
    const parts = await wb.eval(`[...document.querySelectorAll('[data-cxpart]')].map((e) => e.dataset.cxpart)`);
    assert.deepEqual(parts, ['systemPrompt', 'systemTools', 'mcpTools', 'skills', 'memoryFiles', 'messages']);
    for (const p of parts) assert.ok(await wb.eval(grains(`[data-k="${p}"]`)) >= 1, p);
    await shot(wb, 'cx-2-full'); await shot(wb, 'cx-2-full-dark', true);
    // A part: its grains lit, what it is made of.
    await click(wb, '[data-cxpart="messages"]');
    await wb.waitFor(`document.querySelector('.st-cx-part.open')?.dataset.k === 'messages' && document.querySelector('.st-cx-part.open .st-cx-in').offsetHeight > 60`);
    assert.equal(await wb.eval(grains('.on')), await wb.eval(grains('[data-k="messages"]')));
    assert.match(await wb.eval(`document.querySelector('.st-cx-part.open').innerText`), /session\.ts[\s\S]*login\.tsx/);
    await sleep(300);
    await shot(wb, 'cx-3-part');
    await click(wb, '[data-cxpart="mcpTools"]');
    await wb.waitFor(`document.querySelector('.st-cx-part.open')?.innerText.includes('figma')`);
    assert.equal(await wb.eval(`document.querySelectorAll('.st-cx-part.open').length`), 1);
    // Along the line: fuller before it was compacted; away from it, as it is now.
    const r = await wb.eval(`(() => { document.querySelector('.st-cx-chart').scrollIntoView({ block: 'center' }); const r = document.querySelector('.st-cx-chart').getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width }; })()`);
    await move(wb, r.x + 2, r.y);
    await wb.waitFor(`parseInt(document.querySelector('.st-cx header b').textContent) < 20 && ${grains('.off:not([data-k=""])')} > 40`);
    await sleep(250);
    await shot(wb, 'cx-4-then');
    await wb.eval(`document.querySelector('.st-cx-chart input').focus()`);
    await move(wb, r.x + r.w / 2, r.y - 220);
    await wb.waitFor(`document.querySelector('.st-cx header b').textContent === '46%' && !document.querySelector('.st-cx-jar i.off:not([data-k=""])')`);
    // Compacted from here: the agent gets its own command.
    await click(wb, '[data-cxdo="compact"]');
    for (let i = 0; i < 50 && !fs.existsSync(path.join(project, 'typed.log')); i++) await sleep(200);
    assert.match(fs.readFileSync(path.join(project, 'typed.log'), 'utf8'), /\/compact/);
    // The same button closes it.
    await click(wb, '[data-cxopen]');
    await wb.waitFor(`!STP.tab`);
  } finally { await done(); }
});

test('«+» offers a file, a mention, a command and a place on the page; Plugins open from the list of chats and close to the chat', async () => {
  const { wb, done } = await start();
  try {
    // (The line under the field comes with the agent's first numbers and moves the field up.)
    await wb.waitFor(`!!document.querySelector('[data-cxopen]') && stTask(stCurrent()).loaded`, 20000);
    await click(wb, '#st-attach');
    await wb.waitFor(`document.querySelectorAll('#st-add-menu [data-add]').length === 4`);
    assert.equal(await wb.eval(`document.querySelector('[data-add="point"]').disabled`), true); // (No site beside.)
    await sleep(200);
    await shot(wb, 'cx-5-plus');
    await click(wb, '[data-add="mention"]');
    await wb.waitFor(`document.querySelector('#st-input').value === '@' && [...document.querySelectorAll('[data-mention]')].some((e) => e.dataset.mention === 'notes.md')`);
    await wb.cdp.send('Input.insertText', { text: 'notes.md and' });
    // With words there, a command can't start.
    await click(wb, '#st-attach');
    await wb.waitFor(`document.querySelector('[data-add="command"]')?.disabled === true`);
    await click(wb, '#st-attach');
    await wb.waitFor(`!document.querySelector('#st-add-menu')`);
    await wb.eval(`(() => { const x = document.querySelector('#st-input'); x.value = ''; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click(wb, '#st-attach');
    await click(wb, '[data-add="command"]');
    await wb.waitFor(`document.querySelector('#st-input').value === '/' && !!document.querySelector('[data-mention="/compact"]')`);
    await click(wb, '#st-plug');
    await wb.waitFor(`!!document.querySelector('#st-plugins')`);
    await shot(wb, 'cx-6-plugins');
    await click(wb, '#st-plugins [data-pg="back"]');
    await wb.waitFor(`!document.querySelector('#st-plugins') && !document.querySelector('#st-prefs')`);
  } finally { await done(); }
});
