// Studio and Codex's plan: a document with a card, not tags in the chat. Notes go back to Codex, which
// stays in its Plan mode; «Start» answers the menu it shows on its own screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const FAKE = `#!/usr/bin/env python3
import sys, os, json, time, tty, uuid
args = sys.argv[1:]
if '--help' in args or '--version' in args:
    print('codex-cli 0.180.0'); sys.exit(0)
sid, cwd = str(uuid.uuid4()), os.getcwd()
rec = os.path.join(os.environ['HOME'], time.strftime('.codex/sessions/%Y/%m/%d/rollout-%Y-%m-%dT%H-%M-%S-') + sid + '.jsonl')
os.makedirs(os.path.dirname(rec), exist_ok=True)
n = 0
def put(kind, payload):
    global n
    n += 1
    at = time.strftime('%Y-%m-%dT%H:%M:%S.', time.gmtime()) + '%03dZ' % (n % 1000)
    open(rec, 'a').write(json.dumps({'timestamp': at, 'ordinal': n, 'type': kind, 'payload': payload}) + chr(10))
def said(role, text):
    put('response_item', {'type': 'message', 'role': role, 'content': [{'type': 'input_text' if role == 'user' else 'output_text', 'text': text}]})
put('session_meta', {'id': sid, 'cwd': cwd, 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())})
fd = sys.stdin.fileno(); tty.setraw(fd)
out = lambda s: (sys.stdout.write(s), sys.stdout.flush())
state = lambda s: out('\\x1b]7501;state=' + s + ':app=codex\\x1b\\\\')
ROWS = ['Yes, implement this plan', 'Yes, clear context and implement', 'No, stay in Plan mode']
menu, buf, version = -1, '', 0
def draw():
    out('\\x1b[2J\\x1b[H')
    if menu < 0:
        out('\\u203a Ask Codex to do anything\\r\\n'); return
    out('  Implement this plan?\\r\\n\\r\\n')
    for i, r in enumerate(ROWS):
        out(('\\u203a ' if i == menu else '  ') + str(i + 1) + '. ' + r + '\\r\\n')
    out('\\r\\n  enter select \\u00b7 esc back\\r\\n')
def message(text):
    global menu, version
    state('working'); said('user', text)
    if text == 'Use a helper':
        kid = str(uuid.uuid4())
        with open(rec.replace(sid, kid), 'a') as f:
            line = lambda kind, p, i: f.write(json.dumps({'timestamp': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime()), 'ordinal': i, 'type': kind, 'payload': p}) + chr(10))
            line('session_meta', {'id': kid, 'cwd': cwd, 'parent_thread_id': sid, 'agent_path': '/root/count_files'}, 1)
            line('response_item', {'type': 'message', 'role': 'assistant', 'content': [{'type': 'output_text', 'text': 'There are three files.'}]}, 2)
            line('event_msg', {'type': 'task_complete'}, 3)
        put('response_item', {'type': 'function_call', 'call_id': 'h1', 'name': 'spawn_agent', 'arguments': json.dumps({'task_name': 'count_files', 'message': 'Count the files'})})
        put('response_item', {'type': 'function_call_output', 'call_id': 'h1', 'output': json.dumps({'task_name': 'count_files'})})
        said('assistant', 'The helper counted.')
        state('idle'); draw(); return
    if text == 'Implement the plan.':
        said('assistant', 'Built the cart.')
    else:
        version += 1
        said('assistant', 'Here is what I would do.\\n\\n<proposed_plan>\\n# Cart, version %d\\n\\n- Add a total\\n- Test it\\n</proposed_plan>' % version)
        menu = 0
    state('idle'); draw()
state('idle'); draw()
while True:
    c = os.read(fd, 65536).decode()
    if menu >= 0:
        if c in ('\\x1b[A', '\\x1bOA'): menu = max(0, menu - 1); draw()
        elif c in ('\\x1b[B', '\\x1bOB'): menu = min(2, menu + 1); draw()
        elif c in ('\\r', '1', '2', '3'):
            picked, menu = (menu if c == '\\r' else int(c) - 1), -1
            if picked == 0: message('Implement the plan.')
            else: draw()
        continue
    buf += c.replace('\\x1b[200~', '').replace('\\x1b[201~', '')
    if buf.endswith('\\r'):
        text, buf = buf.strip(), ''
        if text: message(text)
