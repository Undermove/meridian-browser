// Temporary timing probe (not committed): beta copy, fresh profile, real PATH detection.
import { test } from 'node:test';
import http from 'node:http';
import { launch } from './harness.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SC = 'app.$.siteControl.shadowRoot', BE = 'app.$.boostEditor.shadowRoot', H = 'app.$.tabstrip.handler_';
test('probe', async () => {
  const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Dodo</title><h1>Пицца</h1>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const t0 = Date.now();
  const b = await launch([url], { args: process.env.PROBE_ARGS ? process.env.PROBE_ARGS.split(' ') : [] });
  try {
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    const t1 = Date.now();
    const gb = b.eval(`(async () => { const s = performance.now(); const r = await ${H}.getBoost(); return { ms: Math.round(performance.now() - s), label: r.state.aiLabel, signIn: r.state.aiSignIn }; })()`);
    await b.waitFor(`app.shadowRoot.querySelector('#urlPill .host')?.textContent === '127.0.0.1'`);
    await b.click(`app.$.locationIconButton`);
    await b.waitFor(`app.$.siteControl.open && !!${SC}.querySelector('#boostRow, .boost-row')`);
    await b.click(`${SC}.querySelector('#boostRow')`);
    const t2 = Date.now();
    await b.waitFor(`app.$.boostEditor.open && !!${BE}.getElementById('pad')`, 30000);
    const t3 = Date.now();
    await b.click(`${BE}.getElementById('improveToggle')`);
    const t4 = Date.now();
    let first = null;
    for (let i = 0; i < 600; i++) {
      const st = await b.eval(`(() => { const x = ${BE}.getElementById('improve'); return x ? { d: x.disabled, t: x.textContent.trim() } : null; })()`);
      if (!first) first = st;
      if (st && !st.d) { console.log('PROBE enabledAfterToggleMs', Date.now() - t4, JSON.stringify(st), 'first', JSON.stringify(first)); break; }
      await sleep(50);
    }
    console.log('PROBE getBoostFirst', JSON.stringify(await gb), 'pageLoad', t1 - t0, 'editorOpen', t3 - t2);
    const again = await b.eval(`(async () => { const s = performance.now(); await ${H}.getBoost(); return Math.round(performance.now() - s); })()`);
    console.log('PROBE getBoostAgain', again);
  } finally { await b.close(); server.close(); }
});
