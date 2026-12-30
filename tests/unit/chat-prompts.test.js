// Where a message's mark goes (chat-prompts.js promptsFindLine): looked for above the mark first (the
// nearest), then on its own line, then one or two lines below (Windows' console can hold back a line
// break, so the mark is on the line before the message). Pure: no page needed.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/chat-prompts.js'), 'utf8');
const ctx = { document: { addEventListener() {} } };
vm.runInNewContext(src, ctx);
const find = (lines, at, text) => ctx.promptsFindLine((y) => lines[y], lines.length, at, text);

const screen = ['READY Alpha', 'first message', 'answer to first', 'DONE first message', 'second message', 'answer to second', 'DONE second message', '', ''];

test('a message a line above its mark: there (as on the Mac)', () => {
  assert.equal(find(screen, 5, 'second message'), 4);
});

test('a message on its mark’s line: stays', () => {
  assert.equal(find(screen, 4, 'second message'), 4);
});

test('a message one or two lines below its mark (Windows): there', () => {
  const lines = ['DONE first message', 'third message', 'answer'];
  assert.equal(find(lines, 0, 'third message'), 1);
  const two = ['DONE first message', '', 'third message', 'answer'];
  assert.equal(find(two, 0, 'third message'), 2);
});

test('no further than two lines below, nor past the end', () => {
  const three = ['DONE', '', '', 'third message'];
  assert.equal(find(three, 0, 'third message'), -1);
  assert.equal(find(['DONE'], 0, 'third message'), -1);
});

test('nowhere: -1', () => {
  assert.equal(find(screen, 6, 'never sent'), -1);
});

test('the same message twice above: the nearer one', () => {
  const lines = ['again', 'answer', 'again', 'answer', ''];
  assert.equal(find(lines, 4, 'again'), 2);
});

test('above wins over below; spaces count as one; only the first 24 characters are compared', () => {
  const lines = ['go  on', 'mark', 'go on'];
  assert.equal(find(lines, 1, 'go on'), 0);
  const long = ['a message longer than twenty-four characters (cut by the box)', ''];
  assert.equal(find(long, 1, 'a message longer than twenty-four characters, typed in full'), 0);
});
