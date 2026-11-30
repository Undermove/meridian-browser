// Studio's hand edits (point and say) in the site's Boost: the block StudioWords.handMerge/handKeep keep
// in the Boost Claude's get_boost/set_boost act on (studio-words.js): no browser needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../../src/renderer/dev/studio-words.js');

test('hand edits go into the site\'s first Boost (what get_boost/set_boost act on), merged, the old «Studio · host» folded in', () => {
  const h = 'dodopizza.ru';
  const list = [
    { id: 'my', host: h, name: 'My Boost', enabled: false, css: 'body { margin: 0 }' },
    { id: `studio-hand-${h}`, host: h, name: `Studio · ${h}`, enabled: true, css: '.btn { background-color: #ff6900 !important; }' },
  ];
  const out = W.handMerge(list, h, new Map([['.menu', { 'padding-top': '24px' }], ['.btn', { color: '#fff' }]]));
  assert.deepEqual(out.map((b) => b.id), ['my']);
  assert.equal(out[0].enabled, true);
  assert.equal(out[0].css, `${W.HAND_A}\n.btn { background-color: #ff6900 !important; color: #fff !important; }\n.menu { padding-top: 24px !important; }\n${W.HAND_Z}\nbody { margin: 0 }`);
  // Again (another task's hand change): the block is merged, not replaced.
  const again = W.handMerge(out, h, new Map([['.title', { 'font-size': '20px' }]]));
  assert.match(again[0].css, /#ff6900[\s\S]*padding-top: 24px[\s\S]*\.title \{ font-size: 20px !important; \}/);
  assert.equal(again[0].css.split(W.HAND_A).length, 2, 'one block');
  // No Boost yet: one is made for the site.
  assert.deepEqual(W.handMerge([], h, new Map([['a', { color: 'red' }]])).map((b) => [b.host, b.name]), [[h, h]]);
});

test('after Claude\'s set_boost drops the hand block, handKeep puts it back first and keeps Claude\'s CSS', () => {
  const h = 'x.ru';
  const block = W.handBlock(new Map([['.btn', { color: 'orange' }]]));
  const fixed = W.handKeep([{ id: 'my', host: h, css: 'h1 { color: red }' }], h, block);
  assert.equal(fixed[0].css, `${block}\nh1 { color: red }`);
  assert.equal(W.handKeep([{ id: 'my', host: h, css: `${block}\nh1 {}` }], h, block), null, 'there already');
  assert.equal(W.handKeep([{ id: 'my', host: h, css: 'h1 {}' }], h, ''), null, 'nothing to keep');
  assert.deepEqual([...W.handRules(W.handBlockOf(fixed[0].css))], [['.btn', { color: 'orange' }]]);
});
