/* Meridian Studio — reads an agent session's record (Claude Code's transcript, JSONL, one event per
 * line; the other agents' own records go through an adapter into the same events) into what the
 * Studio chat shows: turns (the person's message, then Claude's text and steps in order), the
 * files the session created or changed, the pictures it took, and the plan it is following.
 * Pure: no DOM, no `window.workbench`; unknown or broken lines are skipped. Node tests require it.
 */
(function (root) {
  'use strict';

  const Output = typeof module !== 'undefined' && module.exports ? require('./studio-output.js') : root.StudioOutput;
  const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
  const PAGE_EXT = /\.(html?|pdf)$/i;
  const MAX_SHOTS = 8;

  function newModel() {
    return { turns: [], files: new Map(), shots: [], plan: null, sessionId: '', pending: new Map(), seen: new Set(), title: '' };
  }

  // A user message that is the person's own words (not a command's output, a hook's note or a
  // tool's result).
  function promptText(msg) {
    const c = msg?.content;
    let text = '';
    if (typeof c === 'string') text = c;
    else if (Array.isArray(c)) {
      if (c.some((b) => b?.type === 'tool_result')) return '';
      text = c.filter((b) => b?.type === 'text').map((b) => b.text || '').join('\n');
    }
    text = String(text).trim();
    // Studio's rules in front of an agent's first message (studio-agents.js): not the person's words.
    text = text.replace(/^<meridian-studio>[\s\S]*?<\/meridian-studio>\s*/, '').trim();
    // What Claude Code adds to a message for the model isn't the person's words either.
    text = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
    if (!text) return '';
    if (/^<(task-notification|command-name|command-message|command-args|local-command-stdout|local-command-stderr|system-reminder|bash-input|bash-stdout|user-memory-input)/.test(text)) return '';
    if (/^Caveat: The messages below were generated/.test(text)) return '';
    if (/^\[Request interrupted/.test(text)) return '';
    return text;
  }

  // A «/» command of Claude Code as its record keeps it: what was typed (`run`) or what it answered
  // (`out`), as plain text; null for anything else. («/clear» opens every session that follows one,
  // and «/exit» ends it; the model and the effort are on their button: nothing to show, `hide`.)
  function commandOf(ev) {
    const c = ev.type === 'user' ? ev.message?.content : ev.type === 'system' ? ev.content : '';
    if (typeof c !== 'string') return null;
    if (ev.subtype === 'bridge_status') return { out: c.trim() };
    const name = /<command-name>\/?([^<\s]+)<\/command-name>/.exec(c)?.[1];
    if (name) {
      if (/^(clear|exit|quit|model|effort)$/.test(name)) return { hide: true };
      const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(c)?.[1].trim();
      return { run: `/${name}${args ? ` ${args}` : ''}` };
    }
    const out = /^\s*<local-command-(?:stdout|stderr)>([\s\S]*?)<\/local-command-/.exec(c)?.[1];
    // eslint-disable-next-line no-control-regex
    return out === undefined ? null : { out: out.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').trim() };
  }

  function inside(path, rootDir) {
    if (!path || !rootDir) return '';
    let p = String(path), r = String(rootDir);
    // Windows: C:\…, either slash, and names that ignore case. The result is git's: with /.
    const win = /^[A-Za-z]:[\\/]/.test(r);
    if (win) { p = p.replace(/\\/g, '/'); r = r.replace(/\\/g, '/'); }
    r = r.replace(/\/+$/, '');
    const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
    if (same(p, r) || !same(p.slice(0, r.length + 1), r + '/')) return '';
    const rel = p.slice(r.length + 1);
    return rel.split('/').includes('..') ? '' : rel;
  }

  function resultText(block) {
    const c = block?.content;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.filter((x) => x?.type === 'text').map((x) => x.text || '').join('\n');
    return '';
  }

  // The name Claude gave a screenshot (its file or title), if any: «before.png», «после правки».
  function shotName(input) {
    for (const k of ['name', 'filename', 'file_path', 'path', 'savePath', 'title']) if (typeof input?.[k] === 'string' && input[k]) return input[k].split(/[\\/]/).pop().slice(0, 80);
    return '';
  }

  function resultImages(block) {
    const c = block?.content;
    if (!Array.isArray(c)) return [];
    return c.filter((x) => x?.type === 'image' && x.source?.type === 'base64' && /^image\/(png|jpeg|gif|webp)$/.test(x.source.media_type || '') && typeof x.source.data === 'string')
      .map((x) => `data:${x.source.media_type};base64,${x.source.data}`);
  }

  function lastTurn(m) {
    if (!m.turns.length) m.turns.push({ prompt: '', at: 0, items: [] });
    return m.turns[m.turns.length - 1];
  }

  // Adds the lines of `text` (whole lines) to the model `m`; returns true if anything changed.
  // `format`: whose record it is ("claude", the default, or an adapter's: "codex", "opencode"…).
  function feed(m, text, { root: rootDir = '', format = 'claude', side = false } = {}) {
    let changed = false;
    const adapt = format && format !== 'claude' ? ADAPTERS[format] : null;
    if (format && format !== 'claude' && !adapt) return false;
    if (adapt && !m.adapt) m.adapt = { calls: new Map(), cwd: '' };
    for (const line of String(text || '').split('\n')) {
      if (!line.trim()) continue;
      let raw;
      try { raw = JSON.parse(line); } catch { continue; }
      if (!raw || typeof raw !== 'object') continue;
      for (const ev of adapt ? adapt(raw, m.adapt) : [raw]) {
        if (adapt) alsoDone(ev, m.adapt);
        if (feedEvent(m, ev, rootDir, side)) changed = true;
      }
    }
    return changed;
  }

  // One event (Claude Code's shape) into the model; true if anything changed.
  function feedEvent(m, ev, rootDir, side = false) {
    let changed = false;
    {
      if (!ev || typeof ev !== 'object') return false;
      if (ev.isSidechain && !side) return false; // a helper's own work: read from its own record (`side`)
      if (ev.uuid) { if (m.seen.has(ev.uuid)) return false; m.seen.add(ev.uuid); }
      if (typeof ev.sessionId === 'string' && ev.sessionId) m.sessionId = ev.sessionId;
      if (ev.type === 'summary' && typeof ev.summary === 'string') { m.title = ev.summary; return true; }
      if (ev.type === 'custom-title' && typeof ev.customTitle === 'string') { m.title = ev.customTitle; return true; }
      // The model another agent answered with (an adapter's): what the switcher says.
      // Gemini went back to a message of the person's: it and what followed are gone.
      if (ev.type === 'meridian-rewind') {
        const i = m.turns.findIndex((t) => t.uuid && t.uuid === ev.to);
        if (i < 0) return false;
        m.turns.splice(i);
        return true;
      }
      // A helper's turn ended: its last words are its answer. (Only read in a helper's own record.)
      if (ev.type === 'meridian-done') {
        const last = m.turns.at(-1)?.items.at(-1);
        if (!side || last?.type !== 'text' || last.reply) return false;
        last.reply = true;
        return true;
      }
      if (ev.type === 'meridian-llm' && typeof ev.model === 'string') { const was = m.llm; m.llm = ev.model; return was !== m.llm; }
      const at = Date.parse(ev.timestamp || '') || 0;
      const msg = ev.message;
      const command = ev.isMeta ? null : commandOf(ev);
      if (command?.hide || command?.run) m.commandHidden = !!command.hide;
      if (command?.hide) return false;
      if (command?.run) {
        m.turns.push({ prompt: command.run, at, items: [], uuid: ev.uuid || '', command: true });
        return true;
      }
      if (command) {
        // Its answer goes under it. (Claude Code says «/remote-control is active» at every start too:
        // only the one that was asked for.)
        const turn = m.turns[m.turns.length - 1];
        const asked = turn?.command && !m.commandHidden && (ev.subtype !== 'bridge_status' || /^\/(remote-control|rc)\b/.test(turn.prompt));
        if (!asked || !command.out || turn.items.some((x) => x.text === command.out)) return false;
        turn.items.push({ type: 'text', text: command.out, at });
        return true;
      }
      if (ev.type === 'user' && msg) {
        // (A long chat's summary, written for the model when its context is full: owner, 29.12, it
        // stood in the chat as a page of the person's own message.)
        if (ev.isMeta || ev.isCompactSummary) return false;
        const prompt = promptText(msg);
        if (prompt) {
          // (Codex's plan is answered by the next message: its own words for «yes», or the person's.)
          if (m.planDoc?.onScreen && m.planDoc.state === 'asked') m.planDoc.state = /^Implement the plan\.$/.test(prompt.trim()) ? 'ok' : 'notes';
          m.turns.push({ prompt, at, items: [], uuid: ev.uuid || '' });
          return true;
        }
        if (Array.isArray(msg.content)) {
          for (const b of msg.content) {
            if (b?.type !== 'tool_result') continue;
            const step = m.pending.get(b.tool_use_id);
            // (Sent back with notes is not a failed step: a plan was proposed all the same.)
            if (m.planDoc?.id === b.tool_use_id) { if (!m.planDoc.onScreen) m.planDoc.state = b.is_error ? 'notes' : 'ok'; if (step) { step.state = 'ok'; m.pending.delete(b.tool_use_id); } changed = true; continue; }
            if (!step) continue;
            m.pending.delete(b.tool_use_id);
            if (b.helper) step.helper = b.helper;
            const out = resultText(b);
            if (!b.is_error && !step.place) step.place = placeIn(step.tool, out);
            // A server Claude checked is up (curl http://localhost:5173 answered): that's the app.
            if (!b.is_error && !step.place && step.tool === 'Bash' && typeof step.input.command === 'string') {
              const c = step.input.command.match(/\b(?:curl|wget|open)\b[^|;&]*?(https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{2,5})?\/?[^\s'"|;&]*)/);
              if (c && !/Connection refused|Failed to connect|couldn't connect/i.test(out)) step.place = c[1];
            }
            // (A command that ran and failed wasn't refused, whatever it printed: «Permission denied».)
            step.state = b.is_error ? (!/^(?:Error: )?Exit code \d/.test(out) && /doesn't want to proceed|was rejected|denied|not allowed/i.test(out) ? 'denied' : 'error') : 'ok';
            step.endedAt = at;
            if (step.state !== 'denied') Output.keep(m, step, Output.outputOf(step.tool, out, step.state === 'error', ev.toolUseResult));
            if (!b.is_error) {
              const shotTool = /screenshot|snapshot|capture/i.test(step.tool);
              for (const src of shotTool ? resultImages(b) : []) {
                m.shots.push({ src, step: step.id, at, label: step.label || shotName(step.input) });
                if (m.shots.length > MAX_SHOTS) m.shots.shift();
              }
              // A file counts once the tool changed it.
              if (step.file) {
                const prev = m.files.get(step.file.rel);
                const prev2 = m.files.get(step.file.key);
                m.files.set(step.file.key, { key: step.file.key, rel: step.file.rel, abs: step.file.abs, outside: !step.file.rel, created: prev2 ? prev2.created : step.file.created, at, image: IMAGE_EXT.test(step.file.abs), page: PAGE_EXT.test(step.file.abs), times: (prev2?.times || 0) + 1 });
              }
            }
            changed = true;
          }
        }
        return changed;
      }
      // The model that answered (claude-sonnet-…): what the model picker says.
      if (ev.type === 'assistant' && msg && typeof msg.model === 'string' && /^claude-/.test(msg.model)) m.llm = msg.model;
      if (ev.type === 'assistant' && msg && Array.isArray(msg.content)) {
        const turn = lastTurn(m);
        for (const b of msg.content) {
          if (b?.type === 'text' && String(b.text || '').trim()) {
            // (Claude Code's own filler for a turn that needed no answer.)
            if (msg.model === '<synthetic>' && String(b.text).trim() === 'No response requested.') continue;
            // `reply`: Claude stopped after it, so it was said to the person, not on the way.
            turn.items.push({ type: 'text', text: String(b.text).trim(), at, ...(msg.stop_reason === 'end_turn' ? { reply: true } : {}) });
            changed = true;
          } else if (b?.type === 'tool_use' && b.id) {
            const input = b.input && typeof b.input === 'object' ? b.input : {};
            const step = { type: 'step', id: b.id, tool: String(b.name || ''), input, state: 'running', at };
            // Claude's Figma file: what it works in, beside Studio.
            if (/figma/i.test(step.tool) && typeof input.fileKey === 'string' && /^[A-Za-z0-9]{6,64}$/.test(input.fileKey)) step.place = `https://www.figma.com/design/${input.fileKey}/`;
            const path = input.file_path || input.notebook_path;
            if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(step.tool) && typeof path === 'string') {
              // Every file it made or changed, in the folder or not (outside: no preview of its text).
              const rel = inside(path, rootDir);
              if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) step.file = { key: rel || path, rel, abs: path, created: step.tool === 'Write' };
            }
            if (step.tool === 'ExitPlanMode' && typeof input.plan === 'string' && input.plan.trim()) m.planDoc = { id: step.id, text: input.plan.trim(), state: 'asked', at, ...(b.onScreen ? { onScreen: true } : {}) };
            if (step.tool === 'TodoWrite' && Array.isArray(input.todos)) {
              m.plan = input.todos.filter((t) => t && typeof t.content === 'string')
                .map((t) => ({ text: t.content, active: t.activeForm || t.content, status: t.status || 'pending' }));
            }
            m.pending.set(b.id, step);
            // Steps that follow each other go in one list.
            const prev = turn.items[turn.items.length - 1];
            if (prev?.type === 'steps') prev.steps.push(step);
            else turn.items.push({ type: 'steps', steps: [step], at });
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  // What of a turn stays on screen when its work is folded, as indexes of its items:
  // `answer`: the words after its last steps (of its last round: a turn may be woken again by a
  // background job), or its last words when it ends on steps; while it works, its latest remark.
  // `also`: said to the person before that and still needed: what a question was asked with, and the
  // real answer when the last one is only a line («Still building, waiting»).
  const SHORT_REPLY = 200;
  const workSteps = (turn) => turn.items.flatMap((x) => (x.type === 'steps' ? x.steps : [])).filter((s) => s.tool !== 'TodoWrite');
  function outline(turn, running = false) {
    const { items } = turn;
    const texts = items.map((x, i) => (x.type === 'text' ? i : -1)).filter((i) => i >= 0);
    if (!texts.length) return { answer: [], also: [] };
    if (running) return { answer: [texts.at(-1)], also: [] };
    const lastSteps = items.findLastIndex((x) => x.type === 'steps' && x.steps.some((s) => s.tool !== 'TodoWrite'));
    let answer = texts.filter((i) => i > lastSteps);
    if (!answer.length) answer = [texts.at(-1)];
    const round = answer.slice(0, -1).findLastIndex((i) => items[i].reply);
    answer = answer.slice(round + 1);
    const also = new Set();
    items.forEach((x, i) => {
      if (x.type === 'steps' && x.steps.some((s) => s.tool === 'AskUserQuestion') && items[i - 1]?.type === 'text' && i - 1 < answer[0]) also.add(i - 1);
    });
    if (answer.reduce((n, i) => n + items[i].text.length, 0) < SHORT_REPLY) {
      const real = texts.filter((i) => i < answer[0] && items[i].reply && items[i].text.length >= SHORT_REPLY).at(-1);
      if (real !== undefined) also.add(real);
    }
    return { answer, also: [...also].sort((a, b) => a - b) };
  }

  // ---------------------------------------------------------------- the other agents' records
  // Each adapter turns one line of an agent's own record into Claude Code's events (user / assistant
  // messages, tool_use and tool_result blocks), its tools named as Claude's where they do the same
  // (a shell command is Bash, a new file Write, a changed one Edit, the plan TodoWrite) so the chat,
  // the files and the plain words work alike. `st` is the adapter's own state for the session.

  const iso = (t) => (typeof t === 'number' ? new Date(t).toISOString() : String(t || ''));
  const U = (uuid, at, text) => ({ type: 'user', uuid, timestamp: iso(at), message: { role: 'user', content: String(text || '') } });
  const A = (uuid, at, blocks) => ({ type: 'assistant', uuid, timestamp: iso(at), message: { role: 'assistant', content: blocks } });
  const R = (uuid, at, id, out, error) => ({ type: 'user', uuid, timestamp: iso(at), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: typeof out === 'string' ? out : JSON.stringify(out ?? ''), is_error: !!error }] } });
  const LLM = (model) => ({ type: 'meridian-llm', model: String(model || '') });

  // A path as the agent wrote it, absolute (relative ones are in the folder it works in).
  function abs(p, st) {
    if (typeof p !== 'string' || !p) return '';
    if (p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)) return p;
    return st.cwd ? `${st.cwd.replace(/\/+$/, '')}/${p.replace(/^\.\//, '')}` : '';
  }

  // The files an apply_patch (Codex) adds, changes or deletes, each with its edits: the lines taken
  // out and put in, one edit for every run of them (the lines around it are only where it is).
  function patchFiles(patch) {
    const files = [];
    let f = null, cut = [], put = [];
    const flush = () => {
      if (f && (cut.length || put.length)) f.edits.push({ old_string: cut.join('\n'), new_string: put.join('\n') });
      cut = [];
      put = [];
    };
    for (const line of String(patch || '').split('\n')) {
      const head = /^\*\*\* (Add|Update|Delete) File: (.+)/.exec(line);
      if (head) { flush(); files.push(f = { path: head[2].trim(), created: head[1] === 'Add', edits: [] }); continue; }
      if (/^\*\*\* End Patch/.test(line)) break;
      if (!f || line.startsWith('***')) continue;
      if (line[0] === '-') cut.push(line.slice(1));
      else if (line[0] === '+') put.push(line.slice(1));
      else flush();
    }
    flush();
    return files;
  }

  // What an edit changed, in Claude's words for it (every agent has its own).
  const str = (...all) => all.find((x) => typeof x === 'string');
  function editOf(a) {
    const from = str(a.old_string, a.oldString, a.old_str), to = str(a.new_string, a.newString, a.new_str, a.insert_text);
    return from === undefined && to === undefined ? null : { old_string: from || '', new_string: to || '' };
  }
  function editInput(a, file) {
    const list = Array.isArray(a.edits) ? a.edits.map((x) => editOf(x || {})).filter(Boolean) : [];
    return { file_path: file, ...(list.length ? { edits: list } : editOf(a)) };
  }

  // An agent's tool as Claude's: {name, input}.
  function asClaudeTool(name, args, st) {
    const a = args && typeof args === 'object' ? args : {};
    const n = String(name || '');
    const file = abs(a.file_path || a.filePath || a.absolute_path || a.path || '', st);
    const cmd = Array.isArray(a.command) ? a.command.join(' ') : a.command ?? a.cmd;
    // Meridian's browser tools, however the agent prefixes them (meridian__x, meridian_x, mcp__meridian__x).
    const mcp = /^(?:mcp__)?(meridian|figma)(?:__|_|\.)(.+)$/i.exec(n);
    if (mcp) return { name: `mcp__${mcp[1].toLowerCase()}__${mcp[2]}`, input: a };
    // (Codex may also hand its patch to the shell.)
    if (/\bapply_patch\b/.test(String(cmd ?? '')) && /\*\*\* Begin Patch/.test(cmd)) return asClaudeTool('apply_patch', String(cmd), st);
    if (/^(exec_command|shell|local_shell|bash|run_shell_command|shell_command|run_terminal_cmd)$/i.test(n)) return { name: 'Bash', input: { command: String(cmd ?? ''), description: a.description || '' } };
    if (/^(apply_patch)$/i.test(n)) {
      const [f, ...more] = patchFiles(typeof args === 'string' ? args : a.input || a.patch || a.patchText).map((x) => ({
        name: x.created ? 'Write' : 'Edit',
        input: { file_path: abs(x.path, st), ...(x.created ? { content: x.edits.map((e) => e.new_string).join('\n') } : { edits: x.edits }) },
      }));
      return f ? { ...f, more } : { name: 'Edit', input: {} };
    }
    if (/^(write_file|write|create|create_file)$/i.test(n)) return { name: 'Write', input: { file_path: file, content: str(a.content, a.file_text) ?? '' } };
    // (One tool for all of it: its command says which.)
    if (/^str_replace_editor$/i.test(n) && a.command === 'view') return { name: 'Read', input: { file_path: file } };
    if (/^str_replace_editor$/i.test(n) && a.command === 'create') return { name: 'Write', input: { file_path: file, content: str(a.content, a.file_text) ?? '' } };
    if (/^(replace|edit|edit_file|str_replace|str_replace_editor|multiedit|patch)$/i.test(n)) return { name: 'Edit', input: editInput(a, file) };
    if (/^(read_file|read|view|read_many_files)$/i.test(n)) return { name: 'Read', input: { file_path: file } };
    if (/^(web_fetch|webfetch|fetch)$/i.test(n)) return { name: 'WebFetch', input: { url: a.url || (String(a.prompt || '').match(/https?:\/\/\S+/) || [''])[0] } };
    if (/^(google_web_search|web_search|websearch)$/i.test(n)) return { name: 'WebSearch', input: { query: a.query || '' } };
    if (/^(update_plan|write_todos|todo_write|todowrite|update_todo)$/i.test(n)) {
      const list = Array.isArray(a.plan) ? a.plan : Array.isArray(a.todos) ? a.todos : [];
      return { name: 'TodoWrite', input: { todos: list.map((t) => ({ content: String(t?.step || t?.content || t?.description || ''), status: t?.status === 'cancelled' ? 'completed' : String(t?.status || 'pending') })).filter((t) => t.content) } };
    }
    // (Codex's helper works on by itself: the call is answered as soon as it is started.)
    if (/^spawn_agent$/i.test(n)) {
      const task = String(a.message || (Array.isArray(a.items) ? a.items.map((x) => x?.text || '').join('\n') : '')).trim();
      return { name: 'Agent', input: { description: String(a.task_name || '').replace(/[_-]+/g, ' ').trim() || task.split('\n')[0].slice(0, 90), prompt: task, subagent_type: String(a.agent_type || ''), run_in_background: true } };
    }
    if (/^(glob|list_directory|ls|grep|search_file_content|find)$/i.test(n)) return { name: /grep|search/i.test(n) ? 'Grep' : 'Glob', input: { pattern: a.pattern || a.path || '' } };
    return { name: n, input: a };
  }

  // The result of a patch of several files, for each file's step.
  function alsoDone(ev, st) {
    const list = ev?.message?.content;
    if (!Array.isArray(list)) return;
    for (const b of [...list]) {
      const n = b?.type === 'tool_result' ? st.calls.get(b.tool_use_id) : 0;
      for (let i = 1; i < (n || 0); i++) list.push({ ...b, tool_use_id: `${b.tool_use_id}#${i}` });
    }
  }

  function step(st, uuid, at, id, name, args) {
    const t = asClaudeTool(name, args, st);
    // (One patch, several files: a step for each, all done with its result.)
    const all = [t, ...(t.more || [])];
    if (all.length > 1) st.calls.set(id, all.length);
    return A(uuid, at, all.map((x, i) => ({ type: 'tool_use', id: i ? `${id}#${i}` : id, name: x.name, input: x.input })));
  }

  // The person's words, not what the agent puts in front of them (its environment, its AGENTS.md).
  const NOT_THE_PERSON = /^\s*(<environment_context>|<user_instructions>|<permissions instructions>|<developer|# AGENTS\.md instructions|<INSTRUCTIONS>)/;

  // Codex's answer. A plan it proposes stands in it between tags: that part is the plan (asked about
  // on its screen, once the turn ends), the rest its words.
  function codexSaid(id, at, text) {
    const plan = /^[ \t]*<proposed_plan>[ \t]*\n([\s\S]*?)\n[ \t]*<\/proposed_plan>[ \t]*$/m.exec(text);
    if (!plan || !plan[1].trim()) return [A(id, at, [{ type: 'text', text }])];
    const call = `${id}|plan`;
    const out = [[text.slice(0, plan.index), id], null, [text.slice(plan.index + plan[0].length), `${id}|after`]];
    return out.flatMap((x) => (x ? (x[0].trim() ? [A(x[1], at, [{ type: 'text', text: x[0] }])] : [])
      : [A(call, at, [{ type: 'tool_use', id: call, name: 'ExitPlanMode', input: { plan: plan[1] }, onScreen: true }]), R(`${call}|done`, at, call, '', false)]));
  }

  const ADAPTERS = {
    // Codex: rollout-*.jsonl, {type: session_meta | turn_context | response_item | event_msg, payload}.
    codex(e, st) {
      const p = e.payload && typeof e.payload === 'object' ? e.payload : {};
      const at = e.timestamp;
      const id = `${e.timestamp || ''}|${e.ordinal ?? ''}|${p.id || p.call_id || ''}|${p.type || e.type}`;
      if (e.type === 'session_meta') { st.cwd = String(p.cwd || ''); return [{ type: 'meta', sessionId: String(p.id || p.session_id || '') }]; }
      if (e.type === 'turn_context') return p.model ? [LLM(p.model)] : [];
      if (e.type === 'event_msg' && /^(task|turn)_complete$/.test(p.type)) return [{ type: 'meridian-done' }];
      if (e.type !== 'response_item') return [];
      if (p.type === 'message' && Array.isArray(p.content)) {
        const text = p.content.filter((c) => c?.type === 'input_text' || c?.type === 'output_text' || c?.type === 'text').map((c) => c.text || '').join('\n');
        if (p.role === 'user') return text.trim() && !NOT_THE_PERSON.test(text) ? [U(id, at, text)] : [];
        if (p.role === 'assistant') return text.trim() ? codexSaid(id, at, text) : [];
        return [];
      }
      if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
        let args = p.arguments ?? p.input ?? p.action;
        if (typeof args === 'string' && p.type === 'function_call') { try { args = JSON.parse(args); } catch {} }
        const name = p.type === 'local_shell_call' ? 'local_shell' : p.name;
        return [step(st, id, at, String(p.call_id || p.id), name, args)];
      }
      if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
        const list = Array.isArray(p.output) ? p.output : Array.isArray(p.output?.content) ? p.output.content : null;
        const out = list ? list.filter((c) => typeof c?.text === 'string').map((c) => c.text).join('') : typeof p.output === 'string' ? p.output : p.output?.content ?? p.output;
        const failed = /^Process exited with code [1-9]|\bexited with code [1-9]|^Script failed|^error:/im.test(String(out || '').slice(0, 400)) || (/^\{"output":/.test(out) && /"exit_code":-?[1-9]/.test(out.slice(-200)));
        const done = R(id, at, String(p.call_id), out, failed);
        // Which helper it started: its session's id, or the name it was called by.
        const helper = !failed && /^\s*\{[^]*"(?:agent_id|task_name)"/.exec(String(out || ''));
        if (helper) { try { const x = JSON.parse(out); done.message.content[0].helper = String(x.agent_id || x.task_name || ''); } catch {} }
        return [done];
      }
      return [];
    },
    // Gemini CLI (and Qwen Code before its own format): session-*.jsonl, a header, then messages that
    // may be written again with the same id as their tools finish.
    gemini(e, st) {
      if (e.kind && e.sessionId && !e.type) return [{ type: 'meta', sessionId: e.sessionId }];
      if (typeof e.$rewindTo === 'string') return [{ type: 'meridian-rewind', to: `${e.$rewindTo}|u` }];
      if (!e.id || !e.type) return [];
      const at = e.timestamp;
      if (e.type === 'user') {
        const text = Array.isArray(e.content) ? e.content.map((c) => c?.text || '').join('\n') : String(e.content || '');
        return text.trim() ? [U(`${e.id}|u`, at, text)] : [];
      }
      if (e.type !== 'gemini') return [];
      const out = [];
      if (e.model) out.push(LLM(e.model));
      for (const c of Array.isArray(e.toolCalls) ? e.toolCalls : []) {
        if (!c?.id) continue;
        out.push(step(st, `${e.id}|t|${c.id}`, c.timestamp || at, `${e.id}:${c.id}`, c.name, c.args));
        if (c.status === 'success' || c.status === 'error' || c.status === 'cancelled') {
          const r = Array.isArray(c.result) ? c.result.map((x) => x?.functionResponse?.response?.output ?? x?.functionResponse?.response?.error ?? '').join('\n') : c.resultDisplay;
          out.push(R(`${e.id}|r|${c.id}`, at, `${e.id}:${c.id}`, r || '', c.status !== 'success'));
        }
      }
      const text = typeof e.content === 'string' ? e.content : Array.isArray(e.content) ? e.content.map((c) => c?.text || '').join('\n') : '';
      if (text.trim()) out.push(A(`${e.id}|text`, at, [{ type: 'text', text }]));
      return out;
    },
    // Qwen Code: chats/*.jsonl, {type: user | assistant | tool_result, message: {parts}}.
    qwen(e, st) {
      if (typeof e.cwd === 'string' && e.cwd) st.cwd = e.cwd;
      const parts = Array.isArray(e.message?.parts) ? e.message.parts : [];
      const at = e.timestamp;
      const id = String(e.uuid || '');
      if (!id) return [];
      if (e.type === 'user') {
        const text = parts.map((x) => x?.text || '').join('\n');
        return text.trim() ? [U(id, at, text)] : [];
      }
      if (e.type === 'assistant') {
        const out = e.model ? [LLM(e.model)] : [];
        parts.forEach((x, i) => {
          if (x?.functionCall) out.push(step(st, `${id}|${i}`, at, String(x.functionCall.id || `${id}|${i}`), x.functionCall.name, x.functionCall.args));
          else if (x?.text && !x.thought && String(x.text).trim()) out.push(A(`${id}|${i}`, at, [{ type: 'text', text: x.text }]));
        });
        return out;
      }
      if (e.type === 'tool_result') {
        return parts.filter((x) => x?.functionResponse).map((x, i) => R(`${id}|${i}`, at, String(x.functionResponse.id), x.functionResponse.response?.output ?? x.functionResponse.response?.error ?? '', e.toolCallResult?.status && e.toolCallResult.status !== 'success'));
      }
      return [];
    },
    // Copilot CLI: session-state/<id>/events.jsonl, {type, data}.
    copilot(e, st) {
      const d = e.data && typeof e.data === 'object' ? e.data : {};
      const at = e.timestamp;
      const id = String(e.id || '');
      if (e.type === 'session.start') { st.cwd = String(d.context?.cwd || ''); return d.selectedModel ? [LLM(d.selectedModel)] : []; }
      if (e.type === 'user.message') return String(d.content || '').trim() ? [U(id, at, d.content)] : [];
      if (e.type === 'assistant.message') {
        const text = typeof d.content === 'string' ? d.content : '';
        return text.trim() ? [A(id, at, [{ type: 'text', text }])] : [];
      }
      if (e.type === 'tool.execution_start') return [step(st, id, at, String(d.toolCallId), d.toolName, d.arguments)];
      if (e.type === 'tool.execution_complete') return [R(id, at, String(d.toolCallId), d.result?.content ?? d.error ?? '', d.success === false)];
      if (e.type === 'session.model_change' && d.newModel) return [LLM(d.newModel)];
      return [];
    },
    // OpenCode: Meridian reads its database (studio_core.cc ReadOpenCodeTranscript) into
    // {id, role, model, at, part} lines; the whole session each time something changed.
    opencode(e, st) {
      const p = e.part && typeof e.part === 'object' ? e.part : {};
      const at = e.at;
      const id = String(e.id || '');
      if (!id) return [];
      if (p.type === 'text') {
        if (p.synthetic) return [];
        let text = String(p.text || '');
        if (e.role === 'user') {
          // `opencode run` quotes the message.
          const t = text.trim();
          return t ? [U(id, at, t.length > 1 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t)] : [];
        }
        return text.trim() ? [...(e.model ? [LLM(e.model)] : []), A(id, at, [{ type: 'text', text }])] : [];
      }
      if (p.type === 'tool' && p.callID) {
        const state = p.state || {};
        const out = [step(st, `${id}|use`, at, String(p.callID), p.tool, state.input)];
        if (state.status === 'completed' || state.status === 'error') out.push(R(`${id}|done`, at, String(p.callID), state.output ?? state.error ?? '', state.status === 'error'));
        return out;
      }
      return [];
    },
  };

  // The plan as a document, in the parts a note can be left on: a heading, a paragraph, a list's item,
  // a table, a block of code. An item: { text, mark («•» or its number), depth }.
  function planBlocks(text) {
    const lines = String(text || '').split('\n'), out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
      const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence) {
        const from = i;
        while (++i < lines.length && !lines[i].trim().startsWith(fence));
        out.push({ text: lines.slice(from, i + 1).join('\n') });
        continue;
      }
      if (/^\s*\|/.test(line)) {
        const from = i;
        while (i + 1 < lines.length && /^\s*\|/.test(lines[i + 1])) i++;
        out.push({ text: lines.slice(from, i + 1).join('\n') });
        continue;
      }
      const li = /^(\s*)([-*•+]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) { out.push({ text: li[3], mark: /\d/.test(li[2]) ? li[2] : '•', depth: Math.min(4, Math.floor(li[1].replace(/\t/g, '  ').length / 2)) }); continue; }
      out.push({ text: line.trim() });
    }
    return out;
  }
  // What the plan is about, in a line: its first heading that says more than «Plan», else its first words.
  function planTitle(text) {
    const plain = (s) => s.replace(/^#+\s*/, '').replace(/[*`_]/g, '').trim();
    const all = planBlocks(text).filter((b) => !/^[`~|]/.test(b.text));
    const head = all.find((b) => /^#+\s/.test(b.text) && !/^(?:implementation )?plan$|^план$|^context$|^контекст$/i.test(plain(b.text)));
    const t = plain((head || all.find((b) => !/^#/.test(b.text)) || { text: '' }).text);
    return t.length > 140 ? `${t.slice(0, 139)}…` : t;
  }
  // Where the plan is: "step 2 of 3" and what is being done now.
  function planProgress(plan) {
    if (!Array.isArray(plan) || !plan.length) return null;
    const i = plan.findIndex((t) => t.status === 'in_progress');
    const done = plan.filter((t) => t.status === 'completed').length;
    return { index: i >= 0 ? i + 1 : Math.min(done + 1, plan.length), total: plan.length, now: i >= 0 ? plan[i].active : '', done };
  }

  // The links in Claude's last answer (http and https only), as written, newest last.
  function linksOf(m) {
    const turn = m.turns[m.turns.length - 1];
    const text = (turn?.items || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');
    const out = [];
    for (const raw of text.match(/https?:\/\/[^\s<>()"'«»\[\]{}`]+/g) || []) {
      const u = raw.replace(/[.,;:!?…]+$/, '');
      try { const p = new URL(u); if ((p.protocol === 'http:' || p.protocol === 'https:') && !out.includes(p.href)) out.push(p.href); } catch {}
    }
    return out;
  }

  // The sites the session went to (browser tools, web fetches), newest last.
  // Where a tool's result says the work is: a Figma file Claude made or opened, or a local server
  // Claude started (the app it builds: «Local: http://localhost:5173/»). '' if none.
  function placeIn(tool, out) {
    const text = String(out || '').slice(0, 20000);
    if (/figma/i.test(tool)) {
      const f = text.match(/https:\/\/(?:www\.)?figma\.com\/(?:design|file|board|proto|slides)\/[A-Za-z0-9]+[^\s"'<>)\]]*/);
      if (f) return f[0];
    }
    if (/^(Bash|BashOutput|TaskOutput|PowerShell)$/.test(tool) || /preview|serve|dev_?server/i.test(tool)) {
      const l = text.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{2,5})?(?:\/[^\s"'<>)\]]*)?/);
      if (l) return l[0].replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
    }
    return '';
  }

  // The places the task works in, oldest first: the tabs Claude opened or drove, its Figma file, the
  // app it runs. (Pages it only read — WebFetch, a search — aren't places.)
  function sitesOf(m) {
    const out = [];
    for (const t of m.turns) for (const it of t.items) {
      if (it.type !== 'steps') continue;
      for (const s of it.steps) {
        if (/^(WebFetch|WebSearch)$/.test(s.tool) && !s.place) continue;
        if (s.state === 'error' || s.state === 'denied') continue;
        const url = s.place || s.input?.url;
        if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
          try { const u = new URL(url); if (!out.includes(u.href)) out.push(u.href); } catch {}
        }
      }
    }
    return out;
  }

  // An older page of the same session (parsed into its own model), put in front of `m`.
  function prepend(m, older) {
    // Its steps that never got a result here did get one later on.
    for (const t of older.turns) for (const it of t.items) if (it.type === 'steps') for (const s of it.steps) if (s.state === 'running') s.state = 'ok';
    const turns = [...older.turns];
    // The newer page may start in the middle of a turn: its items join the older turn.
    if (m.turns.length && !m.turns[0].prompt && turns.length) {
      turns[turns.length - 1].items.push(...m.turns[0].items);
      turns.push(...m.turns.slice(1));
    } else turns.push(...m.turns);
    m.turns = turns;
    for (const [k, f] of older.files) if (!m.files.has(k)) m.files.set(k, f);
    for (const u of older.seen) m.seen.add(u);
    if (!m.plan && older.plan) m.plan = older.plan;
    if (!m.planDoc && older.planDoc) m.planDoc = older.planDoc;
    if (!m.title && older.title) m.title = older.title;
    m.shots = [...older.shots, ...m.shots].slice(-MAX_SHOTS);
    Output.join(m, older);
    return m;
  }

  // «Было / Стало» needs an explicit pair, never just the first and the last snapshot (two screens
  // of a prototype aren't a before and an after): the last snapshot Claude named «before»/«было»
  // and a later one it named «after»/«стало»; else, around an edit of an existing site (point and
  // say, a hand change, a Boost) at `editAt`, the last snapshot before it and the last one after.
  // {before, after} or null.
  function beforeAfter(shots, editAt) {
    const list = Array.isArray(shots) ? shots : [];
    if (list.length < 2) return null;
    const words = (s) => String(s?.label || '').toLowerCase().split(/[^a-zа-яё0-9]+/);
    const isBefore = (s) => words(s).some((x) => x === 'before' || x === 'было' || x === 'до');
    const isAfter = (s) => words(s).some((x) => x === 'after' || x === 'стало' || x === 'после');
    const b = list.map((s, i) => [s, i]).filter(([s]) => isBefore(s)).pop();
    const a = b && list.map((s, i) => [s, i]).filter(([s, i]) => i > b[1] && isAfter(s)).pop();
    if (b && a) return { before: b[0], after: a[0] };
    if (!editAt) return null;
    const before = list.filter((s) => s.at && s.at < editAt).pop();
    const after = list.filter((s) => s.at && s.at >= editAt).pop();
    return before && after ? { before, after } : null;
  }

  // The records Studio can read besides Claude Code's.
  const FORMATS = ['claude', ...Object.keys(ADAPTERS)];
  const api = { newModel, feed, prepend, outline, workSteps, planProgress, planBlocks, planTitle, sitesOf, placeIn, linksOf, promptText, inside, beforeAfter, FORMATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudioTranscript = api;
})(typeof window !== 'undefined' ? window : globalThis);
