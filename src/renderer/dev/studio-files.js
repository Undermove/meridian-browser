/* Meridian Studio — Files, in the panel on the right: the chat's folder as a tree beside the file that
 * is open, to read.
 *
 * The folder is the one the chat works in: its own copy of the project when it has one (chat-copy.js),
 * else the repository. A file opens in a tab: a click shows it in the one passing tab (its name in
 * italics), a double click keeps it. ⌘P (Ctrl+P) finds a file by its name. Text is shown by the
 * Workbench's editor, read-only: colours, line numbers, ⌘F. A click on a line's number, or «Comment»
 * over a selection, leaves a note that goes with the next message, as in Changes. A file named in an
 * answer opens here too.
 */
/* global S, ST, STP, wb, $, esc, icon, toast, basename, loadMonaco, editorThemeName, cssVar, copyOf, stCurrent, stTask, stRender, stShow, stPanel, openFile, StudioTranscript, IS_MAC */
const STF_WORDS = {
  ru: {
    find: 'Найти файл', none: 'Такого файла нет', pick: 'Выбери файл слева', hint: (k) => `или нажми ${k} и начни печатать имя`,
    tree: 'Список файлов', openWb: 'Открыть в Workbench', close: (n) => `Закрыть ${n}`, comment: 'Оставить замечание', line: (a, b) => (a === b ? `Строка ${a}` : `Строки ${a}–${b}`),
    ph: 'Что здесь поправить?', add: 'Добавить к сообщению', cancel: 'Отмена', big: 'Файл слишком большой, чтобы показать его здесь', bin: 'Это двоичный файл', gone: 'Этого файла нет в папке чата',
    copy: 'Копия проекта этого чата', copyGone: 'Копии проекта у этого чата больше нет', copied: 'Скопировано', copyCode: 'Скопировать',
  },
  en: {
    find: 'Find a file', none: 'No file with that name', pick: 'Pick a file on the left', hint: (k) => `or press ${k} and type its name`,
    tree: 'The list of files', openWb: 'Open in Workbench', close: (n) => `Close ${n}`, comment: 'Leave a note', line: (a, b) => (a === b ? `Line ${a}` : `Lines ${a}–${b}`),
    ph: 'What should change here?', add: 'Add to the message', cancel: 'Cancel', big: 'This file is too large to show here', bin: 'This is a binary file', gone: 'This file isn’t in the chat’s folder',
    copy: 'This chat’s copy of the project', copyGone: 'This chat’s copy of the project is gone', copied: 'Copied', copyCode: 'Copy',
  },
  ko: {
    find: '파일 찾기', none: '해당 이름의 파일이 없습니다', pick: '왼쪽에서 파일을 선택하세요', hint: (k) => `또는 ${k}를 누르고 이름을 입력하세요`,
    tree: '파일 목록', openWb: '워크벤치에서 열기', close: (n) => `${n} 닫기`, comment: '메모 남기기', line: (a, b) => (a === b ? `${a}번째 줄` : `${a}–${b}번째 줄`),
    ph: '무엇을 고칠까요?', add: '메시지에 추가', cancel: '취소', big: '여기에 표시하기에는 파일이 너무 큽니다', bin: '바이너리 파일입니다', gone: '이 파일은 채팅 폴더에 없습니다',
    copy: '이 채팅의 프로젝트 사본', copyGone: '이 채팅의 프로젝트 사본이 더 이상 없습니다', copied: '복사됨', copyCode: '복사',
  },
};
const stfw = () => STF_WORDS[ST.lang] || STF_WORDS.en;
const STF_KEY = IS_MAC ? '⌘P' : 'Ctrl+P';
// What is open, folder by folder (`key`: the root and the copy): going to another chat and back finds
// its files as they were.
const STF = { key: '', places: new Map(), query: '', at: 0, ed: null, deco: null, shown: '', note: null, sel: null, seq: 0, side: true };
const stfPlace = () => {
  if (!STF.places.has(STF.key)) STF.places.set(STF.key, { tree: new Map(), open: new Set(), tabs: [], active: '', names: null, bad: false });
  return STF.places.get(STF.key);
};
const stfCopy = () => { const t = stCurrent(); return (t && copyOf(t)?.slug) || ''; };
const stfOpts = () => { const copy = stfCopy(); return copy ? { copy } : {}; };

