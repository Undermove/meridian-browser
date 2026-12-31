/* Meridian Studio — the panel on the right of a chat: Changes, Site, Files, Terminal. Closed until
 * the person opens it.
 *
 * Plan: what the agent proposes to do, with notes (studio-plan.js).
 * Changes: the files this chat wrote, against the last commit (git), or as the chat's own edits where
 * there is no git or the edit is committed already. A click on a line leaves a note; the notes go
 * with the next message. Site is studio.js's result (#st-result) and its tools. Files: the chat's
 * folder, to read (studio-files.js). Terminal: what the agent's terminal shows, as it is.
 */
const STP_WORDS = {
  ru: {
    tabs: { over: 'Обзор', plan: 'План', diff: 'Правки', site: 'Сайт', files: 'Файлы', term: 'Терминал', aside: 'Вопрос', side: 'Рядом', helper: 'Помощник', ctx: 'Контекст' }, open: 'Открыть панель', close: 'Закрыть панель',
    changed: (n) => `Изменено файлов: ${n}`, look: 'Посмотреть', openSite: 'Открыть сайт', noDiff: 'Этот чат пока не менял файлы.', noSite: 'Сайта у этого чата пока нет. Попроси агента запустить проект или открыть страницу.',
    against: 'По сравнению с последним коммитом', asEdited: 'Правки этого чата', noteHint: 'Нажми на строку, чтобы оставить замечание', notePh: 'Что здесь поправить?', noteAdd: 'Добавить к сообщению', cancel: 'Отмена',
    noteDrop: 'Убрать замечание', cut: 'Показаны не все строки', openWb: 'Открыть в Workbench', noTerm: 'Выбери чат, чтобы увидеть его терминал.',
    worked: (d) => `Работал ${d}`, working: 'Работает', steps: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'шаг' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'шага' : 'шагов'}`, showTerm: 'Показать терминал', dur: (s) => (s < 60 ? `${s} с` : s < 3600 ? `${Math.floor(s / 60)} мин${s % 60 ? ` ${s % 60} с` : ''}` : `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин`),
    notes: 'Замечания к коду:', binary: 'Двоичный файл', wide: 'На всю ширину и обратно', split: 'В две колонки', spaces: 'Без пробелов', foldAll: 'Свернуть все', unfoldAll: 'Развернуть все', fold: 'Свернуть или развернуть', undo: 'Отменить правки в файле', undoAsk: (f) => `Отменить правки в ${f}?`, undoText: 'Файл станет таким, как в последнем коммите. Пропадут все незакоммиченные правки в нём, и твои тоже. Вернуть их нельзя.', undoOk: 'Отменить правки', undone: 'Правки отменены', commitPh: 'Что сделано? Одной строкой', commit: 'Закоммитить', committed: 'Готово, закоммичено', commitHint: 'В коммит войдут только эти файлы', onlySpaces: 'Поменялись только пробелы',
  },
  en: {
    tabs: { over: 'Overview', plan: 'Plan', diff: 'Changes', site: 'Site', files: 'Files', term: 'Terminal', aside: 'Ask', side: 'Next to it', helper: 'Helper', ctx: 'Context' }, open: 'Open the panel', close: 'Close the panel',
    changed: (n) => `Files changed: ${n}`, look: 'Review', openSite: 'Open the site', noDiff: 'This chat hasn’t changed any files yet.', noSite: 'This chat has no site yet. Ask the agent to run the project or open a page.',
    against: 'Compared with the last commit', asEdited: 'This chat’s edits', noteHint: 'Click a line to leave a note', notePh: 'What should change here?', noteAdd: 'Add to the message', cancel: 'Cancel',
    noteDrop: 'Remove the note', cut: 'Not all lines are shown', openWb: 'Open in Workbench', noTerm: 'Pick a chat to see its terminal.',
    worked: (d) => `Worked for ${d}`, working: 'Working', steps: (n) => `${n} ${n === 1 ? 'step' : 'steps'}`, showTerm: 'Show the terminal', dur: (s) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ''}` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`),
    notes: 'Notes on the code:', binary: 'Binary file', wide: 'Full width and back', split: 'Side by side', spaces: 'Hide whitespace', foldAll: 'Collapse all', unfoldAll: 'Expand all', fold: 'Collapse or expand', undo: 'Undo the changes in this file', undoAsk: (f) => `Undo the changes in ${f}?`, undoText: 'The file goes back to the last commit. Every uncommitted change in it is lost, yours too. This can’t be undone.', undoOk: 'Undo the changes', undone: 'Changes undone', commitPh: 'What was done? In one line', commit: 'Commit', committed: 'Committed', commitHint: 'Only these files go into the commit', onlySpaces: 'Only whitespace changed',
  },
  ko: {
    tabs: { over: '개요', plan: '계획', diff: '변경 사항', site: '사이트', files: '파일', term: '터미널', aside: '질문', side: '나란히', helper: '도우미', ctx: '컨텍스트' }, open: '패널 열기', close: '패널 닫기',
    changed: (n) => `변경된 파일: ${n}개`, look: '검토', openSite: '사이트 열기', noDiff: '이 채팅에서 변경한 파일이 아직 없습니다.', noSite: '이 채팅에는 아직 사이트가 없습니다. 에이전트에게 프로젝트를 실행하거나 페이지를 열어 달라고 하세요.',
    against: '마지막 커밋과 비교', asEdited: '이 채팅의 변경 사항', noteHint: '줄을 클릭해 메모를 남기세요', notePh: '무엇을 고칠까요?', noteAdd: '메시지에 추가', cancel: '취소',
    noteDrop: '메모 삭제', cut: '일부 줄만 표시됩니다', openWb: '워크벤치에서 열기', noTerm: '터미널을 보려면 채팅을 선택하세요.',
    worked: (d) => `${d} 동안 작업함`, working: '작업 중', steps: (n) => `${n}단계`, showTerm: '터미널 보기', dur: (s) => (s < 60 ? `${s}초` : s < 3600 ? `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}` : `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`),
    notes: '코드 메모:', binary: '바이너리 파일', wide: '전체 너비로 보기 및 되돌리기', split: '나란히 보기', spaces: '공백 숨기기', foldAll: '모두 접기', unfoldAll: '모두 펼치기', fold: '접기 또는 펼치기', undo: '이 파일의 변경 취소', undoAsk: (f) => `${f}의 변경을 취소할까요?`, undoText: '파일이 마지막 커밋 상태로 돌아갑니다. 내가 수정한 내용을 포함해 커밋하지 않은 모든 변경이 사라지며 되돌릴 수 없습니다.', undoOk: '변경 취소', undone: '변경을 취소했습니다', commitPh: '무엇을 했나요? 한 줄로', commit: '커밋', committed: '커밋했습니다', commitHint: '이 파일들만 커밋됩니다', onlySpaces: '공백만 변경됨',
  },
};
const stpw = () => STP_WORDS[ST.lang] || STP_WORDS.en;
const STP = { tab: '', line: null, split: false, spaces: false, message: '' };
try { Object.assign(STP, JSON.parse(localStorage.getItem('meridian.studio.diff') || '{}')); } catch {}
const STP_TABS = ['over', 'plan', 'diff', 'site', 'files', 'term', 'aside', 'side', 'helper', 'ctx'];
const STP_LINES = 1500;

function stPanel(tab) {
  STP.tab = tab;
  STP.line = null;
  if (!tab) STP.wide = false;
  if (ST.el) { ST.el.classList.toggle('st-panel-open', !!tab); ST.el.classList.toggle('st-panel-wide', !!STP.wide); ST.el.classList.toggle('st-side-below', stSideBelow()); stColumnsFit(); }
  stRender();
}
// Over the whole Studio but the list of chats, and back.
function stPanelWide() { STP.wide = !STP.wide; stPanel(STP.tab); }
// Another chat: the panel stays as it is, a note being written goes.
function stPanelSwitched() { STP.line = null; STPL.at = null; STPL.typed = ''; }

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
function stEditsOf(k, key, turns = k.model.turns) {
  const f = { path: key, add: 0, del: 0, lines: [], cut: false, own: true };
  const put = (m, text) => {
    const lines = String(text ?? '').replace(/\n$/, '').split('\n');
    if (!String(text ?? '')) return;
    if (m === '+') f.add += lines.length; else f.del += lines.length;
    for (const x of lines) { if (f.lines.length < STP_LINES) f.lines.push([m, 0, x]); else f.cut = true; }
  };
  for (const turn of turns) for (const it of turn.items) for (const s of it.type === 'steps' ? it.steps : []) {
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
  const sig = `${STP.spaces}|${t.root || ''}|${files.map((f) => `${f.key}:${f.times}`).join('|')}`;
  if (!files.length) { k.diff = null; k.diffSig = ''; return; }
  if (k.diffBusy || (k.diffSig === sig && !force)) return;
  k.diffBusy = true;
  try {
    let git = [];
    const rel = files.filter((f) => f.rel).map((f) => f.rel);
    // (Only the open repository's git answers, and that of the chat's own copy of it. A chat's edits
    // in its copy are named by their whole path: git gets them from the copy's folder.)
    const copy = copyOf(t);
    const inCopy = (key) => copy && StudioTranscript.inside(key, `${t.root || S.project?.root || ''}.chats/${copy.slug}`);
    if (copy) rel.push(...files.map((f) => inCopy(f.key)).filter((x) => x && !rel.includes(x)));
    if (rel.length && (!t.root || t.root === S.project?.root)) {
      const r = await wb.git(['diff', 'HEAD', '--relative', '--no-color', '--no-ext-diff', '--no-renames', ...(STP.spaces ? ['-w'] : []), '--', ...rel.slice(0, 200)], copy ? { copy: copy.slug } : {}).catch(() => null);
      if (r?.code === 0) git = stParseDiff(r.stdout);
    }
    const by = new Map(git.map((f) => [f.path, f]));
    // (With whitespace hidden git leaves out a file where nothing else changed: said so, not shown whole.)
    const blank = new Set();
    if (STP.spaces && rel.length) {
      const r = await wb.git(['diff', 'HEAD', '--relative', '--name-only', '--no-renames', '-z', '--', ...rel.slice(0, 200)], copy ? { copy: copy.slug } : {}).catch(() => null);
      if (r?.code === 0) for (const x of r.stdout.split('\0')) if (x && !by.has(x)) blank.add(x);
    }
    k.diff = files.map((f) => {
      const at = inCopy(f.key) || f.rel;
      return by.get(at) || (blank.has(at) ? { path: at, add: 0, del: 0, lines: [], blank: true } : stEditsOf(k, f.key));
    });
    // A new file git doesn't know yet: shown as the chat wrote it, and it can be committed.
    if (!copy && k.diff.some((f) => f.own)) {
      const r = await wb.git(['ls-files', '--others', '--exclude-standard', '-z', '--', ...rel.slice(0, 200)]).catch(() => null);
      const fresh = new Set(r?.code === 0 ? r.stdout.split('\0') : []);
      files.forEach((f, i) => { if (k.diff[i].own && f.rel && fresh.has(f.rel)) Object.assign(k.diff[i], { fresh: true, path: f.rel }); });
    }
    k.diffSig = sig;
  } finally { k.diffBusy = false; }
  stRender();
}
const stDiffSum = (k, what) => (k.diff || []).reduce((n, f) => n + f[what], 0);

// «Files changed: 2 +24 −15 · Open the site · Review» under the answer.
function stChangesCard(t, k) {
  const files = stCodeFiles(k);
  if (!files.length) return '';
  // One answer changed them all: the line under it says so already.
  if (k.model.turns.length > 1 && k.model.turns.filter((x) => stTurnFiles(k, x).length).length === 1 && !k.site && !k.app?.file && !k.app?.runs && !copyOf(t)) return '';
  const w = stpw();
  // (Not while a file just changed is still being read: the sum would be of the others.)
  const nums = k.diff?.length === files.length ? ` <span class="st-add">+${stDiffSum(k, 'add')}</span> <span class="st-del">−${stDiffSum(k, 'del')}</span>` : '';
  return `<div class="st-changes" data-key="changes"><span class="grow">${esc(w.changed(files.length))}${nums}</span>${k.site || k.app?.file || k.app?.runs ? `<button type="button" class="st-btn" data-panel="site">${esc(w.openSite)}</button>` : ''}${copyOf(t) ? `<button type="button" class="st-btn" data-bring-card>${esc(stlw().bring)}</button>` : ''}<button type="button" class="st-btn" data-panel="diff">${esc(w.look)}</button></div>`;
}

// A file's name in Changes. A chat in its own copy: from the copy's folder, not the whole path.
function stShownPath(path) {
  const t = stCurrent();
  const c = t && copyOf(t);
  return (c && StudioTranscript.inside(path, `${t.root || S.project?.root || ''}.chats/${c.slug}`)) || path;
}

const stCanWrite = () => { const t = stCurrent(); return !!t && !copyOf(t) && (!t.root || t.root === S.project?.root); };
const stFolded = (k) => (k.diffFolds ||= new Set());

// One file's lines as rows of two: the old beside the new. [[li | -1, li | -1], …]
function stPairs(lines) {
  const out = [];
  let del = [], add = [];
  const flush = () => { for (let i = 0; i < Math.max(del.length, add.length); i++) out.push([del[i] ?? -1, add[i] ?? -1]); del = []; add = []; };
  lines.forEach((l, li) => {
    if (l[0] === '-') { if (add.length) flush(); del.push(li); } else if (l[0] === '+') add.push(li); else { flush(); out.push([li, li]); }
  });
  flush();
  return out;
}
function stDiffHtml(k) {
  const w = stpw();
  if (!stCodeFiles(k).length) return `<p class="st-p-none">${esc(w.noDiff)}</p>`;
  const mark = { '+': 'A', '-': 'D', ' ': '' };
  const files = stDiffFiles(k), one = !!stDiffTurn(k);
  const folds = stFolded(k);
  const all = files.length > 0 && files.every((f) => folds.has(f.path));
  const toggle = (what, on, label) => `<button type="button" class="st-dopt" data-dopt="${what}" aria-pressed="${on}">${esc(label)}</button>`;
  const cell = (f, fi, li, side) => {
    if (li < 0) return '<i class="st-dvoid"></i>';
    const l = f.lines[li];
    return `<button type="button" class="${mark[l[0]]}" data-dline="${fi}.${li}${side}"><span>${l[1] || ''}</span><span>${esc(l[2]) || ' '}</span></button>`;
  };
  const note = (at) => (STP.line === at ? `<form class="st-dnote" data-dnote="${at}"><textarea placeholder="${esc(w.notePh)}" aria-label="${esc(w.notePh)}" rows="2"></textarea><div><button type="button" class="st-btn" data-dcancel>${esc(w.cancel)}</button><button type="submit" class="st-btn primary">${esc(w.noteAdd)}</button></div></form>` : '');
  const body = (f, fi) => (STP.split
    ? stPairs(f.lines).map(([a, b]) => (f.lines[Math.max(a, b)][0] === '@' ? '<div class="st-dgap">⋯</div>' : `<div class="st-drow">${cell(f, fi, a, 'l')}${cell(f, fi, b, 'r')}</div>${note(`${fi}.${a}l`)}${note(`${fi}.${b}r`)}`))
    : f.lines.map((l, li) => (l[0] === '@' ? '<div class="st-dgap">⋯</div>' : cell(f, fi, li, '') + note(`${fi}.${li}`)))).join('');
  const write = !one && stCanWrite() && files.some((f) => !f.own || f.fresh);
  return `${stDiffTurnHtml(k)}<div class="st-dbar">${toggle('split', STP.split, w.split)}${one ? '' : toggle('spaces', STP.spaces, w.spaces)}<div class="grow"></div><button type="button" class="st-dopt" data-dall="${all ? '' : '1'}">${esc(all ? w.unfoldAll : w.foldAll)}</button></div>
    <p class="st-p-hint">${esc(w.noteHint)}</p>${files.map((f, fi) => {
    const folded = folds.has(f.path);
    return `<section class="st-df${folded ? ' folded' : ''}"><header><button type="button" class="st-link st-df-fold" data-dfold="${esc(f.path)}" aria-expanded="${!folded}" title="${esc(w.fold)}" aria-label="${esc(w.fold)}">${icon('chevronRight', 12)}</button><button type="button" class="st-df-n" data-openfile="${esc(f.path)}" title="${esc(f.path)}">${esc(stShownPath(f.path))}</button><span class="st-add">+${f.add}</span><span class="st-del">−${f.del}</span>${!f.own && stCanWrite() ? `<button type="button" class="st-link" data-dundo="${esc(f.path)}" title="${esc(w.undo)}" aria-label="${esc(w.undo)}">${icon('restore', 13)}</button>` : ''}</header>
    ${folded ? '' : `<p class="st-df-src">${esc(f.binary ? w.binary : f.blank ? w.onlySpaces : f.own ? w.asEdited : w.against)}</p><div class="st-dl${STP.split ? ' split' : ''}">${body(f, fi)}</div>${f.cut ? `<p class="st-p-hint">${esc(w.cut)}</p>` : ''}`}</section>`;
  }).join('')}${write ? `<form class="st-dcommit" data-dcommit><input type="text" value="${esc(STP.message)}" placeholder="${esc(w.commitPh)}" aria-label="${esc(w.commitPh)}" autocomplete="off"><button type="submit" class="st-btn primary">${esc(w.commit)}</button><small>${esc(w.commitHint)}</small></form>` : ''}${stPushHtml(one)}`;
}
// Commits that aren't on GitHub (or wherever the branch goes) yet: one button sends them.
function stPushHtml(one) {
  if (one || !stCanWrite() || typeof SCM === 'undefined' || !SCM.upstream || !SCM.ahead) return '';
  return `<div class="st-dpush"><button type="button" class="st-btn" data-dpush${SCM.busy ? ' disabled' : ''}>${icon('arrowUp', 13)}<span>${esc(stqw().push(SCM.ahead))}</span></button><small>${esc(SCM.upstream)}</small></div>`;
}
const stDiffAgain = () => { const t = stCurrent(); return t && stDiffLoad(t, stTask(t), true); };
function stDiffOpt(what) {
  STP[what] = !STP[what];
  STP.line = null;
  try { localStorage.setItem('meridian.studio.diff', JSON.stringify({ split: STP.split, spaces: STP.spaces })); } catch {}
  if (what === 'spaces') stDiffAgain();
  stRender();
}
async function stDiffGit(args, opts) {
  const r = await wb.git(args, opts);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `git ${args[0]}`).trim().split('\n').slice(-3).join('\n'));
}
async function stDiffUndo(path) {
  const w = stpw();
  if (!stCanWrite() || !await confirmBox(w.undoAsk(path), w.undoText, w.undoOk, true)) return;
  try { await stDiffGit(['restore', '--source=HEAD', '--staged', '--worktree', '--', path]); toast(w.undone); } catch (err) { toast(err.message, 5000); }
  await stDiffAgain();
}
// Only the chat's files go in, whatever else is staged.
async function stDiffCommit() {
  const w = stpw();
  const t = stCurrent(), k = t && stTask(t);
  const message = STP.message.trim();
  if (!k || !stCanWrite() || STP.committing) return;
  if (!message) { $('#st-pbody [data-dcommit] input')?.focus(); return; }
  STP.committing = true;
  try {
    const paths = (k.diff || []).filter((f) => !f.own || f.fresh).map((f) => f.path);
    await stDiffGit(['add', '--', ...paths]);
    await stDiffGit(['commit', '-F', '-', '--', ...paths], { stdin: `${message}\n` });
    STP.message = '';
    toast(w.committed);
    if (typeof scmRefresh === 'function') await scmRefresh();
  } catch (err) { toast(err.message, 5000); } finally { STP.committing = false; }
  await stDiffAgain();
}

function stNoteAdd(form) {
  const t = stCurrent();
  const k = t && stTask(t);
  const [fi, li] = form.dataset.dnote.split('.').map((x) => parseInt(x, 10));
  const f = k && stDiffFiles(k)[fi];
  const text = form.querySelector('textarea').value.trim();
  if (!f?.lines[li] || !text) return;
  stNotePut({ path: f.path, line: f.lines[li][1], code: f.lines[li][2].trim().slice(0, 160), text });
  STP.line = null;
  stRender();
  $('#st-input').focus({ preventScroll: true });
}
// (A chat that isn't started yet has its notes too: STP.fresh.)
const stNotesOf = () => { const t = stCurrent(); return t ? stTask(t) : (STP.fresh ||= {}); };
const stLineNotes = () => stNotesOf().lineNotes || [];
function stNotePut(note) { const k = stNotesOf(); k.lineNotes = [...(k.lineNotes || []), note]; }
const stNoteAt = (n) => `${n.path}${n.line ? `:${n.line}` : ''}`;
function stLineNotesHtml() {
  return stLineNotes().map((n, i) => `<span class="st-picked st-linenote" title="${esc(n.text)}">${icon('chat', 12)}<b>${esc(basename(n.path))}${n.line ? `:${n.line}` : ''}</b>${esc(n.text.length > 40 ? `${n.text.slice(0, 39)}…` : n.text)}<button type="button" class="st-unpick" data-dropnote="${i}" title="${esc(stpw().noteDrop)}" aria-label="${esc(stpw().noteDrop)}">${icon('x', 11)}</button></span>`).join('');
}
// The message with the notes in front; the notes are used up.
function stWithNotes(text) {
  const notes = stLineNotes();
  if (!notes.length) return text;
  stNotesOf().lineNotes = [];
  return [`${stpw().notes}\n${notes.map((n) => `- ${stNoteAt(n)}${n.code ? ` (\`${n.code.replace(/`/g, '')}\`)` : ''}: ${n.text}`).join('\n')}`, text].filter(Boolean).join('\n\n');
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
  const shells = stTermRender(t);
  if (!STP.tab) return;
  let shown = null;
  for (const b of ST.el.querySelectorAll('.st-ptabs [data-ptab]')) {
    const on = b.dataset.ptab === STP.tab;
    b.classList.toggle('on', on);
    if (on && b.getAttribute('aria-selected') !== 'true') shown = b;
    b.setAttribute('aria-selected', String(on));
    // (The plan's tab is there once the chat has a plan.)
    if (b.dataset.ptab === 'plan') b.hidden = !on && !k?.model.planDoc;
    // (A question on the side and a second chat: under «+» until they're used.)
    if (b.dataset.ptab === 'aside') b.hidden = !on && !k?.asides?.length;
    if (b.dataset.ptab === 'side') b.hidden = !on && !stSide();
    if (['helper', 'ctx'].includes(b.dataset.ptab)) b.hidden = !on;
  }
  $('.st-ptabs [data-pmore]', ST.el).hidden = !stMoreTabs(t).length;
  // (More tabs than room: they scroll, the shown one stays in sight.)
  if (shown) requestAnimationFrame(stTabInSight);
  const site = STP.tab === 'site';
  const own = site || shells || STP.tab === 'files';
  $('#st-files').hidden = STP.tab !== 'files';
  $('.st-psite', ST.el).hidden = !site;
  const body = $('#st-pbody');
  body.hidden = own;
  if (STP.tab === 'files') return stfRender();
  if (own) return;
  ST.el.classList.toggle('st-side-below', stSideBelow());
  if (STP.tab === 'ctx' && t) stcLoad(t);
  const html = STP.tab === 'ctx' ? stcHtml(t) : STP.tab === 'over' ? stOverviewHtml(t, k) : STP.tab === 'side' ? stSideHtml() : STP.tab === 'helper' ? stHelperPanelHtml(t, k) : STP.tab === 'aside' ? stAsideHtml(t, k) : STP.tab === 'plan' ? stPlanHtml(t, k) : STP.tab === 'diff' ? (k ? stDiffHtml(k) : `<p class="st-p-none">${esc(w.noDiff)}</p>`)
    : t ? `<div class="st-p-term"><button type="button" class="st-btn" data-go="workbench">${icon('code', 13)}<span>${esc(w.openWb)}</span></button><pre>${esc(stScreen(t, 400))}</pre></div>` : `<p class="st-p-none">${esc(w.noTerm)}</p>`;
  if (body.dataset.html === html) { if (STP.tab === 'ctx') stcDraw(); return; }
  const same = body.dataset.tab === `${STP.tab}|${t?.id || ''}`;
  const top = body.scrollTop, end = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
  const asking = !!document.activeElement?.closest?.('[data-asform], [data-sideform]');
  const typed = body.querySelector('.st-dnote textarea')?.value;
  const committing = document.activeElement?.closest?.('[data-dcommit]') ? document.activeElement.selectionStart ?? -1 : -1;
  body.innerHTML = html;
  body.dataset.html = html;
  body.dataset.tab = `${STP.tab}|${t?.id || ''}`;
  // (The terminal follows its last line; the rest stays where the person was.)
  body.scrollTop = (['term', 'side'].includes(STP.tab) && (end || !same)) || (STP.tab === 'helper' && same && end) ? body.scrollHeight : same ? top : 0;
  if (STP.tab === 'ctx') return stcDraw();
  if (STP.tab === 'helper') return stWorkTick();
  if (STP.tab === 'plan') return stPlanDrawn(body);
  if (STP.tab === 'side') return stSideDrawn(body, asking);
  if (STP.tab === 'aside') return stAsideDrawn(body, asking);
  const note = body.querySelector('.st-dnote textarea');
  if (note) { if (typed) note.value = typed; note.focus({ preventScroll: true }); }
  const commit = committing >= 0 && !note && body.querySelector('[data-dcommit] input');
  if (commit) { commit.focus({ preventScroll: true }); commit.setSelectionRange(committing, committing); }
}

