/* Meridian Studio — the panel on the right of a chat: Changes, Site, Files, Terminal. Closed until
 * the person opens it.
 *
 * Changes: the files this chat wrote, against the last commit (git), or as the chat's own edits where
 * there is no git or the edit is committed already. A click on a line leaves a note; the notes go
 * with the next message. Site is studio.js's result (#st-result) and its tools. Files: the
 * repository's, to read. Terminal: what the agent's terminal shows, as it is.
 */
const STP_WORDS = {
  ru: {
    tabs: { diff: 'Правки', site: 'Сайт', files: 'Файлы', term: 'Терминал' }, open: 'Открыть панель', close: 'Закрыть панель',
    changed: (n) => `Изменено файлов: ${n}`, look: 'Посмотреть', openSite: 'Открыть сайт', noDiff: 'Этот чат пока не менял файлы.', noSite: 'Сайта у этого чата пока нет. Попроси агента запустить проект или открыть страницу.',
    against: 'По сравнению с последним коммитом', asEdited: 'Правки этого чата', noteHint: 'Нажми на строку, чтобы оставить замечание', notePh: 'Что здесь поправить?', noteAdd: 'Добавить к сообщению', cancel: 'Отмена',
    noteDrop: 'Убрать замечание', cut: 'Показаны не все строки', back: 'К списку файлов', noText: 'Этот файл нельзя показать как текст', openWb: 'Открыть в Workbench', noTerm: 'Выбери чат, чтобы увидеть его терминал.',
    worked: (d) => `Работал ${d}`, working: 'Работает', steps: (n) => `Шагов: ${n}`, showTerm: 'Показать терминал', dur: (s) => (s < 60 ? `${s} с` : s < 3600 ? `${Math.floor(s / 60)} мин${s % 60 ? ` ${s % 60} с` : ''}` : `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин`),
    notes: 'Замечания к коду:', binary: 'Двоичный файл',
  },
  en: {
    tabs: { diff: 'Changes', site: 'Site', files: 'Files', term: 'Terminal' }, open: 'Open the panel', close: 'Close the panel',
    changed: (n) => `Files changed: ${n}`, look: 'Review', openSite: 'Open the site', noDiff: 'This chat hasn’t changed any files yet.', noSite: 'This chat has no site yet. Ask the agent to run the project or open a page.',
    against: 'Compared with the last commit', asEdited: 'This chat’s edits', noteHint: 'Click a line to leave a note', notePh: 'What should change here?', noteAdd: 'Add to the message', cancel: 'Cancel',
    noteDrop: 'Remove the note', cut: 'Not all lines are shown', back: 'Back to the files', noText: 'This file can’t be shown as text', openWb: 'Open in Workbench', noTerm: 'Pick a chat to see its terminal.',
    worked: (d) => `Worked for ${d}`, working: 'Working', steps: (n) => `Steps: ${n}`, showTerm: 'Show the terminal', dur: (s) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ''}` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`),
    notes: 'Notes on the code:', binary: 'Binary file',
  },
  ko: {
    tabs: { diff: '변경 사항', site: '사이트', files: '파일', term: '터미널' }, open: '패널 열기', close: '패널 닫기',
    changed: (n) => `변경된 파일: ${n}개`, look: '검토', openSite: '사이트 열기', noDiff: '이 채팅에서 변경한 파일이 아직 없습니다.', noSite: '이 채팅에는 아직 사이트가 없습니다. 에이전트에게 프로젝트를 실행하거나 페이지를 열어 달라고 하세요.',
    against: '마지막 커밋과 비교', asEdited: '이 채팅의 변경 사항', noteHint: '줄을 클릭해 메모를 남기세요', notePh: '무엇을 고칠까요?', noteAdd: '메시지에 추가', cancel: '취소',
    noteDrop: '메모 삭제', cut: '일부 줄만 표시됩니다', back: '파일 목록으로', noText: '텍스트로 표시할 수 없는 파일입니다', openWb: '워크벤치에서 열기', noTerm: '터미널을 보려면 채팅을 선택하세요.',
    worked: (d) => `${d} 동안 작업함`, working: '작업 중', steps: (n) => `단계: ${n}개`, showTerm: '터미널 보기', dur: (s) => (s < 60 ? `${s}초` : s < 3600 ? `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}` : `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`),
    notes: '코드 메모:', binary: '바이너리 파일',
  },
};
const stpw = () => STP_WORDS[ST.lang] || STP_WORDS.en;
const STP = { tab: '', tree: new Map(), root: '', file: null, line: null };
const STP_TABS = ['diff', 'site', 'files', 'term'];
const STP_LINES = 1500;

