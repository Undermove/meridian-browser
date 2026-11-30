(() => {
  const vw = innerWidth, vh = innerHeight, screen = vw * vh;
  const stable = (c) => c && !/\d{3}|[_-][a-zA-Z0-9]{5,}$|^css-|^sc-|^jsx-/.test(c);
  const q = (s) => String(s).replace(/["\\]/g, '\\$&').slice(0, 40);
  const name = (el) => {
    let d = el.localName;
    if (el.id && stable(el.id)) return d + '#' + CSS.escape(el.id);
    const cs = [...el.classList].filter(stable).slice(0, 2);
    if (cs.length) d += cs.map((c) => '.' + CSS.escape(c)).join('');
    const role = el.getAttribute('role');
    if (role) d += `[role="${q(role)}"]`;
    else if (el.getAttribute('data-testid')) d += `[data-testid="${q(el.getAttribute('data-testid'))}"]`;
    return d;
  };
  const path = (el) => {
    const own = name(el);
    if (own.includes('#') || !el.parentElement || el.parentElement === document.body) return own;
    return name(el.parentElement) + ' > ' + own;
  };
  const rgb = (c) => {
    const m = c && c.match(/rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+%?))?\)/);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4];
    return a < 0.06 ? null : [+m[1], +m[2], +m[3], a];
  };
  const hex = (v) => '#' + v.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('') +
      (v[3] < 0.98 ? Math.round(v[3] * 255).toString(16).padStart(2, '0') : '');
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (v) => 0.2126 * lin(v[0] / 255) + 0.7152 * lin(v[1] / 255) + 0.0722 * lin(v[2] / 255);
  const chroma = (v) => Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]);
  const visible = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh * 3 && r.left < vw;
  const seen = (r) => Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
  const count = (map, key, n = 1, extra) => { const e = map.get(key) || { n: 0, ...extra }; e.n += n; map.set(key, e); return e; };
  const top = (map, k) => [...map.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, k);
  const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').replace(/\s+/g, ' ');

  const out = { viewport: { w: vw, h: vh, dpr: devicePixelRatio } };
  if (!document.body) return out;
  const pageBg = rgb(getComputedStyle(document.body).backgroundColor) || rgb(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255, 1];
  out.scheme = lum(pageBg) < 0.2 ? 'dark' : 'light';
  out.prefersDark = matchMedia('(prefers-color-scheme: dark)').matches;

  // Theme variables and whether the site follows the system's theme.
  const vars = new Map();
  const addVars = (style, el) => {
    for (let i = 0; i < style.length && vars.size < 160; i++) {
      const p = style[i];
      if (p.startsWith('--') && !p.startsWith('--meridian') && !vars.has(p)) {
        const v = getComputedStyle(el).getPropertyValue(p).trim();
        if (v && v.length < 120) vars.set(p, v);
      }
    }
  };
  let follows = false;
  const scan = (rules, depth) => {
    for (const r of rules) {
      if (r.media && /prefers-color-scheme/.test(r.media.mediaText)) follows = true;
      if (r.style && /^(:root|html|body|:host)\b|\[data-theme|\.theme|\.dark|\.light/.test(r.selectorText || '')) addVars(r.style, document.documentElement);
      if (r.cssRules && depth < 3) scan(r.cssRules, depth + 1);
    }
  };
  for (const sheet of document.styleSheets) {
    if (sheet.ownerNode?.id?.startsWith('meridian')) continue;
    try { scan(sheet.cssRules, 0); } catch {}
  }
  addVars(getComputedStyle(document.documentElement), document.documentElement);
  addVars(getComputedStyle(document.body), document.body);
  const colorish = (v) => /#|rgb|hsl|oklch|lab\(|color/.test(v);
  out.vars = [...vars.entries()].sort((a, b) => colorish(b[1]) - colorish(a[1]))
      .slice(0, 80).map(([n, v]) => ({ name: n, value: v }));
  out.followsSystem = follows;

  const els = [...document.body.querySelectorAll('*')].slice(0, 7000);
  const skip = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'path', 'br', 'wbr', 'source', 'track', 'svg', 'g', 'use']);
  const bgs = new Map(), texts = new Map(), accents = new Map(), type = new Map(), comps = new Map(), radii = new Map();
  let shadows = 0, interactive = 0, lineChars = 0;
  const landmarks = [];
  const landmarkSel = 'header,nav,main,aside,footer,[role=banner],[role=navigation],[role=main],[role=complementary],[role=contentinfo],[role=search],[role=dialog],[role=toolbar],[role=tablist]';
  for (const el of els) {
    if (skip.has(el.localName) || el.closest('svg') || el.id?.startsWith('meridian')) continue;
    const r = el.getBoundingClientRect();
    if (!visible(r)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const area = seen(r);
    const bg = rgb(cs.backgroundColor);
    if (bg && area) count(bgs, hex(bg), area);
    if (el.matches('a[href],button,input,select,textarea,[role=button],[role=tab],[role=link]') && r.top < vh) {
      interactive++;
      const c = rgb(el.localName === 'a' ? cs.color : cs.backgroundColor);
      if (c && chroma(c) > 40) count(accents, hex(c));
    }
    if (parseFloat(cs.borderRadius) > 0 && (bg || parseFloat(cs.borderTopWidth) > 0)) count(radii, cs.borderRadius.split(' ')[0]);
    if (cs.boxShadow !== 'none') shadows++;
    const t = own(el);
    if (t.length > 1) {
      const fg = rgb(cs.color);
      if (fg) count(texts, hex(fg));
      const family = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      const lh = cs.lineHeight === 'normal' ? 'normal' : (parseFloat(cs.lineHeight) / parseFloat(cs.fontSize)).toFixed(2);
      const e = count(type, `${parseFloat(cs.fontSize)}|${cs.fontWeight}|${family}|${lh}`, 1, { sample: t.slice(0, 40) });
      e.size = parseFloat(cs.fontSize); e.weight = +cs.fontWeight || 400; e.family = family; e.lh = lh;
      if (t.length > 80) lineChars = Math.max(lineChars, Math.round(r.width / (parseFloat(cs.fontSize) * 0.5)));
    }
    if (el.matches(landmarkSel) && landmarks.length < 24) landmarks.push({ el, r, cs });
    const cls = [...el.classList].find(stable);
    if (cls && r.width >= 40 && r.height >= 14 && r.height <= 420) {
      const e = count(comps, el.localName + '.' + CSS.escape(cls), 1, { hs: [], w: r.width, sample: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60) });
      if (e.hs.length < 30) e.hs.push(r.height);
    }
  }
  // Big regions of an app without landmarks (a sidebar, a channel view…).
  const regions = [];
  const walk = (el, depth) => {
    if (depth > 6 || regions.length > 14) return;
    for (const c of el.children) {
      const r = c.getBoundingClientRect();
      if (!visible(r) || skip.has(c.localName)) continue;
      const share = seen(r) / screen;
      const pr = el.getBoundingClientRect();
      if (share > 0.05 && (r.width < pr.width * 0.9 || r.height < pr.height * 0.9)) regions.push(c);
      if (share > 0.05) walk(c, depth + 1);
    }
  };
  walk(document.body, 0);
  const all = [...landmarks.map((l) => l.el), ...regions.filter((e) => !landmarks.some((l) => l.el === e))].slice(0, 24);
  out.landmarks = all.map((el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), bg = rgb(cs.backgroundColor);
    return { sel: path(el), w: r.width, h: r.height, x: r.left, y: r.top,
      pos: ['fixed', 'sticky'].includes(cs.position) ? cs.position : '', bg: bg ? hex(bg) : '' };
  });
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 0; };
  out.components = top(new Map([...comps].filter(([, e]) => e.n >= 3)), 60)
      .map(([sel, e]) => ({ sel, n: e.n, w: e.w, h: median(e.hs), sample: e.sample, score: e.n * Math.sqrt(e.w * median(e.hs)) }))
      .sort((a, b) => b.score - a.score).slice(0, 20).map(({ score, ...c }) => c);
  out.type = top(type, 12).map(([, e]) => ({ size: e.size, weight: e.weight, family: e.family, lh: e.lh, n: e.n, sample: e.sample }));
  const total = Math.max(1, screen);
  out.backgrounds = top(bgs, 10).map(([color, e]) => ({ color, share: Math.min(100, Math.round(e.n / total * 100)) }));
  out.texts = top(texts, 10).map(([color, e]) => ({ color, n: e.n }));
  out.accents = top(accents, 8).map(([color, e]) => ({ color, n: e.n }));
  out.shape = top(radii, 4).map(([r, e]) => `radius ${r} ×${e.n}`).join(', ') + (shadows ? `; ${shadows} elements with a box-shadow` : '; no shadows');
  const rows = out.components[0];
  const bodySize = type.size ? top(type, 1)[0][1].size : parseFloat(getComputedStyle(document.body).fontSize);
  const long = document.querySelectorAll('article p, main p, p').length;
  out.density = { interactive, bodySize, lineChars, rowHeight: rows ? rows.h : undefined,
    kind: interactive > 120 || (rows && rows.n > 15 && rows.h < 64 && long < 8) ? 'a dense app' : long > 6 ? 'a reading page' : 'mixed' };

  // The outline, as before: elements with a little of their text.
  const lines = [];
  let size = 0;
  const outline = (el, depth) => {
    if (size > 28000 || depth > 14 || skip.has(el.localName) || el.id?.startsWith('meridian')) return;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (st.display === 'none' || (r.width < 2 && r.height < 2 && !el.children.length)) return;
    let d = el.localName;
    if (el.id) d += '#' + el.id;
    for (const c of [...el.classList].slice(0, 4)) d += '.' + c;
    for (const a of ['role', 'aria-label', 'data-testid']) {
      const v = el.getAttribute(a);
      if (v) d += `[${a}="${v.slice(0, 40)}"]`;
    }
    d += ` ${Math.round(r.width)}x${Math.round(r.height)}`;
    if (st.position === 'fixed' || st.position === 'sticky') d += ' ' + st.position;
    const t = own(el).slice(0, 80);
    const line = '  '.repeat(depth) + d + (t ? ` "${t}"` : '');
    lines.push(line);
    size += line.length + 1;
    for (const c of el.children) outline(c, depth + 1);
  };
  outline(document.body, 0);
  out.outline = lines.join('\n');
  return out;
})()