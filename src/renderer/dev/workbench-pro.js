/* Meridian Workbench Pro — customizations + plugins, secrets vault, sandboxed agents, hubs.
 *
 * Loaded after workbench.js and shares its globals (S, wb, $, esc, modal, toast, launch, …).
 * Everything privileged goes through window.workbench; main re-validates every argument.
 * Text from disk, plugins or terminals is rendered with textContent / esc().
 */

const PRO = {
  info: null,
  custom: null,            // last state from main
  settings: null,          // effective, validated settings
  plugins: new Map(),      // file -> { file, id, name, status: loading|active|error|inactive, error, disposers: [] }
  knownNames: new Map(),   // file -> the name a plugin gave itself (kept while it is off or gone)
  building: null,          // the plugin Claude is writing from «Write yourself a plugin»
  reg: { toolbar: new Map(), commands: new Map(), panels: new Map(), launchers: new Map(), keys: new Map() },
  pluginSig: null,
  activePanel: null,
  panelCleanup: null,
  vault: { items: [], unavailable: null },
  secretFiles: [],
  sandbox: null,
  hub: null,
  noticeKey: null,
};

const SAFE_ICONS = new Set(['bolt', 'play', 'code', 'terminal', 'globe', 'file', 'folder', 'star', 'pin', 'layers', 'shield', 'lock', 'reload', 'search', 'settings', 'eye', 'history', 'copy', 'link', 'archive', 'download']);
const cleanErr = (err) => String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// ======================================================================== settings.json

const DEFAULTS = {
  editor: { fontSize: 13, fontFamily: '', lineHeight: 20, minimap: false, wordWrap: 'off', tabSize: 2, theme: 'auto' },
  terminal: { fontSize: 12.5, fontFamily: '', lineHeight: 1.15, scrollSpeed: 1 },
  layout: { treeWidth: 240, terminalHeight: '38%', sidePanelWidth: 320, showTree: true, showStatusBar: true, terminalTabs: 'top', editorTabs: 'top' },
  ui: { accent: '', look: 'default' },
};

// The Workbench's looks, from the top of Customize. Kept apart from the person's own settings (in this
// page's storage, not in their files), laid over them, and taken off with «As it was».
// A look never hides the left pane: it holds Files, Changes (and Chats), not only the file tree.
const UI_SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, "Segoe UI", Roboto, sans-serif';
const PRESETS = {
  familiar: {
    label: wbLabel('Familiar'),
    about: wbLabel('Like a desktop code editor: files on the left, tabs on top, the terminal below, a status bar.'),
    settings: { editor: { fontFamily: '', minimap: true }, layout: { showTree: true, showStatusBar: true, editorTabs: 'top', terminalTabs: 'top', terminalHeight: '30%' }, ui: { look: 'default' } },
  },
  calm: {
    label: wbLabel('Calm'),
    about: wbLabel('Soft: a regular font in the editor, warm colours, rounded corners. Light or dark, as Meridian is.'),
    // The editor follows Meridian's light or dark, as the rest of the look does.
    settings: { editor: { fontFamily: UI_SANS, minimap: false }, ui: { look: 'soft' } },
  },
  minimal: {
    label: wbLabel('Minimal'),
    about: wbLabel('The editor and the agents: no status bar, hairline borders, the file tools on hover.'),
    settings: { editor: { minimap: false }, layout: { showStatusBar: false }, ui: { look: 'minimal' } },
  },
};
const lookName = (id) => PRESETS[id]?.label || wbLabel('Your own look');
// 'designer' was Calm's name before 1.5.4.
function activePreset() { const id = load('preset') === 'designer' ? 'calm' : load('preset'); return PRESETS[id] ? id : ''; }
function mergeSettings(base, over) {
  const out = { ...(base && typeof base === 'object' ? base : {}) };
  for (const [k, v] of Object.entries(over || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? mergeSettings(out[k], v) : v;
  return out;
}
function effectiveSettings(raw) { const p = activePreset(); return sanitizeSettings(p ? mergeSettings(raw, PRESETS[p].settings) : raw); }
async function setPreset(id, { quiet = false } = {}) {
  const before = activePreset();
  store('preset', PRESETS[id] ? id : '');
  const prev = PRO.settings;
  PRO.settings = effectiveSettings(PRO.custom?.safeMode ? null : activeSettings(PRO.custom));
  applySettings(prev);
  // Familiar shows the files in the left pane (it may have been on Changes or Chats).
  if (activePreset() === 'familiar' && before !== 'familiar') $('#view-files')?.click();
  if (!quiet && before !== activePreset()) {
    toastAction(activePreset() ? `${lookName(activePreset())} applied` : wbLabel('Back to your own look'), wbLabel('Undo'), () => setPreset(before, { quiet: true }));
  }
  if (PRO.activePanel === 'customize') renderPanel();
}

// A toast with one button (Undo), a little longer than a plain one.
function toastAction(text, label, onClick, timeout = 5000) {
  const el = document.createElement('div');
  el.className = 'toast toast-action';
  el.append(h('span', '', text));
  const b = h('button', '', label);
  b.addEventListener('click', () => { onClick(); close(); });
  el.append(b);
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const close = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); };
  setTimeout(close, timeout);
}

// A small picture of the Workbench in a look: the left pane, editor lines, a terminal and (unless the
// look takes it off) the status bar. Drawn with the page's own colours, so it follows the space colour.
function lookThumb(id) {
  const t = h('div', `look-thumb look-thumb-${id || 'default'}`);
  t.setAttribute('aria-hidden', 'true');
  const left = h('div', 'lt-left');
  for (let i = 0; i < 4; i++) left.appendChild(h('i'));
  const main = h('div', 'lt-main');
  const lines = h('div', 'lt-lines');
  for (let i = 0; i < 4; i++) lines.appendChild(h('i'));
  main.append(h('div', 'lt-tabs'), lines, h('div', 'lt-term'));
  t.append(left, main, h('div', 'lt-status'));
  return t;
}

function sanitizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v, min, max, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
  const font = (v) => (typeof v === 'string' && v.length <= 200 && !/[;{}<>\\]/.test(v) ? v : '');
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const e = r.editor || {}, t = r.terminal || {}, l = r.layout || {}, u = r.ui || {};
  return {
    editor: {
      fontSize: num(e.fontSize, 8, 40, DEFAULTS.editor.fontSize), fontFamily: font(e.fontFamily), lineHeight: num(e.lineHeight, 0, 80, DEFAULTS.editor.lineHeight),
      minimap: typeof e.minimap === 'boolean' ? e.minimap : false, wordWrap: pick(e.wordWrap, ['off', 'on', 'bounded', 'wordWrapColumn'], 'off'),
      tabSize: Math.round(num(e.tabSize, 1, 16, 2)), theme: pick(e.theme, ['auto', 'light', 'dark', 'hc-black', 'hc-light'], 'auto'),
    },
    terminal: { fontSize: num(t.fontSize, 8, 40, DEFAULTS.terminal.fontSize), fontFamily: font(t.fontFamily), lineHeight: num(t.lineHeight, 1, 3, DEFAULTS.terminal.lineHeight), scrollSpeed: num(t.scrollSpeed, 0.1, 10, DEFAULTS.terminal.scrollSpeed) },
    layout: {
      treeWidth: Math.round(num(l.treeWidth, 120, 800, DEFAULTS.layout.treeWidth)),
      terminalHeight: typeof l.terminalHeight === 'string' && /^\d{1,4}(\.\d+)?(px|%|vh)$/.test(l.terminalHeight) ? l.terminalHeight : DEFAULTS.layout.terminalHeight,
      sidePanelWidth: Math.round(num(l.sidePanelWidth, 200, 900, DEFAULTS.layout.sidePanelWidth)),
      showTree: typeof l.showTree === 'boolean' ? l.showTree : true,
      showStatusBar: typeof l.showStatusBar === 'boolean' ? l.showStatusBar : true,
      terminalTabs: pick(l.terminalTabs, ['top', 'left'], 'top'),
      editorTabs: pick(l.editorTabs, ['top', 'left'], 'top'),
    },
    ui: { accent: typeof u.accent === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(u.accent) ? u.accent : '', look: pick(u.look, ['default', 'soft', 'minimal'], 'default') },
  };
}

// Hooks read by workbench.js
function proEditorTheme() { return PRO.settings?.editor.theme || 'auto'; }
function proTerminalOptions() { const t = PRO.settings?.terminal; return t ? { fontSize: t.fontSize, fontFamily: t.fontFamily, lineHeight: t.lineHeight, scrollSpeed: t.scrollSpeed } : {}; }

function applySettings(prev) {
  const s = PRO.settings;
  const root = document.documentElement.style;
  if (S.editor && S.monaco) {
    S.editor.updateOptions({
      fontSize: s.editor.fontSize, fontFamily: s.editor.fontFamily || cssVar('--mono'), lineHeight: s.editor.lineHeight,
      minimap: { enabled: s.editor.minimap }, wordWrap: s.editor.wordWrap,
    });
    for (const t of S.tabs) t.model?.updateOptions({ tabSize: s.editor.tabSize });
    S.monaco.editor.setTheme(editorThemeName());
  }
  for (const t of S.terms) {
    t.xterm.options.fontSize = s.terminal.fontSize;
    t.xterm.options.fontFamily = s.terminal.fontFamily || cssVar('--mono');
    t.xterm.options.lineHeight = s.terminal.lineHeight;
  }
  fitActive();
  // Layout: only override what settings.json actually changes (dragging the grips still works).
  const changed = (k) => !prev || prev.layout[k] !== s.layout[k];
  if (changed('treeWidth') && (prev || s.layout.treeWidth !== DEFAULTS.layout.treeWidth)) root.setProperty('--tree-w', s.layout.treeWidth + 'px');
  if (changed('terminalHeight') && (prev || s.layout.terminalHeight !== DEFAULTS.layout.terminalHeight)) root.setProperty('--term-h', s.layout.terminalHeight);
  if (changed('sidePanelWidth') && (prev || s.layout.sidePanelWidth !== DEFAULTS.layout.sidePanelWidth)) root.setProperty('--side-w', s.layout.sidePanelWidth + 'px');
  $('#tree-pane').hidden = !s.layout.showTree;
  $('#tree-grip').hidden = !s.layout.showTree;
  // The status bar, the tab bars' places (top, or a list on the left) and the soft look.
  const body = document.body;
  body.classList.toggle('wb-no-statusbar', !s.layout.showStatusBar);
  body.dataset.termTabs = s.layout.terminalTabs;
  body.dataset.editorTabs = s.layout.editorTabs;
  body.dataset.look = s.ui.look;
  if (!prev || prev.layout.terminalTabs !== s.layout.terminalTabs || prev.layout.editorTabs !== s.layout.editorTabs || prev.layout.showStatusBar !== s.layout.showStatusBar) requestAnimationFrame(() => { fitActive(); S.editor?.layout(); });
  if (s.ui.accent) applySpace(s.ui.accent);
  else if (prev?.ui.accent && PRO.hostSpace) applySpace(PRO.hostSpace);
}

// The space colour from the host, unless settings.json pins an accent.
const baseApplySpace = applySpace;
// eslint-disable-next-line no-global-assign
applySpace = (color) => { if (color !== PRO.settings?.ui.accent) PRO.hostSpace = color; baseApplySpace(PRO.settings?.ui.accent || color); };

// ======================================================================== customizations: load + hot reload

async function reloadCustom({ quiet = false } = {}) {
  let st;
  try { st = await wb.customState(); } catch (err) { console.error(err); return; }
  PRO.custom = st;
  noticeCustomChange(st);
  const prev = PRO.settings;
  PRO.settings = effectiveSettings(st.safeMode ? null : activeSettings(st));
  applySettings(prev);
  // user.css: the <link> (cache-busted by mtime), or its text without the blocks that are off.
  applyUserCss(st);
  // (Only the plugins' switches reload plugins; a style's or a setting's doesn't.)
  const sig = JSON.stringify([st.safeMode, (st.disabled || []).filter((k) => /\.js$/.test(k)), (st.plugins || []).map((p) => [p.file, p.mtimeMs, p.sha256, p.approved])]);
  if (sig !== PRO.pluginSig) {
    const hadPlugins = PRO.plugins.size > 0;
    PRO.pluginSig = sig;
    await loadPlugins();
    if (!quiet && Date.now() >= (PRO.quietUntil || 0) && (hadPlugins || PRO.plugins.size)) toast(st.safeMode ? wbLabel('Safe Mode: customizations are off') : `Plugins reloaded (${[...PRO.plugins.values()].filter((p) => p.status === 'active').length} active)`);
  }
  renderCustomStatus();
  // Drawn again only when something it shows changed (a reload that changes nothing, like the one
  // after a switch, leaves the rows under the pointer as they are).
  const view = customView(st);
  if (PRO.activePanel === 'customize' && view !== PRO.customView) renderPanel();
  PRO.customView = view;
  const pending = st.safeMode || st.unavailable ? [] : (st.plugins || []).filter((p) => !p.approved && !(st.disabled || []).includes(p.file));
  // Styles and plugin files (user.css, .css, .svg…) aren't used until approved either.
  const assets = st.safeMode || st.unavailable ? [] : (st.assets || []).filter((a) => !a.approved);
  if (pending.length) {
    notice('plugins-pending', `${pending.length === 1 ? `Plugin ${pending[0].file} is` : `${pending.length} plugins are`} waiting for your approval before ${pending.length === 1 ? 'it runs' : 'they run'}${assets.length ? ` (and ${assets.length} style file${assets.length === 1 ? '' : 's'})` : ''}.`, [
      { label: wbLabel('Review…'), accent: true, run: approvePlugins },
      { label: wbLabel('Customize'), run: () => openPanel('customize') },
    ]);
  } else if (assets.length && PRO.noticeKey === 'custom-change') {
    // The change card for that style asks already ("Use it").
  } else if (assets.length) {
    notice('plugins-pending', `${assets.length === 1 ? `${assets[0].file} is` : `${assets.length} style files are`} waiting for your approval before the Workbench uses ${assets.length === 1 ? 'it' : 'them'}.`, [
      { label: wbLabel('Review…'), accent: true, run: approvePlugins },
      { label: wbLabel('Customize'), run: () => openPanel('customize') },
    ]);
  } else hideNotice('plugins-pending');
}

function disposePlugin(rec) {
  for (const d of rec.disposers.splice(0).reverse()) { try { d(); } catch (err) { console.warn('plugin cleanup failed', rec.file, err); } }
}

