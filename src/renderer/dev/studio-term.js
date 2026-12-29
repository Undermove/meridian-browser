/* Meridian Studio — terminals in the panel: the agent's own screen (as text), and the person's shells,
 * working ones, one or two at a time. They are the Workbench's terminals: shown here, their place in the
 * Workbench is empty until Studio is left, and nothing in them is started again.
 */
/* global ST, STP, S, $, esc, icon, stCurrent, stRepoName, reposOf, launch, activateTerm, killTerm, termName, syncPtySize, copyOf, stRender */
const STT_WORDS = {
  ru: { agent: 'Агент', add: 'Новый терминал', split: 'Терминал рядом', close: 'Закрыть терминал' },
  en: { agent: 'Agent', add: 'New terminal', split: 'A terminal beside', close: 'Close the terminal' },
  ko: { agent: '에이전트', add: '새 터미널', split: '옆에 터미널', close: '터미널 닫기' },
};
const sttw = () => STT_WORDS[ST.lang] || STT_WORDS.en;
const STT = { picked: new Map(), placed: [], busy: false };

const sttRoot = (t) => (t ? reposOf(t) : S.project?.root || '');
const sttShells = (t) => S.terms.filter((x) => x.kind === 'shell' && !x.closed && reposOf(x) === sttRoot(t));
// The shells on screen for this repository (none: the agent's own screen).
const sttPicked = (t) => (STT.picked.get(sttRoot(t)) || []).map((id) => sttShells(t).find((x) => x.id === id)).filter(Boolean);
function sttPick(t, ids, focus) {
  STT.picked.set(sttRoot(t), ids.slice(-2));
  stRender();
  if (focus) requestAnimationFrame(() => STT.placed.at(-1)?.xterm.focus());
}
const stTermHtml = () => '<div class="st-pt" id="st-pt" hidden><div class="st-pt-tabs" id="st-pt-tabs"></div><div class="st-pt-host" id="st-pt-host"></div></div>';

// Every redraw of the panel: the tabs, and the shells moved in or back out. True: shells are shown.
function stTermRender(t) {
  const w = sttw(), here = STP.tab === 'term' && ST.view === 'studio', shown = here ? sttPicked(t) : [];
  const box = $('#st-pt'), tabs = $('#st-pt-tabs');
  box.hidden = !here;
  box.classList.toggle('shells', !!shown.length);
  if (here) {
    const html = `<button type="button" data-stt="agent" class="${shown.length ? '' : 'on'}">${esc(w.agent)}</button>`
      + sttShells(t).map((x) => `<span class="st-pt-tab${shown.includes(x) ? ' on' : ''}"><button type="button" data-stt="${esc(x.id)}">${esc(termName(x))}</button><button type="button" class="st-pt-x" data-stt-close="${esc(x.id)}" title="${esc(w.close)}" aria-label="${esc(w.close)}">${icon('x', 11)}</button></span>`).join('')
      + `<button type="button" class="st-link" data-stt-add title="${esc(w.add)}" aria-label="${esc(w.add)}">${icon('plus', 14)}</button>${shown.length === 1 ? `<button type="button" class="st-link" data-stt-split title="${esc(w.split)}" aria-label="${esc(w.split)}">${icon('split', 14)}</button>` : ''}`;
    if (tabs.dataset.html !== html) { tabs.innerHTML = html; tabs.dataset.html = html; }
  }
  sttPlace(shown);
  return !!shown.length;
}
function sttPlace(shown) {
  if (shown.length === STT.placed.length && shown.every((x, i) => x === STT.placed[i] && x.el.isConnected)) return;
  for (const x of STT.placed) if (!shown.includes(x) && !x.closed) $('#term-host').appendChild(x.el);
  for (const x of shown) $('#st-pt-host').appendChild(x.el);
  $('#st-pt-host').classList.toggle('two', shown.length > 1);
  STT.placed = shown;
  requestAnimationFrame(sttFit);
}
function sttFit() {
  for (const x of STT.placed) if (!x.closed && x.el.offsetWidth) { try { x.fit.fit(); } catch {} syncPtySize(x); }
}
async function sttNew(beside) {
  if (STT.busy) return;
  STT.busy = true;
  const t = stCurrent(), was = S.activeTerm, now = beside ? sttPicked(t).map((x) => x.id) : [];
  try {
    const x = await launch('shell', copyOf(t || {}) ? { copy: copyOf(t).slug } : {});
    if (!x) return;
    // (The Workbench keeps the terminal it had in front.)
    if (was && S.terms.includes(was)) activateTerm(was);
    sttPick(t, [...now, x.id], true);
  } finally { STT.busy = false; }
}
function stTermBuild(el) {
  $('#st-pt', el).addEventListener('click', (e) => {
    const t = stCurrent(), id = e.target.closest('[data-stt]')?.dataset.stt, close = e.target.closest('[data-stt-close]')?.dataset.sttClose;
    if (close) { const x = S.terms.find((y) => y.id === close); if (x) { sttPlace(STT.placed.filter((y) => y !== x)); Promise.resolve(killTerm(x)).then(() => stRender()); } }
    else if (id === 'agent') sttPick(t, []);
    else if (id) sttPick(t, [id], true);
    else if (e.target.closest('[data-stt-add]')) sttNew(false);
    else if (e.target.closest('[data-stt-split]')) sttNew(true);
  });
  // (Keys typed in a shell are the shell's: Studio's own shortcuts leave plain keys alone there.)
  new ResizeObserver(() => sttFit()).observe($('#st-pt-host', el));
  window.addEventListener('studio-hidden', () => sttPlace([]));
}
