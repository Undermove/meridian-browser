// The Boost panel's Remix card fits narrow panels (owner 28.11 13:33: the 3-line title overflowed its
// pill over «beta» and the note). Renders the card's markup with Chromium's boost_editor.css in
// headless Chrome at 300 / 350 / 420 px; needs MERIDIAN_CHROMIUM_SRC (a checkout with patch 0365+).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { browser } from './pageio.mjs';
const { env: ENV } = process;

const dir = ENV.MERIDIAN_CHROMIUM_SRC && path.join(ENV.MERIDIAN_CHROMIUM_SRC, 'chrome/browser/resources/webui_browser/meridian');
const ok = dir && fs.existsSync(path.join(dir, 'boost_editor.css')) && /remix-card/.test(fs.readFileSync(path.join(dir, 'boost_editor.html.ts'), 'utf8'));

test('Remix card in the Boost panel: no overlaps, text inside its bounds at 300/350/420 px', { skip: !ok && 'MERIDIAN_CHROMIUM_SRC without the new card' }, async () => {
  const css = fs.readFileSync(path.join(dir, 'boost_editor.css'), 'utf8');
  const tpl = fs.readFileSync(path.join(dir, 'boost_editor.html.ts'), 'utf8');
  const card = tpl.slice(tpl.indexOf('<button id="remix"'), tpl.indexOf('</div>', tpl.indexOf('class="remix-note"')) + 6)
    .replace(/@click="\$\{[^}]*\}"/g, '');
  const b = await browser();
  try {
    for (const w of [300, 350, 420]) {
      const p = await (await b.newContext({ viewport: { width: w, height: 400 } })).newPage();
      await p.setContent(`<!doctype html><meta charset="utf-8"><style>${css}</style><style>body{margin:0;--b-tile:#eee;--b-ink:#222;--b-quiet:#999}</style>
        <div style="width:${w - 48}px;padding:24px"><div class="body"><div class="remix">${card}</div></div></div>`);
      const r = await p.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect().toJSON();
        const over = (a, c) => !(a.right <= c.left || c.right <= a.left || a.bottom <= c.top || c.bottom <= a.top);
        const btn = box('#remix'), title = box('.remix-title'), badge = box('.remix-head .count'), sub = box('.remix-sub'), note = box('.remix-note');
        const inside = (a) => a.left >= btn.left - 0.5 && a.right <= btn.right + 0.5 && a.top >= btn.top - 0.5 && a.bottom <= btn.bottom + 0.5;
        const btnEl = document.querySelector('#remix');
        return { titleIn: inside(title), badgeIn: inside(badge), subIn: inside(sub), titleBadge: over(title, badge), subOver: over(sub, title) || over(sub, badge),
          noteBelow: note.top >= btn.bottom - 0.5, overflow: btnEl.scrollHeight > btnEl.clientHeight + 1, h: btn.height };
      });
      assert.deepEqual({ ...r, h: undefined }, { titleIn: true, badgeIn: true, subIn: true, titleBadge: false, subOver: false, noteBelow: true, overflow: false, h: undefined }, `${w}px: ${JSON.stringify(r)}`);
      assert.ok(r.h < 70, `${w}px: the card stays light (${r.h}px)`);
      await p.close();
    }
  } finally { await b.close(); }
});
