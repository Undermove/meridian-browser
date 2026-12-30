/* Meridian Studio — the lists that open while the person types a message.
 *
 * «@»: a file or a folder of the chat's own folder, found by its name, put into the message as «@path»
 * (the agents read it so; with spaces, in quotes); or another chat, which goes along as a file. «/» at the start: Claude Code's own commands,
 * and the commands and skills of the repository, the person and their plugins.
 */
/* global wb, ST, stAgentForNew, S, STF, $, esc, icon, basename, stfFind, stfSync, stfNames, stfPlace, stfRender, stfCopy, stGrow, stRenderSend, stCurrent, stTerms, stListed, stTitle, stTask, stAttach, stChatText */
const STN = { from: -1, at: 0, hits: [], shut: '', key: '' };
const STN_LABEL = { ru: 'Файлы и папки', en: 'Files and folders', ko: '파일과 폴더' };

// The «@…» the cursor stands in: { from, query }, or null. (Not in the middle of a word: an e-mail.)
function stnAt(value, caret) {
  const m = /(?:^|[\s(])@([^\s@"]*)$/.exec(value.slice(0, caret));
  return m ? { from: caret - m[1].length - 1, query: m[1] } : null;
}
// «/» and a command's name being typed, alone in the message.
const stnSlash = (value, caret) => { const m = /^\/([\w:./-]*)$/.exec(value.slice(0, caret)); return m && !value.slice(caret).trim() ? { from: 0, query: m[1], slash: true } : null; };
// Claude Code's own commands. `term`: it answers with a screen of its own to choose from, so the
// terminal opens with it. (Not here: what Studio does itself — a new chat, going back, the model.)
const STN_BUILT_IN = [
  ['compact', { ru: 'сжать разговор, чтобы освободить место', en: 'shorten the conversation to free up room', ko: '대화를 압축해 공간 확보' }],
  ['remote-control', { ru: 'продолжить этот чат на телефоне: ссылка придёт сюда', en: 'continue this chat on your phone: the link comes here', ko: '휴대폰에서 이 채팅 계속하기: 링크가 여기에 표시됩니다' }],
  ['context', { ru: 'чем занято место в разговоре', en: 'what fills the conversation', ko: '대화 공간을 차지하는 항목' }],
  ['usage', { ru: 'сколько осталось от лимита', en: 'how much of the limit is left', ko: '남은 한도' }, 'term'],
  ['init', { ru: 'описать проект в CLAUDE.md', en: 'describe the project in CLAUDE.md', ko: 'CLAUDE.md에 프로젝트 설명 작성' }],
  ['review', { ru: 'проверить изменения', en: 'review the changes', ko: '변경 사항 검토' }],
  ['security-review', { ru: 'поискать уязвимости в изменениях', en: 'look for vulnerabilities in the changes', ko: '변경 사항의 취약점 찾기' }],
  ['rename', { ru: 'назвать разговор', en: 'name the conversation', ko: '대화 이름 지정' }],
  ['memory', { ru: 'что Claude помнит о проекте', en: 'what Claude remembers about the project', ko: 'Claude가 프로젝트에 대해 기억하는 내용' }, 'term'],
  ['mcp', { ru: 'подключённые серверы MCP', en: 'connected MCP servers', ko: '연결된 MCP 서버' }, 'term'],
  ['agents', { ru: 'помощники Claude', en: 'Claude’s helpers', ko: 'Claude 보조 에이전트' }, 'term'],
  ['permissions', { ru: 'что разрешено без вопросов', en: 'what is allowed without asking', ko: '묻지 않고 허용되는 항목' }, 'term'],
  ['plugin', { ru: 'плагины Claude Code', en: 'Claude Code’s plugins', ko: 'Claude Code 플러그인' }, 'term'],
  ['hooks', { ru: 'что запускается само', en: 'what runs by itself', ko: '자동으로 실행되는 항목' }, 'term'],
  ['config', { ru: 'настройки Claude Code', en: 'Claude Code’s settings', ko: 'Claude Code 설정' }, 'term'],
  ['status', { ru: 'версия, аккаунт и подключение', en: 'version, account and connection', ko: '버전, 계정 및 연결 상태' }, 'term'],
  ['doctor', { ru: 'проверить установку Claude Code', en: 'check how Claude Code is installed', ko: 'Claude Code 설치 상태 확인' }, 'term'],
];
const STN_SOURCE = {
  ru: { repo: 'команда репозитория', you: 'твоя команда', plugin: 'команда плагина' },
  en: { repo: 'the repository’s command', you: 'your command', plugin: 'a plugin’s command' },
  ko: { repo: '저장소 명령', you: '내 명령', plugin: '플러그인 명령' },
};
// Name → its small words: Claude Code's own first, then the repository's, the person's, the plugins'.
// Claude Code's own and everyone's: the repository's, the person's, the plugins'. (Of another agent only
// the ones in its folders: claude_commands.h FindAgentCommands.)
async function stnCommands(kind = 'claude') {
  const w = STN_SOURCE[ST.lang] || STN_SOURCE.en;
  const inTerm = { ru: 'откроется терминал', en: 'opens the terminal', ko: '터미널이 열립니다' };
  const out = new Map((kind === 'claude' ? STN_BUILT_IN : []).map(([name, about, term]) => [name, `${about[ST.lang] || about.en}${term ? ` · ${inTerm[ST.lang] || inTerm.en}` : ''}`]));
  const found = typeof wb.claudeCommands === 'function' ? await Promise.resolve(wb.claudeCommands(kind)).catch(() => []) : [];
  const order = ['repo', 'you', 'plugin'];
  for (const c of (Array.isArray(found) ? found : []).sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source))) out.set(c.name, c.about || w[c.source] || '');
  return out;
}
// A command that opens a screen in the terminal: the person has to see it.
const stnOpensTerminal = (text) => { const m = /^\/([\w-]+)\s*$/.exec(text); return !!m && STN_BUILT_IN.some(([name, , term]) => term && name === m[1]); };

// Other chats by their name (the ones that said something): up to three below the files.
const STN_CHAT = { ru: 'чат', en: 'chat', ko: '채팅' };
function stnChats(query) {
  const q = query.toLowerCase();
  return stListed(stTerms()).filter((t) => t.id !== ST.current && ST.tasks.get(t.id)?.model.turns.length && stTitle(t).toLowerCase().includes(q)).slice(0, 3);
}
// What was said in another chat, as a file with the message: any agent can read it.
async function stnAddChat(id) {
  const t = stTerms().find((x) => x.id === id);
  if (!t) return;
  const name = stTitle(t);
  await stAttach([new File([stChatText(stTask(t), name)], `${name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim() || 'chat'}.md`, { type: 'text/markdown' })], false);
}

// Files and the folders above them (a folder ends with «/»).
function stnNames(names) {
  const dirs = new Set();
  for (const n of names) for (let i = n.indexOf('/'); i > 0; i = n.indexOf('/', i + 1)) dirs.add(n.slice(0, i + 1));
  return [...dirs, ...names];
}
const stnShut = () => { STN.from = -1; STN.hits = []; STN.commands = null; const el = $('#st-mention'); if (el) el.hidden = true; };

const STN_AGENTS = ['claude', 'gemini', 'qwen', 'opencode', 'droid', 'copilot'];
async function stnLook() {
  const input = $('#st-input'), box = $('#st-mention');
  const t = stCurrent();
  const kind = t && !t.exited ? t.kind : stAgentForNew();
  const at = S.project && document.activeElement === input && input.selectionStart === input.selectionEnd ? (STN_AGENTS.includes(kind) && stnSlash(input.value, input.selectionStart)) || stnAt(input.value, input.selectionStart) : null;
  if (!at || STN.shut === `${at.from}`) { if (!at) STN.shut = ''; return stnShut(); }
  if (at.slash) {
    if (STN.from !== 0 || !STN.commands || STN.kind !== kind) { STN.at = 0; STN.kind = kind; STN.commands = await stnCommands(kind); }
    if (at.query !== STN.query) STN.at = 0;
    Object.assign(STN, { from: 0, query: at.query, key: '/' });
    const names = [...STN.commands.keys()];
    STN.hits = (at.query ? stfFind(names, at.query, 60) : names).map((c) => `/${c}`);
    return stnShow(box, STN.hits.map((c) => [c, 'bolt', c, STN.commands.get(c.slice(1))]));
  }
  STN.commands = null;
  // The names are those of Files; asked again at each new «@» (agents add files).
  const key = `${S.project.root}|${stfCopy()}`;
  stfSync();
  const place = stfPlace();
  const fresh = STN.from !== at.from || STN.key !== key;
  STN.key = key;
  if (fresh) { STN.at = 0; stfNames(place).then(() => STN.from >= 0 && STN.key === key && stnLook()); }
  if (at.query !== STN.query) STN.at = 0;
  STN.from = at.from;
  STN.query = at.query;
  const chats = stnChats(at.query);
  STN.hits = [...stfFind(stnNames(place.names || []), at.query, 8), ...chats.map((t) => `chat:${t.id}`)];
  stnShow(box, STN.hits.map((p, i) => { const chat = chats[i - STN.hits.length + chats.length]; if (chat) return [p, 'bolt', stTitle(chat), STN_CHAT[ST.lang] || STN_CHAT.en]; const dir = p.endsWith('/'), path = dir ? p.slice(0, -1) : p; return [p, dir ? 'folder' : 'file', basename(path), path.slice(0, Math.max(0, path.lastIndexOf('/')))]; }));
}
// rows: [what is put in, icon, name, small words]
function stnShow(box, rows) {
  if (!rows.length) { box.hidden = true; return; }
  STN.at = Math.min(STN.at, rows.length - 1);
  const html = rows.map(([put, ic, name, small], i) => `<button type="button" role="option" aria-selected="${i === STN.at}" class="st-fl${i === STN.at ? ' on' : ''}" data-mention="${esc(put)}">${icon(ic, 14)}<span>${esc(name)}<small>${esc(small)}</small></span></button>`).join('');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  box.hidden = false;
  box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function stnPut(path) {
  const input = $('#st-input');
  const chat = STN.key !== '/' && path.startsWith('chat:') ? path.slice(5) : '';
  const text = chat ? '' : STN.key === '/' ? `${path} ` : /\s/.test(path) ? `@"${path}" ` : `@${path} `;
  input.focus({ preventScroll: true });
  input.setSelectionRange(STN.from, input.selectionStart);
  // (Typed in, so ⌘Z takes it back.)
  if (!document.execCommand(chat ? 'delete' : 'insertText', false, text)) input.setRangeText(text, STN.from, input.selectionEnd, 'end');
  stnShut();
  stGrow();
  stRenderSend(stCurrent());
  if (chat) stnAddChat(chat);
}
// The keys of the open list; true when it took the key.
function stnKey(e) {
  if (STN.from < 0 || $('#st-mention').hidden || e.isComposing) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { STN.at = (STN.at + (e.key === 'ArrowDown' ? 1 : STN.hits.length - 1)) % STN.hits.length; stnLook(); }
  else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') stnPut(STN.hits[STN.at]);
  else if (e.key === 'Escape') { STN.shut = `${STN.from}`; stnShut(); }
  else return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}
function stnBuild(el, lang) {
  const input = $('#st-input', el), box = $('#st-mention', el);
  box.setAttribute('aria-label', STN_LABEL[lang] || STN_LABEL.en);
  input.addEventListener('input', stnLook);
  input.addEventListener('click', stnLook);
  input.addEventListener('blur', stnShut);
  // (Before the box's own Enter: in the capture phase, on the form.)
  $('#st-form', el).addEventListener('keydown', (e) => { if (e.target === input) stnKey(e); }, true);
  box.addEventListener('mousedown', (e) => { e.preventDefault(); const b = e.target.closest('[data-mention]'); if (b) stnPut(b.dataset.mention); });
}
