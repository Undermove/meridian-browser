// A chat stopped by its usage limit goes on by itself when it resets (src/renderer/dev/limit-resume.js).
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({ console, Date });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../src/renderer/dev/limit-resume.js'), 'utf8'), ctx);

test('what says the limit stopped it', () => {
  assert.ok(ctx.limitHit("⎿  You've hit your limit · resets 3pm (Asia/Tbilisi)"));
  assert.ok(ctx.limitHit('\x1b[31m5-hour limit reached\x1b[0m ∙ resets 7pm'));
  assert.ok(ctx.limitHit('Claude usage limit reached. Your limit will reset at 3pm.'));
  assert.ok(ctx.limitHit("You've hit your usage limit. Upgrade to Pro or try again in 2 hours 5 minutes."));
  assert.ok(!ctx.limitHit('Rate limits in the API docs: we hit no limit here'));
  assert.ok(!ctx.limitHit('All tests passed'));
});

test('the reset time from the words', () => {
  const now = new Date(2026, 11, 9, 13, 20).getTime();
  const at = (h, m, dayOff = 0) => new Date(2026, 11, 9 + dayOff, h, m).getTime();
  assert.equal(ctx.limitResetFromText('resets 3pm (Asia/Tbilisi)', now), at(15, 0));
  assert.equal(ctx.limitResetFromText('Your limit will reset at 3:30 pm', now), at(15, 30));
  assert.equal(ctx.limitResetFromText('resets 9am', now), at(9, 0, 1), 'already past today: tomorrow');
  assert.equal(ctx.limitResetFromText('resets 12am', now), at(0, 0, 1));
  assert.equal(ctx.limitResetFromText('try again in 2 hours 5 minutes', now), now + 125 * 60000);
  assert.equal(ctx.limitResetFromText('try again at 3:04 PM', now), at(15, 4));
  assert.equal(ctx.limitResetFromText('limit reached', now), 0);
});

test('the reset time from the session\'s numbers: the full limit only', () => {
  const now = 1_800_000_000_000;
  assert.equal(ctx.limitResetFromUsage({ five_hour_pct: 100, five_hour_reset: 1_800_003_600 }, now), 1_800_003_600_000);
  assert.equal(ctx.limitResetFromUsage({ five_hour_pct: 40, five_hour_reset: 1_800_003_600, seven_day_pct: 100, seven_day_reset: 1_800_090_000 }, now), 1_800_090_000_000);
  assert.equal(ctx.limitResetFromUsage({ five_hour_pct: 80, five_hour_reset: 1_800_003_600 }, now), 0);
  assert.equal(ctx.limitResetFromUsage(null, now), 0);
});
