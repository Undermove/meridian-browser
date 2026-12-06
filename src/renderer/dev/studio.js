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
  lang: /^ru\b/i.test(document.documentElement.lang || navigator.language || '') ? 'ru' : 'en',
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
// Remix in Studio (the dock's Remix and App, its examples, the tour's part, words that start it):
// off in 1.5.3 — Studio is a chat with Claude. The code stays; true brings it back.
let ST_REMIX = false;
const stDemoList = () => STW().demos.list.filter((x) => ST_REMIX || !['remix', 'app'].includes(x.id));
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
function stStatus(t) {
  // A question on screen is the task waiting for the person, whatever else says otherwise: the row's
  // dot and the card always agree.
  if (!t.exited && ST.mission[t.id]?.asks?.length) return 'needs';
  // An agent without Claude Code's hooks: what its screen shows (a turn running, a question).
  if (!StudioAgents.AGENTS[t.kind]?.hooks) return stScreenStatus(t);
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
  if (info.lang === 'ru' || info.lang === 'en') ST.lang = info.lang;
  document.documentElement.lang = ST.lang;
  if (['designer', 'manager', 'developer', 'everyday'].includes(info.persona)) ST.persona = info.persona;
  // One view (the separate «Cards» board is gone).
  ST.board = false;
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
}

