/* Meridian Workbench — which chat changed which file.
 *
 * Claude Code's own hooks name every file a chat changes with Edit, Write, MultiEdit or NotebookEdit
 * (Mission Control keeps the list per session; SessionStatus.edits). With git's list of what isn't
 * committed (source-control.js) that says, for each changed file, the chat that last changed it:
 *   - the Chats list: "3 files" under a chat, which opens Changes with only that chat's files;
 *   - Changes: the files grouped by chat, "+" on a group stages that chat's files; files no chat
 *     changed stay in the plain "Changes" group;
 *   - Files: a dot on each file a chat changed;
 *   - the editor: "Changed by “<chat>” · 2m ago" with "Show changes" and "Open chat";
 *   - a diff: "Ask the chat about this" puts the file into that chat's prompt (not sent).
 * Nothing is guessed: a file only some other program touched belongs to no chat.
 */
const CHG = { sig: '', bar: null };

// A path in the project <-> the same file in git's list (git names it from the repository's top).
const chgRepoPath = (p) => (SCM.prefix || '') + p;
const chgProjectPath = (p) => (SCM.prefix && p.startsWith(SCM.prefix) ? p.slice(SCM.prefix.length) : SCM.prefix ? null : p);

// The chat (a terminal of this Workbench, running or ended) that last changed `path` (project-relative).
function chatOfPath(path) {
  if (!path || typeof SessionStatus === 'undefined') return null;
  const ids = S.terms.map((t) => t.id);
  const hit = SessionStatus.editedBy(path, ids);
  if (!hit) return null;
  const t = S.terms.find((x) => x.id === hit.id);
  return t ? { t, at: hit.at } : null;
}

// The chat behind one of git's changed files (repository-relative), only in the project's own repository.
function chatOfRepoFile(repoPath) {
  if (SCM.root) return null;
  const p = chgProjectPath(repoPath);
  return p == null ? null : chatOfPath(p);
}

// git's changed files (staged or not, each once) that chat `t` changed last.
function chatChangedFiles(t) {
  if (!SCM.repo || SCM.root) return [];
  const seen = new Set();
  const out = [];
  for (const f of [...SCM.changes, ...SCM.staged]) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    if (chatOfRepoFile(f.path)?.t === t) out.push(f);
  }
  return out;
}

