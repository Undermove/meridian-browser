// Studio through any agent (src/renderer/dev/studio-agents.js, the adapters in studio-transcript.js):
// who a task starts with, Studio's rules in a first message, what an agent's screen says, and each
// agent's own record read into the same chat. Records shaped like the agents' own (chromium's
// workbench/test_data/agent_sessions); no agent runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../src/renderer/dev/studio-agents.js');
const ST = require('../../src/renderer/dev/studio-transcript.js');
const W = require('../../src/renderer/dev/studio-words.js');

const j = (o) => JSON.stringify(o);
const chat = (m) => m.turns.map((t) => ({ prompt: t.prompt, items: t.items.map((i) => (i.type === 'text' ? `T:${i.text}` : `S:${i.steps.map((s) => `${s.tool}/${s.state}`).join(',')}`)) }));

test('who a new task starts with: the one picked last, else Claude Code, else whatever there is', () => {
  const only = A.available({ opencode: { installed: true }, claude: { installed: false } }, {});
  assert.deepEqual(only.map((a) => a.id), ['opencode']);
  assert.equal(A.pick(only, ''), 'opencode', 'only OpenCode: OpenCode');
  const many = A.available({ codex: { installed: true }, claude: { installed: true }, opencode: { installed: true } }, { claude: true, codex: false });
  assert.deepEqual(many.map((a) => a.id), ['claude', 'codex', 'opencode'], 'in the Workbench order, Claude Code first');
  assert.equal(A.pick(many, ''), 'claude');
  assert.equal(A.pick(many, 'opencode'), 'opencode', 'the one picked last');
  assert.equal(A.pick(many, 'codex'), 'claude', 'not one that is signed out');
  assert.equal(A.pick(many, 'gemini'), 'claude', 'not one that is gone');
  assert.equal(A.pick([], ''), '');
  assert.equal(A.isAgent('opencode'), true);
  assert.equal(A.isAgent('shell'), false);
  assert.equal(A.isAgent('sandbox-claude'), false);
});

test('Studio\'s rules ride in front of a first message and never show in the chat', () => {
  const sent = A.withIntro('Keep the originals.\nAsk before anything leaves the computer.', 'Сделай кнопку светлее');
  assert.match(sent, /^<meridian-studio>\nKeep the originals\./);
  assert.match(sent, /\n\nСделай кнопку светлее$/);
  assert.equal(A.withIntro('', 'hi'), 'hi');
  assert.equal(ST.promptText({ content: sent }), 'Сделай кнопку светлее');
  // In a record: the person's words only.
  const m = ST.newModel();
  ST.feed(m, j({ id: 'g1', timestamp: '2026-12-01T10:00:00Z', type: 'user', content: [{ text: sent }] }) + '\n', { format: 'gemini' });
  assert.equal(m.turns[0].prompt, 'Сделай кнопку светлее');
});

test('an agent\'s screen: busy, the folder question and its answer, the answer of one without a record', () => {
  assert.equal(A.busy('codex', '• Working (12s • esc to interrupt)'), true);
  assert.equal(A.busy('gemini', '⠏ Thinking… (esc to cancel, 3s)'), true);
  assert.equal(A.busy('cursor', 'Generating… ctrl+c to stop'), true);
  assert.equal(A.busy('codex', '› Ask Codex to do anything'), false);
  for (const q of ['Do you trust the files in this folder?', 'Do you trust the contents of this directory?', 'Do you trust this folder?', 'Trust this repository?', '   Yes, I trust this repository', 'Workspace Trust Required']) assert.equal(A.trustAsked(q), true, q);
  assert.equal(A.trustAsked('Ready'), false);
  assert.equal(A.trustFocus('❯ 1. Yes, I trust this folder'), 'yes');
  // (Claude Code 2.1.358, in a git repository: no numbers, «No» first.)
  assert.equal(A.trustFocus(' ❯ No, exit'), 'no');
  assert.equal(A.trustFocus(' ❯ Yes, I trust this repository'), 'yes');
  assert.equal(A.trustFocus('› 1. Yes, allow Codex to work in this folder without asking for approval'), 'yes');
  assert.equal(A.trustFocus('● 1. Trust folder (shop)'), 'yes');
  assert.equal(A.trustFocus('▶ [a] Trust this workspace'), 'yes');
  assert.equal(A.trustFocus('❯ 2. No, exit'), 'no');
  assert.equal(A.trustFocus('● 3. Don\'t trust (esc)'), 'no');
  const screen = ['╭──────────╮', '│ > Сделай кнопку светлее │', '╰──────────╯', '', '  Готово: кнопка стала светлее.', '  Файл: index.html', '', '│ →  │', ' ctrl+c to stop · / for commands'].join('\n');
  assert.equal(A.screenAnswer(screen, 'Сделай кнопку светлее'), 'Готово: кнопка стала светлее.\nФайл: index.html');
  assert.equal(A.screenAnswer('', 'x'), '');
});

