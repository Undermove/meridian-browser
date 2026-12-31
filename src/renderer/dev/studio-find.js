/* Meridian Studio — getting around the chats: ⌘J (Ctrl+J) finds one by its name or its words, ⌘1…⌘9 go
 * to the first nine, ⌘↑ / ⌘↓ to your previous and next message, ⌥↑ / ⌥↓ through the list, ⌘[ / ⌘] back and forward; and a chat's own marks: pinned
 * (on top of the list), unread, copied as text.
 *
 * ⌘J is the browser's word for it in the Workbench too (chat-jump.js): the same keys, here with the
 * chats that are closed as well, and they open in Studio.
 */
/* global ST, S, IS_MAC, $, esc, icon, toast, stTerms, stListed, stTitle, stTask, stStatus, stDot, stRender, stOpenChat, stNewChat, stPastList, stPastOpen, stRead, stRepoName, reposOf, stlw, stAgo, stShow, copyOf, launch, reposOpen, stShownPrompt, stClean, h */
const STJ_WORDS = {
  ru: { find: 'Найти чат', ph: 'Название или слова из разговора…', open: 'Открытые', past: 'Закрытые в этом репозитории', none: 'Ничего не нашлось', newChat: 'Новый чат', pin: 'Закрепить', unpin: 'Открепить', pinned: 'Закреплённые', unread: 'Отметить непрочитанным', copy: 'Скопировать разговор', copied: 'Разговор скопирован', fork: 'Продолжить в новом чате', me: 'Я', it: 'Агент' },
  en: { find: 'Find a chat', ph: 'A name, or words from the chat…', open: 'Open', past: 'Closed, in this repository', none: 'Nothing found', newChat: 'New chat', pin: 'Pin', unpin: 'Unpin', pinned: 'Pinned', unread: 'Mark as unread', copy: 'Copy the conversation', copied: 'Conversation copied', fork: 'Continue in a new chat', me: 'Me', it: 'Agent' },
  ko: { find: '채팅 찾기', ph: '이름 또는 대화 내용…', open: '열린 채팅', past: '이 저장소의 닫힌 채팅', none: '검색 결과가 없습니다', newChat: '새 채팅', pin: '고정', unpin: '고정 해제', pinned: '고정됨', unread: '읽지 않음으로 표시', copy: '대화 복사', copied: '대화를 복사했습니다', fork: '새 채팅에서 계속', me: '나', it: '에이전트' },
};
const stjw = () => STJ_WORDS[ST.lang] || STJ_WORDS.en;

// ---------------------------------------------------------------- pinned, unread, copied

