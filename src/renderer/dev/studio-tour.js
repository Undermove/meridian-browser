/* Meridian Studio — the site beside Studio and what is done with it without a prompt:
 *
 *   the dock (Ткни и скажи · Инструменты · Было / Стало · undo · open in a tab) and the tour
 *   «Проведите меня по Студии» (the person presses the real buttons; a coach mark shows which).
 *
 * A site can be beside Studio before there is a task (the tour, or words): ST.side holds it then
 * (the same shape as a task's state), and the first message to Claude makes it a task.
 * Loads after studio.js; uses its globals. Our own words may hold <b>; anything else goes through esc().
 */

if (typeof ICON_PATHS === 'object' && !ICON_PATHS.mobile) {
  ICON_PATHS.mobile = '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>';
}

// ---------------------------------------------------------------- the site's context

function stSideNew(site = '') {
  ST.side = { id: 'side', site, boost: null, siteOpened: false, notes: [], side: true };
  return ST.side;
}
// The current task's state, else the site Studio holds without a task (tour, words).
function stCtx() {
  const t = stCurrent();
  if (t) return { t, k: stTask(t) };
  return ST.side ? { t: null, k: ST.side } : null;
}
function stSideDrop() {
  if (ST.tour) stTourEnd();
  ST.side = null;
  ST.toolsOpen = false;
}
// A task just started while a site was beside Studio without one: the site, its look, the chat
// notes and the tour go with it.
function stAdoptSide(t) {
  const s = ST.side;
  if (!s) return;
  const k = stTask(t);
  if (!k.site && s.site) { k.site = s.site; k.siteOpened = s.siteOpened; }
  if (!k.boost && s.boost) k.boost = s.boost;
  k.notes = [...(s.notes || []).map((n) => ({ ...n, after: 0 })), ...(k.notes || [])];
  if (ST.sideSaid) { stSaid(k, ST.sideSaid.full, ST.sideSaid.shown); ST.sideSaid = null; }
  if (ST.tour) ST.tour.taskId = t.id;
  ST.side = null;
}
const stTourK = () => {
  if (!ST.tour) return null;
  if (ST.tour.taskId) { const t = stTerms().find((x) => x.id === ST.tour.taskId); return t ? stTask(t) : null; }
  return ST.side;
};

// ---------------------------------------------------------------- notes: Studio's own lines in the chat