async function loadPlugins() {
  PRO.reloading = true; // keep a plugin's open panel while its plugin reloads
  try { await loadPluginsInner(); } finally { PRO.reloading = false; }
  if (PRO.activePanel && !panelById(PRO.activePanel)) closePanel();
  else if (PRO.activePanel && PRO.reg.panels.has(PRO.activePanel)) renderPanel();
}

async function loadPluginsInner() {
  for (const rec of PRO.plugins.values()) disposePlugin(rec);
  PRO.plugins.clear();
  for (const el of document.querySelectorAll('script[data-plugin]')) el.remove();
  const st = PRO.custom;
  if (!st || st.safeMode || st.unavailable) { renderPluginUi(); return; }
  for (const p of st.plugins || []) {
    const rec = { file: p.file, id: p.file, name: p.file.replace(/\.js$/, ''), status: 'loading', error: null, disposers: [] };
    PRO.plugins.set(p.file, rec);
    if ((st.disabled || []).includes(p.file)) { rec.status = 'off'; continue; }
    if (!p.approved) { rec.status = 'pending'; rec.error = p.everApproved ? 'Changed since you approved it — approve again to run it' : wbLabel('New — approve it to run it'); continue; }
    PRO.everLoadedPlugins = true;
    // The page's start runs plugin code from here on: a start that ends here counts as failed.
    if (PRO.bootGuard && !PRO.bootGuard.armed) {
      PRO.bootGuard.armed = true;
      try { sessionStorage.setItem(BOOT_KEY, String(PRO.bootGuard.failed + 1)); } catch {}
    }
    await new Promise((resolve) => {
      const el = document.createElement('script');
      el.dataset.plugin = p.file;
      el.src = `/custom/plugins/${encodeURIComponent(p.file)}?v=${Math.round(p.mtimeMs)}`;
      el.onload = () => { if (rec.status === 'loading') { rec.status = 'inactive'; rec.error = 'The file didn’t call workbenchPlugin(...)'; } resolve(); };
      el.onerror = () => { rec.status = 'error'; rec.error = rec.error || wbLabel('Failed to load'); resolve(); };
      document.body.appendChild(el);
    });
  }
  renderPluginUi();
}

// Errors thrown at load time or later from plugin code are pinned on the plugin.
window.addEventListener('error', (e) => {
  const m = /\/custom\/plugins\/([^?#]+)/.exec(e.filename || '');
  if (!m) return;
  const rec = PRO.plugins.get(decodeURIComponent(m[1]));
  if (rec) { rec.status = 'error'; rec.error = `${e.message} (line ${e.lineno})`; renderCustomStatus(); if (PRO.activePanel === 'customize') renderPanel(); }
});

function guarded(rec, fn, what) {
  return (...args) => {
    try { return fn(...args); } catch (err) {
      rec.status = 'error'; rec.error = `${what}: ${err.message}`;
      toast(`Plugin ${rec.name}: ${err.message}`, 4000);
      renderCustomStatus();
      return undefined;
    }
  };
}

function makeApi(rec) {
  const key = (id) => `${rec.file}:${String(id || '').slice(0, 60)}`;
  const track = (map, k, v, rerender) => {
    map.set(k, v);
    rerender();
    rec.disposers.push(() => { if (map.get(k) === v) { map.delete(k); rerender(); } });
  };
  const api = {
    toolbar: {
      add: ({ id, label, icon: ic, title, onClick } = {}) => track(PRO.reg.toolbar, key(id), {
        label: String(label || '').slice(0, 40), icon: SAFE_ICONS.has(ic) ? ic : null, title: String(title || label || '').slice(0, 200), onClick: guarded(rec, onClick || (() => {}), 'toolbar'), plugin: rec,
      }, renderPluginToolbar),
    },
    commands: {
      add: ({ id, title, run, keybinding } = {}) => {
        const cmd = { id: key(id), title: String(title || id || '').slice(0, 100), run: guarded(rec, run || (() => {}), 'command'), plugin: rec, keybinding: keybinding ? String(keybinding) : null };
        track(PRO.reg.commands, cmd.id, cmd, () => {});
        if (cmd.keybinding) api.keybindings.add(cmd.keybinding, cmd.run);
      },
    },
    keybindings: {
      add: (combo, fn) => {
        const k = normalizeCombo(String(combo || ''));
        if (!k) throw new Error(`Invalid keybinding “${combo}”`);
        track(PRO.reg.keys, `${rec.file}:${k}`, { combo: k, run: guarded(rec, fn, 'keybinding') }, () => {});
      },
    },
    panels: {
      add: ({ id, title, icon: ic, render } = {}) => track(PRO.reg.panels, key(id), {
        title: String(title || id || 'Panel').slice(0, 40), icon: SAFE_ICONS.has(ic) ? ic : 'layers', render: guarded(rec, render || (() => {}), 'panel'), plugin: rec,
      }, () => { renderSideTabs(); if (PRO.activePanel === key(id) && !PRO.reloading) renderPanel(); }),
    },
    launchers: {
      add: ({ id, label, command, mark, color } = {}) => {
        if (typeof command !== 'string' || !command.trim() || command.length > 2000) throw new Error('launcher needs a command');
        track(PRO.reg.launchers, key(id), {
          label: String(label || id || 'Run').slice(0, 30), command, mark: String(mark || (label || 'R')[0]).slice(0, 2),
          color: /^#[0-9a-f]{3,8}$/i.test(color || '') ? color : '#7a808c', plugin: rec,
        }, renderLauncher);
      },
    },
    agent: { ask: (text) => askAgent(String(text || '')) },
    terminal: { run: (command, opts) => runInShell(String(command || ''), opts) },
    files: {
      read: async (rel) => { const f = await wb.read(String(rel)); if (f.content === undefined) throw new Error('not a text file'); return f.content; },
      write: (rel, text) => wb.write(String(rel), String(text)),
      open: (rel) => openFile(String(rel), { focus: true }),
    },
    project: () => (S.project ? { root: S.project.root, name: S.project.name } : null),
    settings: () => JSON.parse(JSON.stringify(PRO.settings)),
    on: (event, fn) => {
      if (!['project', 'file-open', 'file-save'].includes(event)) throw new Error(`Unknown event “${event}”`);
      const h = (e) => guarded(rec, fn, event)(e.detail);
      bus.addEventListener(event, h);
      rec.disposers.push(() => bus.removeEventListener(event, h));
    },
    toast: (text) => toast(String(text).slice(0, 300)),
    css: (text) => {
      const el = document.createElement('style');
      el.dataset.pluginStyle = rec.file;
      el.textContent = String(text);
      document.head.appendChild(el);
      rec.disposers.push(() => el.remove());
    },
    el: (tag, props, ...children) => {
      const el = document.createElement(String(tag));
      for (const [k, v] of Object.entries(props || {})) {
        if (/^(innerHTML|outerHTML|srcdoc)$/i.test(k)) throw new Error(`api.el: ${k} is not allowed — use text children`);
        if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), guarded(rec, v, k));
        else if (k in el) el[k] = v; else el.setAttribute(k, String(v));
      }
      for (const c of children.flat()) if (c !== null && c !== undefined) el.append(c instanceof Node ? c : String(c));
      return el;
    },
  };
  return Object.freeze(api);
}

// workbenchPlugin({ id, name }, (api) => { ... }) — called by plugin files while they load.
window.workbenchPlugin = (meta, setup) => {
  const file = document.currentScript?.dataset.plugin;
  const rec = file && PRO.plugins.get(file);
  if (!rec) { console.warn('workbenchPlugin() must be called from a plugin file in plugins/ while it loads'); return; }
  if (rec.status !== 'loading') return; // one registration per file
  if (typeof meta === 'function') { setup = meta; meta = {}; }
  rec.id = String(meta?.id || rec.name).slice(0, 60);
  rec.name = String(meta?.name || rec.id).slice(0, 80);
  rec.status = 'active';
  try {
    const cleanup = setup(makeApi(rec));
    if (typeof cleanup === 'function') rec.disposers.push(cleanup);
  } catch (err) {
    rec.status = 'error';
    rec.error = err.message;
    disposePlugin(rec);
  }
};

function renderPluginUi() { renderPluginToolbar(); renderLauncher(); renderSideTabs(); renderCustomStatus(); }

function renderPluginToolbar() {
  const bar = $('#plugin-toolbar');
  // The built-in «Review my changes»: only when there is something to review, saying what it does.
  const changed = typeof SCM !== 'undefined' && SCM.repo ? SCM.staged.length + SCM.changes.length : 0;
  const isReview = (k, b) => b.plugin.id === 'review-my-changes' && k.endsWith(':review');
  bar.replaceChildren(...[...PRO.reg.toolbar.entries()].filter(([k, b]) => !isReview(k, b) || changed > 0).map(([k, b]) => {
    const el = document.createElement('button');
    el.className = 'launch plugin-btn';
    const review = isReview(k, b);
    el.title = review ? (WB_RU ? 'Claude посмотрит ваши незакоммиченные правки' : wbLabel('Claude looks over your uncommitted changes')) : `${b.title}\n(plugin: ${b.plugin.name})`;
    const label = review ? `${WB_RU ? 'Проверить изменения' : wbLabel('Review changes')} (${changed})` : b.label;
    if (b.icon) { const i = document.createElement('span'); i.className = 'ic-slot'; i.dataset.icon = b.icon; el.appendChild(i); el.classList.add('has-icon'); }
    if (label) { const l = document.createElement('span'); l.className = 'pl-label'; l.textContent = label; el.appendChild(l); }
    // Short of room (fitTopbar): the icon and the count, the whole label on hover.
    if (review) { const c = document.createElement('span'); c.className = 'pl-count'; c.textContent = String(changed); el.appendChild(c); el.title = `${label}\n${el.title}`; }
    el.dataset.label = label || b.title || '';
    el.addEventListener('click', () => b.onClick());
    return el;
  }));
  iconize(bar);
  if (typeof fitTopbar === 'function') fitTopbar();
}

async function runInShell(command, { title } = {}) {
  if (!command.trim()) return null;
  const t = await launch('shell');
  if (!t) return null;
  if (title) { t.title = String(title).slice(0, 40); renderTermTabs(); }
  wb.ptyWrite(t.id, command.replace(/[\r\n]+$/, '') + '\r');
  return { id: t.id };
}

// ======================================================================== keybindings + command palette

function normalizeCombo(s) {
  const parts = s.split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const key = parts.pop().toLowerCase();
  const mods = new Set();
  for (const p of parts.map((x) => x.toLowerCase())) {
    if (['mod', 'cmdorctrl', 'commandorcontrol'].includes(p)) mods.add('mod');
    else if (['cmd', 'command', 'meta'].includes(p)) mods.add(IS_MAC ? 'mod' : 'meta');
    else if (['ctrl', 'control'].includes(p)) mods.add(IS_MAC ? 'ctrl' : 'mod');
    else if (['alt', 'option', 'opt'].includes(p)) mods.add('alt');
    else if (p === 'shift') mods.add('shift');
    else return null;
  }
  if (!key || key.length > 12) return null;
  return [...[...mods].sort(), key].join('+');
}

function comboOf(e) {
  const mods = [];
  if (IS_MAC ? e.metaKey : e.ctrlKey) mods.push('mod');
  if (IS_MAC && e.ctrlKey) mods.push('ctrl');
  if (!IS_MAC && e.metaKey) mods.push('meta');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  let key = (e.code && /^Key[A-Z]$/.test(e.code)) ? e.code.slice(3).toLowerCase() : (e.code && /^Digit\d$/.test(e.code)) ? e.code.slice(5) : String(e.key || '').toLowerCase();
  return [...mods.sort(), key].join('+');
}

function builtinCommands() {
  const st = PRO.sandbox;
  const c = [
    { id: 'open-folder', title: 'Open Folder…', run: pickProject },
    { id: 'new-hub', title: 'New Hub…', run: newHubWizard },
    { id: 'open-as-hub', title: 'Open Existing Folder as Hub…', run: openAsHub },
    { id: 'hub-panel', title: 'Hub: Show Conventions and Recent Files', run: () => openPanel('hub') },
    { id: 'secrets', title: 'Secrets: Open Vault', run: () => openPanel('secrets') },
    { id: 'secret-add', title: 'Secrets: Add a Secret…', run: () => editSecret() },
    { id: 'secret-scan', title: 'Secrets: Scan Project for Secret Files', run: () => scanSecrets({ announce: true }) },
    { id: 'customize-claude', title: 'Customize Workbench with AI', run: customizeWithClaude },
    { id: 'customize', title: 'Customize: Looks, Plugins and Safe Mode', run: () => openPanel('customize') },
    { id: 'reload-custom', title: 'Customize: Reload Customizations', run: () => { PRO.pluginSig = null; reloadCustom(); } },
    { id: 'safe-mode', title: PRO.custom?.safeMode ? 'Safe Mode: Turn Off (load customizations)' : 'Safe Mode: Turn On (no customizations)', run: () => setSafeMode(!PRO.custom?.safeMode) },
    { id: 'shell', title: 'Terminal: New Shell', run: () => launch('shell') },
  ];
  if (st?.running) {
    for (const k of ['sandbox-claude', 'sandbox-codex', 'sandbox-shell']) c.push({ id: k, title: `Sandbox: ${AGENT_UI[k].label}`, run: () => launch(k) });
    c.push({ id: 'sandbox-net', title: `Sandbox: Turn Network ${PRO.info?.sandboxNetwork === false ? 'On' : 'Off'}`, run: () => setSandboxNetwork(PRO.info?.sandboxNetwork === false) });
  }
  for (const [id, l] of PRO.reg.launchers) c.push({ id, title: `Run: ${l.label} (${l.command.slice(0, 40)})`, run: () => runInShell(l.command, { title: l.label }) });
  return c.map(cmd => ({ ...cmd, displayTitle: wbLabel(cmd.title) }));
}

