/* Meridian Studio — the plan an agent proposes, as a document: a tab of the panel on the right.
 *
 * Claude Code in «Plan first» writes a plan and asks whether to start (ExitPlanMode). The chat shows
 * a short card; the plan itself opens beside it. A click on any part of it, or selected words, takes
 * a note; the notes go back as one answer and the plan comes again, changed. «Start» lets the agent
 * work, making its edits freely or asking about each. The browser answers through Claude Code's
 * PermissionRequest hook (guard_hook.cc): plan:edits, plan:ask, plan:notes:<text>. Codex (its Plan
 * mode) writes the plan in its answer and asks in a menu on its screen: answered there.
 */
/* global stScreenAsk, stScreenAnswer, stSleep, stType, ST, STP, STW, S, IS_MAC, wb, $, esc, icon, toast, stTask, stCurrent, stRender, stGrow, stText, stInline, stPanel, stReduced, stShow, StudioTranscript */
const STPL_WORDS = {
  ru: {
    title: 'План готов', open: 'Открыть план', start: 'Начать', startAsk: 'Начать, но спрашивать о правках', startHint: 'Правки в файлах пойдут без вопросов', send: (n) => `Отправить замечания: ${n}`, none: 'Плана пока нет. Выбери под сообщением режим «Сначала план», и агент сначала покажет, что собирается сделать.',
    hint: 'Нажми на любое место плана, чтобы оставить замечание', ph: 'Что здесь изменить?', add: 'Добавить замечание', cancel: 'Отмена', drop: 'Убрать замечание', note: 'Оставить замечание', quote: 'В сообщение', head: 'Замечания к плану:', tail: 'Исправь план и покажи его снова.',
    ok: 'План принят, агент работает по нему', redo: 'Агент переделывает план', old: 'Этот план уже не ждёт ответа. Замечания уйдут обычным сообщением.', put: 'Добавить в сообщение', failed: 'Ответить на план отсюда не получилось. Ответь в терминале.', started: 'План принят', sent: 'Замечания к плану отправлены',
  },
  en: {
    title: 'The plan is ready', open: 'Open the plan', start: 'Start', startAsk: 'Start, but ask about edits', startHint: 'Edits to files go ahead without questions', send: (n) => (n === 1 ? 'Send 1 note' : `Send ${n} notes`), none: 'No plan yet. Pick “Plan first” under the message, and the agent shows what it is going to do before it starts.',
    hint: 'Click any part of the plan to leave a note', ph: 'What should change here?', add: 'Add the note', cancel: 'Cancel', drop: 'Remove the note', note: 'Leave a note', quote: 'To the message', head: 'Notes on the plan:', tail: 'Update the plan and show it again.',
    ok: 'The plan is accepted; the agent is working from it', redo: 'The agent is changing the plan', old: 'This plan isn’t waiting for an answer any more. Notes go as a usual message.', put: 'Add to the message', failed: 'Couldn’t answer the plan from here. Answer in the terminal.', started: 'Plan accepted', sent: 'Notes on the plan sent',
  },
  ko: {
    title: '계획이 준비되었습니다', open: '계획 열기', start: '시작', startAsk: '시작하되 수정할 때마다 묻기', startHint: '파일 수정은 묻지 않고 진행됩니다', send: (n) => `메모 ${n}개 보내기`, none: '아직 계획이 없습니다. 메시지 아래에서 ‘계획 먼저’를 선택하면 에이전트가 시작하기 전에 무엇을 할지 보여 줍니다.',
    hint: '계획의 아무 곳이나 클릭해 메모를 남기세요', ph: '무엇을 바꿀까요?', add: '메모 추가', cancel: '취소', drop: '메모 삭제', note: '메모 남기기', quote: '메시지에 넣기', head: '계획에 대한 메모:', tail: '계획을 수정해서 다시 보여 주세요.',
    ok: '계획을 승인했습니다. 에이전트가 계획대로 작업 중입니다', redo: '에이전트가 계획을 수정하고 있습니다', old: '이 계획은 더 이상 답변을 기다리지 않습니다. 메모는 일반 메시지로 전송됩니다.', put: '메시지에 추가', failed: '여기서 계획에 답할 수 없습니다. 터미널에서 답해 주세요.', started: '계획 승인됨', sent: '계획에 대한 메모를 보냈습니다',
  },
};
const stplw = () => STPL_WORDS[ST.lang] || STPL_WORDS.en;
// The part a note is being written on ({ i, quote }), and what is typed there.
const STPL = { at: null, typed: '', busy: false };

const stPlanAsk = (t) => (t && ST.mission[t.id]?.asks?.find((a) => a.tool === 'ExitPlanMode')) || stPlanOnScreen(t);
// Codex asks about its plan in its own menu («Implement this plan?»): answered there, by its rows.
function stPlanOnScreen(t) {
  const doc = t && t.kind === 'codex' && !t.exited && ST.tasks.get(t.id)?.model.planDoc;
  if (!doc || !doc.onScreen || doc.state !== 'asked') return null;
  return /^Implement this plan\?/.test(stScreenAsk(t)?.question || '') ? { id: `screen-${doc.id}`, tool: 'ExitPlanMode', onScreen: true } : null;
}
// (Notes belong to the plan they were made on: a new version starts without them.)
function stPlanNotes(k) {
  const id = k.model.planDoc?.id || '';
  if (k.planNotes?.id !== id) k.planNotes = { id, list: [] };
  return k.planNotes.list;
}

