// The Workbench's Project health checks (src/renderer/dev/health.js): what each finds in a project's
// files, where (file:line), and what it leaves alone. No browser needed.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({ console, wb: { platform: 'darwin' } });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/health.js'), 'utf8'), ctx);
const byK = (list) => Object.fromEntries([...list].map((f) => [f.k, f]));
const GOOD_SETTINGS = JSON.stringify({
  permissions: { deny: ['Read(./.env)', 'Read(./.env.*)', 'Read(~/.ssh/**)'] },
  sandbox: { enabled: true },
  hooks: { Stop: [{ hooks: [{ type: 'command', command: '.claude/hooks/test.sh' }] }] },
});
const GOOD = {
  files: {
    'CLAUDE.md': '# App\n\nRun the affected tests before you say done.\n```\nNEVER mind code blocks\n```\n',
    '.claude/settings.json': GOOD_SETTINGS,
    '.claude/hooks/test.sh': '#!/bin/sh\nnpm test || exit 2\n',
    '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - run: npm test\n',
  },
  dirs: { '': ['CLAUDE.md', '.claude', '.env', '.env.example', 'src'], '.claude': ['settings.json', 'hooks'], '.github/workflows': ['ci.yml'] },
  llm: { pct: 10, examples: [], secs: 4 },
};

test('a well set up project: nothing to fix; CI and CLAUDE.md fine', () => {
  const f = byK(ctx.healthChecks(GOOD));
  assert.deepEqual(Object.keys(f).sort(), ['ci', 'restate']);
  assert.equal(f.ci.lvl, 'ok');
  assert.equal(f.restate.lvl, 'ok');
  assert.match(f.restate.src, /Checked by Claude on this Mac · 4 s/);
});

test('shouting: IMPORTANT, NEVER, !!, capitals; with the line; code blocks and code spans don’t count', () => {
  const md = '# Rules\nUse pnpm.\nIMPORTANT: run tests\nDo it now!!\nDO NOT TOUCH THE GENERATED FILES EVER\n```\nNEVER\n```\nCall `NEVER_EVER()` here.\nThe API returns JSON.\n';
  const f = byK(ctx.healthChecks({ ...GOOD, files: { ...GOOD.files, 'CLAUDE.md': md } }));
  assert.equal(f.shout.lvl, 'warn');
  assert.equal(f.shout.src, 'CLAUDE.md:3');
  assert.match(f.shout.why, /^3 lines/);
  assert.equal(f.shout.ex.split('\n').length, 3);
  assert.ok(f.shout.fix);
  assert.equal(ctx.healthShouts('The API returns JSON over HTTP.'), false, 'acronyms are not shouting');
});

test('CLAUDE.md restating the code: asked only when the person asks; a cached verdict decides', () => {
  const none = byK(ctx.healthChecks({ ...GOOD, llm: null }));
  assert.equal(none.restate.lvl, 'ask');
  assert.equal(none.restate.llm, 'CLAUDE.md');
  const much = byK(ctx.healthChecks({ ...GOOD, llm: { pct: 40, examples: ['This is a Node.js project.'] } }));
  assert.equal(much.restate.lvl, 'warn');
  assert.match(much.restate.why, /About 40%/);
  assert.match(much.restate.ex, /Node\.js/);
  const failed = byK(ctx.healthChecks({ ...GOOD, llm: { error: 'not signed in' } }));
  assert.match(failed.restate.why, /not signed in/);
  assert.equal(byK(ctx.healthChecks({ ...GOOD, files: { ...GOOD.files, 'CLAUDE.md': undefined } })).restate, undefined, 'no CLAUDE.md, nothing to ask');
});

test('the parse of Claude’s CLAUDE.md answer', () => {
  assert.equal(JSON.stringify(ctx.healthParseLlm('Sure:\n{"restated_percent": 140, "examples": ["a", 3], "summary": "s"}')), JSON.stringify({ pct: 100, examples: ['a'], summary: 's' }));
  assert.equal(ctx.healthParseLlm('no json'), null);
  assert.equal(ctx.healthParseLlm('{"examples": []}'), null);
});

