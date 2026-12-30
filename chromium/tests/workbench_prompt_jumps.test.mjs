// Workbench 1.8: ⌘↑ / ⌘↓ (Ctrl+↑ / Ctrl+↓ off the Mac) in a chat's terminal jump to your previous / next
// message, with real key presses. Each message you send is marked on the terminal's right edge; the one
// jumped to is scrolled to the top and highlighted. The strip over the terminal has the two jumps as
// buttons for an agent's chat (not for a shell).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { READ_LINES, standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAC = process.platform === 'darwin';
const CMD = 1 << 20, ARROW = (1 << 21) | (1 << 23); // ⌘; an arrow key's numeric-pad and function flags

// A stand-in Claude Code: each message gets 60 lines of answer.
const FAKE_CLAUDE = `const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execSync } = require('child_process');
${READ_LINES}
const args = process.argv;
if (args.includes('--version')) { process.stdout.write('2.1.99 (Claude Code)\\n'); process.exit(0); }
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const cwd = process.cwd();
const sid = crypto.randomUUID();
const env = { ...process.env, HOME: path.join(__dirname, 'home') };
delete env.CLAUDE_CONFIG_DIR;
const st = { session_id: sid, session_name: 'Alpha', model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, workspace: { project_dir: cwd, current_dir: cwd } };
try { execSync(settings.statusLine.command, { input: JSON.stringify(st), stdio: 'pipe', env }); } catch {}
process.stdout.write('READY Alpha\\n');
readLines((line) => {
  const cmd = line.trim();
  if (!cmd) return;
  // (A real agent draws what you typed; here the terminal shows it on the Mac, but Windows' console
  // doesn't echo what this stand-in reads: it writes it itself.)
  let out = process.platform === 'win32' ? cmd + '\\n' : '';
  for (let i = 0; i < 60; i++) out += 'answer line ' + i + ' to ' + cmd + '\\n';
  process.stdout.write(out + 'DONE ' + cmd + '\\n');
});
`;

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-jumps-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  return { project, bin, cleanup: () => { for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true }); } };
}

async function openWorkbench(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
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

// The line of the buffer that is this text (the last one), and the top line on screen.
const lineOf = (text) => `(() => { const b = S.activeTerm.xterm.buffer.active; for (let i = b.length - 1; i >= 0; i--) if (b.getLine(i).translateToString(true).trim() === ${JSON.stringify(text)}) return i; return -1; })()`;
const viewTop = `S.activeTerm.xterm.buffer.active.viewportY`;
const hitText = `(() => { const b = S.activeTerm.xterm.buffer.active; const p = S.activeTerm.promptHit; return p ? b.getLine(p.marker.line).translateToString(true).trim() : ''; })()`;

test('⌘↑ / ⌘↓ jump between your messages in a chat, marked on the edge; buttons on the strip for an agent chat', async () => {
  const f = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${f.project}`, `--meridian-agents-path=${f.bin}`, '--meridian-no-notify', '--meridian-test-keys'] });
  let wb;
  // A key as a person presses it: a real NSEvent on the Mac; elsewhere a key into the page.
  const press = async (up) => {
    if (MAC) return b.eval(`app.$.tabstrip.handler_.testKeyPress(${up ? 126 : 125}, ${JSON.stringify(up ? '' : '')}, ${CMD | ARROW})`);
    const k = { key: up ? 'ArrowUp' : 'ArrowDown', code: up ? 'ArrowUp' : 'ArrowDown', windowsVirtualKeyCode: up ? 38 : 40, modifiers: 2 };
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...k });
    await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  };
  try {
    wb = await openWorkbench(b);
    const id = await wb.eval(`launch('claude').then((t) => t.id)`);
    await wb.waitFor(`S.activeTerm?.id === ${JSON.stringify(id)} && S.activeTerm.xterm.buffer.active.getLine(0) && ${lineOf('READY Alpha')} >= 0`, 15000);
    // Three messages typed into the terminal, as a person types them.
    await wb.eval(`(() => { S.activeTerm.xterm.focus(); return true; })()`);
    for (const m of ['first message', 'second message', 'third message']) {
      await wb.cdp.send('Input.insertText', { text: m });
      await wb.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await wb.cdp.send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
      await wb.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await wb.waitFor(`${lineOf('DONE ' + m)} >= 0`, 10000);
    }
    await sleep(700);
    // Marked: three marks, drawn on the edge (the overview ruler).
    assert.equal(await wb.eval('promptsList(S.activeTerm).length'), 3);
    assert.ok(await wb.eval(`!!S.activeTerm.el.querySelector('.xterm-decoration-overview-ruler')`), 'marks on the edge');
    // The strip's buttons, for an agent chat.
    assert.equal(await wb.eval(`document.querySelector('#term-jump').hidden`), false);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('#term-jump button')].map((b) => b.getAttribute('aria-label'))`), ['Previous message', 'Next message']);

    // ⌘↑ from the bottom: the third message at the top of the screen, highlighted. Again: the second, the first; and no further.
    for (const m of ['third message', 'second message', 'first message', 'first message']) {
      await press(true);
      await wb.waitFor(`${hitText} === ${JSON.stringify(m)}`, 5000);
      const [top, at, base, rows] = await wb.eval(`[${viewTop}, ${lineOf(m)}, S.activeTerm.xterm.buffer.active.baseY, S.activeTerm.xterm.rows]`);
      // At the top (the line before it shows too), unless it is on the last screen already.
      assert.ok(at >= top && at < top + rows && (at - top <= 1 || top === base), `${m} at the top: line ${at}, top ${top}, base ${base}, rows ${rows}`);
    }
    // ⌘↓: the second again; the ↓ button: the third.
    await press(false);
    await wb.waitFor(`${hitText} === 'second message'`, 5000);
    await click(wb, `document.querySelectorAll('#term-jump button')[1]`);
    await wb.waitFor(`${hitText} === 'third message'`, 5000);
    // The highlight is a decoration on that line.
    assert.ok(await wb.eval(`!!S.activeTerm.promptHitDeco`));

    // A shell chat: no buttons.
    await wb.eval(`launch('shell').then(() => true)`);
    await wb.waitFor(`S.activeTerm.kind === 'shell'`);
    await wb.waitFor(`document.querySelector('#term-jump').hidden === true`);
  } finally {
    wb?.close();
    await b.close();
    f.cleanup();
  }
});
