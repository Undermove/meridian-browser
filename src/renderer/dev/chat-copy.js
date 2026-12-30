/* Meridian Workbench — a chat with its own copy of the project (Workbench 1.8).
 *
 * Chats «+» → «Own copy of the project»: the new chat works in a git worktree next to the project
 * (<project>.chats/<name>, on its own branch chat/<name>), so your files and the other chats stay as
 * they are. Meridian copies the files the agent needs that aren't in git (.env and the like) and
 * installs the dependencies by the lock file (npm / pnpm / yarn) before the agent starts (C++:
 * chat_copies.cc). Its row says «⎇ own copy».
 * When the agent prints its site's address (localhost:port, the same detector as «Open site»), a bar
 * over its terminal offers «Open next to the chat». Its ⋯ menu: «Bring changes into the project…»
 * (merge into the project's branch, or a pull request; uncommitted changes are committed first with the
 * chat's name), «Open its site», «Show the copy in Finder». Closing it asks what to do with the copy:
 * keep it (it comes back with the chat, its branch stays in git) or delete it.
 */
const COPY = { on: false };
try { COPY.on = localStorage.getItem('wb.chatCopy') === '1'; } catch {}

const copyTag = (text, title) => {
  const el = document.createElement('span');
  el.className = 'copy-tag';
  el.textContent = text;
  if (title) el.title = title;
  return el;
};
const copyOf = (t) => (t && t.copy && t.copy.slug ? t.copy : null);
const copyShown = (t) => termName(t);
const copyFolderApp = () => (wb.platform === 'darwin' ? 'Finder' : wb.platform === 'win32' ? 'Explorer' : 'the file manager');

// ---------------------------------------------------------------- the switch in Chats «+»

function copyMenuSwitch(pop) {
  pop.querySelector('.am-copy')?.remove();
  if (pop.dataset.from !== 'chats') return;
  const box = document.createElement('div');
  box.className = 'am-copy';
  box.innerHTML = `<label class="am-switch"><span class="am-text"><span class="am-name">${wbLabel("Own copy of the project")}</span>
    <span class="am-sub"></span></span><span class="switch copy-switch"><input type="checkbox" id="chat-copy-on"${COPY.on ? ' checked' : ''}><span></span></span></label>`;
  const sub = box.querySelector('.am-sub');
  const say = () => { sub.textContent = COPY.on
    ? 'The new chat works in a separate copy on its own branch. Your files and other chats stay as they are; you bring its changes in when you like.'
    : 'Off: the new chat edits this project’s files, like the others.'; };
  say();
  box.querySelector('input').addEventListener('change', (e) => {
    COPY.on = e.target.checked;
    try { localStorage.setItem('wb.chatCopy', COPY.on ? '1' : '0'); } catch {}
    say();
  });
  pop.querySelector('.am-list').after(box);
}
const copyWanted = (pop) => pop?.dataset.from === 'chats' && COPY.on;

// ---------------------------------------------------------------- making the copy (launch → this)

// Before the agent starts (after its consent): the copy made, its files copied, its dependencies
// installed. Resolves to { slug, branch, base, notes } or null (said in a toast).
async function copyCreate(kind) {
  const busy = copyBusy('Setting up its copy…');
  try {
    const made = await wb.chatCopy('create', { name: kind === 'shell' ? 'shell' : kind });
    const notes = [`Own copy: ${made.path} · branch ${made.branch}${made.base ? ` (from ${made.base})` : ''}`];
    notes.push(made.copied?.length ? `Copied files that aren’t in git: ${made.copied.join(', ')}` : 'No files outside git to copy');
    if (made.install) {
      busy.say(`Setting up its copy… ${made.install}`);
      const r = await wb.chatCopy('install', { slug: made.slug }).catch((err) => ({ ran: false, error: err.message }));
      if (r.ran && r.code === 0) notes.push(`Dependencies installed (${r.command}, ${r.seconds} s)`);
      else if (r.missing) notes.push(`${r.command}: ${r.missing} isn’t installed, dependencies not installed`);
      else notes.push(`${made.install} failed${r.code > 0 ? ` (code ${r.code})` : ''}: ${String(r.tail || r.error || '').trim().split('\n').slice(-2).join(' ')}`);
    }
    return { slug: made.slug, branch: made.branch, base: made.base || '', notes };
  } catch (err) {
    toast(String(err.message || err).replace(/^Error: /, ''), 6000);
    return null;
  } finally { busy.done(); }
}

