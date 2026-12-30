/* Meridian Workbench — Project health: how the project is set up for Claude Code, from its files.
 *
 * Cheap and file-based, run when a project opens, when its setup files change and on "Check again":
 *   - CLAUDE.md shouts (IMPORTANT, NEVER, "!!!", lines in capitals);
 *   - CLAUDE.md restates the code: optional, asked of Claude Code on this computer (claude -p through
 *     Meridian, healthClaudeMd), cached per version of the file;
 *   - a .env with no deny rule over it, ~/.ssh not denied (.claude/settings*.json permissions.deny);
 *   - the sandbox off; no hook that runs the tests (Stop / SubagentStop / PostToolUse); a hook script
 *     that exits 1 on failure (2 sends Claude back); no CI workflow that runs the tests;
 *   - old pinned model ids;
 *   - chats running in bypass mode: advice only, the Workbench never changes it.
 * Each finding: why, where (file:line), an example, "Fix with Claude" (a new chat with the fix as its
 * first message) and "Ignore" (for this project; "Show again" in Customize).
 */

// ------------------------------------------------------------ the checks (pure: tests/unit/health.test.js)

const HEALTH_TEST_RE = /\b(?:npm (?:run )?test|yarn (?:run )?test|pnpm (?:run )?test|bun test|npx (?:jest|vitest|playwright test)|jest|vitest|pytest|go test|cargo test|dotnet test|mvn (?:-\S+ )*test|gradle(?:w)? test|\.\/gradlew test|rspec|phpunit|mix test|swift test|make test|ctest|tox|nox)\b|\btests?\/run\.sh\b|\brun_tests?\b/i;
const HEALTH_SHOUT_WORDS = /\b(?:IMPORTANT|NEVER|ALWAYS|MUST|CRITICAL|DO NOT|DON'T|WARNING)\b/;

// The lines of a markdown file outside its code blocks: [{ n, text }].
function healthProse(text) {
  const out = [];
  let fence = false;
  String(text || '').split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return; }
    if (!fence) out.push({ n: i + 1, text: line });
  });
  return out;
}