// ---------------------------------------------------------------- the card in the chat

function stPlanCardHtml(ask, k) {
  const w = stplw(), doc = k.model.planDoc, notes = stPlanNotes(k).length;
  const name = doc ? StudioTranscript.planTitle(doc.text) : '';
  const typed = $('#st-input')?.value.trim();
  const lead = notes || typed
    ? `<button class="st-btn pri" data-plan="notes">${esc(w.send(notes + (typed ? 1 : 0)))}</button>`
    : `<button class="st-btn pri" data-plan="edits"${ask.onScreen ? '' : ` title="${esc(w.startHint)}"`} aria-keyshortcuts="${IS_MAC ? 'Meta' : 'Control'}+Enter">${esc(w.start)}<kbd>${IS_MAC ? '⌘↵' : 'Ctrl ↵'}</kbd></button>`;
  return `<div class="st-ask st-plan-card" data-key="ask${esc(ask.id)}" data-title="${esc(w.title)}" role="group" aria-label="${esc(w.title)}">
    <div class="st-ask-q">${icon('layers', 15)}<span>${esc(w.title)}</span></div>
    ${name ? `<div class="st-ask-d">${esc(name)}</div>` : ''}
    <div class="st-ask-btns">${lead}${doc ? `<button class="st-btn" data-plan="open">${esc(w.open)}</button>` : ''}${ask.onScreen ? '' : `<button class="st-btn ghost" data-plan="ask">${esc(w.startAsk)}</button>`}</div></div>`;
}

// ---------------------------------------------------------------- the document

function stPlanHtml(t, k) {
  const w = stplw(), doc = k?.model.planDoc;
  if (!doc) return `<p class="st-p-none">${esc(w.none)}</p>`;
  const ask = stPlanAsk(t), notes = stPlanNotes(k);
  const parts = StudioTranscript.planBlocks(doc.text).map((b, i) => {
    const mine = notes.map((n, ni) => ({ ...n, ni })).filter((n) => n.i === i);
    const li = b.mark ? `<div class="st-pl-li" style="--d:${b.depth}"><span>${esc(b.mark)}</span><div>${stInline(b.text)}</div></div>` : stText(b.text);
    return `<div class="st-pl-b${mine.length ? ' noted' : ''}" data-plb="${i}">${li}<button type="button" class="st-pl-add" data-pladd="${i}" title="${esc(w.note)}" aria-label="${esc(w.note)}">${icon('chat', 13)}</button></div>`
      + mine.map((n) => `<div class="st-pl-note">${n.quote ? `<q>${esc(n.quote)}</q>` : ''}<span>${esc(n.text)}</span><button type="button" class="st-link" data-pldrop="${n.ni}" title="${esc(w.drop)}" aria-label="${esc(w.drop)}">${icon('x', 11)}</button></div>`).join('')
      + (STPL.at?.i === i ? `<form class="st-dnote st-pl-form" data-plnote>${STPL.at.quote ? `<q>${esc(STPL.at.quote)}</q>` : ''}<textarea placeholder="${esc(w.ph)}" aria-label="${esc(w.ph)}"></textarea><div><button class="st-btn pri">${esc(w.add)}</button><button type="button" class="st-btn" data-plcancel>${esc(w.cancel)}</button></div></form>` : '');
  }).join('');
  const state = ask ? '' : doc.state === 'ok' ? w.ok : doc.state === 'notes' ? w.redo : w.old;
  const foot = ask
    ? `${notes.length ? `<button type="button" class="st-btn pri" data-plan="notes">${esc(w.send(notes.length))}</button>` : ''}<button type="button" class="st-btn${notes.length ? '' : ' pri'}" data-plan="edits"${ask.onScreen ? '' : ` title="${esc(w.startHint)}"`}>${esc(w.start)}</button>${ask.onScreen ? '' : `<button type="button" class="st-btn ghost" data-plan="ask">${esc(w.startAsk)}</button>`}`
    : `<span>${esc(state)}</span>${notes.length ? `<button type="button" class="st-btn pri" data-plan="put">${esc(w.put)}</button>` : ''}`;
  return `<div class="st-pl">${ask ? `<p class="st-p-hint">${esc(w.hint)}</p>` : ''}${parts}</div><div class="st-pl-foot">${foot}</div>`;
}
// After the panel drew it: what was being typed stays.
function stPlanDrawn(body) {
  const box = body.querySelector('[data-plnote] textarea');
  if (!box) return;
  box.value = STPL.typed;
  box.focus({ preventScroll: true });
}

function stPlanText(notes, typed = '') {
  const w = stplw();
  const list = notes.map((n) => `- «${(n.quote || n.about).replace(/\s+/g, ' ').slice(0, 160)}»: ${n.text}`);
  return [list.length ? `${w.head}\n${list.join('\n')}` : '', typed, w.tail].filter(Boolean).join('\n\n');
}

