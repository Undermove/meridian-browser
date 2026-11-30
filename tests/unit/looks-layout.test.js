// Customize, simplified: on top three pictures of the Workbench's looks in a row (Familiar, Calm,
// Minimal), the one in use marked, «As it was» only while one is on; then «Your changes», one row each
// (a switch, the name with its kind and «who · when», «⋯»: Show what it changes, Undo this change with
// Return), and under them one field to write a plugin, whose row builds itself in the list. A click shows a look at once and the
// toast's Undo takes it back; no look hides the left pane (Files, Changes, and Chats in the beta); Calm's old
// name ('designer') still means Calm. The real workbench.html, workbench.css, workbench.js and
// workbench-pro.js in a headless page, with a stand-in for the host bridge; side panel 240/320/480 px,
// light and dark.
// Needs Playwright's Chromium (npx playwright install chromium); skipped without it.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DEV = path.join(__dirname, '../../src/renderer/dev');
const read = (f) => fs.readFileSync(path.join(DEV, f), 'utf8');

// The real scripts, with a stand-in for the host bridge (window.workbench) and without the boot
// (no project, no terminals, no editor): only the Customize panel is opened.
const BRIDGE = `
window.calls = [];
window.workbench = new Proxy({ platform: 'darwin' }, { get: (o, k) => (k in o ? o[k] : async (...a) => { calls.push([k, ...a]); return k === 'customDeletePlugin' ? { snapshot: '1764000000000-delete' } : {}; }) });
const realAdd = document.addEventListener.bind(document);
document.addEventListener = (type, fn, opts) => { if (type !== 'DOMContentLoaded') realAdd(type, fn, opts); };
`;

function page() {
  const html = read('workbench.html');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<!-- xterm'));
  return `<!doctype html><html><head><meta charset="utf-8"><style>${read('workbench.css')}</style></head><body>${body}
<script>${BRIDGE}</script>
<script>${fs.readFileSync(path.join(DEV, '../icons.js'), 'utf8')}</script>
<script>${read('workbench.js')}</script><script>${read('workbench-pro.js')}</script>
<script>
  PRO.custom = { settings: null, names: {}, disabled: ['checklist.js'], snapshots: [{ id: '1764000000000-initial', files: [] }],
    plugins: [{ file: 'checklist.js', approved: true }, { file: 'deploy.js', approved: false }, { file: 'review-my-changes.js', approved: true, builtin: true }] };
  PRO.settings = effectiveSettings(null);
  applySettings(null);
  $('#welcome').hidden = true; $('#main').hidden = false;
  openPanel('customize');
</script></body></html>`;
}

// A page at an http origin (its own localStorage), seeded with what the Workbench stored before.
async function open(browser, opts, stored = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.route('http://wb.test/**', (r) => r.fulfill({ contentType: 'text/html', body: page() }));
  await ctx.addInitScript((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem('wb.' + k, v); }, stored);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://wb.test/');
  return { ctx, p, errors };
}

// The top of the panel as the person sees it.
const TOP = `(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const panel = document.querySelector('#side-body .panel');
  return {
    panel: box(panel),
    looks: [...panel.querySelectorAll('.custom-looks .look')].map((c) => ({
      id: c.dataset.preset, on: c.classList.contains('on'), name: c.querySelector('.look-name').textContent,
      box: box(c), thumb: box(c.querySelector('.look-thumb')), label: box(c.querySelector('.look-name')),
      clipped: c.querySelector('.look-name').scrollWidth > c.querySelector('.look-name').clientWidth + 1,
      statusShown: getComputedStyle(c.querySelector('.lt-status')).display !== 'none',
      thumbBg: getComputedStyle(c.querySelector('.lt-main')).backgroundColor,
      thumbRadius: getComputedStyle(c.querySelector('.look-thumb')).borderRadius,
    })),
    back: !!panel.querySelector('.look-back'),
    field: !!panel.querySelector('.plugin-write input'),
    fieldBox: box(panel.querySelector('.plugin-write')),
    rows: [...panel.querySelectorAll('.plugin-list .prow')].map((r) => ({ name: r.querySelector('.pname')?.textContent, off: r.classList.contains('off'), allow: !!r.querySelector('.allow'), box: box(r) })),
    text: panel.textContent,
    headers: [...panel.querySelectorAll('h2, h3')].filter((e) => e.checkVisibility()).map((e) => e.textContent),
  };
})()`;
const overlap = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
const inside = (a, b) => a.l >= b.l - 0.5 && a.r <= b.r + 0.5 && a.t >= b.t - 0.5 && a.b <= b.b + 0.5;

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}

