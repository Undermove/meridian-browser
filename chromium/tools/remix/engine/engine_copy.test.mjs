// The engine next to these tests is the one in Chromium (remix_engine.ts, patch «Remix rebuilds the
// page like the source»): checked when MERIDIAN_CHROMIUM_SRC points at a checkout that has it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { env: ENV } = process;

const here = path.dirname(fileURLToPath(import.meta.url));
const src = ENV.MERIDIAN_CHROMIUM_SRC;
const inTree = src && path.join(src, 'chrome/browser/resources/webui_browser/meridian/remix_engine.ts');
const has = inTree && fs.existsSync(inTree) && /export async function runRemix/.test(fs.readFileSync(inTree, 'utf8'));

test('tools/remix/engine/remix_engine.ts is Chromium\'s remix_engine.ts', { skip: !has && 'MERIDIAN_CHROMIUM_SRC has no new remix_engine.ts' }, () => {
  assert.equal(fs.readFileSync(path.join(here, 'remix_engine.ts'), 'utf8'), fs.readFileSync(inTree, 'utf8'));
});

test('the runtime, probes and brief build and parse', async () => {
  const E = await import(path.join(here, 'remix_engine.ts'));
  for (const k of ['RUNTIME', 'PROBE', 'SOURCE_PROBE']) assert.doesNotThrow(() => new Function(E[k]), k);
  assert.doesNotThrow(() => new Function(E.wrapJs('remix.layout({});')));
  assert.equal(E.unwrapJs(E.wrapJs('x();')), 'x();');
  assert.equal(E.checkJs('remix.layout({}); remix.buy(i);').problems.length, 0);
  assert.match(E.checkJs('el.click()').problems[0], /clicks/);
  assert.match(E.SYSTEM, /remix\.layout\(spec\)/);
  assert.deepEqual(E.specFromBlueprint(null, true), { mobile: true });
});
