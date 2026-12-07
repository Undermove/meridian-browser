// zsh in the Workbench remembers what was typed and suggests it again, as fish does: the commands go to
// the person's own ~/.zsh_history (1.7.0 kept them in a file in Meridian's startup folder, deleted with
// the terminal: nothing was remembered), a second shell has the first one's, and typing the start of
// one shows the rest in grey; → takes it (zsh-autosuggestions, bundled, loaded after their .zshrc).
// A home folder of the test's own (--meridian-test-home): never the real ~/.zshrc or ~/.zsh_history.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skip = (process.platform === 'win32' && 'PowerShell there (its own history and suggestions)') || (!fs.existsSync('/bin/zsh') && 'no zsh');
const T = 'app.$.tabstrip';
const TEXT = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return Array.from({ length: b.length }, (_, k) => { const l = b.getLine(k); return (l?.isWrapped ? '' : '\\n') + (l?.translateToString(true) || ''); }).join(''); })()`;

test('Workbench zsh keeps history in ~/.zsh_history, shares it with the next shell and suggests it as you type; → takes the suggestion', { skip }, async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-home-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-proj-')));
  // A plain prompt; nothing about history: Meridian's defaults apply.
  fs.writeFileSync(path.join(home, '.zshrc'), "PS1='zsh%# '\n");
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-test-home=${home}`, '--meridian-test-keys'], env: { SHELL: '/bin/zsh' } });
  try {
    await b.waitFor(`typeof app !== 'undefined' && !!${T}?.state_`);
    await b.eval(`${T}.openUrl('chrome://workbench')`);
    const wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor(`S.project?.root === ${JSON.stringify(project)}`);
    const shell = async (i) => {
      await wb.eval(`launch('shell').then((t) => !!t)`);
      await wb.waitFor(`S.terms.length === ${i + 1} && ${TEXT(i)}.includes('zsh%')`, 15000);
      await wb.eval(`(S.terms[${i}].xterm.focus(), true)`);
    };
    const type = (i, text) => wb.eval(`(S.terms[${i}].xterm.input(${JSON.stringify(text)}), true)`);

    // The first shell runs a command.
    await shell(0);
    await type(0, 'echo meridian-hist-42\r');
    await wb.waitFor(`${TEXT(0)}.includes('\\nmeridian-hist-42')`, 10000);
    // In the person's own history file, as it is typed (not only when the shell ends).
    for (let i = 0; i < 25 && !fs.existsSync(path.join(home, '.zsh_history')); i++) await sleep(200);
    assert.match(fs.readFileSync(path.join(home, '.zsh_history'), 'utf8'), /echo meridian-hist-42/, '~/.zsh_history has it');

    // A second shell: its history has the first one's; typing the start shows the rest, dim.
    await shell(1);
    await type(1, 'echo meridian-h');
    await wb.waitFor(`${TEXT(1)}.includes('zsh% echo meridian-hist-42')`, 10000).catch(async () => assert.fail(`no suggestion: ${JSON.stringify((await wb.eval(TEXT(1))).slice(-200))}`));
    const dim = await wb.eval(`(() => { const t = S.terms[1], b = t.xterm.buffer.active, l = b.getLine(b.baseY + b.cursorY), c = b.getNullCell();
      const x = l.translateToString(true).indexOf('hist-42'); l.getCell(x + 2, c); return { fg: c.getFgColor(), mode: c.getFgColorMode(), typedFg: (l.getCell(x - 3, b.getNullCell()) || {}).getFgColor?.() }; })()`);
    assert.notDeepEqual(dim.fg, dim.typedFg, `the suggested part looks different from what was typed (${JSON.stringify(dim)})`);
    // → (a real key press) takes it; Enter runs it.
    const right = process.platform === 'darwin'
      ? () => b.eval(`${T}.handler_.testKeyPress(124, '\\uf703', 0)`)
      : async () => { for (const type of ['rawKeyDown', 'keyUp']) await wb.cdp.send('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 }); };
    await right();
    await sleep(300);
    await type(1, '\r');
    await wb.waitFor(`${TEXT(1)}.includes('\\nmeridian-hist-42')`, 10000);
    const lines = fs.readFileSync(path.join(home, '.zsh_history'), 'utf8').split('\n').filter((l) => /meridian-hist-42/.test(l));
    assert.ok(lines.length >= 1, 'still there');
  } finally {
    await b.close();
    for (const d of [home, bin, project]) fs.rmSync(d, { recursive: true, force: true });
  }
});
