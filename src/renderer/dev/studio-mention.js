/* Meridian Studio — the lists that open while the person types a message.
 *
 * «@»: a file or a folder of the chat's own folder, found by its name, put into the message as «@path»
 * (the agents read it so; with spaces, in quotes). «/» at the start: Claude Code's commands that make
 * sense in a chat, and the repository's own commands and skills (.claude/commands, .claude/skills).
 */
/* global wb, ST, stAgentForNew, S, STF, $, esc, icon, basename, stfFind, stfNames, stfPlace, stfRender, stfCopy, stGrow, stRenderSend, stCurrent */
const STN = { from: -1, at: 0, hits: [], shut: '', key: '' };
const STN_LABEL = { ru: 'Файлы и папки', en: 'Files and folders', ko: '파일과 폴더' };

// The «@…» the cursor stands in: { from, query }, or null. (Not in the middle of a word: an e-mail.)
function stnAt(value, caret) {
  const m = /(?:^|[\s(])@([^\s@"]*)$/.exec(value.slice(0, caret));
  return m ? { from: caret - m[1].length - 1, query: m[1] } : null;
}
// «/» and a command's name being typed, alone in the message.
const stnSlash = (value, caret) => { const m = /^\/([\w:.-]*)$/.exec(value.slice(0, caret)); return m && !value.slice(caret).trim() ? { from: 0, query: m[1], slash: true } : null; };
const STN_COMMANDS = {
  ru: { compact: 'сжать разговор, чтобы освободить место', init: 'описать проект в CLAUDE.md', review: 'проверить изменения', 'security-review': 'поискать уязвимости в изменениях', own: 'команда репозитория', skill: 'скилл репозитория' },
  en: { compact: 'shorten the conversation to free up room', init: 'describe the project in CLAUDE.md', review: 'review the changes', 'security-review': 'look for vulnerabilities in the changes', own: 'the repository’s command', skill: 'the repository’s skill' },
  ko: { compact: '대화를 압축해 공간 확보', init: 'CLAUDE.md에 프로젝트 설명 작성', review: '변경 사항 검토', 'security-review': '변경 사항의 취약점 찾기', own: '저장소 명령', skill: '저장소 스킬' },
};
async function stnCommands() {
  const w = STN_COMMANDS[ST.lang] || STN_COMMANDS.en;
  const list = (dir) => wb.list(dir, { showHidden: false }).then((r) => r.entries || [], () => []);
  const [own, skills] = await Promise.all([list('.claude/commands'), list('.claude/skills')]);
  const out = new Map();
  for (const e of skills) if (e.type === 'dir') out.set(e.name, w.skill);
  for (const e of own) if (e.type !== 'dir' && e.name.endsWith('.md')) out.set(e.name.slice(0, -3), w.own);
  for (const c of ['compact', 'init', 'review', 'security-review']) if (!out.has(c)) out.set(c, w[c]);
  return out;
}

// Files and the folders above them (a folder ends with «/»).
function stnNames(names) {
  const dirs = new Set();
  for (const n of names) for (let i = n.indexOf('/'); i > 0; i = n.indexOf('/', i + 1)) dirs.add(n.slice(0, i + 1));
  return [...dirs, ...names];
}
const stnShut = () => { STN.from = -1; STN.hits = []; STN.commands = null; const el = $('#st-mention'); if (el) el.hidden = true; };

async function stnLook() {
  const input = $('#st-input'), box = $('#st-mention');
  const t = stCurrent();
  const claude = (t && !t.exited ? t.kind : stAgentForNew()) === 'claude';
  const at = S.project && document.activeElement === input && input.selectionStart === input.selectionEnd ? (claude && stnSlash(input.value, input.selectionStart)) || stnAt(input.value, input.selectionStart) : null;
  if (!at || STN.shut === `${at.from}`) { if (!at) STN.shut = ''; return stnShut(); }
  if (at.slash) {
    if (STN.from !== 0 || !STN.commands) { STN.at = 0; STN.commands = await stnCommands(); }
    if (at.query !== STN.query) STN.at = 0;
    Object.assign(STN, { from: 0, query: at.query, key: '/' });
    STN.hits = stfFind([...STN.commands.keys()], at.query, 12).map((c) => `/${c}`);
    return stnShow(box, STN.hits.map((c) => [c, 'bolt', c, STN.commands.get(c.slice(1))]));
  }
  STN.commands = null;
  // The names are those of Files; asked again at each new «@» (agents add files).
  const key = `${S.project.root}|${stfCopy()}`;
  if (STF.key !== key) { STF.key = key; STF.note = null; }
  const place = stfPlace();
  const fresh = STN.from !== at.from || STN.key !== key;
  STN.key = key;
  if (fresh) { STN.at = 0; const asked = stfNames(place); if (!place.names?.length) { await asked; return stnLook(); } asked.then(() => STN.from >= 0 && stnLook()); }
  if (at.query !== STN.query) STN.at = 0;
  STN.from = at.from;
  STN.query = at.query;
  STN.hits = stfFind(stnNames(place.names || []), at.query, 8);
  stnShow(box, STN.hits.map((p) => { const dir = p.endsWith('/'), path = dir ? p.slice(0, -1) : p; return [p, dir ? 'folder' : 'file', basename(path), path.slice(0, Math.max(0, path.lastIndexOf('/')))]; }));
}
// rows: [what is put in, icon, name, small words]
function stnShow(box, rows) {
  if (!rows.length) { box.hidden = true; return; }
  STN.at = Math.min(STN.at, rows.length - 1);
  const html = rows.map(([put, ic, name, small], i) => `<button type="button" role="option" aria-selected="${i === STN.at}" class="st-fl${i === STN.at ? ' on' : ''}" data-mention="${esc(put)}">${icon(ic, 14)}<span>${esc(name)}<small>${esc(small)}</small></span></button>`).join('');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  box.hidden = false;
}
function stnPut(path) {
  const input = $('#st-input');
  const text = STN.key === '/' ? `${path} ` : /\s/.test(path) ? `@"${path}" ` : `@${path} `;
  input.focus({ preventScroll: true });
  input.setSelectionRange(STN.from, input.selectionStart);
  // (Typed in, so ⌘Z takes it back.)
  if (!document.execCommand('insertText', false, text)) input.setRangeText(text, STN.from, input.selectionEnd, 'end');
  stnShut();
  stGrow();
  stRenderSend(stCurrent());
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
