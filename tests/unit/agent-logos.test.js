// The agents' marks and the Workbench's agent control: the real workbench.html + workbench.css +
// icons.js + agent-logos.js + workbench.js in a headless page, with a stand-in for the C++ bridge.
// - every agent shows a drawn mark (its maker's, or the neutral tile where the maker doesn't allow
//   it): no letter tiles ("Cl", "Cx", "Ge", …) anywhere;
// - the welcome screen's "Agents on this computer": a missing agent has an Install button that runs
//   its install command in a terminal shown right there (install:<id>), then looks again; with no
//   npm the button opens the maker's install page instead;
// - the top bar holds one control (mark + name + caret); its menu lists every agent with its state
//   (ready / Sign in / Install) and the agents' browser access as a switch in words.
// Needs Playwright's Chromium (npx playwright install chromium); skipped without it.
// Run: node --test 'tests/unit/*.test.js'
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const R = path.join(__dirname, '../../src/renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const { agentLogoSvg, agentHasLogo, DATA } = require(path.join(R, 'agent-logos.js'));

const STANDINS = `
window.__creates = []; window.__host = []; window.__writes = [];
const base = {
  platform: 'darwin',
  info: async () => JSON.parse(JSON.stringify(window.__info)),
  onFsChange() {}, onHostCommand() {}, onCustomChange() {}, onVaultChange() {},
  onPtyData(fn) { window.__data = fn; }, onPtyExit(fn) { window.__exit = fn; },
  ptyCreate: async (o) => { window.__creates.push(o); return { id: 't' + window.__creates.length, kind: o.kind, title: 'Installing' }; },
  ptyWrite(id, d) { window.__writes.push([id, d]); },
  ptyList: async () => [],
  agentSignIns: async () => window.__signIns,
  toHost(m) { window.__host.push(m); },
};
window.workbench = new Proxy(base, { get: (o, k) => (k in o ? o[k] : async () => null) });
window.require = Object.assign(() => {}, { config() {} });
class Terminal { constructor() { this.cols = 80; this.rows = 12; this.options = {}; this.unicode = {}; this.out = []; }
  open() {} write(d) { this.out.push(d); } writeln(d) { this.out.push(d); } onData() {} onTitleChange() {} attachCustomKeyEventHandler() {} loadAddon() {} focus() {} }
window.Terminal = Terminal;
window.FitAddon = { FitAddon: class { fit() {} proposeDimensions() { return { cols: 80, rows: 12 }; } } };
`;

const INFO = {
  platform: 'darwin', project: null, recents: [], terminals: true, agentAccess: 'off',
  agents: {
    claude: { id: 'claude', installed: true, mcp: true, install: 'curl -fsSL https://claude.ai/install.sh | bash', page: 'https://code.claude.com/docs/en/setup' },
    codex: { id: 'codex', installed: true, mcp: true, install: 'npm install -g @openai/codex', page: 'https://github.com/openai/codex' },
    gemini: { id: 'gemini', installed: false, mcp: false, install: 'npm install -g @google/gemini-cli', page: 'https://github.com/google-gemini/gemini-cli' },
    copilot: { id: 'copilot', installed: true, extra: true, mcp: true, install: 'npm install -g @github/copilot', page: 'https://github.com/github/copilot-cli' },
    opencode: { id: 'opencode', installed: true, extra: true, mcp: true, install: 'curl', page: 'https://opencode.ai/docs/' },
    cursor: { id: 'cursor', installed: true, extra: true, mcp: false, install: 'curl', page: 'https://cursor.com/cli' },
    qwen: { id: 'qwen', installed: true, extra: true, mcp: false, install: 'npm', page: 'https://github.com/QwenLM/qwen-code' },
  },
};

// (The agents come in sorted by id, as the C++ dictionary sends them: the lists keep Meridian's order.)
function page(info, scheme) {
  const html = read('dev/workbench.html');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<!-- xterm'));
  return `<!doctype html><html><head><meta charset="utf-8"><style>${read('dev/workbench.css')}</style></head><body>${body}
<script>window.__info = ${JSON.stringify({ ...info, agents: Object.fromEntries(Object.entries(info.agents).sort()) })}; window.__signIns = { claude: true, codex: false, cursor: null, opencode: true };</script>
<script>${STANDINS}</script><script>${read('icons.js')}</script><script>${read('agent-logos.js')}</script><script>${read('dev/workbench.js')}</script></body></html>`;
}

let chromium;
try { ({ chromium } = require('playwright')); } catch {}

async function open(browser, info = INFO, scheme = 'light') {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: scheme, deviceScaleFactor: 2 });
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.setContent(page(info, scheme));
  await p.waitForFunction(() => document.querySelectorAll('#welcome-agents .agent-row').length >= 3 && !!document.getElementById('agent-pick'));
  return p;
}