// A line that shouts: a shouted word, "!!", or mostly capitals.
function healthShouts(line) {
  const t = line.replace(/`[^`]*`/g, '').replace(/https?:\/\/\S+/g, '');
  if (HEALTH_SHOUT_WORDS.test(t) || /!!/.test(t)) return true;
  const letters = t.replace(/[^A-Za-z]/g, '');
  const caps = letters.replace(/[^A-Z]/g, '').length;
  return letters.length >= 12 && caps / letters.length >= 0.75 && /\b[A-Z]{3,}\b.*\b[A-Z]{3,}\b/.test(t);
}

function healthJson(text) {
  try { const v = JSON.parse(String(text || '').replace(/^﻿/, '')); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

// The project's Claude Code settings (.claude/settings.json and settings.local.json), merged as far as
// these checks need: deny rules, the sandbox, hooks [{ event, command, file }].
function healthSettings(files) {
  const out = { deny: [], sandbox: null, hooks: [], files: [] };
  for (const f of ['.claude/settings.json', '.claude/settings.local.json']) {
    if (typeof files[f] !== 'string') continue;
    const s = healthJson(files[f]);
    if (!s) continue;
    out.files.push(f);
    const deny = s.permissions?.deny;
    if (Array.isArray(deny)) out.deny.push(...deny.filter((d) => typeof d === 'string'));
    if (s.sandbox && typeof s.sandbox === 'object' && typeof s.sandbox.enabled === 'boolean') out.sandbox = out.sandbox || s.sandbox.enabled;
    for (const [event, list] of Object.entries(s.hooks && typeof s.hooks === 'object' ? s.hooks : {})) {
      for (const entry of Array.isArray(list) ? list : []) {
        for (const h of Array.isArray(entry?.hooks) ? entry.hooks : []) {
          if (typeof h?.command === 'string') out.hooks.push({ event, command: h.command, file: f });
        }
      }
    }
  }
  return out;
}

// Project files a hook command runs (".claude/hooks/lint.sh", "$CLAUDE_PROJECT_DIR/scripts/x.py").
function healthHookScripts(command) {
  const out = [];
  for (const m of String(command).matchAll(/(?:\$\{?CLAUDE_PROJECT_DIR\}?\/|"\$CLAUDE_PROJECT_DIR"\/|\.\/)?((?:\.claude|scripts|tools|bin|hooks)\/[\w./-]+\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|rb))\b/g)) {
    if (!m[1].split('/').includes('..') && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

const HEALTH_DENY_EXAMPLE = '"permissions": { "deny": ["Read(./.env)", "Read(./.env.*)", "Read(~/.ssh/**)"] }';
const HEALTH_MODEL_RE = /\bclaude-(?:instant-[\w.-]+|2(?:\.\d)?(?:-[\w.-]+)?|3(?:[.-]\d)?-(?:opus|sonnet|haiku)[\w.-]*|[\w.-]+?-20\d{6})\b/g;

// Every finding for a project, from its files: `files` maps project paths to their text (those that
// exist), `dirs` maps folders to the names in them ('' the top), `scripts` hook scripts' text, `bypass`
// how many chats run in bypass mode, `llm` the cached CLAUDE.md verdict ({ pct, examples, secs }, or
// null: not asked yet, or { error }).
function healthChecks({ files = {}, dirs = {}, bypass = 0, llm = null } = {}) {
  const out = [];
  const md = ['CLAUDE.md', '.claude/CLAUDE.md'].find((f) => typeof files[f] === 'string');
  // 1. CLAUDE.md shouts.
  if (md) {
    const loud = healthProse(files[md]).filter((l) => l.text.trim() && healthShouts(l.text));
    if (loud.length) {
      out.push({ k: 'shout', lvl: 'warn', t: `${md} shouts`,
        why: `${loud.length} line${loud.length === 1 ? '' : 's'} with IMPORTANT, NEVER, “!!” or capitals. Current models follow plain instructions; shouting makes them over-cautious and costs extra tool calls.`,
        src: `${md}:${loud[0].n}`, ex: loud.slice(0, 3).map((l) => `${md}:${l.n}  ${l.text.trim().slice(0, 140)}`).join('\n'),
        fix: `Rewrite the lines of ${md} that shout (IMPORTANT, NEVER, !!!, capitals) as plain sentences. Keep their meaning.` });
    }
  }
  // 2. CLAUDE.md restates the code (asked of Claude, when the person asks).
  if (md) {
    if (llm && !llm.error && Number.isFinite(llm.pct)) {
      const where = `Checked by Claude on ${typeof wb !== 'undefined' && wb.platform === 'darwin' ? 'this Mac' : 'this computer'}${llm.secs ? ` · ${llm.secs} s` : ''}`;
      if (llm.pct >= 25) {
        out.push({ k: 'restate', lvl: 'warn', t: `${md} repeats what the code shows`,
          why: `About ${Math.round(llm.pct)}% of it describes what Claude reads from the code anyway. Keep only what the code can’t tell.`,
          src: where, ex: (llm.examples || []).slice(0, 3).map((e) => `“${String(e).slice(0, 140)}”`).join('\n') || undefined,
          fix: `Trim ${md} to what Claude can’t learn from the code. List what you removed.` });
      } else out.push({ k: 'restate', lvl: 'ok', t: `${md} says what the code can’t`, why: `About ${Math.round(llm.pct)}% of it restates the code.`, src: where });
    } else {
      out.push({ k: 'restate', lvl: 'ask', t: `Does ${md} repeat what the code shows?`,
        why: llm?.error ? `Claude couldn’t check it: ${llm.error}` : 'Claude Code on this computer can read it and say. Optional; it sends the file to Claude.',
        src: 'Not checked yet', llm: md });
    }
  }
  // 3. Deny rules: .env, ~/.ssh.
  const st = healthSettings(files);
  const top = dirs[''] || [];
  const envs = top.filter((n) => /^\.env(?:\.(?!example$|sample$|template$|dist$)[\w.-]+)?$/.test(n));
  const denyEnv = st.deny.some((d) => /\.env/.test(d));
  const denySsh = st.deny.some((d) => /\.ssh/.test(d));
  if (envs.length && !denyEnv) {
    out.push({ k: 'deny', lvl: 'risk', t: `Nothing stops agents reading ${envs[0]}`,
      why: `${envs.join(', ')} ${envs.length === 1 ? 'exists' : 'exist'} and no deny rule covers ${envs.length === 1 ? 'it' : 'them'}${denySsh ? '' : ', nor ~/.ssh'}. Auto mode would allow \`cat .env\`, and a key read once stays in the transcript.`,
      src: '.claude/settings.json · permissions.deny', ex: HEALTH_DENY_EXAMPLE,
      fix: 'Add deny rules for .env files and ~/.ssh to .claude/settings.json and show me the diff.' });
  } else if (!denySsh) {
    out.push({ k: 'deny-ssh', lvl: 'warn', t: 'Nothing stops agents reading ~/.ssh',
      why: 'No deny rule covers your SSH keys. A deny rule holds even when a prompt or a page tells the agent otherwise.',
      src: '.claude/settings.json · permissions.deny', ex: '"permissions": { "deny": ["Read(~/.ssh/**)"] }',
      fix: 'Add a deny rule for ~/.ssh (Read(~/.ssh/**)) to .claude/settings.json and show me the diff.' });
  }
  // 4. The sandbox.
  if (st.sandbox !== true) {
    out.push({ k: 'sandbox', lvl: 'warn', t: 'Commands run without the sandbox',
      why: '`npm test` runs your dependencies’ code. With Claude Code’s sandbox on, the system itself stops it reading keys or calling unknown hosts.',
      src: st.files.length ? `${st.files[0]} · sandbox` : '.claude/settings.json · sandbox', ex: '"sandbox": { "enabled": true }',
      fix: 'Turn on Claude Code’s sandbox for this project with network access limited to the package registry and GitHub. Explain what changes.' });
  }
  // 5. A hook that runs the tests before "done".
  const scripts = (h) => healthHookScripts(h.command).map((p) => files[p]).filter((t) => typeof t === 'string');
  const testing = st.hooks.filter((h) => ['Stop', 'SubagentStop', 'PostToolUse'].includes(h.event) && (HEALTH_TEST_RE.test(h.command) || scripts(h).some((t) => HEALTH_TEST_RE.test(t))));
  if (!testing.length) {
    out.push({ k: 'hooks', lvl: 'warn', t: 'No hook runs the tests before “done”',
      why: 'Asking in the prompt isn’t a guarantee. A Stop hook that runs the affected tests sends Claude back when they fail.',
      src: '.claude/settings.json · hooks', ex: '"hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": ".claude/hooks/test.sh" }] }] }',
      fix: 'Add a Stop hook that runs the tests for the changed files and exits 2 on failure.' });
  }
  // 6. Hook scripts that exit 1 (only shown) instead of 2 (sends Claude back).
  const seen = new Set();
  for (const h of st.hooks) {
    const where = [];
    for (const p of healthHookScripts(h.command)) {
      if (typeof files[p] !== 'string' || seen.has(p)) continue;
      seen.add(p);
      String(files[p]).split('\n').forEach((line, i) => { if (/(?:^|[;&|]\s*|\s)exit\s+1\b/.test(line) && !/^\s*#/.test(line)) where.push({ src: `${p}:${i + 1}`, line: line.trim(), file: p }); });
    }
    if (/\bexit\s+1\b/.test(h.command)) where.push({ src: `${h.file} · hooks.${h.event}`, line: h.command.trim().slice(0, 160), file: h.file });
    if (where.length && !out.some((f) => f.k === 'exit1')) {
      out.push({ k: 'exit1', lvl: 'risk', t: 'A hook exits with 1 on failure',
        why: 'Exit 1 is only shown; Claude still marks the task done. Exit 2 sends it back to fix.',
        src: where[0].src, ex: where.slice(0, 3).map((w) => w.line).join('\n'),
        fix: `In ${where[0].file} make the hook's failures exit with 2 instead of 1.` });
    }
  }
  // 7. CI that runs the tests.
  const flows = (dirs['.github/workflows'] || []).filter((n) => /\.ya?ml$/.test(n));
  const runs = flows.find((n) => HEALTH_TEST_RE.test(files[`.github/workflows/${n}`] || ''));
  if (runs) out.push({ k: 'ci', lvl: 'ok', t: 'CI runs the tests on every PR', why: `.github/workflows/${runs} runs them.`, src: 'GitHub Actions' });
  else {
    out.push({ k: 'ci', lvl: 'warn', t: 'No CI workflow runs the tests',
      why: flows.length ? `None of .github/workflows (${flows.slice(0, 3).join(', ')}) runs the tests, so nothing checks a PR before it's merged.` : 'There is no .github/workflows, so nothing checks a PR before it’s merged.',
      src: '.github/workflows', fix: 'Add a GitHub Actions workflow that runs this project’s tests and linters on every pull request.' });
  }
  // 8. Old pinned model ids.
  const pinned = [];
  for (const [p, text] of Object.entries(files)) {
    if (!/^(?:CLAUDE\.md|\.claude\/(?:CLAUDE\.md|settings(?:\.local)?\.json|agents\/[\w.-]+\.md|commands\/[\w.-]+\.md)|\.mcp\.json)$/.test(p)) continue;
    String(text).split('\n').forEach((line, i) => { for (const m of line.matchAll(HEALTH_MODEL_RE)) pinned.push({ src: `${p}:${i + 1}`, id: m[0], line: line.trim() }); });
  }
  if (pinned.length) {
    out.push({ k: 'models', lvl: 'warn', t: `Old model id${pinned.length === 1 ? '' : 's'} pinned`,
      why: `${[...new Set(pinned.map((p) => p.id))].slice(0, 3).join(', ')} keep${pinned.length === 1 ? 's' : ''} the agent on an older model. An alias (opus, sonnet, haiku) follows the current one.`,
      src: pinned[0].src, ex: pinned.slice(0, 3).map((p) => `${p.src}  ${p.line.slice(0, 120)}`).join('\n'),
      fix: `Replace the pinned model ids (${[...new Set(pinned.map((p) => p.id))].slice(0, 5).join(', ')}) with Claude Code's model aliases where they're used. Show me the diff.` });
  }
  // 9. Bypass: advice only.
  if (bypass > 0) {
    out.push({ k: 'bypass', lvl: 'info', t: `${bypass} chat${bypass === 1 ? '' : 's'} run${bypass === 1 ? 's' : ''} with no questions (bypass)`,
      why: 'Your choice, kept as is. Auto mode asks only when unsure; trusted repos and hosts can be listed in plain words in settings.',
      src: 'Advice only · the Workbench doesn’t change it' });
  }
  return out;
}

// Claude's answer about CLAUDE.md: { pct, examples, summary } or null.
function healthParseLlm(text) {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  const v = m && healthJson(m[0]);
  const pct = Number(v?.restated_percent);
  if (!v || !Number.isFinite(pct)) return null;
  return { pct: Math.max(0, Math.min(100, pct)), examples: (Array.isArray(v.examples) ? v.examples : []).filter((e) => typeof e === 'string').slice(0, 3), summary: typeof v.summary === 'string' ? v.summary.slice(0, 300) : '' };
}

// ------------------------------------------------------------ the page

const HEALTH = { findings: [], fixed: new Set(), open: false, running: false, timer: 0, asking: false, llmError: '' };

const healthKey = (k) => `wb.health.${k}`;
function healthIgnored() {
  try { return JSON.parse(localStorage.getItem(healthKey('ignored')) || '{}')[S.project?.root || ''] || []; } catch { return []; }
}
function healthSetIgnored(list) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(healthKey('ignored')) || '{}'); } catch {}
  if (list.length) all[S.project.root] = list; else delete all[S.project.root];
  try { localStorage.setItem(healthKey('ignored'), JSON.stringify(all)); } catch {}
}

