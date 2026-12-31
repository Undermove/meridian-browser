// Meridian 1.9, «рабочее место агента»: the tabs an MCP agent opens are its own (marked, grouped
// «Claude · <task>», «N из 5», a sixth replaces the oldest) and Meridian closes them when it finishes
// (`finish`, or its client disconnects), keeping the ones the person touched, with «Вернуть» in the
// toast; it can't close the person's tabs. Over the page of its tab a bar says what it does, with
// «Управлять самому» and Stop. A click in the page is not taking over (18.12: agents got stuck
// whenever the person read their page); while the person controls a tab, the agent's actions in that
// tab wait, its other tabs go on, and control comes back by itself a minute after the person's last
// click there. A site's permission question hands that tab to the person until they answer. The agent's pointer shows where it clicks. meridian_guide tells agents to
// check the signed-in account first.
//
// SHOTS=<dir>: screenshots of each state, light and dark, in Russian, saved there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { launch, APP, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AG = 'app.$.agent.shadowRoot';
const SHOTS = process.env.SHOTS || '';

function bridge(profile, name = 'claude-code') {
  const proc = spawn(APP, ['--mcp-bridge', `--user-data-dir=${profile}`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let next = 1;
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  const request = (method, params = {}) => new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (tool, args = {}) => {
    const r = (await request('tools/call', { name: tool, arguments: args })).result;
    const c = r.content[0];
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return { error: r.isError ? c.text : null, value: !r.isError ? parse(c.text) : null };
  };
  const init = () => request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name, version: '1' }, capabilities: {} });
  return { request, call, init, close: () => proc.kill() };
}

const FORM = `<title>Pizza Flow</title>
<h2>Pizza Flow</h2>
<label>Адрес <input id=addr aria-label="Адрес"></label>
<button id=next onclick="window.clicks = (window.clicks || 0) + 1">Дальше</button>
<button id=where onclick="navigator.geolocation.getCurrentPosition(() => { window.geo = 'yes'; }, () => { window.geo = 'no'; })">Где я</button>
<button id=notify onclick="Notification.requestPermission().then((r) => { window.notif = r; })">Уведомлять</button>`;

function site() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (req.url.startsWith('/form')) return res.end(FORM);
    res.end(`<title>Page ${req.url.slice(1)}</title><p>Page ${req.url}</p>`);
  });
  // localhost: a secure context, as permission questions need.
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: (p) => `http://localhost:${server.address().port}${p}` })));
}

