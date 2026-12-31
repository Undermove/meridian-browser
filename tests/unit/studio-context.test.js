// The vessel of a chat's context (studio-context.js): how many grains each part gets.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/studio-context.js'), 'utf8');
const from = src.indexOf('function stcGrains('), to = src.indexOf('\n}\n', from) + 3;
const stcGrains = new Function('STC_GRAINS', `${src.slice(from, to)}; return stcGrains;`)(200);
const count = (g) => g.reduce((o, k) => ({ ...o, [k]: (o[k] || 0) + 1 }), {});

test('grains: as many as the window is full, in the order of the parts, none of them left out', () => {
  const g = stcGrains([{ key: 'a', tokens: 4000 }, { key: 'none', tokens: 0 }, { key: 'b', tokens: 100 }, { key: 'c', tokens: 95900 }], 200000);
  assert.equal(g.length, 100);
  assert.deepEqual(count(g), { a: 4, b: 1, c: 95 });
  assert.equal(g.join('').replace(/(.)\1*/g, '$1'), 'abc');
});
test('grains: an almost empty window still shows every part; a full one fits; nothing is nothing', () => {
  const seven = [...'abcdefg'].map((key) => ({ key, tokens: 10 }));
  assert.equal(stcGrains(seven, 1e6).length, 7);
  assert.equal(stcGrains([{ key: 'a', tokens: 1 }, { key: 'b', tokens: 1 }, { key: 'c', tokens: 3e5 }], 2e5).length, 200);
  assert.deepEqual(stcGrains([], 2e5), []);
  assert.deepEqual(stcGrains(seven, 0), []);
});
