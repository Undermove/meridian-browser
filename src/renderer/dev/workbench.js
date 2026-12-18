/* Meridian Workbench — UI (runs in the internal workbench page; only `window.workbench` is available).
 *
 *   file tree (lazy) | editor tabs + Monaco | terminal tabs + xterm.js
 *   top bar: one agent control (its maker's mark + name, a menu of the agents with their state:
 *   ready / sign in / install), and "Preview" (opens a URL in split view)
 *
 * Every name/path from disk is rendered with textContent or esc(). Paths sent to main are always
 * relative to the project root; main re-checks them.
 */

const wb = window.workbench;
const $ = (s, root = document) => root.querySelector(s);
const IS_MAC = wb.platform === 'darwin';
// The ⌘ the page's own text shows (the editor's "⌘ S save"): Ctrl off the Mac.
for (const k of document.querySelectorAll('.mod-key')) k.textContent = IS_MAC ? '⌘' : 'Ctrl';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const basename = (p) => String(p).split('/').pop() || String(p);
const dirname = (p) => { const i = String(p).lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const joinPath = (dir, name) => (dir ? `${dir}/${name}` : name);

// The agents' names; their marks come from agent-logos.js (the maker's own where it may be shown,
// a neutral tile otherwise: chromium/tools/agent-logos/LICENSES.md).
const AGENT_UI = {
  claude: { label: 'Claude Code' },
  codex: { label: 'Codex' },
  gemini: { label: 'Gemini' },
  copilot: { label: 'Copilot' },
  opencode: { label: 'OpenCode' },
  cursor: { label: 'Cursor' },
  qwen: { label: 'Qwen Code' },
  amp: { label: 'Amp' },
  goose: { label: 'Goose' },
  droid: { label: 'Droid' },
  shell: { label: 'Shell' },
  // Workbench Pro: sandboxed agents (Docker / OrbStack)
  'sandbox-claude': { label: 'Claude Code (sandbox)' },
  'sandbox-codex': { label: 'Codex (sandbox)' },
  'sandbox-shell': { label: 'Shell (sandbox)' },
};

// Claude Code, Codex and Gemini always show (with an install hint); the other agents once they're installed.
// In a fixed order (AGENT_UI's, as Meridian lists them), not the info's: its keys come back sorted
// by name, so the list would reshuffle as agents are installed.
const agentKinds = () => ['claude', 'codex', 'gemini', ...Object.keys(AGENT_UI).filter((id) => S.info?.agents?.[id]?.extra && S.info.agents[id].installed)];

// Workbench Pro: events for workbench-pro.js and plugins ('project', 'file-open', 'file-save', 'info').
const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
const ACCESS_LABEL = { off: 'Off', read: 'Read only', ask: 'Ask before acting', full: 'Full control' };
// The agent access levels in words (as in Settings › AI).
const ACCESS_DETAIL = {
  off: 'Agents can’t see or touch the browser.',
  read: 'Agents can list tabs, read pages and take screenshots.',
  ask: 'Agents can also navigate, click and type — you confirm every action.',
  full: 'Agents act in the browser without asking. Only for agents you trust.',
};
// Claude Code's permission modes: the ones a session can be restarted in (`pick`), and the others
// its hooks may report.
const PERMISSION_MODES = {
  default: { label: 'Ask before acting', detail: 'It asks before it runs commands or changes files.', pick: true },
  acceptEdits: { label: 'Accept file edits', detail: 'It changes files without asking, and asks before running commands.', pick: true },
  auto: { label: 'Auto', detail: 'Claude Code decides what is safe to run; it asks about the rest.', pick: true },
  bypassPermissions: { label: 'Bypass: never ask', detail: 'It runs commands and changes files without asking.', pick: true, risky: true },
  plan: { label: 'Plan only', detail: 'It reads and plans, and changes nothing until you approve the plan.' },
  dontAsk: { label: 'Don’t ask', detail: 'It does only what is allowed in advance and skips the rest.' },
};

const S = {
  info: null,
  elsewhere: [],
  elsewhereAt: 0,
  project: null,          // { root, name, preview }
  showHidden: false,
  tree: new Map(),        // dir rel path -> { entries, open }
  selected: null,
  tabs: [],               // editor tabs: { path, model, savedVersion, mtimeMs, viewState, state: 'ok'|'deleted'|'conflict', special }
  activeTab: null,
  terms: [],              // { id, kind, title, xterm, fit, el, exited, browserTools }
  installs: new Map(),    // welcome screen: terminal id -> { kind, xterm, fit, el } of an install running there
  signIns: null,          // { claude: true|false|null, … } as last asked, with signInsAt
  activeTerm: null,
  monaco: null,
  editor: null,
  initReceived: false,
};

// ---------------------------------------------------------------- small UI helpers

function iconize(root = document) {
  for (const el of root.querySelectorAll('.ic-slot[data-icon]')) {
    if (!el.firstChild) el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 14);
  }
}

function toast(text, timeout = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, timeout);
}

function modal(html, onMount) {
  const overlay = $('#modal-overlay');
  $('#modal').className = '';
  $('#modal').innerHTML = html;
  overlay.hidden = false;
  const close = () => { overlay.hidden = true; $('#modal').innerHTML = ''; overlay.onmousedown = null; };
  overlay.onmousedown = (e) => { if (e.target === overlay) { close(); overlay.dispatchEvent(new Event('dismiss')); } };
  onMount($('#modal'), close);
}

function askText(title, value = '', hint = '') {
  return new Promise((resolve) => {
    modal(`<h3>${esc(title)}</h3>${hint ? `<p>${esc(hint)}</p>` : ''}<input id="ask" spellcheck="false" value="${esc(value)}">
      <div class="modal-actions"><button class="btn" data-a="cancel">Cancel</button><button class="btn accent" data-a="ok">OK</button></div>`, (m, close) => {
      const input = $('#ask', m);
      input.focus();
      // Select the name part (not the extension), like Finder.
      const dot = value.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : value.length);
      const done = (v) => { close(); resolve(v); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value.trim()); if (e.key === 'Escape') done(null); });
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a === 'ok' ? input.value.trim() : null); });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(null), { once: true });
    });
  });
}

// Where each agent sends your prompts and the project's files. Before the first start (once per
// Workbench, or never again after "Always start"), the person decides.
const AGENT_DESTINATION = {
  claude: 'Anthropic (Claude)', codex: 'OpenAI (Codex)', gemini: 'Google (Gemini)', copilot: 'GitHub (Copilot)',
  cursor: 'Anysphere (Cursor)', qwen: 'Alibaba (Qwen)', amp: 'Sourcegraph (Amp)', droid: 'Factory (Droid)',
  goose: 'the AI service Goose is set up with', opencode: 'the AI service OpenCode is set up with',
};
const agentConsentGiven = new Set();
async function agentConsent(kind) {
  const base = String(kind).replace(/^sandbox-/, '');
  const to = AGENT_DESTINATION[base];
  if (!to || agentConsentGiven.has(base)) return true;
  let state = '';
  try { state = typeof wb.aiConsent === 'function' ? await wb.aiConsent(base) : 'always'; } catch {}
  if (state === 'always') return true;
  const label = AGENT_UI[kind]?.label || base;
  return new Promise((resolve) => {
    modal(`<h3>${esc(label)} sends what you type and the project's files to ${esc(to)}</h3>
      <p>Nothing has been sent yet. Choose once: Meridian remembers it (Settings › AI).</p>
      <div class="modal-actions"><button class="btn" data-a="cancel">Cancel</button><button class="btn" data-a="always">Always start, don't ask</button><button class="btn accent" data-a="ok">Start</button></div>`, (m, close) => {
      setTimeout(() => $('[data-a="cancel"]', m).focus(), 0);
      const done = (a) => {
        close();
        if (a === 'ok' || a === 'always') agentConsentGiven.add(base);
        if (a === 'ok' || a === 'always') wb.setAiConsent?.(base, a === 'always' ? 'always' : 'once').catch(() => {});
        resolve(a === 'ok' || a === 'always');
      };
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a); });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') done('cancel'); });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(false), { once: true });
    });
  });
}

function confirmBox(title, detail, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    modal(`<h3>${esc(title)}</h3>${detail ? `<p>${esc(detail)}</p>` : ''}
      <div class="modal-actions"><button class="btn" data-a="cancel">Cancel</button><button class="btn ${danger ? 'danger' : 'accent'}" data-a="ok">${esc(okLabel)}</button></div>`, (m, close) => {
      setTimeout(() => $('[data-a="cancel"]', m).focus(), 0);
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) { close(); resolve(a === 'ok'); } });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); resolve(false); } });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(false), { once: true });
    });
  });
}

function popover(anchor, html, onMount) {
  const pop = $('#popover');
  pop.className = '';
  pop.innerHTML = html;
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = 320;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  pop.style.top = (r.bottom + 8) + 'px';
  const close = () => { pop.hidden = true; document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  onMount?.(pop, close);
  return close;
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Could not copy'));
}

function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;

// ---------------------------------------------------------------- project

async function refreshInfo() {
  try { S.info = await wb.info(); } catch (err) { console.error(err); return; }
  renderLauncher();
  renderBrowserTools();
  emit('info', S.info);
  return S.info;
}

async function pickProject() {
  try {
    const p = await wb.pickProject();
    if (p) await setProject(p);
  } catch (err) { toast(err.message); }
}

async function openRecent(path) {
  try { await setProject(await wb.openProject(path)); return S.project?.root === path; } catch (err) { toast(err.message); refreshInfo().then(renderWelcome); return false; }
}

// «Recent projects»: the folders the person used lately in Claude Code, Codex and their editors (read on this
// computer by the handler; [] when switched off in Settings), merged with the Workbench's own list, newest first.
async function loadElsewhere(force = false) {
  if (!force && S.elsewhereAt && Date.now() - S.elsewhereAt < 30_000) return S.elsewhere;
  S.elsewhereAt = Date.now();
  try { S.elsewhere = (await wb.recentProjects?.()) || []; } catch { S.elsewhere = []; }
  return S.elsewhere;
}

function mergedRecents(limit) {
  const by = new Map();
  for (const r of S.info?.recents || []) by.set(r.path, { ...r, used: r.openedAt || 0, sourceLabel: S.elsewhere?.length ? 'Workbench' : '', own: true });
  for (const e of S.elsewhere || []) {
    const cur = by.get(e.path);
    if (!cur) { by.set(e.path, { ...e }); continue; }
    cur.resume = e.resume; cur.branch = cur.branch || e.branch; cur.shown = e.shown;
    if (e.used > cur.used) { cur.used = e.used; cur.sourceLabel = e.sourceLabel; }
  }
  return [...by.values()].sort((a, b) => (b.used || 0) - (a.used || 0)).slice(0, limit);
}

// Open a recent project and pick up an agent session there: Claude Code's sessions, or Codex's own `codex resume` list.
async function resumeRecent(r) {
  if (!(await openRecent(r.path))) return;
  if (r.resume === 'codex') return launch('codex', { resume: true });
  return resumeClaude();
}

async function setProject(p, { reattach = false } = {}) {
  const switching = S.project && S.project.root !== p.root;
  if (switching) {
    if (S.tabs.some(isDirty) && !(await confirmBox('Discard unsaved changes?', 'Switching projects closes the open files.', 'Discard', true))) return;
    for (const t of [...S.tabs]) closeTab(t, { force: true });
  }
  S.project = p;
  S.savedSessions = null;
  S.tree.clear();
  S.selected = null;
  document.title = p.name;
  $('#project-name').textContent = p.name;
  $('#project-btn').title = p.root;
  $('#preview-url').value = p.preview || '';
  S.devServer = '';
  renderDevSite();
  $('#welcome').hidden = true;
  $('#main').hidden = false;
  wb.toHost({ type: 'project', root: p.root, name: p.name });
  // The tab's address names the project, so the tab reopens it after a restart (as a pinned hub does).
  try { const u = new URL(location.href); if (u.searchParams.get('project') !== p.root) { u.searchParams.set('project', p.root); history.replaceState(history.state, '', u.href); } } catch {}
  await loadDir('', true);
  renderTree();
  // (Also when none are open here: terminals that outlived a crash of the browser come back.)
  // One at a time: the project opened twice in a row (its tab reopening it, then a click) asked for
  // the terminals again while the session host's were still being attached, saw none, and started
  // every saved session a second time next to the running one.
  if (S.termsLoading?.root !== p.root) {
    const loading = { root: p.root };
    loading.done = (async () => {
      const alive = reattach || !S.terms.length ? await reattachTerminals() : S.terms.length;
      if (!alive) await restoreClaudeSessions(p.root);
    })().finally(() => { if (S.termsLoading === loading) S.termsLoading = null; });
    S.termsLoading = loading;
  }
  await S.termsLoading?.done;
  layoutTerminals();
  emit('project', p);
}

async function projectMenu() {
  await Promise.all([refreshInfo(), loadElsewhere()]);
  const recents = mergedRecents(9).filter((r) => r.path !== S.project?.root).slice(0, 8);
  const close = popover($('#project-btn'), `
    <h3>${esc(S.project?.name || 'Projects')}</h3>
    ${S.project ? `<p>${esc(S.project.root)}</p>` : ''}
    <div id="pop-recents"></div>
    <div class="row"><button class="btn small" data-a="reveal" ${S.project ? '' : 'disabled'}>${IS_MAC ? 'Show in Finder' : 'Show in folder'}</button><button class="btn small accent" data-a="open">Open folder…</button></div>`, (pop, closeIt) => {
    const list = $('#pop-recents', pop);
    for (const r of recents) list.appendChild(recentRow(r, () => { closeIt(); openRecent(r.path); }, false, () => { closeIt(); resumeRecent(r); }));
    pop.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'open') { closeIt(); pickProject(); }
      if (a === 'reveal') { closeIt(); wb.reveal(''); }
    });
  });
  return close;
}

function recentRow(r, onOpen, forgettable = true, onResume = null) {
  const b = document.createElement('button');
  b.className = 'recent';
  b.dataset.path = r.path;
  const canResume = r.resume === 'claude' || r.resume === 'codex';
  b.innerHTML = `<span class="ic-slot" data-icon="folder"></span><span class="name"></span>${r.branch ? '<span class="branch"><span class="ic-slot" data-icon="branch" data-size="11"></span><span class="branch-name"></span></span>' : ''}<span class="path"></span><span class="meta"></span><span class="acts">${canResume ? '<span class="btn small resume" role="button">Resume</span>' : ''}${forgettable ? '<span class="icon-btn small forget" title="Remove from list"><span class="ic-slot" data-icon="x" data-size="12"></span></span>' : ''}</span>`;
  $('.name', b).textContent = r.name;
  // (Marks keep "~/…" reading left to right in the right-to-left box that cuts long paths at their start.)
  $('.path', b).textContent = `\u200e${r.shown || r.path}\u200e`;
  b.title = r.path;
  if (r.branch) $('.branch-name', b).textContent = r.branch;
  $('.meta', b).textContent = [r.sourceLabel, r.used ? sessionWhen(r.used) : ''].filter(Boolean).join(' · ');
  const resume = $('.resume', b);
  if (resume) resume.title = r.resume === 'codex' ? 'Open it and pick up a Codex session' : 'Open it and pick up a Claude Code session';
  iconize(b);
  b.addEventListener('click', async (e) => {
    if (e.target.closest('.forget')) {
      e.stopPropagation();
      await wb.forgetRecent(r.path);
      await Promise.all([refreshInfo(), loadElsewhere(true)]); renderWelcome();
      return;
    }
    if (e.target.closest('.resume')) {
      e.stopPropagation();
      return onResume ? onResume() : resumeRecent(r);
    }
    onOpen();
  });
  return b;
}

function renderRecents() {
  const recents = $('#recents');
  recents.innerHTML = '';
  const list = mergedRecents(8);
  if (list.length) {
    recents.innerHTML = '<h2>Recent</h2>';
    for (const r of list) recents.appendChild(recentRow(r, () => openRecent(r.path)));
  }
}

function renderWelcome() {
  const info = S.info || {};
  $('#welcome').hidden = !!S.project;
  $('#main').hidden = !S.project;
  renderRecents();
  if (!S.project) loadElsewhere().then(() => { if (!S.project) renderRecents(); });
  const agents = $('#welcome-agents');
  agents.innerHTML = '<h2>Agents on this computer</h2><div class="agent-list"></div>';
  const list = agents.querySelector('.agent-list');
  for (const id of agentKinds()) {
    const a = info.agents?.[id];
    const row = document.createElement('div');
    row.className = 'agent-row';
    row.dataset.kind = id;
    row.innerHTML = `<span class="mark-wrap"></span><span class="label"></span><span class="state"></span>`;
    row.querySelector('.mark-wrap').appendChild(agentMark(id));
    row.querySelector('.label').textContent = AGENT_UI[id].label;
    const st = row.querySelector('.state');
    // Only what was really found: until the handler has looked, it says so. Missing: one button that
    // installs it (or, when its installer can't run here, opens its maker's install page).
    const running = [...S.installs.values()].some((x) => x.agent === id && !x.exited);
    if (!info.agents) st.textContent = 'Checking…';
    else if (a?.installed) { st.textContent = 'Installed'; st.classList.add('ok'); }
    else if (running) st.textContent = 'Installing…';
    else row.appendChild(installButton(id, 'btn small install-btn'));
    list.appendChild(row);
  }
  const err = $('#terminal-error');
  err.hidden = info.terminals !== false;
  err.textContent = info.terminals === false ? `Terminals are unavailable: ${info.terminalError || 'node-pty failed to load'}` : '';
}