// A toast that stays while the copy is made.
function copyBusy(text) {
  const el = document.createElement('div');
  el.className = 'toast show copy-busy';
  el.textContent = text;
  $('#toasts').appendChild(el);
  return { say: (t) => { el.textContent = t; }, done: () => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); } };
}

// The chat got its copy: what it said, on top of its terminal. On Windows the
// pseudoconsole clears the screen when its program starts and would take the
// lines with it: there they are a bar over the terminal until you type in it.
function copyStarted(t, made) {
  t.copy = { slug: made.slug, branch: made.branch || `chat/${made.slug}`, base: made.base || '' };
  if (wb.platform === 'win32') {
    if (made.notes?.length) {
      t.copy.notes = made.notes;
      // What you type or paste; not the terminal's own answers to the
      // pseudoconsole (where the cursor is, what it can do, focus in and out).
      const typed = t.xterm.onData((d) => {
        if (/^\x1b\[[\d;?>]*[Rcn]$|^\x1b\[[IO]$/.test(d)) return;
        typed.dispose();
        t.copy.notes = null;
        if (typeof chatBannerRender === 'function') chatBannerRender();
      });
    }
  } else {
    for (const n of made.notes || []) t.xterm.writeln(`\x1b[2m${n}\x1b[0m`);
  }
  syncTermMeta(t);
  if (typeof chatBannerRender === 'function') chatBannerRender();
}

// chatBannerRender: on Windows, what the copy said (above), when no other bar is up.
function copyNotesBanner(t) {
  const c = copyOf(t);
  if (!c?.notes?.length || t.exited) return null;
  return {
    key: `copy-notes|${t.id}`,
    cls: 'copy-notes',
    html: c.notes.map((n) => `<p>${esc(n)}</p>`).join(''),
    act: () => {},
  };
}

// ---------------------------------------------------------------- its site, next to the chat

// devServerSeen: an address printed in a chat with a copy is that copy's site, not the project's.
function copySiteSeen(t, url) {
  const c = copyOf(t);
  if (!c || c.site === url) return;
  c.site = url;
  c.siteLater = false;
  if (typeof chatBannerRender === 'function') chatBannerRender();
}

function copySiteOpen(t) {
  const c = copyOf(t);
  if (!c?.site) { toast(wbLabel('Its site isn’t running')); return; }
  wb.toHost({ type: 'preview', url: c.site });
  c.siteLater = true;
  let host = c.site;
  try { host = new URL(c.site).host; } catch {}
  toast(WB_KO ? `‘${copyShown(t)}’ 옆에 ${host} 사이트를 열었습니다` : wbZh(`Opened ${host} next to “${copyShown(t)}”`));
  if (typeof chatBannerRender === 'function') chatBannerRender();
}

// chatBannerRender: the bar over a chat whose copy's site is up (after the MCP one, which comes first).
function copySiteBanner(t) {
  const c = copyOf(t);
  if (!c?.site || c.siteLater || t.exited) return null;
  let host = c.site;
  try { host = new URL(c.site).host; } catch {}
  return {
    key: `copy|${t.id}|${c.site}`,
    cls: 'copy-site',
    html: `<p>Its site is up: <b class="copy-mono">${esc(host)}</b> (this chat’s copy).</p>
      <button class="btn small accent" data-a="site-open">${wbLabel("Open next to the chat")}</button><button class="btn small" data-a="site-later">${wbLabel("Not now")}</button>`,
    act: (a) => {
      if (a === 'site-open') copySiteOpen(t);
      if (a === 'site-later') { c.siteLater = true; chatBannerRender(); t.xterm.focus(); }
    },
  };
}

// ---------------------------------------------------------------- the ⋯ menu

function copyMenuItems(t) {
  const c = copyOf(t);
  if (!c) return [];
  return [
    { a: 'copy-bring', label: wbLabel('Bring changes into the project…') },
    { a: 'copy-site', label: WB_KO ? `사이트 열기${c.site ? '' : ' (실행 중지됨)'}` : wbZh(`Open its site${c.site ? '' : ' (not running)'}`) },
    { a: 'copy-reveal', label: WB_KO ? `${copyFolderApp()}에서 복사본 보기` : wbZh(`Show the copy in ${copyFolderApp()}`) },
  ];
}

function copyMenuDo(t, a) {
  if (a === 'copy-bring') copyBring(t);
  else if (a === 'copy-site') copySiteOpen(t);
  else if (a === 'copy-reveal') wb.chatCopy('reveal', { slug: t.copy.slug }).catch((err) => toast(err.message.replace(/^Error: /, ''), 4000));
  else return false;
  return true;
}

// ---------------------------------------------------------------- bring changes into the project

async function copyBring(t) {
  const c = copyOf(t);
  let info;
  try { info = await wb.chatCopy('changes', { slug: c.slug }); } catch (err) { toast(err.message.replace(/^Error: /, ''), 5000); return; }
  const into = info.base || c.base || 'the project';
  const name = copyShown(t);
  let pick = 'merge';
  const files = (n) => `${n} file${n === 1 ? '' : 's'}`;
  modal('', (m, close) => {
    m.classList.add('copy-modal');
    const draw = () => {
      const opts = [
        ['merge', `Merge into ${into}`, `The changes land in your project now. If ${into} changed too and they clash, the chat resolves it and asks you first.`],
        ['pr', 'Open a pull request', `Pushes ${c.branch} and opens a PR on GitHub for review. The copy stays until the PR is merged.`],
        ['keep', 'Not yet', 'Keep working in the copy.'],
      ];
      m.innerHTML = `<h3>Bring “${esc(name)}” into the project</h3>
        <p>${info.files ? `${files(info.files)} changed` : 'Nothing changed yet'} on <span class="copy-mono">${esc(c.branch)}</span>. Uncommitted changes are committed first with the chat’s summary.</p>
        <div class="copy-opts" role="radiogroup">${opts.map(([k, title, sub]) => `<label class="copy-opt${pick === k ? ' on' : ''}"><input type="radio" name="copy-bring" value="${k}"${pick === k ? ' checked' : ''}><span><b>${esc(title)}</b><small>${esc(sub)}</small></span></label>`).join('')}</div>
        <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel("Cancel")}</button><button class="btn accent" data-a="go">${pick === 'merge' ? wbLabel('Merge') : pick === 'pr' ? wbLabel('Open pull request') : wbLabel('Done')}</button></div>`;
      for (const i of m.querySelectorAll('input[name=copy-bring]')) i.addEventListener('change', () => { pick = i.value; draw(); });
    };
    draw();
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'cancel') close();
      if (a === 'go') { close(); if (pick !== 'keep') copyBringGo(t, pick, into, info.files); }
    });
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  });
}

