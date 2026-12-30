// The helpers of a chat: how each one goes, by its step and its own record; its work read from the record.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEV = path.join(__dirname, '../../src/renderer/dev');
const StudioTranscript = require(path.join(DEV, 'studio-transcript.js'));
function page(host = {}) {
  const c = vm.createContext({
    ST: { lang: 'en', current: 't1' }, STP: { tab: '' }, STW: () => ({ live: { starting: 'Starting' } }), wb: host, StudioTranscript,
    setTimeout: () => 0, clearTimeout() {}, console, JSON, drawn: 0,
    esc: (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]),
    icon: (n) => `[${n}]`, stStatus: () => 'work', stNowText: (turn) => `now ${turn.items.length}`, stpw: () => ({ dur: (s) => `${s}s` }), stText: (x) => x, stStepHtml: (s) => `(${s.tool})`,
  });
  vm.runInContext('function stRender() { drawn++; }', c);
  vm.runInContext(fs.readFileSync(path.join(DEV, 'studio-helpers.js'), 'utf8'), c);
  return c;
}
const MIN = 60000, now = 100 * MIN;
const call = (id, f = {}) => ({ type: 'step', id, tool: 'Agent', state: 'running', at: now - 10 * MIN, input: { description: `Look ${id}`, prompt: 'Find it', ...f.input }, ...f, ...(f.input ? { input: { description: `Look ${id}`, prompt: 'Find it', ...f.input } } : {}) });
const line = (type, content, more = {}) => `${JSON.stringify({ type, isSidechain: true, uuid: Math.random().toString(36), timestamp: new Date(now).toISOString(), message: { role: type, content, ...more } })}\n`;
const RECORD = line('user', 'Find it') + line('assistant', [{ type: 'tool_use', id: 'g', name: 'Grep', input: { pattern: 'x' } }]);
const modelOf = (text) => { const m = StudioTranscript.newModel(); StudioTranscript.feed(m, text, { side: true }); return m; };

test('a helper’s record is read only when asked for as one', () => {
  const m = StudioTranscript.newModel();
  assert.equal(StudioTranscript.feed(m, RECORD), false);
  assert.equal(m.turns.length, 0);
  assert.equal(modelOf(RECORD).turns[0].items[0].steps[0].tool, 'Grep');
});

test('how a helper goes: by its step, its record, and how long it is quiet', () => {
  const c = page(), state = (s, h, model, live = true) => c.stHelperState(s, h, model, live, now);
  const busy = modelOf(RECORD), done = modelOf(RECORD + line('assistant', [{ type: 'text', text: 'Found' }], { stop_reason: 'end_turn' }));
  const h = (ago, f = {}) => ({ id: 'a', at: now - ago, ...f });
  assert.equal(state(call('1'), h(1000), busy), 'work');
  assert.equal(state(call('1'), h(4 * MIN), busy), 'quiet');
  assert.equal(state(call('1'), h(1000), busy, false), 'stopped');
  assert.equal(state(call('1'), h(1000), done), 'done');
  assert.equal(state(call('1'), h(1000, { finished: true }), busy), 'done');
  assert.equal(state(call('1', { state: 'error' }), h(1000), busy), 'failed');
  // Sent to the background: its step is answered at once, it works on, also after the chat stopped.
  const back = call('1', { state: 'ok', endedAt: now - 9 * MIN, input: { run_in_background: true } });
  assert.equal(state(back, h(1000), busy), 'work');
  assert.equal(state(back, h(1000), busy, false), 'work');
  assert.equal(state(back, h(4 * MIN), busy, false), 'stopped');
  assert.equal(state(back, h(4 * MIN), done, false), 'done');
  // No record (an older Claude Code, another agent): what the step says.
  assert.equal(state(call('1'), null, null), 'work');
  assert.equal(state(call('1', { state: 'ok' }), null, null), 'done');
});

test('the card: a line for each, names as text, no button without a record', async () => {
  const asked = [];
  const c = page({ studioHelpers: async (term, id, offset, mode) => { asked.push([id, offset, mode]); return id ? { text: RECORD, size: RECORD.length, start: 0, next: RECORD.length } : [{ id: 'a1', step: '1', at: Date.now(), size: RECORD.length }]; } });
  const steps = [call('1', { input: { description: '<b>One</b>' } }), call('2')];
  const turn = { items: [{ type: 'steps', steps: [...steps, { tool: 'Bash', id: 'x', input: {} }] }] };
  const k = { model: { turns: [turn] } }, t = { id: 't1' };
  await c.stHelpersRead(t, k, steps, true);
  assert.deepEqual(asked, [['', 0, ''], ['a1', 0, 'tail']]);
  const html = c.stHelpersHtml(k, turn, 0, true);
  assert.equal(html.match(/data-helper=/g).length, 2);
  assert.match(html, /&lt;b&gt;One/);
  assert.match(html, /now 1/);
  assert.match(html, /data-helper="2"[^>]* disabled/);
  // Nothing new: its record isn't read again.
  k.helpersNext = 0;
  await c.stHelpersRead(t, k, steps, true);
  assert.equal(asked.length, 3);
  assert.equal(c.stHelpersHtml(k, { items: [] }, 1, true), '');
  k.helperOpen = '1';
  const panel = c.stHelperPanelHtml(t, k);
  assert.match(panel, /<summary>Task<\/summary><div>Find it/);
  assert.match(panel, /\(Grep\)/);
  assert.equal(panel.match(/Find it/g).length, 1);
});

test('Codex’s helpers: found by the id or the name the call was answered with, done when their turn ends', () => {
  const c = page(), of = require('node:vm').runInContext('({ stHelperSteps, stHelperName, stHelperOf })', c), at = new Date(now - 10 * MIN).toISOString();
  const j = (type, payload, n) => `${JSON.stringify({ timestamp: at, ordinal: n, type, payload })}\n`;
  const m = StudioTranscript.newModel();
  StudioTranscript.feed(m, j('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Go' }] }, 1)
    + j('response_item', { type: 'function_call', call_id: 'c1', name: 'spawn_agent', arguments: JSON.stringify({ task_name: 'look_around', message: 'Find it' }) }, 2)
    + j('response_item', { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ task_name: 'look_around' }) }, 3)
    + j('response_item', { type: 'function_call', call_id: 'c2', name: 'spawn_agent', arguments: JSON.stringify({ message: 'Read the docs\nall of them', agent_type: 'explorer' }) }, 4)
    + j('response_item', { type: 'function_call_output', call_id: 'c2', output: JSON.stringify({ agent_id: 'b-2', nickname: 'Ada' }) }, 5)
    + j('event_msg', { type: 'task_complete' }, 6), { format: 'codex' });
  const [one, two] = of.stHelperSteps(m.turns[0]);
  assert.equal(of.stHelperName(one), 'look around');
  assert.equal(of.stHelperName(two), 'Read the docs');
  const k = { helpers: [{ id: 'b-2', task: '', at: now - 1000 }, { id: 'a-1', task: '/root/look_around', at: now - 1000 }, { id: 'x', task: '/root/dont_look_around', at: now }] };
  assert.equal(of.stHelperOf(k, one).id, 'a-1');
  assert.equal(of.stHelperOf(k, two).id, 'b-2');
  const own = StudioTranscript.newModel(), read = (t) => StudioTranscript.feed(own, t, { side: true, format: 'codex' });
  read(j('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Found' }] }, 1));
  assert.equal(c.stHelperState(two, k.helpers[0], own, true, now), 'work');
  read(j('event_msg', { type: 'task_complete' }, 2));
  assert.equal(c.stHelperState(two, k.helpers[0], own, true, now), 'done');
});
