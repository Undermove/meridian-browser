// What a command printed and why a step failed (src/renderer/dev/studio-output.js), read from every
// agent's own record that has it (studio-transcript.js). Made-up records; no agent runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const O = require('../../src/renderer/dev/studio-output.js');
const T = require('../../src/renderer/dev/studio-transcript.js');

const j = (o) => JSON.stringify(o);
const steps = (m) => m.turns.flatMap((t) => t.items).flatMap((i) => i.steps || []);
const read = (lines, format) => { const m = T.newModel(); T.feed(m, lines.map(j).join('\n'), { root: '/w', format }); return m; };
const claude = (content, { error = false, result, name = 'Bash' } = {}) => steps(read([
  { type: 'assistant', uuid: 'a', timestamp: '2026-12-29T10:00:00Z', message: { content: [{ type: 'tool_use', id: 't', name, input: { command: 'npm test' } }] } },
  { type: 'user', uuid: 'b', timestamp: '2026-12-29T10:00:03Z', toolUseResult: result, message: { content: [{ type: 'tool_result', tool_use_id: 't', content, is_error: error }] } },
]))[0];

test('Claude Code: what was printed, the exit code, a stop, the background, out of time', () => {
  assert.deepEqual(claude('ok\n', { result: { stdout: 'ok\n', stderr: 'careful\n' } }).out, { text: 'ok\n\ncareful', cut: false });
  const bad = claude('Exit code 1\n> build\nsrc/a.js: SyntaxError: Unexpected token', { error: true, result: 'Error: Exit code 1\n…' });
  assert.equal(bad.state, 'error'); assert.equal(bad.out.code, 1);
  assert.equal(O.errorLine(bad.out), 'src/a.js: SyntaxError: Unexpected token');
  // A command that ran wasn't refused, whatever it said; one the person said no to was.
  assert.equal(claude('Exit code 126\nsh: ./x: Permission denied', { error: true }).state, 'error');
  const no = claude("The user doesn't want to proceed with this tool use.", { error: true });
  assert.equal(no.state, 'denied'); assert.equal(no.out, undefined);
  assert.equal(claude('', { result: { stdout: '', stderr: '', backgroundTaskId: 'b1' } }).out.background, true);
  assert.equal(claude('', { result: { stdout: '', stderr: '', timedOutAfterMs: 120000 } }).out.timedOut, 120);
  assert.equal(claude('[Tool call interrupted by user]', { error: true }).out.stopped, true);
  assert.equal(claude('(Bash completed with no output)').out.text, '');
  // The preview the model got of a long one, without its wrapping.
  assert.equal(claude('<persisted-output>\nOutput too large (90KB). Full output saved to: /x\n\nPreview (first 2KB):\none\ntwo\n</persisted-output>').out.text, 'one\ntwo');
});

test('other tools: nothing when they worked, the reason when they failed', () => {
  assert.equal(claude('file text', { name: 'Read' }).out, undefined);
  assert.equal(O.errorLine(claude('<tool_use_error>File does not exist.</tool_use_error>', { name: 'Read', error: true }).out), 'File does not exist.');
});

test('plain text: no colours, no hidden characters, a progress bar as it ended', () => {
  assert.equal(O.plain('\x1b[31mred\x1b[0m \x1b]0;title\x07x\x1b]8;;https://a\x1b\\link\x1b]8;;\x1b\\'), 'red xlink');
  assert.equal(O.plain('10%\r50%\r100%\ndone\r\n'), '100%\ndone\n');
  assert.equal(O.plain('a\x00b\x08c\u202egnp\u200b\td'), 'abcgnp\td');
});

test('only the end is kept, and only so much of a chat', () => {
  const long = Array.from({ length: 5000 }, (_, i) => `line ${i}`).join('\n');
  const { out } = claude(long);
  assert.ok(out.text.length <= O.KEEP && out.text.endsWith('line 4999') && /^line \d+\n/.test(out.text) && out.cut);
  const huge = claude(`${'z'.repeat(2e6)}\nlast`).out; assert.deepEqual([huge.cut, huge.text], [true, 'last']);
  assert.ok(claude('x'.repeat(100000)).out.text.length <= O.KEEP);
  const m = {}, all = Array.from({ length: O.ALL / O.KEEP + 10 }, () => ({}));
  for (const s of all) O.keep(m, s, O.outputOf('Bash', 'y'.repeat(O.KEEP), false));
  assert.ok(m.outBytes <= O.ALL); assert.equal(all[0].out.gone, true); assert.equal(all[0].out.text, ''); assert.equal(all.at(-1).out.text.length, O.KEEP);
  // An earlier page in front of it counts too, and goes first.
  const older = {}, first = {}; O.keep(older, first, O.outputOf('Bash', 'old', false));
  O.join(m, older);
  assert.ok(m.outBytes <= O.ALL); assert.equal(m.outs.includes(first.out), false);
});

