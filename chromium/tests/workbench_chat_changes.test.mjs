// Workbench 1.6: which chat changed which file, from Claude Code's own hooks (Edit/Write…), never
// guessed. A chat's row says "N files"; that opens Changes with only its files ("show all" brings the
// rest back); Changes groups what isn't committed by chat ("+" stages a chat's files) and keeps a file
// no chat changed in a plain group; Files puts a dot on a file a chat changed; the editor says
// "Changed by “<chat>”" with "Show changes" and "Open chat"; a diff has "Ask the chat about this",
// which puts the file into that chat's prompt without sending it. Every Source Control function stays:
// Staged, stage / unstage / discard per file, the commit box, pull / push, recent commits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, SB } from './harness.mjs';
import { standIn, realGit } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-chg-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  const git = (...a) => execFileSync('git', a, { cwd: project, stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 'T');
  fs.mkdirSync(path.join(project, 'src'));
  for (const f of ['a.txt', 'src/b.js', 'c.md', 'other.txt']) fs.writeFileSync(path.join(project, f), 'one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  return { project, bin };
}

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

async function startSession(wb, name) {
  const id = await wb.eval(`launch('claude').then((t) => t.id)`);
  await wb.waitFor(`(() => { const t = S.terms.find((x) => x.id === ${JSON.stringify(id)}); return t && termName(t) === ${JSON.stringify(name)}; })()`, 15000);
  return id;
}
const type = (wb, id, text) => wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(id)}, ${JSON.stringify(text + '\r')}); return true; })()`);
const row = (id) => `document.querySelector('#chats-view .chat-row[data-term=${JSON.stringify(id)}]')`;
const scmRows = `[...document.querySelectorAll('#scm-view .scm-row:not(.scm-pr):not(.scm-commit-row)')].map((r) => r.dataset.path)`;

test('Edits per chat: "N files", Changes grouped by chat, a dot in Files, the editor and diff bars, Ask the chat', async () => {
  const { project, bin } = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  const typed = (who) => { try { return fs.readFileSync(path.join(bin, `input-${who}.log`), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    const alpha = await startSession(wb, 'Alpha');
    const beta = await startSession(wb, 'Beta');
    await type(wb, alpha, 'edit src/b.js');
    await type(wb, alpha, 'edit a.txt');
    await type(wb, beta, 'edit c.md');
    // Changed by no chat: another program.
    fs.appendFileSync(path.join(project, 'other.txt'), 'by hand\n');

    // The Chats list: "2 files" under Alpha, "1 file" under Beta.
    await wb.waitFor(`${row(alpha)}?.querySelector('.chat-files')?.textContent === '2 files'`, 15000);
    await wb.waitFor(`${row(beta)}?.querySelector('.chat-files')?.textContent === '1 file'`);

    // "2 files": Changes with only Alpha's files.
    await click(wb, `${row(alpha)}.querySelector('.chat-files')`);
    await wb.waitFor(`!document.querySelector('#scm-view').hidden && !!document.querySelector('#scm-view .scm-only')`);
    assert.equal(await wb.eval(`document.querySelector('#scm-view .scm-only .scm-name').textContent`), 'Only “Alpha”');
    assert.deepEqual((await wb.eval(scmRows)).sort(), ['a.txt', 'src/b.js']);
    // "show all": a group per chat, then the file no chat changed.
    await click(wb, `document.querySelector('#scm-view .scm-show-all')`);
    await wb.waitFor(`!document.querySelector('#scm-view .scm-only')`);
    const groups = await wb.eval(`[...document.querySelectorAll('#scm-view .scm-group')].filter((g) => !g.classList.contains('scm-prs')).map((g) => g.querySelector('.scm-group-title').textContent.replace(/[+−]$/, '').trim() + ': ' + [...g.querySelectorAll('.scm-row')].map((r) => r.dataset.path).sort().join(','))`);
    assert.ok(groups.includes('Alpha (2): a.txt,src/b.js'), JSON.stringify(groups));
    assert.ok(groups.includes('Beta (1): c.md'), JSON.stringify(groups));
    assert.ok(groups.includes('Other changes (1): other.txt'), JSON.stringify(groups));
    // How much each file changed (from the next look at git: slower to come on Windows).
    await wb.waitFor(`document.querySelector('#scm-view .scm-row[data-path="c.md"] .scm-stat')?.textContent === '+1 −0'`, 10000);
    // Every Source Control function is still there: the commit box, pull / push, recent commits,
    // per-file stage and discard.
    assert.ok(await wb.eval(`!!document.querySelector('#scm-message') && !!document.querySelector('.scm-commit') && !!document.querySelector('.scm-pull') && !!document.querySelector('.scm-push') && !!document.querySelector('.scm-branch-btn') && !!document.querySelector('.scm-modes')`));
    assert.ok(await wb.eval(`[...document.querySelectorAll('#scm-view .scm-group-title')].some((t) => t.textContent.startsWith('Recent commits'))`));
    assert.ok(await wb.eval(`!!document.querySelector('#scm-view .scm-row[data-path="other.txt"] .scm-act.stage') && !!document.querySelector('#scm-view .scm-row[data-path="other.txt"] .scm-act.discard')`));

    // "+" on Beta's group stages Beta's files: the Staged group comes, with its unstage.
    await click(wb, `document.querySelector('#scm-view .scm-chat-group[data-term="${beta}"] .scm-stage-chat')`);
    await wb.waitFor(`[...document.querySelectorAll('#scm-view .scm-group-title')].some((t) => t.textContent.startsWith('Staged (1)'))`, 10000);
    assert.ok(await wb.eval(`!!document.querySelector('#scm-view .scm-row[data-path="c.md"] .scm-act.unstage')`));

    // Files: a dot on a.txt (Alpha changed it), none on other.txt.
    await click(wb, `document.querySelector('#view-files')`);
    await wb.waitFor(`!!document.querySelector('#tree .node[data-path="a.txt"] .chg-tree-dot')`, 10000);
    assert.equal(await wb.eval(`!!document.querySelector('#tree .node[data-path="other.txt"] .chg-tree-dot')`), false);
    assert.equal(await wb.eval(`document.querySelector('#tree .node[data-path="a.txt"] .chg-tree-dot').title`), 'Changed by “Alpha”');

    // The editor: "Changed by “Alpha”", then "Show changes".
    await click(wb, `document.querySelector('#tree .node[data-path="a.txt"]')`);
    await wb.waitFor(`!document.querySelector('#chat-bar')?.hidden && document.querySelector('#chat-bar .chg-by')?.textContent.startsWith('Changed by “Alpha” · ')`, 10000);
    await click(wb, `document.querySelector('#chat-bar .chg-show')`);
    await wb.waitFor(`!document.querySelector('#diff-pane')?.hidden && !!document.querySelector('#diff-pane .chg-ask')`, 10000);
    // (After the next look at git.)
    await wb.waitFor(`!!document.querySelector('#diff-pane .chg-stage')`, 10000);
    // Ask the chat about this: Alpha shown, the file in its prompt, nothing sent.
    await wb.eval(`(() => { activateTerm(S.terms.find((t) => t.id === ${JSON.stringify(beta)})); return true; })()`);
    const before = typed('Alpha').length;
    await click(wb, `document.querySelector('#diff-pane .chg-ask')`);
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(alpha)}`);
    await sleep(700);
    assert.equal(typed('Alpha').length, before, 'not sent');
    await type(wb, alpha, '');
    for (let i = 0; i < 50 && typed('Alpha').length === before; i++) await sleep(100);
    assert.equal(typed('Alpha').at(-1), '@a.txt', 'the file was in the prompt');

    // "Open chat" on the editor bar.
    await wb.eval(`(() => { activateTerm(S.terms.find((t) => t.id === ${JSON.stringify(beta)})); scmCloseDiff(); return true; })()`);
    await click(wb, `document.querySelector('#chat-bar .chg-open')`);
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(alpha)} && !!document.querySelector('#view-chats.on')`);
    // A file no chat changed has no bar.
    await wb.eval(`openFile('other.txt', { focus: true }).then(() => true)`);
    await wb.waitFor(`document.querySelector('#chat-bar').hidden`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
