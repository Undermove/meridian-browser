// You decide where agents may act (1.12): questions per site, levels per space, what stays with the
// person, and reading only what changed. (agent.test.mjs has the rest; a file has three minutes.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { launch, APP, SB, FOREGROUND } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AG = 'app.$.agent.shadowRoot';

// A profile with agent access set as Settings > AI would.
function profileWith(meridian) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({ meridian }));
  return dir;
}

// An MCP client talking to the bridge.
function bridge(profile, extra = [], env = process.env) {
  const proc = spawn(APP, ['--mcp-bridge', `--user-data-dir=${profile}`, ...extra], { stdio: ['pipe', 'pipe', 'inherit'], env });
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
  const call = async (name, args = {}) => {
    const r = (await request('tools/call', { name, arguments: args })).result;
    const c = r.content[0];
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return { error: r.isError ? c.text : null, value: c.type === 'text' && !r.isError ? parse(c.text) : null, image: c.type === 'image' ? c : null };
  };
  return { request, call, close: () => proc.kill() };
}

async function inPage(b, prefix, method, params) {
  const t = (await (await fetch(`${b.base}/json/list`)).json()).find((x) => x.type === 'page' && x.url.startsWith(prefix));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const reply = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method, params })); });
  ws.close();
  return reply.result;
}
const pageEval = async (b, prefix, expression) => (await inPage(b, prefix, 'Runtime.evaluate', { expression, returnByValue: true })).result.value;

function site() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (req.url === '/form') {
      res.end(`<title>Form</title><h1>Sign up</h1><input id=name aria-label="Your name">
        <button onclick="document.title='Hello ' + document.getElementById('name').value">Say hello</button>`);
    } else if (req.url === '/login') {
      res.end(`<title>Login</title><input id=a type=PASSWORD aria-label="Code" value="kept-out-1"><input id=b type=text autocomplete="current-password" aria-label="Shown code" value="kept-out-2">`);
    } else if (req.url === '/pay') {
      res.end(`<title>Pay</title><input id=name><input id=card autocomplete="cc-number"><input id=pw type=password>`);
    } else if (req.url === '/filter') {
      // A native dropdown: its list opens outside the page, so clicks and keys can't pick from it.
      res.end(`<title>Filter</title><label for=cat>Category</label>
        <select id=cat onchange="document.title = 'Filter: ' + this.value"><option value="">All (30)</option><option>Winter</option><option>Summer</option><option value="k">Kitchen</option><option disabled>Archived</option></select>`);
    } else if (req.url === '/long') {
      // A shop's catalogue: more text than one tool result should carry.
      res.end(`<title>Long</title>${'<p>Кроссовки беговые, 4 990 ₽, доставка завтра</p>'.repeat(4000)}`);
    } else res.end('<title>Home</title><p>Welcome to the test site</p>');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: (p) => `http://127.0.0.1:${server.address().port}${p}` })));
}

