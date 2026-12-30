/* Meridian Studio — what a command printed and why a step failed, from the agent's own record: its
 * last 8 KB as plain text (no colours, no control characters), how it ended, and the line that says
 * what went wrong. Nothing is written anywhere: it is what the record already holds. The first half is
 * pure (Node tests require it); the second draws it under a step of the chat.
 */
(function (root) {
  'use strict';

  const KEEP = 8 * 1024; // of one step
  const ALL = 4 * 1024 * 1024; // of one chat: the oldest steps' output goes first
  const COMMAND = /^(Bash|PowerShell|BashOutput|TaskOutput|exec)$/;

  // Text as a terminal would leave it on the screen: no escape sequences, a line written over itself
  // (a progress bar) as it ended, no characters that hide or reorder what is there.
  function plain(text) {
    let t = String(text);
    if (t.includes('\r')) t = t.split('\n').map((l) => { const x = l.replace(/\r+$/, ''); return x.slice(x.lastIndexOf('\r') + 1); }).join('\n');
    return t
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[P^_X][^\x1b]*(?:\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-~]?/g, '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
  }

  // What agents write around the output: {text, code, stopped}.
  function unwrap(raw) {
    let text = String(raw), code = null, stopped = false;
    text = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/^\s*<tool_use_error>([\s\S]*?)<\/tool_use_error>\s*$/, '$1');
    // Codex before its own headers: {"output":"…","metadata":{"exit_code":1}}.
    if (/^\{"output":/.test(text)) {
      try { const o = JSON.parse(text); if (typeof o.output === 'string') { text = o.output; if (Number.isInteger(o.metadata?.exit_code)) code = o.metadata.exit_code; } } catch {}
    }
    const big = /^<persisted-output>[\s\S]*?\nPreview[^\n]*\n([\s\S]*?)(?:<\/persisted-output>\s*)?$/.exec(text);
    if (big) text = big[1];
    const exit = /^(?:Error: )?Exit code (\d+)(?:\n|$)/.exec(text);
    if (exit) { code = Number(exit[1]); text = text.slice(exit[0].length); }
    // Codex: a few lines of its own, then «Output:».
    const head = /^(?:(?:Chunk ID|Wall time|Process (?:exited|running)|Original token count|Script (?:completed|failed)|Exit code)\b[^\n]*\n)+(?:Output:[ \t]*(?:\n|$))?/.exec(text + (text.endsWith('\n') ? '' : '\n'));
    if (head) {
      const c = /exited with code (-?\d+)|^Exit code:? (-?\d+)/m.exec(head[0]);
      if (c) code = Number(c[1] ?? c[2]);
      text = text.slice(head[0].length);
    }
    // Gemini and Qwen: «Command: …», «Directory: …», «Output: …», «Error: …», «Exit Code: …».
    if (/^Command: /.test(text) && /^(?:Output|Stdout): /m.test(text)) {
      const c = /^Exit Code: (-?\d+)/m.exec(text);
      if (c) code = Number(c[1]);
      const field = (name) => new RegExp(`^${name}: ([\\s\\S]*?)(?=^(?:Output|Stdout|Stderr|Error|Exit Code|Signal|Background PIDs|Process Group PGID): |(?![\\s\\S]))`, 'm').exec(text)?.[1].trim() || '';
      text = ['Output', 'Stdout', 'Stderr', 'Error'].map(field).filter((x) => x && !/^\((?:none|empty)\)$/.test(x)).join('\n');
    }
    const end = /\n?<exited with exit code (-?\d+)>\s*$/.exec(text); // Copilot
    if (end) { code = Number(end[1]); text = text.slice(0, end.index); }
    if (/^\[(?:Tool call interrupted|Request interrupted)/.test(text)) { stopped = true; text = ''; }
    if (/^\((?:Bash completed with no output|no output|empty)\)\s*$/i.test(text)) text = '';
    return { text, code, stopped };
  }

  // The end of a text, whole lines when it can be: {text, cut: something was before it}.
  function tail(text) {
    let from = Math.max(0, text.length - KEEP);
    if (from) { const nl = text.indexOf('\n', from); if (nl >= 0 && nl < text.length - 1) from = nl + 1; }
    // (A copy: a slice would keep the whole record in memory.)
    return { text: ['', ...text.slice(from).split('\n')].join('\n').slice(1), cut: from > 0 };
  }

  // What a step's result says, or null when there is nothing to show for it. `raw`: the result as the
  // model got it; `result`: Claude Code's own fields beside it.
  function outputOf(tool, raw, isError, result) {
    const command = COMMAND.test(tool);
    if (!command && !isError) return null;
    const r = result && typeof result === 'object' && !Array.isArray(result) ? result : {};
    const u = unwrap(raw && raw.length > 512 * 1024 ? raw.slice(-512 * 1024) : raw || '');
    // (Whole there, a preview for the model when it is long.)
    if (typeof r.stdout === 'string' && (r.stdout || r.stderr)) u.text = [r.stdout, typeof r.stderr === 'string' ? r.stderr : ''].filter((x) => x.trim()).join('\n');
    const background = typeof r.backgroundTaskId === 'string' && !!r.backgroundTaskId;
    // (Long output: only its end is cleaned, with room for the colours that go.)
    const from = u.text.length > KEEP * 8 ? u.text.indexOf('\n', u.text.length - KEEP * 8) + 1 || u.text.length - KEEP * 8 : 0;
    const t = tail(plain(u.text.slice(from)).replace(/^(?:[ \t]*\n)+/, '').trimEnd());
    const out = { text: t.text, cut: t.cut || from > 0 };
    if (u.code !== null) out.code = u.code;
    if (u.stopped || r.interrupted === true) out.stopped = true;
    if (background) out.background = true;
    if (Number(r.timedOutAfterMs) > 0) out.timedOut = Math.round(r.timedOutAfterMs / 1000);
    return out;
  }

  // Adds it to the step; past the chat's share the oldest ones let their text go.
  function keep(m, step, out) {
    if (!out) return;
    step.out = out;
    m.outs = m.outs || [];
    m.outBytes = (m.outBytes || 0) + out.text.length;
    m.outs.push(out);
    trim(m);
  }
  // An earlier page of the record came in front.
  function join(m, older) {
    if (!older.outs) return;
    m.outs = [...older.outs, ...(m.outs || [])];
    m.outBytes = (older.outBytes || 0) + (m.outBytes || 0);
    trim(m);
  }
  function trim(m) {
    while (m.outBytes > ALL && m.outs.length > 1) {
      const old = m.outs.shift();
      m.outBytes -= old.text.length;
      if (old.text) { old.text = ''; old.gone = true; }
    }
  }

  // The line that says what went wrong: the first that names an error, else the first there is.
  function errorLine(out) {
    const lines = String(out?.text || '').split('\n').map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
    const at = lines.find((x) => /\b(?:error|errors|fatal|failed|failure|exception|panic|denied|cannot|can't|unable|not found|no such|undefined|unexpected|refused|timed out)\b|(?:Error|Exception)\b/i.test(x) && !/\b(?:0|no) (?:errors?|failed|failures?)\b/i.test(x));
    return (at || lines[0] || '').slice(0, 220);
  }

  const api = { outputOf, keep, join, errorLine, plain, KEEP, ALL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudioOutput = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* global ST, esc, icon, toast, stRender, stCurrent, stTask */
const STOUT_WORDS = {
  ru: {
    code: (n) => `Код выхода ${n}`, stopped: 'Команду остановили', background: 'Запущена в фоне', timedOut: (t) => `Не уложилась во время: ${t}`,
    none: 'Команда ничего не вывела', gone: 'Студия хранит вывод только последних команд. Этот посмотрите в терминале.', noText: 'Причину агент не записал',
    more: (n) => `Показать ещё ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'строку' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'строки' : 'строк'}`,
    less: 'Свернуть', cut: 'Здесь только конец вывода', copy: 'Скопировать вывод', copied: 'Вывод скопирован', label: 'Вывод команды',
  },
  en: {
    code: (n) => `Exit code ${n}`, stopped: 'The command was stopped', background: 'Started in the background', timedOut: (t) => `Ran out of time: ${t}`,
    none: 'The command printed nothing', gone: 'Studio keeps the output of recent commands only. See this one in the terminal.', noText: 'The agent didn’t record why',
    more: (n) => `Show ${n} more ${n === 1 ? 'line' : 'lines'}`,
    less: 'Show less', cut: 'Only the end of the output is here', copy: 'Copy the output', copied: 'Output copied', label: 'Command output',
  },
  ko: {
    code: (n) => `종료 코드 ${n}`, stopped: '명령이 중지되었습니다', background: '백그라운드에서 시작됨', timedOut: (t) => `시간 초과: ${t}`,
    none: '명령이 아무것도 출력하지 않았습니다', gone: 'Studio는 최근 명령의 출력만 보관합니다. 이 출력은 터미널에서 확인하세요.', noText: '에이전트가 이유를 기록하지 않았습니다',
    more: (n) => `${n}줄 더 보기`,
    less: '접기', cut: '출력의 끝부분만 표시됩니다', copy: '출력 복사', copied: '출력을 복사했습니다', label: '명령 출력',
  },
};
const stoutw = () => STOUT_WORDS[ST.lang] || STOUT_WORDS.en;
const STO_LINES = 12;

// Under a step, open: how it ended, its last lines, the rest on a click. Folded: only what went wrong.
function stOutputHtml(s, state, open, secs) {
  const o = s.out, w = stoutw();
  if (!o) return '';
  if (!open) {
    const why = state === 'error' ? StudioOutput.errorLine(o) || (o.timedOut ? w.timedOut(secs(o.timedOut)) : o.code !== undefined ? w.code(o.code) : '') : '';
    return why ? `<div class="st-step-why">${esc(why)}</div>` : '';
  }
  const failed = state === 'error';
  const ends = [o.timedOut ? w.timedOut(secs(o.timedOut)) : '', o.stopped ? w.stopped : '', o.code ? w.code(o.code) : '', o.background ? w.background : ''].filter(Boolean);
  const took = s.endedAt && s.at && s.endedAt - s.at >= 1000 && !o.background ? secs(Math.round((s.endedAt - s.at) / 1000)) : '';
  if (took) ends.push(took);
  const all = o.text ? o.text.split('\n') : [];
  const whole = ST.wholeOut?.has(s.id);
  const hidden = Math.max(0, all.length - STO_LINES);
  const shown = whole ? all : all.slice(-STO_LINES);
  const note = o.gone ? w.gone : !all.length && !o.background && !o.stopped ? (failed ? w.noText : w.none) : '';
  return `<div class="st-out" role="group" aria-label="${esc(w.label)}">
    ${ends.length || note ? `<div class="st-out-end">${esc([...ends, note].filter(Boolean).join(' · '))}</div>` : ''}
    ${all.length ? `<div class="st-pre">${o.cut && (whole || !hidden) ? `<div class="st-out-cut">${esc(w.cut)}</div>` : ''}<button type="button" data-copyout="${esc(s.id)}" title="${esc(w.copy)}" aria-label="${esc(w.copy)}">${icon('copy', 13)}</button><pre${whole ? '' : ' class="st-out-tail"'} tabindex="0">${esc(shown.join('\n'))}</pre></div>` : ''}
    ${hidden ? `<button type="button" class="st-link-btn" data-wholeout="${esc(s.id)}" aria-expanded="${!!whole}">${esc(whole ? w.less : w.more(hidden))}</button>` : ''}
  </div>`;
}

// A click inside the output: true when it was for it (and never folds the step under a selection).
function stOutputClick(e) {
  const box = e.target.closest('.st-out');
  if (!box) return false;
  const whole = e.target.closest('[data-wholeout]');
  if (whole) {
    ST.wholeOut = ST.wholeOut || new Set();
    const id = whole.dataset.wholeout;
    if (!ST.wholeOut.delete(id)) ST.wholeOut.add(id);
    stRender();
    // (The row is drawn anew: the keyboard stays on its button.)
    document.querySelector(`[data-wholeout="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    return true;
  }
  const copy = e.target.closest('[data-copyout]');
  if (copy) {
    const t = stCurrent();
    const step = t && stTask(t).model.turns.flatMap((x) => x.items).flatMap((x) => x.steps || []).find((x) => x.id === copy.dataset.copyout);
    if (step?.out) navigator.clipboard.writeText(step.out.text).then(() => toast(stoutw().copied), () => {});
  }
  return true;
}