// Letters in a mark: what the old tiles were.
const LETTERS = `[...document.querySelectorAll('.mark, .launch .mark')].filter((m) => m.textContent.trim()).map((m) => m.textContent.trim())`;

test('every agent id draws an <svg>: makers’ marks where allowed, the neutral tile otherwise', () => {
  for (const id of ['claude', 'codex', 'gemini', 'copilot', 'opencode', 'cursor', 'qwen', 'amp', 'goose', 'droid', 'grok', 'shell',
    'claude-code', 'claude-desktop', 'vscode', 'visualstudio', 'windsurf', 'lmstudio', 'ollama', 'api', 'cloud', 'something-new']) {
    for (const size of [16, 20, 24]) {
      const svg = agentLogoSvg(id, size);
      assert.match(svg, new RegExp(`^<svg class="agent-logo (is-mark|is-tile)"[^>]* width="${size}" height="${size}" viewBox="[^"]+"`), id);
      // The text between tags (not a tag-stripping regex: CodeQL js/incomplete-multi-character-sanitization).
      const text = [...svg.matchAll(/>([^<]*)</g)].map((m) => m[1]).join('');
      assert.doesNotMatch(text, /\S/, `${id}: no text in the mark`);
      assert.doesNotMatch(svg, /<text\b/, `${id}: no <text> in the mark`);
    }
  }
  // Brands that ask for written permission (Anthropic, OpenAI) or don't allow it: the tile.
  for (const id of ['claude', 'claude-code', 'claude-desktop', 'codex', 'goose', 'droid', 'ollama', 'vscode', 'visualstudio', 'api']) {
    assert.equal(agentHasLogo(id), false, `${id} is a neutral tile`);
  }
  for (const id of ['gemini', 'copilot', 'cursor', 'cursor-agent', 'opencode', 'qwen', 'lmstudio']) assert.equal(agentHasLogo(id), true, id);
  // Item 19: an agent session never looks like a shell — agents get the neutral spark, «>_» is a shell's only.
  for (const id of ['claude', 'claude-code', 'codex', 'sandbox-claude', 'amp', 'goose', 'droid']) assert.match(agentLogoSvg(id), /data-logo="tile:agent"/, id);
  for (const id of ['shell', 'sandbox-shell']) assert.match(agentLogoSvg(id), /data-logo="tile:cli"/, id);
  // Each drawing gets its own gradient id.
  const a = agentLogoSvg('gemini'), b = agentLogoSvg('gemini');
  assert.notEqual(a.match(/id="([^"]+)"/)[1], b.match(/id="([^"]+)"/)[1]);
  // Single-colour marks follow the text colour (light and dark).
  for (const id of ['copilot', 'cursor', 'opencode', 'qwen']) assert.match(agentLogoSvg(id), /currentColor/);
  assert.ok(Object.keys(DATA.marks).length >= 6);
});

