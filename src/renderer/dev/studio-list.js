/* Meridian Studio — the list on the left: repositories, each with its chats (chat-repos.js keeps
 * them), or the same chats by what they need: waiting for the person, working, done, the rest. The
 * repository's name stays under each chat then, so it is always clear where an agent works.
 * «N waiting» above the list goes to the next chat with a question. A click on a chat of another
 * repository opens that repository too; the agents of the others go on.
 * Loads before studio.js; uses its globals when called.
 */
const STL_WORDS = {
  ru: {
    newChat: 'Новый чат', repos: 'Репозитории', byState: 'По состоянию', toState: 'Показать по состоянию', toRepos: 'Показать по репозиториям',
    needs: (n) => `Ждёт тебя: ${n}`, needsTitle: 'Открыть чат, который ждёт ответа', states: { needs: 'Ждёт тебя', work: 'Работает', done: 'Готово', idle: 'Раньше' },
    add: 'Добавить репозиторий', drop: (n) => `Убрать ${n} из списка`, fold: 'Свернуть чаты', unfold: 'Показать чаты', newIn: (n) => `Новый чат в ${n}`, home: 'Без репозитория', none: 'Чатов пока нет',
    hello: (n) => `Что делаем в ${n}?`, helloHome: 'Что сделаем?', pickRepo: 'Выбрать репозиторий', copy: 'Своя копия проекта',
    copyOn: 'Чат работает в отдельной копии на своей ветке. Твои файлы не меняются, пока ты не заберёшь правки', copyOff: 'Чат меняет файлы прямо в проекте',
    limit: (p, at) => `Осталось ${p}% лимита${at ? ` · обновится в ${at}` : ''}`, limitTitle: 'Лимит Claude на 5 часов', ctx: (p) => `Контекст заполнен на ${p}%`, ctxTitle: 'Сколько места занял разговор. /compact сожмёт его', phone: 'Открыть на телефоне', bring: 'Забрать правки в проект…',
  },
  en: {
    newChat: 'New chat', repos: 'Repositories', byState: 'By state', toState: 'Group by state', toRepos: 'Group by repository',
    needs: (n) => `Waiting for you: ${n}`, needsTitle: 'Open the chat that waits for an answer', states: { needs: 'Waiting for you', work: 'Working', done: 'Done', idle: 'Earlier' },
    add: 'Add a repository', drop: (n) => `Remove ${n} from the list`, fold: 'Hide its chats', unfold: 'Show its chats', newIn: (n) => `New chat in ${n}`, home: 'No repository', none: 'No chats yet',
    hello: (n) => `What are we doing in ${n}?`, helloHome: 'What shall we do?', pickRepo: 'Choose a repository', copy: 'Own copy of the project',
    copyOn: 'The chat works in a separate copy on its own branch. Your files stay as they are until you bring its changes in', copyOff: 'The chat changes the project’s files directly',
    limit: (p, at) => `${p}% of the limit left${at ? ` · resets at ${at}` : ''}`, limitTitle: 'Claude’s 5-hour limit', ctx: (p) => `${p}% of the context used`, ctxTitle: 'How full this conversation is. /compact shortens it', phone: 'Open on phone', bring: 'Bring changes into the project…',
  },
  ko: {
    newChat: '새 채팅', repos: '저장소', byState: '상태별', toState: '상태별로 보기', toRepos: '저장소별로 보기',
    needs: (n) => `응답 필요: ${n}`, needsTitle: '응답을 기다리는 채팅 열기', states: { needs: '응답 필요', work: '작업 중', done: '완료', idle: '이전' },
    add: '저장소 추가', drop: (n) => `목록에서 ${n} 삭제`, fold: '채팅 숨기기', unfold: '채팅 보기', newIn: (n) => `${n}에서 새 채팅`, home: '저장소 없음', none: '아직 채팅이 없습니다',
    hello: (n) => `${n}에서 무엇을 할까요?`, helloHome: '무엇을 할까요?', pickRepo: '저장소 선택', copy: '프로젝트의 별도 사본',
    copyOn: '이 채팅은 자체 브랜치의 별도 사본에서 작업합니다. 변경 사항을 가져오기 전까지 내 파일은 그대로입니다', copyOff: '이 채팅은 프로젝트 파일을 직접 변경합니다',
    limit: (p, at) => `한도 ${p}% 남음${at ? ` · ${at}에 초기화` : ''}`, limitTitle: 'Claude 5시간 한도', ctx: (p) => `컨텍스트 ${p}% 사용`, ctxTitle: '이 대화가 차지하는 공간입니다. /compact로 압축할 수 있습니다', phone: '휴대전화에서 열기', bring: '변경 사항을 프로젝트로 가져오기…',
  },
};
const stlw = () => STL_WORDS[ST.lang] || STL_WORDS.en;
const STL = { by: 'repo', folded: new Set() };
try { if (localStorage.getItem('wb.studioGroup') === 'state') STL.by = 'state'; } catch {}