async function healthSha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function healthLlmCache() { try { return JSON.parse(localStorage.getItem(healthKey('llm')) || '{}'); } catch { return {}; } }

// What the checks read: the setup files, the folders they look in, hook scripts.
async function healthGather() {
  const files = {}, dirs = {};
  const read = async (p) => {
    try { const r = await wb.read(p); if (typeof r?.content === 'string') files[p] = r.content; } catch {}
  };
  const list = async (d) => {
    try { const r = await wb.list(d, { showHidden: true }); dirs[d] = (r.entries || []).map((e) => e.name); } catch { dirs[d] = []; }
  };
  await Promise.all([list(''), list('.claude'), list('.github/workflows')]);
  const want = ['CLAUDE.md', '.claude/CLAUDE.md', '.claude/settings.json', '.claude/settings.local.json', '.mcp.json'].filter((p) => dirs[p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''].includes(p.split('/').pop()));
  await Promise.all(want.map(read));
  await Promise.all((dirs['.github/workflows'] || []).filter((n) => /\.ya?ml$/.test(n)).slice(0, 20).map((n) => read(`.github/workflows/${n}`)));
  for (const sub of ['agents', 'commands']) {
    if (!(dirs['.claude'] || []).includes(sub)) continue;
    await list(`.claude/${sub}`);
    await Promise.all(dirs[`.claude/${sub}`].filter((n) => n.endsWith('.md')).slice(0, 30).map((n) => read(`.claude/${sub}/${n}`)));
  }
  const st = healthSettings(files);
  await Promise.all([...new Set(st.hooks.flatMap((h) => healthHookScripts(h.command)))].slice(0, 20).map(read));
  return { files, dirs };
}