`;

// Windows: the same stand-in in node, behind npm's codex.cmd wrapper.
function fakeJs(home) {
  const fs = require('fs'), path = require('path'), crypto = require('crypto');
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('--version')) { console.log('codex-cli 0.180.0'); process.exit(0); }
  const sid = crypto.randomUUID(), cwd = process.cwd();
  const p2 = (x) => String(x).padStart(2, '0');
  const d = new Date();
  const [Y, M, D] = [String(d.getFullYear()), p2(d.getMonth() + 1), p2(d.getDate())];
  const rec = path.join(home, '.codex', 'sessions', Y, M, D, `rollout-${Y}-${M}-${D}T${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}-${sid}.jsonl`);
  fs.mkdirSync(path.dirname(rec), { recursive: true });
  const utc = () => new Date().toISOString().slice(0, 19);
  let n = 0;
  const put = (type, payload) => {
    n += 1;
    fs.appendFileSync(rec, JSON.stringify({ timestamp: `${utc()}.${String(n % 1000).padStart(3, '0')}Z`, ordinal: n, type, payload }) + '\n');
  };
  const said = (role, text) => put('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] });
  put('session_meta', { id: sid, cwd, timestamp: `${utc()}.000Z` });
  process.stdin.setRawMode(true);
  const out = (s) => process.stdout.write(s);
  const state = (s) => out('\x1b]7501;state=' + s + ':app=codex\x1b\\');
  const ROWS = ['Yes, implement this plan', 'Yes, clear context and implement', 'No, stay in Plan mode'];
  let menu = -1, buf = '', version = 0;
  const draw = () => {
    out('\x1b[2J\x1b[H');
    if (menu < 0) return out('\u203a Ask Codex to do anything\r\n');
    out('  Implement this plan?\r\n\r\n');
    ROWS.forEach((r, i) => out((i === menu ? '\u203a ' : '  ') + (i + 1) + '. ' + r + '\r\n'));
    out('\r\n  enter select \u00b7 esc back\r\n');
  };
  const message = (text) => {
    state('working'); said('user', text);
    if (text === 'Use a helper') {
      const kid = crypto.randomUUID(), at = `${utc()}.000Z`;
      const line = (type, payload, ordinal) => fs.appendFileSync(rec.replace(sid, kid), JSON.stringify({ timestamp: at, ordinal, type, payload }) + '\n');
      line('session_meta', { id: kid, cwd, parent_thread_id: sid, agent_path: '/root/count_files' }, 1);
      line('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'There are three files.' }] }, 2);
      line('event_msg', { type: 'task_complete' }, 3);
      put('response_item', { type: 'function_call', call_id: 'h1', name: 'spawn_agent', arguments: JSON.stringify({ task_name: 'count_files', message: 'Count the files' }) });
      put('response_item', { type: 'function_call_output', call_id: 'h1', output: JSON.stringify({ task_name: 'count_files' }) });
      said('assistant', 'The helper counted.');
      state('idle'); draw(); return;
    }
    if (text === 'Implement the plan.') said('assistant', 'Built the cart.');
    else {
      version += 1;
      said('assistant', `Here is what I would do.\n\n<proposed_plan>\n# Cart, version ${version}\n\n- Add a total\n- Test it\n</proposed_plan>`);
      menu = 0;
    }
    state('idle'); draw();
  };
  state('idle'); draw();
  process.stdin.on('data', (chunk) => {
    const c = chunk.toString();
    if (menu >= 0) {
      if (c === '\x1b[A' || c === '\x1bOA') { menu = Math.max(0, menu - 1); draw(); }
      else if (c === '\x1b[B' || c === '\x1bOB') { menu = Math.min(2, menu + 1); draw(); }
      else if (['\r', '1', '2', '3'].includes(c)) {
        const picked = c === '\r' ? menu : Number(c) - 1;
        menu = -1;
        if (picked === 0) message('Implement the plan.');
        else draw();
      }
      return;
    }
    buf += c.replaceAll('\x1b[200~', '').replaceAll('\x1b[201~', '');
    if (buf.endsWith('\r')) {
      const text = buf.trim();
      buf = '';
      if (text) message(text);
    }
  });
}

