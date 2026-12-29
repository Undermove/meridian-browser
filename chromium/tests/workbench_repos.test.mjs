// Several repositories in one Workbench: each is a group in the Chats list with its own chats. A click
// on a chat goes to its repository (files too) while the others' agents go on; ⌘1…⌘9 follow the list;
// a chat closed from the list while another repository is open is forgotten for its own; after a
// restart the repositories are back, and each one's saved chats once the person goes there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A stand-in Claude Code: its session is named after the folder (alpha-1, beta-1…), or the one resumed.
const FAKE_CLAUDE = String.raw`const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const args = process.argv.slice(2), cwd = process.cwd();
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const resumed = args.includes('--resume');
let sid;
if (resumed) sid = args[args.indexOf('--resume') + 1];
else {
  const counter = path.join(cwd, '.sessions');
  const k = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) + 1 : 1;
  fs.writeFileSync(counter, String(k));
  sid = path.basename(cwd) + '-' + k;
}
fs.appendFileSync(path.join(cwd, '.runs'), (resumed ? 'resume ' : 'new ') + sid + '\n');
const say = (x) => process.stdout.write(x + '\n');
say('SESSION ' + sid);
const status = { session_id: sid, session_name: sid, model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
  workspace: { project_dir: cwd, current_dir: cwd }, context_window: { context_window_size: 200000, used_percentage: 10 } };
const home = path.join(cwd, 'home');
const env = { ...process.env, HOME: home, USERPROFILE: home };
delete env.CLAUDE_CONFIG_DIR;
try { execSync(settings.statusLine.command, { input: JSON.stringify(status), env, stdio: ['pipe', 'ignore', 'ignore'] }); } catch {}
require('readline').createInterface({ input: process.stdin }).on('line', (l) => say('GOT ' + l.trim()));
`;

