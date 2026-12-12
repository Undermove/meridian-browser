// «Open site · localhost:NNNN» in the Workbench's top bar: shown once a terminal printed a dev server's
// address, and a click opens that site next to the Workbench (also from the folded «…» menu).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

test('«Open site» opens the address the terminal printed, next to the Workbench', async () => {
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>Dev site</title><h1>dev site</h1>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-os-')));
  fs.writeFileSync(path.join(project, 'index.html'), '<h1>hi</h1>\n');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-'));
  let b;
  try {
    b = await launch(['about:blank'], { profile, args: [`--meridian-test-project=${project}`, '--meridian-no-notify'] });
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await click(wb, `document.querySelector('#open-folder')`);
    await wb.waitFor('!!S.project');
    await wb.eval(`(() => { devServerSeen('  ➜  Local:   http://localhost:${port}/\\r\\n'); return true; })()`);
    await wb.waitFor(`!document.querySelector('#dev-site').hidden`);
    const shown = await wb.eval(`(() => { const r = document.querySelector('#dev-open').getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { w: r.width, h: r.height, hit: !!top?.closest('#dev-open'), folded: document.querySelector('#topbar').classList.contains('tb-fold') }; })()`);
    console.log('open-site button', JSON.stringify(shown));
    if (shown.folded) {
      await click(wb, `document.querySelector('#top-more')`);
      await wb.waitFor(`!!document.querySelector('.top-more-menu')`);
      await click(wb, `[...document.querySelectorAll('.top-more-menu .launch')].find((x) => /localhost/.test(x.textContent))`);
    } else {
      assert.ok(shown.hit, 'the button is not covered by anything');
      await click(wb, `document.querySelector('#dev-open')`);
    }
    const site = await b.page(`http://localhost:${port}/`, 15000);
    await site.waitFor(`document.title === 'Dev site'`, 15000);
  } finally {
    await b?.close();
    server.close();
  }
});
