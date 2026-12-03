// The welcome tour in the browser's language, every page of it (feedback 03.12, a Mac in Russian
// moving in from Safari with Claude and Claude Desktop on it): «Кто вы?» was in Russian and every
// other page in English; the setup the AI suggested read «Set up for учёбу и работу»; its long
// Cyrillic space names were cut in the middle of a letter («Рабочие инст�»); and «Your history
// and the rest came too.» stood twice on the last page after moving in a second time (Back, then
// Bring everything again).
//
// macOS takes the browser's language from the system and ignores --lang, so the page's language is
// set as a Russian Meridian's is (as crash_reports.test.mjs does), and --meridian-test-locale=ru
// gives the setup's own words (setup_profile.cc) the same language. The AI is a stand-in Claude
// Code; Safari is a fixture; nothing real is read or asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { launch, SB } from './harness.mjs';
import { standIn } from './stand_in.mjs';

const OB = 'app.$.onboarding.shadowRoot';
const H = 'app.$.tabstrip.handler_';
const step = `app.$.onboarding.open && ${OB}.getElementById('root').dataset.step`;
const SHOTS = process.env.MERIDIAN_SHOTS_DIR || '';

// Names people read as they are, in any language: brands, products and Claude's own button.
const BRANDS = new Set(['Meridian', 'Safari', 'Claude', 'Code', 'Desktop', 'Mac', 'macOS', 'Enter', 'Allow',
  'Pinterest', 'Moodboard', 'Slack', 'Notion', 'Gmail', 'YouTube', 'Google', 'Maps', 'Telegram', 'WhatsApp', 'Ask']);

// The English words on the page that aren't names: what the person sees (innerText), with the
// pages drawn inside it (the cards to try), never the greeting that cycles through languages or
// the picture of Claude's own window.
const englishWords = (b) => b.eval(`(() => {
  const root = ${OB}.getElementById('root');
  const parts = [root.innerText.replace(root.querySelector('.hello-word')?.innerText || '', '')];
  for (const el of root.querySelectorAll('meridian-showcase, meridian-mac-ask')) parts.push(el.shadowRoot.innerText || '');
  return (parts.join(' ').match(/[A-Za-z][A-Za-z’']+/g) || []);
})()`).then((words) => words.filter((w) => !BRANDS.has(w)));

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const leaf = (title, url) => `<dict><key>WebBookmarkType</key><string>WebBookmarkTypeLeaf</string><key>URLString</key><string>${xml(url)}</string><key>URIDictionary</key><dict><key>title</key><string>${xml(title)}</string></dict></dict>`;
const list = (title, kids) => `<dict><key>Title</key><string>${xml(title)}</string><key>WebBookmarkType</key><string>WebBookmarkTypeList</string><key>Children</key><array>${kids.join('')}</array></dict>`;

