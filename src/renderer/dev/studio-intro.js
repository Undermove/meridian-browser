/* Meridian Studio — shows itself once: a small invitation by the Studio switch, then the introduction.
 *
 * The letters of the person's own console leave their places and gather into Studio's spark; it
 * opens as a practice Studio (drawn here: no agent runs, nothing is sent). Three beats show the
 * chats, the answer instead of the console and the changes; the last one the person does: a note on
 * a line. Esc or «Skip» ends it anywhere. With reduced motion the parts are just there.
 *
 * What was shown, when, and what the person did is kept (stShown).
 * Loads after studio.js; uses its globals.
 */
const STI_ID = 'studio-1.14';
const STI_WORDS = {
  ru: { title: 'Попробуй новую Студию', text: 'Консоль превращается в ответ, а правки открываются рядом.', show: 'Показать', later: 'Не сейчас', skip: 'Пропустить', next: 'Дальше', open: 'Открыть Студию', practice: 'Учебный чат: агент не запускается',
    beats: ['Слева все репозитории и чаты. Сразу видно, кто работает, а кто ждёт тебя', 'Вся консоль свернулась в одну строку. Осталось то, что ты хотел узнать', 'Правки открываются рядом с чатом', 'Теперь ты: щёлкни по зелёной строке'],
    noted: 'Готово. Замечание уйдёт агенту вместе со следующим сообщением', ask: 'Сделай взрыв больше', worked: 'Работал 45 с', ans: 'Взрыв теперь <b>в десять раз больше</b>.', files: 'Изменено файлов: 1', changes: 'Правки', site: 'Сайт', tree: 'Файлы', term: 'Терминал',
    chats: ['Сделай взрыв больше', 'Почини счёт на телефоне', 'Опубликуй новую страницу', 'Переведи на испанский'], ph: 'Например: ещё больше искр', add: 'Добавить к сообщению', say: 'Напиши, что сделать…', newChat: 'Новый чат' },
  en: { title: 'Try the new Studio', text: 'The console becomes an answer, with the changes right beside it.', show: 'Show me', later: 'Not now', skip: 'Skip', next: 'Next', open: 'Open Studio', practice: 'A practice chat: no agent runs',
    beats: ['Every repository and chat on the left. See who is working and who waits for you', 'The whole console folded into one line. What you wanted to know is left', 'The changes open beside the chat', 'Your turn: click the green line'],
    noted: 'Done. The note goes to the agent with your next message', ask: 'Make the explosion bigger', worked: 'Worked for 45s', ans: 'The explosion is <b>ten times bigger</b> now.', files: 'Files changed: 1', changes: 'Changes', site: 'Site', tree: 'Files', term: 'Terminal',
    chats: ['Make the explosion bigger', 'Fix the score on phones', 'Publish the new page', 'Translate to Spanish'], ph: 'For example: even more sparks', add: 'Add to the message', say: 'Say what to do…', newChat: 'New chat' },
  ko: { title: '새로운 스튜디오를 만나보세요', text: '콘솔이 답변으로 바뀌고, 변경 사항이 바로 옆에 열립니다.', show: '보여 주세요', later: '나중에', skip: '건너뛰기', next: '다음', open: '스튜디오 열기', practice: '연습용 채팅: 에이전트가 실행되지 않습니다',
    beats: ['왼쪽에 모든 저장소와 채팅이 있습니다. 누가 작업 중이고 누가 기다리는지 한눈에 보입니다', '콘솔 전체가 한 줄로 접혔습니다. 알고 싶었던 답만 남습니다', '변경 사항이 채팅 옆에 열립니다', '이제 직접 해 보세요. 초록색 줄을 클릭하세요'],
    noted: '완료되었습니다. 메모는 다음 메시지와 함께 에이전트에게 전달됩니다', ask: '폭발을 더 크게 만들어 줘', worked: '45초 동안 작업함', ans: '폭발이 이제 <b>열 배 더 큽니다</b>.', files: '변경된 파일: 1개', changes: '변경 사항', site: '사이트', tree: '파일', term: '터미널',
    chats: ['폭발을 더 크게 만들어 줘', '휴대전화 점수 수정', '새 페이지 게시', '스페인어로 번역'], ph: '예: 불꽃을 더 많이', add: '메시지에 추가', say: '할 일을 입력하세요…', newChat: '새 채팅' },
};
const stiw = () => STI_WORDS[ST.lang] || STI_WORDS.en;
const STI_SPARK = 'M16 2l4 10 10 4-10 4-4 10-4-10L2 16l10-4z';
const STI_CONSOLE = ['● Read(src/game.js)', '  ⎿  Read 214 lines', '● Bash(npm test -- --watch=false)', '  ⎿  PASS  tests/physics.test.js (1.204 s)', '     Tests: 41 passed, 41 total', '✻ Thinking… (12s · ↑ 3.1k tokens · esc to interrupt)', '● Update(src/game.js)', '  ⎿  Updated src/game.js with 1 addition and 1 removal', '       2 -   spawn(12);', '       2 +   spawn(120);', '● Bash(git diff --stat && node build.mjs --minify)', '     dist/app.3f9c1.js  184.2 kB │ gzip: 58.71 kB'];

