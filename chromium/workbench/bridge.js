// The Workbench page's `window.workbench` (what the Electron build's preload
// gave it), over chrome.send to Meridian's WorkbenchHandler (C++). The handler
// checks every argument again; this file only shapes the calls.
(() => {
  'use strict';
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  // ResolveJavascriptCallback / FireWebUIListener call these.
  window.cr = window.cr || {};
  window.cr.webUIResponse = (id, ok, value) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (ok) p.resolve(value);
    else p.reject(new Error(typeof value === 'string' ? value : 'Failed'));
  };
  window.cr.webUIListenerCallback = (event, ...args) => {
    for (const fn of listeners.get(event) || []) {
      try { fn(...args); } catch (err) { console.error(err); }
    }
  };

  const invoke = (method, ...args) => new Promise((resolve, reject) => {
    const id = `wb${++seq}`;
    pending.set(id, { resolve, reject });
    chrome.send('invoke', [id, method, args]);
  });
  const send = (method, ...args) => chrome.send('send', [method, args]);

  // Terminal hyperlinks (OSC 8): output from any program can carry them.
  // xterm's default handler opens them with window.open() from this
  // chrome:// page; here every xterm gets a handler that takes only http(s)
  // and opens it in a normal tab through the host (toHost, which checks the
  // scheme again). xterm.js loads after this file and sets the global
  // `Terminal`; the setter wraps it so every `new Terminal(opts)` gets it.
  const openTerminalLink = (event, uri) => {
    let url;
    try { url = new URL(String(uri)); } catch { return; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    send('toHost', { type: 'link', url: url.href });
  };
  const terminalLinkHandler = Object.freeze({ activate: openTerminalLink, allowNonHttpProtocols: false });
  let SafeTerminal;
  Object.defineProperty(window, 'Terminal', {
    configurable: false,
    enumerable: true,
    get: () => SafeTerminal,
    set: (Base) => {
      if (SafeTerminal || typeof Base !== 'function') return;
      SafeTerminal = class extends Base {
        constructor(options = {}) {
          super({ ...options, linkHandler: terminalLinkHandler });
        }
      };
    },
  });
  const listen = (channel) => (fn) => {
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(fn);
    return () => listeners.get(channel)?.delete(fn);
  };

  // A context menu drawn in the page (no privileges involved): resolves with
  // the chosen item's id, or null.
  let lastPointer = { x: 40, y: 40 };
  addEventListener('pointerdown', (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, true);
  addEventListener('contextmenu', (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, true);
  function menu(items) {
    return new Promise((resolve) => {
      const shield = document.createElement('div');
      shield.className = 'wb-menu-shield';
      const box = document.createElement('div');
      box.className = 'wb-menu';
      box.setAttribute('role', 'menu');
      let done = false;
      const finish = (id) => {
        if (done) return;
        done = true;
        shield.remove();
        removeEventListener('keydown', onKey, true);
        resolve(id);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish(null); } };
      for (const it of (Array.isArray(items) ? items : []).slice(0, 40)) {
        if (it?.type === 'separator') {
          box.append(Object.assign(document.createElement('div'), { className: 'wb-menu-sep' }));
          continue;
        }
        const b = document.createElement('button');
        b.className = 'wb-menu-item';
        b.setAttribute('role', 'menuitem');
        b.textContent = String(it?.label || '').slice(0, 100);
        b.disabled = it?.enabled === false;
        b.addEventListener('click', () => finish(String(it?.id || '')));
        box.append(b);
      }
      shield.addEventListener('pointerdown', (e) => { if (e.target === shield) finish(null); });
      shield.append(box);
      document.body.append(shield);
      addEventListener('keydown', onKey, true);
      const r = box.getBoundingClientRect();
      box.style.left = `${Math.max(4, Math.min(lastPointer.x, innerWidth - r.width - 4))}px`;
      box.style.top = `${Math.max(4, Math.min(lastPointer.y, innerHeight - r.height - 4))}px`;
    });
  }
  const style = document.createElement('style');
  style.textContent = `
    .wb-menu-shield { position: fixed; inset: 0; z-index: 10000; }
    .wb-menu { position: fixed; min-width: 180px; padding: 4px; border-radius: 9px;
      background: var(--panel, Canvas); color: var(--text, CanvasText);
      box-shadow: 0 10px 30px rgba(0,0,0,.28), 0 0 0 .5px rgba(127,127,127,.35); font: 13px system-ui; }
    .wb-menu-item { display: block; width: 100%; padding: 5px 10px; border: 0; border-radius: 6px;
      background: none; color: inherit; font: inherit; text-align: left; }
    .wb-menu-item:hover:not(:disabled) { background: rgba(127,127,127,.18); }
    .wb-menu-item:disabled { opacity: .45; }
    .wb-menu-sep { height: 1px; margin: 4px 6px; background: rgba(127,127,127,.3); }`;
  document.documentElement.append(style);

  const str = (v) => String(v ?? '');
  // A chat's own copy of the project, by its slug (chat_copies.h).
  const copyArg = (o) => (typeof o?.copy === 'string' && /^[a-z0-9][a-z0-9-]{0,43}$/.test(o.copy) ? { copy: o.copy } : {});
  window.workbench = {
    // The system the page runs on, as Node names it: Ctrl or ⌘, Finder or a folder, how paths are quoted.
    platform: /^Win/.test(navigator.platform) ? 'win32' : /^Mac/.test(navigator.platform) ? 'darwin' : 'linux',
    info: () => invoke('info'),
    // A light trackpad tap (macOS): 'generic', 'alignment' or 'levelChange'. The browser drops
    // taps closer than 80 ms and unknown names.
    haptic: (p) => send('haptic', str(p)),

    pickProject: () => invoke('pickProject'),
    openProject: (p) => invoke('openProject', str(p)),
    // The answer to the handler's {type: 'mcp'} command (agents' workbench_* tools).
    mcpReply: (req, answer) => send('mcpReply', Number.isInteger(req) ? req : 0, answer && typeof answer === 'object' ? answer : {}),
    closeProject: () => invoke('closeProject'),
    forgetRecent: (p) => invoke('forgetRecent', str(p)),
    // «Recent projects»: folders used lately in Claude Code, Codex, VS Code, Cursor, Windsurf, JetBrains IDEs.
    recentProjects: () => invoke('recentProjects'),
    setPreviewUrl: (url) => invoke('setPreviewUrl', str(url)),

    // `copy`: a chat's own copy of the project (its slug) instead of the project itself.
    list: (rel, opts) => invoke('list', str(rel), { showHidden: !!opts?.showHidden, ...copyArg(opts) }),
    read: (rel, opts) => invoke('read', str(rel), copyArg(opts)),
    readImage: (rel, opts) => invoke('readImage', str(rel), copyArg(opts)),
    // A video of the project, its copy or the temp folder: {url, mime}.
    videoOpen: (path, opts) => invoke('videoOpen', str(path), copyArg(opts)),
    fileNames: (opts) => invoke('fileNames', '', copyArg(opts)),
    stat: (rel) => invoke('stat', str(rel)),
    write: (rel, content) => invoke('write', str(rel), str(content)),
    create: (rel, kind) => invoke('create', str(rel), kind === 'dir' ? 'dir' : 'file'),
    rename: (from, to) => invoke('rename', str(from), str(to)),
    remove: (rel) => invoke('remove', str(rel)),
    reveal: (rel) => invoke('reveal', str(rel)),
    // Files dropped on the page: their paths (none unless the page names all of them), or a copy
    // of one saved where programs can read it.
    droppedPaths: (files) => invoke('droppedPaths', (Array.isArray(files) ? files : []).slice(0, 100)
      .map((f) => ({ name: str(f?.name), size: Number(f?.size) || 0 }))),
    saveDrop: (name, base64) => invoke('saveDrop', str(name), str(base64)),
    onFsChange: listen('wb:fs-change'),

    ptyCreate: (opts) => invoke('ptyCreate', {
      kind: str(opts?.kind || 'shell'), cols: Number(opts?.cols) || 80, rows: Number(opts?.rows) || 24,
      secrets: Array.isArray(opts?.secrets) ? opts.secrets.slice(0, 200).map(String) : undefined,
      resume: opts?.resume === true,
      resumeId: typeof opts?.resumeId === 'string' ? opts.resumeId.slice(0, 80) : undefined,
      resumeMode: typeof opts?.resumeMode === 'string' ? opts.resumeMode.slice(0, 30) : undefined,
      resumeModel: typeof opts?.resumeModel === 'string' ? opts.resumeModel.slice(0, 80) : undefined,
      resumeRemote: opts?.resumeRemote === true,
      // Reopened after a restart: "continue" as its first prompt, and its name, on the command line.
      resumeContinue: opts?.resumeContinue === true,
      resumeFork: opts?.resumeFork === true,
      resumeName: typeof opts?.resumeName === 'string' ? opts.resumeName.slice(0, 240) : undefined,
      accountId: typeof opts?.accountId === 'string' ? opts.accountId.slice(0, 16) : undefined,
      // A shell's OSC 7577 token (chat-resume.js), in its environment only.
      ...(typeof opts?.resumeToken === 'string' && /^[A-Za-z0-9_-]{22,64}$/.test(opts.resumeToken) ? { resumeToken: opts.resumeToken } : {}),
      ...(opts?.studio === true ? { studio: true } : {}),
      // A chat with its own copy of the project (chat_copies.h): it runs in <project>.chats/<copy>.
      ...(typeof opts?.copy === 'string' && /^[a-z0-9][a-z0-9-]{0,43}$/.test(opts.copy) ? { copy: opts.copy } : {}),
      ...(opts?.studio === true && typeof opts?.taskDir === 'string' && opts.taskDir && !/[\/\\]|^\./.test(opts.taskDir) ? { taskDir: opts.taskDir.slice(0, 255) } : {}),
      // Studio's switcher: the model the agent starts with (checked again in C++: IsAgentModelName).
      ...(typeof opts?.model === 'string' && /^[A-Za-z0-9._:\/@\[\]-]{1,100}$/.test(opts.model) && !opts.model.startsWith('-') ? { model: opts.model } : {}),
      ...(/^(low|medium|high|xhigh|max)$/.test(opts?.effort) ? { effort: opts.effort } : {}),
    }),
    ptyList: () => invoke('ptyList'),
    // Whether the installed agents that can tell are signed in: { claude: true|false|null, … }.
    agentSignIns: () => invoke('agentSignIns'),
    // What the page knows about a terminal (its name, its agent's session), kept with it while the
    // Workbench tab is closed and the terminal goes on.
    ptyMeta: (id, meta) => invoke('ptyMeta', str(id), Object.fromEntries(Object.entries(meta && typeof meta === 'object' ? meta : {}).slice(0, 12)
      .filter(([, v]) => typeof v === 'string' || typeof v === 'boolean').map(([k, v]) => [str(k).slice(0, 30), typeof v === 'string' ? v.slice(0, 240) : v]))),
    // The open project's agent sessions (CanResumeById's agents), reopened after a restart.
    claudeSessions: () => invoke('claudeSessions'),
    // Claude Code's sessions of this project under each of the person's Claude accounts.
    claudeAccountSessions: () => invoke('claudeAccountSessions'),
    // `root`: a project opened in this tab before (the open one when left out).
    saveClaudeSessions: (list, root) => invoke('saveClaudeSessions', Array.isArray(list) ? list.slice(0, 20).map((s) => ({ id: str(s?.id), name: str(s?.name), mode: str(s?.mode),
      // (Which kinds can come back is checked in C++: CanResumeById.)
      kind: /^[a-z]{2,20}$/.test(s?.kind) ? s.kind : 'claude', model: str(s?.model).slice(0, 80), remote: s?.remote === true,
      // A shell chat's program to bring back (chat-resume.js).
      ...(s?.kind === 'shell' && Array.isArray(s?.argv) ? { argv: s.argv.slice(0, 64).map((a) => str(a).slice(0, 1024)) } : {}),
      ...(s?.kind === 'shell' && typeof s?.cwd === 'string' ? { cwd: s.cwd.slice(0, 1024) } : {}),
      ...(s?.kind === 'shell' && typeof s?.last === 'string' ? { last: s.last.slice(0, 240) } : {}),
      ...(typeof s?.account === 'string' ? { account: s.account.slice(0, 16) } : {}),
      ...(s?.unread === true ? { unread: true } : {}), ...(s?.muted === true ? { muted: true } : {}),
      ...(typeof s?.copy === 'string' && /^[a-z0-9][a-z0-9-]{0,43}$/.test(s.copy) ? { copy: s.copy } : {}) })) : [], str(root)),
    // Before an agent that works with an online AI starts: "", "always" or "off".
    aiConsent: (agent) => invoke('aiConsent', String(agent || '')),
    setAiConsent: (agent, value) => invoke('setAiConsent', String(agent || ''), value === 'always' ? 'always' : 'once'),
    // The names on the terminals' tabs, for Mission Control.
    missionNames: (names) => invoke('missionNames', Object.fromEntries(Object.entries(names && typeof names === 'object' ? names : {}).slice(0, 50).map(([k, v]) => [str(k), str(v).slice(0, 200)]))),
    // Context Insights for the Claude Code session in a terminal.
    // The MCP servers Claude Code loads in this project, per Claude account ({ current, accounts: { id: [names] } }),
    // and the same again whenever they change.
    claudeMcp: () => invoke('claudeMcp'),
    // The «/» commands and skills of the project, the person and their plugins: [{ name, about, source }].
    claudeCommands: (kind) => invoke('claudeCommands', str(kind || 'claude')),
    onMcpChange: listen('wb:mcp-change'),
    // A terminal's Remote Control link, from its session's transcript ('' when none), and a QR code of
    // such a link ({ size, bits }), made in the browser; anything but a claude.ai/code link is refused.
    remoteControlUrl: (id) => invoke('remoteControlUrl', str(id)),
    // Whether Remote Control is on, as that session's transcript last said: 'on', 'off' or ''.
    remoteControlState: (id) => invoke('remoteControlState', str(id)),
    remoteControlQr: (url) => invoke('remoteControlQr', str(url).slice(0, 600)),
    contextInsights: (id, opts) => invoke('contextInsights', str(id), { contextSize: Number(opts?.contextSize) || undefined }),
    ptyKill: (id) => invoke('ptyKill', str(id)),
    ptyWrite: (id, data) => send('ptyWrite', str(id), str(data)),
    ptyResize: (id, cols, rows) => send('ptyResize', str(id), Math.round(Number(cols)) || 80, Math.round(Number(rows)) || 24),
    onPtyData: listen('wb:pty-data'),
    onPtyExit: listen('wb:pty-exit'),

    focusZone: () => {},
    menu,

    customState: () => invoke('customState'),
    customSafeMode: (on) => invoke('customSafeMode', !!on),
    customTogglePlugin: (file, enabled) => invoke('customTogglePlugin', str(file), !!enabled),
    customRestore: (id) => invoke('customRestore', str(id)),
    customRenamePlugin: (file, name) => invoke('customRenamePlugin', str(file), str(name)),
    customDeletePlugin: (file) => invoke('customDeletePlugin', str(file)),
    customAddExample: (file) => invoke('customAddExample', str(file)),
    customPluginCode: (file) => invoke('customPluginCode', str(file)),
    customWriteFile: (rel, text) => invoke('customWriteFile', str(rel), str(text)),
    customOpen: () => invoke('customOpen'),
    customApprovePlugins: () => invoke('customApprovePlugins'),
    customReveal: () => invoke('customReveal'),
    onCustomChange: listen('wb:custom-change'),

    vaultList: () => invoke('vaultList'),
    vaultSet: (item) => invoke('vaultSet', {
      id: item?.id ? str(item.id) : undefined, name: str(item?.name), scope: item?.scope === 'project' ? 'project' : 'global',
      note: str(item?.note), value: typeof item?.value === 'string' ? item.value : undefined, sandbox: item?.sandbox === true,
    }),
    vaultReveal: (id) => invoke('vaultReveal', str(id)),
    vaultDelete: (id) => invoke('vaultDelete', str(id)),
    secretScan: () => invoke('secretScan'),
    secretMigrate: (rel) => invoke('secretMigrate', str(rel)),
    onVaultChange: listen('wb:vault-change'),

    sandboxStatus: (fresh) => invoke('sandboxStatus', !!fresh),
    sandboxNetwork: (on) => invoke('sandboxNetwork', !!on),

    hubPickParent: () => invoke('hubPickParent'),
    hubCreate: (opts) => invoke('hubCreate', { name: str(opts?.name), template: str(opts?.template), git: opts?.git !== false, skills: opts?.skills !== false }),
    hubInfo: () => invoke('hubInfo'),
    // Source Control: git and gh in the project (only the commands the panel uses).
    git: (args, opts) => invoke('git', (Array.isArray(args) ? args : []).slice(0, 200).map(str), { stdin: opts?.stdin === undefined ? undefined : str(opts.stdin), repo: opts?.repo ? str(opts.repo) : undefined, ...copyArg(opts) }),
    gh: (args, opts) => invoke('gh', (Array.isArray(args) ? args : []).slice(0, 200).map(str), { stdin: opts?.stdin === undefined ? undefined : str(opts.stdin), repo: opts?.repo ? str(opts.repo) : undefined }),
    gitInfo: () => invoke('gitInfo'),
    // A chat's own copy of the project (git worktree next to it): 'create' {name}, 'install', 'changes',
    // 'commit' {message}, 'merge', 'remove', 'reveal' {slug}.
    chatCopy: (op, args) => invoke('chatCopy', str(op), {
      ...(args?.name !== undefined ? { name: str(args.name).slice(0, 80) } : {}),
      ...(args?.slug !== undefined ? { slug: str(args.slug).slice(0, 44) } : {}),
      ...(args?.message !== undefined ? { message: str(args.message).slice(0, 2000) } : {}),
    }),
    // Project health: Claude Code on this computer (claude -p) says how much of the project's CLAUDE.md
    // only restates the code. Meridian reads the file and asks a fixed question; the answer's text.
    healthClaudeMd: (rel) => invoke('healthClaudeMd', str(rel)),
    // Agent permissions (macOS): what Meridian Agents, the program every agent runs under, may do
    // ({available, agents: {screen, ax, fda}, meridian: {…}}), and "Allow for agents" for one of them
    // (opens System Settings at its list).
    agentPermissions: () => invoke('agentPermissions'),
    agentAllow: (kind) => invoke('agentAllow', str(kind)),
    // An image a terminal printed the path of: real images only (term_images.h).
    termLastAnswer: (id) => invoke('termLastAnswer', str(id)),
    termImage: (path) => invoke('termImage', str(path)),
    termImageInfo: (path) => invoke('termImageInfo', str(path)),
    termImageReveal: (path) => invoke('termImageReveal', str(path)),
    // The project's repository, the ones its agents worked in, and those inside it.
    gitRepos: () => invoke('gitRepos'),
    gitReadFile: (repo, path) => invoke('gitReadFile', str(repo), str(path)),

    // Studio (refused unless Meridian has it on): whether it's on and who the person is, a session's
    // transcript from an offset, an answer to its question, the result site's Boost.
    studioInfo: () => invoke('studioInfo'),
    // Studio's own folder in Documents, opened as the project; a new task's folder in it.
    studioHome: () => invoke('studioHome'),
    studioTaskFolder: (title) => invoke('studioTaskFolder', str(title).slice(0, 400)),
    // The web pages open in this window (a starter's «Какой сайт?»).
    studioTabs: () => invoke('studioTabs'),
    studioSetPersona: (p) => invoke('studioSetPersona', str(p)),
    // What the page showed by itself, and what the person did with it.
    studioShown: (id, did) => invoke('studioShown', str(id), str(did)),
    // Whether anything answers now at the address of an app on this computer (http://localhost:5173/).
    studioAppRuns: (url) => invoke('studioAppRuns', str(url)),
    studioFigma: (on) => invoke('studioFigma', on === true),
    // Connected in Studio, and whether the Figma app's server answers now; open the Figma app.
    studioFigmaState: () => invoke('studioFigmaState'),
    studioFigmaOpen: () => invoke('studioFigmaOpen'),
    // Point and say on Studio's site tab: 'start' (config), 'stop', 'pins' (list), 'settled', 'site'.
    studioPoint: (op, arg) => invoke('studioPoint', str(op), ...(arg === undefined ? [] : [JSON.parse(JSON.stringify(arg))])),
    // `mode` "tail" (a long session opens at its end) or "before" (the page before `offset`).
    studioAgentSession: (id) => invoke('studioAgentSession', str(id)),
    studioTranscript: (id, offset, mode) => invoke('studioTranscript', str(id), Math.max(0, Number(offset) || 0), mode === 'tail' || mode === 'before' ? mode : ''),
    studioAnswer: (askId, choice) => invoke('studioAnswer', str(askId), ['allow', 'deny', 'session'].includes(choice) || /^(answers:\{|plan:(edits$|ask$|notes:))/.test(String(choice)) ? String(choice).slice(0, 7000) : 'deny'),
    studioSchedule: (words) => invoke('studioSchedule', str(words)),
    studioPlugins: (op, id) => invoke('studioPlugins', str(op), str(id)),
    studioAwake: (on) => invoke('studioAwake', !!on),
    studioForget: (id) => invoke('studioForget', str(id)),
    // The helpers a chat's agent called (no id), or a page of one's record: from `offset`, or its 'tail'.
    studioHelpers: (termId, id, offset, mode) => invoke('studioHelpers', str(termId), str(id), Math.max(0, Number(offset) || 0), mode === 'tail' ? 'tail' : ''),
    // Pictures of what the chat's agent did in its own tabs: 'keep' ('' reads, 'on' or 'off'), 'list', 'read' (one), 'clear'.
    studioFrames: (op, chat, what) => invoke('studioFrames', str(op), str(chat), str(what)),
    studioAside: (termId, question, chat) => invoke('studioAside', str(termId), str(question), str(chat)),
    studioBoost: (op, host, ...rest) => invoke('studioBoost', str(op), str(host), ...JSON.parse(JSON.stringify(rest.slice(0, 2)))),

    // The «Попробуйте» shelf: 'example' (name) → the bundled example page's path; 'copy' (name, taskDir)
    // → its copy in a task folder; 'tool' (tool) → a designer-toolkit tool on Studio's site tab.
    studioDemo: (op, name, dir) => invoke('studioDemo', str(op), str(name).slice(0, 40), ...(dir === undefined ? [] : [str(dir).slice(0, 2000)])),

    toHost: (msg) => send('toHost', JSON.parse(JSON.stringify(msg || {}))),
    onHostCommand: listen('wb:command'),
  };
})();