// Safari's ~/Library/Safari: three bookmarks and a page of history.
function fakeSafari(dir, url) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Bookmarks.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>Children</key><array>
${list('BookmarksBar', [leaf('Хабр', url('/habr')), leaf('Озон', url('/ozon')), leaf('Госуслуги', url('/gos'))])}
</array><key>Title</key><string></string><key>WebBookmarkType</key><string>WebBookmarkTypeList</string></dict></plist>`);
  const db = new DatabaseSync(path.join(dir, 'History.db'));
  db.exec(`CREATE TABLE history_items (id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, visit_count INTEGER NOT NULL);
    CREATE TABLE history_visits (id INTEGER PRIMARY KEY, history_item INTEGER NOT NULL, visit_time REAL NOT NULL, title TEXT NULL);`);
  db.prepare('INSERT INTO history_items(id, url, visit_count) VALUES (1, ?, 2)').run(url('/read'));
  db.prepare('INSERT INTO history_visits(history_item, visit_time, title) VALUES (1, ?, ?)').run(Date.now() / 1000 - 978307200 - 600, 'Почитать');
  db.close();
}

// What the stand-in Claude Code suggests: names longer than the 24 characters a space name gets.
const LONG = ['Рабочие инструменты разработчика', 'ИИ и разработка программ и сервисов', 'Учёба и карьера в айти'];

test('the welcome tour in Russian: every page, the AI’s setup, long names cut whole, one line about history', { skip: process.platform !== 'darwin' && 'Safari and Claude Desktop: macOS' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-ru-'));
  const bin = path.join(dir, 'bin');
  const empty = path.join(dir, 'none');
  const safari = path.join(dir, 'Safari');
  fs.mkdirSync(bin); fs.mkdirSync(empty); fs.mkdirSync(path.join(dir, 'Claude'));
  const prompt = path.join(dir, 'prompt.txt');
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<title>${req.url}</title>`); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${server.address().port}`;
  fakeSafari(safari, (p) => `http://${host}${p}`);
  const answer = JSON.stringify({
    title: 'Для учёбы и работы',
    spaces: LONG.map((name, i) => ({ name, icon: ['🛠️', '💻', '🎓'][i], color: '#7f7fd5' })),
    favorites: [{ title: 'Хабр', host }],
  });
  standIn(bin, 'claude', `const fs = require('fs');
const a = process.argv.slice(2);
if (a[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
if (a[0] === 'mcp') process.exit(0);
let text = ''; process.stdin.on('data', (d) => { text += d; }); process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(prompt)}, text + '\\n' + a.join(' '));
  const out = ${JSON.stringify(answer)};
  console.log(JSON.stringify({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'text_delta', text: out } } }));
  console.log(JSON.stringify({ type: 'result', is_error: false, result: out }));
});`);
  const config = path.join(dir, 'Claude', 'claude_desktop_config.json');
  fs.writeFileSync(config, '{}');
  const b = await launch([`http://${host}/habr`], { args: ['--meridian-onboarding', `--meridian-arc-dir=${empty}`, `--meridian-chrome-dir=${empty}`,
    `--meridian-safari-dir=${safari}`, `--meridian-agents-path=${bin}`, `--meridian-claude-desktop-config=${config}`,
    '--meridian-test-ai-consent', '--meridian-test-locale=ru'] });
  const seen = {};
  const look = async (name) => {
    await new Promise((r) => setTimeout(r, 400));
    seen[name] = await englishWords(b);
    if (SHOTS) await b.screenshot(path.join(SHOTS, `ru-${name}.png`));
  };
  try {
    await b.waitFor(`${step} === 'hello'`, 15000);
    // A Russian Meridian's page.
    await b.eval(`(() => { document.documentElement.lang = 'ru'; app.$.onboarding.requestUpdate(); return true; })()`);
    await b.waitFor(`${OB}.getElementById('skip').textContent.trim() === 'Пропустить'`);
    await look('hello');
    await b.click(`${OB}.getElementById('next')`);

    // Moving in from Safari, twice (Back, then Bring everything again).
    await b.waitFor(`${step} === 'arc'`, 10000);
    assert.equal(await b.eval(`${OB}.querySelector('h2').textContent.trim()`), 'Перенести всё из Safari');
    assert.deepEqual(await b.eval(`[...${OB}.querySelectorAll('.arc-stats b')].map((e) => e.textContent.trim())`), ['3 закладки', '1 страница истории']);
    assert.equal(await b.eval(`${OB}.getElementById('next').textContent.trim()`), 'Перенести всё');
    await look('arc');
    await b.click(`${OB}.getElementById('next')`);
    await b.waitFor(`${step} === 'ai'`, 20000);
    await b.click(`${OB}.getElementById('back')`);
    await b.waitFor(`${step} === 'arc'`);
    await b.click(`${OB}.getElementById('next')`);
    await b.waitFor(`${step} === 'ai'`, 20000);
    assert.match(await b.eval(`${OB}.querySelector('h2').textContent`), /На компьютере есть Claude/);
    await look('ai');

    // One Yes: the stand-in Claude Code suggests the setup in Russian, with names too long.
    await b.click(`${OB}.getElementById('aiYes')`);
    await b.waitFor(`${step} === 'preview'`, 30000);
    assert.match(fs.readFileSync(prompt, 'utf8'), /Language: ru/);
    assert.doesNotMatch(fs.readFileSync(prompt, 'utf8'), /starting with "Set up for"/, 'the title is asked for in the person’s language');
    assert.equal(await b.eval(`${OB}.querySelector('.persona').textContent`), 'Для учёбы и работы');
    assert.equal(await b.eval(`${OB}.querySelector('h2').textContent.trim()`), 'Вот ваш Meridian');
    const chips = await b.eval(`[...${OB}.querySelectorAll('.pv-space:not(.kept) .nm')].map((e) => e.textContent)`);
    assert.deepEqual(chips, ['Рабочие инструменты раз…', 'ИИ и разработка програм…', 'Учёба и карьера в айти']);
    for (const name of chips) {
      assert.ok(!name.includes('�'), `no broken letter in ${name}`);
      assert.ok([...name].length <= 24, `${name}: at most 24 characters`);
    }
    // The favourite's tile shows a whole first letter.
    assert.deepEqual(await b.eval(`[...${OB}.querySelectorAll('.pv-fav .fav')].map((e) => e.textContent)`), ['Х']);
    // The space name never spills out of its row: cut with "…" by CSS too.
    assert.equal(await b.eval(`getComputedStyle(${OB}.querySelector('.pv-space .nm')).textOverflow`), 'ellipsis');
    await look('preview');
    // Moved in from Safari: the suggested spaces are only offered. Take them all.
    for (let i = 0; i < 3; i++) await b.click(`${OB}.querySelectorAll('.pv-space:not(.kept)')[${i}]`);
    await b.waitFor(`${OB}.querySelectorAll('.pv-space.off').length === 0`);
    await b.click(`${OB}.getElementById('next')`);

    // Claude Desktop: its restart, then something to try.
    await b.waitFor(`${step} === 'claude'`, 10000);
    await look('claude');
    await b.click(`${OB}.getElementById('restartClaude')`);
    await b.waitFor(`${step} === 'try'`, 10000);
    await look('try');
    await b.click(`${OB}.getElementById('next')`);
    await b.waitFor(`${step} === 'default'`);
    await look('default');
    await b.click(`${OB}.getElementById('next')`);
    await b.waitFor(`${step} === 'done'`);
    await b.waitFor(`${OB}.querySelectorAll('.check').length >= 1`, 15000);
    await look('done');

    // The last page: what came, once.
    const notes = await b.eval(`[...${OB}.querySelectorAll('.step-done .whisper')].map((e) => e.textContent.trim())`);
    const all = notes.join(' ');
    assert.equal(all.split('История и остальное тоже переехали.').length - 1, 1, all);
    assert.doesNotMatch(all, /history and the rest/);

    // Not a word of English on any page but names.
    assert.deepEqual(seen, { hello: [], arc: [], ai: [], preview: [], claude: [], try: [], default: [], done: [] });

    // The spaces, as made: whole letters, "…" at the cut, in the sidebar too.
    await b.click(`${OB}.getElementById('next')`);
    await b.waitFor(`!app.$.onboarding.open`);
    const names = await b.eval(`${H}.getState().then(({ state }) => state.spaces.map((s) => s.name))`);
    assert.deepEqual([...names].sort(), ['Safari', 'Рабочие инструменты раз…', 'ИИ и разработка програм…', 'Учёба и карьера в айти'].sort());
    const header = await b.eval(`${SB}.querySelector('.space-name')?.textContent || ''`);
    assert.ok(!header.includes('�'));
  } finally {
    await b.close(); server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