function stPanelHtml() {
  const w = stpw();
  return `<div class="st-ptabs"><div class="st-ptablist" role="tablist">${STP_TABS.map((x) => `<button type="button" role="tab" data-ptab="${x}">${esc(w.tabs[x])}</button>`).join('')}</div><button type="button" class="st-link" data-pmore aria-haspopup="menu" title="${esc(stsw().more)}" aria-label="${esc(stsw().more)}">${icon('plus', 14)}</button><div class="grow"></div><button type="button" class="st-link" data-pwide title="${esc(w.wide)} (${IS_MAC ? '⇧⌘M' : 'Ctrl+Shift+M'})" aria-label="${esc(w.wide)}">${icon('expand', 13)}</button><button type="button" class="st-link" data-pclose title="${esc(w.close)}" aria-label="${esc(w.close)}">${icon('x', 14)}</button></div>
    ${stTermHtml()}<div class="st-pbody" id="st-pbody"></div>${stfHtml()}`;
}
const stTabInSight = () => $('.st-ptablist [data-ptab].on', ST.el)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
function stPanelBuild(el) {
  new ResizeObserver(stTabInSight).observe($('.st-ptablist', el));
  stfBuild(el);
  stPlanBuild(el);
  stTermBuild(el);
  stAsideBuild(el);
  stSideBuild(el);
  stcBuild(el);
  // ⇧⌘B (Ctrl+Shift+B): the panel. (Its other keys: studio-find.js.)
  document.addEventListener('keydown', (e) => {
    if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || !S.project || !e.shiftKey || e.altKey || !(IS_MAC ? e.metaKey : e.ctrlKey)) return;
    if (e.code === 'KeyB') { e.preventDefault(); $('#st-panel-btn').click(); }
  });
  $('#st-panel-btn', el).addEventListener('click', () => {
    if (STP.tab) return stPanel('');
    const t = stCurrent();
    const k = t && stTask(t);
    stPanel(stPlanAsk(t) && k.model.planDoc ? 'plan' : k && stCodeFiles(k).length ? 'diff' : k?.site ? 'site' : k?.model.turns.length ? 'over' : 'files');
  });
  const stage = $('.st-stage', el);
  stage.addEventListener('click', (e) => {
    const more = e.target.closest('[data-pmore]');
    if (more) return stMoreMenu(more);
    const tab = e.target.closest('[data-ptab]');
    if (tab) return stPanel(tab.dataset.ptab);
    if (stPlanClick(e) || stAsideClick(e) || stSideClick(e) || stHelperClick(e)) return;
    if (e.target.closest('[data-pclose]')) return stPanel('');
    if (e.target.closest('[data-pwide]')) return stPanelWide();
    if (e.target.closest('[data-go="workbench"]')) return stShow('workbench');
    if (e.target.closest('[data-dcancel]')) { STP.line = null; return stRender(); }
    const line = e.target.closest('[data-dline]');
    if (line) { STP.line = STP.line === line.dataset.dline ? null : line.dataset.dline; return stRender(); }
    if (e.target.closest('[data-dturn-all]')) { stTask(stCurrent()).diffTurn = undefined; STP.line = null; return stRender(); }
    const opt = e.target.closest('[data-dopt]');
    if (opt) return stDiffOpt(opt.dataset.dopt);
    if (e.target.closest('[data-dpush]')) return void Promise.resolve(scmPush()).then(stRender);
    const undo = e.target.closest('[data-dundo]');
    if (undo) return stDiffUndo(undo.dataset.dundo);
    const fold = e.target.closest('[data-dfold]'), all = e.target.closest('[data-dall]');
    if (fold || all) {
      const k = stTask(stCurrent()), set = stFolded(k);
      if (fold) { if (!set.delete(fold.dataset.dfold)) set.add(fold.dataset.dfold); } else if (all.dataset.dall) for (const f of stDiffFiles(k)) set.add(f.path); else set.clear();
      STP.line = null;
      return stRender();
    }
    const site = e.target.closest('[data-ovsite]');
    if (site) return wb.toHost({ type: 'link', url: site.dataset.ovsite });
    const open = e.target.closest('[data-openfile]');
    if (open) stfGo(open.dataset.openfile);
  });
  stage.addEventListener('input', (e) => { if (e.target.matches('[data-dcommit] input')) STP.message = e.target.value; });
  stage.addEventListener('submit', (e) => { if (e.target.matches('[data-dcommit]')) { e.preventDefault(); stDiffCommit(); return; } const f = e.target.closest('[data-dnote]'); if (f) { e.preventDefault(); stNoteAdd(f); } });
  stage.addEventListener('keydown', (e) => {
    if (!e.target.matches('.st-dnote textarea')) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); stNoteAdd(e.target.closest('form')); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); STP.line = null; stRender(); }
  });
}

