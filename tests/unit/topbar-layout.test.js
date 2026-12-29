// The Workbench top bar with «Review changes (N)» and «Open site · host» both there, from a wide window
// down to a narrow split: nothing goes under the Studio/Workbench switch or past the bar's edge, Secrets
// and the project's name stay readable. Short of room the two buttons first shrink to their icon (the
// review one keeps its count, its label on hover), then fold into one «…» menu that still runs them.
// The real workbench.html, workbench.css, chats.css, studio.css and scripts in a headless page with a
// stand-in for the host bridge.
// Needs Playwright's Chromium (npx playwright install chromium); skipped without it.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DEV = path.join(__dirname, '../../src/renderer/dev');
const read = (f) => fs.readFileSync(path.join(DEV, f), 'utf8');

const BRIDGE = `
window.calls = [];
window.workbench = new Proxy({ platform: 'darwin' }, { get: (o, k) => (k in o ? o[k] : (...a) => { calls.push([k, ...a]); return Promise.resolve({}); }) });
const realAdd = document.addEventListener.bind(document);
document.addEventListener = (type, fn, opts) => { if (type !== 'DOMContentLoaded') realAdd(type, fn, opts); };
window.SCM = { repo: true, staged: [], changes: [1, 2, 3] };
`;

function page(appLang = 'en') {
  const html = read('workbench.html');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<!-- xterm'));
  return `<!doctype html><html lang="${appLang}" data-app-lang="${appLang}"><head><meta charset="utf-8"><style>${read('workbench.css')}${read('chats.css')}${read('studio.css')}</style></head><body>${body}
<script>${BRIDGE}</script>
<script>${fs.readFileSync(path.join(DEV, '../icons.js'), 'utf8')}</script>
<script>${read('workbench.js')}</script><script>${read('workbench-pro.js')}</script>
<script>${read('studio-words.js')}</script><script>${read('studio-output.js')}</script><script>${read('studio-media.js')}</script><script>${read('studio-pr.js')}</script><script>${read('studio-browser.js')}</script><script>${read('studio-helpers.js')}</script><script>${read('studio-transcript.js')}</script><script>${read('studio-agents.js')}</script>
<script>${read('studio-haptics.js')}</script><script>${read('studio.js')}</script>
<script>
  $('#welcome').hidden = true; $('#main').hidden = false;
  $('#project-name').textContent = 'dodo-landing';
  initPreview();
  PRO.reg.toolbar.set('review-my-changes:review', { plugin: { id: 'review-my-changes', name: 'Review my changes' }, label: 'Review', icon: 'search', title: 'Review', onClick: () => calls.push(['review']) });
  renderPluginToolbar();
  S.project = { root: '/tmp/p', name: 'dodo-landing' };
  S.devServer = 'http://localhost:5173/';
  renderDevSite();
  stSwitchInTopbar();
  fitTopbar();
</script></body></html>`;
}

const GEO = `(() => {
  const bar = document.querySelector('#topbar');
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const shown = (el) => el && el.checkVisibility() && el.getBoundingClientRect().width > 0;
  const kids = [...bar.children].filter(shown).map((el) => ({ id: el.id || el.className, box: box(el) }));
  const review = document.querySelector('#plugin-toolbar .plugin-btn');
  const name = document.querySelector('#project-name');
  return {
    level: bar.classList.contains('tb-fold') ? 2 : bar.classList.contains('tb-compact') ? 1 : 0,
    bar: box(bar), sw: box(document.querySelector('#st-switch-dock')), kids,
    secrets: box(document.querySelector('#btn-secrets')),
    name: { shown: name.clientWidth, full: name.scrollWidth },
    review: shown(review) ? { text: review.innerText.trim(), title: review.title } : null,
    devLabel: shown(document.querySelector('#dev-label')) ? document.querySelector('#dev-label').textContent : '',
    dev: shown(document.querySelector('#dev-open')),
    more: shown(document.querySelector('#top-more')),
  };
})()`;
const overlap = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}

