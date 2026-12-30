// Codex (since October 2026) and OpenCode 2 say what they do in their own terminal, by OSC 7501: Mission
// Control and the chats list show them working, waiting for the person and done. Enter in one of
// Codex's menus is no work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const FAKE = `#!/usr/bin/env python3
import sys, os, tty
args = sys.argv[1:]
if '--help' in args or '--version' in args:
    print('codex-cli 0.180.0'); sys.exit(0)
fd = sys.stdin.fileno(); tty.setcbreak(fd)
out = lambda s: (sys.stdout.write(s), sys.stdout.flush())
say = lambda st: out('\\x1b]7501;state=' + st + ':app=codex\\x1b\\\\')
say('idle')
out('READY\\r\\n')
while True:
    c = os.read(fd, 64).decode()
    if c == 'w':
        say('working')
    elif c == 'r':
        say('blocked:kind=permission')
    elif c == 'q':
        say('blocked:kind=question')
    elif c == 'i':
        say('idle')
    else:
        out('GOT ' + repr(c) + '\\r\\n')
`;

// Windows: the same stand-in in node, behind npm's codex.cmd wrapper.
function fakeJs() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('--version')) { console.log('codex-cli 0.180.0'); process.exit(0); }
  const out = (s) => process.stdout.write(s);
  const say = (st) => out('\x1b]7501;state=' + st + ':app=codex\x1b\\');
  process.stdin.setRawMode(true);
  say('idle');
  out('READY\r\n');
  const states = { w: 'working', r: 'blocked:kind=permission', q: 'blocked:kind=question', i: 'idle' };
  process.stdin.on('data', (d) => {
    const c = d.toString();
    if (states[c]) say(states[c]);
    else out('GOT ' + JSON.stringify(c) + '\r\n');
  });
}

const putStandIn = (bin) => {
  if (process.platform !== 'win32') return fs.writeFileSync(path.join(bin, 'codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'codex.js'), `(${fakeJs})();\n`);
  fs.writeFileSync(path.join(bin, 'codex.cmd'), `@"${process.execPath}" --no-warnings "%~dp0codex.js" %*\r\n`);
};

test('Codex tells by itself that it works, waits and is done; Enter in a menu is no work', async () => {
  const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
  const project = tmp('meridian-cw-'), home = tmp('meridian-e2e-agent-home-'), bin = tmp('meridian-e2e-bin-');
  putStandIn(bin);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-agent-home=${home}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
    if (!(await wb.eval('!!S.project'))) {
      await wb.eval(`document.querySelector('#open-folder').click()`);
      await wb.waitFor('!!S.project');
    }
    await wb.eval(`launch('codex').then((t) => !!t)`);
    const text = `(() => { const a = S.terms[0].xterm.buffer.active; return [...Array(a.length).keys()].map((k) => a.getLine(k)?.translateToString(true)).join('\\n'); })()`;
    await wb.waitFor(`${text}.includes('READY')`, 20000);
    const state = `(SessionStatus.get(S.terms[0].id)?.state || '')`;
    const key = (s) => wb.eval(`(wb.ptyWrite(S.terms[0].id, ${JSON.stringify(s)}), true)`);
    await wb.waitFor(`${state} === 'idle'`, 10000);
    // Enter in a menu: still idle.
    await key('\r');
    await wb.waitFor(`${text}.includes('GOT')`, 5000);
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(await wb.eval(state), 'idle');
    for (const [k, want] of [['w', 'working'], ['r', 'needs'], ['w', 'working'], ['q', 'needs']]) {
      await key(k);
      await wb.waitFor(`${state} === '${want}'`, 10000);
    }
    await key('i');
    await wb.waitFor(`['idle', 'done'].includes(${state})`, 10000);
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, home, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
