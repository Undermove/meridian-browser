// Gemini, Qwen Code and Droid tell Meridian what they do through their own hooks, given for the session
// only: working, waiting for the person, done, and which session it is. With the hooks off, nothing is
// claimed (Studio reads the screen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs the hooks of the settings file it was given, as the agent does: the event's JSON on stdin, and
// (Gemini) no variable that looks like a secret unless the file allows it.
const FAKE = `#!/usr/bin/env python3
import sys, os, json, subprocess
kind, args = os.path.basename(sys.argv[0]), sys.argv[1:]
if '--help' in args or '--version' in args:
    print('1.0.0\\n  --settings <path>  --model <m>'); sys.exit(0)
where = {'gemini': os.environ.get('GEMINI_CLI_SYSTEM_DEFAULTS_PATH'), 'qwen': os.environ.get('QWEN_CODE_SYSTEM_DEFAULTS_PATH'), 'droid': args[args.index('--settings') + 1] if '--settings' in args else None}[kind]
conf = json.load(open(where)) if where else {}
allowed = conf.get('security', {}).get('environmentVariableRedaction', {}).get('allowed', [])
env = {k: v for k, v in os.environ.items() if kind != 'gemini' or k in allowed or 'TOKEN' not in k}
NAMES = {'UserPromptSubmit': 'BeforeAgent', 'PreToolUse': 'BeforeTool', 'PostToolUse': 'AfterTool', 'Stop': 'AfterAgent'} if kind == 'gemini' else {}
def fire(event, **more):
    name = NAMES.get(event, event)
    for group in conf.get('hooks', {}).get(name, []):
        for h in group['hooks']:
            out = subprocess.run(h['command'], shell=True, env=env, capture_output=True, text=True, input=json.dumps({'hook_event_name': name, 'session_id': kind + '-s1', 'cwd': os.getcwd(), 'transcript_path': '/nowhere', **more}))
            if out.stdout.strip():
                print('NOISE ' + out.stdout)
fire('SessionStart', source='startup')
print('READY', flush=True)
for line in sys.stdin:
    said = line.strip()
    if said == 'go':
        fire('UserPromptSubmit', prompt='go')
        fire('PreToolUse', tool_name='write_file', tool_input={'file_path': os.path.join(os.getcwd(), 'made.txt'), 'content': 'x'})
    elif said == 'ask':
        fire('Notification', message='Run npm test?', notification_type='ToolPermission' if kind == 'gemini' else 'permission_prompt')
    elif said == 'end':
        fire('PostToolUse', tool_name='write_file', tool_input={'file_path': os.path.join(os.getcwd(), 'made.txt')})
        fire('Stop')
    print('DID ' + said, flush=True)
`;

