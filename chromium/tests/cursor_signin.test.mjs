// Cursor signed in: Settings › AI says Ready, and ⌘J (Ask) answers with it. Cursor's CLI keeps its
// sign-in in the macOS login keychain (it runs /usr/bin/security, which opens
// ~/Library/Keychains/login.keychain-db itself). Settings asks `cursor-agent status` outside Ask's
// sandbox; Ask runs Cursor inside it, and the sandbox shut all of ~/Library/Keychains: Settings said
// "Ready" while every question got "Cursor isn't signed in". The stand-in here keeps its sign-in in
// that same file (of a home folder of the test's own) and fails the way Cursor does without it.
// Nothing reaches a real AI or the person's keychain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const AK = 'app.$.ask.shadowRoot';
const AC = 'app.$.aiConsent.shadowRoot';
const ST = 'app.$.settings.shadowRoot';
const H = 'app.$.tabstrip.handler_';

test('Cursor signed in: Settings says Ready and ⌘J answers with Cursor (its sign-in in the login keychain)', { skip: process.platform !== 'darwin' && 'agent CLIs answer Ask inside the macOS sandbox only' }, async () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-home-')));
  fs.mkdirSync(path.join(home, 'Library', 'Keychains'), { recursive: true });
  // Its token, where Cursor's lives (a plain file here: the stand-in's own "keychain").
  fs.writeFileSync(path.join(home, 'Library', 'Keychains', 'login.keychain-db'), 'cursor-access-token=t0k3n');
  standIn(bin, 'cursor-agent', `const fs = require('fs'), path = require('path');
const token = () => { try { return /cursor-access-token=(\\S+)/.exec(fs.readFileSync(path.join(process.env.HOME, 'Library/Keychains/login.keychain-db'), 'utf8'))?.[1]; } catch { return null; } };
const args = process.argv.slice(2);
if (args[0] === 'status') {
  console.log(token() ? 'Logged in as designer@example.com' : 'Not logged in');
  process.exit(0);
}
if (!token()) {
  console.error("Error: Authentication required. Please run 'agent login' first, or set CURSOR_API_KEY environment variable.");
  process.exit(1);
}
const out = (o) => console.log(JSON.stringify(o));
out({ type: 'system', subtype: 'init', session_id: 'c-1' });
out({ type: 'assistant', timestamp_ms: Date.now(), message: { role: 'assistant', content: [{ type: 'text', text: 'From Cursor' }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: 'From Cursor' });
`);
  const b = await launch(['about:blank'], { args: [`--meridian-agents-path=${bin}`, `--meridian-test-home=${home}`, '--meridian-test-ai-consent', '--lang=en-US'] });
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    // Settings › AI: Cursor is there and Ready, as the person saw it.
    await b.eval(`app.$.tabstrip.runCommand(13, 0)`);
    await b.waitFor(`app.$.settings.open && !!${ST}.querySelector('[data-id="ai"]')`);
    await b.click(`${ST}.querySelector('[data-id="ai"]')`);
    await b.waitFor(`${ST}.getElementById('ai-cursor')?.textContent.includes('Ready')`, 20000, `${ST}.getElementById('ai-cursor')?.textContent`);
    await b.eval(`app.$.settings.close ? (app.$.settings.close(), true) : true`).catch(() => {});

    // ⌘J with Cursor picked: it answers.
    await b.eval(`${H}.getSettings().then(({settings}) => ${H}.setSettings({...settings, aiProvider: 'cursor'}))`);
    await b.eval(`app.$.ask.toggle()`);
    await b.waitFor(`${AK}.getElementById('who')?.textContent.includes('Cursor')`, 15000);
    await b.eval(`(() => { const i = ${AK}.getElementById('input'); i.value = 'hello'; ${AK}.getElementById('send').click(); return true; })()`);
    await b.waitFor(`app.$.aiConsent.open`, 10000);
    await b.click(`${AC}.getElementById('send')`);
    const last = `[...${AK}.querySelectorAll('.msg')].pop()?.textContent`;
    await b.waitFor(`/From Cursor|signed in|went wrong|failed/i.test(${last} || '')`, 20000, last);
    const answer = await b.eval(last);
    assert.doesNotMatch(answer, /isn’t signed in|sign in/i, 'Settings says Ready, so Ask must not say sign in');
    assert.match(answer, /From Cursor/);
  } finally {
    await b.close();
    for (const d of [bin, home]) fs.rmSync(d, { recursive: true, force: true });
  }
});
