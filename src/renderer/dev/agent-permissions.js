/* Meridian Workbench — Agent permissions (macOS only; elsewhere nothing shows).
 *
 * Agents run under Meridian Agents, a small program inside Meridian that is their responsible process
 * for macOS privacy: what the person allows it in System Settings (Screen Recording, Accessibility,
 * Full Disk Access, Automation) reaches every agent, whatever their binaries and versions, and what
 * they allowed Meridian doesn't. When an agent's output shows macOS refused it one of these, the sheet
 * "An agent needs <permission>" says so, with "Allow for agents" (System Settings at that list, Meridian
 * Agents in it) and "Done, restart and retry": macOS gives a permission to a program when it starts, so
 * the chat starts again where it left off (restartSession) and is told to try again. Customize lists
 * them all.
 */

const AGENT_PERMS = [
  { k: 'screen', name: 'Screen Recording', why: 'Screenshots of other apps or the desktop (screencapture).' },
  { k: 'ax', name: 'Accessibility', why: 'Clicking and typing in other apps (osascript System Events).' },
  { k: 'files', name: 'Files and Folders', why: 'Your Desktop, Documents and Downloads folders (screenshots, for one). macOS asks for each the first time.' },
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
  // The Desktop, Documents, Downloads (in any home, or ~/…) and other drives.
  if (/Operation not permitted/i.test(t) && /(?:~|\/Users\/[^/\s]+)\/(?:Desktop|Documents|Downloads)\b|\/Volumes\//.test(t)) return 'files';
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
  const pill = p.k === 'auto' ? ['no', 'Asks per app'] : can ? ['ok', 'Agents can'] : needed === p.k ? ['warn', 'Needed now'] : p.k === 'files' ? ['no', 'Asks per folder'] : ['no', 'Off'];
  r.append(h('span', 'aperm-ic', can ? '✓' : '·'), h('b', '', wbLabel(p.name)), h('span', `pill ${pill[0]}`, wbLabel(pill[1])));
  const own = p.k === 'auto' || p.k === 'files' ? '' : WB_KO ? ` Meridian 권한은 ${st?.meridian?.[p.k] ? '허용' : '꺼짐'} 상태입니다.` : wbZh(` Meridian: ${st?.meridian?.[p.k] ? 'allowed' : 'off'}.`);
  r.append(h('span', 'why', wbLabel(p.why) + own));
  if (!can) {
    const b = btn(wbLabel('Allow for agents'), `aperm-allow${needed === p.k ? ' accent' : ''}`, () => apermAllow(p.k));
    r.append(b);
  }
  return r;
}

async function apermAllow(k) {
  const name = AGENT_PERMS.find((p) => p.k === k)?.name || k;
  let ok = false;
  try { ok = await wb.agentAllow(k); } catch {}
  toast(WB_KO ? (ok ? `시스템 설정의 ‘${wbLabel(name)}’에서 Meridian Agents를 켜세요.` : '시스템 설정을 열 수 없습니다.') : ok ? wbZh(`System Settings opened · switch on Meridian Agents under ${name}`) : wbZh('Couldn’t open System Settings'));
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
  modal(`<div class="aperm-sheet"><h3>${WB_KO ? `에이전트에 ‘${esc(wbLabel(p.name))}’ 권한이 필요합니다` : wbZh(`An agent needs ${esc(p.name)}`)}</h3>
    <p class="muted">${WB_KO ? `macOS에서 ‘${esc(termName(t))}’의 요청을 거부했습니다. 워크벤치 에이전트는 별도 프로그램으로 실행되므로 Meridian에 허용한 권한도 따로 허용해야 합니다.` : wbZh(`“${esc(termName(t))}” tried and macOS said no. Agents in the Workbench run as their own program, so what you allowed Meridian doesn’t reach them; they need their own switch.`)}</p>
    <div class="aperm-list"></div>
    <div class="aperm-steps"><b>${WB_KO ? `‘에이전트에 허용’을 누른 후 진행 방법` : wbZh(`What “Allow for agents” does`)}</b><ol>
      <li>${WB_KO ? `시스템 설정 › 개인정보 보호 및 보안 › ${esc(wbLabel(p.name))} 항목이 열립니다.` : wbZh(`Opens System Settings › Privacy &amp; Security › ${esc(p.name)}.`)}</li>
      <li>${WB_KO ? `${k === 'files' ? 'macOS에서 폴더마다 접근 권한을 요청하면 허용을 누르세요. 이미 거부했다면 파일 및 폴더에서 <b>Meridian Agents</b>를 켜세요.' : `${k === 'fda' ? 'Finder에 표시된 앱을 목록으로 드래그하세요. ' : ''}목록에서 <b>Meridian Agents</b>를 켜세요.`} Claude Code와 Codex를 포함한 모든 에이전트에 적용되며 업데이트 후에도 유지됩니다.` : wbZh(`${k === 'files' ? 'macOS asks “Allow Meridian Agents to access…” for each folder: click Allow. Already said no? Switch on <b>Meridian Agents</b> under Files and Folders.' : `Shows <b>Meridian Agents</b> in the list${k === 'fda' ? ' (Finder shows it too: drag it into the list)' : ''}; switch it on.`} One switch covers Claude Code, Codex and the rest, and it survives their updates.`)}</li>
      <li>${WB_KO ? `새 채팅부터 권한이 적용됩니다. 완료를 누르면 현재 채팅도 중단한 지점에서 다시 시작합니다.` : wbZh(`macOS gives it to chats as they start: new chats have it, and this one starts again where it left off when you click Done.`)}</li>
    </ol></div>
    <div class="modal-actions"><button class="btn" data-a="later">${wbLabel("Not now")}</button><button class="btn accent" data-a="retry">${wbLabel('Done, restart and retry')}</button></div></div>`, (m, close) => {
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
        apermRetry(t, p.name);
      }
    });
    m.addEventListener('keydown', (e) => { if (open() && e.key === 'Escape') end(); });
    $('#modal-overlay').addEventListener('dismiss', () => { clearInterval(APERM.poll); APERM.sheet = null; }, { once: true });
  });
}

