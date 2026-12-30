// «Recent projects»: the Workbench's start screen offers the folders the person worked in lately with
// Claude Code (CLAUDE_CONFIG_DIR honoured), Codex, VS Code and JetBrains IDEs, newest first, one row
// per folder, gone folders left out. A click opens one; «Resume» opens it and runs the agent's own
// session picker (codex resume / claude --resume). Settings › Workbench switches it off.
// Everything happens in a made-up home folder in a temp directory: the owner's real ~/.claude*,
// ~/.codex and editors' folders are never read (--meridian-test-home, --meridian-accounts-home,
// the test login environment; isolation.mjs guards the real configs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const TEXT = `(() => { const t = S.activeTerm; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString(true) || '').join('\\n'); })()`;

function write(file, text, when) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (when) fs.utimesSync(file, when / 1000, when / 1000);
}

function fixtureHome() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rp-home-')));
  const now = Date.now();
  const dir = (rel) => { const p = path.join(home, rel); fs.mkdirSync(p, { recursive: true }); return p; };
  const alpha = dir('repos/alpha-app');
  const beta = dir('repos/beta');
  const gamma = dir('repos/gamma');
  const delta = dir('repos/delta');
  write(path.join(alpha, '.git', 'HEAD'), 'ref: refs/heads/feature/recent\n');
  const personal = path.join(home, '.claude-personal');
  // Claude Code under CLAUDE_CONFIG_DIR: the first record has no cwd, the next one does.
  const claudeSession = (config, encoded, cwd, id, when) => write(path.join(config, 'projects', encoded, `${id}.jsonl`),
    `{"type":"file-history-snapshot","messageId":"m"}\n${JSON.stringify({ type: 'user', cwd, sessionId: id, message: { role: 'user', content: 'private words' } })}\n`, when);
  claudeSession(personal, '-x-repos-alpha-app', alpha, 'a1', now - 10 * 60_000);
  // A folder that's gone, and the home folder itself: never offered.
  claudeSession(path.join(home, '.claude'), '-x-repos-gone', path.join(home, 'repos', 'gone'), 'g1', now - 60_000);
  claudeSession(path.join(home, '.claude'), '-x', home, 'h1', now - 60_000);
  // Codex.
  write(path.join(home, '.codex', 'sessions', '2026', '11', '27', 'rollout-2026-11-27T10-00-00-b.jsonl'),
    `${JSON.stringify({ timestamp: '2026-11-27T10:00:00.000Z', type: 'session_meta', payload: { id: 'b', cwd: beta } })}\n`, now - 2 * 3_600_000);
  // VS Code.
  const appData = MAC ? path.join(home, 'Library', 'Application Support') : WIN ? path.join(home, 'AppData', 'Roaming') : path.join(home, '.config');
  const ws = path.join(appData, 'Code', 'User', 'workspaceStorage', 'h1');
  const uri = WIN ? `file:///${gamma.replace(/\\/g, '/')}` : `file://${gamma}`;
  write(path.join(ws, 'workspace.json'), JSON.stringify({ folder: uri }));
  write(path.join(ws, 'state.vscdb'), 'x', now - 26 * 3_600_000);
  // A JetBrains IDE.
  write(path.join(appData, 'JetBrains', 'Rider2025.3', 'options', 'recentProjects.xml'),
    `<application><component name="RiderRecentProjectsManager"><option name="additionalInfo"><map><entry key="$USER_HOME$/repos/delta"><value><RecentProjectMetaInfo><option name="activationTimestamp" value="${now - 3 * 86_400_000}" /></RecentProjectMetaInfo></value></entry></map></option></component></application>`);
  return { home, personal, alpha, beta, gamma, delta };
}

async function rows(wb) {
  return wb.eval(`[...document.querySelectorAll('#recents .recent')].map((r) => ({ path: r.dataset.path, name: r.querySelector('.name').textContent, shown: r.querySelector('.path').textContent.replace(/\u200e/g, ''), branch: r.querySelector('.branch-name')?.textContent || '', meta: r.querySelector('.meta').textContent, resume: !!r.querySelector('.resume') }))`);
}

