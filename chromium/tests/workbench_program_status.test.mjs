// OSC 7501 (program status; spec: superlogical.com/rex/docs/build/program-status, rev 0.4): any program in
// a Workbench terminal can say it is working, needs you or is done, and the Chats list and Mission Control
// show it with the same dots as Claude Code's hooks. Meridian also answers the spec's feature detection.
// 1.6 showed no status for anything but Claude Code: these fail there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const T = 'app.$.tabstrip';
const MC = 'app.$.mission.shadowRoot';
const b64 = (s) => Buffer.from(s).toString('base64').replace(/=+$/, '');  // padding is optional
// What a program prints, typed into the shell as a command (the shell's printf makes the bytes).
const report = (pairs) => `printf '\\033]7501;${pairs}\\033\\\\'`;
const TEXT = (i = 0) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString(true) || '').join('\\n'); })()`;
const row = (id) => `document.querySelector('.chat-row[data-term="${id}"]')?.dataset.state`;

test('a program reporting OSC 7501 in a shell tab gets the chat status dots (Chats list and Mission Control)', { skip: process.platform === 'win32' && 'a POSIX shell drives it' }, async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, '--meridian-test-keys'] });
  let wb;
  try {
    await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
    await b.eval(`${T}.openUrl('chrome://workbench')`);
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden || !!S.project`, 15000);
    if (!(await wb.eval('!!S.project'))) {
      await wb.eval(`document.querySelector('#open-folder').click()`);
      await wb.waitFor('!!S.project');
    }
    const first = await wb.eval(`launch('shell').then((t) => t.id)`);
    await wb.waitFor(`${TEXT(0)}.trim().length > 0`, 15000);
    const type = (i, text) => wb.eval(`(() => { S.terms[${i}].xterm.input(${JSON.stringify(text)}); return true; })()`);

    // Working, with its own name and message (held while it sleeps: a new prompt would end "working").
    await type(0, `${report(`state=working:app=deploy:title=${b64('Deploy')}:msg=${b64('Uploading')}:progress=40`)}; sleep 30\r`);
    await wb.waitFor(`${row(first)} === 'working'`, 10000);
    await b.eval(`${T}.runCommand(17, 0)`);  // ⇧⌘M: Mission Control
    await b.waitFor(`[...${MC}.querySelectorAll('#tree .row')].some((r) => r.textContent.includes('Deploy') && r.dataset.status === 'thinking')`, 10000, `[...${MC}.querySelectorAll('#tree .row')].map((r) => r.dataset.status + ' ' + r.textContent.replace(/\\s+/g, ' ').trim())`);
    assert.ok(await b.eval(`[...${MC}.querySelectorAll('#tree .row')].some((r) => r.textContent.includes('Uploading'))`), 'its message shows');
    await b.eval('app.$.mission.hide()');

    // Blocked on a permission: "needs you".
    await type(0, '\x03');
    await type(0, `${report('state=blocked:kind=permission')}; sleep 30\r`);
    await wb.waitFor(`${row(first)} === 'needs'`, 10000);

    // Done while another chat is on screen: done, not seen yet.
    await type(0, '\x03');
    await wb.eval(`launch('shell').then((t) => !!t)`);
    await wb.waitFor('S.terms.length === 2 && S.activeTerm === S.terms[1]');
    await type(0, `${report('state=done')}\r`);
    await wb.waitFor(`${row(first)} === 'done'`, 10000);

    // Feature detection is answered (OSC 7501 ; ? → the states and kinds Meridian knows).
    await type(1, `bash -c 'printf "\\033]7501;?\\033\\\\"; IFS= read -r -s -t 3 -d "\\\\" r; echo "GOT[$(printf %s "$r" | tr -d "\\033")]"'\r`);
    await wb.waitFor(`${TEXT(1)}.includes('GOT[]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth]')`, 10000);
  } finally {
    wb?.close();
    await b.close();
    fs.rmSync(project, { recursive: true, force: true });
  }
});
