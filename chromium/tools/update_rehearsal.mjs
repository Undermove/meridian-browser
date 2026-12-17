// The real update before it's public: an installed release, as people have it, offered the files in
// dist/ by a stand-in GitHub, with the real release key and the real signature check. It stops at
// "Restart to update" (nothing is swapped or relaunched). Both ways: the delta and the whole zip.
//   MERIDIAN_APP=<a copy of the previous release>/Contents/MacOS/Meridian \
//     node chromium/tools/update_rehearsal.mjs chromium/dist <new version>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { launch, SB } from '../tests/harness.mjs';

const [dist, version] = process.argv.slice(2);
if (!version || !process.env.MERIDIAN_APP) {
  console.error('usage: MERIDIAN_APP=<previous release> update_rehearsal.mjs <dist folder> <new version>');
  process.exit(2);
}
const files = fs.readdirSync(dist);
const READY = 5, FAILED = 6;
let failed = false;
for (const whole of [false, true]) {
  const asked = [];
  const s = http.createServer((req, res) => {
    const name = path.basename(req.url);
    asked.push(name);
    const base = `http://127.0.0.1:${s.address().port}`;
    if (name === 'feed') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ tag_name: `v${version}`, html_url: `${base}/page`, body: 'Rehearsal',
        assets: files.map((f) => ({ name: f, browser_download_url: `${base}/${f}` })) }));
    }
    if (!files.includes(name)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(path.join(dist, name)).size });
    fs.createReadStream(path.join(dist, name)).pipe(res);
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const b = await launch(['about:blank'], { args: [`--meridian-update-feed=http://127.0.0.1:${s.address().port}/feed`,
    ...(whole ? ['--meridian-test-update-no-delta'] : [])] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    let st;
    for (const end = Date.now() + 240_000; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
      st = await b.eval('app.$.tabstrip.handler_.getUpdateState().then((r) => r.state)');
      if (st.status === READY || st.status === FAILED) break;
    }
    const took = asked.filter((n) => /\.(zip|delta)$/.test(n));
    // The delta run must not have fallen back to the zip.
    const ok = st.status === READY && st.version === version && took.length === 1 && took[0].endsWith(whole ? '.zip' : '.delta');
    failed ||= !ok;
    console.log(`${ok ? '✔' : '✖'} ${st.current} → ${version} by ${took.join(', then ') || 'nothing'}: ${JSON.stringify(st)}`);
  } finally { await b.close(); s.close(); }
}
process.exit(failed ? 1 : 0);
