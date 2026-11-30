// Customize › Your changes: every customization is one row (a plugin, a signed block of user.css, a
// signed change of settings.json, and one row each for the styles and settings nobody signed), with a
// switch that works at once and leaves the other rows alone, «Show what it changes» and «Undo this
// change» with Return. A change Claude just made gets a card: Keep · Undo · Show in Customize.
// The real workbench.html, workbench.css, workbench.js and workbench-pro.js in a headless page, with a
// stand-in for the host bridge (its calls recorded) and user.css served at /custom/user.css.
// Needs Playwright's Chromium (npx playwright install chromium); skipped without it.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// A value written into code the page evaluates: JSON with <, >, / and the JS line separators escaped.
const js = (v) => JSON.stringify(v).replace(/[<>/\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

const DEV = path.join(__dirname, '../../src/renderer/dev');
const read = (f) => fs.readFileSync(path.join(DEV, f), 'utf8');

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T11:29`;

const CSS = `/* Workbench user styles — loaded after the built-in styles, hot-reloaded on save. */
#statusbar { outline: 3px solid rgb(1, 2, 3); }
/* @change id="context-pills" name="Context pills: a filling gauge" by="claude" at="${TODAY}" */
#topbar { outline: 4px solid rgb(4, 5, 6); }
/* @end */
`;
const SETTINGS = {
  editor: { fontSize: 15, fontFamily: '', minimap: false },
  terminal: { fontSize: 13, lineHeight: 1.15 },
  _changes: [{ id: 'terminal-font', name: 'Terminal font 13 px', by: 'claude', at: '2026-11-27T10:02', keys: ['terminal.fontSize'] }],
};
const STATE = {
  root: '/tmp/custom', settings: SETTINGS, settingsError: null, cssMtime: 1, css: CSS, names: {}, disabled: [], examples: [],
  snapshots: [{ id: '1764000000000-initial', files: [] }],
  plugins: [
    { file: 'checklist.js', approved: true, mtimeMs: 1764000000000, sign: `name="Checklist on the right" by="claude" at="${TODAY}"` },
    { file: 'review-my-changes.js', approved: true, builtin: true, mtimeMs: 1764000000000, sign: '' },
  ],
};

// The real scripts, a stand-in for the host bridge (window.workbench) and no boot: only Customize.
const BRIDGE = `
window.calls = [];
window.replies = { customDeletePlugin: { snapshot: '1764000000000-delete' }, customWriteFile: { snapshot: '1764000000001-undo' }, customPluginCode: '// @change name="Checklist on the right"\\nworkbenchPlugin({ id: "checklist" }, () => {});' };
window.workbench = new Proxy({ platform: 'darwin' }, { get: (o, k) => (k in o ? o[k] : async (...a) => { calls.push([k, ...a]); return k in replies ? replies[k] : {}; }) });
const realAdd = document.addEventListener.bind(document);
document.addEventListener = (type, fn, opts) => { if (type !== 'DOMContentLoaded') realAdd(type, fn, opts); };
`;

function page(state) {
  const html = read('workbench.html');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<!-- xterm'));
  return `<!doctype html><html><head><meta charset="utf-8"><style>${read('workbench.css')}</style></head><body>${body}
<script>${BRIDGE}</script>
<script>${fs.readFileSync(path.join(DEV, '../icons.js'), 'utf8')}</script>
<script>${read('workbench.js')}</script><script>${read('workbench-pro.js')}</script>
<script>
  PRO.custom = ${js(state)};
  PRO.settings = effectiveSettings(activeSettings(PRO.custom));
  applySettings(null);
  applyUserCss(PRO.custom);
  noticeCustomChange(PRO.custom);
  $('#welcome').hidden = true; $('#main').hidden = false;
  openPanel('customize');
</script></body></html>`;
}

async function open(browser, state = STATE, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  await ctx.route('http://wb.test/**', (r) => {
    if (new URL(r.request().url()).pathname === '/custom/user.css') return r.fulfill({ contentType: 'text/css', body: state.css || '' });
    return r.fulfill({ contentType: 'text/html', body: page(state) });
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://wb.test/');
  return { ctx, p, errors };
}

const ROWS = `[...document.querySelectorAll('#side-body .panel .plugin-list .prow:not(.building)')].map((r) => ({
  key: r.dataset.key, name: r.querySelector('.pname').textContent, kind: r.querySelector('.pkind').textContent,
  sub: r.querySelector('.pwho')?.textContent || '', on: r.querySelector('.sw').getAttribute('aria-checked') === 'true',
  h: r.getBoundingClientRect().height }))`;
const outline = (sel) => `getComputedStyle(document.querySelector('${sel}')).outlineColor`;
const lastToast = `[...document.querySelectorAll('#toasts .toast')].at(-1)?.textContent || ''`;
const writes = (rel) => `calls.filter((c) => c[0] === 'customWriteFile' && c[1] === '${rel}').map((c) => c[2])`;

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}

test('signed blocks of user.css: well-formed ones are rows, malformed ones stay with the own styles', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser);
    const SRC = `a{}
/* @change id="one" name="One" by="claude" at="2026-11-30T11:29" */
.one{}
/* @end */
/* @change id="no-end" name="Never closed" */
.open{}
/* @change name="Two words" */ .two{} /* @end */
/* @change id="one" name="Same id" */.dup{}/* @end */
/* @change id="bad id!" name="Bad id" */.bad{}/* @end */
/* @change id="nameless" */.nameless{}/* @end */
z{}`;
    const segs = await p.evaluate(`parseUserCss(${js(SRC)}).map((s) => ({ key: s.key, name: s.name, by: s.by, body: s.body, text: s.text }))`);
    assert.deepEqual(segs.filter((s) => s.name).map((s) => [s.key, s.name, s.body]), [
      ['style:one', 'One', '.one{}'],
      ['style:two-words', 'Two words', '.two{}'],
      ['style:one-2', 'Same id', '.dup{}'],
      ['style:bad-id', 'Bad id', '.bad{}'],
    ]);
    const own = segs.filter((s) => s.key === 'style:*').map((s) => s.text).join('');
    for (const kept of ['a{}', 'Never closed', '.open{}', '.nameless{}', 'z{}']) assert.ok(own.includes(kept), `«${kept}» stays with the own styles`);
    assert.equal(segs.map((s) => s.text).join(''), SRC, 'nothing is lost or moved');
    // Only a comment (a new folder's user.css): no own-styles row. Default settings: no own-settings row.
    const fresh = await p.evaluate(`customChanges({ css: '/* Workbench user styles */\\n', settings: ${js({ editor: { fontSize: 13, fontFamily: '' }, terminal: { fontSize: 12.5 } })}, plugins: [] })`);
    assert.deepEqual(fresh, []);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('Your changes: one row per plugin, style and setting, with its kind and who · when; the own styles and settings last', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    for (const colorScheme of ['light', 'dark']) {
      const { ctx, p, errors } = await open(browser, STATE, { colorScheme });
      const when = await p.evaluate(`[changeWhen(${js(TODAY)}), changeWhen('2026-11-27T10:02'), changeWhen(1764000000000)]`);
      assert.match(when[0], /^today /);
      assert.deepEqual(await p.evaluate(ROWS).then((r) => r.map(({ key, name, kind, sub, on }) => ({ key, name, kind, sub, on }))), [
        { key: 'review-my-changes.js', name: 'Review my changes', kind: 'Plugin', sub: `Meridian example · ${when[2]}`, on: true },
        { key: 'checklist.js', name: 'Checklist on the right', kind: 'Plugin', sub: `Claude · ${when[0]}`, on: true },
        { key: 'style:context-pills', name: 'Context pills: a filling gauge', kind: 'Style', sub: `Claude · ${when[0]}`, on: true },
        { key: 'setting:terminal-font', name: 'Terminal font 13 px', kind: 'Setting', sub: `Claude · ${when[1]}`, on: true },
        { key: 'style:*', name: 'Your own styles (user.css)', kind: 'Style', sub: 'You · 1 rule', on: true },
        { key: 'setting:*', name: 'Your own settings (settings.json)', kind: 'Setting', sub: 'You · 1 setting', on: true },
      ], colorScheme);
      const top = await p.evaluate(`(() => {
        const panel = document.querySelector('#side-body .panel');
        return { headers: [...panel.querySelectorAll('h2, h3')].filter((e) => e.checkVisibility()).map((e) => e.textContent),
          panel: panel.getBoundingClientRect().toJSON(),
          rows: [...panel.querySelectorAll('.prow')].map((r) => ({ box: r.getBoundingClientRect().toJSON(), clipped: [...r.querySelectorAll('.pname, .pwho')].some((e) => e.getBoundingClientRect().right > r.getBoundingClientRect().right + 0.5) })),
          example: !!panel.querySelector('.pexample'), field: !!panel.querySelector('.plugin-write input') };
      })()`);
      assert.deepEqual(top.headers, ['Customize', 'Your changes']);
      top.rows.forEach((r, i) => {
        assert.ok(r.box.height <= 46 && r.box.left >= top.panel.left - 0.5 && r.box.right <= top.panel.right + 0.5 && !r.clipped, `${colorScheme}: row ${i + 1} inside the panel`);
        if (i) assert.ok(r.box.top >= top.rows[i - 1].box.bottom - 0.5, `${colorScheme}: rows ${i} and ${i + 1} overlap`);
      });
      assert.equal(top.field, true);
      // The signed and the own styles are both applied while on.
      await p.waitForFunction(`${outline('#topbar')} === 'rgb(4, 5, 6)' && ${outline('#statusbar')} === 'rgb(1, 2, 3)'`);
      assert.deepEqual(await p.evaluate(`[PRO.settings.terminal.fontSize, PRO.settings.editor.fontSize]`), [13, 15]);
      if (process.env.MERIDIAN_SHOTS) await p.locator('#side-pane').screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, `your-changes-${colorScheme}.png`) });
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await browser.close(); }
});

test('a switch works at once and leaves the other rows alone; the state goes to main', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser);
    const sw = (key) => `.prow[data-key="${key}"] .sw`;
    await p.waitForFunction(`${outline('#topbar')} === 'rgb(4, 5, 6)'`);
    // A style block off: its CSS goes, the own styles stay.
    await p.click(sw('style:context-pills'));
    assert.notEqual(await p.evaluate(outline('#topbar')), 'rgb(4, 5, 6)');
    assert.equal(await p.evaluate(outline('#statusbar')), 'rgb(1, 2, 3)');
    assert.deepEqual(await p.evaluate(`calls.filter((c) => c[0] === 'customTogglePlugin').at(-1)`), ['customTogglePlugin', 'style:context-pills', false]);
    assert.match(await p.evaluate(lastToast), /^Off: Context pills: a filling gauge$/);
    assert.equal(await p.evaluate(`document.querySelector('.prow[data-key="style:context-pills"]').classList.contains('off')`), true);
    // The own styles off too, then the block back on.
    await p.click(sw('style:*'));
    assert.notEqual(await p.evaluate(outline('#statusbar')), 'rgb(1, 2, 3)');
    await p.click(sw('style:context-pills'));
    assert.equal(await p.evaluate(outline('#topbar')), 'rgb(4, 5, 6)');
    assert.notEqual(await p.evaluate(outline('#statusbar')), 'rgb(1, 2, 3)');
    await p.click(sw('style:*'));
    await p.waitForFunction(`${outline('#statusbar')} === 'rgb(1, 2, 3)' && ${outline('#topbar')} === 'rgb(4, 5, 6)'`);
    // A setting off: the default; the person's own settings stay.
    await p.click(sw('setting:terminal-font'));
    assert.deepEqual(await p.evaluate(`[PRO.settings.terminal.fontSize, PRO.settings.editor.fontSize]`), [12.5, 15]);
    await p.click(sw('setting:*'));
    assert.deepEqual(await p.evaluate(`[PRO.settings.terminal.fontSize, PRO.settings.editor.fontSize]`), [12.5, 13]);
    await p.click(sw('setting:terminal-font'));
    assert.deepEqual(await p.evaluate(`[PRO.settings.terminal.fontSize, PRO.settings.editor.fontSize]`), [13, 13]);
    // A plugin's switch is the plugin's, as before.
    await p.click(sw('checklist.js'));
    assert.deepEqual(await p.evaluate(`calls.filter((c) => c[0] === 'customTogglePlugin').at(-1)`), ['customTogglePlugin', 'checklist.js', false]);
    assert.deepEqual(await p.evaluate(`PRO.custom.disabled`), ['setting:*', 'checklist.js']);
    // Main's state after a reload: the same rows are off, applied the same way.
    await p.evaluate(`(() => { PRO.custom = { ...PRO.custom, disabled: ['style:context-pills'] }; applyUserCss(PRO.custom); PRO.settings = effectiveSettings(activeSettings(PRO.custom)); renderPanel(); })()`);
    assert.notEqual(await p.evaluate(outline('#topbar')), 'rgb(4, 5, 6)');
    assert.equal(await p.evaluate(outline('#statusbar')), 'rgb(1, 2, 3)');
    assert.deepEqual(await p.evaluate(`[...document.querySelectorAll('.prow.off')].map((r) => r.dataset.key)`), ['style:context-pills']);
    // Safe Mode: no user.css at all, the switches can't be used.
    await p.evaluate(`(() => { PRO.custom = { ...PRO.custom, safeMode: true }; applyUserCss(PRO.custom); renderPanel(); })()`);
    assert.equal(await p.evaluate(`!!document.querySelector('#user-css, #user-css-text')`), false);
    assert.equal(await p.evaluate(`[...document.querySelectorAll('.prow .sw')].every((s) => s.disabled)`), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('«Show what it changes» and «Undo this change» with Return, for a style, a setting and the own rows', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser);
    const menu = async (key, item) => { await p.click(`.prow[data-key="${key}"] .more`); await p.click(`.plugin-menu-item.${item}`); };
    // A style's or a setting's menu has the two items; a plugin's keeps Rename and Open its code after them.
    const items = async (key) => { await p.click(`.prow[data-key="${key}"] .more`); const t = await p.evaluate(`[...document.querySelectorAll('.plugin-menu-item')].map((b) => b.textContent)`); await p.keyboard.press('Escape'); return t; };
    assert.deepEqual(await items('style:context-pills'), ['Show what it changes', 'Undo this change']);
    assert.deepEqual(await items('setting:terminal-font'), ['Show what it changes', 'Undo this change']);
    assert.deepEqual(await items('style:*'), ['Show what it changes', 'Undo this change']);
    assert.deepEqual(await items('checklist.js'), ['Show what it changes', 'Undo this change', 'Rename', 'Open its code']);
    // Show: the block's CSS under its row; the plugin's code, read from main; Hide.
    await menu('style:context-pills', 'show');
    assert.equal(await p.evaluate(`document.querySelector('.prow[data-key="style:context-pills"] .pcode').textContent`), '#topbar { outline: 4px solid rgb(4, 5, 6); }');
    await menu('setting:terminal-font', 'show');
    assert.deepEqual(JSON.parse(await p.evaluate(`document.querySelector('.prow[data-key="setting:terminal-font"] .pcode').textContent`)), { terminal: { fontSize: 13 } });
    await menu('checklist.js', 'show');
    await p.waitForFunction(() => /workbenchPlugin/.test(document.querySelector('.prow[data-key="checklist.js"] .pcode')?.textContent || ''));
    assert.deepEqual(await p.evaluate(`calls.find((c) => c[0] === 'customPluginCode')`), ['customPluginCode', 'checklist.js']);
    await p.click('.prow[data-key="style:context-pills"] .more');
    assert.equal(await p.textContent('.plugin-menu-item.show'), 'Hide what it changes');
    await p.click('.plugin-menu-item.show');
    assert.equal(await p.evaluate(`!!document.querySelector('.prow[data-key="style:context-pills"] .pcode')`), false);

    // Undo a style: the block goes from user.css completely; Return puts it back.
    await menu('style:context-pills', 'undo');
    await p.waitForFunction(`${writes('user.css')}.length === 1`);
    const [after] = await p.evaluate(writes('user.css'));
    assert.equal(after, CSS.replace(/\/\* @change[\s\S]*?\/\* @end \*\/\n/, ''));
    await p.waitForFunction(() => /Undone: Context pills: a filling gauge\s*Return/.test(document.querySelector('#toasts .toast-action')?.textContent || ''));
    await p.click('#toasts .toast-action button');
    await p.waitForFunction(`${writes('user.css')}.length === 2`);
    assert.equal((await p.evaluate(writes('user.css')))[1], CSS);
    // Undone while Claude changed the file again: Return adds the block at the end.
    await p.evaluate(`(() => { PRO.custom = { ...PRO.custom, css: ${js(CSS)} }; renderPanel(); document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()); })()`);
    await menu('style:context-pills', 'undo');
    await p.waitForFunction(`${writes('user.css')}.length === 3`);
    await p.evaluate(`PRO.custom.css = '/* other */\\n'`);
    await p.click('#toasts .toast-action button');
    await p.waitForFunction(`${writes('user.css')}.length === 4`);
    assert.equal((await p.evaluate(writes('user.css')))[3], '/* other */\n' + CSS.slice(CSS.indexOf('/* @change')));
    // The own styles: everything outside the signed blocks goes.
    await p.evaluate(`(() => { PRO.custom = { ...PRO.custom, css: ${js(CSS)} }; renderPanel(); document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()); })()`);
    await menu('style:*', 'undo');
    await p.waitForFunction(`${writes('user.css')}.length === 5`);
    assert.equal((await p.evaluate(writes('user.css')))[4], CSS.slice(CSS.indexOf('/* @change')));

    // Undo a setting: its keys and its entry go; Return puts both back.
    await p.evaluate(`document.querySelectorAll('#toasts .toast').forEach((t) => t.remove())`);
    await menu('setting:terminal-font', 'undo');
    await p.waitForFunction(`${writes('settings.json')}.length === 1`);
    assert.deepEqual(JSON.parse((await p.evaluate(writes('settings.json')))[0]), { editor: { fontSize: 15, fontFamily: '', minimap: false }, terminal: { lineHeight: 1.15 } });
    await p.waitForFunction(() => /Undone: Terminal font 13 px\s*Return/.test(document.querySelector('#toasts .toast-action')?.textContent || ''));
    await p.evaluate(`PRO.custom.settings = JSON.parse(${js((await p.evaluate(writes('settings.json')))[0])})`);
    await p.click('#toasts .toast-action button');
    await p.waitForFunction(`${writes('settings.json')}.length === 2`);
    const back = JSON.parse((await p.evaluate(writes('settings.json')))[1]);
    assert.equal(back.terminal.fontSize, 13);
    assert.deepEqual(back._changes, SETTINGS._changes);
    // The own settings: the ones no change names, back to the defaults (by leaving them out).
    await p.evaluate(`(() => { PRO.custom = { ...PRO.custom, settings: ${js(SETTINGS)} }; renderPanel(); })()`);
    await menu('setting:*', 'undo');
    await p.waitForFunction(`${writes('settings.json')}.length === 3`);
    const own = JSON.parse((await p.evaluate(writes('settings.json')))[2]);
    assert.equal(own.editor.fontSize, undefined);
    assert.equal(own.terminal.fontSize, 13);
    assert.deepEqual(own._changes, SETTINGS._changes);

    // Undo a plugin: deleted (after a snapshot); Return restores that snapshot.
    await p.evaluate(`document.querySelectorAll('#toasts .toast').forEach((t) => t.remove())`);
    await menu('checklist.js', 'undo');
    await p.waitForFunction(() => /Undone: Checklist on the right\s*Return/.test(document.querySelector('#toasts .toast-action')?.textContent || ''));
    assert.deepEqual(await p.evaluate(`calls.find((c) => c[0] === 'customDeletePlugin')`), ['customDeletePlugin', 'checklist.js']);
    await p.click('#toasts .toast-action button');
    await p.waitForFunction(() => calls.some((c) => c[0] === 'customRestore' && c[1] === '1764000000000-delete'));
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('a change Claude just made gets a card: Keep · Undo · Show in Customize', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser);
    const card = `(() => { const n = document.querySelector('#notice'); return n.hidden ? null : { kind: n.querySelector('.pkind')?.textContent, name: n.querySelector('.cc-name')?.textContent, buttons: [...n.querySelectorAll('button')].map((b) => b.textContent) }; })()`;
    const arrive = (patch) => p.evaluate(`(() => {
      const st = { ...PRO.custom, ...${patch}, snapshots: [{ id: String(Date.now()).padStart(13, '0') + '-auto', files: [] }, ...PRO.custom.snapshots] };
      PRO.custom = st; noticeCustomChange(st); renderPanel();
    })()`);
    assert.equal(await p.evaluate(card), null, 'nothing at first');
    // Claude adds a signed block to user.css.
    const css2 = CSS + '/* @change id="bigger-tabs" name="Bigger tabs" by="claude" at="2026-11-30T12:00" */\n.wb-editor-tab { height: 34px; }\n/* @end */\n';
    await arrive(`{ css: ${js(css2)} }`);
    assert.deepEqual(await p.evaluate(card), { kind: 'Style', name: 'Bigger tabs', buttons: ['Keep', 'Undo', 'Show in Customize'] });
    // Show in Customize: the row is marked as just arrived.
    await p.click('#notice button:has-text("Show in Customize")');
    assert.equal(await p.evaluate(`document.querySelector('.prow[data-key="style:bigger-tabs"]').classList.contains('arrived')`), true);
    assert.equal(await p.evaluate(card), null);
    // A signed setting, then Keep.
    const settings2 = { ...SETTINGS, ui: { accent: '#d97757' }, _changes: [...SETTINGS._changes, { id: 'accent', name: 'Warm accent', by: 'claude', at: '2026-11-30T12:01', keys: ['ui.accent'] }] };
    await arrive(`{ settings: ${js(settings2)} }`);
    assert.deepEqual(await p.evaluate(card), { kind: 'Setting', name: 'Warm accent', buttons: ['Keep', 'Undo', 'Show in Customize'] });
    await p.click('#notice button:has-text("Keep")');
    assert.equal(await p.evaluate(card), null);
    // A new plugin, then Undo from the card.
    await arrive(`{ plugins: [...PRO.custom.plugins, { file: 'deploy.js', approved: false, sign: 'name="Deploy button" by="claude"' }] }`);
    assert.deepEqual(await p.evaluate(card), { kind: 'Plugin', name: 'Deploy button', buttons: ['Keep', 'Undo', 'Show in Customize'] });
    await p.click('#notice button:has-text("Undo")');
    await p.waitForFunction(() => calls.some((c) => c[0] === 'customDeletePlugin' && c[1] === 'deploy.js'));
    // Changes this page made itself (Undo, Return) and unsigned edits get no card.
    await p.evaluate(`quietCustom()`);
    await arrive(`{ css: ${js(css2 + '/* @change id="mine" name="Mine" */a{}/* @end */\n')} }`);
    assert.equal(await p.evaluate(card), null);
    await p.evaluate(`PRO.quietUntil = 0`);
    await arrive(`{ css: ${js(css2 + 'b{}\n')} }`);
    assert.equal(await p.evaluate(card), null);
    assert.match(await p.evaluate(`[...document.querySelectorAll('#toasts .toast-action')].at(-1)?.textContent || ''`), /Customization changed\s*Undo/);
    if (process.env.MERIDIAN_SHOTS) {
      await arrive(`{ css: ${js(css2 + '/* @change id="pills2" name="Context pills: a filling gauge" by="claude" */a{}/* @end */\n')} }`);
      await p.screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, 'your-changes-card.png') });
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('the field: the request asks for a signed change named after it; a style written instead of a plugin becomes its row', { skip: !chromium && 'no Playwright' }, async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch { t.skip('no Playwright Chromium'); return; }
  try {
    const { ctx, p, errors } = await open(browser);
    await p.evaluate(`(() => { window.sent = []; window.askToCustomize = async (text) => { sent.push(text); return { id: 't1', exited: false, xterm: {} }; }; })()`);
    await p.click('.plugin-write input');
    await p.keyboard.type('make the context pills fill up by percent');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.prow.building');
    const [sent] = await p.evaluate('sent');
    assert.ok(sent.startsWith('make the context pills fill up by percent — '), sent);
    assert.ok(!/[\r\n]/.test(sent), 'one line: Return sends it');
    for (const part of ['with the name "Make the context pills fill up by percent"', '// @change name="Make the context pills fill up by percent"', '/* @change id=', '/* @end */', '"_changes"']) assert.ok(sent.includes(part), part);
    // Claude wrote a style block with that name: the building row turns into it, with Undo.
    const css2 = CSS + '/* @change id="pills-fill" name="Make the context pills fill up by percent" by="claude" at="2026-11-30T12:00" */\na{}\n/* @end */\n';
    await p.evaluate(`(() => {
      const st = { ...PRO.custom, css: ${js(css2)}, snapshots: [{ id: '1764000000999-auto', files: [] }, ...PRO.custom.snapshots] };
      PRO.custom = st; noticeCustomChange(st); renderPanel();
    })()`);
    await p.waitForFunction(() => !document.querySelector('.prow.building') && document.querySelector('.prow[data-key="style:pills-fill"]')?.classList.contains('arrived'));
    assert.equal(await p.textContent('.prow[data-key="style:pills-fill"] .pname'), 'Make the context pills fill up by percent');
    assert.match(await p.evaluate(`[...document.querySelectorAll('#toasts .toast-action')].at(-1).textContent`), /Added “Make the context pills fill up by percent”\s*Undo/);
    assert.equal(await p.evaluate(`document.querySelector('#notice').hidden`), true, 'no card on top of it');
    // Its Undo takes the block out of user.css.
    await p.click('#toasts .toast-action:last-child button');
    await p.waitForFunction(`${writes('user.css')}.length === 1`);
    assert.equal((await p.evaluate(writes('user.css')))[0], CSS);
    // A setting the same way.
    await p.click('.plugin-write input');
    await p.keyboard.type('terminal font 14');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.prow.building');
    const settings2 = { ...SETTINGS, terminal: { ...SETTINGS.terminal, fontSize: 14 }, _changes: [...SETTINGS._changes, { id: 'term-14', name: 'Terminal font 14', by: 'claude', keys: ['terminal.fontSize'] }] };
    await p.evaluate(`(() => {
      const st = { ...PRO.custom, settings: ${js(settings2)}, snapshots: [{ id: '1764000001999-auto', files: [] }, ...PRO.custom.snapshots] };
      PRO.custom = st; noticeCustomChange(st); renderPanel();
    })()`);
    await p.waitForFunction(() => !document.querySelector('.prow.building') && document.querySelector('.prow[data-key="setting:term-14"]')?.classList.contains('arrived'));
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});
