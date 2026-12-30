/* Meridian Studio — which model answers and how hard it thinks: a button of its own under the message
 * box, beside the agent's.
 *
 * Claude Code: Fable, Opus, Sonnet or Haiku (the newest of each, as Claude Code itself resolves the
 * name), or any version by its full name; and its effort. A chat not started yet starts with them (the
 * agent's own flags); in a running one they are switched by Claude Code's /model and /effort once it is
 * done with what it does. The other agents start with a model by its name where they have a flag for it
 * (agents.cc), and say on the button which one answered.
 *
 * The version on the button is the one that answered. Before the first answer: the newest this computer
 * has seen of that name, else just the name. Nothing here guesses a version.
 */
/* global ST, STW, wb, $, esc, icon, toast, StudioAgents, stTask, stStatus, stCurrent, stRender, stIsClaude, stAtHome, stAgentForNew, stSleep */
const STM_WORDS = {
  ru: {
    title: 'Модель и сила размышления', model: 'Модель', newest: 'последняя версия', other: 'Другая версия…', otherOf: 'Другая модель…', ph: 'claude-opus-5-6', set: 'Выбрать',
    effort: 'Сила размышления', effortHint: 'Чем выше, тем дольше думает и быстрее тратит лимит', bad: 'Напиши имя модели без пробелов',
    levels: { low: 'Низкая', medium: 'Средняя', high: 'Высокая', xhigh: 'Очень высокая', max: 'Максимум' }, later: 'Переключу, когда Claude закончит', own: 'как настроено в самом агенте', keeps: 'Claude Code запомнит выбор и для новых чатов',
    hints: { fable: 'самая умная, для самых трудных задач', opus: 'сильная, расходует лимит быстрее', sonnet: 'быстрая и умная, на каждый день', haiku: 'самая быстрая, для простых правок' },
  },
  en: {
    title: 'Model and effort', model: 'Model', newest: 'the newest version', other: 'Another version…', otherOf: 'Another model…', ph: 'claude-opus-5-6', set: 'Use it',
    effort: 'Effort', effortHint: 'The higher, the longer it thinks and the faster the limit goes', bad: 'Type the model’s name, without spaces',
    levels: { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }, later: 'I’ll switch when Claude is done', own: 'as set up in the agent itself', keeps: 'Claude Code will keep your pick for new chats too',
    hints: { fable: 'the smartest, for the hardest tasks', opus: 'strong, uses the limit faster', sonnet: 'fast and smart, for every day', haiku: 'the fastest, for simple edits' },
  },
  ko: {
    title: '모델과 사고 수준', model: '모델', newest: '최신 버전', other: '다른 버전…', otherOf: '다른 모델…', ph: 'claude-opus-5-6', set: '사용',
    effort: '사고 수준', effortHint: '높을수록 더 오래 생각하고 한도를 더 빨리 씁니다', bad: '공백 없이 모델 이름을 입력하세요',
    levels: { low: '낮음', medium: '보통', high: '높음', xhigh: '매우 높음', max: '최대' }, later: 'Claude의 작업이 끝나면 전환합니다', own: '에이전트 설정을 따름', keeps: 'Claude Code가 새 채팅에도 이 선택을 사용합니다',
    hints: { fable: '가장 똑똑함, 가장 어려운 작업용', opus: '강력함, 한도를 더 빨리 씁니다', sonnet: '빠르고 똑똑함, 일상 작업용', haiku: '가장 빠름, 간단한 수정용' },
  },
};
const stmw = () => STM_WORDS[ST.lang] || STM_WORDS.en;
const STM_NAMES = { fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
const STM_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const STM_FLAG = ['claude', 'codex', 'gemini', 'qwen', 'copilot', 'opencode', 'cursor', 'grok', 'amp', 'droid'];  // (agents.cc: --model)
const STM_EFFORT_FLAG = ['claude', 'codex', 'copilot', 'grok', 'amp', 'droid'];  // (agents.cc: --effort)
const STM_KEY = 'meridian.studio.models';
const stmOk = (id) => /^[A-Za-z0-9._:/@[\]-]{1,100}$/.test(id) && !id.startsWith('-');

// «claude-opus-5-6-20261104[1m]» → { family: 'opus', major: 5, minor: 6, long: true }; null for a name
// that is not a version of Claude («opus», «gpt-5.5»).
function stmParse(id) {
  const m = /(?:^|[/.])claude-(?:([a-z]+)-(\d{1,2})(?:[-.](\d{1,2}))?|(\d{1,2})(?:[-.](\d{1,2}))?-([a-z]+))(?![a-z0-9])(.*)$/.exec(String(id || '').toLowerCase());
  if (!m) return null;
  return { family: m[1] || m[6], major: Number(m[2] || m[4]), minor: Number(m[3] || m[5] || 0), long: /\[1m\]/.test(m[7]) };
}
function stmName(id) {
  if (STM_NAMES[id]) return STM_NAMES[id];
  const p = stmParse(id);
  if (!p) return String(id || '').split('/').pop().slice(0, 28);
  return `${STM_NAMES[p.family] || p.family[0].toUpperCase() + p.family.slice(1)} ${p.major}${p.minor ? `.${p.minor}` : ''}${p.long ? ' 1M' : ''}`;
}
const stmNewer = (a, b) => !b || a.major > b.major || (a.major === b.major && a.minor > b.minor);

// What this computer has seen: the newest version of each name, and the names typed (by agent).
function stmSaved() {
  try { const s = JSON.parse(localStorage.getItem(STM_KEY) || '{}'); return { seen: s.seen || {}, typed: s.typed || {} }; } catch { return { seen: {}, typed: {} }; }
}
const stmSave = (s) => { try { localStorage.setItem(STM_KEY, JSON.stringify(s)); } catch {} };
function stmSaw(id) {
  const p = stmParse(id);
  if (!p || !STM_NAMES[p.family]) return;
  const s = stmSaved();
  if (!stmNewer(p, stmParse(s.seen[p.family]))) return;
  s.seen[p.family] = id;
  stmSave(s);
}
// A family's name as the menu says it: with the newest version seen, when there is one.
const stmFamily = (f) => { const id = stmSaved().seen[f]; return id ? stmName(id).replace(/ 1M$/, '') : STM_NAMES[f]; };

// ---------------------------------------------------------------- what is picked

const stmKind = (t) => (t && !t.exited ? t.kind : stAgentForNew());
// The model of the chat (or of the next one): picked and not answered with yet, else the one that
// answered; '' when only the agent knows.
function stmNow(t) {
  const k = t && !t.exited ? stTask(t) : null;
  if (!k) return ST.nextLlm || (stAtHome() && stmKind(t) === 'claude' ? 'sonnet' : '');
  return k.llmPick || k.model.llm || (t.studio && t.kind === 'claude' ? 'sonnet' : '');
}
const stmEffort = (t) => (t && !t.exited ? stTask(t).effortPick || '' : ST.nextEffort || '');
// A pick stands until the agent answers with another model than before it.
function stmSettle(k) {
  if (!k?.model.llm) return;
  // Claude Code can turn a name down (it checks a full one online): the next answer says who works.
  if (k.llmPick && !k.llmWant && k.llmPickAt !== undefined && k.model.turns.length > k.llmPickAt && k.model.turns.at(-1).items.some((x) => x.type === 'text')) { k.llmPick = ''; k.llmPickAt = undefined; }
  if (k.llmSeen === k.model.llm) return;
  k.llmSeen = k.model.llm;
  stmSaw(k.model.llm);
  if (k.llmPick) {
    const p = stmParse(k.model.llm);
    if (k.model.llm === k.llmPick || p?.family === k.llmPick || stmName(k.model.llm) === stmName(k.llmPick)) k.llmPick = '';
  }
}

// The switches asked for in a running chat, one after the other, once Claude is free: typed into it as
// the person would.
// `free`: its hooks have just said it is.
async function stmApply(t, free = false) {
  const k = stTask(t);
  if (k.llmBusy || t.exited || (!free && (stStatus(t) === 'work' || stStatus(t) === 'needs'))) return;
  // (A message just sent: its turn starts in a moment, and the switch waits for its end.)
  if (!free && Date.now() - (k.sentAt || 0) < 1500) return;
  k.llmBusy = true;
  await stTyping(k, async () => {
   try {
    for (const [want, cmd] of [['llmWant', '/model'], ['effortWant', '/effort']]) {
      const x = k[want];
      if (!x || t.exited) continue;
      k[want] = '';
      if (want === 'llmWant') k.llmPickAt = k.model.turns.length;
      wb.ptyWrite(t.id, `${cmd} ${x}`);
      await stSleep(150);
      wb.ptyWrite(t.id, '\r');
      await stSleep(700);
    }
   } finally { k.llmBusy = false; }
  });
}
function stmPick(what, value) {
  const t = stCurrent();
  const running = t && !t.exited;
  if (what === 'llm') { ST.llmMenu = ''; ST.llmOther = false; }
  if (!running) { if (what === 'llm') ST.nextLlm = value; else ST.nextEffort = ST.nextEffort === value ? '' : value; return stRender(); }
  if (!stIsClaude(t)) return stRender();
  const k = stTask(t);
  if (what === 'llm') { k.llmPick = value; k.llmWant = value; k.llmSeen = k.model.llm; } else { k.effortPick = value; k.effortWant = value; }
  if (stStatus(t) === 'work' || stStatus(t) === 'needs') toast(stmw().later);
  stmApply(t);
  stRender();
}
function stmTyped(kind, value) {
  const id = value.trim();
  if (!stmOk(id)) { toast(stmw().bad); return; }
  const s = stmSaved();
  s.typed[kind] = [id, ...(s.typed[kind] || []).filter((x) => x !== id)].slice(0, 4);
  stmSave(s);
  stmPick('llm', id);
}

// What a new chat starts with; asked once, when it starts.
function stmForNew(kind, home) {
  const out = {};
  if (ST.nextLlm && STM_FLAG.includes(kind) && !(home && kind === 'claude' && ST.nextLlm === 'sonnet')) out.model = ST.nextLlm;
  if (ST.nextEffort && STM_EFFORT_FLAG.includes(kind)) out.effort = ST.nextEffort;
  return out;
}
function stmStarted(t, asked) {
  const k = stTask(t);
  if (asked.model) k.llmPick = asked.model;
  if (asked.effort) k.effortPick = asked.effort;
  ST.nextLlm = '';
  ST.nextEffort = '';
}

// ---------------------------------------------------------------- on screen

function stmRender(t) {
  const box = $('#st-llm');
  if (!box) return;
  const w = stmw();
  const running = !!t && !t.exited;
  const kind = stmKind(t);
  const k = running ? stTask(t) : null;
  if (k) { stmSettle(k); if (k.llmWant || k.effortWant) stmApply(t); }
  const now = stmNow(t);
  const effort = stmEffort(t);
  const can = kind === 'claude' || (!running && STM_FLAG.includes(kind));
  box.hidden = !can && !now;
  if (box.hidden) { box.innerHTML = ''; box.dataset.html = ''; return; }
  const name = now ? (STM_NAMES[now] ? stmFamily(now) : stmName(now)) : w.model;
  const label = `${name}${effort ? ` · ${w.levels[effort]}` : ''}`;
  let menu = '';
  if (ST.llmMenu && can) {
    const tick = (on) => (on ? icon('check', 13) : '<i class="st-mode-sp"></i>');
    const row = (id, on, title, hint) => `<button type="button" role="menuitemradio" aria-checked="${on}" data-llm="${esc(id)}">${tick(on)}<span><b>${esc(title)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span></button>`;
    const saved = stmSaved();
    const rows = [];
    let ticked = false;
    if (kind === 'claude') {
      const p = stmParse(now);
      for (const f of Object.keys(STM_NAMES)) {
        // The name itself, or its newest version. (An older one has a row of its own below.)
        const on = now === f || (p?.family === f && !stmNewer(stmParse(saved.seen[f]) || p, p));
        ticked ||= on;
        rows.push(row(f, on, stmFamily(f), w.hints[f]));
      }
    }
    const typed = (saved.typed[kind] || []).filter((x) => !STM_NAMES[x]);
    if (now && !ticked && !typed.includes(now)) typed.unshift(now);
    for (const id of typed) rows.push(row(id, !ticked && id === now, stmName(id), id));
    rows.push(ST.llmOther ? `<div class="st-m-other"><input type="text" spellcheck="false" autocomplete="off" placeholder="${kind === 'claude' ? esc(w.ph) : esc(w.model)}" aria-label="${esc(kind === 'claude' ? w.other : w.otherOf)}"><button type="button" class="st-btn" data-llmset>${esc(w.set)}</button></div>`
      : `<button type="button" data-llmother><i class="st-mode-sp"></i><span><b>${esc(kind === 'claude' ? w.other : w.otherOf)}</b></span></button>`);
    // (/model and /effort in a running chat are saved by Claude Code as the person's default; the flags aren't.)
    if (running) rows.push(`<p class="st-m-keeps">${esc(w.keeps)}</p>`);
    const levels = STM_EFFORT_FLAG.includes(kind) ? `<div class="st-m-eff"><b>${esc(w.effort)}</b><div role="radiogroup" aria-label="${esc(w.effort)}">${STM_EFFORTS.map((x) => `<button type="button" role="radio" aria-checked="${x === effort}" data-effort="${x}">${esc(w.levels[x])}</button>`).join('')}</div><small>${esc(w.effortHint)}</small></div>` : '';
    menu = `<div class="st-tmenu st-mode-menu st-m-menu" role="menu" aria-label="${esc(w.title)}">${rows.join('')}${levels}</div>`;
  }
  const html = can ? `<button type="button" class="st-mode-btn" data-llm-open title="${esc(w.title)}" aria-haspopup="menu" aria-expanded="${!!menu}"><span class="st-mode-n">${esc(label)}</span>${icon('chevronDown', 11)}</button>${menu}`
    : `<span class="st-mode-btn st-m-said" title="${esc(w.own)}"><span class="st-mode-n">${esc(label)}</span></span>`;
  if (box.dataset.html === html) return;
  const typing = box.querySelector('.st-m-other input')?.value;
  box.innerHTML = html;
  box.dataset.html = html;
  const input = box.querySelector('.st-m-other input');
  if (input) { if (typing) input.value = typing; input.focus({ preventScroll: true }); }
}

function stmBuild(el) {
  const box = $('#st-llm', el);
  const set = () => stmTyped(stmKind(stCurrent()), $('.st-m-other input', box).value);
  const close = () => { ST.llmMenu = false; ST.llmOther = false; stRender(); };
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-llm-open]')) { ST.llmMenu = !ST.llmMenu; ST.llmOther = false; stRender(); return; }
    if (e.target.closest('[data-llmother]')) { ST.llmOther = true; stRender(); return; }
    if (e.target.closest('[data-llmset]')) { set(); return; }
    const pick = e.target.closest('[data-llm]');
    if (pick) { stmPick('llm', pick.dataset.llm); return; }
    const effort = e.target.closest('[data-effort]');
    if (effort) stmPick('effort', effort.dataset.effort);
  });
  // (Not a form of its own: it stands inside the message's.)
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('.st-m-other input')) { e.preventDefault(); set(); } });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ST.llmMenu) { e.preventDefault(); e.stopPropagation(); close(); $('[data-llm-open]', box)?.focus(); } });
  document.addEventListener('pointerdown', (e) => { if (ST.llmMenu && !e.target.closest('#st-llm')) close(); });
}
