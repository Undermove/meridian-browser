/* Meridian Workbench — what a chat can do, from its ⋯ menu (on its row in the Chats list and on the strip
 * over the terminal; a right click on either opens the same menu):
 *   Rename · Mark as Unread/Read · Mute/Unmute · Restart session (a shell: Restart shell) · Open on phone
 *   (Claude Code) · Chat settings… · Close.
 * And the MCP banner: when Claude Code's MCP servers change (Meridian's own "Connect", `claude mcp add`,
 * a project's .mcp.json), each Claude Code chat started before shows a banner over its terminal, since
 * Claude Code reads its servers only when a session starts; a restart keeps the conversation.
 *
 * Restarting is restartSession(t) (workbench.js): the same session resumed in place with its flags.
 * Open on phone shows a QR code of the session's Remote Control link (https://claude.ai/code/…), the
 * one Claude Code itself prints and writes to the session's transcript; the code is made by Chromium's
 * own QR generator in the browser, nothing goes over the network. No link known: nothing is made up.
 */
const CA = { mcp: null, mcpAsked: 0, menu: null, phone: null };

// ---------------------------------------------------------------- the ⋯ menu

const chatIsAgent = (t) => t.kind !== 'shell' || !!t.sessionId;
const chatIsShell = (t) => t.kind === 'shell' && !t.sessionId;

// Whether "Restart" can do its job here, and if not, why (the item's tooltip).
function chatRestartBlocked(t) {
  if (t.restarting) return 'Restarting…';
  if (chatIsShell(t)) return '';
  if (!RESUMABLE(t)) return `${AGENT_UI[t.kind]?.label || 'This agent'} can’t pick up its conversation again`;
  if (!t.sessionId) return 'Available once the session has started';
  return '';
}

function chatMenuClose() {
  const m = CA.menu;
  if (!m) return;
  CA.menu = null;
  m.el.remove();
  document.removeEventListener('pointerdown', m.outside, true);
  document.removeEventListener('keydown', m.keys, true);
  window.removeEventListener('blur', m.blur);
  m.anchor?.setAttribute?.('aria-expanded', 'false');
}

// `at`: the button it hangs from, or a point ({ x, y }) for a right click. `from`: 'list' or 'strip',
// where Rename edits the name in place.
function chatMenu(t, at, from = 'strip') {
  const again = CA.menu && CA.menu.t === t && CA.menu.anchor === at;
  chatMenuClose();
  if (again || !t || t.closed) return;
  const agent = chatIsAgent(t);
  const blocked = chatRestartBlocked(t);
  const items = [
    { a: 'rename', label: wbLabel('Rename'), hint: wbLabel('double-click') },
    // Its own copy of the project: bring its changes in, its site, the folder (chat-copy.js).
    ...(typeof copyMenuItems === 'function' ? copyMenuItems(t) : []),
    // Unread and Mute (chat-unread.js).
    ...(typeof chatSetUnread === 'function' ? [
      { a: 'unread', label: t.unread ? wbLabel('Mark as Read') : wbLabel('Mark as Unread'), fresh: true },
      { a: 'mute', label: t.muted ? wbLabel('Unmute') : wbLabel('Mute'), fresh: true },
    ] : []),
    { a: 'restart', label: agent ? wbLabel('Restart session') : wbLabel('Restart shell'), disabled: blocked },
    ...(termIsClaude(t) && !t.exited ? [{ a: 'phone', label: wbLabel('Open on phone') }] : []),
    { sep: true },
    ...(agent && termHasSettings(t) && !t.exited ? [{ a: 'settings', label: wbLabel('Chat settings…') }] : []),
    { a: 'close', label: wbLabel('Close') },
  ];
  const el = document.createElement('div');
  el.className = 'chat-menu';
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-label', termName(t));
  for (const it of items) {
    if (it.sep) { el.appendChild(Object.assign(document.createElement('hr'), { className: 'chat-menu-sep' })); continue; }
    const b = document.createElement('button');
    b.className = 'chat-menu-item';
    b.setAttribute('role', 'menuitem');
    b.dataset.a = it.a;
    b.innerHTML = `<span class="cm-label">${esc(it.label)}</span>${it.hint ? `<span class="cm-hint">${esc(it.hint)}</span>` : it.fresh ? `<span class="cm-new">${wbLabel("NEW")}</span>` : ''}`;
    if (it.disabled) { b.disabled = true; b.title = it.disabled; }
    el.appendChild(b);
  }
  document.body.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  let x, y;
  if (at instanceof Element) {
    const r = at.getBoundingClientRect();
    x = r.right - w; y = r.bottom + 4;
    if (y + h > innerHeight - 8) y = r.top - 4 - h;
    at.setAttribute('aria-expanded', 'true');
  } else { x = at.x; y = at.y; if (y + h > innerHeight - 8) y = at.y - h; }
  el.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  const outside = (e) => { if (!el.contains(e.target) && !(at instanceof Element && at.contains(e.target))) chatMenuClose(); };
  const keys = (e) => {
    const list = [...el.querySelectorAll('.chat-menu-item:not(:disabled)')];
    const i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); chatMenuClose(); if (at instanceof Element) at.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1) + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % list.length]?.focus();
    }
  };
  const blur = () => chatMenuClose();
  CA.menu = { t, el, anchor: at, outside, keys, blur };
  setTimeout(() => { if (CA.menu?.el === el) document.addEventListener('pointerdown', outside, true); }, 0);
  document.addEventListener('keydown', keys, true);
  window.addEventListener('blur', blur);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('.chat-menu-item');
    if (!b || b.disabled) return;
    chatMenuClose();
    chatMenuDo(t, b.dataset.a, from, at);
  });
  // Opened from the keyboard: the first item has the focus.
  if (at instanceof Element && document.activeElement === at) el.querySelector('.chat-menu-item:not(:disabled)')?.focus();
}