test('Workbench top bar: Review changes and Open site shrink, then fold into «…»; nothing under the switch', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const levels = new Map();
    for (const width of [560, 640, 720, 820, 960, 1100, 1280, 1600]) {
      const ctx = await browser.newContext({ viewport: { width, height: 700 } });
      await ctx.route('http://wb.test/**', (r) => r.fulfill({ contentType: 'text/html', body: page() }));
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto('http://wb.test/');
      await p.waitForTimeout(100);
      const g = await p.evaluate(GEO);
      const tag = `${width}px (level ${g.level})`;
      assert.deepEqual(errors, [], tag);
      levels.set(width, g.level);
      for (const k of g.kids) {
        assert.ok(!overlap(k.box, g.sw), `${tag}: ${k.id} under the Studio/Workbench switch`);
        assert.ok(k.box.r <= g.bar.r + 0.5, `${tag}: ${k.id} past the bar's edge (${k.box.r} > ${g.bar.r})`);
      }
      assert.ok(g.secrets.r <= g.bar.r + 0.5 && g.secrets.r <= g.sw.l + 0.5, `${tag}: Secrets in full`);
      assert.ok(g.name.shown >= Math.min(g.name.full, 96) - 1, `${tag}: the project's name readable (${g.name.shown}/${g.name.full})`);
      if (g.level === 0) {
        assert.equal(g.review?.text, 'Review changes (3)', tag);
        assert.equal(g.devLabel, 'Open site · localhost:5173', tag);
      } else if (g.level === 1) {
        assert.equal(g.review?.text, '3', `${tag}: icon and count`);
        assert.match(g.review.title, /Review changes \(3\)/, `${tag}: the label on hover`);
        assert.equal(g.dev, true, `${tag}: Open site as its icon`);
        assert.equal(g.devLabel, '', tag);
      } else {
        assert.equal(g.review, null, tag);
        assert.equal(g.dev, false, tag);
        assert.equal(g.more, true, `${tag}: «…» in their place`);
        // The menu has both, and runs them.
        await p.click('#top-more');
        const items = await p.evaluate(`[...document.querySelectorAll('#popover .top-more-menu .launch')].map((b) => b.textContent.trim())`);
        assert.deepEqual(items.slice(0, 2), ['Review changes (3)', 'Open site · localhost:5173'], tag);
        await p.click('#popover .top-more-menu .launch[data-i="0"]');
        assert.ok(await p.evaluate(`calls.some((c) => c[0] === 'review')`), `${tag}: Review ran`);
        await p.click('#top-more');
        await p.click('#popover .top-more-menu .launch[data-i="1"]');
        assert.ok(await p.evaluate(`calls.some((c) => c[0] === 'toHost' && c[1]?.type === 'preview' && c[1]?.url === 'http://localhost:5173/')`), `${tag}: Open site ran`);
      }
      if (g.level < 2) assert.equal(g.more, false, `${tag}: no «…» while they fit`);
      await ctx.close();
    }
    // Wide windows show everything; the narrowest fold; levels only go up as the window narrows.
    assert.equal(levels.get(1600), 0);
    assert.equal(levels.get(560), 2);
    assert.ok([...levels.values()].includes(1), `a compact step before folding: ${JSON.stringify([...levels])}`);
    const ws = [...levels.keys()].sort((a, b) => a - b);
    for (let i = 1; i < ws.length; i++) assert.ok(levels.get(ws[i]) <= levels.get(ws[i - 1]), `level at ${ws[i]} ≤ at ${ws[i - 1]}`);
  } finally {
    await browser.close();
  }
});

test('Workbench toolbar follows the app locale before profile languages settle', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    for (const [appLang, locale, review, tip, site, more] of [
      ['ko-KR', 'ru-RU', '변경 사항 검토', 'Claude가 커밋되지 않은 변경 사항을 검토합니다.', '사이트 열기', '다른 주소…'],
      ['en', 'ru-RU', 'Review changes', 'Claude looks over your uncommitted changes', 'Open site', 'Another address…'],
      ['ru', 'ko-KR', 'Проверить изменения', 'Claude посмотрит ваши незакоммиченные правки', 'Открыть сайт', 'Другой адрес…'],
      ['', 'ko-KR', '변경 사항 검토', 'Claude가 커밋되지 않은 변경 사항을 검토합니다.', '사이트 열기', '다른 주소…'],
    ]) {
      const p = await browser.newPage({ locale, viewport: { width: 1600, height: 700 } });
      await p.setContent(page(appLang));
      const g = await p.evaluate(GEO);
      assert.equal(g.review.text, review + ' (3)');
      assert.equal(g.review.title, review + ' (3)\n' + tip);
      assert.equal(g.devLabel, site + ' · localhost:5173');
      assert.equal(await p.locator('#dev-more').getAttribute('title'), more);
      await p.close();
    }
  } finally { await browser.close(); }
});
