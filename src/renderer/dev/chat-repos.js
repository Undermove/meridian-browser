/* Meridian Workbench — several repositories in the Chats list.
 *
 * Each repository opened in this Workbench tab is a group in the list: its name, then its own chats.
 * A click on a chat (or ⌘1…⌘9, ⌘J, ⌥↑/↓) goes to its repository too: files, changes and new chats are
 * that repository's. A click on a repository shows the chat that was last on screen there. The agents
 * of the others go on working. With one repository the list looks as it always did, with
 * «Add a repository» under it.
 *
 * The other repositories are kept in the tab's address (?repo=…), so a pinned Workbench has them back
 * after a restart; their saved chats start again only once the person goes there.
 */
const REPOS = { roots: [], last: new Map(), going: Promise.resolve(), asked: 0, busy: 0, folded: new Set() };
const REPOS_MAX = 12;

const reposName = (root) => (S.project?.root === root && S.project.name) || String(root).split(/[\\/]/).filter(Boolean).pop() || root;
const reposOf = (t) => t.root || S.project?.root || '';

// The repositories in the order they were added, and those of any chat open here.
function reposRoots() {
  for (const root of [S.project?.root, ...S.terms.map((t) => t.root)]) {
    if (root && !REPOS.roots.includes(root)) REPOS.roots.push(root);
  }
  return REPOS.roots;
}
const reposMany = () => reposRoots().length > 1;

// The running chats as the list shows them: repository by repository, each one's in its own order.
function reposRunning() {
  const running = S.terms.filter((t) => !t.exited);
  if (!reposMany()) return running;
  return REPOS.roots.flatMap((root) => running.filter((t) => reposOf(t) === root));
}

function reposFromAddress() {
  try {
    for (const root of new URL(location.href).searchParams.getAll('repo').slice(0, REPOS_MAX)) {
      if (root && root.length < 1024 && !REPOS.roots.includes(root)) REPOS.roots.push(root);
    }
  } catch {}
}

function reposToAddress() {
  try {
    const u = new URL(location.href);
    u.searchParams.delete('repo');
    if (reposMany()) for (const root of REPOS.roots.slice(0, REPOS_MAX)) u.searchParams.append('repo', root);
    if (u.href !== location.href) history.replaceState(history.state, '', u.href);
  } catch {}
}

// The chat on screen, remembered for its repository (activateTerm).
function reposNote(t) { if (t?.root) REPOS.last.set(t.root, t.id); }

// Goes to a repository; one at a time, and the last one asked for wins (two quick clicks). False when
// another was asked for meanwhile, the person kept their unsaved files, or the folder is gone.
function reposOpen(root) {
  const n = ++REPOS.asked;
  const go = async () => {
    if (n !== REPOS.asked) return false;
    return (S.project?.root === root || (await openRecent(root))) && n === REPOS.asked;
  };
  REPOS.busy++;
  REPOS.going = REPOS.going.then(go, go).finally(() => { REPOS.busy--; });
  return REPOS.going;
}

// Shows a chat, in its repository.
async function reposShow(t) {
  if (t.root && S.project && (t.root !== S.project.root || REPOS.busy)) {
    REPOS.last.set(t.root, t.id);
    if (!(await reposOpen(t.root))) return false;
    if (t.closed || !S.terms.includes(t)) return false;
  }
  if (S.activeTerm !== t) activateTerm(t);
  else { renderTermTabs(); t.xterm.focus(); }
  return true;
}

// After the project changed: a chat of its own on screen, or its empty terminal with «Start Claude Code».
function reposSwitched(root) {
  reposRoots();
  reposToAddress();
  if (S.activeTerm && reposOf(S.activeTerm) === root) return;
  const own = S.terms.filter((t) => reposOf(t) === root);
  const t = own.find((x) => x.id === REPOS.last.get(root)) || own.find((x) => !x.exited) || own[0];
  if (t) { activateTerm(t); return; }
  S.activeTerm = null;
  S.split = null;
  for (const o of S.terms) o.el.classList.add('hidden');
}

// Studio's own folder (~/Documents/Meridian Studio) or one it made in it: never the person's repository.
function reposStudios(path) {
  const homes = typeof ST === 'object' ? [ST.info?.home, stHomeRoot()] : [];
  return homes.some((h) => h && (stNorm(path) === stNorm(h) || String(path).startsWith(`${stNorm(h)}/`) || String(path).startsWith(`${h}\\`)));
}
// In the Workbench's list Studio's own folder is a group only while it's open or has chats.
const reposShown = (root) => S.project?.root === root || !reposStudios(root) || S.terms.some((t) => t.root === root);

