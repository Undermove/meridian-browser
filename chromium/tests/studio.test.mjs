// Studio: the Workbench's Claude Code session as a chat for designers, in every build since 1.5.6
// (no flag, no setting; these tests pass no switch for it). A task typed in Studio reaches the same Claude Code terminal (with Studio's rules),
// its steps show in plain words, its permission question is a card answered with a button, only
// the files it created or changed get cards, and «Студия | Workbench» shows the same session.
// A stand-in Claude Code: nothing reaches a real AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB, NEEDS_FRAMES } from './harness.mjs';
import { standIn as makeStandIn } from './stand_in.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs its hooks like the real one (Mission Control's, then the permission hook, which blocks until
// someone answers), writes its transcript, and reads what is typed into it.
const FAKE_CLAUDE = `#!/usr/bin/python3
import json, os, subprocess, sys, time, base64
args = sys.argv
cwd = os.getcwd()
open(os.path.join(cwd, '.argv'), 'w').write(json.dumps(args[1:]))
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
tpath = os.path.join(tdir, 's1.jsonl')
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id='s1', transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    tool = f.get('tool_name', '')
    for e in settings['hooks'].get(event, []):
        if e.get('matcher', '*') != '*' and tool not in e.get('matcher', '').split('|'): continue
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
n = [0]
def line(kind, content):
    n[0] += 1
    with open(tpath, 'a') as f:
        f.write(json.dumps({'type': kind, 'uuid': 'l%d' % n[0], 'sessionId': 's1', 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'message': {'role': kind, 'content': content}}) + '\\n')
def tool(tid, name, inp, result='ok'):
    line('assistant', [{'type': 'tool_use', 'id': tid, 'name': name, 'input': inp}])
    hook('PreToolUse', tool_name=name, tool_input=inp, tool_use_id=tid)
    time.sleep(0.3)
    line('user', [{'type': 'tool_result', 'tool_use_id': tid, 'content': result}])
    hook('PostToolUse', tool_name=name, tool_input=inp, tool_use_id=tid, tool_response={})
open(tpath, 'w').close()
# A new folder: Claude Code asks whether to trust it before anything else, as 2.1.332 does: «No,
# exit» first and focused, ↓ moves to «Yes, I trust this folder», Enter picks; «No» ends it.
ask_trust = os.environ.get('STAND_IN_TRUST') or os.path.exists(os.path.join(cwd, '.ask-trust')) or os.path.exists(os.path.join(os.path.dirname(cwd), '.ask-trust'))
if ask_trust:
    # Keys one by one, not echoed (Claude Code's own terminal mode), so ↓ arrives without Enter.
    import tty
    tty.setcbreak(0)
    focus = 0
    def draw():
        print('Quick safety check: Is this a project you created or one you trust?', flush=True)
        print((' ❯ ' if focus == 0 else '   ') + 'No, exit', flush=True)
        print((' ❯ ' if focus == 1 else '   ') + 'Yes, I trust this folder', flush=True)
    draw()
    keys = []
    while True:
        got = os.read(0, 4096).decode('utf8', 'replace')
        keys.append(got)
        if '\\x1b[B' in got: focus = 1; draw()
        if '\\x1b[A' in got: focus = 0; draw()
        if '\\r' in got or '\\n' in got: break
    open(os.path.join(cwd, '.trusted'), 'w').write('yes' if focus == 1 else 'no')
    if focus == 0:
        print('Claude Code did not start because this folder is not trusted.', flush=True)
        sys.exit(1)
    print('\\x1b[2J\\x1b[H', end='', flush=True)
hook('SessionStart', model='claude-opus-5-5', source='startup')
print('READY', flush=True)
buf = ''
while '\\n' not in buf.replace('\\r', '\\n'):
    buf += os.read(0, 4096).decode('utf8', 'replace')
prompt = buf.replace('\\x1b[200~', '').replace('\\x1b[201~', '').strip()
open(os.path.join(cwd, '.prompt'), 'w').write(prompt)
hook('UserPromptSubmit', prompt=prompt)
line('user', prompt)
line('assistant', [{'type': 'text', 'text': 'Look at the brief first.'}])
tool('t1', 'Read', {'file_path': cwd + '/brief.md'})
os.makedirs(os.path.join(cwd, 'Drafts'), exist_ok=True)
png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==')
open(os.path.join(cwd, 'Drafts', 'palette.png'), 'wb').write(png)
tool('t2', 'Write', {'file_path': cwd + '/Drafts/palette.png', 'content': '…'})
# Claude Code's own permission question: Meridian's hook holds it until it is answered.
inp = {'file_path': cwd + '/Brand/colors.css', 'old_string': 'green', 'new_string': 'violet'}
line('assistant', [{'type': 'tool_use', 'id': 't3', 'name': 'Edit', 'input': inp}])
hook('PreToolUse', tool_name='Edit', tool_input=inp, tool_use_id='t3')
cmd = settings['hooks']['PermissionRequest'][0]['hooks'][0]['command']
out = subprocess.run(cmd, shell=True, input=ev('PermissionRequest', tool_name='Edit', tool_input=inp, permission_suggestions=[{'type': 'addRules', 'rules': [{'toolName': 'Edit'}], 'behavior': 'allow', 'destination': 'session'}]), text=True, capture_output=True).stdout.strip()
open(os.path.join(cwd, '.answer'), 'w').write(out)
print('ANSWER ' + out, flush=True)
line('user', [{'type': 'tool_result', 'tool_use_id': 't3', 'content': 'ok'}])
hook('PostToolUse', tool_name='Edit', tool_input=inp, tool_use_id='t3', tool_response={})
line('assistant', [{'type': 'text', 'text': 'Done: the palette is in Drafts.'}])
hook('Stop')
print('DONE', flush=True)
while True:
    time.sleep(1)
`;

// The same stand-in in JavaScript, for Windows (no Python there; stand_in.mjs runs it).
const FAKE_CLAUDE_JS = String.raw`const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const args = process.argv.slice(2);
const cwd = process.cwd();
fs.writeFileSync(path.join(cwd, '.argv'), JSON.stringify(args));
const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const tdir = path.join(cwd, '.transcripts'); fs.mkdirSync(tdir, { recursive: true });
const tpath = path.join(tdir, 's1.jsonl');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// (Through node's terminal stream: on Windows that writes Unicode, so «❯» arrives as itself.)
const say = (s) => process.stdout.write(s + '\n');
const ev = (event, f = {}) => JSON.stringify({ hook_event_name: event, session_id: 's1', transcript_path: tpath, cwd, ...f });
const run = (cmd, input) => { try { return execSync(cmd, { input, encoding: 'utf8' }); } catch (e) { return e.stdout || ''; } };
function hook(event, f = {}) {
  const tool = f.tool_name || '';
  for (const e of settings.hooks[event] || []) {
    const m = e.matcher || '*';
    if (m !== '*' && !m.split('|').includes(tool)) continue;
    for (const h of e.hooks) {
      if (h.command.includes('secret-guard --permission')) continue;
      run(h.command, ev(event, f));
    }
  }
}
let n = 0;
function line(kind, content) {
  n++;
  fs.appendFileSync(tpath, JSON.stringify({ type: kind, uuid: 'l' + n, sessionId: 's1', timestamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), message: { role: kind, content } }) + '\n');
}
function tool(tid, name, input) {
  line('assistant', [{ type: 'tool_use', id: tid, name, input }]);
  hook('PreToolUse', { tool_name: name, tool_input: input, tool_use_id: tid });
  sleep(300);
  line('user', [{ type: 'tool_result', tool_use_id: tid, content: 'ok' }]);
  hook('PostToolUse', { tool_name: name, tool_input: input, tool_use_id: tid, tool_response: {} });
}
// Keys as they come (raw, unechoed), like Claude Code's own terminal mode.
let pending = '', waiting = null;
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on('data', (d) => { pending += d.toString('utf8'); if (waiting) { const w = waiting; waiting = null; w(); } });
async function keys() { while (!pending) await new Promise((r) => (waiting = r)); const s = pending; pending = ''; return s; }
(async () => {
  fs.writeFileSync(tpath, '');
  const askTrust = process.env.STAND_IN_TRUST || fs.existsSync(path.join(cwd, '.ask-trust')) || fs.existsSync(path.join(path.dirname(cwd), '.ask-trust'));
  if (askTrust) {
    let focus = 0;
    const draw = () => { say('Quick safety check: Is this a project you created or one you trust?'); say((focus === 0 ? ' ❯ ' : '   ') + 'No, exit'); say((focus === 1 ? ' ❯ ' : '   ') + 'Yes, I trust this folder'); };
    draw();
    for (;;) {
      const got = await keys();
      if (got.includes('\x1b[B')) { focus = 1; draw(); }
      if (got.includes('\x1b[A')) { focus = 0; draw(); }
      if (got.includes('\r') || got.includes('\n')) break;
    }
    fs.writeFileSync(path.join(cwd, '.trusted'), focus === 1 ? 'yes' : 'no');
    if (focus === 0) { say('Claude Code did not start because this folder is not trusted.'); process.exit(1); }
    process.stdout.write('\x1b[2J\x1b[H');
  }
  hook('SessionStart', { model: 'claude-opus-5-5', source: 'startup' });
  say('READY');
  let buf = '';
  while (!buf.replace(/\r/g, '\n').includes('\n')) buf += await keys();
  const prompt = buf.replace(/\x1b\[200~/g, '').replace(/\x1b\[201~/g, '').trim();
  fs.writeFileSync(path.join(cwd, '.prompt'), prompt);
  hook('UserPromptSubmit', { prompt });
  line('user', prompt);
  line('assistant', [{ type: 'text', text: 'Look at the brief first.' }]);
  tool('t1', 'Read', { file_path: cwd + '/brief.md' });
  fs.mkdirSync(path.join(cwd, 'Drafts'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'Drafts', 'palette.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==', 'base64'));
  tool('t2', 'Write', { file_path: cwd + '/Drafts/palette.png', content: '…' });
  // Claude Code's own permission question: Meridian's hook holds it until it is answered.
  const inp = { file_path: cwd + '/Brand/colors.css', old_string: 'green', new_string: 'violet' };
  line('assistant', [{ type: 'tool_use', id: 't3', name: 'Edit', input: inp }]);
  hook('PreToolUse', { tool_name: 'Edit', tool_input: inp, tool_use_id: 't3' });
  const cmd = settings.hooks.PermissionRequest[0].hooks[0].command;
  const out = run(cmd, ev('PermissionRequest', { tool_name: 'Edit', tool_input: inp, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Edit' }], behavior: 'allow', destination: 'session' }] })).trim();
  fs.writeFileSync(path.join(cwd, '.answer'), out);
  say('ANSWER ' + out);
  line('user', [{ type: 'tool_result', tool_use_id: 't3', content: 'ok' }]);
  hook('PostToolUse', { tool_name: 'Edit', tool_input: inp, tool_use_id: 't3', tool_response: {} });
  line('assistant', [{ type: 'text', text: 'Done: the palette is in Drafts.' }]);
  hook('Stop');
  say('DONE');
  setInterval(() => {}, 1000);
})();
`;

async function setup(standIn = FAKE_CLAUDE) {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-studio-')));
  fs.mkdirSync(path.join(project, 'Brand'));
  fs.writeFileSync(path.join(project, 'brief.md'), '# Brief\n');
  fs.writeFileSync(path.join(project, 'Brand', 'colors.css'), ':root { --main: green; }\n');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  if (process.platform === 'win32' && standIn === FAKE_CLAUDE) makeStandIn(bin, 'claude', FAKE_CLAUDE_JS);
  else fs.writeFileSync(path.join(bin, 'claude'), standIn, { mode: 0o755 });
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  // Never the real ~/Documents/Meridian Studio.
  const studioHome = path.join(profile, 'Meridian Studio');
  return { project, bin, profile, args: [`--meridian-test-studio-home=${studioHome}`, `--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify', '--meridian-test-persona=designer'] };
}

async function openWorkbench(b, project) {
  await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`);
  await b.eval('app.$.tabstrip.runCommand(16, 0)');
  const wb = await b.page('chrome://workbench');
  await wb.waitFor(`!!S.project || (document.querySelector('#welcome') && !document.querySelector('#welcome').hidden)`, 15000);
  if (!(await wb.eval('!!S.project'))) await wb.eval(`document.querySelector('#open-folder').click(), true`);
  await wb.waitFor('!!S.project', 15000);
  // Studio opens its own folder (a temp one here) by itself; these tests work in the person's
  // folder (the test project), as «Работать с моими файлами…» would.
  if (project && (await wb.eval('S.project.root')) !== project) {
    await wb.eval('pickProject().then(() => true)');
    await wb.waitFor(`S.project?.root === ${JSON.stringify(project)}`, 15000);
  }
  return wb;
}

// A real mouse click inside the Workbench page.
async function click(wb, sel, { steady = false } = {}) {
  // (Scrolled into sight first, as a person would: a chip may sit past the edge of its row.)
  const where = `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = el.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`;
  let r = await wb.waitFor(where);
  // steady: where it stays put. A row that renders a moment later («Сайт для примеров» above the
  // starters) moves the chips down, and a click at the old spot would land beside them.
  for (let i = 0; steady && i < 20; i++) {
    await sleep(150);
    const again = await wb.waitFor(where);
    if (again.x === r.x && again.y === r.y) break;
    r = again;
  }
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await wb.cdp.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

const cleanup = (...dirs) => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); };

