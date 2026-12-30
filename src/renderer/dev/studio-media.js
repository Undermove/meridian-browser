/* Meridian Studio — pictures in an answer: a line «![what it is](file)» is the picture itself, several
 * in a row are one frame with arrows (before / after). Only files of the project, of the chat's own copy
 * or of the temp folder (videos too: the first frame here, played in the viewer); a picture on the internet stays a link: loading it would tell its server that
 * the chat is read. The frame has its height from the start, so the feed doesn't move when one loads.
 */
/* global ST, S, wb, esc, icon, basename, StudioTranscript, copyOf, stCurrent, stRender, stViewerOpen */
const STPIC_WORDS = {
  ru: { of: (i, n) => `${i} из ${n}`, prev: 'Предыдущая картинка', next: 'Следующая картинка', open: (x) => `Открыть картинку: ${x}`, group: (n) => `Картинки: ${n}`, slides: 'карусель', gone: (x) => `${STI_VIDEO.test(x) ? 'Видео не открылось' : 'Картинка не открылась'}: ${x}`, play: (x) => `Смотреть видео: ${x}`, video: 'Видео' },
  en: { of: (i, n) => `${i} of ${n}`, prev: 'Previous picture', next: 'Next picture', open: (x) => `Open the picture: ${x}`, group: (n) => `Pictures: ${n}`, slides: 'carousel', gone: (x) => `The ${STI_VIDEO.test(x) ? 'video' : 'picture'} didn’t open: ${x}`, play: (x) => `Play the video: ${x}`, video: 'Video' },
  ko: { of: (i, n) => `${n}개 중 ${i}`, prev: '이전 이미지', next: '다음 이미지', open: (x) => `이미지 열기: ${x}`, group: (n) => `이미지 ${n}개`, slides: '캐러셀', gone: (x) => `${STI_VIDEO.test(x) ? '동영상을' : '이미지를'} 열지 못했습니다: ${x}`, play: (x) => `동영상 재생: ${x}`, video: '동영상' },
};
const stpicw = () => STPIC_WORDS[ST.lang] || STPIC_WORDS.en;
// Read pictures by «copy|path» ({state, src}), small enough for the feed; the oldest go first.
const STPIC = { pics: new Map(), at: new Map(), busy: 0, queue: [], seen: null };
const STI_KEEP = 60;
const STI_VIDEO = /\.(?:webm|mp4|m4v|mov)$/i;

// The pictures a line is made of, [{alt, to}]; null when there is anything else on it.
function stPicLine(line) {
  const one = /\s*!\[([^\]\n]{0,300})\]\((?:<([^<>\n]{1,600})>|([^()\s]{1,600}))(?:\s+"[^"\n]*")?\)\s*/y;
  const out = [];
  for (let at = 0; at < line.length; at = one.lastIndex) {
    one.lastIndex = at;
    const m = one.exec(line);
    if (!m) return null;
    out.push({ alt: m[1].trim(), to: m[2] || m[3] });
  }
  return out.length ? out : null;
}

// Where a picture is read from: a path in the project (or the chat's copy), or a temp file's own one;
// '' for an address, another kind of file, or a place outside.
function stPicPath(to, root, copyRoot) {
  let p = String(to);
  try { p = decodeURIComponent(p); } catch {}
  p = p.replace(/\\/g, '/').replace(/^file:\/\/(?=\/)/i, '');
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f|]/.test(p) || /^\/\//.test(p) || (/^[a-z][a-z0-9+.-]*:/i.test(p) && !/^[a-z]:\//i.test(p))) return '';
  if (!/\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(p) && !STI_VIDEO.test(p)) return '';
  const abs = /^(\/|[a-z]:\/)/i.exec(p)?.[0] || '';
  const parts = [];
  for (const x of p.slice(abs.length).split('/')) {
    if (!x || x === '.') continue;
    if (x !== '..') parts.push(x);
    else if (!parts.length) return '';
    else parts.pop();
  }
  p = abs + parts.join('/');
  if (!abs) return parts[0] === '~' ? '' : p;
  const inside = (copyRoot && StudioTranscript.inside(p, copyRoot)) || (root && StudioTranscript.inside(p, root));
  if (inside) return inside;
  // (Never the person's own folders: macOS would ask them about Desktop or Documents for a line of text.)
  return /^\/(?:private\/)?(?:tmp|var\/folders)\//.test(p) && !/\.(?:svg|avif|bmp)$/i.test(p) ? p : '';
}

