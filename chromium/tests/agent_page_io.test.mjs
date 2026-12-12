// Agents over MCP: a page dialog that comes during a navigation or an upload doesn't hang the tool
// (its receipt names it); list_downloads says where a download went and when it finished;
// page_fetch reads the page's own site as the page would (signed in), GET/HEAD only, nothing
// elsewhere, cut at max_bytes, refused at read-only.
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

const PAGES = {
  '/alerting': `<title>Alerting</title><script>alert('Hello on load')</script>`,
  '/leaving': `<title>Leaving</title><button id=b>Touch</button><script>addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = ''; })</script>`,
  '/upload': `<title>Upload</title><label>Photo <input type=file id=f onchange="alert('Got ' + this.files[0].name)"></label>`,
  '/files': `<title>Files</title><a id=quick href="/report.txt">Report</a> <a id=slow href="/slow.bin">Slow</a><script>document.cookie = 'sid=s3cret; path=/'</script>`,
};

function site() {
  const server = http.createServer((req, res) => {
    if (req.url === '/report.txt') {
      res.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="report.txt"' });
      return res.end('hello');
    }
    if (req.url === '/slow.bin') {
      // About 2 s for 64 KB.
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="slow.bin"', 'content-length': 65536 });
      let n = 0;
      const t = setInterval(() => { res.write(Buffer.alloc(4096, 1)); if (++n === 16) { clearInterval(t); res.end(); } }, 125);
      return;
    }
    if (req.url.startsWith('/api/me')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ cookie: req.headers.cookie || '', method: req.method }));
    }
    if (req.url === '/big') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('x'.repeat(300000));
    }
    if (req.url === '/away') {
      res.writeHead(302, { location: 'http://localhost:1/elsewhere' });
      return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(PAGES[req.url] || '<title>Home</title><p>Home</p>');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: (p) => `http://127.0.0.1:${server.address().port}${p}` })));
}