async function copyCommit(t) {
  // The chat's summary: its name (Claude Code names a session after what it's doing).
  await wb.chatCopy('commit', { slug: t.copy.slug, message: copyShown(t) });
}

async function copyBringGo(t, pick, into, count) {
  const c = copyOf(t);
  const clean = (err) => String(err?.message || err).replace(/^Error: /, '');
  try { await copyCommit(t); } catch (err) { toast(`Couldn’t commit the copy’s changes: ${clean(err)}`, 6000); return; }
  if (pick === 'merge') {
    let r;
    try { r = await wb.chatCopy('merge', { slug: c.slug }); } catch (err) { toast(clean(err), 6000); return; }
    if (r.ok) {
      toast(WB_KO ? `${into} 브랜치에 병합했습니다 · 파일 ${r.files}개` : wbZh(`Merged into ${into} · ${r.files} file${r.files === 1 ? '' : 's'}`));
      t.copy.merged = true;
      if (typeof scmRefresh === 'function') scmRefresh();
      return;
    }
    if (r.conflict) {
      // The chat resolves it in its copy, and asks before it's done.
      copySay(t, `I tried to merge ${c.branch} into ${into} and it clashes in ${r.files.join(', ')}: ${into} changed too. Please merge ${into} into your branch here, resolve the conflicts, and ask me before you commit.`);
      toast(`${into} changed too: “${copyShown(t)}” resolves the clash and asks you first`, 5000);
      return;
    }
    toast(WB_KO ? `병합하지 못했습니다. ${r.error || 'Git 병합 오류'}` : wbZh(`Couldn’t merge: ${r.error || 'git merge failed'}`), 6000);
    return;
  }
  // A pull request: the branch pushed, then gh.
  const push = await wb.git(['push', '--set-upstream', 'origin', c.branch]).catch((err) => ({ code: 1, stderr: clean(err) }));
  if (push.code !== 0) { toast(`Couldn’t push ${c.branch}: ${String(push.stderr || '').trim().split('\n').pop()}`, 6000); return; }
  const pr = await wb.gh(['pr', 'create', '--head', c.branch, ...(into && into !== 'the project' ? ['--base', into] : []), '--title', copyShown(t),
    '--body', `Changes from the Workbench chat “${copyShown(t)}” (${count} file${count === 1 ? '' : 's'}).`]).catch((err) => ({ code: 1, stderr: clean(err) }));
  if (pr.code !== 0) { toast(`Couldn’t open the pull request: ${String(pr.stderr || '').trim().split('\n').pop()}`, 6000); return; }
  const num = /\/pull\/(\d+)/.exec(pr.stdout || '')?.[1];
  toast(num ? `Pull request #${num} opened` : 'Pull request opened');
}

