/* Meridian Studio — its settings: which key sends, what a message sent while the agent works does, the
 * agent's steps shown or folded, the order of the chats, a sound; and what the agent has in this
 * project: its commands and skills, its MCP servers, plugins.
 * And a second chat beside the first («Next to it», a tab of the panel): read, answered, written to.
 */
/* global PRO, refreshVault, editSecret, createConventions, stfGo, stColumnsFit, ST, STP, S, IS_MAC, wb, $, esc, icon, stTask, stTerms, stListed, stCurrent, stStatus, stTitle, stRepoName, reposOf, stRender, stDot, stText, stClean, stShownPrompt, stType, stOpenChat, stShow, stPanel, stAsideOpen, stReadOlder, stPastLoad, stPastSave, confirmBox, toast, stKey, stIsClaude, stRead, stpw, stPluginsOpen, stQueueSeq:writable, STB, stBrowserPref, stBrowserPrefClick, stBrowserKeep */
const STS_WORDS = {
  ru: {
    rules: 'Правила проекта', noRules: 'Пока нет. Из этих файлов агент узнаёт, как здесь работать.', makeRules: 'Создать AGENTS.md и CLAUDE.md', readBy: { claude: 'Claude Code', agents: 'Codex, Cursor, OpenCode и другие', gemini: 'Gemini', mine: 'Claude Code, только у тебя' }, vars: 'Переменные', varsHint: 'Зашифрованы на этом компьютере. Их получают терминалы и агенты, которых запустишь после этого.', noVars: 'Пока нет', addVar: 'Добавить', editVar: 'Изменить', everywhere: 'во всех проектах', here: 'только в этом проекте', below: 'Показать снизу', aright: 'Показать справа',
    delAsk: (n) => `Удалить чат «${n}»?`, delText: 'Запись разговора уйдёт в Корзину, оттуда её можно вернуть.', del: 'Удалить', deleted: 'Чат удалён', title: 'Настройки Студии', back: 'К чатам', more: 'Ещё в панели', asideRow: 'Спросить, не отвлекая агента', sideRow: 'Показать другой чат рядом', menuSide: 'Показать рядом', send: 'Отправлять сообщение', enter: 'Enter', mod: IS_MAC ? '⌘ Enter' : 'Ctrl+Enter', sendHint: 'Другая клавиша начинает новую строку', busy: 'Сообщение, пока агент работает', queue: 'Ждёт, когда он закончит', now: 'Уходит сразу', steps: 'Шаги агента', fold: 'Свёрнуты после ответа', show: 'Всегда на виду', order: 'Порядок чатов', added: 'Как открывались', recent: 'Недавние сверху', sound: 'Звук, когда агент закончил или спрашивает', off: 'Выключен', soft: 'Тихий', loud: 'Громкий', awake: 'Не давать компьютеру засыпать, пока агенты работают', no: 'Нет', yes: 'Да',
    project: (n) => `Проект ${n}`, commands: 'Команды и навыки Claude Code', mcp: 'MCP-серверы', plugins: 'Плагины', pluginsHint: 'Каталог Claude Code: установить, включить, удалить', openPlugins: 'Открыть плагины', none: 'Нет', src: { repo: 'репозиторий', you: 'твои', plugin: 'плагины' },
    beside: 'Рядом', pick: 'Какой чат показать рядом?', noOther: 'Других открытых чатов нет.', other: 'Другой чат', main: 'Открыть основным', ph: 'Сообщение в этот чат…', go: 'Отправить', empty: 'Здесь пока пусто.', working: 'Работает…', waits: 'Ждёт ответа', answer: 'Открой его основным, чтобы ответить',
  },
  en: {
    rules: 'Project rules', noRules: 'None yet. These files tell an agent how to work here.', makeRules: 'Create AGENTS.md and CLAUDE.md', readBy: { claude: 'Claude Code', agents: 'Codex, Cursor, OpenCode and others', gemini: 'Gemini', mine: 'Claude Code, only for you' }, vars: 'Variables', varsHint: 'Encrypted on this computer. Terminals and agents you start from now on get them.', noVars: 'None yet', addVar: 'Add', editVar: 'Change', everywhere: 'in all projects', here: 'only in this project', below: 'Show below', aright: 'Show on the right',
    delAsk: (n) => `Delete the chat “${n}”?`, delText: 'The record of the conversation goes to the Trash; you can put it back from there.', del: 'Delete', deleted: 'Chat deleted', title: 'Studio settings', back: 'Back to chats', more: 'More for the panel', asideRow: 'Ask without interrupting the agent', sideRow: 'Show another chat next to it', menuSide: 'Show next to this one', send: 'Send a message with', enter: 'Enter', mod: IS_MAC ? '⌘ Enter' : 'Ctrl+Enter', sendHint: 'The other key starts a new line', busy: 'A message sent while the agent works', queue: 'Waits until it finishes', now: 'Goes at once', steps: 'The agent’s steps', fold: 'Folded after the answer', show: 'Always shown', order: 'Order of chats', added: 'As they were opened', recent: 'Recent first', sound: 'A sound when the agent finishes or asks', off: 'Off', soft: 'Quiet', loud: 'Loud', awake: 'Keep the computer awake while agents work', no: 'No', yes: 'Yes',
    project: (n) => `Project ${n}`, commands: 'Claude Code’s commands and skills', mcp: 'MCP servers', plugins: 'Plugins', pluginsHint: 'Claude Code’s catalogue: install, turn on, remove', openPlugins: 'Open plugins', none: 'None', src: { repo: 'repository', you: 'yours', plugin: 'plugins' },
    beside: 'Next to it', pick: 'Which chat to show next to this one?', noOther: 'No other chats are open.', other: 'Another chat', main: 'Make it the main one', ph: 'A message to this chat…', go: 'Send', empty: 'Nothing here yet.', working: 'Working…', waits: 'Waiting for an answer', answer: 'Make it the main one to answer',
  },
  ko: {
    rules: '프로젝트 규칙', noRules: '아직 없습니다. 에이전트는 이 파일에서 작업 방법을 파악합니다.', makeRules: 'AGENTS.md와 CLAUDE.md 만들기', readBy: { claude: 'Claude Code', agents: 'Codex, Cursor, OpenCode 등', gemini: 'Gemini', mine: 'Claude Code, 나만 사용' }, vars: '변수', varsHint: '이 컴퓨터에 암호화되어 저장됩니다. 이후에 시작하는 터미널과 에이전트가 사용합니다.', noVars: '아직 없음', addVar: '추가', editVar: '변경', everywhere: '모든 프로젝트', here: '이 프로젝트만', below: '아래에 표시', aright: '오른쪽에 표시',
    delAsk: (n) => `‘${n}’ 채팅을 삭제할까요?`, delText: '대화 기록이 휴지통으로 이동하며, 거기서 되돌릴 수 있습니다.', del: '삭제', deleted: '채팅을 삭제했습니다', title: '스튜디오 설정', back: '채팅으로', more: '패널에 추가', asideRow: '에이전트를 방해하지 않고 질문', sideRow: '다른 채팅을 나란히 표시', menuSide: '나란히 표시', send: '메시지 보내기 키', enter: 'Enter', mod: IS_MAC ? '⌘ Enter' : 'Ctrl+Enter', sendHint: '다른 키는 줄을 바꿉니다', busy: '에이전트가 작업 중일 때 보낸 메시지', queue: '끝날 때까지 대기', now: '바로 전송', steps: '에이전트의 단계', fold: '답변 후 접기', show: '항상 표시', order: '채팅 순서', added: '열린 순서', recent: '최근 항목 먼저', sound: '에이전트가 끝내거나 질문할 때 소리', off: '꺼짐', soft: '작게', loud: '크게', awake: '에이전트가 작업하는 동안 컴퓨터를 잠자기 상태로 두지 않기', no: '아니요', yes: '예',
    project: (n) => `프로젝트 ${n}`, commands: 'Claude Code 명령과 스킬', mcp: 'MCP 서버', plugins: '플러그인', pluginsHint: 'Claude Code 카탈로그: 설치, 켜기, 제거', openPlugins: '플러그인 열기', none: '없음', src: { repo: '저장소', you: '내 항목', plugin: '플러그인' },
    beside: '나란히', pick: '옆에 어떤 채팅을 표시할까요?', noOther: '열려 있는 다른 채팅이 없습니다.', other: '다른 채팅', main: '기본 채팅으로 열기', ph: '이 채팅에 메시지…', go: '보내기', empty: '아직 아무것도 없습니다.', working: '작업 중…', waits: '답변 대기 중', answer: '답하려면 기본 채팅으로 여세요',
  },
};
const stsw = () => STS_WORDS[ST.lang] || STS_WORDS.en;