// `how`: edits | ask | notes. The words in the message box go along with the notes.
async function stPlanAnswer(how) {
  const t = stCurrent(), k = t && stTask(t), ask = stPlanAsk(t), w = stplw();
  if (!ask || STPL.busy) return;
  const input = $('#st-input'), notes = stPlanNotes(k), typed = input.value.trim();
  if (how === 'notes' && !notes.length && !typed) return;
  STPL.busy = true;
  try {
    const place = await stAnswerPlace(t, k);
    if (ask.onScreen) {
      const doc = k.model.planDoc;
      await stScreenAnswer(t, how === 'notes' ? 'deny' : 'allow');
      // (The menu gone first: words typed into it would be lost.)
      for (let i = 0; i < 20 && stPlanOnScreen(t); i++) await stSleep(100);
      if (stPlanOnScreen(t)) throw new Error('still asks');
      if (how === 'notes') stType(t, stPlanText(notes, typed));
      doc.state = how === 'notes' ? 'notes' : 'ok';
    } else if (!(await wb.studioAnswer(ask.id, how === 'notes' ? `plan:notes:${stPlanText(notes, typed).slice(0, 7000)}` : `plan:${how}`))) throw new Error('gone');
    if (how === 'notes') { k.planNotes = null; if (typed && input.value.trim() === typed) { input.value = ''; stGrow(); } }
    STPL.at = null;
    STPL.typed = '';
    k.answered.push({ id: ask.id, choice: how === 'notes' ? 'answer' : 'allow', title: how === 'notes' ? w.sent : w.started, ...place });
    const m = ST.mission[t.id];
    if (m?.asks) m.asks = m.asks.filter((x) => x.id !== ask.id);
  } catch {
    // (Answered in the terminal meanwhile, or the browser doesn't take it: the notes stay.)
    toast(w.failed);
  } finally {
    STPL.busy = false;
    stRender();
  }
}

function stPlanNoteOn(i, quote = '') {
  STPL.at = { i, quote: quote.replace(/\s+/g, ' ').trim().slice(0, 300) };
  STPL.typed = '';
  stRender();
}
function stPlanNoteAdd(form) {
  const k = stTask(stCurrent()), text = form.querySelector('textarea').value.trim();
  const b = StudioTranscript.planBlocks(k.model.planDoc?.text || '')[STPL.at?.i];
  if (!text || !b) return;
  stPlanNotes(k).push({ i: STPL.at.i, about: b.text.split('\n')[0].replace(/^#+\s*/, ''), quote: STPL.at.quote, text });
  STPL.at = null;
  STPL.typed = '';
  stRender();
}
// A click in the document or on the card. True when it was for the plan.
function stPlanClick(e) {
  const act = e.target.closest('[data-plan]');
  if (act) {
    const how = act.dataset.plan;
    if (how === 'open') stPanel('plan');
    else if (how === 'put') {
      const k = stTask(stCurrent()), input = $('#st-input');
      input.value = [input.value.trim(), stPlanText(stPlanNotes(k)).replace(`\n\n${stplw().tail}`, '')].filter(Boolean).join('\n\n');
      k.planNotes = null;
      stGrow();
      input.focus({ preventScroll: true });
      stRender();
    } else stPlanAnswer(how);
    return true;
  }
  if (e.target.closest('[data-plcancel]')) { STPL.at = null; STPL.typed = ''; stRender(); return true; }
  const drop = e.target.closest('[data-pldrop]');
  if (drop) { stPlanNotes(stTask(stCurrent())).splice(Number(drop.dataset.pldrop), 1); stRender(); return true; }
  const block = e.target.closest('.st-pl-b');
  if (!block || e.target.closest('a, [data-openfile], [data-copycode]')) return false;
  const sel = String(getSelection() || '');
  stPlanNoteOn(Number(block.dataset.plb), block.contains(getSelection()?.anchorNode) ? sel : '');
  return true;
}
function stPlanBuild(el) {
  const body = $('#st-pbody', el);
  body.addEventListener('submit', (e) => { if (e.target.matches('[data-plnote]')) { e.preventDefault(); stPlanNoteAdd(e.target); } });
  body.addEventListener('input', (e) => { if (e.target.closest('[data-plnote]')) STPL.typed = e.target.value; });
  body.addEventListener('keydown', (e) => {
    if (!e.target.closest('[data-plnote]') || e.target.tagName !== 'TEXTAREA') return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); stPlanNoteAdd(e.target.form); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); STPL.at = null; STPL.typed = ''; stRender(); }
  });
  // ⌘↵ (Ctrl+Enter): the plan's main answer, from anywhere in Studio.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(IS_MAC ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
    if (!ST.on || ST.view !== 'studio' || ST.el?.hidden || !stPlanAsk(stCurrent())) return;
    e.preventDefault();
    const k = stTask(stCurrent());
    stPlanAnswer(stPlanNotes(k).length || $('#st-input').value.trim() ? 'notes' : 'edits');
  });
}
