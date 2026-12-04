// Workbench 1.6: Project health. A chip at the bottom of the left pane sums up how the project is set up
// for Claude Code, from its files; it opens the findings over the editor, each with why, where and an
// example. "Fix with Claude" starts a new chat with the fix as its first message; "Ignore" hides one
// for this project ("Show again" in Customize); "Check with Claude" asks Claude Code on this computer
// (claude -p through Meridian) whether CLAUDE.md only restates the code. Changing a setup file checks
// again by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, SB } from './harness.mjs';
import { standIn, realGit } from './stand_in.mjs';
import { FAKE_CLAUDE } from './fake_claude.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-health-')));
  const bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-e2e-bin-')));
  fs.mkdirSync(path.join(bin, 'home'));
  standIn(bin, 'claude', FAKE_CLAUDE);
  realGit(bin);
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), '# App\n\nThis is a Node.js project.\nIMPORTANT: NEVER edit generated files!!\n');
  fs.writeFileSync(path.join(project, '.env'), 'KEY=x\n');
  fs.mkdirSync(path.join(project, '.claude'));
  fs.writeFileSync(path.join(project, '.claude/settings.json'), JSON.stringify({ model: 'claude-3-5-sonnet-20241022' }, null, 2) + '\n');
  return { project, bin };
}

async function click(wb, expr) {
  const p = await wb.eval(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wb.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const row = (k) => `document.querySelector('#health-pane .health-row[data-k="${k}"]')`;
const keys = `[...document.querySelectorAll('#health-pane .health-row')].map((r) => r.dataset.k)`;

test('Project health: the chip, findings with where and why, Fix with Claude, Ignore and Show again, Check with Claude', async () => {
  const { project, bin } = setup();
  const b = await launch(['about:blank'], { args: [`--meridian-test-project=${project}`, `--meridian-agents-path=${bin}`, '--meridian-no-notify'] });
  const typed = (who) => { try { return fs.readFileSync(path.join(bin, `input-${who}.log`), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  let wb;
  try {
    await b.waitFor(`${SB}.querySelectorAll('meridian-tab-row').length === 1`);
    await b.eval('app.$.tabstrip.runCommand(16, 0)');
    wb = await b.page('chrome://workbench');
    await wb.waitFor(`!document.querySelector('#welcome').hidden`, 15000);
    await wb.eval(`document.querySelector('#open-folder').click()`);
    await wb.waitFor('!!S.project');

    // The chip, checked on open: .env unprotected and a hook-less, CI-less project.
    await wb.waitFor(`!document.querySelector('#health-chip')?.hidden && document.querySelector('#health-chip').dataset.state === 'risk'`, 15000);
    assert.match(await wb.eval(`document.querySelector('#health-chip').textContent`), /^Health1 risk · \d+ to improve$/);
    await click(wb, `document.querySelector('#health-chip')`);
    await wb.waitFor(`!document.querySelector('#health-pane')?.hidden && document.querySelectorAll('#health-pane .health-row').length > 0`);
    const found = await wb.eval(keys);
    for (const k of ['shout', 'restate', 'deny', 'sandbox', 'hooks', 'ci', 'models']) assert.ok(found.includes(k), `${k} in ${found}`);
    assert.equal(await wb.eval(`${row('shout')}.querySelector('.src').textContent`), 'CLAUDE.md:4');
    assert.match(await wb.eval(`${row('shout')}.querySelector('.ex').textContent`), /IMPORTANT: NEVER edit generated files!!/);
    assert.equal(await wb.eval(`${row('models')}.querySelector('.src').textContent`), '.claude/settings.json:2');
    assert.equal(await wb.eval(`${row('deny')}.querySelector('.pill').textContent`), 'Risk');

    // Fix with Claude: a new chat whose first message is the fix.
    await click(wb, `${row('shout')}.querySelector('.health-fix')`);
    await wb.waitFor(`S.terms.length === 1 && ${row('shout')}.classList.contains('fixed')`, 15000);
    const fixLine = () => typed('Alpha').find((l) => l.startsWith('Rewrite the lines of CLAUDE.md that shout'));
    for (let i = 0; i < 100 && !fixLine(); i++) await sleep(150);
    assert.ok(fixLine(), JSON.stringify(typed('Alpha')));
    assert.match(await wb.eval(`${row('shout')}.textContent`), /Sent to a chat/);

    // Ignore: gone here, the chip counts it no more; Customize can show it again.
    const before = await wb.eval(`document.querySelector('#health-chip .health-sum').textContent`);
    await click(wb, `${row('sandbox')}.querySelector('.health-ignore')`);
    await wb.waitFor(`!${row('sandbox')}`);
    assert.notEqual(await wb.eval(`document.querySelector('#health-chip .health-sum').textContent`), before);
    await wb.eval(`(() => { openPanel('customize'); return true; })()`);
    await wb.waitFor(`!!document.querySelector('#side-pane .health-ignored .health-unignore')`);
    await click(wb, `document.querySelector('#side-pane .health-ignored .health-unignore')`);
    await wb.waitFor(`!!${row('sandbox')} && !document.querySelector('#side-pane .health-ignored')`);

    // Check with Claude: Claude Code on this computer, through Meridian; the verdict and who checked.
    await click(wb, `${row('restate')}.querySelector('.health-ask')`);
    await wb.waitFor(`${row('restate')}?.dataset.lvl === 'warn'`, 20000);
    assert.match(await wb.eval(`${row('restate')}.querySelector('.why').textContent`), /About 40%/);
    assert.match(await wb.eval(`${row('restate')}.querySelector('.src').textContent`), /^Checked by Claude on this (Mac|computer)/);
    assert.match(fs.readFileSync(path.join(bin, 'print.log'), 'utf8'), /<CLAUDE\.md>\n# App/);

    // A deny rule added by hand: checked again by itself, the risk goes.
    fs.writeFileSync(path.join(project, '.claude/settings.json'), JSON.stringify({ permissions: { deny: ['Read(./.env)', 'Read(~/.ssh/**)'] } }) + '\n');
    await wb.waitFor(`!${row('deny')} && document.querySelector('#health-chip').dataset.state !== 'risk'`, 15000);
    // The cached verdict stays for the unchanged CLAUDE.md.
    assert.equal(await wb.eval(`${row('restate')}.dataset.lvl`), 'warn');

    await click(wb, `document.querySelector('#health-pane .health-close')`);
    await wb.waitFor(`document.querySelector('#health-pane').hidden`);
  } finally {
    wb?.close();
    await b.close();
    for (const d of [project, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});
