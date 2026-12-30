// Studio's pure parts: finding a file by its name, reading a model's version, «@» in the message,
// code, tables and files' names in an answer (src/renderer/dev/studio-*.js). No browser needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEV = path.join(__dirname, '../../src/renderer/dev');
const read = (f) => fs.readFileSync(path.join(DEV, f), 'utf8');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const saved = new Map();
const page = vm.createContext({ ST: { lang: 'en' }, IS_MAC: true, esc, icon: () => '', localStorage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) } });
for (const f of ['studio-files.js', 'studio-media.js', 'studio-model.js', 'studio-mention.js']) vm.runInContext(read(f), page, { filename: f });
// (studio.js itself needs the page: only its text formatting.)
const studio = read('studio.js');
const from = studio.indexOf('function stText(text');
vm.runInContext(studio.slice(from, studio.indexOf('\n', studio.indexOf('const ST_FILE_EXT', from))), page);
const run = (code) => vm.runInContext(code, page);
const same = (code, want) => assert.deepEqual(JSON.parse(JSON.stringify(run(code))), want);

test('a file by its name: the name first, then the path, then letters in order; nothing for no match', () => {
  const names = JSON.stringify(['src/util/index.js', 'docs/utilities.md', 'src/deep/util.js', 'test/user_tile.js', 'README.md']);
  const find = (q) => JSON.parse(JSON.stringify(run(`stfFind(${names}, ${JSON.stringify(q)})`)));
  assert.equal(find('util')[0], 'src/deep/util.js');
  assert.equal(find('utl')[0], 'src/deep/util.js');
  assert.equal(find('util/in')[0], 'src/util/index.js');
  assert.deepEqual(find('readme'), ['README.md']);
  assert.deepEqual(find('zzz'), []);
  assert.equal(find('').length, 5);
});

test('a model\'s version from its id; the newest seen is the one remembered', () => {
  for (const [id, name] of [['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-20261001', 'Sonnet 5'], ['claude-sonnet-4-5-20250929', 'Sonnet 4.5'], ['claude-opus-5-6[1m]', 'Opus 5.6 1M'], ['us.anthropic.claude-haiku-5-5-20261001-v1:0', 'Haiku 5.5'], ['claude-3-5-haiku-20241022', 'Haiku 3.5'], ['opus', 'Opus'], ['openai/gpt-5.5', 'gpt-5.5']]) same(`stmName(${JSON.stringify(id)})`, name);
  run(`stmSaw('claude-opus-5-6'); stmSaw('claude-opus-4-1-20250805')`);
  same(`stmFamily('opus')`, 'Opus 5.6');
  same(`stmFamily('fable')`, 'Fable');
  same(`['claude-opus-5-6', '--help', 'a b', '', 'x;y'].map(stmOk)`, [true, false, false, false, false]);
});

test('every language has the same words for the model and the files', () => {
  for (const all of ['STM_WORDS', 'STF_WORDS']) same(`Object.values(${all}).map((w) => Object.keys(w).sort().join() === Object.keys(${all}.en).sort().join())`, [true, true, true]);
  same(`Object.values(STM_WORDS).map((w) => [Object.keys(w.levels).join(), Object.keys(w.hints).sort().join()].join('|'))`, Array(3).fill('low,medium,high,xhigh,max|fable,haiku,opus,sonnet'));
});

test('«@»: the word at the cursor, not an e-mail; folders are offered too', () => {
  same(`stnAt('see @src/ut', 11)`, { from: 4, query: 'src/ut' });
  same(`stnAt('@', 1)`, { from: 0, query: '' });
  same(`stnAt('me@example.com', 14)`, null);
  same(`stnAt('@a b', 4)`, null);
  same(`stnNames(['a/b/c.js', 'd.js'])`, ['a/', 'a/b/', 'a/b/c.js', 'd.js']);
});

test('an answer: files\' names open them, code is code, nothing gets out of its quotes', () => {
  const html = (t) => run(`stText(${JSON.stringify(t)})`);
  assert.match(html('> [!WARNING]\n> Back up **first** <b>'), /^<div class="st-callout warning" role="note">.*Warning.*<p>Back up <b>first<\/b> &lt;b&gt;<\/p><\/div>$/);
  assert.match(html('> [!OTHER]\n> a'), /^<blockquote>/);
  assert.match(html('See `src/a.js:12`.'), /<button type="button" class="st-code" data-openfile="src\/a\.js" data-line="12">src\/a\.js:12<\/button>/);
  assert.match(html('[the page](app/page.tsx#L7)'), /data-openfile="app\/page\.tsx" data-line="7">the page</);
  for (const plain of ['`Math.max`', '`npm run build`', '`a ** b ** c`']) { assert.doesNotMatch(html(plain), /data-openfile|<b>/, plain); assert.match(html(plain), /<code class="st-code">/); }
  assert.doesNotMatch(html('[x](javascript:alert(1)) [y](https://example.org/a.js)'), /data-openfile/);
  assert.match(html('```html\n<img src=x onerror=alert(1)> **no**\n```'), /<pre>&lt;img src=x onerror=alert\(1\)&gt; \*\*no\*\*<\/pre>/);
  assert.match(html('```\nstill being written'), /<pre>still being written<\/pre>/);
  assert.match(html('| a | b |\n|---|---|\n| `x.js` | **y** |'), /<tr><td><button[^>]*data-openfile="x\.js".*<td><b>y<\/b><\/td><\/tr>/);
  assert.equal(html('1. one\n\n2. two\n- dot\n3. three'), '<ol><li value="1">one</li><li value="2">two</li></ol><ul><li>dot</li></ul><ol><li value="3">three</li></ol>');
  assert.equal(html('Send:\n> Build **it**\n> - now\nDone'), '<p>Send:</p><blockquote><p>Build <b>it</b></p><ul><li>now</li></ul></blockquote><p>Done</p>');
  assert.doesNotMatch(html('> <img src=x onerror=alert(1)>'), /<img/);
  // (No tag of the answer's own is left, whatever its case.)
  for (const bad of ['`"><script>.js`', '`"><SCRIPT>.js`', '["><svg onload=x>](a/b.js)']) { const out = html(bad); assert.ok(!out.includes('"><s') && !out.includes('"><S') && out.includes('&lt;'), out); }
});