// ---------------------------------------------------------------- finding a file by its name

// How well `query` fits `path`: 0 = not at all. Its letters in order; better together, at the start of
// a word, and in the file's own name.
function stfScore(path, query) {
  const p = path.toLowerCase();
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return 1;
  const name = p.lastIndexOf('/') + 1;
  const whole = p.indexOf(q, name);
  if (whole >= 0) return 1000 - (whole - name) * 2 - (p.length - name - q.length) - p.length / 100;
  const inPath = p.indexOf(q);
  if (inPath >= 0) return 600 - p.length / 10;
  let from = 0, score = 300, last = -2;
  for (const ch of q) {
    const i = p.indexOf(ch, from);
    if (i < 0) return 0;
    if (i === last + 1) score += 8;
    else if (i === 0 || /[/._-]/.test(p[i - 1])) score += 5;
    else score -= Math.min(6, i - from);
    if (i >= name) score += 2;
    last = i;
    from = i + 1;
  }
  return Math.max(1, score - p.length / 10);
}
const stfFind = (names, query, most = 60) => names.map((n) => [stfScore(n, query), n]).filter((x) => x[0] > 0)
  .sort((a, b) => b[0] - a[0] || a[1].length - b[1].length || (a[1] < b[1] ? -1 : 1)).slice(0, most).map((x) => x[1]);

// Every file's path: git's list (nothing it ignores), or the folder itself where there is no git.
async function stfNames(place) {
  const key = STF.key, opts = stfOpts(), ask = place.ask = (place.ask || 0) + 1;
  let names = null;
  const r = await wb.git(['ls-files', '--cached', '--others', '--exclude-standard', '-z'], opts).catch(() => null);
  if (r?.code === 0 && r.stdout) names = [...new Set(r.stdout.split('\0').filter(Boolean))];
  if (!names?.length) names = (await wb.fileNames(opts).catch(() => null))?.files || [];
  if (place.ask !== ask) return;  // (Asked again meanwhile: the newer list counts.)
  place.names = names;
  if (STF.key === key) stfRender();
}

// ---------------------------------------------------------------- the tree

async function stfLoad(rel) {
  const place = stfPlace(), key = STF.key;
  try { place.tree.set(rel, (await wb.list(rel, { showHidden: false, ...stfOpts() })).entries || []); place.bad = false; } catch { place.tree.set(rel, []); if (!rel) place.bad = true; }
  if (STF.key === key) stfRender();
}
function stfTreeHtml(place) {
  const w = stfw();
  if (place.bad) return `<p class="st-p-none">${esc(stfCopy() ? w.copyGone : w.none)}</p>`;
  if (STF.query) {
    if (!place.names) return '';
    const found = stfFind(place.names, STF.query);
    STF.at = Math.min(STF.at, Math.max(0, found.length - 1));
    return found.map((p, i) => `<button type="button" class="st-fl st-fhit${i === STF.at ? ' on' : ''}" data-ffile="${esc(p)}" title="${esc(p)}">${icon('file', 14)}<span>${esc(basename(p))}<small>${esc(p.slice(0, Math.max(0, p.lastIndexOf('/'))))}</small></span></button>`).join('') || `<p class="st-p-hint">${esc(w.none)}</p>`;
  }
  const rows = (rel, depth) => (place.tree.get(rel) || []).map((e) => {
    const path = rel ? `${rel}/${e.name}` : e.name;
    const dir = e.type === 'dir' && !e.outside;
    const open = dir && place.open.has(path);
    return `<button type="button" class="st-fl${path === place.active ? ' on' : ''}" style="--d:${depth}" ${dir ? `data-fdir="${esc(path)}" aria-expanded="${open}"` : `data-ffile="${esc(path)}"`} title="${esc(path)}">${dir ? `<i class="st-f-ar">${icon('chevronRight', 11)}</i>` : '<i class="st-f-ar"></i>'}${icon(dir ? 'folder' : 'file', 14)}<span>${esc(e.name)}</span></button>${open ? rows(path, depth + 1) : ''}`;
  }).join('');
  return rows('', 0);
}
// The folders above a file, open in the tree.
function stfReveal(place, rel) {
  const parts = rel.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const dir = parts.slice(0, i).join('/');
    place.open.add(dir);
    if (!place.tree.has(dir)) stfLoad(dir);
  }
}

