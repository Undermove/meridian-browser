// A stand-in Claude Code for the Workbench's chat tests (no AI anywhere): one session per run (Alpha,
// Beta, Gamma, Delta…), its hooks fired on lines typed into its terminal. Every line it gets is
// appended to input-<name>.log next to it.
//   edit <path>    a turn that changes <path> (project-relative) with the Edit tool, then ends
//   write <path>   the same with Write
//   answer <text>  a turn whose last answer is <text> (\n in it for new lines), then ends
//   subagents      a turn with two subagents, one done and one still working (the turn goes on)
//   findings       a review turn: its answer ends with a findings block (see REVIEW_ANSWER)
//   anything else  a turn that ends with "OK"
import { READ_LINES } from './stand_in.mjs';

export const REVIEW_ANSWER = [
  'I read the whole diff.',
  '',
  '```json',
  JSON.stringify({ findings: [
    { file: 'src/b.js', line: 2, severity: 'bug', text: 'b() returns a string where callers expect a number.' },
    { file: '', line: 0, severity: 'note', text: 'Tests cover the new branch. Nothing else found.' },
  ] }),
  '```',
].join('\n');

export const FAKE_CLAUDE = `const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execSync } = require('child_process');
${READ_LINES}
const args = process.argv;
// \`claude --version\` and \`claude -p\` (Meridian's one-shot answers): the latter answers a CLAUDE.md
// check with a fixed verdict, anything else with "OK".
if (args.includes('--version')) { process.stdout.write('2.1.99 (Claude Code)\\n'); process.exit(0); }
if (args.includes('-p')) {
  let input = '';
  process.stdin.on('data', (d) => { input += d; });
  process.stdin.on('end', () => {
    fs.appendFileSync(path.join(__dirname, 'print.log'), input.slice(0, 2000) + '\\n---\\n');
    const text = input.includes('<CLAUDE.md>') ? JSON.stringify({ restated_percent: 40, examples: ['This is a Node.js project.'], summary: 'Much of it describes the stack.' }) : 'OK';
    const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
    out({ type: 'system', subtype: 'init', session_id: 'p1' });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
    out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: 'p1' });
    process.exit(0);
  });
  return;
}
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const cwd = process.cwd();
const here = __dirname;
const counter = path.join(here, 'count');
const n = fs.existsSync(counter) ? parseInt(fs.readFileSync(counter, 'utf8'), 10) : 0;
fs.writeFileSync(counter, String(n + 1));
const name = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'][n % 6];
const sid = crypto.randomUUID();
const transcript = path.join(here, sid + '.jsonl');
const env = { ...process.env, HOME: path.join(here, 'home') };
delete env.CLAUDE_CONFIG_DIR;
const say = (s) => process.stdout.write(s + '\\n');
function hook(event, fields = {}) {
  for (const entry of (settings.hooks || {})[event] || []) {
    for (const h of entry.hooks) {
      const data = JSON.stringify({ hook_event_name: event, session_id: sid, cwd, transcript_path: transcript, ...fields });
      try { execSync(h.command, { input: data, stdio: ['pipe', 'inherit', 'inherit'], env }); } catch {}
    }
  }
}
function status() {
  const st = { session_id: sid, session_name: name, transcript_path: transcript,
    model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, workspace: { project_dir: cwd, current_dir: cwd },
    context_window: { context_window_size: 200000, used_percentage: 12, current_usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 28000, output_tokens: 1 } } };
  try { execSync(settings.statusLine.command, { input: JSON.stringify(st), stdio: 'pipe', env }); } catch {}
}
function answer(text) {
  fs.appendFileSync(transcript, JSON.stringify({ type: 'user', message: { role: 'user', content: 'x' } }) + '\\n');
  fs.appendFileSync(transcript, JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } }) + '\\n');
}
const REVIEW = ${JSON.stringify(REVIEW_ANSWER)};
hook('SessionStart', { model: 'claude-opus-5-5', source: 'startup' });
status();
say('READY ' + name);
readLines((line) => {
  const cmd = line.replace(/\\x1b\\[20[01]~/g, '').trim();
  fs.appendFileSync(path.join(here, 'input-' + name + '.log'), cmd + '\\n');
  if (!cmd) return;
  hook('UserPromptSubmit', { prompt: cmd });
  if (cmd === 'subagents') {
    // Two subagents: "Read the docs" finishes, "Fix the parser" is still at it (the turn goes on).
    hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'g1', tool_input: { description: 'Read the docs', subagent_type: 'Explore', prompt: 'x' } });
    hook('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' });
    hook('PreToolUse', { tool_name: 'Read', tool_use_id: 'r1', agent_id: 'a1', tool_input: { file_path: path.join(cwd, 'README.md') } });
    hook('PostToolUse', { tool_name: 'Read', tool_use_id: 'r1', agent_id: 'a1', tool_input: {} });
    hook('SubagentStop', { agent_id: 'a1' });
    hook('PostToolUse', { tool_name: 'Agent', tool_use_id: 'g1', tool_input: {} });
    hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'g2', tool_input: { description: 'Fix the parser', subagent_type: 'general-purpose', prompt: 'x' } });
    hook('SubagentStart', { agent_id: 'a2', agent_type: 'general-purpose' });
    hook('PreToolUse', { tool_name: 'Read', tool_use_id: 'r2', agent_id: 'a2', tool_input: { file_path: path.join(cwd, 'src', 'parse.js') } });
    say('SUBAGENTS');
    return;
  }
  const m = /^(edit|write) (.+)$/.exec(cmd);
  if (m) {
    const tool = m[1] === 'edit' ? 'Edit' : 'Write';
    const f = { file_path: path.join(cwd, m[2]) };
    hook('PreToolUse', { tool_name: tool, tool_use_id: 'e' + Date.now(), tool_input: f });
    fs.mkdirSync(path.dirname(f.file_path), { recursive: true });
    fs.appendFileSync(f.file_path, 'changed by ' + name + '\\n');
    hook('PostToolUse', { tool_name: tool, tool_use_id: 'e' + Date.now(), tool_input: f });
    answer('Changed ' + m[2] + '.');
  } else if (cmd.startsWith('answer ')) {
    answer(cmd.slice(7).replace(/\\\\n/g, '\\n'));
  } else if (/review|findings/i.test(cmd)) {
    answer(REVIEW);
  } else {
    answer('OK');
  }
  hook('Stop');
  status();
  say('OK ' + cmd.slice(0, 60));
});
`;