test('Studio\'s words name the task\'s agent; the switcher\'s own words stay as written', () => {
  const T = W.T.ru;
  const oc = A.words(T, 'opencode');
  assert.equal(oc.claude, 'OpenCode');
  assert.match(oc.cc.answerFirst, /OpenCode/);
  assert.equal(oc.who.note, T.who.note, 'not renamed');
  assert.equal(A.words(T, 'claude'), T, 'Claude Code: as they are');
  assert.equal(A.words(T, 'opencode'), oc, 'kept');
  assert.equal(A.words(T, 'codex').claude, 'Codex');
});

test('Codex\'s rollout: the person\'s messages (not its environment), commands, patches, the plan, the model', () => {
  const m = ST.newModel();
  const at = '2026-12-01T10:00:00.000Z';
  const ri = (ordinal, payload) => j({ timestamp: at, ordinal, type: 'response_item', payload });
  const text = [
    j({ timestamp: at, ordinal: 0, type: 'session_meta', payload: { id: 'c-1', cwd: '/Users/d/Studio/Кнопка', cli_version: '0.163.0' } }),
    j({ timestamp: at, ordinal: 1, type: 'turn_context', payload: { model: 'gpt-5.5-codex', cwd: '/Users/d/Studio/Кнопка' } }),
    ri(2, { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>/Users/d/Studio</cwd>\n</environment_context>' }] }),
    ri(3, { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Сделай кнопку светлее' }] }),
    ri(4, { type: 'function_call', name: 'update_plan', arguments: j({ plan: [{ step: 'Найти кнопку', status: 'completed' }, { step: 'Поменять цвет', status: 'in_progress' }] }), call_id: 'p1' }),
    ri(5, { type: 'function_call_output', call_id: 'p1', output: 'Plan updated' }),
    ri(6, { type: 'function_call', name: 'exec_command', arguments: j({ cmd: 'grep -rn button index.html' }), call_id: 'c1' }),
    ri(7, { type: 'function_call_output', call_id: 'c1', output: 'Process exited with code 0\nOutput:\n12: <button>' }),
    ri(8, { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: index.html\n@@\n-a\n+b\n*** End Patch', call_id: 'e1' }),
    ri(9, { type: 'custom_tool_call_output', call_id: 'e1', output: 'Success. Updated the following files:\nM index.html' }),
    ri(10, { type: 'function_call', name: 'exec_command', arguments: j({ cmd: 'false' }), call_id: 'c2' }),
    ri(11, { type: 'function_call_output', call_id: 'c2', output: 'Process exited with code 1' }),
    ri(12, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Готово: кнопка светлее.' }] }),
  ].join('\n') + '\n';
  assert.equal(ST.feed(m, text, { root: '/Users/d/Studio', format: 'codex' }), true);
  assert.deepEqual(chat(m), [{ prompt: 'Сделай кнопку светлее', items: ['S:TodoWrite/ok,Bash/ok,Edit/ok,Bash/error', 'T:Готово: кнопка светлее.'] }]);
  assert.equal(m.llm, 'gpt-5.5-codex');
  assert.equal(m.sessionId, 'c-1');
  assert.deepEqual(ST.planProgress(m.plan), { index: 2, total: 2, now: 'Поменять цвет', done: 1 });
  const f = m.files.get('Кнопка/index.html');
  assert.ok(f, 'the patched file, by its place in the folder');
  assert.equal(f.abs, '/Users/d/Studio/Кнопка/index.html');
  // Read again (a chunk that overlaps): nothing twice.
  assert.equal(ST.feed(m, text, { root: '/Users/d/Studio', format: 'codex' }), false);
  assert.equal(m.turns.length, 1);
});

test('Gemini\'s session: a message written again as its tools finish, a rewind takes turns back', () => {
  const m = ST.newModel();
  const lines = [
    { sessionId: 's', startTime: '2026-12-01T10:00:00Z', kind: 'main' },
    { id: 'g1', timestamp: '2026-12-01T10:00:00Z', type: 'user', content: [{ text: 'Add dark mode' }] },
    { id: 'g2', timestamp: '2026-12-01T10:00:02Z', type: 'gemini', content: '', model: 'gemini-2.5-pro', toolCalls: [{ id: 't1', name: 'write_file', args: { file_path: '/w/theme.css', content: 'x' }, status: 'scheduled' }] },
  ];
  ST.feed(m, lines.map(j).join('\n') + '\n', { root: '/w', format: 'gemini' });
  assert.deepEqual(chat(m), [{ prompt: 'Add dark mode', items: ['S:Write/running'] }]);
  const more = [
    { id: 'g2', timestamp: '2026-12-01T10:00:02Z', type: 'gemini', content: '', model: 'gemini-2.5-pro', toolCalls: [{ id: 't1', name: 'write_file', args: { file_path: '/w/theme.css' }, status: 'success', result: [{ functionResponse: { response: { output: 'ok' } } }] }] },
    { id: 'g3', timestamp: '2026-12-01T10:00:04Z', type: 'gemini', content: 'Done.', model: 'gemini-2.5-pro' },
    { id: 'g4', timestamp: '2026-12-01T10:00:10Z', type: 'user', content: [{ text: 'No, undo that' }] },
    { $rewindTo: 'g4' },
    { id: 'g5', timestamp: '2026-12-01T10:00:20Z', type: 'user', content: [{ text: 'Use CSS variables' }] },
  ];
  ST.feed(m, more.map(j).join('\n') + '\n', { root: '/w', format: 'gemini' });
  assert.deepEqual(chat(m), [{ prompt: 'Add dark mode', items: ['S:Write/ok', 'T:Done.'] }, { prompt: 'Use CSS variables', items: [] }]);
  assert.equal(m.files.get('theme.css')?.created, true);
  assert.equal(m.llm, 'gemini-2.5-pro');
});

test('Qwen Code, Copilot and OpenCode read into the same chat', () => {
  const q = ST.newModel();
  ST.feed(q, [
    { uuid: 'q1', timestamp: '2026-12-01T10:00:00Z', type: 'user', cwd: '/w', message: { role: 'user', parts: [{ text: 'Why is the build slow?' }] } },
    { uuid: 'q2', timestamp: '2026-12-01T10:00:01Z', type: 'assistant', model: 'qwen3-coder-plus', message: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'run_shell_command', args: { command: 'npm run build' } } }] } },
    { uuid: 'q3', timestamp: '2026-12-01T10:00:02Z', type: 'tool_result', message: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'run_shell_command', response: { output: 'built' } } }] }, toolCallResult: { callId: 'c1', status: 'success' } },
    { uuid: 'q4', timestamp: '2026-12-01T10:00:03Z', type: 'assistant', model: 'qwen3-coder-plus', message: { role: 'model', parts: [{ text: 'Webpack runs twice.' }] } },
  ].map(j).join('\n') + '\n', { format: 'qwen' });
  assert.deepEqual(chat(q), [{ prompt: 'Why is the build slow?', items: ['S:Bash/ok', 'T:Webpack runs twice.'] }]);

  const c = ST.newModel();
  ST.feed(c, [
    { type: 'session.start', id: 'e1', timestamp: '2026-12-01T10:00:00Z', data: { selectedModel: 'gpt-5.5', context: { cwd: '/w' } } },
    { type: 'user.message', id: 'e2', timestamp: '2026-12-01T10:00:01Z', data: { content: 'Rename the loader' } },
    { type: 'tool.execution_start', id: 'e3', timestamp: '2026-12-01T10:00:02Z', data: { toolCallId: 'k1', toolName: 'edit', arguments: { path: '/w/src/config.ts' } } },
    { type: 'tool.execution_complete', id: 'e4', timestamp: '2026-12-01T10:00:03Z', data: { toolCallId: 'k1', success: true, result: { content: 'ok' } } },
    { type: 'assistant.message', id: 'e5', timestamp: '2026-12-01T10:00:04Z', data: { content: 'Renamed.' } },
  ].map(j).join('\n') + '\n', { root: '/w', format: 'copilot' });
  assert.deepEqual(chat(c), [{ prompt: 'Rename the loader', items: ['S:Edit/ok', 'T:Renamed.'] }]);
  assert.ok(c.files.get('src/config.ts'));
  assert.equal(c.llm, 'gpt-5.5');

  // OpenCode (studio_core.cc ReadOpenCodeTranscript): its parts in order; its MCP tools are
  // Meridian's, and the step that opened a site gives the place beside Studio.
  const o = ST.newModel();
  ST.feed(o, [
    { id: 'p1', role: 'user', model: '', at: 1795600000000, part: { type: 'text', text: '"Открой сайт"\n' } },
    { id: 'p2', role: 'assistant', model: 'anthropic/claude-sonnet-4-5', at: 1795600000100, part: { type: 'tool', callID: 'x1', tool: 'meridian_open_tab', state: { status: 'completed', input: { url: 'https://example.org/' }, output: 'ok' } } },
    { id: 'p3', role: 'assistant', model: 'anthropic/claude-sonnet-4-5', at: 1795600000200, part: { type: 'tool', callID: 'x2', tool: 'write', state: { status: 'running', input: { filePath: '/w/notes.md' } } } },
    { id: 'p4', role: 'assistant', model: 'anthropic/claude-sonnet-4-5', at: 1795600000300, part: { type: 'text', text: 'Открыл.', synthetic: false } },
    { id: 'p5', role: 'user', model: '', at: 1795600000400, part: { type: 'text', text: 'context', synthetic: true } },
  ].map(j).join('\n') + '\n', { root: '/w', format: 'opencode' });
  assert.deepEqual(chat(o), [{ prompt: 'Открой сайт', items: ['S:mcp__meridian__open_tab/ok,Write/running', 'T:Открыл.'] }]);
  assert.deepEqual(ST.sitesOf(o), ['https://example.org/']);
  assert.equal(o.llm, 'anthropic/claude-sonnet-4-5');
  // A record Studio has no reader for: nothing, never Claude's reading of it.
  assert.equal(ST.feed(ST.newModel(), j({ type: 'user', message: { content: 'x' } }) + '\n', { format: 'unknown' }), false);
  assert.deepEqual(ST.FORMATS, ['claude', 'codex', 'gemini', 'qwen', 'copilot', 'opencode']);
});