function stNote(k, note) {
  if (!k) return null;
  k.notes = k.notes || [];
  note.id = note.id || `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  note.after = k.model ? k.model.turns.length : 0;
  k.notes.push(note);
  stRender();
  return note;
}
// Only the last note offers buttons (older choices are history).
function stNoteDropActs(k) { for (const n of k?.notes || []) if (n.acts) n.acts = null; }

function stNoteHtml(n) {
  const w = STW();
  const key = `n${esc(n.id)}`;
  if (n.k === 'u') return `<div class="st-msg-user" data-key="${key}">${esc(n.text)}</div>`;
  if (n.k === 'steps') {
    const len = n.steps.length;
    const fill = len > 1 ? Math.round((Math.max(0, n.at - 0.5) / (len - 1)) * 100) : 0;
    return `<div class="st-steps st-thread" style="--fill:${Math.min(100, Math.max(0, fill))}%" data-key="${key}">${n.steps.map((s, si) => {
      const state = si < n.at ? 'ok' : si === n.at && !n.failed ? 'running' : si === n.at ? 'error' : 'waiting';
      const knot = state === 'ok' ? icon('check', 12) : state === 'error' ? icon('x', 12) : icon(si ? 'sparkles' : 'wand', 12);
      return `<div class="st-step ${state}" data-state="${state}"><span class="st-si">${knot}</span><span class="st-st${state === 'running' ? ' st-shimmer' : ''}">${esc(s)}</span></div>`;
    }).join('')}</div>`;
  }
  const hint = n.hint ? `<span class="st-tour-alt">${icon('chat', 12)}<span>${esc(w.tour.hint)} «${esc(n.hint)}»</span></span>` : '';
  const form = n.form ? `<form class="st-tour-url" data-note-form="${esc(n.form)}">${icon('globe', 14)}<input class="st-tour-in" id="st-tour-url" type="text" inputmode="url" placeholder="${esc(w.tour.addr)}" aria-label="${esc(w.tour.addr)}"><button type="submit" class="st-btn">${esc(w.tour.go)}</button></form>` : '';
  const acts = n.acts?.length ? `<div class="st-ask-btns st-note-acts">${n.acts.map((a) => `<button type="button" class="st-btn${a.pri ? ' pri' : ''}${a.ghost ? ' ghost' : ''}" data-note-act="${esc(a.a)}"${a.d !== undefined ? ` data-d="${esc(a.d)}"` : ''}>${a.icon ? icon(a.icon, 12) : ''}${esc(a.t)}</button>`).join('')}</div>` : '';
  return `<div class="st-note-c" data-key="${key}"><div class="st-say"><p>${n.html}</p>${hint}</div>${form}${acts}</div>`;
}
function stNotesHtml(notes) {
  let who = false;
  return (notes || []).map((n) => {
    let head = '';
    if (n.k === 'c' && !who) head = `<div class="st-who"><span class="st-av">${icon('sparkles', 12)}</span>${esc(STW().claude)}</div>`;
    who = n.k === 'c' || n.k === 'steps';
    return head + stNoteHtml(n);
  }).join('');
}
// The feed of a site without a task.
function stSideFeedHtml() {
  return stNotesHtml(ST.side?.notes) || `<div class="st-hello"><h2>${STW().helloTitle}</h2><p>${esc(STW().emptyHint)}</p>${stShelfMiniHtml()}</div>`;
}

function stOnNoteAct(e) {
  const f = e.target.closest('[data-note-form]');
  if (f && e.type === 'submit') {
    e.preventDefault();
    const v = f.querySelector('input')?.value || '';
    if (f.dataset.noteForm === 'tour-url') stTourPickUrl(v);
    return true;
  }
  const b = e.target.closest('[data-note-act]');
  if (!b) return false;
  const a = b.dataset.noteAct;
  const d = b.dataset.d || '';
  const c = stCtx();
  if (a === 'tour-start') { stNoteDropActs(c?.k); stTourStart(); }
  else if (a === 'tour-later') { if (c?.k) c.k.notes = (c.k.notes || []).filter((n) => !n.offer); stTourDone(); toast(STW().tour.laterToast); stRender(); }
  else if (a === 'tour-site') stTourPickUrl(d);
  else if (a === 'tour-skip') stTourSkip();
  else if (a === 'tour-end') stTourFinish();
  else if (a === 'tour-try') { stNoteDropActs(c?.k); $('#st-input').value = d; stSubmit(); }
  else if (a === 'settings-ai') wb.toHost({ type: 'settings-ai' });
  else if (a === 'brand-replace' || a === 'brand-keep') {
    const k = ST.brandPending || c?.k;
    ST.brandPending = null;
    stNoteDropActs(c?.k);
    if (a === 'brand-replace') stBrandFromSite(k, k?.siteOpened, true).then((ok) => { if (ok) stTourOn('brand-saved'); });
    else stRender();
  }
  return true;
}

// ---------------------------------------------------------------- the dock

function stDockHtml(k) {
  const w = STW();
  const d = w.dock;
  const b = k.boost;
  const changed = !!b?.changed && !b.undone;
  const btn = (rb, label, ic, on, title, extra = '') => `<button type="button" class="st-dbtn${on ? ' on' : ''}" data-rb="${rb}" title="${esc(title || label)}"${extra}>${ic}<span>${esc(label)}</span></button>`;
  const tools = ST.toolsOpen ? `<div class="st-dock-tools" role="group">${['contrast', 'system', 'lens', 'phone'].map((x) => `<button type="button" class="st-dbtn sm" data-rb="tool" data-tool="${x}">${esc(d[x])}</button>`).join('')}${ST.systemShown ? `<button type="button" class="st-dbtn sm pri" data-rb="savebrand">${icon('palette', 12)}<span>${esc(d.saveBrand)}</span></button>` : ''}</div>` : '';
  return `${tools}<div class="st-dock-row">
    ${btn('point', w.point, stCursorIcon(), !!ST.pointing, w.pointTitle)}
    ${btn('tools', d.tools, icon('search', 13), !!ST.toolsOpen, d.toolsTitle)}
    ${changed ? btn('ba', d.ba, icon('layers', 13), b.showing === 'before', d.baTitle) : ''}
    ${changed ? `<button type="button" class="st-dbtn ic" data-rb="undo" title="${esc(w.undoTitle)}" aria-label="${esc(w.undo)}">${stUndoIcon()}</button>` : ''}
    <span class="st-dock-vr" aria-hidden="true"></span>
    ${k.siteOpened ? `<button type="button" class="st-dbtn ic" data-rb="site" title="${esc(d.inTab)}" aria-label="${esc(d.inTab)}">${icon('external', 13)}</button>`
    // (Known, not beside Studio yet, or beside is still the task's last place: never opened by itself, owner 04.12.)
    : btn('site', w.siteShow, icon('external', 13), false, w.siteShow)}
    <button type="button" class="st-dbtn ic" data-rb="close" title="${esc(d.closeTitle)}" aria-label="${esc(d.close)}">${icon('x', 13)}</button></div>`;
}

// The site beside Studio, open (it may have been closed): true when it is.
async function stEnsureSite(k) {
  if (!k?.site) return false;
  let site = await wb.studioPoint('site').catch(() => null);
  if (site?.open) return true;
  stOpenSite(k);
  for (let i = 0; i < 60 && !site?.open; i++) { await stSleep(150); site = await wb.studioPoint('site').catch(() => null); }
  return !!site?.open;
}

// The folded dock (the site was removed): one button brings the site and its dock back.
function stDockFoldedHtml(k) {
  const d = STW().dock;
  return `<div class="st-dock-row"><button type="button" class="st-dbtn st-dock-unfold" data-rb="reopen" title="${esc(d.unfoldTitle)}">${icon('search', 13)}<span>${esc(d.unfold)}</span></button></div>`;
}
function stDockUnfold() {
  const c = stCtx();
  const k = c?.k;
  if (!k || k.site || !k.lastSite) return false;
  k.site = k.lastSite;
  stOpenSite(k);
  stRender();
  return true;
}

async function stDockAct(a, el) {
  if (a === 'reopen') return stDockUnfold();
  const c = stCtx();
  if (!c?.k?.site) { toast(STW().dock.needSite); return; }
  const k = c.k;
  if (a === 'close') return stSiteClose(c.k);
  if (a === 'point') { await stPoint(!ST.pointing); if (ST.pointing) stTourOn('point-on'); return; }
  if (a === 'tools') { ST.toolsOpen = !ST.toolsOpen; stRender(); if (ST.toolsOpen) stTourOn('tools-on'); return; }
  if (a === 'tool') return stToolRun(c, el?.dataset.tool || '');
  if (a === 'savebrand') { if (await stBrandFromSite(k, k.siteOpened)) stTourOn('brand-saved'); return; }
  if (a === 'ba') {
    const b = k.boost;
    if (!b) return;
    try {
      if (b.showing !== 'before') { b.after = await wb.studioBoost('get', b.host); await wb.studioBoost('restore', b.host, b.before); b.showing = 'before'; stTourOn('ba'); }
      else if (b.after) { await wb.studioBoost('restore', b.host, b.after); b.showing = 'after'; }
    } catch (err) { toast(err.message); }
    stRender();
  }
}

// ---------------------------------------------------------------- tools (the designer toolkit, no AI)

async function stToolRun(c, tool) {
  if (!['contrast', 'system', 'lens', 'phone', 'shot'].includes(tool)) return false;
  if (!(await stEnsureSite(c.k))) { toast(STW().pointNoSite); return false; }
  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) {
    if (i) await stSleep(250);
    ok = await wb.studioDemo('tool', tool).catch(() => false);
  }
  if (!ok) { toast(STW().dock.toolFailed); return false; }
  // (The phone opens the same page as beside Studio, Boosts and all.)
  if (tool === 'phone') toast(STW().dock.phoneOriginal);
  if (tool === 'system') { ST.systemShown = true; stRender(); }
  if (tool === 'contrast') {
    // How many texts are hard to read (the page counts; an older page doesn't: null).
    let n = null;
    try { const r = await wb.studioPoint('brand', { op: 'contrast' }); n = Number.isFinite(+r?.bad) ? +r.bad : Number.isFinite(+r) ? +r : null; } catch {}
    stTourOn('contrast', n);
  }
  if (tool === 'system') stTourOn('system');
  return true;
}

// ---------------------------------------------------------------- words in the chat

// Studio is a chat with Claude: every message goes to Claude. Only the tour's own question (which
// site to try on) is answered here (true), and saying something about the page goes on with the tour.
async function stWords(text) {
  if (ST.tour?.step === 'point') stTourOn('said');
  if (ST.tour?.step === 'site') {
    const it = StudioWords.intent(text, ST.lang);
    const site = it?.site || StudioWords.sitesIn(text, ST.lang)[0];
    if (site) { $('#st-input').value = ''; stTourPickUrl(site.url); return true; }
  }
  return false;
}

// ---------------------------------------------------------------- coach mark

const ST_COACH = {
  sel: '', label: '', tip: null, timer: 0,
  show(sel, label) {
    this.sel = sel || '';
    this.label = label || '';
    if (!this.sel) return this.hide();
    if (!this.tip) { this.tip = document.createElement('div'); this.tip.className = 'st-coach-tip'; this.tip.style.background = getComputedStyle(ST.el || document.body).getPropertyValue('--st-acc') || '#5b55d6'; this.tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(this.tip); }
    clearInterval(this.timer);
    this.timer = setInterval(() => this.place(), 300);
    this.place();
  },
  hide() {
    this.sel = '';
    clearInterval(this.timer);
    for (const x of document.querySelectorAll('.st-coach')) x.classList.remove('st-coach');
    if (this.tip) this.tip.hidden = true;
  },
  place() {
    const el = this.sel ? document.querySelector(this.sel) : null;
    for (const x of document.querySelectorAll('.st-coach')) if (x !== el) x.classList.remove('st-coach');
    if (!el || !el.offsetParent || ST.view !== 'studio') { if (this.tip) this.tip.hidden = true; return; }
    el.classList.add('st-coach');
    const r = el.getBoundingClientRect();
    const tip = this.tip;
    tip.hidden = !this.label;
    tip.textContent = this.label;
    const below = r.top < 60;
    tip.classList.toggle('below', below);
    tip.style.left = `${Math.max(70, Math.min(innerWidth - 70, r.left + r.width / 2))}px`;
    tip.style.top = `${below ? r.bottom + 12 : r.top - 12}px`;
  },
};

// ---------------------------------------------------------------- the tour

function stTourWanted() {
  try { if (localStorage.getItem('wb.studioTourDone') === '1') return false; } catch {}
  return ST.info?.chosen === true && ['designer', 'manager'].includes(ST.persona) && !stTerms().length;
}
function stTourDone() { try { localStorage.setItem('wb.studioTourDone', '1'); } catch {} }

// Once, after «Кто вы?» (designers and managers): an offer in the chat.
function stTourOffer() {
  if (!stTourWanted() || ST.side || ST.current) return;
  const w = STW().tour;
  const k = stSideNew();
  stNote(k, { k: 'c', offer: true, html: esc(w.offer), acts: [{ t: w.show, a: 'tour-start', pri: true }, { t: w.later, a: 'tour-later', ghost: true }] });
}

function stTourSay(html, opts = {}) {
  const k = stTourK();
  if (!k) return null;
  stNoteDropActs(k);
  return stNote(k, { k: 'c', html, ...opts });
}
function stTourStep(step, sel, label) {
  if (!ST.tour) return;
  ST.tour.step = step;
  ST_COACH.show(sel, label);
}
const stSkip = () => [{ t: STW().tour.skip, a: 'tour-skip', ghost: true }];

async function stTourStart() {
  const w = STW().tour;
  stDemoStop();
  if (ST.tour) stTourEnd();
  ST.current = '';
  ST.chosen = true;
  ST.preview = null;
  ST.pane = 'chat';
  const k = stSideNew();
  k.name = w.name;
  ST.tour = { step: 'site', taskId: '' };
  stTourDone();
  stNote(k, { k: 'u', text: w.ask });
  let tabs = [];
  try { tabs = ((await wb.studioTabs?.()) || []).filter((x) => /^https?:/.test(x.url || '')); } catch {}
  const seen = new Set();
  const picks = tabs.filter((x) => { const h = StudioWords.host(x.url); if (seen.has(h) || /wikipedia\.org$/.test(h)) return false; seen.add(h); return true; }).slice(0, 3);
  const wiki = StudioWords.SITES.find((s) => s.id === 'wiki');
  stTourSay(w.pick, { form: 'tour-url', acts: [{ t: w.wiki, a: 'tour-site', d: StudioWords.siteUrl(wiki, ST.lang), pri: true, icon: 'globe' }, ...picks.map((x) => ({ t: StudioWords.host(x.url), a: 'tour-site', d: x.url, icon: 'globe' }))] });
  stTourStep('site', '#st-tour-url', w.urlCoach);
  stShow('studio');
}

async function stTourPickUrl(v) {
  const w = STW().tour;
  const k = stTourK();
  if (!ST.tour || ST.tour.step !== 'site' || !k) return;
  let u;
  try { u = new URL(/^https?:\/\//i.test(String(v).trim()) ? String(v).trim() : `https://${String(v).trim()}`); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) { toast(w.badSite); return; }
  k.site = u.href;
  k.boost = null;
  stNoteDropActs(k);
  for (const n of k.notes) n.form = '';
  ST.tour.step = 'opening';
  ST_COACH.hide();
  stOpenSite(k);
  stRender();
  // The tools first (no AI: they work at once).
  stTourSay(`${w.here(esc(StudioWords.host(u.href)))} ${w.kit}`, { hint: w.contrastW, acts: stSkip() });
  stTourStep('kit', '#st-resultbar [data-rb="tools"]', STW().dock.tools);
  if (ST.toolsOpen) ST_COACH.show('#st-resultbar [data-rb="tool"][data-tool="contrast"]', STW().dock.contrast);
}