function studioHostCommand(msg) {
  if (!ST.on || !msg) return;
  if (msg.type === 'studio-point') { stOnPoint(msg); return; }
  if (msg.type === 'studio-remix') { stOnRemixState(msg); return; }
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
    if (t && typeof activateTerm === 'function') { $('#term-area')?.classList.remove('collapsed'); activateTerm(t); }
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
    </header>
    <div class="st-board" id="st-board" hidden></div>
    <div class="st-body">
      <aside class="st-tasks" aria-label="${esc(w.tasks)}">
        <button class="st-new" id="st-new">${icon('plus', 14)}<span>${esc(w.newTask)}</span></button>
        <button class="st-past" id="st-past" title="${esc(w.pastTasks)}" aria-haspopup="menu" aria-expanded="false">${icon('history', 14)}<span>${esc(w.pastTasks)}</span></button>
        <div class="st-task-list" id="st-task-list" role="list"></div>
      </aside>
      <div class="st-chat">
        <div class="st-ctabs" role="tablist"><div class="st-seg">
          <button role="tab" data-pane="chat" class="on">${icon('chat', 14)}<span>${esc(w.chat)}</span></button>
          <button role="tab" data-pane="brand">${icon('palette', 14)}<span>${esc(w.brand)}</span></button>
        </div></div>
        <div class="st-brand" id="st-brand" hidden></div>
        <div class="st-feed" id="st-feed" aria-live="polite"></div>
        <div class="st-rxp" id="st-rxp" hidden></div>
        <div class="st-resultbar st-dock" id="st-resultbar" hidden></div>
        <div class="st-composer">
          <div class="st-chips" id="st-chips"></div>
          <form class="st-input" id="st-form">
            <textarea id="st-input" rows="1" placeholder="${esc(w.placeholder)}" aria-label="${esc(w.placeholder)}"></textarea>
            <div class="st-input-row"><button type="button" class="st-pick-btn" id="st-pick-btn" hidden title="${esc(w.pickTitle)}" aria-label="${esc(w.pickTitle)}" aria-pressed="false">${stCursorIcon()}</button><div class="st-mode" id="st-model"></div><div class="st-mode" id="st-mode" hidden></div><div class="grow"></div>
              <button type="submit" class="st-send" id="st-send" title="${esc(w.send)}" aria-label="${esc(w.send)}">${icon('arrowUp', 16)}</button></div>
          </form>
          <div class="st-own" id="st-own" hidden></div>
        </div>
      </div>
      <div class="st-split" id="st-split" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(w.splitter)}" title="${esc(w.splitterHint)}"><i></i></div>
      <div class="st-stage"><div class="st-result" id="st-result"></div></div>
      <div class="st-tsplit" id="st-tsplit" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(w.tasksSplitter)}" title="${esc(w.splitterHint)}"><i></i></div>
    </div>
    <div class="st-pick" id="st-pick" hidden></div>`;
  document.body.appendChild(el);
  ST.el = el;
  $('#st-board', el).addEventListener('click', stOnBoardClick);
  stSplitInit(el);
  stTasksSplitInit(el);
  stPills(el);
  $('.st-ctabs', el).addEventListener('click', (e) => {
    const p = e.target.closest('[data-pane]')?.dataset.pane;
    if (!p) return;
    ST.pane = p;
    if (p === 'brand') { stLoadBrand(); stCheckFigma(); }
    stRender();
  });
  $('#st-brand', el).addEventListener('click', stOnBrandClick);
  $('#st-new', el).addEventListener('click', () => { stSideDrop(); ST.current = ''; ST.chosen = true; ST.preview = null; stDemoStop(); stTasksOverlay(false); stTaskSwitched(); stRender(); $('#st-input').focus({ preventScroll: true }); });
  // (The same, from the header, when the window is too narrow for the task list: Studio beside a site.)
  $('#st-list-h', el).addEventListener('click', () => stTasksOverlay());
  $('#st-past', el).addEventListener('click', (e) => { e.stopPropagation(); stPastMenu(); });
  // The task's name at the top renames it in place (a click; the list's «Rename» opens the same).
  $('#st-title', el).addEventListener('click', () => { if (stCurrent() && !ST.board) stTitleEdit(); });
  $('#st-new-h', el).addEventListener('click', () => { stSideDrop(); ST.current = ''; ST.chosen = true; ST.preview = null; stDemoStop(); stTasksOverlay(false); stTaskSwitched(); stRender(); $('#st-input').focus({ preventScroll: true }); });
  // The task menu acts on pointer-up (and on a key's click): the list redraws while a task works, and
  // a click whose button was redrawn between press and release never arrives.
  const stTaskMenu = (e) => {
    const more = e.target.closest('[data-tmenu]');
    if (more) { ST.menuFor = ST.menuFor === more.dataset.tmenu ? '' : more.dataset.tmenu; stRender(); return true; }
    const rn = e.target.closest('[data-rename]');
    if (rn) { ST.menuFor = ''; stTitleEdit(rn.dataset.rename); return true; }
    const del = e.target.closest('[data-delete]');
    if (del) { ST.menuFor = ''; stTaskDelete(del.dataset.delete); return true; }
    const rv = e.target.closest('[data-reveal]');
    if (rv) { ST.menuFor = ''; stReveal(stTerms().find((x) => x.id === rv.dataset.reveal)); stRender(); return true; }
    const ho = e.target.closest('[data-handoff-task]');
    if (ho) {
      ST.menuFor = '';
      const t = stTerms().find((x) => x.id === ho.dataset.handoffTask);
      if (t) { ST.current = t.id; stSend(t, STW().handoffPrompt); }
      stRender();
      return true;
    }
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
  // ⌘[ / Ctrl+[ shows the task list when it's folded away (a narrow Studio beside a site).
  document.addEventListener('keydown', (e) => {
    if (!ST.on || ST.view !== 'studio' || e.key !== '[' || !(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    stTasksOverlay();
  });
  $('#st-task-list', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-tmenu], [data-reveal], [data-handoff-task], [data-rename], [data-delete]')) { if (e.detail === 0) stTaskMenu(e); return; }
    if (e.target.closest('.st-rename')) return;
    if (ST.menuFor) { ST.menuFor = ''; }
    // The work on a site before any task (a remix, the tour): a row of its own.
    if (e.target.closest('[data-side]')) { const was = ST.current; ST.current = ''; ST.chosen = true; stDemoStop(); stTasksOverlay(false); if (was && ST.side?.site) { if (ST.pointing) stPoint(false); stOpenSite(ST.side); } stRender(); return; }
    const row = e.target.closest('[data-term]');
    if (!row) return;
    if (ST.renaming) return;
    const was = ST.current;
    ST.current = row.dataset.term;
    stDemoStop();
    stTasksOverlay(false);
    if (was !== ST.current) stTaskSwitched();
    ST.chosen = true;
    ST.preview = null;
    const k = ST.tasks.get(ST.current);
    if (k) k.seen = true;
    stRender();
  });
  // The waiting card answers keys (not while typing): ↵ allows, Esc says no; a question's options are
  // 1, 2, 3…, ↵ sends what's picked.
  document.addEventListener('keydown', (e) => {
    if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    // The tour ends on Esc wherever the focus is.
    if (ST.tour && e.key === 'Escape') { e.preventDefault(); stTourEnd(); return; }
    if (ST.menuFor || ST.starter) return;  // (Esc closes those first.)
    if (e.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
    const card = [...document.querySelectorAll('#st-feed .st-ask')].find((c) => !c.classList.contains('answering') && !c.classList.contains('st-allowed') && !c.classList.contains('st-denied'));
    if (!card) return;
    let btn = null;
    if (card.classList.contains('st-question')) {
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
  $('#st-own', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-own]')) stOwnFolder();
    if (e.target.closest('[data-home]')) stBackHome();
  });
  $('#st-form', el).addEventListener('submit', (e) => { e.preventDefault(); stSubmit(); });
  const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  $('#st-form', el).addEventListener('dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; $('#st-form').classList.add('drop'); });
  $('#st-form', el).addEventListener('dragleave', () => $('#st-form').classList.remove('drop'));
  $('#st-form', el).addEventListener('drop', (e) => { if (!files(e)) return; e.preventDefault(); $('#st-form').classList.remove('drop'); stAttach([...e.dataTransfer.files], true); });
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
    if (e.target.closest('[data-llm-open]')) { ST.llmMenu = !ST.llmMenu; ST.whoMore = false; stRender(); return; }
    if (e.target.closest('[data-who-more]')) { ST.whoMore = !ST.whoMore; stRender(); return; }
    const install = e.target.closest('[data-who-install]');
    if (install) { ST.llmMenu = false; stShow('workbench'); if (typeof installAgent === 'function') installAgent(install.dataset.whoInstall); return; }
    const agent = e.target.closest('[data-agent]');
    if (agent) { stSetAgent(agent.dataset.agent); return; }
    const pick = e.target.closest('[data-llm]');
    if (pick) stSetLlm(stCurrent(), pick.dataset.llm);
  });
  document.addEventListener('pointerdown', (e) => { if (ST.llmMenu && !e.target.closest('#st-model')) { ST.llmMenu = false; stRender(); } });
  $('#st-input', el).addEventListener('input', () => { stGrow(); stRenderSend(stCurrent()); });
  $('#st-input', el).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); stSubmit(); }
  });
  $('#st-chips', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-unpick]')) { ST.picked = []; stRender(); return; }
    if (e.target.closest('[data-tour-start]')) { stTourStart(); return; }
    const un = e.target.closest('[data-unattach]');
    if (un) { ST.attach.splice(Number(un.dataset.unattach), 1); stRender(); return; }
    stOnStarterClick(e);
  });
  $('#st-chips', el).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.st-starter-in')) { e.preventDefault(); stStarterGo(); }
    if (e.key === 'Escape' && ST.starter) { ST.starter = null; stRender(); $('#st-input').focus({ preventScroll: true }); }
  });
  $('#st-feed', el).addEventListener('click', stOnFeedClick);
  // Scrolled up to the top: the earlier part of the session.
  let earlierBusy = false;
  $('#st-feed', el).addEventListener('scroll', async (e) => {
    if (earlierBusy || e.target.scrollTop > 40 || !e.target.querySelector('[data-earlier]')) return;
    const t = stCurrent();
    if (!t) return;
    earlierBusy = true;
    try { await stEarlier(t); } finally { setTimeout(() => { earlierBusy = false; }, 250); }
  }, { passive: true });
  $('#st-result', el).addEventListener('click', stOnResultClick);
  $('#st-result', el).addEventListener('pointerdown', stWipeDrag);
  $('#st-result', el).addEventListener('dblclick', stWipeDrag);
  $('#st-resultbar', el).addEventListener('click', stOnResultBarClick);
  $('#st-rxp', el).addEventListener('click', stOnRxClick);
  $('#st-rxp', el).addEventListener('input', stOnRxInput);
  $('#st-feed', el).addEventListener('submit', (e) => { stOnNoteAct(e); });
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
  $('#st-pick').hidden = true;
  const terms = stTerms();
  // The board: every task as a card. It is where Studio starts when there are tasks and none is open.
  $('.st-body', ST.el).hidden = false;
  $('#st-board').hidden = true;
  if (ST.board) {
    $('#st-title').textContent = w.studio;
    $('#st-sub').textContent = stAtHome() ? w.taskCount(terms.length) : `${S.project.name} · ${w.taskCount(terms.length)}`;
    document.title = w.studio;
    stRenderBoard(terms);
    stReport();
    return;
  }
  if (ST.current && !terms.some((t) => t.id === ST.current)) ST.current = '';
  const t = stCurrent();
  if (!t && !ST.offered) { ST.offered = true; stTourOffer(); }
  $('#st-title').textContent = t ? stTitle(t) : ST.side?.name || w.newTask;
  $('#st-title').classList.toggle('st-ttl-can', !!t);
  if (t) $('#st-title').title = w.renameHint; else $('#st-title').removeAttribute('title');
  // Only what says something: the person's own folder, when it's that.
  $('#st-sub').textContent = stAtHome() ? '' : S.project.name;
  document.title = t ? stTitle(t) : ST.side?.name || w.studio;
  stRenderTasks(terms);
  const ln = $('#st-list-n');
  const count = terms.length + (ST.side?.name ? 1 : 0);
  if (ln) ln.textContent = count ? String(count) : '';
  stRenderPane();
  stRenderFeed(t);
  stRenderChips(t);
  stRenderResult(t);
  stRenderResultBar(t);
  stRenderRx();
  stRenderSend(t);
  stRenderMode(t);
  stRenderLlm(t);
  stReport();
  stUnscroll();
}

// While Claude works and nothing is typed, the send button stops it (Esc, as in the terminal).
function stRenderSend(t) {
  const b = $('#st-send');
  const stop = !!t && stStatus(t) === 'work' && !$('#st-input').value.trim();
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
  $('#st-board').hidden = true;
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

// Back to Studio's own folder from the person's.
async function stBackHome() {
  if (stAtHome() || typeof wb.studioHome !== 'function') return;
  try {
    const p = await wb.studioHome();
    stNoteHome(p);
    await setProject(p);
    ST.current = '';
  } catch (err) { toast(err.message); }
  stRender();
}

// The task's folder in Finder: its own one in Studio's home, else the folder it works in.
function stReveal(t) {
  wb.reveal(t?.taskDir || '').catch((err) => toast(err.message));
}

function stRenderTasks(terms) {
  const list = $('#st-task-list');
  const w = STW();
  // A task without a name of its own and nothing done yet isn't listed (it never shows as «Untitled»).
  // (Every task of Studio's is listed; a brand-new one that never started is the only one left out.)
  const named = terms.filter((t) => t.id === ST.current || t.custom || !ST.tasks.get(t.id)?.loaded || ST.tasks.get(t.id)?.model.turns.length || !t.exited);
  let html = named.map((t) => {
    const s = stStatus(t);
    const k = stTask(t);
    const done = k.model.turns.length > 0;
    const menu = ST.menuFor === t.id
      ? `<div class="st-tmenu" role="menu"><button role="menuitem" data-rename="${esc(t.id)}">${icon('pencil', 13)}<span>${esc(w.rename)}</span></button><button role="menuitem" data-reveal="${esc(t.id)}">${icon('folder', 13)}<span>${esc(w.reveal)}</span></button>${done ? `<button role="menuitem" data-handoff-task="${esc(t.id)}">${icon('arrowRight', 13)}<span><b>${esc(w.handoff)}</b><small>${esc(w.handoffHint)}</small></span></button>` : ''}<button role="menuitem" class="danger" data-delete="${esc(t.id)}">${icon('trash', 13)}<span>${esc(w.deleteTask)}</span></button></div>` : '';
    // Its picture: only a real result of this task (its last screenshot or picture), else none.
    const pic = stCardPicture(k);
    // (No picture yet: the name's first letters, shown when the list is a strip of thumbnails.)
    const thumb = pic ? `<span class="st-tthumb st-th img" aria-hidden="true">${stImg(pic.after)}</span>`
      : `<span class="st-tthumb st-ph" aria-hidden="true">${esc(stInitials(stTitle(t)))}</span>`;
    return `<div class="st-task ${s}${t.id === ST.current ? ' active' : ''}${menu ? ' menu-open' : ''}${pic ? ' has-thumb' : ''}" role="listitem" data-term="${esc(t.id)}" tabindex="0" title="${esc(stTitle(t))}">${thumb}${stDot(s)}<span class="st-task-name">${esc(stTitle(t))}</span><button class="st-tmore" data-tmenu="${esc(t.id)}" title="${esc(w.more)}" aria-label="${esc(w.more)}" aria-haspopup="menu" aria-expanded="${menu ? 'true' : 'false'}">${icon('more', 14)}</button>${menu}</div>`;
  }).join('');
  // (A site worked on before any task — a remix, the tour — is listed too, first.)
  const side = ST.side?.name ? `<div class="st-task${ST.current ? '' : ' active'}" role="listitem" data-side tabindex="0" title="${esc(ST.side.name)}">${stDot(ST.rxRun ? 'work' : '')}<span class="st-task-name">${esc(ST.side.name)}</span></div>` : '';
  html = side + html;
  if (list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; stFillImages(list); }
  // The open menu floats above everything (the list clips sideways), under its «…», on screen.
  const menu = list.querySelector('.st-tmenu');
  const more = menu && menu.parentElement.querySelector('.st-tmore');
  if (menu && more) {
    const b = more.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - mw - 8, b.left));
    const top = b.bottom + 4 + mh > innerHeight - 8 ? Math.max(8, b.top - 4 - mh) : b.bottom + 4;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }
  $('#st-new').classList.toggle('active', !ST.current);
}

function stInitials(name) {
  const words = String(name || '').split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x));
  return words.slice(0, 2).map((x) => x.match(/[\p{L}\p{N}]/u)[0]).join('').toUpperCase() || '·';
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
async function stPastList() {
  const open = new Set(stTerms().map((t) => t.sessionId).filter(Boolean));
  const all = stPastLoad();
  // (Picked up again with its own agent: Claude Code and Codex can resume a session by its id.)
  const out = Object.entries(all).filter(([, e]) => !e.kind || e.kind === 'claude' || e.kind === 'codex').map(([id, e]) => ({ id, name: e.name || '', taskDir: e.taskDir || '', at: e.at || 0, kind: e.kind || 'claude' }));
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
    ? list.map((e) => `<button role="menuitem" data-past="${esc(e.id)}" title="${esc(w.pastOpen)}">${icon('history', 13)}<span><b>${esc(e.name || w.taskFallback)}</b>${e.at ? `<small>${esc(stAgo(e.at))}</small>` : ''}</span></button>`).join('')
    : `<div class="st-past-none">${esc(w.pastNone)}</div>`;
  ST.el.appendChild(menu);
  const b = btn.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, b.left))}px`;
  menu.style.top = `${Math.min(innerHeight - menu.offsetHeight - 8, b.bottom + 4)}px`;
  btn.setAttribute('aria-expanded', 'true');
  menu.addEventListener('click', (e) => {
    const id = e.target.closest('[data-past]')?.dataset.past;
    stPastMenu(false);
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
function stRenderFeed(t) {
  const w = STW();
  const feed = $('#st-feed');
  if (!t) {
    // A new task: a welcome (the starters are chips under the box; the demos are on the table), or
    // the demo that runs now.
    // (Beside a site the table is hidden: the demos are under the welcome then, as a short list.)
    const html = ST.demo ? stDemoFeedHtml() : ST.side ? stSideFeedHtml() : `<div class="st-hello"><h2>${w.helloTitle}</h2><p>${esc(w.emptyHint)}</p><p class="st-hello-beside">${esc(w.place.besideHint)}</p>${stShelfMiniHtml()}</div>`;
    if (feed.dataset.html !== html) {
      // (Lines already there stay: only new ones come in with their animation.)
      const old = feed.dataset.demoRun === (ST.demo?.run || (ST.side ? 'side' : '')) ? new Set([...feed.children].map((c) => c.dataset.key)) : null;
      feed.innerHTML = html;
      feed.dataset.html = html;
      feed.dataset.demoRun = ST.demo?.run || (ST.side ? 'side' : '');
      if (old) for (const c of feed.children) if (!old.has(c.dataset.key)) c.classList.add('st-in');
      // (A demo's story follows its last line; the welcome starts at its top.)
      feed.scrollTop = ST.demo || ST.side ? feed.scrollHeight : 0;
    }
    return;
  }
  const k = stTask(t);
  const m = k.model;
  const mission = ST.mission[t.id] || {};
  const status = stStatus(t);
  const progress = StudioTranscript.planProgress(m.plan);
  const parts = [];
  if (k.demoNote) parts.push(`<div class="st-note st-demo-note" data-key="demo">${stCursorIcon()}<span>${esc(k.demoNote)}</span></div>`);
  if (!t.studio && m.turns.length) parts.push(`<div class="st-note" data-key="note">${icon('info', 12)}<span>${esc(w.startedInWorkbench)}</span></div>`);
  if (k.format === '' && m.turns.length) parts.push(`<div class="st-note" data-key="screen">${icon('info', 12)}<span>${esc(w.who.screenNote)}</span></div>`);
  // The last turns only (a long session renders fast); earlier ones on scroll-up or a click.
  const shown = k.shownTurns || ST_TURNS;
  const from = Math.max(0, m.turns.length - shown);
  if (from > 0 || k.start) parts.push(`<button class="st-earlier" data-key="earlier" data-earlier>${esc(w.earlier)}</button>`);
  const cut = (ti) => (k.cuts || []).some((c) => ti >= c.from && ti < c.until);
  const idle = status !== 'work' && status !== 'needs' && !t.exited;
  const notesAt = (n) => (k.notes || []).filter((x) => Math.min(x.after, m.turns.length) === n);
  if (from === 0) parts.push(stNotesHtml(notesAt(0)));
  m.turns.forEach((turn, ti) => {
    if (ti < from) return;
    if (ti > 0) parts.push(stNotesHtml(notesAt(ti)));
    // Turns taken back by «Изменить»: gone, one line says so where they were.
    const c = (k.cuts || []).find((x) => x.from === ti);
    if (c) parts.push(`<div class="st-note st-cut" data-key="cut${ti}">${stUndoIcon()}<span>${esc(w.cc.edited(c.steps))}</span></div>`);
    if (cut(ti)) return;
    // (A message Studio wrote for the person — a demo's setup, «point and say» — shows as they said it.)
    const said = turn.prompt && k.said?.get(stKey(stClean(turn.prompt)));
    const chip = turn.prompt && k.saidChip?.get(stKey(stClean(turn.prompt)));
    if (turn.prompt && said !== '') {
      const edit = idle && !said && stIsClaude(t) ? `<button type="button" class="st-edit" data-edit="${ti}" title="${esc(w.cc.editTitle)}" aria-label="${esc(w.cc.editTitle)}">${icon('pencil', 12)}<span>${esc(w.cc.edit)}</span></button>` : '';
      parts.push(`<div class="st-msg-user${edit ? ' editable' : ''}" data-key="u${ti}">${esc(said || stShownPrompt(stClean(turn.prompt)))}${chip ? stChipHtml(chip) : ''}${edit}</div>`);
      if (k.rewindError?.at === ti) parts.push(`<div class="st-note st-edit-failed" data-key="ef${ti}" role="alert">${icon('info', 12)}<span>${esc(k.rewindError.text)}</span></div>`);
      if (k.editing === ti) {
        parts.push(`<div class="st-ask st-edit-ask" data-key="e${ti}"><div class="st-ask-q">${stUndoIcon()}<span>${esc(w.cc.editQ)}</span></div><div class="st-ask-d">${esc(w.cc.editWhat)}</div>
          <div class="st-ask-btns">${k.rewinding ? `<span class="st-shimmer">${esc(w.cc.editBusy)}</span>` : `<button type="button" class="st-btn pri" data-edit-go="${ti}">${esc(w.cc.editGo)}</button><button type="button" class="st-btn ghost" data-edit-cancel>${esc(w.cc.editCancel)}</button>`}</div></div>`);
      }
    }
    if (turn.items.length) {
      parts.push(`<div class="st-who" data-key="w${ti}"><span class="st-av">${icon('sparkles', 12)}</span>${esc(w.claude)}<span class="st-when">· ${esc(stAgo(turn.items[0].at || turn.at))}</span></div>`);
    }
    const last = ti === m.turns.length - 1;
    const answeredHere = k.answered.filter((x) => x.turn === ti);
    const answeredHtml = (a) => `<div class="st-answered ${a.choice === 'deny' ? 'no' : 'yes'}" data-key="a${esc(a.id)}">${icon(a.choice === 'deny' ? 'x' : 'check', 13)}<span>${esc(a.choice === 'deny' ? w.denied : a.choice === 'answer' ? w.qAnswered : w.allowed)}: ${esc(a.title)}</span></div>`;
    turn.items.forEach((it, ii) => {
      // An answer goes right after what was there when it was given.
      for (const a of answeredHere.filter((x) => x.after === ii)) parts.push(answeredHtml(a));
      if (it.type === 'text') parts.push(`<div class="st-say" data-key="t${ti}.${ii}">${stText(it.text)}</div>`);
      else if (it.type === 'steps') {
        // The plan itself isn't a step: it shows as "step i of n" on the step being done.
        const steps = it.steps.filter((s) => s.tool !== 'TodoWrite');
        // One check, on the last step done: less noise than a column of them.
        const lastOk = steps.map((s) => s.state).lastIndexOf('ok');
        // Steps as a thread: filled up to the last one done.
        const doneN = steps.filter((x) => x.state === 'ok').length;
        const fill = steps.length > 1 ? Math.round((Math.max(0, doneN - 0.5) / (steps.length - 1)) * 100) : 0;
        if (steps.length) parts.push(`<div class="st-steps st-thread" style="--fill:${Math.min(100, fill)}%" data-key="s${ti}.${ii}">${steps.map((s, si) => stStepHtml(s, last && (status === 'work' || status === 'needs'), progress, status, si === lastOk)).join('')}</div>`);
      }
    });
    for (const a of answeredHere.filter((x) => x.after >= turn.items.length)) parts.push(answeredHtml(a));
  });
  if (m.turns.length) parts.push(stNotesHtml(notesAt(m.turns.length)));
  if (k.handNotes?.length) {
    parts.push(`<div class="st-hand" data-key="hand">${icon('pencil', 14)}<span><b>${esc(w.handTitle)}</b> ${esc(k.handNotes.map((n) => `${n.who} — ${n.what.join(', ')}`).join('; '))}. ${esc(w.handNext)}</span></div>`);
  }
  for (const q of k.queue) parts.push(`<div class="st-msg-user queued" data-key="q${esc(q.id)}">${esc(k.said?.get(stKey(q.text)) || q.text)}<span class="st-queued">${esc(w.queued)}</span></div>`);
  if (k.trust) {
    parts.push(`<div class="st-ask" data-key="trust" data-title="${esc(w.trustTitle)}">
      <div class="st-ask-q">${stDot('needs')}<span>${esc(w.trustTitle)}</span></div>
      <div class="st-ask-d">${esc(w.trustDetail(S.project?.name || ''))}</div>
      <div class="st-ask-btns"><button class="st-btn pri" data-trust="yes">${esc(w.allow)}</button><button class="st-btn" data-trust="no">${esc(w.no)}</button></div></div>`);
  }
  for (const ask of mission.asks || []) parts.push(ask.tool === 'AskUserQuestion' ? stQuestionHtml(ask, k) : stAskHtml(ask, k));
  // Waiting for the person and no question came through the hooks (an MCP tool's prompt, any
  // other): what its screen asks, with buttons, never a silent orange dot.
  if (status === 'needs' && !(mission.asks || []).length && !k.trust && !t.exited) parts.push(stScreenAskHtml(t, k));
  else if (k.answerFirst && status === 'needs') parts.push(`<div class="st-note st-ask-note" data-key="answerfirst" role="alert">${icon('info', 12)}<span>${esc(w.cc.answerFirst)}</span></div>`);
  if (status !== 'needs') k.answerFirst = 0;
  if (status === 'work' && !(mission.asks || []).length && !stHasRunningStep(m)) {
    // What Claude is doing now, and for how long: never a bare «Working…».
    const last = m.turns[m.turns.length - 1];
    const lastStep = last?.items.filter((x) => x.type === 'steps').flatMap((x) => x.steps).filter((x) => x.tool !== 'TodoWrite').pop();
    const now = progress?.now || (!m.turns.length ? w.live.starting : lastStep ? w.live.after(StudioWords.stepWords(lastStep.tool, lastStep.input, ST.lang)[2]) : w.live.thinking);
    const since = last?.at || k.sentAt || 0;
    parts.push(`<div class="st-thinking" data-key="thinking"><span class="st-shimmer">${esc(now)}</span>${since ? ` <span class="st-since" data-since="${since}">${esc(w.live.secs(Math.max(0, Math.round((Date.now() - since) / 1000))))}</span>` : ''}</div>`);
  }
  if (k.stuck && !m.turns.length && !k.interrupted) {
    parts.push(`<div class="st-ask" data-key="stuck"><div class="st-ask-q">${stDot('needs')}<span>${esc(w.live.stuckTitle)}</span></div>
      <div class="st-ask-d">${esc(w.live.stuckText)}</div>
      <div class="st-ask-btns"><button class="st-btn pri" data-stuck="again">${esc(w.live.stuckRetry)}</button><button class="st-btn" data-stuck="term">${esc(w.live.stuckTerm)}</button></div></div>`);
  }
  parts.push(stPlaceCards(k));
  const files = stFiles(k);
  if (files.length) {
    const total = k.model.files.size + k.model.shots.length;
    parts.push(`<div class="st-files-l" data-key="fl">${esc(w.filesTitle)}${!k.allFiles && total > files.length ? ` <button class="st-link-btn" data-allfiles>${esc(w.allFiles(total))}</button>` : ''}</div><div class="st-files" data-key="files">${files.map((f, i) => stFileCard(k, f, i)).join('')}</div>`);
  }
  const html = parts.join('');
  if (feed.dataset.html === html) return;
  const atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60 || feed.dataset.term !== t.id;
  // Keyed morph: what was there stays (no animation again), new parts come in with theirs.
  const old = new Map([...feed.children].filter((c) => c.dataset.key).map((c) => [c.dataset.key, c]));
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const next = [...tmp.children];
  const firstPaint = feed.dataset.term !== t.id;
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
  stLoadThumbs(k);
  if (firstPaint) {
    // Opened: the person's last message at the top, the answer below it.
    const lastUser = [...feed.querySelectorAll('.st-msg-user')].pop();
    feed.scrollTop = lastUser ? Math.max(0, lastUser.offsetTop - feed.offsetTop - 12) : feed.scrollHeight;
  } else if (atBottom) feed.scrollTop = feed.scrollHeight;
  // A question waiting for the person: whole, above the composer, never under it.
  const ask = [...feed.querySelectorAll('.st-ask')].find((a) => !a.classList.contains('st-allowed') && !a.classList.contains('st-denied'));
  if (ask && (firstPaint || !old.has(ask.dataset.key) || ask.dataset.seen !== '1')) {
    ask.dataset.seen = '1';
    stKeepVisible(feed, ask);
  }
}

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
  o.className = n.className;
  o.innerHTML = n.innerHTML;
}

function stHasRunningStep(m) {
  const turn = m.turns[m.turns.length - 1];
  return !!turn?.items.some((it) => it.type === 'steps' && it.steps.some((s) => s.state === 'running'));
}

// Light formatting of Claude's text: paragraphs, **bold**, `code` shown plain, lists.
function stText(text) {
  const lines = String(text).split('\n');
  let out = '', list = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const li = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    if (li) { if (!list) { out += '<ul>'; list = true; } out += `<li>${stInline(li[1])}</li>`; continue; }
    if (list) { out += '</ul>'; list = false; }
    if (!line.trim()) continue;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    out += h ? `<p class="h">${stInline(h[1])}</p>` : `<p>${stInline(line)}</p>`;
  }
  if (list) out += '</ul>';
  return out;
}
const stInline = (s) => {
  // [[pin: selector | text]] reads as a numbered pin with its text.
  let n = 0;
  const out = esc(s).replace(/\[\[pin:\s*[^|\]]{1,300}\|\s*([^\]]{1,400})\]\]/g, (_, text) => `<span class="st-pin">${++n}</span> ${text}`);
  return out.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '$1');
};