// ---------------------------------------------------------------- what was shown

// (Kept by the browser, shown_log.h: the sidebar's own card counts the same introduction.)
function stShownAll() { return Array.isArray(ST.info?.shown) ? ST.info.shown : []; }
function stShown(id, did) {
  if (ST.info) ST.info.shown = [...stShownAll(), { id, did, at: Date.now() }];
  wb.studioShown(id, did).catch(() => {});
}

// ---------------------------------------------------------------- motion

const stiCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const stiRange = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
const stiInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const stiOut = (t) => 1 - (1 - t) ** 3;

// Text on a canvas whose letters can fly into one point. Each letter is drawn once and stamped.
function stiLetters(canvas, w, h, lines, { font = 13, row = 20, x = 22, y = 30, cx = w / 2, cy = h * 0.44, spread = 0.75 } = {}) {
  const D = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * D); canvas.height = Math.round(h * D);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  const g = canvas.getContext('2d');
  g.scale(D, D);
  const face = `${font}px ui-monospace, Menlo, Consolas, monospace`;
  g.font = face;
  const cw = g.measureText('m').width;
  const stamps = new Map();
  const stamp = (ch, color) => {
    const key = ch + color;
    let s = stamps.get(key);
    if (!s) {
      s = document.createElement('canvas');
      s.width = Math.ceil(font * 2 * D); s.height = Math.ceil(font * 2 * D);
      const c = s.getContext('2d'); c.scale(D, D); c.font = face; c.fillStyle = color; c.fillText(ch, font * 0.4, font * 1.4);
      stamps.set(key, s);
    }
    return s;
  };
  const R = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const all = [];
  lines.forEach((line, r) => [...line].forEach((ch, i) => {
    const px = x + i * cw, py = y + r * row;
    if (!ch.trim() || px > w || py > h + row) return;
    const d = Math.hypot(px - cx, py - cy);
    all.push({ ch, d, a: Math.atan2(py - cy, px - cx), s: d / R * spread + Math.random() * 0.12, c: '●✻⎿'.includes(ch) ? '#ff9d6b' : '#a9b0bd' });
  }));
  // (No more than a computer draws with ease; the rest of a very full screen is thinned evenly.)
  const every = Math.ceil(all.length / 3600);
  const list = every > 1 ? all.filter((_, i) => i % every === 0) : all;
  return (t) => {  // seconds since the letters let go
    g.clearRect(0, 0, w, h);
    for (const q of list) {
      const p = stiInOut(stiRange(t, q.s, q.s + 0.75));
      if (p >= 1) continue;
      const d = q.d * (1 - p), a = q.a + p * p * 2.6;
      g.drawImage(stamp(q.ch, p > 0.5 ? '#a9abff' : q.c), cx + Math.cos(a) * d - font * 0.4, cy + Math.sin(a) * d - font * 1.4, font * 2, font * 2);
    }
  };
}