// The tour listens to what the person does with the real buttons.
function stTourOn(ev, arg) {
  const tr = ST.tour;
  if (!tr) return;
  const w = STW().tour;
  const d = STW().dock;
  const s = tr.step;
  if (s === 'point') {
    if (ev === 'point-on') { ST_COACH.hide(); toast(w.pointOn); }
    if (ev === 'said') stTourWipe(true);
    return;
  }
  if (s === 'wipe' && ev === 'ba') return stTourBrand();
  if (s === 'kit') {
    if (ev === 'tools-on') ST_COACH.show('#st-resultbar [data-rb="tool"][data-tool="contrast"]', d.contrast);
    if (ev === 'contrast') {
      ST_COACH.hide();
      stTourSay(esc(arg == null ? w.contrastMaybe : arg > 0 ? w.contrastBad(arg) : w.contrastOk));
      stTourPoint();
    }
    return;
  }
  if (s === 'brand') {
    if (ev === 'system') ST_COACH.show('#st-resultbar [data-rb="savebrand"]', d.saveBrand);
    if (ev === 'brand-saved') {
      stTourSay(w.brandSaved);
      stTourEndSoon();
    }
  }
}
function stTourPoint() {
  const w = STW().tour;
  stTourSay(w.point, { hint: w.pointW, acts: stSkip() });
  stTourStep('point', '#st-resultbar [data-rb="point"]', STW().point);
}
function stTourWipe(said) {
  const w = STW().tour;
  const k = stTourK();
  if (said) stTourSay(esc(w.pointSaid));
  if (!k?.boost?.changed || k.boost.undone) return stTourBrand();
  stTourSay(w.wipe, { hint: w.wipeW, acts: stSkip() });
  stTourStep('wipe', '#st-resultbar [data-rb="ba"]', STW().dock.ba);
}
function stTourBrand() {
  const w = STW().tour;
  stTourSay(w.brand, { hint: w.brandW, acts: stSkip() });
  stTourStep('brand', '#st-resultbar [data-rb="tool"][data-tool="system"]', STW().dock.system);
}
function stTourEndSoon() {
  const w = STW().tour;
  if (!ST.tour) return;
  ST.tour.step = 'done';
  ST_COACH.hide();
  // Designer tools off (managers): how to turn them on for ordinary tabs.
  const end = ST.info?.designerTools === false ? w.endOff : w.endFigma;
  stTourSay(end, { acts: [{ t: w.finish, a: 'tour-end', pri: true }] });
}
function stTourSkip() {
  const s = ST.tour?.step;
  if (s === 'kit') stTourPoint();
  else if (s === 'point') { if (ST.pointing) stPoint(false); stTourWipe(false); }
  else if (s === 'wipe') stTourBrand();
  else if (s === 'brand') stTourEndSoon();
  stRender();
}
function stTourFinish() {
  const w = STW().tour;
  const k = stTourK();
  stTourEnd();
  if (k) { stNoteDropActs(k); stNote(k, { k: 'c', html: esc(w.done), acts: w.tries.map(([t, d]) => ({ t, a: 'tour-try', d })) }); }
}
function stTourEnd() {
  stTourDone();
  ST_COACH.hide();
  ST.tour = null;
  stRender();
}

