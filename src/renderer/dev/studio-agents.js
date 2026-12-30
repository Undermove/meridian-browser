/* Meridian Studio — the agents it works through. Studio drives whichever coding agent the person
 * has (Claude Code, Codex, OpenCode, Gemini, Qwen Code, Copilot, Cursor…) in a Workbench terminal,
 * as they would: what it types, what it reads on the agent's screen (busy, a question, the folder
 * trust prompt) and which record the chat is read from differ by agent, and are all here.
 * Pure: no DOM, no `window.workbench`. Node tests require it.
 */
(function (root) {
  'use strict';

  // In the Workbench's order (agents.cc), Claude Code first. `hooks`: its sessions report their
  // state and questions to Mission Control (the others are read from their screen). `record`: the
  // transcript format Meridian reads for the chat ('' = none on this computer: the chat shows what
  // its screen says). `models`: what Studio's switcher offers (none: the agent's own setting).
  // `stop`: the key that stops a turn.
  const BUSY = /esc to (interrupt|cancel|stop)|esc interrupt|press esc to stop|ctrl\+c to (stop|cancel|interrupt)/i;
  const AGENTS = {
    claude: { label: 'Claude Code', short: 'Claude', hooks: true, record: 'claude', stop: '\x1b' },
    codex: { label: 'Codex', record: 'codex', stop: '\x1b' },
    gemini: { label: 'Gemini', record: 'gemini', stop: '\x1b' },
    copilot: { label: 'Copilot', record: 'copilot', stop: '\x1b' },
    opencode: { label: 'OpenCode', record: 'opencode', stop: '\x1b' },
    cursor: { label: 'Cursor', record: '', stop: '\x03' },
    qwen: { label: 'Qwen Code', record: 'qwen', stop: '\x1b' },
    amp: { label: 'Amp', record: '', stop: '\x1b' },
    goose: { label: 'Goose', record: '', stop: '\x03' },
    droid: { label: 'Droid', record: '', stop: '\x1b' },
    grok: { label: 'Grok Build', short: 'Grok', record: '', stop: '\x1b' },
  };
  const ORDER = Object.keys(AGENTS);
  const isAgent = (kind) => Object.prototype.hasOwnProperty.call(AGENTS, kind);
  const label = (kind) => AGENTS[kind]?.label || String(kind || '');
  // How the chat names it: «Claude» (as Studio always did), else the agent's name.
  const shortName = (kind) => AGENTS[kind]?.short || label(kind);

  // The agents Studio can start: installed (the Workbench's detection), not signed out (the same
  // check as ⌘J's list: LocalAgents); in order. `info`: {claude: {installed}, …}; `signIns`:
  // {claude: true | false | null}.
  function available(info, signIns) {
    return ORDER.filter((k) => info?.[k]?.installed).map((k) => ({ id: k, label: label(k), signedIn: signIns?.[k] ?? null }));
  }

  // Who a new task starts with: the one picked last if it is still here and not signed out, else
  // Claude Code, else the first one there is (only OpenCode installed: OpenCode). '' when none.
  function pick(list, saved) {
    const ok = list.filter((a) => a.signedIn !== false);
    if (saved && ok.some((a) => a.id === saved)) return saved;
    return (ok[0] || list[0])?.id || '';
  }

  // Studio's rules in front of the first message, for an agent that can't be told them otherwise
  // (studioIntro from the launch: agents.cc StudioIntroInMessage). The transcript reader leaves the
  // block out of the chat (studio-transcript.js promptText).
  function withIntro(intro, text) {
    const rules = String(intro || '').trim();
    return rules ? `<meridian-studio>\n${rules}\n</meridian-studio>\n\n${text}` : String(text);
  }

  // A turn running on its screen.
  const busy = (kind, screen) => BUSY.test(String(screen || '')) && isAgent(kind);

  // The agent asks whether to trust the folder before it starts (each says it its own way).
  const TRUST = /Do you trust the files in this folder|trust this (?:folder|repository|repo|directory|project)\b|Is this a project you|Do you trust the contents of this directory|allow \w+ to work in this folder|Do you trust this folder|Trust this workspace|Workspace Trust|Confirm folder trust/i;
  const trustAsked = (screen) => TRUST.test(String(screen || ''));
  // Which answer the pointer is on in that prompt: 'yes' (trust), 'no', or ''.
  function trustFocus(pointerLine) {
    const l = String(pointerLine || '').replace(/^\s*[❯›>▶●]\s*/, '').replace(/^\d[.)]\s*/, '');
    if (/^(yes\b|trust\b|\[a\])/i.test(l)) return 'yes';
    if (/^(no\b|don.?t trust|quit|\[q\]|exit)/i.test(l)) return 'no';
    return '';
  }

  // Studio's words for an agent: «Claude» in them is the agent's name (a deep copy; functions
  // return the renamed text). Kept per language and name.
  const cache = new Map();
  function words(T, kind) {
    if (!kind || kind === 'claude') return T;
    const name = shortName(kind);
    const key = T;
    if (!cache.has(key)) cache.set(key, new Map());
    const per = cache.get(key);
    if (per.has(name)) return per.get(name);
    const swap = (s) => s.replace(/\bClaude Code\b|\bClaude\b/g, name);
    const map = (v) => {
      if (typeof v === 'string') return swap(v);
      if (typeof v === 'function') return (...a) => map(v(...a));
      if (Array.isArray(v)) return v.map(map);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, map(x)]));
      return v;
    };
    // (The switcher's own words name agents on purpose: as they are.)
    const out = Object.fromEntries(Object.entries(T).map(([k, x]) => [k, k === 'who' ? x : map(x)]));
    per.set(name, out);
    return out;
  }

  // An agent that keeps no record on this computer (Cursor, Amp…): the answer as its screen shows it,
  // after the person's message `sent` (its first words, as the screen echoes them), without the
  // agent's frame, its input box and its key hints. '' when there is none yet.
  function screenAnswer(screen, sent) {
    const lines = String(screen || '').split('\n');
    const probe = String(sent || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    let from = 0;
    if (probe) for (let i = lines.length - 1; i >= 0; i--) if (lines[i].replace(/\s+/g, ' ').includes(probe)) { from = i + 1; break; }
    const out = [];
    for (const raw of lines.slice(from)) {
      const l = raw.replace(/^[\s│┃|]+|[\s│┃|]+$/g, '');
      if (!l) { if (out.length && out[out.length - 1] !== '') out.push(''); continue; }
      if (/^[─━═╭╮╰╯┌┐└┘\s-]+$/.test(l)) continue;
      if (/^[>❯›→]\s*$|esc to|ctrl\+c|for shortcuts|\? for help|\/ for commands|^\s*[⠁-⣿]\s/i.test(l)) continue;
      out.push(l);
    }
    return out.join('\n').trim().slice(-4000);
  }

  const api = { screenAnswer, AGENTS, ORDER, isAgent, label, shortName, available, pick, withIntro, busy, trustAsked, trustFocus, words };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudioAgents = api;
})(typeof window !== 'undefined' ? window : globalThis);
