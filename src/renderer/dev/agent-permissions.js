/* Meridian Workbench — Agent permissions (macOS only; elsewhere nothing shows).
 *
 * Agents run under Meridian Agents, a small program inside Meridian that is their responsible process
 * for macOS privacy: what the person allows it in System Settings (Screen Recording, Accessibility,
 * Full Disk Access, Automation) reaches every agent, whatever their binaries and versions, and what
 * they allowed Meridian doesn't. When an agent's output shows macOS refused it one of these, the sheet
 * "An agent needs <permission>" says so, with "Allow for agents" (System Settings at that list, Meridian
 * Agents in it) and "Done, tell the agent". Customize lists them all.
 */

const AGENT_PERMS = [
  { k: 'screen', name: 'Screen Recording', why: 'Screenshots of other apps or the desktop (screencapture).' },
  { k: 'ax', name: 'Accessibility', why: 'Clicking and typing in other apps (osascript System Events).' },
  { k: 'fda', name: 'Full Disk Access', why: 'Reading Mail, Messages, Safari data and other protected folders.' },
  { k: 'auto', name: 'Automation', why: 'Telling other apps what to do with AppleScript. macOS asks for each app the first time.' },
];

// What macOS printed when it refused an agent, by permission (pure: tests/unit/agent-permissions.test.js).
function permDenied(text) {
  const t = String(text || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  if (/could not create image from display|screencapture: (?:cannot|failed)|not permitted to capture the screen|Screen Recording permission/i.test(t)) return 'screen';
  if (/not allowed assistive access|is not allowed to send keystrokes|\(-25211\)|\(-1719\)/i.test(t)) return 'ax';
  if (/Not authori[sz]ed to send Apple events|\(-1743\)/i.test(t)) return 'auto';
  if (/Operation not permitted/i.test(t) && /Library\/(?:Mail|Messages|Safari|Calendars|Reminders|Cookies|HomeKit|Containers\/com\.apple\.)|com\.apple\.TCC/.test(t)) return 'fda';
  return '';
}

const APERM = { state: null, tails: new Map(), shown: new Map(), sheet: null, poll: 0 };

const apermOn = () => typeof wb !== 'undefined' && wb.platform === 'darwin' && typeof wb.agentPermissions === 'function';

async function apermRefresh() {
  if (!apermOn()) return null;
  try { APERM.state = await wb.agentPermissions(); } catch { APERM.state = null; }
  return APERM.state;
}

// One permission's row: name, pill, why (and Meridian's own), "Allow for agents".
function apermRow(p, st, needed) {
  const can = !!st?.agents?.[p.k];
  const r = h('div', 'aperm-row');
  r.dataset.k = p.k;
  const pill = p.k === 'auto' ? ['no', 'Asks per app'] : can ? ['ok', 'Agents can'] : needed === p.k ? ['warn', 'Needed now'] : ['no', 'Off'];
  r.append(h('span', 'aperm-ic', can ? '✓' : '·'), h('b', '', p.name), h('span', `pill ${pill[0]}`, pill[1]));
  const own = p.k === 'auto' ? '' : ` Meridian: ${st?.meridian?.[p.k] ? 'allowed' : 'off'}.`;
  r.append(h('span', 'why', p.why + own));
  if (!can) {
    const b = btn('Allow for agents', `aperm-allow${needed === p.k ? ' accent' : ''}`, () => apermAllow(p.k));
    r.append(b);
  }
  return r;
}

async function apermAllow(k) {
  const name = AGENT_PERMS.find((p) => p.k === k)?.name || k;
  let ok = false;
  try { ok = await wb.agentAllow(k); } catch {}
  toast(ok ? `System Settings opened · switch on Meridian Agents under ${name}` : 'Couldn’t open System Settings');
}

// The sheet: one agent hit one refusal.
function apermSheet(t, k) {
  if (APERM.sheet) return;
  const p = AGENT_PERMS.find((x) => x.k === k);
  const draw = (m) => {
    const st = APERM.state;
    const list = m.querySelector('.aperm-list');
    list.replaceChildren(...AGENT_PERMS.map((x) => apermRow(x, st, k)));
  };
  modal(`<div class="aperm-sheet"><h3>An agent needs ${esc(p.name)}</h3>
    <p class="muted">“${esc(termName(t))}” tried and macOS said no. Agents in the Workbench run as their own program, so what you allowed Meridian doesn’t reach them; they need their own switch.</p>
    <div class="aperm-list"></div>
    <div class="aperm-steps"><b>What “Allow for agents” does</b><ol><li>Opens System Settings › Privacy &amp; Security › ${esc(p.name)}.</li><li>Shows <b>Meridian Agents</b> in the list${k === 'fda' ? ' (Finder shows it too: drag it into the list)' : ''}; switch it on. One switch covers Claude Code, Codex and the rest, and it survives their updates.</li><li>No restart of your chats is needed.</li></ol></div>
    <div class="modal-actions"><button class="btn" data-a="later">Not now</button><button class="btn accent" data-a="retry">Done, tell the agent</button></div></div>`, (m, close) => {
    APERM.sheet = m;
    draw(m);
    const end = () => { clearInterval(APERM.poll); APERM.sheet = null; close(); };
    // (#modal stays for the next dialog: this sheet is open while it shows .aperm-sheet.)
    const open = () => !$('#modal-overlay').hidden && !!m.querySelector('.aperm-sheet');
    APERM.poll = setInterval(async () => { if (!open()) { clearInterval(APERM.poll); APERM.sheet = null; return; } await apermRefresh(); if (open()) draw(m); }, 2000);
    m.addEventListener('click', (e) => {
      if (!open()) return;
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'later') end();
      if (a === 'retry') {
        end();
        if (!t.exited) typeRequest(t, `${p.name} is allowed for agents now. Please try again.`);
        toast(`Told the agent: ${p.name} is on, try again`);
      }
    });
    m.addEventListener('keydown', (e) => { if (open() && e.key === 'Escape') end(); });
    $('#modal-overlay').addEventListener('dismiss', () => { clearInterval(APERM.poll); APERM.sheet = null; }, { once: true });
  });
}