const stIsHome = (root) => !!root && [ST.info?.home, stHomeRoot()].some((h) => h && stNorm(root) === stNorm(h));
const stRepoName = (root) => (stIsHome(root) ? stlw().home : reposName(root));

// The chats the list shows. (A brand-new one that never started and has ended is left out.)
function stListed(terms) {
  return terms.filter((t) => t.id === ST.current || t.custom || !ST.tasks.get(t.id)?.loaded || ST.tasks.get(t.id)?.model.turns.length || !t.exited);
}

function stRowHtml(t, withRepo) {
  const w = STW();
  const s = stStatus(t);
  const name = stTitle(t);
  const menu = ST.menuFor === t.id
    ? `<div class="st-tmenu" role="menu"><button role="menuitem" data-rename="${esc(t.id)}">${icon('pencil', 13)}<span>${esc(w.rename)}</span></button>${stMenuExtra(t)}${copyOf(t) ? `<button role="menuitem" data-bring="${esc(t.id)}">${icon('arrowRight', 13)}<span>${esc(stlw().bring)}</span></button>` : ''}${termIsClaude(t) && !t.exited ? `<button role="menuitem" data-phone="${esc(t.id)}">${icon('external', 13)}<span>${esc(stlw().phone)}</span></button>` : ''}<button role="menuitem" data-reveal="${esc(t.id)}">${icon('folder', 13)}<span>${esc(w.reveal)}</span></button><button role="menuitem" class="danger" data-delete="${esc(t.id)}">${icon('trash', 13)}<span>${esc(w.deleteTask)}</span></button></div>` : '';
  const under = [withRepo ? stRepoName(reposOf(t)) : '', copyOf(t) ? stlw().copy : ''].filter(Boolean).join(' · ');
  return `<div class="st-task ${s}${t.id === ST.current ? ' active' : ''}${menu ? ' menu-open' : ''}" role="listitem" data-term="${esc(t.id)}" tabindex="0" title="${esc(name)}">${stDot(s)}<span class="st-task-t"><span class="st-task-name">${esc(name)}</span>${under ? `<small>${esc(under)}</small>` : ''}</span><button class="st-tmore" data-tmenu="${esc(t.id)}" title="${esc(w.more)}" aria-label="${esc(w.more)}" aria-haspopup="menu" aria-expanded="${menu ? 'true' : 'false'}">${icon('more', 14)}</button>${menu}</div>`;
}

