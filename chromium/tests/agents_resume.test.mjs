// Chats of Gemini, Copilot, OpenCode, Qwen Code, Grok Build and Droid come back after Meridian restarts, as
// Claude Code's and Codex's do (workbench_restore.test.mjs): each agent is started with its own flag
// for the very session it was in, two chats of one agent keep their own, and Studio shows the
// conversation before anything new is said. They wait for the person's next message.
//
// The stand-ins write the session records the real CLIs write (the readers' fixtures), under an id of
// their own; resumed, they write nothing until they are spoken to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROMIUM = process.env.CHROMIUM_DIR || path.join(os.homedir(), 'repos/chromium');
const FIXTURES = path.join(CHROMIUM, 'src/chrome/browser/meridian/workbench/test_data/agent_sessions');
const KINDS = ['gemini', 'copilot', 'opencode', 'qwen', 'grok', 'droid'];

const FAKE = (home) => `#!/usr/bin/python3 -I
import datetime, json, os, re, sqlite3, sys, time, uuid
kind, args = os.path.basename(sys.argv[0]), sys.argv[1:]
if '--help' in args or '--version' in args:
    print('1.0.0'); sys.exit(0)
HOME, FIX, T0 = ${JSON.stringify(home)}, ${JSON.stringify(FIXTURES)}, 1795600000
cwd = os.getcwd()
with open(os.path.join(HOME, 'runs.jsonl'), 'a') as f:
    f.write(json.dumps({'kind': kind, 'args': args}) + '\\n')
resumed = next((a.split('=', 1)[1] for a in args if a.startswith('--resume=')), '')
for flag in ('--resume', '--session'):
    if flag in args:
        resumed = args[args.index(flag) + 1]
delta = time.time() + 1 - T0
utc = datetime.timezone.utc
def iso(m):
    t = datetime.datetime.strptime(m.group(0), '%Y-%m-%dT%H:%M:%S.%fZ').replace(tzinfo=utc).timestamp() + delta
    return datetime.datetime.fromtimestamp(t, utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'
def text(name, old, new):
    s = open(os.path.join(FIX, name)).read()
    s = re.sub(r'20\\d\\d-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z', iso, s)
    s = re.sub(r'\\b1795\\d{9}\\b', lambda m: str(int(m.group(0)) + int(delta * 1000)), s)
    return s.replace('/work/shop', cwd).replace(old, new)
def put(rel, s):
    p = os.path.join(HOME, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w').write(s)
def begin():
    global delta
    delta = time.time() + 1 - T0  # (after /clear: begun now, not when the process was)
    sid = str(uuid.uuid4())
    if kind == 'qwen':
        put('.qwen/projects/' + re.sub('[^A-Za-z0-9]', '-', cwd) + '/chats/' + sid + '.jsonl', text('qwen-chat.jsonl', '3819b512-ad99-4933-b33a-5bc195128845', sid))
    elif kind == 'gemini':
        put('.gemini/projects.json', json.dumps({'projects': {cwd: 'shop'}}))
        put('.gemini/tmp/shop/chats/session-' + sid[:8] + '.jsonl', text('gemini-session.jsonl', '5c536e58-898e-496b-888b-21ac2633625b', sid))
    elif kind == 'copilot':
        put('.copilot/session-state/' + sid + '/events.jsonl', text('copilot-events.jsonl', '11111111-2222-4333-8444-555555555555', sid))
    elif kind == 'opencode':
        os.makedirs(os.path.join(HOME, '.local/share/opencode'), exist_ok=True)
        db = sqlite3.connect(os.path.join(HOME, '.local/share/opencode/opencode.db'))
        db.executescript(text('opencode.sql', '\\0', ''))
        sid = db.execute('SELECT id FROM session WHERE parent_id IS NULL').fetchone()[0]
        db.commit(); db.close()
    elif kind == 'droid':
        put('.factory/sessions/' + cwd.replace('/', '-') + '/' + sid + '.jsonl', '{}\\n')
    elif kind == 'grok':
        sid = args[args.index('--session-id') + 1]
    return sid
print('RESUMED ' + resumed if resumed else 'NEW ' + begin(), flush=True)
for line in sys.stdin:
    if line.strip() == '/clear':
        print('NEW ' + begin(), flush=True)
    else:
        print('GOT ' + line.strip(), flush=True)
`;

