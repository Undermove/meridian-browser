// Workbench 1.8: a chat with its own copy of the project. Chats «+» → «Own copy of the project» → Claude
// Code: the chat runs in a git worktree next to the project (<project>.chats/<name>, branch chat/<name>),
// with the files git doesn't have (.env, .env.local) copied in and its dependencies installed by the lock
// file (npm ci); the project's own files stay as they are. The site address it prints gets «Open next to
// the chat» (that copy's site beside the Workbench, never the project's «Open site»). Its ⋯ menu: «Bring
// changes into the project…» (merge / pull request / not yet), and closing it asks about the copy.
// Driven with the mouse; stand-ins only (no real Claude Code, a stand-in npm).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, SB } from './harness.mjs';
import { standIn, realGit } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

// npm's stand-in: says how it was run, where, and leaves a node_modules behind.
const FAKE_NPM = `const fs = require('fs'), path = require('path');
fs.mkdirSync(path.join(process.cwd(), 'node_modules'), { recursive: true });
fs.writeFileSync(path.join(process.cwd(), 'node_modules', '.installed'), JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
process.stdout.write('added 1 package\\n');`;

function setup() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-copy-')));
  const project = path.join(base, 'shop-web');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  const home = path.join(base, 'home');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
  const bin = path.join(base, 'bin');
  fs.mkdirSync(path.join(bin, 'home'), { recursive: true });
  standIn(bin, 'claude', FAKE_CLAUDE);
  standIn(bin, 'npm', FAKE_NPM);
  realGit(bin);
  const git = (...a) => execFileSync('git', a, { cwd: project, stdio: 'pipe', env: GIT_ENV }).toString();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 'T');
  fs.writeFileSync(path.join(project, '.gitignore'), '.env\n.env.local\nnode_modules/\n');
  fs.writeFileSync(path.join(project, 'package.json'), '{"name":"shop-web"}\n');
  fs.writeFileSync(path.join(project, 'package-lock.json'), '{"lockfileVersion":3}\n');
  fs.writeFileSync(path.join(project, 'src', 'auth.js'), 'export function signIn() {}\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  // Not in git: what the agent needs anyway.
  fs.writeFileSync(path.join(project, '.env'), 'API_URL=http://localhost:4000\n');
  fs.writeFileSync(path.join(project, '.env.local'), 'TOKEN=dev\n');
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify',
    `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`, `--meridian-agent-home=${home}`, '--meridian-test-login-env=MERIDIAN_TEST=1'];
  return { base, project, bin, git, args, env: { HOME: home } };
}

