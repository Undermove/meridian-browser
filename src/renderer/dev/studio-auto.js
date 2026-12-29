/* Meridian Studio — automations: a message an agent gets by the clock (every hour, day, weekday, week,
 * or every so many minutes), in one chat that goes on or in a new one each time; with its past runs.
 *
 * They run while a Workbench is open; a time missed meanwhile is made up for once, when it opens. Kept
 * for the profile (localStorage), so all of its Workbench tabs see one list; a lock lets one of them
 * start a run, and a tab that has the repository open goes first. An automation never gets rights of
 * its own: it asks as any chat does, unless the person picked a freer mode for it here.
 * The times (nextRun) are pure: node tests require this file.
 */
/* global ST, S, $, esc, icon, toast, launch, activateTerm, basename, stTerms, stTask, stStatus, stType, stSession, stRender, stOpenChat, stWhenReady, stTrustAsked, stEnsureDelivered, stSetMode, stIsClaude, stAgentForNew, stPastList, stPastOpen, stShow, reposOpen, StudioAgents, syncTermMeta, confirmBox, wb */
(function (root) {
  'use strict';
  const EVERY = ['hour', 'day', 'weekdays', 'week', 'minutes'];
  // When it runs next after `from` (ms), by the computer's own clock. 0: never (not a schedule).
  function nextRun(a, from) {
    const d = new Date(from);
    if (a.every === 'minutes') return from + Math.max(5, Math.min(10080, Math.round(Number(a.minutes)) || 60)) * 60000;
    if (a.every === 'hour') { d.setMinutes(60, 0, 0); return d.getTime(); }
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(a.at || '');
    if (!m || !EVERY.includes(a.every)) return 0;
    for (let i = 0; i < 9; i++) {
      // (Day by day on the calendar: a day the clock changes on is 23 or 25 hours long.)
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, Number(m[1]), Number(m[2]), 0, 0);
      const day = t.getDay();
      if (t.getTime() <= from) continue;
      if (a.every === 'weekdays' && (day === 0 || day === 6)) continue;
      if (a.every === 'week' && day !== (Number(a.day) || 0)) continue;
      return t.getTime();
    }
    return 0;
  }
  // What is due now. (A computer asleep for a week owes one run, not seven.)
  const due = (list, now) => list.filter((a) => a.on && a.next && a.next <= now);
  // An AI's answer to «every morning at 9…» as an automation's fields; null when it isn't one.
  function fromAnswer(text) {
    let v;
    try { v = JSON.parse(String(text).slice(String(text).indexOf('{'), String(text).lastIndexOf('}') + 1)); } catch { return null; }
    if (!v || typeof v.prompt !== 'string' || !v.prompt.trim() || !EVERY.includes(v.every)) return null;
    const out = { name: String(v.name || v.prompt).trim().slice(0, 80), prompt: v.prompt.trim().slice(0, 8000), every: v.every };
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.at || '');
    if (m) out.at = `${m[1].padStart(2, '0')}:${m[2]}`;
    if (Number.isInteger(v.day) && v.day >= 0 && v.day <= 6) out.day = v.day;
    if (Number(v.minutes) >= 5 && Number(v.minutes) <= 10080) out.minutes = Math.round(Number(v.minutes));
    return out;
  }
  const api = { nextRun, due, fromAnswer, EVERY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StudioAuto = api;
})(typeof window !== 'undefined' ? window : globalThis);