test('Customize: three looks in a row, the plugin list and its field; looks apply at once with Undo and keep the left pane', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    for (const scheme of ['light', 'dark']) {
      for (const sideW of [240, 320, 480]) {
        const { ctx, p, errors } = await open(browser, { viewport: { width: 1280, height: 900 }, colorScheme: scheme });
        await p.evaluate((w) => document.documentElement.style.setProperty('--side-w', w + 'px'), sideW);
        const tag = `${scheme} ${sideW}px`;
        assert.deepEqual(errors, [], tag);
        let top = await p.evaluate(TOP);
        assert.deepEqual(top.looks.map((l) => l.id), ['familiar', 'calm', 'minimal'], tag);
        assert.deepEqual(top.looks.map((l) => l.on), [false, false, false], `${tag}: none on at first`);
        assert.equal(top.back, false, `${tag}: no «As it was» while nothing is on`);
        assert.equal(top.field, true);
        // The plugins, always in sight: Meridian's own first, one line each, then the field.
        assert.deepEqual(top.rows.map((r) => [r.name, r.off, r.allow]), [['Review my changes', false, false], ['Checklist', true, false], ['Deploy', false, true]], tag);
        top.rows.forEach((r, i) => {
          assert.ok(r.box.b - r.box.t <= 46 && r.box.l >= top.panel.l - 0.5 && r.box.r <= top.panel.r + 0.5, `${tag}: row ${i + 1} is a name and one small line, inside the panel`);
          if (i) assert.ok(r.box.t >= top.rows[i - 1].box.b - 0.5, `${tag}: rows ${i} and ${i + 1} overlap`);
        });
        assert.ok(top.fieldBox.t >= top.rows.at(-1).box.b && top.fieldBox.b - top.fieldBox.t <= 34, `${tag}: the field right under the list`);
        for (const gone of ['History', 'Undo last change', 'Not possible', 'approved', 'Launchers', 'More ideas', 'Say what to change', 'changed ']) assert.ok(!top.text.includes(gone), `${tag}: no «${gone}»`);
        assert.deepEqual(top.headers, ['Customize', 'Your changes'], `${tag}: two headers`);
        assert.ok(top.fieldBox.b - top.panel.t < 400, `${tag}: looks + list + field fit in ${top.fieldBox.b - top.panel.t}px`);
        const [fam, calm, min] = top.looks;
        assert.ok(Math.abs(fam.box.t - calm.box.t) < 0.5 && Math.abs(calm.box.t - min.box.t) < 0.5, `${tag}: one row`);
        for (let i = 0; i < 3; i++) {
          const l = top.looks[i];
          assert.ok(inside(l.box, top.panel), `${tag} ${l.id}: outside the panel`);
          assert.ok(!overlap(l.thumb, l.label), `${tag} ${l.id}: picture over its name`);
          assert.equal(l.clipped, false, `${tag} ${l.id}: name cut off`);
          for (let j = i + 1; j < 3; j++) assert.ok(!overlap(l.box, top.looks[j].box), `${tag}: ${l.id} overlaps ${top.looks[j].id}`);
        }
        // The pictures differ: Calm warm and rounded, Minimal without the status bar.
        assert.notEqual(calm.thumbBg, fam.thumbBg, `${tag}: Calm's picture in its own colours`);
        assert.notEqual(calm.thumbRadius, fam.thumbRadius, `${tag}: Calm's picture rounder`);
        assert.equal(fam.statusShown && calm.statusShown && !min.statusShown, true, `${tag}: only Minimal's picture has no status bar`);

        // Calm: at once, marked, «As it was» appears, a toast with Undo; the left pane stays.
        await p.click('.look[data-preset="calm"]');
        assert.equal(await p.evaluate(`document.body.dataset.look`), 'soft');
        top = await p.evaluate(TOP);
        assert.deepEqual(top.looks.map((l) => l.name), ['Familiar', 'Calm ✓', 'Minimal'], tag);
        assert.equal(top.back, true);
        assert.equal(await p.evaluate(`$('#tree-pane').hidden`), false, `${tag}: Calm keeps the left pane`);
        assert.match(await p.evaluate(`$('#toasts .toast-action')?.textContent || ''`), /Calm applied\s*Undo/);
        await p.click('#toasts .toast-action button');
        assert.equal(await p.evaluate(`document.body.dataset.look`), 'default');
        assert.equal((await p.evaluate(TOP)).back, false, `${tag}: Undo`);

        // Minimal: no status bar, the left pane (Files, Changes) still there.
        await p.click('.look[data-preset="minimal"]');
        assert.equal(await p.evaluate(`getComputedStyle($('#statusbar')).display`), 'none');
        assert.equal(await p.evaluate(`$('#tree-pane').hidden || $('#left-views').getBoundingClientRect().width === 0`), false, `${tag}: Minimal keeps the left pane`);
        // Familiar: the desktop editor's layout.
        await p.click('.look[data-preset="familiar"]');
        assert.deepEqual(await p.evaluate(`[PRO.settings.layout.showTree, PRO.settings.layout.showStatusBar, PRO.settings.layout.editorTabs, PRO.settings.layout.terminalTabs, PRO.settings.editor.minimap, document.body.dataset.look]`), [true, true, 'top', 'top', true, 'default'], tag);
        assert.equal(await p.evaluate(`getComputedStyle($('#statusbar')).display`), 'flex');
        // «As it was»: the person's own.
        await p.click('.look-back');
        assert.equal(await p.evaluate(`activePreset()`), '');
        if (process.env.MERIDIAN_SHOTS) {
          await p.click('.look[data-preset="calm"]');
          await p.locator('#side-pane').screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, `customize-${scheme}-${sideW}.png`) });
        }
        await ctx.close();
      }
    }
    // Calm's old name.
    const { ctx, p } = await open(browser, {}, { preset: 'designer' });
    assert.equal(await p.evaluate(`document.body.dataset.look`), 'soft');
    assert.equal(await p.evaluate(`document.querySelector('.look.on').dataset.preset`), 'calm');
    await ctx.close();
  } finally { await browser.close(); }
});