// Terminal output: the last bit of each terminal's, looked at for a refusal.
async function apermSaw(id, data) {
  if (!apermOn()) return;
  const tail = ((APERM.tails.get(id) || '') + data).slice(-600);
  APERM.tails.set(id, tail);
  const k = permDenied(tail);
  if (!k) return;
  APERM.tails.set(id, '');
  const key = `${id}:${k}`;
  if (Date.now() - (APERM.shown.get(key) || 0) < 10 * 60 * 1000) return;
  const t = S.terms.find((x) => x.id === id);
  if (!t) return;
  const st = await apermRefresh();
  if (!st?.available || st.agents?.[k]) return;
  APERM.shown.set(key, Date.now());
  apermSheet(t, k);
}

// Customize: every permission, for agents and for Meridian.
function apermCustomizeSection() {
  if (!apermOn()) return null;
  const sec = h('div', 'section agent-perms');
  sec.append(h('h3', '', 'Agent permissions'));
  sec.append(h('p', 'muted small', 'Agents run under Meridian Agents, so macOS asks about it, not about each agent. One switch in System Settings covers them all and survives their updates.'));
  const list = h('div', 'aperm-list');
  sec.append(list);
  const fill = (st) => {
    if (!st?.available) { list.replaceChildren(h('p', 'muted small', 'Not available in this build.')); return; }
    list.replaceChildren(...AGENT_PERMS.map((p) => apermRow(p, st, '')));
  };
  if (APERM.state) fill(APERM.state);
  apermRefresh().then((st) => { if (sec.isConnected) fill(st); });
  return sec;
}

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof wb === 'undefined' || wb.platform !== 'darwin') return;
    wb.onPtyData(({ id, data }) => { apermSaw(id, data); });
    wb.onPtyExit?.(({ id }) => { APERM.tails.delete(id); });
  });
}