function chatMenuDo(t, a, from, at) {
  if (a.startsWith('copy-') && typeof copyMenuDo === 'function') copyMenuDo(t, a);
  else if (a === 'rename') {
    if (from === 'list' && typeof chatsRename === 'function') chatsRename(t);
    else { if (S.activeTerm !== t) activateTerm(t); renameTerm(t); }
  } else if (a === 'unread') chatSetUnread(t, !t.unread);
  else if (a === 'mute') chatSetMuted(t, !t.muted);
  else if (a === 'restart') chatRestart(t);
  else if (a === 'phone') chatPhone(t);
  else if (a === 'settings') {
    const tab = [...document.querySelectorAll('#term-tab-list .ttab')][S.terms.indexOf(t)];
    termSettings(t, tab?.querySelector('.tab-settings') || (at instanceof Element ? at : tab) || document.body);
  } else if (a === 'close') killTerm(t);
}

function chatMoreButton(t, from) {
  const b = document.createElement('button');
  b.className = from === 'list' ? 'chat-more' : 'tab-more';
  b.title = wbLabel('More');
  b.setAttribute('aria-label', `More for ${termName(t)}`);
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', 'false');
  b.innerHTML = icon('more', from === 'list' ? 14 : 12);
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', (e) => { e.stopPropagation(); chatMenu(t, b, from); });
  b.addEventListener('dblclick', (e) => e.stopPropagation());
  return b;
}

// ---------------------------------------------------------------- restart

// A Claude Code or Codex chat: the same conversation in a new process (asked first while it works);
// a shell: a new shell in its place.
async function chatRestart(t, opts = {}) {
  if (!t || t.closed || chatRestartBlocked(t)) return null;
  if (chatIsShell(t)) return chatRestartShell(t);
  if (SessionStatus.get(t.id).state === 'working') {
    const ok = await confirmBox(`Stop “${termName(t)}” and restart?`,
      'It’s working right now. What it’s doing stops; the conversation, model and mode stay. Restarting picks up new MCP servers and settings.',
      'Stop and restart', true);
    if (!ok || t.closed) return null;
  }
  return restartSession(t, opts);
}

