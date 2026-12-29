/* Meridian Studio — what stands under an answer, and the messages that wait.
 *
 * Under every answer: the files that answer changed, with «Review» (Changes opens on them alone).
 * A message sent while the agent works waits under the chat: it can go at once (the agent takes it in
 * at its next step, nothing is stopped), back into the box to be changed, or away.
 */
/* global ST, STP, $, esc, icon, stTask, stCurrent, stStatus, stRender, stGrow, stKey, stType, stPanel, stEditsOf, stShownPath, stQueueSeq:writable, stWithFiles, stWithNotes, stSaid */
const STQ_WORDS = {
  ru: { queued: 'Отправлю, когда закончит', now: 'Отправить сейчас', nowTitle: 'Агент увидит сообщение на следующем шаге, работа не прервётся', edit: 'Изменить', drop: 'Убрать', files: (n) => `Изменено файлов: ${n}`, review: 'Посмотреть', only: 'Правки одного ответа', all: 'Показать все правки', noAnd: 'Нет, сделай, как я написал', back: 'Файлы, которые вернутся:', push: (n) => `Отправить коммиты: ${n}` },
  en: { queued: 'Goes when the agent finishes', now: 'Send now', nowTitle: 'The agent sees it at its next step; its work isn’t stopped', edit: 'Edit', drop: 'Remove', files: (n) => `Files changed: ${n}`, review: 'Review', only: 'The changes of one answer', all: 'Show all changes', noAnd: 'No, do what I wrote', back: 'Files that go back:', push: (n) => `Push commits: ${n}` },
  ko: { queued: '에이전트가 끝나면 전송됩니다', now: '지금 보내기', nowTitle: '작업을 멈추지 않고 다음 단계에서 에이전트에게 전달됩니다', edit: '수정', drop: '삭제', files: (n) => `변경된 파일: ${n}개`, review: '검토', only: '답변 하나의 변경 사항', all: '모든 변경 사항 보기', noAnd: '아니요, 입력한 대로 해 주세요', back: '되돌릴 파일:', push: (n) => `커밋 ${n}개 푸시` },
};
const stqw = () => STQ_WORDS[ST.lang] || STQ_WORDS.en;

function stqHtml(q, k, status) {
  const w = stqw();
  const b = (act, label, title = label) => `<button type="button" class="st-link-btn" data-q-act="${act}" data-q-id="${esc(q.id)}" title="${esc(title)}">${esc(label)}</button>`;
  // (While it asks the person something, what is typed there would answer that.)
  const now = status === 'work' ? b('now', w.now, w.nowTitle) : '';
  return `<div class="st-msg-user queued" data-key="q${esc(q.id)}"><span class="st-q-text">${esc(k.said?.get(stKey(q.text)) || q.text)}</span><span class="st-queued">${esc(w.queued)}</span><span class="st-q-acts">${now}${b('edit', w.edit)}${b('drop', w.drop)}</span></div>`;
}

// The files one answer changed, as Changes shows them (its own edits, not git's).
function stTurnFiles(k, ...turns) {
  const keys = new Set();
  for (const turn of turns) for (const it of turn.items) for (const s of it.type === 'steps' ? it.steps : []) if (s.file && s.state === 'ok' && !k.model.files.get(s.file.key)?.image) keys.add(s.file.key);
  return [...keys].map((key) => stEditsOf(k, key, turns));
}
// Going back to a message: the files it takes with it, before the person says yes. (Added lines go, removed ones return.)
function stUndoFilesHtml(k, ti) {
  const files = stTurnFiles(k, ...k.model.turns.slice(ti));
  if (!files.length) return '';
  return `<div class="st-undo-files"><span>${esc(stqw().back)}</span>${files.slice(0, 12).map((f) => `<div><b>${esc(stShownPath(f.path))}</b> <span class="st-add">+${f.del}</span> <span class="st-del">−${f.add}</span></div>`).join('')}${files.length > 12 ? `<div>+${files.length - 12}</div>` : ''}</div>`;
}
// «No» with something typed in the box: that goes as the next message.
function stSayInstead(k) {
  const input = $('#st-input');
  if (!input.value.trim()) return;
  const text = stWithFiles(stWithNotes(input.value.trim()));
  if (ST.attachShown) { stSaid(k, ST.attachShown.full, ST.attachShown.shown); ST.attachShown = null; }
  input.value = '';
  stGrow();
  k.queue.unshift({ id: `q${++stQueueSeq}`, text });
}
function stTurnFilesHtml(k, turn, ti) {
  const files = stTurnFiles(k, turn);
  if (!files.length) return '';
  const w = stqw(), sum = (what) => files.reduce((n, f) => n + f[what], 0);
  return `<button type="button" class="st-turn-files" data-key="tf${ti}" data-turnfiles="${ti}">${icon('file', 13)}<span>${esc(w.files(files.length))}</span> <span class="st-add">+${sum('add')}</span> <span class="st-del">−${sum('del')}</span><b>${esc(w.review)}</b></button>`;
}
// What Changes shows: everything, or one answer's.
const stDiffTurn = (k) => (k.diffTurn && k.model.turns.includes(k.diffTurn) ? k.diffTurn : null);
const stDiffFiles = (k) => { const turn = stDiffTurn(k); return turn ? stTurnFiles(k, turn) : k.diff || []; };
function stDiffTurnHtml(k) {
  const turn = stDiffTurn(k), w = stqw();
  return turn ? `<div class="st-dturn"><span><b>${esc(w.only)}</b> ${esc(turn.prompt.replace(/\s+/g, ' ').slice(0, 90))}</span><button type="button" class="st-link-btn" data-dturn-all>${esc(w.all)}</button></div>` : '';
}

function stqClick(e) {
  const t = stCurrent(), k = t && stTask(t);
  if (!k) return false;
  const files = e.target.closest('[data-turnfiles]');
  if (files) { k.diffTurn = k.model.turns[Number(files.dataset.turnfiles)]; stPanel('diff'); return true; }
  const b = e.target.closest('[data-q-act]');
  if (!b) return false;
  const q = k.queue.find((x) => x.id === b.dataset.qId);
  if (!q) return true;
  const act = b.dataset.qAct;
  if (act === 'now' && stStatus(t) !== 'work') return true;
  k.queue = k.queue.filter((x) => x !== q);
  if (act === 'now') stType(t, q.text);
  if (act === 'edit') {
    const input = $('#st-input');
    input.value = [q.text, input.value.trim()].filter(Boolean).join('\n\n');
    stGrow();
    input.focus({ preventScroll: true });
    input.setSelectionRange(q.text.length, q.text.length);
  }
  stRender();
  return true;
}
