/* Meridian Studio — a pull request in an answer: under an answer that links one of this project's, a card
 * with its name, state, size and checks; a click opens it on GitHub. Read with the person's own GitHub CLI,
 * only for the project's own repositories (a link elsewhere stays a link: nothing is asked about it), when
 * the card is near the screen; an open one is read again while it is looked at. Without gh the card still
 * has the number and opens the page.
 */
/* global ST, S, SCM, wb, esc, icon, stRender, prCheckCount */
const stPrMany = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const STPR_WORDS = {
  ru: {
    state: { open: 'Открыт', draft: 'Черновик', merged: 'Слит', closed: 'Закрыт' }, name: (n) => `Запрос на слияние #${n}`, go: 'Открыть на GitHub',
    files: (n) => `${n} ${stPrMany(n, 'файл', 'файла', 'файлов')}`, ok: (n) => `${stPrMany(n, 'Пройдена', 'Пройдены', 'Пройдено')} ${n} ${stPrMany(n, 'проверка', 'проверки', 'проверок')}`,
    fail: (n, all) => `Не прошло проверок: ${n} из ${all}`, wait: (n) => `Идёт проверок: ${n}`,
  },
  en: {
    state: { open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed' }, name: (n) => `Pull request #${n}`, go: 'Open on GitHub',
    files: (n) => `${n} file${n === 1 ? '' : 's'}`, ok: (n) => `${n} check${n === 1 ? '' : 's'} passed`,
    fail: (n, all) => `${n} of ${all} checks failed`, wait: (n) => `${n} check${n === 1 ? '' : 's'} running`,
  },
  ko: {
    state: { open: '열림', draft: '초안', merged: '병합됨', closed: '닫힘' }, name: (n) => `풀 리퀘스트 #${n}`, go: 'GitHub에서 열기',
    files: (n) => `파일 ${n}개`, ok: (n) => `검사 ${n}개 통과`, fail: (n, all) => `검사 ${all}개 중 ${n}개 실패`, wait: (n) => `검사 ${n}개 진행 중`,
  },
};
const stprw = () => STPR_WORDS[ST.lang] || STPR_WORDS.en;
// Read so far, by the page's address: { state: 'load'|'ok'|'none', at, pr }; the project's remotes by its folder.
const STPR = { prs: new Map(), remotes: new Map(), near: new WeakSet(), seen: null, timer: 0 };
const STPR_MAX = 3;
const STPR_KEEP = 60;

// The pull requests a text links, in order: [{ url, repo: 'host/owner/name', number }].
function stPrLinks(text) {
  const out = [];
  for (const m of String(text).matchAll(/https:\/\/([a-z0-9][a-z0-9.-]*)\/([\w.-]{1,100})\/([\w.-]{1,100})\/pull\/(\d{1,9})(?![\w])/gi)) {
    const repo = `${m[1]}/${m[2]}/${m[3]}`.toLowerCase();
    const url = `https://${m[1]}/${m[2]}/${m[3]}/pull/${m[4]}`;
    if (!out.some((x) => x.repo === repo && x.number === Number(m[4]))) out.push({ url, repo, number: Number(m[4]) });
  }
  return out;
}

// `git remote -v` as a set of 'host/owner/name'.
function stPrRemotes(text) {
  const out = new Set();
  for (const line of String(text).split('\n')) {
    const at = line.split(/\s+/)[1] || '';
    const m = /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(at) || /^(?:[^@/\s]+@)?([^/:\s]+):([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(at);
    if (m) out.add(`${m[1]}/${m[2]}/${m[3]}`.toLowerCase());
  }
  return out;
}

function stPrRemotesOf(root) {
  const got = STPR.remotes.get(root);
  if (got) return got.set;
  const mine = { set: null };
  STPR.remotes.set(root, mine);
  wb.git(['remote', '-v']).then((r) => { mine.set = stPrRemotes(r.code === 0 ? r.stdout : ''); }, () => { mine.set = new Set(); })
    .then(() => { if (mine.set.size) stRender(); });
  return null;
}

// The cards under a turn's answer.
function stPrsHtml(t, turn, ti) {
  const text = turn.items.filter((it) => it.type === 'text' && it.text.includes('/pull/')).map((it) => it.text).join('\n');
  const links = text ? stPrLinks(text) : [];
  if (!links.length || !S.project || t.root !== S.project.root) return '';
  const own = stPrRemotesOf(t.root);
  const list = own ? links.filter((x) => own.has(x.repo)).slice(-STPR_MAX) : [];
  return list.length ? `<div class="st-prs" data-key="pr${ti}">${list.map(stPrHtml).join('')}</div>` : '';
}

function stPrHtml(x) {
  const w = stprw(), pr = STPR.prs.get(x.url)?.pr;
  const st = pr?.st || '';
  const c = pr?.checks;
  const checks = !c?.n || st === 'merged' || st === 'closed' ? '' : c.fail ? ['bad', 'x', w.fail(c.fail, c.n)] : c.pending ? ['wait', 'clock', w.wait(c.pending)] : ['ok', 'check', w.ok(c.ok)];
  const facts = pr ? `<i class="s ${st}">${esc(w.state[st])}</i><span>#${x.number}</span><span>${esc(w.files(pr.files))}</span><span class="n"><b class="add">+${pr.add}</b> <b class="del">−${pr.del}</b></span>`
    : `<span>${esc(x.repo.split('/').slice(1).join('/'))}</span>`;
  return `<button type="button" class="st-pr" data-pr="${esc(x.url)}" title="${esc(w.go)}"><span class="i ${st}">${icon('gitPull', 17)}</span>
    <span class="m"><span class="h">${esc(pr?.title || w.name(x.number))}</span><span class="f">${facts}</span></span>
    ${checks ? `<span class="c ${checks[0]}">${icon(checks[1], 13)}<span>${esc(checks[2])}</span></span>` : ''}</button>`;
}

// What gh said, as the card needs it; null when it isn't the pull request asked about.
function stPrFacts(d, url) {
  if (!d || typeof d !== 'object' || String(d.url || '').toLowerCase() !== url.toLowerCase()) return null;
  const s = String(d.state || '').toUpperCase();
  const st = s === 'MERGED' ? 'merged' : s === 'CLOSED' ? 'closed' : d.isDraft ? 'draft' : 'open';
  return { title: String(d.title || '').slice(0, 300), st, add: d.additions | 0, del: d.deletions | 0, files: d.changedFiles | 0, checks: prCheckCount(d.statusCheckRollup) };
}

async function stPrRead(url) {
  const was = STPR.prs.get(url);
  if (was?.state === 'load') return;
  const mine = { state: 'load', at: Date.now(), pr: was?.pr || null };
  STPR.prs.set(url, mine);
  while (STPR.prs.size > STPR_KEEP) STPR.prs.delete(STPR.prs.keys().next().value);
  try {
    const r = await wb.gh(['pr', 'view', url, '--json', 'title,url,state,isDraft,additions,deletions,changedFiles,statusCheckRollup']);
    if (r.code === 0) mine.pr = stPrFacts(JSON.parse(r.stdout), url) || mine.pr;
  } catch {}
  mine.state = mine.pr ? 'ok' : 'none';
  mine.at = Date.now();
  stRender();
}

// Due again: an open one, sooner while its checks run; one that couldn't be read, now and then.
function stPrDue(got, now) {
  if (!got) return true;
  if (got.state === 'load') return false;
  if (got.pr && (got.pr.st === 'merged' || got.pr.st === 'closed')) return false;
  return now - got.at > (got.pr?.checks.pending ? 30000 : 180000);
}

// After a redraw: read when a card comes near the screen, and again while it stays there.
function stPrsSee(feed) {
  const cards = feed.querySelectorAll('[data-pr]');
  if (!cards.length) return;
  STPR.seen ||= new IntersectionObserver((all) => {
    for (const e of all) {
      STPR.near[e.isIntersecting ? 'add' : 'delete'](e.target);
      if (e.isIntersecting && stPrDue(STPR.prs.get(e.target.dataset.pr), Date.now())) stPrRead(e.target.dataset.pr);
    }
  }, { rootMargin: '200px' });
  for (const c of cards) STPR.seen.observe(c);
  STPR.timer ||= setInterval(() => {
    const near = [...document.querySelectorAll('#st-feed [data-pr]')];
    if (!near.length) { clearInterval(STPR.timer); STPR.timer = 0; return; }
    if (document.hidden) return;
    for (const c of near) if (STPR.near.has(c) && c.offsetParent && stPrDue(STPR.prs.get(c.dataset.pr), Date.now())) stPrRead(c.dataset.pr);
  }, 10000);
}

function stPrClick(e) {
  const c = e.target.closest('[data-pr]');
  if (!c) return false;
  wb.toHost({ type: 'link', url: c.dataset.pr });
  return true;
}

// The keyboard stays on a card that is drawn again.
function stPrFocus(feed) {
  const url = feed.contains(document.activeElement) && document.activeElement.dataset.pr;
  if (!url) return null;
  return () => { if (!feed.contains(document.activeElement)) [...feed.querySelectorAll('[data-pr]')].find((c) => c.dataset.pr === url)?.focus({ preventScroll: true }); };
}