async function chatRestartShell(t) {
  if (t.restarting) return null;
  t.restarting = true;
  const at = S.terms.indexOf(t);
  const front = S.activeTerm;
  const name = t.custom || '';
  await killTerm(t, { quiet: true });
  const next = await launch('shell');
  if (!next) return null;
  next.xterm.writeln('\x1b[2mShell restarted.\x1b[0m');
  if (name) saveTermName(next, name);
  if (t.muted) { next.muted = true; syncTermMeta(next); }
  S.terms.splice(S.terms.indexOf(next), 1);
  S.terms.splice(Math.min(at, S.terms.length), 0, next);
  if (front && front !== t && !front.closed && S.terms.includes(front)) activateTerm(front);
  else renderTermTabs();
  return next;
}

// ---------------------------------------------------------------- MCP servers changed

// What Claude Code loads in this project, per account (C++ reads its config files and watches them).
async function chatMcpLoad() {
  if (!S.project || typeof wb.claudeMcp !== 'function') return;
  const asked = ++CA.mcpAsked;
  let v;
  try { v = await wb.claudeMcp(); } catch { return; }
  if (asked !== CA.mcpAsked || !v || typeof v !== 'object' || !v.accounts) return;
  chatMcpSet(v);
}

const chatMcpOf = (t) => {
  const names = CA.mcp?.accounts?.[t.accountId || CA.mcp.current];
  return Array.isArray(names) ? names : null;
};

// Each Claude Code chat keeps the servers there were when it started; one started before a server
// was added shows the banner. A chat that started after the config files last changed (`changed`, their
// modification time) read them as they are: it just takes the new list.
function chatMcpSet(v) {
  const first = !CA.mcp;
  CA.mcp = v;
  const since = Number(v.changed) || 0;
  let changed = false;
  for (const t of S.terms) {
    if (!termIsClaude(t) || t.exited || t.closed) continue;
    const names = chatMcpOf(t);
    if (!names) continue;
    if (!t.mcpSeen || first || (t.mcpStarted || 0) > since) { t.mcpSeen = names; continue; }
    const later = t.mcpLater || [];
    const added = names.filter((n) => !t.mcpSeen.includes(n) && !later.includes(n));
    if (added.join('\n') !== (t.mcpNew || []).join('\n')) { t.mcpNew = added; changed = true; }
  }
  if (changed) chatBannerRender();
}

// A chat seen for the first time (just launched, or Claude Code started in a shell tab).
function chatMcpTrack() {
  for (const t of S.terms) {
    if (!termIsClaude(t) || t.mcpSeen || t.closed) continue;
    if (!t.mcpStarted) t.mcpStarted = Date.now();
    const names = chatMcpOf(t);
    if (names) t.mcpSeen = names;
  }
}

const quoteNames = (names) => {
  const q = names.map((n) => `“${n}”`);
  return q.length < 2 ? q.join('') : `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}`;
};

function chatBannerRender() {
  const host = $('#term-host');
  if (!host) return;
  let bar = $('#term-banner');
  const t = S.activeTerm;
  const names = t && !t.exited && !t.closed && termIsClaude(t) ? t.mcpNew || [] : [];
  // Else a chat with its own copy whose site is up (chat-copy.js).
  const other = !names.length && t && !t.closed && typeof copySiteBanner === 'function' ? copySiteBanner(t) || copyNotesBanner(t) : null;
  if (!names.length && !other) {
    // A shell chat back after a restart, with a command to offer again (chat-resume.js).
    if (typeof resumeBanner === 'function' && resumeBanner(t, host)) return;
    if (bar) { bar.remove(); host.style.removeProperty('--term-banner-h'); delete host.dataset.banner; requestAnimationFrame(() => fitActive()); }
    return;
  }
  if (other) {
    if (bar?.dataset.key === other.key) return;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'term-banner';
      bar.setAttribute('role', 'status');
      host.prepend(bar);
    }
    bar.className = `term-banner ${other.cls}`;
    bar.dataset.key = other.key;
    bar.dataset.term = t.id;
    bar.innerHTML = other.html;
    bar.onclick = (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) other.act(a); };
    host.dataset.banner = 'on';
    host.style.setProperty('--term-banner-h', `${bar.offsetHeight}px`);
    requestAnimationFrame(() => fitActive());
    return;
  }
  const key = `${t.id}|${names.join('\n')}`;
  if (bar?.dataset.key === key) return;
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'term-banner';
    bar.setAttribute('role', 'status');
    host.prepend(bar);
  }
  bar.className = 'term-banner mcp';
  bar.dataset.key = key;
  bar.dataset.term = t.id;
  bar.innerHTML = `<p><b>MCP ${esc(quoteNames(names))} connected.</b> This session started before ${names.length > 1 ? 'them' : 'it'}, so Claude doesn’t see ${names.length > 1 ? 'them' : 'it'} yet. A restart keeps the conversation.</p>
    <button class="btn small accent" data-a="restart">${wbLabel("Restart session")}</button><button class="btn small" data-a="later">${wbLabel("Later")}</button>`;
  bar.onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'restart') chatRestart(t);
    if (a === 'later') { t.mcpLater = [...new Set([...(t.mcpLater || []), ...names])]; t.mcpNew = []; chatBannerRender(); t.xterm.focus(); }
  };
  host.dataset.banner = 'on';
  host.style.setProperty('--term-banner-h', `${bar.offsetHeight}px`);
  requestAnimationFrame(() => fitActive());
}

