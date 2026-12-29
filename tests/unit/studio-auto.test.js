'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { nextRun, due, fromAnswer } = require('../../src/renderer/dev/studio-auto.js');
const at = (...a) => new Date(...a).getTime();

test('an automation runs next at its own time', () => {
  // Tuesday, 29 December 2026, 14:35.
  const now = at(2026, 11, 29, 14, 35);
  assert.equal(nextRun({ every: 'hour' }, now), at(2026, 11, 29, 15, 0));
  assert.equal(nextRun({ every: 'day', at: '18:00' }, now), at(2026, 11, 29, 18, 0));
  assert.equal(nextRun({ every: 'day', at: '09:00' }, now), at(2026, 11, 30, 9, 0));
  assert.equal(nextRun({ every: 'day', at: '14:35' }, now), at(2026, 11, 30, 14, 35), 'never the same minute again');
  assert.equal(nextRun({ every: 'week', day: 2, at: '09:00' }, now), at(2027, 0, 5, 9, 0));
  assert.equal(nextRun({ every: 'weekdays', at: '09:00' }, at(2027, 0, 1, 10, 0)), at(2027, 0, 4, 9, 0), 'Friday to Monday');
  assert.equal(nextRun({ every: 'minutes', minutes: 30 }, now), now + 30 * 60000);
  assert.equal(nextRun({ every: 'minutes', minutes: 1 }, now), now + 5 * 60000, 'no more often than every five minutes');
});

test('what is no schedule never runs, and a missed time is one run', () => {
  assert.equal(nextRun({ every: 'day', at: '25:00' }, 0), 0);
  assert.equal(nextRun({ every: 'never', at: '09:00' }, 0), 0);
  const list = [{ id: 'a', on: true, next: 10 }, { id: 'b', on: false, next: 10 }, { id: 'c', on: true, next: 0 }, { id: 'd', on: true, next: 99 }];
  assert.deepEqual(due(list, 50).map((a) => a.id), ['a']);
});

test('an automation said in words: only what makes sense is taken', () => {
  assert.deepEqual(fromAnswer('```json\n{"name":"Утро","prompt":"Расскажи, что изменилось","every":"day","at":"9:00"}\n```'), { name: 'Утро', prompt: 'Расскажи, что изменилось', every: 'day', at: '09:00' });
  assert.deepEqual(fromAnswer('{"name":"X","prompt":"Check","every":"minutes","minutes":1,"at":"99:00","day":9}'), { name: 'X', prompt: 'Check', every: 'minutes' });
  for (const bad of ['', 'sorry', '{}', '{"prompt":"x","every":"yearly"}', '{"prompt":"","every":"day"}']) assert.equal(fromAnswer(bad), null);
});