function commandPalette() {
  const all = [...builtinCommands(), ...[...PRO.reg.commands.values()].map((x) => ({ ...x, title: x.title, hint: x.plugin.name }))];
  modal(`<input id="pal-input" spellcheck="false" placeholder="${wbLabel('Type a command…')}"><div id="pal-list" class="pal-list"></div>`, (m, close) => {
    m.classList.add('palette');
    const input = $('#pal-input', m);
    const list = $('#pal-list', m);
    let idx = 0;
    let shown = [];
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      shown = all.filter((c) => !q || q.split(/\s+/).every((w) => c.title.toLowerCase().includes(w) || c.displayTitle?.toLowerCase().includes(w))).slice(0, 14);
      idx = Math.min(idx, Math.max(0, shown.length - 1));
      list.replaceChildren(...shown.map((c, i) => {
        const row = document.createElement('div');
        row.className = 'pal-row' + (i === idx ? ' active' : '');
        const t = document.createElement('span'); t.textContent = c.displayTitle ?? c.title; row.appendChild(t);
        if (c.hint) { const h = document.createElement('span'); h.className = 'hint'; h.textContent = c.hint; row.appendChild(h); }
        row.addEventListener('mousedown', (e) => { e.preventDefault(); run(c); });
        return row;
      }));
      if (!shown.length) list.innerHTML = `<div class="pal-empty muted">${wbLabel('No matching commands')}</div>`;
    };
    const run = (c) => { close(); setTimeout(() => c.run(), 0); };
    input.addEventListener('input', () => { idx = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(shown.length - 1, idx + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      if (e.key === 'Enter' && shown[idx]) run(shown[idx]);
      if (e.key === 'Escape') close();
    });
    draw();
    input.focus();
  });
}

function initProKeys() {
  window.addEventListener('keydown', (e) => {
    if (e.type !== 'keydown' || e.repeat) return;
    const combo = comboOf(e);
    // (Studio has a list of its own: studio-overview.js.)
    if (combo === 'mod+shift+p' && !document.body.classList.contains('studio-view')) { e.preventDefault(); e.stopPropagation(); commandPalette(); return; }
    for (const k of PRO.reg.keys.values()) {
      if (k.combo === combo) { e.preventDefault(); e.stopPropagation(); k.run(); return; }
    }
  }, true);
}

// ======================================================================== side panels

const BUILTIN_PANELS = {
  hub: { title: wbLabel('Hub'), icon: 'layers', render: renderHubPanel },
  secrets: { title: wbLabel('Secrets'), icon: 'lock', render: renderSecretsPanel },
  customize: { title: wbLabel('Customize'), icon: 'settings', render: renderCustomizePanel },
};

function panelById(id) { return BUILTIN_PANELS[id] || PRO.reg.panels.get(id); }

function openPanel(id) {
  if (!S.project && id !== 'customize' && id !== 'secrets') { toast(wbLabel('Open a project first')); return; }
  if (!S.project) { $('#welcome').hidden = true; $('#main').hidden = false; }
  if (!panelById(id)) return;
  PRO.activePanel = id;
  $('#side-pane').hidden = false;
  $('#side-grip').hidden = false;
  renderSideTabs();
  renderPanel();
}

function closePanel() {
  try { PRO.panelCleanup?.(); } catch {}
  PRO.panelCleanup = null;
  PRO.activePanel = null;
  $('#side-pane').hidden = true;
  $('#side-grip').hidden = true;
  if (!S.project) renderWelcome();
  renderSideTabs();
  fitActive();
}

function renderSideTabs() {
  const tabs = $('#side-tabs');
  const ids = [...Object.keys(BUILTIN_PANELS), ...PRO.reg.panels.keys()];
  tabs.replaceChildren(...ids.map((id) => {
    const p = panelById(id);
    const b = document.createElement('button');
    b.className = 'side-tab' + (PRO.activePanel === id ? ' active' : '');
    b.title = p.plugin ? `${p.title} (plugin: ${p.plugin.name})` : p.title;
    b.innerHTML = icon(p.icon, 13);
    const l = document.createElement('span'); l.textContent = p.title; b.appendChild(l);
    b.addEventListener('click', () => openPanel(id));
    return b;
  }));
  for (const [id, btn] of [['hub', '#btn-hub'], ['secrets', '#btn-secrets'], ['customize', '#btn-customize'], ['insights', '#limits-chip']]) $(btn)?.classList.toggle('on', PRO.activePanel === id);
  if (PRO.activePanel && !panelById(PRO.activePanel) && !PRO.reloading) closePanel();
}

function renderPanel() {
  // A reload while a row's «⋯» menu is open waits until it closes (the menu stays under the pointer).
  if ((PRO.pluginMenu?.isConnected || PRO.renaming) && PRO.activePanel === 'customize') { PRO.renderPending = true; return; }
  PRO.renderPending = false;
  try { PRO.panelCleanup?.(); } catch {}
  PRO.panelCleanup = null;
  const body = $('#side-body');
  body.replaceChildren();
  const p = panelById(PRO.activePanel);
  if (!p) return;
  const el = document.createElement('div');
  el.className = 'panel';
  body.appendChild(el);
  const cleanup = p.render(el);
  if (typeof cleanup === 'function') PRO.panelCleanup = cleanup;
  iconize(el);
}

function initSidePane() {
  $('#btn-hub').addEventListener('click', () => (PRO.activePanel === 'hub' ? closePanel() : openPanel('hub')));
  $('#btn-secrets').addEventListener('click', () => (PRO.activePanel === 'secrets' ? closePanel() : openPanel('secrets')));
  $('#btn-customize').addEventListener('click', () => (PRO.activePanel === 'customize' ? closePanel() : openPanel('customize')));
  $('#side-close').addEventListener('click', closePanel);
  const sw = Number(load('sideW')); if (sw) document.documentElement.style.setProperty('--side-w', sw + 'px');
  $('#side-grip').addEventListener('mousedown', (e) => {
    e.preventDefault();
    document.body.classList.add('resizing');
    const move = (ev) => {
      const w = Math.round(Math.min(Math.max(220, window.innerWidth - ev.clientX), window.innerWidth * 0.6));
      document.documentElement.style.setProperty('--side-w', w + 'px');
      store('sideW', w);
    };
    const up = () => { document.body.classList.remove('resizing'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); fitActive(); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
}

// small DOM helpers for panels
function h(tag, cls, text) { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; }
function btn(label, cls, onClick, title) { const b = h('button', `btn small ${cls || ''}`, label); if (title) b.title = title; b.addEventListener('click', onClick); return b; }
const fmtTime = (ms) => { const d = new Date(ms); return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`; };

// ======================================================================== notice bar

function notice(key, text, actions = [], { icon: ic = 'shield', closable = true } = {}) {
  const bar = $('#notice');
  PRO.noticeKey = key;
  bar.replaceChildren();
  bar.className = '';
  const msg = h('span', 'msg', text);
  bar.append(h('span', 'ic-slot', ''), msg);
  bar.firstChild.dataset.icon = ic;
  for (const a of actions) bar.appendChild(btn(a.label, a.accent ? 'accent' : '', () => { if (!a.keep) hideNotice(key); a.run(); }));
  if (closable) {
    const x = h('button', 'icon-btn small');
    x.title = wbLabel('Dismiss');
    x.innerHTML = icon('x', 12);
    x.addEventListener('click', () => { hideNotice(key); try { localStorage.setItem('wb.dismiss.' + key, '1'); } catch {} });
    bar.appendChild(x);
  }
  bar.hidden = false;
  iconize(bar);
}
// hideNotice(key) hides that notice if it's showing; hideNotice('*') hides whatever is showing.
function hideNotice(key) { if (key && (key === '*' || PRO.noticeKey === key)) { $('#notice').hidden = true; PRO.noticeKey = null; } }
const dismissed = (key) => { try { return localStorage.getItem('wb.dismiss.' + key) === '1'; } catch { return false; } };

// ======================================================================== secrets vault

async function refreshVault() {
  try { PRO.vault = await wb.vaultList(); } catch (err) { PRO.vault = { items: [], unavailable: cleanErr(err) }; }
  renderVaultStatus();
  if (PRO.activePanel === 'secrets') renderPanel();
  return PRO.vault;
}

function renderVaultStatus() {
  const el = $('#status-vault');
  const n = PRO.vault.items?.length || 0;
  el.hidden = !n;
  el.innerHTML = '<span></span>';
  el.lastChild.textContent = `${n} secret${n === 1 ? '' : 's'}`;
  el.title = `${n} vault secret${n === 1 ? '' : 's'} that terminals and agents in this project get as environment variables (values stay hidden). Click to manage.\n${(PRO.vault.items || []).map((i) => `${i.name}${i.scope === 'project' ? ' (project)' : ''}`).join('\n')}`;
}

function editSecret(existing = null, preset = {}) {
  const unavailable = PRO.vault.unavailable;
  if (unavailable) { toast(unavailable, 5000); return; }
  const hasProject = !!S.project;
  modal(`<h3>${existing ? wbLabel('Edit secret') : wbLabel('Add a secret')}</h3>
    <label class="field"><span>${wbLabel('Name')}</span><input id="sec-name" spellcheck="false" placeholder="OPENAI_API_KEY"></label>
    <label class="field"><span>${wbLabel('Value')}${existing ? ` <em class="muted">${wbLabel('(leave empty to keep the current value)')}</em>` : ''}</span><input id="sec-value" type="password" spellcheck="false" autocomplete="off"></label>
    <label class="field"><span>${wbLabel('Available in')}</span><select id="sec-scope"><option value="project">${wbLabel('This project only')}</option><option value="global">${wbLabel('All projects')}</option></select></label>
    <label class="field"><span>${wbLabel('Note — where it’s used')}</span><input id="sec-note" spellcheck="false" placeholder="${WB_KO ? '예: 배포 스크립트, 샌드박스의 Claude' : wbZh('e.g. deploy script, Claude in sandbox')}"></label>
    <label class="check"><input type="checkbox" id="sec-sandbox">${wbLabel('Pass to sandboxed agents in this project by default')} <span class="muted small">${wbLabel('(project secrets only)')}</span></label>
    <p class="muted small">${wbLabel('Encrypted with your system’s secure storage. It reaches terminals and agents that Meridian starts on this computer as the environment variable of this name — never as text in files or chat. Sandboxes only get the secrets you pick when you start one.')}</p>
    <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn accent" data-a="ok">${existing ? wbLabel('Save') : wbLabel('Add to vault')}</button></div>`, (m, close) => {
    const name = $('#sec-name', m), value = $('#sec-value', m), scope = $('#sec-scope', m), note = $('#sec-note', m);
    name.value = existing?.name || preset.name || '';
    note.value = existing?.note || preset.note || '';
    scope.value = existing ? existing.scope : (preset.scope || (hasProject ? 'project' : 'global'));
    if (!hasProject) { scope.querySelector('[value="project"]').disabled = true; scope.value = existing?.scope === 'project' ? 'project' : 'global'; }
    if (preset.value) value.value = preset.value;
    const sbx = $('#sec-sandbox', m);
    sbx.checked = !!existing?.sandbox;
    const syncSbx = () => { sbx.disabled = scope.value !== 'project'; if (sbx.disabled) sbx.checked = false; };
    scope.addEventListener('change', syncSbx);
    syncSbx();
    (existing || preset.name ? value : name).focus();
    name.addEventListener('input', () => { const p = name.selectionStart; name.value = name.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'); name.setSelectionRange(p, p); });
    const submit = async () => {
      try {
        await wb.vaultSet({ id: existing?.id, name: name.value.trim(), value: value.value ? value.value : (existing ? undefined : ''), scope: scope.value, note: note.value.trim(), sandbox: sbx.checked });
        value.value = '';
        close();
        toast(`${name.value.trim()} saved — new terminals and agents get it`);
        refreshVault();
      } catch (err) { toast(cleanErr(err), 5000); }
    };
    m.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') submit(); if (e.key === 'Escape') close(); });
    m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'ok') submit(); if (a === 'cancel') close(); });
  });
}

function renderSecretsPanel(el) {
  const v = PRO.vault;
  const head = h('div', 'panel-head');
  head.append(h('h2', '', wbLabel('Secrets vault')), btn(wbLabel('Add…'), 'accent', () => editSecret()));
  el.appendChild(head);
  el.appendChild(h('p', 'muted small', wbLabel('API keys and tokens, encrypted with your system’s secure storage. Terminals and agents started here get them as environment variables; agents never see them as text.')));
  if (v.unavailable) el.appendChild(h('p', 'warn-box', v.unavailable));
  const list = h('div', 'sec-list');
  if (!v.items?.length && !v.unavailable) list.appendChild(h('div', 'empty muted', wbLabel('No secrets yet. Paste a key into a terminal and Meridian will offer to store it, or click Add.')));
  for (const it of v.items || []) {
    const row = h('div', 'sec-row');
    const top = h('div', 'sec-top');
    top.append(h('span', 'sec-name', it.name), h('span', `badge ${it.scope}`, it.scope === 'project' ? (WB_KO ? '프로젝트' : wbZh('project')) : (WB_KO ? '모든 프로젝트' : wbZh('all projects'))));
    const actions = h('div', 'sec-actions');
    const val = h('div', 'sec-value', '••••••••••••');
    let timer = null;
    const reveal = btn(wbLabel('Reveal'), '', async () => {
      if (val.classList.contains('shown')) { val.textContent = '••••••••••••'; val.classList.remove('shown'); reveal.textContent = wbLabel('Reveal'); clearTimeout(timer); return; }
      try {
        val.textContent = await wb.vaultReveal(it.id);
        val.classList.add('shown');
        reveal.textContent = wbLabel('Hide');
        timer = setTimeout(() => { val.textContent = '••••••••••••'; val.classList.remove('shown'); reveal.textContent = wbLabel('Reveal'); }, 20000);
      } catch (err) { toast(cleanErr(err)); }
    }, wbLabel('Show the value for 20 seconds'));
    actions.append(reveal, btn(wbLabel('Edit'), '', () => editSecret(it)), btn(wbLabel('Delete'), '', async () => {
      if (!(await confirmBox(WB_KO ? `‘${it.name}’ 항목을 삭제할까요?` : wbZh(`Delete ${it.name}?`), wbLabel('Terminals started from now on won’t get it. This can’t be undone.'), wbLabel('Delete'), true))) return;
      try { await wb.vaultDelete(it.id); refreshVault(); } catch (err) { toast(cleanErr(err)); }
    }));
    row.append(top, val);
    if (it.note) row.appendChild(h('div', 'sec-note muted small', it.note));
    row.appendChild(actions);
    list.appendChild(row);
  }
  el.appendChild(list);

  if (S.project) {
    const files = h('div', 'section');
    const fh = h('div', 'panel-head');
    fh.append(h('h3', '', wbLabel('Secret files in this project')), btn(wbLabel('Rescan'), '', () => scanSecrets({ announce: true })));
    files.appendChild(fh);
    if (!PRO.secretFiles.length) files.appendChild(h('div', 'empty muted small', wbLabel('None found (.env, keys, credentials files).')));
    for (const f of PRO.secretFiles) {
      const row = h('div', 'file-row');
      const name = h('button', 'link mono', f.path);
      name.addEventListener('click', () => openFile(f.path, { focus: true }));
      row.appendChild(name);
      if (f.dotenv) {
        row.appendChild(h('span', 'muted small', `${f.keys.length} key${f.keys.length === 1 ? '' : 's'}: ${f.keys.slice(0, 4).join(', ')}${f.keys.length > 4 ? '…' : ''}`));
        row.appendChild(btn(wbLabel('Move to vault'), 'accent', () => migrateFile(f)));
      } else row.appendChild(h('span', 'muted small', wbLabel('Agents can read this file. Keep it out of the project if you can.')));
      files.appendChild(row);
    }
    el.appendChild(files);
  }
  el.appendChild(h('p', 'muted small foot', wbLabel('New or changed secrets reach terminals started after you save. Claude Code sessions started here also ask you before reading .env, keys or credentials files. File tools are checked by path (symlinks resolved); shell commands only by a name match — a command that reads a secret indirectly isn’t caught.')));
}

