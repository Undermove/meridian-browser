/* Meridian Workbench — programs in a shell chat come back after the Mac restarts.
 *
 * OSC 7577, the Program Resume Protocol (from Superlogical's Rex): a program tells the terminal how to
 * bring it back (Neovim with its session file, an editor, a REPL). Each shell gets a token of its own
 * in OSC7577_TOKEN; a report counts only with the right SHA-256 `mac` over it and a `time` within a
 * minute of now (so text printed by `cat` or a remote host can't register anything). A record lasts
 * while its program runs: `clear=1`, or the shell's prompt coming back (OSC 133;A, or 133;D: the command ended), ends it.
 * The Workbench's zsh says what runs and when it ends (OSC 133;C and D, OSC 633;E with the command line). A shell chat
 * with a record, or with a command running, is remembered with the project's sessions. After a
 * restart that ended it (the Mac's; a restart of Meridian alone keeps the shell running), the chat
 * opens again: a program that asked is started again in it; for a command that didn't, a banner over
 * the terminal offers "Run <command> again", or "Don't bring programs back here".
 */
const RESUME = { windowS: 60 };

// A new token: 32 characters of [A-Za-z0-9_-] (192 random bits).
function resumeNewToken() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const resumeCtl = /[\u0000-\u001f\u007f-\u009f]/;
// Shown, never run as is: bidi controls (which can make text read otherwise) spelled out.
const resumeShow = (s) => String(s).replace(/[؜‎‏‪-‮⁦-⁩]/g, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);
// A command as a person reads it: the program's name, then its arguments.
const resumeCmdText = (argv) => resumeShow([argv[0].split('/').pop(), ...argv.slice(1)].join(' '));
const resumeQuote = (a) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);

// Strict base64 of UTF-8 text with no control characters; null if it isn't.
function resumeText(b64) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return null;
  const pad = b64.indexOf('=');
  if (pad >= 0 && (b64.length % 4) !== 0) return null;
  try {
    const bin = atob(b64);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    return resumeCtl.test(text) ? null : text;
  } catch { return null; }
}