// A picture line of the chat on screen, drawn; what can't be shown is left to `other` (a link).
function stPicsHtml(list, other) {
  const t = stCurrent(), c = t && copyOf(t), root = t?.root || S.project?.root || '';
  const found = [];
  let rest = '';
  for (const x of list) {
    const path = stPicPath(x.to, root, c ? `${root}.chats/${c.slug}` : '');
    if (path) found.push({ alt: x.alt, name: basename(path), key: `${c?.slug || ''}|${path}` });
    else rest += other(x);
  }
  if (!found.length) return rest;
  const w = stpicw(), n = found.length, id = found.map((x) => x.key).join('\n');
  const i = Math.min(STPIC.at.get(id) || 0, n - 1), x = found[i], pic = STPIC.pics.get(x.key);
  const wait = found.some((y) => !STPIC.pics.has(y.key)) ? ' data-picwait' : '';
  const said = x.alt || x.name;
  if (n === 1 && pic?.state === 'gone') return `<p class="st-pic-none">${esc(w.gone(x.name))}</p>${rest}`;
  const arrow = (d) => `<button type="button" class="st-pic-go ${d < 0 ? 'prev' : 'next'}" data-picgo="${d}" title="${esc(d < 0 ? w.prev : w.next)}" aria-label="${esc(d < 0 ? w.prev : w.next)}">${icon(d < 0 ? 'chevronLeft' : 'chevronRight', 18)}</button>`;
  return `<figure class="st-pics" data-pics="${esc(id)}"${wait}${n > 1 ? ` role="group" aria-roledescription="${esc(w.slides)}" aria-label="${esc(w.group(n))}"` : ''}>
    <div class="st-pic-f">${pic?.state === 'gone' ? `<span class="st-pic-none">${esc(w.gone(x.name))}</span>` : `<button type="button" class="st-pic" data-picopen="${esc(x.key)}" title="${esc(x.name)}" aria-label="${esc(STI_VIDEO.test(x.name) ? w.play(said) : w.open(said))}">${STI_VIDEO.test(x.name) ? `<span class="st-pic-play" aria-hidden="true"></span>` : ''}<img alt="" data-picsrc="${esc(x.key)}"></button>`}${n > 1 ? arrow(-1) + arrow(1) : ''}</div>
    <figcaption${n > 1 ? ' aria-live="polite"' : ''}><span>${esc(said)}</span>${n > 1 ? `<small>${esc(w.of(i + 1, n))}</small>` : ''}</figcaption></figure>${rest}`;
}