function stPanel(tab) {
  STP.tab = tab;
  STP.line = null;
  if (ST.el) { ST.el.classList.toggle('st-panel-open', !!tab); stColumnsFit(); }
  stRender();
}
// Another chat: the panel stays as it is, a note being written goes.
function stPanelSwitched() { STP.line = null; }

// ---------------------------------------------------------------- changes

// `git diff` into files: { path, add, del, lines: [mark, new line number, text] }.
function stParseDiff(text) {
  const out = [];
  let f = null, n = 0, body = false;
  for (const l of String(text || '').split('\n')) {
    if (l.startsWith('diff --git ')) { f = { path: '', add: 0, del: 0, lines: [], cut: false, binary: false }; out.push(f); body = false; continue; }
    if (!f) continue;
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) { n = Number(h[1]); body = true; if (f.lines.length) f.lines.push(['@', 0, '']); continue; }
    if (!body) {
      // (A deleted file has its name only on the «---» line.)
      const name = /^(?:---|\+\+\+) (?:"?[ab]\/)?(.+?)"?\t?$/.exec(l);
      if (name && name[1] !== '/dev/null') f.path = name[1];
      if (l.startsWith('Binary files ')) { f.binary = true; f.path ||= / and b\/(.+) differ$/.exec(l)?.[1] || ''; }
      continue;
    }
    const m = l[0];
    if (m !== '+' && m !== '-' && m !== ' ') continue;
    if (m === '+') f.add++;
    if (m === '-') f.del++;
    if (f.lines.length < STP_LINES) f.lines.push([m, n, l.slice(1)]); else f.cut = true;
    if (m !== '-') n++;
  }
  return out.filter((x) => x.path);
}

// The chat's own edits of a file, from its record (no line numbers there: 0).
function stEditsOf(k, key) {
  const f = { path: key, add: 0, del: 0, lines: [], cut: false, own: true };
  const put = (m, text) => {
    const lines = String(text ?? '').replace(/\n$/, '').split('\n');
    if (!String(text ?? '')) return;
    if (m === '+') f.add += lines.length; else f.del += lines.length;
    for (const x of lines) { if (f.lines.length < STP_LINES) f.lines.push([m, 0, x]); else f.cut = true; }
  };
  for (const turn of k.model.turns) for (const it of turn.items) for (const s of it.type === 'steps' ? it.steps : []) {
    if (s.file?.key !== key || s.state !== 'ok') continue;
    if (f.lines.length) f.lines.push(['@', 0, '']);
    for (const e of Array.isArray(s.input.edits) ? s.input.edits : [s.input]) {
      put('-', e.old_string);
      put('+', e.new_string ?? e.content ?? e.new_source);
    }
  }
  return f;
}

const stCodeFiles = (k) => [...(k?.model.files.values() || [])].filter((f) => !f.image);

// Reads the changes again once the chat wrote something (or on opening the panel).
async function stDiffLoad(t, k, force = false) {
  const files = stCodeFiles(k);
  const sig = `${t.root || ''}|${files.map((f) => `${f.key}:${f.times}`).join('|')}`;
  if (!files.length) { k.diff = null; k.diffSig = ''; return; }
  if (k.diffBusy || (k.diffSig === sig && !force)) return;
  k.diffBusy = true;
  try {
    let git = [];
    const rel = files.filter((f) => f.rel).map((f) => f.rel);
    // (Only the open repository's git answers; a chat in its own copy has its files elsewhere.)
    if (rel.length && !copyOf(t) && (!t.root || t.root === S.project?.root)) {
      const r = await wb.git(['diff', 'HEAD', '--relative', '--no-color', '--no-ext-diff', '--no-renames', '--', ...rel.slice(0, 200)]).catch(() => null);
      if (r?.code === 0) git = stParseDiff(r.stdout);
    }
    const by = new Map(git.map((f) => [f.path, f]));
    k.diff = files.map((f) => by.get(f.rel) || stEditsOf(k, f.key));
    k.diffSig = sig;
  } finally { k.diffBusy = false; }
  stRender();
}
const stDiffSum = (k, what) => (k.diff || []).reduce((n, f) => n + f[what], 0);