// ---------------------------------------------------------------- settings

const STS_DEFAULT = { send: 'enter', busy: 'queue', steps: 'fold', order: 'added', sound: 'off', awake: 'no', place: 'right' };
const STS = { ...STS_DEFAULT, el: null, side: '', typed: '', awakeNow: false };
const STS_CHOICES = { send: ['enter', 'mod'], busy: ['queue', 'now'], steps: ['fold', 'show'], order: ['added', 'recent'], sound: ['off', 'soft', 'loud'], awake: ['no', 'yes'], place: ['right', 'below'] };
function stsLoad() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem('wb.studioPrefs') || '{}') || {}; } catch {}
  for (const [k, all] of Object.entries(STS_CHOICES)) STS[k] = all.includes(v[k]) ? v[k] : STS_DEFAULT[k];
}
stsLoad();
addEventListener('storage', (e) => { if (e.key === 'wb.studioPrefs') { stsLoad(); if (ST.on) stRender(); } });
function stsSet(key, value) {
  STS[key] = value;
  try { localStorage.setItem('wb.studioPrefs', JSON.stringify(Object.fromEntries(Object.keys(STS_CHOICES).map((k) => [k, STS[k]])))); } catch {}
  if (key === 'sound') stChime('done');
  stRender();
}
// The second chat under the first, not beside it.
const stSideBelow = () => STP.tab === 'side' && STS.place === 'below';
// Whether this Enter sends what is in the box (else it starts a new line there).
const stSends = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && (STS.send === 'enter' || (IS_MAC ? e.metaKey : e.ctrlKey));

