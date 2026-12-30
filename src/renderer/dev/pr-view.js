/* Meridian Workbench — a pull request inside the Workbench.
 *
 * A click on a PR (the chip over Changes, the list under Pull requests) opens it over the editor: its
 * files with what each changed, a side-by-side diff of the one picked, its checks, "Open on GitHub".
 * Everything comes from the GitHub CLI (gh pr view) and git: the PR's commits are fetched from the
 * remote (refs/pull/<n>/head) so the diff has the whole files; without them, gh pr diff's hunks.
 *
 * "Review with Claude" starts a new Claude Code chat (a fresh one, not the chat that wrote the code)
 * with a review prompt; it is asked to end its answer with its findings as one ```json block, read
 * from its last answer (its transcript) once its turn ends, and shown under the diff. "Send to
 * “<chat>”" pastes them into the chat that made the PR (the chat whose answer linked the PR, else the
 * one that changed its files; else it asks which), for the person to send.
 */

// ------------------------------------------------------------ pure helpers (tests/unit/pr-view.test.js)

// The findings at the end of a review answer: the last ```json block, { findings: [...] } or [...].
// Each finding: { file, line, severity, text }. null when the answer has no readable block.
function prParseFindings(answer) {
  const text = String(answer || '');
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/g)].map((m) => m[1]);
  for (let i = blocks.length - 1; i >= 0; i--) {
    let data;
    try { data = JSON.parse(blocks[i]); } catch { continue; }
    const list = Array.isArray(data) ? data : Array.isArray(data?.findings) ? data.findings : null;
    if (!list) continue;
    return list.filter((f) => f && typeof f === 'object' && typeof f.text === 'string' && f.text.trim()).slice(0, 50).map((f) => ({
      file: typeof f.file === 'string' ? f.file.slice(0, 300) : '',
      line: Number.isInteger(f.line) && f.line > 0 ? f.line : 0,
      severity: ['bug', 'risk', 'note'].includes(f.severity) ? f.severity : 'note',
      text: f.text.trim().slice(0, 1200),
    }));
  }
  return null;
}

