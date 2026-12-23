// Ask on the home page: ⌘J (Ctrl+J) opened it, but the home page lay over it, so nothing seemed to
// happen. The home page (and the Chat view) now make room for it, wherever the sidebar is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, SB } from './harness.mjs';

const AK = 'app.$.ask.shadowRoot';
// What is on top in the middle of the panel, and whether `over` reaches into it.
const seen = (over) => `(() => { const a = app.$.ask.getBoundingClientRect(), o = app.$.${over}.getBoundingClientRect();
  return JSON.stringify({ top: app.shadowRoot.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2)?.id, wide: a.width > 300, apart: o.right <= a.left, room: o.width > 200 }); })()`;
const GOOD = JSON.stringify({ top: 'ask', wide: true, apart: true, room: true });

test('Ask opens beside the home page, not under it', async () => {
  const b = await launch(['chrome://newtab/']);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1 && app.$.home.hasAttribute('shown')`);
    const full = await b.eval(`app.$.home.getBoundingClientRect().width`);
    await b.click(`app.$.home.shadowRoot.querySelector('.quick-act[data-action="ask"]')`);
    await b.waitFor(`app.$.ask.open`);
    await b.waitFor(`${seen('home')} === ${JSON.stringify(GOOD)}`);
    // No page to ask about here, and the panel doesn't claim there is.
    assert.equal(await b.eval(`${AK}.querySelector('#input').placeholder`), 'Ask anything…');
    assert.equal(await b.eval(`!!${AK}.querySelector('#withPage')`), false);

    // The scrollbars follow the theme.
    for (const id of ['home', 'ask', 'chat']) assert.equal(await b.eval(`(getComputedStyle(app.$.${id}).colorScheme === 'dark') === matchMedia('(prefers-color-scheme: dark)').matches`), true, id);

    for (const [name, on] of [['sidebar-right', true], ['sidebar-hidden', true], ['sidebar-right', false], ['sidebar-hidden', false]]) {
      await b.eval(`app.toggleAttribute('${name}', ${on})`);
      await b.waitFor(`${seen('home')} === ${JSON.stringify(GOOD)}`);
    }

    // Closed: the home page has the whole card again.
    await b.click(`${AK}.querySelector('#close')`);
    await b.waitFor(`!app.$.ask.open && app.$.home.getBoundingClientRect().width === ${full}`);
  } finally {
    await b.close();
  }
});

test('Ask opens beside the Chat view too', async () => {
  const b = await launch(['chrome://newtab/']);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval(`app.$.chat.toggle()`);
    await b.waitFor(`app.$.chat.getBoundingClientRect().width > 0`);
    await b.eval(`app.$.ask.toggle()`);
    await b.waitFor(`${seen('chat')} === ${JSON.stringify(GOOD)}`);
  } finally {
    await b.close();
  }
});