// Two soft notes, up when it's done and down when it asks: made here, no file.
let stAudio = null;
function stChime(kind) {
  if (STS.sound === 'off') return;
  try {
    stAudio = stAudio || new AudioContext();
    stAudio.resume?.();
    (kind === 'needs' ? [660, 495] : [523, 784]).forEach((f, i) => {
      const at = stAudio.currentTime + i * 0.13, o = stAudio.createOscillator(), g = stAudio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(STS.sound === 'loud' ? 0.3 : 0.08, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, at + 0.32);
      o.connect(g).connect(stAudio.destination);
      o.start(at);
      o.stop(at + 0.34);
    });
  } catch {}
}
// Every redraw: a chat that went from working to done, or to a question.
const STS_WAS = new Map();
function stChimes(terms) {
  for (const t of terms) {
    const s = stStatus(t), was = STS_WAS.get(t.id);
    STS_WAS.set(t.id, s);
    if (was === 'work' && s !== 'work') stChime(s === 'needs' ? 'needs' : 'done');
  }
  // The computer stays awake while any of them works.
  const awake = STS.awake === 'yes' && terms.some((t) => !t.exited && stStatus(t) === 'work');
  if (awake !== STS.awakeNow) { STS.awakeNow = awake; Promise.resolve(wb.studioAwake(awake)).catch(() => {}); }
}
const stLastAt = (t) => { const turn = ST.tasks.get(t.id)?.model.turns.at(-1); return Math.max(turn?.at || 0, ...(turn?.items || []).map((i) => i.at || 0)); };
const stInOrder = (list) => (STS.order === 'recent' ? [...list].sort((a, b) => stLastAt(b) - stLastAt(a)) : list);

