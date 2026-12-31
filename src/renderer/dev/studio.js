/* Meridian Studio — the Workbench's agent sessions (Claude Code, or whichever coding agent the
 * person has: studio-agents.js) as a chat, for people who don't use a terminal (designers, managers). A second view of the same page and the same terminals: the
 * "Студия | Workbench" switch shows one or the other, the session goes on underneath.
 *
 *   task list (each Claude Code terminal) | chat: steps in plain words, questions as cards, files |
 *   result: the site (in split view, Boost До/После + undo), pictures and documents
 *
 * Inert unless Meridian has Studio on (wb.studioInfo().enabled). Uses workbench.js's globals
 * (S, launch, termName, activateTerm, pickProject, openRecent, toast…), studio-words.js and
 * studio-transcript.js. Every text from the session is set with textContent or esc().
 */

// A camera for "took a screenshot" (icons.js has none).
if (typeof ICON_PATHS === 'object' && !ICON_PATHS.camera) {
  ICON_PATHS.camera = '<path d="M4.5 8.5a2 2 0 0 1 2-2h1.8l1.5-2h4.4l1.5 2h1.8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.3"/>';
}

const ST = {
  on: false,
  lang: WB_KO ? 'ko' : WB_ZH ? 'zh' : /^ru\b/i.test(document.documentElement.lang || navigator.language || '') ? 'ru' : 'en',
  persona: 'designer',
  view: 'studio',        // 'studio' | 'workbench'
  current: '',           // the task (terminal id) shown
  tasks: new Map(),      // term id -> task state
  mission: {},           // term id -> Mission Control's status, questions, steps
  preview: null,         // { kind: 'file' | 'shot', key }
  timer: null,
  el: null,
  sending: false,
};
// (Its words name the agent of the task in sight, or the one a new task starts with: «Claude» is
// «OpenCode» for an OpenCode task.)
const STW = () => StudioAgents.words(StudioWords.T[ST.lang], stWhoKind());
// ⌘/⌥/Finder on a Mac, Ctrl/Alt/«папке» elsewhere (studio-words.js keeps tokens).
const isMac = typeof wb !== 'undefined' && wb.platform === 'darwin';
StudioWords.forPlatform(isMac);

function stTask(t) {
  let k = ST.tasks.get(t.id);
  if (!k) {
    k = { id: t.id, model: StudioTranscript.newModel(), offset: 0, loaded: false, queue: [], answered: [], seen: true,
      lastStatus: '', site: '', boost: null, siteOpened: false, thumbs: new Map(), reading: false };
    ST.tasks.set(t.id, k);
  }
  return k;
}

// Studio's tasks: every agent session open in the Workbench (started in Studio, or reopened there
// with Resume), so a session picked up again is never missing from Studio.
const stTerms = () => (typeof S !== 'undefined' ? S.terms.filter((t) => StudioAgents.isAgent(t.kind) && !t.closed && !ST.gone?.has(t.id)) : []);
const stCurrent = () => stTerms().find((t) => t.id === ST.current) || null;
const stIsClaude = (t) => !!t && t.kind === 'claude';

// ---------------------------------------------------------------- who works: the agent and its model

// The agents Studio can start (installed, as the Workbench found them; signed in or can't tell, as
// ⌘J checks it), and who a new task starts with: the one picked last, else Claude Code, else the
// first there is (only OpenCode on this computer: OpenCode).
const ST_AGENT_KEY = 'meridian.studio.agent';
const stAgents = () => StudioAgents.available(typeof S !== 'undefined' ? S.info?.agents : null, typeof S !== 'undefined' ? S.signIns : null);
function stAgentForNew() {
  let saved = '';
  try { saved = localStorage.getItem(ST_AGENT_KEY) || ''; } catch {}
  return StudioAgents.pick(stAgents(), ST.agent || saved) || 'claude';
}
// The agent the words speak of: the task's, or the next task's.
function stWhoKind() {
  const t = typeof S !== 'undefined' ? S.terms?.find((x) => x.id === ST.current && StudioAgents.isAgent(x.kind)) : null;
  return t?.kind || (typeof S !== 'undefined' && S.info?.agents ? stAgentForNew() : 'claude');
}
const stReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- status (shared with the chats list)

// The four dots of the Workbench chats list. That module (when it's there) decides; else Mission
// Control's state for the terminal: a question → needs you; running → working; finished and not
// looked at → done; otherwise nothing.
// (Marked unread by hand: the mark of a finished one, until it's opened.)
function stStatus(t) {
  const s = stStatusNow(t);
  return s === 'idle' && ST.tasks.get(t.id)?.marked ? 'done' : s;
}
// Claude Code always; Gemini, Qwen Code and Droid once an event of theirs has come (mission_control.cc:
// their hooks may be off in the person's settings).
const stReports = (t) => !!StudioAgents.AGENTS[t.kind]?.hooks || (typeof SessionStatus !== 'undefined' && !!SessionStatus?.get?.(t.id)?.state);
function stStatusNow(t) {
  // A question on screen is the task waiting for the person, whatever else says otherwise: the row's
  // dot and the card always agree.
  if (!t.exited && (ST.mission[t.id]?.asks?.length || stPlanOnScreen(t))) return 'needs';
  // An agent whose hooks haven't reported: what its screen shows (a turn running, a question).
  if (!stReports(t)) return stScreenStatus(t);
  // Stopped with ■: Claude Code fires no Stop hook on an interrupt, so the hooks would say «working»
  // forever. Idle until a new hook event (stInterrupted).
  if (stInterrupted(t)) return 'idle';
  // The chats list's module (session-status.js), when this build has it.
  if (typeof SessionStatus !== 'undefined' && SessionStatus?.get) {
    try {
      const s = SessionStatus.get(t.id)?.state;
      if (s) return s === 'working' ? 'work' : s;
    } catch {}
  }
  const m = ST.mission[t.id];
  const k = ST.tasks.get(t.id);
  if (t.exited) return 'idle';
  if (m?.asks?.length || m?.status === 'waiting') return 'needs';
  if (m && ['thinking', 'tool', 'starting'].includes(m.status)) return m.status === 'starting' && !k?.model.turns.length ? 'idle' : 'work';
  if (k && !k.seen) return 'done';
  return 'idle';
}

// From the screen of an agent that doesn't report to Mission Control: working while its «esc to
// interrupt» (or its own words for it) shows, waiting when it shows a numbered question, done when a
// turn ended while the person looked elsewhere.
function stScreenStatus(t) {
  const k = ST.tasks.get(t.id);
  if (t.exited) return 'idle';
  if (stInterrupted(t)) return 'idle';
  const busy = stScreenBusy(t);
  if (busy) { if (k) k.wasBusy = Date.now(); return 'work'; }
  const ask = k?.model.turns.length || k?.sentAt ? stScreenAsk(t) : null;
  if (ask && ask.question && ask.options.length >= 2) return 'needs';
  // Sent and not yet running on its screen: working (its first seconds).
  if (k?.sentAt && (!k.wasBusy || k.wasBusy < k.sentAt) && Date.now() - k.sentAt < 4000) return 'work';
  if (k && !k.seen) return 'done';
  return 'idle';
}

// ---------------------------------------------------------------- ■ stop (Esc, as in the terminal)

// What the hooks say about a task, as one string: any new hook event changes it.
function stHookSig(t) {
  let s = '';
  try { if (typeof SessionStatus !== 'undefined' && SessionStatus?.get) s = JSON.stringify({ ...(SessionStatus.get(t.id) || {}), since: 0 }); } catch {}
  const m = ST.mission[t.id];
  return `${s}|${m ? JSON.stringify([m.status || '', (m.asks || []).map((a) => a.id)]) : ''}`;
}

// Stopped by the person and nothing new since: the hooks' «working» is stale. (Until its screen
// confirms the stop, events are the stopped turn's last ones, not new work: stConfirmInterrupt.)
function stInterrupted(t) {
  const k = ST.tasks.get(t.id);
  const i = k?.interrupted;
  if (!i) return false;
  if (t.exited || (i.confirmed && stHookSig(t) !== i.sig)) { k.interrupted = null; return false; }
  return true;
}

// Claude Code's screen while a turn runs: «… esc to interrupt» under the spinner. Gone (it reads
// «Interrupted», the prompt is back): stopped.
const stScreenBusy = (t) => StudioAgents.busy(t.kind, stScreen(t, 14));
const stStopKey = (t) => StudioAgents.AGENTS[t.kind]?.stop || '\x1b';
const ST_ESC_AGAIN_MS = 150;

// ■: Esc to Claude Code, and the task idle here at once (no live line, the send button back, no
// «Claude пока не ответил» for this turn). What waited in the queue goes back into the box, as
// Claude Code does with its own queue.
function stInterrupt(t) {
  const k = stTask(t);
  wb.ptyWrite(t.id, stStopKey(t));
  k.interrupted = { sig: stHookSig(t), at: Date.now() };
  k.stuck = false;
  const input = $('#st-input');
  if (k.queue.length && input && !input.value.trim()) {
    input.value = k.queue.map((q) => q.text).join('\n\n');
    k.queue = [];
    if (typeof stGrow === 'function') stGrow();
  }
  stRender();
  return stConfirmInterrupt(t, k, k.interrupted);
}

// Checked on its screen: an Esc taken as the start of a key sequence gets a second one (only while
// the turn still runs there, never at the prompt: two there open «rewind»). Once it reads
// «Interrupted» or the prompt is back, what the hooks say then is the new baseline (a late event
// of the stopped turn doesn't bring «working» back). Still running after ~3 s: it didn't take,
// the hooks decide again.
async function stConfirmInterrupt(t, k, mine) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const still = () => k.interrupted === mine && !t.exited;
  const confirm = () => { mine.sig = stHookSig(t); mine.confirmed = true; };
  await wait(ST_ESC_AGAIN_MS);
  if (!still()) return;
  if (stScreenBusy(t)) wb.ptyWrite(t.id, stStopKey(t));
  for (let i = 0; i < 20; i++) {
    await wait(150);
    if (!still()) return;
    if (stScreen(t, 14).trim() && !stScreenBusy(t)) return confirm();
  }
  if (!still()) return;
  // (No screen to read: the stop stands, from what the hooks say now.)
  if (stScreenBusy(t)) { k.interrupted = null; stRender(); } else confirm();
}

function stDot(status) {
  // (Each dot says what it means on hover: the same words as the chats list's dots.)
  const said = STW().dot?.[status];
  if (status === 'work') return `<span class="st-dot work" title="${esc(said)}" aria-label="${esc(said)}"><svg viewBox="0 0 12 12" width="12" height="12"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="1.7"/><path d="M6 1.4a4.6 4.6 0 0 1 4.6 4.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></span>`;
  return said ? `<span class="st-dot ${status}" title="${esc(said)}" aria-label="${esc(said)}"></span>` : `<span class="st-dot ${status}"></span>`;
}

// ---------------------------------------------------------------- boot + switching

async function studioBoot() {
  if (typeof wb.studioInfo !== 'function') return;
  let info;
  try { info = await wb.studioInfo(); } catch { return; }
  if (!info?.enabled) return;
  ST.on = true;
  ST.info = info;
  if (WB_KO || info.lang === 'ko') ST.lang = 'ko';
  else if (WB_ZH || info.lang === 'zh') ST.lang = 'zh';
  else if (info.lang === 'ru' || info.lang === 'en') ST.lang = info.lang;
  document.documentElement.lang = ST.lang === 'zh' ? 'zh-CN' : ST.lang;
  if (['designer', 'manager', 'developer', 'everyday'].includes(info.persona)) ST.persona = info.persona;
  document.body.classList.add('studio-on');
  stBuild();
  stSwitchInTopbar();
  const wanted = new URL(location.href).searchParams.get('view');
  stShow(wanted === 'workbench' ? 'workbench' : wanted === 'studio' || ST.persona !== 'developer' ? 'studio' : 'workbench');
  // (Who the person is, and so Studio or the Workbench first, is asked in the first-run tour and
  // changed in Settings: never here.)
  bus.addEventListener('project', () => { stRender(); });
  if (typeof SessionStatus !== 'undefined' && SessionStatus?.onChange) SessionStatus.onChange(() => stRender());
  document.addEventListener('visibilitychange', stReport);
  ST.timer = setInterval(stTick, 700);
  stTick();
  if (typeof stiSoon === 'function') stiSoon();
}

function studioHostCommand(msg) {
  if (!ST.on || !msg) return;
  if (msg.type === 'studio-point') { stOnPoint(msg); return; }
  if (msg.type === 'mission' && msg.studio && typeof msg.studio === 'object') {
    const before = ST.mission;
    ST.mission = msg.studio;
    for (const t of stTerms()) {
      const k = stTask(t);
      const was = stStatusFrom(before[t.id]);
      const now = stStatusFrom(ST.mission[t.id]);
      // Finished while the person looked elsewhere: a blue dot until they open it.
      if (was === 'work' && now !== 'work' && !(ST.view === 'studio' && ST.current === t.id && !document.hidden)) k.seen = false;
      if (now === 'idle' && k.queue.length) stFlush(t);
    }
    stRender();
  }
}

const stStatusFrom = (m) => (!m ? '' : m.asks?.length || m.status === 'waiting' ? 'needs' : ['thinking', 'tool'].includes(m.status) ? 'work' : 'idle');

function stShow(view) {
  ST.view = view;
  const studio = view === 'studio';
  ST.el.hidden = !studio;
  document.body.classList.toggle('studio-view', studio);
  for (const b of document.querySelectorAll('.st-switch button')) {
    const on = b.dataset.view === view;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  try { const u = new URL(location.href); u.searchParams.set('view', view); history.replaceState(history.state, '', u.href); } catch {}
  if (!studio) window.dispatchEvent(new Event('studio-hidden'));
  stFavicon(studio);
  stReport();
  if (studio) {
    document.title = (stCurrent() && stTitle(stCurrent())) || STW().studio;
    stRender();
    setTimeout(() => $('#st-input')?.focus({ preventScroll: true }), 0);
  } else {
    document.title = S.project?.name || 'Workbench';
    // The same session, in its terminal.
    const t = stCurrent();
    if (t && typeof activateTerm === 'function') { $('#term-area')?.classList.remove('collapsed'); reposShow(t); }
  }
}

// Tells Meridian which session is on screen (its "done, not seen" dot), while Studio is in sight.
let stReported = '';
function stReport() {
  if (typeof SessionStatus === 'undefined' || !SessionStatus?.report) return;
  if (ST.view !== 'studio') { stReported = ''; return; }
  const msg = { on: true, onScreen: document.hidden ? '' : ST.current || '', order: stTerms().map((t) => t.id) };
  const key = JSON.stringify(msg);
  if (key === stReported) return;
  stReported = key;
  try { SessionStatus.report(msg); } catch {}
}

// The tab's icon: Studio's sparkle while Studio shows, the Workbench's </> otherwise.
let stWorkbenchIcon = null;
function stFavicon(studio) {
  const link = document.querySelector('link[rel="icon"]');
  if (!link) return;
  if (stWorkbenchIcon === null) stWorkbenchIcon = link.getAttribute('href');
  link.setAttribute('href', studio
    ? "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%237c7fe0'/%3E%3Cpath d='M16 7.5l2.2 5.6 5.6 2.2-5.6 2.2L16 23.1l-2.2-5.6-5.6-2.2 5.6-2.2z' fill='white'/%3E%3C/svg%3E"
    : stWorkbenchIcon);
}

function stSwitchHtml() {
  const w = STW();
  return `<div class="st-switch" role="tablist" aria-label="${esc(w.studio)} / ${esc(w.workbench)}">
    <button role="tab" data-view="studio">${icon('sparkles', 13)}<span>${esc(w.studio)}</span></button>
    <button role="tab" data-view="workbench">${icon('code', 13)}<span>${esc(w.workbench)}</span></button></div>`;
}

// One switch for both: pinned to the top bar's right edge, the same box in Studio and in the Workbench,
// so going between them never moves it (both bars keep its room free: body.st-has-switch).
function stSwitchInTopbar() {
  if ($('#st-switch-dock')) return;
  const dock = document.createElement('div');
  dock.id = 'st-switch-dock';
  dock.innerHTML = stSwitchHtml();
  document.body.appendChild(dock);
  document.body.classList.add('st-has-switch');
  dock.addEventListener('click', stOnSwitch);
  stPills(dock);
}

// A sliding pill under the picked button of a segmented control. It follows the `on` class (whoever
// sets it) and the control's size.
const stPillCtl = new WeakSet();
function stPills(root) {
  for (const box of (root || document).querySelectorAll('.st-switch, .st-viewseg, .st-seg')) {
    if (stPillCtl.has(box)) continue;
    stPillCtl.add(box);
    const pill = document.createElement('i');
    pill.className = 'st-pill';
    pill.setAttribute('aria-hidden', 'true');
    box.prepend(pill);
    box.classList.add('has-pill');
    const place = () => {
      const on = box.querySelector(':scope > button.on');
      if (!on || !on.offsetWidth) { pill.style.opacity = '0'; return; }
      pill.style.opacity = '';
      box.style.setProperty('--pill-x', `${on.offsetLeft}px`);
      box.style.setProperty('--pill-w', `${on.offsetWidth}px`);
    };
    place();
    // Placed first, animated from then on.
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('pill-ready')));
    new MutationObserver(place).observe(box, { subtree: true, attributes: true, attributeFilter: ['class'] });
    new ResizeObserver(place).observe(box);
  }
}

function stOnSwitch(e) {
  const b = e.target.closest('button[data-view]');
  if (!b) return;
  if (b.dataset.view === 'workbench' && !ST.current && stTerms().length) ST.current = stTerms()[0].id;
  stShow(b.dataset.view);
}

// ---------------------------------------------------------------- the page

