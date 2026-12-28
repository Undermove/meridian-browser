/* Meridian Studio — «@» in the message box: a file or a folder of the chat's own folder, found by its
 * name, put into the message as «@path» (the agents read it so; with spaces, in quotes).
 */
/* global S, STF, $, esc, icon, basename, stfFind, stfNames, stfPlace, stfRender, stfCopy, stGrow, stRenderSend, stCurrent */
const STN = { from: -1, at: 0, hits: [], shut: '', key: '' };
const STN_LABEL = { ru: 'Файлы и папки', en: 'Files and folders', ko: '파일과 폴더' };

// The «@…» the cursor stands in: { from, query }, or null. (Not in the middle of a word: an e-mail.)
function stnAt(value, caret) {
  const m = /(?:^|[\s(])@([^\s@"]*)$/.exec(value.slice(0, caret));
  return m ? { from: caret - m[1].length - 1, query: m[1] } : null;
}
// Files and the folders above them (a folder ends with «/»).
function stnNames(names) {
  const dirs = new Set();
  for (const n of names) for (let i = n.indexOf('/'); i > 0; i = n.indexOf('/', i + 1)) dirs.add(n.slice(0, i + 1));
  return [...dirs, ...names];
}
const stnShut = () => { STN.from = -1; STN.hits = []; const el = $('#st-mention'); if (el) el.hidden = true; };

async function stnLook() {
  const input = $('#st-input'), box = $('#st-mention');
  const at = S.project && document.activeElement === input && input.selectionStart === input.selectionEnd ? stnAt(input.value, input.selectionStart) : null;
  if (!at || STN.shut === `${at.from}`) { if (!at) STN.shut = ''; return stnShut(); }
  // The names are those of Files; asked again at each new «@» (agents add files).
  const key = `${S.project.root}|${stfCopy()}`;
  if (STF.key !== key) { STF.key = key; STF.note = null; }
  const place = stfPlace();
  const fresh = STN.from !== at.from || STN.key !== key;
  STN.key = key;
  if (fresh) { STN.at = 0; const asked = stfNames(place); if (!place.names?.length) { await asked; return stnLook(); } asked.then(() => STN.from >= 0 && stnLook()); }
  if (at.query !== STN.query) STN.at = 0;
  STN.from = at.from;
  STN.query = at.query;
  STN.hits = stfFind(stnNames(place.names || []), at.query, 8);
  if (!STN.hits.length) { box.hidden = true; return; }
  STN.at = Math.min(STN.at, STN.hits.length - 1);
  const html = STN.hits.map((p, i) => {
    const dir = p.endsWith('/'), path = dir ? p.slice(0, -1) : p;
    return `<button type="button" role="option" aria-selected="${i === STN.at}" class="st-fl${i === STN.at ? ' on' : ''}" data-mention="${esc(p)}">${icon(dir ? 'folder' : 'file', 14)}<span>${esc(basename(path))}<small>${esc(path.slice(0, Math.max(0, path.lastIndexOf('/'))))}</small></span></button>`;
  }).join('');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  box.hidden = false;
}
function stnPut(path) {
  const input = $('#st-input');
  const text = /\s/.test(path) ? `@"${path}" ` : `@${path} `;
  input.focus({ preventScroll: true });
  input.setSelectionRange(STN.from, input.selectionStart);
  // (Typed in, so ⌘Z takes it back.)
  if (!document.execCommand('insertText', false, text)) input.setRangeText(text, STN.from, input.selectionEnd, 'end');
  stnShut();
  stGrow();
  stRenderSend(stCurrent());
}
// The keys of the open list; true when it took the key.
function stnKey(e) {
  if (STN.from < 0 || $('#st-mention').hidden || e.isComposing) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { STN.at = (STN.at + (e.key === 'ArrowDown' ? 1 : STN.hits.length - 1)) % STN.hits.length; stnLook(); }
  else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') stnPut(STN.hits[STN.at]);
  else if (e.key === 'Escape') { STN.shut = `${STN.from}`; stnShut(); }
  else return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}
function stnBuild(el, lang) {
  const input = $('#st-input', el), box = $('#st-mention', el);
  box.setAttribute('aria-label', STN_LABEL[lang] || STN_LABEL.en);
  input.addEventListener('input', stnLook);
  input.addEventListener('click', stnLook);
  input.addEventListener('blur', stnShut);
  // (Before the box's own Enter: in the capture phase, on the form.)
  $('#st-form', el).addEventListener('keydown', (e) => { if (e.target === input) stnKey(e); }, true);
  box.addEventListener('mousedown', (e) => { e.preventDefault(); const b = e.target.closest('[data-mention]'); if (b) stnPut(b.dataset.mention); });
}
