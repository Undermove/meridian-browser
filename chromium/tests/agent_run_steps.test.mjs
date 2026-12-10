// Agents over MCP: run_steps (several actions in one call, stopping at the first that fails, each
// checked as if called alone), the receipt after an action (a new tab, a page dialog, a download, a
// new URL) and wait_for's new waits (gone, url / url_regex, js), with their timeouts.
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

function profileWith(meridian) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  const downloads = path.join(dir, 'downloads');
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.mkdirSync(downloads);
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({
    meridian,
    download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true },
    savefile: { default_directory: downloads },
  }));
  return dir;
}

function bridge(profile) {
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
  const call = async (name, args = {}) => {
    const r = (await request('tools/call', { name, arguments: args })).result;
    const c = r.content[0];
    const parse = (t) => { try { return JSON.parse(t); } catch { return t; } };
    return { error: r.isError ? c.text : null, value: !r.isError ? parse(c.text) : null };
  };
  return { request, call, close: () => proc.kill() };
}

const FORM = `<title>Search</title>
<input id=q aria-label="Search">
<button id=one onclick="window.clicks = (window.clicks || 0) + 1">One</button>
<button id=two onclick="window.clicks = (window.clicks || 0) + 1">Two</button>
<a id=blank href="/other" target=_blank>Elsewhere</a>
<a id=file href="/file.txt">The file</a>
<button id=alerting onclick="setTimeout(() => alert('Saved!'), 50)">Save</button>
<div id=spinner>Loading…</div>
<script>
  document.getElementById('q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') location.href = '/results?q=' + encodeURIComponent(e.target.value);
  });
  // With ?timers: after 3 s the spinner goes, the body gets data-ready and the URL changes.
  if (location.search === '?timers') {
    setTimeout(() => document.getElementById('spinner').remove(), 3000);
    setTimeout(() => { document.body.dataset.ready = 'yes'; }, 3000);
    setTimeout(() => history.pushState({}, '', '/form/order/123'), 3000);
  }
</script>`;

function site() {
  const server = http.createServer((req, res) => {
    if (req.url === '/file.txt') {
      res.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="report.txt"' });
      return res.end('hello');
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    if (req.url.startsWith('/form')) return res.end(FORM);
    if (req.url.startsWith('/results')) return res.end('<title>Results</title><ul class=results><li>shoes</li></ul>');
    res.end('<title>Other</title><p>Other</p>');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: (p) => `http://127.0.0.1:${server.address().port}${p}` })));
}