test('the other agents: their own headers off, the code read', () => {
  const ri = (payload) => ({ timestamp: '2026-12-29T10:00:00Z', type: 'response_item', payload });
  const codex = (output) => steps(read([ri({ type: 'function_call', name: 'exec_command', call_id: 'c', arguments: j({ cmd: 'make' }) }), ri({ type: 'function_call_output', call_id: 'c', output })], 'codex'))[0];
  const a = codex('Chunk ID: 1f\nWall time: 0.5 seconds\nProcess exited with code 2\nOriginal token count: 4\nOutput:\nmake: *** No rule');
  assert.deepEqual([a.state, a.out.code, a.out.text], ['error', 2, 'make: *** No rule']);
  const b = codex([{ type: 'input_text', text: 'Script completed\nWall time 1.2 seconds\nOutput:\n' }, { type: 'input_text', text: 'fine' }]);
  assert.deepEqual([b.state, b.out.text], ['ok', 'fine']);
  const c = codex('{"output":"boom\\n","metadata":{"exit_code":3,"duration_seconds":0.1}}');
  assert.deepEqual([c.state, c.out.code, c.out.text], ['error', 3, 'boom']);

  const shell = 'Command: npm test\nDirectory: (root)\nOutput: 3 passed\nError: (none)\nExit Code: 0\nSignal: (none)';
  const gemini = steps(read([{ id: 'g', type: 'gemini', timestamp: 'x', content: '', toolCalls: [{ id: 't', name: 'run_shell_command', args: { command: 'npm test' }, status: 'success', result: [{ functionResponse: { response: { output: shell } } }] }] }], 'gemini'))[0];
  assert.deepEqual([gemini.out.code, gemini.out.text], [0, '3 passed']);
  const qwen = steps(read([
    { uuid: '1', type: 'assistant', message: { parts: [{ functionCall: { id: 'c', name: 'run_shell_command', args: { command: 'ls' } } }] } },
    { uuid: '2', type: 'tool_result', message: { parts: [{ functionResponse: { id: 'c', response: { output: 'a.js\nb.js' } } }] }, toolCallResult: { status: 'success' } }], 'qwen'))[0];
  assert.equal(qwen.out.text, 'a.js\nb.js');
  const copilot = steps(read([
    { id: '1', type: 'tool.execution_start', data: { toolCallId: 'k', toolName: 'bash', arguments: { command: 'ls' } } },
    { id: '2', type: 'tool.execution_complete', data: { toolCallId: 'k', success: false, result: { content: 'nope\n<exited with exit code 1>' } } }], 'copilot'))[0];
  assert.deepEqual([copilot.state, copilot.out.code, copilot.out.text], ['error', 1, 'nope']);
  const open = steps(read([{ id: 'p', role: 'assistant', at: 1, part: { type: 'tool', callID: 'x', tool: 'bash', state: { status: 'completed', input: { command: 'ls' }, output: 'a.js' } } }], 'opencode'))[0];
  assert.equal(open.out.text, 'a.js');
});

test('drawn: folded, only what went wrong; open, the last 12 lines, everything escaped', () => {
  const ctx = vm.createContext({ ST: { lang: 'en' }, icon: () => '', esc: (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`) });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/studio-output.js'), 'utf8'), ctx);
  const html = (s, open) => { ctx.s = s; return vm.runInContext(`stOutputHtml(s, s.state, ${open}, (n) => n + ' s')`, ctx); };
  const ok = claude(Array.from({ length: 20 }, (_, i) => `<b>${i}</b>`).join('\n'));
  assert.equal(html(ok, false), '');
  const open = html(ok, true);
  assert.ok(!open.includes('<b>') && open.includes('&#60;b&#62;19') && !open.includes('&#62;7&#60;') && open.includes('Show 8 more lines') && open.includes('3 s'));
  ctx.ST.wholeOut = new Set(['t']);
  assert.ok(html(ok, true).includes('&#62;0&#60;'));
  const bad = claude('Exit code 1\nError: <img src=x onerror=alert(1)>', { error: true });
  assert.match(html(bad, false), /^<div class="st-step-why">Error: &#60;img/);
  assert.match(html(bad, true), /Exit code 1/);
  assert.match(html(claude(''), true), /The command printed nothing/);
  for (const lang of ['ru', 'ko']) { ctx.ST.lang = lang; ctx.ST.wholeOut = null; assert.doesNotMatch(html(ok, true), /Show|undefined/); }
});