async function start(s, { args = [] } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { agent_access: 'full' } }));
  const b = await launch([s.url('/mine')], { profile, args });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.init();
  return { b, mcp, profile, done: async () => { mcp.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

const titles = (b) => b.eval(`[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title)`);
const group = (b) => b.eval(`(() => { const g = ${SB}.querySelector('.agent-group'); return g && { name: g.querySelector('.agent-group-name').textContent.trim(), count: g.querySelector('.agent-group-count').textContent.trim(), tabs: [...g.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title), marks: g.querySelectorAll('meridian-tab-row').length && [...g.querySelectorAll('meridian-tab-row')].every((r) => !!r.shadowRoot.querySelector('.agent-mark')) }; })()`);
const bar = (b) => b.eval(`(() => { const e = ${AG}.getElementById('agentBar'); return e && { mode: e.className, who: e.querySelector('.who').textContent.trim(), doing: e.querySelector('.doing').textContent.trim(), buttons: [...e.querySelectorAll('button')].map((x) => x.id) }; })()`);
const toast = (b) => b.eval(`(() => { const t = ${AG}.getElementById('agentToast'); return t && { text: t.querySelector('.text').textContent.trim(), button: t.querySelector('button')?.textContent.trim() || '' }; })()`);

// Screenshots of the window's own page (the tab's page is drawn into it), light and dark, in Russian.
async function shoot(b, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ['light', 'dark']) {
    await b.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await sleep(700);
    await b.screenshot(path.join(SHOTS, `${name}-${scheme}.png`));
  }
  await b.cdp.send('Emulation.setEmulatedMedia', { features: [] });
}

async function russian(b) {
  if (!SHOTS) return;
  await b.eval(`(document.documentElement.lang = 'ru', app.$.tabstrip.requestUpdate(), app.$.agent.requestUpdate(), true)`);
}

test('agent tabs: marked and grouped, at most 5, closed when it finishes (the touched one stays), «Вернуть», never the person\'s', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s);
  try {
    await russian(b);
    const names = (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    assert.ok(names.includes('finish'), 'finish is offered');
    const first = (await mcp.call('open_tab', { url: s.url('/a1'), task: 'заказать пиццу' })).value;
    await b.waitFor(`!!${SB}.querySelector('.agent-group')`);
    let g = await group(b);
    assert.equal(g.name, 'Claude · заказать пиццу');
    assert.match(g.count, /^1 (из|of) 5$/);
    assert.deepEqual(g.tabs, ['Page a1']);
    assert.ok(g.marks, 'its tabs carry its mark');
    // The person's tab isn't in the group.
    assert.deepEqual(await titles(b), ['Page mine', 'Page a1']);
    await shoot(b, 'group');

    // Five more: the sixth replaces the oldest.
    for (let i = 2; i <= 6; i++) assert.ok(!(await mcp.call('open_tab', { url: s.url(`/a${i}`) })).error);
    await b.waitFor(`${SB}.querySelector('.agent-group').querySelectorAll('meridian-tab-row').length === 5 && !${SB}.querySelector('.agent-group').textContent.includes('Page a1')`, 15000,
      `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title)`);
    g = await group(b);
    assert.match(g.count, /^5 (из|of) 5$/);
    assert.ok(!(await mcp.call('list_tabs')).value.some((t) => t.id === first.tab_id), 'the oldest closed');

    // Never the person's tab.
    const mine = (await mcp.call('list_tabs')).value.find((t) => t.title === 'Page mine');
    assert.match((await mcp.call('close_tab', { tab_id: mine.id })).error || '', /person's/);

    // The person switches to one of its tabs: theirs when it finishes.
    await b.click(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === 'Page a3').shadowRoot.querySelector('.row')`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === 'Page a3')?.tab.isActive`);

    const r = await mcp.call('finish');
    assert.deepEqual(r.value, { closed_tabs: 4, kept_tabs: 1 });
    await b.waitFor(`!${SB}.querySelector('.agent-group')`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].length === 2`, 10000, `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title)`);
    assert.deepEqual((await titles(b)).sort(), ['Page a3', 'Page mine']);
    const t = await toast(b);
    assert.match(t.text, /^Claude (закончил и закрыл свои вкладки \(4\)\. Вкладку, где вы работали, оставил вам|finished and closed its tabs \(4\)\. The tab you worked in is yours now)$/);
    assert.match(t.button, /^(Вернуть|Restore)$/);
    await shoot(b, 'finished-toast');
    // «Вернуть»: back, as the person's tabs.
    await b.click(`${AG}.getElementById('toastButton')`);
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].length === 6`, 15000, `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title)`);
    assert.equal(await group(b), null, 'not the agent\'s any more');

    // A new task after finish: a new group.
    assert.ok(!(await mcp.call('open_tab', { url: s.url('/b1'), task: 'ещё' })).error);
    await b.waitFor(`${SB}.querySelector('.agent-group-name')?.textContent.trim() === 'Claude · ещё'`);
    // Its client goes away: its tab closes too.
    mcp.close();
    await b.waitFor(`!${SB}.querySelector('.agent-group')`, 15000);
    await b.waitFor(`![...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Page b1')`);
    assert.match((await toast(b))?.text || '', /^Claude (закончил и закрыл свою вкладку|finished and closed its tab)$/);
  } finally { await done(); s.server.close(); }
});

// An agent's tab opens beside the active one in the strip but is drawn in its group at the bottom: the
// shortcuts, and the neighbour of a closed tab, go by what is drawn.
test('stepping through tabs follows the sidebar: the person\'s tabs first, then the agent\'s group', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s);
  const active = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.isActive)?.tab.title`;
  const step = async (n, title) => { await b.eval(`app.$.tabstrip.runCommand(1, ${n})`); await b.waitFor(`${active} === ${JSON.stringify(title)}`, 5000, active); };
  try {
    for (const p of ['/two', '/three']) { await b.eval(`app.$.tabstrip.tabStripService_.createTabAt(null, ${JSON.stringify(s.url(p))}).then(() => true)`); await b.waitFor(`${active} === 'Page ${p.slice(1)}'`, 8000, active); }
    const drawn = await titles(b);
    assert.equal(drawn.length, 3);
    await b.click(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(drawn[0])}).shadowRoot.querySelector('.row')`);
    await b.waitFor(`${active} === ${JSON.stringify(drawn[0])}`);
    for (const p of ['/a1', '/a2']) await mcp.call('open_tab', { url: s.url(p), task: 'look around' });
    await b.waitFor(`${SB}.querySelectorAll('.agent-group meridian-tab-row').length === 2 && [...${SB}.querySelectorAll('meridian-tab-row')].every((r) => r.tab.title.startsWith('Page '))`, 10000);
    const all = await titles(b);
    assert.deepEqual(all, [...drawn, 'Page a1', 'Page a2']);
    for (const t of [...all.slice(1), all[0]]) await step(1, t);
    await step(-1, 'Page a2');
    await step(1, all[0]);
    // Closed: the next of the person's own, not the agent's.
    await b.eval(`app.$.tabstrip.closeTab([...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.isActive).tab.id)`);
    await b.waitFor(`${active} === ${JSON.stringify(all[1])}`, 5000, active);
  } finally { await done(); s.server.close(); }
});