async function start(s, meridian) {
  const profile = profileWith(meridian);
  const b = await launch([s.url('/other')], { profile, args: ['--meridian-test-agent-awake-seconds=2'] });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
  return { b, mcp, profile, done: async () => { mcp.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

// The JSON after a failed run's first line.
const detail = (error) => JSON.parse(error.slice(error.indexOf('\n') + 1));

test('run_steps: steps in order with their results; stops at the first failure and says which', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s, { agent_access: 'full' });
  try {
    const names = (await mcp.request('tools/list')).result.tools.map((t) => t.name);
    assert.ok(names.includes('run_steps'), 'run_steps is offered');
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`!!document.getElementById('q')`);

    // A failure in the middle: the step after it doesn't run.
    let r = await mcp.call('run_steps', { tab_id, steps: [
      { tool: 'click', args: { selector: '#one' } },
      { tool: 'click', args: { selector: '#nothing-here' } },
      { tool: 'click', args: { selector: '#two' } },
    ] });
    assert.match(r.error || '', /^Step 2 of 3 \(click\) failed: .+ Step 3 didn't run\./);
    const d = detail(r.error);
    assert.equal(d.failed_step, 2);
    assert.deepEqual(d.steps.map((x) => [x.tool, x.ok]), [['click', true], ['click', false]]);
    assert.ok(d.steps[0].result.clicked, JSON.stringify(d.steps[0]));
    assert.equal(await page.eval('window.clicks'), 1, 'only the first click ran');

    // Bad runs: too many steps, a tool that can't be a step, a step's bad input.
    const many = Array.from({ length: 21 }, () => ({ tool: 'scroll', args: { direction: 'down' } }));
    assert.match((await mcp.call('run_steps', { tab_id, steps: many })).error, /at most 20/);
    assert.match((await mcp.call('run_steps', { tab_id, steps: [{ tool: 'run_javascript', args: { code: '1' } }] })).error, /can't be a step/);
    assert.match((await mcp.call('run_steps', { tab_id, steps: [{ tool: 'click', args: { bogus: 1 } }] })).error, /Step 1 of 1 \(click\) failed: unknown field: bogus/);

    // The whole flow: type, Enter (to another page), wait for the URL and the results.
    r = await mcp.call('run_steps', { tab_id, steps: [
      { tool: 'type_text', args: { selector: '#q', value: 'shoes' } },
      { tool: 'press_key', args: { key: 'Enter' } },
      { tool: 'wait_for', args: { url: '/results?q=shoes' } },
      { tool: 'wait_for', args: { selector: '.results' } },
    ] });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.done, 4);
    assert.deepEqual(r.value.steps.map((x) => x.ok), [true, true, true, true]);
    assert.equal(r.value.steps[0].receipt, undefined, 'typing changed nothing else: no receipt');
    const enter = r.value.steps[1];
    assert.ok((enter.receipt?.navigated_to || enter.receipt?.loading || '').includes('/results?q=shoes'), JSON.stringify(enter));
    assert.ok(r.value.steps[2].result.url.endsWith('/results?q=shoes'));
    assert.equal(r.value.steps[3].result.found, true);
  } finally { await done(); s.server.close(); }
});

test('run_steps: every step goes through the same checks as when called alone', async () => {
  const s = await site();
  const { mcp, done } = await start(s, { agent_access: 'read' });
  try {
    const tab_id = (await mcp.call('list_tabs')).value.find((t) => t.url === s.url('/other')).id;
    // Read-only access: reading steps run, the click is refused as it would be alone.
    const r = await mcp.call('run_steps', { tab_id, steps: [
      { tool: 'wait_for', args: { text: 'Other' } },
      { tool: 'click', args: { text: 'Other' } },
    ] });
    assert.match(r.error || '', /^Step 2 of 2 \(click\) failed: Meridian's agent access is read-only/);
    assert.equal(detail(r.error).steps[0].ok, true);
    assert.match((await mcp.call('click', { tab_id, text: 'Other' })).error, /read-only/);
    // A js wait is code in the page: refused at read-only, as run_javascript is.
    assert.match((await mcp.call('wait_for', { tab_id, js: 'true' })).error, /read-only/);
  } finally { await done(); s.server.close(); }
});

test('receipt: a new tab, a page dialog and a download after a click; none when nothing happened', async () => {
  const s = await site();
  const { b, mcp, profile, done } = await start(s, { agent_access: 'full' });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form') })).value;
    const page = await b.page(s.url('/form'));
    await page.waitFor(`!!document.getElementById('q')`);

    let r = await mcp.call('click', { tab_id, selector: '#one' });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.receipt, undefined, `nothing else happened: ${JSON.stringify(r.value)}`);

    r = await mcp.call('click', { tab_id, selector: '#blank' });
    assert.ok(!r.error, r.error);
    const opened = r.value.receipt?.new_tabs?.[0];
    assert.ok(opened?.tab_id && opened.url.endsWith('/other'), JSON.stringify(r.value));
    assert.ok((await mcp.call('list_tabs')).value.some((t) => t.id === opened.tab_id), 'the new tab id is one list_tabs knows');
    await mcp.call('close_tab', { tab_id: opened.tab_id });

    r = await mcp.call('click', { tab_id, selector: '#alerting' });
    assert.ok(!r.error, r.error);
    assert.deepEqual([r.value.receipt?.dialog?.type, r.value.receipt?.dialog?.message], ['alert', 'Saved!'], JSON.stringify(r.value));
    assert.ok(!(await mcp.call('handle_dialog', { tab_id, action: 'accept' })).error);

    r = await mcp.call('click', { tab_id, selector: '#file' });
    assert.ok(!r.error, r.error);
    let downloads = r.value.receipt?.downloads;
    if (!downloads) {
      // A download can start just after the click answers: then the next action reports it.
      await sleep(500);
      downloads = (await mcp.call('run_steps', { tab_id, steps: [{ tool: 'scroll', args: { direction: 'up' } }] })).value.steps[0].receipt?.downloads;
    }
    assert.ok(downloads?.some((n) => n.includes('report')), JSON.stringify(r.value));
    for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'downloads', 'report.txt')); i++) await sleep(100);
  } finally { await done(); s.server.close(); }
});

