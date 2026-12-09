// Workbench 1.6 (macOS): agents run under Meridian Agents, their responsible process for macOS privacy,
// so one switch in System Settings covers them all. When an agent's output shows macOS refused it a
// permission, the sheet "An agent needs <permission>" offers "Allow for agents" (System Settings at that
// list) and "Done, restart and retry" (the chat starts again where it left off: macOS gives a permission
// to a program as it starts); Customize lists every permission for agents and for Meridian.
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
const mac = process.platform === 'darwin';

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

async function openWorkbench(args) {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-perm-')));
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, ...args] });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
  await wb.eval(`document.querySelector('#open-folder').click()`);
  await wb.waitFor('!!S.project');
  return { b, wb, project };
}

test('Agent permissions: an agent runs under Meridian Agents, its responsible process for macOS privacy', { skip: !mac }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-resp-')));
  // responsibility_get_pid_responsible_for_pid: whose permissions macOS uses for a process.
  fs.writeFileSync(path.join(tmp, 'resp.c'), `#include <stdio.h>
#include <stdlib.h>
#include <libproc.h>
extern pid_t responsibility_get_pid_responsible_for_pid(pid_t);
int main(int c, char** v) { char p[PROC_PIDPATHINFO_MAXSIZE] = {0}; proc_pidpath(responsibility_get_pid_responsible_for_pid(atoi(v[1])), p, sizeof p); puts(p); return 0; }
`);
  execFileSync('cc', ['-o', path.join(tmp, 'resp'), path.join(tmp, 'resp.c')]);
  const { b, wb, project } = await openWorkbench([]);
  try {
    await wb.eval(`launch('shell').then((t) => !!t)`);
    await sleep(1200);
    const out = path.join(tmp, 'out.txt');
    await wb.eval(`(() => { window.workbench.ptyWrite(S.activeTerm.id, ${JSON.stringify(`${path.join(tmp, 'resp')} $$ > ${out}; tty >> ${out}\r`)}); return true; })()`);
    for (let i = 0; i < 50 && !(fs.existsSync(out) && fs.readFileSync(out, 'utf8').includes('/dev/')); i++) await sleep(200);
    const [who, tty] = fs.readFileSync(out, 'utf8').trim().split('\n');
    assert.match(who, /\/Meridian Agents\.app\/Contents\/MacOS\/Meridian Agents$/, who);
    assert.match(tty, /^\/dev\/ttys\d+$/, 'still its controlling terminal');
  } finally {
    wb.close();
    await b.close();
    for (const d of [project, tmp]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('Agent permissions: "An agent needs Screen Recording", Allow for agents, Done restarts and retries; Customize lists them', { skip: !mac }, async () => {
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  const perms = path.join(bin, 'perms.json');
  fs.writeFileSync(perms, JSON.stringify({ screen: false, ax: false, fda: false }));
  const { b, wb, project } = await openWorkbench([`--meridian-agents-path=${bin}`, '--meridian-no-notify', `--meridian-test-agent-permissions=${perms}`]);
  // Every session's input (a restarted chat is the stand-in's next session: Beta).
  const typed = () => fs.readdirSync(bin).filter((f) => /^input-\w+\.log$/.test(f)).sort()
    .flatMap((f) => fs.readFileSync(path.join(bin, f), 'utf8').split('\n').filter(Boolean));
  try {
    const alpha = await wb.eval(`launch('claude').then((t) => t.id)`);
    await wb.waitFor(`termName(S.terms[0]) === 'Alpha'`, 15000);
    // The agent's screenshot fails as macOS makes it fail.
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(alpha)}, 'screencapture /tmp/x.png: could not create image from display\\r'); return true; })()`);
    await wb.waitFor(`document.querySelector('#modal .aperm-sheet h3')?.textContent === 'An agent needs Screen Recording'`, 10000);
    assert.match(await wb.eval(`document.querySelector('#modal .aperm-sheet').textContent`), /“Alpha” tried and macOS said no/);
    assert.equal(await wb.eval(`document.querySelector('#modal .aperm-row[data-k="screen"] .pill').textContent`), 'Needed now');
    assert.match(await wb.eval(`document.querySelector('#modal .aperm-row[data-k="screen"] .why').textContent`), /Meridian: (allowed|off)\./);

    // Allow for agents: System Settings at Screen Recording (here: noted).
    await click(wb, `document.querySelector('#modal .aperm-row[data-k="screen"] .aperm-allow')`);
    // The test hook creates the file, then writes it (base::WriteFile): wait for what it says, not
    // for the file, or a read between the two sees it empty.
    const asked = () => { try { return fs.readFileSync(perms + '.log', 'utf8'); } catch { return ''; } };
    for (let i = 0; i < 50 && !asked().endsWith('\n'); i++) await sleep(100);
    assert.equal(asked(), 'screen\n');
    // Switched on: the sheet sees it.
    fs.writeFileSync(perms, JSON.stringify({ screen: true, ax: false, fda: false }));
    await wb.waitFor(`document.querySelector('#modal .aperm-row[data-k="screen"] .pill')?.textContent === 'Agents can'`, 8000);

    assert.match(await wb.eval(`document.querySelector('#modal .aperm-steps').textContent`), /new chats have it/, 'no promise that a running chat gets it');
    // Done, restart and retry.
    await click(wb, `document.querySelector('#modal [data-a="retry"]')`);
    await wb.waitFor(`document.querySelector('#modal-overlay').hidden`);
    for (let i = 0; i < 150 && !typed().some((l) => l.startsWith('Screen Recording is allowed for agents now')); i++) await sleep(100);
    assert.ok(typed().some((l) => l.startsWith('Screen Recording is allowed for agents now')), JSON.stringify(typed()));
    assert.ok(fs.existsSync(path.join(bin, 'input-Beta.log')) || Number(fs.readFileSync(path.join(bin, 'count'), 'utf8')) >= 2, 'the chat started again, so macOS gives it the permission');

    // Once is enough: the same refusal again doesn't bring the sheet back at once.
    const live = await wb.eval(`S.terms.find((t) => !t.closed && !t.exited)?.id`);
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(live)}, 'could not create image from display\\r'); return true; })()`);
    await sleep(1500);
    assert.equal(await wb.eval(`document.querySelector('#modal-overlay').hidden`), true);

    // Customize: every permission.
    await wb.eval(`(() => { openPanel('customize'); return true; })()`);
    await wb.waitFor(`document.querySelectorAll('#side-pane .agent-perms .aperm-row').length === 5`, 10000);
    assert.equal(await wb.eval(`document.querySelector('#side-pane .agent-perms .aperm-row[data-k="files"] .pill').textContent`), 'Asks per folder');
    assert.equal(await wb.eval(`document.querySelector('#side-pane .agent-perms .aperm-row[data-k="screen"] .pill').textContent`), 'Agents can');
    assert.equal(await wb.eval(`document.querySelector('#side-pane .agent-perms .aperm-row[data-k="ax"] .pill').textContent`), 'Off');
    await click(wb, `document.querySelector('#side-pane .agent-perms .aperm-row[data-k="fda"] .aperm-allow')`);
    for (let i = 0; i < 50 && !fs.readFileSync(perms + '.log', 'utf8').includes('fda'); i++) await sleep(100);
    assert.equal(fs.readFileSync(perms + '.log', 'utf8'), 'screen\nfda\n');

    // 09.12: the Desktop refused (an agent listing screenshots): Files and Folders, and Allow asks
    // macOS for the folders.
    await wb.eval(`(() => { closePanel?.(); return true; })()`).catch(() => {});
    const now = await wb.eval(`S.terms.find((t) => !t.closed && !t.exited)?.id`);
    await wb.eval(`(() => { window.workbench.ptyWrite(${JSON.stringify(now)}, 'ls: /Users/me/Desktop/Screenshots: Operation not permitted\\r'); return true; })()`);
    await wb.waitFor(`document.querySelector('#modal .aperm-sheet h3')?.textContent === 'An agent needs Files and Folders'`, 10000);
    assert.match(await wb.eval(`document.querySelector('#modal .aperm-steps').textContent`), /Allow Meridian Agents to access/);
    await click(wb, `document.querySelector('#modal .aperm-row[data-k="files"] .aperm-allow')`);
    for (let i = 0; i < 50 && !fs.readFileSync(perms + '.log', 'utf8').includes('files'); i++) await sleep(100);
    assert.equal(fs.readFileSync(perms + '.log', 'utf8'), 'screen\nfda\nfiles\n');
  } finally {
    wb.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