// (By the session: a chat resumed after a restart is still pinned.)
const STJ = { pins: new Set(), el: null, at: 0, past: [], rows: [] };
try { STJ.pins = new Set(JSON.parse(localStorage.getItem('wb.studioPins') || '[]').filter((x) => !/^t\d+$/.test(x))); } catch {}
const stjKey = (t) => stSession(t) || t.id;
function stjSave() {
  // (A terminal's number is another chat's after a restart: only for now.)
  try { localStorage.setItem('wb.studioPins', JSON.stringify([...STJ.pins].filter((x) => !/^t\d+$/.test(x)).slice(-200))); } catch {}
}
function stPinned(t) {
  if (stSession(t) && STJ.pins.delete(t.id)) { STJ.pins.add(stSession(t)); stjSave(); }
  return STJ.pins.has(stjKey(t));
}
function stPin(t) {
  if (stPinned(t)) STJ.pins.delete(stjKey(t)); else STJ.pins.add(stjKey(t));
  stjSave();
}
// Marked by hand: as if it had just finished. (The one on screen goes back to the list first.)
function stMarkUnread(t) {
  stTask(t).marked = true;
  if (ST.current === t.id) stNewChat();
}
// The conversation as Markdown: who said what, without the steps between.
function stChatText(k, name) {
  const w = stjw(), out = [`# ${name}`];
  for (const turn of k.model.turns) {
    if (turn.prompt) out.push(`**${w.me}:** ${stShownPrompt(stClean(turn.prompt))}`);
    const said = turn.items.filter((x) => x.type === 'text').map((x) => x.text).join('\n\n');
    if (said) out.push(`**${w.it}:** ${said}`);
  }
  return `${out.join('\n\n')}\n`;
}
// The same conversation in a session of its own: try another way, the first chat stays. (Not of a chat
// in its own copy of the project: two would write in one copy.)
// (Its id: from the status line, or from its record before that says it.)
const stSession = (t) => t.sessionId || ST.tasks.get(t.id)?.model.sessionId || '';
const stCanFork = (t) => FORKS.includes(t.kind) && !!stSession(t) && !copyOf(t) && !!ST.tasks.get(t.id)?.model.turns.length;
async function stFork(t) {
  const name = stTitle(t);
  if (t.root && t.root !== S.project?.root && !(await reposOpen(t.root))) return;
  const f = await launch(t.kind, { resumeId: stSession(t), fork: true, name: `${name} (2)`, ...(t.studio ? { studio: true, taskDir: t.taskDir || '' } : {}), ...(t.accountId ? { accountId: t.accountId } : {}) });
  if (!f) return;
  stTask(f);
  stShow('studio');
  await stOpenChat(f.id);
}
function stMenuExtra(t) {
  const w = stjw(), id = esc(t.id);
  const row = (act, ic, label) => `<button role="menuitem" data-chat-act="${act}" data-chat="${id}">${icon(ic, 13)}<span>${esc(label)}</span></button>`;
  const k = ST.tasks.get(t.id);
  const side = ST.current && t.id !== ST.current ? row('side', 'layers', stsw().menuSide) : '';
  return side + row('pin', 'pin', stPinned(t) ? w.unpin : w.pin) + (stStatus(t) === 'idle' ? row('unread', 'eyeOff', w.unread) : '') + (k?.model.turns.length ? row('copy', 'copy', w.copy) : '') + (stCanFork(t) ? row('fork', 'branch', w.fork) : '');
}
function stChatAct(e) {
  const b = e.target.closest('[data-chat-act]');
  if (!b) return false;
  const t = stTerms().find((x) => x.id === b.dataset.chat);
  ST.menuFor = '';
  if (t && b.dataset.chatAct === 'side') { STS.side = t.id; stPanel('side'); }
  if (t && b.dataset.chatAct === 'pin') stPin(t);
  if (t && b.dataset.chatAct === 'fork') stFork(t);
  if (t && b.dataset.chatAct === 'unread') stMarkUnread(t);
  if (t && b.dataset.chatAct === 'copy') navigator.clipboard.writeText(stChatText(stTask(t), stTitle(t))).then(() => toast(stjw().copied), () => {});
  stRender();
  return true;
}

// ---------------------------------------------------------------- ⌘J