test('Workbench: marks instead of letter tiles; Install on the welcome list; one agent control with a menu', async (t) => {
  let browser;
  try { browser = chromium && await chromium.launch({ headless: true }); } catch {}
  if (!browser) { t.skip('Playwright Chromium is not installed'); return; }
  try {
    for (const scheme of ['light', 'dark']) {
      const p = await open(browser, INFO, scheme);
      // The welcome list: a drawn mark on every row, no letters.
      const rows = await p.evaluate(() => [...document.querySelectorAll('#welcome-agents .agent-row')].map((r) => ({
        kind: r.dataset.kind, svg: !!r.querySelector('.mark svg'), w: Math.round(r.querySelector('.mark').getBoundingClientRect().width),
        state: r.querySelector('.state').textContent, install: r.querySelector('[data-install]')?.textContent || '' })));
      assert.deepEqual(rows.map((r) => r.kind), ['claude', 'codex', 'gemini', 'copilot', 'opencode', 'cursor', 'qwen']);
      for (const r of rows) { assert.ok(r.svg, `${r.kind} has a drawn mark`); assert.equal(r.w, 18, `${r.kind} mark size`); }
      assert.deepEqual(await p.evaluate(LETTERS), [], 'no letter tiles');
      // Gemini missing: a button, not the command as text.
      const gemini = rows.find((r) => r.kind === 'gemini');
      assert.equal(gemini.install, 'Install');
      assert.doesNotMatch(gemini.state, /npm/);
      // The top bar: one control.
      const bar = await p.evaluate(() => [...document.getElementById('launcher').children].map((e) => ({ id: e.id, text: e.textContent.trim(), svg: !!e.querySelector('.mark svg') })));
      assert.deepEqual(bar, [{ id: 'agent-pick', text: 'Claude Code', svg: true }]);
      if (process.env.MERIDIAN_SHOTS) await p.screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, `welcome-${scheme}.png`), clip: { x: 0, y: 0, width: 1280, height: 860 } });

      // The menu: every agent with its state; Codex says sign in, Gemini Install.
      await p.click('#agent-pick');
      await p.waitForFunction(() => !document.getElementById('popover').hidden && document.querySelectorAll('.am-row').length >= 7);
      await p.waitForFunction(() => document.querySelector('.am-row[data-kind="codex"] .am-act')?.textContent === 'Sign in');
      const menu = await p.evaluate(() => [...document.querySelectorAll('.am-row')].map((r) => ({ kind: r.dataset.kind, sub: r.querySelector('.am-sub').textContent, act: r.querySelector('.am-act')?.textContent || '', svg: !!r.querySelector('.mark svg') })));
      assert.deepEqual(menu.map((r) => [r.kind, r.sub, r.act]), [
        ['claude', 'Ready', ''], ['codex', 'Not signed in', 'Sign in'], ['gemini', 'Not installed', 'Install'],
        ['copilot', '', ''], ['opencode', 'Ready', ''], ['cursor', '', ''], ['qwen', '', ''], ['shell', '', '']]);
      assert.ok(menu.every((r) => r.svg), 'marks in the menu');
      assert.deepEqual(await p.evaluate(LETTERS), [], 'no letter tiles in the menu');
      // Browser access in words, as a switch.
      assert.equal(await p.evaluate(() => document.querySelector('.am-access .am-name').textContent), 'Agents can use this browser');
      assert.equal(await p.evaluate(() => document.getElementById('agent-access').checked), false);
      await p.evaluate(() => { window.__info.agentAccess = 'ask'; });
      await p.click('.am-access .switch');
      await p.waitForFunction(() => window.__host.some((m) => m.type === 'agent-access' && m.on === true));
      await p.waitForFunction(() => /Ask before acting/.test(document.querySelector('.am-access .am-sub').textContent));
      // Now the agents that get the browser tools say so, in words.
      await p.waitForFunction(() => document.querySelector('.am-row[data-kind="claude"] .am-sub').textContent === 'Ready · uses this browser');
      if (process.env.MERIDIAN_SHOTS) {
        const r = await p.evaluate(() => { const a = document.getElementById('agent-pick').getBoundingClientRect(); const b = document.getElementById('popover').getBoundingClientRect(); return { x: Math.min(a.x, b.x) - 12, y: 0, width: Math.max(a.right, b.right) - Math.min(a.x, b.x) + 24, height: b.bottom + 12 }; });
        await p.screenshot({ path: path.join(process.env.MERIDIAN_SHOTS, `menu-${scheme}.png`), clip: r });
      }
      await p.click('.am-access .am-settings');
      assert.ok(await p.evaluate(() => window.__host.some((m) => m.type === 'settings-ai')));
      await p.keyboard.press('Escape');
      await p.mouse.click(5, 500);

      // Install on the welcome list: install:gemini in a terminal right under the list, then it looks again.
      await p.click('#welcome-agents .agent-row[data-kind="gemini"] [data-install]');
      await p.waitForFunction(() => window.__creates.some((c) => c.kind === 'install:gemini'));
      await p.waitForFunction(() => !document.getElementById('welcome-install').hidden && /Installing Gemini/.test(document.querySelector('.install-title').textContent));
      assert.equal(await p.evaluate(() => document.querySelector('#welcome-agents .agent-row[data-kind="gemini"] .state').textContent), 'Installing…');
      const id = await p.evaluate(() => 't' + window.__creates.length);
      await p.evaluate((id) => { window.__info.agents.gemini.installed = true; window.__data({ id, data: 'added 1 package\r\n' }); window.__exit({ id, code: 0 }); }, id);
      await p.waitForFunction(() => /Gemini is installed/.test(document.querySelector('.install-title').textContent));
      await p.waitForFunction(() => document.querySelector('#welcome-agents .agent-row[data-kind="gemini"] .state').textContent === 'Installed');
      assert.equal(await p.evaluate(() => document.querySelectorAll('#welcome-agents [data-install]').length), 0);
      assert.deepEqual(p.errors, [], 'the page threw');
      await p.close();
    }

    // No npm: the button opens Gemini CLI's own install page instead of a command that can't run.
    const noNode = JSON.parse(JSON.stringify(INFO));
    noNode.agents.gemini.needs = 'Node.js (nodejs.org)';
    const p = await open(browser, noNode);
    assert.equal(await p.evaluate(() => document.querySelector('.agent-row[data-kind="gemini"] [data-install]').textContent), 'Install…');
    await p.click('.agent-row[data-kind="gemini"] [data-install]');
    await p.waitForFunction(() => window.__host.some((m) => m.type === 'link' && m.url === 'https://github.com/google-gemini/gemini-cli'));
    assert.equal(await p.evaluate(() => window.__creates.length), 0, 'no terminal without npm');
    assert.deepEqual(p.errors, [], 'the page threw');
    await p.close();
  } finally {
    await browser.close();
  }
});