function stRenderTasks(terms) {
  const l = stlw();
  const list = $('#st-task-list');
  const shown = stInOrder(stListed(terms));
  const waiting = shown.filter((t) => stStatus(t) === 'needs');
  const need = $('#st-need');
  need.hidden = !waiting.length;
  const needHtml = waiting.length ? `${stDot('needs')}<span>${esc(l.needs(waiting.length))}</span>` : '';
  if (need.dataset.html !== needHtml) { need.innerHTML = needHtml; need.dataset.html = needHtml; }
  const by = $('#st-group');
  const state = STL.by === 'state';
  $('#st-group-t').textContent = state ? l.byState : l.repos;
  by.title = state ? l.toRepos : l.toState;
  by.setAttribute('aria-label', by.title);
  by.setAttribute('aria-pressed', String(state));
  let html = '';
  const pins = shown.filter(stPinned);
  if (pins.length) html += `<div class="st-ghead" data-state="pinned"><span class="st-gname">${esc(stjw().pinned)}</span></div>${pins.map((t) => stRowHtml(t, true)).join('')}`;
  const rest = shown.filter((t) => !stPinned(t));
  if (state) {
    for (const s of ['needs', 'work', 'done', 'idle']) {
      const own = rest.filter((t) => (['needs', 'work', 'done'].includes(stStatus(t)) ? stStatus(t) : 'idle') === s);
      if (own.length) html += `<div class="st-ghead" data-state="${s}"><span class="st-gname">${esc(l.states[s])}</span></div>${own.map((t) => stRowHtml(t, true)).join('')}`;
    }
  } else {
    // (Studio's own folder is a group only while it's open or has chats.)
    for (const root of reposRoots()) {
      const own = rest.filter((t) => reposOf(t) === root);
      if (stIsHome(root) && !own.length && S.project?.root !== root) continue;
      const folded = STL.folded.has(root) && own.length;
      const name = stRepoName(root);
      html += `<div class="st-ghead repo${S.project?.root === root ? ' here' : ''}${folded ? ' folded' : ''}" data-root="${esc(root)}"><button type="button" class="st-gfold" data-gfold="${esc(root)}" aria-expanded="${!folded}" title="${esc(folded ? l.unfold : l.fold)}">${icon('chevronDown', 12)}<span class="st-gname" title="${esc(root)}">${esc(name)}</span>${folded && own.some((t) => stStatus(t) === 'needs') ? stDot('needs') : ''}</button><button type="button" class="st-gnew" data-gnew="${esc(root)}" title="${esc(l.newIn(name))}" aria-label="${esc(l.newIn(name))}">${icon('plus', 13)}</button>${reposRoots().length > 1 && !stIsHome(root) ? `<button type="button" class="st-gnew st-gdrop" data-gdrop="${esc(root)}" title="${esc(l.drop(name))}" aria-label="${esc(l.drop(name))}">${icon('x', 12)}</button>` : ''}</div>`;
      if (!folded) html += own.map((t) => stRowHtml(t, false)).join('') || (pins.some((t) => reposOf(t) === root) ? '' : `<div class="st-gnone">${esc(l.none)}</div>`);
    }
  }
  if (list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; }
  stMenuPlace(list);
  $('#st-new').classList.toggle('active', !ST.current);
}

