/* Meridian Studio — a question on the side: a tab of the panel on the right. The agent goes on with its
 * work and never sees the question; the answer comes from the same AI, which is given this chat's
 * conversation and no tools (workbench_handler.cc, studioAside). The questions stay with the chat until
 * its page is closed; an answer can be put into the message.
 */
/* global ST, STP, wb, $, esc, icon, stTask, stCurrent, stRender, stGrow, stText, stTitle, stChatText, stPanel */
const STA_WORDS = {
  ru: { lead: 'Спроси об этом чате, не отвлекая агента. Он продолжит работу и вопроса не увидит.', only: 'Ответ опирается только на разговор: файлы и команды здесь недоступны.', ph: 'Вопрос в сторону…', ask: 'Спросить', wait: 'Думает…', put: 'Добавить в сообщение', again: 'Спросить ещё раз', none: 'Выбери чат, о котором хочешь спросить.', failed: 'Ответа не получилось' },
  en: { lead: 'Ask about this chat without interrupting the agent. It goes on working and never sees the question.', only: 'The answer comes from the conversation alone: no files or commands here.', ph: 'A question on the side…', ask: 'Ask', wait: 'Thinking…', put: 'Add to the message', again: 'Ask again', none: 'Pick the chat you want to ask about.', failed: 'No answer came' },
  ko: { lead: '에이전트를 방해하지 않고 이 채팅에 대해 물어보세요. 에이전트는 계속 작업하며 질문을 보지 않습니다.', only: '답변은 대화 내용만 바탕으로 합니다. 파일과 명령은 사용할 수 없습니다.', ph: '곁들여 물어보기…', ask: '질문', wait: '생각 중…', put: '메시지에 추가', again: '다시 질문', none: '질문할 채팅을 선택하세요.', failed: '답변을 받지 못했습니다' },
};
const staw = () => STA_WORDS[ST.lang] || STA_WORDS.en;
const STA_CONTEXT = 100000;

function stAsideHtml(t, k) {
  const w = staw();
  if (!k) return `<p class="st-p-none">${esc(w.none)}</p>`;
  const list = (k.asides || []).map((a, i) => `<div class="st-msg-user">${esc(a.q)}</div>`
    + (a.state === 'wait' ? `<p class="st-as-wait" role="status">${esc(w.wait)}</p>`
      : a.state === 'error' ? `<p class="st-as-err" role="alert">${esc(w.failed)}${a.text ? `: ${esc(a.text)}` : ''}</p><button type="button" class="st-link-btn" data-asagain="${i}">${esc(w.again)}</button>`
        : `<div class="st-as-text">${stText(a.text)}</div><button type="button" class="st-link-btn" data-asput="${i}">${esc(w.put)}</button>`)).join('');
  return `<div class="st-as">${list || `<div class="st-as-lead"><p>${esc(w.lead)}</p><p>${esc(w.only)}</p></div>`}</div>
    <form class="st-as-form" data-asform><textarea rows="1" placeholder="${esc(w.ph)}" aria-label="${esc(w.ph)}"></textarea><button class="st-btn pri">${esc(w.ask)}</button></form>`;
}
// After the panel drew it: what was being typed stays, and the focus with it.
function stAsideDrawn(body, focused) {
  const box = body.querySelector('[data-asform] textarea'), k = stCurrent() && stTask(stCurrent());
  if (!box || !k) return;
  box.value = k.asideTyped || '';
  if (focused) { box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); }
}
// The end of the conversation, as much as is sent with a question.
function stAsideContext(k, name) {
  const all = stChatText(k, name);
  return all.length > STA_CONTEXT ? `…${all.slice(-STA_CONTEXT)}` : all;
}
async function stAsideAsk(q, at = -1) {
  const t = stCurrent(), k = t && stTask(t);
  if (!k || !q) return;
  const one = { q, state: 'wait', text: '' };
  k.asides = k.asides || [];
  // (The questions before it: «and why?» is about them.)
  const before = k.asides.slice(-6).filter((a) => a.state === 'done').map((a) => `Side question: ${a.q}\nAnswer: ${a.text}`).join('\n\n');
  if (at >= 0) k.asides[at] = one; else k.asides.push(one);
  k.asideTyped = '';
  stRender();
  const body = $('#st-pbody');
  body.scrollTop = body.scrollHeight;
  try {
    one.text = String(await wb.studioAside(t.id, q, [stAsideContext(k, stTitle(t)), before].filter(Boolean).join('\n\n')) || '').trim();
    one.state = one.text ? 'done' : 'error';
  } catch (err) {
    one.state = 'error';
    one.text = String(err?.message || '').slice(0, 300);
  }
  if (ST.current === t.id) stRender();
}
function stAsideClick(e) {
  const k = stCurrent() && stTask(stCurrent());
  const put = e.target.closest('[data-asput]'), again = e.target.closest('[data-asagain]');
  if (put && k) {
    const input = $('#st-input');
    input.value = [input.value.trim(), k.asides[Number(put.dataset.asput)].text].filter(Boolean).join('\n\n');
    stGrow();
    input.focus({ preventScroll: true });
  } else if (again && k) stAsideAsk(k.asides[Number(again.dataset.asagain)].q, Number(again.dataset.asagain));
  else return false;
  return true;
}
function stAsideBuild(el) {
  const body = $('#st-pbody', el);
  const send = (form) => stAsideAsk(form.querySelector('textarea').value.trim());
  body.addEventListener('submit', (e) => { if (e.target.matches('[data-asform]')) { e.preventDefault(); send(e.target); } });
  body.addEventListener('input', (e) => { if (e.target.closest('[data-asform]')) stTask(stCurrent()).asideTyped = e.target.value; });
  body.addEventListener('keydown', (e) => {
    if (!e.target.closest('[data-asform]') || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    send(e.target.form);
  });
}
function stAsideOpen() {
  stPanel('aside');
  $('#st-pbody [data-asform] textarea')?.focus({ preventScroll: true });
}