// macOS gives a permission to a program as it starts: the chat starts again where it left off (its
// session resumed in place), then hears it may try again. A shell, or a chat with no session to
// resume, is only told.
async function apermRetry(t, name) {
  const text = `${name} is allowed for agents now. Please try again.`;
  let next = null;
  if (t.sessionId && typeof restartSession === 'function') next = await restartSession(t);
  const to = next || t;
  if (!to.exited && !to.closed) typeRequest(to, text);
  toast(WB_KO ? (next ? `‘${wbLabel(name)}’ 권한으로 채팅을 다시 시작하고 재시도를 요청했습니다.` : `‘${wbLabel(name)}’ 권한을 허용했다고 알리고 재시도를 요청했습니다.`) : next ? wbZh(`Restarted the chat with ${name} on; told it to try again`) : wbZh(`Told the agent: ${name} is on, try again`));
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
  sec.append(h('h3', '', wbLabel('Agent permissions')));
  sec.append(h('p', 'muted small', wbLabel('Agents run under Meridian Agents, so macOS asks about it, not about each agent. One switch in System Settings covers them all and survives their updates.')));
  const list = h('div', 'aperm-list');
  sec.append(list);
  const fill = (st) => {
    if (!st?.available) { list.replaceChildren(h('p', 'muted small', wbLabel('Not available in this build.'))); return; }
    list.replaceChildren(...AGENT_PERMS.map((p) => apermRow(p, st, '')));
  };
  // What was known shows at once; drawn again only when macOS says something else (rows built anew
  // under a press lose the click).
  const known = APERM.state && JSON.stringify(APERM.state);
  if (known) fill(APERM.state);
  apermRefresh().then((st) => { if (sec.isConnected && (!known || JSON.stringify(st) !== known)) fill(st); });
  return sec;
}

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof wb === 'undefined' || wb.platform !== 'darwin') return;
    wb.onPtyData(({ id, data }) => { apermSaw(id, data); });
    wb.onPtyExit?.(({ id }) => { APERM.tails.delete(id); });
  });
}
