// `yarn serve` (site/serve.mjs): serves the built site, rebuilds it when a source changes and tells
// the open pages to reload. Temp folders and a made-up build here; package_scripts.test.mjs runs the
// real script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { LIVE, SNIPPET, createServer, main, portOf, run, snapshot } from '../../../site/serve.mjs';

const tmp = (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'serve-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const put = (dir, name, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};
const until = async (what, check) => {
  for (const end = Date.now() + 10_000; ;) {
    const v = await check();
    if (v) return v;
    assert.ok(Date.now() < end, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

async function listening(t, root) {
  const site = createServer(root);
  await new Promise((r) => site.server.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  return { site, at: `http://127.0.0.1:${site.server.address().port}` };
}

// An open page's live connection: everything the server has sent on it so far.
async function live(t, at) {
  const ctl = new AbortController();
  t.after(() => ctl.abort());
  const res = await fetch(at + LIVE, { signal: ctl.signal });
  const got = { res, text: '', closed: false, stop: () => ctl.abort() };
  (async () => {
    try { for await (const chunk of res.body) got.text += Buffer.from(chunk); } catch {}
    got.closed = true;
  })();
  return got;
}

test('portOf: $PORT, or 8000', () => {
  assert.equal(portOf({ PORT: '8123' }), 8123);
  assert.equal(portOf({}), 8000);
});

test('run: resolves when the command succeeds, in the given folder', async (t) => {
  const dir = tmp(t);
  await run(process.execPath, ['-e', 'require("fs").writeFileSync("made", "")'], dir);
  assert.ok(fs.existsSync(path.join(dir, 'made')));
});

test('run: a failed command rejects with what it printed', async (t) => {
  await assert.rejects(run(process.execPath, ['-e', 'console.error("no such guide"); process.exit(1)'], tmp(t)), /^Error: no such guide$/);
});

test('run: a command that cannot start rejects with the reason', async (t) => {
  await assert.rejects(run(path.join(tmp(t), 'missing'), [], os.tmpdir()), /ENOENT/);
});

test('snapshot: changes when a file is edited, added or removed', (t) => {
  const a = tmp(t), b = tmp(t);
  put(a, 'pages/index.html', 'one');
  put(b, 'x.css', 'x');
  const first = snapshot([a, b]);
  assert.equal(snapshot([a, b]), first);
  put(a, 'pages/index.html', 'three');
  const edited = snapshot([a, b]);
  assert.notEqual(edited, first);
  put(b, 'new.css', '');
  const added = snapshot([a, b]);
  assert.notEqual(added, edited);
  fs.rmSync(path.join(b, 'x.css'));
  assert.notEqual(snapshot([a, b]), added);
});

test('snapshot: an edit that keeps the size still counts', (t) => {
  const a = tmp(t);
  put(a, 'a.html', 'one');
  const first = snapshot([a]);
  put(a, 'a.html', 'two');
  fs.utimesSync(path.join(a, 'a.html'), new Date(), new Date(Date.now() + 5000));
  assert.notEqual(snapshot([a]), first);
});

test('snapshot: Python caches and dotfiles are not sources', (t) => {
  const a = tmp(t);
  put(a, 'build.py', '');
  const first = snapshot([a]);
  put(a, '__pycache__/build.pyc', '');
  put(a, '.DS_Store', '');
  put(a, 'lab/.swp', '');
  assert.equal(snapshot([a]), first);
});

test('server: a page is served with the reload script added, and never cached', async (t) => {
  const root = tmp(t);
  put(root, 'index.html', '<!doctype html><title>Home</title><body>hi</body>');
  const { at } = await listening(t, root);
  const res = await fetch(at + '/?utm=1');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(await res.text(), '<!doctype html><title>Home</title><body>hi</body>' + SNIPPET);
  // the file itself is left alone
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), '<!doctype html><title>Home</title><body>hi</body>');
});

test('server: other files are served as they are, with their type', async (t) => {
  const root = tmp(t);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 254]);
  put(root, 'img/a b.png', png);
  put(root, 'site.css', 'body{}');
  put(root, 'install.sh', 'echo hi');
  const { at } = await listening(t, root);
  let res = await fetch(at + '/img/a%20b.png');
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), png);
  res = await fetch(at + '/site.css');
  assert.match(res.headers.get('content-type'), /^text\/css/);
  assert.equal(await res.text(), 'body{}');
  res = await fetch(at + '/install.sh');
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.equal(await res.text(), 'echo hi');
});

