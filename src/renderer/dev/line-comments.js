// Comments on lines of a diff: hover a line, press "+", write; the comments
// of a file go to a chat as one message with the file and the lines.
/* global S, SCM, wb, $, toast, termName, chatOfRepoFile, chgProjectPath, chgOpenChat */

const LC = { comments: [], path: '', zones: [], widgets: [], deco: null, hoverDeco: null, open: null, wired: null, to: '' };

const lcCount = (n) => `${n} comment${n === 1 ? '' : 's'}`;
const lcClean = (s) => String(s).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

// Called by scmShowDiff each time a file is shown.
function lineCommentsAttach(file) {
  if (!S.diffEditor) return;
  const ed = S.diffEditor.getModifiedEditor();
  ed.updateOptions({ glyphMargin: true });
  if (LC.path !== file.path) { LC.comments = []; LC.open = null; }
  LC.path = file.path;
  if (LC.wired !== ed) {
    LC.wired = ed;
    LC.hoverDeco = ed.createDecorationsCollection();
    LC.deco = ed.createDecorationsCollection();
    ed.onMouseMove((e) => {
      const ln = e.target.position?.lineNumber;
      if (!ln || !ed.getModel()) { LC.hoverDeco.clear(); return; }
      LC.hoverDeco.set([{ range: { startLineNumber: ln, startColumn: 1, endLineNumber: ln, endColumn: 1 }, options: { glyphMarginClassName: 'lc-plus', glyphMarginHoverMessage: { value: 'Comment on this line' } } }]);
    });
    ed.onMouseLeave(() => LC.hoverDeco.clear());
    ed.onMouseDown((e) => {
      const T = S.monaco?.editor.MouseTargetType;
      if (!T || !e.target.position) return;
      if (e.target.type !== T.GUTTER_GLYPH_MARGIN && e.target.type !== T.GUTTER_LINE_NUMBERS) return;
      const sel = ed.getSelection();
      const ln = e.target.position.lineNumber;
      const multi = sel && !sel.isEmpty() && sel.startLineNumber <= ln && ln <= sel.endLineNumber;
      lcOpen(multi ? sel.startLineNumber : ln, multi ? sel.endLineNumber : ln);
    });
    ed.onDidChangeModel(() => setTimeout(lcDraw, 0));
  }
  lcDraw();
}

function lcOpen(start, end) {
  LC.open = { start, end };
  lcDraw();
}

function lcLines(c) { return c.start === c.end ? `line ${c.start}` : `lines ${c.start}–${c.end}`; }

function lcCode(ed, c) {
  const m = ed.getModel();
  if (!m) return '';
  const first = m.getLineContent(Math.min(c.start, m.getLineCount())).trim();
  return first.length > 80 ? first.slice(0, 77) + '…' : first;
}

// The comment boxes under their lines, the marks in the margin, the bar under the diff.
function lcDraw() {
  const ed = LC.wired;
  if (!ed) return;
  LC.widgets.forEach((w) => ed.removeOverlayWidget(w));
  LC.widgets = [];
  ed.changeViewZones((acc) => {
    LC.zones.forEach((id) => acc.removeZone(id));
    LC.zones = [];
    // A view zone keeps the room between lines; the box itself is an overlay widget on top of it
    // (Monaco's lines layer covers view zones, so they get no clicks).
    const zone = (after, node, lines) => {
      const L = ed.getLayoutInfo();
      node.style.position = 'absolute';
      node.style.left = L.contentLeft + 'px';
      node.style.width = Math.max(200, L.contentWidth - L.verticalScrollbarWidth - 24) + 'px';
      node.style.height = (lines * ed.getOption(S.monaco.editor.EditorOption.lineHeight) - 6) + 'px';
      node.style.boxSizing = 'border-box';
      const id = 'lc-' + LC.widgets.length + '-' + Date.now();
      const w = { getId: () => id, getDomNode: () => node, getPosition: () => null };
      LC.widgets.push(w);
      ed.addOverlayWidget(w);
      LC.zones.push(acc.addZone({ afterLineNumber: after, heightInLines: lines, domNode: document.createElement('div'),
        onDomNodeTop: (top) => { node.style.top = (top + 2) + 'px'; } }));
    };
    for (const [i, c] of LC.comments.entries()) {
      const n = document.createElement('div');
      n.className = 'lc-note';
      const t = document.createElement('span');
      t.textContent = c.text;
      const x = document.createElement('button');
      x.className = 'lc-x';
      x.title = wbLabel('Remove this comment');
      x.setAttribute('aria-label', 'Remove this comment');
      x.textContent = '✕';
      x.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); LC.comments.splice(i, 1); lcDraw(); });
      n.append(t, x);
      zone(c.end, n, Math.max(2, Math.ceil(c.text.length / 90) + 1));
    }
    if (LC.open) {
      const box = document.createElement('div');
      box.className = 'lc-box';
      box.innerHTML = `<textarea placeholder="${wbLabel("What should change here?")}"></textarea><div class="lc-acts"><span class="lc-where"></span><span class="grow"></span><button class="btn small lc-cancel">${wbLabel("Cancel")}</button><button class="btn small accent lc-add">${wbLabel("Comment")}</button></div>`;
      box.querySelector('.lc-where').textContent = lcLines(LC.open);
      const ta = box.querySelector('textarea');
      const add = () => {
        const v = ta.value.trim();
        if (!v) return;
        LC.comments.push({ ...LC.open, text: v, code: lcCode(ed, LC.open) });
        LC.comments.sort((a, b) => a.start - b.start);
        LC.open = null;
        lcDraw();
      };
      // Monaco eats keys and clicks in view zones unless they stop here.
      for (const ev of ['keydown', 'keypress', 'keyup', 'mousedown', 'wheel']) box.addEventListener(ev, (e) => e.stopPropagation());
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); }
        if (e.key === 'Escape') { e.preventDefault(); LC.open = null; lcDraw(); }
      });
      box.querySelector('.lc-add').addEventListener('click', add);
      box.querySelector('.lc-cancel').addEventListener('click', () => { LC.open = null; lcDraw(); });
      zone(LC.open.end, box, 6);
      setTimeout(() => ta.focus(), 0);
    }
  });
  LC.deco?.set(LC.comments.map((c) => ({ range: { startLineNumber: c.start, startColumn: 1, endLineNumber: c.end, endColumn: 1 }, options: { isWholeLine: true, className: 'lc-line', glyphMarginClassName: 'lc-mark' } })));
  lcBar();
}

