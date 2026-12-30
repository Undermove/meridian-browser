/* Meridian Studio — the helpers an agent called: under the answer, a line for each (what it does now, for
 * how long, done or not); a click opens its work in the panel on the right, to read. From the helpers' own
 * records (Claude Code's and Codex's; workbench/studio.h, ListStudioHelpers). Without a record: what the chat itself says.
 */
/* global ST, STP, STW, wb, esc, icon, stRender, stPanel, stTask, stCurrent, stText, stStatus, stStepHtml, stNowText, stpw, StudioTranscript */
const STH_WORDS = {
  ru: { title: 'Помощники', done: 'готово', failed: 'не получилось', stopped: 'остановился', quiet: (n) => `молчит ${n} мин`, open: 'Показать работу помощника', all: 'Все помощники', task: 'Задание', none: 'Помощник ещё ничего не записал.', gone: 'Записи этого помощника нет.', earlier: 'Показан только конец его работы.' },
  en: { title: 'Helpers', done: 'done', failed: 'failed', stopped: 'stopped', quiet: (n) => `quiet for ${n} min`, open: 'Show the helper’s work', all: 'All helpers', task: 'Task', none: 'The helper hasn’t written anything yet.', gone: 'There is no record of this helper.', earlier: 'Only the end of its work is shown.' },
  ko: { title: '도우미', done: '완료', failed: '실패', stopped: '중지됨', quiet: (n) => `${n}분째 응답 없음`, open: '도우미 작업 보기', all: '모든 도우미', task: '맡은 일', none: '도우미가 아직 기록한 내용이 없습니다.', gone: '이 도우미의 기록이 없습니다.', earlier: '작업의 마지막 부분만 표시됩니다.' },
};
const sthw = () => STH_WORDS[ST.lang] || STH_WORDS.en;
const STH_QUIET = 3 * 60 * 1000, STH_EVERY = 2000;

const stHelperSteps = (turn) => turn.items.flatMap((i) => (i.type === 'steps' ? i.steps : [])).filter((s) => /^(Task|Agent)$/.test(s.tool));
const stHelperName = (s) => String(s.input.description || s.input.subagent_type || '').replace(/\s+/g, ' ').trim().slice(0, 90);
// The record of the helper a step called.
// (Codex: by the helper's id, or the name it was given, «look_around» for «/root/look_around».)
const stHelperOf = (k, s) => (k.helpers || []).find((h) => h.step === s.id || (s.helper && (h.id === s.helper || (h.task && (h.task === s.helper || h.task.endsWith(`/${s.helper}`)))))) || null;

// How it goes: 'work', 'quiet', 'done', 'failed' or 'stopped'. A helper sent to the background answers its
// step at once and works on: its own record says when it is done. Pure.
function stHelperState(s, h, model, live, now = Date.now()) {
  if (s.state === 'denied' || s.state === 'error') return 'failed';
  const turn = model?.turns.at(-1), last = turn?.items.at(-1);
  if (h?.finished || (last?.type === 'text' && last.reply)) return 'done';
  if (!h) return s.state === 'ok' ? 'done' : live ? 'work' : 'stopped';
  // (Waited for, and its step is answered: it is done, whatever the end of its record looks like.)
  if (s.state === 'ok' && !s.input.run_in_background && h.at <= (s.endedAt || 0) + 5000) return 'done';
  const quiet = now - h.at > STH_QUIET;
  if (!live && s.state !== 'ok') return 'stopped';
  return quiet ? (live ? 'quiet' : 'stopped') : 'work';
}

// Reads the list, and the records of those at work and of the one in the panel. Again in a moment while
// any is at work.
async function stHelpersRead(t, k, steps, live) {
  if (k.helpersReading || typeof wb.studioHelpers !== 'function') return;
  const now = Date.now(), mark = `${steps.length}|${steps.filter((s) => s.state === 'running').length}|${live}`;
  if (k.helpersMark === mark && now < (k.helpersNext || 0)) return;
  k.helpersReading = true;
  k.helpersMark = mark;
  let again = false;
  try {
    const list = await wb.studioHelpers(t.id, '', 0, '');
    let changed = JSON.stringify(list) !== JSON.stringify(k.helpers);
    k.helpers = Array.isArray(list) ? list : [];
    k.helperWork ||= new Map();
    for (const s of steps) {
      const h = stHelperOf(k, s);
      if (!h) { again ||= live && s.state === 'running'; continue; }
      const was = stHelperState(s, h, k.helperWork.get(h.id)?.model, live);
      if (['work', 'quiet'].includes(was) || (STP.tab === 'helper' && k.helperOpen === s.id)) changed = (await stHelperFeed(t, k, h)) || changed;
      again ||= ['work', 'quiet'].includes(stHelperState(s, h, k.helperWork.get(h.id)?.model, live));
    }
    if (changed && ST.current === t.id) stRender();
  } catch { k.helpers ||= []; } finally { k.helpersReading = false; }
  k.helpersNext = again ? Date.now() + STH_EVERY - 100 : Infinity;
  if (again) { clearTimeout(k.helpersTimer); k.helpersTimer = setTimeout(() => { if (ST.current === t.id) stRender(); }, STH_EVERY); }
}
async function stHelperFeed(t, k, h) {
  let x = k.helperWork.get(h.id);
  if (x && x.offset >= h.size) return false;
  const opts = { root: t.root || '', side: true, ...(t.kind === 'codex' ? { format: 'codex' } : {}) };
  let changed = false;
  if (!x) {
    const tail = await wb.studioHelpers(t.id, h.id, 0, 'tail');
    x = { model: StudioTranscript.newModel(), offset: tail.next, cut: tail.start > 0 };
    k.helperWork.set(h.id, x);
    changed = StudioTranscript.feed(x.model, tail.text, opts);
  }
  for (let i = 0; i < 4 && x.offset < h.size; i++) {
    const page = await wb.studioHelpers(t.id, h.id, x.offset, '');
    if (page.reset) x.model = StudioTranscript.newModel();
    changed = StudioTranscript.feed(x.model, page.text, opts) || changed;
    const stuck = page.next === x.offset;
    x.offset = page.next;
    if (stuck || !page.text) break;
  }
  return changed;
}
const stHelpersLive = (t, k) => !t.exited && !!k && ['work', 'needs'].includes(stStatus(t));
function stHelpersSee(t, k) {
  const steps = k.model.turns.slice(-(k.shownTurns || 40)).flatMap(stHelperSteps);
  if (steps.length) stHelpersRead(t, k, steps, stHelpersLive(t, k));
}

