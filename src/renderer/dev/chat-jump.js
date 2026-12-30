/* Meridian Workbench — Jump to chat (⌘J, Ctrl+J off the Mac) and ⌘1…⌘9 (Ctrl+1…9).
 *
 * ⌘J opens a box over the Workbench: typing filters the chats by name (and agent), ↑↓ choose, Enter
 * opens the chosen one. When nothing matches, Enter (or ⌘↩ at any time) starts a new Claude Code chat
 * whose first message is what was typed. Esc or a click outside closes it.
 * ⌘1…⌘9 switch straight to the first nine running chats, in the Chats list's order (the list shows
 * the keys). A key with no chat behind it (⌘7 with six chats) isn't taken: the browser does what it
 * does with it elsewhere. The browser hands these keys to the Workbench first (they are the browser's
 * Ask and tab keys in every other page).
 */
const JUMP = { el: null, q: '', sel: 0, back: null };

const jumpMod = (e) => (wb.platform === 'darwin' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey;
const jumpKeyText = (k) => `${wb.platform === 'darwin' ? '⌘' : 'Ctrl+'}${k}`;
const jumpRunning = () => reposRunning();

function jumpMatches() {
  const q = JUMP.q.trim().toLowerCase();
  const all = jumpRunning();
  if (!q) return all;
  return all.filter((t) => {
    const agent = t.kind === 'shell' && t.sessionId ? 'Claude Code' : AGENT_UI[t.kind]?.label || 'Shell';
    return termName(t).toLowerCase().includes(q) || (reposMany() && reposName(reposOf(t)).toLowerCase().includes(q)) || agent.toLowerCase().includes(q);
  });
}

function jumpOpen() {
  if (!S.project) { toast(wbLabel('Open a project first')); return; }
  if (JUMP.el) { JUMP.el.querySelector('input').select(); return; }
  JUMP.back = document.activeElement;
  JUMP.q = '';
  JUMP.sel = 0;
  const shield = document.createElement('div');
  shield.id = 'jump-shield';
  shield.addEventListener('pointerdown', (e) => { if (e.target === shield) jumpClose(); });
  const box = document.createElement('div');
  box.id = 'jump';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', WB_KO ? '채팅으로 이동' : wbZh('Jump to chat'));
  const input = document.createElement('input');
  input.id = 'jump-q';
  input.placeholder = wbLabel('Find a chat or start one…');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Find a chat or start one');
  input.addEventListener('input', () => { JUMP.q = input.value; JUMP.sel = 0; jumpDraw(); });
  input.addEventListener('keydown', jumpKeys);
  const list = document.createElement('div');
  list.id = 'jump-list';
  list.setAttribute('role', 'listbox');
  const foot = document.createElement('div');
  foot.className = 'jump-foot';
  for (const t of ['↑↓ choose', '↩ open', `${jumpKeyText('↩')} new chat`, 'esc close']) foot.append(h('span', '', t));
  box.append(input, list, foot);
  shield.append(box);
  document.body.append(shield);
  JUMP.el = shield;
  jumpDraw();
  input.focus();
}

function jumpClose({ restore = true } = {}) {
  if (!JUMP.el) return;
  JUMP.el.remove();
  JUMP.el = null;
  if (restore && JUMP.back?.isConnected) JUMP.back.focus?.();
  JUMP.back = null;
}

function jumpDraw() {
  if (!JUMP.el) return;
  const list = JUMP.el.querySelector('#jump-list');
  const found = jumpMatches();
  const running = jumpRunning();
  const q = JUMP.q.trim();
  const count = found.length + (q ? 1 : 0);
  JUMP.sel = Math.max(0, Math.min(JUMP.sel, count - 1));
  const rows = [h('div', 'jump-group', found.length ? 'Chats' : q ? 'No chat matches' : 'No chats yet')];
  found.forEach((t, i) => {
    const r = h('div', 'jump-row' + (i === JUMP.sel ? ' sel' : ''));
    r.dataset.term = t.id;
    r.setAttribute('role', 'option');
    r.setAttribute('aria-selected', String(i === JUMP.sel));
    const k = SessionStatus.kind(t.id);
    const mark = (k && SessionStatus.icon(k, 11)) || h('span', 'chg-dot');
    const n = running.indexOf(t);
    const st = SessionStatus.get(t.id);
    r.append(mark, h('span', 'jump-name', reposMany() ? `${termName(t)} · ${reposName(reposOf(t))}` : termName(t)), n < 9 ? h('kbd', 'jump-key', jumpKeyText(n + 1)) : h('span', ''),
      h('span', 'jump-sub', st.state ? SessionStatus.words(t.id) : chatsQuietWords(t)));
    r.addEventListener('click', () => jumpPick(i));
    r.addEventListener('mousemove', () => { if (JUMP.sel !== i) { JUMP.sel = i; jumpDraw(); } });
    rows.push(r);
  });
  if (q) {
    const i = found.length;
    const r = h('div', 'jump-row jump-new' + (i === JUMP.sel ? ' sel' : ''));
    r.setAttribute('role', 'option');
    r.append(h('span', 'jump-plus', '+'), h('span', 'jump-name', `New Claude Code chat: “${q}”`), h('kbd', 'jump-key', '↩'),
      h('span', 'jump-sub', 'Starts with this as its first message'));
    r.addEventListener('click', () => jumpPick(i));
    rows.push(r);
  }
  list.replaceChildren(...rows);
  list.querySelector('.jump-row.sel')?.scrollIntoView({ block: 'nearest' });
}

function jumpKeys(e) {
  const count = jumpMatches().length + (JUMP.q.trim() ? 1 : 0);
  if (e.key === 'ArrowDown') { e.preventDefault(); JUMP.sel = Math.min(count - 1, JUMP.sel + 1); jumpDraw(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); JUMP.sel = Math.max(0, JUMP.sel - 1); jumpDraw(); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (e.isComposing) return;
    jumpPick(jumpMod(e) ? jumpMatches().length : JUMP.sel);
  } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); jumpClose(); }
}