async function scanSecrets({ announce = false } = {}) {
  if (!S.project) return;
  const root = S.project.root;
  try { PRO.secretFiles = await wb.secretScan(); } catch { PRO.secretFiles = []; }
  if (S.project?.root !== root) return;
  if (PRO.activePanel === 'secrets') renderPanel();
  const dotenvs = PRO.secretFiles.filter((f) => f.dotenv);
  const key = 'secrets:' + root + ':' + dotenvs.map((f) => f.path).join(',');
  if (dotenvs.length && (announce || !dismissed(key))) {
    const n = dotenvs.reduce((a, f) => a + f.keys.length, 0);
    notice(key, `${dotenvs.map((f) => f.path).join(', ')} ${dotenvs.length === 1 ? 'has' : 'have'} ${n} key${n === 1 ? '' : 's'} in plain text that coding agents can read. Move them into the vault? Agents then get them as environment variables.`, [
      { label: wbLabel('Move to vault'), accent: true, run: async () => { for (const f of dotenvs) await migrateFile(f, { confirm: false }); } },
      { label: wbLabel('Review'), run: () => openPanel('secrets') },
    ]);
  } else if (announce && !PRO.secretFiles.length) toast(wbLabel('No secret files found'));
  else if (!dotenvs.length) hideNotice(PRO.noticeKey?.startsWith('secrets:') ? PRO.noticeKey : null);
}

async function migrateFile(f, { confirm = true } = {}) {
  if (PRO.vault.unavailable) { toast(PRO.vault.unavailable, 5000); return; }
  if (confirm && !(await confirmBox(`Move the keys in ${f.path} to the vault?`, `${f.keys.join(', ')} will be stored encrypted (this project only) and left empty in ${f.path}. Terminals and agents started from now on get them as environment variables. Apps that read ${f.path} with dotenv keep working inside Meridian’s terminals.`, wbLabel('Move to vault')))) return;
  try {
    const res = await wb.secretMigrate(f.path);
    toast(`Moved ${res.imported.length} key${res.imported.length === 1 ? '' : 's'} to the vault${res.gitignored ? `; ${f.path} added to .gitignore` : ''}${res.skipped.length ? ` (skipped: ${res.skipped.join(', ')})` : ''}`, 5000);
    await refreshVault();
    await scanSecrets();
  } catch (err) { toast(cleanErr(err), 5000); }
}

// ----- paste guard (terminals) -----

function proGuardPaste(t) {
  t.el.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    const found = window.MeridianSecrets ? MeridianSecrets.find(text) : [];
    if (!found.length || t.exited) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pasteSecretDialog(t, text, found);
  }, true);
}

function pasteSecretDialog(t, text, found) {
  const unavailable = PRO.vault.unavailable;
  const win = IS_MAC ? false : (S.info?.platform === 'win32');
  const ref = (n) => (win && t.kind === 'shell' ? `$env:${n}` : `$${n}`);
  const names = found.map((f) => MeridianSecrets.cleanName(f.name));
  modal(`<h3>${wbLabel('This looks like a secret')}</h3>
    <p>${WB_KO ? `${esc(t.title)}에 붙여넣으면 터미널 기록에 남고 ${t.kind !== 'shell' && !t.kind.endsWith('shell') ? '에이전트의 모델에도 전송됩니다.' : '셸 기록에도 저장될 수 있습니다.'} 보관소에 저장한 후 참조를 붙여넣을까요?` : wbZh(`Pasting it into ${esc(t.title)} puts it in the scrollback${t.kind !== 'shell' && !t.kind.endsWith('shell') ? ' and sends it to the agent’s model' : ' and maybe your shell history'}. Store it in the vault and paste a reference instead?`)}</p>
    <div id="paste-items"></div>
    ${S.project ? `<label class="field inline"><span>${wbLabel('Available in')}</span><select id="paste-scope"><option value="project">${wbLabel('This project only')}</option><option value="global">${wbLabel('All projects')}</option></select></label>` : ''}
    ${unavailable ? `<p class="warn-box">${esc(unavailable)}</p>` : ''}
    <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn" data-a="anyway">${wbLabel('Paste anyway')}</button><button class="btn accent" data-a="save" ${unavailable ? 'disabled' : ''}>${wbLabel('Save &amp; paste reference')}</button></div>`, (m, close) => {
    const items = $('#paste-items', m);
    found.forEach((f, i) => {
      const row = h('div', 'paste-item');
      const kind = h('div', 'muted small', `${f.kind} · ${MeridianSecrets.mask(f.value)}`);
      const input = h('input');
      input.value = names[i];
      input.spellcheck = false;
      input.dataset.i = i;
      const existsNote = h('div', 'small muted', '');
      const sync = () => {
        input.value = input.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        existsNote.textContent = (PRO.vault.items || []).some((x) => x.name === input.value) ? wbLabel('Replaces the stored value with this name.') : `Pastes ${ref(input.value || 'NAME')}`;
      };
      input.addEventListener('input', sync);
      sync();
      row.append(kind, input, existsNote);
      items.appendChild(row);
    });
    const finish = (pasteText) => { close(); if (pasteText !== null) t.xterm.paste(pasteText); setTimeout(() => t.xterm.focus(), 0); };
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') finish(null);
      if (a === 'anyway') finish(text);
      if (a !== 'save') return;
      const scope = $('#paste-scope', m)?.value || 'global';
      const chosen = [...items.querySelectorAll('input')].map((inp) => inp.value.trim());
      try {
        for (let i = 0; i < found.length; i++) await wb.vaultSet({ name: chosen[i], value: found[i].value, scope, note: `Pasted into ${t.title} on ${new Date().toLocaleDateString()}` });
      } catch (err) { toast(cleanErr(err), 5000); return; }
      // Replace from the end so offsets stay valid.
      let out = text;
      for (let i = found.length - 1; i >= 0; i--) out = out.slice(0, found[i].start) + ref(chosen[i]) + out.slice(found[i].end);
      finish(out);
      await refreshVault();
      notice('pasted:' + t.id, `Saved ${chosen.join(', ')} to the vault. Terminals and agents started from now on have ${chosen.length === 1 ? 'it' : 'them'}; ${t.title} started before, so ${ref(chosen[0])} is empty there until you restart it.`, [
        { label: `Restart ${t.title}`, run: () => restartTerm(t) },
      ]);
    });
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(null); });
    setTimeout(() => (unavailable ? $('[data-a="cancel"]', m) : $('[data-a="save"]', m)).focus(), 0);
  });
}

// ======================================================================== sandbox (Docker / OrbStack)

async function refreshSandbox(fresh = false) {
  try { PRO.sandbox = await wb.sandboxStatus(fresh); } catch { PRO.sandbox = null; }
  renderLauncher();
  return PRO.sandbox;
}

async function setSandboxNetwork(on) {
  await wb.sandboxNetwork(on);
  if (PRO.info) PRO.info.sandboxNetwork = on;
  if (S.info) S.info.sandboxNetwork = on;
  toast(on ? wbLabel('Sandbox network on (needed for Claude Code / Codex to reach their APIs)') : wbLabel('Sandbox network off — containers start with no network'));
}

// Called from renderLauncher(): the sandbox menu and plugin launchers.
function proLauncherExtras(bar) {
  for (const [id, l] of PRO.reg.launchers) {
    const b = document.createElement('button');
    b.className = 'launch plugin-launch';
    const mk = document.createElement('span');
    mk.className = 'mark';
    mk.style.setProperty('--mark', l.color);
    mk.textContent = l.mark;
    const label = document.createElement('span');
    label.textContent = l.label;
    b.append(mk, label);
    b.title = `${l.command}\n(plugin: ${l.plugin.name})`;
    b.dataset.launcher = id;
    b.addEventListener('click', () => runInShell(l.command, { title: l.label }));
    bar.appendChild(b);
  }
  const st = PRO.sandbox;
  const b = document.createElement('button');
  b.className = 'launch sandbox-btn' + (st?.running ? '' : ' missing');
  b.id = 'sandbox-btn';
  b.innerHTML = `<span class="ic-slot" data-icon="shield"></span><span>${wbLabel("Sandbox")}</span><span class="ic-slot caret" data-icon="chevronDown" data-size="12"></span>`;
  b.title = !st ? wbLabel('Checking for Docker…') : !st.installed ? wbLabel('Run agents in a container — install OrbStack or Docker Desktop') : !st.running ? wbLabel('Docker is installed but not running') : wbLabel('Run Claude Code, Codex or a shell in a Docker sandbox');
  b.addEventListener('click', () => sandboxMenu(b));
  bar.appendChild(b);
}

async function sandboxMenu(anchor) {
  const st = await refreshSandbox(true);
  // The button itself, unless it's in the top bar's More menu.
  anchor = ($('#sandbox-btn')?.offsetParent && $('#sandbox-btn')) || anchor;
  if (!st || !st.installed) {
    popover(anchor, `<h3>${wbLabel("Run agents in a sandbox")}</h3>
      <p>${wbLabel('Install OrbStack or Docker Desktop to run Claude Code, Codex or a shell in a container that only sees this project — no home folder, no SSH keys, no Docker socket.')}</p>
      <div class="row"><button class="btn small" data-a="docker">Docker Desktop</button><button class="btn small accent" data-a="orb">${wbLabel("Get OrbStack")}</button></div>`, (pop, close) => {
      pop.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'orb') { close(); wb.toHost({ type: 'open-url', url: 'https://orbstack.dev/download' }); }
        if (a === 'docker') { close(); wb.toHost({ type: 'open-url', url: 'https://www.docker.com/products/docker-desktop/' }); }
      });
    });
    return;
  }
  if (!st.running) {
    popover(anchor, `<h3>${wbLabel("Docker isn’t running")}</h3><p>${wbLabel("Start OrbStack or Docker Desktop, then check again.")}</p><code></code>
      <div class="row"><button class="btn small accent" data-a="recheck">${wbLabel("Check again")}</button></div>`, (pop, close) => {
      $('code', pop).textContent = st.error || 'docker info failed';
      pop.addEventListener('click', (e) => { if (e.target.closest('[data-a]')) { close(); sandboxMenu(anchor); } });
    });
    return;
  }
  const names = new Set((PRO.vault.items || []).map((i) => i.name));
  const net = S.info?.sandboxNetwork !== false;
  popover(anchor, `<h3>${wbLabel("Sandbox")}</h3>
    <p>${WB_KO ? `읽기와 쓰기가 가능한 <b>현재 프로젝트</b>만 /workspace에 연결됩니다. .git, .claude, .vscode 등 컴퓨터가 자동 실행하는 파일은 읽기 전용입니다. 홈 폴더와 Docker 소켓에 접근할 수 없고 루트 권한도 없습니다. CPU 2개와 메모리 4GB를 사용합니다. 실행할 때마다 전달할 보안 정보를 선택합니다.` : wbZh(`Only <b>this project</b> is mounted (read-write, at /workspace) — except .git, .claude, .vscode and other files your computer runs automatically, which are read-only. No home folder, no Docker socket, non-root user, 2 CPUs / 4 GB. You pick which vault secrets go in each time.`)}</p>
    <div class="sbx-list"></div>
    <label class="check"><input type="checkbox" id="sbx-net" ${net ? 'checked' : ''}> ${wbLabel('Network access')} <span class="muted small">${wbLabel('(on by default: agents need it to reach their API — it also lets them reach any site)')}</span></label>
    <p class="muted small sbx-image"></p>`, (pop, close) => {
    const list = $('.sbx-list', pop);
    for (const [k, need] of [['sandbox-claude', 'ANTHROPIC_API_KEY'], ['sandbox-codex', 'OPENAI_API_KEY'], ['sandbox-shell', null]]) {
      const row = h('button', 'sbx-row');
      row.appendChild(agentMark(k));
      row.appendChild(h('span', 'label', AGENT_UI[k].label));
      if (need && !names.has(need)) {
        const warn = h('span', 'need small', (WB_KO ? `${need} 필요` : wbZh(`needs ${need}`)));
        warn.title = (WB_KO ? `컨테이너에서 CLI로 로그인하려면 시크릿 보관소에 ${need} 항목을 추가하세요.` : wbZh(`Add ${need} to the vault (Secrets panel) so the CLI can sign in inside the container.`));
        row.appendChild(warn);
      }
      row.addEventListener('click', (e) => {
        if (e.target.closest('.need')) { close(); editSecret(null, { name: need, scope: 'global', note: wbLabel('Used by sandboxed agents') }); return; }
        close();
        launch(k);
      });
      list.appendChild(row);
    }
    $('.sbx-image', pop).textContent = st.imagePresent ? (WB_KO ? `${st.image} 이미지가 준비되었습니다.` : wbZh(`Image ${st.image} is ready.`)) : (WB_KO ? `처음 실행하면 ${st.image} 이미지를 빌드합니다. 몇 분 정도 걸리며 터미널에서 진행 상황을 볼 수 있습니다.` : wbZh(`First start builds ${st.image} (a few minutes, shown in the terminal).`));
    $('#sbx-net', pop).addEventListener('change', (e) => setSandboxNetwork(e.target.checked));
  });
}