// The person's own console, as it is on screen; an example when there is none.
function stiConsoleLines(rows) {
  let own = [];
  try { const t = stCurrent() || stTerms()[0]; if (t) own = String(stScreen(t, rows) || '').split('\n'); } catch {}
  while (own.length && !own[0].trim()) own.shift();
  if (own.join('').replace(/\s/g, '').length < 200) own = [];
  return Array.from({ length: rows }, (_, i) => (own.length ? own[i % own.length] : STI_CONSOLE[i % STI_CONSOLE.length].padEnd(66) + STI_CONSOLE[(i * 5 + 3) % STI_CONSOLE.length]));
}

// ---------------------------------------------------------------- the invitation

const STI = { card: null, el: null, stop: null, beat: -1, timer: 0 };

function stiInvite() {
  if (STI.card || STI.el || !$('#st-switch-dock')) return;
  const w = stiw();
  const card = document.createElement('section');
  card.className = 'sti-card';
  card.setAttribute('aria-label', w.title);
  card.innerHTML = `<div class="sti-scene" aria-hidden="true"><canvas></canvas><div class="sti-mini"><i class="l"></i><i class="c"><b></b><b></b><b></b></i><i class="p"><b></b><b class="d"></b><b class="a"></b><b></b></i></div><svg viewBox="0 0 32 32"><path d="${STI_SPARK}"/></svg></div>
    <h3>${esc(w.title)}</h3><p>${esc(w.text)}</p><div class="sti-acts"><button type="button" class="st-btn pri" data-sti="show">${esc(w.show)}</button><button type="button" class="st-btn ghost" data-sti="later">${esc(w.later)}</button></div>`;
  document.body.appendChild(card);
  STI.card = card;
  stShown(STI_ID, 'invited');
  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sti]');
    if (!b) return;
    stiCardEnd();
    if (b.dataset.sti === 'show') stiPlay(); else stShown(STI_ID, 'later');
  });
  const mini = card.querySelector('.sti-mini'), spark = card.querySelector('svg');
  if (stiCalm()) { card.classList.add('calm'); return; }
  const lines = Array.from({ length: 16 }, (_, i) => STI_CONSOLE[i % STI_CONSOLE.length]);
  const draw = stiLetters(card.querySelector('canvas'), 288, 150, lines, { font: 7, row: 10, x: 10, y: 13, cy: 75 });
  let t0 = 0, raf = 0;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (document.hidden) return;
    t0 ||= now;
    const t = ((now - t0) / 1000) % 6;
    draw(t - 0.9);
    stiSpark(spark, t, 0.9, 2.3);
    const r = stiOut(stiRange(t, 2.35, 2.9)) * (1 - stiInOut(stiRange(t, 5.5, 5.95)));
    mini.style.clipPath = `circle(${r * 175}px at 50% 50%)`;
    mini.classList.toggle('in', t > 2.4 && t < 5.6);
  };
  raf = requestAnimationFrame(tick);
  STI.stop = () => cancelAnimationFrame(raf);
}
function stiCardEnd() { STI.stop?.(); STI.stop = null; STI.card?.remove(); STI.card = null; }

// The spark: grows as the letters reach it, tightens, then bursts at `to`.
function stiSpark(el, t, from, to) {
  const s = stiRange(t, from, to - 0.1), b = stiRange(t, to, to + 0.3);
  el.style.opacity = s > 0 ? 1 - b : 0;
  el.style.transform = `rotate(${t * 90}deg) scale(${(s * 1.5 + Math.sin(t * 22) * 0.08 * s) * (1 - stiRange(t, to - 0.12, to) * 0.6) * (1 + b * 14)})`;
}

// ---------------------------------------------------------------- the introduction