// The open menu floats above everything (the list clips sideways), under its «…», on screen.
function stMenuPlace(list) {
  const menu = list.querySelector('.st-tmenu');
  const more = menu && menu.parentElement.querySelector('.st-tmore');
  if (!more) return;
  const b = more.getBoundingClientRect();
  const h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, b.left))}px`;
  menu.style.top = `${b.bottom + 4 + h > innerHeight - 8 ? Math.max(8, b.top - 4 - h) : b.bottom + 4}px`;
}

// A chat on screen, in its repository: its files, changes and new chats are that repository's.
async function stOpenChat(id) {
  const t = stTerms().find((x) => x.id === id);
  if (!t) return;
  const was = ST.current;
  stAutoClose();
  stPrefsClose();
  stPluginsClose();
  ST.current = id;
  ST.chosen = true;
  ST.preview = null;
  stTasksOverlay(false);
  stTask(t).seen = true;
  stTask(t).marked = false;
  if (stTask(t).toTerminal) { stTask(t).toTerminal = false; stShow('workbench'); }
  if (was !== id) { stTaskSwitched(); stPanelSwitched(t); }
  stRender();
  if (t.root && S.project && (t.root !== S.project.root || REPOS.busy)) {
    REPOS.last.set(t.root, t.id);
    // (Kept their unsaved file: the chat still shows, in the folder that stays open.)
    await reposOpen(t.root);
    stRender();
  }
}

// A new chat, in a repository when it's named.
async function stNewChat(root = '') {
  stPluginsClose();
  stAutoClose();
  stPrefsClose();
  ST.current = '';
  ST.chosen = true;
  ST.preview = null;
  stTasksOverlay(false);
  stTaskSwitched();
  stPanelSwitched(null);
  if (root && root !== S.project?.root && !(await reposOpen(root))) { stRender(); return; }
  stRender();
  $('#st-input').focus({ preventScroll: true });
}

// A repository out of the list (its folder stays). Its chat was on screen: a new one instead.
async function stDropRepo(root) {
  const gone = await reposForget(root);
  if (gone && ST.current && !stTerms().some((t) => t.id === ST.current)) await stNewChat();
  stRender();
}

function stListBuild(el) {
  $('#st-need', el).addEventListener('click', () => {
    const waiting = stListed(stTerms()).filter((t) => stStatus(t) === 'needs');
    const i = waiting.findIndex((t) => t.id === ST.current);
    const next = waiting[(i + 1) % waiting.length];
    if (next) stOpenChat(next.id);
  });
  $('#st-group', el).addEventListener('click', () => {
    STL.by = STL.by === 'state' ? 'repo' : 'state';
    try { localStorage.setItem('wb.studioGroup', STL.by); } catch {}
    stRender();
  });
  $('#st-auto', el).addEventListener('click', () => { stPrefsClose(); stPluginsClose(); stAutoOpen(); });
  $('#st-plug', el).addEventListener('click', () => { stPrefsClose(); stAutoClose(); stPluginsOpen(true); });
  $('#st-limit', el).addEventListener('click', (e) => { if (e.target.closest('[data-cxopen]')) stPanel(STP.tab === 'ctx' ? '' : 'ctx'); });
  $('#st-prefs-btn', el).addEventListener('click', () => { stAutoClose(); stPluginsClose(); stPrefsOpen(); });
  $('#st-add', el).addEventListener('click', (e) => projectMenu(e.currentTarget));
}
// The list's own buttons; true when it was one of them.
function stListClick(e) {
  const fold = e.target.closest('[data-gfold]');
  if (fold) { if (!STL.folded.delete(fold.dataset.gfold)) STL.folded.add(fold.dataset.gfold); stRender(); return true; }
  const add = e.target.closest('[data-gnew]');
  if (add) { stNewChat(add.dataset.gnew); return true; }
  const drop = e.target.closest('[data-gdrop]');
  if (drop) { stDropRepo(drop.dataset.gdrop); return true; }
  return false;
}

// A new chat: what for, in which repository, and whether in its own copy of it.
function stHelloHtml() {
  const l = stlw();
  const home = stAtHome();
  const copy = !home && !!SCM.repo;
  return `<div class="st-hello"><h2>${esc(home ? l.helloHome : l.hello(S.project?.name || ''))}</h2>
    <div class="st-hello-acts"><button type="button" class="st-btn" data-pickrepo>${icon('folder', 14)}<span>${esc(home ? l.pickRepo : S.project?.name || '')}</span>${icon('chevronDown', 12)}</button>${copy ? `<button type="button" class="st-btn st-copy" data-copyon role="switch" aria-checked="${COPY.on}"><i aria-hidden="true"></i><span>${esc(l.copy)}</span></button>` : ''}</div>
    ${copy ? `<p>${esc(COPY.on ? l.copyOn : l.copyOff)}</p>` : ''}</div>`;
}
function stHelloClick(e) {
  const pick = e.target.closest('[data-pickrepo]');
  if (pick) { projectMenu(pick); return true; }
  if (!e.target.closest('[data-copyon]')) return false;
  COPY.on = !COPY.on;
  try { localStorage.setItem('wb.chatCopy', COPY.on ? '1' : '0'); } catch {}
  stRender();
  return true;
}

// What is left of the 5-hour limit, and when it starts over.
function stRenderLimit() {
  const box = $('#st-limit');
  const u = typeof ciLimits === 'function' ? ciLimits() : null;
  const t = stCurrent();
  // How full the conversation is (Claude Code shortens it by itself near the end).
  const full = t && typeof CI !== 'undefined' ? (CI.usage[t.id] || CI.ctx[t.id])?.context_pct : null;
  const ctx = full != null ? stlw().ctx(Math.round(full)) : '';
  const on = u?.five_hour_pct != null;
  box.hidden = !on && !ctx;
  const put = (html) => { if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; } };
  if (!on) { put(ctx && stcButton(full)); box.title = ''; box.classList.remove('low'); return; }
  const ms = u.five_hour_reset ? u.five_hour_reset * (u.five_hour_reset < 1e12 ? 1000 : 1) : 0;
  const at = ms > Date.now() ? new Date(ms).toLocaleTimeString(ST.lang, { hour: '2-digit', minute: '2-digit' }) : '';
  const left = Math.max(0, 100 - Math.round(u.five_hour_pct));
  put(`${ctx ? `${stcButton(full)} · ` : ''}<span title="${esc(stlw().limitTitle)}">${esc(stlw().limit(left, at))}</span>`);
  box.classList.toggle('low', left <= 15);
}