// ---------------------------------------------------------------- open on phone

// Claude Code prints its Remote Control link once it's on: "/remote-control is active · Continue here,
// on your phone, or at https://claude.ai/code/session_…" (Claude Code 2.1.336). Its own text wraps a
// long line, so a link that runs to the right edge goes on with the next line.
const RC_LINK = /Continue here, on your phone, or at\s+(https:\/\/claude\.ai\/code\/[A-Za-z0-9_-]+(?:\?[A-Za-z0-9_.~%=&-]*)?)/;
function chatRcLinkScan(t) {
  const buf = t.xterm.buffer.active;
  for (let i = buf.length - 1, n = 0; i >= 0 && n < 400; i--, n++) {
    const line = buf.getLine(i)?.translateToString(true) || '';
    if (!line.includes('Continue here, on your phone')) continue;
    let text = line;
    for (let j = i + 1; j < buf.length && j < i + 4; j++) {
      const next = buf.getLine(j);
      const s = next?.translateToString(true) || '';
      if (!(next?.isWrapped || text.length >= t.xterm.cols - 2) || !/^\s*[A-Za-z0-9_?=&%.~-]+$/.test(s)) break;
      text += s.trim();
    }
    const m = RC_LINK.exec(text);
    return m ? m[1] : '';
  }
  return '';
}

function chatRcOn(t) { return t.rc === 'on' || !!t.rcPending || (!!t.remote && t.rc !== 'off'); }

async function chatRcLink(t) {
  const seen = chatRcLinkScan(t);
  if (seen) return seen;
  if (typeof wb.remoteControlUrl !== 'function') return '';
  try { return String(await wb.remoteControlUrl(t.id) || ''); } catch { return ''; }
}

function qrSvg(code) {
  const n = code.size, pad = 4;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (code.bits[y * n + x] !== '1') continue;
      let run = 1;
      while (x + run < n && code.bits[y * n + x + run] === '1') run++;
      d += `M${x + pad} ${y + pad}h${run}v1h-${run}z`;
      x += run - 1;
    }
  }
  return `<svg class="qr" viewBox="0 0 ${n + pad * 2} ${n + pad * 2}" shape-rendering="crispEdges" role="img" aria-label="QR code of this chat’s Remote Control link"><rect width="100%" height="100%" fill="#fff"/><path fill="#111" d="${d}"/></svg>`;
}

