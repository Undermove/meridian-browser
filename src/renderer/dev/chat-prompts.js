/* Meridian Workbench — ⌘↑ / ⌘↓ (Ctrl+↑ / Ctrl+↓ off the Mac) in a chat's terminal: to your previous or
 * next message.
 *
 * Meridian marks where each of your messages starts: what you typed (or pasted) into an agent's chat
 * and sent with Enter, and in a shell the prompts its shell integration announces (OSC 133). The
 * marks show on the right edge of the terminal, over its scroll bar; the message jumped to is
 * highlighted. The strip over the terminal has the same two jumps as buttons (agent chats).
 */
const PROMPTS = { max: 300 };

const promptsMod = (e) => (wb.platform === 'darwin' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey;
const promptsKeyText = (k) => `${wb.platform === 'darwin' ? '⌘' : 'Ctrl+'}${k}`;
const promptsAgent = (t) => !!t && (t.kind === 'claude' || t.kind === 'codex' || (t.kind === 'shell' && !!t.sessionId));

// A colour as #rrggbb (xterm's decorations take only that), `p` of `a` over `b`.
function promptsMix(a, b, p) {
  const rgb = (c) => {
    const x = document.createElement('canvas').getContext('2d');
    x.fillStyle = '#000'; x.fillStyle = c;
    const s = x.fillStyle;
    if (s.startsWith('#')) return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
    return (s.match(/\d+(\.\d+)?/g) || [0, 0, 0]).slice(0, 3).map(Number);
  };
  const [x, y] = [rgb(a), rgb(b)];
  return '#' + x.map((v, i) => Math.round(v * p + y[i] * (1 - p)).toString(16).padStart(2, '0')).join('');
}
const promptsColor = () => cssVar('--space') || '#8a8fe0';

// The marks of a terminal still in its buffer, top to bottom.
function promptsList(t) {
  t.prompts = (t.prompts || []).filter((p) => !p.marker.isDisposed && p.marker.line >= 0);
  return t.prompts.sort((a, b) => a.marker.line - b.marker.line);
}

function promptsAdd(t, marker, text = '') {
  if (!marker) return null;
  const list = promptsList(t);
  // One mark per line (a shell announces its prompt again after a redraw).
  if (list.some((p) => p.marker.line === marker.line)) { marker.dispose(); return null; }
  const p = { marker, text };
  p.deco = t.xterm.registerDecoration({ marker, overviewRulerOptions: { color: promptsColor(), position: 'full' } });
  marker.onDispose(() => { p.deco?.dispose(); if (t.promptHit === p) promptsUnhit(t); });
  t.prompts.push(p);
  while (t.prompts.length > PROMPTS.max) t.prompts.shift().marker.dispose();
  promptsButtons();
  return p;
}

// Where a message sent with Enter is, from the line its mark went to (`at`): `line(y)` is the text of
// line y, `count` the lines there are. The agent redraws its input box as it takes the message, and it
// settles a line or two higher: looked for there first (the nearest), then on the mark's line. On
// Windows the console can hold back a line break, so at Enter the cursor (and the mark) is still on the
// line before, and the message comes a line or two lower: looked for there last. -1: not found.
function promptsFindLine(line, count, at, text) {
  const needle = String(text).replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!needle) return -1;
  const has = (y) => (line(y) || '').replace(/\s+/g, ' ').includes(needle);
  for (let y = at - 1; y >= Math.max(0, at - 8); y--) if (has(y)) return y;
  if (has(at)) return at;
  for (let y = at + 1; y <= Math.min(count - 1, at + 2); y++) if (has(y)) return y;
  return -1;
}

// Sent with Enter: a mark where the message is, moved a moment later to where it settled.
function promptsMark(t, text) {
  const p = promptsAdd(t, t.xterm.registerMarker(0), text);
  if (!p || !text) return;
  setTimeout(() => {
    if (p.marker.isDisposed || t.closed) return;
    const buf = t.xterm.buffer.active;
    const y = promptsFindLine((i) => buf.getLine(i)?.translateToString(true), buf.length, p.marker.line, text);
    if (y < 0 || y === p.marker.line) return;
    const m = t.xterm.registerMarker(y - (buf.baseY + buf.cursorY));
    if (!m) return;
    p.marker.dispose();
    promptsAdd(t, m, text);
  }, 500);
}

