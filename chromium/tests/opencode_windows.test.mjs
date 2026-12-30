// Windows: OpenCode 2 is told apart from 1 by its --help, as npm installs it (opencode.cmd around a
// script). A 2 (its help lists --standalone) starts with --standalone and Studio's settings in
// OPENCODE_CONFIG_CONTENT, Meridian's tools among them; a 1 starts without the flag, its settings in
// a private file (OPENCODE_CONFIG). The stand-ins are node scripts, so this runs on Windows, where
// agents_unittest's and providers' checks of the same thing (POSIX, Python stand-ins) are skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
for (const v2 of [true, false]) {
  test(`OpenCode ${v2 ? '2 (--standalone in its help) starts on its own server, with Studio\'s settings' : '1 starts as before, its settings in a file'}`, { skip: process.platform !== 'win32' && 'Windows only: npm\'s .cmd wrapper' }, async () => {
    const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-oc-')));
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-agent-home-')));
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
    const log = path.join(home, 'runs.jsonl');
    fs.writeFileSync(path.join(bin, 'opencode.js'), `
const fs = require('fs'); const args = process.argv.slice(2);
if (args.includes('--help')) { console.log('opencode [project]\\n  --model\\n  --session${v2 ? '\\n  --standalone  Run with a private server' : ''}'); process.exit(0); }
if (args.includes('--version')) { console.log('${v2 ? '2.0.3' : '1.4.0'}'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, content: process.env.OPENCODE_CONFIG_CONTENT || '', config: process.env.OPENCODE_CONFIG || '' }) + '\\n');
console.log('STARTED'); setInterval(() => {}, 1000);`);
    fs.writeFileSync(path.join(bin, 'opencode.cmd'), `@"${process.execPath}" "%~dp0opencode.js" %*\r\n`);
    const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, `--meridian-agent-home=${home}`, '--meridian-no-notify'] });
    let wb;
    try {
      wb = await open(b);
      await wb.eval(`launch('opencode').then((t) => !!t)`);
      for (const end = Date.now() + 20000; Date.now() < end && !fs.existsSync(log); ) await sleep(250);
      if (!fs.existsSync(log)) assert.fail('opencode never started: ' + await wb.eval(`(() => { const t = S.terms[0]; if (!t) return 'no terminal'; const b = t.xterm.buffer.active; return [...Array(b.length).keys()].map((k) => b.getLine(k)?.translateToString(true)).join(' ').replace(/\\s+/g, ' ').slice(0, 400); })()`));
      const run = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n')[0]);
      assert.equal(run.args.includes('--standalone'), v2);
      assert.equal(!!run.content, v2, 'OPENCODE_CONFIG_CONTENT only for 2');
      if (v2) assert.ok(JSON.parse(run.content).mcp?.meridian, 'Meridian tools in its settings');
      else assert.ok(/opencode-[^\\/]*\.json$/.test(run.config), `its settings in a private file: ${run.config}`);
    } finally {
      wb?.close();
      await b.close();
      for (const d of [project, home, bin]) fs.rmSync(d, { recursive: true, force: true });
    }
  });
}
