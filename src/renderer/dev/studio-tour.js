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
  return stNotesHtml(ST.side?.notes) || `<div class="st-hello"><h2>${STW().helloTitle}</h2><p>${esc(STW().emptyHint)}</p></div>`;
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
  else if (a === 'remix') stDockAct('remix');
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
  return `${tools}<div class="st-dock-row">
    ${btn('remix', d.remix, icon('wand', 13), !!ST.rxp, d.remixTitle, busy ? ' disabled' : '')}
    ${k.remix ? btn('app', d.app, icon('mobile', 13), !!k.remix.mobile, d.appTitle, busy ? ' disabled' : '') : ''}
    ${btn('point', w.point, stCursorIcon(), !!ST.pointing, w.pointTitle)}
    ${btn('tools', d.tools, icon('search', 13), !!ST.toolsOpen, d.toolsTitle)}
    ${changed ? btn('ba', d.ba, icon('layers', 13), b.showing === 'before', d.baTitle) : ''}
    ${changed ? `<button type="button" class="st-dbtn ic" data-rb="undo" title="${esc(w.undoTitle)}" aria-label="${esc(w.undo)}">${stUndoIcon()}</button>` : ''}
    <span class="st-dock-vr" aria-hidden="true"></span>
    <button type="button" class="st-dbtn ic" data-rb="site" title="${esc(d.inTab)}" aria-label="${esc(d.inTab)}">${icon('external', 13)}</button></div>`;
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