function stBuild() {
  const w = STW();
  const el = document.createElement('section');
  el.id = 'studio';
  el.hidden = true;
  el.lang = ST.lang;
  el.innerHTML = `
    <header class="st-head">
      <button class="st-list-h" id="st-list-h" title="${esc(w.tasksShow)}" aria-label="${esc(w.tasksShow)}" aria-expanded="false">${icon('sidebar', 15)}<b id="st-list-n"></b></button>
      <button class="st-new-h" id="st-new-h" title="${esc(w.newTask)}" aria-label="${esc(w.newTask)}">${icon('plus', 15)}</button>
      <div class="st-titles"><span class="st-ttl" id="st-title"></span><span class="st-sub" id="st-sub"></span></div>
      <div class="grow"></div>
      <button type="button" class="st-link" id="st-panel-btn" aria-pressed="false">${icon('sidebar', 15)}</button>
    </header>
    <div class="st-body">
      <aside class="st-tasks" aria-label="${esc(w.tasks)}">
        <button class="st-new" id="st-new">${icon('plus', 14)}<span>${esc(stlw().newChat)}</span></button>
        <button class="st-need" id="st-need" title="${esc(stlw().needsTitle)}" hidden></button>
        <button class="st-past" id="st-past" title="${esc(w.pastTasks)}" aria-haspopup="menu" aria-expanded="false">${icon('history', 14)}<span>${esc(w.pastTasks)}</span></button>
        <button class="st-past" id="st-auto">${icon('clock', 14)}<span>${esc(stAutoName())}</span></button>
        <button class="st-past" id="st-plug" title="${esc(stgw().title)}">${icon('puzzle', 14)}<span>${esc(stgw().title)}</span></button>
        <div class="st-group"><span id="st-group-t"></span><button type="button" id="st-group">${icon('layers', 13)}</button><button type="button" id="st-prefs-btn" title="${esc(stsw().title)}" aria-label="${esc(stsw().title)}">${icon('sliders', 13)}</button></div>
        <div class="st-task-list" id="st-task-list" role="list"></div>
        <button type="button" class="st-add" id="st-add">${icon('plus', 13)}<span>${esc(stlw().add)}</span></button>
      </aside>
      <div class="st-chat">
        <div class="st-feed" id="st-feed" aria-live="polite"></div>
        <div class="st-composer">
          <div class="st-chips" id="st-chips"></div>
          <form class="st-input" id="st-form">
            <div class="st-mention" id="st-mention" role="listbox" hidden></div>
            <textarea id="st-input" rows="1" placeholder="${esc(w.placeholder)}" aria-label="${esc(w.placeholder)}"></textarea>
            <div class="st-input-row"><button type="button" class="st-pick-btn" id="st-attach" aria-haspopup="menu" aria-expanded="false" title="${esc(stcw().add)}" aria-label="${esc(stcw().add)}">${icon('plus', 15)}</button><input type="file" id="st-attach-files" multiple hidden><button type="button" class="st-pick-btn" id="st-pick-btn" hidden title="${esc(w.pickTitle)}" aria-label="${esc(w.pickTitle)}" aria-pressed="false">${stCursorIcon()}</button><div class="st-mode" id="st-model"></div><div class="st-mode" id="st-llm" hidden></div><div class="st-mode" id="st-mode" hidden></div><div class="grow"></div>
              <button type="submit" class="st-send" id="st-send" title="${esc(w.send)}" aria-label="${esc(w.send)}">${icon('arrowUp', 16)}</button></div>
          </form>
          <div class="st-limit" id="st-limit" hidden></div>
        </div>
      </div>
      <div class="st-split" id="st-split" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(w.splitter)}" title="${esc(w.splitterHint)}"><i></i></div>
      <div class="st-stage">${stPanelHtml()}<div class="st-psite"><div class="st-result" id="st-result"></div><div class="st-resultbar st-dock" id="st-resultbar" hidden></div></div></div>
      <div class="st-tsplit" id="st-tsplit" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(w.tasksSplitter)}" title="${esc(w.splitterHint)}"><i></i></div>
    </div>
    <div class="st-pick" id="st-pick" hidden></div>`;
  document.body.appendChild(el);
  ST.el = el;
  stSplitInit(el);
  stTasksSplitInit(el);
  stPills(el);
  stListBuild(el);
  stPanelBuild(el);
  $('#st-new', el).addEventListener('click', () => stNewChat());
  // (The same, from the header, when the window is too narrow for the task list: Studio beside a site.)
  $('#st-list-h', el).addEventListener('click', () => stTasksOverlay());
  $('#st-past', el).addEventListener('click', (e) => { e.stopPropagation(); stPastMenu(); });
  // The task's name at the top renames it in place (a click; the list's «Rename» opens the same).
  $('#st-title', el).addEventListener('click', () => { if (stCurrent()) stTitleEdit(); });
  $('#st-new-h', el).addEventListener('click', () => stNewChat());
  // The task menu acts on pointer-up (and on a key's click): the list redraws while a task works, and
  // a click whose button was redrawn between press and release never arrives.
  const stTaskMenu = (e) => {
    const more = e.target.closest('[data-tmenu]');
    if (more) { ST.menuFor = ST.menuFor === more.dataset.tmenu ? '' : more.dataset.tmenu; stRender(); return true; }
    const rn = e.target.closest('[data-rename]');
    if (rn) { ST.menuFor = ''; stTitleEdit(rn.dataset.rename); return true; }
    const del = e.target.closest('[data-delete]');
    if (del) { ST.menuFor = ''; stTaskDelete(del.dataset.delete); return true; }
    if (stChatAct(e)) return true;
    const own = e.target.closest('[data-bring], [data-phone]');
    if (own) {
      const t = stTerms().find((x) => x.id === (own.dataset.bring || own.dataset.phone));
      ST.menuFor = '';
      stRender();
      if (t && own.dataset.bring) copyBring(t); else if (t) chatPhone(t);
      return true;
    }
    const rv = e.target.closest('[data-reveal]');
    if (rv) { ST.menuFor = ''; stReveal(stTerms().find((x) => x.id === rv.dataset.reveal)); stRender(); return true; }
    return false;
  };
  $('#st-task-list', el).addEventListener('pointerup', (e) => { if (e.button === 0) stTaskMenu(e); });
  $('#st-task-list', el).addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-term]');
    if (!row) return;
    e.preventDefault();
    ST.menuFor = row.dataset.term;
    stRender();
  });
  $('#st-task-list', el).addEventListener('keydown', (e) => {
    if (!e.target.matches('.st-rename')) return;
    if (e.key === 'Enter') { e.preventDefault(); stRenameDone(e.target.value); }
    if (e.key === 'Escape') { e.preventDefault(); stRenameDone(null); }
  });
  $('#st-task-list', el).addEventListener('focusout', (e) => { if (e.target.matches('.st-rename')) stRenameDone(e.target.value); });
  // ⌥⌘K / Ctrl+Alt+K: the folded dock back (the site beside Studio and its tools).
  document.addEventListener('keydown', (e) => {
    if (!ST.on || ST.view !== 'studio' || e.code !== 'KeyK' || !e.altKey || !(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey) return;
    if (stDockUnfold()) e.preventDefault();
  });
  $('#st-task-list', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-tmenu], [data-reveal], [data-bring], [data-phone], [data-rename], [data-delete], [data-chat-act]')) { if (e.detail === 0) stTaskMenu(e); return; }
    if (e.target.closest('.st-rename')) return;
    if (ST.menuFor) { ST.menuFor = ''; }
    if (stListClick(e)) return;
    const row = e.target.closest('[data-term]');
    if (row && !ST.renaming) stOpenChat(row.dataset.term);
  });
  // The waiting card answers keys (not while typing): ↵ allows, Esc says no; a question's options are
  // 1, 2, 3…, ↵ sends what's picked.
  document.addEventListener('keydown', (e) => {
    if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (ST.menuFor) return;  // (Esc closes those first.)
    if (e.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
    const card = [...document.querySelectorAll('#st-feed .st-ask')].find((c) => !c.classList.contains('answering') && !c.classList.contains('st-allowed') && !c.classList.contains('st-denied'));
    if (!card) return;
    let btn = null;
    if (card.classList.contains('st-perm') && /^[1-9]$/.test(e.key)) btn = card.querySelectorAll('[data-answer]')[Number(e.key) - 1] || null;
    else if (card.classList.contains('st-question')) {
      if (/^[1-9]$/.test(e.key)) btn = card.querySelectorAll('.st-q-opts')[0]?.querySelectorAll('.st-opt')[Number(e.key) - 1] || null;
      else if (e.key === 'Enter') btn = card.querySelector('[data-qsend]:not(:disabled)');
    } else if (e.key === 'Enter') btn = card.querySelector('[data-answer="allow"], [data-trust="yes"]');
    else if (e.key === 'Escape') btn = card.querySelector('[data-answer="deny"], [data-trust="no"]');
    if (!btn) return;
    e.preventDefault();
    btn.click();
  });
  // A menu closes on a click anywhere else, and on Escape.
  document.addEventListener('pointerdown', (e) => { if (ST.menuFor && !e.target.closest('.st-tmenu, [data-tmenu]')) { ST.menuFor = ''; stRender(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ST.menuFor) { ST.menuFor = ''; stRender(); } });
  $('#st-form', el).addEventListener('submit', (e) => { e.preventDefault(); stSubmit(); });
  const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  // A file dropped anywhere in Studio goes to the message (owner, 29.12), not only on the box itself.
  const dropping = (on) => $('#st-form').classList.toggle('drop', on);
  el.addEventListener('dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropping(true); });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) dropping(false); });
  el.addEventListener('drop', (e) => { if (!files(e)) return; e.preventDefault(); dropping(false); stAttach([...e.dataTransfer.files], true); });
  $('#st-attach', el).addEventListener('click', (e) => stAddMenu(e.currentTarget));
  $('#st-attach-files', el).addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) stAttach(f, false); });
  $('#st-input', el).addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (!f.length) return; e.preventDefault(); stAttach(f, false); });
  $('#st-pick-btn', el).addEventListener('click', () => stPoint(!ST.pointing));
  $('#st-mode', el).addEventListener('click', (e) => {
    const t = stCurrent();
    if (!t) return;
    if (e.target.closest('[data-mode-open]')) { ST.modeMenu = !ST.modeMenu; stRender(); return; }
    const pick = e.target.closest('[data-mode]');
    if (pick) stSetMode(t, pick.dataset.mode);
  });
  document.addEventListener('pointerdown', (e) => { if (ST.modeMenu && !e.target.closest('#st-mode')) { ST.modeMenu = false; stRender(); } });
  $('#st-model', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-who-open]')) { ST.whoMenu = !ST.whoMenu; ST.whoMore = false; stRender(); return; }
    if (e.target.closest('[data-who-more]')) { ST.whoMore = !ST.whoMore; stRender(); return; }
    const install = e.target.closest('[data-who-install]');
    if (install) { ST.whoMenu = false; stShow('workbench'); if (typeof installAgent === 'function') installAgent(install.dataset.whoInstall); return; }
    const agent = e.target.closest('[data-agent]');
    if (agent) stSetAgent(agent.dataset.agent);
  });
  stmBuild(el);
  stnBuild(el, ST.lang);
  document.addEventListener('pointerdown', (e) => { if (ST.whoMenu && !e.target.closest('#st-model')) { ST.whoMenu = false; stRender(); } });
  $('#st-input', el).addEventListener('input', () => { stGrow(); stRenderSend(stCurrent()); });
  $('#st-input', el).addEventListener('keydown', (e) => {
    // (⌘↵ with an empty box answers a waiting plan: studio-plan.js.)
    if (stSends(e) && !((e.metaKey || e.ctrlKey) && stPlanAsk(stCurrent()))) { e.preventDefault(); stSubmit(); }
  });
  $('#st-chips', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-unpick]')) { ST.picked = []; stRender(); return; }
    const drop = e.target.closest('[data-dropnote]');
    if (drop) { stLineNotes().splice(Number(drop.dataset.dropnote), 1); stRender(); return; }
    const un = e.target.closest('[data-unattach]');
    if (un) { ST.attach.splice(Number(un.dataset.unattach), 1); stRender(); }
  });
  $('#st-feed', el).addEventListener('click', stOnFeedClick);
  // Not redrawn between the press and the release: the click would be lost.
  for (const box of [$('#st-feed', el), $('#st-task-list', el), $('#st-pbody', el)]) box.addEventListener('pointerdown', (e) => { if (e.button === 0) ST.pressed = Date.now(); });
  for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => { if (ST.pressed) setTimeout(() => { ST.pressed = 0; stRender(); }, 0); });
  // Scrolled up to the top: the earlier part of the session.
  let earlierBusy = false;
  // At the very end of the chat the newest stays in view; a step up from there and the page is the
  // person's: nothing pulls it down. (The chat growing is no scroll: it doesn't change this.)
  $('#st-feed', el).addEventListener('scroll', (e) => stFeedScrolled(e.currentTarget), { passive: true });
  // The room for the chat changes (the field grows or shrinks, the window): the end stays in view.
  new ResizeObserver(() => {
    const f = $('#st-feed', el);
    if (!ST.away && f.dataset.term) f.scrollTop = f.scrollHeight;
    stFeedAt(f);
  }).observe($('#st-feed', el));
  $('#st-feed', el).addEventListener('scroll', async (e) => {
    if (earlierBusy || e.target.scrollTop > 40 || !e.target.querySelector('[data-earlier]')) return;
    const t = stCurrent();
    if (!t) return;
    earlierBusy = true;
    try { await stEarlier(t); } finally { setTimeout(() => { earlierBusy = false; }, 250); }
  }, { passive: true });
  $('#st-feed', el).addEventListener('keydown', stPicKey);
  $('#st-feed', el).addEventListener('keydown', stBrowserKey);
  $('#st-result', el).addEventListener('click', stOnResultClick);
  $('#st-result', el).addEventListener('pointerdown', stWipeDrag);
  $('#st-result', el).addEventListener('dblclick', stWipeDrag);
  $('#st-resultbar', el).addEventListener('click', stOnResultBarClick);
  // Pressed look (scale .97) for every button, by pointer only: keys don't animate.
  el.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b) b.classList.add('st-press'); });
  addEventListener('pointerup', () => { for (const b of el.querySelectorAll('.st-press')) b.classList.remove('st-press'); });
}

function stGrow() {
  const i = $('#st-input');
  if (!i) return;
  i.style.height = 'auto';
  i.style.height = `${Math.min(160, i.scrollHeight)}px`;
}

function stTitle(t) {
  const k = ST.tasks.get(t.id);
  const name = t.custom || k?.model.title || (typeof termName === 'function' && t.auto ? t.auto : '');
  const first = k?.model.turns.find((x) => x.prompt)?.prompt || '';
  const pick = name && !/^claude( code)?$/i.test(name) && !/^\*?\s*claude/i.test(name) ? name : first;
  const one = (pick || STW().taskFallback).replace(/\s+/g, ' ').trim();
  return one.length > 48 ? `${one.slice(0, 47).replace(/[\s,.:;—-]+\S*$/, '')}…` : one;
}

function stRender() {
  if (!ST.on || !ST.el || ST.view !== 'studio') return;
  const w = STW();
  if (!S.project) return stOpenHome();
  stSeen(ST.current);
  // (At most 3 s: a release the page never heard of can't stop it for good.)
  if (ST.pressed && Date.now() - ST.pressed < 3000) return;
  $('#st-pick').hidden = true;
  const terms = stTerms();
  $('.st-body', ST.el).hidden = false;
  if (ST.current && !terms.some((t) => t.id === ST.current)) ST.current = '';
  const t = stCurrent();
  $('#st-title').textContent = t ? stTitle(t) : stlw().newChat;
  $('#st-title').classList.toggle('st-ttl-can', !!t);
  if (t) $('#st-title').title = w.renameHint; else $('#st-title').removeAttribute('title');
  // Only what says something: the person's own folder, when it's that.
  $('#st-sub').textContent = stRepoName(t ? reposOf(t) : S.project.root);
  document.title = t ? stTitle(t) : w.studio;
  stChimes(terms);
  stRenderTasks(terms);
  const ln = $('#st-list-n');
  const count = terms.length;
  if (ln) ln.textContent = count ? String(count) : '';
  stRenderFeed(t);
  stPanelRender(t);
  stRenderLimit();
  stWorkTick();
  stRenderChips(t);
  stRenderResult(t);
  stRenderResultBar(t);
  stRenderSend(t);
  stRenderMode(t);
  stRenderWho(t);
  stmRender(t);
  stReport();
  stUnscroll();
}

// While Claude works and nothing is typed, the send button stops it (Esc, as in the terminal).
function stRenderSend(t) {
  const b = $('#st-send');
  const stop = !!t && stStatus(t) === 'work' && !$('#st-input').value.trim() && !stLineNotes().length;
  if (b.classList.contains('stop') === stop) return;
  b.classList.toggle('stop', stop);
  b.innerHTML = icon(stop ? 'stop' : 'arrowUp', 16);
  b.title = stop ? STW().stop : STW().send;
  b.setAttribute('aria-label', b.title);
}

// Studio never asks for a folder: with none open it opens its own one in Documents
// (~/Documents/Meridian Studio), and each new task gets a folder in it. Only when that fails does
// it say so, with a retry and the person's own folder as the other way.
const stNorm = (p) => String(p || '').replace(/\/+$/, '');
// (The folder as opened may read differently from the one asked for: a link resolved.)
function stHomeRoot() {
  if (ST.homeRoot === undefined) { try { ST.homeRoot = localStorage.getItem('wb.studioHomeRoot') || ''; } catch { ST.homeRoot = ''; } }
  return ST.homeRoot;
}
function stNoteHome(p) {
  ST.homeRoot = p?.root || '';
  try { localStorage.setItem('wb.studioHomeRoot', ST.homeRoot); } catch {}
}
const stAtHome = () => !!S.project && [ST.info?.home, stHomeRoot()].some((h) => h && stNorm(S.project.root) === stNorm(h));

async function stOpenHome() {
  $('.st-body', ST.el).hidden = true;
  const pick = $('#st-pick');
  if (ST.homeError) return stRenderHomeError();
  pick.hidden = true;
  if (ST.homeBusy || typeof wb.studioHome !== 'function') return;
  ST.homeBusy = true;
  try {
    const p = await wb.studioHome();
    stNoteHome(p);
    if (!S.project && p) await setProject(p);
  } catch (err) {
    ST.homeError = err?.message || 'failed';
  } finally { ST.homeBusy = false; }
  stRender();
}

function stRenderHomeError() {
  const w = STW();
  const pick = $('#st-pick');
  pick.hidden = false;
  pick.innerHTML = `<div class="st-pick-card">
    <div class="st-pick-ic">${icon('info', 24)}</div>
    <h2>${esc(w.homeFailed)}</h2><p>${esc(ST.homeError)}</p>
    <button class="st-btn pri" data-a="retry">${esc(w.retry)}</button>
    <button class="st-link-btn" data-a="own">${esc(w.ownFiles)}</button>
  </div>`;
  pick.onclick = (e) => {
    if (e.target.closest('[data-a="retry"]')) { ST.homeError = ''; stRender(); }
    if (e.target.closest('[data-a="own"]')) stOwnFolder();
  };
}

// The advanced way: the person's own folder (Claude works on copies there). Said first, in plain words.
async function stOwnFolder() {
  const w = STW();
  if (!(await confirmBox(w.ownTitle, w.ownHint, w.ownPick))) return;
  await pickProject();
  ST.homeError = '';
  stRender();
}

// The task's folder in Finder: its own one in Studio's home, else the folder it works in.
function stReveal(t) {
  wb.reveal(t?.taskDir || '').catch((err) => toast(err.message));
}

// Rename: the task's name at the top becomes a field, the whole name selected; Enter keeps it, Esc
// and an empty name leave the old one.
function stTitleEdit(id) {
  const t = stTerms().find((x) => x.id === (id || ST.current));
  if (!t) return;
  if (ST.current !== t.id) { ST.current = t.id; ST.chosen = true; stTasksOverlay(false); stTaskSwitched(); }
  ST.renaming = t.id;
  stRender();
  const span = $('#st-title');
  let inp = $('#st-title-edit');
  if (!inp) {
    inp = document.createElement('input');
    inp.id = 'st-title-edit';
    inp.className = 'st-ttl st-ttl-edit';
    inp.maxLength = 80;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); stTitleEditEnd(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stTitleEditEnd(false); }
    });
    inp.addEventListener('blur', () => stTitleEditEnd(true));
    span.after(inp);
  }
  inp.setAttribute('aria-label', STW().rename);
  inp.value = t.custom || stTitle(t);
  inp.hidden = false;
  span.hidden = true;
  inp.focus();
  inp.select();
}
function stTitleEditEnd(save) {
  const inp = $('#st-title-edit');
  if (!inp || inp.hidden) return;
  const v = save ? inp.value : null;
  inp.hidden = true;
  $('#st-title').hidden = false;
  stRenameDone(v);
}