// An agent's mark (agent-logos.js): its maker's where that may be shown, else a neutral tile.
// "install:gemini" (an install terminal) shows Gemini's.
function agentMark(kind, cls = 'mark') {
  const m = document.createElement('span');
  m.className = cls + ' brand';
  const id = String(kind).replace(/^install:/, '');
  m.dataset.kind = id;
  m.innerHTML = typeof agentLogoSvg === 'function' ? agentLogoSvg(id, 24) : '';
  return m;
}

// ---------------------------------------------------------------- launcher + browser-tools status

// The top bar's one agent control: the agent it starts (the last one picked) with its mark and name.
// A click opens the menu of agents: each with its state (ready, sign in, install), and whether the
// agents may use this browser, in words.
const PICK_KEY = 'meridian.workbench.agent';
function pickedAgent() {
  const kinds = [...agentKinds(), 'shell'];
  const ok = (k) => k === 'shell' || !!S.info?.agents?.[k]?.installed;
  let saved = null;
  try { saved = localStorage.getItem(PICK_KEY); } catch {}
  if (saved && kinds.includes(saved) && ok(saved)) return saved;
  return kinds.find((k) => k !== 'shell' && ok(k)) || 'claude';
}
function rememberAgent(kind) { try { localStorage.setItem(PICK_KEY, kind); } catch {} }

function renderLauncher() {
  const bar = $('#launcher');
  if (!bar) return;
  const kind = pickedAgent();
  const installed = kind === 'shell' || !!S.info?.agents?.[kind]?.installed;
  const b = document.createElement('button');
  b.id = 'agent-pick';
  b.className = 'launch agent-pick' + (installed ? '' : ' missing');
  b.setAttribute('aria-haspopup', 'menu');
  b.dataset.kind = kind;
  const label = document.createElement('span');
  label.className = 'pick-label';
  label.textContent = AGENT_UI[kind].label;
  const caret = document.createElement('span');
  caret.className = 'ic-slot caret';
  caret.dataset.icon = 'chevronDown';
  caret.dataset.size = '12';
  b.append(agentMark(kind), label, caret);
  b.title = 'Start an agent in this project';
  b.addEventListener('click', () => agentMenu(b));
  bar.replaceChildren(b);
  iconize(bar);
  // An open menu shows the news (a sign-in found, an install done).
  if (S.agentMenu && !$('#popover').hidden) S.agentMenu.redraw();
}

// Whether the installed agents are signed in, asked again after a minute (each asks its own CLI).
async function refreshSignIns(force = false) {
  if (typeof wb.agentSignIns !== 'function') return S.signIns;
  if (!force && S.signIns && Date.now() - S.signInsAt < 60_000) return S.signIns;
  try { S.signIns = await wb.agentSignIns(); S.signInsAt = Date.now(); } catch {}
  return S.signIns;
}

function agentState(kind) {
  if (kind === 'shell') return { ready: true, text: '' };
  const a = S.info?.agents?.[kind];
  if (!S.info?.agents) return { text: 'Checking…' };
  if (!a?.installed) return [...S.installs.values(), ...S.terms].some((x) => x.kind === `install:${kind}` && !x.exited)
    ? { text: 'Installing…' } : { install: true, text: a?.needs ? `Needs ${a.needs.replace(/ \(.*\)$/, '')}` : 'Not installed' };
  const signed = S.signIns?.[kind];
  if (signed === false) return { signIn: true, text: 'Not signed in' };
  return { ready: true, text: signed === true ? 'Ready' : '' };
}

// `from` 'chats': opened by Chats «+», with the «Own copy of the project» switch (chat-copy.js).
function agentMenu(anchor, from = '') {
  if (S.agentMenu && !$('#popover').hidden) { S.agentMenu.close(); return; }
  const close = popover(anchor, '<div class="agent-menu" role="menu" aria-label="Agents"><div class="am-list"></div><div class="am-plugins"></div><div class="am-access"></div></div>', (pop, done) => {
    pop.classList.add('agent-pop');
    pop.dataset.from = from;
    // A redraw while a row is pressed waits for the click: rows built anew under the pointer would
    // take the release, and the click would reach neither.
    let pressed = false, waiting = false;
    const menu = $('.agent-menu', pop);
    menu.addEventListener('pointerdown', () => { pressed = true; }, true);
    menu.addEventListener('pointerup', () => {
      pressed = false;
      if (waiting) { waiting = false; setTimeout(() => { if (!pop.hidden) drawAgentMenu(pop, done); }); }
    }, true);
    const redraw = () => { if (pressed) waiting = true; else drawAgentMenu(pop, done); };
    S.agentMenu = { close: done, redraw };
    redraw();
    refreshSignIns().then(() => { if (!pop.hidden) redraw(); });
  });
  return close;
}

function drawAgentMenu(pop, close) {
  const list = $('.am-list', pop);
  const picked = pickedAgent();
  // Redrawn when the sign-ins come back: when nothing its rows show changed, they stay as they are, so
  // a click that is under way (pressed on a row, not yet released) still reaches that row. The rest
  // of the menu (the copy switch, plugins, access) is drawn every time.
  const kinds = [...agentKinds(), 'shell'];
  const shown = JSON.stringify([picked, S.info?.agentAccess || 'off', typeof proLauncherExtras === 'function',
    kinds.map((k) => [k, agentState(k), !!S.info?.agents?.[k]?.mcp])]);
  const same = list.dataset.shown === shown;
  list.dataset.shown = shown;
  if (!same) list.replaceChildren();
  for (const kind of same ? [] : kinds) {
    const a = S.info?.agents?.[kind];
    const st = agentState(kind);
    const row = document.createElement('div');
    row.className = 'am-row' + (st.ready ? '' : ' off') + (kind === picked ? ' picked' : '');
    row.dataset.kind = kind;
    const main = document.createElement('button');
    main.className = 'am-main';
    main.setAttribute('role', 'menuitem');
    const text = document.createElement('span');
    text.className = 'am-text';
    const name = document.createElement('span');
    name.className = 'am-name';
    name.textContent = AGENT_UI[kind].label;
    const sub = document.createElement('span');
    sub.className = 'am-sub' + (st.ready && st.text ? ' ok' : '');
    // Which of them can use this browser (when that's on), in words: no icon to decode.
    const browser = st.ready && a?.mcp && (S.info?.agentAccess || 'off') !== 'off';
    sub.textContent = [st.text, browser ? 'uses this browser' : ''].filter(Boolean).join(' · ');
    text.append(name, sub);
    main.append(agentMark(kind), text);
    if (st.ready) {
      main.title = kind === 'shell' ? 'Open a shell in the project' : `Start ${AGENT_UI[kind].label} in the project`;
      main.addEventListener('click', () => {
        const copy = typeof copyWanted === 'function' && copyWanted(pop);
        close(); rememberAgent(kind); renderLauncher(); launch(kind, copy ? { copy: true } : {});
      });
    } else {
      main.disabled = !st.signIn;
      if (st.signIn) main.addEventListener('click', () => { close(); rememberAgent(kind); renderLauncher(); signInAgent(kind); });
    }
    row.appendChild(main);
    if (st.install) row.appendChild(installButton(kind, 'btn small am-act', () => close()));
    if (st.signIn) {
      const b = document.createElement('button');
      b.className = 'btn small am-act';
      b.textContent = 'Sign in';
      b.title = `${AGENT_UI[kind].label} opens in a terminal here and asks you to sign in`;
      b.addEventListener('click', () => { close(); rememberAgent(kind); renderLauncher(); signInAgent(kind); });
      row.appendChild(b);
    }
    if (kind === 'claude' && st.ready) {
      const b = document.createElement('button');
      b.className = 'icon-btn am-resume';
      b.title = 'Resume a recent Claude Code session';
      b.setAttribute('aria-label', b.title);
      b.innerHTML = '<span class="ic-slot" data-icon="history" data-size="14"></span>';
      b.addEventListener('click', () => { close(); resumeClaude(); });
      row.appendChild(b);
    }
    list.appendChild(row);
  }
  if (typeof copyMenuSwitch === 'function') copyMenuSwitch(pop);
  // Workbench Pro: plugin launchers, in the same menu.
  const plugins = $('.am-plugins', pop);
  plugins.replaceChildren();
  if (typeof proLauncherExtras === 'function') proLauncherExtras(plugins);
  for (const b of plugins.querySelectorAll('button')) b.addEventListener('click', () => close());
  plugins.hidden = !plugins.children.length;
  drawAccess($('.am-access', pop));
  iconize(pop);
}

// The agents' access to this browser as a switch in words (it was a globe next to the agent).
function drawAccess(box) {
  const access = S.info?.agentAccess || 'off';
  const on = access !== 'off';
  box.innerHTML = `<label class="am-switch"><span class="am-text"><span class="am-name">Agents can use this browser</span>
    <span class="am-sub"></span></span><span class="switch"><input type="checkbox" id="agent-access"${on ? ' checked' : ''}><span></span></span></label>`;
  $('.am-sub', box).textContent = on ? `${ACCESS_LABEL[access]}: ${ACCESS_DETAIL[access].replace(/^Agents /, 'they ')}` : 'Off: agents started here can’t see or touch your tabs.';
  const more = document.createElement('button');
  more.className = 'link am-settings';
  more.textContent = 'More in Settings › AI';
  more.addEventListener('click', () => wb.toHost({ type: 'settings-ai' }));
  box.appendChild(more);
  $('#agent-access', box).addEventListener('change', async (e) => {
    wb.toHost({ type: 'agent-access', on: e.target.checked });
    // The pref is the truth: read it back.
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 80));
      const info = await wb.info().catch(() => null);
      if (info && (info.agentAccess !== 'off') === e.target.checked) { S.info = info; break; }
    }
    renderBrowserTools();
    drawAccess(box);
    if (S.agentMenu) S.agentMenu.redraw();
  });
}

// Sign in: the agent itself in a terminal; it asks for the sign-in on its first screen.
async function signInAgent(kind) {
  const t = await launch(kind);
  if (t) toast(`Sign in to ${AGENT_UI[kind].label} in its terminal`, 4000);
  S.signIns = null;
}

// The Install button (the welcome screen's list, the agent menu): the agent's own install command in a
// terminal you watch, then it looks again. No npm here: its maker's install page instead.
function installButton(kind, className, before) {
  const a = S.info?.agents?.[kind] || {};
  const b = document.createElement('button');
  b.className = className;
  b.dataset.install = kind;
  b.textContent = a.needs ? 'Install…' : 'Install';
  b.title = a.needs ? `${AGENT_UI[kind].label}’s installer needs ${a.needs}, which isn’t on this computer: opens its install page`
    : `Runs ${a.install || 'its installer'} in a terminal here`;
  b.addEventListener('click', (e) => { e.stopPropagation(); before?.(); installAgent(kind); });
  return b;
}

async function installAgent(kind) {
  const a = S.info?.agents?.[kind] || {};
  const label = AGENT_UI[kind]?.label || kind;
  if (a.needs || !a.install) {
    if (a.page) wb.toHost({ type: 'link', url: a.page });
    toast(a.needs ? `${label} needs ${a.needs} first: its install page is open` : `${label}’s install page is open`, 5000);
    return null;
  }
  if (S.info?.terminals === false) { toast(`Terminals are unavailable: ${S.info.terminalError || ''}`, 5000); return null; }
  // A project open: a Workbench terminal tab. The welcome screen: a terminal under its list.
  if (S.project) {
    $('#term-area').classList.remove('collapsed');
    let info;
    try {
      const dims = estimateDims($('#term-host'));
      info = await wb.ptyCreate({ kind: `install:${kind}`, cols: dims.cols, rows: dims.rows });
    } catch (err) { toast(String(err.message || err), 5000); return null; }
    const t = mountTerm(info);
    activateTerm(t);
    renderLauncher();
    return t;
  }
  const box = $('#welcome-install');
  box.hidden = false;
  box.replaceChildren();
  const head = document.createElement('div');
  head.className = 'install-head';
  const title = document.createElement('span');
  title.className = 'install-title';
  title.textContent = `Installing ${label}…`;
  const state = document.createElement('span');
  state.className = 'install-state';
  head.append(agentMark(kind), title, state);
  const el = document.createElement('div');
  el.className = 'install-term';
  box.append(head, el);
  const { xterm, fit } = newXterm();
  xterm.open(el);
  try { fit.fit(); } catch {}
  let info;
  try {
    info = await wb.ptyCreate({ kind: `install:${kind}`, cols: xterm.cols || 80, rows: xterm.rows || 12 });
  } catch (err) {
    title.textContent = `${label} couldn’t be installed`;
    state.textContent = String(err.message || err);
    return null;
  }
  const run = { id: info.id, kind: `install:${kind}`, agent: kind, xterm, fit, el, titleEl: title, stateEl: state, exited: null };
  xterm.onData((data) => { if (!run.exited) wb.ptyWrite(run.id, data); });
  S.installs.set(info.id, run);
  renderWelcome();
  return run;
}

// An install terminal ended: look again, say how it went.
async function installEnded(run, code) {
  run.exited = { code };
  const label = AGENT_UI[run.agent]?.label || run.agent;
  const info = await refreshInfo();
  const ok = !!info?.agents?.[run.agent]?.installed;
  if (run.titleEl) {
    run.titleEl.textContent = ok ? `${label} is installed` : `${label} isn’t installed yet`;
    run.stateEl.textContent = ok ? '' : code ? `the installer stopped with code ${code}` : 'it isn’t on the PATH yet';
    run.stateEl.className = 'install-state' + (ok ? ' ok' : ' bad');
  }
  toast(ok ? `${label} is installed` : `${label} isn’t installed: see the terminal`, 4000);
  if (!S.project) renderWelcome();
  else renderTermStart?.();
}

function renderBrowserTools() {
  const el = $('#browser-tools');
  const access = S.info?.agentAccess || 'off';
  el.className = `status-chip ${access}`;
  $('.label', el).textContent = access === 'off' ? 'Browser tools off for agents' : `Browser tools: ${ACCESS_LABEL[access] || access}`;
  el.title = 'Claude Code and Codex started from this workbench get Meridian’s browser tools (MCP) for that session only.\n' +
    'They follow the agent access level in Meridian → Settings → AI' + (access === 'off' ? ' — currently off, so they can’t see the browser.' : '.');
}

// ---------------------------------------------------------------- file tree

async function loadDir(rel, open = S.tree.get(rel)?.open ?? false) {
  try {
    const res = await wb.list(rel, { showHidden: S.showHidden });
    S.tree.set(rel, { entries: res.entries, truncated: res.truncated, open });
  } catch (err) {
    S.tree.set(rel, { entries: [], error: err.message, open });
  }
}

function renderTree() {
  const host = $('#tree');
  const frag = document.createDocumentFragment();
  const walk = (rel, depth) => {
    const dir = S.tree.get(rel);
    if (!dir) return;
    if (dir.error) frag.appendChild(note(dir.error, depth));
    for (const e of dir.entries) {
      const row = document.createElement('div');
      const isDir = e.type === 'dir' && !e.outside;
      const sub = S.tree.get(e.path);
      const open = isDir && sub?.open;
      row.className = `node ${isDir ? 'dir' : 'file'}${open ? ' open' : ''}${e.hidden ? ' hidden-entry' : ''}${e.outside ? ' outside' : ''}${S.selected === e.path ? ' selected' : ''}`;
      row.style.setProperty('--depth', depth);
      row.dataset.path = e.path;
      row.dataset.type = isDir ? 'dir' : e.outside ? 'outside' : e.type;
      row.setAttribute('role', 'treeitem');
      row.innerHTML = `<span class="twisty">${isDir ? icon('forward', 12) : ''}</span><span class="kind">${icon(isDir ? 'folder' : 'file', 14)}</span><span class="label"></span>`;
      $('.label', row).textContent = e.name;
      if (e.outside) row.title = 'Symlink to a location outside the project — not opened';
      else if (e.link) row.title = 'Symlink';
      const tab = S.tabs.find((t) => t.path === e.path);
      if (tab && isDirty(tab)) row.insertAdjacentHTML('beforeend', '<span class="dirty-dot"></span>');
      if (!isDir && typeof chatTreeMark === 'function') chatTreeMark(row, e.path);
      frag.appendChild(row);
      if (open) {
        walk(e.path, depth + 1);
        if (!S.tree.get(e.path).entries.length && !S.tree.get(e.path).error) frag.appendChild(note('Empty folder', depth + 1));
      }
    }
    if (dir.truncated) frag.appendChild(note('Too many entries — only the first 5000 are shown', depth));
  };
  walk('', 0);
  host.replaceChildren(frag);
}

function note(text, depth) {
  const n = document.createElement('div');
  n.className = 'tree-note';
  n.style.setProperty('--depth', depth);
  n.textContent = text;
  return n;
}

async function toggleDir(rel) {
  const d = S.tree.get(rel);
  if (d?.open) { d.open = false; renderTree(); return; }
  await loadDir(rel, true);
  renderTree();
}

function selectNode(rel) {
  S.selected = rel;
  for (const n of document.querySelectorAll('.node.selected')) n.classList.remove('selected');
  const row = [...document.querySelectorAll('.node')].find((n) => n.dataset.path === rel);
  row?.classList.add('selected');
  row?.scrollIntoView({ block: 'nearest' });
}

