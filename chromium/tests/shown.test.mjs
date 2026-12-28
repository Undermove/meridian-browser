// Help > What Meridian Showed: introductions, news and questions Meridian showed by itself, newest
// first, with what the person did. An introduction plays again from there; an answered question is
// only there to read; the list survives a restart. (Agents' and AI questions: agent.test.mjs,
// ai_consent.test.mjs. What is kept of them: shown_log_unittest.cc.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';

const T = 'app.$.tabstrip';
const L = 'app.$.shown.shadowRoot';
const SHOTS = process.env.MERIDIAN_SHOTS;
const at = (daysAgo, h = 12) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, 5, 0, 0); return d.getTime(); };
const rows = (b) => b.eval(`[...${L}.querySelectorAll('.row')].map((r) => ({ id: r.dataset.id, name: r.querySelector('.name').textContent, about: r.querySelector('.about')?.textContent || '', did: r.querySelector('.did')?.textContent || '', again: !!r.querySelector('.again') }))`);
async function start(shown, args = [], last_version = '99.0.0') {
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-')));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ meridian: { onboarded: true, mode: 'developer', last_version, ...(shown ? { shown } : {}) } }));
  const up = async () => { const b = await launch(['about:blank'], { profile, args: [`--meridian-test-studio-home=${path.join(profile, 'Meridian Studio')}`, '--meridian-no-notify', ...args] }); await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length >= 1`, 15000); return b; };
  return { b: await up(), up, end: (b) => b.close().finally(() => fs.rmSync(profile, { recursive: true, force: true })) };
}
const open = async (b) => { await b.eval(`app.$.commandBar.fire('command-bar-feature', 'shown')`); await b.waitFor(`app.$.shown.open && !!${L}.querySelector('#card')`, 5000); };
async function shot(b, name) {
  if (!SHOTS) return;
  const { data } = await b.cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}

test('the list: newest first by day, one row for an introduction, questions only to read, unknown ones left out', async () => {
  const s = await start([
    { id: 'tour', did: 'done', at: at(9) },
    { id: 'ai-consent', did: 'always', at: at(1, 9), text: 'Anthropic (Claude)' },
    { id: 'from-the-future', did: 'done', at: at(1, 10) },
    { id: 'studio-1.14', did: 'sidebar', at: at(1, 11) },
    { id: 'studio-1.14', did: 'later', at: at(1, 12) },
    { id: 'system-ask', did: 'read', at: at(0, 0), text: 'camera' },
    { id: 'agent', did: 'denied', at: at(0, 0) + 1, text: 'Claude\nclick “<b>Buy</b>” on shop.example' },
  ]);
  try {
    await open(s.b);
    const list = await rows(s.b);
    assert.deepEqual(list.map((r) => [r.id, r.did, r.again]), [
      ['agent', 'Not allowed', false], ['system-ask', '', true], ['studio-1.14', 'Put away', true], ['ai-consent', 'Always send', false], ['tour', 'Finished', true]]);
    assert.equal(list[0].about, 'click “<b>Buy</b>” on shop.example', 'words, not markup');
    const days = await s.b.eval(`[...${L}.querySelectorAll('h3')].map((h) => h.textContent)`);
    assert.deepEqual(days.slice(0, 2), ['Today', 'Yesterday']);
    assert.equal(days.length, 3);
    await new Promise((r) => setTimeout(r, 900));
    await shot(s.b, 'shown');
    // The explanation again; it adds nothing to the list.
    await s.b.eval(`${L}.querySelector('[data-id="system-ask"] .again').click()`);
    await s.b.waitFor(`!app.$.shown.open && app.$.systemAsk.open`, 5000);
    await s.b.eval(`app.$.systemAsk.shadowRoot.querySelector('#ok').click()`);
    await open(s.b);
    assert.equal((await rows(s.b)).length, 5);
    // Studio's introduction plays again.
    await s.b.eval(`${L}.querySelector('[data-id^="studio-"] .again').click()`);
    const wb = await s.b.page('chrome://workbench');
    await wb.waitFor(`Number(document.querySelector('#st-intro')?.dataset.beat ?? -1) >= 0`, 45000);
    wb.close();
  } finally { await s.end(s.b); }
});

test('what is shown is kept: the news after an update, after a restart too; nothing yet says so', async () => {
  const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Changelog</title>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const page = `http://127.0.0.1:${server.address().port}/changelog.html`;
  const s = await start(null, [`--meridian-test-changelog-url=${page}`], '1.0.0');
  let b = s.b;
  try {
    const version = await b.eval(`${T}.handler_.getSettings().then((r) => r.settings.version)`);
    await b.waitFor(`[...${T}.tabs_.values()].some((t) => t.url.startsWith(${JSON.stringify(page)}))`, 10000);
    await open(b);
    assert.deepEqual((await rows(b)).map((r) => [r.id, r.name]), [['whats-new', `What’s new in ${version}`]]);
    await b.quit();
    b = await s.up();
    await open(b);
    assert.equal((await rows(b)).length, 1, 'kept, and not shown twice');
    const count = () => b.eval(`[...${T}.tabs_.values()].filter((t) => t.url.startsWith(${JSON.stringify(page)})).length`);
    const before = await count();
    await b.eval(`${L}.querySelector('.again').click()`);
    await b.waitFor(`[...${T}.tabs_.values()].filter((t) => t.url.startsWith(${JSON.stringify(page)})).length > ${before}`, 5000);
  } finally { await s.end(b); server.close(); }
  const empty = await start([]);
  try { await open(empty.b); assert.ok(await empty.b.eval(`!!${L}.querySelector('#empty') && !${L}.querySelector('.row')`)); await shot(empty.b, 'empty'); } finally { await empty.end(empty.b); }
});