function lcChats() {
  return (S.terms || []).filter((t) => !t.exited);
}

function lcBar() {
  const pane = document.getElementById('diff-pane');
  if (!pane) return;
  let bar = pane.querySelector('.lc-bar');
  const n = LC.comments.length;
  if (!n) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'lc-bar';
    pane.appendChild(bar);
  }
  const chats = lcChats();
  const own = typeof chatOfRepoFile === 'function' ? chatOfRepoFile(LC.path)?.t : null;
  if (!chats.some((t) => t.id === LC.to)) LC.to = (own && !own.exited ? own : chats[0])?.id || '';
  bar.replaceChildren();
  const p = document.createElement('span');
  p.className = 'lc-sum';
  p.innerHTML = '<b></b> on this file';
  p.querySelector('b').textContent = lcCount(n);
  const grow = document.createElement('span');
  grow.className = 'grow';
  const clear = document.createElement('button');
  clear.className = 'btn small';
  clear.textContent = wbLabel('Clear');
  clear.addEventListener('click', () => { LC.comments = []; lcDraw(); });
  bar.append(p, grow, clear);
  if (!chats.length) {
    const none = document.createElement('span');
    none.className = 'lc-none';
    none.textContent = wbLabel('Start a chat to send them');
    bar.append(none);
    return;
  }
  const sel = document.createElement('select');
  sel.className = 'lc-to';
  sel.setAttribute('aria-label', 'Send to');
  for (const t of chats) {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = (t === own ? '★ ' : '') + termName(t);
    sel.append(o);
  }
  sel.value = LC.to;
  sel.addEventListener('change', () => { LC.to = sel.value; });
  const send = document.createElement('button');
  send.className = 'btn small accent lc-send';
  send.textContent = `Send ${lcCount(n)}`;
  send.addEventListener('click', lcSend);
  bar.append(sel, send);
}

function lcMessage() {
  const path = typeof chgProjectPath === 'function' ? (chgProjectPath(LC.path) ?? LC.path) : LC.path;
  return [
    `Comments on the changes in ${path}:`,
    ...LC.comments.map((c) => `- ${lcLines(c)}${c.code ? ` (\`${c.code}\`)` : ''}: ${c.text.replace(/\s*\n\s*/g, ' ')}`),
    'Please address these and tell me when done.',
  ].map(lcClean).join('\n');
}

function lcSend() {
  const t = (S.terms || []).find((x) => x.id === LC.to);
  if (!t || t.exited) { toast(wbLabel('That chat has ended')); lcBar(); return; }
  const n = LC.comments.length;
  wb.ptyWrite(t.id, `\x1b[200~${lcMessage()}\x1b[201~`);
  setTimeout(() => wb.ptyWrite(t.id, '\r'), 120);
  LC.comments = [];
  LC.open = null;
  lcDraw();
  if (typeof chgOpenChat === 'function') chgOpenChat(t);
  toast(`Sent ${lcCount(n)} to “${termName(t)}”`);
}