async function start(s, meridian, first = '/', args = []) {
  const profile = profileWith(meridian);
  const b = await launch([s.url(first)], { profile, args: ['--meridian-test-agent-awake-seconds=2', ...args] });
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(profile, 'Meridian Agent.json')); i++) await sleep(100);
  const mcp = bridge(profile);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1' }, capabilities: {} });
  return { b, mcp, profile, done: async () => { mcp.close(); await b.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

test('a dialog during a navigation or an upload: the tool answers at once, with it in the receipt', async () => {
  const s = await site();
  const files = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-upload-')));
  const photo = path.join(files, 'photo.png');
  fs.writeFileSync(photo, Buffer.alloc(100, 7));
  const { mcp, done } = await start(s, { agent_access: 'full', agent_uploads: 'always' });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/') })).value;
    // An alert as the page loads.
    let t0 = Date.now();
    let r = await mcp.call('navigate', { tab_id, url: s.url('/alerting') });
    assert.ok(!r.error, r.error);
    assert.ok(Date.now() - t0 < 10000, `answered in ${Date.now() - t0} ms`);
    assert.deepEqual([r.value.receipt?.dialog?.type, r.value.receipt?.dialog?.message], ['alert', 'Hello on load'], JSON.stringify(r.value));
    assert.ok(!(await mcp.call('handle_dialog', { tab_id, action: 'accept' })).error);

    // "Leave site?" when navigating away (the page had a real click first, as Chromium requires).
    r = await mcp.call('navigate', { tab_id, url: s.url('/leaving') });
    assert.ok(!r.error, r.error);
    assert.ok(!(await mcp.call('click', { tab_id, selector: '#b' })).error);
    t0 = Date.now();
    r = await mcp.call('navigate', { tab_id, url: s.url('/') });
    assert.ok(!r.error, r.error);
    assert.ok(Date.now() - t0 < 10000, `answered in ${Date.now() - t0} ms`);
    assert.equal(r.value.receipt?.dialog?.type, 'beforeunload', JSON.stringify(r.value));
    assert.ok(!(await mcp.call('handle_dialog', { tab_id, action: 'accept' })).error);

    // An upload whose page alerts when the file arrives.
    r = await mcp.call('navigate', { tab_id, url: s.url('/upload') });
    assert.ok(!r.error, r.error);
    t0 = Date.now();
    r = await mcp.call('upload_file', { tab_id, path: photo, selector: '#f' });
    assert.ok(!r.error, r.error);
    assert.ok(Date.now() - t0 < 15000, `answered in ${Date.now() - t0} ms`);
    assert.equal(r.value.uploaded, 'photo.png');
    assert.deepEqual([r.value.receipt?.dialog?.type, r.value.receipt?.dialog?.message], ['alert', 'Got photo.png'], JSON.stringify(r.value));
    assert.ok(!(await mcp.call('handle_dialog', { tab_id, action: 'accept' })).error);
  } finally { await done(); s.server.close(); fs.rmSync(files, { recursive: true, force: true }); }
});

test('list_downloads: where each download went and when it finished, waiting for one in progress', async () => {
  const s = await site();
  const { mcp, profile, done } = await start(s, { agent_access: 'full' });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/files') })).value;
    assert.ok(!(await mcp.call('click', { tab_id, selector: '#quick' })).error);
    let r = await mcp.call('list_downloads', { wait_seconds: 10 });
    assert.ok(!r.error, r.error);
    const quick = r.value.downloads.find((d) => d.name === 'report.txt');
    assert.ok(quick, JSON.stringify(r.value));
    assert.equal(quick.state, 'complete');
    assert.equal(quick.path, path.join(fs.realpathSync(profile), 'downloads', 'report.txt'));
    assert.ok(quick.finished && !Number.isNaN(Date.parse(quick.finished)), JSON.stringify(quick));
    assert.ok(fs.existsSync(quick.path));

    assert.ok(!(await mcp.call('click', { tab_id, selector: '#slow' })).error);
    await sleep(300);
    r = await mcp.call('list_downloads', {});
    const slow = r.value.downloads.find((d) => d.name === 'slow.bin' || (d.url || '').endsWith('/slow.bin'));
    assert.ok(slow, JSON.stringify(r.value));
    assert.equal(slow.state, 'in_progress', JSON.stringify(slow));
    r = await mcp.call('list_downloads', { wait_seconds: 20 });
    const finished = r.value.downloads.find((d) => d.id === slow.id);
    assert.equal(finished.state, 'complete', JSON.stringify(r.value));
    assert.equal(finished.received_bytes, 65536);
    assert.equal(r.value.downloads[0].id, slow.id, 'newest first');
  } finally { await done(); s.server.close(); }
});

test('page_fetch: the page\'s own site with its cookies, read-only methods, a size limit', async () => {
  const s = await site();
  const { mcp, done } = await start(s, { agent_access: 'full' });
  try {
    const { tab_id } = (await mcp.call('open_tab', { url: s.url('/files') })).value;
    await sleep(300);
    let r = await mcp.call('page_fetch', { tab_id, url: '/api/me' });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.status, 200);
    assert.match(r.value.content_type, /json/);
    assert.equal(JSON.parse(r.value.body).cookie, 'sid=s3cret', 'sent with the page\'s cookies');
    r = await mcp.call('page_fetch', { tab_id, url: s.url('/api/me'), method: 'HEAD' });
    assert.ok(!r.error, r.error);
    assert.equal(r.value.body, undefined);
    r = await mcp.call('page_fetch', { tab_id, url: '/big', max_bytes: 1000 });
    assert.equal(r.value.body.length, 1000);
    assert.equal(r.value.truncated, true);
    assert.match((await mcp.call('page_fetch', { tab_id, url: '/api/me', method: 'POST' })).error || '', /GET or HEAD/);
    assert.match((await mcp.call('page_fetch', { tab_id, url: 'http://localhost:1/x' })).error || '', /own site/);
    assert.ok((await mcp.call('page_fetch', { tab_id, url: '/away' })).error, 'a redirect to another site fails');
  } finally { await done(); s.server.close(); }
});

test('page_fetch is refused at read-only access', async () => {
  const s = await site();
  const { mcp, done } = await start(s, { agent_access: 'read' }, '/files');
  try {
    const tab_id = (await mcp.call('list_tabs')).value.find((t) => t.url === s.url('/files')).id;
    assert.match((await mcp.call('page_fetch', { tab_id, url: '/api/me' })).error || '', /read-only/);
  } finally { await done(); s.server.close(); }
});
