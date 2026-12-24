// AI agents over MCP: `Meridian --mcp-bridge` (stdio) → the running browser's agent socket.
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

// An agent outside Meridian (Claude Code in a terminal) lost its browser tools when the browser
// crashed: every call failed at once with "Meridian is not running". Now the bridge waits for the
// browser to come back (it reopens itself after a crash) and the call goes through.
test('a tool call while the browser is down after a crash waits for it to come back', async () => {
  const profile = profileWith({ agent_access: 'full' });
  let b = await launch(['about:blank'], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'patient' } });
    assert.equal((await mcp.call('list_tabs')).error, null);
    process.kill(b.proc.pid, 'SIGKILL');  // a crash
    await b.close();
    const pending = mcp.call('list_tabs');
    await sleep(3000);
    b = await launch(['about:blank'], { profile });
    const after = await pending;
    assert.equal(after.error, null, `answered once the browser was back: ${after.error}`);
    assert.ok(Array.isArray(after.value));
  } finally { mcp.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// Windows: the agent channel is a port on this machine. After a crash the endpoint file stays, and
// anyone here could take its port: the bridge talks only to the process the file names.
test('Windows: the bridge refuses a port another program listens on', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const profile = profileWith({ agent_access: 'full' });
  const impostor = net.createServer((c) => c.on('data', () => c.write('{"jsonrpc":"2.0","id":1,"result":{}}\n')));
  await new Promise((r) => impostor.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(profile, 'Meridian Agent.json'),
    JSON.stringify({ port: impostor.address().port, token: 'x', pid: 4 }));
  const mcp = bridge(profile);
  try {
    await mcp.request('initialize', { clientInfo: { name: 'careful' } });
    const r = await mcp.call('list_tabs');
    assert.match(r.error ?? '', /belongs to another program/);
  } finally { mcp.close(); impostor.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// A dropdown (<select>): its options are listed, and type_text chooses one, with the page's change
// event (an agent recording a demo couldn't pick a category on a shop's admin page, 20.11.2026).
test('type_text chooses an option in a <select>; get_interactive_elements lists the options', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'ask' });
  const b = await launch([s.url('/filter')], { profile });
  const mcp = bridge(profile);
  const answer = async (pending, re) => {
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    assert.match(await b.eval(`${AG}.querySelector('.summary').textContent`), re);
    await sleep(700);
    await b.click(`${AG}.getElementById('allow')`);
    return pending;
  };
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'chooser' } });
    const els = (await mcp.call('get_interactive_elements')).value;
    const select = els.find((e) => e.tag === 'select');
    assert.deepEqual(select.options, ['All (30)', 'Winter', 'Summer', 'Kitchen', 'Archived']);
    assert.equal(select.value, 'All (30)');
    assert.equal(select.label, 'Category', 'named by its <label>, not by its options');
    // The question says what it chooses, and the page hears it.
    const chose = await answer(mcp.call('type_text', { element_index: select.i, value: 'winter' }), /choose “winter” in “Category/);
    assert.equal(chose.value.chosen, 'Winter');
    await b.waitFor(`app.$.tabstrip.state_.spaces.some(() => true) && [...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Filter: Winter')`);
    // By value too; and an option that isn't there names the ones that are.
    assert.equal((await answer(mcp.call('type_text', { selector: '#cat', value: 'k' }), /choose “k”/)).value.chosen, 'Kitchen');
    const none = await answer(mcp.call('type_text', { selector: '#cat', value: 'Spring' }), /choose “Spring”/);
    assert.match(none.error, /no option "Spring"; the options are: All \(30\) \| Winter \| Summer \| Kitchen/);
    assert.match((await answer(mcp.call('type_text', { selector: '#cat', value: 'Archived' }), /Archived/)).error, /disabled/);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// run_javascript answers for the code it was given. One shared result slot let a call that didn't