// What each agent changed in a file, for the panel's diff: every one says it in words of its own.
test('the lines an agent changed are read from its own record', () => {
  const edits = (format, lines, root = '/w') => {
    const m = ST.newModel();
    ST.feed(m, lines.map(j).join('\n') + '\n', { root, format });
    return m.turns.flatMap((t) => t.items).flatMap((x) => (x.type === 'steps' ? x.steps : [])).map((s) => ({ tool: s.tool, file: s.file?.rel, state: s.state, input: s.input }));
  };
  const at = '2026-12-01T10:00:00Z';
  const patch = '*** Begin Patch\n*** Update File: a.js\n@@ function x\n keep\n-old 1\n+new 1\n keep\n+added\n*** Add File: b.js\n+one\n+two\n*** Delete File: c.js\n*** End Patch';
  for (const call of [
    { type: 'custom_tool_call', call_id: 'c1', name: 'apply_patch', input: patch },
    { type: 'function_call', call_id: 'c1', name: 'exec_command', arguments: JSON.stringify({ cmd: `apply_patch <<'EOF'\n${patch}\nEOF` }) },
  ]) {
    const codex = edits('codex', [
      { timestamp: at, ordinal: 0, type: 'session_meta', payload: { id: 's', cwd: '/w' } },
      { timestamp: at, ordinal: 1, type: 'response_item', payload: call },
      { timestamp: at, ordinal: 2, type: 'response_item', payload: { type: `${call.type}_output`, call_id: 'c1', output: 'Success' } },
    ]);
    assert.deepEqual(codex.map((s) => [s.tool, s.file, s.state]), [['Edit', 'a.js', 'ok'], ['Write', 'b.js', 'ok'], ['Edit', 'c.js', 'ok']], 'a step for each file, all done');
    assert.deepEqual(codex[0].input.edits, [{ old_string: 'old 1', new_string: 'new 1' }, { old_string: '', new_string: 'added' }]);
    assert.equal(codex[1].input.content, 'one\ntwo');
  }
  const gemini = edits('gemini', [{ id: 'g', timestamp: at, type: 'gemini', content: '', toolCalls: [
    { id: 't1', name: 'replace', args: { file_path: '/w/a.js', old_string: 'x', new_string: 'y' }, status: 'success', result: [] },
    { id: 't2', name: 'write_file', args: { file_path: '/w/n.js', content: 'hi' }, status: 'success', result: [] }] }]);
  assert.deepEqual(gemini.map((s) => s.input), [{ file_path: '/w/a.js', old_string: 'x', new_string: 'y' }, { file_path: '/w/n.js', content: 'hi' }]);
  const qwen = edits('qwen', [{ uuid: 'q', timestamp: at, cwd: '/w', type: 'assistant', message: { parts: [{ functionCall: { id: 'f', name: 'edit', args: { file_path: '/w/a.js', old_string: 'x', new_string: 'y' } } }] } }]);
  assert.equal(qwen[0].input.new_string, 'y');
  const copilot = edits('copilot', [
    { id: 'e0', timestamp: at, type: 'session.start', data: { context: { cwd: '/w' } } },
    { id: 'e1', timestamp: at, type: 'tool.execution_start', data: { toolCallId: 'k1', toolName: 'edit', arguments: { path: '/w/a.js', old_str: 'x', new_str: 'y' } } },
    { id: 'e2', timestamp: at, type: 'tool.execution_start', data: { toolCallId: 'k2', toolName: 'create', arguments: { path: '/w/n.js', file_text: 'hi' } } }]);
  assert.deepEqual(copilot.map((s) => [s.tool, s.input.new_string ?? s.input.content]), [['Edit', 'y'], ['Write', 'hi']]);
  const opencode = edits('opencode', [{ id: 'o', role: 'assistant', at: Date.parse(at), part: { type: 'tool', callID: 'z', tool: 'edit', state: { status: 'completed', input: { filePath: '/w/a.js', oldString: 'x', newString: 'y' }, output: '' } } }]);
  assert.deepEqual(opencode[0].input, { file_path: '/w/a.js', old_string: 'x', new_string: 'y' });
});

