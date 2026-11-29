/* Meridian Studio — reads a Claude Code session's transcript (JSONL, one event per line) into what
 * the Studio chat shows: turns (the person's message, then Claude's text and steps in order), the
 * files the session created or changed, the pictures it took, and the plan it is following.
 * Pure: no DOM, no `window.workbench`; unknown or broken lines are skipped. Node tests require it.
 */
(function (root) {
  'use strict';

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
    if (!text) return '';
    if (/^<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|system-reminder|bash-input|bash-stdout|user-memory-input)/.test(text)) return '';
    if (/^Caveat: The messages below were generated/.test(text)) return '';
    if (/^\[Request interrupted/.test(text)) return '';
    return text;
  }

  function inside(path, rootDir) {
    if (!path || !rootDir) return '';
    const p = String(path), r = String(rootDir).replace(/\/+$/, '');
    if (p === r || !p.startsWith(r + '/')) return '';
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
    for (const k of ['name', 'filename', 'file_path', 'path', 'savePath', 'title']) if (typeof input?.[k] === 'string' && input[k]) return input[k].split('/').pop().slice(0, 80);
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
  function feed(m, text, { root: rootDir = '' } = {}) {
    let changed = false;
    for (const line of String(text || '').split('\n')) {
      if (!line.trim()) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (!ev || typeof ev !== 'object') continue;
      if (ev.isSidechain) continue; // a helper's own work: its parent's step says it
      if (ev.uuid) { if (m.seen.has(ev.uuid)) continue; m.seen.add(ev.uuid); }
      if (typeof ev.sessionId === 'string' && ev.sessionId) m.sessionId = ev.sessionId;
      if (ev.type === 'summary' && typeof ev.summary === 'string') { m.title = ev.summary; changed = true; continue; }
      if (ev.type === 'custom-title' && typeof ev.customTitle === 'string') { m.title = ev.customTitle; changed = true; continue; }
      const at = Date.parse(ev.timestamp || '') || 0;
      const msg = ev.message;
      if (ev.type === 'user' && msg) {
        if (ev.isMeta) continue;
        const prompt = promptText(msg);
        if (prompt) {
          m.turns.push({ prompt, at, items: [] });
          changed = true;
          continue;
        }
        if (Array.isArray(msg.content)) {
          for (const b of msg.content) {
            if (b?.type !== 'tool_result') continue;
            const step = m.pending.get(b.tool_use_id);
            if (!step) continue;
            m.pending.delete(b.tool_use_id);
            const out = resultText(b);
            if (!b.is_error && !step.place) step.place = placeIn(step.tool, out);
            // A server Claude checked is up (curl http://localhost:5173 answered): that's the app.
            if (!b.is_error && !step.place && step.tool === 'Bash' && typeof step.input.command === 'string') {
              const c = step.input.command.match(/\b(?:curl|wget|open)\b[^|;&]*?(https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{2,5})?\/?[^\s'"|;&]*)/);
              if (c && !/Connection refused|Failed to connect|couldn't connect/i.test(out)) step.place = c[1];
            }
            step.state = b.is_error ? (/doesn't want to proceed|was rejected|denied|not allowed/i.test(out) ? 'denied' : 'error') : 'ok';
            step.endedAt = at;
            if (!b.is_error) {
              for (const src of /screenshot|snapshot|capture/i.test(step.tool) ? resultImages(b) : []) {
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
        continue;
      }
      // The model that answered (claude-sonnet-…): what the model picker says.
      if (ev.type === 'assistant' && msg && typeof msg.model === 'string' && /^claude-/.test(msg.model)) m.llm = msg.model;
      if (ev.type === 'assistant' && msg && Array.isArray(msg.content)) {
        const turn = lastTurn(m);
        for (const b of msg.content) {
          if (b?.type === 'text' && String(b.text || '').trim()) {
            turn.items.push({ type: 'text', text: String(b.text).trim(), at });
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
    if (!m.title && older.title) m.title = older.title;
    m.shots = [...older.shots, ...m.shots].slice(-MAX_SHOTS);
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

  const api = { newModel, feed, prepend, planProgress, sitesOf, placeIn, linksOf, promptText, inside, beforeAfter };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudioTranscript = api;
})(typeof window !== 'undefined' ? window : globalThis);
