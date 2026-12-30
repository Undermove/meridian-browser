// Arc's automatic picture-in-picture: a video playing with sound floats when its tab is left, and
// comes back into the page when the tab is shown again. No prompt (allowed by default). It shows
// on every space, full screen ones too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, SB, NEEDS_SCREEN } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

test('a playing video goes picture-in-picture when its tab is left, and back when it is shown', { skip: NEEDS_SCREEN }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-autopip-'));
  fs.copyFileSync(path.join(here, 'fixtures', 'tone.webm'), path.join(dir, 'tone.webm'));
  fs.writeFileSync(path.join(dir, 'video.html'), '<!doctype html><title>Video</title><video id="v" src="tone.webm" autoplay loop width="320"></video>');
  const videoUrl = pathToFileURL(path.join(dir, 'video.html')).href;
  const b = await launch([videoUrl, 'data:text/html,<title>Quiet</title>'], { args: ['--autoplay-policy=no-user-gesture-required', '--meridian-test-keys'] });
  const row = (title) => `[...${SB}.querySelectorAll('meridian-tab-row')].find((r) => r.tab.title === ${JSON.stringify(title)})?.shadowRoot.querySelector('.row')`;
  const page = async () => {
    const t = (await (await fetch(`${b.base}/json/list`)).json()).find((x) => x.url === videoUrl);
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let id = 0;
    return (expr) => new Promise((res) => { const i = ++id; ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id === i) res(m.result?.result?.value); }); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } })); });
  };
  const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 2`);
    await b.click(row('Video'));
    const v = await page();
    assert.ok(await until(() => v('!document.getElementById("v").paused && document.getElementById("v").currentTime > 1')), 'the video plays');
    await b.click(row('Quiet'));
    assert.ok(await until(() => v('!!document.pictureInPictureElement')), 'picture-in-picture when the tab is left');
    // On every space, the full screen ones (another app's) too, as in Arc (macOS Spaces).
    if (process.platform === 'darwin') {
      let floating = [];
      await until(async () => (floating = (await b.eval(`app.$.tabstrip.handler_.testFloatingWindows()`)).windows).length > 0);
      assert.match(floating[0] || '', /allSpaces=1 fullScreenSpaces=1/, `on every space: ${floating}`);
    }
    await b.click(row('Video'));
    assert.ok(await until(() => v('!document.pictureInPictureElement')), 'back in the page');
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