async function click(wb, expr, between = '') {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  if (between) await wb.eval(between);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const head = (root) => `[...document.querySelectorAll('.repo-head')].find((h) => h.dataset.root === ${JSON.stringify(root)})`;
const row = (name) => `[...document.querySelectorAll('#chats-view .chat-row')].find((r) => r.querySelector('.chat-name').textContent === ${JSON.stringify(name)})`;
// The list from top to bottom: "# repository" and chats.
const LIST = `[...document.querySelectorAll('.repo-head, #chats-view .chat-row')].map((e) => e.matches('.repo-head') ? '# ' + e.querySelector('.repo-name').textContent : e.querySelector('.chat-name').textContent)`;
const at = (root, session) => `S.project?.root === ${JSON.stringify(root)} && S.activeTerm?.sessionId === ${JSON.stringify(session)} && !S.activeTerm.el.classList.contains('hidden')`;
const runs = (root) => { try { return fs.readFileSync(path.join(root, '.runs'), 'utf8').trim().split('\n'); } catch { return []; } };

async function openWorkbench(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
  try { return await b.page('chrome://workbench', 4000); } catch {
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    return b.page('chrome://workbench');
  }
}
async function start(wb, session) {
  await wb.eval(`launch('claude').then((t) => !!t)`);
  await wb.waitFor(`S.activeTerm?.sessionId === ${JSON.stringify(session)}`, 15000);
  await wb.eval(`(saveTermName(S.activeTerm, ${JSON.stringify(session)}), renderTermTabs(), true)`);
}

test('Several repositories: each with its chats in the list, a click goes to both, others keep running, all back after a restart', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-repos-')));
  const [alpha, beta] = ['alpha', 'beta'].map((n) => { const d = path.join(home, n); fs.mkdirSync(d); fs.writeFileSync(path.join(d, `${n}.txt`), n); return d; });
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  standIn(bin, 'claude', FAKE_CLAUDE);
  // The person used Claude Code in beta: «Add a repository» offers it.
  const log = path.join(home, '.claude', 'projects', '-x-beta', 'b1.jsonl');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, `${JSON.stringify({ type: 'user', cwd: beta, sessionId: 'b1', message: { role: 'user', content: 'hi' } })}\n`);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const args = [`--meridian-test-project=${alpha}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', `--meridian-test-home=${home}`, `--meridian-accounts-home=${home}`];
  let b, wb;
  try {
    b = await launch(['about:blank'], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor(`typeof S === 'object' && !document.querySelector('#welcome').hidden`, 15000);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project');
    await start(wb, 'alpha-1');
    await wb.eval('(chatsOpen(true), true)');
    // One repository: the list as it always was.
    assert.equal(await wb.eval(`document.querySelectorAll('.repo-head').length`), 0);
    assert.ok(await wb.eval(`!!document.querySelector('#repo-add')`));

    // A second one: its own group, nothing started yet, the first one's agent untouched.
    await click(wb, `document.querySelector('#repo-add')`);
    const recent = `document.querySelector('#pop-recents .recent[data-path=' + JSON.stringify(${JSON.stringify(beta)}) + ']')`;
    await wb.waitFor(`!!${recent}`, 10000);
    await click(wb, recent);
    await wb.waitFor(`JSON.stringify(${LIST}) === JSON.stringify(['# alpha', 'alpha-1', '# beta'])`);
    assert.equal(await wb.eval(`S.activeTerm === null && !document.querySelector('#term-empty').hidden`), true, 'beta offers to start a chat');
    await start(wb, 'beta-1');
    await start(wb, 'beta-2');
    await wb.waitFor(`JSON.stringify(${LIST}) === JSON.stringify(['# alpha', 'alpha-1', '# beta', 'beta-1', 'beta-2'])`);

    // A click on alpha's chat: its terminal, its files.
    await click(wb, row('alpha-1'));
    await wb.waitFor(at(alpha, 'alpha-1'));
    await wb.waitFor(`document.querySelector('#tree').textContent.includes('alpha.txt') && !document.querySelector('#tree').textContent.includes('beta.txt')`);
    assert.deepEqual(await wb.eval(`S.terms.map((t) => !!t.exited)`), [false, false, false], 'nothing stopped');
    assert.deepEqual(runs(alpha), ['new alpha-1']);
    // A click on beta's name: the chat that was last there.
    await click(wb, `${head(beta)}.querySelector('.repo-name')`);
    await wb.waitFor(at(beta, 'beta-2'));
    // Two quick clicks end at the second.
    await wb.eval(`(${row('alpha-1')}.click(), ${row('beta-1')}.click(), true)`);
    await wb.waitFor(at(beta, 'beta-1'));
    await sleep(500);
    assert.equal(await wb.eval(at(beta, 'beta-1')), true);

    // The list drawn anew between the press and the release (an agent's status came): the click counts.
    await click(wb, row('beta-2'), '(chatsRender(), true)');
    await wb.waitFor(at(beta, 'beta-2'));
    await click(wb, row('beta-1'));
    await wb.waitFor(at(beta, 'beta-1'));

    // Folded: its chats out of the way.
    await click(wb, `${head(beta)}.querySelector('.repo-fold')`);
    await wb.waitFor(`JSON.stringify(${LIST}) === JSON.stringify(['# alpha', 'alpha-1', '# beta'])`);
    await click(wb, `${head(beta)}.querySelector('.repo-fold')`);

    // «+» of alpha: there, with the menu of agents.
    await click(wb, `${head(alpha)}.querySelector('.repo-new')`);
    await wb.waitFor(`S.project.root === ${JSON.stringify(alpha)} && !document.querySelector('#popover').hidden && !!document.querySelector('#popover .agent-menu')`);
    await wb.eval('(S.agentMenu?.close(), true)');

    // Unsaved file, «Cancel»: both the page and the browser stay in alpha.
    await wb.eval(`openFile('alpha.txt').then((t) => { t.model.setValue('changed'); return true; })`);
    await click(wb, row('beta-1'));
    await wb.waitFor(`!!document.querySelector('#modal-overlay [data-a="cancel"]')`);
    await click(wb, `document.querySelector('#modal-overlay [data-a="cancel"]')`);
    await sleep(300);
    assert.equal(await wb.eval(at(alpha, 'alpha-1')), true);
    assert.equal(await wb.eval(`window.workbench.read('alpha.txt').then((f) => f.text ?? f.content)`), 'alpha');
    await wb.eval(`(S.tabs.slice().forEach((t) => closeTab(t, { force: true })), true)`);

    // beta-2 closed while alpha is open: forgotten for beta.
    await wb.eval(`killTerm(S.terms.find((t) => t.sessionId === 'beta-2'), { quiet: true })`);
    await sleep(1500);
    wb.close();
    await b.quit();
    fs.rmSync(path.join(alpha, '.runs')); fs.rmSync(path.join(beta, '.runs'));

    // Started again: the tab's address brings both repositories; only the open one's chats start.
    b = await launch([], { profile, args });
    wb = await openWorkbench(b);
    await wb.waitFor(`typeof S === 'object' && S.project?.root === ${JSON.stringify(alpha)}`, 15000);
    await wb.waitFor(at(alpha, 'alpha-1'), 20000);
    await wb.waitFor(`JSON.stringify(${LIST}) === JSON.stringify(['# alpha', 'alpha-1', '# beta'])`);
    assert.deepEqual(runs(beta), []);
    await click(wb, `${head(beta)}.querySelector('.repo-name')`);
    await wb.waitFor(at(beta, 'beta-1'), 20000);
    await wb.waitFor(`JSON.stringify(${LIST}) === JSON.stringify(['# alpha', 'alpha-1', '# beta', 'beta-1'])`);
    for (let i = 0; i < 50 && !(runs(beta).length && runs(alpha).length); i++) await sleep(100);
    assert.deepEqual(runs(beta), ['resume beta-1']);
    assert.deepEqual(runs(alpha), ['resume alpha-1']);

    // Out of the list (owner, 29.12): the open repository with a running chat asks, «Cancel» keeps it;
    // then another one opens, the chat is closed, the folder stays, and it isn't back by itself.
    const drop = `${head(beta)}.querySelector('.repo-forget')`;
    await click(wb, drop);
    await wb.waitFor(`!!document.querySelector('#modal-overlay [data-a="cancel"]')`);
    await click(wb, `document.querySelector('#modal-overlay [data-a="cancel"]')`);
    await sleep(300);
    assert.deepEqual(await wb.eval(LIST), ['# alpha', 'alpha-1', '# beta', 'beta-1'], 'Cancel: nothing changed');
    await click(wb, drop);
    await wb.waitFor(`!!document.querySelector('#modal-overlay [data-a="ok"]')`);
    await click(wb, `document.querySelector('#modal-overlay [data-a="ok"]')`);
    await wb.waitFor(at(alpha, 'alpha-1'), 10000);
    await wb.waitFor(`JSON.stringify(${LIST}) === JSON.stringify(['alpha-1'])`);
    assert.equal(await wb.eval(`location.href.includes('beta')`), false);
    assert.equal(fs.readFileSync(path.join(beta, 'beta.txt'), 'utf8'), 'beta', 'the folder is untouched');
    assert.equal(await wb.eval('S.terms.length'), 1, 'alpha’s chat goes on');
    if (process.env.MERIDIAN_SHOTS) {
      const s = await wb.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'repos.png'), Buffer.from((s.result || s).data, 'base64'));
    }
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    for (const d of [home, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
