// The Workbench's Chats panel lays out without overlaps from the left pane's narrowest width up:
// the real workbench.css + chats.css + chats.js + session-status.js in a headless page, with stand-ins
// for the rest of the Workbench. At 160 px (the grip's minimum), 290 px (the default with Chats on) and
// 480 px, in the Chats view and the Files view: no two controls of the pane's head overlap, nothing of
// the head or the list sits outside the pane, the rows' parts don't overlap, the context gauge
// stays inside its chip, and the pane doesn't scroll sideways.
// Needs Playwright's Chromium (npx playwright install chromium); skipped without it.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DEV = path.join(__dirname, '../../src/renderer/dev');
const read = (f) => fs.readFileSync(path.join(DEV, f), 'utf8');

// The Workbench page's markup without its scripts.
function page() {
  const html = read('workbench.html');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<!-- xterm'));
  return `<!doctype html><html><head><meta charset="utf-8"><style>${read('workbench.css')}</style><style>${read('chats.css')}</style></head><body>${body}</body></html>`;
}

// What chats.js uses from workbench.js, context-insights.js and terminal code.
const STANDINS = `
const WB_KO = false;
const WB_ZH = false;
const wbZh = (en) => en;
const wbLabel = (label) => label;
const wb = { platform: 'darwin', onHostCommand(fn) { window.__host = fn; }, toHost() {}, termLastAnswer: async () => '', ptyWrite(id, data) { window.__writes.push([id, data]); } };
window.__writes = [];
const $ = (s, root = document) => root.querySelector(s);
const MEM = new Map();
const load = (k) => (MEM.has(k) ? MEM.get(k) : null);
const store = (k, v) => MEM.set(k, v);
const AGENT_UI = { claude: { label: 'Claude Code', mark: 'Cl', color: '#d97757' }, codex: { label: 'Codex', mark: 'Cx', color: '#3c3c46' }, shell: { label: 'Shell', mark: '$', color: '#7a808c' } };
function agentMark(kind) { const m = document.createElement('span'); m.className = 'mark'; m.style.setProperty('--mark', AGENT_UI[kind].color); m.textContent = AGENT_UI[kind].mark; return m; }
const termIsClaude = (t) => t.kind === 'claude';
const termName = (t) => t.custom || t.name;
function saveTermName(t, name) { t.custom = name; if (typeof chatsRenamed === 'function') chatsRenamed(t, name); }
function termRcBadge(t) { const el = document.createElement('span'); el.className = 'tab-rc on'; el.textContent = 'RC'; return el; }
function termUsageBadge(t) {
  if (t.pct == null) return null;
  const box = document.createElement('span'); box.className = 'tab-usage';
  const b = document.createElement('span'); b.className = 'ctx-badge ' + (t.pct < 50 ? 'ok' : t.pct < 80 ? 'warn' : 'bad');
  b.style.setProperty('--p', t.pct + '%'); b.textContent = t.pct + '%'; box.appendChild(b); return box;
}
const IS_MAC = true;
const S = { project: { root: '/p' }, terms: [], activeTerm: null };
function renderTermTabs() { if (typeof chatsAfterTabs === 'function') chatsAfterTabs(); }
function activateTerm(t) { S.activeTerm = t; renderTermTabs(); }
function launch() {}
const esc = (x) => String(x);
const RESUMABLE = () => true, termHasSettings = () => false;
`;

const TERMS = [
  { id: '1', kind: 'claude', name: 'Работа: Выполнение задач по очереди', pct: 6 },
  { id: '2', kind: 'claude', name: 'Meridian: boost', pct: 72, rc: 'on' },
  { id: '3', kind: 'claude', name: 'TraleBot: push schedule', pct: 18 },
  { id: '4', kind: 'codex', name: 'Codex: ревью PR #1102', pct: 100 },
  { id: '5', kind: 'shell', name: 'zsh' },
  { id: '6', kind: 'claude', name: 'Claude Code', pct: 41, exited: true },
];