// Per-session choice of the vault secrets a sandbox gets. Pre-checked: what the agent needs to sign
// in plus project secrets marked "pass to sandboxes". Resolves to an array of names, or null (cancel).
const SANDBOX_NEEDS = { 'sandbox-claude': ['ANTHROPIC_API_KEY'], 'sandbox-codex': ['OPENAI_API_KEY'], 'sandbox-shell': [] };
function proPickSandboxSecrets(kind) {
  const items = PRO.vault.items || [];
  if (PRO.sandbox && PRO.sandbox.imagePresent === false) return Promise.resolve([]); // first run builds the image (no secrets)
  const byName = new Map();
  for (const i of items) { const cur = byName.get(i.name); if (!cur || i.scope === 'project') byName.set(i.name, i); }
  const needs = SANDBOX_NEEDS[kind] || [];
  const isDefault = (i) => needs.includes(i.name) || (i.scope === 'project' && i.sandbox);
  if (!byName.size) return Promise.resolve([]);
  const net = S.info?.sandboxNetwork !== false;
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    modal(`<h3>${WB_KO ? `${esc(AGENT_UI[kind]?.label || '샌드박스')}에 전달할 보안 정보` : wbZh(`Secrets for ${esc(AGENT_UI[kind]?.label || 'the sandbox')}`)}</h3>
      <p class="muted small">${WB_KO ? `선택한 보안 정보만 에이전트의 환경 변수로 전달되며 <code>docker inspect</code>에는 표시되지 않습니다. ${net ? "네트워크가 켜져 있어 에이전트가 보유한 모든 정보를 어떤 사이트로든 전송할 수 있습니다." : "네트워크가 꺼져 있습니다."}` : wbZh(`Only the checked secrets are passed into this container (as environment variables of the agent, not visible in <code>docker inspect</code>). Network is <b>${net ? 'on' : 'off'}</b>${net ? ': the agent can send anything it has to any site' : ''}.`)}</p>
      <div class="sbx-secrets"></div>
      <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn accent" data-a="ok">${WB_KO ? '샌드박스 시작' : wbZh('Start sandbox')}</button></div>`, (m, close) => {
      const list = $('.sbx-secrets', m);
      for (const i of [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        const lab = h('label', 'check');
        const cb = h('input');
        cb.type = 'checkbox'; cb.value = i.name; cb.checked = isDefault(i);
        lab.append(cb, h('span', 'mono', ` ${i.name}`), h('span', 'muted small', ` ${i.scope === 'project' ? 'project' : 'all projects'}${needs.includes(i.name) ? ' · needed to sign in' : ''}`));
        list.appendChild(lab);
      }
      m.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a) return;
        const picked = [...m.querySelectorAll('.sbx-secrets input:checked')].map((x) => x.value);
        close();
        done(a === 'ok' ? picked : null);
      });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); done(null); } });
      $('#modal-overlay').addEventListener('dismiss', () => done(null), { once: true });
    });
  });
}

// ======================================================================== hubs

function newHubWizard() {
  const templates = PRO.info?.hubTemplates || [];
  let parent = null;
  modal(`<h3>${wbLabel('New hub')}</h3>
    <p>${wbLabel('A folder for your posts, notes or code that you work on with agents. Meridian creates the structure, AGENTS.md / CLAUDE.md conventions and a git repository.')}</p>
    <label class="field"><span>${wbLabel('Name')}</span><input id="hub-name" spellcheck="false" placeholder="my-hub"></label>
    <div class="field"><span>${wbLabel('Location')}</span><div class="loc-row"><span id="hub-parent" class="muted">${wbLabel('Not chosen')}</span><button class="btn small" data-a="pick">${wbLabel('Choose…')}</button></div></div>
    <div class="field"><span>${wbLabel('Template')}</span><div id="hub-templates" class="tpl-list"></div></div>
    <label class="check"><input type="checkbox" id="hub-git" checked> ${wbLabel('Initialize a git repository')}</label>
    <label class="check"><input type="checkbox" id="hub-skills" checked> ${wbLabel('Add a starter Claude Code skill (.claude/skills/)')}</label>
    <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn accent" data-a="create">${wbLabel('Create hub')}</button></div>`, (m, close) => {
    m.classList.add('wide');
    const list = $('#hub-templates', m);
    templates.forEach((t, i) => {
      const lab = h('label', 'tpl');
      const r = h('input');
      r.type = 'radio'; r.name = 'tpl'; r.value = t.id; r.checked = i === 0;
      const txt = h('span', 'tpl-text');
      txt.append(h('b', '', t.label), h('span', 'muted small', t.description));
      lab.append(r, txt);
      list.appendChild(lab);
    });
    $('#hub-name', m).focus();
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') close();
      if (a === 'pick') {
        try { const p = await wb.hubPickParent(); if (p) { parent = p; $('#hub-parent', m).textContent = p; $('#hub-parent', m).classList.remove('muted'); } } catch (err) { toast(cleanErr(err)); }
      }
      if (a === 'create') {
        const name = $('#hub-name', m).value.trim();
        if (!name) { toast(wbLabel('Give the hub a name')); return; }
        if (!parent) { toast(wbLabel('Choose where to create it')); return; }
        const template = m.querySelector('input[name="tpl"]:checked')?.value;
        try {
          const res = await wb.hubCreate({ name, template, git: $('#hub-git', m).checked, skills: $('#hub-skills', m).checked });
          close();
          await setProject(res.project);
          await refreshInfo();
          openPanel('hub');
          const gitNote = res.git ? (res.committed ? 'git repository with a first commit' : 'git repository (first commit skipped — set git user.name/email)') : `no git (${res.gitReason || 'off'})`;
          notice('hub-created:' + res.project.root, `Hub “${res.project.name}” is ready: ${gitNote}. Keep it one click away?`, [
            { label: wbLabel('Pin to sidebar'), accent: true, run: () => wb.toHost({ type: 'pin-hub', where: 'pinned' }) },
            { label: wbLabel('Add to Favorites'), run: () => wb.toHost({ type: 'pin-hub', where: 'fav' }) },
          ]);
        } catch (err) { toast(cleanErr(err), 5000); }
      }
    });
  });
}

async function openAsHub() {
  const before = S.project?.root;
  await pickProject();
  if (S.project && S.project.root !== before) openPanel('hub');
}

async function refreshHub() {
  if (!S.project) { PRO.hub = null; return null; }
  const root = S.project.root;
  try { const info = await wb.hubInfo(); if (S.project?.root === root) PRO.hub = info; } catch { PRO.hub = null; }
  $('#btn-hub').classList.toggle('dot', !!PRO.hub?.isHub && PRO.activePanel !== 'hub');
  return PRO.hub;
}

async function revealLine(rel, line) {
  const tab = await openFile(rel, { focus: true });
  if (tab?.model && S.editor) { S.editor.revealLineInCenter(line); S.editor.setPosition({ lineNumber: line, column: 1 }); S.editor.focus(); }
}

function renderHubPanel(el) {
  let alive = true;
  const draw = () => {
    if (!alive) return;
    el.replaceChildren();
    const hub = PRO.hub;
    const head = h('div', 'panel-head');
    head.append(h('h2', '', S.project?.name || wbLabel('Hub')), btn(wbLabel('Pin to sidebar'), '', () => wb.toHost({ type: 'pin-hub', where: 'pinned' }), wbLabel('Pin this workbench tab in the sidebar')));
    el.appendChild(head);
    if (!hub) { el.appendChild(h('div', 'empty muted', wbLabel('Loading…'))); return; }
    if (!hub.isHub) {
      el.appendChild(h('p', 'muted small', 'This folder has no AGENTS.md or CLAUDE.md yet. Those files tell coding agents how to work here (where things go, naming, what not to touch).'));
      el.appendChild(btn(wbLabel('Create AGENTS.md + CLAUDE.md'), 'accent', createConventions));
    } else el.appendChild(h('p', 'muted small', wbLabel('Agents read these conventions before working here. Click a heading to jump to it.')));
    for (const c of hub.conventions) {
      const sec = h('div', 'conv');
      const name = h('button', 'link conv-file', c.path);
      name.addEventListener('click', () => openFile(c.path, { focus: true }));
      sec.appendChild(name);
      for (const hd of c.headings) {
        if (hd.level === 1) continue;
        const row = h('button', `link conv-h l${hd.level}`, hd.text);
        row.addEventListener('click', () => revealLine(c.path, hd.line));
        sec.appendChild(row);
      }
      el.appendChild(sec);
    }
    if (hub.skills.length) {
      const s = h('div', 'section');
      s.appendChild(h('h3', '', wbLabel('Claude Code skills')));
      for (const sk of hub.skills) {
        const r = h('button', 'link file-link', sk);
        r.addEventListener('click', () => openFile(`.claude/skills/${sk}/SKILL.md`, { focus: true }));
        s.appendChild(r);
      }
      el.appendChild(s);
    }
    const rec = h('div', 'section');
    rec.appendChild(h('h3', '', wbLabel('Recent files')));
    for (const f of hub.recent) {
      const r = h('button', 'link file-link recent-file');
      r.append(h('span', 'fname', f.path), h('span', 'muted small', fmtTime(f.mtimeMs)));
      r.addEventListener('click', () => openFile(f.path, { focus: true }));
      rec.appendChild(r);
    }
    if (!hub.recent.length) rec.appendChild(h('div', 'empty muted small', wbLabel('No files yet.')));
    el.appendChild(rec);
    const go = h('div', 'section row-actions');
    go.append(btn(wbLabel('Start Claude Code here'), 'accent', () => launch('claude')), btn(wbLabel('Refresh'), '', async () => { await refreshHub(); draw(); }));
    el.appendChild(go);
  };
  draw();
  refreshHub().then(draw);
  $('#btn-hub').classList.remove('dot');
  const onSave = () => refreshHub().then(draw);
  bus.addEventListener('file-save', onSave);
  return () => { alive = false; bus.removeEventListener('file-save', onSave); };
}

async function createConventions() {
  const name = S.project?.name || wbLabel('Project');
  try {
    const agents = `# ${name} — instructions for agents\n\nDescribe what this folder is for and how an agent should work here.\n\n## Where things live\n\n- \n\n## Conventions\n\n- Keep the user's wording; don't invent facts.\n- Never delete files without asking.\n- Secrets come from environment variables Meridian injects from its vault — never write them into files.\n`;
    const st = await wb.stat('AGENTS.md');
    if (!st.exists) { await wb.create('AGENTS.md', 'file'); await wb.write('AGENTS.md', agents); }
    const st2 = await wb.stat('CLAUDE.md');
    if (!st2.exists) { await wb.create('CLAUDE.md', 'file'); await wb.write('CLAUDE.md', '# CLAUDE.md\n\nAll instructions live in [AGENTS.md](AGENTS.md).\n\n@AGENTS.md\n'); }
    await refreshHub();
    renderPanel();
    openFile('AGENTS.md', { focus: true });
  } catch (err) { toast(cleanErr(err)); }
}

// ======================================================================== customize panel + Safe Mode

async function customizeWithClaude() {
  try {
    if (!S.project || S.project.root !== PRO.info?.customRoot) {
      const p = await wb.customOpen();
      await setProject(p);
      if (S.project?.root !== p.root) return; // the user kept their unsaved files
    }
    openPanel('customize');
    if (PRO.custom?.safeMode) notice('custom-safe', 'Safe Mode is on, so changes won’t show up live. Turn it off to see them.', [{ label: wbLabel('Turn off Safe Mode'), accent: true, run: () => setSafeMode(false) }]);
    const claude = S.info?.agents?.claude;
    if (!claude?.installed) { toast(wbLabel('Claude Code isn’t installed — install it, or edit the files here yourself'), 5000); return; }
    const t = await launch('claude');
    if (t) t.xterm.writeln('\x1b[2mTell Claude what to change, e.g. “make the editor font 15px” or “add a Deploy button that runs npm run deploy”. Changes apply live.\x1b[0m');
    return t;
  } catch (err) { toast(cleanErr(err), 5000); }
  return null;
}

async function setSafeMode(on) {
  try { await wb.customSafeMode(on); } catch (err) { toast(cleanErr(err)); return; }
  try { sessionStorage.removeItem(BOOT_KEY); } catch {}
  PRO.pluginSig = null;
  await reloadCustom({ quiet: true });
  if (!on) toast(wbLabel('Safe Mode off — customizations loaded'));
  // on: main broadcasts the change to every Workbench page, which then reloads (reloadForSafeMode).
}

// Tearing plugins down removes what they registered through the API, but not timers, listeners or
// patched globals they set up themselves. Safe Mode therefore reloads the page; terminals and agent
// sessions live in main and re-attach (same path as any page reload).
let safeReloading = false;
async function reloadForSafeMode() {
  if (safeReloading) return;
  safeReloading = true;
  try { await reloadForSafeModeInner(); } finally { safeReloading = false; }
}
async function reloadForSafeModeInner() {
  const ranPlugins = PRO.everLoadedPlugins || [...PRO.plugins.values()].some((p) => p.status !== 'off' && p.status !== 'pending');
  if (!ranPlugins) { toast(wbLabel('Safe Mode on — no plugins, user.css or settings.json')); return; }
  const dirty = (S.tabs || []).filter((t) => typeof isDirty === 'function' && isDirty(t));
  if (dirty.length && !(await confirmBox(wbLabel('Reload the Workbench to stop plugins?'), `Safe Mode is on. Plugins that already ran may still have timers or listeners; a reload stops them (terminals keep running). Unsaved changes in ${dirty.length} file${dirty.length === 1 ? '' : 's'} will be lost.`, wbLabel('Reload now'), true))) {
    toast(wbLabel('Safe Mode on. Reload the Workbench to fully stop plugins that already ran.'), 5000);
    return;
  }
  location.reload();
  await new Promise(() => {}); // keep the guard up until the page goes away
}

// Plugins that changed (or are new) don't run until the user approves them in Meridian's own dialog.
async function approvePlugins() {
  try {
    const res = await wb.customApprovePlugins();
    const n = res?.approved?.length || 0;
    if (n) toast(res.approved.every((f) => /\.js$/.test(f)) ? `Approved ${n} plugin${n === 1 ? '' : 's'}` : `Approved ${n} file${n === 1 ? '' : 's'}`);
  } catch (err) { toast(cleanErr(err), 5000); }
}

function renderCustomStatus() {
  const el = $('#status-custom');
  const st = PRO.custom;
  if (!st) { el.hidden = true; return; }
  const all = [...PRO.plugins.values()];
  const active = all.filter((p) => p.status === 'active').length;
  const broken = all.filter((p) => p.status === 'error' || p.status === 'inactive').length;
  el.hidden = !st.safeMode && !all.length && !st.settingsError;
  el.className = 'status-chip link-chip' + (st.safeMode ? ' safe' : broken || st.settingsError ? ' bad' : '');
  el.innerHTML = `${icon(st.safeMode ? 'shield' : 'settings', 11)}<span></span>`;
  el.lastChild.textContent = st.safeMode ? wbLabel('Safe Mode') : `${active} plugin${active === 1 ? '' : 's'}${broken ? `, ${broken} failing` : ''}${st.settingsError ? ' · settings.json error' : ''}`;
  el.title = st.safeMode ? wbLabel('Customizations are off (Safe Mode). Click to manage.') : `Active plugins:\n${all.filter((p) => p.status === 'active').map((p) => `${p.name} (${p.file})`).join('\n') || 'none'}`;
}