test('Studio: a task in plain words, a permission card answered with a button, file cards, the same session in the Workbench', async () => {
  const s = await setup();
  fs.writeFileSync(path.join(s.project, '.ask-trust'), '');
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    // A designer sees Studio first, with the designer's suggestions and the switch.
    await wb.waitFor(`document.querySelector('#studio') && !document.querySelector('#studio').hidden`);
    const info = await wb.eval('window.workbench.studioInfo()');
    assert.match(info.home, /Meridian Studio$/);
    delete info.home;
    delete info.beta;  // (a Beta build says so)
    // Designer tools in ordinary tabs: off until Settings turns them on (a fresh profile).
    assert.deepEqual(info, { enabled: true, figma: false, chosen: false, ask: false, persona: 'designer', lang: info.lang, designerTools: false });
    assert.match(info.lang, /^(en|ru)$/, 'Studio speaks the browser UI\'s language');
    assert.equal(await wb.eval(`document.querySelectorAll('#st-chips .st-chip[data-starter]').length`), 3);
    assert.equal(await wb.eval(`document.querySelector('#st-switch-dock .st-switch button.on').dataset.view`), 'studio');
    // Nothing about terminals, tokens or MCP in sight.
    assert.doesNotMatch(await wb.eval(`document.querySelector('#studio').innerText`), /terminal|token|MCP|\bCLI\b/i);

    // The person writes the task in their own words and sends it (starters have their own test).
    const prompt = 'Make a palette for our brand';
    await wb.eval(`(() => { document.querySelector('#st-input').value = ${JSON.stringify(prompt)}; return true; })()`);
    await click(wb, '#st-send');
    // Claude Code first asks about the folder: a card in plain words, not lost typing.
    await wb.waitFor(`document.querySelector('.st-ask[data-key="trust"]')?.innerText.includes('Let Claude work in this folder?')`, 15000);
    assert.equal(fs.existsSync(path.join(s.project, '.trusted')), false);
    await click(wb, '.st-ask [data-trust="yes"]');
    for (let i = 0; i < 100 && !fs.existsSync(path.join(s.project, '.trusted')); i++) await sleep(100);
    // «Yes, I trust this folder», picked the way a person would (not Enter on «No, exit»).
    assert.equal(fs.readFileSync(path.join(s.project, '.trusted'), 'utf8'), 'yes');
    for (let i = 0; i < 150 && !fs.existsSync(path.join(s.project, '.prompt')); i++) await sleep(100);
    assert.equal(fs.readFileSync(path.join(s.project, '.prompt'), 'utf8'), prompt);
    const argv = JSON.parse(fs.readFileSync(path.join(s.project, '.argv'), 'utf8'));
    const rules = argv[argv.indexOf('--append-system-prompt') + 1] || '';
    assert.match(rules, /Never overwrite, move or delete the person's original files/);

    // Steps in plain words; the read file is a step, not a file card.
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Created palette.png')`, 15000);
    const feed = await wb.eval(`document.querySelector('#st-feed').innerText`);
    assert.match(feed, /Looked at brief\.md/);
    assert.match(feed, /Look at the brief first\./);
    assert.doesNotMatch(feed, /\bWrite\(|\bRead\(|tool_use/);

    // The permission question as a card; «Allow» answers it for the session.
    await wb.waitFor(`document.querySelector('.st-ask .st-ask-q')?.innerText.includes('Claude wants to change colors.css')`, 15000);
    // What, why it's safe, why Studio asks; «Allow» / «Always allow for this task» / «No».
    const card = await wb.eval(`(() => { const c = document.querySelector('.st-perm'); return { kind: c.dataset.kind, safe: c.querySelector('.st-perm-safe')?.innerText, whyAsk: c.querySelector('.st-perm-whyask summary')?.innerText, btns: [...c.querySelectorAll('.st-ask-btns button')].map((b) => b.innerText.trim()) }; })()`);
    assert.equal(card.kind, 'edit');
    assert.match(card.safe, /original stays/);
    assert.equal(card.whyAsk, 'Why are we asking?');
    assert.deepEqual(card.btns, ['Allow', 'Always allow for this task', 'No']);
    assert.equal(await wb.eval(`document.querySelector('.st-task.needs') !== null`), true);
    await click(wb, '.st-ask [data-answer="session"]');
    for (let i = 0; i < 100 && !fs.existsSync(path.join(s.project, '.answer')); i++) await sleep(100);
    assert.match(fs.readFileSync(path.join(s.project, '.answer'), 'utf8'), /allow/);
    await wb.waitFor(`!document.querySelector('.st-ask') && document.querySelector('.st-answered.yes')?.innerText.includes('Allowed')`, 10000);

    // Done: Claude's answer, and cards only for what it created or changed.
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Done: the palette is in Drafts.')`, 10000);
    await wb.waitFor(`[...document.querySelectorAll('.st-fc .st-fn')].map((e) => e.textContent).sort().join() === 'colors.css,palette.png'`, 10000);
    // The picture's card has its picture (a small copy made from it).
    await wb.waitFor(`document.querySelector('.st-fc[data-file="Drafts/palette.png"] img')?.src.startsWith('data:image/')`, 20000);
    // The original was never touched by Studio itself.
    assert.equal(fs.readFileSync(path.join(s.project, 'Brand', 'colors.css'), 'utf8'), ':root { --main: green; }\n');

    // «Workbench»: the same session, in its terminal.
    const studioTask = await wb.eval('ST.current');
    await click(wb, '#st-switch-dock .st-switch button[data-view="workbench"]');
    await wb.waitFor(`document.querySelector('#studio').hidden && S.activeTerm?.id === ${JSON.stringify(studioTask)}`);
    const text = await wb.eval(`Array.from({ length: S.activeTerm.xterm.buffer.active.length }, (_, i) => S.activeTerm.xterm.buffer.active.getLine(i)?.translateToString(true) || '').join('\\n')`);
    assert.match(text, /ANSWER/);
    assert.equal(await wb.eval(`S.terms.filter((t) => t.kind === 'claude').length`), 1);
    // And back: the chat is still there.
    await click(wb, '#st-switch-dock .st-switch button[data-view="studio"]');
    await wb.waitFor(`!document.querySelector('#studio').hidden && document.querySelector('#st-feed').innerText.includes('Done: the palette is in Drafts.')`);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('Studio\'s Boost: what a site had is kept, Before/After switches it, Undo puts it back', async () => {
  const s = await setup();
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    const call = (code) => wb.eval(`${code}.then((r) => r, (e) => 'ERR ' + e.message)`);
    assert.deepEqual(await call(`window.workbench.studioBoost('get', 'studio.test')`), []);
    const after = await call(`window.workbench.studioBoost('restore', 'studio.test', [{ id: 'b1', host: 'studio.test', name: 'Brand', css: 'body { color: rebeccapurple; }', enabled: true }])`);
    assert.equal(after.length, 1);
    assert.equal(after[0].css, 'body { color: rebeccapurple; }');
    const off = await call(`window.workbench.studioBoost('enable', 'studio.test', 'b1', false)`);
    assert.equal(off[0].enabled, false);
    assert.deepEqual(await call(`window.workbench.studioBoost('restore', 'studio.test', [])`), []);
    // Only that site, only a site.
    assert.match(await call(`window.workbench.studioBoost('get', 'not a host')`), /^ERR Not a site/);
    assert.match(await call(`window.workbench.studioBoost('restore', 'studio.test', [{ host: 'other.test', css: 'x' }])`).then(JSON.stringify), /\[\]/);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('Point and say: Studio\'s site tab gets the overlay; a click there names the element in Studio; a hand change lands in the site\'s Boost', async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Beans</title><style>.btn{display:inline-block;margin:80px;padding:10px 18px;border-radius:20px;background:#2e7d4f;color:#fff;font:15px sans-serif}</style><a class="btn" href="#">Choose beans</a>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const s = await setup();
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb, site;
  try {
    wb = await openWorkbench(b, s.project);
    await wb.eval(`(() => { window.__pts = []; window.workbench.onHostCommand((m) => { if (m?.type === 'studio-point') window.__pts.push(m); }); return true; })()`);
    // Studio opens the site next to itself and remembers that tab.
    await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(url)} }); return true; })()`);
    site = await b.page(url);
    await site.waitFor(`document.readyState === 'complete' && !!document.querySelector('.btn')`);
    await wb.waitFor(`window.workbench.studioPoint('site').then((s) => s.open)`);
    assert.equal(await wb.eval(`window.workbench.studioPoint('start', { lang: 'en', colors: [] })`), true);
    // A real click on the page picks the element (the link doesn't navigate).
    const r = await site.waitFor(`(() => { const r = document.querySelector('.btn').getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await site.cdp.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    }
    const picked = await wb.waitFor(`window.__pts.flatMap((m) => m.events).find((e) => e.type === 'select')`, 10000);
    assert.equal(picked.items[0].name, 'Button · «Choose beans»');
    assert.equal(await site.eval(`location.hash`), '');
    // A hand change goes into the site's Boost (the one get_boost/set_boost show Claude, as its hand
    // block), and shows on the page.
    const sel = picked.items[0].sel;
    await wb.eval(`stHandWrite('127.0.0.1', new Map([[${JSON.stringify(sel)}, { 'border-radius': '3px' }]])).then(() => true)`);
    await site.waitFor(`getComputedStyle(document.querySelector('.btn')).borderTopLeftRadius === '3px'`, 10000);
    const boosts = await wb.eval(`window.workbench.studioBoost('get', '127.0.0.1')`);
    assert.deepEqual(boosts.map((x) => x.name), ['127.0.0.1'], 'one Boost: no «Studio · host» beside it');
    assert.ok(boosts[0].css.includes('/* Studio · hand edits */') && boosts[0].css.includes('border-radius: 3px !important'), boosts[0].css);
    // Esc ends it; Studio hears so.
    await wb.eval(`window.workbench.studioPoint('stop')`);
    assert.equal(await wb.eval(`window.workbench.studioPoint('site').then((s) => s.on)`), false);
  } finally {
    site?.close();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});


// A stand-in that makes a page: writes test-site.html in the folder (unless .no-page), then answers
// with a link (from .site-url, if the test put one there). Optionally starts from a huge old session (.big).
const FAKE_SITE = `#!/usr/bin/python3
import json, os, subprocess, sys, time
args = sys.argv
cwd = os.getcwd()
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
tpath = os.path.join(tdir, 's1.jsonl')
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id='s1', transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    tool = f.get('tool_name', '')
    for e in settings['hooks'].get(event, []):
        if e.get('matcher', '*') != '*' and tool not in e.get('matcher', '').split('|'): continue
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
n = [0]
def line(kind, content, f):
    n[0] += 1
    f.write(json.dumps({'type': kind, 'uuid': 'l%d' % n[0], 'sessionId': 's1', 'timestamp': '2026-11-27T09:00:00Z', 'message': {'role': kind, 'content': content}}) + '\\n')
with open(tpath, 'w') as f:
    # A long session already: 5000 turns, about 50 MB (a picture read from disk in each, never a snapshot).
    if os.path.exists(os.path.join(cwd, '.big')):
        pad = 'x' * 9000
        for i in range(5000):
            line('user', 'Задача %d' % i, f)
            line('assistant', [{'type': 'text', 'text': 'Сделано %d. %s' % (i, pad[:200])}, {'type': 'tool_use', 'id': 'r%d' % i, 'name': 'Read', 'input': {'file_path': '/tmp/old%d.png' % i}}], f)
            line('user', [{'type': 'tool_result', 'tool_use_id': 'r%d' % i, 'content': [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': pad}}]}], f)
hook('SessionStart', model='claude-opus-5-5', source='startup')
buf = ''
while '\\n' not in buf.replace('\\r', '\\n'):
    buf += os.read(0, 4096).decode('utf8', 'replace')
prompt = buf.replace('\\x1b[200~', '').replace('\\x1b[201~', '').strip()
hook('UserPromptSubmit', prompt=prompt)
with open(tpath, 'a') as f:
    line('user', prompt, f)
    if not os.path.exists(os.path.join(cwd, '.no-page')):
        page = os.path.join(cwd, 'test-site.html')
        open(page, 'w').write('<!doctype html><title>Test site</title><h1 id="hello">Hello from the task</h1>')
        line('assistant', [{'type': 'tool_use', 'id': 'w1', 'name': 'Write', 'input': {'file_path': page, 'content': '...'}}], f)
        line('user', [{'type': 'tool_result', 'tool_use_id': 'w1', 'content': 'ok'}], f)
    url = open(os.path.join(cwd, '.site-url')).read().strip() if os.path.exists(os.path.join(cwd, '.site-url')) else ''
    line('assistant', [{'type': 'text', 'text': 'Готово: ' + (url or 'страница в test-site.html') + '.'}], f)
hook('Stop')
print('DONE', flush=True)
while True:
    time.sleep(1)
`;

// «New task»: the list's button, or the header's when Studio is narrow (beside a site).
async function newTask(wb) {
  const sel = await wb.eval(`document.querySelector('#st-new').getBoundingClientRect().width ? '#st-new' : '#st-new-h'`);
  await click(wb, sel);
}

async function startTask(wb, text) {
  await wb.waitFor(`document.querySelector('#studio') && !document.querySelector('#studio').hidden`);
  await wb.eval(`(() => { document.querySelector('#st-input').value = ${JSON.stringify(text)}; return true; })()`);
  await click(wb, '#st-send');
}

// Owner, 04.12: nothing opens beside Studio by itself; the page file shows in Studio's pane and
// opens beside Studio with its button.
test('The result: a page file the task wrote has its card and its button, and opens next to Studio only on a click', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup(FAKE_SITE);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb, site;
  try {
    wb = await openWorkbench(b, s.project);
    await startTask(wb, 'Make a test site');
    await wb.waitFor(`[...document.querySelectorAll('.st-fc .st-fn')].some((e) => e.textContent === 'test-site.html')`, 20000);
    assert.match(await wb.eval(`document.querySelector('#st-feed').innerText`), /Created test-site\.html/);
    assert.doesNotMatch(await wb.eval(`document.querySelector('#st-feed').innerText`), /Did a step/);
    const file = `file://${path.join(s.project, 'test-site.html')}`;
    await sleep(1500);
    assert.equal((await (await fetch(`${b.base}/json/list`)).json()).some((t) => t.url.startsWith(file)), false, 'not opened by itself');
    await click(wb, '#st-result [data-r="file"]');
    site = await b.page(file, 20000);
    await site.waitFor(`document.querySelector('#hello')?.textContent === 'Hello from the task'`);
  } finally {
    site?.close();
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('The result: a link in the last answer opens next to Studio (http and https only)', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Published</title><p id="p">published page</p>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/artifact/abc`;
  const s = await setup(FAKE_SITE);
  // The answer ends with a link (the task wrote a page file too, which opens first).
  fs.writeFileSync(path.join(s.project, '.site-url'), url);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb, site;
  try {
    wb = await openWorkbench(b, s.project);
    // The page file opens first (it's the last thing made); then the link is one click.
    await startTask(wb, 'Publish it');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes(${JSON.stringify(url)})`, 20000);
    await wb.eval(`(() => { const k = stTask(stCurrent()); return k.result; })()`).then((r) => assert.equal(r, url));
    await wb.eval(`(() => { stOpenResult(stTask(stCurrent()), ${JSON.stringify(url)}); return true; })()`);
    site = await b.page(url, 20000);
    await site.waitFor(`document.querySelector('#p')?.textContent === 'published page'`);
    // Never a non-web link.
    assert.equal(await wb.eval(`(() => {
      const sent = []; const real = window.workbench.toHost; window.workbench.toHost = (m) => sent.push(m);
      try { const k = stTask(stCurrent()); stOpenResult(k, 'javascript:alert(1)'); stOpenResult(k, 'file:///etc/passwd'); stOpenResult(k, '/etc/passwd', true); }
      finally { window.workbench.toHost = real; }
      return sent.length; })()`), 0);
  } finally {
    site?.close();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// A stand-in that browses: it opens a site (a place), answers with a link, then, once the test
// writes .more, goes to another site. Hosts *.test resolve to the local server (not «localhost»: an
// app is a test of its own below).
const FAKE_BROWSE = `#!/usr/bin/python3
import json, os, subprocess, sys, time
args = sys.argv
cwd = os.getcwd()
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
tpath = os.path.join(tdir, 's1.jsonl')
urls = json.load(open(os.path.join(cwd, '.urls')))
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id='s1', transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    for e in settings['hooks'].get(event, []):
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
n = [0]
def line(kind, content):
    n[0] += 1
    with open(tpath, 'a') as f:
        f.write(json.dumps({'type': kind, 'uuid': 'l%d' % n[0], 'sessionId': 's1', 'timestamp': '2026-12-04T09:00:00Z', 'message': {'role': kind, 'content': content}}) + '\\n')
def tool(tid, name, inp):
    line('assistant', [{'type': 'tool_use', 'id': tid, 'name': name, 'input': inp}])
    line('user', [{'type': 'tool_result', 'tool_use_id': tid, 'content': 'ok'}])
open(tpath, 'w').close()
hook('SessionStart', model='claude-opus-5-5', source='startup')
buf = ''
while '\\n' not in buf.replace('\\r', '\\n'):
    buf += os.read(0, 4096).decode('utf8', 'replace')
prompt = buf.replace('\\x1b[200~', '').replace('\\x1b[201~', '').strip()
open(os.path.join(cwd, '.prompt'), 'w').write(prompt)
line('user', prompt)
tool('b1', 'mcp__meridian__open_tab', {'url': urls['shop']})
line('assistant', [{'type': 'text', 'text': 'Looked at the shop. Notes: ' + urls['link'] + ' .'}])
hook('Stop')
print('DONE', flush=True)
while not os.path.exists(os.path.join(cwd, '.more')):
    time.sleep(0.2)
line('user', 'Now the cafe')
tool('b2', 'mcp__meridian__navigate', {'url': urls['cafe']})
line('assistant', [{'type': 'text', 'text': 'Now on the cafe.'}])
hook('Stop')
while True:
    time.sleep(1)
`;

// Owner, 04.12: opening a chat put a site from its history beside Studio, unasked. Now nothing the
// transcript says (a site Claude browsed, a link in its answer, its app) opens a split, on opening
// the chat or while it runs; «Show the site» does; a new place changes what the button opens.
test('Opening a chat puts no site beside Studio; «Show the site» does, and follows the task to a new place', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>${req.headers.host}</title><p id="p">${req.url}</p>`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const urls = { shop: `http://shop.test:${port}/a`, link: `http://docs.test:${port}/notes`, cafe: `http://cafe.test:${port}/c` };
  const s = await setup(FAKE_BROWSE);
  fs.writeFileSync(path.join(s.project, '.urls'), JSON.stringify(urls));
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US', '--host-resolver-rules=MAP *.test 127.0.0.1'] });
  let wb;
  const pages = [];
  const open = async () => (await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page' && /\.test:/.test(t.url)).map((t) => t.url);
  const beside = () => wb.eval(`window.workbench.studioPoint('site').then((x) => !!x?.open)`);
  // Settled: the same answer for ~1.5 s (no fixed sleep decides it alone).
  const noSplit = async (why) => {
    for (let i = 0; i < 6; i++) {
      assert.deepEqual(await wb.eval('window.__sites'), [], `${why}: nothing sent beside Studio`);
      assert.deepEqual(await open(), [], `${why}: no site tab`);
      await sleep(250);
    }
    assert.equal(await beside(), false, `${why}: no split`);
  };
  try {
    wb = await openWorkbench(b, s.project);
    await wb.eval(`(() => { window.__sites = []; const w = window.workbench, real = w.toHost.bind(w); w.toHost = (m) => { if (m?.type === 'studio-site') window.__sites.push(m.url); return real(m); }; return true; })()`);
    await startTask(wb, 'Look at our shop');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Looked at the shop.')`, 20000);
    const id = await wb.eval('ST.current');
    // While it runs: the browsed site and the link are known, not opened.
    await noSplit('the task ran');
    assert.equal(await wb.eval('stTask(stCurrent()).site'), urls.shop);
    assert.equal(await wb.eval('stTask(stCurrent()).result'), urls.link);
    await wb.waitFor(`document.querySelector('#st-result [data-r="show"]')?.innerText.trim() === 'Show the site'`, 5000);

    // Opening the chat again, from cold (its transcript read anew), as after a restart: still nothing.
    await newTask(wb);
    await wb.waitFor(`ST.current !== ${JSON.stringify(id)}`);
    await wb.eval(`(() => { ST.tasks.delete(${JSON.stringify(id)}); stRender(); return true; })()`);
    await click(wb, `.st-task[data-term="${id}"]`);
    await wb.waitFor(`ST.current === ${JSON.stringify(id)} && stTask(stCurrent()).site === ${JSON.stringify(urls.shop)}`, 10000);
    await noSplit('the chat was opened');
    // The button: the site it browsed, beside Studio.
    await wb.waitFor(`document.querySelector('#st-result [data-r="show"]')?.innerText.trim() === 'Show the site'`, 5000);
    await click(wb, '#st-result [data-r="show"]');
    const shop = await b.page(urls.shop, 15000);
    pages.push(shop);
    await shop.waitFor(`document.querySelector('#p')?.textContent === '/a'`);
    await wb.waitFor(`window.workbench.studioPoint('site').then((x) => x?.open && x.url === ${JSON.stringify(urls.shop)})`, 10000);
    assert.deepEqual(await wb.eval('window.__sites'), [urls.shop]);
    await wb.waitFor(`document.querySelector('#st-result [data-r="hide"]')?.innerText.trim() === 'Hide the site'`, 5000);

    // The task goes to another place: the button offers it, nothing switches by itself. (Beside a
    // site Studio is narrow and its result pane is out: the dock under the chat has the button.)
    fs.writeFileSync(path.join(s.project, '.more'), '');
    await wb.waitFor(`stTask(stCurrent()).site === ${JSON.stringify(urls.cafe)}`, 20000);
    await wb.waitFor(`document.querySelector('#st-resultbar [data-rb="site"]')?.innerText.trim() === 'Show the site'`, 5000);
    for (let i = 0; i < 6; i++) { assert.deepEqual(await wb.eval('window.__sites'), [urls.shop], 'the new place not opened by itself'); await sleep(250); }
    assert.equal(await wb.eval(`window.workbench.studioPoint('site').then((x) => x?.url)`), urls.shop, 'beside Studio: still what the person opened');
    await click(wb, '#st-resultbar [data-rb="site"]');
    const cafe = await b.page(urls.cafe, 15000);
    pages.push(cafe);
    await cafe.waitFor(`document.querySelector('#p')?.textContent === '/c'`);
    assert.deepEqual(await wb.eval('window.__sites'), [urls.shop, urls.cafe]);
    // Open now: the dock's button is the plain «in a tab» icon again.
    await wb.waitFor(`document.querySelector('#st-resultbar [data-rb="site"]')?.innerText.trim() === ''`, 5000);
  } finally {
    for (const p of pages) p?.close?.();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// The app Claude runs (it says «http://localhost:…»): its card and «Show the site», never a split by itself.
test('The app the task runs on localhost: known with its button, beside Studio only on a click', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>App</title><p id="p">the app</p>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const app = `http://localhost:${server.address().port}/`;
  const s = await setup(FAKE_SITE);
  fs.writeFileSync(path.join(s.project, '.site-url'), app);
  // (No page file this time: only the app.)
  fs.writeFileSync(path.join(s.project, '.no-page'), '');
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb, page;
  try {
    wb = await openWorkbench(b, s.project);
    await wb.eval(`(() => { window.__sites = []; const w = window.workbench, real = w.toHost.bind(w); w.toHost = (m) => { if (m?.type === 'studio-site') window.__sites.push(m.url); return real(m); }; return true; })()`);
    await startTask(wb, 'Run the app');
    await wb.waitFor(`stTask(stCurrent())?.app?.url === ${JSON.stringify(app)}`, 20000);
    await wb.waitFor(`document.querySelector('#st-result [data-pane="app"] [data-place="app"]')?.innerText.trim() === 'Show the site'`, 5000);
    for (let i = 0; i < 6; i++) { assert.deepEqual(await wb.eval('window.__sites'), [], 'the app not opened by itself'); await sleep(250); }
    assert.equal(await wb.eval(`window.workbench.studioPoint('site').then((x) => !!x?.open)`), false);
    await click(wb, '#st-result [data-pane="app"] [data-place="app"]');
    page = await b.page(app, 15000);
    await page.waitFor(`document.querySelector('#p')?.textContent === 'the app'`);
    assert.deepEqual(await wb.eval('window.__sites'), [app]);
    await wb.waitFor(`document.querySelector('#st-result [data-pane="app"]')?.dataset.open === 'true'`, 5000);
  } finally {
    page?.close();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('A 50 MB session opens at its end in under 300 ms, renders 30 turns, pages back on scroll; old pictures are no file cards', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup(FAKE_SITE);
  fs.writeFileSync(path.join(s.project, '.big'), '');
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    await startTask(wb, 'One more');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Hello') || document.querySelector('#st-feed').innerText.includes('Готово')`, 60000);
    // Reopen the task as the person would: the time from the click to its feed drawn.
    const ms = await wb.eval(`(async () => {
      const t = stCurrent(); ST.tasks.delete(t.id); ST.current = '';
      stRender();
      const t0 = performance.now();
      ST.current = t.id; await stRead(t, stTask(t)); stRender();
      return performance.now() - t0; })()`);
    assert.ok(ms < 300, `opened in ${Math.round(ms)} ms`);
    assert.ok(await wb.eval(`document.querySelectorAll('#st-feed .st-msg-user').length`) <= 31);
    assert.equal(await wb.eval(`!!document.querySelector('#st-feed [data-earlier]')`), true);
    // Old pictures read from disk: not the task's files or snapshots.
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('.st-fc .st-fn')].map((e) => e.textContent)`), ['test-site.html']);
    // Scrolling up brings the earlier turns, the view stays put.
    const before = await wb.eval(`document.querySelectorAll('#st-feed .st-msg-user').length`);
    await wb.eval(`(() => { const f = document.querySelector('#st-feed'); f.scrollTop = 0; f.dispatchEvent(new Event('scroll')); return true; })()`);
    await wb.waitFor(`document.querySelectorAll('#st-feed .st-msg-user').length > ${before}`, 10000);
    // Scrolling stays smooth: no long frames while the feed scrolls.
    const long = await wb.eval(`new Promise((done) => {
      const f = document.querySelector('#st-feed'); let worst = 0, last = performance.now(), n = 0;
      const step = (t) => { worst = Math.max(worst, t - last); last = t; f.scrollTop += 120; if (++n < 60) requestAnimationFrame(step); else done(worst); };
      requestAnimationFrame(step); })`);
    assert.ok(long < 50, `worst frame ${Math.round(long)} ms`);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('Layout: nothing clipped or overlapping at three widths; the splitter drags, keys move it, a double click resets it', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup(FAKE_SITE);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    await startTask(wb, 'Make a test site');
    await wb.waitFor(`document.querySelectorAll('.st-fc').length > 0`, 20000);
    const check = `(() => {
      const W = innerWidth, bad = [];
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && getComputedStyle(el).display !== 'none' ? r : null; };
      for (const el of document.querySelectorAll('#studio .st-head > *, #studio .st-task, #studio .st-new, #studio .st-chat, #studio .st-result, #studio .st-composer, #studio .st-switch')) {
        const r = vis(el); if (!r) continue;
        if (r.left < -0.5 || r.right > W + 0.5) bad.push((el.id || el.className) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
      }
      const cols = ['.st-tasks', '.st-chat', '.st-result'].map((q) => document.querySelector('#studio ' + q)).map(vis).filter(Boolean);
      for (let i = 1; i < cols.length; i++) if (cols[i].left < cols[i - 1].right - 1) bad.push('columns overlap ' + i);
      for (const el of document.querySelectorAll('#studio .st-body, #studio .st-tasks, #studio .st-head')) if (el.scrollLeft) bad.push('scrolled ' + el.className);
      return bad; })()`;
    for (const [w, h] of [[1440, 900], [1100, 800], [760, 800]]) {
      await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      assert.deepEqual(await wb.eval(check), [], `at ${w}px`);
    }
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    const width = () => wb.eval(`Math.round(document.querySelector('#studio .st-chat').getBoundingClientRect().width)`);
    const w0 = await width();
    const r = await wb.eval(`(() => { const r = document.querySelector('#st-split').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
    await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + 120, y: r.y, button: 'left' });
    await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x + 120, y: r.y, button: 'left', clickCount: 1 });
    const w1 = await width();
    assert.ok(Math.abs(w1 - w0 - 120) <= 4, `${w0} → ${w1}`);
    // (Kept: the column's width; the chat card sits inside it with its margins.)
    assert.equal(await wb.eval(`localStorage.getItem('wb.studioChatWidth')`), String(await wb.eval('ST.chatWidth')));
    await wb.eval(`(() => { const s = document.querySelector('#st-split'); s.focus(); s.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); return true; })()`);
    assert.equal(await width(), w1 - 16);
    await wb.eval(`(() => { document.querySelector('#st-split').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true; })()`);
    assert.equal(await width(), w0);
    // No overlaps after all that either.
    assert.deepEqual(await wb.eval(check), []);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('«Кто вы?» is part of the first-run tour, the pick is kept and opens Studio pinned; Settings changes it; the Workbench never asks', async () => {
  const s = await setup();
  const args = s.args.filter((a) => !a.startsWith('--meridian-test-persona'));
  const b = await launch(['about:blank'], { profile: s.profile, args: [...args, '--meridian-test-who', '--lang=en-US'] });
  try {
    // The tour: hello, then the heroes (once the window's UI is up).
    await b.waitFor(`!!app?.$?.onboarding?.show`, 15000);
    await b.eval(`app.$.onboarding.show('tour').then(() => true)`);
    await b.waitFor(`app.$.onboarding.shadowRoot.querySelector('#root')?.dataset.step === 'hello'`);
    await b.eval(`app.$.onboarding.shadowRoot.querySelector('#next').click(), true`);
    const picker = `app.$.onboarding.shadowRoot.querySelector('meridian-hero-picker')`;
    await b.waitFor(`${picker}?.shadowRoot?.querySelectorAll('.bs').length === 4`);
    assert.equal(await b.eval(`${picker}.shadowRoot.querySelectorAll('.bs.sel').length`), 1);
    await b.click(`${picker}.shadowRoot.querySelector('.bs[data-id="manager"]')`);
    await b.waitFor(`app.$.onboarding.shadowRoot.querySelector('#next').textContent.toLowerCase().includes('manager')`);
    await b.eval(`app.$.onboarding.shadowRoot.querySelector('#next').click(), true`);
    // Kept at once; Studio pinned and opened when the tour ends.
    await b.eval(`app.$.onboarding.shadowRoot.querySelector('#skip').click(), true`);
    const studio = await b.page('chrome://workbench/?view=studio', 15000);
    // (The tab is found as it starts loading: its bridge comes with the page.)
    await studio.waitFor(`typeof window.workbench?.studioInfo === 'function'`, 15000);
    assert.equal((await studio.eval('window.workbench.studioInfo()')).persona, 'manager');
    await studio.waitFor(`document.querySelector('#studio') && !document.querySelector('#studio').hidden`);
    // The Workbench page itself never asks, and has no role chip.
    assert.equal(await studio.eval(`!!document.querySelector('#st-persona, #st-role')`), false);
    studio.close();
    // Settings › Profiles: who you are, and Change… opens the heroes alone.
    await b.eval(`app.$.settings.show ? (app.$.settings.show('profiles'), true) : true`).catch(() => true);
  } finally {
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

test('No folder question: Studio opens its own folder, a new task gets a folder of its own there, «Show in Finder» names it', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup();
  const home = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-home-'))), 'Meridian Studio');
  // Claude Code asks about every new folder (as 2.1.332 does); Studio made these, so Studio answers.
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, '.ask-trust'), '');
  const args = s.args.filter((a) => !a.startsWith('--meridian-test-project'));
  const b = await launch(['about:blank'], { profile: s.profile, args: [...args, '--lang=en-US', `--meridian-test-studio-home=${home}`] });
  let wb;
  try {
    wb = await openWorkbench(b);
    await wb.waitFor(`document.querySelector('#studio') && !document.querySelector('#studio').hidden && !document.querySelector('.st-body').hidden`);
    // Nobody was asked for a folder: Studio's own one is open, the composer and suggestions are there.
    assert.equal(await wb.eval('S.project.root'), home);
    assert.ok(fs.statSync(home).isDirectory());
    assert.equal(await wb.eval(`!!document.querySelector('#st-pick') && document.querySelector('#st-pick').hidden`), true);
    assert.doesNotMatch(await wb.eval(`document.querySelector('#studio').innerText`), /Pick a folder|Choose a folder/);
    assert.ok(await wb.eval(`document.querySelectorAll('#st-chips .st-chip[data-starter]').length`) > 0);
    // The other way is one small link under the composer.
    assert.equal(await wb.eval(`document.querySelector('#st-own [data-own]')?.textContent`), 'Work with my files…');

    await startTask(wb, 'Two pictures side by side');
    const day = new Date();
    const name = `Two pictures side by side, ${String(day.getDate()).padStart(2, '0')}.${String(day.getMonth() + 1).padStart(2, '0')}.${day.getFullYear()}`;
    const dir = path.join(home, name);
    for (let i = 0; i < 150 && !fs.existsSync(path.join(dir, '.prompt')); i++) await sleep(100);
    // Claude Code ran in the task's folder; what it made is there.
    assert.equal(fs.readFileSync(path.join(dir, '.prompt'), 'utf8'), 'Two pictures side by side');
    // Its folder question was answered «Yes» by Studio, never shown; the task is named from the message.
    assert.equal(fs.readFileSync(path.join(dir, '.trusted'), 'utf8'), 'yes');
    assert.equal(await wb.eval(`!!document.querySelector('.st-ask[data-key="trust"]')`), false);
    assert.equal(await wb.eval(`document.querySelector('.st-task.active .st-task-name').textContent`), 'Two pictures side by side');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Created palette.png')`, 15000);
    assert.ok(fs.existsSync(path.join(dir, 'Drafts', 'palette.png')));
    assert.equal(await wb.eval('stCurrent().taskDir'), name);
    // The task's menu: «Show in Finder» reveals its folder (recorded here instead of opening Finder).
    await wb.eval(`(() => { window.workbench.reveal = async (rel) => { window.__revealed = rel; return true; }; return true; })()`);
    await click(wb, '.st-task.active .st-tmore');
    await wb.waitFor(`!!document.querySelector('.st-tmenu [data-reveal]')`);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('.st-tmenu [role=menuitem]')].map((b) => b.querySelector('b')?.innerText || b.innerText.trim())`), ['Rename', 'Show in Finder', 'Hand over to a developer', 'Delete']);
    await click(wb, '.st-tmenu [data-reveal]');
    await wb.waitFor(`window.__revealed === ${JSON.stringify(name)}`);
    assert.equal(await wb.eval(`!!document.querySelector('.st-tmenu')`), false);
    // A second task with the same words: a folder of its own too.
    assert.equal(await wb.eval(`window.workbench.studioTaskFolder('Two pictures side by side')`), `${name} (2)`);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile, path.dirname(home));
  }
});

// Claude asks with its question tool: Studio shows the question and its options; the one picked
// goes back to Claude Code as the tool's answers.
const FAKE_QUESTION = `#!/usr/bin/python3
import json, os, subprocess, sys, time
args = sys.argv
cwd = os.getcwd()
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
tpath = os.path.join(tdir, 's1.jsonl')
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id='s1', transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    for e in settings['hooks'].get(event, []):
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
def line(kind, content):
    with open(tpath, 'a') as f:
        f.write(json.dumps({'type': kind, 'uuid': str(time.time()), 'sessionId': 's1', 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'message': {'role': kind, 'content': content}}) + '\\n')
open(tpath, 'w').close()
hook('SessionStart', model='claude-opus-5-5', source='startup')
print('READY', flush=True)
buf = ''
while '\\n' not in buf.replace('\\r', '\\n'):
    buf += os.read(0, 4096).decode('utf8', 'replace')
prompt = buf.replace('\\x1b[200~', '').replace('\\x1b[201~', '').strip()
hook('UserPromptSubmit', prompt=prompt)
line('user', prompt)
inp = {'questions': [{'question': 'Which two pictures?', 'header': 'Pictures', 'multiSelect': False, 'options': [{'label': 'Old and new logo', 'description': 'Same size, side by side'}, {'label': 'Two banners', 'description': ''}]}]}
line('assistant', [{'type': 'tool_use', 'id': 'q1', 'name': 'AskUserQuestion', 'input': inp}])
hook('PreToolUse', tool_name='AskUserQuestion', tool_input=inp, tool_use_id='q1')
cmd = settings['hooks']['PermissionRequest'][0]['hooks'][0]['command']
out = subprocess.run(cmd, shell=True, input=ev('PermissionRequest', tool_name='AskUserQuestion', tool_input=inp), text=True, capture_output=True).stdout.strip()
open(os.path.join(cwd, '.answer'), 'w').write(out)
line('user', [{'type': 'tool_result', 'tool_use_id': 'q1', 'content': 'ok'}])
hook('Stop')
while True:
    time.sleep(1)
`;

test('A question Claude asks: its text and options on a card; the pick reaches Claude Code as the answer', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup(FAKE_QUESTION);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    await startTask(wb, 'Make two pictures to compare side by side');
    await wb.waitFor(`document.querySelector('.st-question')?.innerText.includes('Which two pictures?')`, 20000);
    assert.doesNotMatch(await wb.eval(`document.querySelector('#st-feed').innerText`), /Allow the next step|Asked a question/);
    // The step says what was asked (it comes with the transcript, a moment after the card).
    await wb.waitFor(`/Asking: Which two pictures\\?|Asked: Which two pictures\\?/.test(document.querySelector('#st-feed').innerText)`, 10000);
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('.st-question .st-opt b')].map((e) => e.textContent)`), ['Old and new logo', 'Two banners']);
    // Whole, above the composer.
    const fits = await wb.eval(`(() => { const c = document.querySelector('.st-question').getBoundingClientRect(); const m = document.querySelector('.st-composer').getBoundingClientRect(); const card = document.querySelector('.st-question'); return c.bottom <= m.top + 1 && card.scrollHeight <= card.clientHeight + 1 && c.height > 80; })()`);
    assert.equal(fits, true);
    await click(wb, '.st-question .st-opt[data-qopt="0"]');
    for (let i = 0; i < 100 && !fs.existsSync(path.join(s.project, '.answer')); i++) await sleep(100);
    const out = JSON.parse(fs.readFileSync(path.join(s.project, '.answer'), 'utf8'));
    const d = out.hookSpecificOutput.decision;
    assert.equal(d.behavior, 'allow');
    assert.deepEqual(d.updatedInput.answers, { 'Which two pictures?': 'Old and new logo' });
    assert.equal(d.updatedInput.questions[0].question, 'Which two pictures?');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Answer: Old and new logo')`);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// The result opens beside the Workbench as a split. A tab is in one split at most (Chromium CHECKs
// it and the whole browser went down): a second result, a result after the last one was closed,
// after the Workbench tab was pinned, after the person took the pair apart, and the Workbench's own
// preview — each time the browser stays up and the Workbench is beside the newest.
test('The result beside the Workbench, again and again: never a crash, always beside the newest', async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>${req.url.slice(1)}</title><p>${req.url}</p>`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = (p) => `http://127.0.0.1:${server.address().port}/${p}`;
  const s = await setup();
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb;
  const pages = [];
  try {
    wb = await openWorkbench(b, s.project);
    const splits = () => b.eval(`(() => { const ts = app.$.tabstrip; const all = [...ts.tabs_.values()]; const u = (id) => all.find((t) => t.id === id)?.url || ''; return ts.state_.splits.map((x) => [u(x.start), u(x.end)].sort()); })()`);
    const open = async (type, p) => {
      await wb.eval(`(() => { window.workbench.toHost({ type: ${JSON.stringify(type)}, url: ${JSON.stringify(url(p))} }); return true; })()`);
      const page = await b.page(url(p), 15000);
      pages.push(page);
      // Still up, and the Workbench is beside this one.
      await b.waitFor(`(() => { const ts = app.$.tabstrip; const all = [...ts.tabs_.values()]; const u = (id) => all.find((t) => t.id === id)?.url || ''; return ts.state_.splits.some((x) => [u(x.start), u(x.end)].includes(${JSON.stringify(url(p))}) && [u(x.start), u(x.end)].some((v) => v.startsWith('chrome://workbench'))); })()`, 10000);
      return page;
    };
    await open('studio-site', 'one');
    await open('studio-site', 'two');                 // the Workbench was in a split already
    assert.equal((await splits()).length, 1, 'one split, the earlier result on its own');
    assert.ok((await b.tabs()).some((t) => t.url === url('one')), 'the earlier result stays open');
    (await open('studio-site', 'three')).close();      // closed by the person…
    await sleep(500);
    await open('studio-site', 'four');                // …and the next one still goes beside
    await open('preview', 'five');                    // the Workbench's own preview, the same way
    await open('preview', 'six');
    // The Workbench tab pinned as a hub, then a result.
    await wb.eval(`(() => { window.workbench.toHost({ type: 'pin-hub', where: 'pinned' }); return true; })()`);
    await sleep(800);
    await open('studio-site', 'seven');
    // The person took the pair apart (⌃⇧-), then a result.
    await b.eval(`app.$.tabstrip.runCommand(8, 0), true`).catch(() => {});
    await open('studio-site', 'eight');
    assert.equal(await b.eval('1 + 1'), 2, 'the browser is up');
  } finally {
    for (const p of pages) p?.close?.();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// «No» to the folder question, then the same message again: still one task (the one that never got
// going starts again, under the same name), and «Allow» this time really lets Claude Code go on.
test('Folder question: «No» then again is still one task; «Allow» lets Claude Code go on', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup();
  fs.writeFileSync(path.join(s.project, '.ask-trust'), '');
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    await startTask(wb, 'Make a palette');
    await wb.waitFor(`!!document.querySelector('.st-ask[data-key="trust"]')`, 15000);
    await click(wb, '.st-ask [data-trust="no"]');
    await wb.waitFor(`stCurrent()?.exited === true || !stCurrent()`, 15000);
    assert.equal(await wb.eval(`document.querySelector('#st-input').value`), 'Make a palette');
    // Again.
    await click(wb, '#st-send');
    await wb.waitFor(`!!document.querySelector('.st-ask[data-key="trust"]')`, 15000);
    assert.equal(await wb.eval(`document.querySelectorAll('.st-task').length`), 1, 'one task, not one per try');
    assert.equal(await wb.eval(`document.querySelector('.st-task .st-task-name').textContent`), 'Make a palette');
    await click(wb, '.st-ask [data-trust="yes"]');
    for (let i = 0; i < 150 && !fs.existsSync(path.join(s.project, '.prompt')); i++) await sleep(100);
    assert.equal(fs.readFileSync(path.join(s.project, '.trusted'), 'utf8'), 'yes');
    assert.equal(fs.readFileSync(path.join(s.project, '.prompt'), 'utf8'), 'Make a palette');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Created palette.png')`, 15000);
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// A stand-in that does what each starter asks, the visible part of it: the board page, pins on the
// page, a reply after a restyle.
const FAKE_STARTER = `#!/usr/bin/python3
import json, os, subprocess, sys, time
args = sys.argv
cwd = os.getcwd()
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
sid = 's%d' % os.getpid()  # each task its own session, as Claude Code's (Studio keeps tasks by session id)
tpath = os.path.join(tdir, sid + '.jsonl')
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id=sid, transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    for e in settings['hooks'].get(event, []):
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
def line(kind, content):
    with open(tpath, 'a') as f:
        f.write(json.dumps({'type': kind, 'uuid': str(time.time()), 'sessionId': sid, 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'message': {'role': kind, 'content': content}}) + '\\n')
open(tpath, 'w').close()
hook('SessionStart', model='claude-opus-5-5', source='startup')
print('READY', flush=True)
buf = ''
while '\\n' not in buf.replace('\\r', '\\n'):
    buf += os.read(0, 4096).decode('utf8', 'replace')
prompt = buf.replace('\\x1b[200~', '').replace('\\x1b[201~', '').strip()
open(os.path.join(cwd, '.prompt'), 'w').write(prompt)
hook('UserPromptSubmit', prompt=prompt)
line('user', prompt)
if 'board.html' in prompt:
    os.makedirs(os.path.join(cwd, 'Drafts'), exist_ok=True)
    page = os.path.join(cwd, 'Drafts', 'board.html')
    open(page, 'w').write('<!doctype html><title>Board</title><h1 id="board">Reference board</h1>')
    line('assistant', [{'type': 'tool_use', 'id': 'w1', 'name': 'Write', 'input': {'file_path': page, 'content': '...'}}])
    line('user', [{'type': 'tool_result', 'tool_use_id': 'w1', 'content': 'ok'}])
    line('assistant', [{'type': 'text', 'text': 'The board is ready: 9 references.'}])
elif '[[pin:' in prompt:
    line('assistant', [{'type': 'text', 'text': 'Found two: [[pin: h1 | The heading uses another font]] [[pin: p | Grey text, a different shade]]'}])
else:
    line('assistant', [{'type': 'text', 'text': 'Restyled in your brand.'}])
hook('Stop')
while True:
    time.sleep(1)
`;

test('Starters: each asks what it needs right there, runs, and its result shows (site beside Studio, the board page, pins)', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Coffee</title><h1>Coffee</h1><p>Beans</p>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const site = `http://127.0.0.1:${server.address().port}/`;
  const s = await setup(FAKE_STARTER);
  const b = await launch(['about:blank', site], { profile: s.profile, args: [...s.args, '--lang=en-US'] });
  let wb;
  const pages = [];
  try {
    wb = await openWorkbench(b, s.project);
    await wb.waitFor(`document.querySelectorAll('#st-chips .st-chip[data-starter]').length === 3`);
    // Restyle: «Which site?» with the open tab as a choice; picking it runs the task.
    await click(wb, '#st-chips .st-chip[data-starter=\"restyle\"]', { steady: true });
    await wb.waitFor(`!!document.querySelector('.st-starter [data-sv]')`, 10000);
    assert.match(await wb.eval(`document.querySelector('.st-starter-q').innerText`), /Which site\?/);
    assert.equal(await wb.eval(`document.querySelector('.st-starter [data-sv]').dataset.sv`), site);
    await click(wb, '.st-starter [data-sv]');
    for (let i = 0; i < 150 && !fs.existsSync(path.join(s.project, '.prompt')); i++) await sleep(100);
    const prompt = fs.readFileSync(path.join(s.project, '.prompt'), 'utf8');
    assert.ok(prompt.includes(site) && /set_boost/.test(prompt), 'the whole task, with the site');
    assert.equal(await wb.eval(`document.querySelector('.st-task.active .st-task-name').textContent`), `Restyle our site in our brand · 127.0.0.1`);
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Restyled in your brand.')`, 15000);
    assert.equal(await wb.eval(`stTask(stCurrent()).site`), site, 'the site is the task’s (Before/After on the right)');

    // The board: «What is the board about?» — a few words, then the page it makes, beside Studio with its button.
    await newTask(wb);
    fs.rmSync(path.join(s.project, '.prompt'));
    await click(wb, '#st-chips .st-chip[data-starter=\"board\"]', { steady: true });
    await wb.waitFor(`!!document.querySelector('.st-starter-in')`);
    await wb.eval(`(() => { document.querySelector('.st-starter-in').value = 'Nordic coffee shops'; return true; })()`);
    await click(wb, '.st-starter [data-sgo]');
    for (let i = 0; i < 150 && !fs.existsSync(path.join(s.project, '.prompt')); i++) await sleep(100);
    assert.match(fs.readFileSync(path.join(s.project, '.prompt'), 'utf8'), /Nordic coffee shops[\s\S]*board\.html/);
    // (Its button, not by itself: owner, 04.12.)
    await click(wb, '#st-result [data-r="file"]');
    const board = await b.page(`file://${path.join(s.project, 'Drafts', 'board.html')}`, 20000);
    pages.push(board);
    await board.waitFor(`document.querySelector('#board')?.textContent === 'Reference board'`);

    // Inconsistencies: the page, then pins on it.
    await newTask(wb);
    fs.rmSync(path.join(s.project, '.prompt'));
    // (A new task leaves nothing beside Studio, its tab closed too: the site is opened again, as a person would.)
    if (!(await b.tabs()).some((t) => t.url === site)) {
      await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(site)} }); return true; })()`);
      for (let i = 0; i < 40 && !(await b.tabs()).some((t) => t.url === site); i++) await sleep(250);
    }
    await click(wb, '#st-chips .st-chip[data-starter=\"audit\"]', { steady: true });
    await wb.waitFor(`!!document.querySelector('.st-starter [data-sv]')`, 10000);
    await click(wb, '.st-starter [data-sv]');
    await wb.waitFor(`(stTask(stCurrent())?.pins || []).length === 2`, 20000);
    assert.deepEqual(await wb.eval(`stTask(stCurrent()).pins.map((p) => p.sel)`), ['h1', 'p']);
    // Three tasks, each named after its starter; none «Untitled».
    assert.doesNotMatch(await wb.eval(`[...document.querySelectorAll('.st-task-name')].map((e) => e.textContent).join('|')`), /Untitled/);
  } finally {
    for (const p of pages) p?.close?.();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// The first-run tour's magic: Studio opens the site beside itself, then asks for Remix with the
// person's mood; Remix opens on that site (its tab in front) with the wish filled in. (No AI here:
// only that it opens with the wish; Remix's own tests cover the rest.)
test('Tour → Remix: «studio-remix» opens Remix on the site Studio opened, the wish filled in', async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Coffee</title><h1>Coffee</h1>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const site = `http://127.0.0.1:${server.address().port}/`;
  const s = await setup();
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=ru-RU'] });
  let wb, page;
  try {
    // Remix is out of 1.5.3 (behind the flag): its code is still checked here with the flag on.
    await b.eval(`localStorage.setItem('meridian.remix', '1')`);
    wb = await openWorkbench(b, s.project);
    await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(site)} }); return true; })()`);
    page = await b.page(site, 15000);
    await page.waitFor(`document.readyState === 'complete'`);
    // (What reached Remix: its panel's show() is watched — with run, the panel moves on from the box at once.)
    await b.eval(`(() => { const p = app.$.remixPanel; const show = p.show.bind(p); window.__rx = null; p.show = (...a) => { window.__rx = JSON.parse(JSON.stringify(a[2] || null)); return show(...a); }; return true; })()`);
    await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-remix', wish: 'Сделай сайт спокойнее' }); return true; })()`);
    await b.waitFor(`app.$.remixPanel.open === true`, 10000);
    assert.deepEqual(await b.eval('window.__rx'), { wish: 'Сделай сайт спокойнее', run: true });
    assert.equal(await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url`), site, 'the site in front');
  } finally {
    page?.close();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// «Попробуйте»: the demos on the empty table, each clicked as a person would. Toolkit ones open the
// page beside Studio (a local shop page here) and run their tool there; «Ткни и скажи» turns pointing on
// there (a task starts only when the person says something);
// Remix opens on the shop with the wish only after «Смешать» (a local page stands in for Dodo; no AI).
const FAKE_DEMO_POINT = `#!/usr/bin/python3
import json, os, subprocess, sys, time
args = sys.argv
cwd = os.getcwd()
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
tpath = os.path.join(tdir, 's1.jsonl')
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id='s1', transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    for e in settings['hooks'].get(event, []):
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
def line(kind, content):
    with open(tpath, 'a') as f:
        f.write(json.dumps({'type': kind, 'uuid': str(time.time()), 'sessionId': 's1', 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'message': {'role': kind, 'content': content}}) + '\\n')
def read_prompt():
    # A pasted message (bracketed paste, may hold newlines), then Enter.
    buf = ''
    while not ('\\x1b[201~' in buf and buf.split('\\x1b[201~')[-1].replace('\\r', '\\n').find('\\n') >= 0):
        buf += os.read(0, 4096).decode('utf8', 'replace')
    return buf.replace('\\x1b[200~', '').replace('\\x1b[201~', '').strip()
open(tpath, 'w').close()
hook('SessionStart', model='claude-opus-5-5', source='startup')
print('READY', flush=True)
p1 = read_prompt()
open(os.path.join(cwd, '.prompt1'), 'w').write(p1)
hook('UserPromptSubmit', prompt=p1)
line('user', p1)
line('assistant', [{'type': 'text', 'text': 'Готов: ткните в элемент.'}])
hook('Stop')
p2 = read_prompt()
open(os.path.join(cwd, '.prompt2'), 'w').write(p2)
hook('UserPromptSubmit', prompt=p2)
line('user', p2)
page = os.path.join(cwd, 'sample.html')
html = open(page).read().replace('<button class="cta">', '<button class="cta" style="background:#3f7d4e">')
open(page, 'w').write(html)
inp = {'file_path': page, 'old_string': '<button class="cta">', 'new_string': '<button class="cta" style="background:#3f7d4e">'}
line('assistant', [{'type': 'tool_use', 'id': 'e1', 'name': 'Edit', 'input': inp}])
hook('PreToolUse', tool_name='Edit', tool_input=inp, tool_use_id='e1')
line('user', [{'type': 'tool_result', 'tool_use_id': 'e1', 'content': 'ok'}])
hook('PostToolUse', tool_name='Edit', tool_input=inp, tool_use_id='e1', tool_response={})
line('assistant', [{'type': 'text', 'text': 'Перекрасил кнопку в зелёный.'}])
hook('Stop')
while True:
    time.sleep(1)
`;

test('«Попробуйте»: every demo by a real click — on the page beside Studio, point and say on it, Remix after «Смешать»', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>Додо</title><h1>Пиццы</h1><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const shop = `http://127.0.0.1:${server.address().port}/batumi`;
  const s = await setup(FAKE_DEMO_POINT);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=ru-RU'] });
  let wb;
  const pages = [];
  const shots = process.env.MERIDIAN_DEMO_SHOTS;
  const say = (m) => console.log(`# demo: ${m}`);
  try {
    // Studio in its own folder (a temp one here): the demos' task copies go there.
    say('open');
    wb = await openWorkbench(b);
    say('workbench');
    // (Russian words, as the owner sees them.)
    await wb.eval(`(() => { ST.lang = 'ru'; stRender(); return true; })()`);
    const shot = async (cdp, name) => { if (!shots) return; const r = await Promise.race([cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(5000).then(() => null)]); if (r?.data) fs.writeFileSync(path.join(shots, name), Buffer.from(r.data, 'base64')); };
    // Five examples: Remix and «an app from the site» are out of 1.5.3.
    await wb.waitFor(`document.querySelectorAll('#st-result .st-demo').length === 5`, 15000);
    await shot(wb.cdp, 'demo-0-shelf.png');
    // The demos run on the page beside Studio: a local shop page here (no network in tests).
    await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(shop)} }); return true; })()`);
    await wb.waitFor(`window.workbench.studioPoint('site').then((s) => !!s?.open)`, 15000);
    // The demo's button where it is: the table's tile, or the list under the welcome beside a site.
    const demo = async (id) => {
      const sel = await wb.waitFor(`(() => { const t = document.querySelector('#st-result .st-demo[data-demo="${id}"]'); if (t && t.getBoundingClientRect().width) return '#st-result .st-demo[data-demo="${id}"]'; const r = document.querySelector('#st-feed .st-demo-row[data-demo="${id}"]'); return r && r.getBoundingClientRect().width ? '#st-feed .st-demo-row[data-demo="${id}"]' : null; })()`, 10000);
      await click(wb, sel);
    };
    for (const [id, keys] of [['system', /потом G/], ['lens', /потом C/], ['shot', /потом S/], ['phone', /потом P/]]) {
      say(id);
      await demo(id);
      await wb.waitFor(`!!document.querySelector('#st-feed [data-demo-act="all"]')`, 20000);
      const text = await wb.eval(`document.querySelector('#st-feed').innerText`);
      assert.match(text, keys, `${id}: its gesture is told`);
      assert.match(text, /Настройках › Designer tools/, `${id}: and where the tools are turned on (off in a fresh profile)`);
      assert.doesNotMatch(text, /не запустился/, `${id}: ran`);
      const site = await wb.eval(`window.workbench.studioPoint('site')`);
      assert.equal(site.url, shop, `${id}: the page beside Studio`);
      // (The phone is a second tab with the same address: the toolkit is in the page's own one.)
      let page = null;
      for (let i = 0; i < 20 && !page; i++) {
        for (const t of (await (await fetch(`${b.base}/json/list`)).json()).filter((x) => x.type === 'page' && x.url === site.url)) {
          const p = await targetClient(t.webSocketDebuggerUrl).catch(() => null);
          if (p && await p.eval(`!!document.querySelector('meridian-toolkit')`).catch(() => false)) { page = p; break; }
          p?.close();
        }
        if (!page) await sleep(250);
      }
      assert.ok(page, `${id}: the toolkit is in the page`);
      pages.push(page);
      await shot(page.cdp || { send: page.send }, `demo-${id}-page.png`);
      await click(wb, '#st-feed [data-demo-act="all"]');
    }
    // One tab of the page for all of them (the phone demo adds the phone: the same page).
    const tabs = await b.tabs();
    assert.ok(tabs.filter((t) => t.url === shop).length <= 2, 'the page once (and its phone)');

    say('remix');
    // Remix is cut from Studio in 1.5.3: no Remix and no «app from the site» among the examples.
    assert.deepEqual(await wb.eval(`[...document.querySelectorAll('[data-demo]')].map((b) => b.dataset.demo).filter((x) => x === 'remix' || x === 'app')`), []);
    // (Its code stays behind ST_REMIX: still checked here with the flag on.)
    await wb.eval('(() => { ST_REMIX = true; stRender(); return true; })()');
    await b.eval(`localStorage.setItem('meridian.remix', '1')`);
    // Remix: nothing before «Смешать»; then the shop opens beside Studio and Remix opens on it with the wish.
    await wb.eval(`(() => { StudioWords.T.ru.demos.remix.url = ${JSON.stringify(shop)}; StudioWords.T.en.demos.remix.url = ${JSON.stringify(shop)}; return true; })()`);
    await demo('remix');
    await wb.waitFor(`!!document.querySelector('[data-demo-act="remix-go"]')`, 5000);
    assert.match(await wb.eval(`document.querySelector('#st-feed').innerText`), /2 запроса, около минуты/);
    assert.equal(await b.eval(`!!app.$.remixPanel?.open`), false, 'nothing spent before «Смешать»');
    // (What Studio asked Remix for: its panel's show() is watched.)
    await b.eval(`(() => { const p = app.$.remixPanel; const show = p.show.bind(p); window.__rx = null; p.show = (...a) => { window.__rx = JSON.parse(JSON.stringify(a[2] || null)); return show(...a); }; return true; })()`);
    await click(wb, '[data-demo-act="remix-go"]');
    await b.waitFor(`app.$.remixPanel?.open === true`, 20000);
    const asked = await b.eval('window.__rx');
    // (Studio picks YouTube among Remix's popular sources: {studio: 1, popular: ['youtube'], …}.)
    assert.deepEqual(JSON.parse(asked?.wish || '{}').popular, ['youtube']);
    assert.equal(asked?.run, true, 'it mixes at once');
    assert.equal(await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url`), shop, 'the shop in front');
    await shot(b.cdp, 'demo-remix.png');
    await wb.eval(`(() => { stDemoEnd(); ST_REMIX = false; return true; })()`);
    await b.eval(`localStorage.removeItem('meridian.remix')`);

    say('point');
    // «Ткни и скажи»: on the page beside Studio (the shop), pointing goes on; no task until the person says something.
    const before = await wb.eval(`stTerms().length`);
    await demo('point');
    await wb.waitFor(`ST.pointing === true`, 15000);
    assert.equal((await wb.eval(`window.workbench.studioPoint('site')`)).url, shop, 'point and say on the page beside');
    assert.equal(await wb.eval(`stTerms().length`), before, 'no task yet');
    assert.doesNotMatch(await wb.eval(`document.querySelector('#st-feed').innerText`), /Зерно|Заказать|зелёной/);
    await shot(b.cdp, 'demo-point.png');
  } finally {
    for (const p of pages) p?.close?.();
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// Claude Code's own controls, driven by Studio as keys in its terminal. The stand-in draws what
// 2.1.332 draws (labels from its binary): Esc Esc → «Rewind» with the person's messages and
// «(current)», ↑/↓ and Enter; then «Restore code and conversation» first, «Never mind» last; the
// message back in its input; Ctrl+L clears the input; ⇧Tab cycles «accept edits on» → «plan mode on».
const FAKE_CC_KEYS = `#!/usr/bin/python3
import json, os, subprocess, sys, time, tty
args = sys.argv
cwd = os.getcwd()
settings = json.load(open(args[args.index('--settings') + 1]))
tdir = os.path.join(cwd, '.transcripts'); os.makedirs(tdir, exist_ok=True)
tpath = os.path.join(tdir, 's1.jsonl')
def ev(event, **f):
    return json.dumps(dict(hook_event_name=event, session_id='s1', transcript_path=tpath, cwd=cwd, **f))
def hook(event, **f):
    for e in settings['hooks'].get(event, []):
        for h in e['hooks']:
            if 'secret-guard --permission' in h['command']: continue
            subprocess.run(h['command'], shell=True, input=ev(event, **f), text=True, capture_output=True)
def line(kind, content):
    with open(tpath, 'a') as f:
        f.write(json.dumps({'type': kind, 'uuid': str(time.time()), 'sessionId': 's1', 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'message': {'role': kind, 'content': content}}) + '\\n')
def log(x):
    open(os.path.join(cwd, '.keys'), 'a').write(x + '\\n')
open(tpath, 'w').close()
tty.setcbreak(0)
modes = ['', 'accept edits on', 'plan mode on']
mode = [0]
said = []
inp = ['']
def footer():
    print('\\n> ' + inp[0] + '\\n  ' + (('⏵⏵ ' + modes[mode[0]]) if mode[0] else '? for shortcuts'), flush=True)
def screen(lines):
    print('\\x1b[2J\\x1b[H' + '\\n'.join(lines), flush=True)
hook('SessionStart', model='claude-opus-5-5', source='startup')
footer()
def turn(p):
    said.append(p)
    hook('UserPromptSubmit', prompt=p)
    line('user', p)
    n = len(said)
    f = os.path.join(cwd, 'f%d.txt' % n)
    open(f, 'w').write(p)
    line('assistant', [{'type': 'tool_use', 'id': 'w%d' % n, 'name': 'Write', 'input': {'file_path': f, 'content': p}}])
    line('user', [{'type': 'tool_result', 'tool_use_id': 'w%d' % n, 'content': 'ok'}])
    line('assistant', [{'type': 'text', 'text': 'Сделал %d.' % n}])
    hook('Stop')
    footer()
state = 'input'
sel = 0
opt = 0
OPTS = ['Restore code and conversation', 'Restore conversation', 'Restore code', 'Never mind']
def draw_list():
    rows = ['Rewind', 'Restore the code and/or conversation to the point before\\u2026']
    items = said + ['(current)']
    for i, m in enumerate(items):
        rows.append((' ❯ ' if i == sel else '   ') + m.split('\\n')[0][:60])
    screen(rows)
def draw_opts():
    screen(['Rewind', '   ' + said[sel].split('\\n')[0][:60], ''] + [(' ❯ ' if i == opt else '   ') + o for i, o in enumerate(OPTS)])
buf = ''
paste = None
while True:
    got = os.read(0, 4096).decode('utf8', 'replace')
    buf += got
    while buf:
        if paste is not None:
            if '\\x1b[201~' in buf:
                a, buf = buf.split('\\x1b[201~', 1)
                inp[0] = paste + a; paste = None
            else:
                paste += buf; buf = ''
            continue
        if buf.startswith('\\x1b[200~'):
            paste = ''; buf = buf[6:]; continue
        if buf.startswith('\\x1b[Z'):
            buf = buf[3:]; log('shift-tab')
            mode[0] = (mode[0] + 1) % 3; footer(); continue
        if buf.startswith('\\x1b[A'):
            buf = buf[3:]
            if state == 'list': sel = max(0, sel - 1); draw_list()
            elif state == 'opts': opt = max(0, opt - 1); draw_opts()
            continue
        if buf.startswith('\\x1b[B'):
            buf = buf[3:]
            if state == 'list': sel = min(len(said), sel + 1); draw_list()
            elif state == 'opts': opt = min(3, opt + 1); draw_opts()
            continue
        if buf.startswith('\\x1b'):
            buf = buf[1:]
            if state == 'input' and inp[0] == '':
                state = 'esc1'
            elif state == 'esc1':
                state = 'list'; sel = len(said); log('rewind'); draw_list()
            elif state in ('list', 'opts'):
                state = 'input'; screen([]); footer()
            continue
        ch = buf[0]; buf = buf[1:]
        if state == 'esc1': state = 'input'
        if ch in '\\r\\n':
            if state == 'list':
                if sel < len(said): state = 'opts'; opt = 0; draw_opts()
            elif state == 'opts':
                log('restore %d %s' % (sel, OPTS[opt]))
                if OPTS[opt] != 'Never mind':
                    for n in range(sel + 1, len(said) + 1):
                        try: os.remove(os.path.join(cwd, 'f%d.txt' % n))
                        except OSError: pass
                    inp[0] = said[sel]; del said[sel:]
                state = 'input'; screen([]); footer()
            elif state == 'input' and inp[0]:
                p = inp[0]; inp[0] = ''; turn(p)
            continue
        if ch == '\\x0c':
            log('clear ' + inp[0].split('\\n')[0][:40]); inp[0] = ''; footer(); continue
        if state == 'input': inp[0] += ch
`;

test('Claude Code’s controls in Studio: «Изменить» rewinds to that message (conversation and code) and gives its text back; the mode menu sets plan / accept edits by ⇧Tab', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const s = await setup(FAKE_CC_KEYS);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=ru-RU'] });
  let wb;
  try {
    wb = await openWorkbench(b, s.project);
    await wb.eval(`(() => { ST.lang = 'ru'; stRender(); return true; })()`);
    await startTask(wb, 'Первая просьба');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Сделал 1.')`, 20000);
    await wb.eval(`(() => { document.querySelector('#st-input').value = 'Вторая просьба'; return true; })()`);
    await click(wb, '#st-send');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Сделал 2.')`, 20000);
    assert.ok(fs.existsSync(path.join(s.project, 'f2.txt')));
    // The mode: one button in the composer; «Сначала план» is two ⇧Tab away, «Спрашивает» one more.
    await wb.waitFor(`!document.querySelector('#st-mode').hidden`, 10000);
    assert.match(await wb.eval(`document.querySelector('#st-mode').innerText`), /Спрашивает/);
    await click(wb, '#st-mode [data-mode-open]');
    await click(wb, '#st-mode [data-mode="plan"]');
    await wb.waitFor(`document.querySelector('#st-mode .st-mode-btn').innerText.includes('Сначала план')`, 5000).catch(async (e) => {
      console.log('# cc: ' + JSON.stringify({ keys: fs.existsSync(path.join(s.project, '.keys')) ? fs.readFileSync(path.join(s.project, '.keys'), 'utf8') : '', screen: await wb.eval(`stScreen(stCurrent(), 40)`), btn: await wb.eval(`document.querySelector('#st-mode').innerHTML.slice(0, 300)`) }));
      throw e;
    });
    await click(wb, '#st-mode [data-mode-open]');
    await click(wb, '#st-mode [data-mode="edits"]');
    await wb.waitFor(`document.querySelector('#st-mode .st-mode-btn').innerText.includes('Правит сам')`, 5000);
    await click(wb, '#st-mode [data-mode-open]');
    await click(wb, '#st-mode [data-mode="ask"]');
    await wb.waitFor(`document.querySelector('#st-mode .st-mode-btn').innerText.includes('Спрашивает')`, 5000);
    // «Изменить» on the second message: asks first, then goes back; its file is gone, its text in the box.
    await click(wb, '#st-feed [data-edit="1"]');
    await wb.waitFor(`!!document.querySelector('[data-edit-go]')`, 5000);
    assert.match(await wb.eval(`document.querySelector('.st-edit-ask').innerText`), /изменения файлов/);
    await click(wb, '[data-edit-go]');
    await wb.waitFor(`document.querySelector('#st-input').value === 'Вторая просьба'`, 15000);
    const keys = fs.readFileSync(path.join(s.project, '.keys'), 'utf8');
    assert.match(keys, /rewind\nrestore 1 Restore code and conversation\nclear Вторая просьба/);
    assert.ok(!fs.existsSync(path.join(s.project, 'f2.txt')), 'the code is back');
    const feed = await wb.eval(`document.querySelector('#st-feed').innerText`);
    assert.doesNotMatch(feed, /Сделал 2\./);
    assert.match(feed, /Вернулись к сообщению/);
    // Sent again (changed), with a picture pasted into the box: a new turn after the cut; Claude Code
    // gets the picture's path, the chat shows its name.
    await wb.eval(`(() => { const bin = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg=='); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const dt = new DataTransfer(); dt.items.add(new File([u], 'ref.png', { type: 'image/png' }));
      document.querySelector('#st-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    await wb.waitFor(`!!document.querySelector('#st-chips .st-attached')`, 10000);
    await wb.eval(`(() => { document.querySelector('#st-input').value = 'Вторая, но иначе'; return true; })()`);
    await click(wb, '#st-send');
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('Вторая, но иначе')`, 20000);
    await wb.waitFor(`document.querySelector('#st-feed').innerText.includes('картинка: ref.png')`, 10000);
    const sent = fs.readFileSync(path.join(s.project, 'f2.txt'), 'utf8');
    const pic = sent.match(/^- (.+\.png)$/m)?.[1];
    assert.ok(pic && fs.existsSync(pic), 'the picture is on disk where Claude Code reads it');
  } finally {
    wb?.close();
    await b.close();
    cleanup(s.project, s.bin, s.profile);
  }
});