// ---------------------------------------------------------------- a file

const STF_IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
async function stfOpen(rel, { keep = false, line = 0 } = {}) {
  const place = stfPlace(), key = STF.key, opts = stfOpts();
  let tab = place.tabs.find((x) => x.rel === rel);
  if (!tab) {
    tab = { rel, keep, state: 'load', text: '', image: '', view: null };
    const passing = place.tabs.findIndex((x) => !x.keep);
    if (passing >= 0 && !keep) place.tabs.splice(passing, 1, tab); else place.tabs.push(tab);
  }
  if (keep) tab.keep = true;
  stfLeave();
  place.active = rel;
  STF.note = null;
  if (line) tab.goto = line;
  stfReveal(place, rel);
  stfRender();
  await stfRead(tab, opts);
  if (STF.key === key && place.active === rel) stfRender();
}
async function stfRead(tab, opts) {
  try {
    if (STF_IMAGE.test(tab.rel)) {
      const i = await wb.readImage(tab.rel, opts);
      Object.assign(tab, { state: 'image', image: `data:${i.type};base64,${i.base64}` });
      return;
    }
    const f = await wb.read(tab.rel, opts);
    if (f.tooLarge) tab.state = 'big';
    else if (f.binary) tab.state = 'bin';
    else Object.assign(tab, { state: 'text', text: String(f.content ?? ''), mtimeMs: f.mtimeMs });
  } catch { tab.state = 'gone'; }
}
// The place in the file on screen, kept for coming back to it.
function stfLeave() {
  const tab = STF.places.get(STF.key)?.tabs.find((x) => x.rel === STF.shownRel);
  if (tab && STF.ed?.getModel()) tab.view = STF.ed.saveViewState();
}
function stfClose(rel) {
  const place = stfPlace();
  const i = place.tabs.findIndex((x) => x.rel === rel);
  if (i < 0) return;
  place.tabs.splice(i, 1);
  STF.note = null;
  if (place.active === rel) place.active = (place.tabs[i] || place.tabs[i - 1])?.rel || '';
  stfRender();
}

// The editor, once; the text of the tab on screen in it.
async function stfText(tab) {
  const n = ++STF.seq;
  const sig = `${STF.key}|${tab.rel}|${tab.mtimeMs}|${tab.text.length}`;
  if (STF.shown !== sig) {
    const monaco = await loadMonaco().catch(() => null);
    if (n !== STF.seq || !monaco) return;
    const host = $('#st-f-editor');
    if (!STF.ed) {
      STF.ed = monaco.editor.create(host, {
        model: null, readOnly: true, domReadOnly: true, automaticLayout: true, theme: editorThemeName(), fontFamily: cssVar('--mono'), fontSize: 12.5, lineHeight: 20,
        minimap: { enabled: false }, scrollBeyondLastLine: false, padding: { top: 8 }, glyphMargin: false, folding: true, renderLineHighlight: 'none', contextmenu: false,
        occurrencesHighlight: 'off', wordWrap: 'off', lineNumbersMinChars: 4, fixedOverflowWidgets: true, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      });
      STF.deco = STF.ed.createDecorationsCollection();
      STF.ed.onMouseDown((e) => {
        if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS || !e.target.position) return;
        const line = e.target.position.lineNumber;
        const from = e.event.shiftKey && STF.note ? STF.note.from : line;
        stfNote(Math.min(from, line), Math.max(from, line));
      });
      STF.ed.onDidChangeCursorSelection(() => stfSelection());
    }
    const old = STF.ed.getModel();
    STF.ed.setModel(monaco.editor.createModel(tab.text, undefined, monaco.Uri.from({ scheme: 'studio-file', path: `/${n}/${tab.rel}` })));
    old?.dispose();
    STF.shown = sig;
    STF.shownRel = tab.rel;
    if (tab.view) STF.ed.restoreViewState(tab.view);
  }
  if (tab.goto) { STF.ed.revealLineInCenter(tab.goto); STF.ed.setPosition({ lineNumber: tab.goto, column: 1 }); stfMark(tab.goto, tab.goto); tab.goto = 0; }
  else stfMark(STF.note?.from, STF.note?.to);
}
function stfMark(from, to) {
  STF.deco?.set(from ? [{ range: { startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: 1 }, options: { isWholeLine: true, className: 'st-f-mark' } }] : []);
}