// ---------------------------------------------------------------- past tasks
// Studio's tasks by Claude Code session id, kept per folder: the name, its task folder, when last
// open. «Past tasks» lists the ones not open now (and Claude Code's own sessions of the folder) and
// picks one up again (`claude --resume <id>` in its folder), with its chat.
const stPastKey = () => `wb.studioTasks.${S.project?.root || S.project?.path || ''}`;
function stPastLoad() {
  try { const v = JSON.parse(localStorage.getItem(stPastKey()) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function stPastSave(all) {
  const ids = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
  for (const id of ids.slice(200)) delete all[id];
  try { localStorage.setItem(stPastKey(), JSON.stringify(all)); } catch {}
}
// (Every tick: Studio's open tasks remembered; a session reopened in the Workbench that was Studio's
// gets its folder and name back.)
function stPastNote() {
  if (typeof S === 'undefined' || !S.project) return;
  const all = stPastLoad();
  let changed = false;
  for (const t of stTerms()) {
    if (!t.sessionId) continue;
    const e = all[t.sessionId];
    if (!t.studio && e) {
      t.studio = true;
      if (e.taskDir) t.taskDir = e.taskDir;
      if (!t.custom && e.name) t.custom = e.name;
      if (typeof syncTermMeta === 'function') syncTermMeta(t);
    }
    if (!t.studio) continue;
    const k = ST.tasks.get(t.id);
    const name = t.custom || (k?.loaded ? stTitle(t) : '') || e?.name || '';
    if (e && e.name === name && e.taskDir === (t.taskDir || '') && Date.now() - (e.at || 0) < 60_000) continue;
    all[t.sessionId] = { name, taskDir: t.taskDir || '', at: Date.now(), kind: t.kind };
    changed = true;
  }
  if (changed) stPastSave(all);
}
// The agent went on in another session (/clear): its chat is read anew.
function stSessionChanged(t) {
  const k = ST.tasks.get(t.id);
  if (!k?.loaded) return;
  k.model = StudioTranscript.newModel();
  k.thumbs.clear();
  Object.assign(k, { loaded: false, offset: 0, start: 0 });
}
async function stPastList() {
  const open = new Set(stTerms().map((t) => t.sessionId).filter(Boolean));
  const all = stPastLoad();
  // (Picked up again with its own agent, one that can resume a session by its id.)
  const out = Object.entries(all).filter(([, e]) => !e.kind || RESUME_AGENTS.includes(e.kind)).map(([id, e]) => ({ id, name: e.name || '', taskDir: e.taskDir || '', at: e.at || 0, kind: e.kind || 'claude' }));
  // Claude Code's own sessions of this folder (ones from before Studio kept a list, too).
  try {
    const data = await wb.claudeAccountSessions();
    const cur = (data?.accounts || []).find((a) => a.current);
    for (const x of cur?.sessions || []) {
      if (typeof x?.id !== 'string' || all[x.id]) continue;
      out.push({ id: x.id, name: String(x.title || ''), taskDir: '', at: Number(x.modified) || 0 });
    }
  } catch {}
  return out.filter((e) => !open.has(e.id)).sort((a, b) => b.at - a.at).slice(0, 30);
}
async function stPastMenu(on) {
  const btn = $('#st-past');
  const was = $('#st-past-menu');
  if (was || on === false) { was?.remove(); btn?.setAttribute('aria-expanded', 'false'); return; }
  const w = STW();
  const list = await stPastList();
  const menu = document.createElement('div');
  menu.id = 'st-past-menu';
  menu.className = 'st-tmenu st-past-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', w.pastTasks);
  menu.innerHTML = list.length
    ? list.map((e) => `<button role="menuitem" data-past="${esc(e.id)}" title="${esc(w.pastOpen)}">${icon('history', 13)}<span><b>${esc(e.name || w.taskFallback)}</b>${e.at ? `<small>${esc(stAgo(e.at))}</small>` : ''}</span><i class="st-past-del" data-pastdel="${esc(e.id)}" title="${esc(stsw().del)}">${icon('trash', 12)}</i></button>`).join('')
    : `<div class="st-past-none">${esc(w.pastNone)}</div>`;
  ST.el.appendChild(menu);
  const b = btn.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, b.left))}px`;
  menu.style.top = `${Math.min(innerHeight - menu.offsetHeight - 8, b.bottom + 4)}px`;
  btn.setAttribute('aria-expanded', 'true');
  menu.addEventListener('click', (e) => {
    const id = e.target.closest('[data-past]')?.dataset.past;
    stPastMenu(false);
    if (e.target.closest('[data-pastdel]')) { const gone = list.find((x) => x.id === id); if (gone) stPastDelete(gone); return; }
    const pick = list.find((x) => x.id === id);
    if (pick) stPastOpen(pick);
  });
  const away = (e) => { if (!e.target.closest('#st-past-menu, #st-past')) { stPastMenu(false); document.removeEventListener('pointerdown', away, true); } };
  document.addEventListener('pointerdown', away, true);
  menu.querySelector('button')?.focus();
}
async function stPastOpen(e) {
  const open = stTerms().find((t) => t.sessionId === e.id);
  let t = open;
  if (!t) {
    t = await launch(e.kind || 'claude', { resumeId: e.id, studio: true, taskDir: e.taskDir || '', name: e.name || '' });
    if (!t) { toast(STW().notStarted); return; }
    if (e.name && !t.custom) t.custom = e.name;
    if (typeof syncTermMeta === 'function') syncTermMeta(t);
    if (typeof saveClaudeSessions === 'function') saveClaudeSessions();
  }
  ST.current = t.id;
  ST.chosen = true;
  stTask(t);
  stShow('studio');
  stTasksOverlay(false);
  stTaskSwitched();
  stRender();
}

const ST_TURNS = 30;

function stAgo(at) {
  if (!at) return '';
  return STW().ago(Math.max(0, Math.round((Date.now() - at) / 60000)));
}

// More of the session: the turns already read, else the page before them.
async function stEarlier(t) {
  const k = stTask(t);
  const feed = $('#st-feed');
  const before = feed.scrollHeight - feed.scrollTop;
  if (k.model.turns.length > (k.shownTurns || ST_TURNS)) k.shownTurns = (k.shownTurns || ST_TURNS) + ST_TURNS;
  else if (await stReadOlder(t, k)) k.shownTurns = (k.shownTurns || ST_TURNS) + ST_TURNS;
  else return;
  stRender();
  // Where the person was stays where it was.
  feed.scrollTop = feed.scrollHeight - before;
}

// The chat: each turn as the person's message, then Claude's text and steps in order; the open
// question as a card; the files at the end.
// Where the person is reading: the first line in view. The returned function puts it back there.
function stHoldPlace(feed) {
  const top = feed.getBoundingClientRect().top;
  const seen = [...feed.children].filter((c) => c.dataset.key && c.getBoundingClientRect().bottom > top + 16);
  const was = seen.map((el) => [el, el.getBoundingClientRect().top]);
  return () => {
    const kept = was.find(([el]) => el.isConnected);
    if (kept) feed.scrollTop += kept[0].getBoundingClientRect().top - kept[1];
  };
}

function stRenderFeed(t) {
  const w = STW();
  const feed = $('#st-feed');
  if (!t) {
    const html = stHelloHtml();
    if (feed.dataset.html !== html) { feed.innerHTML = html; feed.dataset.html = html; feed.dataset.term = ''; feed.scrollTop = 0; }
    return;
  }
  const k = stTask(t);
  const m = k.model;
  const mission = ST.mission[t.id] || {};
  const status = stStatus(t);
  const progress = StudioTranscript.planProgress(m.plan);
  const parts = [];
  if (k.format === '' && m.turns.length) parts.push(`<div class="st-note" data-key="screen">${icon('info', 12)}<span>${esc(w.who.screenNote)}</span></div>`);
  // The last turns only (a long session renders fast); earlier ones on scroll-up or a click.
  const shown = k.shownTurns || ST_TURNS;
  const from = Math.max(0, m.turns.length - shown);
  if (from > 0 || k.start) parts.push(`<button class="st-earlier" data-key="earlier" data-earlier>${esc(w.earlier)}</button>`);
  const cut = (ti) => (k.cuts || []).some((c) => ti >= c.from && ti < c.until);
  const idle = status !== 'work' && status !== 'needs' && !t.exited;
  m.turns.forEach((turn, ti) => {
    if (ti < from) return;
    // Turns taken back by «Изменить»: gone, one line says so where they were.
    const c = (k.cuts || []).find((x) => x.from === ti);
    if (c) parts.push(`<div class="st-note st-cut" data-key="cut${ti}">${stUndoIcon()}<span>${esc(w.cc.edited(c.steps))}</span></div>`);
    if (cut(ti)) return;
    // (A message Studio wrote for the person — a demo's setup, «point and say» — shows as they said it.)
    const said = turn.prompt && k.said?.get(stKey(stClean(turn.prompt)));
    const chip = turn.prompt && k.saidChip?.get(stKey(stClean(turn.prompt)));
    if (turn.prompt && said !== '') {
      const edit = idle && !said && !turn.command && stIsClaude(t) ? `<button type="button" class="st-edit" data-edit="${ti}" title="${esc(w.cc.editTitle)}" aria-label="${esc(w.cc.editTitle)}">${icon('pencil', 12)}<span>${esc(w.cc.edit)}</span></button>` : '';
      parts.push(`<div class="st-msg-user${edit ? ' editable' : ''}" data-key="u${ti}">${esc(said || stShownPrompt(stClean(turn.prompt)))}${chip ? stChipHtml(chip) : ''}${edit}</div>`);
      if (k.rewindError?.at === ti) parts.push(`<div class="st-note st-edit-failed" data-key="ef${ti}" role="alert">${icon('info', 12)}<span>${esc(k.rewindError.text)}</span></div>`);
      if (k.editing === ti) {
        parts.push(`<div class="st-ask st-edit-ask" data-key="e${ti}"><div class="st-ask-q">${stUndoIcon()}<span>${esc(w.cc.editQ)}</span></div><div class="st-ask-d">${esc(w.cc.editWhat)}</div>${stUndoFilesHtml(k, ti)}
          <div class="st-ask-btns">${k.rewinding ? `<span class="st-shimmer">${esc(w.cc.editBusy)}</span>` : `<button type="button" class="st-btn pri" data-edit-go="${ti}">${esc(w.cc.editGo)}</button><button type="button" class="st-btn ghost" data-edit-cancel>${esc(w.cc.editCancel)}</button>`}</div></div>`);
      }
    }
    const last = ti === m.turns.length - 1;
    const answeredHere = k.answered.filter((x) => x.turn === ti);
    const answeredHtml = (a) => `<div class="st-answered ${a.choice === 'deny' ? 'no' : 'yes'}" data-key="a${esc(a.id)}">${icon(a.choice === 'deny' ? 'x' : 'check', 13)}<span>${esc(a.choice === 'deny' ? w.denied : a.choice === 'answer' ? w.qAnswered : w.allowed)}: ${esc(a.title)}</span></div>`;
    const work = [];
    turn.items.forEach((it, ii) => {
      // An answer goes right after what was there when it was given.
      for (const a of answeredHere.filter((x) => x.after === ii)) work.push({ asked: a.choice === 'answer', html: answeredHtml(a) });
      if (it.type === 'text') work.push({ ii, html: `<div class="st-say" data-key="t${ti}.${ii}">${stText(it.text, { pics: true })}</div>` });
      else if (it.type === 'steps') {
        // The plan itself isn't a step: it shows as "step i of n" on the step being done.
        const steps = it.steps.filter((s) => s.tool !== 'TodoWrite');
        // One check, on the last step done: less noise than a column of them.
        const lastOk = steps.map((s) => s.state).lastIndexOf('ok');
        // Steps as a thread: filled up to the last one done.
        const doneN = steps.filter((x) => x.state === 'ok').length;
        const fill = steps.length > 1 ? Math.round((Math.max(0, doneN - 0.5) / (steps.length - 1)) * 100) : 0;
        if (steps.length) work.push({ html: `<div class="st-steps st-thread" style="--fill:${Math.min(100, fill)}%" data-key="s${ti}.${ii}">${steps.map((s, si) => stStepHtml(s, last && (status === 'work' || status === 'needs'), progress, status, si === lastOk)).join('')}</div>` });
      }
    });
    // (An answer given to the last step stays with the steps, before Claude's last words.)
    for (const a of answeredHere.filter((x) => x.after >= turn.items.length)) work.push({ asked: a.choice === 'answer', html: answeredHtml(a) });
    parts.push(stWorkHtml(k, turn, ti, work, last && (status === 'work' || status === 'needs') ? { status, progress } : null));
    parts.push(stHelpersHtml(k, turn, ti, stHelpersLive(t, k)));
    parts.push(stBrowserHtml(k, turn, ti, last));
    parts.push(stPrsHtml(t, turn, ti));
    // (The last answer's card is the chat's own, below: the same files twice would be noise.)
    if (!last || (m.files.size && m.turns.length > 1 && idle)) parts.push(stTurnFilesHtml(k, turn, ti));
  });
  if (k.handNotes?.length) {
    parts.push(`<div class="st-hand" data-key="hand">${icon('pencil', 14)}<span><b>${esc(w.handTitle)}</b> ${esc(k.handNotes.map((n) => `${n.who} — ${n.what.join(', ')}`).join('; '))}. ${esc(w.handNext)}</span></div>`);
  }
  for (const q of k.queue) parts.push(stqHtml(q, k, status));
  if (k.trust) {
    parts.push(`<div class="st-ask" data-key="trust" data-title="${esc(w.trustTitle)}">
      <div class="st-ask-q">${stDot('needs')}<span>${esc(w.trustTitle)}</span></div>
      <div class="st-ask-d">${esc(w.trustDetail(S.project?.name || ''))}</div>
      <div class="st-ask-btns"><button class="st-btn pri" data-trust="yes">${esc(w.allow)}</button><button class="st-btn" data-trust="no">${esc(w.no)}</button></div></div>`);
  }
  for (const ask of mission.asks || []) parts.push(ask.tool === 'AskUserQuestion' ? stQuestionHtml(ask, k) : ask.tool === 'ExitPlanMode' ? stPlanCardHtml(ask, k) : stAskHtml(ask, k));
  const planned = !(mission.asks || []).length && stPlanOnScreen(t);
  if (planned) parts.push(stPlanCardHtml(planned, k));
  // Waiting for the person and no question came through the hooks (an MCP tool's prompt, any
  // other): what its screen asks, with buttons, never a silent orange dot.
  if (status === 'needs' && !planned && !(mission.asks || []).length && !k.trust && !t.exited) parts.push(stScreenAskHtml(t, k));
  else if (k.answerFirst && status === 'needs') parts.push(`<div class="st-note st-ask-note" data-key="answerfirst" role="alert">${icon('info', 12)}<span>${esc(w.cc.answerFirst)}</span></div>`);
  if (status !== 'needs') k.answerFirst = 0;
  if (status === 'work' && !(mission.asks || []).length && !stHasRunningStep(m) && !stWorkSaysNow(k, m.turns.length - 1)) {
    // What Claude is doing now, and for how long: never a bare «Working…».
    const last = m.turns[m.turns.length - 1];
    const now = stNowText(last, progress);
    const since = last?.at || k.sentAt || 0;
    parts.push(`<div class="st-thinking" data-key="thinking"><span class="st-shimmer">${esc(now)}</span>${since ? ` <span class="st-since" data-since="${since}">${esc(w.live.secs(Math.max(0, Math.round((Date.now() - since) / 1000))))}</span>` : ''}</div>`);
  }
  if (k.stuck && !m.turns.length && !k.interrupted) {
    parts.push(`<div class="st-ask" data-key="stuck"><div class="st-ask-q">${stDot('needs')}<span>${esc(w.live.stuckTitle)}</span></div>
      <div class="st-ask-d">${esc(w.live.stuckText)}</div>
      <div class="st-ask-btns"><button class="st-btn pri" data-stuck="again">${esc(w.live.stuckRetry)}</button><button class="st-btn" data-stuck="term">${esc(w.live.stuckTerm)}</button></div></div>`);
  }
  if (status !== 'work' && status !== 'needs') parts.push(stChangesCard(t, k));
  parts.push(stPlaceCards(k));
  const files = stFiles(k);
  if (files.length) {
    const total = [...k.model.files.values()].filter(stShowable).length + k.model.shots.length;
    parts.push(`<div class="st-files-l" data-key="fl">${esc(w.filesTitle)}${!k.allFiles && total > files.length ? ` <button class="st-link-btn" data-allfiles>${esc(w.allFiles(total))}</button>` : ''}</div><div class="st-files" data-key="files">${files.map((f, i) => stFileCard(k, f, i)).join('')}</div>`);
  }
  stHelpersSee(t, k);
  const html = parts.join('');
  if (feed.dataset.html === html) return;
  const atBottom = !ST.away || feed.dataset.term !== t.id;
  // Reading further up: what is being read stays where it is, whatever folds or grows above it.
  const hold = atBottom ? null : stHoldPlace(feed);
  // Keyed morph: what was there stays (no animation again), new parts come in with theirs.
  const old = new Map([...feed.children].filter((c) => c.dataset.key).map((c) => [c.dataset.key, c]));
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const next = [...tmp.children];
  const firstPaint = feed.dataset.term !== t.id;
  const onPicture = stPicFocus(feed) || stBrowserFocus(feed) || stPrFocus(feed);
  feed.dataset.term = t.id;
  feed.replaceChildren(...next.map((n) => {
    const o = old.get(n.dataset.key);
    if (o && o.outerHTML === n.outerHTML) return o;
    if (o) { stMorph(o, n); return o; }
    if (!firstPaint) n.classList.add('st-in');
    return n;
  }));
  feed.dataset.html = html;
  stFillImages(feed);
  stPicsFill(feed);
  stPrsSee(feed);
  stWorkTick();
  onPicture?.();
  stLoadThumbs(k);
  if (firstPaint) {
    // Opened: the person's last message at the top, the answer below it.
    const lastUser = [...feed.querySelectorAll('.st-msg-user')].pop();
    feed.scrollTop = lastUser ? Math.max(0, lastUser.offsetTop - feed.offsetTop - 12) : feed.scrollHeight;
  } else if (atBottom) feed.scrollTop = feed.scrollHeight;
  else hold?.();
  if (firstPaint) ST.away = feed.scrollHeight - feed.scrollTop - feed.clientHeight > 8;
  // A question waiting for the person: whole, above the composer, never under it.
  const ask = [...feed.querySelectorAll('.st-ask')].find((a) => !a.classList.contains('st-allowed') && !a.classList.contains('st-denied'));
  if (ask && (firstPaint || !old.has(ask.dataset.key) || ask.dataset.seen !== '1')) {
    ask.dataset.seen = '1';
    stKeepVisible(feed, ask);
    ST.away = feed.scrollHeight - feed.scrollTop - feed.clientHeight > 8;
  }
  stFeedAt(feed);
}

// Gone up is away, at the end is not. The event comes a frame late: by then an answer may have grown below
// a person who touched nothing, or the browser moved the page itself because the feed got taller. So only a
// step up in a feed of the same height is the person's.
function stFeedScrolled(f) {
  if (f.scrollHeight - f.scrollTop - f.clientHeight <= 8) ST.away = false;
  else if (f.scrollTop < (ST.feedTop ?? 0) - 1 && f.clientHeight === ST.feedRoom) ST.away = true;
  stFeedAt(f);
}
function stFeedAt(f) { ST.feedTop = f.scrollTop; ST.feedRoom = f.clientHeight; }

// Scrolls the feed so `el` shows whole (its top first, when it is taller than the feed).
function stKeepVisible(feed, el) {
  const f = feed.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const pad = 12;
  if (r.height + pad * 2 > f.height || r.top < f.top + pad) feed.scrollTop += r.top - f.top - pad;
  else if (r.bottom > f.bottom - pad) feed.scrollTop += r.bottom - f.bottom + pad;
}

// Same element, new content: steps keep their rows so a spinner turns into a check in place.
function stMorph(o, n) {
  if (o.classList.contains('st-steps')) {
    // (The thread's fill moves with the steps done.)
    o.setAttribute('style', n.getAttribute('style') || '');
    const rows = new Map([...o.children].map((c) => [c.dataset.step, c]));
    o.replaceChildren(...[...n.children].map((c) => {
      const r = rows.get(c.dataset.step);
      if (!r) { c.classList.add('st-in'); return c; }
      if (r.outerHTML !== c.outerHTML) {
        if (r.classList.contains('running') && c.classList.contains('ok')) c.classList.add('st-ticked');
        return c;
      }
      return r;
    }));
    return;
  }
  if (o.classList.contains('st-files')) {
    const cards = new Map([...o.children].map((c) => [c.dataset.file, c]));
    o.replaceChildren(...[...n.children].map((c, i) => {
      const r = cards.get(c.dataset.file);
      if (r && r.dataset.sig === c.dataset.sig) return r;
      if (!r) { c.classList.add('st-in'); c.style.setProperty('--i', String(Math.min(i, 5))); }
      return c;
    }));
    return;
  }
  // (Its own attributes too: a card's number of pictures, a question's title. Not the mark of one seen.)
  for (const { name } of [...o.attributes]) if (name !== 'data-seen' && !n.hasAttribute(name)) o.removeAttribute(name);
  for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  o.innerHTML = n.innerHTML;
}

function stHasRunningStep(m) {
  const turn = m.turns[m.turns.length - 1];
  return !!turn?.items.some((it) => it.type === 'steps' && it.steps.some((s) => s.state === 'running'));
}

// Light formatting of Claude's text: paragraphs, **bold**, lists, tables, blocks of code, `code`; a
// file's name in `…` or in a link opens it in Files (studio-files.js).
function stText(text, { pics = false } = {}) {
  const ST_CALLOUTS = {
    ru: { note: 'Заметка', tip: 'Совет', important: 'Важно', warning: 'Внимание', caution: 'Осторожно' },
    en: { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' },
    ko: { note: '참고', tip: '팁', important: '중요', warning: '주의', caution: '경고' },
  };
  const lines = String(text).split('\n');
  let out = '', list = '';
  const close = () => { if (list) { out += `</${list}>`; list = ''; } };
  const cells = (row) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => stInline(c.trim().replace(/\\\|/g, '|')));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    let shown = pics && line.includes('![') ? stPicLine(line) : null;
    if (shown) {
      close();
      // (An empty line between two pictures: still one frame.)
      for (let next = i + 1; next < lines.length; next++) {
        const more = lines[next].trim() ? stPicLine(lines[next].trimEnd()) : [];
        if (!more) break;
        if (more.length) { shown = [...shown, ...more]; i = next; }
      }
      out += stPicsHtml(shown, (x) => `<p>${stInline(`![${x.alt}](${x.to})`)}</p>`);
      continue;
    }
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      close();
      const code = [];
      // (No end yet: the answer is still being written.)
      while (++i < lines.length && !lines[i].trim().startsWith(fence)) code.push(lines[i]);
      out += `<div class="st-pre"><button type="button" data-copycode title="${esc(stfw().copyCode)}" aria-label="${esc(stfw().copyCode)}">${icon('copy', 13)}</button><pre>${esc(code.join('\n'))}</pre></div>`;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]*-[\s:|-]*\|[\s:|-]*$/.test(lines[i + 1] || '')) {
      close();
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      out += `<div class="st-tbl"><table><tr>${cells(line).map((c) => `<th>${c}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
      continue;
    }
    if (/^\s*>/.test(line)) {
      close();
      const quote = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*> ?/, ''));
      i--;
      // GitHub's notes («> [!WARNING]»): a card with its name.
      const kind = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(quote[0])?.[1].toLowerCase();
      out += kind ? `<div class="st-callout ${kind}" role="note"><p class="h">${icon(kind === 'tip' ? 'sparkles' : 'info', 14)}<span>${esc((ST_CALLOUTS[ST.lang] || ST_CALLOUTS.en)[kind])}</span></p>${stText(quote.slice(1).join('\n'))}</div>`
        : `<blockquote>${stText(quote.join('\n'))}</blockquote>`;
      continue;
    }
    const li = /^\s*(?:[-*•]|(\d{1,9})\.)\s+(.*)$/.exec(line);
    if (li) {
      const kind = li[1] ? 'ol' : 'ul';
      if (list !== kind) { close(); out += `<${kind}>`; list = kind; }
      // (Its own number: points between two numbered lines don't start the count again.)
      out += `<li${li[1] ? ` value="${Number(li[1])}"` : ''}>${stInline(li[2])}</li>`;
      continue;
    }
    // (An empty line between two points is still one list.)
    if (list && !line.trim() && /^\s*(?:[-*•]|\d{1,9}\.)\s+/.test(lines[i + 1] || '')) continue;
    close();
    if (!line.trim()) continue;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    out += h ? `<p class="h">${stInline(h[1])}</p>` : `<p>${stInline(line)}</p>`;
  }
  close();
  return out;
}
const stInline = (s) => {
  // [[pin: selector | text]] reads as a numbered pin with its text.
  let n = 0;
  const out = esc(s).replace(/\[\[pin:\s*[^|\]]{1,300}\|\s*([^\]]{1,400})\]\]/g, (_, text) => `<span class="st-pin">${++n}</span> ${text}`);
  // `code` and [text](file) are set aside first: a ** inside them is not bold.
  const kept = [], plain = [];
  const keep = (html, text = '') => { plain.push(text); return `\u0000${kept.push(html) - 1}\u0000`; };
  return out.replace(/\u0000/g, '').replace(/`([^`]+)`/g, (_, c) => keep(stFileRef(c, c) || `<code class="st-code">${c}</code>`, c))
    // (A picture inside a sentence, or one from the internet: its link.)
    .replace(/!\[([^\]]{0,300})\]\(([^()\s]{1,600})\)/g, (_, alt, to) => `[${alt.trim() || to.split(/[\\/]/).pop() || to}](${to})`)
    .replace(/\[([^\]]{1,300})\]\(([^()\s]{1,600})\)/g, (all, said, to) => { const text = said.replace(/\u0000(\d+)\u0000/g, (_, i) => plain[i]); const f = /^[a-z][a-z0-9+.-]+:/i.test(to) && !/^[a-z]:[\\/]/i.test(to) ? '' : stFileRef(to, text); return f ? keep(f) : /^https?:/i.test(to) ? keep(stLink(to, text)) : all; })
    .replace(/https?:\/\/[^\s<>\u0000]+/gi, (url) => { const end = /(?:&(?:quot|#39|gt|lt);.*|[.,;:!?*)\]'»”]+)$/i.exec(url)?.[0] || ''; return keep(stLink(url.slice(0, url.length - end.length), '')) + end; })
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
};
// A page an answer names: opens in a tab. (Both are escaped already.)
const stLink = (url, text) => `<a class="st-a" href="${url}" title="${url}">${text || url}</a>`;
// A path of a file, maybe with a line («src/app.js:12», «app.js#L12»), as a button; '' for anything
// else. (Both are escaped already.)
function stFileRef(path, text) {
  const m = /^((?:[A-Za-z]:[\\/]|~?\/)?[\w@.()[\]+ -]*(?:[\\/][\w@.()[\]+ -]+)*\.[A-Za-z][A-Za-z0-9]{0,9}|(?:[\w@.-]+\/)+[\w@.-]+)(?:(?::|#L)(\d{1,7})(?:[-:]L?\d+)?)?$/.exec(path);
  if (!m || /\s{2}|^\s|^\.+$/.test(m[1]) || (!/[\\/]/.test(m[1]) && !ST_FILE_EXT.test(m[1]))) return '';
  return `<button type="button" class="st-code" data-openfile="${m[1]}"${m[2] ? ` data-line="${m[2]}"` : ''}>${text}</button>`;
}
// (A name without a folder is a file only with an ending files have: `app.js`, not `Math.max`.)
const ST_FILE_EXT = /\.(?:[cm]?[jt]sx?|json[c5]?|md|mdx|txt|html?|css|s[ac]ss|less|vue|svelte|astro|py|rb|go|rs|java|kts?|cs|csproj|sln|fs|cpp|cc|cxx|c|h|hpp|mm?|swift|php|sh|bash|zsh|ps1|bat|sql|ya?ml|toml|ini|cfg|conf|env|xml|svg|png|jpe?g|gif|webp|lock|gradle|proto|graphql|tf|dart|lua|ex|exs|scala|r|ipynb|csv)$/i;

// What the agent does this moment, in one line: its running step, else the plan's item or its thinking.
function stNowText(turn, progress) {
  const w = STW(), steps = turn ? StudioTranscript.workSteps(turn) : [];
  const at = steps.findLast((s) => s.state === 'running');
  if (at) return stStepText(at, true, progress);
  const last = steps.at(-1);
  return progress?.now || (!turn ? w.live.starting : last ? w.live.after(StudioWords.stepWords(last.tool, last.input, ST.lang)[2]) : w.live.thinking);
}
const stCommandOf = (tool, input) => (/^(Bash|PowerShell)$/.test(tool || '') && typeof input?.command === 'string' ? input.command.replace(/\s+/g, ' ').trim() : '');
function stStepText(s, live, progress) {
  const [, done, doing] = StudioWords.stepWords(s.tool, s.input, ST.lang);
  let text = s.state === 'running' ? doing : done;
  // (In a repository a command shows as it is: «Checked the history» says nothing about a `git push`.)
  const cmd = stCommandOf(s.tool, s.input);
  if (cmd && !stCurrent()?.studio) text = cmd.length > 140 ? `${cmd.slice(0, 139)}…` : cmd;
  if (s.state === 'running' && progress && live && progress.total > 1) {
    text += ` — ${STW().step(progress.index, progress.total)}`;
  }
  return text;
}
function stStepHtml(s, live, progress, status = 'work', checked = true) {
  const [ic] = StudioWords.stepWords(s.tool, s.input, ST.lang);
  const text = stStepText(s, live, progress);
  const state = s.state === 'running' && !live ? 'stopped' : s.state;
  // One mark per step, on the thread: a filled check when done, a ring while it runs (warm when it
  // waits for the person), a cross when it was refused or failed.
  const knot = state === 'ok' ? icon('check', 12) : state === 'denied' || state === 'error' ? icon('x', 12) : icon(ic, 12);
  const mark = state === 'running' && status === 'needs' ? '<span class="st-wait" aria-hidden="true"></span>' : '';
  const isOpen = !!ST.openSteps?.has(s.id);
  const more = (isOpen ? `<div class="st-step-more">${esc(StudioWords.stepDetail(s.tool, s.input))}</div>` : '') + stOutputHtml(s, state, isOpen, STW().live.secs);
  return `<div class="st-step ${state}${isOpen ? ' open' : ''}" data-step="${esc(s.id)}" title="${esc(STW().details)}"><span class="st-si">${knot}</span><span class="st-st">${esc(text)}</span>${mark}${more}</div>`;
}

// Claude's own reason for the step it asks about: the first sentence of what it said last in this turn.
function stAskReason(k) {
  const turn = k?.model.turns.at(-1);
  const text = turn?.items.filter((x) => x.type === 'text').at(-1)?.text || '';
  return String(text).replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s/)[0].slice(0, 160);
}

// A permission card: what Claude wants and why, in plain words; a picture for the kind of step; what
// stays safe; «Почему спрашиваем?» folded. The look is the stylesheet's (data-kind, .st-perm-*).
function stAskHtml(ask, k) {
  const w = STW();
  const p = StudioWords.permWords(ask.tool, ask.summary, ST.lang, stAskReason(k));
  const [title] = StudioWords.askWords(ask.tool, ask.summary, ST.lang);
  const showDetail = ask.summary && (ask.tool === 'Bash' || ask.tool === 'PowerShell' || /^mcp__/.test(ask.tool || ''));
  const buttons = ask.answerable === false
    ? `<span class="st-ask-note">${esc(w.answerInWorkbench)}</span><button class="st-btn" data-go="workbench">${esc(w.openWorkbench)}</button>`
    : `<button class="st-btn pri" data-answer="allow" data-ask="${esc(ask.id)}" aria-keyshortcuts="Enter">${esc(w.allowOnce)}</button>`
      + (ask.canAlways ? `<button class="st-btn" data-answer="session" data-ask="${esc(ask.id)}"${ask.sessionRules ? ` title="${esc(w.allowTaskAdds + '\n' + ask.sessionRules)}"` : ''}>${esc(w.allowTask)}</button>` : '')
      + `<button class="st-btn ghost" data-answer="deny" data-ask="${esc(ask.id)}" aria-keyshortcuts="Escape">${esc($('#st-input')?.value.trim() ? stqw().noAnd : w.no)}</button>`;
  return `<div class="st-ask st-perm" data-key="ask${esc(ask.id)}" data-kind="${esc(p.kind)}" data-title="${esc(title)}" role="group" aria-label="${esc(p.title)}">
    <div class="st-perm-ill" aria-hidden="true">${icon(p.icon, 18)}</div>
    <div class="st-perm-body">
      <div class="st-ask-q st-perm-title">${esc(p.title)}</div>
      ${p.why ? `<div class="st-perm-why">${esc(p.why)}</div>` : ''}
      ${p.safe ? `<div class="st-perm-safe">${icon('shield', 12)}<span>${esc(p.safe)}</span></div>` : ''}
      ${showDetail ? `<details class="st-ask-more"${stCurrent()?.studio ? '' : ' open'}><summary>${esc(w.details)}</summary><pre>${esc(String(ask.summary).slice(0, 1200))}</pre></details>` : ''}
      <details class="st-perm-whyask"><summary>${esc(w.whyAsk)}</summary><p>${esc(p.whyAsk)}</p></details>
      ${ask.answerable !== false && ask.canAlways && ask.sessionRules ? `<div class="st-perm-rules"><span>${esc(w.allowTaskAdds)}</span><pre>${esc(ask.sessionRules)}</pre></div>` : ''}
      <div class="st-ask-btns">${buttons}</div>
    </div></div>`;
}

// The questions Claude asks (AskUserQuestion): from the question itself, or,
// when that came cut, from the step in the transcript.
function stQuestions(ask, k) {
  const own = StudioWords.questionsOf(ask.summary);
  if (own.length) return own;
  const steps = (k?.model.turns || []).flatMap((t) => t.items).filter((x) => x.type === 'steps').flatMap((x) => x.steps);
  const step = steps.filter((x) => x.tool === 'AskUserQuestion').pop();
  return step ? StudioWords.questionsOf(step.input) : [];
}

// A question card: the question in Claude's words, its options as buttons.
// One question with one answer goes on the first click; otherwise «Ответить».
function stQuestionHtml(ask, k) {
  const w = STW();
  const qs = stQuestions(ask, k);
  const picked = ST.qpick?.get(ask.id) || {};
  const own = `<button class="st-btn ghost" data-go="workbench">${esc(w.qOwn)}</button>`;
  if (!qs.length) {
    return `<div class="st-ask st-question" data-key="ask${esc(ask.id)}" data-title="${esc(w.qAsks)}">
      <div class="st-ask-q">${stDot('needs')}<span>${esc(w.qAsks)}</span></div>
      <div class="st-ask-btns"><span class="st-ask-note">${esc(w.answerInWorkbench)}</span><button class="st-btn" data-go="workbench">${esc(w.openWorkbench)}</button></div></div>`;
  }
  const one = qs.length === 1 && !qs[0].multiSelect;
  const ready = qs.every((q, qi) => (picked[qi] || []).length);
  const body = qs.map((q, qi) => `<div class="st-qblock">
      ${q.header ? `<div class="st-q-h">${esc(q.header)}</div>` : ''}
      <div class="st-ask-q">${qi === 0 ? stDot('needs') : '<span class="st-dot"></span>'}<span>${esc(q.question)}</span></div>
      <div class="st-q-opts" role="${q.multiSelect ? 'group' : 'radiogroup'}">${q.options.map((o, oi) => {
        const on = (picked[qi] || []).includes(oi);
        return `<button class="st-opt${on ? ' on' : ''}" data-qopt="${oi}" data-q="${qi}" data-ask="${esc(ask.id)}" ${q.multiSelect ? `aria-pressed="${on}"` : `role="radio" aria-checked="${on}"`}><b>${esc(o.label)}</b>${o.description ? `<span>${esc(o.description)}</span>` : ''}</button>`;
      }).join('')}</div></div>`).join('');
  const foot = one ? own : `<button class="st-btn pri" data-qsend="${esc(ask.id)}"${ready ? '' : ' disabled'}>${esc(w.qSend)}</button>${own}`;
  return `<div class="st-ask st-question" data-key="ask${esc(ask.id)}" data-title="${esc(qs[0].question)}">${body}
    <div class="st-ask-btns">${foot}</div></div>`;
}

// Picks an option; sends when the question needs nothing more.
async function stQuestionPick(btn) {
  const t = stCurrent();
  const k = t && stTask(t);
  const ask = t && ST.mission[t.id]?.asks?.find((x) => x.id === btn.dataset.ask);
  if (!ask) return;
  const qs = stQuestions(ask, k);
  const qi = Number(btn.dataset.q), oi = Number(btn.dataset.qopt);
  const q = qs[qi];
  if (!q) return;
  ST.qpick = ST.qpick || new Map();
  const picked = { ...(ST.qpick.get(ask.id) || {}) };
  const cur = picked[qi] || [];
  picked[qi] = q.multiSelect ? (cur.includes(oi) ? cur.filter((x) => x !== oi) : [...cur, oi]) : [oi];
  ST.qpick.set(ask.id, picked);
  if (qs.length === 1 && !q.multiSelect) return stQuestionSend(t, ask, qs, btn.closest('.st-ask'));
  stRender();
}

// Where an answer given now stands in the chat. Read before the answer goes: the record may be ahead
// of what is shown (answered at once), and what the agent does next comes after the answer.
async function stAnswerPlace(t, k) {
  for (let i = 0; i < 20 && k.reading; i++) await new Promise((r) => setTimeout(r, 25));
  await stRead(t, k);
  const turn = Math.max(0, k.model.turns.length - 1);
  return { turn, after: k.model.turns[turn]?.items.length || 0 };
}
async function stQuestionSend(t, ask, qs, card) {
  const w = STW();
  const picked = ST.qpick?.get(ask.id) || {};
  const answers = {};
  qs.forEach((q, qi) => { answers[q.question] = (picked[qi] || []).map((oi) => q.options[oi]?.label).filter(Boolean).join(', '); });
  if (!Object.values(answers).every(Boolean) || !card || card.classList.contains('answering')) return;
  card.classList.add('answering');
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  try {
    const k = stTask(t), place = await stAnswerPlace(t, k);
    if (!(await wb.studioAnswer(ask.id, `answers:${JSON.stringify(answers)}`))) throw new Error('gone');
    k.answered.push({ id: ask.id, choice: 'answer', title: Object.values(answers).join('; '), ...place });
    ST.qpick.delete(ask.id);
    card.classList.add('st-allowed');
    const m = ST.mission[t.id];
    if (m?.asks) m.asks = m.asks.filter((x) => x.id !== ask.id);
    setTimeout(() => stRender(), stReduced() ? 0 : 240);
  } catch {
    card.classList.remove('answering');
    for (const b of card.querySelectorAll('button')) b.disabled = false;
    toast(w.answerInWorkbench);
    stRender();
  }
}

// Only files the task created or changed, and its pictures; newest first.
// (Code is in the changes; here what one looks at: pictures, pages, documents.)
const stShowable = (f) => f.image || f.page || /\.(md|txt|csv|docx?|xlsx?|pptx?)$/i.test(f.abs);
function stFiles(k) {
  const out = [];
  for (const f of [...k.model.files.values()].filter(stShowable).sort((a, b) => b.at - a.at)) out.push({ kind: 'file', key: f.key, f });
  k.model.shots.forEach((s, i) => out.push({ kind: 'shot', key: `shot${i}`, s, i }));
  out.sort((a, b) => ((b.f || b.s).at || 0) - ((a.f || a.s).at || 0));
  return k.allFiles ? out.slice(0, 60) : out.slice(0, 8);
}

// A snapshot's name in the files: «Было» / «Стало» only for the explicit pair, else «скриншот N».
function stShotName(k, s, i) {
  const w = STW();
  const pair = stBeforeAfter(k);
  return pair?.before === s ? w.shotBefore : pair?.after === s ? w.shotAfter : `${w.shot} ${i + 1}`;
}

function stFileCard(k, item, i) {
  const w = STW();
  if (item.kind === 'shot') {
    return `<button class="st-fc" data-file="${esc(item.key)}" data-sig="${esc(item.key)}|${k.model.shots.length}" data-kind="shot" data-i="${item.i}" style="--i:${Math.min(i, 5)}">
      <span class="st-th img">${stImg(stShotKey(item.s))}</span><span class="st-fmeta"><span class="st-fn">${esc(stShotName(k, item.s, item.i))}</span><span class="st-fm">${esc(w.viewer.shot)} · ${esc(stAgo(item.s.at))}</span></span></button>`;
  }
  const f = item.f;
  const thumb = k.thumbs.get(f.key);
  const th = f.image
    ? `<span class="st-th img">${thumb?.src ? stImg(thumb.src) : ''}</span>`
    : `<span class="st-th doc">${thumb?.lines ? thumb.lines.map((l) => `<i style="width:${l}%"></i>`).join('') : '<i></i><i></i><i></i>'}</span>`;
  const sig = `${f.key}|${f.times}|${thumb ? 1 : 0}`;
  const where = f.outside ? basename(dirname(f.abs)) : (dirname(f.rel) || S.project?.name || '');
  return `<button class="st-fc" data-file="${esc(f.key)}" data-sig="${esc(sig)}" data-kind="file" style="--i:${Math.min(i, 5)}">${th}
    <span class="st-fmeta"><span class="st-fn">${esc(basename(f.abs))}</span><span class="st-fm">${esc(stFileWhat(f))} · ${esc(f.created ? w.created : w.changed)}${where ? ` · ${esc(where)}` : ''}</span></span></button>`;
}

// Pictures are kept here and set on <img data-img> after each render: the markup that is compared
// on every tick holds a short key, not megabytes of data: URLs.
const stImages = new Map();
const stImageKeys = new Map();
function stImage(src) {
  let key = stImageKeys.get(src);
  if (!key) { key = `i${stImageKeys.size + 1}`; stImageKeys.set(src, key); stImages.set(key, src); }
  return key;
}
const stImg = (key) => `<img alt="" data-img="${esc(key)}">`;
function stFillImages(root) {
  for (const img of root.querySelectorAll('img[data-img]:not([src])')) {
    const key = img.dataset.img;
    // Thumbnails (in cards): a small copy, made once, only when in sight.
    if (img.closest('.st-th, .st-cpv')) {
      const small = stSmall.get(key);
      if (small) { img.src = small; continue; }
      stThumbObserver().observe(img);
      continue;
    }
    const src = stImages.get(key);
    if (src) img.src = src;
  }
}
const stSmall = new Map();
let stObserver = null, stShrinking = 0;
const stShrinkQueue = [];
function stThumbObserver() {
  if (!stObserver) {
    stObserver = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        stObserver.unobserve(e.target);
        stShrinkQueue.push(e.target);
      }
      stShrinkNext();
    }, { rootMargin: '200px' });
  }
  return stObserver;
}
// At most two pictures are decoded at a time.
async function stShrinkNext() {
  while (stShrinking < 2 && stShrinkQueue.length) {
    const img = stShrinkQueue.shift();
    const key = img.dataset.img;
    if (stSmall.has(key)) { img.src = stSmall.get(key); continue; }
    const src = stImages.get(key);
    if (!src) continue;
    stShrinking++;
    (async () => {
      try {
        const full = new Image();
        full.src = src;
        await full.decode();
        const scale = Math.min(1, 240 / Math.max(full.naturalWidth, full.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(full.naturalWidth * scale));
        c.height = Math.max(1, Math.round(full.naturalHeight * scale));
        c.getContext('2d').drawImage(full, 0, 0, c.width, c.height);
        const small = c.toDataURL('image/webp', 0.8);
        stSmall.set(key, small);
        for (const el of document.querySelectorAll(`img[data-img="${key}"]`)) if (!el.src && el.closest('.st-th, .st-cpv')) el.src = small;
      } catch {} finally { stShrinking--; stShrinkNext(); }
    })();
  }
}
const stShotKey = (sh) => { if (!sh.key) sh.key = stImage(sh.src); return sh.key; };

async function stLoadThumbs(k) {
  for (const f of k.model.files.values()) {
    const sig = `${f.key}|${f.times}`;
    const have = k.thumbs.get(f.key);
    if (have && (have.sig === sig || have.loading)) continue;
    k.thumbs.set(f.key, { ...(have || {}), loading: true, sig });
    try {
      if (f.image) {
        const img = await wb.termImage(f.abs);
        if (img?.data) k.thumbs.set(f.key, { sig, src: stImage(`data:${img.mime};base64,${img.data}`) });
        else k.thumbs.set(f.key, { sig });
      } else if (f.outside) {
        k.thumbs.set(f.key, { sig });
      } else {
        const file = await wb.read(f.rel);
        const text = String(file?.content || '');
        const lines = text.split('\n').filter((l) => l.trim()).slice(0, 4).map((l) => Math.max(30, Math.min(100, Math.round(l.length * 2.2))));
        k.thumbs.set(f.key, { sig, lines, text: text.slice(0, 20000) });
      }
    } catch { k.thumbs.set(f.key, { sig }); }
    stRender();
  }
}

// What goes with the next message, over the box: the place picked on the page, notes on lines, pictures.
function stRenderChips(t) {
  const w = STW();
  const box = $('#st-chips');
  // A web page in the result (the chat's site, or what it made, opened alongside): it can be pointed at.
  const site = !!t && !!(stTask(t).site || stTask(t).resultOpened);
  const pb = $('#st-pick-btn');
  pb.hidden = !site && !ST.pointing;
  pb.classList.toggle('on', !!ST.pointing);
  pb.setAttribute('aria-pressed', ST.pointing ? 'true' : 'false');
  const picked = ST.pointing && ST.picked?.length ? `<span class="st-picked">${stCursorIcon()}${esc(ST.picked[0].name)}${ST.picked.length > 1 ? ` ${esc(w.andMore(ST.picked.length - 1))}` : ''}<button type="button" class="st-unpick" data-unpick title="${esc(w.unpick)}" aria-label="${esc(w.unpick)}">${icon('x', 11)}</button></span>` : '';
  const pics = (ST.attach || []).map((a, i) => `<span class="st-picked st-attached">${icon('file', 12)}${esc(a.name)}<button type="button" class="st-unpick" data-unattach="${i}" title="${esc(w.cc.unattach)}" aria-label="${esc(w.cc.unattach)}">${icon('x', 11)}</button></span>`).join('');
  const html = picked + stLineNotesHtml() + pics;
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  box.hidden = !html;
}

// ---------------------------------------------------------------- result: site, pictures, documents

function stRenderResult(t) {
  const w = STW();
  const pane = $('#st-result');
  const k = t ? stTask(t) : null;
  const sel = ST.preview;
  const shots = k?.model.shots || [];
  const fileSel = sel?.kind === 'file' && k?.model.files.get(sel.key);
  const links = k ? StudioTranscript.linksOf(k.model) : [];
  const linksHtml = links.length > 1 ? `<div class="st-r-links">${links.slice(0, 6).map((u) => `<button class="st-r-link${u === k.result ? ' on' : ''}" data-r="link" data-url="${esc(u)}">${icon('globe', 12)}<span>${esc(stShortUrl(u))}</span></button>`).join('')}</div>` : '';
  // The result is an artboard on the table: a label above it (what it is), a window's chrome with its
  // address, the content; its tools float in the dock below (#st-resultbar).
  const fileBody = (f, th) => (f.image ? `<div class="st-r-img">${th?.src ? stImg(th.src) : ''}</div>`
    : f.page ? `<div class="st-r-site"><div class="st-r-site-ic">${icon('globe', 22)}</div><div class="st-r-host">${esc(basename(f.abs))}</div><p class="st-r-note">${esc(w.pageAlongside)}</p></div>`
      : f.outside ? `<div class="st-r-empty"><p>${esc(w.outsideFolder)}</p></div>`
        : `<div class="st-r-doc"><div class="st-paper">${stText(th?.text || '')}</div></div>`);
  // The pane's rule (owner #28/#29/#31): (a) an app Claude built → the live app beside Studio, here
  // only its switch (phone / full width) and «Открыть во вкладке», never screenshots; (b) «Было /
  // Стало» only for an explicit pair (stBeforeAfter); (c) a site open beside and nothing else → one
  // line «host открыт справа» with «Скрыть сайт / Показать сайт»; (d) snapshots stay in the files.
  const pair = stBeforeAfter(k);
  let a = null;
  if (fileSel) {
    a = { name: basename(fileSel.abs), sub: fileSel.outside ? dirname(fileSel.abs) : dirname(fileSel.rel), addr: basename(fileSel.abs),
      act: (fileSel.page ? `<button class="st-btn pri" data-r="file" data-abs="${esc(fileSel.abs)}">${icon('layers', 14)}<span>${esc(w.showPage)}</span></button>` : '')
        + (fileSel.outside ? '' : `<button class="st-btn ghost" data-r="reveal" data-rel="${esc(fileSel.rel)}">${esc(w.openFile)}</button>`),
      body: fileBody(fileSel, k.thumbs.get(fileSel.key)) };
  } else if (k?.app?.file || k?.app?.runs) {
    return stPaneSet(pane, stAppPaneHtml(k));
  } else if (sel?.kind === 'shot' && shots[sel.key]) {
    const name = sel.key === shots.indexOf(pair?.before) ? w.shotBefore : sel.key === shots.indexOf(pair?.after) ? w.shotAfter : `${w.shot} ${sel.key + 1}`;
    a = { name, sub: '', addr: k.site ? StudioWords.host(k.site) : name, act: '', body: `<div class="st-r-img">${stImg(stShotKey(shots[sel.key]))}</div>` };
  } else if (k?.site && pair) {
    // (The live site one click away: never opened by itself.)
    a = { name: StudioWords.host(k.site), sub: w.wipeHint, addr: StudioWords.host(k.site), lock: true,
      act: k.siteOpened ? '' : `<button type="button" class="st-btn ghost" data-r="show">${esc(w.siteShow)}</button>`, body: stWipeHtml(pair.before, pair.after) };
  } else if (k?.site) {
    return stPaneSet(pane, stSiteLineHtml(k));
  } else if (stLastPreviewable(k)) {
    const f = stLastPreviewable(k);
    if (f.page) return stPaneSet(pane, stSiteLineHtml(k, f));
    a = { name: basename(f.abs), sub: stAgo(f.at), addr: basename(f.abs), act: '', body: fileBody(f, k.thumbs.get(f.key)) };
  } else if (k?.result) {
    return stPaneSet(pane, stSiteLineHtml(k, null, k.result) + linksHtml);
  }
  // Nothing yet: on a new task, the «Попробуйте» shelf; else nothing (the result appears by itself).
  const html = a ? `<div class="st-ab"><div class="st-ab-label"><b>${esc(a.name)}</b>${a.sub ? `<span>${esc(a.sub)}</span>` : ''}<div class="grow"></div>${a.act}</div>
    <div class="st-artboard"><div class="st-chrome" aria-hidden="true"><i></i><i></i><i></i><span class="st-addr">${a.lock ? icon('lock', 10) : ''}${esc(a.addr)}</span></div>${a.body}</div>${a.after || ''}</div>` : `<p class="st-p-none">${esc(stpw().noSite)}</p>`;
  stPaneSet(pane, html);
}
function stPaneSet(pane, html) {
  if (pane.dataset.html !== html) { pane.innerHTML = html; pane.dataset.html = html; pane.classList.remove('st-fade'); void pane.offsetWidth; pane.classList.add('st-fade'); }
  stFillImages(pane);
}

// (b) The explicit before/after pair of this task, or null (StudioTranscript.beforeAfter). An app
// Claude built never has one: its screens are screens, not a before and an after.
function stBeforeAfter(k) {
  if (!k || k.app?.url) return null;
  return StudioTranscript.beforeAfter(k.model.shots, k.editAt || 0);
}
// An edit of the existing site starts here (point and say sent, a hand change, a Boost): the
// snapshots before it are «Было», the last one after it «Стало». The first edit counts.
function stEditMark(k, at = Date.now()) { if (k && !k.editAt) k.editAt = at; }

// (a) The app Claude built: live beside Studio (in a phone frame or full width), here its switch.
function stAppPaneHtml(k) {
  const w = STW();
  const p = w.place;
  const a = k.app;
  const addr = a.file ? basename(decodeURI(a.url)) : stShortUrl(a.url);
  // Beside Studio only once the person opened it: until then «Показать сайт».
  const beside = !!k.siteOpened && k.site === a.url;
  return `<div class="st-r-line st-r-app" data-pane="app" data-open="${beside}"><span class="st-r-line-t"><b>${esc(a.file ? p.appFile : p.app)}</b><span>${esc(addr)}${beside ? ` · ${esc(p.liveBeside)}` : ''}</span></span>
    <span class="st-seg" role="group"><button type="button" data-place="phone" aria-pressed="${a.view === 'phone'}">${esc(p.phone)}</button><button type="button" data-place="full" aria-pressed="${a.view !== 'phone'}">${esc(p.full)}</button></span>
    <button type="button" class="st-btn pri" data-place="app">${esc(beside ? w.dock.inTab : w.siteShow)}</button></div>`;
}

// (c) The site beside Studio: one line, no empty browser frame. `f`: a page file the task wrote;
// `url`: a link of its answer (not opened yet).
function stSiteLineHtml(k, f = null, url = '') {
  const w = STW();
  const name = f ? basename(f.abs) : StudioWords.host(url || k.site);
  const open = f ? k.resultOpened === f.abs : url ? k.resultOpened === url : !!k.siteOpened;
  const act = f ? (open ? '' : `<button type="button" class="st-btn ghost" data-r="file" data-abs="${esc(f.abs)}">${esc(w.siteShow)}</button>`)
    : url ? `<button type="button" class="st-btn ghost" data-r="link" data-url="${esc(url)}">${esc(w.siteShow)}</button>`
      : `<button type="button" class="st-btn ghost" data-r="${open ? 'hide' : 'show'}">${esc(open ? w.siteHide : w.siteShow)}</button>`;
  return `<div class="st-r-line" data-pane="site" data-open="${open}"><span class="st-r-line-t"><b>${esc(open ? w.siteRight(name) : name)}</b></span>${act}</div>`;
}

// До/После as a wipe: the first snapshot under the latest, a handle to drag (double click: half).
function stWipeHtml(before, after) {
  const w = STW();
  return `<div class="st-wipe" style="--x:50%"><div class="st-wipe-after">${stImg(stShotKey(after))}</div>
    <div class="st-wipe-before">${stImg(stShotKey(before))}</div>
    <span class="st-wipe-h" role="slider" aria-label="${esc(w.before)} / ${esc(w.after)}" tabindex="0"><i></i></span></div>`;
}
// A light trackpad tap (macOS) when the handle crosses the middle or reaches an edge.
const stHaptic = StudioHaptics.throttled((p) => wb.haptic?.(p));
function stWipeTo(box, v) {
  const prev = parseFloat(box.style.getPropertyValue('--x'));
  box.style.setProperty('--x', `${v}%`);
  stHaptic(StudioHaptics.wipeTap(prev, v));
}
function stWipeDrag(e) {
  const box = e.target.closest('.st-wipe');
  if (!box) return;
  const set = (x) => { const r = box.getBoundingClientRect(); stWipeTo(box, Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100))); };
  if (e.type === 'dblclick') { box.classList.add('snap'); stWipeTo(box, 50); setTimeout(() => box.classList.remove('snap'), 200); return; }
  e.preventDefault();
  set(e.clientX);
  const move = (m) => set(m.clientX);
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}

// The last file the task made that the result pane can show (a picture, a page, a text in the folder).
function stLastPreviewable(k) {
  if (!k) return null;
  // ((d) Screenshots stay in «Файлы задачи»: not put on the table by themselves.)
  return [...k.model.files.values()].filter((f) => !(f.image && stFileWhat(f) === STW().viewer.shot))
    .filter((f) => f.image || f.page || (!f.outside && /\.(md|txt|csv|json|css|html?)$/i.test(f.abs)))
    .sort((a, b) => b.at - a.at)[0] || null;
}

function stRenderResultBar() {
  const bar = $('#st-resultbar');
  const k = stCtx()?.k;
  if (!k?.site && !k?.lastSite) { bar.hidden = true; bar.innerHTML = ''; bar.dataset.html = ''; return; }
  // Under the site's chat: Ремикс · Приложение · Ткни и скажи · Инструменты · Было / Стало · undo · in a tab.
  // Never gone without a way back: with the site removed, «Инструменты ▸» (and its key) bring it back.
  const html = k.site ? stDockHtml(k) : stDockFoldedHtml(k);
  bar.classList.toggle('folded', !k.site);
  if (bar.dataset.html !== html) { bar.innerHTML = html; bar.dataset.html = html; }
  bar.hidden = false;
}

const stUndoIcon = () => '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14.5L4.5 10 9 5.5"/><path d="M4.5 10h10a5 5 0 0 1 0 10h-3"/></svg>';

const stCursorIcon = () => '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5l13 7-5.6 1.6L10 18z"/></svg>';

const stShortUrl = (u) => { try { const p = new URL(u); return (p.host + (p.pathname === '/' ? '' : p.pathname)).replace(/^www\./, '').slice(0, 60); } catch { return String(u).slice(0, 60); } };

// What the task made, next to Studio: a web page (http/https) or a page file it wrote (opened from
// disk). Nothing else opens by itself.
function stOpenResult(k, target, file = false) {
  if (file) {
    if (!/\.(html?|pdf)$/i.test(target)) return;
    k.resultOpened = target;
    wb.toHost({ type: 'studio-site', url: `file://${encodeURI(target.replace(/\\/g, '/')).replace(/^\/*/, '/')}` });
    return;
  }
  let u;
  try { u = new URL(target); } catch { return; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
  k.resultOpened = u.href;
  if (!k.site) k.site = u.href;
  wb.toHost({ type: 'studio-site', url: u.href });
}

function stOpenSite(k) {
  if (!k?.site) return;
  k.siteOpened = true;
  // Studio remembers this tab: point and say works in it.
  wb.toHost({ type: 'studio-site', url: k.site });
}

async function stBoostSnapshot(k, host) {
  if (!host || k.boost?.host === host) return;
  k.boost = { host, before: [], after: null, changed: false, showing: 'after', undone: false };
  try { k.boost.before = await wb.studioBoost('get', host); } catch {}
  // Hand changes from before 1.5.3 sat in a Boost of their own («Studio · host») that Claude can't
  // see: folded into the site's Boost now, as its hand block.
  if ((k.boost.before || []).some((b) => b?.id === `studio-hand-${host}` || b?.name === `Studio · ${host}`)) {
    try { await stHandWrite(host, new Map()); } catch {}
  }
}

async function stOnResultBarClick(e) {
  const el = e.target.closest('[data-rb]');
  const a = el?.dataset.rb;
  const c = stCtx();
  if (!a || !c || el.disabled) return;
  const k = c.k;
  const b = k.boost;
  if (a === 'site') { stOpenSite(k); stRender(); return; }
  if (['point', 'tools', 'tool', 'savebrand', 'ba', 'close', 'reopen'].includes(a)) return stDockAct(a, el);
  if (!b) return;
  try {
    if (a === 'before' && b.showing !== 'before') {
      b.after = await wb.studioBoost('get', b.host);
      await wb.studioBoost('restore', b.host, b.before);
      b.showing = 'before';
    } else if (a === 'after' && b.showing === 'before' && b.after) {
      await wb.studioBoost('restore', b.host, b.after);
      b.showing = 'after';
    } else if (a === 'undo') {
      await wb.studioBoost('restore', b.host, b.before);
      k.hand = new Map();
      k.handNotes = [];
      b.showing = 'before';
      b.undone = true;
      b.after = null;
    }
  } catch (err) { toast(err.message); }
  stRender();
}

function stOnResultClick(e) {
  const pl = e.target.closest('[data-place]');
  if (pl) { stOnPlaceClick(pl); return; }
  const r = e.target.closest('[data-r]');
  if (!r) return;
  const t = stCurrent();
  if (r.dataset.r === 'link' && t) { const k = stTask(t); k.result = r.dataset.url; stOpenResult(k, r.dataset.url); stRender(); return; }
  if (r.dataset.r === 'file' && t) { stOpenResult(stTask(t), r.dataset.abs, true); return; }
  if (r.dataset.r === 'site' && t) stOpenSite(stTask(t));
  // «Скрыть сайт»: the tab beside Studio goes, the task keeps its site; «Показать сайт» brings it.
  const c = stCtx();
  if (r.dataset.r === 'hide' && c?.k?.site) { if (ST.pointing) stPoint(false); wb.studioPoint?.('close').catch(() => {}); c.k.siteOpened = false; stRender(); }
  if (r.dataset.r === 'show' && c?.k?.site) { stOpenSite(c.k); stRender(); }
  if (r.dataset.r === 'reveal') wb.reveal(r.dataset.rel).catch(() => {});
}

// ---------------------------------------------------------------- chat actions

async function stOnFeedClick(e) {
  if (stPicClick(e) || stPrClick(e) || stBrowserClick(e) || stHelperClick(e) || stHelloClick(e) || stWorkClick(e) || stqClick(e) || stPlanClick(e)) return;
  const link = e.target.closest('a.st-a');
  if (link) { e.preventDefault(); wb.toHost({ type: 'link', url: link.href }); return; }
  const file = e.target.closest('[data-openfile]');
  if (file) { stfGo(file.dataset.openfile, Number(file.dataset.line) || 0); return; }
  const code = e.target.closest('[data-copycode]');
  if (code) { navigator.clipboard.writeText(code.parentElement.querySelector('pre').textContent).then(() => toast(stfw().copied), () => {}); return; }
  const ed = e.target.closest('[data-edit], [data-edit-go], [data-edit-cancel]');
  if (ed) {
    const t = stCurrent();
    if (!t) return;
    const k = stTask(t);
    if (ed.dataset.edit !== undefined) { k.editing = Number(ed.dataset.edit); k.rewindError = null; }
    else if (ed.dataset.editCancel !== undefined) k.editing = null;
    else stRewind(t, k, Number(ed.dataset.editGo));
    stRender();
    return;
  }
  if (e.target.closest('[data-earlier]')) { const t = stCurrent(); if (t) stEarlier(t); return; }
  if (e.target.closest('[data-allfiles]')) { const t = stCurrent(); if (t) { stTask(t).allFiles = true; stRender(); } return; }
  if (stOutputClick(e)) return;
  const step = e.target.closest('.st-step[data-step]');
  if (step && !e.target.closest('a,button')) {
    ST.openSteps = ST.openSteps || new Set();
    if (ST.openSteps.has(step.dataset.step)) ST.openSteps.delete(step.dataset.step); else ST.openSteps.add(step.dataset.step);
    stRender();
    return;
  }
  const place = e.target.closest('[data-place]');
  if (place) return stOnPlaceClick(place);
  const fc = e.target.closest('.st-fc');
  if (fc) {
    ST.preview = fc.dataset.kind === 'shot' ? { kind: 'shot', key: Number(fc.dataset.i) } : { kind: 'file', key: fc.dataset.file };
    // (Next to a site Studio has no room for its own result pane: the file opens in a viewer.)
    stViewerOpen(ST.preview);
    for (const c of document.querySelectorAll('.st-fc.sel')) c.classList.remove('sel');
    fc.classList.add('sel');
    stRender();
    return;
  }
  if (e.target.closest('[data-go="workbench"]')) return stShow('workbench');
  const sa = e.target.closest('[data-sa]');
  if (sa) {
    const t = stCurrent();
    if (!t) return;
    if (sa.dataset.sa === 'term') return stShow('workbench');
    stTask(t).answerFirst = 0;
    await stScreenAnswer(t, sa.dataset.sa);
    return stRender();
  }
  const stuck = e.target.closest('[data-stuck]');
  if (stuck) {
    const t = stCurrent();
    const k = t && stTask(t);
    if (!k) return;
    k.stuck = false;
    if (stuck.dataset.stuck === 'term') return stShow('workbench');
    if (k.firstText) { stType(t, k.firstText); stEnsureDelivered(t, k.firstText); }
    stRender();
    return;
  }
  const trust = e.target.closest('[data-trust]');
  if (trust) {
    const t = stCurrent();
    const k = t && stTask(t);
    if (!k?.trust) return;
    const text = k.trust;
    k.trust = '';
    if (trust.dataset.trust === 'yes') {
      stRender();
      if (!(await stTrustYes(t))) {
        // Couldn't answer it here: the message waits in the box, the question in the Workbench.
        k.trust = text;
        toast(STW().trustFailed);
        stRender();
        return;
      }
      await stWhenReady(t);
      stType(t, StudioAgents.withIntro(t.studioIntro, text));
    } else {
      // «No»: that Claude Code never started work; it goes, the message stays in the box.
      if (typeof killTerm === 'function') await killTerm(t, { quiet: true }); else wb.ptyWrite(t.id, '\x1b');
      ST.current = '';
      $('#st-input').value = text;
    }
    stRender();
    return;
  }
  const opt = e.target.closest('[data-qopt]');
  if (opt) return stQuestionPick(opt);
  const qsend = e.target.closest('[data-qsend]');
  if (qsend) {
    const t = stCurrent();
    const ask = t && ST.mission[t.id]?.asks?.find((x) => x.id === qsend.dataset.qsend);
    if (ask) await stQuestionSend(t, ask, stQuestions(ask, stTask(t)), qsend.closest('.st-ask'));
    return;
  }
  const btn = e.target.closest('[data-answer]');
  if (!btn) return;
  const card = btn.closest('.st-ask');
  const t = stCurrent();
  if (!card || !t || card.classList.contains('answering')) return;
  card.classList.add('answering');
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  const choice = btn.dataset.answer;
  try {
    const k = stTask(t), place = await stAnswerPlace(t, k);
    const ok = await wb.studioAnswer(btn.dataset.ask, choice);
    if (!ok) throw new Error('gone');
    if (choice === 'deny') stSayInstead(k);
    const what = (card.dataset.title || '').replace(/^(Разрешить|Allow):?\s+/, '').replace(/\?$/, '');
    k.answered.push({ id: btn.dataset.ask, choice, title: what, ...place });
    // Collapses into one calm line (the check draws itself); the snapshot then drops the question.
    card.classList.add(choice === 'deny' ? 'st-denied' : 'st-allowed');
    const m = ST.mission[t.id];
    if (m?.asks) m.asks = m.asks.filter((x) => x.id !== btn.dataset.ask);
    setTimeout(() => stRender(), stReduced() ? 0 : 240);
  } catch {
    card.classList.remove('answering');
    for (const b of card.querySelectorAll('button')) b.disabled = false;
    stRender();
  }
}

let stQueueSeq = 0;
// The files put into the box go with the message as their paths: the agents read them.
function stWithFiles(text) {
  if (!text || !ST.attach?.length) return text;
  const full = `${text}\n\n${STW().cc.attach(ST.attach.map((a) => (a.from ? `${a.path} (${a.from})` : a.path)), ST.attach.every((a) => a.image))}`;
  ST.attachShown = { full, shown: `${text}\n(${ST.attach.map((a) => STW().cc.attached(a.name, a.image)).join(', ')})` };
  ST.attach = [];
  return full;
}
async function stSubmit() {
  const input = $('#st-input');
  let text = input.value.trim();
  const noted = stLineNotes().length > 0;
  // A question waits: answered first (the message stays in the box), never silently queued behind it.
  const asked = stCurrent();
  // Words sent while a plan waits are an answer to it.
  if (text && !noted && !ST.attach?.length && stPlanAsk(asked)) { stPlanAnswer('notes'); return; }
  if ((text || noted) && asked && !asked.exited && stStatus(asked) === 'needs') {
    stTask(asked).answerFirst = Date.now();
    toast(STW().cc.answerFirst);
    stRender();
    return;
  }
  const words = text;  // (The chat is named after these, not after the notes.)
  if (!ST.sending) text = stWithNotes(text);
  text = stWithFiles(text);
  let t = stCurrent();
  if (!text && t && $('#st-send').classList.contains('stop')) { stInterrupt(t); return; }
  if (!text || ST.sending) return;
  ST.sending = true;
  try {
    if (!t || t.exited) {
      // A task that never got going (its Claude Code ended before the first answer) starts again in
      // its own folder, under its own name: no second «Untitled».
      const again = t && t.exited && !stTask(t).model.turns.length ? t : null;
      // Its own folder in Studio's home ("" in the person's folder: it works there).
      let taskDir = again?.taskDir || '';
      if (!again) { try { taskDir = (await wb.studioTaskFolder(words || text)) || ''; } catch {} }
      if (again && typeof killTerm === 'function') await killTerm(again, { quiet: true });
      // Whoever the switcher says (Claude Code: the model picked before the task began, by its flag).
      const kind = stAgentForNew();
      const home = stAtHome();
      const asked = stmForNew(kind, home);
      // In a repository the agent is the person's own, as in the Workbench: Studio's rules (work on
      // copies, never the originals) are for its own folder only.
      t = await launch(kind, { ...(home ? { studio: true, taskDir } : COPY.on && SCM.repo ? { copy: true } : {}), ...asked });
      if (!t) { toast(STW().notStarted); return; }
      stmStarted(t, asked);
      // Named after what the person asked, from the start (never «Untitled»).
      t.custom = StudioWords.taskName(words || text);
      if (typeof syncTermMeta === 'function') syncTermMeta(t);
      ST.current = t.id;
      stTask(t);
      // Back to Studio: launch shows the terminal underneath.
      stShow('studio');
      input.value = '';
      await stWhenReady(t);
      if (taskDir && stTrustAsked(t)) {
        // A folder Studio itself just made, empty: nothing to ask the person about.
        await stTrustYes(t);
        await stWhenReady(t);
      }
      if (t.exited) {
        // It ended before the message (a «No» to the folder, a crash): the message stays in the box.
        input.value = text;
        toast(STW().notStarted);
        stRender();
        return;
      }
      if (stTrustAsked(t)) {
        // Asked in plain words first; the message goes once the folder is trusted.
        stTask(t).trust = text;
        stRender();
        return;
      }
      if (ST.attachShown) { stSaid(stTask(t), ST.attachShown.full, ST.attachShown.shown); ST.attachShown = null; }
      // Studio's rules, for an agent that only gets them with its first message.
      const first = StudioAgents.withIntro(t.studioIntro, text);
      stType(t, first);
      stTask(t).seen = true;
      stTask(t).firstText = first;
      if (!stIsClaude(t) || !stnOpensTerminal(first)) stEnsureDelivered(t, first);
      stRender();
      return;
    }
    input.value = '';
    const k = stTask(t);
    // Said something: down to it and to its answer, also when it waits its turn.
    ST.away = false;
    if (ST.attachShown) { stSaid(k, ST.attachShown.full, ST.attachShown.shown); ST.attachShown = null; }
    if ((stStatus(t) === 'work' && STS.busy !== 'now') || stStatus(t) === 'needs') {
      k.queue.push({ id: `q${++stQueueSeq}`, text });
      stRender();
      return;
    }
    // Typed while something is picked on the page: about that; hand changes go first.
    if (ST.pointing && ST.picked?.length) { stSaidAbout(k, ST.picked, text); stEditMark(k); }
  const about = ST.pointing && ST.picked?.length ? STW().sayPrompt(StudioWords.host(k.site), ST.picked.map((x) => `${x.name} — \`${x.sel}\``).join('\n'), text) : text;
    stSend(t, about);
    // (What was picked was for this message; the next one starts clean.)
    if (ST.picked?.length) ST.picked = [];
    stRender();
  } finally { ST.sending = false; }
}

// The terminal's screen as text (the last rows), for the questions Claude Code asks there itself.
// (Blank rows under what it drew don't count: a tall terminal with a short session has its footer
// far above the buffer's end.)
function stScreen(t, rows = 40) {
  try {
    const b = t.xterm.buffer.active;
    const row = (i) => b.getLine(i)?.translateToString(true) || '';
    let end = b.length;
    for (let n = 0; end > 0 && n < 400 && !row(end - 1).trim(); n++) end--;
    const out = [];
    for (let i = Math.max(0, end - rows); i < end; i++) out.push(row(i));
    return out.join('\n');
  } catch { return ''; }
}

// Claude Code's own prompt on its screen (a permission, an MCP tool, any «Do you want…»): the
// question, the lines that say what, and its numbered options (which one the pointer is on). For
// when it waits and no question came through the hooks: Studio still shows it and answers it.
function stScreenAsk(t) {
  const lines = stScreen(t, 40).split('\n').map((l) => l.replace(/[│┃╭╮╰╯]/g, ' ').replace(/^[\s─━]+$/, '').replace(/\s+$/, ''));
  let opts = [];
  lines.forEach((l, i) => {
    const m = /^\s*([❯›>▶])?\s*(\d)[.)]\s+(.+)$/.exec(l);
    if (!m) return;
    if (+m[2] === 1) opts = [];
    opts.push({ i, n: +m[2], label: m[3].trim(), on: !!m[1] });
  });
  const first = opts.length ? opts[0].i : lines.length;
  const above = lines.slice(Math.max(0, first - 8), first).map((l) => l.trim()).filter(Boolean)
    .filter((l) => !/esc to (cancel|interrupt)|for shortcuts|shift\+tab/i.test(l));
  const qi = above.map((l) => /\?\s*$|^Do you want|^Would you like|permission/i.test(l)).lastIndexOf(true);
  const question = qi >= 0 ? above[qi] : '';
  const detail = (qi >= 0 ? above.slice(0, qi) : above).slice(-4).join('\n');
  if (!opts.length && !question) return null;
  return { question, detail, options: opts };
}

// Answers that prompt with its keys, as a person would: the pointer to «Yes» (allow once) or «No»,
// then Enter. Nothing readable: Enter (its first option is «Yes») or Esc (no).
async function stScreenAnswer(t, how) {
  const a = stScreenAsk(t);
  const opts = a?.options || [];
  const want = how === 'allow'
    ? opts.find((o) => /^yes\b/i.test(o.label) && !/don.?t ask|always|session|all /i.test(o.label)) || opts.find((o) => /^yes\b/i.test(o.label)) || opts[0]
    : opts.find((o) => /^no\b/i.test(o.label));
  if (!want) { wb.ptyWrite(t.id, how === 'allow' ? '\r' : '\x1b'); return; }
  for (let i = 0; i < 10 && !t.exited; i++) {
    const on = (stScreenAsk(t)?.options || []).find((o) => o.on);
    if (!on) { wb.ptyWrite(t.id, String(want.n)); return; }
    if (on.n === want.n) { wb.ptyWrite(t.id, '\r'); return; }
    wb.ptyWrite(t.id, on.n < want.n ? '\x1b[B' : '\x1b[A');
    await stSleep(120);
  }
}

function stScreenAskHtml(t, k) {
  const w = STW();
  const a = stScreenAsk(t) || { question: '', detail: '', options: [] };
  const detail = [a.detail, ...a.options.map((o) => `${o.n}. ${o.label}`)].filter(Boolean).join('\n');
  return `<div class="st-ask st-screen-ask" data-key="screenask" data-title="${esc(a.question || w.cc.screenAskTitle)}" role="group">
    <div class="st-ask-q">${stDot('needs')}<span>${esc(a.question || w.cc.screenAskTitle)}</span></div>
    ${detail ? `<pre class="st-ask-d st-screen-ask-d">${esc(detail.slice(0, 1200))}</pre>` : ''}
    ${k.answerFirst ? `<div class="st-ask-note" role="alert">${esc(w.cc.answerFirst)}</div>` : ''}
    <div class="st-ask-btns"><button class="st-btn pri" data-sa="allow">${esc(w.cc.screenAllow)}</button><button class="st-btn" data-sa="deny">${esc(w.cc.screenDeny)}</button><button class="st-btn ghost" data-sa="term">${esc(w.cc.screenTerm)}</button></div></div>`;
}
// Claude Code's first question in a new folder: whether to trust it.
const stTrustAsked = (t) => StudioAgents.trustAsked(stScreen(t, 30));

// Claude Code's trust question, answered «yes» the way a person would: its options are a list, and
// 2.1.332 puts «No, exit» first and focused (Enter alone exits). Read which line has the pointer,
// move down to «Yes, I trust this folder», then Enter. Never Enter blind.
function stTrustFocus(t) {
  const rows = stScreen(t, 30).split('\n').filter((l) => /^\s*[❯›>▶●]\s*\S/.test(l));
  return StudioAgents.trustFocus(rows.pop() || '');
}
async function stTrustYes(t) {
  for (let i = 0; i < 6 && !t.exited; i++) {
    const at = stTrustFocus(t);
    if (at === 'yes') {
      wb.ptyWrite(t.id, '\r');
      for (let j = 0; j < 60 && stTrustAsked(t) && !t.exited; j++) await new Promise((r) => setTimeout(r, 100));
      return !t.exited && !stTrustAsked(t);
    }
    wb.ptyWrite(t.id, at === 'no' ? '\x1b[B' : '\x1b[B');
    await new Promise((r) => setTimeout(r, 180));
  }
  return false;
}

// Claude Code is ready for a message once its session has started (Mission Control saw it), or
// when it asks about the folder first.
async function stWhenReady(t) {
  if (!StudioAgents.AGENTS[t.kind]?.hooks) return stWhenScreenReady(t);
  for (let i = 0; i < 100; i++) {
    const m = ST.mission[t.id];
    if (m && m.status && m.status !== 'starting') break;
    if (stTrustAsked(t)) return;
    if (t.exited) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, 350));
}