async function stPrefsOpen() {
  stPrefsClose();
  const w = stsw(), el = document.createElement('div');
  el.id = 'st-prefs';
  el.className = 'st-over';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', w.title);
  const rows = [['send', w.send, { enter: w.enter, mod: w.mod }, w.sendHint], ['busy', w.busy, { queue: w.queue, now: w.now }], ['steps', w.steps, { fold: w.fold, show: w.show }], ['order', w.order, { added: w.added, recent: w.recent }], ['sound', w.sound, { off: w.off, soft: w.soft, loud: w.loud }], ['awake', w.awake, { no: w.no, yes: w.yes }]];
  const draw = () => {
    el.querySelector('.st-ps-rows').innerHTML = rows.map(([k, name, opts, hint]) => `<div class="st-ps-row"><div><b>${esc(name)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</div><div class="st-ps-seg" role="radiogroup" aria-label="${esc(name)}">${STS_CHOICES[k].map((v) => `<button type="button" role="radio" aria-checked="${STS[k] === v}" data-pref="${k}" data-v="${v}">${esc(opts[v])}</button>`).join('')}</div></div>`).join('') + stBrowserPref();
  };
  el.innerHTML = `<div class="st-au-page"><button type="button" class="st-link-btn" data-pclosepage>${icon('arrowLeft', 13)} ${esc(w.back)}</button><h2>${esc(w.title)}</h2><div class="st-ps-rows"></div><div class="st-ps-project"></div></div>`;
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-pclosepage]')) return stPrefsClose();
    const b = e.target.closest('[data-pref]');
    if (b) { stsSet(b.dataset.pref, b.dataset.v); draw(); el.querySelector(`[data-pref="${b.dataset.pref}"][data-v="${b.dataset.v}"]`).focus(); return undefined; }
    if (e.target.closest('[data-brset], [data-brclear]')) { stBrowserPrefClick(e, draw); return undefined; }
    if (e.target.closest('[data-plugins]')) { stPrefsClose(); stPluginsOpen(); }
    const rule = e.target.closest('[data-rule]')?.dataset.rule;
    if (rule) { stPrefsClose(); stfGo(rule); return undefined; }
    if (e.target.closest('[data-mkrules]')) { createConventions().then(() => stsProjectDraw(el)); return undefined; }
    const v = e.target.closest('[data-var]');
    if (v) editSecret((PRO.vault.items || []).find((x) => String(x.id) === v.dataset.var));
    return undefined;
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); stPrefsClose(); } });
  STS.el = el;
  $('.st-body', ST.el).appendChild(el);
  draw();
  if (STB.keep === null) stBrowserKeep().then(() => { if (STS.el === el) draw(); });
  el.querySelector('button').focus({ preventScroll: true });
  if (!S.project) return;
  await stsProjectDraw(el);
}
// The files that tell agents how to work here: [path, who reads it].
const STS_RULES = [['CLAUDE.md', 'claude'], ['.claude/CLAUDE.md', 'claude'], ['CLAUDE.local.md', 'mine'], ['AGENTS.md', 'agents'], ['GEMINI.md', 'gemini']];
async function stsRules() {
  const there = await Promise.all(STS_RULES.map(([f]) => Promise.resolve(wb.stat(f)).then((x) => !!x?.exists, () => false)));
  const more = await Promise.resolve(wb.list('.claude/rules', { showHidden: true })).then((r) => r?.entries, () => []);
  return [...STS_RULES.filter((_, i) => there[i]), ...(Array.isArray(more) ? more : []).filter((f) => /\.md$/i.test(f.name || '')).map((f) => [`.claude/rules/${f.name}`, 'claude'])];
}
async function stsProjectDraw(el) {
  const w = stsw();
  const [cmds, mcp, rules] = await Promise.all([Promise.resolve(wb.claudeCommands?.()).catch(() => []), Promise.resolve(wb.claudeMcp?.()).catch(() => null), stsRules(), refreshVault()]);
  if (STS.el !== el) return;
  const list = Array.isArray(cmds) ? cmds : [], servers = mcp?.accounts?.[mcp.current];
  const was = new Set([...el.querySelectorAll('.st-ps-part[open]')].map((d) => d.dataset.part));
  const vars = PRO.vault.items || [];
  const part = (name, body, key = '') => `<details class="st-ps-part" data-part="${key}"${was.has(key) ? ' open' : ''}><summary>${esc(name)}</summary>${body}</details>`;
  const items = (all) => (all.length ? all.map(([n, about, src]) => `<div class="st-ps-item"><b>${esc(n)}</b>${src ? `<small>${esc(src)}</small>` : ''}${about ? `<p>${esc(String(about).slice(0, 220))}</p>` : ''}</div>`).join('') : `<p class="st-au-lead">${esc(w.none)}</p>`);
  const names = Array.isArray(servers) ? servers.map((s) => [typeof s === 'string' ? s : String(s?.name || ''), '', '']) : [];
  el.querySelector('.st-ps-project').innerHTML = `<h3>${esc(w.project(S.project.name || ''))}</h3>`
    + part(`${w.rules}: ${rules.length}`, rules.length ? rules.map(([f, who]) => `<div class="st-ps-item"><button type="button" class="st-link-btn" data-rule="${esc(f)}">${esc(f)}</button><small>${esc(w.readBy[who])}</small></div>`).join('')
      : `<div class="st-ps-item"><p>${esc(w.noRules)}</p><button type="button" class="st-btn" data-mkrules>${esc(w.makeRules)}</button></div>`, 'rules')
    + part(`${w.vars}: ${vars.length}`, `<div class="st-ps-item"><p>${esc(PRO.vault.unavailable || w.varsHint)}</p></div>${vars.map((v) => `<div class="st-ps-item"><b>${esc(v.name)}</b><small>${esc(v.scope === 'global' ? w.everywhere : w.here)}</small> <button type="button" class="st-link-btn" data-var="${esc(String(v.id))}" aria-label="${esc(`${w.editVar}: ${v.name}`)}">${esc(w.editVar)}</button>${v.note ? `<p>${esc(v.note)}</p>` : ''}</div>`).join('')}${PRO.vault.unavailable ? '' : `<div class="st-ps-item"><button type="button" class="st-btn" data-var="">${esc(w.addVar)}</button></div>`}`, 'vars')
    + part(`${w.commands}: ${list.length}`, items(list.map((c) => [`/${c.name}`, c.about, w.src[c.source]])), 'commands')
    + part(`${w.mcp}: ${names.length}`, items(names), 'mcp')
    + `<div class="st-ps-row"><div><b>${esc(w.plugins)}</b><small>${esc(w.pluginsHint)}</small></div><button type="button" class="st-btn" data-plugins>${esc(w.openPlugins)}</button></div>`;
}
// A variable added, changed or removed while the page shows them.
function stsVaultChanged() { if (STS.el && S.project) stsProjectDraw(STS.el); }
function stPrefsClose() { STS.el?.remove(); STS.el = null; }

