/* Meridian Workbench — ⇧⌘T (Ctrl+Shift+T off the Mac) reopens the chat closed last.
 *
 * A chat closed by hand (its ×, the ⋯ menu's Close, a middle click) says so in a toast with "Reopen".
 * For a minute its program goes on out of sight (as in Rex): reopened then, it is the same terminal,
 * with everything in it. After that the program is stopped, and reopening starts its saved session
 * again (`claude --resume`, `codex resume`) under its name; a shell comes back as a new shell with its
 * name. The last 10 closed are remembered, newest first; ⇧⌘T goes back through them.
 * The browser hands ⇧⌘T to the Workbench first; with nothing to reopen it isn't taken, and the browser
 * reopens its last closed tab as everywhere else.
 */
const REOPEN = { list: [], keepMs: 60_000, max: 10 };

const reopenMod = (e) => (wb.platform === 'darwin' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && e.shiftKey && !e.altKey;

// killTerm asks first: a chat closed by hand is kept here instead of stopped. False: stop it as before
// (a restart, an install run, Studio's own chats).
function reopenKeep(t, i) {
  if (!t || t.closed || t.studio || String(t.kind).startsWith('install:') || String(t.kind).startsWith('sandbox-')) return false;
  if (!RESUMABLE(t)) return false;
  const entry = {
    t, at: i, closedAt: Date.now(), root: t.root || S.project?.root || '',
    kind: t.sessionId && t.kind === 'shell' ? 'claude' : t.kind, sessionId: t.sessionId || '', shownName: termName(t),
    // A chat's own name, else its session's (Claude Code's /rename), to resume under.
    name: t.custom || (t.sessionId && typeof termSessionName === 'function' && termSessionName(t)) || '',
    mode: t.permissionMode || '', model: t.model || '', remote: !!t.remote, accountId: t.accountId, muted: !!t.muted,
    // Its own copy of the project, kept (chat-copy.js): it comes back there.
    copy: t.copy?.slug || '',
  };
  // Out of sight, still running: no longer a chat of this page (the list, the badge, the saved sessions).
  t.parked = true;
  t.el.remove();
  if (typeof wb.ptyMeta === 'function') { t.metaKey = ''; wb.ptyMeta(t.id, { name: entry.name, sessionId: entry.sessionId, closed: true }).catch(() => {}); }
  entry.timer = setTimeout(() => reopenStop(entry), REOPEN.keepMs);
  REOPEN.list.unshift(entry);
  for (const old of REOPEN.list.splice(REOPEN.max)) reopenStop(old);
  toastAction(`Closed “${entry.shownName}”. ${reopenKeyText()} brings it back.`, 'Reopen', () => reopenLast(), 6000);
  return true;
}

const reopenKeyText = () => (wb.platform === 'darwin' ? '⇧⌘T' : 'Ctrl+Shift+T');

// The minute is up: the program stopped; the entry stays, to start its session again.
function reopenStop(entry) {
  clearTimeout(entry.timer);
  const t = entry.t;
  if (!t) return;
  entry.t = null;
  wb.ptyKill(t.id).catch(() => {});
  t.closed = true;
  try { t.xterm.dispose(); } catch {}
}

// Output of a chat kept out of sight still goes into its terminal; its end, too.
function reopenParked(id) { return REOPEN.list.find((e) => e.t && e.t.id === id)?.t || null; }

// The newest one closed in this project.
const reopenNext = () => REOPEN.list.findIndex((e) => e.root === (S.project?.root || ''));

async function reopenLast() {
  const n = reopenNext();
  if (n < 0) return false;
  const [entry] = REOPEN.list.splice(n, 1);
  clearTimeout(entry.timer);
  if (typeof chatsOpen === 'function' && !CHATS.open) chatsOpen(true);
  $('#term-area').classList.remove('collapsed');
  let t = entry.t;
  if (t) {
    // The same terminal, as it was.
    entry.t = null;
    t.parked = false;
    $('#term-host').appendChild(t.el);
    S.terms.splice(Math.min(entry.at, S.terms.length), 0, t);
    t.metaKey = '';
    syncTermMeta(t);
    activateTerm(t);
  } else {
    // Its saved session again (a shell: a new one), in its place.
    const resumable = (entry.kind === 'claude' || entry.kind === 'codex') && entry.sessionId;
    t = await launch(resumable ? entry.kind : 'shell', resumable ? {
      resumeId: entry.sessionId, resumeMode: entry.mode, resumeModel: entry.model, resumeRemote: entry.remote,
      name: entry.name, ...(entry.accountId ? { accountId: entry.accountId } : {}), ...(entry.copy ? { copy: entry.copy } : {}),
    } : entry.copy ? { copy: entry.copy } : {});
    if (!t) return false;
    if (!resumable && entry.name) saveTermName(t, entry.name, { quiet: true });
    if (entry.muted) { t.muted = true; syncTermMeta(t); }
    S.terms.splice(S.terms.indexOf(t), 1);
    S.terms.splice(Math.min(entry.at, S.terms.length), 0, t);
    activateTerm(t);
  }
  saveClaudeSessions();
  if (typeof chatsRender === 'function') chatsRender();
  toast(`“${termName(t)}” is back, with its history`);
  return true;
}

// ⇧⌘T anywhere in the Workbench (the terminal and the editor too), before their own keys.
function reopenKeys(e) {
  if (e.type !== 'keydown' || e.code !== 'KeyT' || !reopenMod(e)) return;
  if (!S.project || reopenNext() < 0 || document.body.classList.contains('studio-view')) return; // the browser's own
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat) reopenLast();
}

document.addEventListener('DOMContentLoaded', () => document.addEventListener('keydown', reopenKeys, true));