// Another agent is ready once its screen has drawn and stays still for a moment (it reports nothing
// to Mission Control before its first turn), or asks about the folder; at most ~15 s.
async function stWhenScreenReady(t) {
  let last = '', same = 0;
  for (let i = 0; i < 100 && !t.exited; i++) {
    const screen = stScreen(t, 30);
    if (stTrustAsked(t)) return;
    same = screen.trim() && screen === last ? same + 1 : 0;
    last = screen;
    if (same >= 5) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, 250));
}

// The chat of an agent without a record: the person's messages (as typed, Studio's rules left out)
// and, under the last, what the agent's screen says since.
function stScreenFeed(t, k) {
  const turn = k.model.turns[k.model.turns.length - 1];
  if (!turn) return false;
  const text = StudioAgents.screenAnswer(stScreen(t, 80), turn.prompt);
  if (!text || turn.items[0]?.text === text) return false;
  turn.items = [{ type: 'text', text, at: turn.items[0]?.at || Date.now() }];
  return true;
}

// What the person wrote, into the session as if pasted, then Enter.
// What goes into a chat's terminal goes one thing after another: a message, a switch of the model.
const stTyping = (k, job) => (k.typing = (k.typing || Promise.resolve()).then(job).catch(() => {}));
function stType(t, text) {
  if (StudioAgents.AGENTS[t.kind]?.record === '') {
    const prompt = StudioTranscript.promptText({ content: text });
    if (prompt) stTask(t).model.turns.push({ prompt, at: Date.now(), items: [] });
  }
  const k = stTask(t);
  // (A model picked while Claude worked: before the message, not in one line with it.)
  if (k.llmWant || k.effortWant) stmApply(t);
  stTyping(k, async () => {
    wb.ptyWrite(t.id, `\x1b[200~${text.replace(/[\x1b\x80-\x9f]/g, '')}\x1b[201~`);
    await stSleep(120);
    wb.ptyWrite(t.id, '\r');
    await stSleep(60);
  });
  // A command with a screen of its own in the terminal: shown now, or when its chat is opened.
  if (stIsClaude(t) && stnOpensTerminal(text)) { if (ST.current === t.id) stShow('workbench'); else { k.toTerminal = true; k.marked = true; } }
  k.seen = true;
  k.sentAt = Date.now();
  // A new message: the hooks decide again.
  k.interrupted = null;
}