// Every visible box under `root` (elements only), with its path for messages.
const MEASURE = `(sel) => {
  const pane = document.querySelector('#tree-pane').getBoundingClientRect();
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0.5 && r.height > 0.5 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const name = (el) => el.id ? '#' + el.id : el.className ? el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] : el.tagName.toLowerCase();
  const out = [];
  const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const outside = (r, box) => r.left < box.left - 0.5 || r.right > box.right + 0.5;
  // (A row's ⋯ is there on hover only, in the place of its time.)
  // Siblings that must not overlap: the head's controls, each row's columns and the parts of its two lines.
  const groups = [
    [...document.querySelectorAll('#tree-pane > .pane-head > *, #left-views > .left-view, #tree-tools > button')],
    ...[...document.querySelectorAll('#left-views > .left-view')].map((v) => [...v.children]),
    [...document.querySelectorAll('.chats-head > *')],
    ...[...document.querySelectorAll('.chat-row, .chat-top, .chat-sub')].map((r) => [...r.children]),
  ];
  for (const g of groups) {
    const vis = g.filter(visible);
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
      if (vis[i].contains(vis[j]) || vis[j].contains(vis[i])) continue;
      if (overlap(vis[i].getBoundingClientRect(), vis[j].getBoundingClientRect())) out.push('overlap: ' + name(vis[i]) + ' / ' + name(vis[j]));
    }
  }
  for (const el of document.querySelectorAll('#tree-pane .pane-head *, #chats-view *')) {
    if (!visible(el)) continue;
    // Text clipped by an ellipsis is inside its parent's box.
    const r = el.getBoundingClientRect();
    if (outside(r, pane)) out.push('outside the pane: ' + name(el) + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + Math.round(pane.left) + '..' + Math.round(pane.right));
  }
  for (const b of document.querySelectorAll('.chat-row .ctx-badge')) {
    if (!visible(b)) continue;
    const box = b.getBoundingClientRect();
    // The battery is drawn in the row, before the number: both fit in the chip.
    const w = parseFloat(getComputedStyle(b, '::before').width);
    const text = document.createRange(); text.selectNodeContents(b);
    const n = text.getBoundingClientRect();
    if (!(w > 0 && n.left >= box.left + w && n.right <= box.right + 0.5)) out.push('gauge outside its chip: ' + b.textContent + ' battery ' + w + ', number ' + (n.left - box.left) + '..' + (n.right - box.left) + ' of ' + box.width);
  }
  const p = document.querySelector('#tree-pane');
  if (p.scrollLeft !== 0) out.push('the pane is scrolled sideways: ' + p.scrollLeft);
  return out;
}`;

// A fresh page with the panel at `width`, its sessions and their states.
async function openPanel(browser, { width, scheme = 'light', states }) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.setContent(page());
  await p.addScriptTag({ content: read('../icons.js') });
  await p.addScriptTag({ content: STANDINS });
  await p.addScriptTag({ content: read('session-status.js') });
  await p.addScriptTag({ content: read('chat-actions.js') });
  await p.addScriptTag({ content: read('chat-repos.js') });
  await p.addScriptTag({ content: read('chats.js') });
  await p.evaluate(({ terms, width }) => {
    document.querySelector('#main').hidden = false;
    document.querySelector('#welcome').hidden = true;
    for (const s of document.querySelectorAll('.ic-slot[data-icon]')) s.innerHTML = icon(s.dataset.icon, 14);
    const n = document.querySelector('#scm-count'); n.hidden = false; n.textContent = '11';
    store('treeW', String(width));
    document.documentElement.style.setProperty('--tree-w', width + 'px');
    // Each terminal shows Claude Code's empty prompt under its box rule.
    const line = (text) => ({ length: text.length, translateToString: () => text, getCell: (x, cell) => { cell.ch = text[x]; } });
    const screen = [line(''), line('─'.repeat(20)), line('❯ ')];
    const xterm = { focus() {}, rows: screen.length, buffer: { active: { viewportY: 0, getLine: (y) => screen[y], getNullCell: () => ({ ch: '', getChars() { return this.ch.trim(); }, isDim: () => false }) } } };
    S.terms = terms.map((x) => ({ ...x, xterm }));
    S.activeTerm = S.terms[1];
    chatsStart();
    SessionStatus.report({ on: true, onScreen: '2', order: S.terms.map((x) => x.id) });
  }, { terms: TERMS, width });
  if (states) await p.evaluate((sessions) => window.__host({ type: 'mission', sessions }), states);
  return p;
}

let chromium;
try { ({ chromium } = require('playwright')); } catch {}