// Windows: the same stand-in in node, behind npm's kind.cmd wrapper.
const FAKE_JS = String.raw`const { spawnSync } = require('child_process'); const fs = require('fs'); const path = require('path'); const readline = require('readline');
const kind = path.basename(process.argv[1], '.js'), args = process.argv.slice(2);
if (args.includes('--help') || args.includes('--version')) { console.log('1.0.0\n  --settings <path>  --model <m>'); process.exit(0); }
const where = { gemini: process.env.GEMINI_CLI_SYSTEM_DEFAULTS_PATH, qwen: process.env.QWEN_CODE_SYSTEM_DEFAULTS_PATH, droid: args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null }[kind];
const conf = where ? JSON.parse(fs.readFileSync(where, 'utf8')) : {};
const allowed = conf.security?.environmentVariableRedaction?.allowed || [];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => kind !== 'gemini' || allowed.includes(k) || !k.includes('TOKEN')));
const NAMES = kind === 'gemini' ? { UserPromptSubmit: 'BeforeAgent', PreToolUse: 'BeforeTool', PostToolUse: 'AfterTool', Stop: 'AfterAgent' } : {};
function fire(event, more = {}) {
  const name = NAMES[event] || event;
  for (const group of conf.hooks?.[name] || []) for (const h of group.hooks) {
    const out = spawnSync(h.command, { shell: true, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: name, session_id: kind + '-s1', cwd: process.cwd(), transcript_path: '/nowhere', ...more }) });
    if ((out.stdout || '').trim()) console.log('NOISE ' + out.stdout);
    if (out.status) console.log('HOOKFAIL ' + out.status + ' ' + (out.stderr || '').slice(0, 300));
  }
}
fire('SessionStart', { source: 'startup' });
console.log('READY');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const said = line.trim();
  if (said === 'go') { fire('UserPromptSubmit', { prompt: 'go' }); fire('PreToolUse', { tool_name: 'write_file', tool_input: { file_path: path.join(process.cwd(), 'made.txt'), content: 'x' } }); }
  else if (said === 'ask') fire('Notification', { message: 'Run npm test?', notification_type: kind === 'gemini' ? 'ToolPermission' : 'permission_prompt' });
  else if (said === 'end') { fire('PostToolUse', { tool_name: 'write_file', tool_input: { file_path: path.join(process.cwd(), 'made.txt') } }); fire('Stop'); }
  console.log('DID ' + said);
});`;
const putStandIn = (bin, k) => {
  if (process.platform !== 'win32') return fs.writeFileSync(path.join(bin, k), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, k + '.js'), FAKE_JS);
  fs.writeFileSync(path.join(bin, k + '.cmd'), `@"${process.execPath}" "%~dp0${k}.js" %*\r\n`);
};

test('Gemini, Qwen Code and Droid report working, waiting and done through their own hooks', async () => {
  const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
  const project = tmp('meridian-ah-'), home = tmp('meridian-e2e-agent-home-'), bin = tmp('meridian-e2e-bin-'), profile = tmp('meridian-e2e-');
  const kinds = ['gemini', 'qwen', 'droid'];
  for (const k of kinds) putStandIn(bin, k);
  const b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-agent-home=${home}`, '--meridian-no-notify'] });
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`typeof S === 'object' && (!document.querySelector('#welcome').hidden || !!S.project)`, 15000);
    if (!(await wb.eval('!!S.project'))) {
      await wb.eval(`document.querySelector('#open-folder').click()`);
      await wb.waitFor('!!S.project');
    }
    const textOf = (i) => `(() => { const a = S.terms[${i}].xterm.buffer.active; return [...Array(a.length).keys()].map((k) => a.getLine(k)?.translateToString(true)).join('\\n'); })()`;
    for (const [i, k] of kinds.entries()) {
      await wb.eval(`launch('${k}').then((t) => !!t)`);
      await wb.waitFor(`${textOf(i)}.includes('READY')`, 20000);
      const state = `SessionStatus.get(S.terms[${i}].id)?.state`;
      const say = (s) => wb.eval(`(wb.ptyWrite(S.terms[${i}].id, '${s}\\r'), true)`);
      await wb.waitFor(`${state} === 'idle'`, 10000);
      await say('go');
      await wb.waitFor(`${state} === 'working'`, 10000);
      await wb.waitFor(`S.terms[${i}].sessionId === '${k}-s1'`, 10000);
      await say('ask');
      await wb.waitFor(`${state} === 'needs'`, 10000);
      await say('yes');
      await wb.waitFor(`${state} === 'working'`, 10000);
      await say('end');
      await wb.waitFor(`['idle', 'done'].includes(${state})`, 10000);
      await wb.waitFor(`SessionStatus.edits(S.terms[${i}].id).some((e) => e.path === 'made.txt')`, 5000);
      assert.doesNotMatch(await wb.eval(textOf(i)), /HOOKFAIL/, 'its hooks run');
      assert.doesNotMatch(await wb.eval(textOf(i)), /NOISE/, 'the hook prints nothing: Gemini takes only JSON there');
      await sleep(3500);  // (a look for its record doesn't take the session's name back)
      assert.equal(await wb.eval(`S.terms[${i}].sessionId`), `${k}-s1`);
    }
  } finally {
    try { wb?.close(); } catch {}
    await b.close();
    for (const d of [project, home, bin, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
});