test('wait_for: gone, url, url_regex and js, each timing out with an error that says what was still true', async () => {
  const s = await site();
  const { b, mcp, done } = await start(s, { agent_access: 'full', agent_allow_js: true });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/form?timers') })).value;
    await (await b.page(s.url('/form?timers'))).waitFor(`!!document.getElementById('q')`);
    // The page removes the spinner, sets data-ready on the body and moves to /form/order/123 after 3 s.
    let r = await mcp.call('wait_for', { tab_id, text: 'Loading', gone: true, timeout_ms: 300 });
    assert.match(r.error || '', /^Timed out after 0\.3 s: “Loading” is still on the page\./);
    r = await mcp.call('wait_for', { tab_id, url_regex: 'order/[0-9]+$', timeout_ms: 300 });
    assert.match(r.error || '', /^Timed out after 0\.3 s: the tab's URL is http.*\/form\?timers, which doesn't match order\/\[0-9\]\+\$\./);
    r = await mcp.call('wait_for', { tab_id, js: "document.body.dataset.ready === 'yes'", timeout_ms: 300 });
    assert.match(r.error || '', /^Timed out after 0\.3 s: the expression never became true\./);

    assert.deepEqual((await mcp.call('wait_for', { tab_id, selector: '#spinner', gone: true })).value, { gone: true });
    assert.deepEqual((await mcp.call('wait_for', { tab_id, js: "document.body.dataset.ready === 'yes'" })).value, { became_true: true });
    assert.ok((await mcp.call('wait_for', { tab_id, url_regex: 'order/[0-9]+$' })).value.url.endsWith('/form/order/123'));
    assert.ok((await mcp.call('wait_for', { tab_id, url: '/order/' })).value.url.endsWith('/form/order/123'));

    // Errors before waiting: nothing to wait for, two things, a bad regex, code that doesn't compile.
    assert.match((await mcp.call('wait_for', { tab_id })).error, /needs something to wait for/);
    assert.match((await mcp.call('wait_for', { tab_id, text: 'a', url: 'b' })).error, /one thing at a time/);
    assert.match((await mcp.call('wait_for', { tab_id, url_regex: '((' })).error, /valid regular expression/);
    assert.match((await mcp.call('wait_for', { tab_id, js: 'if (', timeout_ms: 5000 })).error, /syntax error/);
    assert.match((await mcp.call('wait_for', { tab_id, js: 'nope.x', timeout_ms: 300 })).error, /Last time it threw: .*nope/);
    // An element that never appears still answers found: false (as before).
    assert.deepEqual((await mcp.call('wait_for', { tab_id, selector: '#never', timeout_ms: 300 })).value, { found: false });

    const guide = (await mcp.call('meridian_guide')).value.guide;
    for (const word of ['run_steps', 'receipt', 'gone: true', 'url_regex']) assert.ok(guide.includes(word), word);
  } finally { await done(); s.server.close(); }
});