// The first message of a new task really reaches Claude: a Claude Code still starting (its MCP
// servers, an update) can swallow the paste or the Enter, and the chat would say «Working…» forever.
// Left in the box → Enter again; lost (an empty prompt) → typed once more; still nothing after ~25 s →
// a card that says so, with «Отправить ещё раз» and the terminal.
async function stEnsureDelivered(t, text) {
  const k = stTask(t);
  const got = () => k.model.turns.length > 0 || ['thinking', 'tool', 'waiting'].includes(ST.mission[t.id]?.status) || !!ST.mission[t.id]?.asks?.length
    || (!StudioAgents.AGENTS[t.kind]?.hooks && (stScreenBusy(t) || !!k.wasBusy));
  const probe = String(text).replace(/\s+/g, ' ').trim().slice(0, 20);
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 200));
      // Stopped with ■: nothing to deliver, and no «Claude пока не ответил».
      if (k.interrupted) { if (k.stuck) { k.stuck = false; stRender(); } return false; }
      if (t.exited || got()) { if (k.stuck) { k.stuck = false; stRender(); } return true; }
    }
    const screen = stScreen(t, 16);
    const lines = screen.split('\n');
    if (probe && (screen.replace(/\s+/g, ' ').includes(probe) || /\[Pasted text/.test(screen))) wb.ptyWrite(t.id, '\r');
    else if (round === 0 && lines.some((l) => /^\s*[│|]?\s*[>❯]\s*[│|]?\s*$/.test(l))) stType(t, text);
  }
  if (!got() && !t.exited && !k.interrupted) { k.stuck = true; stRender(); }
  return false;
}

