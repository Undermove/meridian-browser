// What Studio shows of the agent's work in the browser: pictures by their step, the question asked once,
// nothing of the page's words read as markup.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEV = path.join(__dirname, '../../src/renderer/dev');
function page(host) {
  const c = vm.createContext({
    ST: { lang: 'en' }, wb: host, setTimeout: () => 0, setInterval: () => 0, clearInterval() {}, console, JSON,
    esc: (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]),
    icon: () => '', stRender() {}, stStepText: () => 'Clicked on the page',
  });
  vm.runInContext(fs.readFileSync(path.join(DEV, 'studio-browser.js'), 'utf8'), c);
  return c;
}
const step = (id, tool = 'mcp__meridian__click') => ({ id, tool, state: 'ok', input: {} });
const turn = (...steps) => ({ items: [{ type: 'text', text: 'x' }, { type: 'steps', steps }] });
const chat = () => ({ model: { sessionId: 'chat' } });
const settle = () => new Promise((r) => setImmediate(r));

test('the question comes once, with the last turn that used the browser; «no» leaves nothing', async () => {
  let keep = '';
  const c = page({ studioFrames: async (op, _c, v) => (op === 'keep' ? (keep = v || keep) : []) });
  const k = chat();
  assert.equal(c.stBrowserHtml(k, turn(step('a')), 0, true), '');
  await settle();
  assert.match(c.stBrowserHtml(k, turn(step('a')), 0, true), /data-brkeep="on"/);
  assert.equal(c.stBrowserHtml(k, turn(step('a')), 0, false), '');
  assert.equal(c.stBrowserHtml(k, turn(step('a', 'Bash'), step('b', 'mcp__meridian__read_page')), 0, true), '');
  await c.stBrowserKeep('off');
  assert.equal(keep, 'off');
  assert.equal(c.stBrowserHtml(k, turn(step('a')), 0, true), '');
});

test('a turn shows its own pictures, the last one first, with the click and safe words', async () => {
  const frames = [{ step: 'a', name: 'a.1', site: 'shop.test', w: 1280, h: 800 }, { step: 'other', name: 'o.2' },
    { step: 'b', name: 'b.3', site: 'shop.test', label: '<b>Buy</b>', x: 0.5, y: 0.25, w: 1280, h: 800 }];
  const c = page({ studioFrames: async (op, _c, v) => ({ keep: 'on', list: frames, read: `data:image/jpeg;base64,${v}` })[op] });
  const k = chat(), t = turn(step('a'), step('b'), step('c', 'Bash'));
  c.stBrowserHtml(k, t, 0, true); await settle();
  c.stBrowserHtml(k, t, 0, true); await settle();
  c.stBrowserHtml(k, t, 0, true); await settle();
  const html = c.stBrowserHtml(k, t, 0, true);
  assert.match(html, /2 of 2/);
  assert.match(html, /shop\.test · 2 actions/);
  assert.match(html, /base64,b\.3/);
  assert.match(html, /left:50\.00%;top:25\.00%/);
  assert.match(html, /Clicked on the page: &lt;b&gt;Buy/);
  assert.doesNotMatch(html, /<b>Buy/);
});

test('without the browser’s part nothing is shown', () => {
  const c = page({});
  assert.equal(c.stBrowserHtml(chat(), turn(step('a')), 0, true), '');
  assert.equal(c.stBrowserPref(), '');
});
