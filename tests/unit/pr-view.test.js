// The Workbench's pull request view (src/renderer/dev/pr-view.js): reading a review's findings from the
// review chat's last answer, the checks in words, gh pr diff's hunks per file. No browser needed.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/pr-view.js'), 'utf8'), ctx);
const plain = (v) => JSON.parse(JSON.stringify(v));

test('findings: the last json block of the answer, cleaned; none without one', () => {
  const answer = 'Looked at it.\n```json\n{"findings":[{"file":"old.js","line":1,"severity":"bug","text":"stale"}]}\n```\nThen again:\n```json\n' +
    JSON.stringify({ findings: [{ file: 'src/b.js', line: 2, severity: 'bug', text: ' returns a string ' }, { severity: 'weird', text: 'ok', line: -4 }, { text: '' }, 'x'] }) + '\n```\n';
  assert.deepEqual(plain(ctx.prParseFindings(answer)), [
    { file: 'src/b.js', line: 2, severity: 'bug', text: 'returns a string' },
    { file: '', line: 0, severity: 'note', text: 'ok' },
  ]);
  assert.deepEqual(plain(ctx.prParseFindings('```json\n[{"text":"a list works too"}]\n```')), [{ file: '', line: 0, severity: 'note', text: 'a list works too' }]);
  assert.deepEqual(plain(ctx.prParseFindings('```json\n{"findings":[]}\n```')), [], 'nothing found');
  assert.equal(ctx.prParseFindings('No block here.'), null);
  assert.equal(ctx.prParseFindings('```json\n{broken\n```'), null);
  // A later broken block doesn't hide an earlier good one.
  assert.equal(ctx.prParseFindings('```json\n[{"text":"good"}]\n```\n```json\nnope\n```').length, 1);
});

test('checks in words', () => {
  assert.deepEqual(plain(ctx.prChecks([])), { text: 'No checks', state: 'none' });
  assert.deepEqual(plain(ctx.prChecks([{ conclusion: 'SUCCESS', status: 'COMPLETED' }, { state: 'SUCCESS' }, { conclusion: 'SKIPPED' }])), { text: '3/3 checks passed', state: 'ok' });
  assert.deepEqual(plain(ctx.prChecks([{ conclusion: 'FAILURE' }, { conclusion: 'SUCCESS' }])), { text: '1 of 2 checks failing', state: 'fail' });
  assert.deepEqual(plain(ctx.prChecks([{ status: 'IN_PROGRESS' }, { conclusion: 'SUCCESS' }])), { text: '1 check running · 1 passed', state: 'pending' });
});

test('gh pr diff split per file, hunks only', () => {
  const diff = ['diff --git a/src/b.js b/src/b.js', 'index 1..2 100644', '--- a/src/b.js', '+++ b/src/b.js', '@@ -1,2 +1,2 @@', ' keep', '-old', '+new',
    'diff --git a/n.md b/n.md', 'new file mode 100644', '--- /dev/null', '+++ b/n.md', '@@ -0,0 +1 @@', '+hello'].join('\n');
  assert.deepEqual(plain(ctx.prSplitDiff(diff)), {
    'src/b.js': { before: '@@ -1,2 +1,2 @@\nkeep\nold', after: '@@ -1,2 +1,2 @@\nkeep\nnew' },
    'n.md': { before: '@@ -0,0 +1 @@', after: '@@ -0,0 +1 @@\nhello' },
  });
});

test('the review prompt asks for the json block; the message to the author lists the findings', () => {
  const p = ctx.prReviewPrompt({ number: 7, title: 'Fix\nlogin' });
  assert.match(p, /gh pr diff 7/);
  assert.match(p, /```json \{"findings"/);
  assert.doesNotMatch(p, /\n/);
  assert.equal(ctx.prFindingsMessage({ number: 7 }, [{ file: 'a.js', line: 3, text: 'x\ny' }, { file: '', line: 0, text: 'z' }]),
    'A review of PR #7 found:\n- a.js:3: x y\n- z\nPlease fix what applies and push.');
});

test('findings written on one line, as the prompt shows them', () => {
  assert.deepEqual(plain(ctx.prParseFindings('Done. ```json {"findings":[{"file":"a.js","line":1,"severity":"risk","text":"t"}]} ```')), [{ file: 'a.js', line: 1, severity: 'risk', text: 't' }]);
});

test('Korean check summaries preserve the status and counts', () => {
  const pass = { conclusion: 'SUCCESS' };
  const fail = { conclusion: 'FAILURE' };
  const pending = { status: 'IN_PROGRESS' };
  assert.deepEqual(plain(ctx.prChecks([], true)), { text: '검사 항목 없음', state: 'none' });
  assert.deepEqual(plain(ctx.prChecks([pass], true)), { text: '검사 1개 모두 통과', state: 'ok' });
  assert.deepEqual(plain(ctx.prChecks([pass, pending], true)), { text: '검사 1개 진행 중 · 1개 통과', state: 'pending' });
  assert.deepEqual(plain(ctx.prChecks([pass, fail], true)), { text: '검사 2개 중 1개 실패', state: 'fail' });
});