function stStepHtml(s, live, progress, status = 'work', checked = true) {
  const [ic, done, doing] = StudioWords.stepWords(s.tool, s.input, ST.lang);
  let text = s.state === 'running' ? doing : done;
  if (s.state === 'running' && progress && live && progress.total > 1) {
    text += ` — ${STW().step(progress.index, progress.total)}`;
  }
  const state = s.state === 'running' && !live ? 'stopped' : s.state;
  // One mark per step, on the thread: a filled check when done, a ring while it runs (warm when it
  // waits for the person), a cross when it was refused or failed.
  const knot = state === 'ok' ? icon('check', 12) : state === 'denied' || state === 'error' ? icon('x', 12) : icon(ic, 12);
  const mark = state === 'running' && status === 'needs' ? '<span class="st-wait" aria-hidden="true"></span>' : '';
  const more = ST.openSteps?.has(s.id) ? `<div class="st-step-more">${esc(StudioWords.stepDetail(s.tool, s.input))}</div>` : '';
  return `<div class="st-step ${state}${more ? ' open' : ''}" data-step="${esc(s.id)}" title="${esc(STW().details)}"><span class="st-si">${knot}</span><span class="st-st">${esc(text)}</span>${mark}${more}</div>`;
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
      + `<button class="st-btn ghost" data-answer="deny" data-ask="${esc(ask.id)}" aria-keyshortcuts="Escape">${esc(w.no)}</button>`;
  return `<div class="st-ask st-perm" data-key="ask${esc(ask.id)}" data-kind="${esc(p.kind)}" data-title="${esc(title)}" role="group" aria-label="${esc(p.title)}">
    <div class="st-perm-ill" aria-hidden="true">${icon(p.icon, 18)}</div>
    <div class="st-perm-body">
      <div class="st-ask-q st-perm-title">${esc(p.title)}</div>
      ${p.why ? `<div class="st-perm-why">${esc(p.why)}</div>` : ''}
      ${p.safe ? `<div class="st-perm-safe">${icon('shield', 12)}<span>${esc(p.safe)}</span></div>` : ''}
      ${showDetail ? `<details class="st-ask-more"><summary>${esc(w.details)}</summary><pre>${esc(String(ask.summary).slice(0, 1200))}</pre></details>` : ''}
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

function stAskTitle(ask, k) {
  if (ask.tool === 'AskUserQuestion') return stQuestions(ask, k)[0]?.question || STW().qAsks;
  return StudioWords.askWords(ask.tool, ask.summary, ST.lang)[0];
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

async function stQuestionSend(t, ask, qs, card) {
  const w = STW();
  const picked = ST.qpick?.get(ask.id) || {};
  const answers = {};
  qs.forEach((q, qi) => { answers[q.question] = (picked[qi] || []).map((oi) => q.options[oi]?.label).filter(Boolean).join(', '); });
  if (!Object.values(answers).every(Boolean) || !card || card.classList.contains('answering')) return;
  card.classList.add('answering');
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  try {
    if (!(await wb.studioAnswer(ask.id, `answers:${JSON.stringify(answers)}`))) throw new Error('gone');
    const k = stTask(t);
    const ti = Math.max(0, k.model.turns.length - 1);
    k.answered.push({ id: ask.id, choice: 'answer', title: Object.values(answers).join('; '), turn: ti, after: k.model.turns[ti]?.items.length || 0 });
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
function stFiles(k) {
  const out = [];
  for (const f of [...k.model.files.values()].sort((a, b) => b.at - a.at)) out.push({ kind: 'file', key: f.key, f });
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

// ---------------------------------------------------------------- starters
// A suggestion is a whole task: what it needs is asked right there («Какой сайт?» with the open tabs as
// choices, or a few words), then it runs, and its result shows on the right (the site with Before/After,
// a page it made, pins on the page).

const stStarterDef = (id) => {
  const w = STW();
  const role = ST.persona in w.starters ? ST.persona : 'designer';
  return [...w.starters[role], ...Object.values(w.starters).flat()].find((x) => x.id === id) || null;
};

function stStarterFormHtml(st) {
  const w = STW();
  const tabs = st.need === 'site' ? (ST.starterTabs || []) : [];
  const choices = tabs.map((x) => `<button type="button" class="st-chip st-choice" data-sv="${esc(x.url)}" title="${esc(x.url)}">${icon('globe', 12)}<span>${esc(StudioWords.host(x.url))}</span>${x.title ? `<i>${esc(x.title.slice(0, 40))}</i>` : ''}</button>`).join('');
  const field = st.need === 'site'
    ? `<input class="st-starter-in" type="url" inputmode="url" placeholder="${esc(tabs.length ? w.starterOther : w.starterNoTabs)}" aria-label="${esc(st.ask)}">`
    : `<input class="st-starter-in" type="text" placeholder="${esc(st.placeholder || '')}" aria-label="${esc(st.ask)}">`;
  return `<div class="st-starter" data-starter-open="${esc(st.id)}" role="group" aria-label="${esc(st.label)}">
    <div class="st-starter-q"><b>${esc(st.label)}</b><span>${esc(st.ask)}</span></div>
    ${choices ? `<div class="st-starter-choices">${choices}</div>` : ''}
    <div class="st-starter-row">${field}<button type="button" class="st-btn pri" data-sgo>${esc(w.starterGo)}</button><button type="button" class="st-btn ghost" data-scancel>${esc(w.starterCancel)}</button></div>
  </div>`;
}

async function stOnStarterClick(e) {
  const pick = e.target.closest('[data-starter]');
  if (pick) return stStarterOpen(pick.dataset.starter);
  if (e.target.closest('[data-scancel]')) { ST.starter = null; stRender(); return; }
  const choice = e.target.closest('[data-sv]');
  if (choice) return stStarterGo(choice.dataset.sv);
  if (e.target.closest('[data-sgo]')) return stStarterGo();
}

async function stStarterOpen(id) {
  const st = stStarterDef(id);
  if (!st) return;
  if (!st.need) return stStarterRun(st, '');
  ST.starter = id;
  ST.starterTabs = [];
  stRender();
  if (st.need === 'site' && typeof wb.studioTabs === 'function') {
    try { ST.starterTabs = (await wb.studioTabs()) || []; } catch { ST.starterTabs = []; }
    stRender();
  }
  $('#st-chips .st-starter-in')?.focus({ preventScroll: true });
}

function stStarterGo(value) {
  const st = ST.starter && stStarterDef(ST.starter);
  if (!st) return;
  let v = String(value ?? $('#st-chips .st-starter-in')?.value ?? '').trim();
  if (st.need === 'site') {
    try { const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); v = /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : ''; } catch { v = ''; }
    if (!v) { toast(STW().siteBad); $('#st-chips .st-starter-in')?.focus({ preventScroll: true }); return; }
  } else if (!v) { $('#st-chips .st-starter-in')?.focus({ preventScroll: true }); return; }
  stStarterRun(st, v);
}

// Runs a starter: its name on the task, its site opened beside Studio first, its full prompt sent.
function stStarterRun(st, v) {
  ST.starter = null;
  ST.nextName = st.need === 'site' ? `${st.label} · ${StudioWords.host(v)}` : v ? `${st.label}: ${v}` : st.label;
  ST.pendingSite = st.need === 'site' ? v : '';
  $('#st-input').value = st.prompt(v);
  stSubmit();
}

function stRenderChips(t) {
  const w = STW();
  const box = $('#st-chips');
  // Suggestions start a task; once it runs they'd only get in the way.
  // (A new task's welcome already lists them: not twice.)
  const show = t ? !stTask(t).model.turns.length : !ST.demo && !ST.side;
  const role = ST.persona in w.chips ? ST.persona : 'designer';
  // A web page in the result (the task's site, or what it made, opened alongside).
  const site = !!t && !!(stTask(t).site || stTask(t).resultOpened);
  // One way to point at the page: the cursor button in the composer (and the same one in the result bar).
  const point = '';
  const picked = ST.pointing && ST.picked?.length ? `<span class="st-picked">${stCursorIcon()}${esc(ST.picked[0].name)}${ST.picked.length > 1 ? ` ${esc(w.andMore(ST.picked.length - 1))}` : ''}<button type="button" class="st-unpick" data-unpick title="${esc(w.unpick)}" aria-label="${esc(w.unpick)}">${icon('x', 11)}</button></span>` : '';
  const pb = $('#st-pick-btn');
  if (pb) {
    pb.hidden = !site && !ST.pointing;
    pb.classList.toggle('on', !!ST.pointing);
    pb.setAttribute('aria-pressed', ST.pointing ? 'true' : 'false');
  }
  const starter = ST.starter && stStarterDef(ST.starter);
  const pics = (ST.attach || []).map((a, i) => `<span class="st-picked st-attached">${icon('file', 12)}${esc(a.name)}<button type="button" class="st-unpick" data-unattach="${i}" title="${esc(w.cc.unattach)}" aria-label="${esc(w.cc.unattach)}">${icon('x', 11)}</button></span>`).join('');
  const tourChip = !t && !ST.side && !ST.demo && !starter ? `<button type="button" class="st-chip st-tour-chip" data-tour-start>${icon('sparkles', 12)}${esc(w.tour.start)}</button>` : '';
  const html = starter ? stStarterFormHtml(starter)
    : tourChip + (show && !pics ? `${w.starters[role].map((c) => `<button type="button" class="st-chip" data-starter="${esc(c.id)}">${esc(c.label)}</button>`).join('')}` : '') + point + picked + pics;
  if (box.dataset.html !== html) {
    // (A value typed into the form survives a redraw.)
    const typed = box.querySelector('.st-starter-in')?.value;
    box.innerHTML = html;
    box.dataset.html = html;
    const input = box.querySelector('.st-starter-in');
    if (input && typed) input.value = typed;
  }
  box.classList.toggle('starter-open', !!starter);
  box.hidden = !html;
  // A new task: Studio's own folder, unless the person wants their files (or is in them).
  const own = $('#st-own');
  if (own) {
    const ohtml = t ? '' : stAtHome() || !S.project
      ? `<button type="button" class="st-link-btn" data-own>${esc(w.ownFiles)}</button>`
      : `<span>${icon('folder', 12)}${esc(w.inFolder(S.project.name))}</span><button type="button" class="st-link-btn" data-own>${esc(w.ownChange)}</button><button type="button" class="st-link-btn" data-home>${esc(w.backHome)}</button>`;
    if (own.dataset.html !== ohtml) { own.innerHTML = ohtml; own.dataset.html = ohtml; }
    own.hidden = !ohtml;
  }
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
  } else if (k?.app?.url) {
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
  const html = !t && !ST.demo ? stShelfHtml() : a ? `<div class="st-ab"><div class="st-ab-label"><b>${esc(a.name)}</b>${a.sub ? `<span>${esc(a.sub)}</span>` : ''}<div class="grow"></div>${a.act}</div>
    <div class="st-artboard"><div class="st-chrome" aria-hidden="true"><i></i><i></i><i></i><span class="st-addr">${a.lock ? icon('lock', 10) : ''}${esc(a.addr)}</span></div>${a.body}</div>${a.after || ''}</div>` : '';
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
  // (Its remix as this task left it; other tasks' remixes off.)
  if (typeof stRemixOwn === 'function') stRemixOwn(k).catch(() => {});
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
  if (['remix', 'app', 'point', 'tools', 'tool', 'savebrand', 'ba', 'close', 'rxoff', 'reopen', 'rxorig', 'rxback'].includes(a)) return stDockAct(a, el);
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
      k.remix = null;
    }
  } catch (err) { toast(err.message); }
  stRender();
}

function stOnResultClick(e) {
  if (stOnExSiteClick(e)) return;
  const d = e.target.closest('button[data-demo]');
  if (d) { stDemo(d.dataset.demo); return; }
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
  if (stOnExSiteClick(e)) return;
  if (stOnDemoAct(e)) return;
  if (stOnNoteAct(e)) return;
  const demo = e.target.closest('button[data-demo]');
  if (demo) { stDemo(demo.dataset.demo); return; }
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
  const idea = e.target.closest('.st-idea[data-starter]');
  if (idea) return stStarterOpen(idea.dataset.starter);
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
    const ok = await wb.studioAnswer(btn.dataset.ask, choice);
    if (!ok) throw new Error('gone');
    const k = stTask(t);
    const what = (card.dataset.title || '').replace(/^(Разрешить|Allow):?\s+/, '').replace(/\?$/, '');
    const ti = Math.max(0, k.model.turns.length - 1);
    k.answered.push({ id: btn.dataset.ask, choice, title: what, turn: ti, after: k.model.turns[ti]?.items.length || 0 });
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
async function stSubmit() {
  const input = $('#st-input');
  let text = input.value.trim();
  // A question waits: answered first (the message stays in the box), never silently queued behind it.
  const asked = stCurrent();
  if (text && asked && !asked.exited && stStatus(asked) === 'needs') {
    stTask(asked).answerFirst = Date.now();
    toast(STW().cc.answerFirst);
    stRender();
    return;
  }
  // Pictures put into the box (dropped or pasted) go with the message as their paths: Claude Code reads them.
  if (text && ST.attach?.length) {
    const typed = text;
    text = `${typed}\n\n${STW().cc.attach(ST.attach.map((a) => a.path))}`;
    ST.attachShown = { full: text, shown: `${typed}\n(${ST.attach.map((a) => STW().cc.attached(a.name)).join(', ')})` };
    ST.attach = [];
  }
  let t = stCurrent();
  if (!text && t && $('#st-send').classList.contains('stop')) { stInterrupt(t); return; }
  if (!text || ST.sending) return;
  // Words for Studio itself (Remix, the app, contrast, the brand): done here, never sent to Claude.
  if (!ST.attachShown && !(t && (stStatus(t) === 'work' || stStatus(t) === 'needs')) && typeof stWords === 'function' && await stWords(text)) { stGrow(); stRender(); return; }
  ST.sending = true;
  try {
    if (!t || t.exited) {
      // A task that never got going (its Claude Code ended before the first answer) starts again in
      // its own folder, under its own name: no second «Untitled».
      const again = t && t.exited && !stTask(t).model.turns.length ? t : null;
      // Its own folder in Studio's home ("" in the person's folder: it works there).
      let taskDir = again?.taskDir || '';
      // (Named as the task is: a starter's or a demo's name, else the message.)
      if (!again) { try { taskDir = (await wb.studioTaskFolder(ST.nextName || text)) || ''; } catch {} }
      if (again && typeof killTerm === 'function') await killTerm(again, { quiet: true });
      // Whoever the switcher says (Claude Code: the model picked before the task began, by its flag).
      const kind = stAgentForNew();
      const model = kind === 'claude' && ST.nextLlm && ST.nextLlm !== 'sonnet' ? ST.nextLlm : '';
      t = await launch(kind, { studio: true, taskDir, ...(model ? { model } : {}) });
      if (!t) { toast(STW().notStarted); return; }
      if (model) stTask(t).llmPick = model;
      // Named after what the person asked, from the start (never «Untitled»).
      t.custom = StudioWords.taskName(ST.nextName || text);
      ST.nextName = '';
      if (typeof syncTermMeta === 'function') syncTermMeta(t);
      ST.current = t.id;
      stTask(t);
      stAdoptSide(t);
      // Back to Studio: launch shows the terminal underneath.
      stShow('studio');
      // A starter's site: beside Studio now, its look kept for Before/After.
      if (ST.pendingSite) {
        const k = stTask(t);
        k.site = ST.pendingSite;
        ST.pendingSite = '';
        stBoostSnapshot(k, StudioWords.host(k.site));
        stOpenSite(k);
      }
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
      ST.nextLlm = '';
      // Studio's rules, for an agent that only gets them with its first message.
      const first = StudioAgents.withIntro(t.studioIntro, text);
      stType(t, first);
      stTask(t).seen = true;
      stTask(t).firstText = first;
      stEnsureDelivered(t, first);
      stRender();
      return;
    }
    input.value = '';
    const k = stTask(t);
    if (ST.attachShown) { stSaid(k, ST.attachShown.full, ST.attachShown.shown); ST.attachShown = null; }
    if (ST.pendingSite) {
      k.site = ST.pendingSite;
      ST.pendingSite = '';
      ST.nextName = '';
      stBoostSnapshot(k, StudioWords.host(k.site));
      stOpenSite(k);
    }
    if (stStatus(t) === 'work' || stStatus(t) === 'needs') {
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
function stType(t, text) {
  if (StudioAgents.AGENTS[t.kind]?.record === '') {
    const prompt = StudioTranscript.promptText({ content: text });
    if (prompt) stTask(t).model.turns.push({ prompt, at: Date.now(), items: [] });
  }
  wb.ptyWrite(t.id, `\x1b[200~${text.replace(/[\x1b\x80-\x9f]/g, '')}\x1b[201~`);
  setTimeout(() => wb.ptyWrite(t.id, '\r'), 120);
  const k = stTask(t);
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
  if (q) stType(t, q.text);
}

// ---------------------------------------------------------------- the brand (brand.json in the folder)

// The brand Studio keeps to: colours and fonts, from the live site or from Figma (read only), in
// brand.json in the task folder. «Проверить сайт» finds what on the page isn't in it.
async function stLoadBrand() {
  if (ST.brandLoaded || !S.project) return;
  ST.brandLoaded = true;
  try {
    const f = await wb.read('brand.json');
    const b = JSON.parse(f?.content || 'null');
    if (b && Array.isArray(b.colors)) ST.brand = { source: String(b.source || ''), name: String(b.name || ''), colors: b.colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c?.value || '')).slice(0, 16).map((c) => ({ value: c.value.toUpperCase(), name: String(c.name || '') })), fonts: (Array.isArray(b.fonts) ? b.fonts : []).slice(0, 6).map((x) => ({ family: String(x?.family || ''), use: String(x?.use || '') })) };
  } catch {}
  stRender();
}
async function stSaveBrand() {
  if (!ST.brand) return;
  try { await wb.write('brand.json', JSON.stringify(ST.brand, null, 2) + '\n'); } catch (err) { toast(err.message); }
}
const stBrandColors = () => (ST.brand?.colors || []).map((c) => c.value);

function stRenderPane() {
  const brand = ST.pane === 'brand';
  for (const b of ST.el.querySelectorAll('.st-ctabs button')) b.classList.toggle('on', (b.dataset.pane === 'brand') === brand);
  $('#st-brand').hidden = !brand;
  $('#st-feed').hidden = brand;
  $('.st-composer', ST.el).hidden = brand;
  $('#st-resultbar').classList.toggle('in-brand', brand);
  if (brand) stRenderBrand();
}

function stRenderBrand() {
  const w = STW();
  const box = $('#st-brand');
  const b = ST.brand;
  // (The site beside Studio: the task's, or the one opened without a task.)
  const k = stCtx()?.k;
  const fs = ST.figma || { on: !!ST.info?.figma, reachable: false };
  if (!ST.figmaChecked) { ST.figmaChecked = true; stCheckFigma(); }
  const figmaCard = !fs.on
    ? `<div class="st-bsrc"><span class="st-fig">${stFigmaIcon()}</span><div><b>Figma</b> <span class="m">· ${esc(w.figmaOff)}</span></div><button class="st-btn" data-b="figma">${esc(w.figmaConnect)}</button></div>`
    : !fs.reachable
      ? `<div class="st-bsrc"><span class="st-fig">${stFigmaIcon()}</span><div><b>Figma</b> <span class="m">· ${esc(w.figmaNotRunning)}</span></div><button class="st-btn" data-b="figma-open">${esc(w.figmaOpen)}</button></div>
         <p class="st-hint">${esc(w.figmaHow)}</p>`
      : `<div class="st-bsrc"><span class="st-fig">${stFigmaIcon()}</span><div><b>Figma</b> <span class="m">· ${esc(w.figmaOn)}</span></div><span class="ro">${icon('eye', 12)}${esc(w.readOnly)}</span></div>
         <form class="st-figform" id="st-figform"><input placeholder="${esc(w.figmaLink)}" aria-label="${esc(w.figmaLink)}"><button class="st-btn" type="submit">${esc(w.figmaTake)}</button></form>
         <p class="st-hint">${esc(w.figmaLinkHint)}</p>`;
  const siteForm = `<form class="st-figform" id="st-siteform"><input placeholder="${esc(w.siteAddress)}" aria-label="${esc(w.siteAddress)}" value="${esc(k?.site ? StudioWords.host(k.site) : '')}"><button class="st-btn pri" type="submit">${icon('globe', 13)}<span>${esc(w.takeFromSite)}</span></button></form>`;
  let html;
  if (!b) {
    html = `<div class="st-bempty"><div class="st-empty-ic">${icon('palette', 22)}</div><h3>${esc(w.brandNone)}</h3><p>${esc(w.brandNoneHint)}</p></div>
      ${siteForm}${figmaCard}`;
  } else {
    const drift = ST.drift;
    const groups = drift ? stDriftGroups(drift) : [];
    const driftHtml = !drift ? ''
      : !groups.length ? `<div class="st-bok">${icon('check', 14)}<span>${esc(w.brandAllGood)}</span></div>`
        : `<div class="st-drift st-in"><div class="st-ask-q">${stDot('needs')}<span>${esc(w.driftTitle(groups.length))}</span></div>
          <div class="st-drows">${groups.slice(0, 6).map((g) => `<div class="st-drow"><i style="background:${g.value}"></i><span class="ar">→</span><i style="background:${g.nearest}"></i><em>${esc(stBrandName(g.nearest))}</em><span>· ${esc(g.names.slice(0, 2).join(', '))}${g.names.length > 2 ? ` ${esc(w.andMore(g.names.length - 2))}` : ''}</span></div>`).join('')}</div>
          <div class="st-ask-btns"><button class="st-btn pri" data-b="fix">${esc(w.driftFix)}</button><button class="st-btn" data-b="where">${esc(w.driftWhere)}</button><button class="st-btn" data-b="keep">${esc(w.driftKeep)}</button></div></div>`;
    html = `<div class="st-bsrc"><span class="st-fig">${b.source === 'figma' ? stFigmaIcon() : icon('globe', 14)}</span><div><b>${esc(b.name || w.brand)}</b> <span class="m">· ${esc(b.source === 'figma' ? 'Figma' : w.fromSite)}</span></div><button class="st-btn ghost" data-b="clear" title="${esc(w.brandClear)}">${icon('trash', 13)}<span>${esc(w.brandClear)}</span></button></div>
      <div class="st-bcheck"><button class="st-btn pri" data-b="check"${k?.site ? '' : ' disabled'}>${icon('search', 14)}<span>${esc(w.brandCheck)}</span></button>${k?.site ? '' : `<span class="m">${esc(w.brandNeedSite)}</span>`}</div>
      ${driftHtml}
      <div class="st-bsec"><h4>${esc(w.palette)} <span>· ${b.colors.length}</span></h4><div class="st-sw">${b.colors.map((c, i) => `<div><i style="background:${c.value}"></i><b>${esc(c.name || c.value)}</b>${c.name ? `<span>${esc(c.value)}</span>` : ''}<button class="st-swx" data-b="drop" data-i="${i}" title="${esc(w.remove)}">${icon('x', 11)}</button></div>`).join('')}</div></div>
      ${b.fonts.length ? `<div class="st-bsec"><h4>${esc(w.fonts)}</h4>${b.fonts.map((f) => `<div class="st-font"><span class="ex" style="font-family:'${esc(f.family.replace(/'/g, ''))}'">Аа ${esc(w.fontSample)}</span><span class="fm">${esc(f.family)} · ${esc(f.use === 'head' ? w.headings : w.bodyText)}</span></div>`).join('')}</div>` : ''}
      ${figmaCard}
      <div class="st-bsec"><h4>${esc(w.brandRetake)}</h4>${siteForm}</div>`;
  }
  if (box.dataset.html === html) return;
  box.innerHTML = html;
  box.dataset.html = html;
  const form = $('#st-figform', box);
  if (form) form.onsubmit = (e) => { e.preventDefault(); stFigmaBrand(form.querySelector('input').value.trim()); };
  const sform = $('#st-siteform', box);
  if (sform) sform.onsubmit = (e) => { e.preventDefault(); stBrandFromAddress(sform.querySelector('input').value.trim()); };
}

const stFigmaIcon = () => '<svg width="10" height="15" viewBox="0 0 38 57" aria-hidden="true"><path d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z" fill="#1abcfe"/><path d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 1 1-19 0z" fill="#0acf83"/><path d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19z" fill="#ff7262"/><path d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5z" fill="#f24e1e"/><path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z" fill="#a259ff"/></svg>';
const stBrandName = (v) => ST.brand?.colors.find((c) => c.value === v)?.name || v;

// What isn't in the brand, by colour: [{value, nearest, prop, items: [{sel, name}], names}].
function stDriftGroups(drift) {
  const by = new Map();
  for (const d of drift) {
    const key = `${d.value}>${d.nearest}`;
    const g = by.get(key) || { value: d.value, nearest: d.nearest, items: [], names: [] };
    g.items.push({ sel: d.sel, name: d.name, prop: d.prop });
    if (!g.names.includes(d.name)) g.names.push(d.name);
    by.set(key, g);
  }
  return [...by.values()].sort((a, b) => b.items.length - a.items.length);
}

async function stCheckFigma() {
  try { ST.figma = await wb.studioFigmaState(); } catch { ST.figma = { on: !!ST.info?.figma, reachable: false }; }
  if (ST.pane === 'brand') stRender();
}

// «Забрать с сайта»: any address, no task needed. The site opens next to Studio and its colours and
// fonts become the brand.
async function stBrandFromAddress(text) {
  const w = STW();
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return toast(w.siteBad); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return toast(w.siteBad);
  const t = stCurrent();
  const k = t ? stTask(t) : { site: '', siteOpened: false };
  k.site = url.href;
  wb.toHost({ type: 'studio-site', url: url.href });
  ST.brandSite = url.href;
  await new Promise((r) => setTimeout(r, 600));
  return stBrandFromSite(k, true);
}

async function stBrandFromSite(k, opened = false, replace = false) {
  const w = STW();
  if (!k?.site) { toast(w.brandNeedSite); return false; }
  const host = StudioWords.host(k.site);
  if (!replace && ST.brand && ST.brand.name && ST.brand.name !== host) {
    // Another site's brand is kept: asked in the chat first.
    stNote(k, { k: 'c', html: esc(w.brandReplaceQ(ST.brand.name, host)), acts: [{ t: w.brandReplace, a: 'brand-replace', pri: true }, { t: w.brandKeep, a: 'brand-keep', ghost: true }] });
    ST.brandPending = k;
    return false;
  }
  let site = await wb.studioPoint('site').catch(() => null);
  if (!site?.open) {
    if (!opened) stOpenSite(k);
    for (let i = 0; i < 40 && !site?.open; i++) { await new Promise((r) => setTimeout(r, 150)); site = await wb.studioPoint('site').catch(() => null); }
  }
  for (let i = 0; i < 30; i++) {
    const got = await wb.studioPoint('brand', { op: 'read' }).catch(() => null);
    if (got?.colors?.length) {
      ST.brand = { source: 'site', name: StudioWords.host(k.site), colors: got.colors.map((c) => ({ value: c.value, name: '' })), fonts: got.fonts || [] };
      ST.drift = null;
      await stSaveBrand();
      stRender();
      return true;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  toast(w.brandNoColors);
  return false;
}

async function stOnBrandClick(e) {
  const a = e.target.closest('[data-b]');
  if (!a || a.disabled) return;
  const k = stCtx()?.k;
  const w = STW();
  const op = a.dataset.b;
  if (op === 'site') return stBrandFromSite(k);
  if (op === 'clear') {
    const old = ST.brand;
    ST.brand = null;
    ST.drift = null;
    try { await wb.write('brand.json', 'null\n'); } catch {}
    stRender();
    stUndoToast(w.brandCleared(old?.name || w.brand), w.undoDelete, async () => { ST.brand = old; await stSaveBrand(); stRender(); }, () => {});
    return;
  }
  if (op === 'figma') {
    try { ST.info.figma = await wb.studioFigma(true); } catch (err) { toast(err.message); }
    await stCheckFigma();
    if (!ST.figma?.reachable) toast(w.figmaHow, 7000);
    return stRender();
  }
  if (op === 'figma-open') {
    wb.studioFigmaOpen().catch(() => {});
    // Checked again a little later (the app takes a moment to start its server).
    setTimeout(stCheckFigma, 4000);
    return;
  }
  if (op === 'drop') {
    ST.brand.colors.splice(Number(a.dataset.i), 1);
    await stSaveBrand();
    return stRender();
  }
  if (op === 'check') {
    a.disabled = true;
    const got = await wb.studioPoint('brand', { op: 'check', arg: stBrandColors() }).catch(() => null);
    ST.drift = Array.isArray(got) ? got : [];
    return stRender();
  }
  if (op === 'keep') { ST.drift = null; wb.studioPoint('brand', { op: 'show', arg: [] }).catch(() => {}); return stRender(); }
  if (op === 'where') {
    const groups = stDriftGroups(ST.drift || []);
    const marks = groups.flatMap((g) => g.items.slice(0, 3).map((it) => ({ sel: it.sel, text: `${g.value} → ${stBrandName(g.nearest)}`, who: w.brand })));
    wb.studioPoint('brand', { op: 'show', arg: marks }).catch(() => {});
    return;
  }
  if (op === 'fix' && t) {
    // Each one to its nearest brand colour, by hand (Studio's Boost): at once, and undoable.
    for (const g of stDriftGroups(ST.drift || [])) {
      for (const it of g.items) await stHand(t, k, [{ sel: it.sel, name: it.name }], { [it.prop]: g.nearest });
    }
    ST.drift = [];
    wb.studioPoint('brand', { op: 'show', arg: [] }).catch(() => {});
    stRender();
  }
}

// Brand from Figma: a task of its own (sessions get Figma when they start), read only.
async function stFigmaBrand(link) {
  const w = STW();
  if (!/^https:\/\/(www\.)?figma\.com\//.test(link)) return toast(w.figmaBadLink);
  ST.current = '';
  ST.pane = 'chat';
  $('#st-input').value = w.figmaPrompt(link);
  stRender();
  stSubmit();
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
const ST_TASKS_DEF = 210, ST_TASKS_MIN = 64, ST_TASKS_MAX = 420, ST_TASKS_RAIL = 120;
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

// ---------------------------------------------------------------- the board (tasks as cards)

function stSetBoard(on) {
  ST.board = !!on;
  try { localStorage.setItem('wb.studioBoard', ST.board ? '1' : '0'); } catch {}
  stRender();
}

// The picture a task's card shows: its latest snapshot, else its latest picture file.
function stCardPicture(k) {
  const shots = k.model.shots;
  if (shots.length) return { after: stShotKey(shots[shots.length - 1]), before: shots.length > 1 ? stShotKey(shots[0]) : '' };
  const img = [...k.model.files.values()].filter((f) => f.image).sort((a, b) => b.at - a.at)[0];
  const th = img && (k.thumbs.get(img.key) || k.thumbs.get(img.rel));
  if (th?.src) return { after: th.src, before: '' };
  return null;
}

function stCardLine(t, k, status) {
  const w = STW();
  const ask = ST.mission[t.id]?.asks?.[0];
  if (status === 'needs' && ask) return `<b>${esc(w.waiting)}:</b> ${esc(stAskTitle(ask, k))}`;
  if (status === 'work') {
    const p = StudioTranscript.planProgress(k.model.plan);
    const turn = k.model.turns[k.model.turns.length - 1];
    const step = turn?.items.filter((x) => x.type === 'steps').flatMap((x) => x.steps).filter((s) => s.tool !== 'TodoWrite').pop();
    const words = step ? StudioWords.stepWords(step.tool, step.input, ST.lang)[2] : w.working;
    return esc(p?.now || words) + (p && p.total > 1 ? ` · ${esc(w.step(p.index, p.total))}` : '');
  }
  const text = k.model.turns.flatMap((x) => x.items).filter((x) => x.type === 'text').pop()?.text || '';
  const first = text.replace(/\[\[pin:[^\]]*\]\]/g, '').split('\n').find((l) => l.trim()) || '';
  const files = k.model.files.size;
  return esc(first.length > 110 ? `${first.slice(0, 109)}…` : first) || esc(files ? w.filesCount(files) : '');
}

function stRenderBoard(terms) {
  const w = STW();
  const board = $('#st-board');
  const counts = { needs: 0, work: 0, done: 0 };
  const items = terms.map((t) => {
    const k = stTask(t);
    if (!k.loaded) stRead(t, k);
    const status = stStatus(t);
    if (counts[status] !== undefined) counts[status]++;
    return { t, k, status };
  });
  // Needs you first, then working, then the rest, newest first.
  const order = { needs: 0, work: 1, done: 2, idle: 3 };
  items.sort((a, b) => order[a.status] - order[b.status] || (b.k.model.turns.at(-1)?.at || 0) - (a.k.model.turns.at(-1)?.at || 0));
  const filter = ST.boardFilter || 'all';
  const shown = items.filter((x) => filter === 'all' || x.status === filter || (filter === 'done' && x.status === 'idle'));
  const chips = w.starters[ST.persona in w.starters ? ST.persona : 'designer'];
  const newCard = `<div class="st-card st-newcard" data-key="new"><div class="st-nc-ttl"><span class="st-nc-pl">${icon('plus', 15)}</span>${esc(w.newTask)}</div>
    ${chips.map((c) => `<button class="st-chip" data-newchip="${esc(c.id)}">${esc(c.label)}</button>`).join('')}
    <button class="st-nc-blank" data-new>${esc(w.ownWords)}</button></div>`;
  const cards = shown.map(({ t, k, status }) => {
    const pic = stCardPicture(k);
    const ask = ST.mission[t.id]?.asks?.[0];
    const when = stAgo(k.model.turns.at(-1)?.at);
    const pv = pic
      ? `<div class="st-cpv">${stImg(pic.after)}${pic.before ? `<span class="st-cpv-before">${stImg(pic.before)}</span><span class="st-cba"><button data-ba="before">${esc(w.before)}</button><button data-ba="after" class="on">${esc(w.after)}</button></span>` : ''}</div>`
      : `<div class="st-cpv empty">${k.site ? icon('globe', 22) : icon('file', 22)}${k.site ? `<span>${esc(StudioWords.host(k.site))}</span>` : ''}</div>`;
    const acts = status === 'needs' && ask && ask.answerable !== false
      ? `<div class="st-cacts"><button class="st-btn pri" data-answer="allow" data-ask="${esc(ask.id)}">${esc(w.allowOnce)}</button>${ask.canAlways ? `<button class="st-btn" data-answer="session" data-ask="${esc(ask.id)}"${ask.sessionRules ? ` title="${esc(w.allowTaskAdds + '\n' + ask.sessionRules)}"` : ''}>${esc(w.allowTask)}</button>` : ''}<button class="st-btn" data-answer="deny" data-ask="${esc(ask.id)}">${esc(w.no)}</button></div>`
      : (status === 'done' || status === 'idle') && (k.model.files.size || k.boost?.changed)
        ? `<div class="st-cacts"><button class="st-btn" data-open>${icon('eye', 13)}<span>${esc(w.look)}</span></button><button class="st-btn" data-handoff>${icon('arrowRight', 13)}<span>${esc(w.handoff)}</span></button></div>`
        : '';
    return `<div class="st-card ${status}" data-term="${esc(t.id)}" data-key="c${esc(t.id)}" tabindex="0">${pv}
      <div class="st-cbody"><div class="st-ct1">${stDot(status)}<span class="st-cttl">${esc(stTitle(t))}</span><span class="st-cwhen">${esc(when)}</span></div>
      <div class="st-ct2">${stCardLine(t, k, status)}</div>${acts}</div></div>`;
  });
  const f = (id, label, n) => `<button class="st-filter${filter === id ? ' on' : ''}" data-filter="${id}">${id !== 'all' ? stDot(id === 'done' ? 'done' : id) : ''}${esc(label)}${n !== undefined ? ` · ${n}` : ''}</button>`;
  const html = `<div class="st-bhead"><h2>${esc(w.tasks)}</h2>${counts.needs ? `<span class="st-bcount">${esc(w.needsCount(counts.needs))}</span>` : ''}
    <div class="st-filters">${f('all', w.all)}${counts.needs ? f('needs', w.waiting, counts.needs) : ''}${counts.work ? f('work', w.inWork, counts.work) : ''}${f('done', w.done)}</div></div>
    <div class="st-grid">${newCard}${cards.join('')}</div>`;
  if (board.dataset.html === html) return;
  const first = !board.dataset.html;
  board.innerHTML = html;
  board.dataset.html = html;
  if (first) board.querySelectorAll('.st-card').forEach((c, i) => { c.classList.add('st-in'); c.style.animationDelay = `${Math.min(i, 8) * 30}ms`; });
  stFillImages(board);
}

async function stOnBoardClick(e) {
  const w = STW();
  const flt = e.target.closest('[data-filter]');
  if (flt) { ST.boardFilter = flt.dataset.filter; return stRender(); }
  const chip = e.target.closest('[data-newchip]');
  if (chip || e.target.closest('[data-new]')) {
    ST.current = '';
    ST.preview = null;
    stSetBoard(false);
    $('#st-input').value = '';
    if (chip) return stStarterOpen(chip.dataset.newchip);
    $('#st-input').focus({ preventScroll: true });
    return;
  }
  const card = e.target.closest('.st-card[data-term]');
  if (!card) return;
  const t = stTerms().find((x) => x.id === card.dataset.term);
  if (!t) return;
  const ba = e.target.closest('[data-ba]');
  if (ba) {
    // До/После on the card: the first snapshot over the latest one, crossfaded.
    card.classList.toggle('show-before', ba.dataset.ba === 'before');
    for (const b of card.querySelectorAll('[data-ba]')) b.classList.toggle('on', b === ba);
    return;
  }
  const ans = e.target.closest('[data-answer]');
  if (ans) {
    for (const b of card.querySelectorAll('[data-answer]')) b.disabled = true;
    try {
      if (await wb.studioAnswer(ans.dataset.ask, ans.dataset.answer)) {
        const k = stTask(t);
        const ti = Math.max(0, k.model.turns.length - 1);
        const ask = ST.mission[t.id]?.asks?.find((x) => x.id === ans.dataset.ask);
        const what = ask ? StudioWords.askWords(ask.tool, ask.summary, ST.lang)[0].replace(/^(Разрешить|Allow):?\s+/, '').replace(/\?$/, '') : '';
        k.answered.push({ id: ans.dataset.ask, choice: ans.dataset.answer, title: what, turn: ti, after: k.model.turns[ti]?.items.length || 0 });
        if (ST.mission[t.id]?.asks) ST.mission[t.id].asks = ST.mission[t.id].asks.filter((x) => x.id !== ans.dataset.ask);
        card.classList.add('st-answered-card');
      }
    } catch {}
    setTimeout(stRender, stReduced() ? 0 : 200);
    return;
  }
  if (e.target.closest('[data-handoff]')) { stSend(t, w.handoffPrompt); }
  // Anything else on the card opens the task.
  ST.current = t.id;
  ST.preview = null;
  stTask(t).seen = true;
  stSetBoard(false);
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
  await stLoadBrand();
  ST.pointing = !!(await wb.studioPoint('start', { lang: ST.lang, colors: stBrandColors() }).catch(() => false));
  if (t) stSendPins(t, k, true);
  stRender();
}

// What the person did on the page.
async function stOnPoint(msg) {
  if (msg.gone || msg.on === false) ST.pointing = false;
  const t = stCurrent();
  if (!t && ST.side) {
    // No task yet: what is said about the page starts one (with this site, its chat and the tour).
    for (const ev of Array.isArray(msg.events) ? msg.events : []) {
      const items = (Array.isArray(ev.items) ? ev.items : []).filter((x) => typeof x?.sel === 'string').slice(0, 60);
      if (ev.type === 'select') ST.picked = items;
      if (ev.type === 'say' && typeof ev.text === 'string' && ev.text.trim() && items.length) {
        const k = ST.side;
        const text = ev.text.trim();
        const full = STW().sayPrompt(StudioWords.host(k.site), items.map((x) => `${x.name} — \`${x.sel}\``).join('\n'), text);
        ST.sideSaid = { full, shown: `${items[0].name}${items.length > 1 ? ` ${STW().andMore(items.length - 1)}` : ''}: ${text}` };
        ST.nextName = ST.tour ? STW().tour.name : StudioWords.taskName(ST.sideSaid.shown);
        $('#st-input').value = full;
        stTourOn('said');
        stSubmit();
      }
    }
    return stRender();
  }
  if (!t) return stRender();
  const k = stTask(t);
  for (const ev of Array.isArray(msg.events) ? msg.events : []) {
    const items = (Array.isArray(ev.items) ? ev.items : []).filter((x) => typeof x?.sel === 'string').slice(0, 60);
    if (ev.type === 'select') ST.picked = items;
    if (ev.type === 'edit' && items.length && ev.props && typeof ev.props === 'object') await stHand(t, k, items, ev.props);
    if (ev.type === 'say' && typeof ev.text === 'string' && ev.text.trim()) { stSayAbout(t, k, items, ev.text.trim()); stTourOn('said'); }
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
        StudioTranscript.feed(k.model, tail.text, { root: S.project?.root || '', format: k.format });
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
      const changed = StudioTranscript.feed(k.model, chunk.text, { root: S.project?.root || '', format: k.format });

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
    StudioTranscript.feed(older, page.text, { root: S.project?.root || '', format: k.format || 'claude' });
    StudioTranscript.prepend(k.model, older);
    k.start = page.start || 0;
    return true;
  } catch { return false; } finally { k.reading = false; }
}

