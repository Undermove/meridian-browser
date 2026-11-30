// Studio's trackpad taps (src/renderer/dev/studio-haptics.js): when the «Было / Стало» wipe taps,
// and that taps never come in a burst. No browser needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../../src/renderer/dev/studio-haptics.js');

test('the wipe taps (alignment) crossing the middle, both ways, and landing on it', () => {
  assert.equal(H.wipeTap(30, 70), 'alignment');
  assert.equal(H.wipeTap(70, 30), 'alignment');
  assert.equal(H.wipeTap(49, 50), 'alignment');
  assert.equal(H.wipeTap(51, 50), 'alignment');
});

test('the wipe taps reaching either edge, once', () => {
  assert.equal(H.wipeTap(5, 0), 'alignment');
  assert.equal(H.wipeTap(95, 100), 'alignment');
  assert.equal(H.wipeTap(0, 0), null);
  assert.equal(H.wipeTap(100, 100), null);
});

test('no tap while dragging on one side, leaving the middle, or leaving an edge', () => {
  assert.equal(H.wipeTap(20, 30), null);
  assert.equal(H.wipeTap(80, 60), null);
  assert.equal(H.wipeTap(50, 52), null);  // the wipe starts at the middle
  assert.equal(H.wipeTap(50, 48), null);
  assert.equal(H.wipeTap(0, 3), null);
  assert.equal(H.wipeTap(100, 97), null);
  assert.equal(H.wipeTap(NaN, 50), null);
});

test('a whole drag from one edge to the other: the middle and the edge, nothing else', () => {
  const taps = [];
  let t = 0;
  const send = H.throttled((p) => taps.push(p), () => t);
  let prev = 50;
  for (const x of [40, 20, 5, 0, 0, 10, 30, 45, 55, 70, 90, 100, 100]) {
    t += 100;
    send(H.wipeTap(prev, x));
    prev = x;
  }
  assert.deepEqual(taps, ['alignment', 'alignment', 'alignment']);  // 0, the middle, 100
});

test('never a burst: taps closer than 80 ms are dropped', () => {
  const taps = [];
  let t = 1000;
  const send = H.throttled((p) => taps.push(p), () => t);
  assert.equal(H.MIN_GAP_MS, 80);
  assert.equal(send('alignment'), true);
  t += 30; assert.equal(send('alignment'), false);
  t += 49; assert.equal(send('alignment'), false);  // 79 ms after the one that played
  t += 1; assert.equal(send('alignment'), true);    // 80 ms
  assert.equal(send(null), false);
  assert.deepEqual(taps, ['alignment', 'alignment']);
});

test('a missing bridge (not in Meridian) is not an error', () => {
  const send = H.throttled(() => { throw new Error('no workbench'); }, () => 0);
  assert.equal(send('alignment'), true);
});