// compile (or one still running) hand back the previous call's result, and an IIFE ("return" inside)
// was wrapped as a function body and came back null (a report from a user, 18.11.2026, on
// developer.apple.com).
test('run_javascript: an IIFE, a body, a bad one and the next one each give their own answer', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/form')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const js = (code) => mcp.call('run_javascript', { code });
    assert.equal((await js(`(() => { return 'from an IIFE'; })()`)).value, 'from an IIFE');
    assert.equal((await js('document.title')).value, 'Form');
    assert.equal((await js(`const el = document.getElementById('name'); el.value = 'Ada'; return el.value`)).value, 'Ada');
    // A syntax error is said as one: not the last answer again.
    const bad = await js('return (;');
    assert.match(bad.error || '', /SyntaxError/);
    assert.notEqual(bad.value, 'Ada');
    // The next call is its own: it runs, and its answer is its own.
    assert.equal((await js(`document.getElementById('name').value = 'Grace'; return document.getElementById('name').value`)).value, 'Grace');
    assert.equal((await js(`[1, 2, 3].map((n) => { return n * 2; })`)).value.join(','), '2,4,6');
    // Two at once: each gets its own.
    const [a, c] = await Promise.all([js(`new Promise((r) => setTimeout(() => r('slow'), 400))`), js(`'fast'`)]);
    assert.deepEqual([a.value, c.value], ['slow', 'fast']);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// A model behind an OpenAI-compatible endpoint that takes no images: one screenshot in the conversation
// and the provider answers every later turn with HTTP 400. `--text-only` keeps images out; every
// result is compact JSON and cut, with a note, at 100 KB.
test('text-only bridge: no screenshot tool, no images, long results cut with a note', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full' });
  const b = await launch([s.url('/long')], { profile });
  const plain = bridge(profile);
  const flag = bridge(profile, ['--text-only']);
  const env = bridge(profile, [], { ...process.env, MERIDIAN_MCP_TEXT_ONLY: '1' });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    const names = async (mcp) => (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    assert.ok((await names(plain)).includes('screenshot'), 'a plain bridge offers screenshots');
    for (const mcp of [flag, env]) {
      const list = await names(mcp);
      assert.ok(!list.includes('screenshot') && list.includes('read_page'), `text-only lists no screenshot: ${list}`);
      const shot = await mcp.request('tools/call', { name: 'screenshot', arguments: {} });
      assert.deepEqual(shot.result.content.map((c) => c.type), ['text'], 'no image even when asked');
      assert.match(shot.result.content[0].text, /read_page/);
    }
    const raw = (await plain.request('tools/call', { name: 'read_page', arguments: { max_chars: 100000 } })).result;
    const text = raw.content[0].text;
    assert.ok(!text.includes('\n   '), 'compact JSON, not indented');
    assert.ok(Buffer.byteLength(text) < 100000 + 400, `cut at 100 KB: ${Buffer.byteLength(text)} bytes`);
    assert.match(text, /\[Cut here: this result was \d+ KB[\s\S]*max_chars/);
    assert.ok(!text.includes('�'), 'cut on a whole character');
    const short = await plain.call('list_tabs');
    assert.equal(short.value.find((t) => t.zone === 'today').title, 'Long', 'short results stay whole JSON');
  } finally {
    plain.close(); flag.close(); env.close();
    await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true });
  }
});

