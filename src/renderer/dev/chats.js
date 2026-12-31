/* Meridian Workbench — Chats: the agent sessions as a list in the left pane ("Chats | Files | Changes").
 *
 * The list is the terminals (the same sessions as the tabs over the terminal), in their order, never
 * reordered by status. Each row: the status mark, the agent, the name, how long it has been in that
 * state; below, the state in words and the context gauge. A click shows that session; the strip over
 * the terminal then shows just that one's tab. The states come from SessionStatus (session-status.js):
 * hooks only, nothing guessed.
 */
const CHATS = { on: false, open: true, timer: 0, dom: null, renaming: null, renameTimer: 0 };

function chatsStart() {
  if (CHATS.on) return;
  CHATS.on = true;
  document.body.dataset.chats = 'on';
  const views = $('#left-views');
  const btn = document.createElement('button');
  btn.id = 'view-chats';
  btn.className = 'left-view';
  btn.setAttribute('role', 'tab');
  btn.title = wbLabel('Agent sessions');
  btn.innerHTML = `<span class="ic-slot">${icon('chat', 14)}</span><span>${wbLabel("Chats")}</span><span id="chats-count"></span>`;
  views.insertBefore(btn, views.firstChild);
  // The list: its own header (with "+"), the sessions, then the ended ones folded away.
  const view = document.createElement('div');
  view.id = 'chats-view';
  chatsHoldWhilePressed(view);
  const head = document.createElement('div');
  head.className = 'chats-head';
  const label = document.createElement('span');
  label.className = 'chats-head-label';
  label.textContent = wbLabel('Sessions');
  const add = document.createElement('button');
  add.className = 'icon-btn small';
  add.id = 'chats-new';
  add.title = wbLabel('New chat');
  add.setAttribute('aria-label', 'New chat');
  add.setAttribute('aria-haspopup', 'menu');
  add.innerHTML = icon('plus', 14);
  // The agents, and «Own copy of the project» (chat-copy.js).
  add.addEventListener('click', () => { if (typeof agentMenu === 'function') agentMenu(add, 'chats'); });
  head.append(label, add);
  const list = document.createElement('div');
  list.className = 'chats-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Agent sessions');
  const ended = document.createElement('details');
  ended.className = 'chats-ended';
  ended.open = load('chatsEndedOpen') === '1';
  ended.addEventListener('toggle', () => store('chatsEndedOpen', ended.open ? '1' : ''));
  const summary = document.createElement('summary');
  const endedList = document.createElement('div');
  endedList.className = 'chats-list';
  ended.append(summary, endedList);
  view.append(head, list, ended);
  $('#scm-view').after(view);
  const onFiles = () => chatsOpen(false);
  btn.addEventListener('click', () => chatsOpen(true));
  $('#view-files').addEventListener('click', onFiles);
  $('#view-scm').addEventListener('click', onFiles);
  const unsub = SessionStatus.onChange(() => { chatsRefresh(); chatsFlushRenames(); });
  // Rename: a double click on a name, the row's menu, or F2 on the row.
  list.addEventListener('keydown', chatsKeys);
  endedList.addEventListener('keydown', chatsKeys);
  const onVis = () => chatsReport();
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('focus', onVis);
  CHATS.timer = setInterval(() => chatsRender(), 30000);
  // ⌥↑ / ⌥↓ (and ⌥⇧↑ / ⌥⇧↓): the previous / next chat, from anywhere but the code editor.
  document.addEventListener('keydown', chatsStepKeys, true);
  // The terminal folded away or shown again.
  const folds = new MutationObserver(() => chatsReport());
  folds.observe($('#term-area'), { attributes: true, attributeFilter: ['class'] });
  // Room for three views over the list, unless the pane was sized by hand.
  const roomy = !Number(load('treeW'));
  if (roomy) document.documentElement.style.setProperty('--tree-w', '290px');
  CHATS.dom = { btn, view, list, ended, summary, endedList, onFiles, unsub, onVis, folds, roomy };
  chatsOpen(load('chatsView') !== 'files');
  chatsRefresh();
}

