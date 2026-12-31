/* Meridian Studio — the overview of a chat, the first tab of the panel on the right: how far its list
 * of tasks is, its plan, helpers at work, the files it changed, the documents and pictures it made and
 * the sites it opened; each opens where it is shown. And ⇧⌘P (Ctrl+Shift+P): every command of Studio by
 * its name, with its keys.
 */
/* global stHelperRow, ST, STP, STJ, STW, S, SCM, COPY, IS_MAC, wb, $, esc, icon, basename, stTask, stCurrent, stTerms, stStatus, stRender, stPanel, stPanelWide, stNewChat, stjOpen, stjClose, stPin, stPinned, stMarkUnread, stChatText, stTitle, stFork, stCanFork, stPromptStep, stShow, stTitleEdit, stInterrupt, stSetMode, stIsClaude, stCodeFiles, stEditsOf, stShownPath, stqw, stfGo, stfFindOpen, toast, stjw, projectMenu, staw, stAsideOpen, stAutoName, stAutoOpen, stsw, stPrefsOpen, stgw, stPluginsOpen, stCanAside, StudioTranscript */
const STO_WORDS = {
  ru: {
    empty: 'Здесь появятся план, задачи, правки и файлы этого чата.', tasks: 'Задачи', plan: 'План', wait: 'ждёт ответа', helpers: 'Помощники', busy: 'работает', done: 'готово', changes: 'Правки', files: (n) => `Изменено файлов: ${n}`, docs: 'Документы и картинки', sites: 'Сайты',
    commands: 'Список команд', ph: 'Что сделать?', none: 'Такой команды нет', chat: 'Этот чат', move: 'Переход', panel: 'Панель', studio: 'Студия',
    c: { newChat: 'Новый чат', reopen: 'Вернуть закрытый чат', up: 'Чат выше в списке', down: 'Чат ниже в списке', back: 'Назад к прошлому чату', fwd: 'Вперёд', tabPrev: 'Предыдущая вкладка панели', tabNext: 'Следующая вкладка панели', find: 'Найти чат', repo: 'Добавить репозиторий', rename: 'Переименовать чат', pin: 'Закрепить чат', unpin: 'Открепить чат', unread: 'Отметить непрочитанным', copy: 'Скопировать разговор', fork: 'Продолжить в новом чате', stop: 'Остановить агента', prev: 'К прошлому своему сообщению', next: 'К следующему своему сообщению', file: 'Открыть файл', wide: 'Панель на всю ширину', close: 'Закрыть панель', model: 'Выбрать модель', group: 'Чаты по репозиториям или по состоянию', wb: 'Открыть Workbench', mAsk: 'Режим: спрашивать обо всём', mEdits: 'Режим: правки без вопросов', mPlan: 'Режим: сначала план' },
  },
  en: {
    empty: 'This chat’s plan, tasks, changes and files will be here.', tasks: 'Tasks', plan: 'Plan', wait: 'waits for an answer', helpers: 'Helpers', busy: 'working', done: 'done', changes: 'Changes', files: (n) => `Files changed: ${n}`, docs: 'Documents and pictures', sites: 'Sites',
    commands: 'All commands', ph: 'What to do?', none: 'No such command', chat: 'This chat', move: 'Go to', panel: 'Panel', studio: 'Studio',
    c: { newChat: 'New chat', reopen: 'Reopen the closed chat', up: 'Chat above in the list', down: 'Chat below in the list', back: 'Back to the last chat', fwd: 'Forward', tabPrev: 'Previous panel tab', tabNext: 'Next panel tab', find: 'Find a chat', repo: 'Add a repository', rename: 'Rename the chat', pin: 'Pin the chat', unpin: 'Unpin the chat', unread: 'Mark as unread', copy: 'Copy the conversation', fork: 'Continue in a new chat', stop: 'Stop the agent', prev: 'Your previous message', next: 'Your next message', file: 'Open a file', wide: 'Panel at full width', close: 'Close the panel', model: 'Choose a model', group: 'Chats by repository or by state', wb: 'Open the Workbench', mAsk: 'Mode: ask about everything', mEdits: 'Mode: edits without questions', mPlan: 'Mode: plan first' },
  },
  ko: {
    empty: '이 채팅의 계획, 작업, 변경 사항, 파일이 여기에 표시됩니다.', tasks: '작업', plan: '계획', wait: '답변 대기 중', helpers: '도우미', busy: '작업 중', done: '완료', changes: '변경 사항', files: (n) => `변경된 파일: ${n}개`, docs: '문서와 이미지', sites: '사이트',
    commands: '모든 명령', ph: '무엇을 할까요?', none: '해당하는 명령이 없습니다', chat: '이 채팅', move: '이동', panel: '패널', studio: '스튜디오',
    c: { newChat: '새 채팅', reopen: '닫은 채팅 다시 열기', up: '목록의 위 채팅', down: '목록의 아래 채팅', back: '이전 채팅으로', fwd: '앞으로', tabPrev: '이전 패널 탭', tabNext: '다음 패널 탭', find: '채팅 찾기', repo: '저장소 추가', rename: '채팅 이름 바꾸기', pin: '채팅 고정', unpin: '채팅 고정 해제', unread: '읽지 않음으로 표시', copy: '대화 복사', fork: '새 채팅에서 계속', stop: '에이전트 중지', prev: '내 이전 메시지', next: '내 다음 메시지', file: '파일 열기', wide: '패널 전체 너비', close: '패널 닫기', model: '모델 선택', group: '저장소별 또는 상태별 채팅', wb: '워크벤치 열기', mAsk: '모드: 모두 묻기', mEdits: '모드: 묻지 않고 수정', mPlan: '모드: 계획 먼저' },
  },
};
const stow = () => STO_WORDS[ST.lang] || STO_WORDS.en;