async function click(wb, expr) {
  const at = () => wb.waitFor(`(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  let p = await at();
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await sleep(120);
  p = await at();
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const shot = async (page, name) => {
  if (!process.env.MERIDIAN_SHOTS) return;
  await sleep(400);
  // The browser window (the Workbench page alone gets no frames in the background); none rather than a
  // test that hangs when there are no frames at all.
  const got = await Promise.race([page.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(15000).then(() => null)]);
  if (got) fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, `chat-copy-${name}.png`), Buffer.from(got.data, 'base64'));
};
const type = (wb, text) => wb.eval(`(() => { window.workbench.ptyWrite(S.terms[0].id, ${JSON.stringify(text + '\r')}); return true; })()`);
// The terminal's text, wrapped lines joined back.
const WIN = process.platform === 'win32';
const termText = `(() => { const t = S.terms[0]; if (!t) return ''; const b = t.xterm.buffer.active; let s = ''; for (let k = 0; k < b.length; k++) { const l = b.getLine(k); if (!l) continue; s += (k && !l.isWrapped ? '\\n' : '') + l.translateToString(true); } return s; })()`;
const menuItem = (label) => `[...document.querySelectorAll('.chat-menu .chat-menu-item')].find((b) => b.querySelector('.cm-label').textContent === ${JSON.stringify(label)})`;
const modalButton = (label) => `[...document.querySelectorAll('#modal-overlay:not([hidden]) #modal button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})`;
const rowMore = `document.querySelector('.chat-row[data-term="' + S.terms[0].id + '"] .chat-more')`;
const toasts = `[...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent)`;

test('a chat with its own copy of the project: made, its site beside it, its changes brought in, the copy asked about on close', async () => {
  const f = setup();
  const copy = path.join(f.base, 'shop-web.chats', 'claude');
  // The copy's site.
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end('<title>Shop</title><h1>Shop · Sign in</h1>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const site = `http://127.0.0.1:${server.address().port}/`;
  const b = await launch(['about:blank'], { args: f.args, env: f.env });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`typeof S === 'object' && !document.querySelector('#welcome').hidden`, 90000);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project');

    // Chats «+»: the agents, and «Own copy of the project», off.
    await click(wb, `document.querySelector('#chats-new')`);
    await wb.waitFor(`!document.getElementById('popover').hidden && !!document.querySelector('#popover .am-copy')`, 10000);
    assert.match(await wb.eval(`document.querySelector('#popover .am-copy').textContent`), /Own copy of the project\s*Off: the new chat edits this project’s files, like the others\./);
    assert.equal(await wb.eval(`document.querySelector('#chat-copy-on').checked`), false);
    await click(wb, `document.querySelector('#popover .am-copy .switch')`);
    await wb.waitFor(`document.querySelector('#chat-copy-on').checked`);
    assert.match(await wb.eval(`document.querySelector('#popover .am-copy .am-sub').textContent`), /separate copy on its own branch\. Your files and other chats stay as they are/);
    await shot(b, '1-new-chat-option');
    await wb.waitFor(`!!document.querySelector('.am-row[data-kind="claude"] .am-main:not(:disabled)')`, 10000);
    await click(wb, `document.querySelector('.am-row[data-kind="claude"] .am-main')`);
    const consent = await wb.waitFor(`S.terms.length === 1 || (!document.querySelector('#modal-overlay').hidden && !!document.querySelector('#modal [data-a="ok"]'))`, 15000);
    if (consent && !(await wb.eval('S.terms.length === 1'))) await click(wb, `document.querySelector('#modal [data-a="ok"]')`);
    await wb.waitFor(`S.terms.length === 1 && S.terms[0].copy?.slug === 'claude' && !!S.terms[0].sessionId`, 20000);

    // The copy: next to the project, on its branch, with .env files and dependencies.
    assert.ok(fs.existsSync(path.join(copy, 'src', 'auth.js')), 'the copy is checked out');
    assert.equal(fs.readFileSync(path.join(copy, '.env'), 'utf8'), 'API_URL=http://localhost:4000\n');
    assert.equal(fs.readFileSync(path.join(copy, '.env.local'), 'utf8'), 'TOKEN=dev\n');
    const installed = JSON.parse(fs.readFileSync(path.join(copy, 'node_modules', '.installed'), 'utf8'));
    assert.deepEqual(installed.args, ['ci']);
    assert.equal(fs.realpathSync(installed.cwd), copy);
    assert.equal(execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: copy, env: GIT_ENV }).toString().trim(), 'chat/claude');
    assert.equal(f.git('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main', 'the project stays on its branch');
    assert.ok(!fs.existsSync(path.join(f.project, 'node_modules')), 'nothing installed in the project');
    // What the copy said: on top of the terminal, or on Windows (whose pseudoconsole
    // clears the screen when its program starts) a bar over it until you type.
    const said = WIN ? `(document.querySelector('#term-banner.copy-notes')?.innerText || '') + '\\n' + ${termText}` : termText;
    const text = await wb.waitFor(`(() => { const s = ${said}; return s.includes('Dependencies installed') && s.includes('READY') ? s : null; })()`, 10000);
    assert.match(text, /Own copy: .*shop-web\.chats[\\/]claude · branch chat\/claude \(from main\)/);
    assert.match(text, /Copied files that aren’t in git: \.env, \.env\.local/);
    assert.match(text, /Dependencies installed \(npm ci, \d+ s\)/);
    // Its row and its tab say so.
    await wb.waitFor(`document.querySelector('.chat-row .copy-tag')?.textContent === '⎇ own copy'`);
    await wb.waitFor(`document.querySelector('#term-tab-list .ttab.active .copy-tag')?.textContent === '⎇ chat/claude'`);
    // Saved with its copy: it comes back there after a restart.
    await wb.waitFor(`(JSON.parse(S.savedSessions.get(S.project.root) || '[]')[0] || {}).copy === 'claude'`, 10000);

    // The agent edits in its copy; the project's file stays as it was.
    if (WIN) {
      // Typed as a person types (through the terminal): the bar with what the copy said goes.
      await wb.eval(`S.terms[0].xterm.input(${JSON.stringify('edit src/auth.js\r')}, true)`);
      await wb.waitFor(`!document.querySelector('#term-banner.copy-notes')`, 5000);
    } else {
      await type(wb, 'edit src/auth.js');
    }
    await wb.waitFor(`${termText}.includes('OK edit src/auth.js')`, 10000);
    assert.match(fs.readFileSync(path.join(copy, 'src', 'auth.js'), 'utf8'), /changed by/);
    assert.equal(fs.readFileSync(path.join(f.project, 'src', 'auth.js'), 'utf8'), 'export function signIn() {}\n');
    await shot(b, '2-chat-with-copy');

    // Its site: «Open next to the chat», not the project's «Open site».
    await type(wb, `serve ${site}`);
    await wb.waitFor(`!!document.querySelector('#term-banner.copy-site')`, 10000);
    assert.match(await wb.eval(`document.querySelector('#term-banner').textContent`), new RegExp(`Its site is up: 127\\.0\\.0\\.1:${server.address().port} \\(this chat’s copy\\)\\.`));
    assert.equal(await wb.eval(`document.querySelector('#dev-site').hidden`), true, 'not the project’s site');
    await click(wb, `[...document.querySelectorAll('#term-banner button')].find((x) => x.textContent === 'Open next to the chat')`);
    await wb.waitFor(`${toasts}.some((t) => t.startsWith('Opened 127.0.0.1:') && t.endsWith('next to “Alpha”'))`, 5000);
    // The copy's site, open in a tab beside the Workbench.
    const sitePage = await b.page(site, 10000);
    await sitePage.waitFor(`document.querySelector('h1')?.textContent === 'Shop · Sign in'`, 10000);
    sitePage.close();
    await wb.waitFor(`!document.querySelector('#term-banner')`);
    await sleep(1500);
    await shot(b, '3-site-next-to-chat');

    // ⋯ → «Bring changes into the project…»: merge, a pull request, or not yet.
    await click(wb, rowMore);
    await wb.waitFor(`!!${menuItem('Bring changes into the project…')}`);
    const items = await wb.eval(`[...document.querySelectorAll('.chat-menu .chat-menu-item')].map((b) => b.querySelector('.cm-label').textContent)`);
    assert.deepEqual(items.slice(0, 4), ['Rename', 'Bring changes into the project…', 'Open its site', `Show the copy in ${WIN ? 'Explorer' : 'Finder'}`]);
    await click(wb, menuItem('Bring changes into the project…'));
    await wb.waitFor(`!document.querySelector('#modal-overlay').hidden && !!document.querySelector('#modal .copy-opts')`, 10000);
    assert.equal(await wb.eval(`document.querySelector('#modal h3').textContent`), 'Bring “Alpha” into the project');
    assert.match(await wb.eval(`document.querySelector('#modal p').textContent`), /^1 file changed on chat\/claude\. Uncommitted changes are committed first with the chat’s summary\.$/);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#modal .copy-opt b')].map((x) => x.textContent)`), ['Merge into main', 'Open a pull request', 'Not yet']);
    await click(wb, `document.querySelector('#modal input[value=pr]')`);
    await wb.waitFor(`!!${modalButton('Open pull request')}`);
    await shot(b, '4-bring-changes');
    await click(wb, `document.querySelector('#modal input[value=merge]')`);
    await click(wb, modalButton('Merge'));
    await wb.waitFor(`${toasts}.includes('Merged into main · 1 file')`, 15000);
    assert.match(fs.readFileSync(path.join(f.project, 'src', 'auth.js'), 'utf8'), /changed by Alpha/);
    assert.match(f.git('log', '--format=%s', '-3'), /Alpha/, 'committed with the chat’s name first');

    // More work, not brought in; then Close asks about the copy.
    await type(wb, 'edit src/cart.js');
    await wb.waitFor(`${termText}.includes('OK edit src/cart.js')`, 10000);
    await click(wb, rowMore);
    await click(wb, menuItem('Close'));
    await wb.waitFor(`!document.querySelector('#modal-overlay').hidden && document.querySelector('#modal h3')?.textContent === 'Close “Alpha”'`, 10000);
    assert.match(await wb.eval(`document.querySelector('#modal p').textContent`), /^Its copy has 1 changed file not in your project yet\. What about the copy\?$/);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#modal .modal-actions button')].map((x) => x.textContent)`), ['Cancel', 'Keep the copy', 'Delete copy and changes']);
    // In a page 349 px wide (beside a site) the whole dialog is there, each button in it.
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 349, height: 640, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`innerWidth === 349`);
    if (process.env.MERIDIAN_SHOTS) { const { data } = await wb.cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'copy-narrow.png'), Buffer.from(data, 'base64')); }
    const spans = await wb.eval(`[document.querySelector('#modal'), ...document.querySelectorAll('#modal button')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; })`);
    assert.ok(spans.every(([l, r]) => l >= 0 && r <= 349), JSON.stringify(spans));
    await wb.cdp.send('Emulation.clearDeviceMetricsOverride');
    await shot(b, '5-close-question');
    // Cancel: nothing happens.
    await click(wb, modalButton('Cancel'));
    await sleep(300);
    assert.equal(await wb.eval('S.terms.length'), 1);
    await click(wb, rowMore);
    await click(wb, menuItem('Close'));
    await click(wb, modalButton('Delete copy and changes'));
    await wb.waitFor(`S.terms.length === 0 && ${toasts}.some((t) => t.startsWith('Chat closed · copy deleted'))`, 15000);
    assert.ok(!fs.existsSync(copy), 'the copy is gone');
    assert.match(f.git('branch', '--list', 'chat/claude'), /chat\/claude/, 'its branch stays in git');
    assert.equal(f.git('worktree', 'list').trim().split('\n').length, 1);
  } finally {
    wb?.close();
    await b.close();
    server.close();
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});