// ---------------------------------------------------------------- the site belongs to its task

// «Убрать сайт»: the tab beside Studio closes; the task keeps no site.
function stSiteClose(k) {
  if (ST.pointing) stPoint(false);
  ST.toolsOpen = false;
  wb.studioPoint?.('close').catch(() => {});
  // (The dock folds into «Инструменты ▸» above the input: the site comes back from there or by its key.)
  if (k) { if (k.site) k.lastSite = k.site; k.site = ''; k.siteOpened = false; k.resultOpened = ''; }
  if (k === ST.side && !ST.tour && !k.lastSite) ST.side = null;
  stRender();
}
// Another task (or a new one): pointing off, the panels closed, and beside Studio that task's own
// site in its own state (its Boosts are the site's) — or nothing.
function stTaskSwitched() {
  // (Pointing off always — also when the page still shows its overlay from before.)
  if (ST.pointing) stPoint(false);
  else wb.studioPoint?.('stop').catch(() => {});
  ST.toolsOpen = false;
  ST.systemShown = false;
  const t = stCurrent();
  const k = t && stTask(t);
  // (A task without a site leaves the tab beside as it is — closed only by «Убрать сайт»: closing
  // tabs under the person's hands on every switch loses pages they opened themselves.)
  // A task with nothing to show: nothing beside Studio (another task's page doesn't stay there as
  // if it were this one's). The other task keeps its place and gets it back when picked.
  if (k?.site) stOpenSite(k);
  else {
    for (const x of ST.tasks.values()) if (x !== k) x.siteOpened = false;
    wb.studioPoint?.('close').catch(() => {});
  }
}