// A moodboard (six links) used to take a dozen "Allow"s. "Allow for this task" covers this agent's
// connection on every site, signed-in ones too (the card says so), until it disconnects, Stop, or 30 minutes.
test('ask: a yes for this chat holds for that site and connection only; the card leaves the keyboard alone; Stop brings the questions back', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'ask' });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  let other;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'Claude' } });
    const first = mcp.call('open_tab', { url: s.url('/form') });
    await b.waitFor(`!!${AG}.getElementById('task')`);
    const site1 = new URL(s.url('/')).host;
    assert.equal(await b.eval(`${AG}.getElementById('askTitle').textContent`), `Let Claude act on ${site1}?`);
    assert.deepEqual(await b.eval(`[...${AG}.querySelectorAll('.actions button')].map((x) => x.textContent.trim())`), ['Yes, in this chat', 'Always', 'Just this step', 'No']);
    assert.equal(await b.eval(`${AG}.activeElement?.id ?? null`), null, 'the card takes no focus');
    if (process.env.MERIDIAN_SHOTS) {
      const { data } = await b.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'ask-card.png'), Buffer.from(data, 'base64'));
    }
    // Too soon: a click meant for the page doesn't answer.
    await b.click(`${AG}.getElementById('task')`);
    assert.equal(await b.eval(`!!${AG}.getElementById('task')`), true);
    await sleep(700);
    await b.click(`${AG}.getElementById('task')`);
    assert.equal((await first).value.title, 'Form');
    // The rest of the chat: no questions on this site.
    for (const p of ['/', '/filter', '/login']) {
      const r = await mcp.call('open_tab', { url: s.url(p) });
      assert.equal(r.error, null, p);
      assert.equal(await b.eval(`!!${AG}.getElementById('ask')`), false, `not asked for ${p}`);
    }
    assert.equal((await b.eval(`app.$.tabstrip.handler_.getSettings().then((r) => r.settings)`)).agentAccess, 'ask', 'access stays at ask');
    // Another site is asked about.
    const elsewhere = mcp.call('open_tab', { url: s.url('/form').replace('127.0.0.1', 'localhost') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await elsewhere).error, /declined/);

    // Another connection (the agent restarted, or another app with the same name) is asked.
    other = bridge(profile);
    await other.request('initialize', { clientInfo: { name: 'Claude' } });
    const again = other.call('open_tab', { url: s.url('/form') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    await sleep(700);
    await b.click(`${AG}.getElementById('allow')`);
    assert.equal((await again).error, null);

    // Stop ends it: the first connection is asked again.
    await b.eval(`app.$.agent.onStopClick_()`);
    await b.eval(`app.$.agent.onResumeClick_()`);
    const after = mcp.call('open_tab', { url: s.url('/') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await after).error, /declined/);
  } finally { mcp.close(); other?.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('passwords and cards are the person\'s, even with full access: the agent types nothing and waits for its tab', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full' });
  const b = await launch([s.url('/')], { profile, args: ['--host-resolver-rules=MAP shop.test 127.0.0.1'] });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'Claude' } });
    const url = s.url('/pay').replace('127.0.0.1', 'shop.test');
    const { tab_id } = (await mcp.call('open_tab', { url })).value;
    const bar = `${AG}.getElementById('agentBar')?.textContent.replace(/\\s+/g, ' ')`;
    const hand = `app.$.tabstrip.handler_.agentControl(app.$.agent.works_[0].id, 'back')`;
    for (const [selector, why, words] of [['#card', /card details are the person's/, /Paying is yours.*I’ve paid, go on/], ['#pw', /passwords are the person's/, /Signing in is yours.*I’m signed in, go on/]]) {
      assert.match((await mcp.call('type_text', { tab_id, selector, value: 'nope' })).error, why);
      assert.equal(await pageEval(b, url, `document.querySelector('${selector}').value`), '', 'nothing typed');
      await b.click(`[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === 'Pay')`);
      await b.waitFor(`/go on/.test(${bar} || '')`);
      assert.match(await b.eval(bar), words);
      // The agent's next action in this tab waits until the person hands it back.
      let done = false;
      const next = mcp.call('type_text', { tab_id, selector: '#name', value: 'Cat', clear: true }).then((r) => { done = true; return r; });
      await sleep(600);
      assert.equal(done, false, 'waits');
      await b.eval(hand);
      assert.equal((await next).error, null);
      assert.equal(await pageEval(b, url, `document.querySelector('#name').value`), 'Cat');
    }
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('each space has its own level; a site allowed for good is listed, and taken back it is asked about again', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'ask' });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  const H = 'app.$.tabstrip.handler_';
  const space = `app.$.tabstrip.state_.activeSpaceId`;
  const level = `app.$.tabstrip.state_.spaces.find((x) => x.id === ${space}).agentAccess`;
  const asked = `!!${AG}.getElementById('ask')`;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'Claude' } });
    assert.equal(await b.eval(level), 'ask');
    await b.eval(`void ${H}.setSpaceAgentAccess(${space}, 'read')`);
    await b.waitFor(`${level} === 'read'`);
    assert.match((await mcp.call('open_tab', { url: s.url('/form') })).error, /read-only/);
    await b.eval(`void ${H}.setSpaceAgentAccess(${space}, 'full')`);
    await b.waitFor(`${level} === 'full'`);
    assert.equal((await mcp.call('open_tab', { url: s.url('/form') })).error, null);
    assert.equal(await b.eval(asked), false);
    await b.eval(`void ${H}.setSpaceAgentAccess(${space}, 'ask')`);
    await b.waitFor(`${level} === 'ask'`);
    const first = mcp.call('open_tab', { url: s.url('/form') });
    await b.waitFor(asked);
    await sleep(700);
    await b.click(`${AG}.getElementById('always')`);
    assert.equal((await first).error, null);
    const grants = await b.eval(`${H}.getSettings().then((r) => r.settings.agentSiteGrants.map((g) => [g.site, g.client]))`);
    assert.deepEqual(grants, [[new URL(s.url('/')).host, '']]);
    await b.eval(`${H}.getSettings().then((r) => ${H}.revokeAgentSite(r.settings.agentSiteGrants[0].site, r.settings.agentSiteGrants[0].spaceId))`);
    const again = mcp.call('open_tab', { url: s.url('/form') });
    await b.waitFor(asked);
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await again).error, /declined/);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('two agents ask: one card, the rest is in Mission Control for a designer too; answered there, both go on', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'ask' });
  const b = await launch([s.url('/')], { profile, args: ['--meridian-test-persona=designer', '--host-resolver-rules=MAP shop.test 127.0.0.1'] });
  const one = bridge(profile), two = bridge(profile);
  const MC = 'app.$.mission.shadowRoot';
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await one.request('initialize', { clientInfo: { name: 'Claude' } });
    await two.request('initialize', { clientInfo: { name: 'Codex' } });
    const first = one.call('open_tab', { url: s.url('/form') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    const second = two.call('open_tab', { url: s.url('/form').replace('127.0.0.1', 'shop.test') });
    await b.waitFor(`/1 more waiting/.test(${AG}.getElementById('askMore')?.textContent || '')`);
    assert.match(await b.eval(`${AG}.getElementById('askTitle').textContent`), /^Let Claude act on/, 'the first question stays');
    // Closed: the next one shows, and both wait in Mission Control.
    await b.click(`${AG}.getElementById('askClose')`);
    await b.waitFor(`/^Let Codex act on http:\\/\\/shop\\.test/.test(${AG}.getElementById('askTitle')?.textContent || '')`);
    await b.click(`${AG}.getElementById('askClose')`);
    await b.waitFor(`!${AG}.getElementById('ask')`);
    await b.waitFor(`${SB}.querySelector('.mission-badge')?.textContent === '2'`);
    await b.click(`${SB}.getElementById('missionButton')`);
    await b.waitFor(`${MC}.querySelectorAll('.row .ask-allow').length === 2`);
    assert.equal(await b.eval(`${MC}.querySelector('.group .g-name').textContent`), 'Waiting for you');
    // Mission Control has the question: no card over it (also when it comes back).
    await b.eval(`void app.$.agent.showQuestion(${MC}.querySelector('.row .ask-allow') && app.missionSnapshot_.asks[0].nodeId)`);
    await sleep(200);
    assert.equal(await b.eval(`!!${AG}.getElementById('ask')`), false);
    if (process.env.MERIDIAN_SHOTS) {
      const { data } = await b.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'mission.png'), Buffer.from(data, 'base64'));
    }
    await sleep(700);
    const row = (name) => `[...${MC}.querySelectorAll('.row')].find((r) => r.querySelector('.label').textContent === '${name}')`;
    await b.click(`${row('Claude')}.querySelector('.ask-allow')`);
    assert.equal((await first).value.title, 'Form');
    await b.click(`${row('Codex')}.querySelector('.ask-deny')`);
    assert.match((await second).error, /declined/);
    await b.waitFor(`!${SB}.querySelector('.mission-badge')`);
    assert.equal(await b.eval(`!!${AG}.getElementById('ask')`), false);
  } finally { one.close(); two.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('changes_only: an agent sees just what changed on the page, and the old indexes still work', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile), other = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'Claude' } });
    await other.request('initialize', { clientInfo: { name: 'Codex' } });
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    const js = async (code) => { const r = await mcp.call('run_javascript', { tab_id, code: code + '; return true' }); assert.equal(r.value, true, r.error); };
    const read = async (m, args = {}) => (await m.call('read_page', { tab_id, ...args })).value;
    const list = async (args = {}) => (await mcp.call('get_interactive_elements', { tab_id, ...args })).value;
    // The first time there is nothing to compare with: the whole page.
    assert.match((await read(mcp, { changes_only: true })).text, /Sign up/);
    assert.equal((await read(mcp, { changes_only: true })).unchanged, true);
    const first = await list({ changes_only: true });
    assert.equal(first.length, 2);
    const button = first.find((e) => e.tag === 'button').i;
    const field = first.find((e) => e.tag === 'input').i;
    assert.equal((await list({ changes_only: true })).unchanged, true);

    await js(`document.querySelector('h1').textContent = 'Welcome'; document.querySelector('#name').remove(); document.body.insertAdjacentHTML('afterbegin', '<button id=new>Brand new</button>')`);
    const now = await read(mcp, { changes_only: true });
    assert.match(now.added, /Welcome/);
    assert.match(now.removed, /Sign up/);
    assert.equal(now.text, undefined);
    const diff = await list({ changes_only: true });
    assert.deepEqual(diff.elements.map((e) => [e.i, e.label]), [[2, 'Brand new']]);
    assert.deepEqual(diff.gone, [field]);
    // Each agent compares with what it read itself.
    assert.match((await read(other, { changes_only: true })).text, /Welcome/);
    // An element that didn't change keeps its index, and the new one has its own.
    await js(`document.querySelector('#new').onclick = () => { document.title = 'New one' }; document.querySelector('button:not(#new)').onclick = () => { document.title = 'Old one' }`);
    await mcp.call('click', { tab_id, element_index: button });
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Old one')`);
    await mcp.call('click', { tab_id, element_index: 2 });
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'New one')`);
  } finally { mcp.close(); other.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});
