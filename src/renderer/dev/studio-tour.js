/* Meridian Studio — the site beside Studio and what is done with it without a prompt:
 *
 *   the dock (Ремикс · Приложение · Ткни и скажи · Инструменты · Было / Стало · undo · open in a tab),
 *   the Remix panel «С чем смешать?» (the browser's own Remix runs it: Studio only asks for it and
 *   tells its steps), words in the chat that do the same («сделай Википедию в стиле YouTube»,
 *   «сделай мобильное приложение», «проверь контраст», «забери бренд»), and the tour «Проведите
 *   меня по Студии» (the person presses the real buttons; a coach mark shows which).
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
  ST.side = { id: 'side', site, boost: null, siteOpened: false, notes: [], remix: null, side: true };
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
  ST.rxp = null;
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
  if (!k.remix && s.remix) k.remix = s.remix;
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
  else if (a === 'tour-remix') stTourRemix();
  else if (a === 'tour-end') stTourFinish();
  else if (a === 'tour-try') { stNoteDropActs(c?.k); $('#st-input').value = d; stSubmit(); }
  else if (a === 'remix') stDockAct('remix');
  else if (a === 'settings-ai') wb.toHost({ type: 'settings-ai' });
  else if (a === 'rx-anyway' && ST.rxLast) { stNoteDropActs(c?.k); stRemixRun(ST.rxLast.c, { ...ST.rxLast.args, anyway: true }); }
  else if (a === 'rx-original') stDockAct('ba');
  else if (a === 'rx-remove') stDockAct('rxoff');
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
  const busy = !!ST.rxRun;
  const btn = (rb, label, ic, on, title, extra = '') => `<button type="button" class="st-dbtn${on ? ' on' : ''}" data-rb="${rb}" title="${esc(title || label)}"${extra}>${ic}<span>${esc(label)}</span></button>`;
  const tools = ST.toolsOpen ? `<div class="st-dock-tools" role="group">${['contrast', 'system', 'lens', 'phone'].map((x) => `<button type="button" class="st-dbtn sm" data-rb="tool" data-tool="${x}">${esc(d[x])}</button>`).join('')}${ST.systemShown ? `<button type="button" class="st-dbtn sm pri" data-rb="savebrand">${icon('palette', 12)}<span>${esc(d.saveBrand)}</span></button>` : ''}</div>` : '';
  // (a) A remix on the site beside Studio is always in sight, with the way to the original.
  const rxOn = ST.rxOn && ST.rxOn.host === StudioWords.host(k.site) ? ST.rxOn : null;
  const badge = rxOn?.on ? `<div class="st-dock-rx" role="status">${icon('wand', 12)}<b>${esc(d.rxOn)}</b><span aria-hidden="true">·</span><button type="button" class="st-dlink" data-rb="rxorig" title="${esc(d.rxOrigTitle)}">${esc(d.rxOrig)}</button></div>`
    : rxOn?.off ? `<div class="st-dock-rx off" role="status"><b>${esc(d.rxOff)}</b><span aria-hidden="true">·</span><button type="button" class="st-dlink" data-rb="rxback">${esc(d.rxBack)}</button></div>` : '';
  return `${ST_REMIX ? badge : ''}${tools}<div class="st-dock-row">
    ${ST_REMIX ? btn('remix', d.remix, icon('wand', 13), !!ST.rxp, d.remixTitle, busy ? ' disabled' : '') : ''}
    ${ST_REMIX ? btn('app', d.app, icon('mobile', 13), !!k.remix?.mobile, d.appTitle, busy ? ' disabled' : '') : ''}
    ${btn('point', w.point, stCursorIcon(), !!ST.pointing, w.pointTitle)}
    ${btn('tools', d.tools, icon('search', 13), !!ST.toolsOpen, d.toolsTitle)}
    ${changed ? btn('ba', d.ba, icon('layers', 13), b.showing === 'before', d.baTitle) : ''}
    ${ST_REMIX && k.remix ? btn('rxoff', w.rx.remove, icon('x', 12), false, w.rx.remove, busy ? ' disabled' : '') : ''}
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
  if (!c?.k?.site) { toast(STW().rx.needSite); return; }
  const k = c.k;
  if (a === 'remix') {
    if (ST.rxRun) return;
    ST.rxp = ST.rxp ? null : { src: '', tab: '', wish: '', tabs: [], target: 'site' };
    if (ST.pointing) stPoint(false);
    if (ST.rxp) {
      stTourOn('rx-open');
      try { ST.rxp.tabs = ((await wb.studioTabs?.()) || []).filter((x) => /^https?:/.test(x.url || '') && StudioWords.host(x.url) !== StudioWords.host(k.site)); } catch {}
    }
    stRender();
    return;
  }
  if (a === 'app') return stAppToggle(c);
  if (a === 'close') return stSiteClose(c.k);
  if (a === 'rxoff') return stRemixRemove(k);
  if (a === 'rxorig' || a === 'rxback') return stRemixShow(k, a === 'rxback');
  if (a === 'point') { ST.rxp = null; await stPoint(!ST.pointing); if (ST.pointing) stTourOn('point-on'); return; }
  if (a === 'tools') { ST.toolsOpen = !ST.toolsOpen; ST.rxp = null; stRender(); if (ST.toolsOpen) stTourOn('tools-on'); return; }
  if (a === 'tool') return stToolRun(c, el?.dataset.tool || '');
  if (a === 'savebrand') { if (await stBrandFromSite(k, k.siteOpened)) stTourOn('brand-saved'); return; }
  if (a === 'ba') {
    const b = k.boost;
    if (!b) return;
    try {
      if (b.showing !== 'before') { b.after = await wb.studioBoost('get', b.host); await wb.studioBoost('restore', b.host, b.before); b.showing = 'before'; stTourOn('ba'); }
      else if (b.after) { await wb.studioBoost('restore', b.host, b.after); b.showing = 'after'; }
    } catch (err) { toast(err.message); }
    await stRemixOwn(k);
    stRender();
  }
}

// ---------------------------------------------------------------- a remix belongs to its task

const stIsRemix = (b) => /^Remix/i.test(b?.name || '');
// The site beside Studio as this task left it: its own remix on (unless it asked for the original),
// remixes Studio made in other tasks off (they stay in «Мои ремиксы» and in their task). Then
// ST.rxOn says what the site shows: {host, on: remix boost} / {host, off: true} / null.
async function stRemixOwn(k) {
  const site = k?.site || '';
  if (!/^https?:/i.test(site)) { ST.rxOn = null; return; }
  const host = StudioWords.host(site);
  const mine = k.remix?.id || k.rxAdopted || '';
  const others = new Set([...ST.tasks.values(), ST.side].filter((x) => x && x !== k && x.remix?.id && x.remix.id !== mine).map((x) => x.remix.id));
  let list = [];
  try { list = (await wb.studioBoost('get', host)) || []; } catch { return; }
  for (const b of list.filter(stIsRemix)) {
    const want = b.id === mine ? !k.rxHidden : others.has(b.id) ? false : null;
    if (want !== null && !!b.enabled !== want) {
      try { const now = await wb.studioBoost('enable', host, b.id, want); if (Array.isArray(now)) list = now; else b.enabled = want; } catch {}
    }
  }
  if (stCtx()?.k !== k || k.site !== site) return;
  const on = list.find((b) => stIsRemix(b) && b.enabled);
  ST.rxOn = on ? { host, on: { id: on.id, name: on.name } } : (mine && k.rxHidden ? { host, off: true } : null);
  stRender();
}
// «Показать оригинал» / «Вернуть ремикс»: the remix only switched off, never deleted.
async function stRemixShow(k, back) {
  const host = StudioWords.host(k.site);
  if (back) {
    k.rxHidden = false;
    const id = k.remix?.id || k.rxAdopted;
    if (id) { try { await wb.studioBoost('enable', host, id, true); } catch (err) { toast(err.message); } }
  } else {
    const id = ST.rxOn?.on?.id;
    if (!id) return;
    try { await wb.studioBoost('enable', host, id, false); } catch (err) { toast(err.message); return; }
    // (A remix from elsewhere — the browser's Remix panel, another task — is this task's to show or hide.)
    if (k.remix?.id !== id) k.rxAdopted = id;
    k.rxHidden = true;
  }
  await stRemixOwn(k);
}

// ---------------------------------------------------------------- tools (the designer toolkit, no AI)

// The phone opens the same page as beside Studio, Boosts and all: it says which one it is.
const stPhoneShows = () => (ST.rxOn?.on ? STW().dock.phoneRemix : STW().dock.phoneOriginal);

async function stToolRun(c, tool) {
  if (!['contrast', 'system', 'lens', 'phone', 'shot'].includes(tool)) return false;
  if (!(await stEnsureSite(c.k))) { toast(STW().pointNoSite); return false; }
  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) {
    if (i) await stSleep(250);
    ok = await wb.studioDemo('tool', tool).catch(() => false);
  }
  if (!ok) { toast(STW().dock.toolFailed); return false; }
  if (tool === 'phone') toast(stPhoneShows());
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

// ---------------------------------------------------------------- Remix (the browser's own engine)

const STRX_KEY = (x) => JSON.stringify({ studio: 1, wish: x.wish || '', popular: x.popular || [], tabs: x.tabs || [], target: x.target || 'site' });

function stRxPanelHtml(k) {
  const w = STW();
  const r = ST.rxp;
  const pop = StudioWords.SITES.filter((s) => s.popular);
  const ok = !!(r.src || r.tab || r.wish.trim() || r.target === 'mobile');
  const tabs = (r.tabs || []).slice(0, 4);
  return `<div class="st-rxp-h">${icon('wand', 15)}<b>${esc(w.rx.title(StudioWords.host(k.site)))}</b><span class="grow"></span><button type="button" class="st-rxp-x" data-rx="close" aria-label="${esc(w.rx.close)}">${icon('x', 13)}</button></div>
    <div class="st-rxp-q">${esc(w.rx.q)}</div>
    <div class="st-seg st-rx-target" role="group">${['site', 'mobile'].map((x) => `<button type="button" class="${(r.target || 'site') === x ? 'on' : ''}" data-rx="target" data-t="${x}" aria-pressed="${(r.target || 'site') === x}">${icon(x === 'site' ? 'globe' : 'mobile', 13)}<span>${esc(w.rx.target[x])}</span></button>`).join('')}</div>
    <div class="st-rx-sec">${esc(w.rx.popular)}</div>
    <div class="st-rx-chips" id="st-rx-pop">${pop.map((s) => `<button type="button" class="st-chip st-rx-chip${r.src === s.id ? ' on' : ''}" data-rx="src" data-s="${esc(s.id)}"><span class="st-rxl" style="background:${esc(s.color)}">${esc(s.letter)}</span>${esc(s.name)}</button>`).join('')}</div>
    ${tabs.length ? `<div class="st-rx-sec">${esc(w.rx.tabs)}</div><div class="st-rx-chips">${tabs.map((x) => `<button type="button" class="st-chip st-rx-chip${r.tab === x.url ? ' on' : ''}" data-rx="tab" data-u="${esc(x.url)}" title="${esc(x.url)}">${icon('globe', 12)}${esc(StudioWords.host(x.url))}</button>`).join('')}</div>` : ''}
    <textarea id="st-rx-wish" rows="2" placeholder="${esc(w.rx.words)}">${esc(r.wish)}</textarea>
    <p class="st-rx-cost">${icon('clock', 12)}<span>${esc(w.rx.cost)}</span></p>
    <button type="button" class="st-btn pri st-rx-go" id="st-rx-go" data-rx="go"${ok ? '' : ' disabled'}>${esc(w.rx.go)}</button>`;
}

function stRenderRx() {
  const box = $('#st-rxp');
  if (!box) return;
  const c = stCtx();
  if (!ST.rxp || !c?.k?.site || ST.pane === 'brand') { box.hidden = true; box.innerHTML = ''; box.dataset.html = ''; return; }
  const html = stRxPanelHtml(c.k);
  if (box.dataset.html !== html) {
    const focused = document.activeElement?.id === 'st-rx-wish';
    box.innerHTML = html;
    box.dataset.html = html;
    if (focused) { const ta = $('#st-rx-wish'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
  box.hidden = false;
}

function stOnRxClick(e) {
  const b = e.target.closest('[data-rx]');
  const r = ST.rxp;
  if (!b || !r) return;
  const a = b.dataset.rx;
  if (a === 'close') { ST.rxp = null; stTourOn('rx-close'); stRender(); return; }
  if (a === 'target') { r.target = b.dataset.t === 'mobile' ? 'mobile' : 'site'; stRender(); return; }
  if (a === 'src') { r.src = r.src === b.dataset.s ? '' : b.dataset.s; r.tab = ''; }
  if (a === 'tab') { r.tab = r.tab === b.dataset.u ? '' : b.dataset.u; r.src = ''; }
  if (a === 'src' || a === 'tab') { stRender(); stTourOn(r.src || r.tab ? 'rx-picked' : 'rx-open'); return; }
  if (a === 'go') {
    const c = stCtx();
    if (!c) return;
    const pop = StudioWords.SITES.find((s) => s.id === r.src);
    const name = pop ? pop.name : r.tab ? StudioWords.host(r.tab) : '';
    const wish = r.wish.trim();
    ST.rxp = null;
    stNote(c.k, { k: 'u', text: wish || STW().rx.you(name) });
    const target = r.target === 'mobile' ? 'mobile' : 'site';
    stRemixRun(c, { popular: pop ? [pop.id] : [], tabs: r.tab ? [r.tab] : [], wish: wish || (target === 'mobile' && !pop && !r.tab ? STW().rx.appWish : ''), name, target });
  }
}
function stOnRxInput(e) {
  if (e.target.id !== 'st-rx-wish' || !ST.rxp) return;
  ST.rxp.wish = e.target.value;
  const go = $('#st-rx-go');
  if (go) go.disabled = !(ST.rxp.src || ST.rxp.tab || ST.rxp.wish.trim() || ST.rxp.target === 'mobile');
  if (ST.rxp.wish.trim()) stTourOn('rx-picked');
}

// Mixes the site beside Studio: the browser's Remix opens by the site with these sources and runs.
// The chat shows only what Remix itself says (its progress, its error): no step is ticked unless
// Remix got past it; done when its «Remix…» Boost is on the site (saved in «Мои ремиксы»).
async function stRemixRun(c, { popular = [], tabs = [], wish = '', name = '', target = 'site', anyway = false }) {
  const w = STW();
  const k = c.k;
  if (ST.rxRun) return false;
  // Never beside Claude's own work: a remix while Claude works in the task is a surprise, not help.
  if (c.t && ['work', 'needs'].includes(stStatus(c.t))) { stNote(k, { k: 'c', html: esc(w.rx.busy) }); stRender(); return false; }
  if (ST.pointing) stPoint(false);
  ST.rxp = null;
  const steps = stNote(k, { k: 'steps', steps: [w.rx.opening], at: 0 });
  const run = ST.rxRun = { steps, error: '', ended: false, wake: null, rejected: false };
  ST.rxLast = { c, args: { popular, tabs, wish, name, target } };
  stTourOn('rx-started');
  const nap = (ms) => new Promise((r) => { run.wake = r; setTimeout(r, ms); });
  let done = false;
  try {
    if (!(await stEnsureSite(k))) throw new Error(w.pointNoSite);
    if (!/^https?:/i.test(k.site)) throw new Error(w.rx.needWebsite);
    const host = StudioWords.host(k.site);
    // The first thing done names the work: «Ремикс: ru.wikipedia.org × YouTube».
    const named = w.rx.taskName(host, name, target === 'mobile');
    if (!c.t && (!k.name || k.autoNamed)) { k.name = named; k.autoNamed = false; }
    if (c.t && !c.t.custom && !k.model?.turns.length) { c.t.custom = named; if (typeof syncTermMeta === 'function') syncTermMeta(c.t); }
    stRender();
    await stBoostSnapshot(k, host);
    let before = [];
    try { before = (await wb.studioBoost('get', host)) || []; } catch {}
    if (target === 'mobile') k.appBefore = before;
    const had = new Set(before.map((b) => `${b.id}|${b.name}`));
    wb.toHost({ type: 'studio-remix', wish: anyway ? '{"studio":1,"action":"show-anyway"}' : STRX_KEY({ wish, popular, tabs, target }) });
    const started = Date.now();
    let slow = false;
    for (;;) {
      await nap(stReduced() ? 600 : 1500);
      if (run.error) break;
      let list = [];
      try { list = (await wb.studioBoost('get', host)) || []; } catch {}
      const made = list.find((b) => /^Remix/i.test(b.name || '') && !had.has(`${b.id}|${b.name}`));
      if (made) {
        done = true;
        steps.at = steps.steps.length;
        k.remix = { id: made.id, popular, tabs, wish, name, mobile: target === 'mobile' };
        if (k.boost) { k.boost.changed = true; k.boost.undone = false; k.boost.showing = 'after'; }
        k.rxHidden = false;
        stNote(k, { k: 'c', html: target === 'mobile' ? esc(w.rx.appDone) : esc(w.rx.done(host, name)), acts: [{ t: w.rx.original, a: 'rx-original' }, { t: w.rx.remove, a: 'rx-remove', ghost: true }] });
        stRemixOwn(k).catch(() => {});
        break;
      }
      // Remix ended without a remix (stopped, or nothing came of it): said as it is.
      if (run.ended && Date.now() - run.ended > 15000) break;
      if (!slow && Date.now() - started > 120000) { slow = true; stNote(k, { k: 'c', html: esc(w.rx.slow) }); }
      if (Date.now() - started > 360000) break;
    }
  } catch (err) { run.error = run.error || String(err?.message || err); }
  finally {
    ST.rxRun = null;
    if (!done) {
      steps.failed = true;
      const ai = /claude|codex|\bai\b|ии|подключ|connect|install|установ|sign in|войд/i.test(run.error);
      const acts = run.rejected ? [{ t: w.rx.anyway, a: 'rx-anyway', pri: true }] : ai ? [{ t: w.rx.connect, a: 'settings-ai', pri: true }] : null;
      stNote(k, { k: 'c', html: esc(run.rejected ? w.rx.rejected(run.error) : run.error ? w.rx.failedWhy(run.error) : w.rx.failed), acts });
    }
    stRender();
  }
  stTourOn(target === 'mobile' ? 'app-done' : 'remix-done', done);
  return done;
}

// What the browser's Remix says while it works for Studio: {state: running|error|end, text}.
function stOnRemixState(msg) {
  const run = ST.rxRun;
  if (!run) return;
  const text = String(msg.text || '').trim().slice(0, 300);
  if (msg.state === 'running' && text) {
    run.ended = 0;
    const st = run.steps;
    if (st.steps[st.steps.length - 1] !== text) { st.steps = [...st.steps, text]; st.at = st.steps.length - 1; stRender(); }
  } else if (msg.state === 'error') { run.error = text || STW().rx.failed; run.wake?.(); }
  else if (msg.state === 'rejected') { run.error = text || ' '; run.rejected = true; run.wake?.(); }
  else if (msg.state === 'end') { run.ended = Date.now(); run.wake?.(); }
}

// «Приложение»: the remix as a working mobile app; again — the remix back as it was.
async function stAppToggle(c) {
  const k = c.k;
  const w = STW();
  if (!k.remix) { await stRemixRun(c, { wish: w.rx.appWish, target: 'mobile' }); return; }
  if (k.remix.mobile && k.appBefore) {
    try { await wb.studioBoost('restore', StudioWords.host(k.site), k.appBefore); } catch (err) { toast(err.message); return; }
    k.remix = { ...k.remix, mobile: false };
    stNote(k, { k: 'c', html: esc(w.rx.appOff) });
    return;
  }
  const r = k.remix;
  await stRemixRun(c, { popular: r.popular, tabs: r.tabs, wish: r.wish, name: r.name, target: 'mobile' });
}

// ---------------------------------------------------------------- words in the chat

// A short message that asks Studio itself (Remix, the app, contrast, the brand, the phone, a site):
// done here, true. Anything else goes to Claude.
async function stWords(text) {
  const w = STW();
  if (!ST_REMIX) {
    // Studio is a chat with Claude: every message goes to Claude. Only the tour's own question (which
    // site to try on) is answered here, and saying something about the page goes on with the tour.
    if (ST.tour?.step === 'point') stTourOn('said');
    if (ST.tour?.step === 'site') {
      const it = StudioWords.intent(text, ST.lang);
      const site = it?.site || it?.base || it?.src || StudioWords.sitesIn(text, ST.lang)[0];
      if (site) { $('#st-input').value = ''; stTourPickUrl(site.url); return true; }
    }
    return false;
  }
  if (/^(проведите меня по студии|покажи(те)? студию|show me around( studio)?|studio tour)\.?$/i.test(text.trim())) { $('#st-input').value = ''; stTourStart(); return true; }
  const it = StudioWords.intent(text, ST.lang);
  // (In the tour, words about the page go to Claude like «Ткни и скажи» does: the tour goes on.)
  if (!it && ST.tour?.step === 'point') stTourOn('said');
  if (!it) return false;
  let c = stCtx();
  const say = (k) => stNote(k, { k: 'u', text });
  const open = async (site) => {
    if (!c) c = { t: null, k: stSideNew() };
    const k = c.k;
    if (k.site && StudioWords.host(k.site) === StudioWords.host(site.url)) return k;
    k.site = site.url;
    k.boost = null;
    k.remix = null;
    if (!c.t && (!k.name || k.autoNamed)) { k.name = StudioWords.host(site.url); k.autoNamed = true; }
    stOpenSite(k);
    stNote(k, { k: 'c', html: esc(w.rx.opened(site.name)) });
    return k;
  };
  if (ST.tour?.step === 'site' && (it.kind === 'open' || it.base || it.src)) {
    $('#st-input').value = '';
    stTourPickUrl((it.site || it.base || it.src).url);
    return true;
  }
  if (it.kind === 'open') {
    $('#st-input').value = '';
    if (!c) c = { t: null, k: stSideNew() };
    say(c.k);
    await open(it.site);
    return true;
  }
  if (it.kind === 'remix') {
    // A site to start from: the one named first, else the one beside Studio.
    if (!it.base && !c?.k?.site) {
      if (!c) c = { t: null, k: stSideNew() };
      say(c.k);
      stNote(c.k, { k: 'c', html: esc(w.rx.needSite) });
      $('#st-input').value = '';
      return true;
    }
    $('#st-input').value = '';
    if (!c) c = { t: null, k: stSideNew() };
    say(c.k);
    if (it.base) await open(it.base);
    stTourOn('rx-words');
    stRemixRun(c, { popular: it.src?.popular ? [it.src.id] : [], tabs: [], wish: it.wish, name: it.src?.name || '' });
    return true;
  }
  if (it.kind === 'app' && it.base) {
    $('#st-input').value = '';
    if (!c) c = { t: null, k: stSideNew() };
    say(c.k);
    await open(it.base);
    await stAppToggle(c);
    return true;
  }
  if (!c?.k?.site) return false;
  $('#st-input').value = '';
  say(c.k);
  if (it.kind === 'app') { stTourOn('app-words'); await stAppToggle(c); return true; }
  if (it.kind === 'contrast') { ST.toolsOpen = true; stTourOn('contrast-words'); await stToolRun(c, 'contrast'); return true; }
  if (it.kind === 'brand') { ST.toolsOpen = true; stTourOn('brand-words'); await stToolRun(c, 'system'); if (await stBrandFromSite(c.k, c.k.siteOpened)) stTourOn('brand-saved'); return true; }
  if (it.kind === 'phone') { await stToolRun(c, 'phone'); return true; }
  if (it.kind === 'ba') { if (c.k.boost?.changed && !c.k.boost.undone) await stDockAct('ba'); return true; }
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
  k.remix = null;
  stNoteDropActs(k);
  for (const n of k.notes) n.form = '';
  ST.tour.step = 'opening';
  ST_COACH.hide();
  stOpenSite(k);
  stRender();
  // The tools first (no AI: they work at once); Remix comes last, and only if wanted.
  stTourSay(`${w.here(esc(StudioWords.host(u.href)))} ${w.kit}`, { hint: w.contrastW, acts: stSkip() });
  stTourStep('kit', '#st-resultbar [data-rb="tools"]', STW().dock.tools);
  if (ST.toolsOpen) ST_COACH.show('#st-resultbar [data-rb="tool"][data-tool="contrast"]', STW().dock.contrast);
}
// The optional last part: Remix (then the app), or the end.
function stTourRxOffer() {
  const w = STW().tour;
  if (!ST.tour) return;
  ST.tour.step = 'rx-offer';
  ST_COACH.hide();
  stTourSay(w.rxOffer, { acts: [{ t: w.rxShow, a: 'tour-remix', pri: true }, { t: w.finish, a: 'tour-end', ghost: true }] });
}
function stTourRemix() {
  const w = STW().tour;
  const k = stTourK();
  if (!ST.tour || !k) return;
  stTourSay(w.remix(esc(StudioWords.host(k.site || ''))), { hint: w.remixW, acts: stSkip() });
  stTourStep('remix', '#st-resultbar [data-rb="remix"]', STW().dock.remix);
}

// The tour listens to what the person does with the real buttons.
function stTourOn(ev, arg) {
  const tr = ST.tour;
  if (!tr) return;
  const w = STW().tour;
  const d = STW().dock;
  const s = tr.step;
  if (s === 'remix') {
    if (ev === 'rx-open' || ev === 'rx-close') ST_COACH.show(ev === 'rx-open' ? '#st-rx-pop' : '#st-resultbar [data-rb="remix"]', ev === 'rx-open' ? STW().rx.q : d.remix);
    if (ev === 'rx-picked') ST_COACH.show('#st-rx-go', STW().rx.go);
    if (ev === 'rx-started' || ev === 'rx-words') ST_COACH.hide();
    if (ev === 'remix-done') {
      if (!arg) { stTourSay(esc(w.noRemix)); return stTourEndSoon(); }
      stTourSay(w.afterRemix, { hint: w.appW, acts: stSkip() });
      stTourStep('app', '#st-resultbar [data-rb="app"]', d.app);
    }
    return;
  }
  if (s === 'app') {
    if (ev === 'rx-started') ST_COACH.hide();
    if (ev === 'app-done') { if (arg) stTourSay(esc(w.appOn)); stTourEndSoon(); }
    return;
  }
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
  // (With Remix on, it is offered last, optional; its end comes back here.)
  if (ST_REMIX && !ST.tour.rxOffered) { ST.tour.rxOffered = true; return stTourRxOffer(); }
  ST.tour.step = 'done';
  ST_COACH.hide();
  // Designer tools off (managers): how to turn them on for ordinary tabs.
  const end = ST.info?.designerTools === false ? w.endOff : ST_REMIX ? w.end : w.endFigma;
  stTourSay(end, { acts: [{ t: w.finish, a: 'tour-end', pri: true }] });
}
function stTourSkip() {
  const s = ST.tour?.step;
  if (s === 'kit') stTourPoint();
  else if (s === 'point') { if (ST.pointing) stPoint(false); stTourWipe(false); }
  else if (s === 'wipe') stTourBrand();
  else if (s === 'brand') stTourEndSoon();
  else if (s === 'remix') { ST.rxp = null; stTourEndSoon(); }
  else if (s === 'app') stTourEndSoon();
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
  ST.rxp = null;
  ST.toolsOpen = false;
  wb.studioPoint?.('close').catch(() => {});
  // (The dock folds into «Инструменты ▸» above the input: the site comes back from there or by its key.)
  if (k) { if (k.site) k.lastSite = k.site; k.site = ''; k.siteOpened = false; k.resultOpened = ''; }
  ST.rxOn = null;
  if (k === ST.side && !ST.tour && !k.lastSite) ST.side = null;
  stRender();
}
// Another task (or a new one): pointing off, the panels closed, and beside Studio that task's own
// site in its own state (its Boosts are the site's) — or nothing.
function stTaskSwitched() {
  // (Pointing off always — also when the page still shows its overlay from before.)
  if (ST.pointing) stPoint(false);
  else wb.studioPoint?.('stop').catch(() => {});
  ST.rxp = null;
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
    ST.rxOn = null;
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
  if (open?.open && open.url) { if (!stCurrent()) { const side = ST.side || stSideNew(); side.site = open.url; side.siteOpened = true; await stRemixOwn(side).catch(() => {}); } return true; }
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

// «Убрать ремикс»: only the remix's Boost goes (hand edits stay); «Отменить» brings it back.
async function stRemixRemove(k) {
  if (!k?.remix || !k.site) return;
  const host = StudioWords.host(k.site);
  let list = [];
  try { list = (await wb.studioBoost('get', host)) || []; } catch {}
  const gone = k.remix;
  try { await wb.studioBoost('restore', host, list.filter((b) => b.id !== gone.id)); } catch (err) { toast(err.message); return; }
  k.remix = null;
  if (k.boost) k.boost.showing = 'after';
  await stRemixOwn(k);
  const w = STW();
  stUndoToast(w.rx.removed, w.undoDelete, async () => { try { await wb.studioBoost('restore', host, list); } catch {} k.remix = gone; stRemixOwn(k).catch(() => {}); }, () => {});
}