test('Customize: a plugin is renamed, undone with Return, switched; a written one builds itself in the list', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser, { viewport: { width: 1280, height: 900 } });
    const row = (name) => `[...document.querySelectorAll('.plugin-list .prow')].find((r) => r.querySelector('.pname')?.textContent === '${name}')`;
    // «⋯» is always there; its menu: Show what it changes, Undo this change. Esc closes it.
    const more = p.locator('.prow[data-file="checklist.js"] .more');
    assert.equal(await more.evaluate((e) => getComputedStyle(e).opacity), '1');
    await more.click();
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('.plugin-menu-item')].map((b) => b.textContent)`), ['Show what it changes', 'Undo this change', 'Rename', 'Open its code']);
    // Rename in place, as before.
    await p.click('.plugin-menu-item.rename');
    await p.fill('.plugin-rename', 'My checklist');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => document.querySelector('.prow[data-file="checklist.js"] .pname')?.textContent === 'My checklist');
    assert.deepEqual(await p.evaluate(`calls.find((c) => c[0] === 'customRenamePlugin')`), ['customRenamePlugin', 'checklist.js', 'My checklist']);
    // Esc keeps the name.
    await p.click('.prow[data-file="deploy.js"] .more');
    await p.click('.plugin-menu-item.rename');
    await p.fill('.plugin-rename', 'Nope');
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(`document.querySelector('.prow[data-file="deploy.js"] .pname').textContent`), 'Deploy');
    // Esc closes the menu.
    await p.click('.prow[data-file="deploy.js"] .more');
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(`!!document.querySelector('.plugin-menu')`), false);
    // The switch.
    await p.click('.prow[data-file="review-my-changes.js"] .sw');
    assert.deepEqual(await p.evaluate(`calls.filter((c) => c[0] === 'customTogglePlugin').at(-1)`), ['customTogglePlugin', 'review-my-changes.js', false]);
    assert.equal(await p.evaluate(`document.querySelector('.prow[data-file="review-my-changes.js"]').classList.contains('off')`), true);
    // Undo this change, then Return in its toast.
    await p.click('.prow[data-file="deploy.js"] .more');
    await p.click('.plugin-menu-item.undo');
    await p.waitForFunction(() => calls.some((c) => c[0] === 'customDeletePlugin'));
    await p.waitForFunction(() => /Undone: Deploy\s*Return/.test(document.querySelector('#toasts .toast-action')?.textContent || ''));
    await p.click('#toasts .toast-action button');
    await p.waitForFunction(() => calls.some((c) => c[0] === 'customRestore' && c[1] === '1764000000000-delete'));
    // The hint changes by itself.
    const hint0 = await p.evaluate(`document.querySelector('.plugin-write .hint').textContent`);
    assert.equal(hint0, 'Write yourself a plugin right here…');
    await p.waitForFunction((h) => document.querySelector('.plugin-write .hint').textContent !== h, hint0, { timeout: 6000 });
    // Write one: a row builds itself at the end of the list (Claude Code itself is stood in for).
    await p.evaluate(`window.askToCustomize = async () => ({ id: 't1', exited: false, xterm: {} })`);
    await p.click('.plugin-write input');
    await p.keyboard.type('A button that runs the tests');
    assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('.plugin-write .hint')).display`), 'none');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.prow.building');
    assert.equal(await p.evaluate(`document.querySelector('.plugin-list .prow:last-child .pname').textContent`), 'A button that runs the tests');
    assert.equal(await p.evaluate(`document.querySelector('.plugin-write input').value`), '');
    if (process.env.MERIDIAN_SHOTS) await p.locator('#side-pane').screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, 'customize-building.png') });
    // Claude wrote plugins/run-tests.js: the row becomes it, with Undo.
    await p.evaluate(`(() => {
      const st = { ...PRO.custom, plugins: [...PRO.custom.plugins, { file: 'run-tests.js', approved: false }], snapshots: [{ id: '1764000000999-auto', files: [] }, ...PRO.custom.snapshots] };
      PRO.custom = st; noticeCustomChange(st); renderPanel();
    })()`);
    await p.waitForFunction(() => !document.querySelector('.prow.building') && document.querySelector('.prow[data-file="run-tests.js"]')?.classList.contains('arrived'));
    assert.match(await p.evaluate(`[...document.querySelectorAll('#toasts .toast-action')].at(-1).textContent`), /Added “Run tests”\s*Undo/);
    if (process.env.MERIDIAN_SHOTS) await p.locator('#side-pane').screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, 'customize-arrived.png') });
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test("Customize: Meridian's example plugin is offered under the list, never on by itself; Add puts it in with Undo", { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser, { viewport: { width: 1280, height: 900 } });
    await p.evaluate(`(() => {
      PRO.custom = { ...PRO.custom, disabled: [], plugins: [{ file: 'checklist.js', approved: true }], examples: [{ file: 'review-my-changes.js', name: 'Review my changes' }] };
      renderPanel();
    })()`);
    const ex = await p.evaluate(`(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const panel = document.querySelector('#side-body .panel');
      const row = panel.querySelector('.pexample');
      return { text: row.innerText.replace(/\\s+/g, ' ').trim(), row: box(row), panel: box(panel), list: box(panel.querySelector('.plugin-list')), field: box(panel.querySelector('.plugin-write')),
        rows: [...panel.querySelectorAll('.plugin-list .prow')].map((r) => r.dataset.file) };
    })()`);
    assert.deepEqual(ex.rows, ['checklist.js'], 'the example is not one of the plugins');
    assert.match(ex.text, /Example\s*Review my changes\s*Add/i);
    assert.ok(ex.row.b - ex.row.t <= 34 && ex.row.l >= ex.panel.l - 0.5 && ex.row.r <= ex.panel.r + 0.5, 'one line inside the panel');
    assert.ok(ex.row.t >= ex.list.b - 0.5 && ex.field.t >= ex.row.b - 0.5, 'between the list and the field');
    await p.click('.pexample[data-file="review-my-changes.js"] .add');
    await p.waitForFunction(() => calls.some((c) => c[0] === 'customAddExample'));
    assert.deepEqual(await p.evaluate(`calls.find((c) => c[0] === 'customAddExample')`), ['customAddExample', 'review-my-changes.js']);
    await p.waitForFunction(() => /Added “Review my changes”\s*Undo/.test(document.querySelector('#toasts .toast-action')?.textContent || ''));
    await p.click('#toasts .toast-action button');
    await p.waitForFunction(() => calls.some((c) => c[0] === 'customDeletePlugin' && c[1] === 'review-my-changes.js'));
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

