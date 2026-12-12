// Shared fixtures for the site's browser tests.
//
// - Every request that leaves 127.0.0.1 is aborted unless a test routes it (fonts, GitHub's API,
//   goatcounter): tests never reach the network, the real analytics or GitHub's rate limit.
// - JS coverage of every page a test opens is saved for coverage.mjs. Open pages with `open()` (or
//   use `page`), so their coverage is kept too.
import { test as base, expect } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RAW_DIR } from './coverage.mjs';
import { mutantFrom, mutantBody } from './mutant.mjs';

const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\//;

// Headless Chromium on Linux sends the page a pointer at (0, 0) when it opens; macOS sends none. The
// pages react to the pointer, so every test would start in another state on CI. Until a pointer
// arrives anywhere else, events at (0, 0) are dropped before the page's own listeners see them.
function noPhantomPointer() {
  let real = false;
  for (const type of ['pointerover', 'pointerenter', 'pointermove', 'mouseover', 'mouseenter', 'mousemove']) {
    addEventListener(type, (e) => {
      if (real || !e.isTrusted) return;
      if (e.clientX === 0 && e.clientY === 0) e.stopImmediatePropagation();
      else real = true;
    }, true);
  }
}

// The pages pick a download by platform. Chromium reports the host's platform whatever the user agent
// says, so a test would see a Linux visitor on CI and a Mac one locally. The platform follows the user
// agent here, as in a real browser; a test's own init scripts run later and can still pin another.
export const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
function platformFromUserAgent() {
  const ua = navigator.userAgent;
  const [platform, uaPlatform] = /Windows/.test(ua) ? ['Win32', 'Windows']
    : /iPhone|iPad/.test(ua) ? ['iPhone', '']
    : /Macintosh/.test(ua) ? ['MacIntel', 'macOS']
    : /Android/.test(ua) ? ['Linux armv8l', 'Android']
    : /Linux|X11/.test(ua) ? ['Linux x86_64', 'Linux'] : ['', ''];
  Object.defineProperty(Navigator.prototype, 'platform', { get: () => platform, configurable: true });
  if (self.NavigatorUAData) Object.defineProperty(NavigatorUAData.prototype, 'platform', { get: () => uaPlatform, configurable: true });
}

// Read once per worker: a bad MUTANT fails the run before any test passes against the real page.
const MUTANT = mutantFrom(process.env);
const MUTANT_BODY = MUTANT && mutantBody(MUTANT, process.cwd());

async function isolate(context) {
  await context.addInitScript(noPhantomPointer);
  await context.addInitScript(platformFromUserAgent);
  await context.route((url) => !LOCAL.test(url.href), (route) => route.abort('blockedbyclient'));
  if (MUTANT) await context.route((url) => url.pathname === '/' + MUTANT.file, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: MUTANT_BODY }));
}

async function startCoverage(page) {
  await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: false });
}

function saveCoverage(entries, testInfo) {
  const keep = entries
    .filter((e) => LOCAL.test(e.url) && e.source)
    .map(({ url, source, functions }) => ({ url: new URL(url).pathname, source, functions }));
  if (!keep.length) return;
  fs.mkdirSync(RAW_DIR, { recursive: true });
  // The spec's name leads, so the files show which specs run a line (mutation sweeps run only those).
  const name = `${path.basename(testInfo.file, '.spec.mjs')}-${testInfo.workerIndex}-${crypto.randomUUID()}.json`;
  fs.writeFileSync(path.join(RAW_DIR, name), JSON.stringify(keep));
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await isolate(context);
    await use(context);
  },
  page: async ({ page }, use, testInfo) => {
    await startCoverage(page);
    await use(page);
    if (!page.isClosed()) saveCoverage(await page.coverage.stopJSCoverage(), testInfo);
  },
  // open(url, contextOptions): a page in a fresh context (its own user agent, viewport, reduced
  // motion…), isolated and covered like `page`. `init` scripts run before the page's own.
  open: async ({ browser }, use, testInfo) => {
    const opened = [];
    await use(async (url, { init = [], ...options } = {}) => {
      const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL, userAgent: USER_AGENT, ...options });
      await isolate(context);
      for (const script of [].concat(init)) await context.addInitScript(script);
      const page = await context.newPage();
      await startCoverage(page);
      opened.push(page);
      if (url) await page.goto(url);
      return page;
    });
    for (const page of opened) {
      if (!page.isClosed()) saveCoverage(await page.coverage.stopJSCoverage(), testInfo);
      await page.context().close();
    }
  },
});

export { expect };

// GitHub's release list as the landing page asks for it. The newest is a beta, the next is Mac-only
// (as 1.7.3 was), a draft is skipped, and an old one has no assets: Mac comes from 1.8.1, Windows from 1.8.0.
export const RELEASES_API = 'https://api.github.com/repos/Undermove/meridian-browser/releases?per_page=30';
export const ASSETS = 'https://github.com/Undermove/meridian-browser/releases/download/';
const asset = (tag, name) => ({ name, browser_download_url: `${ASSETS}${tag}/${name}` });
export const RELEASE_LIST = [
  { tag_name: 'v1.9.0-beta', prerelease: true, assets: [asset('v1.9.0-beta', 'Meridian-win.exe'), asset('v1.9.0-beta', 'Meridian-mac-arm64.dmg')] },
  { tag_name: 'v1.8.2', draft: true, assets: [asset('v1.8.2', 'Meridian-win.exe')] },
  { tag_name: 'v1.8.1', assets: [asset('v1.8.1', 'Meridian-mac-arm64.dmg')] },
  { tag_name: 'v1.8.0', assets: [asset('v1.8.0', 'Meridian-mac-arm64.dmg'), asset('v1.8.0', 'Meridian-win.exe')] },
  { tag_name: 'v0.1.0' },
];
// Answers the release list (or fails it with a status), and the downloads with 204, so a click on one
// leaves the page where it is (the harness would otherwise abort it into an error page).
export async function routeReleases(page, list = RELEASE_LIST) {
  await page.route(RELEASES_API, (r) => (typeof list === 'number' ? r.fulfill({ status: list }) : r.fulfill({ json: list })));
  await page.route(`${ASSETS}**`, (r) => r.fulfill({ status: 204 }));
}

// A page's HTML with `from` replaced by `to`, served in place of the file: shows a test can fail
// when the code it checks changes, without editing the file.
export async function mutate(page, file, from, to) {
  const body = fs.readFileSync(path.resolve(file), 'utf8');
  if (!body.includes(from)) throw new Error(`mutate: ${JSON.stringify(from)} is not in ${file}`);
  await page.route((url) => url.pathname === '/' + file, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: body.replace(from, to) }));
}