async function resumeSha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One report (the OSC's body). Ignored unless its mac and time check out; then accepted or rejected.
async function resumeReport(t, body) {
  if (!t.resumeToken || body.length > 8192) return;
  const at = body.lastIndexOf(':mac=');
  if (at < 0) return;
  const mac = body.slice(at + 5);
  if (!/^[0-9a-f]{64}$/.test(mac)) return;
  const head = body.slice(0, at);
  if ((await resumeSha256(`${head}:${t.resumeToken}`)) !== mac) return;
  const pairs = new Map();
  let malformed = false;
  for (const p of head.split(':')) {
    const m = /^([a-z]+)=([A-Za-z0-9_.,+/=-]*)$/.exec(p);
    if (!m || pairs.has(m[1])) { malformed = true; break; }
    pairs.set(m[1], m[2]);
  }
  const time = pairs.get('time');
  if (!time || !/^[1-9][0-9]{0,15}$/.test(time) || Math.abs(Date.now() / 1000 - Number(time)) > RESUME.windowS) return;
  const pid = pairs.get('pid');
  t.resumeSeen ||= new Map();
  if (pid && /^[1-9][0-9]*$/.test(pid) && Number(time) < (t.resumeSeen.get(pid) || 0)) return;
  const reject = () => { if (pid) resumeDrop(t, pid); };
  if (malformed || !pid || !/^[1-9][0-9]{0,9}$/.test(pid)) return reject();
  const need = pairs.get('need');
  if (need !== undefined && need.split(',').some((k) => !['pid', 'time', 'argv', 'cwd', 'clear', 'need'].includes(k))) return reject();
  const clear = pairs.get('clear');
  const argvRaw = pairs.get('argv');
  if ((clear === undefined) === (argvRaw === undefined)) return reject();
  t.resumeSeen.set(pid, Number(time));
  if (clear !== undefined) { if (clear !== '1') return reject(); resumeDrop(t, pid); return; }
  const argv = argvRaw.split(',').map(resumeText);
  if (!argv.length || argv.some((a) => a === null) || !argv[0] || argv.length > 64 || argv.some((a) => a.length > 1024)) return reject();
  let cwd = '';
  if (pairs.has('cwd')) {
    cwd = resumeText(pairs.get('cwd'));
    if (!cwd || !cwd.startsWith('/') || cwd.length > 1024) return reject();
  }
  t.resumeRec = { pid, argv, cwd };
  saveClaudeSessions();
}

function resumeDrop(t, pid) {
  if (t.resumeRec && (!pid || t.resumeRec.pid === pid)) { t.resumeRec = null; saveClaudeSessions(); }
}

// Its terminal's reports (mountTerm): OSC 7577, and what the Workbench's zsh says runs.
function resumeWatch(t) {
  const p = t.xterm.parser;
  p.registerOscHandler(7577, (data) => { if (data !== '?') resumeReport(t, data).catch(() => {}); return true; });
  p.registerOscHandler(133, (data) => {
    if (data === 'A' || data.startsWith('A;') || data === 'D' || data.startsWith('D;')) {
      // The prompt is back (the command ended): what ran has ended, and its record with it. A moment later: as Meridian
      // or the Mac shuts down, the shell may prompt once more as its program is stopped, and that
      // is just when what ran has to be kept.
      clearTimeout(t.promptBack);
      if (t.running || t.resumeRec) {
        t.promptBack = setTimeout(() => {
          t.running = false;
          t.resumeRec = null;
          saveClaudeSessions();
        }, 1500);
      }
    } else if (data === 'C' || data.startsWith('C;')) { clearTimeout(t.promptBack); t.running = true; }
    return false;
  });
  p.registerOscHandler(633, (data) => {
    if (!data.startsWith('E;')) return false;
    const cmd = data.slice(2).replace(resumeCtl, ' ').trim().slice(0, 240);
    t.cmdLine = cmd;
    if (t.running) saveClaudeSessions();
    return true;
  });
}

// What saveClaudeSessions keeps for a shell chat: null when there is nothing to bring back.
function resumeEntry(t) {
  // (An ended shell keeps what it had: it ends as Meridian or the Mac shuts down.)
  if (t.kind !== 'shell' || t.sessionId || t.noResume) return null;
  const rec = t.resumeRec;
  const last = !rec && t.running && t.cmdLine ? t.cmdLine : '';
  if (!rec && !last) return null;
  t.shellKey ||= crypto.randomUUID();
  return { id: t.shellKey, kind: 'shell', name: t.custom || '', ...(rec ? { argv: rec.argv, ...(rec.cwd ? { cwd: rec.cwd } : {}) } : {}), ...(last ? { last } : {}) };
}

// A shell chat from the saved sessions, after a restart that ended it.
async function resumeRestore(s) {
  const t = await launch('shell');
  if (!t) return null;
  t.shellKey = String(s.id);
  if (typeof s.name === 'string' && s.name) saveTermName(t, s.name.slice(0, 80), { quiet: true });
  syncTermMeta(t);
  const argv = Array.isArray(s.argv) && s.argv.length && s.argv.every((a) => typeof a === 'string' && !resumeCtl.test(a)) && s.argv[0] ? s.argv : null;
  const cwd = typeof s.cwd === 'string' && s.cwd.startsWith('/') && !resumeCtl.test(s.cwd) ? s.cwd : '';
  const last = typeof s.last === 'string' && !resumeCtl.test(s.last) ? s.last.trim() : '';
  t.xterm.writeln('\x1b[2mMeridian restarted after the Mac did.\x1b[0m');
  if (argv) {
    t.xterm.writeln(`\x1b[32m↻ ${resumeCmdText(argv)}\x1b[0m \x1b[2m(resumed: the program asked to, OSC 7577)\x1b[0m`);
    // Run by the shell, as the protocol asks: in its folder, each argument quoted.
    typeRequest(t, `${cwd ? `cd ${resumeQuote(cwd)} && ` : ''}${argv.map(resumeQuote).join(' ')}`);
  }
  if (last) t.back = { resumed: argv ? resumeCmdText(argv) : '', last };
  if (typeof chatBannerRender === 'function') chatBannerRender();
  return t;
}

// The banner over a shell chat that came back with a command to offer (chatBannerRender).
function resumeBanner(t, host) {
  if (!t?.back || t.exited || t.closed) return false;
  const { resumed, last } = t.back;
  const key = `back|${t.id}|${last}`;
  let bar = $('#term-banner');
  if (bar?.dataset.key === key) return true;
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'term-banner';
    bar.setAttribute('role', 'status');
    host.prepend(bar);
  }
  bar.className = 'term-banner back';
  bar.dataset.key = key;
  bar.dataset.term = t.id;
  const shown = esc(resumeShow(last));
  bar.innerHTML = `<p>${resumed ? `<b>${esc(resumed)} came back</b> after the restart: it told Meridian how to resume it. ` : ''}<b>${shown}</b> ${resumed ? 'didn’t say' : 'didn’t tell Meridian how to come back after the restart'}, so it isn’t running.</p>
    <button class="btn small accent" data-a="rerun">${WB_KO ? `${shown} 다시 실행` : wbZh(`Run ${shown} again`)}</button><button class="btn small" data-a="noback">${wbLabel("Don’t bring programs back here")}</button>`;
  bar.onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    t.back = null;
    if (a === 'rerun') typeRequest(t, last);
    if (a === 'noback') {
      t.noResume = true;
      syncTermMeta(t);
      saveClaudeSessions();
      toast(wbLabel('Programs in this chat won’t come back after a restart'));
    }
    chatBannerRender();
    t.xterm.focus();
  };
  host.dataset.banner = 'on';
  host.style.setProperty('--term-banner-h', `${bar.offsetHeight}px`);
  requestAnimationFrame(() => fitActive());
  return true;
}
