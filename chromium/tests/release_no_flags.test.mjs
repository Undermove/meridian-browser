// The release as a person gets it: the build (MERIDIAN_APP, else out/Release) started with no feature
// switch at all and a fresh profile, and every finished feature is there and works. A designer demo
// of 1.5.5 failed because ⇧⌘X did nothing: the designer toolkit was on only in Meridian Beta or with
// --enable-meridian-toolkit, and every test passed that switch. Rule since 1.5.6: no finished
// feature behind a flag, a beta-only path, a "preview" label or a Settings switch; Settings keeps two
// switches of that kind: the Workbench's Safe Mode and, since 1.5.7, «Designer tools» (the owner's
// call: ⌥ for the lens surprised people who never asked for it). Untouched, «Designer tools» follows
// «Кто вы?»: on for developers and designers, off for a fresh profile; here it is turned on in
// Settings, as a person would, and ⇧⌘X must then work. The release gate runs this file on its own
// (tools/quality_gate.sh, step "no-flags").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, APP } from './harness.mjs';

const MAC = process.platform === 'darwin';
const ST = 'app.$.settings.shadowRoot';
const H = 'app.$.tabstrip.handler_';
// Switches that turned features on. None may be needed, so none is passed (the harness adds only
// its isolation switches: a temp profile, no real Arc/Chrome data, keys as NSEvents).
const FEATURE_SWITCHES = /^--(enable-meridian-|meridian-studio|meridian-toolkit|meridian-beta|meridian-test-persona)/;

test(`no-flags release (${path.basename(path.dirname(path.dirname(path.dirname(APP)))) || APP}): toolkit ⇧⌘X (its one Settings switch on), Studio, Chats list, link previews, Tidy, other agents, Continue after restart — all on, no flags`, async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Plain page</title><body><h1>A page</h1><p>Some text.</p>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-noflags-'));
  const b = await launch([url], { profile, args: ['--meridian-test-keys', '--lang=en-US'] });
  try {
    const spawned = b.proc.spawnargs.slice(1);
    assert.deepEqual(spawned.filter((a) => FEATURE_SWITCHES.test(a)), [], 'started without feature switches');
    assert.equal(fs.readdirSync(profile).includes('Default') && fs.existsSync(path.join(profile, 'Default', 'Preferences')) ?
      !/"(toolkit|studio)":\{"enabled":true/.test(fs.readFileSync(path.join(profile, 'Default', 'Preferences'), 'utf8')) : true, true, 'nothing turned on in the profile');

    // 1. The designer toolkit: off for a fresh profile (nobody picked in «Кто вы?»), on with the
    //    Settings switch; then ⇧⌘X as the person presses it (a real key event through the window).
    const page = await b.page(url);
    await page.waitFor(`document.readyState === 'complete'`);
    assert.equal(await b.eval(`${H}.getSettings().then(({settings}) => settings.designerTools)`), false, 'Designer tools: off for a fresh profile');
    await b.eval(`${H}.getSettings().then(({settings}) => ${H}.setSettings({...settings, designerTools: true})).then(() => true)`);
    await b.waitFor(`!app.shadowRoot.getElementById('designerToolsButton').hidden`, 5000);
    await new Promise((r) => setTimeout(r, 500));
    if (MAC) await b.eval(`${H}.testKeyPress(7, 'X', ${(1 << 17) | (1 << 20)})`);  // kVK_ANSI_X, ⇧⌘
    else await b.eval(`app.$.tabstrip.toggleDesignerTools()`);
    await page.waitFor(`!!document.querySelector('meridian-toolkit')`, 8000);
    // Its button by the address shows.
    assert.equal(await b.eval(`!!app.$.locationIconButton && !app.$.locationIconButton.hidden`), true, 'the lens button by the address');

    // 2. Settings › AI: no feature switches left (Tidy, link previews, other agents, Studio).
    await b.eval(`app.$.tabstrip.runCommand(13, 0)`);
    await b.waitFor(`app.$.settings.open && !!${ST}.querySelector('[data-id="ai"]')`);
    await b.click(`${ST}.querySelector('[data-id="ai"]')`);
    await b.waitFor(`!!${ST}.getElementById('workbenchGroup')`);
    for (const id of ['otherAgents', 'aiTidy', 'aiLinkPreview', 'studioEnabled', 'toolkitEnabled']) {
      assert.equal(await b.eval(`!!${ST}.getElementById(${JSON.stringify(id)})`), false, `no "${id}" switch`);
    }
    assert.doesNotMatch(await b.eval(`${ST}.textContent`), /\(preview\)|\bbeta\b|превью/i, 'no preview/beta labels in Settings');

    // 3. Studio and the Workbench: Studio there, not a beta's; the Chats list on, no «preview»;
    //    Customize › Advanced has Safe Mode as its only switch (Continue after a restart just works).
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    const wb = await b.page('chrome://workbench', 15000);
    await wb.waitFor(`typeof window.workbench?.studioInfo === 'function'`, 15000);
    const info = await wb.eval('window.workbench.studioInfo()');
    assert.equal(info.enabled, true, 'Studio is on');
    assert.equal('beta' in info, false, 'no beta-only behaviour');
    for (const call of [`studioBoost('get', 'example.com')`]) {
      assert.notEqual(await wb.eval(`window.workbench.${call}.then(() => 'ok', (e) => e.message)`), 'Studio is off.');
    }
    await wb.waitFor(`document.body.dataset.chats === 'on' && !!document.querySelector('#view-chats')`, 10000);
    await wb.eval(`openPanel('customize')`);
    await wb.waitFor(`!!document.querySelector('details.advanced')`);
    const switches = await wb.eval(`[...document.querySelectorAll('details.advanced input[type=checkbox]')].map((i) => i.closest('label')?.querySelector('b')?.textContent)`);
    assert.deepEqual(switches, ['Safe Mode'], 'Safe Mode is the only switch');
    assert.doesNotMatch(await wb.eval(`document.querySelector('details.advanced').textContent`), /\(preview\)|after a restart/i);
    wb.close();

    // 4. Link previews and Tidy aren't refused for being "off" (with no AI they say how to connect one).
    const tidy = await b.eval(`${H}.tidyToday([{id: 't1', title: 'A', url: ${JSON.stringify(url)}}]).then((r) => r.error || '')`);
    assert.doesNotMatch(tidy, /is off|Turn it on/i, `Tidy isn't off: ${tidy}`);
  } finally {
    await b.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