// gh's statusCheckRollup counted: { n, ok, fail, pending }.
function prCheckCount(rollup) {
  const list = Array.isArray(rollup) ? rollup : [];
  let ok = 0, fail = 0, pending = 0;
  for (const c of list) {
    const v = String(c?.conclusion || c?.state || '').toUpperCase();
    const st = String(c?.status || '').toUpperCase();
    if (['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(v)) ok++;
    else if (['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'ERROR', 'STARTUP_FAILURE'].includes(v)) fail++;
    else if (st === 'COMPLETED' && !v) ok++;
    else pending++;
  }
  return { n: list.length, ok, fail, pending };
}

// The same in words: { text, state: 'ok'|'fail'|'pending'|'none' }.
function prChecks(rollup, korean = false) {
  const list = Array.isArray(rollup) ? rollup : [];
  if (!list.length) return { text: korean ? '검사 항목 없음' : (typeof wbZh === 'function' ? wbZh : String)('No checks'), state: 'none' };
  const { ok, fail, pending } = prCheckCount(list);
  if (fail) return { text: korean ? `검사 ${list.length}개 중 ${fail}개 실패` : (typeof wbZh === 'function' ? wbZh : String)(`${fail} of ${list.length} check${list.length === 1 ? '' : 's'} failing`), state: 'fail' };
  if (pending) return { text: korean ? `검사 ${pending}개 진행 중 · ${ok}개 통과` : (typeof wbZh === 'function' ? wbZh : String)(`${pending} check${pending === 1 ? '' : 's'} running · ${ok} passed`), state: 'pending' };
  return { text: korean ? `검사 ${ok}개 모두 통과` : (typeof wbZh === 'function' ? wbZh : String)(`${ok}/${list.length} checks passed`), state: 'ok' };
}

// gh pr diff's unified diff, per file: { path: { before, after } } with only the hunks' lines.
function prSplitDiff(diff) {
  const files = {};
  let cur = null;
  for (const line of String(diff || '').split('\n')) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (m) { cur = files[m[2]] = { before: [], after: [] }; continue; }
    if (!cur || /^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode|Binary)/.test(line)) continue;
    if (line.startsWith('@@')) { cur.before.push(line); cur.after.push(line); continue; }
    if (line.startsWith('-')) cur.before.push(line.slice(1));
    else if (line.startsWith('+')) cur.after.push(line.slice(1));
    else if (line.startsWith(' ')) { cur.before.push(line.slice(1)); cur.after.push(line.slice(1)); }
  }
  for (const k of Object.keys(files)) files[k] = { before: files[k].before.join('\n'), after: files[k].after.join('\n') };
  return files;
}

// What a review chat is asked.
function prReviewPrompt(pr) {
  return `Review pull request #${pr.number} (“${String(pr.title || '').replace(/[\r\n]+/g, ' ').slice(0, 200)}”) in this repository. ` +
    `Read it with \`gh pr view ${pr.number}\` and \`gh pr diff ${pr.number}\`, and the files around the changes. Don't change any files. ` +
    'Look for bugs, risky changes and missing tests. End your answer with your findings as one fenced json block: ' +
    '```json {"findings":[{"file":"path","line":12,"severity":"bug|risk|note","text":"what and why"}]} ``` (an empty list if you found nothing).';
}

// The findings as a message to the chat that made the PR.
function prFindingsMessage(pr, findings) {
  const lines = findings.map((f) => `- ${f.file ? `${f.file}${f.line ? ':' + f.line : ''}: ` : ''}${f.text.replace(/\s+/g, ' ')}`);
  return `A review of PR #${pr.number} found:\n${lines.join('\n')}\nPlease fix what applies and push.`;
}

// ------------------------------------------------------------ the view

const PRV = {
  pr: null,         // what gh said about the PR open
  files: [],        // [{ path, additions, deletions }]
  file: '',
  texts: null,      // { path: { before, after } } from gh pr diff when the commits aren't here
  base: '', head: '',
  error: '',
  loading: false,
  reviews: new Map(), // PR number -> { termId, state: 'running'|'done', findings, at }
  authors: new Map(), // PR url -> terminal id of the chat whose answer linked it
};

const prGh = (args) => wb.gh(args, { repo: SCM.root || undefined });
const prGit = (args) => wb.git(args, { repo: SCM.root || undefined });

async function prOpen(ref) {
  const number = Number(ref?.number);
  if (!number) return;
  PRV.pr = { number, title: ref.title || '', url: ref.url || '' };
  Object.assign(PRV, { files: [], file: '', texts: null, base: '', head: '', error: '', loading: true });
  prRender();
  try {
    const r = await prGh(['pr', 'view', String(number), '--json', 'number,title,url,state,headRefName,baseRefName,headRefOid,baseRefOid,files,additions,deletions,statusCheckRollup,author']);
    if (r.code !== 0) throw new Error((r.stderr || 'gh pr view failed').trim().split('\n')[0]);
    const pr = JSON.parse(r.stdout);
    if (PRV.pr?.number !== number) return;
    PRV.pr = pr;
    PRV.files = (Array.isArray(pr.files) ? pr.files : []).map((f) => ({ path: String(f.path), additions: f.additions | 0, deletions: f.deletions | 0 }));
    // The commits: the base from its branch, the head from the PR's own ref.
    const have = async (oid) => /^[0-9a-f]{7,64}$/i.test(oid || '') && (await prGit(['rev-parse', '--verify', '-q', `${oid}^{commit}`])).code === 0;
    if (!(await have(pr.headRefOid))) await prGit(['fetch', '--quiet', '--no-tags', 'origin', `pull/${number}/head`]);
    if (!(await have(pr.baseRefOid)) && /^[\w./-]+$/.test(pr.baseRefName || '')) await prGit(['fetch', '--quiet', '--no-tags', 'origin', pr.baseRefName]);
    if (await have(pr.headRefOid) && await have(pr.baseRefOid)) {
      const mb = await prGit(['merge-base', pr.baseRefOid, pr.headRefOid]);
      PRV.base = mb.code === 0 ? mb.stdout.trim() : pr.baseRefOid;
      PRV.head = pr.headRefOid;
    } else {
      const d = await prGh(['pr', 'diff', String(number)]);
      PRV.texts = d.code === 0 ? prSplitDiff(d.stdout) : {};
    }
  } catch (err) { PRV.error = err.message; }
  if (PRV.pr?.number !== number) return;
  PRV.loading = false;
  PRV.file = PRV.files[0]?.path || '';
  prRender();
  if (PRV.file) prShowFile(PRV.file);
}

function prClose() {
  PRV.pr = null;
  const pane = document.getElementById('pr-pane');
  if (pane) pane.hidden = true;
  if (PRV.editor) PRV.editor.setModel(null);
  S.monaco?.editor.getModels().filter((m) => m.uri.scheme === 'pr').forEach((m) => m.dispose());
}

async function prShowFile(path) {
  PRV.file = path;
  prRender();
  const monaco = await loadMonaco();
  const host = document.querySelector('#pr-pane .pr-diff');
  if (!host) return;
  let before = '', after = '';
  if (PRV.texts) ({ before = '', after = '' } = PRV.texts[path] || {});
  else {
    const show = async (oid) => { const r = await prGit(['show', `${oid}:${path}`]); return r.code === 0 ? r.stdout : ''; };
    [before, after] = await Promise.all([show(PRV.base), show(PRV.head)]);
  }
  if (PRV.file !== path || !PRV.pr) return;
  if (!PRV.editor) {
    PRV.editor = monaco.editor.createDiffEditor(host, {
      renderSideBySide: true, readOnly: true, originalEditable: false, automaticLayout: true,
      minimap: { enabled: false }, scrollBeyondLastLine: false, fontSize: 13,
    });
  }
  const lang = monaco.editor.createModel('', undefined, monaco.Uri.from({ scheme: 'pr', path: '/lang/' + path })).getLanguageId();
  monaco.editor.getModels().filter((m) => m.uri.scheme === 'pr').forEach((m) => m.dispose());
  PRV.editor.setModel({
    original: monaco.editor.createModel(before, lang, monaco.Uri.from({ scheme: 'pr', path: '/before/' + path })),
    modified: monaco.editor.createModel(after, lang, monaco.Uri.from({ scheme: 'pr', path: '/after/' + path })),
  });
}

// The chat that made this PR: the one whose answer linked it, else the one that changed most of its
// files; null when none.
function prAuthor(pr) {
  const id = PRV.authors.get(pr.url);
  const t = id && S.terms.find((x) => x.id === id);
  if (t) return t;
  if (typeof SessionStatus === 'undefined') return null;
  let best = null, most = 0;
  for (const term of S.terms) {
    if (PRV.reviews.get(pr.number)?.termId === term.id) continue;
    const mine = new Set(SessionStatus.edits(term.id).map((e) => e.path));
    const n = PRV.files.filter((f) => mine.has(chgProjectPath(f.path) ?? f.path)).length;
    if (n > most) { most = n; best = term; }
  }
  return best;
}

async function prReview() {
  const pr = PRV.pr;
  if (!pr) return;
  const t = await launch('claude');
  if (!t) return;
  saveTermName(t, `Review #${pr.number}`);
  PRV.reviews.set(pr.number, { termId: t.id, state: 'running', findings: null, at: Date.now() });
  typeRequest(t, prReviewPrompt(pr));
  toast(wbLabel('Review chat started'));
  prRender();
}

// A review chat's turn ended: its findings from its last answer.
async function prReadReview(number) {
  const rev = PRV.reviews.get(number);
  if (!rev || rev.reading) return;
  rev.reading = true;
  let text = '';
  try { text = await wb.termLastAnswer(rev.termId); } catch {}
  rev.reading = false;
  const findings = prParseFindings(text);
  if (!findings && !String(text).trim()) return;
  rev.state = 'done';
  rev.findings = findings || [{ file: '', line: 0, severity: 'note', text: String(text).trim().slice(0, 1200) }];
  rev.raw = !findings;
  rev.at = Date.now();
  if (PRV.pr?.number === number) prRender();
}

async function prSend(pr, findings) {
  let t = prAuthor(pr);
  if (!t || t.exited) {
    const live = S.terms.filter((x) => !x.exited && termIsClaude(x) && x.id !== PRV.reviews.get(pr.number)?.termId);
    if (!live.length) { toast(wbLabel('No chat to send it to')); return; }
    const choice = await wb.menu([{ id: '', label: wbLabel('Send to which chat?'), enabled: false }, { type: 'separator' }, ...live.map((x) => ({ id: x.id, label: termName(x) }))]);
    t = live.find((x) => x.id === choice);
    if (!t) return;
  }
  if (typeof chgOpenChat === 'function') chgOpenChat(t); else activateTerm(t);
  // Nothing in the text may end the paste early: ESC (7-bit ESC [201~) and the 8-bit C1 controls
  // (\x9b is CSI on its own) are taken out.
  wb.ptyWrite(t.id, `\x1b[200~${prFindingsMessage(pr, findings).replace(/[\x1b\x80-\x9f]/g, '')}\x1b[201~`);
  toast(WB_KO ? `‘${termName(t)}’ 입력창에 붙여넣었습니다` : (typeof wbZh === 'function' ? wbZh : String)(`Pasted into “${termName(t)}”’s prompt`));
}

function prRender() {
  let pane = document.getElementById('pr-pane');
  if (!PRV.pr) { if (pane) pane.hidden = true; return; }
  if (!pane) {
    pane = document.createElement('div');
    pane.id = 'pr-pane';
    pane.innerHTML = '<div class="pr-head"></div><div class="pr-body"><div class="pr-files"></div><div class="pr-diff"></div></div><div class="pr-review"></div>';
    $('#editor-area').appendChild(pane);
  }
  pane.hidden = false;
  const pr = PRV.pr;
  const head = pane.querySelector('.pr-head');
  const checks = pr.statusCheckRollup ? prChecks(pr.statusCheckRollup, WB_KO) : null;
  const rev = PRV.reviews.get(pr.number);
  const title = h('span', 'pr-title');
  title.append(h('b', '', `#${pr.number}`), document.createTextNode(` ${pr.title || ''}`));
  const items = [title];
  if (checks) { const c = h('span', `pr-checks ${checks.state}`, checks.text); items.push(c); }
  items.push(h('span', 'grow'));
  if (pr.url) items.push(btn(wbLabel('Open on GitHub'), 'pr-gh', () => wb.toHost({ type: 'link', url: pr.url })));
  const review = btn(rev?.state === 'running' ? wbLabel('Reviewing…') : rev?.state === 'done' ? wbLabel('Review again') : wbLabel('Review with Claude'), 'primary pr-review-btn', prReview,
    'Starts a fresh Claude Code chat that didn’t write this code and asks it to review the PR');
  review.disabled = rev?.state === 'running' || PRV.loading || !!PRV.error;
  items.push(review);
  const close = h('button', 'icon-btn pr-close');
  close.title = wbLabel('Close the pull request');
  close.innerHTML = icon('x', 13);
  close.addEventListener('click', prClose);
  items.push(close);
  head.replaceChildren(...items);

  const files = pane.querySelector('.pr-files');
  if (PRV.loading) files.replaceChildren(h('p', 'muted', wbLabel('Reading the pull request…')));
  else if (PRV.error) files.replaceChildren(h('p', 'warn-box', PRV.error));
  else files.replaceChildren(...PRV.files.map((f) => {
    const r = h('div', 'scm-row pr-file' + (f.path === PRV.file ? ' active' : ''));
    r.dataset.path = f.path;
    r.title = f.path;
    r.append(h('span', 'scm-name', f.path.split('/').pop()), h('span', 'scm-dir', f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''), h('span', 'grow'), h('span', 'scm-stat', `+${f.additions} −${f.deletions}`));
    r.addEventListener('click', () => prShowFile(f.path));
    return r;
  }));

  const box = pane.querySelector('.pr-review');
  const author = prAuthor(pr);
  const parts = [];
  if (rev?.state === 'done') {
    const top = h('div', 'pr-review-head');
    top.append(h('b', '', wbLabel('Claude’s review')), h('span', 'muted', ` · a fresh chat that didn’t write this code`));
    parts.push(top);
    if (!rev.findings.length) parts.push(h('div', 'pr-finding ok', wbLabel('Nothing found.')));
    for (const f of rev.findings) {
      const d = h('div', `pr-finding ${f.severity}`);
      if (f.file) d.append(h('b', '', `${f.file}${f.line ? ':' + f.line : ''} `));
      d.append(document.createTextNode(f.text));
      parts.push(d);
    }
    if (rev.findings.length) {
      const send = btn(author ? `Send to “${termName(author)}”` : wbLabel('Send to a chat'), 'pr-send', () => prSend(pr, rev.findings),
        'Pastes the findings into that chat’s prompt; you send them');
      parts.push(send);
    }
  } else if (rev?.state === 'running') {
    const t = S.terms.find((x) => x.id === rev.termId);
    parts.push(h('span', 'muted', `“${t ? termName(t) : wbLabel('Review')}” is reviewing; its findings show here when it’s done.`));
  } else if (!PRV.loading && !PRV.error) {
    const add = PRV.files.reduce((n, f) => n + f.additions, 0), del = PRV.files.reduce((n, f) => n + f.deletions, 0);
    parts.push(h('span', 'muted', `${PRV.files.length} file${PRV.files.length === 1 ? '' : 's'} · +${add} −${del}${author ? ` · made by the chat “${termName(author)}”` : ''}. Review with Claude starts a fresh chat that didn’t write the code.`));
  }
  box.replaceChildren(...parts);
  iconize(pane);
}

// Review chats whose turn ended; chats whose answer linked a PR (the PR's author).
function prWatch() {
  if (typeof SessionStatus === 'undefined') return;
  for (const t of S.terms) {
    const info = SessionStatus.info(t.id);
    if (info.link?.type === 'pr' && info.link.href && ![...PRV.reviews.values()].some((r) => r.termId === t.id)) PRV.authors.set(info.link.href, t.id);
  }
  prPollReviews();
  if (PRV.pr) prRender();
}

// A running review whose chat is between turns: its last answer, once there is one (a turn can start
// and end between two of Mission Control's messages, so this looks again every few seconds too).
function prPollReviews() {
  for (const [number, rev] of PRV.reviews) {
    if (rev.state !== 'running') continue;
    const st = SessionStatus.get(rev.termId).state;
    if (st === 'idle' || st === 'done') prReadReview(number);
  }
}

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof SessionStatus !== 'undefined') SessionStatus.onChange(prWatch);
    setInterval(() => { if (PRV.reviews.size) prPollReviews(); }, 2500);
    bus.addEventListener('project', () => { prClose(); PRV.reviews.clear(); PRV.authors.clear(); });
  });
}