function stiHtml() {
  const w = stiw();
  const row = (n, dot, on) => `<div class="sti-row${on ? ' on' : ''}"><i style="background:${dot}"></i><span>${esc(n)}</span></div>`;
  const line = (n, code, k = '') => `<button type="button" class="${k}"${k === 'A' ? ' data-sti="line"' : ' tabindex="-1"'}><span>${n}</span><span>${esc(code)}</span></button>`;
  return `<canvas aria-hidden="true"></canvas><div class="sti-studio">
    <div class="sti-list" data-part="0"><div class="sti-new">${icon('plus', 14)}${esc(w.newChat)}</div><h4>orbit-game</h4>${row(w.chats[0], 'var(--st-acc)', true)}${row(w.chats[1], 'transparent')}<h4>landing</h4>${row(w.chats[2], '#e8890c')}${row(w.chats[3], '#2f8fff')}</div>
    <div class="sti-chat"><small class="sti-practice">${esc(w.practice)}</small><p class="sti-user">${esc(w.ask)}</p><div class="sti-worked" data-part="1">${esc(w.worked)} ${icon('chevronRight', 12)}</div><p class="sti-ans" data-part="1">${w.ans}</p><div class="sti-files" data-part="1">${esc(w.files)} <span class="st-add">+1</span> <span class="st-del">−1</span></div><div class="sti-say"><span class="sti-chip" hidden></span><span>${esc(w.say)}</span></div></div>
    <div class="sti-panel" data-part="2"><header><b>${esc(w.changes)}</b><span>${esc(w.site)}</span><span>${esc(w.tree)}</span><span>${esc(w.term)}</span></header><h5>game.js</h5><div class="st-dl">${line(1, 'function explode() {')}${line(2, '  spawn(12);', 'D')}${line(2, '  spawn(120);', 'A')}<form class="sti-note" hidden><textarea aria-label="${esc(w.ph)}" placeholder="${esc(w.ph)}"></textarea><button type="submit" class="st-btn pri">${esc(w.add)}</button></form>${line(3, '  shake();')}${line(4, '}')}</div></div></div>
    <svg class="sti-spark" viewBox="0 0 32 32" aria-hidden="true"><path d="${STI_SPARK}"/></svg>
    <div class="sti-bar"><p aria-live="polite"></p><button type="button" class="st-btn pri" data-sti="next">${esc(w.next)}</button><button type="button" class="st-btn ghost" data-sti="skip">${esc(w.skip)}</button></div>`;
}

function stiPlay() {
  if (STI.el) return;
  stiCardEnd();
  const back = document.activeElement;
  const el = document.createElement('div');
  el.id = 'st-intro';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', stiw().title);
  el.innerHTML = stiHtml();
  document.body.appendChild(el);
  Object.assign(STI, { el, beat: -1, back });
  el.addEventListener('click', stiClick);
  el.addEventListener('submit', stiNote);
  el.addEventListener('keydown', stiKeys);
  const studio = el.querySelector('.sti-studio'), spark = el.querySelector('.sti-spark');
  if (stiCalm()) { el.classList.add('calm', 'open'); stiBeat(0); return; }
  const w = innerWidth, h = innerHeight;
  const draw = stiLetters(el.querySelector('canvas'), w, h, stiConsoleLines(Math.ceil(h / 20)));
  let t0 = 0, raf = 0;
  const tick = (now) => {
    t0 ||= now;
    const t = (now - t0) / 1000;
    draw(t - 0.5);
    stiSpark(spark, t, 0.6, 1.95);
    studio.style.clipPath = `circle(${stiOut(stiRange(t, 2, 2.6)) * 1.15 * Math.hypot(w / 2, h * 0.56)}px at 50% 44%)`;
    if (t < 2.7) { raf = requestAnimationFrame(tick); return; }
    studio.style.clipPath = '';
    el.classList.add('open');
    stiBeat(0);
  };
  raf = requestAnimationFrame(tick);
  STI.stop = () => cancelAnimationFrame(raf);
  el.querySelector('[data-sti="skip"]').focus({ preventScroll: true });
}