function stHelperRow(k, s, live) {
  const w = sthw(), h = stHelperOf(k, s), x = h && k.helperWork?.get(h.id), state = stHelperState(s, h, x?.model, live);
  const busy = state === 'work' || state === 'quiet';
  const turn = x?.model.turns.at(-1);
  const end = busy ? 0 : Math.max(s.endedAt || 0, state === 'done' && s.input.run_in_background && h ? h.at : 0);
  const secs = end > s.at && s.at ? Math.max(1, Math.round((end - s.at) / 1000)) : 0;
  const time = busy ? `<span class="st-worksince" data-worksince="${s.at || 0}"></span>` : secs ? esc(stpw().dur(secs)) : '';
  const says = state === 'work' ? (turn ? stNowText(turn, null) : STW().live.starting) : state === 'quiet' ? w.quiet(Math.floor((Date.now() - h.at) / 60000)) : w[state];
  const mark = busy ? '<i></i>' : icon(state === 'done' ? 'check' : 'x', 13);
  return `<button type="button" class="st-hp ${state}" data-helper="${esc(s.id)}" title="${esc(w.open)}"${h ? '' : ' disabled'}>${mark}<b>${esc(stHelperName(s) || w.title)}</b><span>${esc(says)}</span><small>${time}</small>${h ? icon('chevronRight', 13) : ''}</button>`;
}
// Under a turn's steps: its helpers. '' when it called none.
function stHelpersHtml(k, turn, ti, live) {
  const steps = stHelperSteps(turn);
  return steps.length ? `<div class="st-hps" data-key="hp${ti}" role="group" aria-label="${esc(sthw().title)}">${steps.map((s) => stHelperRow(k, s, live)).join('')}</div>` : '';
}

// The panel: one helper's work, from its task to its answer. To read only.
function stHelperPanelHtml(t, k) {
  const w = sthw(), s = k?.model.turns.flatMap(stHelperSteps).find((x) => x.id === k.helperOpen);
  if (!s) return `<p class="st-p-none">${esc(w.gone)}</p>`;
  const h = stHelperOf(k, s), x = h && k.helperWork?.get(h.id), live = stHelpersLive(t, k);
  const busy = ['work', 'quiet'].includes(stHelperState(s, h, x?.model, live));
  const task = String(s.input.prompt || '').trim();
  const turns = (x?.model.turns || []).map((turn, i) => {
    const mine = turn.prompt && !(i === 0 && (!task || turn.prompt.trim() === task)) ? `<div class="st-msg-user">${esc(turn.prompt)}</div>` : '';
    return mine + turn.items.map((it) => (it.type === 'text' ? `<div class="st-say">${stText(it.text)}</div>`
      : `<div class="st-steps st-thread">${it.steps.filter((q) => q.tool !== 'TodoWrite').map((q) => stStepHtml(q, busy, null, 'work', true)).join('')}</div>`)).join('');
  }).join('');
  return `<div class="st-hps st-hp-top">${stHelperRow(k, s, live)}</div>
    <div class="st-as">${task ? `<details class="st-hp-task"><summary>${esc(w.task)}</summary><div>${esc(task)}</div></details>` : ''}${x?.cut ? `<p class="st-as-wait">${esc(w.earlier)}</p>` : ''}${turns || `<p class="st-p-none">${esc(h ? w.none : w.gone)}</p>`}</div>`;
}
function stHelperClick(e) {
  const row = e.target.closest('[data-helper]'), t = stCurrent(), k = t && stTask(t);
  if (row && k && !row.disabled) {
    if (STP.tab === 'helper' && k.helperOpen === row.dataset.helper) return true;
    k.helperOpen = row.dataset.helper;
    k.helpersNext = 0;
    stPanel('helper');
    stHelpersSee(t, k);
    return true;
  }
  // Its steps open as the chat's do.
  const step = STP.tab === 'helper' && e.target.closest('#st-pbody [data-step]');
  if (!step) return false;
  ST.openSteps ||= new Set();
  if (!ST.openSteps.delete(step.dataset.step)) ST.openSteps.add(step.dataset.step);
  stRender();
  return true;
}
