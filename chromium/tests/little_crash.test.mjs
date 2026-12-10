// A page in a Little window whose process dies (out of memory, say): the window shows it crashed
// and isn't stuck: ⌘R and its Reload button bring it back, and Open in Meridian still moves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, SB } from './harness.mjs';
import { startServer } from './server.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (b) => b.proc.exitCode === null && b.proc.signalCode === null;
let opener;
async function openFromOtherApp(b, url) {
  if (!opener) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-open-'));
    process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
    opener = path.join(dir, 'open_url');
    await promisify(execFile)('swiftc', ['-O', path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'open_url.swift'), '-o', opener]);
  }
  await promisify(execFile)(opener, [String(b.proc.pid), url]);
}
const todayTitles = `[...${SB}.querySelectorAll('meridian-tab-row')].map((r) => r.tab.title)`;

const card = `app.$.contentRegion.activeWebview?.shadowRoot.querySelector('.crashed-card')`;

test('a crashed page in a Little window says so, and its Reload button brings it back', { skip: process.platform !== 'darwin' && 'a link from another app comes as a macOS Apple event (tools/open_url.swift)' }, async () => {
  const site = await startServer();
  const b = await launch([site.url('/p/Main')]);
  const waitIn = async (w, expr, what) => {
    let last;
    for (let i = 0; i < 75; i++) { last = await w.eval(expr).catch((e) => e.message); if (last === true) return; await sleep(200); }
    assert.fail(`${what} (last: ${JSON.stringify(last)})`);
  };
  try {
    await b.waitFor(`${todayTitles}.includes('Main')`);
    await openFromOtherApp(b, site.url('/p/Little'));
    let little;
    for (let i = 0; i < 100 && !little; i++) {
      await sleep(200);
      const [w] = await b.otherWindows();
      if (w && await w.eval(`!!app?.hasAttribute('little')`).catch(() => false)) little = w; else w?.close();
    }
    assert.ok(little, 'a Little window opened');
    await waitIn(little, `!!app.$.contentRegion.activeWebview && !${card}`, 'no crashed card on a live page');
    const p = await b.page(site.url('/p/Little'));
    p.cdp.send('Page.crash').catch(() => {});
    await waitIn(little, `${card}?.innerText.includes('This page stopped working') === true`, 'the crashed page says it stopped working');
    assert.ok(alive(b), 'Meridian is running');
    if (process.env.SHOT) await little.screenshot(process.env.SHOT);

    await little.eval(`${card}.querySelector('button').click()`);
    await waitIn(little, `!${card}`, 'Reload takes the card away');
    const back = await b.page(site.url('/p/Little'));
    await back.waitFor(`document.title === 'Little'`);
    little.close();
  } finally { await b.close(); await site.close(); }
});

test('a crashed tab in the main window says so too', async () => {
  const site = await startServer();
  const b = await launch([site.url('/p/Main')]);
  try {
    await b.waitFor(`${todayTitles}.includes('Main')`);
    const p = await b.page(site.url('/p/Main'));
    p.cdp.send('Page.crash').catch(() => {});
    await b.waitFor(`${card}?.innerText.includes('This page stopped working') === true`);
    await b.eval(`${card}.querySelector('button').click()`);
    await b.waitFor(`!${card}`);
    assert.ok(alive(b));
  } finally { await b.close(); await site.close(); }
});