function chatsOpen(open) {
  if (!CHATS.on) return;
  CHATS.open = open;
  store('chatsView', open ? '' : 'files');
  const pane = $('#tree-pane');
  if (open) pane.dataset.left = 'chats'; else delete pane.dataset.left;
  CHATS.dom.btn.classList.toggle('on', open);
  if (open) { $('#view-files').classList.remove('on'); $('#view-scm').classList.remove('on'); }
  else if (!$('#view-scm').classList.contains('on')) $('#view-files').classList.add('on');
  chatsRender();
}

// What the person sees: the session on screen ('' while this tab is hidden or the terminal folded).
function chatsReport() {
  if (!CHATS.on) return;
  // Studio (studio.js) reports while it is the view in sight.
  if (document.body.classList.contains('studio-view')) return;
  const t = S.activeTerm;
  const shown = document.visibilityState === 'visible' && t && !$('#term-area').classList.contains('collapsed');
  // Muted chats (chat-unread.js): no notifications, no count on the icon.
  const muted = typeof chatMutedIds === 'function' ? chatMutedIds() : [];
  SessionStatus.report({ on: true, onScreen: shown ? t.id : '', order: S.terms.map((x) => x.id), muted });
  if (typeof unreadSeen === 'function') unreadSeen();
}

// After the terminals' tabs are drawn (renderTermTabs): their marks, then the list.
function chatsAfterTabs() {
  if (!CHATS.on) return;
  const tabs = [...document.querySelectorAll('#term-tab-list .ttab')];
  S.terms.forEach((t, i) => {
    const el = tabs[i];
    if (!el) return;
    const m = SessionStatus.icon(SessionStatus.kind(t.id));
    if (m) el.querySelector('.mark')?.after(m);
  });
  chatsRender();
  chatsReport();
}

// A state change: the tabs again (which draws the list), unless a tab is being renamed or dragged.
function chatsRefresh() {
  if (!CHATS.on) return;
  if (S.renamingTerm || S.draggingTerm) { chatsRender(); return; }
  renderTermTabs();
}

