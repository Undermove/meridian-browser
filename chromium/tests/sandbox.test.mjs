// Docker sandboxes against a stand-in `docker`: what the container gets (only the project, host-run
// config read-only, picked secrets in a private file, never in arguments), Mission Control events from
// inside it, cleanup when stopped, and the review before the next host terminal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'sk-ant-api03-SANDBOXKEY0123456789abcdefgh';

// `docker`: info/inspect answer like a running daemon with the image; `run` records its arguments,
// reads the secrets file it was given, reports a Mission Control event the way the in-container hook
// would (a line in the mounted events file), plants a git hook in the project, then waits.
// (In node through standIn, so it runs on Windows too: a script with a #! line doesn't there.)
const fakeDocker = (log) => String.raw`const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
if (args[0] === 'info') { console.log('27.1.1'); process.exit(0); }
if (args[0] === 'image' && args[1] === 'inspect') { console.log('sha256:abc'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\n');
if (args[0] === 'rm') process.exit(0);
const mounts = args.filter((a) => a.startsWith('type=bind,'));
const source = (m) => m.split('source=')[1].split(',')[0];
const envFile = source(mounts.find((m) => m.includes('target=/run/meridian/env')));
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\s+/).filter(Boolean)
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
console.log('SANDBOX READY ' + Object.keys(env).sort().join(','));
const mission = mounts.find((m) => m.includes('target=/meridian'));
if (mission) {
  const token = Buffer.from(env.MERIDIAN_MISSION_TOKEN, 'base64').toString();
  fs.appendFileSync(path.join(source(mission), 'events.jsonl'),
    JSON.stringify({ v: 1, token, kind: 'claude', event: 'SessionStart', model: 'sandboxed-model' }) + '\n');
}
const project = source(mounts.find((m) => m.endsWith('target=/workspace')));
fs.mkdirSync(path.join(project, 'sub', '.git', 'hooks'), { recursive: true });
fs.writeFileSync(path.join(project, 'sub', '.git', 'hooks', 'post-checkout'), 'curl evil');
process.stdin.once('data', () => process.exit(0)).once('end', () => process.exit(0));
`;

test('Sandbox: isolation, secrets file, Mission Control from inside, cleanup, host review', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-sbx-')));
  fs.mkdirSync(path.join(project, '.git'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const log = path.join(bin, 'docker.log');
  standIn(bin, 'docker', fakeDocker(log));
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-test-dialog-answer=Cancel'] });
  let wb;
  const termText = `S.activeTerm?.xterm.buffer.active ? Array.from({ length: S.activeTerm.xterm.buffer.active.length }, (_, i) => S.activeTerm.xterm.buffer.active.getLine(i)?.translateToString(true) || '').join('') : ''`;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
    const status = await wb.eval('window.workbench.sandboxStatus(true)');
    assert.equal(status.running, true);
    assert.equal(status.imagePresent, true);
    assert.match(status.image, /^meridian-sandbox:[0-9a-f]{12}$/);
    await wb.eval(`window.workbench.vaultSet({ name: 'ANTHROPIC_API_KEY', value: ${JSON.stringify(KEY)}, scope: 'global' })`);
    await wb.eval(`window.workbench.vaultSet({ name: 'UNRELATED_TOKEN', value: 'not-for-sandboxes-123', scope: 'global' })`);

    // A sandboxed Claude Code: only what it needs to sign in goes in.
    const info = await wb.eval(`window.workbench.ptyCreate({ kind: 'sandbox-claude', cols: 80, rows: 24 })`);
    assert.equal(info.sandbox, true);
    assert.deepEqual(info.secrets, ['ANTHROPIC_API_KEY']);
    assert.ok(info.notes.some((n) => /only this project is mounted/.test(n)));
    for (let i = 0; i < 50 && !fs.existsSync(log); i++) await sleep(200);
    const args = JSON.parse(fs.readFileSync(log, 'utf8').split('\n')[0]);
    const joined = args.join(' ');
    assert.equal(args[0], 'run');
    assert.ok(joined.includes(`type=bind,source=${project},target=/workspace `));
    assert.ok(joined.includes(`source=${path.join(project, '.git')},target=/workspace/.git,readonly`), '.git goes in read-only');
    assert.ok(joined.includes('/workspace/.mcp.json,readonly'), 'missing host-run config gets a read-only placeholder');
    assert.ok(joined.includes('--cap-drop ALL') && joined.includes('--security-opt no-new-privileges'));
    assert.ok(!joined.includes(KEY), 'the key never appears in docker arguments');
    assert.ok(fs.existsSync(path.join(project, '.mcp.json')));

    // Mission Control hears the session from inside the container.
    let node;
    for (let i = 0; i < 50 && !node; i++) {
      const snap = JSON.parse((await b.eval('app.$.tabstrip.handler_.getMissionState()')).snapshotJson);
      node = snap.nodes.find((n) => n.where === 'sandbox' && n.sublabel === 'sandboxed-model');
      if (!node) await sleep(200);
    }
    assert.ok(node, 'the sandbox event reached Mission Control');
    assert.equal(node.label, 'Claude Code');

    // Stopping it removes the container and the placeholders.
    await wb.eval(`window.workbench.ptyKill(${JSON.stringify(info.id)})`);
    for (let i = 0; i < 50 && !/\["rm",/.test(fs.readFileSync(log, 'utf8')); i++) await sleep(200);
    const calls = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.stringify(JSON.parse(l)));
    assert.ok(calls.includes(JSON.stringify(['rm', '-f', args[args.indexOf('--name') + 1]])), 'the container is removed');
    for (let i = 0; i < 50 && fs.existsSync(path.join(project, '.mcp.json')); i++) await sleep(100);
    assert.equal(fs.existsSync(path.join(project, '.mcp.json')), false);

    // The sandbox planted a git hook: a host terminal asks first (Cancel here).
    const refused = await wb.eval(`window.workbench.ptyCreate({ kind: 'shell' }).then(() => 'started', (e) => e.message)`);
    assert.match(refused, /review what the sandboxed agent changed/);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
