// The browser side of the Remix engine, in headless Chrome (Playwright), the way Meridian does it:
// the remix's CSS in the page and its script (runtime kit + the AI's part) in an isolated world on
// every load; the probes in another isolated world; a reload when the script changed.
// Used by pipeline.test.mjs (stand-in AI) and harness.mjs (the real Claude Code).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { env: ENV } = process;

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// The engine: Chromium's remix_engine.ts when MERIDIAN_CHROMIUM_SRC points at a checkout that has
// it, else the copy next to this file (kept identical: engine_copy.test.mjs).
export function enginePath() {
  const src = ENV.MERIDIAN_CHROMIUM_SRC;
  const inTree = src && path.join(src, 'chrome/browser/resources/webui_browser/meridian/remix_engine.ts');
  return inTree && fs.existsSync(inTree) && /export async function runRemix/.test(fs.readFileSync(inTree, 'utf8'))
    ? inTree : path.join(here, 'remix_engine.ts');
}
export const E = await import(enginePath());

export function playwright() {
  for (const p of [ENV.PLAYWRIGHT_PATH, path.join(here, '../../../../node_modules/playwright'), path.join(os.homedir(), 'repos/meridian-browser/node_modules/playwright')]) {
    if (!p) continue;
    try { return require(p); } catch {}
  }
  return require('playwright');
}

export async function browser() {
  const { chromium } = playwright();
  return chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] });
}

async function evalIn(page, expression, world = 'meridian-probe') {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: world });
    const r = await cdp.send('Runtime.evaluate', { contextId: executionContextId, expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('probe: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  } finally { await cdp.detach().catch(() => {}); }
}

export async function sourceBlueprint(ctx, url, shotFile) {
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForTimeout(300);
  const bp = await evalIn(p, E.SOURCE_PROBE);
  const jpeg = await p.screenshot({ type: 'jpeg', quality: 72 });
  if (shotFile) fs.writeFileSync(shotFile, jpeg);
  await p.close();
  return { bp, jpeg: jpeg.toString('base64') };
}

// The target tab with a remix that can be applied, probed and photographed.
export async function openTarget(ctx, url, { settleMs = 400 } = {}) {
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Page.enable');
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || /Remix/.test(m.text())) errors.push(m.text()); });
  let scriptId = null, stored = { css: '', js: '' };
  const install = async () => {
    if (scriptId) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
    scriptId = null;
    if (!stored.js && !stored.css) return;
    const src = `(() => { const go = () => {
      const s = document.createElement('style'); s.id = 'meridian-boost-remix'; s.textContent = ${JSON.stringify(stored.css)}; document.documentElement.appendChild(s);
      try { ${stored.js} } catch (e) { console.error('Remix script', e); } };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go(); })();`;
    ({ identifier: scriptId } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: src, worldName: 'meridian-boost' }));
  };
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(settleMs);
  const t = {
    page, errors,
    reloads: 0,
    // As the Remix panel stores a remix: CSS live, the script (with the runtime) after a reload.
    async apply(remix) {
      const next = remix ? { css: remix.css || '', js: E.wrapJs(remix.js || '') } : { css: '', js: '' };
      const reload = next.js !== stored.js;
      stored = next;
      await install();
      if (reload) {
        t.reloads++;
        await page.reload({ waitUntil: 'load' });
      } else {
        await page.evaluate((css) => { const s = document.getElementById('meridian-boost-remix'); if (s) s.textContent = css; }, stored.css).catch(() => {});
      }
      await page.waitForTimeout(settleMs);
    },
    probe: () => evalIn(page, E.PROBE),
    shot: async (file, opts = {}) => { const b = await page.screenshot({ type: 'jpeg', quality: 75, ...opts }); if (file) fs.writeFileSync(file, b); return b.toString('base64'); },
  };
  return t;
}