// ---------------------------------------------------------------- a note on its lines

// «Comment» shows while something is selected.
function stfSelection() {
  const s = STF.ed?.getSelection();
  STF.sel = s && !s.isEmpty() ? { from: s.startLineNumber, to: s.endColumn === 1 && s.endLineNumber > s.startLineNumber ? s.endLineNumber - 1 : s.endLineNumber } : null;
  const b = $('#st-f-comment');
  if (b) b.hidden = !STF.sel || !!STF.note;
}
function stfNote(from, to) {
  const typed = $('#st-f-note textarea')?.value || '';
  STF.note = { from, to, typed };
  stfRender();
  $('#st-f-note textarea')?.focus({ preventScroll: true });
}
function stfNoteAdd() {
  const text = $('#st-f-note textarea').value.trim();
  const place = stfPlace(), n = STF.note, m = STF.ed?.getModel();
  if (!text || !n || !m) return;
  stNotePut({ path: place.active, line: n.from === n.to ? n.from : `${n.from}-${n.to}`, code: m.getLineContent(n.from).trim().slice(0, 160), text });
  STF.note = null;
  STF.sel = null;
  STF.ed.setSelection({ startLineNumber: n.from, startColumn: 1, endLineNumber: n.from, endColumn: 1 });
  stRender();
  $('#st-input').focus({ preventScroll: true });
}

// ---------------------------------------------------------------- on screen