test('the bar: what it does, its pointer; take over (button only, never a click in the page) and hand back, also by itself; actions in that tab wait meanwhile; Stop', async () => {
  const s = await site();
  // Control comes back by itself 4 s after the person's last click (a minute for people).
  const { b, mcp, done } = await start(s, { args: ['--meridian-test-hand-back-ms=4000'] });
  try {
    await russian(b);
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form'), activate: true, task: 'заказать пиццу' })).value;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`!!document.getElementById('next')`);
    await b.waitFor(`!!${AG}.getElementById('agentBar')`);
    let st = await bar(b);
    assert.equal(st.mode, 'run');
    assert.equal(st.who, '✳ Claude');
    assert.deepEqual(st.buttons, ['take', 'stop']);
    // The page starts under the bar.
    assert.ok(await b.eval(`app.$.contentRegion.hasAttribute('agent-bar')`));

    assert.ok(!(await mcp.call('type_text', { tab_id, selector: '#addr', value: 'ул. Руставели, 12' })).error);
    await b.waitFor(`${AG}.getElementById('agentBar')?.querySelector('.doing').textContent.includes('Адрес')`);
    assert.match((await bar(b)).doing, /^(Вводит «Адрес»|Typing into “Адрес”)$/);
    assert.match(await b.eval(`${AG}.querySelector('#pointer .lab')?.textContent || ''`), /^(Ввод|Type) · Адрес$/);
    assert.ok(!(await mcp.call('click', { tab_id, selector: '#next' })).error);
    await b.waitFor(`(${AG}.querySelector('#pointer .lab')?.textContent || '').endsWith('· Дальше')`);
    assert.match((await bar(b)).doing, /^(Нажимает «Дальше»|Clicking “Дальше”)$/);
    // The pointer is on the button.
    const near = await b.eval(`(() => { const p = ${AG}.getElementById('pointer').getBoundingClientRect(); const page = app.$.contentRegion.activeWebview.getBoundingClientRect(); return { x: p.left - page.left, y: p.top - page.top }; })()`);
    const btn = await page.eval(`(() => { const r = document.getElementById('next').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await sleep(800);
    const at = await b.eval(`(() => { const p = ${AG}.getElementById('pointer').getBoundingClientRect(); const page = app.$.contentRegion.activeWebview.getBoundingClientRect(); return { x: p.left - page.left, y: p.top - page.top }; })()`);
    assert.ok(Math.abs(at.x - btn.x) < 3 && Math.abs(at.y - btn.y) < 3, `pointer ${JSON.stringify(at)} (was ${JSON.stringify(near)}) at the button ${JSON.stringify(btn)}`);
    assert.equal(await page.eval('window.clicks'), 1);
    await shoot(b, 'bar-run');

    // «Управлять самому»: the agent's actions wait; «Вернуть Claude» lets the waiting one go on.
    await b.click(`${AG}.getElementById('take')`);
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'you'`);
    st = await bar(b);
    assert.match(st.who, /^(Управляете вы|You’re in control)$/);
    assert.match(st.doing, /^(Claude ждёт в этой вкладке, в остальных работает\. Управление вернётся само через минуту без ваших действий\.|Claude waits in this tab)/);
    assert.deepEqual(st.buttons, ['back']);
    assert.equal(await b.eval(`!!${AG}.getElementById('pointer')`), false, 'no pointer while the person controls');
    await shoot(b, 'bar-you');
    const waiting = mcp.call('click', { tab_id, selector: '#next' });
    await sleep(1500);
    assert.equal(await page.eval('window.clicks'), 1, 'it waits');
    assert.ok(!(await mcp.call('read_page', { tab_id })).error, 'reading still works');
    await b.click(`${AG}.getElementById('back')`);
    assert.ok(!(await waiting).error);
    assert.equal(await page.eval('window.clicks'), 2, 'then goes on');
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'run'`);

    // Nobody hands back: control comes back by itself, and the waiting action goes on.
    await b.click(`${AG}.getElementById('take')`);
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'you'`);
    const t0 = Date.now();
    const later = await mcp.call('click', { tab_id, selector: '#next' });
    assert.equal(later.error, null, 'it ran once control came back');
    assert.ok(Date.now() - t0 > 2500, 'after the person had the tab');
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'run'`);

    // A click in the page is the person reading or scrolling, not taking over: the agent goes on.
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.cdp.send('Input.dispatchMouseEvent', { type, x: 300, y: 200, button: 'left', clickCount: 1 });
    }
    await sleep(500);
    assert.equal((await bar(b)).mode, 'run', 'a click in the page keeps the agent working');
    const t1 = Date.now();
    assert.equal((await mcp.call('click', { tab_id, selector: '#next' })).error, null);
    assert.ok(Date.now() - t1 < 5000, 'at once');
    // The agent's own clicks don't count as the person's.
    assert.ok(!(await mcp.call('click', { tab_id, selector: '#next' })).error);
    await sleep(500);
    assert.equal((await bar(b)).mode, 'run');

    // Stop: agents pause, its tabs stay; the toast offers to close them.
    await b.click(`${AG}.getElementById('stop')`);
    await b.waitFor(`!!${AG}.getElementById('agentToast')`);
    const t = await toast(b);
    assert.match(t.text, /^(Claude остановлен\. Его вкладки остались: закройте их или верните задачу\.|Claude stopped\.)/);
    assert.match(t.button, /^(Закрыть вкладки Claude|Close Claude’s tabs)$/);
    assert.match((await mcp.call('list_tabs')).error || '', /stopped the agents/);
    await shoot(b, 'stopped-toast');
    await b.click(`${AG}.getElementById('toastButton')`);
    await b.waitFor(`![...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Pizza Flow')`);
    // Paused, in a window opened after Stop: its pill with Resume shows there too (it used to show
    // in the main window only, and there was nothing to press anywhere else).
    const { webSocketDebuggerUrl } = await (await fetch(`${b.base}/json/version`)).json();
    await new Promise((r) => { const ws = new WebSocket(webSocketDebuggerUrl); ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: s.url('/second'), newWindow: true } })); ws.onmessage = () => { ws.close(); r(); }; });
    let second;
    for (let i = 0; i < 50 && !second; i++) { second = (await b.otherWindows().catch(() => []))[0]; if (!second) await sleep(100); }
    assert.ok(second, 'a second window');
    const pill = `!!app.$.agent.shadowRoot.getElementById('resume')`;
    for (let i = 0; i < 50 && !(await second.eval(pill).catch(() => false)); i++) await sleep(100);
    assert.ok(await second.eval(pill), 'Resume in the second window');
    assert.match((await mcp.call('list_tabs')).error || '', /Resume/);
    await second.eval(`app.$.agent.shadowRoot.getElementById('resume').click()`);
    second.close();
    assert.equal((await mcp.call('list_tabs')).error, null);
  } finally { await done(); s.server.close(); }
});