// A page target by its own id (two tabs can share an address: the example and its phone).
async function targetClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  let seq = 0;
  const waiting = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  return { send, eval: evaluate, close: () => ws.close() };
}

// beta5.3 (owner's screenshots 28.11): beside a site Studio keeps only its chat's share and the site
// gets the rest (the share the person drags is kept); the Studio | Workbench switch stands in one
// place in both modes; «Телефон рядом» shows the phone where the page was (no orphan tab), the mouse
// stays a mouse there (no touch cursor leaking onto the window), and the next demo puts the page back.
for (const W of [1280, 1440, 1728, 2560]) {
  // (The page coming back in sight after the phone needs new frames: not while the screen is locked.)
  test(`At ${W} px: the switch never moves, the site gets the larger share, the phone shows and goes`, { skip: (process.platform === 'win32' && 'the stand-in is a Python script') || NEEDS_FRAMES }, async () => {
    const http = await import('node:http');
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>Other</title><h1>Other site</h1>'); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const other = `http://127.0.0.1:${server.address().port}/`;
    const s = await setup(FAKE_DEMO_POINT);
    const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=ru-RU', `--window-size=${W},900`] });
    let wb;
    const pages = [];
    const shots = process.env.MERIDIAN_DEMO_SHOTS;
    const shot = async (name) => { if (!shots) return; const r = await Promise.race([b.cdp.send('Page.captureScreenshot', { format: 'png' }), sleep(5000).then(() => null)]); if (r?.data) fs.writeFileSync(path.join(shots, `${W}-${name}.png`), Buffer.from(r.data, 'base64')); };
    try {
      wb = await openWorkbench(b);
      await wb.eval(`(() => { ST.lang = 'ru'; stRender(); return true; })()`);
      const box = () => wb.eval(`(() => { const r = document.querySelector('#st-switch-dock .st-switch').getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)); })()`);
      const inStudio = await box();
      await click(wb, '#st-switch-dock [data-view="workbench"]');
      await wb.waitFor(`document.querySelector('#studio').hidden`, 5000);
      assert.deepEqual(await box(), inStudio, 'the switch stays put');
      // Nothing in the Workbench's top bar under it.
      const under = await wb.eval(`(() => { const d = document.querySelector('#st-switch-dock').getBoundingClientRect(); return [...document.querySelectorAll('#topbar > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.hidden && r.right > d.left + 1; }).map((e) => e.id || e.className); })()`);
      assert.deepEqual(under, []);
      await shot('workbench-bar');
      await click(wb, '#st-switch-dock [data-view="studio"]');
      await wb.waitFor(`!document.querySelector('#studio').hidden`, 5000);
      assert.deepEqual(await box(), inStudio);

      // A demo on the page beside Studio (a local one here); the split opens at about half each (0448).
      const beside = `${other}demo`;
      await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(beside)} }); return true; })()`);
      await wb.waitFor(`window.workbench.studioPoint('site').then((s) => !!s?.open)`, 15000);
      await wb.waitFor(`!!document.querySelector('#st-result .st-demo[data-demo="system"], #st-feed .st-demo-row[data-demo="system"]')`, 10000);
      await click(wb, (await wb.eval(`document.querySelector('#st-result .st-demo[data-demo="system"]')?.getBoundingClientRect().width ? '#st-result .st-demo[data-demo="system"]' : '#st-feed .st-demo-row[data-demo="system"]'`)));
      await wb.waitFor(`!!document.querySelector('#st-feed [data-demo-act="all"]')`, 20000);
      const site = await wb.eval(`window.workbench.studioPoint('site')`);
      const example = await b.page(site.url);
      pages.push(example);
      await wb.waitFor(`window.innerWidth < ${Math.round(W * 0.6)}`, 5000);
      const studioW = await wb.eval('window.innerWidth');
      const siteW = await example.eval('window.innerWidth');
      if (Math.abs(siteW - studioW) >= Math.max(studioW, siteW) * 0.2) console.log('# split: ' + JSON.stringify(await b.eval(`(() => { const cr = app.$.contentRegion; return { ratio: getComputedStyle(cr).getPropertyValue('--split-ratio'), tabs: [...app.$.tabstrip.tabs_.values()].filter((t) => t.split).map((t) => [t.url, JSON.stringify(t.split)]) }; })()`).catch((e) => e.message)));
      assert.ok(Math.abs(siteW - studioW) < Math.max(studioW, siteW) * 0.2, `about half each: site ${siteW} vs Studio ${studioW}`);
      assert.ok(siteW > W * 0.35, `the site is no narrow strip (${siteW} of ${W})`); // (1280: 494 = half of what the sidebar leaves)
      assert.ok(studioW >= 300, `Studio ${studioW} keeps its chat`);
      assert.equal(await wb.eval(`!!document.querySelector('#st-result .st-r-site, #st-result .st-chrome')`), false, 'no empty browser frame beside a site');
      await shot('demo-system');

      // «Телефон рядом»: the phone where the page was, a touch screen to the page, a mouse to the mouse.
      await click(wb, '#st-feed [data-demo-act="all"]');
      // (Studio at about half the window: the cards are on its table when it's wide, else in the chat.)
      await click(wb, await wb.waitFor(`(() => { const t = document.querySelector('#st-result .st-demo[data-demo="phone"]'); if (t?.getBoundingClientRect().width) return '#st-result .st-demo[data-demo="phone"]'; const r = document.querySelector('#st-feed .st-demo-row[data-demo="phone"]'); return r?.getBoundingClientRect().width ? '#st-feed .st-demo-row[data-demo="phone"]' : null; })()`, 5000));
      await wb.waitFor(`!!document.querySelector('#st-feed [data-demo-act="all"]')`, 20000);
      const list = async () => (await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page' && t.url === beside);
      let phone = null;
      for (let i = 0; i < 60 && !phone; i++) {
        for (const t of await list()) {
          const p = await targetClient(t.webSocketDebuggerUrl).catch(() => null);
          if (!p) continue;
          const st = await p.eval(`({ w: innerWidth, touch: navigator.maxTouchPoints, vis: document.visibilityState })`).catch(() => null);
          if (st?.w === 393 && st.vis === 'visible') { phone = p; break; }
          p.close();
        }
        if (!phone) await sleep(250);
      }
      if (!phone) { await shot('phone-missing'); console.log('# phone missing, pages: ' + JSON.stringify((await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page').map((t) => t.url.slice(0, 60))) + ' site vis: ' + await example.eval('document.visibilityState + " " + innerWidth').catch((e) => e.message)); console.log('# phone missing: ' + JSON.stringify(await wb.eval(`[...document.querySelectorAll('#st-feed .st-msg, #st-feed .st-say')].slice(-4).map((e) => e.textContent.trim().slice(0, 160))`).catch((e) => e.message))); }
      assert.ok(phone, 'a 393 px phone in sight');
      pages.push(phone);
      assert.ok(await phone.eval('navigator.maxTouchPoints > 0'), 'the page sees a touch screen');
      await phone.eval(`(() => { window.__pt = []; addEventListener('pointerdown', (e) => window.__pt.push(e.pointerType), true); return true; })()`);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await phone.send('Input.dispatchMouseEvent', { type, x: 100, y: 200, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
      assert.deepEqual(await phone.eval('window.__pt'), ['mouse'], 'the mouse stays a mouse (no touch cursor)');
      assert.equal(await example.eval('document.visibilityState'), 'hidden', 'the phone stands where the page was');
      // MERIDIAN_SHOT_DIR: what the phone looks like, kept for a person to look at.
      if (process.env.MERIDIAN_SHOT_DIR) await b.screenshot(path.join(process.env.MERIDIAN_SHOT_DIR, `studio-phone-${await b.eval('innerWidth')}.png`));
      await shot('demo-phone');
      // The next demo: the phone goes, the page is back; one example tab.
      await click(wb, '#st-feed [data-demo-act="all"]');
      // (The phone goes and the page comes back beside Studio a moment later.)
      await example.waitFor(`document.visibilityState === 'visible'`, 8000).catch(async (e) => {
        console.log('# page not back: ' + JSON.stringify({ tabs: (await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page').map((t) => t.url.slice(0, 50)),
          split: await b.eval(`[...app.$.tabstrip.tabs_.values()].filter((t) => t.splitId || t.split).map((t) => t.url.slice(0, 50))`).catch((x) => x.message),
          active: await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url`).catch((x) => x.message), vis: await example.eval('document.visibilityState + " " + innerWidth') }));
        throw e;
      });
      const lens = await wb.waitFor(`(() => { const t = document.querySelector('#st-result .st-demo[data-demo="lens"]'); if (t?.getBoundingClientRect().width) return '#st-result .st-demo[data-demo="lens"]'; const r = document.querySelector('#st-feed .st-demo-row[data-demo="lens"]'); return r?.getBoundingClientRect().width ? '#st-feed .st-demo-row[data-demo="lens"]' : null; })()`, 5000);
      await sleep(300);
      await click(wb, lens);
      await wb.waitFor(`!!document.querySelector('#st-feed [data-demo-act="all"]')`, 20000).catch(async (e) => {
        console.log('# lens: ' + JSON.stringify({ feed: await wb.eval(`document.querySelector('#st-feed').innerText.slice(0, 300)`), site: await wb.eval(`window.workbench.studioPoint('site')`), z: (await list()).length, tabs: await b.tabs() }));
        throw e;
      });
      for (let i = 0; i < 40 && (await list()).length !== 1; i++) await sleep(250);
      assert.equal((await list()).length, 1, 'one example tab');
      await example.waitFor(`document.visibilityState === 'visible'`, 5000).catch(async (e) => {
        console.log('# page hidden after lens: ' + JSON.stringify({ tabs: (await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page').map((t) => t.url.slice(0, 50)),
          active: await b.eval(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url`).catch((x) => x.message), vis: await example.eval('document.visibilityState + " " + innerWidth + " " + location.href').catch((x) => x.message), wbw: await wb.eval('innerWidth') }));
        throw e;
      });

      // The share the person drags is kept: drag the split's handle, then another site opens with it.
      const h = await b.eval(`(() => { const cr = app.$.contentRegion; const el = cr.shadowRoot?.querySelector('#splitHandle') || cr.querySelector('#splitHandle'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      assert.ok(h, 'the split has a handle');
      const to = h.x + Math.round(W * 0.12);
      await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h.x, y: h.y, button: 'none' });
      await b.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: h.x, y: h.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 6; i++) await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h.x + ((to - h.x) * i) / 6, y: h.y, button: 'left', buttons: 1 });
      await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to, y: h.y, button: 'left', clickCount: 1 });
      await sleep(400);
      const dragged = await wb.eval('window.innerWidth');
      assert.ok(dragged > studioW + 40, `dragged ${dragged} > ${studioW}`);
      await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(other)} }); return true; })()`);
      const o = await b.page(other);
      pages.push(o);
      await o.waitFor(`document.readyState === 'complete'`);
      await sleep(400);
      const again = await wb.eval('window.innerWidth');
      assert.ok(Math.abs(again - dragged) < 24, `kept: ${again} ≈ ${dragged}`);
    } finally {
      for (const p of pages) p?.close?.();
      wb?.close();
      await b.close();
      server.close();
      cleanup(s.project, s.bin, s.profile);
    }
  });
}

// beta5.2's crash (28.11 14:48, ToolkitTabHelper::Phone): the phone opened and closed again and
// again, then the page closed while its phone is up — the browser lives on.
test('The phone, open and closed four times, then its page closed mid-poll: no crash', { skip: process.platform === 'win32' && 'the stand-in is a Python script' }, async () => {
  const http = await import('node:http');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>Page</title><h1>A page</h1>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const beside = `http://127.0.0.1:${server.address().port}/`;
  const s = await setup(FAKE_DEMO_POINT);
  const b = await launch(['about:blank'], { profile: s.profile, args: [...s.args, '--lang=ru-RU'] });
  let wb;
  try {
    wb = await openWorkbench(b);
    await wb.eval(`(() => { ST.lang = 'ru'; stRender(); return true; })()`);
    // (The page beside Studio the demos use: a local one here.)
    await wb.eval(`(() => { window.workbench.toHost({ type: 'studio-site', url: ${JSON.stringify(beside)} }); return true; })()`);
    await wb.waitFor(`window.workbench.studioPoint('site').then((x) => !!x?.open)`, 15000);
    const pageTabs = async () => (await (await fetch(`${b.base}/json/list`)).json()).filter((t) => t.type === 'page' && t.url === beside);
    for (let i = 0; i < 4; i++) {
      // (As a demo does: the page back beside Studio first, then the phone.)
      await wb.waitFor(`window.workbench.studioPoint('site').then((x) => x.open)`, 5000);
      await sleep(400);
      await wb.eval(`window.workbench.studioPoint('reload')`);
      await sleep(900);
      assert.equal(await wb.eval(`window.workbench.studioDemo('tool', 'phone')`), true);
      for (let j = 0; j < 80 && (await pageTabs()).length < 2; j++) await sleep(150);
      if ((await pageTabs()).length !== 2) console.log('# phone: ' + JSON.stringify({ tabs: await b.tabs(), z: (await pageTabs()).map((t) => t.url), split: await b.eval(`[...app.$.tabstrip.tabs_.values()].map((t) => [t.title, t.isActive, !!t.split])`).catch((e) => e.message) }));
      assert.equal((await pageTabs()).length, 2, `phone ${i + 1} open`);
      if (i === 0 && process.env.MERIDIAN_SHOT_DIR) { await sleep(1500); await b.screenshot(path.join(process.env.MERIDIAN_SHOT_DIR, 'studio-phone-open.png')); }
      assert.equal(await wb.eval(`window.workbench.studioDemo('tool', 'reset')`), true);
      for (let j = 0; j < 40 && (await pageTabs()).length > 1; j++) await sleep(150);
      assert.equal((await pageTabs()).length, 1, `phone ${i + 1} closed`);
    }
    // Up once more, then the page itself goes while the toolkit polls it.
    await wb.eval(`window.workbench.studioDemo('tool', 'phone')`);
    for (let j = 0; j < 40 && (await pageTabs()).length < 2; j++) await sleep(150);
    // (The page and its phone share the address: both go, one right after the other.)
    for (const t of await pageTabs()) await fetch(`${b.base}/json/close/${t.id}`);
    await sleep(1500);
    assert.equal(await b.eval('1 + 1'), 2, 'the browser lives');
    assert.equal(typeof (await wb.eval(`window.workbench.studioDemo('tool', 'reset')`)), 'boolean');
  } finally {
    wb?.close();
    await b.close();
    server.close();
    cleanup(s.project, s.bin, s.profile);
  }
});