// «Files changed: 2 +24 −15 · Open the site · Review» under the answer.
function stChangesCard(t, k) {
  const files = stCodeFiles(k);
  if (!files.length) return '';
  const w = stpw();
  const nums = k.diff ? ` <span class="st-add">+${stDiffSum(k, 'add')}</span> <span class="st-del">−${stDiffSum(k, 'del')}</span>` : '';
  return `<div class="st-changes" data-key="changes"><span class="grow">${esc(w.changed(files.length))}${nums}</span>${k.site || k.app?.url ? `<button type="button" class="st-btn" data-panel="site">${esc(w.openSite)}</button>` : ''}${copyOf(t) ? `<button type="button" class="st-btn" data-bring-card>${esc(stlw().bring)}</button>` : ''}<button type="button" class="st-btn" data-panel="diff">${esc(w.look)}</button></div>`;
}

// A file's name in Changes. A chat in its own copy: from the copy's folder, not the whole path.
function stShownPath(path) {
  const t = stCurrent();
  const c = t && copyOf(t);
  return (c && StudioTranscript.inside(path, `${t.root || S.project?.root || ''}.chats/${c.slug}`)) || path;
}

function stDiffHtml(k) {
  const w = stpw();
  if (!stCodeFiles(k).length) return `<p class="st-p-none">${esc(w.noDiff)}</p>`;
  const mark = { '+': 'A', '-': 'D', ' ': '' };
  return `<p class="st-p-hint">${esc(w.noteHint)}</p>${(k.diff || []).map((f, fi) => `<section class="st-df"><header><span class="st-df-n" title="${esc(f.path)}">${esc(stShownPath(f.path))}</span><span class="st-add">+${f.add}</span><span class="st-del">−${f.del}</span></header>
    <p class="st-df-src">${esc(f.binary ? w.binary : f.own ? w.asEdited : w.against)}</p><div class="st-dl">${f.lines.map((l, li) => {
      if (l[0] === '@') return '<div class="st-dgap">⋯</div>';
      const at = `${fi}.${li}`;
      return `<button type="button" class="${mark[l[0]]}" data-dline="${at}"><span>${l[1] || ''}</span><span>${esc(l[2]) || ' '}</span></button>${STP.line === at ? `<form class="st-dnote" data-dnote="${at}"><textarea placeholder="${esc(w.notePh)}" aria-label="${esc(w.notePh)}"></textarea><div><button type="submit" class="st-btn pri">${esc(w.noteAdd)}</button><button type="button" class="st-btn ghost" data-dcancel>${esc(w.cancel)}</button></div></form>` : ''}`;
    }).join('')}</div>${f.cut ? `<p class="st-p-hint">${esc(w.cut)}</p>` : ''}</section>`).join('')}`;
}

function stNoteAdd(form) {
  const t = stCurrent();
  const k = t && stTask(t);
  const [fi, li] = form.dataset.dnote.split('.').map(Number);
  const f = k?.diff?.[fi];
  const text = form.querySelector('textarea').value.trim();
  if (!f?.lines[li] || !text) return;
  k.lineNotes = [...(k.lineNotes || []), { path: f.path, line: f.lines[li][1], code: f.lines[li][2].trim().slice(0, 160), text }];
  STP.line = null;
  stRender();
  $('#st-input').focus({ preventScroll: true });
}
const stLineNotes = () => { const t = stCurrent(); return (t && stTask(t).lineNotes) || []; };
const stNoteAt = (n) => `${n.path}${n.line ? `:${n.line}` : ''}`;
function stLineNotesHtml() {
  return stLineNotes().map((n, i) => `<span class="st-picked st-linenote" title="${esc(n.text)}">${icon('chat', 12)}<b>${esc(basename(n.path))}${n.line ? `:${n.line}` : ''}</b>${esc(n.text.length > 40 ? `${n.text.slice(0, 39)}…` : n.text)}<button type="button" class="st-unpick" data-dropnote="${i}" title="${esc(stpw().noteDrop)}" aria-label="${esc(stpw().noteDrop)}">${icon('x', 11)}</button></span>`).join('');
}
// The message with the notes in front; the notes are used up.
function stWithNotes(text) {
  const t = stCurrent();
  const notes = stLineNotes();
  if (!notes.length) return text;
  stTask(t).lineNotes = [];
  return [`${stpw().notes}\n${notes.map((n) => `- ${stNoteAt(n)}${n.code ? ` (\`${n.code.replace(/`/g, '')}\`)` : ''}: ${n.text}`).join('\n')}`, text].filter(Boolean).join('\n\n');
}

// ---------------------------------------------------------------- files