function stFlush(t) {
  const k = stTask(t);
  const q = k.queue.shift();
  if (q && (k.llmWant || k.effortWant)) stmApply(t, true);
  if (q) stType(t, q.text);
}

// ---------------------------------------------------------------- the splitter (chat | result)

// The chat column's width: dragged (8px to grab, a grip on hover), arrows from the keyboard (Shift: by
// 64), double click back to the default; kept for this profile. The result never gets narrower than
// 280, the chat than 320.
const ST_CHAT_MIN = 320, ST_RESULT_MIN = 280, ST_SPLIT_STEP = 16;
function stSplitInit(el) {
  const split = $('#st-split', el);
  const body = $('.st-body', el);
  let saved = 0;
  try { saved = Number(localStorage.getItem('wb.studioChatWidth')) || 0; } catch {}
  if (saved) stSetChatWidth(saved, false);
  const bounds = () => {
    const tasks = $('.st-tasks', el);
    const tw = tasks && getComputedStyle(tasks).display !== 'none' ? tasks.getBoundingClientRect().width : 0;
    const max = body.getBoundingClientRect().width - tw - ST_RESULT_MIN - 8;
    return { tw, max: Math.max(ST_CHAT_MIN, max) };
  };
  split.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    document.body.classList.add('st-resizing');
    const { tw, max } = bounds();
    const left = body.getBoundingClientRect().left + tw;
    const move = (m) => stSetChatWidth(Math.min(max, Math.max(ST_CHAT_MIN, m.clientX - left)), false);
    const up = () => {
      split.removeEventListener('pointermove', move);
      split.removeEventListener('pointerup', up);
      split.removeEventListener('pointercancel', up);
      document.body.classList.remove('st-resizing');
      stSetChatWidth(ST.chatWidth, true);
    };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', up);
    split.addEventListener('pointercancel', up);
  });
  split.addEventListener('dblclick', () => stSetChatWidth(0, true));
  split.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const { max } = bounds();
    const now = ST.chatWidth || $('.st-chat', el).getBoundingClientRect().width;
    const step = e.shiftKey ? 64 : ST_SPLIT_STEP;
    const next = e.key === 'Home' ? ST_CHAT_MIN : e.key === 'End' ? max : now + (e.key === 'ArrowRight' ? step : -step);
    stSetChatWidth(Math.min(max, Math.max(ST_CHAT_MIN, next)), true);
  });
}
// The task list's width: the same gestures as the chat's (drag, keys, double-click back to 210 px),
// kept per profile.
// Narrower than ST_TASKS_RAIL the list is a strip: mini-artboards and dots, names on hover.
const ST_TASKS_DEF = 264, ST_TASKS_MIN = 64, ST_TASKS_MAX = 420, ST_TASKS_RAIL = 120;
function stTasksSplitInit(el) {
  const split = $('#st-tsplit', el);
  if (!split) return;
  let saved = 0;
  try { saved = Number(localStorage.getItem('wb.studioTasksWidth')) || 0; } catch {}
  stSetTasksWidth(Math.min(ST_TASKS_MAX, Math.max(ST_TASKS_MIN, saved || ST_TASKS_DEF)), false);
  // A narrower window (Studio beside a site, another task's site opening) fits the columns again.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => stColumnsFit()).observe(el);
  const clamp = (v) => Math.min(ST_TASKS_MAX, Math.max(ST_TASKS_MIN, Math.round(v)));
  split.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    document.body.classList.add('st-resizing');
    const left = $('.st-body', el).getBoundingClientRect().left;
    const move = (m) => stSetTasksWidth(clamp(m.clientX - left), false);
    const up = () => {
      split.removeEventListener('pointermove', move);
      split.removeEventListener('pointerup', up);
      split.removeEventListener('pointercancel', up);
      document.body.classList.remove('st-resizing');
      stSetTasksWidth(ST.tasksWidth, true);
    };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', up);
    split.addEventListener('pointercancel', up);
  });
  split.addEventListener('dblclick', () => stSetTasksWidth(ST_TASKS_DEF, true));
  split.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 64 : ST_SPLIT_STEP;
    const next = e.key === 'Home' ? ST_TASKS_MIN : e.key === 'End' ? ST_TASKS_MAX : ST.tasksWidth + (e.key === 'ArrowRight' ? step : -step);
    stSetTasksWidth(clamp(next), true);
  });
}
function stSetTasksWidth(px, save) {
  ST.tasksWidth = px;
  const el = ST.el;
  if (!el) return;
  stColumnsFit();
  const split = $('#st-tsplit', el);
  if (split) {
    split.setAttribute('aria-valuenow', String(px));
    split.setAttribute('aria-valuemin', String(ST_TASKS_MIN));
    split.setAttribute('aria-valuemax', String(ST_TASKS_MAX));
  }
  if (save) { try { if (px !== ST_TASKS_DEF) localStorage.setItem('wb.studioTasksWidth', String(px)); else localStorage.removeItem('wb.studioTasksWidth'); } catch {} }
}