function chgWhen(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// The chat's mark: its status icon when it has one, else a dot in the space colour.
function chgMark(t) {
  const k = typeof SessionStatus !== 'undefined' ? SessionStatus.kind(t.id) : '';
  const m = k ? SessionStatus.icon(k, 11) : null;
  if (m) return m;
  const d = document.createElement('span');
  d.className = 'chg-dot';
  return d;
}

// Shows chat `t` (the Chats list, its terminal).
function chgOpenChat(t) {
  if (typeof chatsOpen === 'function') chatsOpen(true);
  if (SCM.open) scmSetOpen(false);
  $('#term-area').classList.remove('collapsed');
  reposShow(t);
  if (typeof chatsRender === 'function') chatsRender();
}

// "N files" under a chat: Changes, with only that chat's files.
function chatShowFiles(t) {
  SCM.only = t.id;
  if (SCM.mode !== 'changes') SCM.mode = 'changes';
  if (typeof chatsOpen === 'function' && CHATS.open) {
    CHATS.open = false;
    store('chatsView', 'files');
    delete $('#tree-pane').dataset.left;
    CHATS.dom.btn.classList.remove('on');
  }
  scmSetOpen(true);
  scmRender();
}

// The file goes into the chat's prompt as Claude Code's @-mention, not sent.
function chatAskAbout(t, projectPath) {
  if (!t || t.exited) { toast(wbLabel('That chat has ended')); return; }
  chgOpenChat(t);
  wb.ptyWrite(t.id, `\x1b[200~@${String(projectPath).replace(/[\x00-\x1f\x7f-\x9f]/g, '')} \x1b[201~`);
  toast(wbLabel('The file is in the chat’s prompt'));
}

// ------------------------------------------------------------ the Chats list

// The link under a chat's row ("3 files"), or null.
function chatFilesLink(t) {
  const n = chatChangedFiles(t).length;
  if (!n) return null;
  const a = document.createElement('button');
  a.className = 'chat-files';
  a.textContent = `${n} file${n === 1 ? '' : 's'}`;
  a.title = wbLabel('What this chat changed');
  a.addEventListener('click', (e) => { e.stopPropagation(); chatShowFiles(t); });
  return a;
}

// ------------------------------------------------------------ Files

// A dot on a file in the tree that a chat changed and that isn't committed.
function chatTreeMark(row, path) {
  const c = CHG.changed?.get(path);
  if (!c) return;
  const d = document.createElement('span');
  d.className = 'chg-tree-dot';
  d.title = WB_KO ? `‘${termName(c.t)}’에서 변경함` : wbZh(`Changed by “${termName(c.t)}”`);
  row.querySelector('.label')?.after(d);
}

// ------------------------------------------------------------ the editor

function chatEditorBar() {
  let bar = document.getElementById('chat-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'chat-bar';
    bar.hidden = true;
    $('#editor-banner').after(bar);
  }
  const tab = S.activeTab;
  const c = tab && !tab.special ? CHG.changed?.get(tab.path) : null;
  if (!c) { bar.hidden = true; bar.replaceChildren(); CHG.bar = null; return; }
  bar.hidden = false;
  // Drawn again only when it says something else: a button replaced between the press and the release
  // loses the click.
  const says = [tab.path, c.t.id, termName(c.t), chgWhen(c.at), typeof SessionStatus !== 'undefined' ? SessionStatus.kind(c.t.id) : ''].join('\n');
  if (CHG.bar === says) return;
  CHG.bar = says;
  const by = document.createElement('span');
  by.className = 'chg-by';
  by.append(chgMark(c.t), document.createTextNode(`Changed by “${termName(c.t)}” · ${chgWhen(c.at)}`));
  const show = btn('Show changes', 'small chg-show', () => { const f = CHG.changed?.get(tab.path)?.file; if (f) scmShowDiff(f, !SCM.changes.includes(f)); });
  const open = btn('Open chat', 'small chg-open', () => chgOpenChat(c.t));
  bar.replaceChildren(by, h('span', 'grow'), show, open);
}

// ------------------------------------------------------------ a diff

// What the diff's bar adds for a file a chat changed: who, Stage / Discard, Ask the chat about this.
function chatDiffBar(file, staged) {
  const head = document.querySelector('#diff-pane .diff-head');
  if (!head) return;
  head.querySelectorAll('.chg-x').forEach((e) => e.remove());
  const before = head.querySelector('.grow');
  const add = (el) => { el.classList.add('chg-x'); before.after(el); };
  const items = [];
  if (!SCM.root && !file.committed) {
    items.push(staged ? btn('Unstage', 'small', () => scmUnstage([file.path])) : btn('Stage', 'small chg-stage', () => scmStage([file.path])));
    if (!staged) items.push(btn('Discard', 'small', () => scmDiscard(file)));
  }
  const c = chatOfRepoFile(file.path);
  if (c) {
    const p = chgProjectPath(file.path);
    items.push(btn('Ask the chat about this', 'small chg-ask', () => chatAskAbout(c.t, p), `Puts ${p} into “${termName(c.t)}”’s prompt; you send it`));
    const by = h('span', 'chg-by');
    by.append(chgMark(c.t), document.createTextNode(`“${termName(c.t)}”`));
    items.push(by);
  }
  for (const el of items.reverse()) add(el);
}

// ------------------------------------------------------------ keeping it current

// Which changed file belongs to which chat: drawn again only when that changes.
function chgUpdate() {
  const map = new Map(); // project path -> { t, at, file }
  if (SCM.repo && !SCM.root) {
    for (const f of [...SCM.staged, ...SCM.changes]) {
      const p = chgProjectPath(f.path);
      if (p == null || map.has(p)) continue;
      const c = chatOfPath(p);
      if (c) map.set(p, { ...c, file: f });
    }
  }
  CHG.changed = map;
  const sig = [...map].map(([p, c]) => `${p}\t${c.t.id}\t${c.at}\t${termName(c.t)}`).join('\n');
  if (sig === CHG.sig) { chatEditorBar(); return; }
  CHG.sig = sig;
  if (typeof markTreeDirty === 'function') markTreeDirty();
  if (typeof chatsRender === 'function') chatsRender();
  if (SCM.open) scmRenderPane();
  chatEditorBar();
}

document.addEventListener('DOMContentLoaded', () => {
  if (typeof SessionStatus !== 'undefined') SessionStatus.onChange(() => chgUpdate());
  bus.addEventListener('project', () => { SessionStatus?.forgetEdits?.(); CHG.sig = ''; CHG.changed = new Map(); });
  setInterval(() => { if (!document.hidden) chatEditorBar(); }, 30000);
});