const stjFlat = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ');
// Where the words stand in a chat: the piece around them, or ''.
function stjSaid(k, q) {
  for (const turn of [...(k?.model.turns || [])].reverse()) {
    for (const text of [turn.prompt, ...turn.items.filter((x) => x.type === 'text').map((x) => x.text)]) {
      const flat = String(text || '').replace(/\s+/g, ' ');
      const i = flat.toLowerCase().indexOf(q);
      if (i >= 0) return `${i > 30 ? '…' : ''}${flat.slice(Math.max(0, i - 30), i + 70)}`;
    }
  }
  return '';
}
// The chats in the order of the list.
function stOrdered() {
  const ids = [...document.querySelectorAll('#st-task-list [data-term]')].map((e) => e.dataset.term);
  const at = (t) => { const i = ids.indexOf(t.id); return i < 0 ? 1e6 : i; };
  return stListed(stTerms()).sort((a, b) => at(a) - at(b));
}
function stjFind(query) {
  const q = stjFlat(query).trim();
  const open = [], past = [];
  for (const t of stOrdered()) {
    const name = stTitle(t), repo = stRepoName(reposOf(t));
    const said = q ? stjSaid(ST.tasks.get(t.id), q) : '';
    if (!q || stjFlat(`${name} ${repo}`).includes(q) || said) open.push({ t, name, small: said || repo });
  }
  for (const e of STJ.past) if (!q ? past.length < 8 : stjFlat(e.name).includes(q)) past.push({ past: e, name: e.name || stjw().newChat, small: e.at ? stAgo(e.at) : '' });
  return [...open, ...past.slice(0, 30)];
}
function stjDraw() {
  const w = stjw();
  const q = STJ.el.querySelector('input').value;
  STJ.rows = stjFind(q);
  STJ.at = Math.max(0, Math.min(STJ.at, STJ.rows.length - 1));
  let html = '', group = '';
  STJ.rows.forEach((r, i) => {
    const g = r.past ? w.past : w.open;
    if (g !== group) { html += `<div class="st-j-g">${esc(g)}</div>`; group = g; }
    html += `<button type="button" role="option" id="st-j-${i}" class="st-j-row${i === STJ.at ? ' on' : ''}" aria-selected="${i === STJ.at}" data-j="${i}">${r.past ? icon('history', 13) : stDot(stStatus(r.t))}<span>${esc(r.name)}</span><small>${esc(r.small)}</small>${!r.past && !q && i < 9 ? `<kbd>${IS_MAC ? '⌘' : 'Ctrl+'}${i + 1}</kbd>` : ''}</button>`;
  });
  const list = STJ.el.querySelector('.st-j-list');
  list.innerHTML = html || `<div class="st-j-g">${esc(w.none)}</div>`;
  STJ.el.querySelector('input').setAttribute('aria-activedescendant', STJ.rows.length ? `st-j-${STJ.at}` : '');
  list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function stjClose() { STJ.el?.remove(); STJ.el = null; }
function stjPick(i) {
  const r = STJ.rows[i];
  if (!r) return;
  stjClose();
  if (r.past) stPastOpen(r.past); else stOpenChat(r.t.id);
}
function stjOpen() {
  const w = stjw();
  const el = document.createElement('div');
  el.id = 'st-jump';
  el.innerHTML = `<div class="st-j-box" role="dialog" aria-label="${esc(w.find)}"><input type="text" role="combobox" aria-expanded="true" aria-controls="st-j-list" placeholder="${esc(w.ph)}" aria-label="${esc(w.find)}" autocomplete="off" spellcheck="false"><div class="st-j-list" id="st-j-list" role="listbox"></div></div>`;
  STJ.el = el;
  STJ.at = 0;
  STJ.past = [];
  ST.el.appendChild(el);
  const input = el.querySelector('input');
  input.addEventListener('input', () => { STJ.at = 0; stjDraw(); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && STJ.rows.length) { STJ.at = (STJ.at + step + STJ.rows.length) % STJ.rows.length; stjDraw(); } else if (e.key === 'Enter') stjPick(STJ.at);
    else if (e.key === 'Escape') { stjClose(); $('#st-input')?.focus({ preventScroll: true }); } else if (!step) return;
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener('pointerdown', (e) => { if (e.target === el) stjClose(); });
  el.addEventListener('click', (e) => { const r = e.target.closest('[data-j]'); if (r) stjPick(Number(r.dataset.j)); });
  stjDraw();
  input.focus();
  // (Only the chat on screen is read all the time: the others catch up now, for what was said in them.)
  for (const t of stTerms()) if (t.id !== ST.current) stRead(t, stTask(t)).then(() => { if (STJ.el === el) stjDraw(); }, () => {});
  stPastList().then((list) => { STJ.past = list; if (STJ.el === el) stjDraw(); }, () => {});
}

// ---------------------------------------------------------------- your messages, one after another

function stPromptStep(dir) {
  const feed = $('#st-feed');
  const top = feed.getBoundingClientRect().top + 12;
  const all = [...feed.querySelectorAll('.st-msg-user:not(.queued)')].map((el) => ({ el, y: el.getBoundingClientRect().top - top }));
  const to = dir < 0 ? all.filter((x) => x.y < -4).pop() : all.find((x) => x.y > 4);
  if (!to) { feed.scrollTo({ top: dir < 0 ? 0 : feed.scrollHeight, behavior: 'instant' }); return; }
  feed.scrollBy({ top: to.y, behavior: 'instant' });
  to.el.classList.remove('st-hit');
  void to.el.offsetWidth;
  to.el.classList.add('st-hit');
}

// ---------------------------------------------------------------- keys

// The chats seen, for ⌘[ and ⌘]: as a browser's back and forward. '' is a new chat.
const STK = { seen: [], at: -1, going: false };
function stSeen(id) {
  if (STK.going || STK.seen[STK.at] === id) return;
  STK.seen = [...STK.seen.slice(0, STK.at + 1), id].slice(-50);
  STK.at = STK.seen.length - 1;
}
async function stGo(dir) {
  let i = STK.at + dir;
  while (i >= 0 && i < STK.seen.length && STK.seen[i] && !stTerms().some((t) => t.id === STK.seen[i])) i += dir;
  if (i < 0 || i >= STK.seen.length) return;
  STK.at = i;
  STK.going = true;
  try { await (STK.seen[i] ? stOpenChat(STK.seen[i]) : stNewChat()); } finally { STK.going = false; }
}
// ⌥↑ / ⌥↓: the chat above or below in the list, as the list shows them; stops at the ends.
function stChatStep(dir) {
  const ids = [...document.querySelectorAll('#st-task-list [data-term]')].map((e) => e.dataset.term);
  const i = ids.indexOf(ST.current);
  const id = ids[i < 0 ? (dir > 0 ? 0 : ids.length - 1) : i + dir];
  if (!id) return;
  stOpenChat(id);
  document.querySelector(`#st-task-list [data-term="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
}
// ⇧⌘, / ⇧⌘.: the tabs of the panel, around; with the panel closed, it opens.
function stTabStep(dir) {
  if (!STP.tab) { $('#st-panel-btn').click(); return; }
  const tabs = [...ST.el.querySelectorAll('.st-ptabs [data-ptab]')].filter((b) => !b.hidden).map((b) => b.dataset.ptab);
  stPanel(tabs[(tabs.indexOf(STP.tab) + dir + tabs.length) % tabs.length]);
}
// ⇧⌘T: the chat deleted last, while its toast offers that; else the newest closed one of this folder.
async function stReopen() {
  const undo = [...document.querySelectorAll('.st-undo-toast.show button')].pop();
  if (undo) { undo.click(); return; }
  const [last] = await stPastList();
  if (last) await stPastOpen(last);
}
// Where a person types, with something typed: the arrows are the text's there.
const stGoTyping = (el) => !!el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], .monaco-editor, .xterm') && !(el.id === 'st-input' && !el.value);
const stKeyText = (mac, other) => (IS_MAC ? mac : other);

// Studio's keys, before the page's own. By the key's place (e.code), so they work in any layout. The
// browser keeps some whatever a page does (⌥⌘↑/↓, ⇧⌘M): those are not used here.
document.addEventListener('keydown', (e) => {
  if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || !S.project || e.isComposing) return;
  const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const up = e.code === 'ArrowUp', arrow = up || e.code === 'ArrowDown';
  let run = null;
  if (arrow && e.altKey && !e.metaKey && !e.ctrlKey) {
    if (!e.target.closest?.('.monaco-editor, .st-rename')) run = () => stChatStep(up ? -1 : 1);
  } else if (!mod) return;
  else if (e.altKey) {
    if (e.code === 'Slash' && !e.shiftKey) run = () => { if (STO.el) stoClose(); else stoOpen(); };
  } else if (e.shiftKey) {
    run = {
      KeyO: () => stNewChat(), KeyT: () => { if (!e.repeat) stReopen(); },
      Comma: () => stTabStep(-1), Period: () => stTabStep(1), Backslash: () => { if (STP.tab) stPanelWide(); },
    }[e.code];
  } else if (arrow) { if (!stGoTyping(e.target)) run = () => stPromptStep(up ? -1 : 1); } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    // (Too narrow for the list: ⌘[ shows it, as its button does.)
    const folded = $('#st-list-h')?.getClientRects().length;
    if (!e.target.closest?.('.monaco-editor')) run = () => { if (folded && e.code === 'BracketLeft') stTasksOverlay(); else stGo(e.code === 'BracketLeft' ? -1 : 1); };
  } else if (e.code === 'KeyJ') run = () => { if (STJ.el) stjClose(); else stjOpen(); };
  else if (/^Digit[1-9]$/.test(e.code)) {
    const t = stOrdered()[Number(e.code.slice(5)) - 1];
    if (t) run = () => { stjClose(); stOpenChat(t.id); };
  }
  if (!run) return;
  e.preventDefault();
  e.stopPropagation();
  run();
}, true);
