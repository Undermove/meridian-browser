// An agent needs the person while they are elsewhere (another space, another page): a card over the
// page says which session wants what. Allow / Deny / Always allow answer Claude Code right there;
// Open goes to the session's terminal, in its space. The terminal still asks too: answered there
// first, the card goes away. A question only the terminal can answer (AskUserQuestion) has Open only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { READ_LINES, standIn } from './stand_in.mjs';

const T = 'app.$.tabstrip';
const AA = 'app.$.agentAsks.shadowRoot';

// A stand-in Claude Code, as the real one asks: the question in the terminal and the
// PermissionRequest hooks at the same time; the first answer counts, the hooks still running are
// dropped. Then PostToolUse (allowed) or Stop (denied), as Mission Control expects.
// The stand-in Claude Code (Node, through standIn: the same everywhere): asks five permission
// questions through the hooks Meridian set; each is answered by Meridian's hook or in the terminal
// (y / anything else), whichever comes first, as in Claude Code.
const FAKE_CLAUDE = `const fs = require('fs'), cp = require('child_process');
${READ_LINES}
const args = process.argv.slice(2);
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const cwd = process.cwd();
const ev = (event, f = {}) => JSON.stringify({ hook_event_name: event, session_id: 's1', cwd, ...f });
const hook = (event, f = {}) => {
  for (const entry of settings.hooks[event] || []) {
    for (const h of entry.hooks) cp.spawnSync(h.command, { shell: true, input: ev(event, f), encoding: 'utf8' });
  }
};
// JSON as the test reads it (Python's json.dumps: ", " and ": ").
const py = (v) => Array.isArray(v) ? '[' + v.map(py).join(', ') + ']'
  : v && typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + py(x)).join(', ') + '}'
  : JSON.stringify(v);
let current = null, done = false;
readLines((line) => {
  if (current) current('terminal', { behavior: line.trim() === 'y' ? 'allow' : 'deny' });
  else if (done) process.exit(0);
});
// A hook and whatever it started (the shell, Meridian's program): all of it.
const kill = (p) => {
  if (p.exitCode !== null) return;
  try {
    if (process.platform === 'win32') cp.spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-p.pid, 'SIGKILL');
  } catch {}
};
const permission = (tool, input, suggestions) => new Promise((resolve) => {
  hook('PreToolUse', { tool_name: tool, tool_input: input, tool_use_id: 'u-' + tool });
  const procs = [];
  current = (by, d) => {
    if (!current) return;
    current = null;
    for (const p of procs) kill(p);
    process.stdout.write('DECIDED ' + d.behavior + ' ' + by + ' ' + py(d.updatedPermissions || []) + '\\n');
    if (d.behavior === 'allow') hook('PostToolUse', { tool_name: tool, tool_input: input, tool_use_id: 'u-' + tool, tool_response: {} });
    else hook('Stop');
    resolve();
  };
  for (const entry of settings.hooks.PermissionRequest || []) {
    for (const h of entry.hooks) {
      const p = cp.spawn(h.command, { shell: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'ignore'] });
      let out = '';
      p.stdout.on('data', (c) => { out += c; });
      p.on('close', () => { try { const d = JSON.parse(out).hookSpecificOutput.decision; if (current) current('meridian', d); } catch {} });
      p.stdin.end(ev('PermissionRequest', { tool_name: tool, tool_input: input, permission_suggestions: suggestions }));
      procs.push(p);
    }
  }
  process.stdout.write('QUESTION ' + tool + '\\n');
});
(async () => {
  hook('SessionStart', { model: 'claude-opus-5-5', source: 'startup' });
  hook('UserPromptSubmit', { prompt: 'go' });
  await permission('Bash', { command: 'npm test' }, [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm test' }], behavior: 'allow', destination: 'localSettings' }]);
  hook('UserPromptSubmit', { prompt: 'go on' });
  await permission('Edit', { file_path: cwd + '/app.js' }, [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]);
  hook('UserPromptSubmit', { prompt: 'go on' });
  await permission('Bash', { command: 'rm -rf build' }, []);
  hook('UserPromptSubmit', { prompt: 'go on' });
  await permission('WebFetch', { url: 'https://example.com/' }, []);
  hook('UserPromptSubmit', { prompt: 'go on' });
  await permission('AskUserQuestion', { questions: [{ question: 'Which one?' }] }, []);
  done = true;
  process.stdout.write('ALL DONE\\n');
})();
`;