test('while the person has one tab, the agent goes on in its others; closing that tab gives it back at once', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s);
  try {
    const other = (await mcp.call('open_tab', { url: s.url('/form?other') })).value.tab_id;
    const row = `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === 'Page button')`;
    const mine = (await mcp.call('open_tab', { url: s.url('/button'), activate: true })).value.tab_id;
    await b.page(s.url('/button'));
    await b.waitFor(`${row}?.tab.isActive && ${AG}.getElementById('agentBar')?.className === 'run'`);
    await b.click(`${AG}.getElementById('take')`);
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'you'`);
    // Its other tab: at once.
    const t0 = Date.now();
    assert.equal((await mcp.call('click', { tab_id: other, selector: '#next' })).error, null, 'the other tab works');
    assert.ok(Date.now() - t0 < 5000, 'without waiting for the person');
    // The person's tab: waits.
    let answered = false;
    const waiting = mcp.call('click', { tab_id: mine, selector: 'body' }).then((r) => { answered = true; return r; });
    await sleep(700);
    assert.equal(answered, false, 'it waits in the tab the person has');
    const t1 = Date.now();
    await b.click(`${row}.shadowRoot.querySelector('.close')`);
    await b.waitFor(`!${row}`);
    const went = await waiting;
    assert.ok(Date.now() - t1 < 10000, 'answered at once, not after the wait for the person');
    assert.doesNotMatch(went.error || '', /управляет человек/);
    assert.equal((await mcp.call('click', { tab_id: other, selector: '#next' })).error, null, 'and goes on');
  } finally { await done(); s.server.close(); }
});

test('Stop pauses the agents for a while, not for good: they resume by themselves', async () => {
  const s = await site();
  // 3 s here; 5 minutes for people.
  const { b, mcp, done } = await start(s, { args: ['--meridian-test-resume-ms=3000'] });
  try {
    assert.ok(!(await mcp.call('open_tab', { url: s.url('/form'), activate: true, task: 'stop' })).error);
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'run'`);
    await b.click(`${AG}.getElementById('stop')`);
    assert.match((await mcp.call('list_tabs')).error || '', /stopped the agents.*5 minutes/s);
    assert.ok(await b.eval(`!!${AG}.getElementById('resume')`), 'Resume shows meanwhile');
    await b.waitFor(`!${AG}.getElementById('resume')`, 8000);
    assert.equal((await mcp.call('list_tabs')).error, null, 'the agents work again');
  } finally { await done(); s.server.close(); }
});