test('full access: an MCP client lists, opens, reads, clicks, types, screenshots and runs JS', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    if (process.platform !== 'win32') assert.equal((fs.statSync(path.join(profile, 'Meridian Agent.json')).mode & 0o777), 0o600, 'the token file is private');
    const init = await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    assert.equal(init.result.serverInfo.name, 'meridian');
    const names = (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    assert.ok(names.includes('click') && names.includes('read_page') && names.length >= 20);

    const tabs = (await mcp.call('list_tabs')).value;
    assert.equal(tabs.find((t) => t.zone === 'today').title, 'Home');
    const opened = (await mcp.call('open_tab', { url: s.url('/form'), activate: true })).value;
    assert.equal(opened.title, 'Form');
    // Local files stay closed to agents, with an honest error rather than "https://file///...".
    const local = await mcp.call('open_tab', { url: 'file:///etc/hosts' });
    assert.match(local.error || '', /only http\(s\) URLs/);
    assert.ok(!(await mcp.call('list_tabs')).value.some((t) => /file\//.test(t.url || '')), 'no tab for the file URL');
    // The bar over its tab's page names the agent while it works.
    await b.waitFor(`app.$.agent.working && (${AG}.querySelector('#agentBar .who')?.textContent || '').includes('test-client')`);
    const page = (await mcp.call('read_page')).value;
    assert.match(page.text, /Sign up/);
    const els = (await mcp.call('get_interactive_elements')).value;
    const input = els.find((e) => e.label === 'Your name');
    const button = els.find((e) => e.label === 'Say hello');
    assert.ok(input && button);
    assert.equal((await mcp.call('type_text', { element_index: input.i, value: 'Ada' })).value.field_now, 'Ada');
    await mcp.call('click', { element_index: button.i });
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Hello Ada')`);
    // A screenshot needs drawn frames: not while the Mac's screen sleeps.
    const drawing = await b.eval(`new Promise((r) => { requestAnimationFrame(() => r(true)); setTimeout(() => r(false), 1000); })`);
    if (drawing) {
      const shot = await mcp.call('screenshot');
      assert.equal(shot.image.mimeType, 'image/jpeg');
      assert.ok(shot.image.data.length > 1000);
    }
    assert.equal((await mcp.call('run_javascript', { code: 'return await Promise.resolve(document.title)' })).value, 'Hello Ada');
    assert.match((await mcp.call('search_tabs', { query: 'hello' })).value[0].title, /Hello Ada/);
    assert.match((await mcp.call('click', { selector: '#nothing-here' })).error, /not found/);
    // Stop pauses agents until Resume (the bar shows for a few seconds after an action).
    await mcp.call('read_page');
    await b.waitFor(`app.$.agent.working && !!${AG}.getElementById('stop')`);
    // The tab it works in glows: the page card on screen and its row in the sidebar.
    await b.waitFor(`app.hasAttribute('agent-on-page')`, 3000)
        .catch(() => assert.fail('the page card glows while the agent works on it'));
    assert.equal(await b.eval(`[...${SB}.querySelectorAll('meridian-tab-row')].filter((r) => r.agent).map((r) => r.tab.title).join()`), 'Hello Ada');
    // (A DOM click: real mouse input can lag seconds while the Mac's screen sleeps.)
    await b.eval(`${AG}.getElementById('stop').click()`);
    await b.waitFor(`!!${AG}.getElementById('resume')`);
    assert.match((await mcp.call('list_tabs')).error, /stopped the agents/);
    await b.eval(`${AG}.getElementById('resume').click()`);
    assert.equal((await mcp.call('list_tabs')).error, null);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('going back can not take an agent to a browser page', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full' });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'test-client' } });
    const page = await b.page(s.url('/'));
    await page.cdp.send('Page.navigate', { url: 'chrome://version/' });
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => /chrome:\\/\\/version/.test(r.tab.url))`);
    await page.cdp.send('Page.navigate', { url: s.url('/form') });
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Form')`);
    page.close();
    assert.match((await mcp.call('history_nav', { action: 'back' })).error, /only work on web pages/);
    assert.match((await mcp.call('read_page')).value.text, /Sign up/);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('what a login field holds stays in the page', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full' });
  const b = await launch([s.url('/login')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'test-client' } });
    const els = (await mcp.call('get_interactive_elements')).value;
    assert.doesNotMatch(JSON.stringify(els), /kept-out/);
    for (const e of els) {
      const typed = await mcp.call('type_text', { element_index: e.i, value: 'x' });
      assert.equal(typed.error, null);
      assert.equal(typed.value.field_now, undefined);
      assert.doesNotMatch(JSON.stringify(await mcp.call('click', { element_index: e.i })), /kept-out/);
    }
    assert.match((await mcp.call('click', { text: 'kept-out-1' })).error, /not found/);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('an approval holds for the page it was asked about', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'ask' });
  const b = await launch([s.url('/form')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'asker' } });
    const button = (await mcp.call('get_interactive_elements')).value.find((e) => e.label === 'Say hello');
    const pending = mcp.call('click', { element_index: button.i });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    const page = await b.page(s.url('/form'));
    await page.eval(`void (location.href = ${JSON.stringify(s.url('/'))})`).catch(() => {});
    page.close();
    await b.waitFor(`[...${SB}.querySelectorAll('meridian-tab-row')].some((r) => r.tab.title === 'Home')`);
    await sleep(700);
    await b.click(`${AG}.getElementById('allow')`);
    assert.match((await pending).error, /page changed/);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

test('ask: every action is put to the person; read-only refuses changes; off has no socket', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'ask' });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'asker' } });
    // Reading needs no question.
    assert.equal((await mcp.call('list_tabs')).error, null);
    const pending = mcp.call('open_tab', { url: s.url('/form') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    assert.match(await b.eval(`${AG}.querySelector('.summary').textContent`), /open http:\/\/127\.0\.0\.1:\d+\/form/);
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await pending).error, /declined/);
    const allowed = mcp.call('open_tab', { url: s.url('/form') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    // Allow takes no click in the first 600 ms (no click meant for the page lands on it).
    await sleep(700);
    await b.click(`${AG}.getElementById('allow')`);
    assert.equal((await allowed).value.title, 'Form');
    assert.match((await mcp.call('run_javascript', { code: '1' })).error, /JavaScript is off/);
    // Always: this site isn't asked about again, by any agent; access stays at "ask".
    const always = mcp.call('open_tab', { url: s.url('/') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    await sleep(700);
    await b.click(`${AG}.getElementById('always')`);
    assert.equal((await always).error, null);
    assert.equal((await mcp.call('open_tab', { url: s.url('/form') })).error, null);
    assert.equal(await b.eval(`!!${AG}.getElementById('ask')`), false, 'not asked again');
    assert.equal(await b.eval(`app.$.tabstrip.handler_.getSettings().then((r) => r.settings.agentAccess)`), 'ask');
    const elsewhere = mcp.call('open_tab', { url: s.url('/form').replace('127.0.0.1', 'localhost') });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await elsewhere).error, /declined/, 'another site is asked about');
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }

  const off = profileWith({ agent_access: 'off', agent_access_decided: true });
  const b2 = await launch(['about:blank'], { profile: off });
  const mcp2 = bridge(off);
  try {
    await b2.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await mcp2.request('initialize', {});
    assert.match((await mcp2.call('list_tabs')).error, /not running, or AI agent access is off/);
  } finally { mcp2.close(); await b2.close(); fs.rmSync(off, { recursive: true, force: true }); }
});

