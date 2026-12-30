/* Meridian Studio — the agent in the browser: what it did there, one picture after each action, under the
 * answer it belongs to: arrows, «play», where it clicked. The pictures are Meridian's own (step_frames.h),
 * of the agent's own tabs only, kept on this computer; none are taken until the person says yes here.
 */
/* global ST, wb, esc, icon, StudioWords, stRender, stStepText, stCurrent, stTask */
const STB_WORDS = {
  ru: {
    title: 'Агент в браузере', acts: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'действие' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'действия' : 'действий'}`,
    of: (i, n) => `${i} из ${n}`, prev: 'Предыдущий снимок', next: 'Следующий снимок', play: 'Показать по порядку', stop: 'Остановить', group: (n) => `Снимки работы агента: ${n}`,
    ask: 'Показывать здесь, что агент делает в браузере?', about: 'Meridian сделает снимок после каждого его действия, только в его вкладках. Страницы с заполненным паролем, кодом или картой не снимает. Снимки остаются на этом компьютере.',
    yes: 'Показывать', no: 'Не надо', set: 'Снимки работы агента в браузере', setHint: 'Только его вкладки. Хранятся на этом компьютере до 30 дней', on: 'Показывать', off: 'Нет', clear: 'Удалить все снимки', cleared: 'Снимки удалены',
  },
  en: {
    title: 'The agent in the browser', acts: (n) => `${n} ${n === 1 ? 'action' : 'actions'}`,
    of: (i, n) => `${i} of ${n}`, prev: 'Previous picture', next: 'Next picture', play: 'Play in order', stop: 'Stop', group: (n) => `Pictures of the agent’s work: ${n}`,
    ask: 'Show here what the agent does in the browser?', about: 'Meridian takes a picture after each of its actions, only in its own tabs. It skips pages with a filled password, code or card. The pictures stay on this computer.',
    yes: 'Show', no: 'Don’t', set: 'Pictures of the agent’s work in the browser', setHint: 'Its own tabs only. Kept on this computer for up to 30 days', on: 'Show', off: 'No', clear: 'Delete all pictures', cleared: 'Pictures deleted',
  },
  ko: {
    title: '브라우저에서 일하는 에이전트', acts: (n) => `동작 ${n}개`,
    of: (i, n) => `${n}개 중 ${i}`, prev: '이전 이미지', next: '다음 이미지', play: '순서대로 보기', stop: '멈춤', group: (n) => `에이전트 작업 이미지 ${n}개`,
    ask: '에이전트가 브라우저에서 하는 일을 여기에 표시할까요?', about: 'Meridian이 에이전트 자신의 탭에서만 동작마다 이미지를 남깁니다. 비밀번호, 코드, 카드가 입력된 페이지는 건너뜁니다. 이미지는 이 컴퓨터에만 보관됩니다.',
    yes: '표시', no: '표시 안 함', set: '브라우저에서 한 에이전트 작업 이미지', setHint: '에이전트 자신의 탭만. 이 컴퓨터에 최대 30일 보관', on: '표시', off: '안 함', clear: '모든 이미지 삭제', cleared: '이미지를 삭제했습니다',
  },
};
const stbw = () => STB_WORDS[ST.lang] || STB_WORDS.en;
// keep: null not read yet, '' not answered, 'on' or 'off'. pics: «chat|name» -> data URL.
const STB = { keep: null, reading: false, pics: new Map(), at: new Map(), playing: '', timer: 0 };
const STB_PICS = 40;
const STB_ACTS = /^mcp__meridian__(open_tab|navigate|history_nav|click|hover|type_text|press_key|scroll|upload_file|run_steps)$/;

const stBrowserSteps = (turn) => turn.items.flatMap((i) => (i.type === 'steps' ? i.steps : [])).filter((s) => STB_ACTS.test(s.tool));

// The turn's pictures in the order they were taken, each with the step it belongs to.
function stBrowserFrames(frames, steps) {
  const by = new Map(steps.map((s) => [s.id, s]));
  return (frames || []).filter((f) => by.has(f.step)).map((f) => ({ ...f, by: by.get(f.step) }));
}

async function stBrowserKeep(value) {
  if (STB.reading && !value) return;
  STB.reading = true;
  try { STB.keep = await wb.studioFrames('keep', '', value || ''); } catch { STB.keep = 'off'; }
  STB.reading = false;
  stRender();
}
// Read again when the turn has more finished actions than at the last reading (a picture comes a moment
// after its action, so once more a little later).
function stBrowserRead(k, steps) {
  const chat = k.model.sessionId, done = steps.filter((s) => s.state !== 'running').length;
  const mark = `${chat}|${steps[0]?.id}|${done}`;
  k.frameMarks ||= new Set();
  if (!chat || k.frameMarks.has(mark)) return;
  k.frameMarks.add(mark);
  const read = async () => {
    try {
      const all = await wb.studioFrames('list', chat, '');
      if (JSON.stringify(all) !== JSON.stringify(k.frames)) { k.frames = all; stRender(); }
    } catch {}
  };
  read();
  setTimeout(read, 2500);
}
async function stBrowserPic(chat, name) {
  const key = `${chat}|${name}`;
  if (STB.pics.has(key)) return;
  STB.pics.set(key, '');
  while (STB.pics.size > STB_PICS) STB.pics.delete(STB.pics.keys().next().value);
  let src = 'gone';
  try { src = await wb.studioFrames('read', chat, name); } catch {}
  STB.pics.set(key, src);
  stRender();
}

// Under a turn's steps: its card, or, once, the question whether to take pictures. '' when neither.
function stBrowserHtml(k, turn, ti, last) {
  const steps = stBrowserSteps(turn);
  if (!steps.length || typeof wb.studioFrames !== 'function') return '';
  if (STB.keep === null) { stBrowserKeep(); return ''; }
  const w = stbw();
  stBrowserRead(k, steps);
  const frames = stBrowserFrames(k.frames, steps);
  if (!frames.length) {
    return STB.keep === '' && last ? `<div class="st-br-ask" data-key="brask" role="group" aria-label="${esc(w.ask)}"><div>${icon('globe', 15)}<b>${esc(w.ask)}</b></div><p>${esc(w.about)}</p>
      <div class="st-ask-btns"><button type="button" class="st-btn pri" data-brkeep="on">${esc(w.yes)}</button><button type="button" class="st-btn ghost" data-brkeep="off">${esc(w.no)}</button></div></div>` : '';
  }
  const chat = k.model.sessionId, id = `${chat}|${steps[0].id}`, n = frames.length;
  const i = Math.min(STB.at.has(id) ? STB.at.get(id) : n - 1, n - 1), f = frames[i];
  const src = STB.pics.get(`${chat}|${f.name}`);
  for (const x of [f, frames[i + 1]]) if (x) stBrowserPic(chat, x.name);
  // (While the next picture is read the last one shown stays: no blink.)
  if (src && src !== 'gone') STB.shown = { id, src };
  const show = src || (STB.shown?.id === id ? STB.shown.src : '');
  const text = stStepText(f.by, false, null), said = f.label && !text.includes(f.label) ? `${text}: ${f.label}` : text;
  const w0 = Number(f.w) || 16, h0 = Number(f.h) || 10;
  const dot = Number.isFinite(f.x) && Number.isFinite(f.y) ? `<i class="st-br-dot" style="left:${(f.x * 100).toFixed(2)}%;top:${(f.y * 100).toFixed(2)}%"></i>` : '';
  const arrow = (d) => `<button type="button" class="st-pic-go ${d < 0 ? 'prev' : 'next'}" data-brgo="${d}" title="${esc(d < 0 ? w.prev : w.next)}" aria-label="${esc(d < 0 ? w.prev : w.next)}">${icon(d < 0 ? 'chevronLeft' : 'chevronRight', 16)}</button>`;
  const playing = STB.playing === id;
  return `<figure class="st-br" data-key="br${ti}" data-br="${esc(id)}" data-n="${n}" data-i="${i}" role="group" aria-label="${esc(w.group(n))}">
    <div class="st-br-h">${icon('globe', 14)}<b>${esc(w.title)}</b><span>${esc([f.site, w.acts(steps.length)].filter(Boolean).join(' · '))}</span>${n > 1 ? `<button type="button" class="st-link-btn" data-brplay>${esc(playing ? w.stop : w.play)}</button>` : ''}</div>
    <div class="st-pic-f"><div class="st-br-p" style="--r:${w0}/${h0}">${show && show !== 'gone' ? `<img src="${esc(show)}" alt="${esc(said)}">` : ''}${dot}</div>${n > 1 ? arrow(-1) + arrow(1) : ''}</div>
    <figcaption${playing ? '' : ' aria-live="polite"'}><span>${esc(said)}</span>${n > 1 ? `<small>${esc(w.of(i + 1, n))}</small>` : ''}</figcaption></figure>`;
}

function stBrowserStop() { clearInterval(STB.timer); STB.timer = 0; STB.playing = ''; }
function stBrowserGo(figure, by) {
  const n = Number(figure.dataset.n), i = Number(figure.dataset.i);
  STB.at.set(figure.dataset.br, (i + by + n) % n);
  stRender();
}
function stBrowserClick(e) {
  const keep = e.target.closest('[data-brkeep]');
  if (keep) { stBrowserKeep(keep.dataset.brkeep); return true; }
  const figure = e.target.closest('.st-br');
  if (!figure) return false;
  const go = e.target.closest('[data-brgo]');
  if (go) { stBrowserStop(); stBrowserGo(figure, Number(go.dataset.brgo)); return true; }
  if (!e.target.closest('[data-brplay]')) return false;
  const id = figure.dataset.br, was = STB.playing === id;
  stBrowserStop();
  if (!was) {
    STB.playing = id;
    if (Number(figure.dataset.i) === Number(figure.dataset.n) - 1) STB.at.set(id, 0);
    STB.timer = setInterval(() => {
      const now = [...document.querySelectorAll('#st-feed .st-br')].find((x) => x.dataset.br === id);
      if (!now || Number(now.dataset.i) >= Number(now.dataset.n) - 1) { stBrowserStop(); stRender(); } else stBrowserGo(now, 1);
    }, 1100);
  }
  stRender();
  return true;
}
function stBrowserKey(e) {
  const f = e.target.closest?.('.st-br'), by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!f || !by || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || Number(f.dataset.n) < 2) return;
  e.preventDefault();
  e.stopPropagation();
  stBrowserStop();
  stBrowserGo(f, by);
}
// Called before a redraw: gives what puts the keyboard back on the same button.
function stBrowserFocus(feed) {
  const b = document.activeElement, f = b?.closest?.('.st-br');
  if (!f || !feed.contains(f)) return null;
  const id = f.dataset.br, sel = b.dataset.brgo ? `[data-brgo="${b.dataset.brgo}"]` : '[data-brplay]';
  return () => { if (!b.isConnected) [...feed.querySelectorAll('.st-br')].find((x) => x.dataset.br === id)?.querySelector(sel)?.focus({ preventScroll: true }); };
}

// Its row in Studio's settings.
function stBrowserPref() {
  const w = stbw(), on = STB.keep === 'on';
  if (typeof wb.studioFrames !== 'function') return '';
  return `<div class="st-ps-row"><div><b>${esc(w.set)}</b><small>${esc(w.setHint)} · <button type="button" class="st-link-btn" data-brclear>${esc(w.clear)}</button></small></div><div class="st-ps-seg" role="radiogroup" aria-label="${esc(w.set)}">${[['off', w.off, !on], ['on', w.on, on]].map(([v, name, sel]) => `<button type="button" role="radio" aria-checked="${sel}" data-brset="${v}">${esc(name)}</button>`).join('')}</div></div>`;
}
async function stBrowserPrefClick(e, draw) {
  const set = e.target.closest('[data-brset]')?.dataset.brset, clear = e.target.closest('[data-brclear]');
  if (set) { await stBrowserKeep(set); draw(); document.querySelector(`[data-brset="${set}"]`)?.focus(); }
  if (clear) {
    try { await wb.studioFrames('clear', '', ''); } catch { return; }
    STB.pics.clear();
    STB.shown = null;
    for (const k of ST.tasks?.values?.() || []) k.frames = [];
    clear.textContent = stbw().cleared;
    stRender();
  }
}
