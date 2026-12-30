// A folder in Pinned opens and closes on a click, not on the press: dragging it leaves it as it was.
// A double click only renames it, and the arrow on its right opens and closes it too (issue #465).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, SB, itemEl } from './harness.mjs';

const page = (t) => `data:text/html,<title>${t}</title><h1>${t}</h1>`;
const itemRow = (title) => `${itemEl(title)}?.shadowRoot.querySelector('.row')`;
const closed = (title) => `!!${itemEl(title)}?.shadowRoot.querySelector('.folder-wrap.collapsed')`;
const T = 'app.$.tabstrip';

test('a folder opens on a click, stays as it was when dragged, and a double click only renames it', async () => {
  const b = await launch([page('Doc')]);
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    const add = (title) => b.eval(`${T}.handler_.addFolder({ container: ${T}.state_.activeSpaceId, parentId: '', index: -1 }, ${JSON.stringify(title)})`);
    await add('Work');
    await add('Side');
    await b.waitFor(`!!${itemEl('Work')} && !!${itemEl('Side')}`);
    assert.equal(await b.eval(closed('Side')), false, 'a new folder is open');

    // Dragged into another folder, it is still open, and so is the folder it went into.
    await b.drag(itemRow('Side'), itemRow('Work'), { fy: 0.5 });
    await b.waitFor(`${itemEl('Side')}?.depth === 1`);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await b.eval(closed('Side')), false, 'the dragged folder stays open');
    assert.equal(await b.eval(closed('Work')), false, 'the folder it went into stays open');

    // A press alone does nothing; the click closes it, the next opens it.
    const r = await b.point(itemRow('Work'));
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(await b.eval(closed('Work')), false, 'a press alone leaves it open');
    await b.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await b.waitFor(closed('Work'));
    await b.click(itemRow('Work'));
    await b.waitFor(`!${closed('Work')}`);

    // A double click opens the name field and leaves the folder open.
    await new Promise((res) => setTimeout(res, 600));
    await b.click(itemRow('Work'), { clickCount: 1 });
    await b.click(itemRow('Work'), { clickCount: 2 });
    await b.waitFor(`!!${itemEl('Work')}.shadowRoot.querySelector('input.rename')`);
    await new Promise((res) => setTimeout(res, 400));
    assert.equal(await b.eval(closed('Work')), false, 'a double click leaves it open');
    await b.key('Escape', 'Escape', 27);
    await b.waitFor(`!${itemEl('Work')}.shadowRoot.querySelector('input.rename')`);

    // The arrow on the right closes and opens it.
    const arrow = `${itemEl('Work')}.shadowRoot.querySelector('.row.folder .fold')`;
    assert.ok(await b.eval(`!!${arrow}`), 'the folder has an arrow');
    await b.click(arrow);
    await b.waitFor(closed('Work'));
    await b.click(arrow);
    await b.waitFor(`!${closed('Work')}`);
  } finally { await b.close(); }
});