test('.env without a deny rule is a risk; ~/.ssh alone is to improve; .env.example is not a secret', () => {
  const settings = JSON.stringify({ sandbox: { enabled: true }, hooks: JSON.parse(GOOD_SETTINGS).hooks });
  let f = byK(ctx.healthChecks({ ...GOOD, files: { ...GOOD.files, '.claude/settings.json': settings } }));
  assert.equal(f.deny.lvl, 'risk');
  assert.match(f.deny.t, /\.env/);
  assert.match(f.deny.why, /nor ~\/\.ssh/);
  f = byK(ctx.healthChecks({ ...GOOD, dirs: { ...GOOD.dirs, '': ['.env.example', 'CLAUDE.md'] }, files: { ...GOOD.files, '.claude/settings.json': settings } }));
  assert.equal(f.deny, undefined);
  assert.equal(f['deny-ssh'].lvl, 'warn');
  // A rule in settings.local.json counts.
  f = byK(ctx.healthChecks({ ...GOOD, files: { ...GOOD.files, '.claude/settings.json': settings, '.claude/settings.local.json': '{"permissions":{"deny":["Read(.env*)","Read(~/.ssh/**)"]}}' } }));
  assert.equal(f.deny, undefined);
  assert.equal(f['deny-ssh'], undefined);
});

test('sandbox off, no test hook, a hook that exits 1, no CI', () => {
  const settings = JSON.stringify({ permissions: JSON.parse(GOOD_SETTINGS).permissions, sandbox: { enabled: false },
    hooks: { PreToolUse: [{ hooks: [{ command: 'npm test' }] }], PostToolUse: [{ matcher: 'Edit', hooks: [{ command: '"$CLAUDE_PROJECT_DIR"/.claude/hooks/lint.sh' }] }] } });
  const f = byK(ctx.healthChecks({ files: { 'CLAUDE.md': 'Plain.', '.claude/settings.json': settings, '.claude/hooks/lint.sh': '#!/bin/sh\n# exit 1 in a comment\neslint . || exit 1\n' },
    dirs: { '': ['CLAUDE.md', '.claude'] }, llm: { pct: 0 } }));
  assert.equal(f.sandbox.lvl, 'warn');
  assert.equal(f.hooks.lvl, 'warn', 'a test run in PreToolUse is not a check before done');
  assert.equal(f.exit1.lvl, 'risk');
  assert.equal(f.exit1.src, '.claude/hooks/lint.sh:3');
  assert.equal(f.exit1.ex, 'eslint . || exit 1');
  assert.equal(f.ci.lvl, 'warn');
  assert.match(f.ci.why, /no \.github\/workflows/);
});

test('a Stop hook whose script runs the tests counts', () => {
  const settings = JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: 'bash scripts/check.sh' }] }] } });
  const f = byK(ctx.healthChecks({ files: { '.claude/settings.json': settings, 'scripts/check.sh': 'set -e\npytest -q\n' }, dirs: { '': [] } }));
  assert.equal(f.hooks, undefined);
  assert.deepEqual([...ctx.healthHookScripts('"$CLAUDE_PROJECT_DIR"/.claude/hooks/a.sh && node ./scripts/b.mjs ../x/../c.sh')], ['.claude/hooks/a.sh', 'scripts/b.mjs']);
});

test('old pinned model ids, with where; aliases and current ids are fine', () => {
  const files = { ...GOOD.files, '.claude/settings.json': JSON.stringify({ ...JSON.parse(GOOD_SETTINGS), model: 'claude-3-5-sonnet-20241022' }), '.claude/agents/rev.md': '---\nmodel: sonnet\n---\n', 'CLAUDE.md': 'Use opus. Our API calls claude-opus-5-5.\n' };
  const f = byK(ctx.healthChecks({ ...GOOD, files }));
  assert.equal(f.models.lvl, 'warn');
  assert.equal(f.models.src, '.claude/settings.json:1');
  assert.match(f.models.why, /claude-3-5-sonnet-20241022/);
  assert.doesNotMatch(f.models.why, /opus-5-5/);
});

test('bypass chats: advice only, nothing to fix or change', () => {
  const f = byK(ctx.healthChecks({ ...GOOD, bypass: 2 }));
  assert.equal(f.bypass.lvl, 'info');
  assert.equal(f.bypass.fix, undefined);
  assert.match(f.bypass.t, /^2 chats run/);
  assert.match(f.bypass.src, /doesn’t change it/);
});