test('a plan Codex proposes is a document, not tags in the chat; the next message answers it', () => {
  const said = (n, role, text) => JSON.stringify({ timestamp: `2026-12-30T10:00:0${n}.000Z`, ordinal: n, type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } }) + '\n';
  const m = ST.newModel();
  ST.feed(m, said(1, 'user', 'Plan a cart') + said(2, 'assistant', 'I looked around.\n\n<proposed_plan>\n# Cart\n\n- Add a total\n</proposed_plan>\n'), { root: '/p', format: 'codex' });
  assert.equal(m.planDoc.text, '# Cart\n\n- Add a total');
  assert.equal(m.planDoc.state, 'asked');
  assert.equal(m.planDoc.onScreen, true);
  assert.deepEqual(m.turns[0].items.map((i) => i.text || i.steps.map((s) => `${s.tool} ${s.state}`).join()), ['I looked around.', 'ExitPlanMode ok']);
  ST.feed(m, said(3, 'user', 'Implement the plan.'), { root: '/p', format: 'codex' });
  assert.equal(m.planDoc.state, 'ok');
  ST.feed(m, said(4, 'assistant', '<proposed_plan>\nTwo\n</proposed_plan>') + said(5, 'user', 'Make it shorter'), { root: '/p', format: 'codex' });
  assert.equal(m.planDoc.state, 'notes');
  // Tags in the middle of a sentence are only words.
  ST.feed(m, said(6, 'assistant', 'It writes <proposed_plan> there.'), { root: '/p', format: 'codex' });
  assert.equal(m.planDoc.text, 'Two');
});
