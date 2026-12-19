/* Meridian Workbench — Unread and Mute for chats (the Chats list, the ⋯ menu).
 *
 * Unread: a chat that finished a turn or started waiting for the person (its hooks say so:
 * SessionStatus 'done' or 'needs') while it wasn't the one on screen gets a blue dot and a bold name,
 * until it is opened. The ⋯ menu has "Mark as Unread" / "Mark as Read".
 * Mute: "Mute" / "Unmute" in the ⋯ menu. A muted chat sends no notifications and no sounds and isn't
 * counted in the app icon's badge or the Workbench's mark (Meridian is told which chats are muted with
 * the list's report, SessionStatus.report); its dot is grey and 🔕 stands by its name.
 * Both go with the chat: in its terminal's meta (so they survive the Workbench tab closing and Meridian
 * restarting while the session host runs it) and with the saved sessions (after a reboot).
 */
const UNREAD = { last: new Map(), shown: '' };

const chatUnread = (t) => !!t?.unread;
const chatMuted = (t) => !!t?.muted;

// The chat on screen now: '' while the Workbench is hidden, the terminal folded or Studio in front.
function unreadShownId() {
  const t = S.activeTerm;
  if (!t || document.visibilityState !== 'visible' || document.body.classList.contains('studio-view')) return '';
  return $('#term-area')?.classList.contains('collapsed') ? '' : t.id;
}

function chatSetUnread(t, on) {
  if (!t || t.closed || !!t.unread === !!on) return;
  t.unread = !!on;
  syncTermMeta(t);
  saveClaudeSessions();
  if (typeof chatsRender === 'function') chatsRender();
}

function chatSetMuted(t, on) {
  if (!t || t.closed || !!t.muted === !!on) return;
  t.muted = !!on;
  syncTermMeta(t);
  saveClaudeSessions();
  if (on) toast(`“${termName(t)}” is muted: no notifications, sounds or count on the icon`, 3200);
  // The badge and Meridian's notifications follow (the list's report carries the muted chats).
  if (typeof chatsReport === 'function') chatsReport();
  if (typeof chatsRender === 'function') chatsRender();
}

// The muted chats' terminals, for the report to Meridian.
function chatMutedIds() { return S.terms.filter((t) => t.muted && !t.closed).map((t) => t.id); }

// A state change from the hooks: done or waiting while out of sight → unread.
function unreadOnStatus() {
  const shown = unreadShownId();
  for (const t of S.terms) {
    const st = SessionStatus.get(t.id).state;
    const before = UNREAD.last.get(t.id);
    UNREAD.last.set(t.id, st);
    if (before === undefined || before === st) continue;
    if ((st === 'done' || st === 'needs') && t.id !== shown && !t.exited) chatSetUnread(t, true);
  }
  for (const id of [...UNREAD.last.keys()]) if (!S.terms.some((t) => t.id === id)) UNREAD.last.delete(id);
}

// The chat on screen changed (chatsReport): the one that came into sight is read. One marked unread
// by hand while on screen stays so until it's opened again.
function unreadSeen() {
  const shown = unreadShownId();
  if (shown === UNREAD.shown) return;
  UNREAD.shown = shown;
  const t = shown && S.terms.find((x) => x.id === shown);
  if (t?.unread) chatSetUnread(t, false);
}

// Its look on a row of the Chats list (chatsRow): bold name and a dot; 🔕 by a muted one's name.
function unreadDecorate(row, t) {
  row.classList.toggle('unread', !!t.unread);
  row.classList.toggle('muted', !!t.muted);
  if (t.muted) {
    const bell = document.createElement('span');
    bell.className = 'chat-bell';
    bell.title = wbLabel('Muted');
    bell.setAttribute('aria-label', 'Muted');
    bell.textContent = '🔕';
    row.querySelector('.chat-name')?.after(bell);
  }
  if (t.unread) {
    const dot = document.createElement('span');
    dot.className = 'chat-unread-dot';
    dot.title = wbLabel('Unread');
    // Before the time on its first line (the second line's right end is the context gauge's).
    const when = row.querySelector('.chat-when');
    if (when) when.before(dot); else row.querySelector('.chat-top')?.appendChild(dot);
  }
}

addEventListener('DOMContentLoaded', () => {
  SessionStatus.onChange(unreadOnStatus);
  document.addEventListener('visibilitychange', () => unreadSeen());
});