// Windows: the same stand-in in node (node:sqlite for OpenCode), behind npm's kind.cmd wrapper. Paths
// inside JSON are written escaped, as the CLIs write them there.
const FAKE_JS = (home) => String.raw`const fs = require('fs'); const path = require('path'); const readline = require('readline'); const crypto = require('crypto');
const kind = path.basename(process.argv[1], '.js'), args = process.argv.slice(2);
if (args.includes('--help') || args.includes('--version')) { console.log('1.0.0'); process.exit(0); }
const HOME = ${JSON.stringify(home)}, FIX = ${JSON.stringify(FIXTURES)}, T0 = 1795600000;
const cwd = process.cwd();
fs.appendFileSync(path.join(HOME, 'runs.jsonl'), JSON.stringify({ kind, args }) + '\n');
let resumed = (args.find((a) => a.startsWith('--resume=')) || '').split('=').slice(1).join('=');
for (const flag of ['--resume', '--session']) if (args.includes(flag)) resumed = args[args.indexOf(flag) + 1];
let delta = Date.now() / 1000 + 1 - T0;
const iso = (m) => new Date(Date.parse(m) + delta * 1000).toISOString();
const esc = JSON.stringify(cwd).slice(1, -1);
function text(name, old, now, sql) {
  let s = fs.readFileSync(path.join(FIX, name), 'utf8');
  s = s.replace(/20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, iso);
  s = s.replace(/\b1795\d{9}\b/g, (m) => String(Number(m) + Math.floor(delta * 1000)));
  if (sql) s = s.split("'/work/shop'").join("'" + cwd + "'");
  return s.split('/work/shop').join(esc).split(old).join(now);
}
function put(rel, s) { const p = path.join(HOME, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); }
const dashed = cwd.replace(/[^A-Za-z0-9]/g, '-');
function begin() {
  delta = Date.now() / 1000 + 1 - T0;  // (after /clear: begun now, not when the process was)
  let sid = crypto.randomUUID();
  if (kind === 'qwen') put('.qwen/projects/' + dashed + '/chats/' + sid + '.jsonl', text('qwen-chat.jsonl', '3819b512-ad99-4933-b33a-5bc195128845', sid));
  else if (kind === 'gemini') {
    put('.gemini/projects.json', JSON.stringify({ projects: { [cwd]: 'shop' } }));
    put('.gemini/tmp/shop/chats/session-' + sid.slice(0, 8) + '.jsonl', text('gemini-session.jsonl', '5c536e58-898e-496b-888b-21ac2633625b', sid));
  } else if (kind === 'copilot') put('.copilot/session-state/' + sid + '/events.jsonl', text('copilot-events.jsonl', '11111111-2222-4333-8444-555555555555', sid));
  else if (kind === 'opencode') {
    fs.mkdirSync(path.join(HOME, '.local/share/opencode'), { recursive: true });
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(HOME, '.local/share/opencode/opencode.db'));
    db.exec(text('opencode.sql', '\0', '', true));
    sid = db.prepare('SELECT id FROM session WHERE parent_id IS NULL').get().id;
    db.close();
  } else if (kind === 'droid') put('.factory/sessions/' + dashed + '/' + sid + '.jsonl', '{}\n');
  else if (kind === 'grok') sid = args[args.indexOf('--session-id') + 1];
  return sid;
}
console.log(resumed ? 'RESUMED ' + resumed : 'NEW ' + begin());
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  console.log(line.trim() === '/clear' ? 'NEW ' + begin() : 'GOT ' + line.trim());
});`;
const putStandIn = (bin, k, home) => {
  if (process.platform !== 'win32') return fs.writeFileSync(path.join(bin, k), FAKE(home), { mode: 0o755 });
  fs.writeFileSync(path.join(bin, k + '.js'), FAKE_JS(home));
  fs.writeFileSync(path.join(bin, k + '.cmd'), `@"${process.execPath}" --no-warnings "%~dp0${k}.js" %*\r\n`);
};

const textOf = (i) => `(() => { const t = S.terms[${i}]; if (!t) return ''; const b = t.xterm.buffer.active; return [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join('\\n'); })()`;
const ids = `S.terms.map((t) => t.sessionId || '')`;