// The widths as set, within the room there is: the chat keeps 320 and the result 280 (when it's
// shown), the list never less than its strip. Widths are global, so every task gets the same columns.
function stColumnsFit() {
  const el = ST.el;
  if (!el) return;
  const body = $('.st-body', el);
  const bw = body && !body.hidden ? body.getBoundingClientRect().width : 0;
  const stage = $('.st-stage', el);
  const result = stage && getComputedStyle(stage).display !== 'none' ? ST_RESULT_MIN + 1 : 0;
  const tw = Math.round(bw ? Math.max(ST_TASKS_MIN, Math.min(ST.tasksWidth || ST_TASKS_DEF, bw - ST_CHAT_MIN - result)) : ST.tasksWidth || ST_TASKS_DEF);
  el.style.setProperty('--st-tasks-w', `${tw}px`);
  el.classList.toggle('st-rail', tw < ST_TASKS_RAIL);
  if (ST.chatWidth) el.style.setProperty('--st-chat-w', `${Math.round(bw ? Math.max(ST_CHAT_MIN, Math.min(ST.chatWidth, bw - tw - result)) : ST.chatWidth)}px`);
  else el.style.removeProperty('--st-chat-w');
}

// 0: the default (the columns share the room).
function stSetChatWidth(px, save) {
  ST.chatWidth = Math.round(px) || 0;
  const el = ST.el;
  if (!el) return;
  stColumnsFit();
  el.classList.toggle('st-chat-sized', !!ST.chatWidth);
  const split = $('#st-split', el);
  if (split) {
    split.setAttribute('aria-valuenow', String(ST.chatWidth || Math.round($('.st-chat', el)?.getBoundingClientRect().width || 0)));
    split.setAttribute('aria-valuemin', String(ST_CHAT_MIN));
  }
  if (save) { try { if (ST.chatWidth) localStorage.setItem('wb.studioChatWidth', String(ST.chatWidth)); else localStorage.removeItem('wb.studioChatWidth'); } catch {} }
}

// Nothing in Studio ever sits scrolled sideways (a focus or a find can scroll a box that clips).
function stUnscroll() {
  for (const n of [document.scrollingElement, document.body, ST.el, ST.el && $('.st-body', ST.el), ST.el && $('.st-head', ST.el), ST.el && $('.st-tasks', ST.el)]) {
    if (n && n.scrollLeft) n.scrollLeft = 0;
  }
}

// ---------------------------------------------------------------- point and say (the site next to Studio)

// On: the overlay in the site's tab (studio_point.js): hover, click (Shift: more), say or change by
// hand. Opens the site next to Studio first if it isn't.
async function stPoint(on) {
  const c = stCtx();
  const t = c?.t || null;
  const k = c?.k;
  if (!on) { ST.pointing = false; wb.studioPoint?.('stop').catch(() => {}); stRender(); return; }
  if (!k?.site && !k?.resultOpened) return;
  let site = await wb.studioPoint('site').catch(() => null);
  if (!site?.open && k.site) {
    stOpenSite(k);
    for (let i = 0; i < 40 && !site?.open; i++) { await new Promise((r) => setTimeout(r, 150)); site = await wb.studioPoint('site').catch(() => null); }
  }
  if (!site?.open) { toast(STW().pointNoSite); return; }
  await stBoostSnapshot(k, StudioWords.host(k.site));
  ST.pointing = !!(await wb.studioPoint('start', { lang: ST.lang }).catch(() => false));
  if (t) stSendPins(t, k, true);
  stRender();
}

// What the person did on the page.
async function stOnPoint(msg) {
  if (msg.gone || msg.on === false) ST.pointing = false;
  const t = stCurrent();
  if (!t) return stRender();
  const k = stTask(t);
  for (const ev of Array.isArray(msg.events) ? msg.events : []) {
    const items = (Array.isArray(ev.items) ? ev.items : []).filter((x) => typeof x?.sel === 'string').slice(0, 60);
    if (ev.type === 'select') ST.picked = items;
    if (ev.type === 'edit' && items.length && ev.props && typeof ev.props === 'object') await stHand(t, k, items, ev.props);
    if (ev.type === 'say' && typeof ev.text === 'string' && ev.text.trim()) { stSayAbout(t, k, items, ev.text.trim()); }
    if (ev.type === 'pin' && ev.kind === 'brand') continue;
    if (ev.type === 'pin' && Number.isFinite(+ev.n)) {
      const pin = (k.pins || []).find((p) => p.n === +ev.n);
      if (pin && ev.answer === 'yes') stSend(t, STW().pinYes(pin.n, pin.text));
      if (pin) { k.pinsDone = new Set([...(k.pinsDone || []), pin.n]); stSendPins(t, k, true); }
    }
  }
  stRender();
}