// The hint in «Write yourself a plugin»: the phrase, then short real examples, one at a time.
const PLUGIN_HINTS = [
  wbLabel('Write yourself a plugin right here…'),
  wbLabel('e.g. a “Run tests” button'),
  WB_KO ? `${IS_MAC ? '⌘⌥T' : 'Ctrl+Alt+T'}로 새 터미널 열기` : IS_MAC ? wbZh('e.g. ⌘⌥T opens a new terminal') : wbZh('e.g. Ctrl+Alt+T opens a new terminal'), // platform-ok: behind IS_MAC
  wbLabel('e.g. a checklist on the right'),
  wbLabel('e.g. a “Deploy” button: npm run deploy'),
  wbLabel('e.g. a colour palette that copies hex'),
];

// Sends a request to Claude Code in the customization folder: the session already open there, else a new one.
async function askToCustomize(request) {
  const st = PRO.custom || {};
  const running = S.project?.root === st.root && S.terms.find((t) => t.kind === 'claude' && !t.exited && t.root === st.root);
  if (running) { activateTerm(running); typeRequest(running, request); return running; }
  const t = await customizeWithClaude();
  if (t) typeRequest(t, request);
  return t;
}

// api.agent.ask(): Claude Code in the open project (Meridian's own launch, with its guard), given a request.
async function askAgent(text) {
  if (!S.project) throw new Error(wbLabel('Open a project first'));
  const t = await launch('claude');
  if (t) typeRequest(t, String(text).slice(0, 4000));
  return !!t;
}

// Types a request into an agent's prompt once it is ready (its output has gone quiet), then Enter.
function typeRequest(t, text, { enter = true } = {}) {
  let last = Date.now();
  const sub = t.xterm.onWriteParsed(() => { last = Date.now(); });
  const started = Date.now();
  const tick = () => {
    if (t.exited || t.closed) { sub.dispose(); return; }
    const quiet = Date.now() - last > 700, ready = Date.now() - started > 900;
    if ((quiet && ready) || Date.now() - started > 15000) {
      sub.dispose();
      wb.ptyWrite(t.id, text);
      if (enter) setTimeout(() => { if (t.exited) return; wb.ptyWrite(t.id, '\r'); if (typeof promptsSent === 'function') promptsSent(t, text); }, 150);
      return;
    }
    setTimeout(tick, 150);
  };
  setTimeout(tick, 150);
}

// ---------------------------------------------------------------- your changes

// Every customization is a row of Customize › Your changes, with a switch and «Undo this change»:
// - a plugin (plugins/<file>.js), its row keyed by the file;
// - a signed block of user.css, keyed "style:<id>":
//     /* @change id="context-pills" name="Context pills: a filling gauge" by="claude" at="2026-11-30T11:29" */
//     …
//     /* @end */
// - a signed change of settings.json, keyed "setting:<id>": an entry of its "_changes" list,
//     { "id": "terminal-font", "name": "Terminal font 13 px", "by": "claude", "at": "…", "keys": ["terminal.fontSize"] };
// - what isn't signed: one row for the rest of user.css ("style:*"), one for the settings no change
//   names that differ from the defaults ("setting:*").
// A row that is off is left out here, live (its CSS not applied, its settings back to the defaults,
// its plugin not run); the files stay as they are. Which rows are off is kept with the plugins'
// (main's "disabledPlugins", st.disabled).
const CHANGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const KIND_LABEL = { plugin: wbLabel('Plugin'), style: wbLabel('Style'), setting: wbLabel('Setting') };
const OWN_STYLES = wbLabel('Your own styles (user.css)');
const OWN_SETTINGS = wbLabel('Your own settings (settings.json)');

// The key="value" pairs of a signature (the first of each wins).
function changeAttrs(text) {
  const out = {};
  for (const m of String(text || '').matchAll(/([A-Za-z]+)\s*=\s*"([^"\n]*)"/g)) if (!(m[1] in out)) out[m[1]] = m[2];
  return out;
}
const slugId = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'change';
function uniqueId(raw, name, seen) {
  let id = CHANGE_ID.test(raw || '') ? raw : slugId(raw || name);
  for (let n = 2; seen.has(id); n++) id = `${CHANGE_ID.test(raw || '') ? raw : slugId(raw || name)}-${n}`;
  seen.add(id);
  return id;
}

// user.css as segments in order: { key: 'style:<id>', id, name, by, at, text, body } for a signed block,
// { key: 'style:*', text } for what is around them. A signature without its «@end» (or with another
// signature before it) or without a name isn't a block: its text stays with the person's own styles.
function parseUserCss(css) {
  const text = typeof css === 'string' ? css : '';
  const segs = [];
  const seen = new Set();
  const START = /\/\*\s*@change\b([\s\S]*?)\*\//g;
  const END = /\/\*\s*@end\s*\*\//g;
  let pos = 0;
  let m;
  const own = (to) => { if (to > pos) segs.push({ key: 'style:*', text: text.slice(pos, to) }); };
  while ((m = START.exec(text))) {
    const attrs = changeAttrs(m[1]);
    const name = (attrs.name || '').trim();
    END.lastIndex = START.lastIndex;
    const end = END.exec(text);
    START.lastIndex = m.index + m[0].length;
    const nextStart = new RegExp(START.source, 'g');
    nextStart.lastIndex = START.lastIndex;
    const next = nextStart.exec(text);
    if (!name || !end || (next && next.index < end.index)) continue;
    let stop = end.index + end[0].length;
    if (text[stop] === '\r') stop++;
    if (text[stop] === '\n') stop++;
    own(m.index);
    const id = uniqueId(attrs.id, name, seen);
    segs.push({ key: `style:${id}`, id, name: name.slice(0, 120), by: attrs.by || '', at: attrs.at || '', text: text.slice(m.index, stop), body: text.slice(m.index + m[0].length, end.index).trim() });
    pos = stop;
    START.lastIndex = stop;
  }
  own(text.length);
  return segs;
}

// CSS without comments, and how many rules it has (blocks at the top level).
const cssBare = (t) => String(t || '').replace(/\/\*[\s\S]*?(\*\/|$)/g, '').trim();
function cssRules(t) {
  let depth = 0, rules = 0;
  for (const ch of cssBare(t)) {
    if (ch === '{') depth++;
    else if (ch === '}' && depth > 0 && --depth === 0) rules++;
  }
  return rules;
}

// settings.json paths ('terminal.fontSize'): read, set, delete, the leaves of an object.
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const SETTING_KEY = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){0,5}$/;
function getPath(o, key) { let v = o; for (const k of key.split('.')) { if (!isObj(v) || !(k in v)) return undefined; v = v[k]; } return v; }
function setPath(o, key, value) {
  const parts = key.split('.');
  let v = o;
  for (const k of parts.slice(0, -1)) { if (!isObj(v[k])) v[k] = {}; v = v[k]; }
  v[parts.at(-1)] = value;
}
function deletePath(o, key) {
  const parts = key.split('.');
  const chain = [o];
  for (const k of parts.slice(0, -1)) { const next = chain.at(-1)[k]; if (!isObj(next)) return; chain.push(next); }
  delete chain.at(-1)[parts.at(-1)];
  for (let i = chain.length - 1; i > 0; i--) if (!Object.keys(chain[i]).length) delete chain[i - 1][parts[i - 1]];
}
function leafPaths(o, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(o || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (isObj(v) && Object.keys(v).length) out.push(...leafPaths(v, key));
    else out.push(key);
  }
  return out;
}
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// settings.json's signed changes and the person's own settings (those no change names that differ
// from the defaults).
function parseSettingsChanges(raw) {
  const s = isObj(raw) ? raw : {};
  const changes = [];
  const seen = new Set();
  for (const c of Array.isArray(s._changes) ? s._changes : []) {
    if (!isObj(c)) continue;
    const name = typeof c.name === 'string' ? c.name.trim() : '';
    const keys = Array.isArray(c.keys) ? [...new Set(c.keys.filter((k) => typeof k === 'string' && SETTING_KEY.test(k) && k.split('.')[0] !== '_changes'))] : [];
    if (!name || !keys.length) continue;
    const id = uniqueId(typeof c.id === 'string' ? c.id : '', name, seen);
    changes.push({ key: `setting:${id}`, id, rawId: c.id, name: name.slice(0, 120), by: typeof c.by === 'string' ? c.by : '', at: typeof c.at === 'string' ? c.at : '', keys });
  }
  const claimed = (key) => changes.some((c) => c.keys.some((k) => key === k || key.startsWith(k + '.')));
  const rest = { ...s };
  delete rest._changes;
  const own = leafPaths(rest).filter((k) => !claimed(k) && !retiredDefault(rest, k) && JSON.stringify(getPath(rest, k)) !== JSON.stringify(getPath(DEFAULTS, k)));
  return { changes, own };
}

// Settings Meridian itself once wrote into a new settings.json and no longer has (1.5.6 removed
// agents.autoContinue): left at that value, they are nobody's change.
const RETIRED_DEFAULTS = { 'agents.autoContinue': false };
function retiredDefault(s, key) {
  return Object.hasOwn(RETIRED_DEFAULTS, key) && getPath(s, key) === RETIRED_DEFAULTS[key];
}

// settings.json as the Workbench uses it: without "_changes", without what the rows that are off set.
function activeSettings(st) {
  const raw = st?.settings;
  if (!isObj(raw)) return raw ?? null;
  const off = new Set(st.disabled || []);
  const { changes, own } = parseSettingsChanges(raw);
  const out = clone(raw);
  delete out._changes;
  const kept = new Set(changes.filter((c) => !off.has(c.key)).flatMap((c) => c.keys));
  for (const c of changes) if (off.has(c.key)) for (const k of c.keys) if (!kept.has(k)) deletePath(out, k);
  if (off.has('setting:*')) for (const k of own) deletePath(out, k);
  return out;
}