async function healthRun() {
  if (!S.project || HEALTH.running) return;
  HEALTH.running = true;
  const root = S.project.root;
  try {
    const { files, dirs } = await healthGather();
    if (S.project?.root !== root) return;
    const md = ['CLAUDE.md', '.claude/CLAUDE.md'].find((f) => typeof files[f] === 'string');
    let llm = null;
    if (md) {
      const hash = await healthSha(files[md]);
      llm = healthLlmCache()[hash] || (HEALTH.llmError ? { error: HEALTH.llmError } : null);
      HEALTH.md = { path: md, hash };
    } else HEALTH.md = null;
    const bypass = S.terms.filter((t) => !t.exited && t.permissionMode === 'bypassPermissions').length;
    HEALTH.findings = healthChecks({ files, dirs, bypass, llm });
  } finally { HEALTH.running = false; }
  healthRender();
}

// The CLAUDE.md check, when the person asks for it: Claude Code on this computer, once per version.
async function healthAskClaude() {
  if (!HEALTH.md || HEALTH.asking) return;
  if (typeof agentConsent === 'function' && !(await agentConsent('claude'))) return;
  HEALTH.asking = true;
  HEALTH.llmError = '';
  healthRender();
  const started = Date.now();
  try {
    const answer = healthParseLlm(await wb.healthClaudeMd(HEALTH.md.path));
    if (!answer) throw new Error('its answer had no verdict');
    const cache = healthLlmCache();
    cache[HEALTH.md.hash] = { ...answer, secs: Math.max(1, Math.round((Date.now() - started) / 1000)), at: Date.now() };
    const keys = Object.keys(cache);
    for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete cache[k];
    try { localStorage.setItem(healthKey('llm'), JSON.stringify(cache)); } catch {}
  } catch (err) { HEALTH.llmError = String(err?.message || err).replace(/^Error: /, '').slice(0, 200); }
  HEALTH.asking = false;
  await healthRun();
}