test('a site asks a permission question in the agent\'s tab: the person gets control and the reason; the agent never answers it', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s, { args: ['--meridian-test-bubbles'] });
  try {
    await russian(b);
    // In the background, as agents work.
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form'), task: 'заказать пиццу' })).value;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`!!document.getElementById('where')`);
    assert.ok(!(await mcp.call('click', { tab_id, selector: '#where' })).error);
    // Its tab comes to the screen with the question, and the bar says why.
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'asks'`, 15000);
    const st = await bar(b);
    assert.match(st.who, /^✳ Claude (ждёт вас|is waiting for you)$/);
    assert.match(st.doing, /^(Сайт спрашивает геолокацию\. Агент не отвечает за вас на вопросы сайтов: ответьте сами, и он продолжит\.|The site is asking for your location\.)/);
    assert.deepEqual(st.buttons, ['back']);
    assert.ok((await b.eval(`app.$.tabstrip.handler_.testBubbles('').then((r) => r.bubbles)`)).includes('PermissionPromptBubbleBaseView'));
    await shoot(b, 'bar-asks');
    // The person may hand back without answering (the question is theirs to answer or not).
    await b.click(`${AG}.getElementById('back')`);
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'run'`);

    // Another tab of the agent's asks to send notifications; meanwhile its actions wait.
    const second = (await mcp.call('open_tab', { url: s.url('/form?2') })).value.tab_id;
    const page2 = await b.page(s.url('/form?2'));
    await page2.waitFor(`!!document.getElementById('notify')`);
    assert.ok(!(await mcp.call('click', { tab_id: second, selector: '#notify' })).error);
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'asks' && /уведомления|notifications/.test(${AG}.querySelector('#agentBar .doing').textContent)`, 15000);
    const waiting = mcp.call('click', { tab_id: second, selector: '#next' });
    await sleep(800);
    assert.equal(await page2.eval('window.clicks || 0'), 0, 'it waits');
    // The person answers (allows): control comes back by itself, and the waiting action goes on.
    await b.eval(`app.$.tabstrip.handler_.testBubbles('accept')`);
    await page2.waitFor(`window.notif === 'granted'`);
    await b.waitFor(`!!${AG}.getElementById('agentToast')`);
    assert.match((await toast(b)).text, /^(Вы разрешили\. Claude продолжает\.|You allowed it\. Claude goes on\.)/);
    await shoot(b, 'allowed-toast');
    const went = await waiting;
    await b.waitFor(`${AG}.getElementById('agentBar')?.className === 'run'`);
    assert.ok(!went.error, went.error);
    assert.equal(await page2.eval('window.clicks'), 1);
  } finally { await done(); s.server.close(); }
});

test('meridian_guide: check the signed-in account before changing things; finish and the agent\'s tabs', async () => {
  const s = await site();
  const { mcp, done } = await start(s);
  try {
    const guide = (await mcp.call('meridian_guide')).value.guide;
    assert.match(guide, /check which account is signed in/);
    assert.match(guide, /Call finish when your browser work is done/);
    assert.match(guide, /управляет человек/);
  } finally { await done(); s.server.close(); }
});