async function open(b) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
  let wb;
  try { wb = await b.page('chrome://workbench', 4000); } catch {
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
  }
  await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
  if (!(await wb.eval('!!S.project'))) {
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');
  }
  return wb;
}

test('Gemini, Copilot, OpenCode, Qwen Code, Grok Build and Droid chats come back after a restart, each in its own session', async () => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-ar-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-agent-home-')));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  for (const k of KINDS) putStandIn(bin, k, home);
  const args = [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-agent-home=${home}`, '--meridian-no-notify'];
  const runs = () => fs.readFileSync(path.join(home, 'runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  let b = await launch(['about:blank'], { profile, args });
  let wb;
  try {
    wb = await open(b);
    // Gemini twice: two chats in one folder never take each other's session.
    const kinds = [...KINDS, 'gemini'];
    for (const [i, k] of kinds.entries()) {
      await wb.eval(`launch('${k}').then((t) => !!t)`);
      await wb.waitFor(`/NEW \\S+/.test(${textOf(i)}) && !!S.terms[${i}].sessionId`, 20000);
      await sleep(1200);  // (records are told apart by when they began)
    }
    const said = [];
    for (const i of kinds.keys()) said.push((await wb.eval(textOf(i))).match(/NEW (\S+)/)[1]);
    assert.deepEqual(await wb.eval(ids), said, 'each chat knows its session');
    assert.equal(new Set(said).size, kinds.length);

    // /clear begins another session: that is the one that comes back.
    await wb.eval(`wb.ptyWrite(S.terms[0].id, '/clear\\r')`);
    await wb.waitFor(`S.terms[0].sessionId && S.terms[0].sessionId !== ${JSON.stringify(said[0])}`, 20000);
    said[0] = await wb.eval('S.terms[0].sessionId');
    await wb.eval(`(saveTermName(S.terms[3], 'Slow build'), true)`);
    await sleep(1500);  // the sessions are saved

    wb.close();
    await b.quit();
    const before = runs().length;
    b = await launch([], { profile, args });
    wb = await open(b);
    await wb.waitFor(`S.terms.length === ${kinds.length}`, 30000);
    for (const i of kinds.keys()) await wb.waitFor(`${textOf(i)}.includes('RESUMED ${said[i]}')`, 15000);
    assert.deepEqual(await wb.eval('S.terms.map((t) => t.kind)'), kinds, 'in their order');
    assert.equal(await wb.eval('termName(S.terms[3])'), 'Slow build');
    const again = runs().slice(before);
    const flags = { gemini: (id) => ['--resume', id], qwen: (id) => ['--resume', id], grok: (id) => ['--resume', id], droid: (id) => ['--resume', id], copilot: (id) => [`--resume=${id}`], opencode: (id) => ['--session', id] };
    for (const [i, k] of kinds.entries()) {
      const want = flags[k](said[i]);
      const run = again.find((r) => r.kind === k && JSON.stringify(r.args.slice(0, want.length)) === JSON.stringify(want));
      assert.ok(run, `${k} got ${want.join(' ')}: ${JSON.stringify(again)}`);
      assert.ok(!run.args.includes('continue') && !run.args.includes('--session-id'), 'nothing is said for the person');
    }

    // The conversation is there before anything new is said, each its own; and the ids stay.
    for (const i of [0, 1, 2, 3, 6]) {
      const r = await wb.eval(`wb.studioTranscript(S.terms[${i}].id, 0, 'tail')`);
      assert.ok(r.text.length > 100, `${kinds[i]}’s conversation is read`);
      if (kinds[i] === 'gemini') assert.ok(r.text.includes(said[i]), 'its own');
    }
    await sleep(3500);
    assert.deepEqual(await wb.eval(ids), said);

    // Branching: the agents that can.
    const n = runs().length;
    await wb.eval(`launch('opencode', { resumeId: ${JSON.stringify(said[2])}, fork: true }).then((t) => !!t)`);
    for (let i = 0; i < 50 && runs().length === n; i++) await sleep(100);
    assert.deepEqual(runs().at(-1).args.slice(0, 3), ['--session', said[2], '--fork']);
  } finally {
    try { wb?.close(); } catch {}
    await b?.close();
    for (const d of [project, home, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