function initTree() {
  const tree = $('#tree');
  tree.addEventListener('click', (e) => {
    const row = e.target.closest('.node');
    if (!row) return;
    selectNode(row.dataset.path);
    if (row.dataset.type === 'dir') toggleDir(row.dataset.path);
    else if (row.dataset.type === 'file') openFile(row.dataset.path, { preview: true });
  });
  tree.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.node');
    if (row?.dataset.type === 'file') openFile(row.dataset.path, { focus: true });
  });
  tree.addEventListener('keydown', (e) => {
    const rows = [...tree.querySelectorAll('.node')];
    const i = rows.findIndex((r) => r.dataset.path === S.selected);
    const cur = rows[i];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) selectNode(next.dataset.path);
    } else if (e.key === 'ArrowRight' && cur?.dataset.type === 'dir' && !S.tree.get(cur.dataset.path)?.open) toggleDir(cur.dataset.path);
    else if (e.key === 'ArrowLeft' && cur) {
      if (cur.dataset.type === 'dir' && S.tree.get(cur.dataset.path)?.open) toggleDir(cur.dataset.path);
      else if (dirname(cur.dataset.path)) selectNode(dirname(cur.dataset.path));
    } else if (e.key === 'Enter' && cur) {
      if (cur.dataset.type === 'dir') toggleDir(cur.dataset.path); else if (cur.dataset.type === 'file') openFile(cur.dataset.path, { focus: true });
    } else if ((e.key === 'Backspace' && (IS_MAC ? e.metaKey : true)) || e.key === 'Delete') {
      if (cur) deleteEntry(cur.dataset.path, cur.dataset.type === 'dir');
    }
  });
  tree.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    const row = e.target.closest('.node');
    const rel = row?.dataset.path || '';
    const isDir = !row || row.dataset.type === 'dir';
    if (row) selectNode(rel);
    const base = isDir ? rel : dirname(rel);
    const items = [
      { id: 'new-file', label: 'New File…' },
      { id: 'new-dir', label: 'New Folder…' },
      { type: 'separator' },
      ...(row ? [{ id: 'rename', label: 'Rename…' }, { id: 'delete', label: 'Move to Trash' }, { type: 'separator' }] : []),
      { id: 'copy-path', label: 'Copy Path' },
      { id: 'copy-rel', label: 'Copy Relative Path', enabled: !!row },
      { id: 'reveal', label: IS_MAC ? 'Reveal in Finder' : 'Show in Folder' },
    ];
    const choice = await wb.menu(items);
    if (choice === 'new-file') createEntry(base, 'file');
    if (choice === 'new-dir') createEntry(base, 'dir');
    if (choice === 'rename') renameEntry(rel);
    if (choice === 'delete') deleteEntry(rel, isDir);
    if (choice === 'copy-path') copyText(S.project.root + (rel ? '/' + rel : ''));
    if (choice === 'copy-rel') copyText(rel);
    if (choice === 'reveal') wb.reveal(rel);
  });
  $('#tree-new-file').addEventListener('click', () => {
    const sel = S.selected && [...document.querySelectorAll('.node')].find((n) => n.dataset.path === S.selected);
    createEntry(sel ? (sel.dataset.type === 'dir' ? S.selected : dirname(S.selected)) : '', 'file');
  });
  $('#tree-hidden').addEventListener('click', async () => {
    S.showHidden = !S.showHidden;
    $('#tree-hidden').classList.toggle('on', S.showHidden);
    $('#tree-hidden').title = S.showHidden ? 'Hide .git and node_modules' : 'Show hidden folders (.git, node_modules)';
    await refreshTree();
  });
  $('#tree-refresh').addEventListener('click', () => refreshTree());
}

async function refreshTree(dirs = null) {
  const targets = dirs || [...S.tree.keys()];
  await Promise.all(targets.filter((d) => S.tree.has(d) && (d === '' || S.tree.get(d).open)).map((d) => loadDir(d)));
  renderTree();
}

function validName(name) {
  return name && !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..' && !name.includes('\0');
}

async function createEntry(dir, kind) {
  const name = await askText(kind === 'dir' ? 'New folder' : 'New file', '', dir ? `In ${dir}/` : 'In the project root');
  if (!name) return;
  // Allow "src/utils/new.js" style paths for files: create intermediate folders one by one.
  const parts = name.split('/').filter(Boolean);
  if (!parts.length || !parts.every(validName)) return toast('Invalid name');
  try {
    let cur = dir;
    for (let i = 0; i < parts.length - 1; i++) {
      cur = joinPath(cur, parts[i]);
      const st = await wb.stat(cur);
      if (!st.exists) await wb.create(cur, 'dir');
      await loadDir(dirname(cur), true);
      S.tree.set(cur, { ...(S.tree.get(cur) || { entries: [] }), open: true });
    }
    const rel = joinPath(cur, parts[parts.length - 1]);
    await wb.create(rel, kind);
    if (dir) S.tree.set(dir, { ...(S.tree.get(dir) || { entries: [] }), open: true });
    await refreshTree([...new Set(['', dir, dirname(rel)])]);
    selectNode(rel);
    if (kind === 'file') openFile(rel, { focus: true });
  } catch (err) { toast(err.message); }
}

async function renameEntry(rel) {
  const name = await askText('Rename', basename(rel));
  if (!name || name === basename(rel)) return;
  if (!validName(name)) return toast('Invalid name');
  const to = joinPath(dirname(rel), name);
  try {
    await wb.rename(rel, to);
    for (const t of S.tabs) {
      if (t.path === rel || t.path.startsWith(rel + '/')) retargetTab(t, to + t.path.slice(rel.length));
    }
    await refreshTree([dirname(rel)]);
    selectNode(to);
  } catch (err) { toast(err.message); }
}

async function deleteEntry(rel, isDir) {
  if (!(await confirmBox(`Move “${basename(rel)}” to the Trash?`, isDir ? 'The folder and everything in it can be restored from the Trash.' : 'You can restore it from the Trash.', 'Move to Trash', true))) return;
  try {
    await wb.remove(rel);
    for (const t of [...S.tabs]) if (t.path === rel || t.path.startsWith(rel + '/')) closeTab(t, { force: true });
    await refreshTree([dirname(rel)]);
  } catch (err) { toast(err.message); }
}

// ---------------------------------------------------------------- Monaco

