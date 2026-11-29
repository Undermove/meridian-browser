/* Meridian Studio — light trackpad taps (macOS; the browser's haptics.h plays them, nothing
 * elsewhere). The «Было / Стало» wipe taps when its handle crosses the middle or reaches an
 * edge, never in a burst: at most one tap per 80 ms. Pure: node tests require it.
 */
(function (root) {
  'use strict';

  const MIN_GAP_MS = 80;
  const side = (v) => (v < 50 ? -1 : v > 50 ? 1 : 0);

  // The handle moved from `prev` to `x` (percent, 0…100): 'alignment' when it crossed or
  // landed on the middle, or reached an edge; null otherwise.
  function wipeTap(prev, x) {
    if (!Number.isFinite(prev) || !Number.isFinite(x) || prev === x) return null;
    if (x <= 0 && prev > 0) return 'alignment';
    if (x >= 100 && prev < 100) return 'alignment';
    if (side(prev) !== 0 && side(prev) !== side(x)) return 'alignment';
    return null;
  }

  // `send(pattern)` at most once per MIN_GAP_MS (`now` in ms; performance.now by default).
  function throttled(send, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    let last = -Infinity;
    return (pattern) => {
      if (!pattern) return false;
      const t = now();
      if (t - last < MIN_GAP_MS) return false;
      last = t;
      try { send(pattern); } catch {}
      return true;
    };
  }

  const api = { MIN_GAP_MS, wipeTap, throttled };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudioHaptics = api;
})(typeof window !== 'undefined' ? window : globalThis);