// `name`: the chat's name when its tab was just replaced by a restart (the new one learns it shortly).
function chatPhone(t, { name = termName(t) } = {}) {
  if (!t || t.closed || !termIsClaude(t)) return;
  const intro = `<h3>${wbLabel("Open on your phone")}</h3><p class="sub">This chat in the Claude app on iPhone or Android, through Anthropic’s Remote Control. Nothing on ${IS_MAC ? 'your Mac' : 'this computer'} is opened to the internet.</p>`;
  if (!chatRcOn(t)) {
    const canRestart = !chatRestartBlocked(t);
    modal(`${intro}<p class="phone-off">Remote Control is off for this chat. ${canRestart ? 'Turning it on restarts the session with the same conversation.' : 'Turning it on asks Claude Code to start it in this session.'}</p>
      <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel("Cancel")}</button><button class="btn accent" data-a="rc-on">${wbLabel("Turn on and show the code")}</button></div>`, (m, close) => {
      m.classList.add('phone-modal');
      setTimeout(() => $('[data-a="rc-on"]', m)?.focus(), 0);
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      m.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a) return;
        close();
        if (a !== 'rc-on') return;
        if (canRestart) {
          const next = await chatRestart(t, { remote: true });
          if (next) chatPhone(next, { name });
        } else { toggleRemoteControl(t); chatPhone(t); }
      });
    });
    return;
  }
  const token = {};
  CA.phone = token;
  modal(`${intro}<div class="phone"><div class="qr-box" aria-busy="true"><span class="qr-wait">${wbLabel("Waiting for Claude Code’s link…")}</span></div>
      <ol><li><b>${wbLabel("Point the phone camera")}</b> at the code.</li><li>It opens <b>${esc(name)}</b> in the Claude app (sign in with the same account).</li><li>Type there; answers show up here too.</li></ol></div>
      <div class="modal-actions"><button class="btn" data-a="copy" disabled>${wbLabel("Copy link")}</button><button class="btn accent" data-a="done">${wbLabel("Done")}</button></div>`, (m, close) => {
    m.classList.add('phone-modal', 'wide');
    const stop = () => { if (CA.phone === token) CA.phone = null; };
    $('#modal-overlay').addEventListener('dismiss', stop, { once: true });
    setTimeout(() => $('[data-a="done"]', m)?.focus(), 0);
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { stop(); close(); } });
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'copy' && token.url) copyText(token.url);
      if (a === 'done') { stop(); close(); }
    });
  });
  // The link: what the terminal shows, else the session's transcript; asked again while the modal is up
  // (Remote Control takes a few seconds to connect after a restart).
  const started = Date.now();
  const look = async () => {
    if (CA.phone !== token) return;
    // A restart replaces the tab: follow the chat to its new one.
    const cur = t.closed ? S.terms.find((x) => x.sessionId && x.sessionId === t.sessionId && !x.closed) || t : t;
    const url = cur.closed ? '' : await chatRcLink(cur);
    if (CA.phone !== token) return;
    if (url && url !== token.url) {
      let code = null;
      try { code = await wb.remoteControlQr(url); } catch {}
      if (CA.phone !== token) return;
      const box = $('#modal .qr-box');
      if (code?.size && box) {
        token.url = url;
        box.removeAttribute('aria-busy');
        box.innerHTML = qrSvg(code);
        box.dataset.url = url;
        const copy = $('#modal [data-a="copy"]');
        if (copy) copy.disabled = false;
      }
    } else if (!url && Date.now() - started > 20000) {
      const wait = $('#modal .qr-wait');
      if (wait) wait.textContent = wbLabel('Claude Code hasn’t shown this chat’s link yet. Type /remote-control in the chat to see it.');
    }
    setTimeout(look, Date.now() - started < 20000 ? 1000 : 4000);
  };
  look();
}

// ---------------------------------------------------------------- wiring

addEventListener('DOMContentLoaded', () => {
  bus.addEventListener('project', () => { CA.mcp = null; chatMcpLoad(); });
  wb.onMcpChange?.((v) => { if (v && typeof v === 'object' && v.accounts) chatMcpSet(v); });
  // A project's own .mcp.json changed.
  wb.onFsChange?.(({ paths }) => { if (Array.isArray(paths) && paths.some((p) => p === '.mcp.json' || p === '')) chatMcpLoad(); });
  // Back to the window: read again, in case a change went unnoticed (cheap: a few small files).
  addEventListener('focus', () => chatMcpLoad());
  if (S.project) chatMcpLoad();
});

// After the terminals' tabs are drawn (renderTermTabs).
function chatAfterTabs() {
  chatMcpTrack();
  chatBannerRender();
}