// 0 the chats, 1 the answer, 2 the changes, 3 the person's turn, 4 done.
function stiBeat(n) {
  const el = STI.el;
  if (!el) return;
  clearTimeout(STI.timer);
  STI.beat = n;
  const w = stiw();
  el.dataset.beat = String(n);
  for (const p of el.querySelectorAll('[data-part]')) p.classList.toggle('in', Number(p.dataset.part) <= n);
  el.querySelector('.sti-bar p').textContent = n > 3 ? w.noted : w.beats[n];
  const next = el.querySelector('[data-sti="next"]');
  next.textContent = n > 2 ? w.open : w.next;
  next.classList.toggle('pri', n !== 3);
  if (n < 3) next.focus({ preventScroll: true });
  if (n < 3 && !stiCalm()) STI.timer = setTimeout(() => stiBeat(n + 1), 4200);
}

function stiClick(e) {
  const b = e.target.closest('[data-sti]');
  if (!b) return;
  if (b.dataset.sti === 'skip') stiEnd('skipped');
  else if (b.dataset.sti === 'next') { if (STI.beat > 2) stiEnd(STI.beat > 3 ? 'done' : 'opened', true); else if (STI.beat >= 0) stiBeat(STI.beat + 1); }
  else if (b.dataset.sti === 'line' && STI.beat >= 2 && STI.beat < 4) {
    stiBeat(3);
    const f = STI.el.querySelector('.sti-note');
    f.hidden = false;
    f.querySelector('textarea').focus({ preventScroll: true });
  }
}
// The note leaves the line and lands in the message.
function stiNote(e) {
  e.preventDefault();
  const f = e.target, chip = STI.el.querySelector('.sti-chip');
  const from = f.getBoundingClientRect();
  chip.textContent = `game.js:2 · ${f.querySelector('textarea').value.trim() || f.querySelector('textarea').placeholder}`;
  chip.hidden = false;
  f.hidden = true;
  const to = chip.getBoundingClientRect();
  if (!stiCalm()) {
    const dx = from.left - to.left, dy = from.top - to.top;
    chip.animate([{ transform: `translate(${dx}px, ${dy}px) scale(1.25) rotate(3deg)` }, { transform: `translate(${dx * 0.45}px, ${Math.min(dy, 0) * 0.5 - 110}px) scale(1.12) rotate(-6deg)`, offset: 0.5 }, { transform: 'translate(0, 0) scale(0.94)', offset: 0.88 }, { transform: 'none' }], { duration: 760, easing: 'cubic-bezier(.3,.1,.3,1)' });
  }
  stiBeat(4);
  STI.el.querySelector('[data-sti="next"]').focus({ preventScroll: true });
}
function stiKeys(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stiEnd('skipped'); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('.sti-note textarea')) { e.preventDefault(); e.target.form.requestSubmit(); return; }
  if (e.key !== 'Tab') { e.stopPropagation(); return; }
  const all = [...STI.el.querySelectorAll('button:not([tabindex="-1"]), textarea')].filter((x) => x.getClientRects().length);
  const i = all.indexOf(document.activeElement);
  e.preventDefault();
  all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
}
function stiEnd(did, open = false) {
  const el = STI.el;
  if (!el) return;
  STI.stop?.();
  clearTimeout(STI.timer);
  stShown(STI_ID, did);
  STI.el = STI.stop = null;
  if (open) stShow('studio'); else STI.back?.focus?.({ preventScroll: true });
  if (stiCalm()) { el.remove(); return; }
  el.classList.add('gone');
  setTimeout(() => el.remove(), 260);
}

// Once, when the page has settled and nothing else is asking.
function stiSoon() {
  if (!ST.on) return;
  // From the sidebar's card: straight in.
  const url = new URL(location.href);
  if (url.searchParams.get('intro') === 'play') {
    url.searchParams.delete('intro');
    history.replaceState(null, '', url);
    stiPlay();
    return;
  }
  if (ST.info?.intro === false || stShownAll().some((x) => x.id === STI_ID && x.did !== 'sidebar')) return;
  const quiet = () => !document.hidden && !document.querySelector('#modal-overlay:not([hidden]), #popover:not([hidden]), .st-viewer');
  const wait = setInterval(() => { if (quiet()) { clearInterval(wait); stiInvite(); } }, 1500);
}