async function stDockAct(a, el) {
  const c = stCtx();
  if (!c?.k?.site) { toast(STW().rx.needSite); return; }
  const k = c.k;
  if (a === 'remix') {
    if (ST.rxRun) return;
    ST.rxp = ST.rxp ? null : { src: '', tab: '', wish: '', tabs: [] };
    if (ST.pointing) stPoint(false);
    if (ST.rxp) {
      stTourOn('rx-open');
      try { ST.rxp.tabs = ((await wb.studioTabs?.()) || []).filter((x) => /^https?:/.test(x.url || '') && StudioWords.host(x.url) !== StudioWords.host(k.site)); } catch {}
    }
    stRender();
    return;
  }
  if (a === 'app') return stAppToggle(c);
  if (a === 'point') { ST.rxp = null; await stPoint(!ST.pointing); if (ST.pointing) stTourOn('point-on'); return; }
  if (a === 'tools') { ST.toolsOpen = !ST.toolsOpen; ST.rxp = null; stRender(); if (ST.toolsOpen) stTourOn('tools-on'); return; }
  if (a === 'tool') return stToolRun(c, el?.dataset.tool || '');
  if (a === 'savebrand') { await stBrandFromSite(k, k.siteOpened); if (ST.brand) stTourOn('brand-saved'); return; }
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
  const ok = !!(r.src || r.tab || r.wish.trim());
  const tabs = (r.tabs || []).slice(0, 4);
  return `<div class="st-rxp-h">${icon('wand', 15)}<b>${esc(w.rx.title(StudioWords.host(k.site)))}</b><span class="grow"></span><button type="button" class="st-rxp-x" data-rx="close" aria-label="${esc(w.rx.close)}">${icon('x', 13)}</button></div>
    <div class="st-rxp-q">${esc(w.rx.q)}</div>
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
    stRemixRun(c, { popular: pop ? [pop.id] : [], tabs: r.tab ? [r.tab] : [], wish, name });
  }
}
function stOnRxInput(e) {
  if (e.target.id !== 'st-rx-wish' || !ST.rxp) return;
  ST.rxp.wish = e.target.value;
  const go = $('#st-rx-go');
  if (go) go.disabled = !(ST.rxp.src || ST.rxp.tab || ST.rxp.wish.trim());
  if (ST.rxp.wish.trim()) stTourOn('rx-picked');
}

// Mixes the site beside Studio: the browser's Remix opens by the site with these sources and runs;
// the chat tells its steps; done when its «Remix…» Boost is on the site (saved in «Мои ремиксы»).
async function stRemixRun(c, { popular = [], tabs = [], wish = '', name = '', target = 'site' }) {
  const w = STW();
  const k = c.k;
  if (ST.rxRun) return false;
  if (ST.pointing) stPoint(false);
  ST.rxp = null;
  ST.rxRun = true;
  const steps = stNote(k, { k: 'steps', steps: target === 'mobile' ? w.rx.appSteps : w.rx.steps(name), at: 0 });
  stTourOn('rx-started');
  let done = false;
  try {
    if (!(await stEnsureSite(k))) throw new Error('no site');
    const host = StudioWords.host(k.site);
    await stBoostSnapshot(k, host);
    let before = [];
    try { before = (await wb.studioBoost('get', host)) || []; } catch {}
    if (target === 'mobile') k.appBefore = before;
    const had = new Set(before.map((b) => `${b.id}|${b.name}`));
    wb.toHost({ type: 'studio-remix', wish: STRX_KEY({ wish, popular, tabs, target }) });
    const started = Date.now();
    let slow = false;
    for (;;) {
      await stSleep(stReduced() ? 600 : 1500);
      const passed = Date.now() - started;
      const at = Math.min(steps.steps.length - 1, Math.floor(passed / 8000));
      if (at !== steps.at) { steps.at = at; stRender(); }
      let list = [];
      try { list = (await wb.studioBoost('get', host)) || []; } catch {}
      const made = list.find((b) => /^Remix/i.test(b.name || '') && !had.has(`${b.id}|${b.name}`));
      if (made) {
        done = true;
        steps.at = steps.steps.length;
        k.remix = { id: made.id, popular, tabs, wish, name, mobile: target === 'mobile' };
        if (k.boost) { k.boost.changed = true; k.boost.undone = false; k.boost.showing = 'after'; }
        stNote(k, { k: 'c', html: target === 'mobile' ? esc(w.rx.appDone) : esc(w.rx.done(host, name)) });
        break;
      }
      if (!slow && passed > 120000) { slow = true; stNote(k, { k: 'c', html: esc(w.rx.slow) }); }
      if (passed > 360000) break;
    }
  } catch (err) { console.warn('Studio remix:', err); }
  finally {
    ST.rxRun = false;
    if (!done) { steps.failed = true; stNote(k, { k: 'c', html: esc(w.rx.failed) }); }
    stRender();
  }
  stTourOn(target === 'mobile' ? 'app-done' : 'remix-done', done);
  return done;
}

// «Приложение»: the remix as a working mobile app; again — the remix back as it was.
async function stAppToggle(c) {
  const k = c.k;
  const w = STW();
  if (!k.remix) { stNote(k, { k: 'c', html: esc(w.rx.appNeedsRemix), acts: [{ t: w.dock.remix, a: 'remix', pri: true }] }); return; }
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
  if (!c?.k?.site) return false;
  $('#st-input').value = '';
  say(c.k);
  if (it.kind === 'app') { stTourOn('app-words'); await stAppToggle(c); return true; }
  if (it.kind === 'contrast') { ST.toolsOpen = true; stTourOn('contrast-words'); await stToolRun(c, 'contrast'); return true; }
  if (it.kind === 'brand') { ST.toolsOpen = true; stTourOn('brand-words'); await stToolRun(c, 'system'); await stBrandFromSite(c.k, c.k.siteOpened); if (ST.brand) stTourOn('brand-saved'); return true; }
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
  stTourSay(w.remix(esc(StudioWords.host(u.href))), { hint: w.remixW, acts: stSkip() });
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
      if (!arg) { stTourSay(esc(w.noRemix)); return stTourPoint(); }
      stTourSay(w.afterRemix, { hint: w.appW, acts: stSkip() });
      stTourStep('app', '#st-resultbar [data-rb="app"]', d.app);
    }
    return;
  }
  if (s === 'app') {
    if (ev === 'rx-started') ST_COACH.hide();
    if (ev === 'app-done') { if (arg) stTourSay(esc(w.appOn)); stTourPoint(); }
    return;
  }
  if (s === 'point') {
    if (ev === 'point-on') { ST_COACH.hide(); toast(w.pointOn); }
    if (ev === 'said') stTourWipe(true);
    return;
  }
  if (s === 'wipe' && ev === 'ba') return stTourKit();
  if (s === 'kit') {
    if (ev === 'tools-on') ST_COACH.show('#st-resultbar [data-rb="tool"][data-tool="contrast"]', d.contrast);
    if (ev === 'contrast') {
      ST_COACH.hide();
      stTourSay(esc(arg == null ? w.contrastMaybe : arg > 0 ? w.contrastBad(arg) : w.contrastOk));
      stTourBrand();
    }
    return;
  }
  if (s === 'brand') {
    if (ev === 'system') ST_COACH.show('#st-resultbar [data-rb="savebrand"]', d.saveBrand);
    if (ev === 'brand-saved') {
      stTourSay(w.brandSaved);
      ST_COACH.show('.st-ctabs [data-pane="brand"]', STW().brand);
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
  if (!k?.boost?.changed || k.boost.undone) return stTourKit();
  stTourSay(w.wipe, { hint: w.wipeW, acts: stSkip() });
  stTourStep('wipe', '#st-resultbar [data-rb="ba"]', STW().dock.ba);
}
function stTourKit() {
  const w = STW().tour;
  stTourSay(w.kit, { hint: w.contrastW, acts: stSkip() });
  stTourStep('kit', '#st-resultbar [data-rb="tools"]', STW().dock.tools);
  if (ST.toolsOpen) ST_COACH.show('#st-resultbar [data-rb="tool"][data-tool="contrast"]', STW().dock.contrast);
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
  stTourSay(w.end, { acts: [{ t: w.finish, a: 'tour-end', pri: true }] });
}
function stTourSkip() {
  const s = ST.tour?.step;
  if (s === 'remix') { ST.rxp = null; stTourPoint(); }
  else if (s === 'app') stTourPoint();
  else if (s === 'point') { if (ST.pointing) stPoint(false); stTourWipe(false); }
  else if (s === 'wipe') stTourKit();
  else if (s === 'kit') stTourBrand();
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