async function stTreeLoad(rel) {
  try { const r = await wb.list(rel, { showHidden: false }); STP.tree.set(rel, r.entries || []); } catch { STP.tree.set(rel, []); }
  stRender();
}
function stFilesHtml() {
  const w = stpw();
  if (STP.root !== S.project?.root) { STP.root = S.project?.root || ''; STP.tree.clear(); STP.file = null; STP.open = new Set(); }
  if (STP.file) return `<button type="button" class="st-p-back" data-fback>${icon('chevronRight', 13)}<span>${esc(w.back)}</span></button><div class="st-df-n st-p-path">${esc(STP.file.rel)}</div>${STP.file.text == null ? `<p class="st-p-none">${esc(w.noText)}</p>` : `<pre class="st-p-code">${esc(STP.file.text)}</pre>`}`;
  if (!STP.tree.has('')) { STP.tree.set('', []); stTreeLoad(''); }
  const rows = (rel, depth) => (STP.tree.get(rel) || []).map((e) => {
    const path = rel ? `${rel}/${e.name}` : e.name;
    const dir = e.type === 'dir' && !e.outside;
    const open = dir && STP.open.has(path);
    return `<button type="button" class="st-fl" style="--d:${depth}" ${dir ? `data-fdir="${esc(path)}" aria-expanded="${open}"` : `data-ffile="${esc(path)}"`}>${icon(dir ? 'folder' : 'file', 14)}<span>${esc(e.name)}</span></button>${open ? rows(path, depth + 1) : ''}`;
  }).join('');
  return `<div class="st-files-tree">${rows('', 0)}</div>`;
}
async function stFileOpen(rel) {
  const root = S.project?.root;
  let text = null;
  try { const f = await wb.read(rel); const x = f?.text ?? f?.content; if (typeof x === 'string' && !f.binary) text = x.slice(0, 400_000); } catch {}
  if (S.project?.root !== root) return;
  STP.file = { rel, text };
  stRender();
}

// ---------------------------------------------------------------- the panel itself

function stPanelRender(t) {
  const w = stpw();
  const btn = $('#st-panel-btn');
  btn.title = STP.tab ? w.close : w.open;
  btn.setAttribute('aria-label', btn.title);
  btn.setAttribute('aria-pressed', String(!!STP.tab));
  const k = t && stTask(t);
  if (k && stStatus(t) !== 'work') stDiffLoad(t, k);
  if (!STP.tab) return;
  for (const b of ST.el.querySelectorAll('.st-ptabs [data-ptab]')) {
    const on = b.dataset.ptab === STP.tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  const site = STP.tab === 'site';
  $('.st-psite', ST.el).hidden = !site;
  const body = $('#st-pbody');
  body.hidden = site;
  if (site) return;
  const html = STP.tab === 'diff' ? (k ? stDiffHtml(k) : `<p class="st-p-none">${esc(w.noDiff)}</p>`)
    : STP.tab === 'files' ? stFilesHtml()
      : t ? `<div class="st-p-term"><button type="button" class="st-btn" data-go="workbench">${icon('code', 13)}<span>${esc(w.openWb)}</span></button><pre>${esc(stScreen(t, 400))}</pre></div>` : `<p class="st-p-none">${esc(w.noTerm)}</p>`;
  if (body.dataset.html === html) return;
  const same = body.dataset.tab === `${STP.tab}|${t?.id || ''}`;
  const top = body.scrollTop, end = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
  const typed = body.querySelector('.st-dnote textarea')?.value;
  body.innerHTML = html;
  body.dataset.html = html;
  body.dataset.tab = `${STP.tab}|${t?.id || ''}`;
  // (The terminal follows its last line; the rest stays where the person was.)
  body.scrollTop = STP.tab === 'term' && (end || !same) ? body.scrollHeight : same ? top : 0;
  const note = body.querySelector('.st-dnote textarea');
  if (note) { if (typed) note.value = typed; note.focus({ preventScroll: true }); }
}

function stPanelHtml() {
  const w = stpw();
  return `<div class="st-ptabs" role="tablist">${STP_TABS.map((x) => `<button type="button" role="tab" data-ptab="${x}">${esc(w.tabs[x])}</button>`).join('')}<div class="grow"></div><button type="button" class="st-link" data-pclose title="${esc(w.close)}" aria-label="${esc(w.close)}">${icon('x', 14)}</button></div>
    <div class="st-pbody" id="st-pbody"></div>`;
}
function stPanelBuild(el) {
  $('#st-panel-btn', el).addEventListener('click', () => {
    if (STP.tab) return stPanel('');
    const t = stCurrent();
    const k = t && stTask(t);
    stPanel(k && stCodeFiles(k).length ? 'diff' : k?.site ? 'site' : 'files');
  });
  const stage = $('.st-stage', el);
  stage.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-ptab]');
    if (tab) return stPanel(tab.dataset.ptab);
    if (e.target.closest('[data-pclose]')) return stPanel('');
    if (e.target.closest('[data-go="workbench"]')) return stShow('workbench');
    if (e.target.closest('[data-dcancel]')) { STP.line = null; return stRender(); }
    const line = e.target.closest('[data-dline]');
    if (line) { STP.line = STP.line === line.dataset.dline ? null : line.dataset.dline; return stRender(); }
    if (e.target.closest('[data-fback]')) { STP.file = null; return stRender(); }
    const file = e.target.closest('[data-ffile]');
    if (file) return stFileOpen(file.dataset.ffile);
    const dir = e.target.closest('[data-fdir]')?.dataset.fdir;
    if (!dir) return;
    if (!STP.open.delete(dir)) { STP.open.add(dir); if (!STP.tree.has(dir)) return stTreeLoad(dir); }
    stRender();
  });
  stage.addEventListener('submit', (e) => { const f = e.target.closest('[data-dnote]'); if (f) { e.preventDefault(); stNoteAdd(f); } });
  stage.addEventListener('keydown', (e) => {
    if (!e.target.matches('.st-dnote textarea')) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); stNoteAdd(e.target.closest('form')); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); STP.line = null; stRender(); }
  });
}