// ---------------------------------------------------------------- the overview

const ST_DOC = /\.(?:md|mdx|txt|pdf|docx?|xlsx?|csv|pptx?|html?|svg|png|jpe?g|gif|webp)$/i;
// What the overview says of a chat. Pure over its model.
function stOverviewOf(m) {
  const steps = m.turns.flatMap((t) => t.items).flatMap((i) => (i.type === 'steps' ? i.steps : []));
  const seen = new Set();
  return {
    tasks: m.plan || [],
    helpers: steps.filter((s) => /^(Task|Agent)$/.test(s.tool) && (s.input.description || s.input.subagent_type)).slice(-8),
    docs: [...m.files.values()].filter((f) => f.created && ST_DOC.test(f.abs)).slice(-30).reverse(),
    sites: steps.filter((s) => s.place).map((s) => s.place).reverse().filter((u) => { const o = u.replace(/[?#].*$/, ''); return !seen.has(o) && seen.add(o); }).slice(0, 6),
  };
}
function stOverviewHtml(t, k) {
  const w = stow();
  if (!k) return `<p class="st-p-none">${esc(w.empty)}</p>`;
  const o = stOverviewOf(k.model), doc = k.model.planDoc, changed = stCodeFiles(k).length;
  const live = stStatus(t) === 'work' || stStatus(t) === 'needs';
  const part = (name, body) => (body ? `<section class="st-ov"><h3>${esc(name)}</h3>${body}</section>` : '');
  const row = (attr, ic, label, small = '') => `<button type="button" class="st-ov-row" ${attr}>${icon(ic, 14)}<span>${esc(label)}</span>${small ? `<small>${esc(small)}</small>` : ''}</button>`;
  const html = part(w.plan, doc ? row('data-ptab="plan"', 'layers', StudioTranscript.planTitle(doc.text) || w.plan, doc.state === 'asked' && live ? w.wait : '') : '')
    + part(w.tasks, o.tasks.map((x) => `<div class="st-ov-task ${esc(x.status)}">${x.status === 'completed' ? icon('check', 13) : '<i></i>'}<span>${esc(x.status === 'in_progress' ? x.active : x.text)}</span></div>`).join(''))
    + part(w.helpers, o.helpers.length ? `<div class="st-hps">${o.helpers.map((h) => stHelperRow(k, h, live)).join('')}</div>` : '')
    + part(w.changes, changed ? row('data-ptab="diff"', 'pencil', w.files(changed)) : '')
    + part(w.docs, o.docs.map((f) => row(`data-openfile="${esc(f.rel || f.abs)}" title="${esc(f.rel || f.abs)}"`, 'file', basename(f.abs))).join(''))
    + part(w.sites, o.sites.map((u) => row(`data-ovsite="${esc(u)}" title="${esc(u)}"`, 'globe', u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 80))).join(''));
  return html || `<p class="st-p-none">${esc(w.empty)}</p>`;
}

// ---------------------------------------------------------------- ⇧⌘P

// Every command that makes sense right now: { group, name, keys, run }.
function stCommands() {
  const w = stow(), c = w.c, t = stCurrent(), k = t && stTask(t), out = [];
  const add = (group, name, run, keys = '') => out.push({ group, name, run, keys });
  add(w.studio, c.newChat, () => stNewChat(), stKeyText('⇧⌘O', 'Ctrl+Shift+O'));
  add(w.studio, c.find, () => stjOpen(), IS_MAC ? '⌘J' : 'Ctrl+J');
  add(w.studio, c.reopen, () => stReopen(), stKeyText('⇧⌘T', 'Ctrl+Shift+T'));
  add(w.studio, c.repo, () => projectMenu($('#st-add')));
  add(w.studio, c.group, () => $('#st-group').click());
  add(w.studio, c.model, () => $('[data-llm-open], [data-who-open]', ST.el)?.click());
  add(w.studio, stAutoName(), () => stAutoOpen());
  add(w.studio, stsw().title, () => stPrefsOpen());
  add(w.studio, stgw().title, () => stPluginsOpen(true));
  add(w.studio, c.wb, () => stShow('workbench'));
  if (t && k) {
    if (stStatus(t) === 'work') add(w.chat, c.stop, () => stInterrupt(t));
    add(w.chat, c.rename, () => stTitleEdit(t.id));
    add(w.chat, stPinned(t) ? c.unpin : c.pin, () => { stPin(t); stRender(); });
    if (stStatus(t) === 'idle') add(w.chat, c.unread, () => { stMarkUnread(t); stRender(); });
    if (k.model.turns.length) add(w.chat, c.copy, () => navigator.clipboard.writeText(stChatText(k, stTitle(t))).then(() => toast(stjw().copied), () => {}));
    if (stCanFork(t)) add(w.chat, c.fork, () => stFork(t));
    if (stIsClaude(t) && !t.exited && stStatus(t) === 'idle') for (const [m, name] of [['ask', c.mAsk], ['edits', c.mEdits], ['plan', c.mPlan]]) add(w.chat, name, () => stSetMode(t, m));
    if (stCanAside(t)) add(w.chat, staw().ph.replace('…', ''), () => stAsideOpen());
    if (k.model.turns.length) {
      add(w.move, c.prev, () => stPromptStep(-1), stKeyText('⌘↑', 'Ctrl+↑'));
      add(w.move, c.next, () => stPromptStep(1), stKeyText('⌘↓', 'Ctrl+↓'));
    }
  }
  add(w.move, c.up, () => stChatStep(-1), stKeyText('⌥↑', 'Alt+↑'));
  add(w.move, c.down, () => stChatStep(1), stKeyText('⌥↓', 'Alt+↓'));
  add(w.move, c.back, () => stGo(-1), stKeyText('⌘[', 'Ctrl+['));
  add(w.move, c.fwd, () => stGo(1), stKeyText('⌘]', 'Ctrl+]'));
  add(w.move, c.file, () => stfFindOpen(), IS_MAC ? '⌘P' : 'Ctrl+P');
  for (const b of document.querySelectorAll('.st-ptabs [data-ptab]')) if (!b.hidden || b.dataset.ptab === 'side') add(w.panel, b.textContent, () => stPanel(b.dataset.ptab));
  if (t) add(w.panel, stcw().title, () => stPanel('ctx'));
  if (STP.tab) {
    add(w.panel, c.tabPrev, () => stTabStep(-1), stKeyText('⇧⌘,', 'Ctrl+Shift+,'));
    add(w.panel, c.tabNext, () => stTabStep(1), stKeyText('⇧⌘.', 'Ctrl+Shift+.'));
    add(w.panel, c.wide, () => stPanelWide(), stKeyText('⇧⌘\\', 'Ctrl+Shift+\\'));
    add(w.panel, c.close, () => stPanel(''), IS_MAC ? '⇧⌘B' : 'Ctrl+Shift+B');
  }
  return out;
}
const STO = { el: null, at: 0, rows: [], all: [] };
function stoClose() { STO.el?.remove(); STO.el = null; }
function stoDraw() {
  const w = stow(), words = STO.el.querySelector('input').value.toLowerCase().split(/\s+/).filter(Boolean);
  STO.rows = STO.all.filter((c) => words.every((x) => `${c.group} ${c.name}`.toLowerCase().includes(x)));
  STO.at = Math.max(0, Math.min(STO.at, STO.rows.length - 1));
  let html = '', group = '';
  STO.rows.forEach((c, i) => {
    if (c.group !== group) { group = c.group; html += `<div class="st-j-g">${esc(group)}</div>`; }
    html += `<button type="button" role="option" id="st-o-${i}" class="st-j-row${i === STO.at ? ' on' : ''}" aria-selected="${i === STO.at}" data-cmd="${i}"><span>${esc(c.name)}</span><small></small>${c.keys ? `<kbd>${esc(c.keys)}</kbd>` : ''}</button>`;
  });
  const list = STO.el.querySelector('.st-j-list');
  list.innerHTML = html || `<div class="st-j-g">${esc(w.none)}</div>`;
  STO.el.querySelector('input').setAttribute('aria-activedescendant', STO.rows.length ? `st-o-${STO.at}` : '');
  list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function stoPick(i) {
  const c = STO.rows[i];
  if (!c) return;
  stoClose();
  c.run();
}
function stoOpen() {
  stjClose();
  stoClose();
  const w = stow(), el = document.createElement('div');
  el.id = 'st-commands';
  el.innerHTML = `<div class="st-j-box" role="dialog" aria-label="${esc(w.commands)}"><input type="text" role="combobox" aria-expanded="true" aria-controls="st-o-list" placeholder="${esc(w.ph)}" aria-label="${esc(w.commands)}" autocomplete="off" spellcheck="false"><div class="st-j-list" id="st-o-list" role="listbox"></div></div>`;
  STO.el = el;
  STO.at = 0;
  STO.all = stCommands();
  ST.el.appendChild(el);
  const input = el.querySelector('input');
  input.addEventListener('input', () => { STO.at = 0; stoDraw(); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && STO.rows.length) { STO.at = (STO.at + step + STO.rows.length) % STO.rows.length; stoDraw(); } else if (e.key === 'Enter') stoPick(STO.at);
    else if (e.key === 'Escape') { stoClose(); $('#st-input')?.focus({ preventScroll: true }); } else if (!step) return;
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener('pointerdown', (e) => { if (e.target === el) stoClose(); });
  el.addEventListener('click', (e) => { const r = e.target.closest('[data-cmd]'); if (r) stoPick(Number(r.dataset.cmd)); });
  stoDraw();
  input.focus();
}
document.addEventListener('keydown', (e) => {
  if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || !S.project || e.code !== 'KeyP' || !e.shiftKey || e.altKey || !(IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return;
  e.preventDefault();
  e.stopPropagation();
  if (STO.el) stoClose(); else stoOpen();
}, true);