async function healthFix(f) {
  const t = await launch('claude');
  if (!t) return;
  saveTermName(t, `Fix: ${f.t}`.slice(0, 60));
  typeRequest(t, f.fix);
  HEALTH.fixed.add(f.k);
  if (typeof chatsOpen === 'function' && !CHATS.open) chatsOpen(true);
  toast(wbLabel('New chat started with the fix'));
  healthRender();
}

function healthIgnore(f) {
  healthSetIgnored([...new Set([...healthIgnored(), f.k])]);
  toast(wbLabel('Ignored for this project · undo in Customize'));
  healthRender();
  if (typeof PRO !== 'undefined' && PRO.activePanel === 'customize') renderPanel();
}

const healthLive = () => { const ig = healthIgnored(); return HEALTH.findings.filter((f) => !ig.includes(f.k)); };

function healthChip() {
  let chip = document.getElementById('health-chip');
  if (!chip) {
    chip = document.createElement('button');
    chip.id = 'health-chip';
    chip.title = wbLabel('Project health: how this project is set up for Claude Code');
    chip.addEventListener('click', () => (HEALTH.open ? healthClose() : healthOpen()));
    $('#tree-pane').appendChild(chip);
  }
  chip.hidden = !S.project;
  const open = healthLive().filter((f) => (f.lvl === 'risk' || f.lvl === 'warn') && !HEALTH.fixed.has(f.k));
  const risks = open.filter((f) => f.lvl === 'risk').length;
  const better = open.length - risks;
  chip.className = `health-chip${HEALTH.open ? ' on' : ''}`;
  chip.dataset.state = risks ? 'risk' : better ? 'warn' : 'ok';
  const summaryKo = [risks && `위험 ${risks}건`, better && `개선 필요 ${better}건`].filter(Boolean).join(' · ');
  chip.replaceChildren(h('span', 'health-dot'), h('span', 'health-label', WB_KO ? '설정 점검' : wbZh('Health')),
    h('span', 'health-sum', WB_KO ? summaryKo || '이상 없음' : risks || better ? `${risks ? `${risks} risk${risks === 1 ? '' : 's'}` : ''}${risks && better ? ' · ' : ''}${better ? `${better} to improve` : ''}` : wbZh('All fine')));
}