async function jumpPick(i) {
  const found = jumpMatches();
  const q = JUMP.q.trim();
  if (i < found.length) {
    const t = found[i];
    jumpClose({ restore: false });
    jumpShow(t);
    return;
  }
  if (!q) return;
  jumpClose({ restore: false });
  await jumpNewChat(q);
}

// A chat shown: the Chats list, its terminal focused.
function jumpShow(t) {
  if (typeof chatsOpen === 'function' && !CHATS.open) chatsOpen(true);
  if (SCM.open) scmSetOpen(false);
  $('#term-area').classList.remove('collapsed');
  reposShow(t).then(() => { if (typeof chatsRender === 'function') chatsRender(); });
}

// A new Claude Code chat, its first message typed in and sent once it is ready.
async function jumpNewChat(text) {
  const t = await launch('claude');
  if (!t) return null;
  if (typeof chatsOpen === 'function' && !CHATS.open) chatsOpen(true);
  typeRequest(t, text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim());
  return t;
}

// ⌘J and ⌘1…⌘9 anywhere in the Workbench (the terminal and the editor too), before their own keys.
function jumpGlobalKeys(e) {
  if (e.type !== 'keydown' || !jumpMod(e) || e.shiftKey) return;
  if (document.body.classList.contains('studio-view')) return;
  const k = e.code === 'KeyJ' ? 'j' : /^Digit[1-9]$/.test(e.code) ? e.code.slice(5) : /^Numpad[1-9]$/.test(e.code) ? e.code.slice(6) : '';
  if (!k) return;
  if (k === 'j') {
    if (!S.project) return;
    e.preventDefault();
    e.stopPropagation();
    if (JUMP.el) jumpClose(); else jumpOpen();
    return;
  }
  const t = jumpRunning()[Number(k) - 1];
  if (!t) return; // the browser's own ⌘N
  e.preventDefault();
  e.stopPropagation();
  if (JUMP.el) jumpClose({ restore: false });
  jumpShow(t);
}

document.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('keydown', jumpGlobalKeys, true);
  // The button in the Chats list's head.
  const head = document.querySelector('#chats-view .chats-head');
  if (head) {
    const b = document.createElement('button');
    b.id = 'jump-btn';
    b.className = 'chip jump-chip';
    b.title = WB_KO ? `채팅으로 이동 (${jumpKeyText('J')})` : wbZh(`Jump to chat (${jumpKeyText('J')})`);
    b.append(h('span', 'jump-label', WB_KO ? '채팅으로 이동' : wbZh('Jump to chat')), h('kbd', '', jumpKeyText('J')));
    b.addEventListener('click', jumpOpen);
    head.querySelector('#chats-new')?.before(b);
  }
  if (typeof SessionStatus !== 'undefined') SessionStatus.onChange(() => jumpDraw());
});