test('server: a folder serves its index.html, and is redirected to its slash first', async (t) => {
  const root = tmp(t);
  put(root, 'windows/index.html', 'guide');
  put(root, 'empty/x.txt', '');
  const { at } = await listening(t, root);
  let res = await fetch(at + '/windows', { redirect: 'manual' });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/windows/');
  res = await fetch(at + '/windows/');
  assert.equal(await res.text(), 'guide' + SNIPPET);
  assert.equal((await fetch(at + '/empty/')).status, 404);
});

test('server: what is not there, outside the root or not a path is refused', async (t) => {
  const dir = tmp(t), root = path.join(dir, 'docs');
  put(root, 'index.html', 'home');
  put(dir, 'secret.txt', 'secret');
  put(dir, 'docs-private/x.txt', 'secret');
  const { at } = await listening(t, root);
  assert.equal((await fetch(at + '/nope.html')).status, 404);
  for (const p of ['/%2f..%2fsecret.txt', '/..%2fdocs-private/x.txt']) {
    const res = await fetch(at + p);
    assert.equal(res.status, 404, p);
    assert.doesNotMatch(await res.text(), /secret/);
  }
  assert.equal((await fetch(at + '/%zz')).status, 400);
});

test('server: a path the file system refuses is answered, and the server keeps running', async (t) => {
  const root = tmp(t);
  put(root, 'index.html', 'home');
  const { at } = await listening(t, root);
  // a NUL in a path makes fs throw
  assert.equal((await fetch(at + '/a%00b')).status, 404);
  assert.equal(await (await fetch(at + '/')).text(), 'home' + SNIPPET);
});

test('server: the redirect to a folder\'s slash stays on this server', async (t) => {
  const root = tmp(t);
  put(root, 'windows/index.html', 'guide');
  const { at } = await listening(t, root);
  // "//windows/" as a Location is another host called "windows"
  for (const p of ['/%2Fwindows', '/%2F%2Fwindows', '/%5Cwindows']) {
    const res = await fetch(at + p, { redirect: 'manual' });
    if (res.status === 404) continue;
    assert.equal(res.status, 301, p);
    assert.equal(res.headers.get('location'), '/windows/', p);
  }
  const res = await fetch(at + '/%2Fwindows', { redirect: 'manual' });
  assert.equal(res.status, 301);
});

test('server: reload() reaches every open page, and a closed one is forgotten', async (t) => {
  const root = tmp(t);
  const { site, at } = await listening(t, root);
  const one = await live(t, at), two = await live(t, at);
  assert.match(one.res.headers.get('content-type'), /^text\/event-stream/);
  await until('both pages to be connected', () => site.clients.size === 2);
  site.reload();
  await until('the reload to arrive', () => one.text.includes('event: reload\n') && two.text.includes('event: reload\n'));
  one.stop();
  await until('the closed page to be dropped', () => site.clients.size === 1);
  site.reload();
  await until('the second reload', () => two.text.split('event: reload\n').length === 3);
});

test('server: close() ends the open pages\' connections and stops listening', async (t) => {
  const { site, at } = await listening(t, tmp(t));
  const page = await live(t, at);
  await until('the page to be connected', () => site.clients.size === 1);
  const { port } = site.server.address();
  await site.close();
  await until('the connection to end', () => page.closed);
  await new Promise((done) => net.connect(port, '127.0.0.1').on('error', done).on('connect', () => assert.fail('still listening')));
});