test('Chats panel: no overlaps and nothing outside the pane at 160, 290 and 480 px, in Chats and Files', async (t) => {
  let browser;
  try { browser = chromium && await chromium.launch({ headless: true }); } catch {}
  if (!browser) { t.skip('Playwright Chromium is not installed'); return; }
  try {
    for (const scheme of ['light', 'dark']) {
      for (const width of [160, 290, 480]) {
        // A page of its own each time: the scripts declare globals.
        const p = await openPanel(browser, { width, scheme, states: {
          1: { chat: 'needs', ask: { tool: 'Bash', summary: '$ dotnet test --filter Integration' } },
          2: { chat: 'working', tool: { name: 'Bash', summary: '$ npm run e2e -- --grep boost' } },
          3: { chat: 'done', turn: { files: ['src/push/schedule.ts', 'src/push/schedule.test.ts'] } },
        } });
        // What each wants, as an icon: permission, working, a result.
        assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#chats-view .chat-row')].map((r) => r.dataset.kind)),
          ['permission', 'working', 'result', 'none', 'none', 'none']);
        assert.equal(await p.evaluate(() => document.querySelectorAll('#chats-view .ss-kind svg').length), 2);
        const errors = p.errors;
        assert.deepEqual(errors, [], 'the page threw');
        for (const view of ['chats', 'files']) {
          await p.evaluate((view) => { document.querySelector(view === 'chats' ? '#view-chats' : '#view-files').click(); const e = document.querySelector('details.chats-ended'); if (e) e.open = true; }, view);
          const problems = await p.evaluate(`(${MEASURE})()`);
          // The view shows what it says: the list (every row on screen) or the tree, not both.
          const shown = await p.evaluate(() => {
            const on = (sel) => { const e = document.querySelector(sel); const r = e && e.getBoundingClientRect(); return !!e && getComputedStyle(e).display !== 'none' && r.height > 0; };
            const rows = [...document.querySelectorAll('#chats-view .chat-row')].filter((r) => { const b = r.getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; }).length;
            return { list: on('#chats-view'), tree: on('#tree'), tools: on('#tree-tools'), rows };
          });
          assert.deepEqual(shown, view === 'chats' ? { list: true, tree: false, tools: false, rows: 6 } : { list: false, tree: true, tools: true, rows: 0 }, `${scheme}, ${width}px, ${view} view`);
          assert.deepEqual(problems, [], `${scheme}, ${width}px, ${view} view`);
        }
        // The ended session is folded under "Ended", after the running ones.
        await p.evaluate(() => document.querySelector('#view-chats').click());
        const order = await p.evaluate(() => [...document.querySelectorAll('#chats-view .chat-row')].map((r) => r.dataset.term));
        assert.deepEqual(order, ['1', '2', '3', '4', '5', '6']);
        assert.equal(await p.evaluate(() => document.querySelector('.chats-ended summary').textContent), 'Ended · 1');
        assert.equal(await p.evaluate(() => !!document.querySelector('.chats-ended .chat-row[data-term="6"]')), true);
        if (process.env.MERIDIAN_SHOTS) {
          const box = await p.evaluate(() => { const r = document.querySelector('#tree-pane').getBoundingClientRect(); return { x: r.x, y: 0, width: r.width, height: 420 }; });
          await p.screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, `chats-pane-${width}-${scheme}.png`), clip: box });
        }
        await p.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test('Chats panel: a session is renamed in place (double click, its menu, F2); Claude Code gets /rename only when idle with an empty prompt', async (t) => {
  let browser;
  try { browser = chromium && await chromium.launch({ headless: true }); } catch {}
  if (!browser) { t.skip('Playwright Chromium is not installed'); return; }
  // (The list is drawn once the click is through: a moment after it.)
  const named = (p, id, text) => p.waitForFunction(([id, text]) => document.querySelector(`.chat-row[data-term="${id}"] .chat-name`)?.textContent === text, [id, text], { timeout: 2000 });
  const writes = (p) => p.evaluate(() => window.__writes.map(([id, d]) => `${id}:${d}`));
  const state = (p, sessions) => p.evaluate((sessions) => window.__host({ type: 'mission', sessions }), sessions);
  try {
    const p = await openPanel(browser, { width: 290, states: { 2: { chat: 'working', tool: { name: 'Bash', summary: '$ npm test' } }, 3: { chat: 'idle' } } });

    // A double click on a working session's name: a field; Enter keeps the name.
    await p.dblclick('.chat-row[data-term="2"] .chat-name');
    await p.waitForSelector('.chat-row[data-term="2"] input.chat-rename');
    // A status update meanwhile doesn't take the field away.
    await state(p, { 2: { chat: 'working', tool: { name: 'Read', summary: 'a.js' } }, 3: { chat: 'idle' } });
    assert.equal(await p.evaluate(() => document.activeElement?.className), 'chat-rename');
    await p.keyboard.press('Meta+A');
    await p.keyboard.type('Boost fixes');
    await p.keyboard.press('Enter');
    await named(p, '2', 'Boost fixes');
    assert.equal(await p.evaluate(() => S.terms[1].custom), 'Boost fixes', 'the name given by hand (tab, Mission Control, Resume)');
    // Working: nothing typed into it yet.
    assert.deepEqual(await writes(p), []);
    // Idle, but with half-typed text in its prompt: still waits.
    await p.evaluate(() => { S.terms[1].typed = 'and then'; });
    await state(p, { 2: { chat: 'idle' }, 3: { chat: 'idle' } });
    assert.deepEqual(await writes(p), []);
    // The prompt cleared: /rename goes in, once.
    await p.evaluate(() => { S.terms[1].typed = ''; });
    // The line, then Enter on its own.
    await p.waitForFunction(() => window.__writes.length === 2, null, { timeout: 3000 });
    assert.deepEqual(await writes(p), ['2:/rename Boost fixes', '2:\r']);

    // Esc gives the old name back and sends nothing.
    await p.dblclick('.chat-row[data-term="3"] .chat-name');
    await p.keyboard.type('Nope');
    await p.keyboard.press('Escape');
    await named(p, '3', 'TraleBot: push schedule');
    // F2 on the row; an idle session is renamed at once.
    await p.focus('.chat-row[data-term="3"]');
    await p.keyboard.press('F2');
    await p.waitForSelector('.chat-row[data-term="3"] input.chat-rename');
    await p.keyboard.press('Meta+A');
    await p.keyboard.type('Push');
    await p.keyboard.press('Enter');
    await named(p, '3', 'Push');
    await p.waitForFunction(() => window.__writes.length === 4, null, { timeout: 3000 });
    assert.deepEqual((await writes(p)).slice(2), ['3:/rename Push', '3:\r']);
    // The row's menu: Rename; a Codex session is renamed here only (no /rename for it).
    await p.click('.chat-row[data-term="4"] .chat-name', { button: 'right' });
    await p.click('.chat-menu-item[data-a="rename"]');
    await p.waitForSelector('.chat-row[data-term="4"] input.chat-rename');
    await p.keyboard.press('Meta+A');
    await p.keyboard.type('Review');
    await p.keyboard.press('Enter');
    await named(p, '4', 'Review');
    assert.equal((await writes(p)).length, 4);
    assert.deepEqual(p.errors, []);
    await p.close();
  } finally {
    await browser.close();
  }
});

test("Chats list: no empty room before the agent's icon without a mark; ⌥↑/⌥↓ (and ⌥⇧↑/⌥⇧↓) go to the previous/next chat, also from the terminal", async (t) => {
  let browser;
  try { browser = chromium && await chromium.launch({ headless: true }); } catch {}
  if (!browser) { t.skip('Playwright Chromium is not installed'); return; }
  try {
    const p = await openPanel(browser, { width: 290, states: { 1: { chat: 'needs', ask: { tool: 'Bash', summary: '$ ls' } } } });
    // A row with a mark keeps it first; a row without one starts with the agent's icon, where the mark
    // would be (no gap kept for it).
    const geo = await p.evaluate(() => [...document.querySelectorAll('#chats-view .chat-row')].map((r) => {
      const row = r.getBoundingClientRect(), mark = r.querySelector('.mark').getBoundingClientRect();
      return { id: r.dataset.term, status: !!r.querySelector('.chat-status'), lead: Math.round(mark.left - row.left), first: r.firstElementChild.className };
    }));
    assert.deepEqual(geo.map((g) => [g.id, g.status]), [['1', true], ['2', false], ['3', false], ['4', false], ['5', false], ['6', false]]);
    const bare = geo.filter((g) => !g.status);
    for (const g of bare) {
      assert.equal(g.first, 'mark', `row ${g.id}: the agent's icon first`);
      assert.ok(g.lead <= 8, `row ${g.id}: the icon ${g.lead}px from the row's edge (only the padding)`);
    }
    assert.ok(geo[0].lead > bare[0].lead + 18, 'the marked row has its mark before the icon');

    // A terminal has the focus (xterm's textarea); the keys reach the list, not the terminal.
    await p.evaluate(() => {
      const ta = document.createElement('textarea'); ta.id = 'fake-xterm'; document.querySelector('#term-area').appendChild(ta); ta.focus();
      window.__typed = []; ta.addEventListener('keydown', (e) => window.__typed.push(e.key));
    });
    const active = () => p.evaluate(() => S.activeTerm.id);
    assert.equal(await active(), '2');
    // ⌥↑/⌥↓ alone, as in Slack, Telegram and Time.
    await p.keyboard.press('Alt+ArrowDown');
    assert.equal(await active(), '3');
    await p.keyboard.press('Alt+ArrowUp');
    await p.keyboard.press('Alt+ArrowUp');
    assert.equal(await active(), '1');
    // At the top it stays.
    await p.keyboard.press('Alt+ArrowUp');
    assert.equal(await active(), '1');
    // ⌥⇧↑/⌥⇧↓ still work.
    await p.keyboard.press('Alt+Shift+ArrowDown');
    assert.equal(await active(), '2');
    await p.keyboard.press('Alt+Shift+ArrowUp');
    assert.equal(await active(), '1');
    assert.deepEqual(await p.evaluate(() => window.__typed.filter((k) => k.startsWith('Arrow'))), [], 'the terminal never got them');
    // Plain ↑/↓ stay the terminal's.
    await p.keyboard.press('ArrowDown');
    assert.equal(await active(), '1');
    assert.deepEqual(await p.evaluate(() => window.__typed.filter((k) => k.startsWith('Arrow'))), ['ArrowDown']);
    // Down to the last running chat; the ended one only while «Ended» is open.
    for (let i = 0; i < 6; i++) await p.keyboard.press('Alt+ArrowDown');
    assert.equal(await active(), '5');
    await p.evaluate(() => { document.querySelector('details.chats-ended').open = true; });
    await p.keyboard.press('Alt+Shift+ArrowDown');
    assert.equal(await active(), '6');
    assert.equal(await p.evaluate(() => document.querySelector('.chat-row.active')?.dataset.term), '6', 'the list marks it');

    // A short window: the chosen row is scrolled into view.
    await p.setViewportSize({ width: 1280, height: 260 });
    for (let i = 0; i < 6; i++) await p.keyboard.press('Alt+Shift+ArrowUp');
    assert.equal(await active(), '1');
    for (const id of ['2', '3', '4', '5', '6']) {
      await p.keyboard.press('Alt+Shift+ArrowDown');
      const seen = await p.evaluate((id) => {
        const r = document.querySelector(`.chat-row[data-term="${id}"]`).getBoundingClientRect();
        const v = document.querySelector('#chats-view').getBoundingClientRect();
        return r.top >= v.top - 1 && r.bottom <= v.bottom + 1;
      }, id);
      assert.ok(seen, `row ${id} in view`);
    }
    // The code editor keeps ⌥↑/⌥↓ (move the line).
    await p.evaluate(() => {
      const ed = document.createElement('div'); ed.className = 'monaco-editor';
      const ta = document.createElement('textarea'); ed.appendChild(ta); document.body.appendChild(ed); ta.focus();
    });
    await p.keyboard.press('Alt+ArrowUp');
    assert.equal(await active(), '6');
    await p.evaluate(() => document.querySelector('.monaco-editor').remove());
    // Before the list is up (CHATS.on false): the keys do nothing. (The list has no switch since 1.5.6.)
    await p.evaluate(() => { CHATS.on = false; });
    await p.keyboard.press('Alt+ArrowUp');
    assert.equal(await active(), '6');
    assert.deepEqual(p.errors, []);
    await p.close();
  } finally {
    await browser.close();
  }
});