// ---------------------------------------------------------------- the agent's work, folded

// A turn with steps, short: while it works, its latest remark and one line of what it does now; once
// it's done, «Worked for 12m · 48 steps» and its answer. A click on the line opens all of it, in order;
// the person's own click wins. `parts`: the turn's pieces in order, { html, ii (an item of words),
// asked (the person's answer to a question) }; `live`: { status, progress } while it works.
const stWorkKey = (ti, running) => `${ti}${running ? 'r' : ''}`;
const stWorkOpen = (k, key) => (k.folds?.has(key) ? k.folds.get(key) : !!k.findAll || STS.steps === 'show');
// The line says what goes on now: no second one below the feed.
const stWorkSaysNow = (k, ti) => ti >= 0 && StudioTranscript.workSteps(k.model.turns[ti]).length > 0 && !stWorkOpen(k, stWorkKey(ti, true));
function stWorkHtml(k, turn, ti, parts, live) {
  const steps = StudioTranscript.workSteps(turn);
  if (!steps.length) return parts.map((p) => p.html).join('');
  const w = stpw(), running = !!live, key = stWorkKey(ti, running), open = stWorkOpen(k, key);
  const { answer, also } = StudioTranscript.outline(turn, running);
  const html = (list) => list.map((p) => p.html).join('');
  const said = parts.filter((p) => answer.includes(p.ii));
  const end = Math.max(0, ...turn.items.map((x) => x.at || 0), ...steps.map((s) => s.endedAt || 0));
  const secs = turn.at && end > turn.at ? Math.max(1, Math.round((end - turn.at) / 1000)) : 0;
  const count = w.steps(steps.length);
  const since = `<span class="st-worksince" data-worksince="${turn.at || k.sentAt || 0}"></span>`;
  const head = !running ? `<span>${esc(secs ? `${w.worked(w.dur(secs))} · ${count}` : count)}</span>`
    : open ? `<span>${esc(w.working)} ${since}</span>`
      : `<span class="st-now"><span class="st-shimmer">${esc(stNowText(turn, live.progress))}</span></span><span class="st-now-n">${since} · ${esc(count)}</span>`;
  // Open, everything stands in its order; only a finished turn's answer stays below.
  const body = open ? `<div class="st-work-b">${html(running ? parts : parts.filter((p) => !said.includes(p)))}<button type="button" class="st-link-btn" data-panel="term">${esc(w.showTerm)}</button></div>` : '';
  const line = `<div class="st-work${open ? ' open' : ''}${running ? ' running' : ''}" data-key="k${ti}"><button type="button" class="st-work-h" data-fold="${key}" data-open="${open}" aria-expanded="${open}">${running ? stDot(live.status) : ''}${head}${icon('chevronRight', 13)}</button>${body}</div>`;
  if (running) return (open ? '' : html(said)) + line;
  return line + (open ? '' : html(parts.filter((p) => !said.includes(p) && (p.asked || also.includes(p.ii))))) + html(said);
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
  // (The card at the end is about all of the chat's changes.)
  if (p) { const cur = stCurrent(); if (cur) stTask(cur).diffTurn = undefined; stPanel(p.dataset.panel); return true; }
  const f = e.target.closest('[data-fold]');
  const t = stCurrent();
  if (!f || !t) return false;
  const k = stTask(t);
  (k.folds ||= new Map()).set(f.dataset.fold, f.dataset.open !== 'true');
  stRender();
  return true;
}