// What the person types into a chat (xterm.onData): text since the last Enter; a paste counts.
function promptsTyped(t, data) {
  if (!promptsAgent(t)) return;
  promptsUnhit(t);
  const paste = /\x1b\[200~([\s\S]*?)(\x1b\[201~|$)/.exec(data);
  if (paste) { t.promptTyped = ((t.promptTyped || '') + paste[1]).slice(0, 400); data = data.slice(paste.index + paste[0].length); }
  if (data.startsWith('\x1b')) return;
  for (const ch of data) {
    if (ch === '\r') {
      const text = (t.promptTyped || '').trim();
      t.promptTyped = '';
      // A message, not an answer to a question (1, 2, y) or a bare Enter.
      if (text.length >= 2) promptsMark(t, text);
    } else if (ch === '\x7f') t.promptTyped = (t.promptTyped || '').slice(0, -1);
    else if (ch === '\x03' || ch === '\x15') t.promptTyped = '';
    else if ((ch >= ' ' || ch === '\n') && (t.promptTyped || '').length < 400) t.promptTyped = (t.promptTyped || '') + ch;
  }
}

// A message sent by Meridian for the person (a comment on a diff, Jump to chat's first message…).
function promptsSent(t, text) { if (promptsAgent(t) && String(text || '').trim().length >= 2) promptsMark(t, String(text).trim()); }

// A shell says where its prompts start (OSC 133;A, shell integration; 133;D, its command ended and
// the prompt comes next, from the Workbench's zsh).
function promptsShell(t) {
  t.xterm.parser.registerOscHandler(133, (data) => {
    if (/^[AD](;|$)/.test(data)) promptsAdd(t, t.xterm.registerMarker(0));
    return false;
  });
}

function promptsUnhit(t) {
  if (!t?.promptHit) return;
  t.promptHitDeco?.dispose();
  t.promptHitDeco = null;
  t.promptHit = null;
}

// To the previous (-1) or next (+1) message from the one jumped to last (from the bottom at first).
function promptsJump(t, d) {
  if (!t || t.closed) return false;
  const list = promptsList(t);
  if (!list.length) return false;
  const at = t.promptHit ? list.indexOf(t.promptHit) : -1;
  let i;
  if (at < 0) {
    // From what's on screen: the first one above its top (↑) or below it (↓).
    const top = t.xterm.buffer.active.viewportY;
    const atBottom = top >= t.xterm.buffer.active.baseY;
    if (d < 0) { i = atBottom ? list.length - 1 : list.findLastIndex((p) => p.marker.line < top); if (i < 0) i = 0; }
    else { i = list.findIndex((p) => p.marker.line > top); if (i < 0) i = list.length - 1; }
  } else i = Math.max(0, Math.min(list.length - 1, at + d));
  const p = list[i];
  promptsUnhit(t);
  t.promptHit = p;
  t.promptHitDeco = t.xterm.registerDecoration({ marker: p.marker, width: t.xterm.cols, layer: 'bottom',
    backgroundColor: promptsMix(cssVar('--warn') || '#e0a030', termTheme().background, 0.22),
    overviewRulerOptions: { color: cssVar('--warn') || '#e0a030', position: 'full' } }) || null;
  t.xterm.scrollToLine(Math.max(0, p.marker.line - 1));
  return true;
}

// The two buttons on the strip over the terminal: shown for an agent's chat.
function promptsButtons() {
  const box = $('#term-jump');
  if (!box) return;
  const t = S.activeTerm;
  box.hidden = !promptsAgent(t) || !!t?.exited;
}

function promptsKeys(e) {
  if (e.type !== 'keydown' || !promptsMod(e) || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  // In the terminal (or on its strip), not in the editor, where ⌘↑ is the top of the file.
  if (!e.target?.closest?.('#term-area')) return;
  const t = S.activeTerm;
  if (!t || !promptsList(t).length) return;
  e.preventDefault();
  e.stopPropagation();
  promptsJump(t, e.key === 'ArrowUp' ? -1 : 1);
}

document.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('keydown', promptsKeys, true);
  const box = document.createElement('span');
  box.id = 'term-jump';
  box.className = 'term-jump';
  box.hidden = true;
  for (const [d, ic, title, label] of [[-1, 'arrowUp', `Your previous message ${promptsKeyText('↑')}`, 'Previous message'],
    [1, 'arrowUp', `Your next message ${promptsKeyText('↓')}`, 'Next message']]) {
    const b = document.createElement('button');
    b.className = 'icon-btn small' + (d > 0 ? ' down' : '');
    b.title = title;
    b.setAttribute('aria-label', label);
    b.innerHTML = icon(ic, 13);
    // Not taking the focus from the terminal.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { const t = S.activeTerm; if (t) promptsJump(t, d); });
    box.append(b);
  }
  $('#term-tabs .grow')?.after(box);
});