// Out of the list, and only that: the folder stays as it is. The open one: another is opened first.
// Its running chats are closed, once the person said so. True when it's gone.
async function reposForget(root) {
  const own = S.terms.filter((t) => reposOf(t) === root);
  if (own.some((t) => !t.exited) && !(await confirmBox(`${wbLabel('Remove from list')}: ${reposName(root)}`, wbLabel('Its running chats will be closed. The folder and its files stay as they are.'), wbLabel('Remove'), true))) return false;
  if (S.project?.root === root) {
    const others = REPOS.roots.filter((r) => r !== root);
    const next = others.find((r) => !reposStudios(r)) || others[0];
    if (!next || !(await reposOpen(next))) return false;
  }
  for (const t of own) {
    // (A chat with its own copy of the project asks what to do with the copy: its work may be only there.)
    if (S.terms.includes(t)) await killTerm(t, { quiet: !t.copy });
    if (S.terms.includes(t)) { chatsRender(); return false; }
  }
  REPOS.roots = REPOS.roots.filter((r) => r !== root);
  REPOS.last.delete(root);
  REPOS.folded.delete(root);
  reposToAddress();
  chatsRender();
  return true;
}

// What a folded repository's chats want most: its mark beside the name.
const REPOS_RANK = ['permission', 'question', 'error', 'pr', 'result', 'done', 'working'];
function reposMark(root) {
  const kinds = S.terms.filter((t) => t.root === root && !t.exited).map((t) => SessionStatus.kind(t.id));
  const top = REPOS_RANK.find((k) => kinds.includes(k));
  return top ? SessionStatus.icon(top) : null;
}

function reposHead(root) {
  const here = S.project?.root === root;
  const chats = S.terms.filter((t) => t.root === root && !t.exited).length;
  const folded = REPOS.folded.has(root);
  const head = document.createElement('div');
  head.className = `repo-head${here ? ' here' : ''}${folded ? ' folded' : ''}`;
  head.dataset.root = root;
  const fold = document.createElement('button');
  fold.className = 'repo-fold';
  fold.title = wbLabel(folded ? 'Show its chats' : 'Hide its chats');
  fold.setAttribute('aria-expanded', String(!folded));
  fold.disabled = !chats;
  fold.addEventListener('click', () => { if (!REPOS.folded.delete(root)) REPOS.folded.add(root); chatsRender(); });
  const name = document.createElement('button');
  name.className = 'repo-name';
  name.title = root;
  name.textContent = reposName(root);
  if (here) name.setAttribute('aria-current', 'true');
  name.addEventListener('click', () => { REPOS.folded.delete(root); if (here) chatsRender(); else reposOpen(root); });
  head.append(fold, name);
  const mark = folded ? reposMark(root) : null;
  if (mark) head.appendChild(mark);
  if (REPOS.roots.length > 1) {
    const x = document.createElement('button');
    x.className = 'icon-btn small repo-forget';
    x.title = wbLabel('Remove from list');
    x.innerHTML = icon('x', 12);
    x.addEventListener('click', () => reposForget(root));
    head.appendChild(x);
  }
  const add = document.createElement('button');
  add.className = 'icon-btn small repo-new';
  add.title = wbLabel('New chat');
  add.innerHTML = icon('plus', 13);
  add.addEventListener('click', async () => {
    if (!(await reposOpen(root))) return;
    // (The list was drawn anew on the way.)
    const at = [...document.querySelectorAll('.repo-head')].find((h) => h.dataset.root === root)?.querySelector('.repo-new') || $('#chats-new');
    agentMenu(at, 'chats');
  });
  head.appendChild(add);
  return head;
}

// The list's rows: as they were with one repository, in groups with several.
function reposRows(running) {
  if (!reposMany()) return running.map(chatsRow);
  return REPOS.roots.filter(reposShown).flatMap((root) => [reposHead(root), ...(REPOS.folded.has(root) ? [] : running.filter((t) => reposOf(t) === root).map(chatsRow))]);
}

function reposAddButton() {
  const b = document.createElement('button');
  b.id = 'repo-add';
  b.innerHTML = `<span class="ic-slot">${icon('plus', 13)}</span><span>${wbLabel('Add a repository')}</span>`;
  b.addEventListener('click', () => projectMenu(b));
  return b;
}

reposFromAddress();