async function acceptConsent(wb) {
  for (let i = 0; i < 20; i++) {
    const clicked = await wb.eval(`(() => { const b = document.querySelector('#modal [data-a="always"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`);
    if (clicked) return;
    if (await wb.eval('!!S.activeTerm')) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

test('Workbench offers recent projects from Claude Code, Codex, VS Code and JetBrains; Resume runs the agent’s own picker', async () => {
  const f = fixtureHome();
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-rp-bin-'));
  for (const a of ['claude', 'codex']) {
    standIn(bin, a, `require("fs").appendFileSync(${JSON.stringify(path.join(bin, 'argv.log'))}, "ARGV ${a} " + process.argv.slice(2).join(" ") + "\\n"); console.log("ARGV ${a} " + process.argv.slice(2).join(" ")); process.stdin.resume(); process.stdin.once("data", () => process.exit(0));`);
  }
  const b = await launch(['about:blank'], { args: [`--meridian-agents-path=${bin}`, `--meridian-test-home=${f.home}`, `--meridian-accounts-home=${f.home}`, `--meridian-agent-home=${f.home}`, `--meridian-test-login-env=CLAUDE_CONFIG_DIR=${f.personal}`, '--meridian-no-notify', '--window-size=1100,800'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    let wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.waitFor(`document.querySelectorAll('#recents .recent').length === 4`, 15000);
    const list = await rows(wb);
    assert.deepEqual(list.map((r) => r.name), ['alpha-app', 'beta', 'gamma', 'delta'], 'newest first, gone folders and home left out');
    assert.equal(list[0].path, f.alpha);
    assert.equal(list[0].branch, 'feature/recent');
    assert.match(list[0].shown, /^~[\\/]repos[\\/]alpha-app$/);
    assert.match(list[0].meta, /^Claude Code · \d+ min ago$/);
    assert.match(list[1].meta, /^Codex · /);
    assert.match(list[2].meta, /^VS Code · /);
    assert.match(list[3].meta, /^Rider · /);
    assert.deepEqual(list.map((r) => r.resume), [true, true, false, false], 'Resume only where an agent worked');
    // Nothing from the session's words reached the page.
    assert.ok(!(await wb.eval('document.body.innerText')).includes('private words'));

    // Resume on the Codex project: it opens, and `codex resume` runs (Codex's own picker).
    // What the page asks of the pty: the size it starts at, and any resize after.
    assert.equal(await wb.eval(`(() => { const w = window.workbench, c = w.ptyCreate, r = w.ptyResize; window.__pty = { creates: [], resizes: [] };
      w.ptyCreate = function (o) { return c.apply(this, arguments).then((info) => { window.__pty.creates.push({ id: info.id, cols: o.cols, rows: o.rows }); return info; }); };
      w.ptyResize = function (id, cols, rows) { window.__pty.resizes.push({ id, cols, rows }); return r.apply(this, arguments); };
      return w.ptyCreate !== c && w.ptyResize !== r; })()`), true, 'the page’s pty calls can be watched');
    await wb.eval(`[...document.querySelectorAll('#recents .recent')].find((r) => r.dataset.path === ${JSON.stringify(f.beta)}).querySelector('.resume').click()`);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(f.beta)}`, 10000);
    await acceptConsent(wb);
    // It ran with `resume` (the arguments it wrote), and its first line is on screen whole: Windows'
    // console breaks long lines itself (no isWrapped), so the lines are read joined.
    const argv = () => { try { return fs.readFileSync(path.join(bin, 'argv.log'), 'utf8'); } catch { return ''; } };
    for (let i = 0; i < 150 && !argv().includes('ARGV codex resume'); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(argv(), /ARGV codex resume/);
    const joined = `(() => { const t = S.activeTerm; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString(true) || '').join(''); })()`;
    await wb.waitFor(`${joined}.includes('ARGV codex resume')`, 15000);
    // Why it could be lost: the program started at another width than the terminal's and was resized
    // at once (Windows' console then draws its screen again without what scrolled off it). It starts at
    // the terminal's width now, and no resize changes the width after. (The rows can still differ: the
    // chat starts while the terminal's place is still opening.)
    await new Promise((r) => setTimeout(r, 500));
    const pty = await wb.eval(`(() => { const t = S.activeTerm; return { ...window.__pty, cols: t.xterm.cols, rows: t.xterm.rows, id: t.id }; })()`);
    const made = pty.creates.find((c) => c.id === pty.id);
    assert.ok(made, `the chat's pty was made here: ${JSON.stringify(pty)}`);
    assert.equal(made.cols, pty.cols, `started at the terminal’s width: ${JSON.stringify(pty)}`);
    assert.deepEqual(pty.resizes.filter((r) => r.id === pty.id && r.cols !== made.cols), [], 'its width not changed after');

    // The project menu lists the others (not the open one); a plain click opens one.
    await wb.eval(`document.getElementById('project-btn').click()`);
    await wb.waitFor(`document.querySelectorAll('#pop-recents .recent').length >= 3`, 10000);
    const pop = await wb.eval(`[...document.querySelectorAll('#pop-recents .recent')].map((r) => r.dataset.path)`);
    assert.ok(!pop.includes(f.beta), 'the open project isn’t offered');
    assert.equal(pop[0], f.alpha);
    await wb.eval(`[...document.querySelectorAll('#pop-recents .recent')].find((r) => r.dataset.path === ${JSON.stringify(f.gamma)}).click()`);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(f.gamma)}`, 10000);

    // A folder the page names that no tool used can't be opened this way.
    const refused = await wb.eval(`wb.openProject(${JSON.stringify(path.join(f.home, 'repos'))}).then(() => 'opened', (e) => e.message)`);
    assert.notEqual(refused, 'opened');

    // Taken off the list: gone until it's used again.
    wb = await b.page('chrome://workbench');
    await wb.eval(`wb.forgetRecent(${JSON.stringify(f.delta)})`);
    const after = await wb.eval(`wb.recentProjects().then((l) => l.map((r) => r.path))`);
    assert.ok(!after.includes(f.delta), 'forgotten');
    assert.ok(after.includes(f.alpha));

    // Settings › Workbench › Show recent projects: on by default; off, nothing is read or offered.
    const get = `app.$.tabstrip.handler_.getSettings()`;
    assert.equal((await b.eval(get)).settings.workbenchRecentProjects, true);
    await b.eval(`${get}.then(({settings}) => app.$.tabstrip.handler_.setSettings({...settings, workbenchRecentProjects: false}))`);
    await b.waitFor(`${get}.then((r) => !r.settings.workbenchRecentProjects)`);
    assert.deepEqual(await wb.eval('wb.recentProjects()'), []);
    // The Workbench's own list stays (the projects opened here).
  } finally {
    await b.close();
  }
});