// A message into the chat's prompt, sent (as line comments are).
function copySay(t, text) {
  if (t.exited) return;
  wb.ptyWrite(t.id, `\x1b[200~${text}\x1b[201~`);
  setTimeout(() => wb.ptyWrite(t.id, '\r'), 120);
}

// ---------------------------------------------------------------- closing it

// killTerm: what about the copy? 'keep', 'delete' or null (cancelled).
async function copyCloseAsk(t) {
  const c = copyOf(t);
  let left = 0;
  try { left = (await wb.chatCopy('changes', { slug: c.slug })).files || 0; } catch { return 'keep'; }
  return new Promise((resolve) => {
    modal(`<h3>Close “${esc(copyShown(t))}”</h3>
      <p>${left ? `Its copy has <b>${left} changed file${left === 1 ? '' : 's'}</b> not in your project yet.` : 'Its changes are in your project.'} What about the copy?</p>
      <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel("Cancel")}</button><button class="btn" data-a="keep">${wbLabel("Keep the copy")}</button><button class="btn ${left ? 'danger' : 'accent'}" data-a="delete">${left ? wbLabel('Delete copy and changes') : wbLabel('Delete the copy')}</button></div>
      <p class="copy-note">A kept copy comes back with the chat, and its branch stays in git either way.</p>`, (m, close) => {
      m.classList.add('copy-modal');
      setTimeout(() => $('[data-a="cancel"]', m)?.focus(), 0);
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) { close(); resolve(a === 'cancel' ? null : a); } });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); resolve(null); } });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(null), { once: true });
    });
  });
}

async function copyRemove(t) {
  try {
    await wb.chatCopy('remove', { slug: t.copy.slug });
    toast(WB_KO ? `채팅을 닫고 복사본을 삭제했습니다. ${t.copy.branch} 브랜치는 Git에 남아 있습니다.` : wbZh(`Chat closed · copy deleted (branch ${t.copy.branch} stays in git)`));
  } catch (err) { toast(`Couldn’t delete the copy: ${String(err.message).replace(/^Error: /, '')}`, 6000); }
}