// After a redraw: pictures already read are put in, others are read when they come near the screen.
function stPicsFill(root) {
  for (const img of root.querySelectorAll('img[data-picsrc]:not([src])')) {
    const pic = STPIC.pics.get(img.dataset.picsrc);
    if (pic?.src) img.src = pic.src;
  }
  for (const f of root.querySelectorAll('[data-picwait]')) {
    STPIC.seen ||= new IntersectionObserver((all) => {
      for (const e of all) if (e.isIntersecting) { STPIC.seen.unobserve(e.target); STPIC.queue.push(...e.target.dataset.pics.split('\n')); }
      stPicsRead();
    }, { rootMargin: '300px' });
    STPIC.seen.observe(f);
  }
}
async function stPicData(key) {
  const cut = key.indexOf('|'), copy = key.slice(0, cut), path = key.slice(cut + 1);
  if (/^(\/|[a-z]:\/)/i.test(path)) { const i = await wb.termImage(path); return `data:${i.mime};base64,${i.data}`; }
  const i = await wb.readImage(path, copy ? { copy } : {});
  return `data:${i.type};base64,${i.base64}`;
}
async function stVideoUrl(key) {
  const cut = key.indexOf('|'), copy = key.slice(0, cut);
  return (await wb.videoOpen(key.slice(cut + 1), copy ? { copy } : {})).url;
}
// A video's first frame, as a picture; nothing plays.
async function stVideoFrame(url, again = true) {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  try {
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; setTimeout(() => no('slow'), 15000); v.src = url; });
    const scale = Math.min(1, 1520 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(v.videoWidth * scale));
    c.height = Math.max(1, Math.round(v.videoHeight * scale));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.88);
  } catch (err) {
    // (A busy computer: once more before «gone».)
    if (err === 'slow' && again) return await stVideoFrame(url, false);
    throw err;
  } finally { v.removeAttribute('src'); v.load(); }
}
// The viewer's video: plays when the person opened it, with the usual controls.
async function stVideoShow(box, key) {
  const url = await stVideoUrl(key), v = document.createElement('video');
  v.controls = true;
  v.playsInline = true;
  v.onerror = () => { box.textContent = stpicw().gone(basename(key)); };
  v.src = url;
  box.replaceChildren(v);
  v.play().catch(() => {});
}
// Two at a time.
async function stPicsRead() {
  while (STPIC.busy < 2 && STPIC.queue.length) {
    const key = STPIC.queue.shift();
    if (STPIC.pics.has(key)) continue;
    STPIC.pics.set(key, { state: 'load' });
    while (STPIC.pics.size > STI_KEEP) STPIC.pics.delete(STPIC.pics.keys().next().value);
    STPIC.busy++;
    (async () => {
      let pic = { state: 'gone' };
      try { pic = { state: 'ok', src: STI_VIDEO.test(key) ? await stVideoFrame(await stVideoUrl(key)) : await stPicSmall(await stPicData(key)) }; } catch {}
      STPIC.pics.set(key, pic);
      STPIC.busy--;
      stRender();
      stPicsRead();
    })();
  }
}
async function stPicSmall(src) {
  const full = new Image();
  full.src = src;
  await full.decode();
  // (One that moves, or is small already, as it is.)
  const scale = 1520 / Math.max(full.naturalWidth, full.naturalHeight);
  if (scale >= 1 || src.startsWith('data:image/gif')) return src;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(full.naturalWidth * scale));
  c.height = Math.max(1, Math.round(full.naturalHeight * scale));
  c.getContext('2d').drawImage(full, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.88);
}

function stPicGo(figure, by) {
  const id = figure.dataset.pics, n = id.split('\n').length;
  STPIC.at.set(id, ((STPIC.at.get(id) || 0) + by + n) % n);
  stRender();
}
function stPicClick(e) {
  const go = e.target.closest('[data-picgo]');
  if (go) { stPicGo(go.closest('.st-pics'), Number(go.dataset.picgo)); return true; }
  const open = e.target.closest('[data-picopen]');
  if (open) stViewerOpen({ kind: 'pic', key: open.dataset.picopen });
  return !!open;
}
function stPicKey(e) {
  const f = e.target.closest?.('.st-pics');
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!f || !by || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !f.querySelector('[data-picgo]')) return;
  e.preventDefault();
  e.stopPropagation();
  stPicGo(f, by);
}
// Called before a redraw: gives what puts the keyboard back on the same button of the same frame.
function stPicFocus(feed) {
  const b = document.activeElement, f = b?.closest?.('.st-pics');
  if (!f || !feed.contains(f)) return null;
  // (The ring comes back only if it was there: not after a click.)
  const id = f.dataset.pics, by = b.dataset.picgo, focusVisible = b.matches(':focus-visible');
  return () => {
    if (b.isConnected) return;
    const now = [...feed.querySelectorAll('.st-pics')].find((x) => x.dataset.pics === id);
    (now?.querySelector(by ? `[data-picgo="${by}"]` : '.st-pic') || now?.querySelector('.st-pic-go'))?.focus({ preventScroll: true, focusVisible });
  };
}