// user.css: the file itself (a <link>, so its url()s resolve as before) while every row of it is on;
// its text without the rows that are off otherwise.
function applyUserCss(st) {
  let link = $('#user-css');
  let style = $('#user-css-text');
  // Waiting for approval (changed outside Meridian): not used until approved.
  if (!st || st.safeMode || st.unavailable || st.cssPending) { link?.remove(); style?.remove(); return; }
  const off = new Set(st.disabled || []);
  const segs = typeof st.css === 'string' ? parseUserCss(st.css) : [];
  if (!segs.some((s) => off.has(s.key))) {
    style?.remove();
    if (!link) { link = document.createElement('link'); link.id = 'user-css'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    const href = `/custom/user.css?v=${Math.round(st.cssMtime)}`;
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    return;
  }
  link?.remove();
  if (!style) { style = document.createElement('style'); style.id = 'user-css-text'; document.head.appendChild(style); }
  style.textContent = segs.filter((s) => !off.has(s.key)).map((s) => s.text).join('');
}

// "who · when": Claude (or another agent by name), You; today's time, else the day.
function changeWho(by) {
  const b = String(by || '').trim();
  if (!b) return '';
  if (/^(you|user|me)$/i.test(b)) return 'You';
  return (b[0].toUpperCase() + b.slice(1)).slice(0, 24);
}
function changeWhen(at) {
  const d = typeof at === 'number' ? new Date(at) : /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/.test(String(at || '')) ? new Date(String(at).replace(' ', 'T')) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `today ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
const whoWhen = (...parts) => parts.filter(Boolean).join(' · ');

// Every row of «Your changes», in order: plugins (Meridian's own first), styles, settings, then the
// person's own styles and settings.
function customChanges(st) {
  st = st || {};
  const off = new Set(st.disabled || []);
  const rows = [];
  const plugins = [...(st.plugins || [])].sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin));
  for (const p of plugins) {
    const sign = changeAttrs(p.sign);
    const who = changeWho(sign.by) || (p.builtin ? wbLabel('Meridian example') : '');
    rows.push({ kind: 'plugin', key: p.file, file: p.file, plugin: p, name: pluginName(p.file), sub: whoWhen(who, changeWhen(sign.at) || changeWhen(p.mtimeMs)), off: off.has(p.file) });
  }
  const segs = parseUserCss(st.css);
  for (const s of segs) if (s.id) rows.push({ kind: 'style', key: s.key, name: s.name, sub: whoWhen(changeWho(s.by), changeWhen(s.at)), code: s.body, off: off.has(s.key) });
  const settings = st.settingsError || !isObj(st.settings) ? { changes: [], own: [] } : parseSettingsChanges(st.settings);
  for (const c of settings.changes) {
    const shown = {};
    for (const k of c.keys) { const v = getPath(st.settings, k); if (v !== undefined) setPath(shown, k, v); }
    rows.push({ kind: 'setting', key: c.key, name: c.name, sub: whoWhen(changeWho(c.by), changeWhen(c.at)), code: JSON.stringify(shown, null, 2), off: off.has(c.key) });
  }
  const ownCss = segs.filter((s) => !s.id).map((s) => s.text).join('');
  if (cssBare(ownCss)) {
    const n = cssRules(ownCss);
    rows.push({ kind: 'style', key: 'style:*', name: OWN_STYLES, sub: whoWhen('You', n ? `${n} rule${n === 1 ? '' : 's'}` : ''), code: ownCss.trim(), off: off.has('style:*') });
  }
  if (settings.own.length) {
    const shown = {};
    for (const k of settings.own) setPath(shown, k, getPath(st.settings, k));
    const n = settings.own.length;
    rows.push({ kind: 'setting', key: 'setting:*', name: OWN_SETTINGS, sub: whoWhen('You', `${n} setting${n === 1 ? '' : 's'}`), code: JSON.stringify(shown, null, 2), off: off.has('setting:*') });
  }
  return rows;
}

// What the list calls a plugin: the person's name for it, else the plugin's own, else its signature's,
// else its file.
function pluginName(file) {
  const own = PRO.custom?.names?.[file];
  if (own) return own;
  const rec = PRO.plugins.get(file);
  const stem = file.replace(/\.js$/, '');
  if (rec?.name && rec.name !== stem) { PRO.knownNames.set(file, rec.name); return rec.name; }
  if (PRO.knownNames.has(file)) return PRO.knownNames.get(file);
  const signed = changeAttrs((PRO.custom?.plugins || []).find((p) => p.file === file)?.sign).name?.trim();
  if (signed) return signed.slice(0, 120);
  const words = stem.replace(/[-_.]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : stem;
}

// Changes this page made itself (undo, delete, toggles) don't ask «Undo?» again.
function quietCustom(ms = 4000) { PRO.quietUntil = Date.now() + ms; }

// The keys of the signed rows (and plugins) in a state, to see which one is new.
const signedKeys = (st) => new Set(customChanges(st).filter((r) => r.kind === 'plugin' || !r.key.endsWith(':*')).map((r) => r.key));

// Called by reloadCustom with the new state: the row that is building turns into the plugin Claude
// wrote; a new signed change (Claude changed a style, a setting, added a plugin) gets a card with
// Keep · Undo · Show in Customize; any other change to the folder gets a small «Undo».
function noticeCustomChange(st) {
  const snaps = st.snapshots || [];
  const newest = snaps[0]?.id || '';
  const files = new Set((st.plugins || []).map((p) => p.file));
  const keys = signedKeys(st);
  const prevNewest = PRO.lastSnap;
  const prevFiles = PRO.lastFiles;
  const prevKeys = PRO.lastKeys;
  PRO.lastSnap = newest;
  PRO.lastFiles = files;
  PRO.lastKeys = keys;
  if (prevNewest === undefined || newest === prevNewest) return;
  const before = snaps[1] || null;
  const b = PRO.building;
  const fresh = prevKeys ? [...keys].filter((k) => !prevKeys.has(k) && !files.has(k)) : [];
  if (b) {
    const added = [...files].find((f) => !b.before.has(f));
    if (added) { finishBuilding({ file: added, undoTo: b.snap }); return; }
    // A style or a setting instead of a plugin: the building row turns into its row.
    if (fresh.length) { finishBuilding({ key: fresh.at(-1) }); return; }
    // Something else changed (a look, a style): wait until it has been quiet for a moment.
    b.changed = true;
    clearTimeout(b.settle);
    b.settle = setTimeout(() => { if (PRO.building === b) finishBuilding({ undoTo: b.snap }); }, 4000);
    return;
  }
  if (Date.now() < (PRO.quietUntil || 0) || Date.now() - (PRO.lastCustomSave || 0) < 2500) return;
  const gone = prevFiles ? [...prevFiles].filter((f) => !files.has(f)) : [];
  const added = prevFiles ? [...files].filter((f) => !prevFiles.has(f)) : [];
  if (fresh.length) { changeCard(fresh.at(-1)); return; }
  if (added.length === 1 && !gone.length) { changeCard(added[0]); return; }
  const text = gone.length === 1 ? `Removed “${PRO.knownNames.get(gone[0]) || gone[0].replace(/\.js$/, '')}”` : wbLabel('Customization changed');
  if (before) toastAction(text, wbLabel('Undo'), () => undoCustom(before.id));
}

// The card for a change that just arrived: «Style Context pills: a filling gauge», Keep · Undo · Show in Customize.
function changeCard(key) {
  const row = customChanges(PRO.custom).find((r) => r.key === key);
  if (!row) return;
  // A style written outside Meridian (by an agent) applies once the person approves it in Meridian's own dialog.
  const waiting = row.kind === 'style' && PRO.custom?.cssPending;
  notice('custom-change', '', [
    waiting ? { label: wbLabel('Use it'), accent: true, run: approvePlugins } : { label: wbLabel('Keep'), accent: true, run: () => {} },
    { label: wbLabel('Undo'), run: () => { const now = customChanges(PRO.custom).find((r) => r.key === key); if (now) undoChange(now); } },
    { label: wbLabel('Show in Customize'), run: () => showInCustomize(key) },
  ], { icon: 'settings', closable: false });
  const msg = $('#notice .msg');
  msg.classList.add('change-card');
  msg.append(kindChip(row.kind), h('b', 'cc-name', row.name), h('span', 'cc-note', waiting ? 'added to Customize. It applies once you approve it.' : 'added to Customize. Turn it off or undo it there any time.'));
}

function showInCustomize(key) {
  openPanel('customize');
  PRO.arrived = key;
  setTimeout(() => { if (PRO.arrived === key) PRO.arrived = null; }, 1800);
  renderPanel();
  [...document.querySelectorAll('#side-body .prow')].find((r) => r.dataset.key === key)?.scrollIntoView({ block: 'nearest' });
}

function kindChip(kind) {
  const c = h('span', `pkind ${kind}`, KIND_LABEL[kind] || kind);
  return c;
}

async function undoCustom(id) {
  quietCustom();
  try { await wb.customRestore(id); } catch (err) { toast(cleanErr(err), 5000); }
}

// The name a change written from the field gets: the request itself, short, on one line.
function requestName(request) {
  const t = String(request || '').replace(/["\\\s]+/g, ' ').trim().slice(0, 60).trim();
  return t ? t[0].toUpperCase() + t.slice(1) : wbLabel('My change');
}

// What the field sends: the request, and that whatever it becomes is signed with that name, so it is a
// row of Your changes (a plugin, a style block or a settings entry). One line: Return sends it.
function signedRequest(request) {
  const name = requestName(request);
  return `${String(request).replace(/\s+/g, ' ').trim()} — (Meridian: sign this change with the name "${name}" as AGENTS.md says: a plugin starts with // @change name="${name}" by="claude" at="<now>"; a style goes in its own user.css block /* @change id="<short-id>" name="${name}" by="claude" at="<now>" */ … /* @end */; a setting is recorded in settings.json "_changes" with "name": "${name}" and the keys it set.)`;
}

async function startBuilding(request) {
  const st = PRO.custom || {};
  PRO.building = { request, since: Date.now(), before: new Set((st.plugins || []).map((p) => p.file)), snap: st.snapshots?.[0]?.id || '', term: null };
  const b = PRO.building;
  if (PRO.lastSnap === undefined) { PRO.lastSnap = b.snap; PRO.lastFiles = b.before; PRO.lastKeys = signedKeys(st); }
  if (PRO.activePanel === 'customize') renderPanel();
  const t = await askToCustomize(signedRequest(request));
  if (PRO.building !== b) return;
  if (!t) { finishBuilding({ failed: true }); return; }
  b.term = t;
  // Claude's session ended, or nothing came of it for a long while: the row goes.
  b.watch = setInterval(() => {
    if (PRO.building !== b) { clearInterval(b.watch); return; }
    if ((b.term?.exited && !b.changed) || Date.now() - b.since > 15 * 60 * 1000) finishBuilding({ failed: true });
  }, 1000);
}

function finishBuilding({ file, key, undoTo, failed } = {}) {
  const b = PRO.building;
  if (!b) return;
  clearInterval(b.watch);
  clearTimeout(b.settle);
  PRO.building = null;
  if (file) {
    PRO.arrived = file;
    setTimeout(() => { if (PRO.arrived === file) PRO.arrived = null; }, 1800);
    toastAction(`Added “${pluginName(file)}”`, wbLabel('Undo'), () => deletePlugin(file, { quiet: true }));
  } else if (key) {
    const row = customChanges(PRO.custom).find((r) => r.key === key);
    PRO.arrived = key;
    setTimeout(() => { if (PRO.arrived === key) PRO.arrived = null; }, 1800);
    if (row) toastAction(`Added “${row.name}”`, wbLabel('Undo'), () => { const now = customChanges(PRO.custom).find((r) => r.key === key); if (now) undoChange(now); });
  } else if (!failed && undoTo) {
    toastAction(wbLabel('Done'), wbLabel('Undo'), () => undoCustom(undoTo));
  } else if (failed) {
    toast(wbLabel('Nothing was added; Claude Code’s answer is in its terminal'), 4000);
  }
  if (PRO.activePanel === 'customize') renderPanel();
}

async function deletePlugin(file, { quiet = false } = {}) {
  const name = pluginName(file);
  PRO.knownNames.set(file, name);
  quietCustom();
  let res;
  try { res = await wb.customDeletePlugin(file); } catch (err) { toast(cleanErr(err), 5000); return; }
  if (!quiet && res?.snapshot) toastAction(`Undone: ${name}`, 'Return', () => undoCustom(res.snapshot), 6000);
}

// Writes user.css or settings.json with one change taken out (or put back); the folder's watcher
// reloads the state.
async function writeCustom(rel, text) {
  quietCustom();
  try { await wb.customWriteFile(rel, text); return true; } catch (err) { toast(cleanErr(err), 5000); return false; }
}

const settingsText = (o) => JSON.stringify(o, null, 2) + '\n';

// «Undo this change»: the change goes from its file completely; the toast's «Return» puts it back.
async function undoChange(row) {
  hideNotice('custom-change');
  if (row.kind === 'plugin') { await deletePlugin(row.file); return; }
  const st = PRO.custom || {};
  if (row.kind === 'style') {
    const before = typeof st.css === 'string' ? st.css : '';
    const segs = parseUserCss(before);
    const removed = segs.filter((s) => s.key === row.key).map((s) => s.text).join('');
    const after = segs.filter((s) => s.key !== row.key).map((s) => s.text).join('');
    if (!(await writeCustom('user.css', after))) return;
    if (PRO.custom) PRO.custom.css = after;
    toastAction(`Undone: ${row.name}`, 'Return', () => {
      const now = typeof PRO.custom?.css === 'string' ? PRO.custom.css : '';
      const back = now === after ? before : row.key === 'style:*' ? removed + now : now + (now && !now.endsWith('\n') ? '\n' : '') + removed;
      writeCustom('user.css', back);
    }, 6000);
    return;
  }
  const raw = isObj(st.settings) ? clone(st.settings) : null;
  if (!raw) return;
  const { changes, own } = parseSettingsChanges(raw);
  const change = changes.find((c) => c.key === row.key);
  const keys = row.key === 'setting:*' ? own : change ? change.keys.filter((k) => !changes.some((o) => o !== change && o.keys.includes(k))) : [];
  const values = keys.map((k) => [k, clone(getPath(raw, k))]);
  const list = Array.isArray(raw._changes) ? raw._changes : [];
  const at = change ? list.findIndex((c) => isObj(c) && c.name?.trim() === change.name && (c.id === change.rawId)) : -1;
  const entry = at >= 0 ? clone(list[at]) : null;
  const after = clone(raw);
  for (const [k] of values) deletePath(after, k);
  if (at >= 0) { after._changes.splice(at, 1); if (!after._changes.length) delete after._changes; }
  if (!(await writeCustom('settings.json', settingsText(after)))) return;
  toastAction(`Undone: ${row.name}`, 'Return', () => {
    const now = isObj(PRO.custom?.settings) ? clone(PRO.custom.settings) : {};
    for (const [k, v] of values) if (v !== undefined) setPath(now, k, v);
    if (entry && !(Array.isArray(now._changes) && now._changes.some((c) => isObj(c) && c.id === entry.id && c.name === entry.name))) {
      now._changes = Array.isArray(now._changes) ? now._changes : [];
      now._changes.splice(Math.min(at, now._changes.length), 0, entry);
    }
    writeCustom('settings.json', settingsText(now));
  }, 6000);
}

// What the Customize panel shows of a state.
const customView = (st) => JSON.stringify([customChanges(st).map(({ plugin, ...r }) => [r, plugin?.approved, PRO.plugins.get(r.key)?.status]), st.safeMode, st.unavailable, st.settingsError, st.examples, st.root, activePreset(), !!PRO.building]);

// A row switched: at once here (the rest stays as it is), then kept by main.
function toggleChange(row, on) {
  const st = PRO.custom;
  if (!st) return;
  st.disabled = (st.disabled || []).filter((k) => k !== row.key).concat(on ? [] : [row.key]);
  PRO.customView = customView(st); // the switch already shows it
  if (row.kind === 'plugin') quietCustom(2000);
  else if (row.kind === 'style') applyUserCss(st);
  else { const prev = PRO.settings; PRO.settings = effectiveSettings(st.safeMode ? null : activeSettings(st)); applySettings(prev); }
  toast(`${on ? wbLabel('On') : wbLabel('Off')}: ${row.name}`);
  wb.customTogglePlugin(row.key, on).catch((err) => toast(cleanErr(err)));
}

function exampleRow(ex) {
  const row = h('div', 'pexample');
  row.dataset.file = ex.file;
  const add = h('button', 'add', wbLabel('Add'));
  add.title = (WB_KO ? `예제 플러그인 ‘${ex.name}’ 추가` : wbZh(`Add the example plugin “${ex.name}”`));
  add.addEventListener('click', async () => {
    add.disabled = true;
    PRO.knownNames.set(ex.file, ex.name);
    quietCustom();
    try { await wb.customAddExample(ex.file); } catch (err) { add.disabled = false; toast(cleanErr(err), 5000); return; }
    PRO.arrived = ex.file;
    setTimeout(() => { if (PRO.arrived === ex.file) PRO.arrived = null; }, 1800);
    toastAction((WB_KO ? `‘${ex.name}’ 추가 완료` : wbZh(`Added “${ex.name}”`)), wbLabel('Undo'), () => deletePlugin(ex.file, { quiet: true }));
  });
  row.append(h('span', 'ptag', wbLabel('Example')), h('span', 'pname', ex.name), add);
  return row;
}

async function openPluginCode(file) {
  const st = PRO.custom || {};
  if (S.project?.root !== st.root) { await setProject(await wb.customOpen()); openPanel('customize'); }
  openFile(`plugins/${file}`, { focus: true });
}

function renamePlugin(row, file) {
  const nameEl = row.querySelector('.pname');
  if (!nameEl) return;
  const input = h('input', 'plugin-rename');
  input.type = 'text';
  input.value = pluginName(file);
  input.maxLength = 80;
  input.setAttribute('aria-label', wbLabel('Plugin name'));
  nameEl.replaceWith(input);
  PRO.renaming = true;
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    PRO.renaming = false;
    const value = input.value.trim();
    if (save && value && value !== pluginName(file)) {
      PRO.custom.names = { ...(PRO.custom.names || {}), [file]: value };
      try { await wb.customRenamePlugin(file, value); } catch (err) { toast(cleanErr(err)); }
    }
    if (PRO.activePanel === 'customize') renderPanel();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

function closePluginMenu() {
  PRO.pluginMenu?.remove();
  PRO.pluginMenu = null;
  if (PRO.renderPending) setTimeout(() => { if (PRO.renderPending && !PRO.pluginMenu) renderPanel(); });
}

// «⋯»: Show what it changes (the code or the settings, under the row), Undo this change.
function openPluginMenu(row, change, anchor) {
  closePluginMenu();
  const menu = h('div', 'plugin-menu');
  menu.setAttribute('role', 'menu');
  const item = (label, cls, run) => {
    const b = h('button', `plugin-menu-item ${cls || ''}`, label);
    b.setAttribute('role', 'menuitem');
    b.addEventListener('click', (e) => { e.stopPropagation(); closePluginMenu(); run(); });
    menu.appendChild(b);
  };
  const shown = PRO.showCode?.has(change.key);
  item(shown ? wbLabel('Hide what it changes') : wbLabel('Show what it changes'), 'show', () => showChangeCode(change.key, !shown));
  item(wbLabel('Undo this change'), 'undo', () => { row.classList.add('leaving'); setTimeout(() => undoChange(change), 180); });
  // A plugin also keeps what its menu had before: Rename, Open its code.
  if (change.kind === 'plugin') {
    menu.appendChild(h('hr'));
    item(wbLabel('Rename'), 'rename', () => renamePlugin(row, change.file));
    item(wbLabel('Open its code'), 'code', () => openPluginCode(change.file));
  }
  row.appendChild(menu);
  anchor.classList.add('open');
  PRO.pluginMenu = menu;
  const away = (e) => {
    if (menu.contains(e.target) || anchor.contains(e.target)) return;
    closePluginMenu();
  };
  const esc = (e) => { if (e.key === 'Escape') closePluginMenu(); };
  document.addEventListener('mousedown', away, true);
  document.addEventListener('keydown', esc, true);
  const remove = menu.remove.bind(menu);
  menu.remove = () => { document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', esc, true); anchor.classList.remove('open'); remove(); };
  menu.querySelector('button')?.focus();
}

function showChangeCode(key, on) {
  PRO.showCode = PRO.showCode || new Set();
  if (on) PRO.showCode.add(key); else PRO.showCode.delete(key);
  if (PRO.activePanel === 'customize') renderPanel();
}

// A plugin's code, read once per version (by its hash).
async function pluginCode(p) {
  PRO.codeCache = PRO.codeCache || new Map();
  const id = `${p.file}:${p.sha256 || p.mtimeMs}`;
  if (PRO.codeCache.has(id)) return PRO.codeCache.get(id);
  let text;
  try { text = String(await wb.customPluginCode(p.file)); } catch (err) { text = cleanErr(err); }
  PRO.codeCache.set(id, text);
  return text;
}

// One row: the switch, the name with its kind and «who · when» under it, «⋯»; the code under it when shown.
function changeRow(c, st) {
  const p = c.plugin;
  const rec = p ? PRO.plugins.get(p.file) : null;
  const off = c.off;
  const status = st.safeMode ? 'safe' : off ? 'off' : rec?.status || 'loading';
  const row = h('div', `prow${off || st.safeMode ? ' off' : ''}${PRO.arrived === c.key ? ' arrived' : ''}`);
  row.dataset.key = c.key;
  row.dataset.kind = c.kind;
  if (p) row.dataset.file = p.file;
  const sw = h('button', `sw${off ? '' : ' on'}`);
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(!off));
  sw.disabled = !!st.safeMode;
  sw.title = off ? wbLabel('Off — click to turn on') : wbLabel('On — click to turn off');
  sw.setAttribute('aria-label', c.name);
  sw.addEventListener('click', () => {
    const on = sw.getAttribute('aria-checked') !== 'true';
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', String(on));
    sw.title = on ? wbLabel('On — click to turn off') : wbLabel('Off — click to turn on');
    row.classList.toggle('off', !on);
    toggleChange(c, on);
  });
  const mid = h('div', 'pmid');
  const name = h('span', 'pname', c.name);
  const sub = h('div', 'psub');
  sub.append(kindChip(c.kind));
  if (c.sub) sub.append(h('span', 'pwho', c.sub));
  mid.append(name, sub);
  row.append(sw, mid);
  if (p && (status === 'error' || status === 'inactive') && !off) {
    const dot = h('span', 'perr-dot');
    dot.title = rec?.error || wbLabel('This plugin didn’t register anything');
    name.title = dot.title;
    row.appendChild(dot);
  }
  if (p && !p.approved && !off && !st.safeMode) {
    const allow = h('button', 'allow', wbLabel('Allow…'));
    allow.title = wbLabel('New or changed code: Meridian asks you once before it runs');
    allow.addEventListener('click', approvePlugins);
    row.appendChild(allow);
  }
  const more = h('button', 'more');
  more.title = wbLabel('More');
  more.setAttribute('aria-label', (WB_KO ? `${c.name} 더 보기` : wbZh(`More for ${c.name}`)));
  more.innerHTML = icon('more', 16);
  more.addEventListener('click', (e) => { e.stopPropagation(); if (more.classList.contains('open')) closePluginMenu(); else openPluginMenu(row, c, more); });
  row.appendChild(more);
  if (PRO.showCode?.has(c.key)) {
    const code = h('pre', 'pcode', p ? wbLabel('Loading…') : c.code || '');
    if (p) pluginCode(p).then((t) => { code.textContent = t; });
    row.appendChild(code);
  }
  return row;
}

function buildingRow(b) {
  const row = h('div', 'prow building');
  row.setAttribute('aria-live', 'polite');
  const pill = h('span', 'bpill');
  pill.append(h('i'), h('i'), h('i'));
  const name = h('span', 'pname', b.request);
  name.title = wbLabel('Claude Code is writing it…');
  const x = h('button', 'more stop');
  x.title = wbLabel('Stop waiting (Claude Code keeps its terminal)');
  x.setAttribute('aria-label', x.title);
  x.innerHTML = icon('x', 12);
  x.addEventListener('click', () => finishBuilding({ failed: false }));
  row.append(pill, name, x, h('span', 'trace'));
  return row;
}

function pluginWriteField() {
  const form = h('form', 'plugin-write');
  const plus = h('span', 'plus');
  plus.innerHTML = icon('plus', 14);
  const field = h('input');
  field.type = 'text';
  field.setAttribute('aria-label', wbLabel('Write yourself a plugin'));
  field.maxLength = 2000;
  const hint = h('span', 'hint');
  hint.setAttribute('aria-hidden', 'true');
  const hintText = h('span', '', PLUGIN_HINTS[PRO.hintIdx || 0]);
  hint.appendChild(hintText);
  const ret = h('span', 'ret', '↵');
  form.append(plus, field, hint, ret);
  const sync = () => form.classList.toggle('typed', !!field.value);
  field.addEventListener('input', sync);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = field.value.trim();
    if (!text) { field.focus(); return; }
    field.value = '';
    sync();
    startBuilding(text);
  });
  // One hint at a time, every few seconds, while the field is in sight and empty.
  clearInterval(PRO.hintTimer);
  PRO.hintTimer = setInterval(() => {
    if (!form.isConnected) { clearInterval(PRO.hintTimer); return; }
    if (field.value) return;
    PRO.hintIdx = ((PRO.hintIdx || 0) + 1) % PLUGIN_HINTS.length;
    hintText.classList.add('out');
    setTimeout(() => { hintText.textContent = PLUGIN_HINTS[PRO.hintIdx]; hintText.classList.remove('out'); hintText.classList.add('in'); requestAnimationFrame(() => requestAnimationFrame(() => hintText.classList.remove('in'))); }, 220);
  }, 3200);
  return form;
}

function renderCustomizePanel(el) {
  const st = PRO.custom || {};
  closePluginMenu();
  const head = h('div', 'panel-head');
  head.append(h('h2', '', wbLabel('Customize')));
  el.appendChild(head);
  if (st.unavailable) { el.appendChild(h('p', 'warn-box', wbLabel('Customizing is unavailable right now.'))); return; }

  // 1. The look: three pictures in a row, one click each; the one in use is marked.
  const looks = h('div', 'custom-looks');
  const current = activePreset();
  for (const [id, p] of Object.entries(PRESETS)) {
    const on = current === id;
    const card = h('button', `look${on ? ' on' : ''}`);
    card.dataset.preset = id;
    card.title = p.about;
    card.setAttribute('aria-pressed', String(on));
    card.append(lookThumb(id), h('span', 'look-name', on ? `${p.label} ✓` : p.label));
    card.addEventListener('click', () => { if (!on) setPreset(id); });
    looks.appendChild(card);
  }
  el.appendChild(looks);
  if (current) {
    const back = h('button', 'link look-back small', wbLabel('As it was'));
    back.addEventListener('click', () => setPreset(''));
    el.appendChild(back);
  }
  if (st.settingsError) el.appendChild(h('p', 'warn-box', `The settings file has a mistake (${st.settingsError}), so the defaults are used. Ask the AI to fix it.`));

  // 2. Your changes: every plugin, style and setting, one row each; under them, write yourself one.
  const pl = h('div', 'custom-plugins');
  pl.appendChild(h('h3', '', wbLabel('Your changes')));
  if (st.safeMode) pl.appendChild(h('p', 'muted small', wbLabel('Safe Mode is on: none of your changes apply.')));
  const list = h('div', 'plugin-list');
  for (const c of customChanges(st)) list.appendChild(changeRow(c, st));
  if (PRO.building) list.appendChild(buildingRow(PRO.building));
  pl.appendChild(list);
  // Meridian's examples: never on by themselves, one click adds one (Undo in its toast).
  for (const ex of st.examples || []) pl.appendChild(exampleRow(ex));
  pl.appendChild(pluginWriteField());
  el.appendChild(pl);

  // Project health findings ignored in this project, to show again.
  const ignored = typeof healthCustomizeSection === 'function' ? healthCustomizeSection() : null;
  if (ignored) el.appendChild(ignored);
  const perms = typeof apermCustomizeSection === 'function' ? apermCustomizeSection() : null;
  if (perms) el.appendChild(perms);

  // Advanced: the folder and its files, Safe Mode.
  const adv = h('details', 'section advanced');
  adv.appendChild(h('summary', '', wbLabel('Advanced')));
  adv.appendChild(h('p', 'muted small', wbLabel('Everything lives in one folder: plugins/ (add-ons, one file each), user.css (styles), settings.json (fonts, theme, layout), AGENTS.md (instructions for the AI) and API.md (the reference). You can edit them yourself.')));
  const aa = h('div', 'row-actions');
  aa.append(btn(wbLabel('Open folder'), '', async () => { try { await setProject(await wb.customOpen()); openPanel('customize'); } catch (err) { toast(cleanErr(err)); } }), btn(IS_MAC ? wbLabel('Show in Finder') : wbLabel('Show in folder'), '', () => wb.customReveal()));
  adv.appendChild(aa);
  adv.appendChild(h('div', 'path mono small', st.root || ''));
  const safe = h('label', 'switch-row');
  const cb = h('input');
  cb.type = 'checkbox';
  cb.checked = !!st.safeMode;
  cb.addEventListener('change', () => setSafeMode(cb.checked));
  const txt = h('span');
  txt.append(h('b', '', wbLabel('Safe Mode')), h('span', 'muted small', wbLabel(' — start without plugins, user.css and settings.json. Use it if an add-on breaks the Workbench.')));
  safe.append(cb, txt);
  adv.appendChild(safe);
  if (st.safeMode) adv.open = true;
  el.appendChild(adv);
}

// ======================================================================== host commands + boot

function proHostCommand(msg) {
  if (msg.type === 'new-hub') newHubWizard();
  if (msg.type === 'customize') customizeWithClaude();
  if (msg.type === 'customize-panel') openPanel('customize');
  if (msg.type === 'safe-mode') setSafeMode(msg.on !== false);
  if (msg.type === 'secrets') openPanel('secrets');
}

// Crash guard: a start of this page that began running plugins and never got through them failed;
// two such starts in a row and the page starts in Safe Mode. Counted per tab (sessionStorage: it
// survives the tab's reload, the reload after a crash and session restore) and only while plugin code
// runs. It used to be one counter for every Workbench page, reset 4 s after a start: Workbench tabs
// restored together after a normal restart each added one before any reset it, and the third (or a
// second after a quick quit) started in Safe Mode for nothing (04.12).
const BOOT_KEY = 'wb.failedStarts';
async function proBoot() {
  let failed = 0;
  try { failed = Number(sessionStorage.getItem(BOOT_KEY) || 0) || 0; } catch {}
  // (The old shared counter: gone.)
  try { localStorage.removeItem('wb.bootCount'); } catch {}
  PRO.bootGuard = { failed, armed: false };
  try { PRO.info = await wb.info(); } catch {}
  if (failed >= 2 && PRO.info && !PRO.info.safeMode) {
    try { sessionStorage.removeItem(BOOT_KEY); } catch {}
    PRO.bootGuard = null;
    await wb.customSafeMode(true).catch(() => {});
    setTimeout(() => notice('crash-safe', 'The Workbench didn’t finish starting twice in a row, so it started in Safe Mode (no plugins). Check the Customize panel.', [{ label: wbLabel('Open Customize'), accent: true, run: () => openPanel('customize') }]), 500);
  }
  PRO.settings = effectiveSettings(null);
  initSidePane();
  initProKeys();
  $('#new-hub').addEventListener('click', newHubWizard);
  $('#open-as-hub')?.addEventListener('click', openAsHub);
  $('#welcome-customize')?.addEventListener('click', customizeWithClaude);
  $('#status-custom').addEventListener('click', () => openPanel('customize'));
  // A file of the customization folder saved by hand here: no «Undo?» for one's own typing.
  bus.addEventListener('file-save', () => { if (S.project?.root && S.project.root === PRO.custom?.root) PRO.lastCustomSave = Date.now(); });
  $('#status-vault').addEventListener('click', () => openPanel('secrets'));
  wb.onCustomChange((p) => { if (p?.safeMode === true) reloadCustom({ quiet: true }).then(reloadForSafeMode); else reloadCustom(); });
  wb.onVaultChange(() => refreshVault().then(() => stsVaultChanged()));
  bus.addEventListener('info', (e) => { PRO.info = e.detail; });
  bus.addEventListener('editor-ready', () => applySettings(PRO.settings)); // editor options only; keep the dragged layout
  bus.addEventListener('project', () => { refreshVault(); scanSecrets(); refreshHub(); hideNotice(PRO.noticeKey?.startsWith('pasted:') ? PRO.noticeKey : null); });
  await reloadCustom({ quiet: true });
  refreshVault();
  refreshSandbox(false);
  // Through its plugins (a moment for what they started): this start didn't fail.
  const guard = PRO.bootGuard;
  PRO.bootGuard = null;
  if (guard?.armed) setTimeout(() => { try { sessionStorage.removeItem(BOOT_KEY); } catch {} }, 1000);
  else if (guard?.failed) { try { sessionStorage.removeItem(BOOT_KEY); } catch {} }
}