// The task list as a sheet over the chat when Studio is too narrow to keep it (⌘[ / Ctrl+[).
function stTasksOverlay(on) {
  if (!ST.el) return;
  const open = on === undefined ? !ST.el.classList.contains('st-tasks-open') : !!on;
  ST.el.classList.toggle('st-tasks-open', open);
  $('#st-list-h')?.setAttribute('aria-expanded', open ? 'true' : 'false');
}

// Rename in place; Delete hides the task at once, a toast can bring it back; then it's closed.
function stRenameDone(v) {
  const t = stTerms().find((x) => x.id === ST.renaming);
  ST.renaming = '';
  const name = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (t && v !== null && name) { t.custom = name; if (typeof syncTermMeta === 'function') syncTermMeta(t); }
  stRender();
}
function stTaskDelete(id) {
  const t = stTerms().find((x) => x.id === id);
  if (!t) return;
  ST.gone = ST.gone || new Set();
  ST.gone.add(id);
  if (ST.current === id) { ST.current = ''; ST.chosen = true; stTaskSwitched(); }
  stRender();
  const w = STW();
  stUndoToast(w.deleted(stTitle(t)), w.undoDelete, () => { ST.gone.delete(id); stRender(); }, () => {
    ST.gone.delete(id);
    if (typeof killTerm === 'function') killTerm(t, { quiet: true });
    stRender();
  });
}
function stUndoToast(text, undo, onUndo, onCommit, ms = 6000) {
  const box = document.getElementById('toasts') || document.body;
  const el = document.createElement('div');
  el.className = 'toast st-undo-toast';
  const span = document.createElement('span');
  span.textContent = text;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = undo;
  el.append(span, b);
  box.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  let fired = false;
  const end = (undone) => { if (fired) return; fired = true; el.classList.remove('show'); setTimeout(() => el.remove(), 250); (undone ? onUndo : onCommit)(); };
  b.addEventListener('click', () => end(true));
  setTimeout(() => end(false), ms);
}

