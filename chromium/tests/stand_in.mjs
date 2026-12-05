// A stand-in program for a test (an agent CLI such as `codex`), written in JavaScript so the same
// stand-in runs everywhere: on macOS and Linux as a script this node runs (#!), on Windows through
// <name>.exe, since Meridian looks for programs there as .exe only. That .exe is a tiny launcher,
// compiled once with the C# compiler Windows ships, that runs <name>.cjs beside it with this node,
// passing on the arguments, stdin, stdout and stderr, and the exit code.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WINDOWS = process.platform === 'win32';

// C#'s verbatim string: quotes doubled.
const verbatim = (s) => `@"${s.replace(/"/g, '""')}"`;

const LAUNCHER = `using System; using System.Diagnostics; using System.IO; using System.Text;
class StandIn {
  static int Main(string[] args) {
    string exe = System.Reflection.Assembly.GetExecutingAssembly().Location;
    var line = new StringBuilder(Quote(Path.ChangeExtension(exe, ".cjs")));
    foreach (string a in args) line.Append(' ').Append(Quote(a));
    var p = Process.Start(new ProcessStartInfo(${verbatim(process.execPath)}, line.ToString()) { UseShellExecute = false });
    p.WaitForExit();
    return p.ExitCode;
  }
  // As CommandLineToArgvW reads it back.
  static string Quote(string a) {
    var s = new StringBuilder("\\"");
    int slashes = 0;
    foreach (char c in a) {
      if (c == '\\\\') { slashes++; continue; }
      s.Append('\\\\', c == '"' ? slashes * 2 + 1 : slashes);
      slashes = 0;
      s.Append(c);
    }
    s.Append('\\\\', slashes * 2).Append('"');
    return s.ToString();
  }
}
`;

let launcher;
function windowsLauncher() {
  if (launcher && fs.existsSync(launcher)) return launcher;
  const id = crypto.createHash('sha256').update(LAUNCHER).digest('hex').slice(0, 12);
  launcher = path.join(os.tmpdir(), `meridian-stand-in-${id}.exe`);
  if (!fs.existsSync(launcher)) {
    const src = `${launcher}.cs`;
    fs.writeFileSync(src, LAUNCHER);
    const csc = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    execFileSync(csc, ['/nologo', `/out:${launcher}`, src], { stdio: 'pipe' });
  }
  return launcher;
}

// With --meridian-agents-path, Meridian's PATH on Windows is that folder and System32 only (on macOS it
// keeps /usr/bin), so git isn't found there. This puts a git.cmd into `dir` that runs the real git.
export function realGit(dir) {
  if (!WINDOWS) return;
  // Git for Windows' cmd\git.exe, which puts its own folders on the PATH: its mingw64\bin\git.exe
  // (first under Git Bash) crashes on fetch with a PATH of System32 only.
  const found = execFileSync('where', ['git'], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
  const git = found.find((g) => /\\cmd\\git\.exe$/i.test(g)) || found[0];
  fs.writeFileSync(path.join(dir, 'git.cmd'), `@"${git}" %*\r\n`);
}

// Reads a stand-in's terminal input line by line, on every platform: on Windows the console is put in raw
// mode (Enter arrives as \r), and bracketed-paste markers are dropped. Inlined into stand-ins as source.
export const READ_LINES = `function readLines(onLine) {
  if (process.platform === 'win32' && process.stdin.isTTY) process.stdin.setRawMode(true);
  let buf = '', cr = false;
  process.stdin.on('data', (d) => {
    for (const ch of d.toString('utf8').replace(/\\x1b\\[20[01]~/g, '')) {
      if (ch === '\\n' && cr) { cr = false; continue; }
      cr = ch === '\\r';
      if (ch === '\\r' || ch === '\\n') { const line = buf; buf = ''; onLine(line); } else buf += ch;
    }
  });
}
`;

// Writes the stand-in `name` into `dir`; returns the path to run it by.
export function standIn(dir, name, js) {
  if (!WINDOWS) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `#!${process.execPath}\n${js}`, { mode: 0o755 });
    return file;
  }
  fs.writeFileSync(path.join(dir, `${name}.cjs`), js);
  const exe = path.join(dir, `${name}.exe`);
  fs.copyFileSync(windowsLauncher(), exe);
  return exe;
}

// What a program in a Workbench terminal types to report a program status (OSC 7501, `pairs` such as
// "state=working:app=deploy"), staying `hold` seconds so a new prompt doesn't end it. A POSIX shell's
// printf; on Windows (PowerShell or cmd) a small Node script written into `dir` (the shell's folder).
export function oscReport(dir, pairs, hold = 0) {
  if (!WINDOWS) return `printf '\\033]7501;${pairs}\\033\\\\'${hold ? `; sleep ${hold}` : ''}`;
  fs.writeFileSync(path.join(dir, 'osc7501.cjs'),
    "process.stdout.write('\\x1b]7501;' + process.argv[2] + '\\x1b\\\\');\n" +
    'setTimeout(() => {}, Number(process.argv[3] || 0) * 1000);\n');
  // (`node` from the PATH: the same line works in cmd and in PowerShell.)
  return `node osc7501.cjs ${pairs} ${hold}`;
}

// Asks the terminal OSC 7501's feature detection (OSC 7501 ; ?) and prints its answer as GOT[...]
// with the escapes taken out.
export function oscProbe(dir) {
  if (!WINDOWS) return `bash -c 'printf "\\033]7501;?\\033\\\\"; IFS= read -r -s -t 3 -d "\\\\" r; echo "GOT[$(printf %s "$r" | tr -d "\\033")]"'`;
  fs.writeFileSync(path.join(dir, 'osc7501probe.cjs'), [
    "if (process.stdin.isTTY) process.stdin.setRawMode(true);",
    "let got = '';",
    "const end = () => { process.stdout.write('GOT[' + got.replace(/\\x1b\\\\?$/, '').split('\\x1b').join('') + ']\\r\\n'); process.exit(0); };",
    "process.stdin.on('data', (d) => { got += d.toString('latin1'); if (got.includes('\\x1b\\\\')) end(); });",
    "setTimeout(end, 3000);",
    "process.stdout.write('\\x1b]7501;?\\x1b\\\\');",
  ].join('\n') + '\n');
  return "node osc7501probe.cjs";
}
