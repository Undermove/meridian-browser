// Studio: «The app is running» only while it does. The address comes from the chat's record (a dev server
// it started); the card and its buttons follow whether anything answers there now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { READ_LINES, standIn } from './stand_in.mjs';

const FAKE_CLAUDE = `const fs = require('fs'), path = require('path'), cp = require('child_process');
const args = process.argv.slice(2);
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const cwd = process.cwd();
cp.spawnSync(settings.statusLine.command, { shell: true, encoding: 'utf8', input: JSON.stringify({ session_id: 's1', session_name: 'A shop', transcript_path: path.join(cwd, 'session.jsonl'), model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, workspace: { project_dir: cwd, current_dir: cwd } }) });
process.stdout.write('READY\\n');
${READ_LINES}
readLines(() => {});
`;
const record = (url) => [
  { type: 'user', uuid: 'u1', timestamp: new Date(Date.now() - 60000).toISOString(), message: { role: 'user', content: 'Make a shop app' } },
  { type: 'assistant', uuid: 'a1', timestamp: new Date(Date.now() - 50000).toISOString(), message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run dev' } }] } },
  { type: 'user', uuid: 'u2', timestamp: new Date(Date.now() - 45000).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `  VITE ready\n  Local: ${url}` }] } },
  { type: 'assistant', uuid: 'a2', timestamp: new Date(Date.now() - 40000).toISOString(), message: { id: 'm2', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'The shop is ready.' }] } },
].map((l) => JSON.stringify(l)).join('\n') + '\n';
const serve = (port, host) => new Promise((ok, no) => { const s = http.createServer((q, r) => r.end('<title>Shop</title>')); s.once('error', no); s.listen(port, host, () => ok(s)); });
const stop = (s) => new Promise((r) => { s.closeAllConnections(); s.close(r); });

for (const host of ['127.0.0.1', '::1']) test(`the app's card is there while the app runs, and only then (${host})`, async () => {
  let server = await serve(0, host);
  const port = server.address().port;
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-app-')));
  fs.writeFileSync(path.join(project, 'session.jsonl'), record(`http://localhost:${port}/`));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench');
    await wb.waitFor(`typeof ST === 'object' && ST.on && !document.querySelector('#welcome').hidden`, 20000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    await wb.eval(`launch('claude').then((t) => { window.CHAT = t.id; return true; })`);
    await wb.eval(`stShow('studio')`);
    await wb.eval(`stOpenChat(CHAT)`);
    const card = `document.querySelector('[data-key="place-app"]')`;
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('The shop is ready.')`, 20000);
    await wb.waitFor(`${card}?.innerText.includes('localhost:${port}')`, 10000);
    assert.equal(await wb.eval(`stTask(stCurrent()).site`), `http://localhost:${port}/`);
    // Stopped: nothing says it runs, and no button opens a page that isn't there.
    await stop(server); server = null;
    await wb.waitFor(`!${card} && !stTask(stCurrent()).site`, 12000);
    assert.equal(await wb.eval(`document.querySelector('#studio').innerText.includes('The app is running')`), false);
    // Started again, at the same address.
    server = await serve(port, host);
    await wb.waitFor(`!!${card} && !!stTask(stCurrent()).site`, 12000);
  } finally {
    await b.close();
    if (server) await stop(server);
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