// Runs `expression` in the page target whose URL starts with `prefix` (CDP), or sends `method`.
async function inPage(b, prefix, method, params) {
  const t = (await (await fetch(`${b.base}/json/list`)).json()).find((x) => x.type === 'page' && x.url.startsWith(prefix));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const reply = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method, params })); });
  ws.close();
  return reply.result;
}
const pageEval = async (b, prefix, expression) => (await inPage(b, prefix, 'Runtime.evaluate', { expression, returnByValue: true })).result.value;

test('guide: the agent highlights a step with a note (read-only access), waits for the person to do it, then clears', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'read' });
  const b = await launch([s.url('/form')], { profile });
  const mcp = bridge(profile);
  const prefix = s.url('/');
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const init = (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    for (const name of ['translate_page', 'highlight', 'wait_for_user', 'clear_highlights']) assert.ok(init.includes(name), name);
    assert.match((await mcp.call('wait_for_user', { timeout_seconds: 1 })).error, /nothing is highlighted/);

    const els = (await mcp.call('get_interactive_elements')).value;
    const input = els.find((e) => e.label === 'Your name');
    const shown = await mcp.call('highlight', { element_index: input.i, note: 'Type your name here', step: 1 });
    assert.equal(shown.error, null, 'read-only access may guide');
    assert.equal(shown.value.highlighted, 'Your name');
    assert.equal(await pageEval(b, prefix, '!!document.querySelector("meridian-guide")'), true, 'the overlay is on the page');
    // Nothing done yet.
    assert.equal((await mcp.call('wait_for_user', { timeout_seconds: 1 })).value.did, 'nothing yet');
    // The person clicks the field (a real click on the page) while the agent waits.
    const waiting = mcp.call('wait_for_user', { timeout_seconds: 20 });
    await sleep(500);
    const [x, y] = await pageEval(b, prefix, '(() => { const r = document.getElementById("name").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()');
    for (const type of ['mousePressed', 'mouseReleased']) await inPage(b, prefix, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    assert.equal((await waiting).value.did, 'clicked');
    // The next step replaces it; the page still works under the overlay.
    assert.equal((await mcp.call('highlight', { text: 'Say hello', note: 'Then press this', step: 2 })).value.marks, 1);
    assert.equal((await mcp.call('clear_highlights')).value.cleared, 1);
    assert.match((await mcp.call('wait_for_user', { timeout_seconds: 1 })).error, /nothing is highlighted/);
    assert.match((await mcp.call('highlight', { selector: '#nothing-here', note: 'x' })).error, /not found/);
  } finally {
    mcp.close(); await b.close(); s.server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

// Needs the network: Chromium's language model and Google Translate.
test('translate: the site controls translate a Georgian page to English and back; so does translate_page', async (t) => {
  try { await fetch('https://translate.googleapis.com/translate_a/l?client=chrome', { signal: AbortSignal.timeout(4000) }); } catch { return t.skip('offline'); }
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<html lang="ka"><title>გადასახადები</title><h1>გადასახადის გადახდა</h1>
      <p>ამ გვერდზე შეგიძლიათ გადაიხადოთ ქონების გადასახადი. შეიყვანეთ თქვენი პირადი ნომერი და დააჭირეთ ღილაკს.</p>
      <p>საქართველოს შემოსავლების სამსახური გთავაზობთ ელექტრონულ მომსახურებას ყველა გადამხდელისთვის.</p>
      <button>გადახდა</button></html>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/tax`;
  const profile = profileWith({ agent_access: 'read' });
  // Lets Chromium fetch its language detection model, as it does for people.
  const b = await launch([url], { profile, args: ['--disable-features=OptimizationGuideOnDeviceModel'] });
  const mcp = bridge(profile);
  const SC = 'app.$.siteControl.shadowRoot';
  const info = async () => (await b.eval(`app.$.tabstrip.handler_.getSiteInfo()`)).info;
  const translated = () => pageEval(b, url, 'document.documentElement.className.includes("translated")');
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 40 && (await info()).pageLanguage !== 'ka'; i++) await sleep(500);
    assert.equal((await info()).pageLanguage, 'ka');
    await b.click('app.$.locationIconButton');
    await b.waitFor(`app.$.siteControl.open && !!${SC}.getElementById('translateRow')`);
    assert.match(await b.eval(`${SC}.getElementById('translateRow').textContent`), /Translate to English[\s\S]*The page is in Georgian/);
    await b.click(`${SC}.getElementById('translateRow')`);
    await b.waitFor(`${SC}.getElementById('translateRow')?.textContent.includes('From Georgian')`, 20000);
    for (let i = 0; i < 40 && !(await translated()); i++) await sleep(250);
    assert.equal(await translated(), true, 'the page shows the translation');
    await b.click(`${SC}.getElementById('translateRow')`);
    await b.waitFor(`${SC}.getElementById('translateRow')?.textContent.includes('The page is in Georgian')`, 10000);
    assert.equal(await translated(), false, 'back to the original');
    await b.eval(`${SC}.getElementById('shield').dispatchEvent(new MouseEvent('mousedown', {bubbles: true}))`);

    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const r = await mcp.call('translate_page', { to: 'en' });
    assert.equal(r.error, null);
    assert.deepEqual(r.value, { translated_to: 'en', from: 'ka' });
    assert.match((await mcp.call('read_page')).value.text, /tax/i, 'the agent reads it in English');
    assert.deepEqual((await mcp.call('translate_page', { original: true })).value, { shown: 'original' });
  } finally {
    mcp.close(); await b.close(); server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

// A background tab Chromium froze (as it does to save power) answered an agent only once the person
// looked at it, and meanwhile every other tool waited too: wait_for, then search_tabs, hung for 15
// minutes (a report from the promotion session, 19.11.2026, on x.com). Now the agent's tab is woken
// and kept awake, a page that doesn't answer is an error after 20 s, and calls don't wait in line.
test('a frozen background tab answers the agent; a page that never answers is an error; other tools don’t wait', async () => {
  const s = await site();
  // Another site (another renderer) whose page locks up its main thread.
  const busy = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Busy</title><p id=x>x</p><script>setTimeout(() => { for (;;) {} }, 300)</script>'); });
  await new Promise((r) => busy.listen(0, '127.0.0.1', r));
  const profile = profileWith({ agent_access: 'full' });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    // A tab in the background, then frozen the way Chromium freezes one.
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`!!document.getElementById('name')`);
    await page.cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await sleep(300);
    const t0 = Date.now();
    const found = await mcp.call('wait_for', { tab_id, selector: '#name', timeout_ms: 10000 });
    assert.deepEqual(found.value, { found: true }, `the frozen tab answered: ${JSON.stringify(found)}`);
    assert.ok(Date.now() - t0 < 8000, `in ${Date.now() - t0} ms`);

    // A page that never answers: an error after 20 s, and meanwhile other tools answer at once.
    const stuck = (await mcp.call('open_tab', { url: `http://localhost:${busy.address().port}/` })).value;
    await sleep(1500);
    const t1 = Date.now();
    const reading = mcp.call('read_page', { tab_id: stuck.tab_id });
    await sleep(300);
    const t2 = Date.now();
    const list = await mcp.call('search_tabs', { query: 'Form' });
    assert.ok(!list.error, list.error);
    assert.ok(Date.now() - t2 < 3000, `search_tabs didn't wait for read_page: ${Date.now() - t2} ms`);
    const read = await reading;
    assert.match(read.error || '', /didn't answer within 20 seconds/, JSON.stringify(read).slice(0, 300));
    assert.ok(Date.now() - t1 < 30000, `read_page gave up in ${Date.now() - t1} ms`);
  } finally { mcp.close(); await b.close(); s.server.close(); busy.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// A covered or minimized window: the tab the agent works in is drawn and "visible" to its page
// (screenshots, lists that draw on scroll, date pickers); some time after its last call, hidden again.
test('the agent\'s tab in a minimized window is visible and drawn while the agent works in it', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/')], { profile, args: ['--meridian-test-agent-awake-seconds=6'] });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`!!document.getElementById('name')`);
    // The window minimized.
    const { windowId } = await page.cdp.send('Browser.getWindowForTarget');
    await page.cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
    await sleep(1500);
    const js = async (code) => { const r = await mcp.call('run_javascript', { tab_id, code }); assert.ok(!r.error, r.error); return r.value; };
    assert.equal(await js('document.visibilityState'), 'visible');
    const frames = await js('return await new Promise((r) => { let n = 0; const f = () => (++n < 5 ? requestAnimationFrame(f) : r(n)); requestAnimationFrame(f); setTimeout(() => r(n), 3000); })');
    assert.equal(frames, 5, 'requestAnimationFrame ticks');
    // A screenshot of it: one frame of a video capture (as Chrome's tab previews). Only with a real
    // screen: in background mode (windows see-through) nothing draws a tab that isn't shown.
    if (FOREGROUND) {
      const shot = await mcp.call('screenshot', { tab_id });
      assert.ok(!shot.error, `the screenshot: ${shot.error}`);
    }
    // After the agent stops: hidden again.
    await page.waitFor(`document.visibilityState === 'hidden'`, 20000);
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// A background tab the agent is working in reads as visible to its page, but isn't on the screen:
// its screenshot is still a frame of that tab (it used to fail with "couldn't capture the tab").
test('a screenshot of a background tab the agent has just worked in', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full', agent_allow_js: true });
  const b = await launch([s.url('/')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    const r = await mcp.call('run_javascript', { tab_id, code: 'await new Promise((r) => setTimeout(r, 800)); return document.visibilityState' });
    assert.equal(r.value, 'visible');
    const shot = await mcp.call('screenshot', { tab_id });
    assert.ok(!shot.error, `the screenshot: ${shot.error}`);
    assert.ok(shot.image?.data?.length > 1000, 'a real picture');
  } finally { mcp.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// The page's own dialogs: an agent sees them (list_tabs pending_dialog), gets an error at once from
// a tab whose page waits for one (it used to hang), and answers them with handle_dialog: alert,
// confirm (OK / Cancel), prompt (with its text), "Leave site?" (stay / leave), and one in a tab in
// the background (a report from the promotion session, 19.11.2026).
test('page dialogs: pending_dialog in list_tabs, an error instead of a hang, handle_dialog answers each', async () => {
  const pages = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    if (req.url === '/dialogs') res.end('<title>Dialogs</title><textarea id=t></textarea><script>addEventListener("beforeunload", (e) => { if (document.getElementById("t").value) { e.preventDefault(); e.returnValue = ""; } });</script>');
    else res.end('<title>Elsewhere</title><p>Elsewhere</p>');
  });
  await new Promise((r) => pages.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${pages.address().port}${p}`;
  const profile = profileWith({ agent_access: 'full' });
  const b = await launch([url('/dialogs')], { profile });
  const mcp = bridge(profile);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    const page = await b.page(url('/dialogs'));
    const tabs = async () => (await mcp.call('list_tabs')).value;
    const tabId = (await tabs()).find((t) => t.url === url('/dialogs')).id;
    const dialogOf = async () => (await tabs()).find((t) => t.id === tabId)?.pending_dialog;
    const waitDialog = async (type) => { for (let i = 0; i < 40; i++) { const d = await dialogOf(); if (d?.type === type) return d; await sleep(150); } throw new Error(`no ${type} dialog`); };
    // The page opens one (from a timer, as pages do).
    const open = (js) => page.cdp.send('Runtime.evaluate', { expression: `setTimeout(() => { ${js} }, 0); 1` });
    const title = () => page.eval('document.title');

    // alert: seen, and the tab answers nothing else meanwhile: an error at once, not a hang.
    await open(`alert('Saved!'); document.title = 'after alert'`);
    const alert = await waitDialog('alert');
    assert.equal(alert.message, 'Saved!');
    assert.deepEqual(alert.buttons, ['OK (accept)']);
    const t0 = Date.now();
    const blocked = await mcp.call('read_page', { tab_id: tabId });
    assert.match(blocked.error || '', /open alert dialog: "Saved!".*handle_dialog/);
    assert.ok(Date.now() - t0 < 3000, `at once: ${Date.now() - t0} ms`);
    assert.deepEqual((await mcp.call('handle_dialog', { tab_id: tabId, action: 'accept' })).value, { handled: true, type: 'alert', accepted: true });
    await page.waitFor(`document.title === 'after alert'`);
    assert.equal(await dialogOf(), undefined);

    // confirm: Cancel, then OK.
    await open(`document.title = 'confirm:' + confirm('Delete it?')`);
    assert.equal((await waitDialog('confirm')).message, 'Delete it?');
    await mcp.call('handle_dialog', { tab_id: tabId, action: 'dismiss' });
    await page.waitFor(`document.title === 'confirm:false'`);
    await open(`document.title = 'confirm:' + confirm('Delete it?')`);
    await waitDialog('confirm');
    await mcp.call('handle_dialog', { tab_id: tabId, action: 'accept' });
    await page.waitFor(`document.title === 'confirm:true'`);

    // prompt: with the agent's text.
    await open(`document.title = 'prompt:' + prompt('Your name?', 'Anon')`);
    const p = await waitDialog('prompt');
    assert.equal(p.default_text, 'Anon');
    assert.equal((await mcp.call('handle_dialog', { tab_id: tabId, action: 'accept', prompt_text: 'Ada' })).value.text, 'Ada');
    await page.waitFor(`document.title === 'prompt:Ada'`);

    // "Leave site?": unsaved text (typed by a person, so the page may ask), then the agent navigates.
    await page.eval(`document.getElementById('t').focus(), true`);
    await page.cdp.send('Input.insertText', { text: 'a draft' });
    const going = mcp.call('navigate', { tab_id: tabId, url: url('/elsewhere') });
    const leave = await waitDialog('beforeunload');
    assert.deepEqual(leave.buttons, ['Leave (accept)', 'Cancel (dismiss)']);
    await mcp.call('handle_dialog', { tab_id: tabId, action: 'dismiss' });
    await going;
    await sleep(500);
    assert.equal((await tabs()).find((t) => t.id === tabId).url, url('/dialogs'), 'stayed');
    const again = mcp.call('navigate', { tab_id: tabId, url: url('/elsewhere') });
    await waitDialog('beforeunload');
    await mcp.call('handle_dialog', { tab_id: tabId, action: 'accept' });
    await again;
    for (let i = 0; i < 40 && (await tabs()).find((t) => t.id === tabId).url !== url('/elsewhere'); i++) await sleep(150);
    assert.equal((await tabs()).find((t) => t.id === tabId).url, url('/elsewhere'), 'left');

    // In a tab in the background: the dialog waits there; the agent answers it all the same.
    const front = (await mcp.call('open_tab', { url: url('/front'), activate: true })).value;
    assert.ok(front.tab_id);
    await page.cdp.send('Runtime.evaluate', { expression: `setTimeout(() => { document.title = 'bg:' + prompt('Code?', '1234') }, 0); 1` });
    await waitDialog('prompt');
    assert.equal((await mcp.call('handle_dialog', { tab_id: tabId, action: 'accept' })).value.text, '1234');
    await page.waitFor(`document.title === 'bg:1234'`);
    // No dialog: said so.
    assert.match((await mcp.call('handle_dialog', { tab_id: tabId, action: 'accept' })).error || '', /no open dialog/);
  } finally { mcp.close(); await b.close(); pages.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// A connected agent before the person decided: one question in the browser, no trip to Settings.
test('an agent connected earlier asks once: Allow means it asks before each action, its call goes through; Deny closes the door', async () => {
  const allowed = profileWith({});
  const b = await launch(['about:blank'], { profile: allowed });
  const mcp = bridge(allowed);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(allowed, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp.request('initialize', { clientInfo: { name: 'Claude Desktop' } });
    const first = mcp.call('list_tabs');
    const second = mcp.call('list_tabs');
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    assert.match(await b.eval(`${AG}.querySelector('#ask .summary').textContent`), /before it acts on\s+each new site[\s\S]*signed in[\s\S]*can't verify/);
    await sleep(700);
    await b.click(`${AG}.getElementById('allow')`);
    assert.equal((await first).error, null);
    assert.equal((await second).error, null, 'one question for both calls');
    await b.waitFor(`app.$.tabstrip.handler_.getSettings().then((r) => r.settings.agentAccess === 'ask')`);
    assert.equal((await mcp.call('list_tabs')).error, null);
    assert.equal(await b.eval(`!!${AG}.getElementById('ask')`), false, 'reading needs no question');
    // A change is still put to the person.
    const change = mcp.call('open_tab', { url: 'about:blank' });
    await b.waitFor(`!!${AG}.getElementById('ask')`);
    await sleep(700);
    await b.click(`${AG}.getElementById('deny')`);
    assert.match((await change).error, /declined/);
  } finally { mcp.close(); await b.close(); fs.rmSync(allowed, { recursive: true, force: true }); }

  const denied = profileWith({});
  const b2 = await launch(['about:blank'], { profile: denied });
  const mcp2 = bridge(denied);
  try {
    await b2.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(path.join(denied, 'Meridian Agent.json')); i++) await sleep(100);
    await mcp2.request('initialize', {});
    const call = mcp2.call('list_tabs');
    await b2.waitFor(`!!${AG}.getElementById('ask')`);
    await sleep(700);
    await b2.click(`${AG}.getElementById('deny')`);
    assert.match((await call).error, /declined/);
    for (let i = 0; i < 60 && fs.existsSync(path.join(denied, 'Meridian Agent.json')); i++) await sleep(100);
    assert.equal(fs.existsSync(path.join(denied, 'Meridian Agent.json')), false, 'nothing listens after a no');
    assert.equal(await b2.eval(`app.$.tabstrip.handler_.getSettings().then((r) => r.settings.agentAccess)`), 'off');
  } finally { mcp2.close(); await b2.close(); fs.rmSync(denied, { recursive: true, force: true }); }
});

test('a space with its own profile doesn\'t take over the agent: Settings of the browser decide', async () => {
  const s = await site();
  const profile = profileWith({ agent_access: 'full', agent_access_decided: true, agent_allow_js: true });
  const b = await launch([s.url('/form')], { profile });
  const T = 'app.$.tabstrip';
  const info = path.join(profile, 'Meridian Agent.json');
  let mcp;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    for (let i = 0; i < 50 && !fs.existsSync(info); i++) await sleep(100);
    const first = JSON.parse(fs.readFileSync(info, 'utf8')).socket;
    const { profileId } = await b.eval(`${T}.handler_.addProfile('Work')`);
    const { spaceId } = await b.eval(`${T}.handler_.createSpace('Client', '', '', '')`);
    await b.eval(`${T}.handler_.setSpaceProfile(${JSON.stringify(spaceId)}, ${JSON.stringify(profileId)})`);
    await b.eval(`${T}.handler_.activateSpace(${JSON.stringify(spaceId)})`);
    await b.waitFor(`${T}.state_.activeSpaceId === ${JSON.stringify(spaceId)}`);
    await b.eval(`${T}.openUrl(${JSON.stringify(s.url('/form?work'))})`);
    await b.page(s.url('/form?work'));
    await sleep(500);
    assert.equal(JSON.parse(fs.readFileSync(info, 'utf8')).socket, first, 'the same agent server');

    mcp = bridge(profile);
    await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
    assert.equal((await mcp.call('run_javascript', { code: '1 + 1' })).value, 2);

    // Turned off from a window showing that space: nothing listens any more.
    await b.eval(`${T}.handler_.getSettings().then((r) => ${T}.handler_.setSettings({ ...r.settings, agentAccess: 'off' }))`);
    for (let i = 0; i < 60 && fs.existsSync(info); i++) await sleep(100);
    assert.equal(fs.existsSync(info), false, 'nothing listens after Off');
  } finally { mcp?.close(); await b.close(); s.server.close(); fs.rmSync(profile, { recursive: true, force: true }); }
});

// A profile folder longer than a unix socket path may be (tests' temp folders, a long TMPDIR):
// the bridge used to say "Meridian is not running". The socket now goes in a short private folder.
test('a long profile path: the socket is short and private, and the bridge connects', { skip: process.platform === 'win32' }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const profile = path.join(base, 'a-profile-folder-with-a-really-long-name-'.repeat(3));
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { agent_access: 'full' } }));
  assert.ok(profile.length > 120);
  const b = await launch(['about:blank'], { profile });
  const mcp = bridge(profile);
  try {
    const endpoint = path.join(profile, 'Meridian Agent.json');
    for (let i = 0; i < 50 && !fs.existsSync(endpoint); i++) await sleep(100);
    const socket = JSON.parse(fs.readFileSync(endpoint, 'utf8')).socket;
    assert.ok(socket.length < 100, socket);
    assert.equal(fs.statSync(path.dirname(socket)).mode & 0o777, 0o700, 'its folder is private');
    assert.equal(fs.statSync(path.dirname(socket)).uid, process.getuid());
    await mcp.request('initialize', { clientInfo: { name: 'long-path' } });
    const tabs = await mcp.call('list_tabs');
    assert.equal(tabs.error, null, 'the bridge reached Meridian');
  } finally { mcp.close(); await b.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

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
