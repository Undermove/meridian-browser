'use strict';
// A pull request in an answer: whose links get a card, what it says, when it is read again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const DEV = path.join(__dirname, '../../src/renderer/dev');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = vm.createContext({ ST: { lang: 'en' }, S: { project: { root: '/w/shop' } }, esc, icon: () => '', stRender() {}, console });
for (const f of ['pr-view.js', 'studio-pr.js']) vm.runInContext(fs.readFileSync(path.join(DEV, f), 'utf8'), page);
const run = (code) => vm.runInContext(code, page);
const plain = (v) => JSON.parse(JSON.stringify(v));
const J = JSON.stringify;

test('links: each pull request once, with nothing after its number', () => {
  const text = 'See [it](https://github.com/Acme/Shop/pull/12), https://github.com/acme/shop/pull/12/files#diff and https://git.corp.io/a/b.js/pull/3. Not http://github.com/a/b/pull/1, /pull/4 or https://github.com/a/b/pull/5x';
  assert.deepEqual(plain(run(`stPrLinks(${J(text)})`)), [
    { url: 'https://github.com/Acme/Shop/pull/12', repo: 'github.com/acme/shop', number: 12 },
    { url: 'https://git.corp.io/a/b.js/pull/3', repo: 'git.corp.io/a/b.js', number: 3 },
  ]);
});

test('remotes: every way git writes one', () => {
  const out = ['git@github.com:Acme/shop.git', 'https://user:tok@github.com/acme/web.git', 'https://github.com/acme/plain', 'ssh://git@git.corp.io:2222/a/b.js.git', '/Users/me/bare.git', 'C:/work/bare']
    .map((u, i) => `r${i}\t${u} (fetch)`).join('\n');
  assert.deepEqual([...run(`stPrRemotes(${J(out)})`)], ['github.com/acme/shop', 'github.com/acme/web', 'github.com/acme/plain', 'git.corp.io/a/b.js']);
});

test('cards: only this project’s, three at most, one per answer', () => {
  run(`STPR.remotes.set('/w/shop', { set: new Set(['github.com/acme/shop']) })`);
  const turn = (...texts) => J({ items: texts.map((text) => ({ type: 'text', text })) });
  const url = (n, r = 'acme/shop') => `https://github.com/${r}/pull/${n}`;
  const urls = (t, root = '/w/shop') => [...run(`stPrsHtml({ root: ${J(root)} }, ${turn(...t)}, 0)`).matchAll(/data-pr="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(urls([url(1), `${url(1)} and ${url(9, 'else/where')}`]), [url(1)]);
  assert.deepEqual(urls([1, 2, 3, 4].map((n) => url(n))), [url(2), url(3), url(4)]);
  assert.deepEqual(urls([url(9, 'else/where')]), []);
  assert.deepEqual(urls([url(1)], '/w/other'), []);
});

test('what gh said: the state in one word; another pull request’s answer is dropped', () => {
  const u = 'https://github.com/acme/shop/pull/1';
  const facts = (d) => plain(run(`stPrFacts(${J({ url: u, title: 'T', additions: 3, deletions: 1, changedFiles: 2, ...d })}, ${J(u)})`));
  assert.deepEqual(facts({ state: 'OPEN' }), { title: 'T', st: 'open', add: 3, del: 1, files: 2, checks: { n: 0, ok: 0, fail: 0, pending: 0 } });
  assert.equal(facts({ state: 'OPEN', isDraft: true }).st, 'draft');
  assert.equal(facts({ state: 'MERGED' }).st, 'merged');
  assert.equal(facts({ state: 'CLOSED', isDraft: true }).st, 'closed');
  assert.equal(facts({ state: 'OPEN', url: 'https://github.com/acme/shop/pull/2' }), null);
});

test('the card: its title is text, checks in words, none once merged', () => {
  const card = (pr) => run(`STPR.prs.set('u', { state: 'ok', at: 0, pr: ${J(pr)} }), stPrHtml({ url: 'u', repo: 'github.com/acme/shop', number: 4 })`);
  const pr = { title: '<b>x</b>', st: 'open', add: 1, del: 0, files: 1, checks: { n: 3, ok: 2, fail: 1, pending: 0 } };
  assert.match(card(pr), /&lt;b&gt;x[^]*Open<\/i>[^]*#4[^]*1 file<[^]*1 of 3 checks failed/);
  assert.match(card({ ...pr, checks: { n: 3, ok: 3, fail: 0, pending: 0 } }), /3 checks passed/);
  assert.doesNotMatch(card({ ...pr, st: 'merged' }), /checks/);
  assert.match(run(`stPrHtml({ url: 'new', repo: 'github.com/acme/shop', number: 5 })`), /Pull request #5[^]*acme\/shop/);
  run(`ST.lang = 'ru'`);
  assert.match(card({ ...pr, files: 22, checks: { n: 21, ok: 21, fail: 0, pending: 0 } }), /22 файла[^]*Пройдена 21 проверка/);
  run(`ST.lang = 'en'`);
});

test('read again: an open one, sooner while checks run; a finished one never', () => {
  const due = (got, now) => run(`stPrDue(${J(got)}, ${now})`);
  const pr = (st, pending = 0) => ({ state: 'ok', at: 0, pr: { st, checks: { pending } } });
  assert.equal(due(null, 0), true);
  assert.equal(due({ state: 'load', at: 0 }, 1e9), false);
  assert.deepEqual([due(pr('open'), 60000), due(pr('open', 1), 60000), due(pr('open'), 200000), due(pr('merged'), 1e9), due({ state: 'none', at: 0, pr: null }, 60000)], [false, true, true, false, false]);
});