const putStandIn = (bin, home) => {
  if (process.platform !== 'win32') return fs.writeFileSync(path.join(bin, 'codex'), FAKE.replace("os.environ['HOME']", JSON.stringify(home)), { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'codex.js'), `(${fakeJs})(${JSON.stringify(home)});\n`);
  fs.writeFileSync(path.join(bin, 'codex.cmd'), `@"${process.execPath}" --no-warnings "%~dp0codex.js" %*\r\n`);
};

test('Studio: Codex’s plan as a document, notes on it, a new version, the start; its helper’s work', async () => {
  const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
  const project = tmp('meridian-cp-'), home = tmp('meridian-e2e-agent-home-'), bin = tmp('meridian-e2e-bin-');
  putStandIn(bin, home);
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-agent-home=${home}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
    await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
    if (!(await wb.eval('!!S.project'))) {
      await wb.eval(`document.querySelector('#open-folder').click()`);
      await wb.waitFor('!!S.project');
    }
    await wb.eval(`launch('codex').then((t) => !!t)`);
    await wb.waitFor(`stScreen(S.terms[0]).includes('Ask Codex')`, 20000);
    await wb.eval(`(stShow('studio'), stOpenChat(S.terms[0].id), true)`);
    const say = async (text) => {
      await wb.eval(`(document.querySelector('#st-input').value = ${JSON.stringify(text)}, document.querySelector('#st-input').dispatchEvent(new Event('input', { bubbles: true })), stSubmit(), true)`);
    };
    const feed = `(document.querySelector('#st-feed')?.innerText || '')`;
    const click = async (sel) => { await wb.waitFor(`!!document.querySelector(${JSON.stringify(sel)})?.offsetWidth`, 10000); await wb.eval(`document.querySelector(${JSON.stringify(sel)}).click()`); };
    await say('Plan a cart');
    await wb.waitFor(`!!document.querySelector('.st-plan-card')`, 20000);
    assert.equal(await wb.eval(`stStatus(S.terms[0])`), 'needs');
    assert.match(await wb.eval(feed), /Cart, version 1/);
    assert.doesNotMatch(await wb.eval(feed), /proposed_plan/);
    assert.equal(await wb.eval(`document.querySelectorAll('.st-plan-card [data-plan="ask"]').length`), 0);
    await click('.st-plan-card [data-plan="open"]');
    await wb.waitFor(`document.querySelector('#st-pbody')?.innerText.includes('Add a total')`, 5000);
    if (process.env.MERIDIAN_SHOTS) {
      const r = await wb.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'codex-plan.png'), Buffer.from(r.data, 'base64'));
    }
    // A note: Codex stays in its Plan mode and gets it as a message.
    await click('[data-pladd="1"]');
    await wb.waitFor(`!!document.querySelector('[data-plnote] textarea')`, 5000);
    await wb.eval(`(() => { const x = document.querySelector('[data-plnote] textarea'); x.value = 'With tax'; x.dispatchEvent(new Event('input', { bubbles: true })); x.form.requestSubmit(); })()`);
    await click('.st-pl-foot [data-plan="notes"]');
    await wb.waitFor(`${feed}.includes('Cart, version 2')`, 20000).catch(async (e) => { throw new Error(`${e.message.slice(0, 200)}\nSCREEN: ${await wb.eval('stScreen(S.terms[0])')}`); });
    assert.match(await wb.eval(`stTask(S.terms[0]).model.turns.at(-1).prompt`), /With tax/);
    await click('.st-plan-card [data-plan="edits"]');
    await wb.waitFor(`${feed}.includes('Built the cart.')`, 20000);
    await wb.waitFor(`!document.querySelector('.st-plan-card') && stTask(S.terms[0]).model.planDoc.state === 'ok'`, 5000);
    // A helper: its row under the answer, its work in the panel.
    await say('Use a helper');
    await wb.waitFor(`${feed}.includes('The helper counted.')`, 20000);
    await wb.waitFor(`/count files[^]*done/.test(document.querySelector('.st-hps')?.innerText || '')`, 15000);
    await click('.st-hps [data-helper]');
    await wb.waitFor(`document.querySelector('#st-pbody')?.innerText.includes('There are three files.')`, 10000);
    if (process.env.MERIDIAN_SHOTS) {
      const r = await wb.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.MERIDIAN_SHOTS, 'codex-helper.png'), Buffer.from(r.data, 'base64'));
    }
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, home, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
