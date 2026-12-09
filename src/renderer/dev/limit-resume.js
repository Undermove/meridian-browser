/* Meridian Workbench — a chat that hit its usage limit goes on by itself when the limit resets.
 *
 * Claude Code (and Codex) stop mid-task with "You've hit your limit · resets 3pm". The reset time is
 * the session's own usage numbers (Claude Code's status line: five_hour / seven_day reset, when that
 * limit is full), else the time in the message itself. The tab shows "⏸ 15:00" until then, its
 * settings say "Continues at 15:00" with Don't continue; a minute after the reset Meridian types
 * "continue" into it, unless it is working again by then (the person went on, or switched account).
 * While Meridian runs: a closed browser doesn't type.
 */

// grace: how long after the reset it types (the provider's clock and ours may differ a little).
const LIMIT = { at: new Map(), timers: new Map(), tails: new Map(), grace: 60000 };

// Whether `text` (a terminal's latest output) says the usage limit stopped it (pure: tests).
function limitHit(text) {
  const t = String(text || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  return /(?:you['’]ve |you have )?hit your (?:usage )?limit|usage limit reached|(?:5-hour|weekly|session) limit reached|limit will reset at/i.test(t);
}

// When the limit in `text` resets, in ms since the epoch, from the words alone ("resets 3pm",
// "reset at 3:30 pm", "try again in 2 hours 5 minutes", "try again at 3:04 PM"); 0 when it doesn't say.
function limitResetFromText(text, now = Date.now()) {
  const t = String(text || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  const rel = /try again in\s+(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?/i.exec(t);
  if (rel && (rel[1] || rel[2])) return now + ((+rel[1] || 0) * 60 + (+rel[2] || 0)) * 60000;
  const at = /(?:resets?|reset at|try again at)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?/i.exec(t);
  if (!at) return 0;
  let h = +at[1];
  const m = +(at[2] || 0);
  const ap = (at[3] || '').toLowerCase().replace(/\./g, '');
  if (h > 23 || m > 59 || (ap && h > 12)) return 0;
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

// The reset from the session's own numbers: the limit that is full (seconds since the epoch there).
function limitResetFromUsage(u, now = Date.now()) {
  if (!u) return 0;
  for (const [pct, reset] of [[u.five_hour_pct, u.five_hour_reset], [u.seven_day_pct, u.seven_day_reset]]) {
    if (pct != null && pct >= 99 && reset && reset * 1000 > now) return reset * 1000;
  }
  return 0;
}

const limitClock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// What the tab and its settings show: { until, words } or null.
function limitPaused(t) {
  const at = LIMIT.at.get(t?.id);
  return at ? { until: at, words: `Continues at ${limitClock(at)}` } : null;
}

function limitCancel(t) {
  clearTimeout(LIMIT.timers.get(t.id));
  LIMIT.timers.delete(t.id);
  LIMIT.at.delete(t.id);
  if (typeof renderTermTabs === 'function') renderTermTabs();
}

function limitSchedule(t, at) {
  clearTimeout(LIMIT.timers.get(t.id));
  LIMIT.at.set(t.id, at);
  const wait = Math.max(3000, at - Date.now() + LIMIT.grace);
  LIMIT.timers.set(t.id, setTimeout(() => limitGo(t), Math.min(wait, 2 ** 31 - 1)));
  if (typeof renderTermTabs === 'function') renderTermTabs();
  if (typeof toast === 'function') toast(`${termName(t)} hit its usage limit · it continues by itself at ${limitClock(at)}`);
}

function limitGo(t) {
  LIMIT.timers.delete(t.id);
  LIMIT.at.delete(t.id);
  if (typeof renderTermTabs === 'function') renderTermTabs();
  if (t.closed || t.exited || !S.terms.includes(t)) return;
  // Working again (the person went on, or another account took over): nothing to do.
  const st = typeof SessionStatus !== 'undefined' ? SessionStatus.get(t.id)?.state : '';
  if (st === 'working') return;
  typeRequest(t, 'continue');
}

function limitSaw(id, data) {
  const tail = ((LIMIT.tails.get(id) || '') + data).slice(-800);
  LIMIT.tails.set(id, tail);
  if (!limitHit(tail)) return;
  const t = S.terms.find((x) => x.id === id);
  if (!t || t.kind === 'shell' && !t.sessionId) return;
  LIMIT.tails.set(id, '');
  const usage = typeof CI !== 'undefined' ? CI.usage?.[id] : null;
  const at = limitResetFromUsage(usage) || limitResetFromText(tail);
  if (!at || LIMIT.at.get(id) === at) return;
  limitSchedule(t, at);
}

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof wb === 'undefined' || typeof wb.onPtyData !== 'function') return;
    wb.onPtyData(({ id, data }) => { limitSaw(id, data); });
    wb.onPtyExit?.(({ id }) => { LIMIT.tails.delete(id); clearTimeout(LIMIT.timers.get(id)); LIMIT.timers.delete(id); LIMIT.at.delete(id); });
  });
}