test('an agent’s permission question: a card over any space’s page; Allow, Always, Deny, the terminal first, Open', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-aa-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  let wb;
  const term = () => wb.eval(`S.terms.find((t) => t.kind === 'claude') ? (() => { const x = S.terms.find((t) => t.kind === 'claude').xterm.buffer.active; return [...Array(x.length).keys()].map((i) => x.getLine(i)?.translateToString(true)).join('\\n'); })() : ''`);
  const waitTerm = async (text, ms = 15000) => {
    const end = Date.now() + ms;
    for (;;) {
      const t = await term();
      // (Long lines wrap at the terminal's width.)
      if (t.replace(/\n/g, '').includes(text)) return t;
      if (Date.now() > end) throw new Error(`terminal never said ${text}:\n${t}`);
      await new Promise((r) => setTimeout(r, 150));
    }
  };
  const cards = `${AA}.querySelectorAll('.card')`;
  const card = (sel) => `${AA}.querySelector('.card ${sel}')`;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    const home = await b.eval(`${T}.state_.spaces[0]`);
    await b.eval(`${T}.runCommand(16, 0)`);
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    // Away in another space, on a page there.
    const { spaceId: away } = await b.eval(`${T}.handler_.createSpace('Elsewhere', '', '', '')`);
    await b.eval(`${T}.handler_.activateSpace(${JSON.stringify(away)})`);
    await b.waitFor(`${T}.state_.activeSpaceId === ${JSON.stringify(away)}`);
    await wb.eval(`launch('claude').then((t) => !!t)`);

    // 1. Run a command: Allow, from the other space.
    await b.waitFor(`${cards}.length === 1`, 15000);
    assert.match(await b.eval(`${card('.title')}.textContent`), /Claude Code/);
    assert.notEqual(home.name, 'Elsewhere');
    assert.match(await b.eval(`${card('.where')}.textContent`), new RegExp('^' + home.name + ' · meridian-aa-'));
    assert.equal(await b.eval(`${card('.what')}.textContent`), 'Run a command');
    assert.equal(await b.eval(`${card('.summary')}.textContent`), 'npm test');
    assert.equal(await b.eval(`${T}.state_.activeSpaceId`), away, 'nothing moved under the person');
    await waitTerm('QUESTION Bash');
    // MERIDIAN_SHOTS=<folder>: a picture for the changelog.
    if (process.env.MERIDIAN_SHOTS) {
            await new Promise((r) => setTimeout(r, 400));
      const { data } = await b.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'agent-ask.png'), Buffer.from(data, 'base64'));
    }
    // A click in the first moments can't approve it.
    await b.click(card('.allow'));
    assert.ok(await b.eval(`!!${card('.allow')}`), 'still waiting');
    await new Promise((r) => setTimeout(r, 700));
    await b.click(card('.allow'));
    await waitTerm('DECIDED allow meridian []');
    await b.waitFor(`![...${cards}].some((c) => c.textContent.includes('npm test'))`, 10000);

    // 2. Change a file: Always allow passes Claude Code's own suggestion back.
    await b.waitFor(`${cards}.length === 1 && ${card('.what')}.textContent === 'Change a file'`, 15000);
    // The card says what Always allow saves, before the click.
    assert.equal(await b.eval(`${card('.rules-list')}?.textContent`), 'Switch to permission mode acceptEdits (this session)');
    await new Promise((r) => setTimeout(r, 700));
    await b.click(card('.always'));
    await waitTerm('DECIDED allow meridian [{"destination": "session", "mode": "acceptEdits", "type": "setMode"}]');
    await b.waitFor(`![...${cards}].some((c) => c.textContent.includes('Change a file'))`, 10000);

    // 3. Deny.
    await b.waitFor(`${cards}.length === 1 && ${card('.summary')}.textContent === 'rm -rf build'`, 15000);
    assert.ok(!(await b.eval(`!!${card('.always')}`)), 'no suggestion, no Always allow');
    await b.click(card('.deny'));
    await waitTerm('DECIDED deny meridian');
    // The next question may already be here: this card is what has to go.
    await b.waitFor(`![...${cards}].some((c) => c.textContent.includes('rm -rf build'))`);

    // 4. Answered in the terminal first: the card goes away by itself.
    await b.waitFor(`${cards}.length === 1 && ${card('.what')}.textContent === 'Open a web page'`, 15000);
    await wb.eval(`(() => { window.workbench.ptyWrite(S.terms.find((t) => t.kind === 'claude').id, 'y\\r'); return true; })()`);
    await waitTerm('DECIDED allow terminal');
    await b.waitFor(`![...${cards}].some((c) => c.textContent.includes('Open a web page'))`, 10000);

    // 5. A question only the terminal can answer: Open only; Open goes there, in its space.
    await b.waitFor(`${cards}.length === 1 && ${card('.what')}.textContent === 'Has a question for you'`, 15000);
    assert.ok(!(await b.eval(`!!${card('.allow')}`)), 'no Allow for a question');
    await b.click(card('.open'));
    await b.waitFor(`${T}.state_.activeSpaceId === ${JSON.stringify(home.id)}`);
    await b.waitFor(`app.url_.startsWith('chrome://workbench')`);
    assert.equal(await wb.eval(`S.activeTerm?.kind`), 'claude');
    await wb.eval(`(() => { window.workbench.ptyWrite(S.activeTerm.id, 'y\\r'); return true; })()`);
    await waitTerm('ALL DONE');
    await b.waitFor(`${cards}.length === 0`, 10000);
  } finally {
    try { await wb?.eval(`(() => { const t = S.terms.find((t) => t.kind === 'claude'); if (t) window.workbench.ptyWrite(t.id, '\\r'); return true; })()`); } catch {}
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
