(() => {
  // The site's pictures a person can see: <img> and CSS background images, at least 40×40,
  // in the first three screens, not hidden, transparent or covered by a remix.
  const vh = innerHeight * 3, out = { visible: 0, hidden: 0, why: {}, samples: [] };
  const name = (el) => el.localName + [...el.classList].slice(0, 2).map((c) => '.' + c).join('');
  let cur = null;
  const why = (k) => {
    out.hidden++; out.why[k] = (out.why[k] || 0) + 1;
    if (out.samples.length < 6 && cur) {
      const r = cur.getBoundingClientRect();
      out.samples.push({ sel: (cur.parentElement ? name(cur.parentElement) + ' > ' : '') + name(cur), why: k, w: Math.round(r.width), h: Math.round(r.height) });
    }
  };
  for (const img of document.images) {
    if (img.closest('#remix-host')) continue;
    if (!img.getAttribute('src') && !img.currentSrc && !img.srcset) continue;
    cur = img;
    let r = img.getBoundingClientRect();
    const cs = getComputedStyle(img);
    if (r.top > vh || r.bottom < 0) continue;
    if (cs.display === 'none' || r.width < 40 || r.height < 40) { if (img.naturalWidth >= 80) why('display/size'); continue; }
    let el = img, op = 1, gone = '';
    while (el && el !== document.documentElement) {
      const s = getComputedStyle(el);
      op *= +s.opacity;
      if (s.visibility === 'hidden') gone = 'visibility';
      if (s.display === 'none') gone = 'display';
      if (el !== img && s.overflow !== 'visible') {
        const pr = el.getBoundingClientRect();
        if (pr.width < 10 || pr.height < 10) gone = 'clipped';
      }
      el = el.parentElement;
    }
    if (gone) { why(gone); continue; }
    if (op < 0.2) { why('opacity'); continue; }
    if (img.complete && img.naturalWidth === 0) { why('not loaded'); continue; }
    out.visible++;
  }
  return out;
})()
