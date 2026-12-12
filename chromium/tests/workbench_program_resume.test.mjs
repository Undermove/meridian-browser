// Workbench 1.8: OSC 7577, the Program Resume Protocol. A program in a shell chat tells Meridian how to
// bring it back (a report with the shell's token, OSC7577_TOKEN); after a restart that ended the shell
// (the Mac's: here the browser, with no session host under tests), the chat comes back and runs it
// again. A command that said nothing is offered on a banner: "Run <command> again". A report with a
// wrong mac does nothing. 1.7 brought no shell back: this fails there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const skip = (process.platform === 'win32' && 'zsh only (the Workbench\'s shell integration)') || (!fs.existsSync('/bin/zsh') && 'no zsh');
const T = 'app.$.tabstrip';
const TEXT = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, k) => b.getLine(k)?.translateToString(true) || '').join('\\n'); })()`;

// A program that reports how to resume it (as the spec's shell example), first once with a wrong mac.
const RESUMABLE = `#!/bin/bash
report() {
  body="pid=$$:time=$(date +%s):argv=$(printf %s "$0" | base64),$(printf %s again | base64)"
  mac=$(printf '%s:%s' "$body" "$1" | shasum -a 256 | cut -c1-64)
  printf '\\033]7577;%s:mac=%s\\033\\\\' "$body" "$mac"
}
report not-the-token
[ -n "$OSC7577_TOKEN" ] && report "$OSC7577_TOKEN"
unset OSC7577_TOKEN
echo "RUNNING \${1:-first}"
sleep 300
`;
const DEV = `#!/bin/bash
echo "DEV SERVER UP"
sleep 300
`;

async function openWorkbench(b) {
  await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
  await b.eval(`${T}.openUrl('chrome://workbench')`);
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) await wb.eval(`document.querySelector('#open-folder').click()`);
  await wb.waitFor('!!S.project');
  return wb;
}

async function click(wb, expr) {
  const p = await wb.waitFor(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`, 10000);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  for (const type of ['mousePressed', 'mouseReleased']) await wb.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

test('OSC 7577: a program that says how to resume comes back after a restart; one that didn\'t is offered again', { skip }, async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-home-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.writeFileSync(path.join(home, '.zshrc'), "PS1='zsh%# '\n");
  fs.writeFileSync(path.join(project, 'resumable.sh'), RESUMABLE, { mode: 0o755 });
  fs.writeFileSync(path.join(project, 'devserver.sh'), DEV, { mode: 0o755 });
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-test-home=${home}`, '--meridian-test-keys'];
  let b = await launch(['about:blank'], { profile, args, env: { SHELL: '/bin/zsh' } });
  let wb;
  try {
    wb = await openWorkbench(b);
    // Two shell chats: one runs a program that reports, the other a dev server that doesn't.
    await wb.eval(`launch('shell').then((t) => !!t)`);
    await wb.waitFor(`${TEXT(0)}.includes('zsh%')`, 15000);
    await wb.eval(`(() => { window.workbench.ptyWrite(S.terms[0].id, './resumable.sh\\r'); return true; })()`);
    await wb.waitFor(`${TEXT(0)}.includes('RUNNING first')`, 10000);
    await wb.waitFor(`!!S.terms[0].resumeRec`, 5000);
    // The forged one did nothing; the real one is the record.
    assert.deepEqual(await wb.eval(`S.terms[0].resumeRec.argv`), ['./resumable.sh', 'again']);
    await wb.eval(`launch('shell').then((t) => !!t)`);
    await wb.waitFor(`${TEXT(1)}.includes('zsh%')`, 15000);
    await wb.eval(`(() => { window.workbench.ptyWrite(S.terms[1].id, './devserver.sh\\r'); return true; })()`);
    await wb.waitFor(`${TEXT(1)}.includes('DEV SERVER UP')`, 10000);
    // Both remembered with the project's sessions.
    const saved = await wb.waitFor(`window.workbench.claudeSessions().then((l) => l.filter((s) => s.kind === 'shell').length === 2 ? l : null)`, 10000);
    assert.deepEqual(saved.map((s) => [s.argv || null, s.last || '']), [[['./resumable.sh', 'again'], ''], [null, './devserver.sh']]);

    // The restart: the shells end with the browser (no session host under tests).
    wb.close();
    await b.quit();
    b = await launch([], { profile, args, env: { SHELL: '/bin/zsh' } });
    // (The Workbench's tab comes back with the session.)
    await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
    try { wb = await b.page('chrome://workbench', 6000); } catch { wb = await openWorkbench(b); }
    await wb.waitFor('!!S.project', 15000);
    await wb.waitFor(`S.terms.length === 2 && S.terms.every((t) => t.kind === 'shell')`, 20000);
    // The program that asked: run again, and said so.
    await wb.waitFor(`${TEXT(0)}.includes('RUNNING again')`, 15000);
    const first = await wb.eval(TEXT(0));
    assert.ok(first.includes('Meridian restarted after the Mac did.'));
    assert.ok(first.includes('↻ resumable.sh again (resumed: the program asked to, OSC 7577)'));
    // The dev server: not run; the banner offers it.
    await wb.eval(`(() => { activateTerm(S.terms[1]); return true; })()`);
    await wb.waitFor(`document.querySelector('#term-banner.back')?.textContent.includes('./devserver.sh didn’t tell Meridian how to come back after the restart, so it isn’t running.')`, 10000);
    assert.ok(!(await wb.eval(TEXT(1))).includes('DEV SERVER UP'), 'not run by itself');
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#term-banner.back button')].map((b) => b.textContent)`), ['Run ./devserver.sh again', 'Don’t bring programs back here']);
    await click(wb, `document.querySelector('#term-banner.back [data-a="rerun"]')`);
    await wb.waitFor(`${TEXT(1)}.includes('DEV SERVER UP')`, 15000);
    await wb.waitFor(`!document.querySelector('#term-banner.back')`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [home, bin, project, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