function stOnModel(t, k) {
  // The site this task works on: the last one it opened.
  const sites = StudioTranscript.sitesOf(k.model);
  const site = sites[sites.length - 1] || '';
  if (site && site !== k.site && site !== k.placeUrl) stFollow(t, k, site);
  stSendPins(t, k);
  stAutoResult(t, k);
  // Claude wrote the brand (from Figma): read it again.
  const bf = k.model.files.get('brand.json');
  if (bf && bf.times !== k.brandSeen) { k.brandSeen = bf.times; ST.brandLoaded = false; stLoadBrand(); }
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
  stPastNote();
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

// (The tour «Проведите меня по Студии», the dock, Remix and words in the chat: studio-tour.js.)

// ---------------------------------------------------------------- «Попробуйте»: one-click demos
// On the empty table: a shelf of demos, each one a real feature on a real page in a click. The
// toolkit ones (no AI) run on the site beside Studio, else on the one picked in «Сайт для примеров»
// above the cards (never a site of our choosing), opened beside Studio; «Ткни и скажи» is a real task on a copy of it in the task's folder; Remix mixes the
// live Wikipedia with YouTube through Meridian's AI (it says first what that spends). A demo's story
// is told in the chat column; «Ещё раз» and «Все примеры» end it.

const ST_DEMO_ART = {
  remix: '<i class="a"></i><i class="b"></i><i class="ph"><u></u><u></u><u></u></i>',
  point: '<i class="site"></i><i class="btn"></i><i class="ring"></i><svg class="cur" width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M1 1l11 6-5 1.4L5 14z" fill="#111" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  system: `<i class="site"></i><i class="scan"></i>${['#2b2118', '#6b4a2f', '#b08b67', '#f6efe4', '#3f7d4e'].map((c, i) => `<i class="sw" style="--i:${i};background:${c}"></i>`).join('')}<b class="aa">Aa</b>`,
  lens: '<i class="site"></i><i class="loupe"></i><b class="bad">1.8</b>',
  shot: '<i class="site"></i><i class="ants"></i><i class="card"></i>',
  phone: '<i class="site"></i><i class="mini"></i>',
  app: '<i class="a"></i><i class="ph"><u></u><u></u><u></u></i>',
};

// «Сайт для примеров»: one row above the cards. The site beside Studio is preselected; else the one
// picked last time (remembered in this browser); a few popular ones in a click, or any address.
// The pick opens beside Studio. No site picked and none beside: the cards say so (no fallback).
const ST_EX_POPULAR = ['wiki', 'apple', 'airbnb', 'github'];
const ST_EX_KEY = 'wb.studioExampleSite';
function stExSite() {
  if (ST.exSite === undefined) { try { ST.exSite = localStorage.getItem(ST_EX_KEY) || ''; } catch { ST.exSite = ''; } }
  return ST.exBeside || ST.exSite;
}
// What is beside Studio now (asked of the host, at most once a second while the cards are shown).
function stExRefresh() {
  if (Date.now() - (ST.exAt || 0) < 1000) return;
  ST.exAt = Date.now();
  Promise.resolve(wb.studioPoint?.('site')).then((s) => {
    const url = s?.open && /^https?:/i.test(s.url || '') ? s.url : '';
    if (url !== (ST.exBeside || '')) { ST.exBeside = url; stRender(); }
  }).catch(() => {});
}
function stExSiteHtml() {
  const d = STW().demos;
  stExRefresh();
  const cur = stExSite();
  const ch = cur ? StudioWords.host(cur) : '';
  const pop = ST_EX_POPULAR.map((id) => StudioWords.SITES.find((x) => x.id === id)).filter(Boolean).map((x) => ({ url: StudioWords.siteUrl(x, ST.lang), name: StudioWords.siteName(x, ST.lang) }));
  const chips = [...(cur && !pop.some((x) => StudioWords.host(x.url) === ch) ? [{ url: cur, name: ch }] : []), ...pop];
  return `<div class="st-exsite" role="group" aria-label="${esc(d.exSite)}"><span class="st-exsite-k">${esc(d.exSite)}</span>${chips.map((x) => `<button type="button" class="st-exchip" data-exsite="${esc(x.url)}" aria-pressed="${StudioWords.host(x.url) === ch}">${esc(x.name)}</button>`).join('')}<input class="st-exsite-in" type="text" inputmode="url" spellcheck="false" autocomplete="off" placeholder="${esc(d.exAddr)}" aria-label="${esc(d.exAddr)}"></div>`;
}
function stExChoose(v) {
  const x = String(v || '').trim();
  let u;
  try { u = new URL(/^https?:\/\//i.test(x) ? x : `https://${x}`); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) { toast(STW().demos.exBad); return false; }
  ST.exSite = u.href;
  ST.exBeside = u.href;
  try { localStorage.setItem(ST_EX_KEY, u.href); } catch {}
  // (An example site held without a task goes: the cards use the new one.)
  if (ST.side && !stCurrent()) ST.side.site = u.href;
  wb.toHost({ type: 'studio-site', url: u.href });
  stRender();
  return true;
}
function stOnExSiteClick(e) {
  const b = e.target.closest('[data-exsite]');
  if (!b) return false;
  stExChoose(b.dataset.exsite);
  return true;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target?.classList?.contains('st-exsite-in')) return;
  e.preventDefault();
  if (stExChoose(e.target.value)) e.target.value = '';
});

function stShelfHtml() {
  const d = STW().demos;
  const tiles = stDemoList().map((x) => `<button type="button" class="st-demo" data-demo="${esc(x.id)}">
    <span class="st-demo-pv pv-${esc(x.id)}" aria-hidden="true">${ST_DEMO_ART[x.id] || ''}</span>
    <span class="st-demo-tx"><b>${esc(x.label)}</b><span>${x.ai ? `<em>${esc(d.ai)}</em> · ` : `${esc(d.noAi)} · `}${esc(x.meta)}</span></span></button>`).join('');
  return `<div class="st-shelf"><div class="st-shelf-k">${esc(d.kicker)}</div><h3>${esc(d.title)}</h3><p>${esc(d.lead)}</p>${stExSiteHtml()}<div class="st-demos">${tiles}</div></div>`;
}

function stShelfMiniHtml() {
  const d = STW().demos;
  return `<div class="st-shelf-mini"><div class="st-shelf-k">${esc(d.kicker)}</div>${stExSiteHtml()}${stDemoList().map((x) => `<button type="button" class="st-demo-row" data-demo="${esc(x.id)}">
    <span class="st-demo-pv pv-${esc(x.id)}" aria-hidden="true">${ST_DEMO_ART[x.id] || ''}</span><span class="st-demo-tx"><b>${esc(x.label)}</b><span>${x.ai ? `<em>${esc(d.ai)}</em> · ` : `${esc(d.noAi)} · `}${esc(x.meta)}</span></span></button>`).join('')}</div>`;
}

function stDemoFeedHtml() {
  const w = STW();
  const dm = ST.demo;
  const def = w.demos.list.find((x) => x.id === dm.id);
  const who = (tools) => `<div class="st-who"><span class="st-av${tools ? ' st-av-tools' : ''}">${icon(tools ? 'wand' : 'sparkles', 12)}</span>${esc(tools ? w.demos.tools : w.claude)}</div>`;
  const parts = [`<div class="st-msg-user" data-key="u">${esc(def?.label || '')}</div>`];
  let said = '';
  dm.lines.forEach((l, i) => {
    // (One name over a run of lines from the same speaker.)
    if (l.kind === 'say') { parts.push(`<div data-key="l${i}">${l.who && l.who !== said ? who(l.who === 'tools') : ''}<div class="st-say"><p>${esc(l.text)}</p></div></div>`); said = l.who || said; }
    if (l.kind === 'keys') parts.push(`<div class="st-demo-keys" data-key="l${i}">${esc(l.text)}</div>`);
    if (l.kind === 'cost') parts.push(`<div class="st-demo-cost" data-key="l${i}">${esc(l.text)}</div>`);
    if (l.kind === 'steps') {
      const n = l.steps.length;
      const fill = n > 1 ? Math.round((Math.max(0, l.at - 0.5) / (n - 1)) * 100) : 0;
      parts.push(`<div class="st-steps st-thread" style="--fill:${Math.min(100, Math.max(0, fill))}%" data-key="l${i}">${l.steps.map((s, si) => {
        const state = si < l.at ? 'ok' : si === l.at && !l.failed ? 'running' : si === l.at ? 'error' : 'waiting';
        const knot = state === 'ok' ? icon('check', 12) : state === 'error' ? icon('x', 12) : icon(si ? 'sparkles' : 'globe', 12);
        return `<div class="st-step ${state}" data-state="${state}"><span class="st-si">${knot}</span><span class="st-st${state === 'running' ? ' st-shimmer' : ''}">${esc(s)}</span></div>`;
      }).join('')}</div>`);
    }
    if (l.kind === 'acts') parts.push(`<div class="st-ask-btns st-demo-acts" data-key="l${i}">${l.acts.map(([id, label, pri]) => `<button type="button" class="st-btn${pri ? ' pri' : ''}" data-demo-act="${esc(id)}">${esc(label)}</button>`).join('')}</div>`);
  });
  return parts.join('');
}

// A demo's chat column changes as it goes; each change redraws it (only new lines animate).
function stDemoSay(run, line) {
  if (!ST.demo || ST.demo.run !== run) return null;
  ST.demo.lines.push(line);
  stRender();
  return line;
}
const stDemoAlive = (run) => !!ST.demo && ST.demo.run === run;
const stSleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stDemoStop() { if (ST.demo?.timer) clearTimeout(ST.demo.timer); ST.demo = null; }

function stDemoEnd() {
  // (Whatever the demo left on the example — the phone, the toolkit's panels — goes with it.)
  if (ST.demo && ST.demo.id !== 'remix' && ST.demo.id !== 'point') wb.studioDemo?.('tool', 'reset').catch(() => {});
  if (ST.demo?.timer) clearTimeout(ST.demo.timer);
  ST.demo = null;
  stRender();
}

function stDemoFinish(run, d) {
  stDemoSay(run, { kind: 'say', who: 'tools', text: d.after });
  // Designer tools off (managers, everyday browsing): how to have them in ordinary tabs.
  stDemoSay(run, { kind: 'keys', text: ST.info?.designerTools === false ? `${STW().demos.keysOff} ${d.keys}` : d.keys });
  stDemoSay(run, { kind: 'acts', acts: [['again', STW().demos.again], ['all', STW().demos.all]] });
}

async function stDemo(id) {
  const w = STW();
  if (!stDemoList().some((x) => x.id === id)) return;
  if (ST.demo?.timer) clearTimeout(ST.demo.timer);
  if (ST.side) stSideDrop();
  ST.current = '';
  ST.chosen = true;
  ST.preview = null;
  ST.starter = null;
  ST.demo = { id, run: `d${Date.now()}`, lines: [] };
  stRender();
  const run = ST.demo.run;
  try {
    if (id === 'remix') return stDemoRemix(run);
    // A working mobile app from the site beside Studio (Wikipedia without one): Remix, target mobile.
    if (id === 'app') { if (!(await stDemoSite(run)) || !stDemoAlive(run)) return; ST.demo = null; const c = stCtx(); if (c) stRemixRun(c, { wish: STW().rx.appWish, target: 'mobile' }); return; }
    if (id === 'point') return await stDemoPoint(run);
    return await stDemoTool(run, id);
  } catch (err) {
    stDemoSay(run, { kind: 'say', who: 'tools', text: w.demos.failed });
    stDemoSay(run, { kind: 'acts', acts: [['again', w.demos.again], ['all', w.demos.all]] });
    console.warn('Studio demo:', err);
  }
}

// A toolkit tool on the site beside Studio (else the picked example site): it waits for the toolkit to be in the page (it comes with the page).
async function stDemoTool(run, id) {
  const d = STW().demos[id];
 stDemoSay(run, { kind: 'say', who: 'tools', text: d.says });
  if (!(await stDemoSite(run))) return;
  // (The snapshot: the toolkit's camera — the person frames any block on the page.)
  const tool = { system: 'system', lens: 'contrast', shot: 'camera', phone: 'phone' }[id];
  // (The phone is a tab of its own with the same page: counted before, so «готово» only once it's there.)
  const site = id === 'phone' ? await wb.studioPoint('site').catch(() => null) : null;
  const phones = async () => ((await wb.studioTabs?.().catch(() => null)) || []).filter((x) => x.url === site?.url).length;
  const had = id === 'phone' ? await phones() : 0;
  let ok = false;
  for (let i = 0; i < 30 && !ok && stDemoAlive(run); i++) {
    await stSleep(i ? 200 : 450);
    ok = await wb.studioDemo('tool', tool).catch(() => false);
  }
  if (!stDemoAlive(run)) return;
  if (!ok) throw new Error('toolkit did not answer');
  if (id === 'phone') {
    let shown = false;
    for (let i = 0; i < 30 && !shown && stDemoAlive(run); i++) { await stSleep(200); shown = (await phones()) > had; }
    if (!stDemoAlive(run)) return;
    if (!shown) {
      stDemoSay(run, { kind: 'say', who: 'tools', text: STW().demos.phoneFailed });
      stDemoSay(run, { kind: 'acts', acts: [['again', STW().demos.again], ['all', STW().demos.all]] });
      return;
    }
    // (c) What the phone shows: the remix or the original, as beside Studio.
    stDemoSay(run, { kind: 'say', who: 'tools', text: stPhoneShows() });
  }
  stDemoFinish(run, d);
}

// «Ткни и скажи»: a real task on a copy of the example in its own folder; pointing is on by itself.
async function stDemoPoint(run) {
  const d = STW().demos.point;
  if (!(await stDemoSite(run))) return;
  if (!stDemoAlive(run)) return;
  stDemoSay(run, { kind: 'say', who: 'tools', text: d.says });
  // Pointing on, on the site beside: what the person says about an element starts a task.
  await stPoint(true);
  stDemoSay(run, { kind: 'acts', acts: [['all', STW().demos.all]] });
}

// Remix: Wikipedia beside Studio, mixed with YouTube by Remix itself (its panel opens
// on the site); done when its «Remix…» Boost is on the site. Nothing runs before «Смешать».
function stDemoRemix(run) {
  const d = STW().demos.remix;
  stDemoSay(run, { kind: 'say', who: 'claude', text: d.says });
  stDemoSay(run, { kind: 'cost', text: d.cost });
  stDemoSay(run, { kind: 'acts', acts: [['remix-go', d.go, true], ['all', STW().demos.all]] });
}

async function stDemoRemixGo(run) {
  const d = STW().demos.remix;
  ST.demo.lines = ST.demo.lines.filter((l) => l.kind !== 'acts');
  const steps = stDemoSay(run, { kind: 'steps', steps: [d.opening, d.mixing], at: 0 });
  const beside = await wb.studioPoint('site').catch(() => null);
  const url = beside?.open && /^https?:/.test(beside.url || '') ? beside.url : d.url;
  const host = StudioWords.host(url);
  const site = beside;
  if (!(site?.open && StudioWords.host(site.url) === host)) wb.toHost({ type: 'studio-site', url });
  let open = false;
  for (let i = 0; i < 80 && !open && stDemoAlive(run); i++) {
    await stSleep(250);
    const s = await wb.studioPoint('site').catch(() => null);
    open = !!s?.open && StudioWords.host(s.url) === host;
  }
  if (!stDemoAlive(run)) return;
  if (!open) throw new Error('the site did not open');
  // (Remix reads the page as it is: a moment for the menu to arrive.)
  await stSleep(2500);
  let before = [];
  try { before = (await wb.studioBoost('get', host)) || []; } catch {}
  const had = new Set(before.map((b) => b.id));
  if (!stDemoAlive(run)) return;
  steps.at = 1;
  // (Never a dead end: whatever Remix does — fails, is closed — the way back is right here.)
  stDemoSay(run, { kind: 'acts', acts: [['all', STW().demos.all]] });
  wb.toHost({ type: 'studio-remix', wish: STRX_KEY({ wish: '', popular: ['youtube'], target: 'site' }) });
  const started = Date.now();
  let slow = false;
  const poll = async () => {
    if (!stDemoAlive(run)) return;
    let list = [];
    try { list = (await wb.studioBoost('get', host)) || []; } catch {}
    if (list.some((b) => /^Remix/i.test(b.name || '') && !had.has(b.id))) {
      steps.at = 2;
      ST.demo.lines = ST.demo.lines.filter((l) => l.kind !== 'acts');
      stDemoSay(run, { kind: 'say', who: 'claude', text: d.done });
      stDemoSay(run, { kind: 'acts', acts: [['all', STW().demos.all]] });
      return;
    }
    if (!slow && Date.now() - started > 90000) {
      slow = true;
      ST.demo.lines = ST.demo.lines.filter((l) => l.kind !== 'acts');
      stDemoSay(run, { kind: 'say', text: d.slow });
      stDemoSay(run, { kind: 'acts', acts: [['remix-go', STW().demos.again], ['all', STW().demos.all]] });
    }
    ST.demo.timer = setTimeout(poll, 1500);
  };
  ST.demo.timer = setTimeout(poll, 1500);
}

function stOnDemoAct(e) {
  const b = e.target.closest('[data-demo-act]');
  if (!b || !ST.demo) return false;
  const a = b.dataset.demoAct;
  if (a === 'all') stDemoEnd();
  else if (a === 'again') stDemo(ST.demo.id);
  else if (a === 'remix-go') {
    const run = ST.demo.run;
    stDemoRemixGo(run).catch((err) => {
      const st = ST.demo?.lines.find((l) => l.kind === 'steps');
      if (st) st.failed = true;
      stDemoSay(run, { kind: 'say', text: STW().demos.failed });
      stDemoSay(run, { kind: 'acts', acts: [['again', STW().demos.again], ['all', STW().demos.all]] });
      console.warn('Studio demo:', err);
    });
  }
  return true;
}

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
  const html = `<button type="button" class="st-mode-btn${mode !== 'ask' ? ' on' : ''}" data-mode-open title="${esc(w.cc.modeTitle)}" aria-haspopup="menu" aria-expanded="${!!ST.modeMenu}">${esc(w.cc.modes[mode] || w.cc.modes.ask)}${icon('chevronDown', 11)}</button>${menu}`;
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

// Who works: the agent and, for Claude Code, its model (Opus / Sonnet / Haiku, as in Claude Desktop)
// — one button under the box. The current model is the one that answered last; a new task shows the
// picked one (Sonnet: Studio's default). Another agent in a running task starts a new task with it
// (a conversation doesn't move between agents). The agents to install are under «Ещё…».
const ST_LLMS = ['opus', 'sonnet', 'haiku'];
const stLlmOf = (id) => ST_LLMS.find((x) => String(id || '').includes(x)) || '';
function stLlmNow(t) {
  const k = t && stTask(t);
  return (k && (k.llmPick || stLlmOf(k.model.llm))) || (!t ? ST.nextLlm || 'sonnet' : '') || 'sonnet';
}
async function stSetLlm(t, want) {
  ST.llmMenu = false;
  if (!ST_LLMS.includes(want)) return stRender();
  if (!t || t.exited) { ST.nextLlm = want; return stRender(); }
  if (!stIsClaude(t)) return stRender();
  const k = stTask(t);
  if (stStatus(t) === 'work' || stStatus(t) === 'needs') { toast(STW().cc.modelLater); k.llmWant = want; return stRender(); }
  k.llmPick = want;
  wb.ptyWrite(t.id, `/model ${want}`);
  setTimeout(() => wb.ptyWrite(t.id, '\r'), 120);
  stRender();
}
function stSetAgent(kind) {
  ST.llmMenu = false;
  ST.whoMore = false;
  if (!StudioAgents.isAgent(kind)) return stRender();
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
function stRenderLlm(t) {
  const w = STW();
  const box = $('#st-model');
  if (!box) return;
  const k = t && stTask(t);
  // A switch asked for while Claude worked: now that it's done.
  if (k?.llmWant && stStatus(t) !== 'work' && stStatus(t) !== 'needs') { const x = k.llmWant; k.llmWant = ''; stSetLlm(t, x); }
  const kind = t && !t.exited ? t.kind : stAgentForNew();
  const now = stLlmNow(t && !t.exited ? t : null);
  // Another agent's model, as it said (gpt-5.5-codex), when its record says.
  const other = kind !== 'claude' && k?.model.llm ? String(k.model.llm).split('/').pop().slice(0, 28) : '';
  const name = kind === 'claude' ? `${StudioAgents.shortName(kind)} · ${w.cc.models[now]}` : `${StudioAgents.label(kind)}${other ? ` · ${other}` : ''}`;
  // (The task's own agent is always in it, also before the Workbench said what is installed.)
  const found = stAgents();
  const list = found.some((a) => a.id === kind) ? found : [{ id: kind, label: StudioAgents.label(kind), signedIn: null }, ...found];
  let menu = '';
  if (ST.llmMenu) {
    const rows = [];
    for (const a of list) {
      const on = a.id === kind;
      const hint = t && !t.exited && a.id !== t.kind ? w.who.newTaskHint : a.signedIn === false ? w.who.signIn : a.id !== 'claude' ? w.who.own : '';
      rows.push(`<button role="menuitemradio" aria-checked="${on}" data-agent="${esc(a.id)}">${on ? icon('check', 13) : '<i class="st-mode-sp"></i>'}${stMarkHtml(a.id)}<span><b>${esc(a.label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span></button>`);
      if (on && a.id === 'claude') for (const x of ST_LLMS) rows.push(`<button class="st-who-sub" role="menuitemradio" aria-checked="${x === now}" data-llm="${x}">${x === now ? icon('check', 13) : '<i class="st-mode-sp"></i>'}<span><b>${esc(w.cc.models[x])}</b><small>${esc(w.cc.modelHints[x])}</small></span></button>`);
    }
    rows.push(`<button data-who-more aria-expanded="${!!ST.whoMore}"><i class="st-mode-sp"></i><span><b>${esc(w.who.more)}</b></span></button>`);
    if (ST.whoMore) {
      const have = new Set(list.map((a) => a.id));
      for (const id of StudioAgents.ORDER.filter((x) => !have.has(x))) rows.push(`<button data-who-install="${esc(id)}"><i class="st-mode-sp"></i>${stMarkHtml(id)}<span><b>${esc(StudioAgents.label(id))}</b><small>${esc(w.who.install)}</small></span></button>`);
      rows.push(`<div class="st-who-note">${esc(w.who.note)}</div>`);
    }
    menu = `<div class="st-tmenu st-mode-menu st-who-menu" role="menu" aria-label="${esc(w.who.title)}">${rows.join('')}</div>`;
  }
  const html = `<button type="button" class="st-mode-btn st-who-btn" data-llm-open title="${esc(w.who.title)}" aria-haspopup="menu" aria-expanded="${!!ST.llmMenu}">${stMarkHtml(kind)}${esc(name)}${icon('chevronDown', 11)}</button>${menu}`;
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

// Pictures into the box: dropped ones by their path on disk, pasted ones saved first (as the terminal does).
async function stAttach(list, dropped) {
  const pics = list.filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type));
  if (!pics.length) { toast(STW().cc.attachNo); return; }
  let paths = dropped ? await wb.droppedPaths(pics.map((f) => ({ name: f.name, size: f.size }))).catch(() => []) : [];
  if (paths.length !== pics.length) {
    paths = [];
    for (const f of pics) {
      if (!f.size || f.size > 20 * 1024 * 1024) continue;
      const bytes = new Uint8Array(await f.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const name = f.name && f.name !== 'image.png' ? f.name : `pasted-${Date.now()}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
      const saved = await wb.saveDrop(name, btoa(bin)).catch(() => null);
      if (saved) paths.push(saved);
    }
  }
  ST.attach = [...(ST.attach || []), ...paths.map((p) => ({ path: p, name: basename(p) }))].slice(0, 6);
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
  k.site = url;
  // (What is beside Studio, if anything, is the last place: the button offers the new one.)
  if (moved) k.siteOpened = false;
  if (stIsFigma(url)) k.figma = url;
  if (stIsLocal(url)) k.app = { url, view: k.app?.view || (stWantsPhone(k) ? 'phone' : 'full') };
  else if (!stIsFigma(url)) stBoostSnapshot(k, StudioWords.host(url));
  if (ST.view === 'studio' && ST.current === t.id && !document.hidden) stRender();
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
  if (!/(^|\/)index\.html?$/i.test(abs) || k.app?.url) return;
  k.app = { url: `file://${encodeURI(abs.replace(/\\/g, '/')).replace(/^\/*/, '/')}`, view: stWantsPhone(k) ? 'phone' : 'full', file: true };
}

// Result cards in the chat: the app (open, phone frame or full width) and Claude's Figma file.
function stPlaceCards(k) {
  const w = STW().place;
  let html = '';
  if (k.app?.url) {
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
  el.querySelector('[data-vw="close"]')?.focus({ preventScroll: true });
}
function stViewerClose() { for (const x of document.querySelectorAll('.st-viewer')) x.remove(); }