// A change by hand: into the site's Boost, the one Claude's get_boost/set_boost act on, as a marked
// block merged with the hand changes already there (StudioWords.handMerge), so Claude sees them and
// nothing is lost; remembered so Claude hears of it with the next message.
async function stHand(t, k, items, props) {
  const clean = Object.fromEntries(Object.entries(props).filter(([p, v]) => /^[a-z-]{1,40}$/.test(p) && typeof v === 'string' && /^[#\w\s.,()%-]{1,60}$/.test(v)));
  if (!Object.keys(clean).length) return;
  k.hand = k.hand || new Map();
  for (const it of items) k.hand.set(it.sel, { name: it.name, props: { ...(k.hand.get(it.sel)?.props || {}), ...clean } });
  const rules = new Map([...k.hand.entries()].map(([sel, h]) => [sel, h.props]));
  const host = StudioWords.host(k.site);
  await stBoostSnapshot(k, host);
  try {
    await stHandWrite(host, rules);
    await wb.studioPoint('settled');
  } catch (err) { toast(err.message); return; }
  if (k.boost) { k.boost.changed = true; k.boost.undone = false; k.boost.showing = 'after'; }
  stEditMark(k);
  k.handNotes = k.handNotes || [];
  const what = StudioWords.handWords(clean, ST.lang);
  const who = items.length > 1 ? `${items[0].name} ${STW().andMore(items.length - 1)}` : items[0].name;
  const last = k.handNotes[k.handNotes.length - 1];
  if (last && last.who === who) last.what = [...new Set([...last.what, ...what])];
  else k.handNotes.push({ who, what, sels: items.map((x) => x.sel) });
}

async function stHandWrite(host, rules) {
  const list = (await wb.studioBoost('get', host)) || [];
  const next = StudioWords.handMerge(list, host, rules);
  const now = await wb.studioBoost('restore', host, next);
  ST.handBlock = ST.handBlock || {};
  ST.handBlock[host] = StudioWords.handBlock(StudioWords.handRules(StudioWords.handBlockOf((Array.isArray(now) ? now : next)[0]?.css)));
}
// Claude's set_boost went through: if its CSS left the hand block out, the block goes back in.
async function stHandKeep(host) {
  const block = ST.handBlock?.[host];
  if (!host || !block) return;
  try {
    const fixed = StudioWords.handKeep((await wb.studioBoost('get', host)) || [], host, block);
    if (fixed) await wb.studioBoost('restore', host, fixed);
  } catch {}
}

// The hand changes in words, for Claude (sent before the next message) and for the chat.
function stHandPrompt(k) {
  if (!k.handNotes?.length) return '';
  const lines = k.handNotes.map((n) => `- ${n.who} (${n.sels.slice(0, 3).join(', ')}): ${n.what.join(', ')}`);
  return STW().handPrompt(StudioWords.host(k.site), lines.join('\n'));
}

const stKey = (x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 400);
// Claude Code wraps long pastes in its transcript: the person's words without the wrapper.
const stClean = (p) => String(p || '').replace(/<\/?pasted_content[^>]*>/g, '').trim();
function stSaid(k, full, shown, chip = null) {
  k.said = k.said || new Map();
  k.said.set(stKey(stClean(full)), shown);
  if (chip) { k.saidChip = k.saidChip || new Map(); k.saidChip.set(stKey(stClean(full)), chip); }
}
// A message Studio didn't write down (an older session): its hand-change and pointing parts aren't
// the person's words — only what follows them.
function stShownPrompt(p) {
  const hand = STW().handPrompt('§', '§').split('§')[0].slice(0, 24);
  if (hand && p.startsWith(hand)) { const cut = p.split(/\n\n/); return cut.length > 1 ? cut.slice(-1)[0] : p; }
  return p;
}
// The chip under the words: what was changed by hand / pointed at, its details on a click.
function stChipHtml(chip) {
  return `<details class="st-said-chip"><summary>${icon(chip.icon || 'pencil', 11)}${esc(chip.label)}</summary>${chip.lines?.length ? `<ul>${chip.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</details>`;
}
// What the person pointed at and said, as the chat shows it (the next message Studio sends is that).
function stSaidAbout(k, items, text) {
  k.saidNext = text;
  k.saidNextChip = { icon: 'eye', label: STW().aboutChip(items.length, StudioWords.host(k.site)), lines: items.map((x) => stNiceName(x.name)) };
}
// An element's name as people read it (never a CSS selector).
const stNiceName = (n) => { const s = String(n || '').trim(); return !s || /[>#[\]]|:nth|^\.|\s\.\w/.test(s) || s.length > 48 ? STW().anElement : s; };

function stSayAbout(t, k, items, text) {
  stSaidAbout(k, items, text);
  const host = StudioWords.host(k.site);
  const list = items.map((x) => `${x.name} — \`${x.sel}\``).join('\n');
  stSend(t, STW().sayPrompt(host, list, text));
}

// A message from Studio itself (point and say, a pin): with the hand changes first, as typed ones.
function stSend(t, text) {
  const k = stTask(t);
  const full = [stHandPrompt(k), text].filter(Boolean).join('\n\n');
  const handChip = k.handNotes?.length ? { icon: 'pencil', label: STW().handChip(k.handNotes.length, StudioWords.host(k.site)), lines: k.handNotes.map((n) => `${stNiceName(n.who)}: ${n.what.join(', ')}`) } : null;
  if (k.saidNext) { stSaid(k, full, k.saidNext, k.saidNextChip || handChip); k.saidNext = ''; k.saidNextChip = null; }
  else if (handChip) stSaid(k, full, text, handChip);
  k.handNotes = [];
  // (Said something: down to it and to its answer.)
  if (t.id === ST.current) ST.away = false;
  if (stStatus(t) === 'work' || stStatus(t) === 'needs') { k.queue.push({ id: `q${++stQueueSeq}`, text: full }); return; }
  stType(t, full);
}

// Claude's remarks about elements ([[pin: selector | text]] in its answers) as numbered pins.
function stPinsOf(k) {
  const out = [];
  const seen = new Set();
  for (const turn of k.model.turns) for (const it of turn.items) {
    if (it.type !== 'text') continue;
    for (const m of it.text.matchAll(/\[\[pin:\s*([^|\]]{1,300})\|\s*([^\]]{1,400})\]\]/g)) {
      const sel = m[1].trim(), text = m[2].trim();
      if (seen.has(sel + text)) continue;
      seen.add(sel + text);
      out.push({ n: out.length + 1, sel, text });
    }
  }
  return out;
}
function stSendPins(t, k, force = false) {
  const pins = stPinsOf(k);
  k.pins = pins;
  const shown = pins.filter((p) => !k.pinsDone?.has(p.n));
  const key = JSON.stringify(shown);
  if (!force && key === k.pinsKey) return;
  k.pinsKey = key;
  if (typeof wb.studioPoint === 'function') wb.studioPoint('pins', shown).catch(() => {});
}

// The result, known but never opened by itself (owner, 04.12): the page file the task wrote shows in
// Studio's own pane, a link of its last answer and the app it runs (localhost) get their «Показать
// сайт» button. Nothing from the transcript, and nothing on opening a chat, puts a site beside
// Studio: the person does, with that button.
function stAutoResult(t, k) {
  const visible = ST.view === 'studio' && ST.current === t.id && !document.hidden;
  const page = [...k.model.files.values()].filter((f) => f.page).sort((a, b) => b.at - a.at)[0];
  // The links of the last answer are the result's too (one click away when a page file opened first).
  const links = StudioTranscript.linksOf(k.model);
  if (links.length && (!k.result || !links.includes(k.result))) k.result = links[0];
  if (page) {
    const sig = `${page.key}|${page.times}`;
    if (k.pageSig === sig) return;
    const first = (!k.pageSig || !k.pageSig.startsWith(`${page.key}|`));
    k.pageSig = sig;
    if (!visible) return;
    if (first) {
      ST.preview = { kind: 'file', key: page.key };
      stAppFromPage(k, page.abs);
      if (k.app?.file && k.app.view === 'phone') k.site = k.app.url;
      stRender();
    }
    // (Already beside, because the person opened it: it shows the new version.)
    else if (k.resultOpened === page.abs || (k.siteOpened && k.app?.file && k.site === k.app.url)) wb.studioPoint?.('reload').catch(() => {});
    return;
  }
  if (!links.length) return;
  if (k.linksSeen !== links.join(' ')) {
    k.linksSeen = links.join(' ');
    // The app Claude says it runs (http://localhost:5173): the task's app, one click from beside Studio.
    const local = links.find(stIsLocal);
    if (local && (stPlaceKey(local) !== k.placeKey || !k.app)) stFollow(t, k, local);
    else if (visible) stRender();
  }
}

// ---------------------------------------------------------------- the loop: transcripts in

// A session's transcript: its end first (the last 2 MB), then on as it grows; older pages only when
// the person scrolls up to them (stReadOlder). Never the whole file at once.
async function stRead(t, k) {
  if (k.reading) return;
  // An agent with no record here: its screen is the chat.
  if (StudioAgents.AGENTS[t.kind]?.record === '') {
    k.format = '';
    k.loaded = true;
    if (stScreenFeed(t, k)) stOnModel(t, k);
    return;
  }
  k.reading = true;
  try {
    if (!k.loaded) {
      const tail = await wb.studioTranscript(t.id, 0, 'tail');
      if (tail) {
        k.format = tail.format ?? 'claude';
        StudioTranscript.feed(k.model, tail.text, { root: t.root || S.project?.root || '', format: k.format });
        k.start = tail.start || 0;
        k.offset = tail.next;
        k.loaded = true;
        stOnModel(t, k);
      }
    }
    for (let i = 0; i < 4; i++) {
      const chunk = await wb.studioTranscript(t.id, k.offset);
      if (!chunk) break;
      k.format = chunk.format ?? k.format ?? 'claude';
      // (OpenCode's record comes whole each time it changed: read again from the start.)
      if (chunk.reset) { k.model = StudioTranscript.newModel(); k.thumbs.clear(); }
      const changed = StudioTranscript.feed(k.model, chunk.text, { root: t.root || S.project?.root || '', format: k.format });

      k.offset = chunk.next;
      k.loaded = true;
      if (changed) stOnModel(t, k);
      if (chunk.next >= chunk.size || !chunk.text) break;
    }
  } catch {} finally { k.reading = false; }
}

async function stReadOlder(t, k) {
  if (k.reading || !k.start) return false;
  k.reading = true;
  try {
    const page = await wb.studioTranscript(t.id, k.start, 'before');
    if (!page) return false;
    const older = StudioTranscript.newModel();
    StudioTranscript.feed(older, page.text, { root: t.root || S.project?.root || '', format: k.format || 'claude' });
    const were = k.model.turns.length;
    StudioTranscript.prepend(k.model, older);
    // (What is kept by a message's number moves along.)
    const by = k.model.turns.length - were;
    for (const a of k.answered) a.turn += by;
    if (k.llmPickAt !== undefined) k.llmPickAt += by;
    k.start = page.start || 0;
    return true;
  } catch { return false; } finally { k.reading = false; }
}

function stOnModel(t, k) {
  // The chat's own copy isn't watched: its files are read again as the agent takes its steps.
  if (copyOf(t)) {
    const steps = k.model.turns.reduce((n, x) => n + x.items.reduce((m, it) => m + (it.type === 'steps' ? it.steps.filter((q) => q.state === 'ok').length : 0), 0), 0);
    if (steps !== k.stepsSeen) { k.stepsSeen = steps; STF.changed?.(); }
  }
  // The site this task works on: the last one it opened.
  const sites = StudioTranscript.sitesOf(k.model);
  const site = sites[sites.length - 1] || '';
  if (site && site !== k.site && site !== k.placeUrl) stFollow(t, k, site);
  stSendPins(t, k);
  stAutoResult(t, k);
  // A restyle that went through: Before/After and Undo for it.
  for (const turn of k.model.turns) for (const it of turn.items) {
    const boosted = it.type === 'steps' && it.steps.find((s) => s.tool === 'mcp__meridian__set_boost' && s.state === 'ok');
    if (boosted) stEditMark(k, boosted.at || boosted.endedAt || Date.now());
    if (boosted && k.boost) {
      if (!k.boost.changed) { k.boost.changed = true; k.boost.undone = false; k.boost.showing = 'after'; }
    }
    if (it.type === 'steps') {
      for (const st of it.steps) {
        if (st.tool !== 'mcp__meridian__set_boost' || st.state !== 'ok' || (k.boostKept ||= new Set()).has(st.id)) continue;
        k.boostKept.add(st.id);
        stHandKeep(k.boost?.host || (k.site && StudioWords.host(k.site)));
      }
    }
  }
  stRender();
}

let stTickN = 0;
function stTick() {
  if (!ST.on || !S.project) return;
  stTickN++;
  // The seconds next to what Claude is doing, without a whole render.
  for (const el of document.querySelectorAll('.st-since[data-since]')) {
    const txt = STW().live.secs(Math.max(0, Math.round((Date.now() - Number(el.dataset.since)) / 1000)));
    if (el.textContent !== txt) el.textContent = txt;
  }
  // A task whose Claude Code ended before anything happened is no task: gone from the list
  // (the one on screen stays, with its message back in the box, until another is picked).
  for (const t of stTerms()) {
    const k = ST.tasks.get(t.id);
    if (t.studio && t.exited && t.id !== ST.current && k?.loaded && !k.model.turns.length && typeof killTerm === 'function') killTerm(t, { quiet: true });
  }
  stWorkTick();
  stPastNote();
  if (ST.view === 'studio' && !document.hidden) stAppCheck(stCtx()?.k);
  for (const t of stTerms()) {
    const k = stTask(t);
    // A restyle is about to happen: what the site looked like before it (for Undo).
    const asks = ST.mission[t.id]?.asks || [];
    for (const a of asks) {
      if (a.tool === 'mcp__meridian__set_boost' && k.site && !k.boost) stBoostSnapshot(k, StudioWords.host(k.site));
    }
    // The task in sight often; the others now and then (titles, dots).
    if (t.id === ST.current && ST.view === 'studio' ? true : stTickN % 6 === 0 || !k.loaded) stRead(t, k);
  }
  if (ST.view === 'studio') {
    // On opening only: the latest task. Once the person picked (a task, or «New task»), never again.
    if (!ST.current && stTerms().length && !ST.chosen) { ST.current = stTerms()[stTerms().length - 1].id; ST.chosen = true; }
    stRender();
  }
}

// For tests (node): nothing to export here; the parts are in studio-words.js and studio-transcript.js.

// (The tour «Проведите меня по Студии» and the dock: studio-site.js.)

const stSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Claude Code's own controls
// Studio drives the person's own Claude Code in its terminal, as they would: its keys and its menus
// (2.1.332: Esc Esc opens «Rewind» — the person's messages, ↑/↓, Enter; then «Restore code and
// conversation» / «Restore conversation» first, Enter; Ctrl+L clears its input; ⇧Tab cycles
// «accept edits on» → «plan mode on» → back). What it did is read back from its screen and transcript.

const stPointer = (screen) => (screen.split('\n').filter((l) => /^\s*[❯›>▶]\s*\S/.test(l)).pop() || '');
const stFlat = (x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
async function stScreenWait(t, re, ms = 3000) {
  for (let i = 0; i < ms / 100; i++) { if (re.test(stScreen(t, 40))) return true; await stSleep(100); }
  return false;
}

// «Изменить»: back to the person's message `ti` — the conversation and the code as they were before it —
// and its text back in Studio's box. The turns after it leave the chat (one line says what was undone).
async function stRewind(t, k, ti) {
  const w = STW();
  const m = k.model;
  const text = m.turns[ti]?.prompt || '';
  if (!text || k.rewinding) return;
  k.rewinding = true;
  stRender();
  const key = (s) => wb.ptyWrite(t.id, s);
  const leave = async () => { key('\x1b'); await stSleep(150); key('\x1b'); };
  let ok = false;
  try {
    key('\x1b');
    await stSleep(160);
    key('\x1b');
    if (!(await stScreenWait(t, /Rewind/))) throw new Error('no rewind list');
    // The list shows each message by its first line: up until the pointer is on this one.
    const want = stFlat(text.split('\n')[0]).slice(0, 24);
    let found = false;
    for (let i = 0; i < 80 && !found; i++) {
      found = stFlat(stPointer(stScreen(t, 40))).includes(want);
      if (!found) { key('\x1b[A'); await stSleep(110); }
    }
    if (!found) { await leave(); throw new Error('message not in the list'); }
    key('\r');
    if (!(await stScreenWait(t, /Restore (code and )?conversation/))) { await leave(); throw new Error('no restore menu'); }
    // Conversation and code (when Claude Code offers code, it is first); else the conversation alone.
    for (let i = 0; i < 4 && !/Restore (code and conversation|conversation)/.test(stPointer(stScreen(t, 40))); i++) { key('\x1b[A'); await stSleep(110); }
    key('\r');
    await stSleep(900);
    // Claude Code puts the message back into its own box: Studio's box has it instead.
    key('\x0c');
    ok = true;
  } catch (err) {
    console.warn('Studio rewind:', err);
  } finally {
    k.rewinding = false;
    k.editing = null;
  }
  // (Said where it happened, not only in a toast that goes away.)
  if (!ok) { k.rewindError = { at: ti, text: w.cc.editFailed }; stRender(); return; }
  k.rewindError = null;
  const steps = m.turns.slice(ti).reduce((n, turn) => n + turn.items.filter((it) => it.type === 'steps').reduce((a, it) => a + it.steps.filter((x) => x.tool !== 'TodoWrite').length, 0), 0);
  k.cuts = [...(k.cuts || []), { from: ti, until: m.turns.length, steps }];
  const input = $('#st-input');
  input.value = text;
  stGrow();
  stRender();
  input.focus({ preventScroll: true });
}

// How Claude works in the task: asks first (Claude Code's default), edits on its own (accept edits),
// a plan first (plan mode) or auto. Read from its footer; set with ⇧Tab until the footer says so.
// The footer as Claude Code draws it: a mode line («⏵⏵ accept edits on», «⏸ plan mode on», «auto
// mode on»), or «? for shortcuts» in the default mode; '' when neither is on screen (a turn runs, a
// notice stands in its place): then the mode is what it last was, never a guessed «asks first».
function stFootMode(screen) {
  const foot = String(screen).split('\n').filter((l) => /plan mode on|accept edits on|auto mode on|\? for shortcuts|bypass permissions on/i.test(l)).pop() || '';
  return /plan mode on/i.test(foot) ? 'plan' : /accept edits on/i.test(foot) ? 'edits' : /auto mode on/i.test(foot) ? 'auto' : /bypass permissions on/i.test(foot) ? 'bypass' : foot ? 'ask' : '';
}
function stModeOf(t) {
  const k = stTask(t);
  const now = stFootMode(stScreen(t, 40));
  if (now) k.mode = now;
  return k.mode || 'ask';
}
// One ⇧Tab at a time, each waiting for its footer to change (never a blind burst that overshoots);
// a mode line gone after a press is the default mode.
async function stSetMode(t, want) {
  ST.modeMenu = false;
  stRender();
  const k = stTask(t);
  for (let i = 0; i < 6 && stModeOf(t) !== want && !t.exited; i++) {
    const before = stFootMode(stScreen(t, 40));
    wb.ptyWrite(t.id, '\x1b[Z');
    let now = before;
    for (let j = 0; j < 15 && now === before; j++) { await stSleep(100); now = stFootMode(stScreen(t, 40)); }
    if (now === before) break; // nothing moved on its screen: no blind presses
    if (!now) k.mode = 'ask';
    stRender();
  }
  stRender();
}
function stRenderMode(t) {
  const w = STW();
  const box = $('#st-mode');
  if (!box) return;
  const on = stIsClaude(t) && !t.exited && !!stTask(t).model.turns.length;
  box.hidden = !on;
  if (!on) { box.innerHTML = ''; box.dataset.html = ''; return; }
  const mode = stModeOf(t);
  // (Auto is in the list only when Claude Code is in it: the button never names what isn't there.)
  if (mode === 'auto') ST.autoSeen = true;
  const menu = ST.modeMenu ? `<div class="st-tmenu st-mode-menu" role="menu">${['ask', 'edits', 'plan', ...(ST.autoSeen ? ['auto'] : [])].map((x) => `<button role="menuitemradio" aria-checked="${x === mode}" data-mode="${x}">${x === mode ? icon('check', 13) : '<i class="st-mode-sp"></i>'}<span><b>${esc(w.cc.modes[x])}</b><small>${esc(w.cc.modeHints[x])}</small></span></button>`).join('')}</div>` : '';
  const html = `<button type="button" class="st-mode-btn${mode !== 'ask' ? ' on' : ''}" data-mode-open title="${esc(w.cc.modeTitle)}" aria-haspopup="menu" aria-expanded="${!!ST.modeMenu}"><span class="st-mode-n">${esc(w.cc.modes[mode] || w.cc.modes.ask)}</span>${icon('chevronDown', 11)}</button>${menu}`;
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

// Who works: the agent, one button under the box (its model is the button beside it, studio-model.js).
// Another agent in a running task starts a new task with it (a conversation doesn't move between
// agents). The agents to install are under «Ещё…».
function stSetAgent(kind) {
  ST.whoMenu = false;
  ST.whoMore = false;
  if (!StudioAgents.isAgent(kind)) return stRender();
  if (kind !== stmKind(stCurrent())) ST.nextLlm = '';  // (Another agent's model.)
  ST.agent = kind;
  try { localStorage.setItem(ST_AGENT_KEY, kind); } catch {}
  const t = stCurrent();
  if (t && !t.exited && t.kind !== kind) {
    // A new task with it; the message in the box stays.
    ST.current = '';
    ST.chosen = true;
    toast(STW().who.newTask(StudioAgents.label(kind)));
  }
  stRender();
}
const stMarkHtml = (kind) => `<span class="st-who-mark">${typeof agentLogoSvg === 'function' ? agentLogoSvg(kind, 14) : ''}</span>`;
function stRenderWho(t) {
  const w = STW();
  const box = $('#st-model');
  if (!box) return;
  const kind = t && !t.exited ? t.kind : stAgentForNew();
  const name = kind === 'claude' ? StudioAgents.shortName(kind) : StudioAgents.label(kind);
  // (The task's own agent is always in it, also before the Workbench said what is installed.)
  const found = stAgents();
  const list = found.some((a) => a.id === kind) ? found : [{ id: kind, label: StudioAgents.label(kind), signedIn: null }, ...found];
  let menu = '';
  if (ST.whoMenu) {
    const rows = [];
    for (const a of list) {
      const on = a.id === kind;
      const hint = t && !t.exited && a.id !== t.kind ? w.who.newTaskHint : a.signedIn === false ? w.who.signIn : a.id !== 'claude' ? w.who.own : '';
      rows.push(`<button role="menuitemradio" aria-checked="${on}" data-agent="${esc(a.id)}">${on ? icon('check', 13) : '<i class="st-mode-sp"></i>'}${stMarkHtml(a.id)}<span><b>${esc(a.label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span></button>`);
    }
    rows.push(`<button data-who-more aria-expanded="${!!ST.whoMore}"><i class="st-mode-sp"></i><span><b>${esc(w.who.more)}</b></span></button>`);
    if (ST.whoMore) {
      const have = new Set(list.map((a) => a.id));
      for (const id of StudioAgents.ORDER.filter((x) => !have.has(x))) rows.push(`<button data-who-install="${esc(id)}"><i class="st-mode-sp"></i>${stMarkHtml(id)}<span><b>${esc(StudioAgents.label(id))}</b><small>${esc(w.who.install)}</small></span></button>`);
      rows.push(`<div class="st-who-note">${esc(w.who.note)}</div>`);
    }
    menu = `<div class="st-tmenu st-mode-menu st-who-menu" role="menu" aria-label="${esc(w.who.title)}">${rows.join('')}</div>`;
  }
  const html = `<button type="button" class="st-mode-btn st-who-btn" data-who-open title="${esc(w.who.title)}" aria-label="${esc(`${w.who.title}: ${name}`)}" aria-haspopup="menu" aria-expanded="${!!ST.whoMenu}">${stMarkHtml(kind)}<span class="st-mode-n">${esc(name)}</span>${icon('chevronDown', 11)}</button>${menu}`;
  // (A logo names its gradients anew each time it is made: that alone isn't a new menu. Drawn again,
  // an open menu would jump back to its top every tick.)
  const same = html.replace(/\bal\d+\b/g, 'al');
  if (box.dataset.html !== same) { box.innerHTML = html; box.dataset.html = same; }
}

// Files into the box: dropped ones by their path on disk, pasted or picked ones saved first (as the
// terminal does). One the agent couldn't open where it is goes as a copy, with where it came from.
async function stAttach(list, dropped) {
  const at = dropped ? await wb.droppedPaths(list.map((f) => ({ name: f.name, size: f.size }))).catch(() => []) : [];
  const got = await Promise.all(list.map(async (f, i) => {
    const own = at.length === list.length ? at[i] : '';
    if (own && !guardedPath(own)) return { path: own };
    const copy = await savedCopy(f);
    return copy ? { path: copy, from: own } : own ? { path: own } : null;
  }));
  const files = got.map((g, i) => g && { ...g, name: basename(g.from || g.path), image: /^image\//.test(list[i].type) }).filter(Boolean);
  if (files.length < list.length) toast(STW().cc.attachNo);
  ST.attach = [...(ST.attach || []), ...files].slice(0, 12);
  stRender();
  $('#st-input')?.focus({ preventScroll: true });
}


// ---------------------------------------------------------------- beside Studio: what the task works on

// A place's identity: one Figma file, one local server, one site. A new path on the same site is the
// same place (Claude's own tab shows it; Studio doesn't open a copy for every page).
function stPlaceKey(url) {
  try {
    const u = new URL(url);
    const fig = u.hostname.replace(/^www\./, '') === 'figma.com' && u.pathname.match(/^\/(?:design|file|board|proto|slides)\/([A-Za-z0-9]+)/);
    if (fig) return `figma:${fig[1]}`;
    if (stIsLocal(url)) return `local:${u.port || '80'}`;
    return u.hostname.replace(/^www\./, '');
  } catch { return url; }
}
const stIsLocal = (url) => { try { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname); } catch { return false; } };
const stIsFigma = (url) => /^https:\/\/(www\.)?figma\.com\//.test(url || '');
const stFigmaName = (url) => { try { const seg = new URL(url).pathname.split('/')[3] || ''; return decodeURIComponent(seg).replace(/-/g, ' ').trim(); } catch { return ''; } };
// A phone app? What the person asked for says so.
// (An app is a phone app unless the person asked for a site, a landing page or a desktop screen.)
const stWantsPhone = (k) => !/сайт|лендинг|десктоп|дашборд|website|landing|desktop|dashboard|web ?page/i.test(k.model.turns.map((x) => x.prompt).join(' '));

// The task moved to another place (Claude opened Figma, a site, started its app): the task's site is
// that place now, so «Показать сайт» opens it. Nothing opens by itself (owner, 04.12: a site from
// the history popping up beside Studio on opening a chat was the bug); the person clicks.
function stFollow(t, k, url) {
  const key = stPlaceKey(url);
  const moved = key !== k.placeKey;
  k.placeUrl = url;
  if (!moved && k.siteOpened) return;
  k.placeKey = key;
  // (An app on this computer is a site once something answers there: stAppCheck.)
  k.site = stIsLocal(url) ? '' : url;
  // (What is beside Studio, if anything, is the last place: the button offers the new one.)
  if (moved) k.siteOpened = false;
  if (stIsFigma(url)) k.figma = url;
  if (stIsLocal(url)) { k.app = { url, view: k.app?.view || (stWantsPhone(k) ? 'phone' : 'full'), runs: false }; stAppCheck(k, true); }
  else if (!stIsFigma(url)) stBoostSnapshot(k, StudioWords.host(url));
  if (ST.view === 'studio' && ST.current === t.id && !document.hidden) stRender();
}

// Whether the app still runs. An address in the record only says that it once did: its card and its
// buttons are there while something answers at it, and go when the server is stopped. Asked for the
// chat in sight, every 4 s.
async function stAppCheck(k, now = false) {
  const a = k?.app;
  if (!a || a.file || a.asking || (!now && Date.now() - (a.asked || 0) < 4000)) return;
  a.asking = true;
  let runs = a.runs;
  try { runs = await wb.studioAppRuns(a.url); } catch { /* as it was */ }
  a.asking = false;
  a.asked = Date.now();
  if (k.app !== a || runs === a.runs) return;
  a.runs = runs;
  // (What the person has open beside stays, whatever the server does.)
  if (runs && !k.site && k.placeUrl === a.url && k.lastSite !== a.url) k.site = a.url;
  else if (!runs && k.site === a.url && !k.siteOpened) k.site = '';
  if (stCtx()?.k === k) stRender();
}

// The app in a phone frame once its page has loaded (the phone is a toggle on the page's toolkit).
async function stAppPhoneSoon(c) {
  const url = c.k.app?.url;
  await stSleep(1500);
  if (c.k.app?.url !== url || c.k.site !== url) return;
  c.k.app.phoneOn = await stToolRun(c, 'phone');
  stRender();
}

// The app the task made: a local server Claude started, or a page file it wrote (index.html).
function stAppFromPage(k, abs) {
  if (!/(^|\/)index\.html?$/i.test(abs) || k.app?.file || k.app?.runs) return;
  k.app = { url: `file://${encodeURI(abs.replace(/\\/g, '/')).replace(/^\/*/, '/')}`, view: stWantsPhone(k) ? 'phone' : 'full', file: true };
}

// Result cards in the chat: the app (open, phone frame or full width) and Claude's Figma file.
function stPlaceCards(k) {
  const w = STW().place;
  let html = '';
  if (k.app?.file || k.app?.runs) {
    const a = k.app;
    const addr = a.file ? basename(decodeURI(a.url)) : stShortUrl(a.url);
    html += `<div class="st-place" data-key="place-app"><span class="st-place-ic">${icon('layers', 16)}</span><span class="st-place-t"><b>${esc(a.file ? w.appFile : w.app)}</b><span>${esc(addr)}</span></span>
      <span class="st-seg" role="group"><button type="button" data-place="phone" aria-pressed="${a.view === 'phone'}">${esc(w.phone)}</button><button type="button" data-place="full" aria-pressed="${a.view !== 'phone'}">${esc(w.full)}</button></span>
      <button type="button" class="st-btn pri" data-place="app">${esc(w.open)}</button></div>`;
  }
  if (k.figma) {
    const name = stFigmaName(k.figma);
    html += `<div class="st-place" data-key="place-figma"><span class="st-place-ic">${icon('layers', 16)}</span><span class="st-place-t"><b>${esc(w.figma)}</b><span>${esc(name || stShortUrl(k.figma))}</span></span>
      <button type="button" class="st-btn pri" data-place="figma">${esc(w.figmaOpen)}</button></div>`;
  }
  return html;
}

async function stOnPlaceClick(el) {
  const c = stCtx();
  if (!c) return;
  const k = c.k;
  const a = el.dataset.place;
  if (a === 'figma' && k.figma) { k.site = k.figma; k.placeKey = stPlaceKey(k.figma); stOpenSite(k); return; }
  if (!k.app?.url) return;
  const beside = k.site === k.app.url && k.siteOpened;
  if (a === 'app') {
    k.site = k.app.url; k.placeKey = stPlaceKey(k.app.url); k.placeUrl = k.app.url;
    if (k.app.file) stOpenResult(k, decodeURI(k.app.url.replace(/^file:\/\//, '')), true); else stOpenSite(k);
    k.siteOpened = true;
    k.app.phoneOn = false;
    if (k.app.view === 'phone') stAppPhoneSoon(c);
    return;
  }
  if (a !== 'phone' && a !== 'full') return;
  const want = a;
  k.app.view = want;
  stRender();
  if (!beside) return stOnPlaceClick({ dataset: { place: 'app' } });
  // (The phone is one toggle: only when it isn't already as asked.)
  if ((want === 'phone') !== !!k.app.phoneOn) { const ok = await stToolRun(c, 'phone'); if (ok) k.app.phoneOn = want === 'phone'; }
  stRender();
}

// ---------------------------------------------------------------- the file viewer (over the chat)

// What a file is, in words: a screenshot, Claude's notes, a picture, a page.
function stFileWhat(f) {
  const w = STW().viewer;
  if (f.image) return /screenshot|snapshot|снимок|shot/i.test(basename(f.abs)) ? w.shot : w.picture;
  if (/\.(md|txt)$/i.test(f.abs)) return w.notes;
  return w.file;
}

function stViewerOpen(sel) {
  const t = stCurrent();
  const k = t && stTask(t);
  if (!k || !sel) return;
  const w = STW().viewer;
  let title = '', what = '', body = '', acts = '';
  if (sel.kind === 'shot') {
    const sh = k.model.shots[sel.key];
    if (!sh) return;
    title = `${STW().shot} ${sel.key + 1}`;
    what = w.shot;
    body = `<div class="st-vw-img">${stImg(stShotKey(sh))}</div>`;
  } else if (sel.kind === 'pic') {
    title = basename(sel.key);
    what = STI_VIDEO.test(sel.key) ? stpicw().video : STW().viewer.picture;
    body = '<div class="st-vw-img"><img alt=""></div>';
  } else {
    const f = k.model.files.get(sel.key);
    if (!f) return;
    if (f.page) { stOpenResult(k, f.abs, true); return; }
    const th = k.thumbs.get(f.key);
    title = basename(f.abs);
    what = stFileWhat(f);
    body = f.image ? `<div class="st-vw-img">${th?.src ? stImg(th.src) : ''}</div>` : f.outside ? `<p>${esc(STW().outsideFolder)}</p>` : `<div class="st-vw-doc">${stText(th?.text || '')}</div>`;
    if (!f.outside) acts += `<button type="button" class="st-btn ghost" data-vw="reveal" data-rel="${esc(f.rel)}">${esc(w.reveal)}</button>`;
    if (!f.image && th?.text) acts += `<button type="button" class="st-btn ghost" data-vw="copy" data-key="${esc(f.key)}">${esc(w.copy)}</button>`;
  }
  stViewerClose();
  const el = document.createElement('div');
  el.className = 'st-viewer';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', title);
  el.innerHTML = `<div class="st-vw-card"><div class="st-vw-h"><span class="st-vw-t"><b>${esc(title)}</b><span>${esc(what)}</span></span><div class="grow"></div>${acts}<button type="button" class="st-btn ghost" data-vw="close" aria-label="${esc(w.close)}">✕</button></div><div class="st-vw-b">${body}</div></div>`;
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-vw]');
    if (!b) { if (e.target === el) stViewerClose(); return; }
    if (b.dataset.vw === 'close') return stViewerClose();
    if (b.dataset.vw === 'reveal') return wb.reveal(b.dataset.rel).catch(() => {});
    if (b.dataset.vw === 'copy') {
      const text = k.thumbs.get(b.dataset.key)?.text || '';
      try { await navigator.clipboard.writeText(text); toast(w.copied); } catch {}
    }
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); stViewerClose(); } });
  (ST.el || document.body).appendChild(el);
  stFillImages(el);
  // (As it is on disk now, in full size.)
  if (sel.kind === 'pic' && STI_VIDEO.test(sel.key)) stVideoShow(el.querySelector('.st-vw-img'), sel.key).catch(() => { el.querySelector('.st-vw-img').textContent = stpicw().gone(title); });
  else if (sel.kind === 'pic') stPicData(sel.key).then((src) => { el.querySelector('.st-vw-img img').src = src; }, () => { el.querySelector('.st-vw-img').textContent = stpicw().gone(title); });
  el.querySelector('[data-vw="close"]')?.focus({ preventScroll: true });
}
function stViewerClose() { for (const x of document.querySelectorAll('.st-viewer')) x.remove(); }
