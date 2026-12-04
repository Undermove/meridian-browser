// Workbench 1.6: a pull request inside the Workbench. A click on a PR in Changes opens it over the
// editor (from gh and git: its files, a side-by-side diff with the whole files, its checks, Open on
// GitHub). "Review with Claude" starts a new chat (not the one that wrote the code) with a review
// prompt; its findings (the json block its last answer ends with) show under the diff; "Send to
// “<chat>”" pastes them into the chat that made the PR.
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
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: 'pipe', env: ENV }).trim();

function setup() {
  const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
  const project = tmp('meridian-pr-'), remote = tmp('meridian-pr-remote-'), other = tmp('meridian-pr-other-'), bin = tmp('meridian-e2e-bin-');
  fs.mkdirSync(path.join(bin, 'home'));
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  for (const d of [project]) {
    git(d, 'init', '-q', '-b', 'main');
    git(d, 'config', 'user.email', 't@example.com');
    git(d, 'config', 'user.name', 'T');
    git(d, 'config', 'core.autocrlf', 'false');
  }
  fs.mkdirSync(path.join(project, 'src'));
  fs.writeFileSync(path.join(project, 'src/b.js'), 'one\n');
  git(project, 'add', '-A');
  git(project, 'commit', '-q', '-m', 'first');
  git(project, 'remote', 'add', 'origin', remote);
  git(project, 'push', '-q', 'origin', 'main');
  // The PR's commits exist only on the remote (refs/pull/7/head), as on GitHub.
  git(other, 'clone', '-q', remote, '.');
  git(other, 'config', 'user.email', 't@example.com');
  git(other, 'config', 'user.name', 'T');
  fs.writeFileSync(path.join(other, 'src/b.js'), 'one\nTWO\n');
  fs.writeFileSync(path.join(other, 'n.md'), '# New\n');
  git(other, 'add', '-A');
  git(other, 'commit', '-q', '-m', 'Shout two');
  git(other, 'push', '-q', 'origin', 'HEAD:refs/pull/7/head');
  const head = git(other, 'rev-parse', 'HEAD'), base = git(project, 'rev-parse', 'HEAD');
  const view = { number: 7, title: 'Shout the second line', url: 'https://github.com/example/app/pull/7', state: 'OPEN', headRefName: 'shout', baseRefName: 'main',
    headRefOid: head, baseRefOid: base, additions: 2, deletions: 0, author: { login: 'someone' },
    files: [{ path: 'src/b.js', additions: 1, deletions: 0 }, { path: 'n.md', additions: 1, deletions: 0 }],
    statusCheckRollup: [{ conclusion: 'SUCCESS', status: 'COMPLETED' }, { state: 'SUCCESS' }] };
  standIn(bin, 'gh', `const a = process.argv.slice(2);
    if (a[0] === 'pr' && a[1] === 'list') console.log(${JSON.stringify(JSON.stringify([{ number: 7, title: view.title, headRefName: 'shout', url: view.url, state: 'OPEN' }]))});
    else if (a[0] === 'pr' && a[1] === 'view' && a[2] === '7') console.log(${JSON.stringify(JSON.stringify(view))});
    else process.exit(1);`);
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  return { project, remote, other, bin };
}

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const type = (wb, id, text) => wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(id)}, ${JSON.stringify(text + '\r')}); return true; })()`);

test('PR in the Workbench: files, side-by-side diff, checks; Review with Claude in a fresh chat; its findings sent to the chat that made it', async () => {
  const dirs = setup();
  const { project, bin } = dirs;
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
    // The chat that made the PR: it changed src/b.js and linked the PR.
    const alpha = await wb.eval(`launch('claude').then((t) => t.id)`);
    await wb.waitFor(`termName(S.terms[0]) === 'Alpha'`, 15000);
    await type(wb, alpha, 'edit src/b.js');
    await type(wb, alpha, 'answer Opened https://github.com/example/app/pull/7 for review.');
    for (let i = 0; i < 50 && typed('Alpha').length < 2; i++) await sleep(100);

    // Changes › Pull requests › #7.
    await click(wb, `document.getElementById('view-scm')`);
    await wb.waitFor(`!!document.querySelector('#scm-view .scm-pr[data-pr="7"]')`, 15000);
    await click(wb, `document.querySelector('#scm-view .scm-pr[data-pr="7"]')`);
    await wb.waitFor(`!document.querySelector('#pr-pane')?.hidden && document.querySelectorAll('#pr-pane .pr-file').length === 2`, 20000);
    assert.equal(await wb.eval(`document.querySelector('#pr-pane .pr-title').textContent`), '#7 Shout the second line');
    assert.equal(await wb.eval(`document.querySelector('#pr-pane .pr-checks').textContent`), '2/2 checks passed');
    assert.ok(await wb.eval(`!!document.querySelector('#pr-pane .pr-gh')`), 'Open on GitHub');
    // The diff of the first file, whole files from the PR's commits (fetched: they weren't here).
    await wb.waitFor(`PRV.editor?.getModel()?.modified.getValue() === 'one\\nTWO\\n'`, 15000);
    assert.equal(await wb.eval(`PRV.editor.getModel().original.getValue()`), 'one\n');
    await click(wb, `document.querySelector('#pr-pane .pr-file[data-path="n.md"]')`);
    await wb.waitFor(`PRV.editor?.getModel()?.modified.getValue() === '# New\\n' && PRV.editor.getModel().original.getValue() === ''`, 10000);
    assert.match(await wb.eval(`document.querySelector('#pr-pane .pr-review').textContent`), /made by the chat “Alpha”/);

    // Review with Claude: a new chat, named for the PR, asked to review it.
    await click(wb, `document.querySelector('#pr-pane .pr-review-btn')`);
    await wb.waitFor(`S.terms.length === 2 && termName(S.terms[1]) === 'Review #7'`, 15000);
    for (let i = 0; i < 100 && !typed('Beta').some((l) => l.includes('gh pr diff 7')); i++) await sleep(150);
    assert.ok(typed('Beta').some((l) => l.startsWith('Review pull request #7')), 'the review prompt');
    assert.equal(typed('Alpha').some((l) => l.startsWith('Review pull request')), false, 'not the chat that wrote it');
    // Its findings, under the diff.
    await wb.waitFor(`document.querySelectorAll('#pr-pane .pr-finding').length === 2`, 20000);
    assert.equal(await wb.eval(`document.querySelector('#pr-pane .pr-finding.bug').textContent`), 'src/b.js:2 b() returns a string where callers expect a number.');
    // Send to “Alpha”: pasted into its prompt, sent when the person presses Enter.
    assert.equal(await wb.eval(`document.querySelector('#pr-pane .pr-send').textContent`), 'Send to “Alpha”');
    const before = typed('Alpha').length;
    await click(wb, `document.querySelector('#pr-pane .pr-send')`);
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(alpha)}`);
    await sleep(600);
    // (The stand-in reads lines, so the paste's own new lines reach it; its last line waits for Enter,
    // as Claude Code keeps a whole bracketed paste in its prompt.)
    assert.equal(typed('Alpha').includes('Please fix what applies and push.'), false, 'not sent by itself');
    await type(wb, alpha, '');
    for (let i = 0; i < 50 && !typed('Alpha').includes('Please fix what applies and push.'); i++) await sleep(100);
    const got = typed('Alpha').slice(before);
    assert.ok(got.includes('A review of PR #7 found:'), JSON.stringify(got));
    assert.ok(got.includes('- src/b.js:2: b() returns a string where callers expect a number.'), JSON.stringify(got));

    // Closing it brings the editor back.
    await click(wb, `document.querySelector('#pr-pane .pr-close')`);
    await wb.waitFor(`document.querySelector('#pr-pane').hidden`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of Object.values(dirs)) fs.rmSync(d, { recursive: true, force: true });
  }
});