// «Телефон рядом»: the site beside Studio if there is one, else Wikipedia (never the example).
async function stDemoSite(run) {
  const c = stCtx();
  if (c?.k?.site && (await stEnsureSite(c.k))) return true;
  // The page already beside Studio (the example a demo opened, a site the person opened).
  const open = await wb.studioPoint('site').catch(() => null);
  if (open?.open && open.url) { if (!stCurrent()) { const side = ST.side || stSideNew(); side.site = open.url; side.siteOpened = true; } return true; }
  // Nothing beside: the site picked in «Сайт для примеров»; none picked → the chat says so (never
  // a site of our choosing, owner request).
  const url = stExSite();
  if (!url) {
    stDemoSay(run, { kind: 'say', who: 'tools', text: STW().demos.exNeed });
    stDemoSay(run, { kind: 'acts', acts: [['all', STW().demos.all]] });
    document.querySelector('.st-exsite-in')?.focus({ preventScroll: true });
    return false;
  }
  const side = ST.side || stSideNew();
  side.site = url;
  stOpenSite(side);
  for (let i = 0; i < 60 && stDemoAlive(run); i++) {
    await stSleep(150);
    const s = await wb.studioPoint('site').catch(() => null);
    if (s?.open && StudioWords.host(s.url) === StudioWords.host(url)) return true;
  }
  throw new Error('the site did not open');
}

// Esc turns «Ткни и скажи» off wherever the focus is.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && typeof ST !== 'undefined' && ST.pointing && !e.defaultPrevented) stPoint(false);
});