let monacoReady = null;
function loadMonaco() {
  if (monacoReady) return monacoReady;
  monacoReady = new Promise((resolve, reject) => {
    // eslint-disable-next-line no-undef
    require.config({ paths: { vs: '/vendor/monaco/vs' } });
    // eslint-disable-next-line no-undef
    require(['vs/editor/editor.main'], () => resolve(window.monaco), reject);
  }).then((monaco) => {
    S.monaco = monaco;
    defineThemes();
    S.editor = monaco.editor.create($('#editor-host'), {
      model: null,
      automaticLayout: true,
      theme: editorThemeName(),
      fontFamily: cssVar('--mono'),
      fontSize: 13,
      lineHeight: 20,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      padding: { top: 10 },
      renderLineHighlight: 'all',
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: 'active' },
      tabSize: 2,
      fixedOverflowWidgets: true,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
    });
    S.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveActive());
    S.editor.onDidChangeCursorPosition((e) => { $('#status-pos').textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`; });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { defineThemes(); monaco.editor.setTheme(editorThemeName()); });
    emit('editor-ready', S.editor);
    return monaco;
  });
  monacoReady.catch((err) => { console.error('Monaco failed to load', err); toast('The editor failed to load'); });
  return monacoReady;
}

// Workbench Pro: settings.json may pin a theme ('light' | 'dark' | 'hc-black' | 'hc-light'); default follows the system.
function editorThemeName() {
  const t = typeof proEditorTheme === 'function' ? proEditorTheme() : 'auto';
  if (t === 'light') return 'meridian-light';
  if (t === 'dark') return 'meridian-dark';
  if (t === 'hc-black' || t === 'hc-light') return t;
  return dark() ? 'meridian-dark' : 'meridian-light';
}

function defineThemes() {
  const m = S.monaco;
  if (!m) return;
  const space = (cssVar('--space') || '#8a8fe0').replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
  const hex = /^#[0-9a-f]{6}$/i.test(space) ? space : '#8a8fe0';
  m.editor.defineTheme('meridian-light', { base: 'vs', inherit: true, rules: [], colors: {
    'editor.background': '#ffffff', 'editorCursor.foreground': hex, 'editor.selectionBackground': hex + '40',
    'editor.lineHighlightBackground': '#00000006', 'editor.lineHighlightBorder': '#00000000', 'editorLineNumber.activeForeground': hex,
    'focusBorder': hex + '80', 'editorGutter.background': '#ffffff',
  } });
  m.editor.defineTheme('meridian-dark', { base: 'vs-dark', inherit: true, rules: [], colors: {
    'editor.background': '#1f1f24', 'editorCursor.foreground': hex, 'editor.selectionBackground': hex + '55',
    'editor.lineHighlightBackground': '#ffffff08', 'editor.lineHighlightBorder': '#00000000', 'editorLineNumber.activeForeground': hex,
    'focusBorder': hex + '80', 'editorGutter.background': '#1f1f24',
  } });
}

function applySpace(color) {
  if (!/^#[0-9a-f]{3,8}$/i.test(color || '')) return;
  document.documentElement.style.setProperty('--space', color);
  if (S.monaco) { defineThemes(); S.monaco.editor.setTheme(editorThemeName()); }
  for (const t of S.terms) t.xterm.options.theme = termTheme();
}

// ---------------------------------------------------------------- editor tabs

const isDirty = (t) => !!t.model && t.model.getAlternativeVersionId() !== t.savedVersion;

async function openFile(rel, { preview = false, focus = false } = {}) {
  let tab = S.tabs.find((t) => t.path === rel);
  if (tab) { activateTab(tab, focus); return tab; }
  let file;
  try { file = await wb.read(rel); } catch (err) { toast(err.message); return null; }
  tab = { path: rel, model: null, savedVersion: 0, mtimeMs: file.mtimeMs, viewState: null, state: 'ok', special: null };
  if (file.tooLarge) tab.special = `This file is too large to open here (${(file.size / 1048576).toFixed(1)} MB).`;
  else if (file.binary) tab.special = 'This looks like a binary file.';
  else {
    const monaco = await loadMonaco();
    const uri = monaco.Uri.from({ scheme: 'file', path: '/' + rel });
    monaco.editor.getModel(uri)?.dispose();
    tab.model = monaco.editor.createModel(file.content, undefined, uri);
    tab.savedVersion = tab.model.getAlternativeVersionId();
    tab.model.onDidChangeContent(() => { renderTabs(); markTreeDirty(); });
  }
  emit('file-open', rel);
  // Single-click "preview" replaces a clean, untouched preview tab, like VS Code.
  const prev = S.tabs.find((t) => t.preview && !isDirty(t));
  tab.preview = preview;
  if (preview && prev) { const i = S.tabs.indexOf(prev); disposeTab(prev); S.tabs.splice(i, 1, tab); }
  else S.tabs.push(tab);
  activateTab(tab, focus);
  return tab;
}

function activateTab(tab, focus = false) {
  if (S.activeTab && S.activeTab !== tab && S.editor && S.activeTab.model) S.activeTab.viewState = S.editor.saveViewState();
  S.activeTab = tab;
  if (tab && focus) tab.preview = false;
  const placeholder = $('#editor-placeholder');
  if (tab?.model && S.editor) {
    S.editor.setModel(tab.model);
    if (tab.viewState) S.editor.restoreViewState(tab.viewState);
    if (focus) S.editor.focus();
    placeholder.hidden = true;
  } else {
    S.editor?.setModel(null);
    placeholder.hidden = !tab?.special;
    placeholder.textContent = tab?.special || '';
  }
  $('#editor-empty').hidden = !!tab;
  $('#status-file').textContent = tab ? tab.path : '';
  if (!tab) $('#status-pos').textContent = '';
  if (tab) selectNode(tab.path);
  renderTabs();
  renderBanner();
  if (typeof chatEditorBar === 'function') chatEditorBar();
}

function renderTabs() {
  const bar = $('#editor-tabs');
  bar.replaceChildren(...S.tabs.map((t) => {
    const el = document.createElement('div');
    el.className = `etab wb-editor-tab${t === S.activeTab ? ' active' : ''}${isDirty(t) ? ' dirty' : ''}${t.state === 'deleted' ? ' deleted' : ''}`;
    el.setAttribute('role', 'tab');
    el.title = t.path + (t.state === 'deleted' ? ' (deleted on disk)' : '');
    el.innerHTML = `<span class="name"></span>${dupName(t) ? '<span class="hint"></span>' : ''}<button class="tab-close" title="Close">${icon('x', 12)}</button>`;
    const name = $('.name', el);
    name.textContent = basename(t.path);
    if (t.preview) name.style.fontStyle = 'italic';
    if (dupName(t)) $('.hint', el).textContent = dirname(t.path);
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t); } });
    el.addEventListener('click', (e) => { if (e.target.closest('.tab-close')) closeTab(t); else activateTab(t, true); });
    el.addEventListener('dblclick', () => { t.preview = false; renderTabs(); });
    return el;
  }));
  bar.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const dupName = (t) => S.tabs.some((o) => o !== t && basename(o.path) === basename(t.path));

let treeDirtyTimer = null;
function markTreeDirty() { clearTimeout(treeDirtyTimer); treeDirtyTimer = setTimeout(renderTree, 200); }

async function closeTab(tab, { force = false } = {}) {
  if (!force && isDirty(tab)) {
    if (!(await confirmBox(`Close “${basename(tab.path)}” without saving?`, 'Your changes will be lost.', 'Don’t save', true))) return;
  }
  const i = S.tabs.indexOf(tab);
  if (i < 0) return;
  S.tabs.splice(i, 1);
  disposeTab(tab);
  if (S.activeTab === tab) activateTab(S.tabs[Math.min(i, S.tabs.length - 1)] || null);
  else renderTabs();
  renderTree();
}

function disposeTab(tab) { tab.model?.dispose(); tab.model = null; }

function retargetTab(tab, to) {
  if (!tab.model || !S.monaco) { tab.path = to; return; }
  const value = tab.model.getValue();
  const dirty = isDirty(tab);
  const wasActive = S.activeTab === tab;
  tab.model.dispose();
  tab.path = to;
  tab.model = S.monaco.editor.createModel(value, undefined, S.monaco.Uri.from({ scheme: 'file', path: '/' + to }));
  tab.savedVersion = dirty ? -1 : tab.model.getAlternativeVersionId();
  tab.model.onDidChangeContent(() => { renderTabs(); markTreeDirty(); });
  if (wasActive) activateTab(tab); else renderTabs();
}

async function saveActive() {
  const tab = S.activeTab;
  if (!tab?.model) return;
  // Someone (an agent?) changed the file since we loaded it: don't silently overwrite.
  const st = await wb.stat(tab.path).catch(() => ({ exists: false }));
  if (st.exists && st.mtimeMs !== tab.mtimeMs && tab.state !== 'ok-overwrite') {
    if (!(await confirmBox(`“${basename(tab.path)}” changed on disk`, 'It was modified outside the editor after you opened it. Overwrite it with your version?', 'Overwrite', true))) return;
  }
  try {
    const version = tab.model.getAlternativeVersionId();
    const res = await wb.write(tab.path, tab.model.getValue());
    tab.mtimeMs = res.mtimeMs;
    tab.savedVersion = version;
    tab.state = 'ok';
    tab.preview = false;
    renderTabs(); renderBanner(); renderTree();
    emit('file-save', tab.path);
  } catch (err) { toast(`Couldn’t save: ${err.message}`, 4000); }
}

// ---------------------------------------------------------------- external changes

function renderBanner() {
  const banner = $('#editor-banner');
  const t = S.activeTab;
  if (!t || (t.state !== 'conflict' && t.state !== 'deleted')) { banner.hidden = true; return; }
  banner.hidden = false;
  banner.innerHTML = t.state === 'deleted'
    ? `<span class="msg">This file was deleted on disk. Save to recreate it.</span><button class="btn small" data-a="close">Close</button>`
    : `<span class="msg">This file changed on disk while you have unsaved edits.</span><button class="btn small" data-a="reload">Load disk version</button><button class="btn small" data-a="keep">Keep mine</button>`;
  banner.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') closeTab(t, { force: true });
    if (a === 'reload') { await reloadFromDisk(t, { force: true }); }
    if (a === 'keep') { t.state = 'ok-overwrite'; renderBanner(); }
  };
}

async function reloadFromDisk(tab, { force = false } = {}) {
  let file;
  try { file = await wb.read(tab.path); } catch { tab.state = 'deleted'; renderTabs(); renderBanner(); return; }
  if (!tab.model || file.content === undefined) { tab.mtimeMs = file.mtimeMs; return; }
  if (isDirty(tab) && !force) { tab.state = 'conflict'; tab.pendingMtime = file.mtimeMs; renderTabs(); renderBanner(); return; }
  if (tab.model.getValue() !== file.content) {
    // Replace as one undoable edit, keeping the cursor where it was.
    const sel = S.activeTab === tab ? S.editor.getSelections() : null;
    tab.model.pushEditOperations([], [{ range: tab.model.getFullModelRange(), text: file.content }], () => sel);
    tab.model.pushStackElement();
    if (sel) S.editor.setSelections(sel);
  }
  tab.savedVersion = tab.model.getAlternativeVersionId();
  tab.mtimeMs = file.mtimeMs;
  tab.state = 'ok';
  renderTabs(); renderBanner(); renderTree();
}

async function onFsChange({ paths }) {
  if (!S.project) return;
  const all = paths.includes('');
  // Folder listings: refresh every loaded folder that contains a changed path.
  const dirs = new Set();
  for (const p of paths) { dirs.add(dirname(p)); if (S.tree.has(p)) dirs.add(p); }
  await refreshTree(all ? null : [...dirs].filter((d) => S.tree.has(d)));
  // Open files: compare modification times.
  for (const tab of [...S.tabs]) {
    if (!all && !paths.some((p) => p === tab.path || tab.path.startsWith(p + '/'))) continue;
    const st = await wb.stat(tab.path).catch(() => ({ exists: false }));
    if (!st.exists) { if (tab.state !== 'deleted') { tab.state = 'deleted'; renderTabs(); renderBanner(); } continue; }
    if (tab.state === 'deleted') tab.state = 'ok';
    if (st.mtimeMs !== tab.mtimeMs && st.mtimeMs !== tab.pendingMtime) await reloadFromDisk(tab);
  }
}

// ---------------------------------------------------------------- terminals

function termTheme() {
  const d = dark();
  return {
    background: d ? '#1f1f24' : '#ffffff',
    foreground: d ? '#ececf1' : '#1d1d22',
    cursor: cssVar('--space') || '#8a8fe0',
    cursorAccent: d ? '#1f1f24' : '#ffffff',
    selectionBackground: (cssVar('--space') || '#8a8fe0') + '55',
    black: d ? '#3a3a44' : '#1d1d22', brightBlack: d ? '#6b6b78' : '#6b6b78',
    red: '#e5484d', green: '#30a46c', yellow: d ? '#f5d90a' : '#ad8a00', blue: '#3e63dd', magenta: '#8e4ec6', cyan: '#0f9cb8',
    white: d ? '#d0d0d8' : '#c8c8d0', brightWhite: '#ffffff',
  };
}

// What a Mac editing key sends to the program in a terminal (null: xterm's own).
function macEditKey(e) {
  if (e.altKey === e.metaKey) return null;  // one of ⌥ or ⌘, not both
  const alt = e.altKey;
  switch (e.key) {
    case 'ArrowLeft': return alt ? '\x1bb' : '\x01';   // ESC b back a word / ^A line start
    case 'ArrowRight': return alt ? '\x1bf' : '\x05';  // ESC f forward a word / ^E line end
    case 'Backspace': return alt ? '\x1b\x7f' : '\x15'; // ESC ⌫ the word before / ^U the line before
    case 'Delete': return alt ? '\x1bd' : null;        // fn⌥⌫: ESC d the word after
    default: return null;
  }
}

function newXterm() {
  // eslint-disable-next-line no-undef
  const ts = typeof proTerminalOptions === 'function' ? proTerminalOptions() : {}; // Workbench Pro: settings.json
  const xterm = new Terminal({
    fontFamily: ts.fontFamily || cssVar('--mono'),
    fontSize: ts.fontSize || 12.5,
    lineHeight: ts.lineHeight || 1.15,
    cursorBlink: true,
    allowTransparency: false,
    scrollback: 10000,
    macOptionIsMeta: false,
    theme: termTheme(),
    allowProposedApi: true, // term.unicode (the width table below)
    // Marks of your messages over the scroll bar (chat-prompts.js).
    overviewRuler: { width: 8 },
  });
  // eslint-disable-next-line no-undef
  const fit = new FitAddon.FitAddon();
  xterm.loadAddon(fit);
  // Character widths as Claude Code and today's terminals count them (Unicode 15, whole grapheme
  // clusters): ✅ 🔧 ⚙️ 🇬🇪 👍🏽 take two columns. xterm's own table (Unicode 6) gives many of them
  // one, so the cursor ran a column behind the program and the next letter landed on the emoji.
  if (typeof UnicodeGraphemesAddon !== 'undefined') {
    // eslint-disable-next-line no-undef
    try { xterm.loadAddon(new UnicodeGraphemesAddon.UnicodeGraphemesAddon()); xterm.unicode.activeVersion = '15-graphemes'; } catch {}
  }
  return { xterm, fit };
}

// Measures the font again and redraws every terminal: a glyph width measured before the font
// arrived (or at another screen's pixel ratio) makes letters overlap until something redraws, which
// was minimizing the window and back.
function termRemeasure(t) {
  try { t.xterm._core._renderService?.handleDevicePixelRatioChange?.(); } catch {}
  try { t.xterm.clearTextureAtlas(); } catch {}
  try { t.xterm.refresh(0, t.xterm.rows - 1); } catch {}
}
let termRemeasureQueued = false;
function termRemeasureAll() {
  if (termRemeasureQueued) return;
  termRemeasureQueued = true;
  requestAnimationFrame(() => {
    termRemeasureQueued = false;
    fitActive();
    for (const t of S.terms) termRemeasure(t);
  });
}
function initTermRemeasure() {
  document.fonts?.ready?.then(termRemeasureAll);
  document.fonts?.addEventListener?.('loadingdone', termRemeasureAll);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') termRemeasureAll(); });
  window.addEventListener('focus', termRemeasureAll);
  // A move to a screen with another pixel ratio: the query is for the ratio it was made at.
  const watchRatio = () => {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener('change', () => { termRemeasureAll(); watchRatio(); }, { once: true });
  };
  watchRatio();
}

// Scrolling as in a Mac app: the lines follow the fingers at a steady rate. xterm hands a program
// that takes the mouse (a full-screen agent) slow trackpad moves at a third of their size and quick
// ones whole, so the scroll crawled, then jumped. `terminal.scrollSpeed` in settings.json sets the
// rate; ⌥ scrolls five times faster.
const synthetic = new WeakSet();
function scrollSpeed() {
  // eslint-disable-next-line no-undef
  const v = typeof proTerminalOptions === 'function' ? proTerminalOptions().scrollSpeed : undefined;
  return v > 0 ? v : 1;
}
function termWheel(t, e) {
  if (synthetic.has(e) || e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || !e.deltaY) return true;
  const ownMouse = t.xterm.modes.mouseTrackingMode !== 'none' || t.xterm.buffer.active.type === 'alternate';
  if (!ownMouse) {
    t.xterm.options.scrollSensitivity = scrollSpeed();
    return true;
  }
  const lineHeight = t.el.querySelector('.xterm-screen')?.getBoundingClientRect().height / t.xterm.rows || 16;
  t.wheelRest = (t.wheelRest || 0) + (e.deltaY / lineHeight) * scrollSpeed() * (e.altKey ? 5 : 1);
  const lines = Math.trunc(t.wheelRest);
  t.wheelRest -= lines;
  // The same wheel a line at a time: xterm tells the program one line for each wheel event.
  for (let i = 0; i < Math.min(Math.abs(lines), 300); i++) {
    const ev = new WheelEvent('wheel', { deltaY: Math.sign(lines), deltaMode: WheelEvent.DOM_DELTA_LINE, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true });
    synthetic.add(ev);
    e.target.dispatchEvent(ev);
  }
  e.preventDefault();
  return false;
}

// Links in what programs print: web addresses open in a tab next to this one; a project file
// (src/app.ts, src/app.ts:42, ./README.md:3:7) opens in the editor at its line.
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/g;
const FILE_RE = /(?:^|[\s('"`[])((?:\.{1,2}\/|\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z0-9]{1,8})(?::(\d+))?(?::(\d+))?/g;
function termLinks(t) {
  return {
    provideLinks(y, done) {
      const buf = t.xterm.buffer.active;
      // The whole logical line: a long address wraps over several rows.
      let first = y - 1;
      while (first > 0 && buf.getLine(first)?.isWrapped) first--;
      let last = y - 1;
      while (buf.getLine(last + 1)?.isWrapped) last++;
      const cols = t.xterm.cols;
      let text = '';
      for (let i = first; i <= last; i++) text += (buf.getLine(i)?.translateToString(i === last) || '').padEnd(i === last ? 0 : cols);
      const at = (offset) => ({ x: (offset % cols) + 1, y: first + Math.floor(offset / cols) + 1 });
      const range = (start, length) => ({ start: at(start), end: at(start + length - 1) });
      const onRow = (r) => r.start.y <= y && r.end.y >= y;
      const links = [];
      for (const m of text.matchAll(URL_RE)) {
        // Not the sentence's full stop or closing bracket (a bracket the address opened stays).
        let url = m[0].replace(/[.,;:!?'"]+$/, '');
        while (/[)\]}>]$/.test(url) && (url.match(/[([{<]/g) || []).length < (url.match(/[)\]}>]/g) || []).length) url = url.slice(0, -1).replace(/[.,;:!?'"]+$/, '');
        const r = range(m.index, url.length);
        if (onRow(r)) links.push({ range: r, text: url, open: () => wb.toHost({ type: 'link', url }), activate: () => {} });
      }
      const files = [];
      for (const m of text.matchAll(FILE_RE)) {
        if (/^https?:/.test(text.slice(Math.max(0, m.index - 8), m.index + 1)) || m[1].includes('//')) continue;
        const start = m.index + m[0].indexOf(m[1]);
        const length = m[0].length - (start - m.index);
        const r = range(start, length);
        if (onRow(r) && !links.some((l) => l.range.start.y === r.start.y && l.range.start.x <= r.start.x && l.range.end.x >= r.end.x)) files.push({ r, path: m[1], line: +m[2] || 0, col: +m[3] || 0 });
      }
      if (!files.length || !S.project) return done(links.length ? links : undefined);
      // Only paths that are files of the project.
      const root = S.project.root.replace(/\/$/, '') + '/';
      Promise.all(files.map(async (f) => {
        let rel = f.path.startsWith(root) ? f.path.slice(root.length) : f.path.replace(/^\.\//, '');
        if (rel.startsWith('/') || rel.startsWith('../')) return null;
        const st = await wb.stat(rel).catch(() => null);
        return st?.exists && !st.dir ? { range: f.r, text: f.path, open: () => openFileAt(rel, f.line, f.col), activate: () => {} } : null;
      })).then((found) => {
        const all = links.concat(found.filter(Boolean));
        done(all.length ? all : undefined);
      });
    },
  };
}
// A click opens the link under it. Not xterm's own activation: a click that focuses the terminal
// (back from another tab) redraws it, and xterm forgets the link it was over.
function termLinkClicks(t, provider) {
  let down = null;
  t.el.addEventListener('mousedown', (e) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; }, true);
  t.el.addEventListener('mouseup', (e) => {
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || t.xterm.hasSelection()) return;
    // A program that takes the mouse gets plain clicks; ⌘-click still opens.
    if (t.xterm.modes.mouseTrackingMode !== 'none' && !e.metaKey) return;
    const screen = t.el.querySelector('.xterm-screen')?.getBoundingClientRect();
    const cell = t.xterm._core._renderService?.dimensions?.css?.cell;
    if (!screen || !cell?.width) return;
    const x = Math.floor((e.clientX - screen.left) / cell.width) + 1;
    const row = Math.floor((e.clientY - screen.top) / cell.height);
    if (x < 1 || row < 0 || row >= t.xterm.rows) return;
    const y = t.xterm.buffer.active.viewportY + row + 1;
    provider.provideLinks(y, (links) => {
      const hit = (links || []).find((l) => {
        const { start: a, end: b } = l.range;
        return (y > a.y || (y === a.y && x >= a.x)) && (y < b.y || (y === b.y && x <= b.x));
      });
      hit?.open();
    });
  }, true);
}
async function openFileAt(rel, line, col) {
  const tab = await openFile(rel, { focus: true });
  if (tab?.model && S.editor && line) {
    const pos = { lineNumber: line, column: col || 1 };
    S.editor.setPosition(pos);
    S.editor.revealPositionInCenter(pos);
  }
}

// Files dropped on a terminal, or an image pasted with ⌘V: their paths are typed into it, as
// Warp and iTerm do; Claude Code attaches an image from its path. A file with no path (an image
// from a page, a screenshot copied to the clipboard) is saved first.
// A path as the shell takes it: a backslash before each special on the Mac and Linux; on Windows
// (PowerShell, cmd) in double quotes when it has a space or a special, its backslashes kept.
const shellQuote = (p) => (wb.platform !== 'win32' ? p.replace(/([^\w@%+=:,./-])/g, '\\$1') : /[^\w@%+=:,./\\-]/.test(p) ? `"${p}"` : p);
async function pathsOf(t, files, dropped) {
  let paths = dropped ? await wb.droppedPaths(files.map((f) => ({ name: f.name, size: f.size }))).catch(() => []) : [];
  if (paths.length !== files.length) {
    paths = [];
    for (const f of files) {
      if (!f.size || f.size > 50 * 1024 * 1024) continue;
      const bytes = new Uint8Array(await f.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const name = f.name && f.name !== 'image.png' ? f.name : `pasted-${Date.now()}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
      const saved = await wb.saveDrop(name, btoa(bin)).catch(() => null);
      if (saved) paths.push(saved);
    }
  }
  if (paths.length && !t.exited) t.xterm.paste(paths.map(shellQuote).join(' ') + ' ');
  t.xterm.focus();
}
function termDrops(t) {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  t.el.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    t.el.classList.add('drop-target');
  });
  t.el.addEventListener('dragleave', () => t.el.classList.remove('drop-target'));
  t.el.addEventListener('drop', (e) => {
    t.el.classList.remove('drop-target');
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    pathsOf(t, [...e.dataTransfer.files], true);
  });
  // ⌘V with only an image on the clipboard (a screenshot): its saved path. Text pastes as before.
  t.el.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    if (!cd || cd.getData('text/plain')) return;
    const images = [...cd.files].filter((f) => f.type.startsWith('image/'));
    if (!images.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pathsOf(t, images, false);
  }, true);
}

function mountTerm(info) {
  const el = document.createElement('div');
  el.className = 'term hidden';
  $('#term-host').appendChild(el);
  const { xterm, fit } = newXterm();
  xterm.open(el);
  const t = { id: info.id, kind: info.kind, title: info.title, xterm, fit, el, exited: info.exited, browserTools: info.browserTools,
    secrets: info.secrets || [], guard: !!info.guard, sandbox: !!info.sandbox, then: info.then || null, root: S.project?.root || '',
    // The space's AI account it runs as (Settings › AI); '' = the agent's default.
    account: info.account || '' };
  if (typeof proGuardPaste === 'function') proGuardPaste(t); // Workbench Pro: secret paste guard
  t.custom = savedTermNames()[t.id] || '';
  // Back from a Workbench tab that was closed: what that page knew about it.
  const meta = info.meta && typeof info.meta === 'object' ? info.meta : {};
  if (!t.custom && typeof meta.name === 'string') t.custom = meta.name.slice(0, 80);
  if (typeof meta.sessionId === 'string' && /^[\w-]{1,80}$/.test(meta.sessionId)) t.sessionId = meta.sessionId;
  if (typeof meta.mode === 'string') t.permissionMode = meta.mode;
  if (typeof meta.model === 'string') t.model = meta.model;
  if (meta.remote === true) t.remote = true;
  if (meta.studio === true) t.studio = true;
  if (meta.unread === true) t.unread = true;
  if (meta.muted === true) t.muted = true;
  // A shell's OSC 7577 token, its key in the saved sessions, and "Don't bring programs back here" (chat-resume.js).
  if (typeof meta.rt === 'string' && /^[A-Za-z0-9_-]{22,64}$/.test(meta.rt)) t.resumeToken = meta.rt;
  if (typeof meta.sk === 'string' && /^[\w-]{1,80}$/.test(meta.sk)) t.shellKey = meta.sk;
  if (meta.noResume === true) t.noResume = true;
  if (meta.studio === true && typeof meta.taskDir === 'string') t.taskDir = meta.taskDir.slice(0, 255);
  // Its own copy of the project (chat-copy.js).
  if (typeof meta.copy === 'string' && /^[a-z0-9][a-z0-9-]{0,43}$/.test(meta.copy)) t.copy = { slug: meta.copy, branch: `chat/${meta.copy}`, base: '' };
  // The title the program sets (OSC 0/2): Claude Code names it after the session, with a spinner or
  // ✳ in front; a shell, after the folder or the command running.
  xterm.onTitleChange((title) => {
    let clean = String(title).replace(/^[^\p{L}\p{N}~/.]+/u, '').trim().slice(0, 80);
    // On Windows a program that sets no title has its own path as one (ConPTY): that's no name.
    if (/^([a-z]:\\|\\\\)[^\n]*\.exe$/i.test(clean)) clean = '';
    if (clean === t.auto) return;
    t.auto = clean;
    renderTermTabs();
  });
  xterm.onData((data) => {
    if (t.exited) { if (data === '\r') restartTerm(t); return; }
    wb.ptyWrite(t.id, data);
    noteTyped(t, data);
    if (typeof promptsTyped === 'function') promptsTyped(t, data);
  });
  xterm.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && (IS_MAC ? e.metaKey : e.ctrlKey && e.shiftKey) && e.key.toLowerCase() === 'k') { xterm.clear(); return false; }
    // ⇧↩ is a new line in the prompt, not Enter (Claude Code, Codex): ESC ↩, as Warp and iTerm send.
    if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.type === 'keydown' && !t.exited) wb.ptyWrite(t.id, '\x1b\r');
      return false;
    }
    // Mac text editing, as Terminal and iTerm do it: ⌥←/→ a word, ⌘←/→ the start or end of the
    // line, ⌥⌫ the word before, ⌘⌫ the whole line before. xterm sent ⌥← as ESC[1;3D, which zsh
    // doesn't know: it typed ";3D" into the line. These are the keys every shell and Claude Code know.
    const macKey = IS_MAC && !e.shiftKey && !e.ctrlKey && macEditKey(e);
    if (macKey) {
      if (e.type === 'keydown') {
        e.preventDefault();
        if (!t.exited) { wb.ptyWrite(t.id, macKey); if (macKey === '\x15') t.typed = ''; }
      }
      return false;
    }
    return true;
  });
  xterm.attachCustomWheelEventHandler((e) => termWheel(t, e));
  // Where your messages start (⌘↑ / ⌘↓): a shell's prompts too (chat-prompts.js).
  if (typeof promptsShell === 'function') promptsShell(t);
  // Programs that say how to bring them back (OSC 7577), and what runs in a shell (chat-resume.js).
  if (typeof resumeWatch === 'function') resumeWatch(t);
  const links = termExtraLinks(t, termLinks(t));
  xterm.registerLinkProvider(links);
  termLinkClicks(t, links);
  termExtras(t, links);
  termDrops(t);
  xterm.onResize(() => syncPtySize(t));
  S.terms.push(t);
  // Its size now, before anything it prints is laid out: a terminal behind the one in front (or in a
  // Workbench tab in the background) gets output too, and xterm's default 80×24 against a wider pty
  // broke Claude Code's lines and piled letters up in column 80.
  fitTerm(t);
  syncPtySize(t);
  return t;
}

// The pty gets the size xterm shows whenever they may differ: xterm's onResize only fires when its
// own size changes, and the pty of a terminal that came back (Workbench tab reopened, Meridian
// relaunched) is still at the size of the page it was shown in before.
function syncPtySize(t) {
  if (t.exited || t.closed) return;
  const { cols, rows } = t.xterm;
  const key = `${cols}x${rows}`;
  if (t.ptySize === key) return;
  t.ptySize = key;
  wb.ptyResize(t.id, cols, rows);
}

// A program that came back draws its screen again at xterm's size: a column narrower for a moment,
// then back (SIGWINCH even when the size is the same), as a terminal app does when it reattaches.
function redrawTerm(t) {
  if (t.exited || t.closed || t.xterm.cols < 3) return;
  t.ptySize = '';
  wb.ptyResize(t.id, t.xterm.cols - 1, t.xterm.rows);
  setTimeout(() => syncPtySize(t), 250);
}

// One terminal fitted to its place, if it has one now (a hidden one keeps its box: visibility, not
// display); a fit to the same size still repaints (the area was hidden). Then the pty follows.
function fitTerm(t) {
  if (t.closed || $('#term-area').classList.contains('collapsed') || !t.el.offsetWidth) return;
  const { cols, rows } = t.xterm;
  try { t.fit.fit(); } catch {}
  if (t.xterm.cols === cols && t.xterm.rows === rows) try { t.xterm.refresh(0, rows - 1); } catch {}
  syncPtySize(t);
}

async function launch(kind, { resume = false, resumeId, resumeMode, resumeModel, resumeRemote = false, name, restored = false, accountId, accountLabel, studio = false, taskDir = '', model = '', copy = '' } = {}) {
  if (!S.project) { toast('Open a project first'); return null; }
  if (S.info?.terminals === false) { toast(`Terminals are unavailable: ${S.info.terminalError || ''}`, 5000); return null; }
  // Where it sends what you type, said first (not for a session reopened after a restart).
  if (!resumeId && !(await agentConsent(kind))) return null;
  // Workbench Pro: a sandbox gets only the vault secrets picked for this session.
  let secrets;
  if (String(kind).startsWith('sandbox-') && typeof proPickSandboxSecrets === 'function') {
    secrets = await proPickSandboxSecrets(kind);
    if (secrets === null) return null;
  }
  // Its own copy of the project (chat-copy.js): made now, or the one it had (a slug).
  const made = copy === true && typeof copyCreate === 'function' ? await copyCreate(kind) : null;
  if (copy === true && !made) return null;
  const copySlug = made ? made.slug : typeof copy === 'string' ? copy : '';
  $('#term-area').classList.remove('collapsed');
  let info;
  // A shell's OSC 7577 token (chat-resume.js).
  const resumeToken = kind === 'shell' && typeof resumeNewToken === 'function' ? resumeNewToken() : undefined;
  try {
    // Size the pty right from the start so TUIs (Claude Code, Codex) draw correctly.
    const host = $('#term-host');
    const dims = estimateDims(host);
    // A session resumed by id gets its name and (after a restart) "continue" on its command line:
    // nothing is typed into it before its prompt is ready.
    info = await wb.ptyCreate({ kind, cols: dims.cols, rows: dims.rows, secrets, resume, resumeId, resumeMode, resumeModel, resumeRemote, accountId, resumeToken,
      ...(resumeId && name ? { resumeName: name } : {}), ...(resumeId && restored ? { resumeContinue: true } : {}),
      ...(studio ? { studio: true, ...(taskDir ? { taskDir } : {}), ...(model ? { model } : {}) } : {}), ...(copySlug ? { copy: copySlug } : {}) });
  } catch (err) {
    if (made) wb.chatCopy('remove', { slug: made.slug }).catch(() => {});
    toast(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 5000);
    if (/not installed/i.test(err.message)) refreshInfo();
    return null;
  }
  const t = mountTerm(info);
  if (resumeToken) { t.resumeToken = resumeToken; syncTermMeta(t); }
  if (made) copyStarted(t, made);
  else if (copySlug) { t.copy = { slug: copySlug, branch: `chat/${copySlug}`, base: '' }; syncTermMeta(t); }
  // Started from Studio (studio.js): its chat, with Studio's rules.
  if (studio) { t.studio = true; if (taskDir) t.taskDir = taskDir; syncTermMeta(t); }
  // Studio's rules for an agent that gets them only with its first message (agents.cc).
  if (studio && typeof info.studioIntro === 'string') t.studioIntro = info.studioIntro;
  if (resumeId) {
    t.sessionId = resumeId; t.permissionMode = resumeMode || ''; t.model = resumeModel || ''; t.remote = !!resumeRemote;
    // Picked up under another account than the space's, where its history is.
    if (accountId) t.accountId = accountId;
    if (accountLabel) { t.resumedWith = accountLabel; t.xterm.writeln(`\x1b[2mResumed with ${accountLabel}\x1b[0m`); toast(`Resumed with ${accountLabel}`); }
    // Started with its state already: nothing to offer to restore.
    t.restoredFrom = resumeId;
    // (Claude Code has it already, or got it with --name: no /rename typed.)
    if (name) saveTermName(t, name, { quiet: true });
    syncTermMeta(t);
  }
  for (const n of info.notes || []) t.xterm.writeln(`\x1b[2m${n}\x1b[0m`);
  if (t.secrets.length && !t.sandbox) t.xterm.writeln(`\x1b[2mVault: ${t.secrets.join(', ')} ${t.secrets.length === 1 ? 'is' : 'are'} set in this session’s environment (values hidden).\x1b[0m`);
  // (A shell tab gets them too, for Claude Code started there: no notes in a plain shell.)
  if (t.guard && kind !== 'shell') t.xterm.writeln('\x1b[2mSecret-file guard: Meridian asks before Claude Code reads .env, keys or credentials (file tools by path; shell commands only by a name match, so it is a safety net, not a wall).\x1b[0m');
  if (info.browserTools && kind !== 'shell') t.xterm.writeln(`\x1b[2mMeridian browser tools are connected for this session (access: ${ACCESS_LABEL[S.info?.agentAccess] || 'off'} — change it in Settings → AI).\x1b[0m`);
  activateTerm(t);
  if (restored) continueAfterRestart(t);
  return t;
}

function estimateDims(host) {
  const w = Math.max(200, host.clientWidth - 24), h = Math.max(80, host.clientHeight - 12);
  return { cols: Math.max(20, Math.floor(w / 7.6)), rows: Math.max(5, Math.floor(h / 17)) };
}

async function restartTerm(t) {
  const kind = t.kind;
  await killTerm(t, { quiet: true });
  if (String(kind).startsWith('install:')) return installAgent(kind.slice(8));
  launch(kind, t.copy ? { copy: t.copy.slug } : {});
}

// The same Claude Code session again in another permission mode (bypass: no prompts), in the same
// place on the tab bar. Asked first; the old process is gone before the new one opens the session.
async function restartWithMode(t, mode) {
  if (t.kind !== 'claude' || !t.sessionId || !PERMISSION_MODES[mode]) return false;
  const ok = mode === 'bypassPermissions'
    ? await confirmBox('Restart with bypass permissions?',
      'This Claude Code session continues, but it stops asking before it runs commands or changes files. Anything it is doing now is interrupted.',
      'Restart without asking', true)
    : await confirmBox(`Restart in “${PERMISSION_MODES[mode].label}”?`,
      `This Claude Code session continues: ${PERMISSION_MODES[mode].detail.replace(/^./, (c) => c.toLowerCase())} Anything it is doing now is interrupted.`,
      'Restart');
  if (!ok) return false;
  return !!(await restartSession(t, { mode }));
}

// One agent tab started again in place: its process stopped, then the same session resumed in the same
// spot on the tab bar, with these flags and the rest as it is now: Claude Code `--resume <id>` with its
// permission mode, model and Remote Control; Codex `codex resume <id>`. Same account (a session resumed
// under another account than the space's lives there), same Studio task folder, same name; the tab
// that was in front stays in front. Claude Code started by hand in a shell tab comes back as a Claude
// Code tab (as after a restart). The chat's ⋯ menu, the MCP banner and "Open on phone" (chat-actions.js)
// and restartWithMode use it. Resolves to the new tab, or null.
async function restartSession(t, { mode = t?.permissionMode || '', model = t?.model || '', remote = !!t?.remote, name = t?.custom || '' } = {}) {
  if (!t || t.closed || !t.sessionId || !RESUMABLE(t)) return null;
  // (Another project's tab, from a page that switched projects, isn't this one's to start.)
  if (t.root && S.project?.root && t.root !== S.project.root) return null;
  if (t.restarting) return null;
  t.restarting = true;
  const kind = t.kind === 'codex' ? 'codex' : 'claude';
  const { id, sessionId, accountId, resumedWith, studio, taskDir, copy } = t;
  const front = S.activeTerm;
  const at = S.terms.indexOf(t);
  await killTerm(t, { quiet: true });
  // The old process gone first: two of them must never write one session.
  for (let i = 0; i < 30; i++) {
    const list = await wb.ptyList().catch(() => []);
    const old = list.find((x) => x.id === id);
    if (!old || old.exited) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const next = await launch(kind, {
    resumeId: sessionId, name, accountId: kind === 'claude' ? accountId : undefined,
    ...(kind === 'claude' ? { resumeMode: mode, resumeModel: model, resumeRemote: remote } : {}),
    ...(studio ? { studio: true, taskDir: taskDir || '' } : {}),
    ...(copy ? { copy: copy.slug } : {}),
  });
  if (!next) return null;
  if (copy) Object.assign(next.copy, { base: copy.base, site: copy.site, siteLater: copy.siteLater });
  if (resumedWith) next.resumedWith = resumedWith;
  // Muted stays muted (chat-unread.js).
  if (t.muted) { next.muted = true; syncTermMeta(next); }
  S.terms.splice(S.terms.indexOf(next), 1);
  S.terms.splice(Math.min(at, S.terms.length), 0, next);
  if (front && front !== t && !front.closed && S.terms.includes(front)) activateTerm(front);
  else renderTermTabs();
  saveClaudeSessions();
  return next;
}

async function killTerm(t, { quiet = false } = {}) {
  // A chat with its own copy: what about the copy (chat-copy.js)? Deleted: stopped for good.
  if (!quiet && t.copy && typeof copyCloseAsk === 'function' && S.terms.includes(t)) {
    const what = await copyCloseAsk(t);
    if (!what) return;
    if (what === 'delete') { await killTerm(t, { quiet: true }); await copyRemove(t); saveClaudeSessions(); return; }
  }
  // Closed by hand: kept a minute out of sight, ⇧⌘T brings it back (chat-reopen.js); nothing to confirm.
  if (!quiet && typeof reopenKeep === 'function' && S.terms.includes(t)) {
    const i = S.terms.indexOf(t);
    if (reopenKeep(t, i)) {
      S.terms.splice(i, 1);
      if (S.split && (S.split.a === t.id || S.split.b === t.id)) S.split = null;
      if (S.activeTerm === t) S.activeTerm = S.terms[Math.min(i, S.terms.length - 1)] || null;
      if (S.activeTerm) activateTerm(S.activeTerm); else renderTermTabs();
      saveClaudeSessions();
      return;
    }
  }
  if (!quiet && !t.exited && t.kind !== 'shell') {
    if (!(await confirmBox(`Stop ${termName(t)}?`, 'The agent session in this terminal will end.', 'Stop', true))) return;
  }
  try { await wb.ptyKill(t.id); } catch {}
  t.closed = true;
  t.xterm.dispose();
  t.el.remove();
  const i = S.terms.indexOf(t);
  S.terms.splice(i, 1);
  if (S.activeTerm === t) S.activeTerm = S.terms[Math.min(i, S.terms.length - 1)] || null;
  if (S.activeTerm) activateTerm(S.activeTerm); else renderTermTabs();
  if (t.kind === 'claude' || t.kind === 'codex') saveClaudeSessions();
}

function activateTerm(t) {
  const before = S.activeTerm;
  S.activeTerm = t;
  // Two side by side (an agent's workbench_split) while one of them is picked; another one ends it.
  if (S.split && t.id !== S.split.a && t.id !== S.split.b) S.split = null;
  const pair = splitPair();
  for (const o of S.terms) {
    o.el.classList.toggle('hidden', pair ? !pair.includes(o) : o !== t);
    o.el.classList.toggle('pane-1', !!pair && o === pair[0]);
    o.el.classList.toggle('pane-2', !!pair && o === pair[1]);
  }
  $('#term-host').dataset.split = pair ? S.split.direction : '';
  renderTermTabs();
  // Context Insights follows the agent tab picked.
  if (before !== t && typeof PRO !== 'undefined' && PRO.activePanel === 'insights' && typeof ciRedraw === 'function') ciRedraw();
  requestAnimationFrame(() => { fitActive(); t.xterm.focus(); });
}

// The terminals on screen fitted now; the ones behind them a moment later (a drag of a grip resizes
// many times), so every pty always has the size its xterm lays output out at.
function fitActive() {
  const t = S.activeTerm;
  if (!t || $('#term-area').classList.contains('collapsed')) return;
  const shown = splitPair() || [t];
  for (const o of shown) fitTerm(o);
  clearTimeout(S.fitRestTimer);
  S.fitRestTimer = setTimeout(() => { for (const o of S.terms) if (!shown.includes(o)) fitTerm(o); }, 200);
}

// The two terminals shown side by side, while both are open.
function splitPair() {
  if (!S.split) return null;
  const pair = [S.split.a, S.split.b].map((id) => S.terms.find((x) => x.id === id));
  return pair[0] && pair[1] ? pair : null;
}

function splitTerms(a, b, direction) {
  S.split = { a: a.id, b: b.id, direction: direction === 'down' ? 'down' : 'right' };
  $('#term-area').classList.remove('collapsed');
  activateTerm(b);
}

// Agents over Meridian's MCP (workbench_* tools, meridianbrowser.app/workbench-mcp): what only the page can do.
// The handler asks with {type: 'mcp', req, op}; the answer goes back with mcpReply.
async function mcpCommand(msg) {
  const answer = (result) => wb.mcpReply?.(msg.req, { result });
  const fail = (error) => wb.mcpReply?.(msg.req, { error: String(error) });
  const term = (id) => S.terms.find((x) => x.id === String(id));
  try {
    if (msg.op === 'screen') {
      const t = term(msg.id);
      if (!t) return fail('no such terminal');
      const b = t.xterm.buffer.active;
      const lines = Array.from({ length: t.xterm.rows }, (_, i) => b.getLine(b.viewportY + i)?.translateToString(true) || '');
      while (lines.length && !lines[lines.length - 1]) lines.pop();
      return answer({ text: lines.join('\n'), cols: t.xterm.cols, rows: t.xterm.rows, cursor: { x: b.cursorX, y: b.baseY + b.cursorY - b.viewportY } });
    }
    if (msg.op === 'split') {
      const a = term(msg.a), b = term(msg.b);
      if (!a || !b) return fail('no such terminal');
      splitTerms(a, b, msg.direction);
      return answer({});
    }
    if (msg.op === 'open') {
      const next = msg.split ? term(msg.split) : null;
      if (msg.split && !next) return fail('no such terminal');
      const t = await launch(String(msg.kind || 'shell'), msg.name ? { name: String(msg.name) } : {});
      if (!t) return fail(`couldn't open a ${msg.kind || 'shell'} terminal (the Workbench says why)`);
      if (msg.name) saveTermName(t, String(msg.name));
      if (next) splitTerms(next, t, msg.direction);
      return answer({ id: t.id });
    }
    fail('unknown operation');
  } catch (err) {
    fail(err?.message || err);
  }
}

// Names given by hand (double click on a tab), by terminal, for as long as the terminals live.
function savedTermNames() {
  try { return JSON.parse(sessionStorage.getItem('termNames') || '{}'); } catch { return {}; }
}

function saveTermName(t, name, { quiet = false } = {}) {
  t.custom = name;
  const all = savedTermNames();
  if (name) all[t.id] = name; else delete all[t.id];
  try { sessionStorage.setItem('termNames', JSON.stringify(all)); } catch {}
  syncTermMeta(t);
  if (t.kind === 'claude' || t.kind === 'codex') saveClaudeSessions();
  if (!quiet && typeof chatsRenamed === 'function') chatsRenamed(t, name); // Claude Code's own name too (Chats list)
}

// A name given by hand, else the session's name (Claude Code's status line), else the terminal's title.
function termName(t) {
  return t.custom || (typeof termSessionName === 'function' && termSessionName(t)) || t.auto || t.title;
}

function renameTerm(t) {
  const nameEl = [...document.querySelectorAll('#term-tab-list .ttab')][S.terms.indexOf(t)]?.querySelector('.name');
  if (!nameEl) return;
  S.renamingTerm = t;
  const input = document.createElement('input');
  input.className = 'rename';
  input.value = termName(t);
  input.spellcheck = false;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    S.renamingTerm = null;
    // Empty: back to the name the program gives.
    if (keep) saveTermName(t, input.value.trim().slice(0, 80));
    renderTermTabs();
    t.xterm.focus();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

// Drag a terminal's tab along the strip to put it elsewhere (pointer events, so a mouse and a
// trackpad both do). The order is kept: Claude Code tabs come back in it after a restart.
function dragTermTab(el, t, e) {
  if (e.button !== 0 || e.target.closest('.tab-close, .tab-usage, .tab-settings, .tab-rc, .tab-more, .rename')) return;
  const list = $('#term-tab-list');
  const startX = e.clientX;
  let dragging = false;
  const others = () => [...list.children].filter((x) => x !== el);
  const move = (ev) => {
    if (!dragging && Math.abs(ev.clientX - startX) < 5) return;
    if (!dragging) {
      dragging = true;
      S.draggingTerm = t;
      el.classList.add('dragging');
    }
    el.style.transform = `translateX(${ev.clientX - startX}px)`;
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    if (!dragging) return;
    S.draggingTerm = null;
    S.termDraggedAt = Date.now();
    // Its new place: after every other tab whose middle the pointer passed.
    const tabs = others();
    const index = tabs.filter((x) => { const r = x.getBoundingClientRect(); return r.left + r.width / 2 < ev.clientX; }).length;
    const order = S.terms.filter((x) => x !== t);
    const before = tabs[index] ? S.terms[[...list.children].indexOf(tabs[index])] : null;
    order.splice(before ? order.indexOf(before) : order.length, 0, t);
    S.terms = order;
    renderTermTabs();
    saveClaudeSessions();
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
}

function renderTermTabs() {
  termStripRender();
  if (typeof promptsButtons === 'function') promptsButtons(); // ⌘↑ / ⌘↓ on the strip
  // Not under the name being typed (a status update would drop it), nor under a tab being dragged.
  if (S.renamingTerm || S.draggingTerm) return;
  const list = $('#term-tab-list');
  list.replaceChildren(...S.terms.map((t) => {
    const el = document.createElement('div');
    el.className = `ttab wb-term-tab${t === S.activeTerm ? ' active' : ''}${t.exited ? ' exited' : ''}`;
    el.setAttribute('role', 'tab');
    // A shell tab with Claude Code running in it looks like a Claude Code tab.
    el.appendChild(agentMark(t.kind === 'shell' && t.sessionId ? 'claude' : AGENT_UI[t.kind] || String(t.kind).startsWith('install:') ? t.kind : 'shell'));
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = termName(t) + (t.exited ? ' (exited)' : '');
    el.title = `${termName(t)}\nDouble-click to rename`;
    el.appendChild(name);
    // Its own copy of the project: the branch it works on (chat-copy.js).
    if (t.copy && typeof copyTag === 'function') el.appendChild(copyTag(`⎇ ${t.copy.branch}`, `Works in its own copy of the project, on ${t.copy.branch}`));
    // The tab says what the session is and how full its context is; how it runs (account, browser tools,
    // permission mode, secrets, sandbox) is behind one button, with a dot when something risky is on.
    const badge = typeof termUsageBadge === 'function' ? termUsageBadge(t) : null;
    if (badge) el.appendChild(badge);
    const rc = termRcBadge(t);
    if (rc) el.appendChild(rc);
    // Stopped by its usage limit: when it goes on by itself (limit-resume.js).
    const paused = typeof limitPaused === 'function' ? limitPaused(t) : null;
    if (paused) {
      const p = document.createElement('span');
      p.className = 'tab-paused';
      p.textContent = `⏸ ${limitClock(paused.until)}`;
      p.title = `Hit its usage limit. ${paused.words}: Meridian types “continue” then.`;
      el.appendChild(p);
    }
    el.appendChild(termSettingsButton(t));
    // Its ⋯ menu (chat-actions.js): rename, restart, open on phone, settings, close.
    if (typeof chatMoreButton === 'function') el.appendChild(chatMoreButton(t, 'strip'));
    const x = document.createElement('button');
    x.className = 'tab-close'; x.title = t.exited ? 'Close' : 'Stop and close'; x.innerHTML = icon('x', 12);
    el.appendChild(x);
    // A double click renames: told by the click count, since the first click redraws the tabs.
    el.addEventListener('pointerdown', (e) => dragTermTab(el, t, e));
    el.addEventListener('click', (e) => {
      // The click that ends a drag isn't one.
      if (Date.now() - (S.termDraggedAt || 0) < 300) return;
      if (e.target.closest('.tab-close')) killTerm(t);
      else if (e.target.closest('.tab-settings')) termSettings(t, e.target.closest('.tab-settings'));
      else if (e.target.closest('.tab-rc')) termSettings(t, e.target.closest('.tab-rc'));
      else if (e.detail === 2 && !e.target.closest('.tab-usage, .tab-rc')) renameTerm(t);
      else if (e.detail < 2) activateTerm(t);
    });
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); killTerm(t); } });
    el.addEventListener('contextmenu', (e) => {
      if (typeof chatMenu !== 'function' || e.target.closest('.rename')) return;
      e.preventDefault();
      chatMenu(t, { x: e.clientX, y: e.clientY }, 'strip');
    });
    return el;
  }));
  $('#term-empty').hidden = S.terms.length > 0;
  renderTermStart();
  sendMissionNames();
  if (typeof chatsAfterTabs === 'function') chatsAfterTabs(); // the Chats list
  if (typeof chatAfterTabs === 'function') chatAfterTabs(); // the MCP banner (chat-actions.js)
}

// ---------------------------------------------------------------- a terminal's settings

// What is risky about how a session runs, in words (a dot on its tab says so).
function termRisks(t) {
  const out = [];
  if (t.permissionMode === 'bypassPermissions') out.push('Bypass: it runs commands and changes files without asking');
  if (t.browserTools && S.info?.agentAccess === 'full') out.push('Browser tools: full control, it acts in the browser without asking');
  return out;
}

// The account a session actually runs as: the one it was resumed under, else the space's.
const termAccount = (t) => t.resumedWith || t.account || '';

// Whether the tab has settings to show: agents always; a shell when it has secrets or a sandbox.
const termHasSettings = (t) => t.kind !== 'shell' || !!t.sessionId || !!t.secrets?.length || !!t.sandbox;

function termSettingsButton(t) {
  const b = document.createElement('button');
  const risks = termRisks(t);
  b.className = `tab-settings${risks.length ? ' risky' : ''}`;
  b.hidden = !termHasSettings(t);
  b.innerHTML = `${icon('sliders', 12)}<span class="risk-dot"></span>`;
  b.title = (risks.length ? `${risks.join('\n')}\n\n` : '') + 'Session settings: account, browser tools, permissions, secrets';
  b.setAttribute('aria-label', risks.length ? `Session settings (${risks.length === 1 ? 'one risky setting' : 'risky settings'} on)` : 'Session settings');
  return b;
}

// One panel for how a session runs: each row says what it is in plain words, and what can be
// changed here is changed here (the account and the browser access level live in Settings › AI).
function termSettings(t, anchor) {
  const pop = $('#popover');
  if (!pop.hidden && pop.classList.contains('term-settings') && S.settingsTerm === t) { pop.hidden = true; return; }
  if (S.activeTerm !== t) activateTerm(t);
  // The tabs were drawn again: the button of this tab now.
  anchor = [...document.querySelectorAll('#term-tab-list .ttab')][S.terms.indexOf(t)]?.querySelector('.tab-settings') || anchor;
  S.settingsTerm = t;
  const agent = t.kind !== 'shell' || !!t.sessionId;
  const claude = t.kind === 'claude' || (t.kind === 'shell' && !!t.sessionId);
  const access = S.info?.agentAccess || 'off';
  const rows = [];
  const row = (key, label, value, detail, { risky = false, control = '' } = {}) => rows.push(
    `<div class="ts-row${risky ? ' risky' : ''}" data-row="${key}"><div class="ts-main"><span class="ts-label">${esc(label)}</span>${control || `<span class="ts-val">${esc(value)}</span>`}</div>${detail ? `<div class="ts-detail">${detail}</div>` : ''}</div>`);
  if (agent) {
    const acct = termAccount(t);
    row('account', 'Account', acct || 'Default', t.resumedWith
      ? `Resumed with ${esc(acct)}: the account this session’s history is under, not this space’s.`
      : acct
        ? `Runs as your ${esc(acct)} account: this space’s choice in Settings › AI.`
        : `Runs as ${esc(AGENT_UI[t.kind]?.label || 'the agent')}’s own sign-in. A space can pick another account in Settings › AI.`);
    row('browser', 'Browser tools', t.browserTools ? ACCESS_LABEL[access] || access : 'Not connected',
      t.browserTools ? `${esc(ACCESS_DETAIL[access] || '')} For all agents: change it in Settings › AI.` : 'This session can’t see or use the browser.',
      { risky: t.browserTools && access === 'full' });
  }
  if (claude) {
    const mode = t.permissionMode || 'default';
    const info = PERMISSION_MODES[mode] || { label: mode, detail: '' };
    const canSwitch = t.kind === 'claude' && !!t.sessionId && !t.exited;
    const options = Object.entries(PERMISSION_MODES).filter(([id, m]) => m.pick || id === mode)
      .map(([id, m]) => `<option value="${id}"${id === mode ? ' selected' : ''}${m.pick ? '' : ' disabled'}>${esc(m.label)}</option>`).join('');
    row('mode', 'Permissions', info.label, `${esc(info.detail)}${canSwitch ? ' Switching restarts the session where it left off.' : t.kind === 'claude' ? ' It can be switched after the session’s first answer.' : ''}`,
      { risky: !!info.risky, control: canSwitch ? `<select class="ts-select" data-setting="mode" title="Restart this session in another permission mode">${options}</select>` : '' });
  }
  if (claude && !t.exited) {
    const on = t.rc === 'on', pending = !on && (t.rcPending || (t.remote && t.rc !== 'off'));
    row('remote', 'Remote Control', on ? 'On' : pending ? 'Connecting…' : 'Off',
      on ? 'Continue this session on your phone (the Claude app) or at claude.ai/code.'
        : pending ? 'Claude Code is connecting it; the tab’s RC fills in when it’s on.'
        : 'Turn it on to continue this session on your phone or at claude.ai/code.',
      { control: `<span class="ts-val">${on ? 'On' : pending ? 'Connecting…' : 'Off'}</span><button class="ts-switch${on || pending ? ' on' : ''}" role="switch" aria-checked="${on || pending}" data-a="rc" title="${on || pending ? 'Turn Remote Control off' : 'Turn Remote Control on'}"><i></i></button>` });
  }
  if (t.secrets?.length) {
    row('secrets', 'Vault secrets', `${t.secrets.length} in this session`,
      `Passed in as environment variables, values hidden: ${t.secrets.map(esc).join(', ')}.`,
      { control: `<span class="ts-val">${t.secrets.length}</span><button class="btn small ts-link" data-a="vault">Manage</button>` });
  }
  if (t.guard) row('guard', 'Secret files', 'Guarded', 'Claude Code asks before it reads .env, keys or credentials files.');
  const paused = typeof limitPaused === 'function' ? limitPaused(t) : null;
  if (paused) {
    row('limit', 'Usage limit', paused.words, 'It hit its plan’s limit. When the limit resets, Meridian types “continue” and it goes on.',
      { control: `<span class="ts-val">${esc(paused.words)}</span><button class="btn small ts-link" data-a="nolimit">Don’t continue</button>` });
  }
  if (t.sandbox) row('sandbox', 'Sandbox', 'Docker', 'Only this project is visible to it, nothing else on this computer.');
  if (t.restoreOffer) {
    const diffs = restoreDiffs(t, t.restoreOffer);
    if (diffs.length) rows.unshift(`<div class="ts-row ts-restore" data-row="restore"><div class="ts-main"><span class="ts-label">Last time: ${esc(diffs.map((d) => d.text).join(' · '))}</span><button class="btn small accent" data-a="restore">Restore as it was</button></div>${restoreNotes(t, t.restoreOffer).map((n) => `<div class="ts-detail">${esc(n)}</div>`).join('')}</div>`);
  }
  const insights = agent && typeof openPanel === 'function';
  const close = popover(anchor, `<div class="ts"><div class="ts-head"><b>${esc(termName(t))}</b><span class="muted">${esc(AGENT_UI[t.kind]?.label || 'Terminal')}${t.model ? ` · ${esc(t.model)}` : ''}</span></div>
    ${rows.join('')}
    <div class="ts-foot">${insights ? '<button class="btn small" data-a="insights">Context Insights</button>' : ''}<button class="btn small" data-a="rename">Rename</button></div></div>`, (p, done) => {
    p.classList.add('term-settings');
    // On the panel's content (new each time), not on the popover, which stays.
    $('.ts', p).addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      done();
      if (a === 'vault') openPanel('secrets');
      if (a === 'nolimit') limitCancel(t);
      if (a === 'insights') { if (typeof CI !== 'undefined') CI.termId = t.id; openPanel('insights'); }
      if (a === 'rename') renameTerm(t);
      if (a === 'rc') toggleRemoteControl(t);
      if (a === 'restore') restoreAsItWas(t);
    });
    $('[data-setting="mode"]', p)?.addEventListener('change', async (e) => {
      const want = e.target.value;
      done();
      if (!(await restartWithMode(t, want))) e.target.value = t.permissionMode || 'default';
    });
  });
  // Above the tab when the panel doesn't fit under it (tabs at the bottom of the window).
  const r = anchor.getBoundingClientRect();
  if (r.bottom + 8 + pop.offsetHeight > window.innerHeight - 8) pop.style.top = Math.max(8, r.top - 8 - pop.offsetHeight) + 'px';
  return close;
}

// Mission Control shows each session under the name on its tab (only when one changes).
let lastMissionNames = '';
function sendMissionNames() {
  if (typeof wb.missionNames !== 'function') return;
  const names = Object.fromEntries(S.terms.filter((t) => t.id && !t.exited).map((t) => [t.id, termName(t) || '']));
  const key = JSON.stringify(names);
  if (key === lastMissionNames) return;
  lastMissionNames = key;
  wb.missionNames(names).catch(() => {});
}

// A project with no terminal yet: one big button for the agent that's installed (the first of Claude Code,
// Codex, Gemini), so starting takes one click.
function renderTermStart() {
  const box = $('#term-start');
  if (!box) return;
  const kind = agentKinds().find((id) => S.info?.agents?.[id]?.installed);
  box.innerHTML = '';
  if (!kind || S.terms.length) return;
  const b = document.createElement('button');
  b.className = 'btn accent big term-start-btn';
  b.append(agentMark(kind), document.createTextNode(`Start ${AGENT_UI[kind].label}`));
  b.addEventListener('click', () => launch(kind));
  box.appendChild(b);
  if (kind === 'claude') box.appendChild(resumeButton('btn big term-resume-btn'));
  iconize(box);
}

// Claude Code's list of this project's recent sessions (also ones whose tab was closed), to pick one up.
function resumeButton(className) {
  const b = document.createElement('button');
  b.className = className;
  const mark = document.createElement('span');
  mark.className = 'ic-slot';
  mark.dataset.icon = 'history';
  mark.dataset.size = '15';
  const label = document.createElement('span');
  label.textContent = 'Resume Claude Code…';
  b.append(mark, label);
  b.title = 'Pick up a recent Claude Code session in this project';
  b.addEventListener('click', () => resumeClaude());
  return b;
}

// "3 h ago", "yesterday", "12 Nov".
function sessionWhen(ms) {
  const d = Date.now() - ms;
  if (d < 60_000) return 'just now';
  if (d < 3_600_000) return `${Math.round(d / 60_000)} min ago`;
  if (d < 86_400_000) return `${Math.round(d / 3_600_000)} h ago`;
  if (d < 2 * 86_400_000) return 'yesterday';
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// Sessions are kept per Claude account (config folder): a space that now runs another account would
// see none of its earlier sessions in Claude Code's own list. With sessions under the person's other
// accounts, Meridian lists them all, each under its account's name; one picked there goes on under
// that account. Otherwise Claude Code's own list, as before.
async function resumeClaude() {
  let data = null;
  try { data = await wb.claudeAccountSessions(); } catch { data = null; }
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const others = accounts.filter((a) => !a.current && a.sessions.length);
  if (accounts.length < 2 || !others.length) return launch('claude', { resume: true });
  const cur = accounts.find((a) => a.current);
  const item = (a, x) => `<button class="resume-item" data-id="${esc(x.id)}" data-account="${esc(a.id)}">
      <span class="resume-text"><span class="resume-title">${esc(x.title || `Session ${x.id.slice(0, 8)}`)}</span>${x.firstMessage && x.firstMessage !== x.title ? `<span class="resume-first">${esc(x.firstMessage)}</span>` : ''}</span>
      <span class="resume-when">${esc(sessionWhen(x.modified))}</span></button>`;
  const group = (a, head) => `<div class="resume-group" data-account="${esc(a.id)}"><div class="resume-head">${esc(head)}</div>
      ${a.sessions.slice(0, 10).map((x) => item(a, x)).join('') || '<div class="resume-none">No sessions in this project yet</div>'}</div>`;
  return new Promise((resolve) => {
    modal(`<h3>Resume Claude Code</h3>
      <div class="resume-list">
        ${cur ? group(cur, cur.label) : ''}
        ${others.map((a) => group(a, `Earlier sessions under ${a.label}`)).join('')}
      </div>
      <div class="modal-actions"><button class="btn" data-a="native">Claude Code’s own list…</button><button class="btn" data-a="cancel">Cancel</button></div>`, (m, close) => {
      m.classList.add('wide');
      // (#modal is shared: this list's listeners must not answer the next modal.)
      let done = false;
      const finish = () => { if (done) return false; done = true; close(); return true; };
      m.addEventListener('click', async (e) => {
        const pick = e.target.closest('.resume-item');
        const a = e.target.closest('[data-a]')?.dataset.a;
        if ((!pick && !a) || !finish()) return;
        if (a === 'native') return resolve(await launch('claude', { resume: true }));
        if (!pick) return resolve(null);
        const account = accounts.find((x) => x.id === pick.dataset.account);
        const mine = !account || account.current;
        const t = await launch('claude', { resumeId: pick.dataset.id, ...(mine ? {} : { accountId: account.id, accountLabel: account.label }) });
        // Its session (and account) kept for the next start right away.
        if (t) saveClaudeSessions();
        resolve(t);
      });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape' && finish()) resolve(null); });
      $('#modal-overlay').addEventListener('dismiss', () => { done = true; resolve(null); }, { once: true });
    });
  });
}

function layoutTerminals() { renderTermTabs(); fitActive(); }

async function reattachTerminals() {
  let list = [];
  // Not knowing isn't "none": no saved chat starts again next to a running one.
  try { list = await wb.ptyList(); } catch { return -1; }
  for (const info of list) {
    if (S.terms.some((t) => t.id === info.id)) continue;
    // Closed by hand while this page was away (⇧⌘T's minute, chat-reopen.js): stopped now.
    if (info.meta?.closed === true) { if (typeof reopenParked !== 'function' || !reopenParked(info.id)) wb.ptyKill(info.id).catch(() => {}); continue; }
    // An install run from the welcome screen stays there (or, once it ended, is done): not a tab.
    if (String(info.kind).startsWith('install:') && (S.installs.has(info.id) || info.exited)) continue;
    const t = mountTerm(info);
    if (info.scrollback) t.xterm.write(info.scrollback);
    if (info.exited) t.xterm.writeln(`\r\n\x1b[2m[process exited — press Enter to restart]\x1b[0m`);
    else redrawTerm(t);
  }
  if (S.terms.length) activateTerm(S.terms[S.terms.length - 1]);
  // Shell chats back from a closed Workbench tab: what they had to bring back, from the saved sessions.
  if (S.terms.some((t) => t.shellKey) && typeof resumeEntry === 'function') {
    const saved = await wb.claudeSessions().catch(() => []);
    for (const s of saved || []) {
      const t = s?.kind === 'shell' && S.terms.find((x) => x.shellKey === s.id);
      if (!t) continue;
      if (Array.isArray(s.argv) && s.argv.length) t.resumeRec = { pid: '', argv: s.argv, cwd: typeof s.cwd === 'string' ? s.cwd : '' };
      else if (typeof s.last === 'string' && s.last) { t.running = true; t.cmdLine = s.last; }
    }
  }
  return list.length;
}

// Agent tabs come back after the browser restarts (an update, say): each project remembers its
// Claude Code and Codex sessions — the id (Claude Code's status line, Codex's notify), the permission
// mode its hooks report, its model, whether Remote Control was on, a name given by hand — and when
// the Workbench opens the project with no terminals running, they open again resumed
// (`claude --resume <id>`, `codex resume <id>`), in the same order. A tab closed by hand is forgotten.
// Bypass comes back only for a session the person put in bypass (Meridian's "Restart with bypass",
// or Claude Code's own mode switch, which its hooks report).
const RESUMABLE = (t) => (t.kind === 'claude' || t.kind === 'shell' || t.kind === 'codex');
function saveClaudeSessions() {
  const root = S.project?.root;
  for (const t of S.terms) syncTermMeta(t);
  if (!root || S.restoringSessions || typeof wb.saveClaudeSessions !== 'function') return;
  // (Claude Code started by hand in a shell tab too, while it runs there.)
  const list = S.terms.filter((t) => RESUMABLE(t) && t.root === root && t.sessionId && !t.closed)
    .map((t) => ({ id: t.sessionId, name: t.custom || '', mode: t.kind === 'codex' ? '' : t.permissionMode || '', kind: t.kind === 'codex' ? 'codex' : 'claude', model: t.model || '', remote: !!t.remote, ...(t.accountId ? { account: t.accountId } : {}), ...(t.studio ? { studio: true, ...(t.taskDir ? { taskDir: t.taskDir } : {}) } : {}),
      ...(t.unread ? { unread: true } : {}), ...(t.muted ? { muted: true } : {}), ...(t.copy ? { copy: t.copy.slug } : {}) }));
  // Shell chats with a program to bring back after the Mac restarts (chat-resume.js).
  if (typeof resumeEntry === 'function') {
    for (const t of S.terms) {
      if (t.root !== root || t.closed) continue;
      const e = resumeEntry(t);
      if (e) { list.push(e); syncTermMeta(t); }
    }
  }
  rememberSessions(root);
  const key = JSON.stringify(list);
  if (S.savedSessions === key) return;
  S.savedSessions = key;
  wb.saveClaudeSessions(list).catch(() => { S.savedSessions = null; });
}

// What this page knows about a terminal goes with it while the Workbench tab is closed.
function syncTermMeta(t) {
  if (typeof wb.ptyMeta !== 'function' || t.closed) return;
  const meta = { name: t.custom || '', sessionId: t.sessionId || '', mode: t.permissionMode || '', model: t.model || '', remote: !!t.remote, ...(t.studio ? { studio: true, ...(t.taskDir ? { taskDir: t.taskDir } : {}) } : {}),
    // Unread and muted (chat-unread.js).
    ...(t.unread ? { unread: true } : {}), ...(t.muted ? { muted: true } : {}),
    // Its own copy of the project (chat-copy.js).
    ...(t.copy ? { copy: t.copy.slug } : {}),
    // A shell's OSC 7577 token and key (chat-resume.js).
    ...(t.resumeToken ? { rt: t.resumeToken } : {}), ...(t.shellKey ? { sk: t.shellKey } : {}), ...(t.noResume ? { noResume: true } : {}) };
  const key = JSON.stringify(meta);
  if (t.metaKey === key) return;
  t.metaKey = key;
  wb.ptyMeta(t.id, meta).catch(() => { t.metaKey = ''; });
}

// The status line told us a terminal's session id (it changes on /clear, so keep following it).
function noteClaudeSessions(usage) {
  let changed = false;
  const fresh = [];
  for (const t of S.terms) {
    const claude = t.kind === 'claude' || t.kind === 'shell';
    const u = usage?.[t.id];
    const id = u?.session_id;
    if ((claude || t.kind === 'codex') && typeof id === 'string' && id && id !== t.sessionId) { t.sessionId = id; changed = true; if (claude) fresh.push(t); }
    // The permission mode it's in (bypass, auto, accept edits…), to resume it in the same one.
    const mode = u?.permission_mode;
    if (claude && typeof mode === 'string' && mode && mode !== t.permissionMode) { t.permissionMode = mode; changed = true; }
    // Its model, to resume it with the same one.
    const model = u?.model_id;
    if (claude && typeof model === 'string' && model && model !== t.model) { t.model = model; changed = true; }
    // Claude Code quit in a shell tab: the shell stays, nothing to bring back.
    if (t.kind === 'shell' && t.sessionId && !u) { t.sessionId = ''; t.permissionMode = ''; t.model = ''; t.remote = false; changed = true; }
  }
  // Before this tab's state is remembered over the one it had.
  for (const t of fresh) offerRestore(t);
  if (changed) { saveClaudeSessions(); renderTermTabs(); }
}

// Remote Control switched on in a Claude Code session (/remote-control, /rc): it comes back with it on.
// (What was typed here, and what Claude Code prints about it: see termRcScan.)
function noteTyped(t, data) {
  if (!(t.kind === 'claude' || (t.kind === 'shell' && t.sessionId))) return;
  if (data.startsWith('\x1b')) return;
  for (const ch of data) {
    if (ch === '\r') {
      const line = (t.typed || '').trim();
      t.typed = '';
      if (/^\/(remote-control|remote|rc)\b/.test(line) && !t.remote) { t.remote = true; saveClaudeSessions(); }
    } else if (ch === '\x7f') t.typed = (t.typed || '').slice(0, -1);
    else if (ch === '\x03' || ch === '\x15') t.typed = '';
    else if (ch >= ' ' && (t.typed || '').length < 200) t.typed = (t.typed || '') + ch;
  }
}

// ---------------------------------------------------------------- Remote Control

// Claude Code's Remote Control (continue the session on the phone or at claude.ai/code) tells only
// in the terminal whether it is connected: "/remote-control is active · Continue here, on your
// phone, or at …" once when it starts, "Remote Control disconnected." and the like when not, and,
// for as long as it is on, a badge in its footer: "/rc active", "/rc connecting…", "/rc reconnecting",
// "/rc failed" (Claude Code 2.1.332; its status line has no field for it). A session started with
// Remote Control on may never print the long line, only the badge. The lowest such line on the
// screen says (the footer is at the bottom, so its badge wins).
const RC_ON = /\/remote-control is active|\/remote-control session is active|Continue here, on your phone|\/rc active\b|Remote Control on(?! (?:this|your|the|a)\b)/;
const RC_PENDING = /\/rc (?:connecting|reconnecting)/;
const RC_OFF = /Remote Control (?:disconnected|is not connected|session expired|was turned off|is off\b|requires|needs a|is only available|is not available|is disabled|is turned off|cannot be enabled|not enabled|not started here|initialization failed)|Not connected · \/remote-control|Run \/remote-control to retry|\/rc failed|disabled after repeated failures|\/remote-control is no longer active/;
const termIsClaude = (t) => t.kind === 'claude' || (t.kind === 'shell' && !!t.sessionId);

function termRcSoon(t) {
  if (!termIsClaude(t) || t.rcTimer) return;
  t.rcTimer = setTimeout(() => { t.rcTimer = 0; termRcScan(t); }, 250);
}

function termRcScan(t) {
  if (t.closed) return;
  const buf = t.xterm.buffer.active;
  let state = '';
  for (let i = buf.length - 1, n = 0; i >= 0 && n < 120 && !state; i--, n++) {
    const line = buf.getLine(i)?.translateToString(true) || '';
    if (RC_OFF.test(line)) state = 'off';
    else if (RC_ON.test(line)) state = 'on';
    else if (RC_PENDING.test(line)) state = 'pending';
  }
  // Claude Code says it on the screen once, when it connects; when that has scrolled away (and its
  // footer shows no badge, as with a custom status line), the session's transcript still says.
  if (!state) { termRcFromTranscript(t); return; }
  termRcSet(t, state);
}

function termRcFromTranscript(t) {
  if (typeof wb.remoteControlState !== 'function' || t.rcAsked > Date.now() - 15000) return;
  t.rcAsked = Date.now();
  Promise.resolve(wb.remoteControlState(t.id)).then((s) => {
    if ((s === 'on' || s === 'off') && !t.closed) termRcSet(t, s);
  }).catch(() => {});
}

function termRcSet(t, state) {
  // Just switched: the line from before the switch is still on the screen for a moment.
  if (t.rcHeld && Date.now() - t.rcHeld.at < 10000 && (state === t.rcHeld.was || (t.rcHeld.was === 'on' && state === 'pending'))) return;
  // Connecting (or reconnecting) is on as far as a restart goes: it comes back with Remote Control.
  const remote = state !== 'off', pending = state === 'pending';
  if (state === t.rc && t.remote === remote && !!t.rcPending === pending) return;
  t.rc = state;
  t.rcPending = pending;
  t.remote = remote;
  saveClaudeSessions();
  renderTermTabs();
}

// On the tab: filled when connected, an outline when off (on the active tab only, to stay calm).
function termRcBadge(t) {
  if (!termIsClaude(t) || t.exited) return null;
  const on = t.rc === 'on';
  const pending = !on && (t.rcPending || (t.remote && t.rc !== 'off'));
  const el = document.createElement('span');
  el.className = `tab-rc${on ? ' on' : pending ? ' pending' : ' off'}`;
  el.textContent = 'RC';
  el.title = on ? 'Remote Control: on — continue this session on your phone or at claude.ai/code'
    : pending ? 'Remote Control: connecting…'
    : 'Remote Control: off — turn it on in this tab’s settings to continue on your phone';
  return el;
}

// One click: Claude Code's own command, typed into the session (on when off, and off when on).
function toggleRemoteControl(t) {
  if (!termIsClaude(t) || t.exited) return;
  const on = t.rc === 'on' || (t.remote && t.rc !== 'off');
  t.rcPending = !on;
  t.rcHeld = { at: Date.now(), was: on ? 'on' : 'off' };
  setTimeout(() => termRcScan(t), 10500);
  if (on) { t.remote = false; t.rc = 'off'; } else t.remote = true;
  if (typeof typeRequest === 'function') typeRequest(t, '/remote-control');
  else { wb.ptyWrite(t.id, '/remote-control'); setTimeout(() => wb.ptyWrite(t.id, '\r'), 150); }
  saveClaudeSessions();
  renderTermTabs();
}

// ---------------------------------------------------------------- "Restore as it was"

// What each Claude Code session of a project last ran with (its name, permission mode, model, Remote
// Control, the account and browser access level it had), kept in this profile, so a session picked
// up again with Resume can come back as it was in one click.
const HISTORY_MAX = 200;
function sessionHistory(root) {
  try { return JSON.parse(load(`sessions.${root}`) || '{}') || {}; } catch { return {}; }
}
function rememberSessions(root) {
  const all = sessionHistory(root);
  let changed = false;
  for (const t of S.terms) {
    if (!termIsClaude(t) || t.root !== root || !t.sessionId || t.closed || t.restoreOffer) continue;
    const prev = all[t.sessionId] || {};
    const next = { name: t.custom || prev.name || '', mode: t.permissionMode || '', model: t.model || '', remote: !!t.remote,
      account: termAccount(t), access: t.browserTools ? S.info?.agentAccess || '' : '' };
    if (JSON.stringify({ ...prev, at: 0 }) === JSON.stringify({ ...next, at: 0 })) continue;
    all[t.sessionId] = { ...next, at: Date.now() };
    changed = true;
  }
  if (!changed) return;
  const ids = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
  for (const id of ids.slice(HISTORY_MAX)) delete all[id];
  store(`sessions.${root}`, JSON.stringify(all));
}

// What differs between a tab and how its session last ran, in words; [] when nothing does.
function restoreDiffs(t, h) {
  const out = [];
  if (h.name && h.name !== t.custom) out.push({ key: 'name', text: `named “${h.name}”` });
  const mode = h.mode || 'default', now = t.permissionMode || 'default';
  if (mode !== now && PERMISSION_MODES[mode]?.pick) out.push({ key: 'mode', restart: true, text: PERMISSION_MODES[mode].label });
  if (h.model && h.model !== t.model) out.push({ key: 'model', restart: true, text: h.model });
  if (h.remote && !t.remote) out.push({ key: 'remote', text: 'Remote Control on' });
  return out;
}
// What Meridian can't put back from here (the space's account, the browser access level): said, not done.
function restoreNotes(t, h) {
  const out = [];
  if ((h.account || '') !== termAccount(t)) out.push(`It ran as ${h.account || 'the default'} account (now ${termAccount(t) || 'the default'}; Resume lists each account’s sessions, and a space’s account is set in Settings › AI).`);
  if (h.access && t.browserTools && h.access !== (S.info?.agentAccess || '')) out.push(`Browser tools were “${ACCESS_LABEL[h.access] || h.access}” (now “${ACCESS_LABEL[S.info?.agentAccess] || 'Off'}”; change it in Settings › AI).`);
  return out;
}

function offerRestore(t) {
  if (!termIsClaude(t) || t.restoredFrom === t.sessionId || !t.root) return;
  const h = sessionHistory(t.root)[t.sessionId];
  if (!h) return;
  const diffs = restoreDiffs(t, h);
  if (!diffs.length) return;
  t.restoreOffer = { ...h, id: t.sessionId };
  showRestoreBar(t);
}

function showRestoreBar(t) {
  hideRestoreBar(t);
  const h = t.restoreOffer;
  if (!h) return;
  const diffs = restoreDiffs(t, h);
  const bar = document.createElement('div');
  bar.className = 'restored-bar restore-as-was';
  const msg = document.createElement('span');
  msg.className = 'msg';
  msg.textContent = `This session ran ${diffs.map((d) => d.text).join(' · ')}`;
  const notes = restoreNotes(t, h);
  msg.title = [`Last time: ${diffs.map((d) => d.text).join(', ')}.`, ...(diffs.some((d) => d.restart) ? ['Restoring restarts the session where it left off.'] : []), ...notes].join('\n');
  const go = document.createElement('button');
  go.className = 'btn small accent';
  go.dataset.a = 'restore';
  go.textContent = 'Restore as it was';
  go.addEventListener('click', () => restoreAsItWas(t));
  const x = document.createElement('button');
  x.className = 'icon-btn small';
  x.dataset.a = 'dismiss';
  x.title = 'Keep it as it is now';
  x.innerHTML = icon('x', 12);
  x.addEventListener('click', () => { t.restoreOffer = null; hideRestoreBar(t); saveClaudeSessions(); t.xterm.focus(); });
  bar.append(msg, go, x);
  t.el.appendChild(bar);
  t.restoreBar = bar;
}
function hideRestoreBar(t) { t.restoreBar?.remove(); t.restoreBar = null; }

// Everything the session had, back: the name here; mode and model by starting it again with them
// (and Remote Control with them, then); Remote Control alone by typing its command.
async function restoreAsItWas(t) {
  const h = t.restoreOffer;
  if (!h) return false;
  const diffs = restoreDiffs(t, h);
  t.restoreOffer = null;
  hideRestoreBar(t);
  if (diffs.some((d) => d.key === 'name')) saveTermName(t, h.name);
  if (diffs.some((d) => d.restart) && t.kind === 'claude') {
    return !!(await restartSession(t, { mode: h.mode || '', model: h.model || t.model || '', remote: !!h.remote || !!t.remote, name: h.name || t.custom || '' }));
  }
  if (diffs.some((d) => d.key === 'remote')) toggleRemoteControl(t);
  saveClaudeSessions();
  renderTermTabs();
  return true;
}

async function restoreClaudeSessions(root) {
  let list = [];
  try { list = (await wb.claudeSessions()) || []; } catch { return; }
  list = list.filter((s) => s && /^[\w-]{1,80}$/.test(String(s.id)));
  S.savedSessions = JSON.stringify(list);
  if (!list.length) return;
  // Sessions resumed under another account: Meridian learns the accounts first.
  if (list.some((s) => typeof s.account === 'string')) { try { await wb.claudeAccountSessions(); } catch {} }
  S.restoringSessions = true;
  try {
    for (const s of list) {
      if (S.project?.root !== root) break;
      // A shell chat with a program to bring back (chat-resume.js).
      if (s.kind === 'shell') { if (typeof resumeRestore === 'function') await resumeRestore(s); continue; }
      const kind = s.kind === 'codex' ? 'codex' : 'claude';
      if (S.info?.agents?.[kind]?.installed === false) continue;
      const t = await launch(kind, {
        resumeId: String(s.id), resumeMode: typeof s.mode === 'string' ? s.mode : '', resumeModel: typeof s.model === 'string' ? s.model : '',
        resumeRemote: s.remote === true, name: typeof s.name === 'string' ? s.name.slice(0, 80) : '', restored: true,
        accountId: kind === 'claude' && typeof s.account === 'string' ? s.account : undefined,
        ...(kind === 'claude' && s.studio === true ? { studio: true, taskDir: typeof s.taskDir === 'string' ? s.taskDir : '' } : {}),
        ...(typeof s.copy === 'string' && s.copy ? { copy: s.copy } : {}),
      });
      // Unread and muted, as they were (chat-unread.js).
      if (t) { t.unread = s.unread === true; t.muted = s.muted === true; syncTermMeta(t); }
    }
  } finally { S.restoringSessions = false; }
  saveClaudeSessions();
}

// A session reopened after a restart goes on where it was: "continue" is its first prompt (never the
// last prompt again), given on its command line (launch → ptyCreate resumeContinue). Typed into the
// terminal, it came before Claude Code's prompt was ready and stayed there unsent (07.12).
function continueAfterRestart(t) {
  t.xterm.writeln('\x1b[2mRestored after Meridian restarted — continuing.\x1b[0m');
}

function initTerminals() {
  wb.onPtyData(({ id, data }) => {
    const t = S.terms.find((x) => x.id === id);
    if (t) t.xterm.write(data, () => termRcSoon(t));
    else if (typeof reopenParked === 'function' && reopenParked(id)) reopenParked(id).xterm.write(data);
    else S.installs.get(id)?.xterm.write(data);
    devServerSeen(data, id);
  });
  wb.onPtyExit(({ id, code }) => {
    const run = S.installs.get(id);
    if (run) { installEnded(run, code); return; }
    const t = S.terms.find((x) => x.id === id) || (typeof reopenParked === 'function' ? reopenParked(id) : null);
    if (!t) return;
    if (String(t.kind).startsWith('install:')) {
      t.exited = { code };
      t.agent = t.kind.slice(8);
      t.xterm.writeln(`\r\n\x1b[2m[${code ? `the installer stopped with code ${code}` : 'done'} — press Enter to run it again]\x1b[0m`);
      renderTermTabs();
      installEnded(t, code);
      return;
    }
    t.exited = { code };
    t.xterm.writeln(`\r\n\x1b[2m[process exited${code ? ` with code ${code}` : ''} — press Enter to restart]\x1b[0m`);
    renderTermTabs();
    // Workbench Pro: the sandbox image build finished — start the sandbox it was built for.
    if (t.then && code === 0) { t.xterm.writeln(`\x1b[2mImage ready — starting ${AGENT_UI[t.then]?.label || t.then}…\x1b[0m`); launch(t.then); }
  });
  $('#term-new').addEventListener('click', () => launch('shell'));
  $('#term-toggle').addEventListener('click', () => {
    const area = $('#term-area');
    area.classList.toggle('collapsed');
    $('#term-toggle').title = area.classList.contains('collapsed') ? 'Show terminal' : 'Hide terminal';
    fitActive();
  });
  new ResizeObserver(() => fitActive()).observe($('#term-host'));
  // Back in front after the window changed while the Workbench was a background tab.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fitActive(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { for (const t of S.terms) t.xterm.options.theme = termTheme(); });
  initTermRemeasure();
}

// ---------------------------------------------------------------- layout: resizable panes

function initGrips() {
  const drag = (grip, onMove) => grip.addEventListener('mousedown', (e) => {
    e.preventDefault();
    grip.classList.add('drag');
    document.body.classList.add('resizing');
    document.body.style.cursor = getComputedStyle(grip).cursor;
    const move = (ev) => onMove(ev);
    const up = () => {
      grip.classList.remove('drag'); document.body.classList.remove('resizing'); document.body.style.cursor = '';
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); fitActive();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  drag($('#tree-grip'), (ev) => {
    const w = Math.min(Math.max(160, ev.clientX), Math.max(200, window.innerWidth * 0.5));
    document.documentElement.style.setProperty('--tree-w', w + 'px');
    store('treeW', w);
  });
  drag($('#term-grip'), (ev) => {
    const rect = $('#center').getBoundingClientRect();
    const h = Math.min(rect.height - 120, Math.max(80, rect.bottom - ev.clientY));
    document.documentElement.style.setProperty('--term-h', h + 'px');
    store('termH', h);
    fitActive();
  });
  const tw = Number(load('treeW')); if (tw) document.documentElement.style.setProperty('--tree-w', tw + 'px');
  const th = Number(load('termH')); if (th) document.documentElement.style.setProperty('--term-h', th + 'px');
}

function store(k, v) { try { localStorage.setItem('wb.' + k, v); } catch {} }
function load(k) { try { return localStorage.getItem('wb.' + k); } catch { return null; } }

// ---------------------------------------------------------------- preview + host messages

// The dev server: a button «Открыть сайт · localhost:3000» once a terminal printed its address (never a
// guessed one); its «…» opens the address field for another one.
const DEV_RU = /^ru\b/i.test(navigator.language || '');
const DEV_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})(?:\/[^\s'"<>)\]]*)?/i;
function devServerSeen(data, id) {
  if (!S.project || !/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(data)) return;
  const m = data.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').match(DEV_URL);
  if (!m) return;
  const url = m[0].replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
  // A chat with its own copy: its copy's site, offered next to that chat (chat-copy.js).
  const from = id ? S.terms.find((x) => x.id === id) : null;
  if (from?.copy && typeof copySiteSeen === 'function') { copySiteSeen(from, url); return; }
  if (url === S.devServer) return;
  S.devServer = url;
  renderDevSite();
}
function renderDevSite() {
  const url = S.devServer || '';
  const box = $('#dev-site');
  if (!box) return;
  let host = '';
  try { host = new URL(url).host; } catch {}
  box.hidden = !host;
  $('#dev-sep').hidden = !host && $('#preview-form').hidden;
  $('#dev-label').textContent = host ? `${DEV_RU ? 'Открыть сайт' : 'Open site'} · ${host}` : '';
  $('#dev-open').title = DEV_RU ? `Ваш сайт из терминала (${url}) — откроется рядом с Workbench` : `Your site from the terminal (${url}) — opens next to the Workbench`;
  $('#dev-more').title = DEV_RU ? 'Другой адрес…' : 'Another address…';
  fitTopbar();
}

// The top bar never spills under the Studio/Workbench switch or cuts the project's name: short of room,
// the plugin buttons and «Open site» first shrink to their icon (and count, the label on hover), then
// fold into one «…» menu. Level 0 full, 1 compact, 2 folded.
function fitTopbar() {
  const bar = $('#topbar');
  const more = $('#top-more');
  if (!bar || !more) return;
  const folding = $('#plugin-toolbar').childElementCount > 0 || !$('#dev-site').hidden;
  const set = (level) => {
    bar.classList.toggle('tb-compact', level >= 1);
    bar.classList.toggle('tb-fold', level >= 2);
    if (more.hidden !== (level < 2)) more.hidden = level < 2;
  };
  set(0);
  if (!folding || !bar.clientWidth) return;
  const name = $('#project-name');
  const launcher = $('#launcher');
  const tight = () => bar.scrollWidth > bar.clientWidth + 1
    || (name.scrollWidth > name.clientWidth + 1 && name.clientWidth < 140)
    || launcher.scrollWidth > launcher.clientWidth + 1;
  for (let level = 1; level <= 2 && tight(); level++) set(level);
}
let fitTopbarFrame = 0;
function queueFitTopbar() {
  if (fitTopbarFrame) return;
  fitTopbarFrame = requestAnimationFrame(() => { fitTopbarFrame = 0; fitTopbar(); });
}
function openTopMore() {
  const items = [];
  for (const b of $('#plugin-toolbar').querySelectorAll('.plugin-btn')) items.push({ html: b.querySelector('.ic-slot')?.outerHTML || '', label: b.dataset.label || b.textContent, run: () => b.click() });
  if (!$('#dev-site').hidden) {
    items.push({ html: '<span class="ic-slot" data-icon="globe"></span>', label: $('#dev-label').textContent, run: () => $('#dev-open').click() });
    items.push({ html: '', label: $('#dev-more').title, run: () => $('#dev-more').click() });
  }
  popover($('#top-more'), `<div class="launch-menu top-more-menu">${items.map((it, i) => `<button class="launch" data-i="${i}">${it.html}<span>${esc(it.label)}</span></button>`).join('')}</div>`, (pop, close) => {
    iconize(pop);
    pop.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { close(); items[Number(b.dataset.i)].run(); } });
  });
}
function initPreview() {
  const more = $('#top-more');
  more.title = DEV_RU ? 'Ещё' : 'More';
  more.addEventListener('click', openTopMore);
  new ResizeObserver(queueFitTopbar).observe($('#topbar'));
  new MutationObserver(queueFitTopbar).observe($('#topbar'), { childList: true, subtree: true, characterData: true });
  $('#dev-open').addEventListener('click', () => { if (S.devServer) wb.toHost({ type: 'preview', url: S.devServer }); });
  $('#dev-more').addEventListener('click', () => {
    const f = $('#preview-form');
    f.hidden = !f.hidden;
    if (!f.hidden) { if (!$('#preview-url').value) $('#preview-url').value = S.devServer || ''; $('#preview-url').focus(); }
    renderDevSite();
  });
  $('#preview-url').placeholder = 'http://localhost:3000';
  $('#preview-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    let url = $('#preview-url').value.trim();
    if (/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(url)) url = 'http://' + url;
    if (/^:\d+/.test(url)) url = 'http://localhost' + url;
    if (!/^https?:\/\/\S+$/i.test(url)) return toast('Enter an http(s) URL, e.g. http://localhost:3000');
    $('#preview-url').value = url;
    if (S.project) wb.setPreviewUrl(url).catch(() => {});
    wb.toHost({ type: 'preview', url });
    S.devServer = url;
    $('#preview-form').hidden = true;
    renderDevSite();
  });
}

function onHostCommand(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'theme') applySpace(msg.space);
  if (msg.type === 'init') {
    if (msg.space) applySpace(msg.space);
    if (S.initReceived) return;
    S.initReceived = true;
    if (!S.project && typeof msg.project === 'string') openRecent(msg.project);
  }
  if (msg.type === 'pick-project') pickProject();
  if (msg.type === 'mcp') mcpCommand(msg);
  // Mission Control: "Open terminal" on an agent node, and the live counts for the topbar chip.
  if (msg.type === 'focus-term') {
    const t = S.terms.find((x) => x.id === String(msg.id));
    if (t) {
      $('#term-area').classList.remove('collapsed');
      activateTerm(t);
      // From Mission Control's "Context Insights".
      if (msg.panel === 'insights' && typeof openPanel === 'function') { CI.termId = t.id; openPanel('insights'); }
      // Mission Control's «Сжать»: Claude Code's own /compact, typed into its terminal.
      if (msg.panel === 'compact' && t.kind === 'claude' && !t.exited) {
        wb.ptyWrite(t.id, '\x1b[200~/compact\x1b[201~');
        setTimeout(() => wb.ptyWrite(t.id, '\r'), 120);
      }
    }
  }
  if (msg.type === 'mission' && typeof missionChip === 'function') missionChip(msg);
  if (msg.type === 'mission' && typeof insightsUsage === 'function') insightsUsage(msg.usage);
  if (msg.type === 'mission') noteClaudeSessions(msg.usage);
  if (typeof proHostCommand === 'function') proHostCommand(msg); // Workbench Pro: new-hub, customize, safe-mode
  if (typeof studioHostCommand === 'function') studioHostCommand(msg); // Studio (studio.js), when it's on
}

// ---------------------------------------------------------------- keyboard + focus zones

function initKeys() {
  // Tell main which part has focus, so editor/terminal keys aren't eaten by browser menu shortcuts.
  let zone = '';
  const report = () => {
    const a = document.activeElement;
    const z = a?.closest?.('#editor-host') ? 'editor' : a?.closest?.('#term-host') ? 'terminal' : 'other';
    if (z !== zone) { zone = z; wb.focusZone(z); }
  };
  document.addEventListener('focusin', report);
  document.addEventListener('focusout', () => setTimeout(report, 0));
  document.addEventListener('keydown', (e) => {
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 's' && !e.target.closest?.('#editor-host')) {
      if (S.activeTab?.model && zone !== 'terminal') { e.preventDefault(); saveActive(); }
    }
    if (e.key === 'Escape' && !$('#popover').hidden) $('#popover').hidden = true;
  });
  window.addEventListener('focus', () => refreshInfo());
  window.addEventListener('beforeunload', () => { /* terminals survive reloads; main re-attaches them */ });
}

// ---------------------------------------------------------------- boot

async function boot() {
  document.body.classList.add(IS_MAC ? 'plat-mac' : 'plat-other');
  iconize();
  $('.welcome-card .logo').innerHTML = icon('code', 28);
  if (!IS_MAC) for (const k of document.querySelectorAll('kbd')) if (k.textContent === '⌘') k.textContent = 'Ctrl';
  $('#open-folder').addEventListener('click', pickProject);
  $('#project-btn').addEventListener('click', projectMenu);
  initTree();
  initTerminals();
  initGrips();
  initPreview();
  initKeys();
  wb.onFsChange(onFsChange);
  wb.onHostCommand(onHostCommand);
  if (typeof proBoot === 'function') await proBoot(); // Workbench Pro: customizations, panels, vault, hubs
  loadMonaco();

  const info = await refreshInfo();
  if (info?.project) await setProject(info.project, { reattach: true }); // page reload: project and terminals are still alive
  else renderWelcome();
  // Studio (studio.js): only when Meridian has it on.
  if (typeof studioBoot === 'function') await studioBoot().catch((err) => console.error(err));
  wb.toHost({ type: 'ready' });
}

// After every script has loaded (workbench-pro.js comes after this file).
document.addEventListener('DOMContentLoaded', () => boot());
