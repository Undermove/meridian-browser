/* Meridian Studio — the site beside a chat and what is done with it without a prompt: point at a
 * place and say what to change, Before / After, undo, the page tools (contrast, colours and fonts,
 * a lens, the phone). Loads after studio.js; uses its globals. Our own words may hold <b>; anything
 * else goes through esc().
 */

if (typeof ICON_PATHS === 'object' && !ICON_PATHS.mobile) {
  ICON_PATHS.mobile = '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>';
}

// ---------------------------------------------------------------- the site's context

// The chat in sight and its state.
function stCtx() {
  const t = stCurrent();
  return t ? { t, k: stTask(t) } : null;
}

// ---------------------------------------------------------------- the dock

function stDockHtml(k) {
  const w = STW();
  const d = w.dock;
  const b = k.boost;
  const changed = !!b?.changed && !b.undone;
  const btn = (rb, label, ic, on, title, extra = '') => `<button type="button" class="st-dbtn${on ? ' on' : ''}" data-rb="${rb}" title="${esc(title || label)}"${extra}>${ic}<span>${esc(label)}</span></button>`;
  const tools = ST.toolsOpen ? `<div class="st-dock-tools" role="group">${['contrast', 'system', 'lens', 'phone'].map((x) => `<button type="button" class="st-dbtn sm" data-rb="tool" data-tool="${x}">${esc(d[x])}</button>`).join('')}</div>` : '';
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
  if (a === 'point') { await stPoint(!ST.pointing); return; }
  if (a === 'tools') { ST.toolsOpen = !ST.toolsOpen; stRender(); return; }
  if (a === 'tool') return stToolRun(c, el?.dataset.tool || '');
  if (a === 'ba') {
    const b = k.boost;
    if (!b) return;
    try {
      if (b.showing !== 'before') { b.after = await wb.studioBoost('get', b.host); await wb.studioBoost('restore', b.host, b.before); b.showing = 'before'; }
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
  return true;
}

// ---------------------------------------------------------------- the site belongs to its task

// «Убрать сайт»: the tab beside Studio closes; the task keeps no site.
function stSiteClose(k) {
  if (ST.pointing) stPoint(false);
  ST.toolsOpen = false;
  wb.studioPoint?.('close').catch(() => {});
  // (The dock folds into «Инструменты ▸» above the input: the site comes back from there or by its key.)
  if (k) { if (k.site) k.lastSite = k.site; k.site = ''; k.siteOpened = false; k.resultOpened = ''; }
  stRender();
}
// Another task (or a new one): pointing off, the panels closed, and beside Studio that task's own
// site in its own state (its Boosts are the site's) — or nothing.
function stTaskSwitched() {
  // (Pointing off always — also when the page still shows its overlay from before.)
  if (ST.pointing) stPoint(false);
  else wb.studioPoint?.('stop').catch(() => {});
  ST.toolsOpen = false;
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

// Esc turns «Ткни и скажи» off wherever the focus is.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && typeof ST !== 'undefined' && ST.pointing && !e.defaultPrevented) stPoint(false);
});
