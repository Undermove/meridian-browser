// `yarn serve`: builds docs/ from site/, serves it, and on every change rebuilds and reloads the
// pages that are open.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const LIVE = '/__live';
// Added as a page is served, never written to docs/: the golden test compares docs/ byte for byte.
export const SNIPPET = `<script>new EventSource('${LIVE}').addEventListener('reload', () => location.reload());</script>`;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

export const portOf = (env) => Number(env.PORT || 8000);

export const run = (cmd, args, cwd) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd }, (err, _out, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve()));
});

// Every file under `dirs` with its time and size: two snapshots differ when anything was edited.
export function snapshot(dirs) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      // importing build.py (the tests do) writes __pycache__ beside it
      if (e.name.startsWith('.') || e.name === '__pycache__') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      const s = fs.statSync(p);
      out.push(`${p}:${s.mtimeMs}:${s.size}`);
    }
  };
  dirs.forEach(walk);
  return out.join('\n');
}

export function createServer(root) {
  const clients = new Set();
  const refuse = (res, code, text) => { res.writeHead(code, { 'content-type': 'text/plain' }); res.end(text); };
  const server = http.createServer((req, res) => {
    let url;
    try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return refuse(res, 400, 'Bad request'); }
    if (url === LIVE) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      // headers go out with the first bytes; without them the page's EventSource never opens
      res.write(':\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    let file = path.join(root, url);
    // an encoded slash gets past URL's own handling of ".."
    if (file !== root && !file.startsWith(root + path.sep)) return refuse(res, 404, 'Not found');
    // fs throws on some paths (a NUL byte, a file that went away mid-read): an answer, not a crash
    try {
      let stat = fs.statSync(file, { throwIfNoEntry: false });
      if (stat && stat.isDirectory()) {
        // Relative links in a folder's index.html only resolve from the address with the slash. Built from
        // the folder's place under the root: the decoded address can start with "//", another host.
        if (!url.endsWith('/')) { res.writeHead(301, { location: `/${path.relative(root, file).split(path.sep).join('/')}/` }); return res.end(); }
        file = path.join(file, 'index.html');
        stat = fs.statSync(file, { throwIfNoEntry: false });
      }
      if (!stat || !stat.isFile()) return refuse(res, 404, 'Not found');
      const ext = path.extname(file), body = fs.readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(ext === '.html' ? Buffer.concat([body, Buffer.from(SNIPPET)]) : body);
    } catch {
      refuse(res, 404, 'Not found');
    }
  });
  const reload = () => clients.forEach((c) => c.write('event: reload\ndata:\n\n'));
  const close = () => new Promise((done) => {
    // close() waits for open connections, and a page's live connection never ends by itself
    clients.forEach((c) => c.end());
    server.close(done);
    server.closeAllConnections();
  });
  return { server, clients, reload, close };
}

// Builds, serves `root`, and looks every `every` ms: a change under `watch` is built and reloads the
// open pages; a change in `root` itself (the files kept there by hand) only reloads.
export async function main({ port, host, root, watch, build, every = 300, log = console.log }) {
  await build();
  const site = createServer(root);
  await new Promise((ok, fail) => site.server.once('error', fail).listen(port, host, ok));
  let src = snapshot(watch), out = snapshot([root]), busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    let nowSrc, nowOut;
    // a folder can be missing for a moment while an editor or a checkout replaces it
    try { nowSrc = snapshot(watch); nowOut = snapshot([root]); } catch { return; }
    if (nowSrc !== src) {
      // taken before the build: an edit made while it runs is seen on the next look
      src = nowSrc;
      busy = true;
      try {
        await build();
        // the build's own writes are not a change
        out = snapshot([root]);
        site.reload();
        log('Rebuilt, pages reloaded');
      } catch (e) {
        log(`Build failed:\n${e.message}`);
      }
      busy = false;
    } else if (nowOut !== out) {
      out = nowOut;
      site.reload();
    }
  }, every);
  return { ...site, close: () => { clearInterval(timer); return site.close(); } };
}

if (import.meta.main) {
  const port = portOf(process.env);
  const site = await main({ port, root: path.join(ROOT, 'docs'), watch: [path.join(ROOT, 'site')], build: () => run('python3', ['site/build.py'], ROOT) });
  console.log(`Serving the site at http://localhost:${port}/ (rebuilds and reloads on changes)`);
  // (a handler replaces the default exit, and the process then ends by itself once nothing is open)
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => site.close());
}