// ---------------------------------------------------------------- «+» in the panel

// A question on the side goes to the chat's own AI: only the two that can answer one.
const stCanAside = (t) => !!t && !!stTask(t).model.turns.length && (stIsClaude(t) || t.kind === 'codex');
const stMoreTabs = (t) => [...(stCanAside(t) && !stTask(t).asides?.length ? ['aside'] : []), ...(stSide() ? [] : ['side'])].filter((x) => x !== STP.tab);
function stMoreMenu(btn) {
  const was = $('#st-more-menu');
  if (was) { was.remove(); return; }
  const w = stsw(), menu = document.createElement('div');
  menu.id = 'st-more-menu';
  menu.className = 'st-tmenu st-past-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = stMoreTabs(stCurrent()).map((x) => `<button role="menuitem" data-more="${x}">${icon(x === 'aside' ? 'info' : 'layers', 13)}<span>${esc(x === 'aside' ? w.asideRow : w.sideRow)}</span></button>`).join('');
  ST.el.appendChild(menu);
  const b = btn.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, b.left))}px`;
  menu.style.top = `${b.bottom + 4}px`;
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!e.target.closest('#st-more-menu, [data-pmore]')) close(); };
  document.addEventListener('pointerdown', away, true);
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); } });
  menu.addEventListener('click', (e) => {
    const x = e.target.closest('[data-more]')?.dataset.more;
    close();
    if (x === 'aside') stAsideOpen(); else if (x) stPanel(x);
  });
  menu.querySelector('button')?.focus();
}

// ---------------------------------------------------------------- a second chat beside

const stSide = () => stListed(stTerms()).find((t) => t.id === STS.side && t.id !== ST.current) || null;
function stSideHtml() {
  const w = stsw(), t = stSide();
  if (!t) {
    const all = stListed(stTerms()).filter((x) => x.id !== ST.current);
    return `<div class="st-sd-pick"><p>${esc(all.length ? w.pick : w.noOther)}</p>${all.map((x) => `<button type="button" class="st-ov-row" data-side="${esc(x.id)}">${stDot(stStatus(x))}<span>${esc(stTitle(x))}</span><small>${esc(stRepoName(reposOf(x)))}</small></button>`).join('')}</div>`;
  }
  const k = stTask(t), s = stStatus(t);
  if (!k.loaded && !k.sideAsked) { k.sideAsked = true; stRead(t, k).then(() => stRender(), () => {}); }
  const turns = k.model.turns.slice(-ST_SIDE_TURNS).map((turn) => {
    const said = turn.prompt && k.said?.get(stKey(stClean(turn.prompt)));
    const text = turn.items.filter((i) => i.type === 'text');
    const steps = turn.items.flatMap((i) => (i.type === 'steps' ? i.steps : [])).filter((x) => x.tool !== 'TodoWrite').length;
    return (turn.prompt && said !== '' ? `<div class="st-msg-user">${esc(said || stShownPrompt(stClean(turn.prompt)))}</div>` : '')
      + (steps ? `<p class="st-as-wait">${esc(stpw().steps(steps))}</p>` : '') + text.map((i) => `<div class="st-say">${stText(i.text)}</div>`).join('');
  }).join('');
  const now = s === 'work' ? `<p class="st-as-wait" role="status">${esc(w.working)}</p>` : s === 'needs' ? `<div class="st-ask"><div class="st-ask-q">${stDot('needs')}<span>${esc(w.waits)}</span></div><div class="st-ask-btns"><button type="button" class="st-btn pri" data-sidemain>${esc(w.answer)}</button></div></div>` : '';
  return `<div class="st-sd-head">${stDot(s)}<b>${esc(stTitle(t))}</b><button type="button" class="st-link-btn" data-sideplace>${esc(STS.place === 'below' ? w.aright : w.below)}</button><button type="button" class="st-link-btn" data-sidemain>${esc(w.main)}</button><button type="button" class="st-link-btn" data-sideother>${esc(w.other)}</button></div>
    <div class="st-as">${turns || `<p class="st-p-none">${esc(w.empty)}</p>`}${k.queue.map((q) => `<div class="st-msg-user queued">${esc(q.text)}</div>`).join('')}${now}</div>
    ${t.exited ? '' : `<form class="st-as-form" data-sideform><textarea rows="1" placeholder="${esc(w.ph)}" aria-label="${esc(w.ph)}"></textarea><button class="st-btn pri">${esc(w.go)}</button></form>`}`;
}
const ST_SIDE_TURNS = 20;
function stSideDrawn(body, focused) {
  const box = body.querySelector('[data-sideform] textarea');
  if (!box) return;
  box.value = STS.typed;
  if (focused) { box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); }
}
function stSideSend() {
  const t = stSide(), text = STS.typed.trim();
  if (!t || !text) return;
  const k = stTask(t);
  STS.typed = '';
  // (While it asks, words would go into its question: they wait.)
  if (stStatus(t) === 'needs' || (stStatus(t) === 'work' && STS.busy !== 'now')) k.queue.push({ id: `q${++stQueueSeq}`, text }); else stType(t, text);
  stRender();
  const body = $('#st-pbody');
  body.scrollTop = body.scrollHeight;
}
function stSideClick(e) {
  const pick = e.target.closest('[data-side]');
  if (pick) { STS.side = pick.dataset.side; STS.typed = ''; stRender(); const b = $('#st-pbody'); b.scrollTop = b.scrollHeight; return true; }
  if (e.target.closest('[data-sideother]')) { STS.side = ''; stRender(); return true; }
  if (e.target.closest('[data-sideplace]')) { stsSet('place', STS.place === 'below' ? 'right' : 'below'); stColumnsFit(); $('#st-pbody [data-sideplace]')?.focus(); return true; }
  if (e.target.closest('[data-sidemain]')) {
    // They change places.
    const was = ST.current, to = STS.side;
    STS.side = was;
    stOpenChat(to);
    return true;
  }
  return false;
}
function stSideBuild(el) {
  const body = $('#st-pbody', el);
  body.addEventListener('submit', (e) => { if (e.target.matches('[data-sideform]')) { e.preventDefault(); stSideSend(); } });
  body.addEventListener('input', (e) => { if (e.target.closest('[data-sideform]')) STS.typed = e.target.value; });
  body.addEventListener('keydown', (e) => { if (e.target.closest('[data-sideform]') && stSends(e)) { e.preventDefault(); e.stopPropagation(); stSideSend(); } });
}

// ⌘F is the browser's own search of the page: the whole conversation is put on it first (earlier
// messages read, the agent's steps unfolded), so it finds what isn't drawn yet.
async function stFindReady() {
  const t = stCurrent(), k = t && stTask(t);
  if (!k?.model.turns.length) return;
  k.shownTurns = Infinity;
  k.findAll = true;
  stRender();
  for (let i = 0; i < 40 && k.start && ST.current === t.id; i++) if (!(await stReadOlder(t, k))) break;
  if (ST.current === t.id) stRender();
}
document.addEventListener('keydown', (e) => {
  if (e.code === 'KeyF' && !e.shiftKey && !e.altKey && (IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && ST.on && ST.view === 'studio' && !ST.el?.hidden) stFindReady();
}, true);

// A past chat deleted: from Studio's list, and Claude Code's record of it to the Trash.
async function stPastDelete(e) {
  const w = stsw();
  if (!(await confirmBox(w.delAsk(e.name || ''), w.delText, w.del, true))) return;
  try {
    if (!e.kind || e.kind === 'claude') await wb.studioForget(e.id);
    const all = stPastLoad();
    delete all[e.id];
    stPastSave(all);
    toast(w.deleted);
  } catch (err) { toast(String(err?.message || '').slice(0, 200)); }
}