const stfSet = (el, html) => { if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
function stfHtml() {
  const w = stfw();
  return `<div class="st-fp" id="st-files" hidden>
      <div class="st-f-side"><label class="st-f-find">${icon('search', 13)}<input id="st-f-find" type="text" spellcheck="false" autocomplete="off" placeholder="${esc(w.find)}" aria-label="${esc(w.find)}"><kbd>${STF_KEY}</kbd></label>
        <p class="st-f-copy" id="st-f-copy" hidden></p><div class="st-files-tree" id="st-f-tree"></div></div>
      <div class="st-f-view">
        <div class="st-f-tabs"><button type="button" class="st-link" id="st-f-side" title="${esc(w.tree)}" aria-label="${esc(w.tree)}">${icon('sidebar', 14)}</button><div class="st-f-tablist" id="st-f-tablist" role="tablist"></div>
          <button type="button" class="st-link" id="st-f-wb" title="${esc(w.openWb)}" aria-label="${esc(w.openWb)}" hidden>${icon('code', 14)}</button></div>
        <div class="st-f-path" id="st-f-path"></div>
        <div class="st-f-body"><div id="st-f-editor"></div><div id="st-f-other"></div><button type="button" class="st-btn" id="st-f-comment" hidden>${icon('chat', 13)}<span>${esc(w.comment)}</span></button></div>
        <form class="st-f-note" id="st-f-note" hidden></form>
      </div></div>`;
}
// The folder of the chat on screen.
function stfSync() {
  const key = `${S.project?.root || ''}|${stfCopy()}`;
  if (STF.key === key) return;
  stfLeave();
  Object.assign(STF, { key, note: null, query: '' });
  $('#st-f-find').value = '';
}
function stfRender() {
  const el = $('#st-files');
  if (!el || el.hidden) return;
  const w = stfw();
  stfSync();
  const place = stfPlace();
  if (place.stale) stfRefresh();
  if (!place.tree.has('')) { place.tree.set('', []); stfLoad(''); }
  if (STF.query && !place.names) { place.names = []; stfNames(place); }
  const tab = place.tabs.find((x) => x.rel === place.active);
  el.classList.toggle('st-f-open', !!tab);
  el.classList.toggle('st-f-noside', !!tab && !STF.side);
  const copy = $('#st-f-copy');
  copy.hidden = !stfCopy();
  copy.textContent = w.copy;
  stfSet($('#st-f-tree'), stfTreeHtml(place));
  stfSet($('#st-f-tablist'), place.tabs.map((x) => `<span class="st-f-tab${x === tab ? ' on' : ''}${x.keep ? '' : ' passing'}" title="${esc(x.rel)}"><button type="button" role="tab" aria-selected="${x === tab}" data-ftab="${esc(x.rel)}">${esc(basename(x.rel))}</button><button type="button" data-fclose="${esc(x.rel)}" aria-label="${esc(w.close(basename(x.rel)))}">${icon('x', 11)}</button></span>`).join(''));
  $('#st-f-path').textContent = tab ? tab.rel.split('/').join(' › ') : '';
  // (The Workbench shows the project's own files, not a copy's.)
  $('#st-f-wb').hidden = !tab || !!stfCopy();
  const text = tab?.state === 'text';
  $('#st-f-editor').hidden = !text;
  const other = $('#st-f-other');
  other.hidden = text;
  stfSet(other, !tab ? `<p class="st-p-none">${esc(w.pick)}<br><small>${esc(w.hint(STF_KEY))}</small></p>`
    : tab.state === 'image' ? `<div class="st-f-img"><img src="${esc(tab.image)}" alt="${esc(basename(tab.rel))}"></div>`
      : w[tab.state] ? `<p class="st-p-none">${esc(w[tab.state])}</p>` : '');
  const form = $('#st-f-note');
  const n = text ? STF.note : null;
  form.hidden = !n;
  if (n) {
    const typed = form.querySelector('textarea')?.value ?? n.typed;
    stfSet(form, `<b>${esc(w.line(n.from, n.to))}</b><textarea rows="2" placeholder="${esc(w.ph)}" aria-label="${esc(w.ph)}"></textarea><div><button type="button" class="st-btn" data-fncancel>${esc(w.cancel)}</button><button type="submit" class="st-btn primary">${esc(w.add)}</button></div>`);
    const area = form.querySelector('textarea');
    if (!area.value && typed) area.value = typed;
  } else { form.innerHTML = ''; form.dataset.html = ''; }
  $('#st-f-comment').hidden = !text || !STF.sel || !!n;
  if (text) stfText(tab); else { STF.seq++; STF.shown = ''; STF.shownRel = ''; }
}

// Opens a file named anywhere in the chat: a path in the project or in the chat's copy, maybe «:12».
async function stfGo(path, line = 0) {
  const t = stCurrent();
  const c = t && copyOf(t);
  const root = t?.root || S.project?.root || '';
  let rel = String(path).replace(/\\/g, '/').replace(/^\.\//, '');
  const inside = (c && StudioTranscript.inside(rel, `${root}.chats/${c.slug}`)) || StudioTranscript.inside(rel, root);
  if (inside) rel = inside;
  stPanel('files');
  stfSync();
  const place = stfPlace();
  if (!/^(\/|[A-Za-z]:|~)/.test(rel)) {
    // Named by its end only («app.js»): the one file that ends so.
    if (!place.names?.length) await stfNames(place);
    if (place.names?.length && !place.names.includes(rel)) { const like = place.names.filter((n) => n.endsWith(`/${rel}`)); if (like.length) rel = like.sort((a, b) => a.length - b.length)[0]; }
  }
  await stfOpen(rel, { line });
}

function stfFindOpen() {
  STF.side = true;
  if (STP.tab !== 'files') stPanel('files');
  stfRender();
  const place = stfPlace();
  stfNames(place);  // (New files since the last time.)
  const el = $('#st-files');
  el.classList.add('st-f-finding');
  $('#st-f-find').focus();
  $('#st-f-find').select();
}

function stfBuild(el) {
  const box = $('#st-files', el);
  const find = $('#st-f-find', el);
  find.addEventListener('input', () => { STF.query = find.value.trim(); STF.at = 0; stfRender(); });
  const done = () => { STF.query = ''; find.value = ''; box.classList.remove('st-f-finding'); };
  find.addEventListener('focus', () => box.classList.add('st-f-finding'));
  find.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const hits = [...box.querySelectorAll('.st-fhit')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!hits.length) return;
      e.preventDefault();
      STF.at = (STF.at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
      stfRender();
      box.querySelector('.st-fhit.on')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = hits[STF.at];
      if (hit) { const rel = hit.dataset.ffile; done(); stfOpen(rel, { keep: true }); STF.ed?.focus(); }
    } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); stfRender(); $('#st-input').focus({ preventScroll: true }); }
  });
  box.addEventListener('click', (e) => {
    const at = (name) => e.target.closest(`[data-${name}]`)?.dataset[name];
    if (at('fclose')) return stfClose(at('fclose'));
    if (at('ftab')) return stfOpen(at('ftab'));
    if (at('ffile')) { const rel = at('ffile'); done(); return stfOpen(rel); }
    if (e.target.closest('#st-f-side')) { STF.side = !STF.side; box.classList.toggle('st-f-finding', STF.side); return stfRender(); }
    if (e.target.closest('#st-f-wb')) { const rel = stfPlace().active; stShow('workbench'); return openFile(rel, { focus: true }); }
    if (e.target.closest('#st-f-comment')) return STF.sel && stfNote(STF.sel.from, STF.sel.to);
    if (e.target.closest('[data-fncancel]')) { STF.note = null; return stfRender(); }
    const dir = at('fdir');
    if (!dir) return;
    const place = stfPlace();
    if (!place.open.delete(dir)) { place.open.add(dir); if (!place.tree.has(dir)) stfLoad(dir); }
    stfRender();
  });
  box.addEventListener('dblclick', (e) => {
    const rel = (e.target.closest('[data-ftab]') || e.target.closest('[data-ffile]'))?.dataset;
    if (rel) stfOpen(rel.ftab || rel.ffile, { keep: true });
  });
  $('#st-f-note', el).addEventListener('submit', (e) => { e.preventDefault(); stfNoteAdd(); });
  $('#st-f-note', el).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); stfNoteAdd(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); STF.note = null; stfRender(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || e.code !== 'KeyP' || !(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || !S.project) return;
    e.preventDefault();
    stfFindOpen();
  });
  // Agents write files: the folders on screen and the file being read follow.
  let soon = 0;
  const again = () => {
    clearTimeout(soon);
    soon = setTimeout(async () => {
      if (!ST.on || ST.view !== 'studio' || STP.tab !== 'files' || document.hidden) { for (const p of STF.places.values()) p.stale = true; return; }
      await stfRefresh();
    }, 400);
  };
  wb.onFsChange?.(again);
  STF.changed = again;
}
async function stfRefresh() {
  const place = stfPlace(), key = STF.key, opts = stfOpts();
  place.stale = false;
  if (STF.query) stfNames(place);  // (A file made while it is looked for.)
  await Promise.all(['', ...place.open].filter((d) => place.tree.has(d)).map(async (d) => {
    try { const r = await wb.list(d, { showHidden: false, ...opts }); place.tree.set(d, r.entries || []); } catch { place.tree.delete(d); place.open.delete(d); }
  }));
  const tab = place.tabs.find((x) => x.rel === place.active);
  if (tab) { if (STF.key === key) stfLeave(); await stfRead(tab, opts); }
  if (STF.key === key) stfRender();
}