// main() over temp folders: `build` copies src/page.html to out/index.html, as the real build makes
// docs/ from site/.
async function started(t, { build, slow = 0 } = {}) {
  const dir = tmp(t), src = path.join(dir, 'src'), out = path.join(dir, 'out');
  put(src, 'page.html', 'v1');
  const logs = [], builds = [];
  const copy = async () => {
    builds.push(fs.readFileSync(path.join(src, 'page.html'), 'utf8'));
    if (slow) await new Promise((r) => setTimeout(r, slow));
    put(out, 'index.html', builds.at(-1));
  };
  const site = await main({ port: 0, root: out, watch: [src], build: build ? () => build(copy) : copy, every: 15, log: (m) => logs.push(m) });
  t.after(() => site.close());
  const at = `http://127.0.0.1:${site.server.address().port}`;
  const page = await live(t, at);
  await until('the page to be connected', () => site.clients.size === 1);
  return { src, out, logs, builds, site, at, page };
}

test('main: builds first, then serves what was built', async (t) => {
  const { at, builds, page } = await started(t);
  assert.deepEqual(builds, ['v1']);
  assert.equal(await (await fetch(at + '/')).text(), 'v1' + SNIPPET);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(builds, ['v1'], 'nothing changed, nothing rebuilt');
  assert.doesNotMatch(page.text, /reload/);
});

test('main: a changed source is rebuilt, then the open page is told to reload', async (t) => {
  const { src, at, builds, page, logs } = await started(t);
  put(src, 'page.html', 'version 2');
  await until('the reload', () => page.text.includes('event: reload\n'));
  assert.deepEqual(builds, ['v1', 'version 2']);
  assert.equal(await (await fetch(at + '/')).text(), 'version 2' + SNIPPET);
  assert.match(logs.join('\n'), /Rebuilt/);
  // once per change: the build's own output does not set it off again
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(page.text.split('event: reload\n').length, 2);
  assert.equal(builds.length, 2);
});

test('main: a change while a build runs waits for it, and is built after', async (t) => {
  const { src, builds, page } = await started(t, { slow: 120 });
  put(src, 'page.html', 'version 2');
  await until('the second build to start', () => builds.length === 2);
  put(src, 'page.html', 'the third one');
  await until('two reloads', () => page.text.split('event: reload\n').length === 3);
  assert.deepEqual(builds, ['v1', 'version 2', 'the third one']);
});

test('main: a file changed in the served folder itself reloads without a build', async (t) => {
  const { out, builds, page } = await started(t);
  put(out, 'privacy.html', 'by hand');
  await until('the reload', () => page.text.includes('event: reload\n'));
  assert.equal(builds.length, 1);
});

test('main: a failed build is reported, nothing reloads, and the next change is built', async (t) => {
  let fail = false;
  const { src, at, page, logs } = await started(t, { build: (copy) => (fail ? Promise.reject(new Error('guide has no title')) : copy()) });
  fail = true;
  put(src, 'page.html', 'broken!');
  await until('the failure to be reported', () => logs.some((m) => /Build failed/.test(m) && /guide has no title/.test(m)));
  assert.doesNotMatch(page.text, /reload/);
  assert.equal(await (await fetch(at + '/')).text(), 'v1' + SNIPPET);
  fail = false;
  put(src, 'page.html', 'mended');
  await until('the reload', () => page.text.includes('event: reload\n'));
  assert.equal(await (await fetch(at + '/')).text(), 'mended' + SNIPPET);
});

test('main: a watched folder that is gone for a moment is looked at again later', async (t) => {
  const { src, page, builds } = await started(t);
  fs.renameSync(src, src + '-moved');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(builds.length, 1);
  fs.renameSync(src + '-moved', src);
  put(src, 'page.html', 'back again');
  await until('the reload', () => page.text.includes('event: reload\n'));
  assert.deepEqual(builds, ['v1', 'back again']);
});

test('main: a first build that fails starts nothing', async () => {
  await assert.rejects(main({ port: 0, root: os.tmpdir(), watch: [], build: () => Promise.reject(new Error('no pages')), log() {} }), /no pages/);
});

test('main: a port already taken is an error', async (t) => {
  const { site } = await listening(t, tmp(t));
  await assert.rejects(main({ port: site.server.address().port, host: '127.0.0.1', root: os.tmpdir(), watch: [], build: async () => {}, log() {} }), /EADDRINUSE/);
});

test('main: close() stops the watching too', async (t) => {
  const { src, site, builds } = await started(t);
  await site.close();
  put(src, 'page.html', 'after the end');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(builds.length, 1);
});