const SAU_WORDS = {
  ru: {
    title: 'Автоматизации', lead: 'Сообщение, которое агент получает по расписанию: например, каждое утро коротко рассказать, что изменилось за вчера.', llm: 'Модель', llmOwn: 'Как у Claude Code', words: 'Или опиши словами: каждое утро в 9 рассказывай, что изменилось', make: 'Составить', making: 'Составляю…', unclear: 'Не получилось составить, заполни форму', add: 'Новая автоматизация', back: 'К чатам', name: 'Название', what: 'Что делать при каждом запуске', whatPh: 'Например: посмотри вчерашние коммиты и коротко расскажи, что изменилось', repo: 'Репозиторий', when: 'Когда',
    every: { hour: 'Каждый час', day: 'Каждый день', weekdays: 'По будням', week: 'Раз в неделю', minutes: 'Каждые N минут' }, days: ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'], at: 'в', min: 'мин', chat: 'Чат', same: 'Один и тот же чат', fresh: 'Каждый раз новый чат', mode: 'Права', modes: { ask: 'Спрашивать обо всём', edits: 'Правки в файлах без вопросов', plan: 'Только план, без правок' },
    save: 'Сохранить', cancel: 'Отмена', edit: 'Изменить', del: 'Удалить', delAsk: (n) => `Удалить «${n}»?`, delText: 'Чаты прошлых запусков останутся.', delOk: 'Удалить', run: 'Запустить сейчас', next: (s) => `Следующий запуск: ${s}`, off: 'Выключена', runs: 'Запуски', noRuns: 'Ещё не запускалась', note: 'Работают, пока открыт Workbench. Пропущенный запуск выполнится один раз, когда ты его откроешь.', on: 'Включена', started: (n) => `Автоматизация «${n}» запущена`, failed: (n) => `Автоматизация «${n}» не запустилась`, st: { ok: 'запущена', late: 'запущена с опозданием', failed: 'не запустилась', busy: 'пропущена: чат ещё работал' },
  },
  en: {
    title: 'Automations', lead: 'A message an agent gets on a schedule: a short summary of yesterday’s changes every morning, for example.', llm: 'Model', llmOwn: 'Claude Code’s own', words: 'Or say it: every morning at 9 tell me what changed', make: 'Set it up', making: 'Setting it up…', unclear: 'That didn’t work, fill in the form', add: 'New automation', back: 'Back to chats', name: 'Name', what: 'What to do on each run', whatPh: 'For example: look at yesterday’s commits and say briefly what changed', repo: 'Repository', when: 'When',
    every: { hour: 'Every hour', day: 'Every day', weekdays: 'On weekdays', week: 'Every week', minutes: 'Every N minutes' }, days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], at: 'at', min: 'min', chat: 'Chat', same: 'The same chat each time', fresh: 'A new chat each time', mode: 'Permissions', modes: { ask: 'Ask about everything', edits: 'Edit files without questions', plan: 'Plan only, no edits' },
    save: 'Save', cancel: 'Cancel', edit: 'Edit', del: 'Delete', delAsk: (n) => `Delete “${n}”?`, delText: 'The chats of its past runs stay.', delOk: 'Delete', run: 'Run now', next: (s) => `Next run: ${s}`, off: 'Off', runs: 'Runs', noRuns: 'Hasn’t run yet', note: 'They run while a Workbench is open. A missed run happens once, when you open it.', on: 'On', started: (n) => `Automation “${n}” started`, failed: (n) => `Automation “${n}” didn’t start`, st: { ok: 'started', late: 'started late', failed: 'didn’t start', busy: 'skipped: the chat was still working' },
  },
  ko: {
    title: '자동화', lead: '에이전트가 예약된 시간에 받는 메시지입니다. 예: 매일 아침 어제의 변경 사항 요약.', llm: '모델', llmOwn: 'Claude Code 기본값', words: '또는 말로 설명하세요: 매일 아침 9시에 변경 사항 알려 줘', make: '만들기', making: '만드는 중…', unclear: '만들지 못했습니다. 양식을 채워 주세요', add: '새 자동화', back: '채팅으로', name: '이름', what: '실행할 때마다 할 일', whatPh: '예: 어제 커밋을 보고 무엇이 바뀌었는지 간단히 알려 줘', repo: '저장소', when: '시간',
    every: { hour: '매시간', day: '매일', weekdays: '평일', week: '매주', minutes: 'N분마다' }, days: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'], at: '', min: '분', chat: '채팅', same: '매번 같은 채팅', fresh: '매번 새 채팅', mode: '권한', modes: { ask: '모두 묻기', edits: '묻지 않고 파일 수정', plan: '계획만, 수정 없음' },
    save: '저장', cancel: '취소', edit: '수정', del: '삭제', delAsk: (n) => `‘${n}’을(를) 삭제할까요?`, delText: '이전 실행의 채팅은 유지됩니다.', delOk: '삭제', run: '지금 실행', next: (s) => `다음 실행: ${s}`, off: '꺼짐', runs: '실행 기록', noRuns: '아직 실행되지 않았습니다', note: '워크벤치가 열려 있는 동안 실행됩니다. 놓친 실행은 워크벤치를 열 때 한 번 실행됩니다.', on: '켜짐', started: (n) => `자동화 ‘${n}’을(를) 시작했습니다`, failed: (n) => `자동화 ‘${n}’을(를) 시작하지 못했습니다`, st: { ok: '시작됨', late: '늦게 시작됨', failed: '시작하지 못함', busy: '건너뜀: 채팅이 아직 작업 중' },
  },
};
if (typeof window !== 'undefined' && typeof window.workbench !== 'undefined') (() => {
  const w = () => SAU_WORDS[ST.lang] || SAU_WORDS.en;
  const KEY = 'wb.studioAutomations', LATE = 5 * 60000;
  const A = { form: null, el: null, touched: 0, running: false, words: '', making: false };
  const load = () => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter((a) => a && a.id && a.prompt) : []; } catch { return []; } };
  const store = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100))); } catch {} };
  // (Read again right before writing: another Workbench tab may have changed the list.)
  const change = (id, fn) => { const list = load(), a = list.find((x) => x.id === id); if (a) { fn(a); store(list); } return a; };
  const when = (ms) => new Date(ms).toLocaleString(ST.lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const said = (a) => { const x = w(); return a.every === 'minutes' ? x.every.minutes.replace('N', a.minutes) : a.every === 'hour' ? x.every.hour : `${x.every[a.every]}${a.every === 'week' ? `, ${x.days[a.day || 0]}` : ''} ${x.at} ${a.at}`; };

  // ------------------------------------------------------------- a run

  async function run(a, late) {
    const note = (state, session = '') => change(a.id, (x) => { x.runs = [{ at: Date.now(), state, session }, ...(x.runs || [])].slice(0, 20); if (session && x.same) x.session = session; });
    const back = S.project?.root || '', term = S.activeTerm, current = ST.current, view = ST.view;
    try {
      let t = a.same && a.session ? stTerms().find((x) => !x.exited && stSession(x) === a.session) : null;
      if (t && ['work', 'needs'].includes(stStatus(t))) return note('busy', a.session);
      if (!t) {
        if (a.root !== back && !(await reposOpen(a.root))) throw new Error('folder');
        const kind = StudioAgents.AGENTS[a.kind] ? a.kind : 'claude';
        t = await launch(kind, { ...(a.same && a.session && kind === 'claude' ? { resumeId: a.session, name: a.name } : {}), ...(a.llm && kind === 'claude' ? { model: a.llm } : {}) });
        if (!t) throw new Error('launch');
        t.custom = a.name;
        syncTermMeta(t);
        stTask(t);
        await stWhenReady(t);
        if (t.exited) throw new Error('exited');
        if (stTrustAsked(t)) stTask(t).trust = a.prompt;
        else {
          if (stIsClaude(t) && a.mode && a.mode !== 'ask') await stSetMode(t, a.mode);
          stType(t, a.prompt);
          stEnsureDelivered(t, a.prompt);
        }
      } else stType(t, a.prompt);
      stTask(t).marked = true;
      note(late ? 'late' : 'ok', stSession(t));
      // (Its id comes with its first turn.)
      if (!stSession(t)) for (let i = 0; i < 60 && !t.exited; i++) { await new Promise((r) => setTimeout(r, 500)); if (stSession(t)) { change(a.id, (x) => { if (x.runs?.[0]) x.runs[0].session = stSession(t); if (x.same) x.session = stSession(t); }); break; } }
      toast(w().started(a.name));
    } catch {
      note('failed');
      toast(w().failed(a.name));
    } finally {
      // The person's own chat and folder stay on screen.
      if (back && S.project?.root !== back) await reposOpen(back);
      if (term && typeof activateTerm === 'function') { if (S.terms.includes(term)) activateTerm(term); }
      ST.current = current;
      if (ST.view !== view) stShow(view);
      draw();
      stRender();
    }
  }
  async function tick() {
    if (!ST.on || !S.project || A.running) return;
    const now = Date.now();
    const mine = (a) => a.root === S.project.root || stTerms().some((t) => t.root === a.root);
    // Another tab has its folder open, maybe: a minute for it to go first. And another folder is never
    // opened under the person's hands.
    const ready = StudioAuto.due(load(), now).filter((a) => mine(a) || now - a.next > 60000).filter((a) => a.root === S.project.root || now - A.touched > 20000);
    if (!ready.length) return;
    A.running = true;
    try {
      await navigator.locks.request('meridian-automations', { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        for (const { id } of ready) {
          // (Its next time is written before it starts: never twice.)
          let late = false, go = false;
          const a = change(id, (x) => { if (!x.on || !x.next || x.next > Date.now()) return; go = true; late = Date.now() - x.next > LATE; x.next = StudioAuto.nextRun(x, Date.now()); });
          if (a && go) await run(a, late);
        }
      });
    } finally { A.running = false; }
  }

  // ------------------------------------------------------------- the page

  const roots = () => { const all = new Map([[S.project?.root, S.project?.name || basename(S.project?.root || '')]]); for (const t of stTerms()) if (t.root) all.set(t.root, basename(t.root)); for (const a of load()) all.set(a.root, a.repo); all.delete(undefined); return all; };
  function formHtml(a) {
    const x = w(), opt = (v, label, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
    return `<form class="st-au-form" data-au-form>
      <label><span>${esc(x.name)}</span><input name="name" required maxlength="80" value="${esc(a.name)}"></label>
      <label><span>${esc(x.what)}</span><textarea name="prompt" required maxlength="8000" rows="4" placeholder="${esc(x.whatPh)}">${esc(a.prompt)}</textarea></label>
      <label><span>${esc(x.repo)}</span><select name="root">${[...roots()].map(([r, n]) => opt(r, n, r === a.root)).join('')}</select></label>
      <div class="st-au-when"><label><span>${esc(x.when)}</span><select name="every">${StudioAuto.EVERY.map((e) => opt(e, x.every[e], e === a.every)).join('')}</select></label>
        <label data-for="week"><span>&nbsp;</span><select name="day">${[1, 2, 3, 4, 5, 6, 0].map((d) => opt(d, x.days[d], d === a.day)).join('')}</select></label>
        <label data-for="at"><span>&nbsp;</span><input type="time" name="at" required value="${esc(a.at)}"></label>
        <label data-for="minutes"><span>${esc(x.min)}</span><input type="number" name="minutes" min="5" max="10080" value="${esc(a.minutes)}"></label></div>
      <label><span>${esc(x.chat)}</span><select name="same">${opt('1', x.same, a.same)}${opt('', x.fresh, !a.same)}</select></label>
      ${(a.kind || stAgentForNew()) === 'claude' ? `<label><span>${esc(x.llm)}</span><select name="llm">${[['', x.llmOwn], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']].map(([m, l]) => opt(m, l, m === (a.llm || ''))).join('')}</select></label>` : ''}
      <label><span>${esc(x.mode)}</span><select name="mode">${['ask', 'edits', 'plan'].map((m) => opt(m, x.modes[m], m === a.mode)).join('')}</select></label>
      <div class="st-ask-btns"><button class="st-btn pri">${esc(x.save)}</button><button type="button" class="st-btn" data-au="cancel">${esc(x.cancel)}</button></div></form>`;
  }
  function cardHtml(a) {
    const x = w(), b = (act, label) => `<button type="button" class="st-link-btn" data-au="${act}" data-id="${esc(a.id)}">${esc(label)}</button>`;
    const runs = (a.runs || []).slice(0, 5).map((r) => `<button type="button" class="st-ov-row" data-au="open" data-session="${esc(r.session || '')}"${r.session ? '' : ' disabled'}>${icon(r.state === 'failed' ? 'x' : 'clock', 13)}<span>${esc(when(r.at))}</span><small>${esc(x.st[r.state] || '')}</small></button>`).join('');
    return `<section class="st-au-card${a.on ? '' : ' off'}"><header><b>${esc(a.name)}</b><button type="button" class="st-au-sw" role="switch" aria-checked="${!!a.on}" aria-label="${esc(x.on)}" data-au="toggle" data-id="${esc(a.id)}"><i></i></button></header>
      <p>${esc(a.prompt.length > 200 ? `${a.prompt.slice(0, 199)}…` : a.prompt)}</p>
      <div class="st-au-meta">${esc(a.repo)} · ${esc(said(a))}${a.on && a.next ? ` · ${esc(x.next(when(a.next)))}` : ''}</div>
      <div class="st-au-acts">${b('run', x.run)}${b('edit', x.edit)}${b('del', x.del)}</div>
      ${runs ? `<h3>${esc(x.runs)}</h3>${runs}` : ''}</section>`;
  }
  function draw() {
    if (!A.el) return;
    const x = w(), list = load();
    const body = A.form ? formHtml(A.form) : `<p class="st-au-lead">${esc(x.lead)}</p><button type="button" class="st-btn pri" data-au="add">${icon('plus', 13)}<span>${esc(x.add)}</span></button><form class="st-au-say" data-au-say><input name="words" maxlength="2000" placeholder="${esc(x.words)}" aria-label="${esc(x.words)}" value="${esc(A.words)}"${A.making ? ' disabled' : ''}><button class="st-btn"${A.making ? ' disabled' : ''}>${esc(A.making ? x.making : x.make)}</button></form>${list.map(cardHtml).join('')}<p class="st-au-lead">${esc(x.note)}</p>`;
    A.el.innerHTML = `<div class="st-au-page"><button type="button" class="st-link-btn" data-au="${A.form ? 'cancel' : 'close'}">${icon('arrowLeft', 13)} ${esc(A.form ? x.title : x.back)}</button><h2>${esc(A.form ? (A.form.id ? x.edit : x.add) : x.title)}</h2>${body}</div>`;
    if (A.form) { fit(); A.el.querySelector(A.form.name ? '[name="prompt"]' : '[name="name"]').focus({ preventScroll: true }); }
  }
  // «Every morning at 9…» → the form, filled in: saved only by the person.
  async function say(words) {
    if (!words.trim() || A.making) return;
    A.words = words; A.making = true; draw();
    const empty = { id: '', name: '', prompt: words.trim(), root: S.project?.root, every: 'day', at: '09:00', day: 1, minutes: 60, same: true, mode: 'ask' };
    let got = null;
    try { got = StudioAuto.fromAnswer(await wb.studioSchedule(words.trim())); } catch {}
    A.making = false;
    if (!A.el) return;
    if (!got) toast(w().unclear); else A.words = '';
    A.form = { ...empty, ...got };
    draw();
  }
  // The fields its schedule has.
  function fit() {
    const f = A.el.querySelector('[data-au-form]'), every = f.every.value;
    for (const l of f.querySelectorAll('[data-for]')) { l.hidden = !(l.dataset.for === 'week' ? every === 'week' : l.dataset.for === 'minutes' ? every === 'minutes' : ['day', 'weekdays', 'week'].includes(every)); l.querySelector('input, select').disabled = l.hidden; }
  }
  function save(f) {
    const v = (n) => String(f[n]?.value ?? ''), list = load(), old = list.find((x) => x.id === A.form.id);
    const a = { ...(old || { id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, on: true, runs: [], kind: stAgentForNew() }), name: v('name').trim(), prompt: v('prompt').trim(), root: v('root'), repo: roots().get(v('root')) || basename(v('root')), every: v('every'), at: v('at') || '09:00', day: Number(v('day')) || 0, minutes: Math.max(5, Number(v('minutes')) || 60), same: !!v('same'), mode: v('mode'), llm: v('llm') };
    if (!a.name || !a.prompt || !a.root) return;
    // (Another folder or a new chat each time: the old chat isn't its own any more.)
    if (old && (old.root !== a.root || !a.same)) a.session = '';
    a.next = StudioAuto.nextRun(a, Date.now());
    store(old ? list.map((x) => (x.id === a.id ? a : x)) : [a, ...list]);
    A.form = null;
    draw();
  }
  async function act(b) {
    const x = w(), id = b.dataset.id, what = b.dataset.au;
    if (what === 'close') return window.stAutoClose();
    if (what === 'add') A.form = { id: '', name: '', prompt: '', root: S.project?.root, every: 'day', at: '09:00', day: 1, minutes: 60, same: true, mode: 'ask' };
    if (what === 'edit') A.form = load().find((a) => a.id === id) || null;
    if (what === 'cancel') A.form = null;
    if (what === 'toggle') change(id, (a) => { a.on = !a.on; a.next = a.on ? StudioAuto.nextRun(a, Date.now()) : 0; });
    if (what === 'del') { const a = load().find((y) => y.id === id); if (a && await confirmBox(x.delAsk(a.name), x.delText, x.delOk)) store(load().filter((y) => y.id !== id)); }
    if (what === 'run') { const a = load().find((y) => y.id === id); if (a && !A.running) { A.running = true; try { await run(a, false); } finally { A.running = false; } } }
    if (what === 'open') {
      const t = stTerms().find((y) => stSession(y) === b.dataset.session);
      const past = t ? null : (await stPastList()).find((e) => e.id === b.dataset.session || e.sessionId === b.dataset.session);
      if (!t && !past) return;
      window.stAutoClose();
      if (t) stOpenChat(t.id); else stPastOpen(past);
      return;
    }
    draw();
  }
  window.stAutoClose = () => { A.el?.remove(); A.el = null; A.form = null; };
  window.stAutoOpen = () => {
    window.stAutoClose();
    const el = document.createElement('div');
    el.id = 'st-autos';
    el.className = 'st-over';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', w().title);
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-au]'); if (b) act(b); });
    el.addEventListener('change', (e) => { if (e.target.name === 'every') fit(); });
    el.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.matches('[data-au-say]')) say(e.target.words.value); else save(e.target); });
    el.addEventListener('input', (e) => { if (e.target.name === 'words') A.words = e.target.value; });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (A.form) { A.form = null; draw(); } else window.stAutoClose(); } });
    A.el = el;
    $('.st-body', ST.el).appendChild(el);
    draw();
  };
  window.stAutoName = () => w().title;
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { A.touched = Date.now(); }, true);
  addEventListener('storage', (e) => { if (e.key === KEY && !A.form) draw(); });
  setInterval(() => { tick().catch(() => {}); }, 15000);
  window.stAutoTick = tick;
})();