function chatsWhen(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (WB_KO) return s < 60 ? '방금' : s < 3600 ? `${Math.floor(s / 60)}분 전` :
    s < 86400 ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 86400)}일 전`;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// The second line when no hook tells the state.
function chatsQuietWords(t) {
  if (t.exited) return wbLabel('Exited');
  if (t.kind === 'shell' && !t.sessionId) return wbLabel('Shell');
  if (termIsClaude(t)) return wbLabel('Starting');
  return AGENT_UI[t.kind]?.label || wbLabel('Agent');
}

function chatsRender() {
  if (!CHATS.on || CHATS.renaming) return;
  // Not under a pressed mouse button (an agent's status comes at any moment): a row replaced between
  // the press and the release loses the click.
  if (CHATS.pressed) { CHATS.late = true; return; }
  const count = $('#chats-count');
  const live = S.terms.filter((t) => !t.exited).length;
  count.textContent = live ? String(live) : '';
  count.hidden = !live;
  if (!CHATS.open) return;
  const { list, ended, summary, endedList } = CHATS.dom;
  const running = S.terms.filter((t) => !t.exited);
  const over = S.terms.filter((t) => t.exited);
  if (!running.length && !reposMany()) {
    const empty = document.createElement('div');
    empty.id = 'chats-empty';
    empty.textContent = S.project ? wbLabel('No sessions running. Start one with + or from the toolbar.') : wbLabel('Open a project to start a session.');
    list.replaceChildren(empty);
  } else list.replaceChildren(...reposRows(running));
  if (S.project) list.append(reposAddButton());
  // Ended sessions: at the bottom, folded unless opened (or the one on screen is there).
  ended.hidden = !over.length;
  summary.textContent = WB_KO ? `종료됨 · ${over.length}` : wbZh(`Ended · ${over.length}`);
  if (over.includes(S.activeTerm)) ended.open = true;
  endedList.replaceChildren(...over.map(chatsRow));
}

// Watches for a press in the list; what came meanwhile is drawn once the click is through.
function chatsHoldWhilePressed(view) {
  view.addEventListener('pointerdown', (e) => { if (e.button === 0) CHATS.pressed = true; }, true);
  if (CHATS.holds) return;
  CHATS.holds = true;
  const done = () => {
    if (!CHATS.pressed) return;
    setTimeout(() => { CHATS.pressed = false; if (CHATS.late) { CHATS.late = false; chatsRender(); } }, 0);
  };
  for (const k of ['pointerup', 'pointercancel']) window.addEventListener(k, done, true);
  window.addEventListener('blur', done); // the window's own, not the terminal losing focus to the press
}

function chatsRow(t) {
  const st = SessionStatus.get(t.id);
  const row = document.createElement('div');
  row.className = `chat-row${t === S.activeTerm ? ' active' : ''}${st.state ? ' ' + st.state : ''}${t.exited ? ' exited' : ''}`;
  row.dataset.term = t.id;
  row.dataset.state = st.state || 'none';
  const kind = SessionStatus.kind(t.id);
  row.dataset.kind = kind || 'none';
  row.setAttribute('role', 'option');
  row.tabIndex = t === S.activeTerm ? 0 : -1;
  row.setAttribute('aria-selected', String(t === S.activeTerm));
  const status = document.createElement('span');
  status.className = 'chat-status';
  const m = SessionStatus.icon(kind);
  // No mark, no room kept for one: the agent's icon starts the row.
  if (m) { status.appendChild(m); row.appendChild(status); } else row.classList.add('no-status');
  const agentKind = t.kind === 'shell' && t.sessionId ? 'claude' : AGENT_UI[t.kind] ? t.kind : 'shell';
  row.appendChild(agentMark(agentKind));
  const main = document.createElement('div');
  main.className = 'chat-main';
  const top = document.createElement('div');
  top.className = 'chat-top';
  const name = document.createElement('span');
  name.className = 'chat-name';
  name.textContent = termName(t);
  top.appendChild(name);
  // Works in its own copy of the project (chat-copy.js).
  if (t.copy && typeof copyTag === 'function') top.appendChild(copyTag('⎇ own copy', `Works in its own copy of the project, on ${t.copy.branch}`));
  if (t.rc === 'on') { const rc = termRcBadge(t); if (rc) top.appendChild(rc); }
  const when = document.createElement('span');
  when.className = 'chat-when';
  when.textContent = st.state ? chatsWhen(st.since) : '';
  top.appendChild(when);
  // ⌘1…⌘9 (Ctrl off the Mac) switch to the first nine running chats (chat-jump.js).
  const n = t.exited ? -1 : reposRunning().indexOf(t);
  if (n >= 0 && n < 9) {
    const key = document.createElement('span');
    key.className = 'chat-key';
    key.textContent = `${wb.platform === 'darwin' ? '⌘' : 'Ctrl+'}${n + 1}`;
    key.title = WB_KO ? `${key.textContent} 키로 이 채팅으로 이동` : wbZh(`Press ${key.textContent} to switch to this chat`);
    top.appendChild(key);
  }
  const sub = document.createElement('div');
  sub.className = 'chat-sub';
  // Which agent it is, small, before what it says (a shell says nothing: its «>_» is enough).
  if (!/shell$/.test(agentKind)) {
    const who = document.createElement('span');
    who.className = 'chat-agent';
    who.textContent = AGENT_UI[agentKind]?.label || '';
    sub.appendChild(who);
  }
  const words = document.createElement('span');
  words.className = 'chat-words';
  words.textContent = st.state ? SessionStatus.words(t.id) : chatsQuietWords(t);
  words.title = words.textContent;
  // A PR or a result: its words open it.
  const link = kind === 'pr' || kind === 'result' ? SessionStatus.info(t.id).link : null;
  if (link) { words.classList.add('chat-link'); words.title = WB_KO ? `${link.href || link.path} 열기` : wbZh(`Open ${link.href || link.path}`); }
  sub.appendChild(words);
  // What it changed and isn't committed (chat-changes.js): opens Changes with just those files.
  const files = typeof chatFilesLink === 'function' ? chatFilesLink(t) : null;
  if (files) sub.appendChild(files);
  const gauge = typeof termUsageBadge === 'function' ? termUsageBadge(t) : null;
  if (gauge) sub.appendChild(gauge);
  main.append(top, sub);
  row.appendChild(main);
  row.title = termName(t);
  // Unread (a blue dot, the name bold) and muted (🔕, a grey dot): chat-unread.js.
  if (typeof unreadDecorate === 'function') unreadDecorate(row, t);
  row.addEventListener('click', (e) => {
    if (e.target.closest('.tab-usage, .chat-rename, .chat-more')) return;
    // A double click on the name renames (told by the click count: the first click redraws the list).
    if (e.detail === 2 && e.target.closest('.chat-name')) { chatsRename(t); return; }
    if (e.detail > 1) return;
    if (e.target.closest('.chat-link')) SessionStatus.open(t.id);
    $('#term-area').classList.remove('collapsed');
    reposShow(t);
  });
  // Its ⋯ menu (chat-actions.js), from the button or a right click.
  if (typeof chatMoreButton === 'function') row.appendChild(chatMoreButton(t, 'list'));
  row.addEventListener('contextmenu', (e) => {
    if (typeof chatMenu !== 'function' || e.target.closest('.chat-rename')) return;
    e.preventDefault();
    chatMenu(t, { x: e.clientX, y: e.clientY }, 'list');
  });
  return row;
}

// ---------------------------------------------------------------- previous / next chat

// ⌥↑/⌥↓ (Alt+↑/↓), as in Slack, Telegram and Time, also from the terminal: the list takes them before
// the terminal does (Claude Code's own ⌥↑/⌥↓ give way; the owner's call). ⌥⇧↑/⌥⇧↓ do the same, as
// before. Not ⌥⌘↑/⌥⌘↓ (Ctrl+Alt): the browser keeps those for the previous / next tab whatever the
// page does. The code editor keeps them all (move / copy the line up or down), and so does a rename.
function chatsStepKeys(e) {
  if (!CHATS.on || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  if (document.body.classList.contains('studio-view')) return; // Studio's own (studio-find.js)
  if (!(e.altKey && !e.metaKey && !e.ctrlKey)) return;
  if (e.target?.closest?.('.monaco-editor, .chat-rename')) return;
  e.preventDefault();
  e.stopPropagation();
  chatsStep(e.key === 'ArrowDown' ? 1 : -1);
}

// The chats in the list's order (the ended ones only while their group is open); stops at the ends.
function chatsStep(dir) {
  if (!CHATS.on) return null;
  const running = reposRunning();
  const ended = CHATS.dom?.ended.open ? S.terms.filter((x) => x.exited) : [];
  const order = [...running, ...ended];
  if (!order.length) return null;
  const i = order.indexOf(S.activeTerm);
  const next = order[i < 0 ? (dir > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, i + dir))];
  if (next !== S.activeTerm) {
    $('#term-area').classList.remove('collapsed');
    reposShow(next).then(chatsRender);
  }
  const row = CHATS.dom?.view.querySelector(`.chat-row[data-term="${CSS.escape(next.id)}"]`);
  row?.scrollIntoView({ block: 'nearest' });
  return next;
}

// ---------------------------------------------------------------- renaming a session

function chatsKeys(e) {
  if (e.key !== 'F2' || e.target.closest('.chat-rename')) return;
  const row = e.target.closest('.chat-row');
  const t = row ? S.terms.find((x) => x.id === row.dataset.term) : S.activeTerm;
  if (!t) return;
  e.preventDefault();
  chatsRename(t);
}

// The name in place: Enter keeps it, Esc goes back, leaving the field keeps it (as on the tab).
function chatsRename(t) {
  if (!CHATS.on || CHATS.renaming) return;
  const nameEl = CHATS.dom.view.querySelector(`.chat-row[data-term="${CSS.escape(t.id)}"] .chat-name`);
  if (!nameEl) return;
  CHATS.renaming = t;
  S.renamingTerm = t;
  const input = document.createElement('input');
  input.className = 'chat-rename';
  input.value = termName(t);
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Session name');
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    CHATS.renaming = null;
    S.renamingTerm = null;
    // Empty: back to the name the program gives (saveTermName's rule).
    if (keep && input.value.trim() !== termName(t)) saveTermName(t, input.value.trim().slice(0, 80));
    renderTermTabs();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
}

// A name given by hand becomes Claude Code's own name too (/rename: what `claude --resume` and
// claude.ai show), typed into the session only while it is idle with an empty prompt, so a running
// turn or half-typed text is never touched. Until then it waits; a newer name replaces it.
// Idle by its hooks is not enough: a chat that just started is "idle" before Claude Code has drawn its
// prompt, and what was typed then stayed in the input (07.12: "/rename Meridian MacOS" ran into the
// person's next message). So its empty prompt must be on the screen, and the line must be taken (the
// prompt empty again); if it isn't, the line is taken back out (Ctrl+U), never left half-sent.
const CHATS_RENAMES = new Map(); // termId -> name
function chatsRenamed(t, name) {
  if (!CHATS.on || !termIsClaude(t) || t.exited) return;
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80);
  if (!clean) { CHATS_RENAMES.delete(t.id); return; }
  CHATS_RENAMES.set(t.id, clean);
  chatsFlushRenames();
}

function chatsFlushRenames() {
  clearTimeout(CHATS.renameTimer);
  for (const [id, name] of CHATS_RENAMES) {
    const t = S.terms.find((x) => x.id === id);
    if (!t || t.exited || !termIsClaude(t)) { CHATS_RENAMES.delete(id); continue; }
    const state = SessionStatus.get(id).state;
    if ((state !== 'idle' && state !== 'done') || (t.typed || '').length) continue;
    if (CHATS.renameSent?.has(id) || claudePrompt(t) !== '') continue;
    CHATS_RENAMES.delete(id);
    typeIntoPrompt(t, `/rename ${name}`);
  }
  // Waiting on an empty prompt: the status says when it's idle; typing is looked at again shortly.
  if (CHATS_RENAMES.size) CHATS.renameTimer = setTimeout(chatsFlushRenames, 1000);
}

// What is typed in Claude Code's prompt on the screen: '' when it's empty (its dim placeholder isn't
// text), null when no prompt is drawn (starting, a menu or a dialog open). Its prompt is the last line
// on screen that starts with ❯ or > and has a box rule (─) right above it.
function claudePrompt(t) {
  const b = t.xterm.buffer.active;
  const cell = b.getNullCell();
  for (let y = b.viewportY + t.xterm.rows - 1; y > b.viewportY; y--) {
    const line = b.getLine(y);
    const text = line?.translateToString(true) || '';
    const m = /^\s*[❯>]\s?/.exec(text);
    if (!m) continue;
    const above = b.getLine(y - 1)?.translateToString(true) || '';
    if (!/^\s*─{8,}/.test(above)) return null;
    let typed = '';
    for (let x = m[0].length; x < line.length; x++) {
      line.getCell(x, cell);
      const ch = cell.getChars();
      if (ch && !cell.isDim()) typed += ch;
      else if (ch) typed += ' ';
    }
    return typed.trim();
  }
  return null;
}

// One line typed into Claude Code's empty prompt and sent; checked that it was taken (the prompt empty,
// or gone while the command runs) within a few seconds, else taken back out with Ctrl+U.
function typeIntoPrompt(t, line) {
  CHATS.renameSent = CHATS.renameSent || new Set();
  CHATS.renameSent.add(t.id);
  wb.ptyWrite(t.id, line);
  setTimeout(() => {
    if (!t.exited) wb.ptyWrite(t.id, '\r');
    const started = Date.now();
    const check = () => {
      if (t.exited || t.closed) { CHATS.renameSent.delete(t.id); return; }
      const now = claudePrompt(t);
      if (now === '' || now === null) { CHATS.renameSent.delete(t.id); return; }
      if (Date.now() - started < 4000) { setTimeout(check, 200); return; }
      // Still sitting there unsent: out again, the whole line, so the next keystrokes are the person's.
      if (now.includes(line.slice(0, 20))) wb.ptyWrite(t.id, '\x15');
      CHATS.renameSent.delete(t.id);
    };
    setTimeout(check, 300);
  }, 150);
}

document.addEventListener('DOMContentLoaded', () => chatsStart());

// Studio went out of sight: the list says what is on screen again.
addEventListener('studio-hidden', () => chatsReport());