function healthOpen() { HEALTH.open = true; healthRender(); }
function healthClose() { HEALTH.open = false; healthRender(); }

function healthRender() {
  healthChip();
  let pane = document.getElementById('health-pane');
  if (!HEALTH.open || !S.project) { if (pane) pane.hidden = true; return; }
  if (!pane) {
    pane = document.createElement('div');
    pane.id = 'health-pane';
    $('#editor-area').appendChild(pane);
  }
  pane.hidden = false;
  const live = healthLive();
  const n = (l) => live.filter((f) => f.lvl === l && !HEALTH.fixed.has(f.k)).length;
  const head = h('div', 'health-head');
  const title = h('div', 'grow');
  title.append(h('h2', '', 'Project health'), h('p', 'muted', 'How this project is set up for Claude Code, checked against Anthropic’s current best practices. Files only; the CLAUDE.md check uses Claude on this computer when you ask.'));
  const close = h('button', 'icon-btn health-close');
  close.title = wbLabel('Close');
  close.innerHTML = icon('x', 13);
  close.addEventListener('click', healthClose);
  head.append(title, close);
  const score = h('div', 'health-score');
  for (const [v, l] of [[n('risk'), 'risks'], [n('warn'), 'to improve'], [live.filter((f) => f.lvl === 'ok').length, 'fine']]) { const d = h('div'); d.append(h('b', '', String(v)), document.createTextNode(l)); score.append(d); }
  score.append(h('span', 'grow'), btn(HEALTH.running ? 'Checking…' : 'Check again', 'health-again', async () => { HEALTH.fixed.clear(); await healthRun(); toast(wbLabel('Checked again')); }));
  const rows = live.map((f) => {
    const r = h('div', `health-row${HEALTH.fixed.has(f.k) ? ' fixed' : ''}`);
    r.dataset.k = f.k;
    r.dataset.lvl = f.lvl;
    const t = h('span', 't', f.t + ' ');
    t.append(h('span', `pill ${f.lvl}`, { risk: 'Risk', warn: 'Improve', ok: 'Fine', info: 'Advice', ask: 'Optional' }[f.lvl] || ''));
    const acts = h('span', 'acts');
    if (HEALTH.fixed.has(f.k)) acts.append(h('span', 'muted small', 'Sent to a chat'));
    else {
      if (f.llm) { const b = btn(HEALTH.asking ? 'Checking…' : 'Check with Claude', 'accent health-ask', healthAskClaude); b.disabled = HEALTH.asking; acts.append(b); }
      if (f.fix) acts.append(btn('Fix with Claude', 'accent health-fix', () => healthFix(f)));
      if (f.fix || f.lvl === 'info' || f.llm) acts.append(btn('Ignore', 'health-ignore', () => healthIgnore(f)));
    }
    r.append(t, acts, h('span', 'why', f.why), h('span', 'src', f.src || ''));
    if (f.ex) r.append(h('pre', 'ex', f.ex));
    return r;
  });
  const body = h('div', 'health-body');
  body.append(head, score, ...rows);
  pane.replaceChildren(body);
  iconize(pane);
}

// Customize: what was ignored here, to show again.
function healthCustomizeSection() {
  if (!S.project) return null;
  const ig = healthIgnored();
  if (!ig.length) return null;
  const sec = h('div', 'section health-ignored');
  sec.append(h('h3', '', 'Project health: ignored here'));
  for (const k of ig) {
    const f = HEALTH.findings.find((x) => x.k === k);
    const row = h('div', 'row-actions');
    row.append(h('span', 'grow', f ? f.t : k), btn('Show again', 'health-unignore', () => { healthSetIgnored(healthIgnored().filter((x) => x !== k)); healthRender(); renderPanel(); }));
    sec.append(row);
  }
  return sec;
}

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', () => {
    bus.addEventListener('project', () => { HEALTH.findings = []; HEALTH.fixed.clear(); HEALTH.llmError = ''; HEALTH.open = false; healthRender(); healthRun(); });
    wb.onFsChange(({ paths } = {}) => {
      if (!S.project || !(paths || []).some((p) => /^(?:$|CLAUDE\.md$|\.claude(?:\/|$)|\.github(?:\/|$)|\.env|\.mcp\.json$)/.test(String(p)))) return;
      clearTimeout(HEALTH.timer);
      HEALTH.timer = setTimeout(healthRun, 1500);
    });
  });
}
