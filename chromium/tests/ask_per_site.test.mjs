// Ask (⌘J) keeps a chat per tab and per site (09.12, a user's report: a chat asked on one site went on
// answering about it after the tab moved on to another, and a new chat was a bare "+"). Another tab:
// the chat steps aside and comes back with its tab. Another site in the same tab: the chat ends and the
// panel closes; ⌘J there is a new chat. "New chat" is in words, and ⌘K in the panel starts one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const AK = 'app.$.ask.shadowRoot';
const AC = 'app.$.aiConsent.shadowRoot';
const H = 'app.$.tabstrip.handler_';
const NO_CLI = process.platform === 'win32' && 'the stand-in Claude Code CLI runs on macOS only for now';

test('Ask: a chat per tab and site; another site ends it; New chat in words and ⌘K', { skip: NO_CLI }, async () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-'));
  standIn(bin, 'claude', `if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
process.stdin.resume(); process.stdin.on('end', () => {
  console.log(JSON.stringify({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'An answer' } } }));
  console.log(JSON.stringify({ type: 'result', is_error: false, result: 'An answer' }));
});`);
  // 127.0.0.1 and localhost: two sites.
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<title>${req.url}</title><h1>${req.url}</h1>`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const siteA = `http://127.0.0.1:${port}/a`, siteB = `http://localhost:${port}/b`;
  const b = await launch([siteA], { args: [`--meridian-agents-path=${bin}`, '--meridian-test-ai-consent'] });
  const msgs = `${AK}.querySelectorAll('.msg').length`;
  const send = async (text) => {
    await b.eval(`(() => { const i = ${AK}.getElementById('input'); i.value = ${JSON.stringify(text)}; ${AK}.getElementById('send').click(); return true; })()`);
  };
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval(`${H}.getSettings().then(({settings}) => ${H}.setSettings({...settings, aiProvider: 'claude-code'}))`);
    const [first] = await b.tabs();
    await b.eval(`app.$.ask.toggle()`);
    await b.waitFor(`app.$.ask.open && !!${AK}.getElementById('input')`);
    assert.equal(await b.eval(`!!${AK}.getElementById('new')`), false, 'nothing to start over from yet');
    await send('one');
    await b.waitFor(`app.$.aiConsent.open`);
    await b.click(`${AC}.getElementById('always')`);
    await b.waitFor(`[...${AK}.querySelectorAll('.msg.assistant')].pop()?.textContent.includes('An answer')`, 15000);
    assert.match(await b.eval(`${AK}.getElementById('new').textContent`), /New chat/);
    assert.match(await b.eval(`${AK}.getElementById('new').title`), /⌘K|Ctrl\+K/);

    // Another tab: the panel steps aside; back: the same chat, open.
    await b.eval(`app.$.tabstrip.openUrl(${JSON.stringify(siteB)})`);
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2`);
    await b.waitFor(`!app.$.ask.open`);
    await b.eval(`app.$.tabstrip.activateTab(${JSON.stringify(first.id)})`);
    await b.waitFor(`app.$.ask.open && ${msgs} === 2`);

    // Another site in this tab: the chat ends and the panel closes; ⌘J there is a new chat.
    const page = (await (await fetch(`${b.base}/json/list`)).json()).find((t) => t.type === 'page' && t.url === siteA);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.onopen = r);
    ws.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url: `http://localhost:${port}/c` } }));
    await b.waitFor(`!app.$.ask.open`, 10000);
    ws.close();
    await b.eval(`app.$.ask.toggle()`);
    await b.waitFor(`app.$.ask.open`);
    assert.equal(await b.eval(msgs), 0, 'a new chat on the new site');

    // Same site, another page: the chat stays.
    await send('two');
    await b.waitFor(`${msgs} === 2 && !${AK}.querySelector('.answer.streaming')`, 15000);
    // (Right after a move to another site its DevTools target may still list no URL: asked again.)
    let page2;
    for (let i = 0; i < 50 && !page2; i++) {
      page2 = (await (await fetch(`${b.base}/json/list`)).json()).find((t) => t.type === 'page' && t.url.endsWith('/c'));
      if (!page2) await new Promise((r) => setTimeout(r, 200));
    }
    const ws2 = new WebSocket(page2.webSocketDebuggerUrl);
    await new Promise((r) => ws2.onopen = r);
    ws2.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url: `http://localhost:${port}/d` } }));
    await b.waitFor(`[...app.$.tabstrip.tabs_.values()].find((t) => t.isActive)?.url.endsWith('/d')`, 10000);
    ws2.close();
    assert.equal(await b.eval(`app.$.ask.open`), true);
    assert.equal(await b.eval(msgs), 2);

    // ⌘K (Ctrl+K) in the panel: a new chat.
    const mac = process.platform === 'darwin';
    await b.eval(`(() => { ${AK}.getElementById('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: ${mac}, ctrlKey: ${!mac}, bubbles: true, composed: true })); return true; })()`);
    await b.waitFor(`${msgs} === 0`);
  } finally { await b.close(); server.close(); fs.rmSync(bin, { recursive: true, force: true }); }
});