// ---------------------------------------------------------------- the agent's work, folded

// «Worked for 45s» over a turn's steps: open while it works, folded once it's done; the person's own
// click wins. `parts`: the turn's pieces in order, { html, text } (text: Claude's words).
function stWorkHtml(k, turn, ti, parts, running) {
  if (!turn.items.some((x) => x.type === 'steps')) return parts.map((p) => p.html).join('');
  const w = stpw();
  // Its answer: the words after the last step. While it works there is none yet.
  let cut = parts.length;
  if (!running) while (cut > 0 && parts[cut - 1].text) cut--;
  const key = `${ti}${running ? 'r' : ''}`;
  const open = k.folds?.has(key) ? k.folds.get(key) : running;
  const steps = turn.items.filter((x) => x.type === 'steps').flatMap((x) => x.steps).filter((s) => s.tool !== 'TodoWrite');
  const end = Math.max(0, ...turn.items.map((x) => x.at || 0), ...steps.map((s) => s.endedAt || 0));
  const secs = turn.at && end > turn.at ? Math.max(1, Math.round((end - turn.at) / 1000)) : 0;
  const head = running ? `${esc(w.working)} <span class="st-worksince" data-worksince="${turn.at || k.sentAt || 0}"></span>` : esc(secs ? w.worked(w.dur(secs)) : w.steps(steps.length));
  return `<div class="st-work${open ? ' open' : ''}${running ? ' running' : ''}" data-key="k${ti}"><button type="button" class="st-work-h" data-fold="${key}" data-open="${open}" aria-expanded="${open}">${running ? stDot('work') : ''}<span>${head}</span>${icon('chevronRight', 13)}</button>${open ? `<div class="st-work-b">${parts.slice(0, cut).map((p) => p.html).join('')}<button type="button" class="st-link-btn" data-panel="term">${esc(w.showTerm)}</button></div>` : ''}</div>${parts.slice(cut).map((p) => p.html).join('')}`;
}
// (The seconds are set apart from the markup, so a tick never redraws what the person is clicking.)
function stWorkTick() {
  for (const el of document.querySelectorAll('.st-worksince')) {
    const at = Number(el.dataset.worksince);
    const text = at ? stpw().dur(Math.max(0, Math.round((Date.now() - at) / 1000))) : '';
    if (el.textContent !== text) el.textContent = text;
  }
}
function stWorkClick(e) {
  if (e.target.closest('[data-bring-card]')) { const t = stCurrent(); if (t) copyBring(t); return true; }
  const p = e.target.closest('[data-panel]');
  if (p) { stPanel(p.dataset.panel); return true; }
  const f = e.target.closest('[data-fold]');
  const t = stCurrent();
  if (!f || !t) return false;
  const k = stTask(t);
  (k.folds ||= new Map()).set(f.dataset.fold, f.dataset.open !== 'true');
  stRender();
  return true;
}
