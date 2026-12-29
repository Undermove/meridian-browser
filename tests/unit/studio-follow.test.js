// Whose movement the chat's scroll was: the person's (then nothing pulls the page down), or the page's own.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/studio.js'), 'utf8');
const at = src.indexOf('function stFeedScrolled(');
const code = src.slice(at, src.indexOf('\n', src.indexOf('function stFeedAt(', at)));
function feed() {
  const c = vm.createContext({ ST: { away: false } });
  vm.runInContext(code, c);
  const f = { scrollHeight: 1000, clientHeight: 400, scrollTop: 600 };
  c.stFeedAt(f);
  return { c, f, moved: (x) => { Object.assign(f, x); c.stFeedScrolled(f); return c.ST.away; } };
}

test('a step up is the person’s; back at the end it follows again', () => {
  const { moved } = feed();
  assert.equal(moved({ scrollTop: 560 }), true);
  assert.equal(moved({ scrollTop: 580 }), true);
  assert.equal(moved({ scrollTop: 600 }), false);
});
test('an answer that grew before the event was told is nobody’s step', () => {
  assert.equal(feed().moved({ scrollHeight: 1300 }), false);
});
test('the field shrank, the feed got taller and the browser moved the page: still following', () => {
  const { moved } = feed();
  assert.equal(moved({ clientHeight: 440, scrollTop: 560, scrollHeight: 1300 }), false);
  assert.equal(moved({ scrollTop: 500 }), true);
});
