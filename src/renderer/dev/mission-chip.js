/* Meridian Workbench — Mission Control chip in the topbar: "N agents working" / "N waiting for you".
 * The counts come from the Meridian window hosting this page (wb:command { type: 'mission' });
 * clicking asks the host to open Mission Control. No main-process privileges involved.
 */
function missionChip({ working = 0, waiting = 0, live = 0 } = {}) {
  let chip = document.getElementById('mission-chip');
  if (!chip) {
    const bar = document.getElementById('topbar');
    if (!bar) return;
    chip = document.createElement('button');
    chip.id = 'mission-chip';
    chip.className = 'chip mission-chip';
    chip.innerHTML = '<span class="mdot"></span><span class="mtext"></span>';
    chip.addEventListener('click', () => wb.toHost({ type: 'mission-open' }));
    const side = document.getElementById('side-buttons');
    side ? side.insertBefore(chip, side.firstChild) : bar.insertBefore(chip, document.getElementById('launcher'));
  }
  const n = (x) => Number.isFinite(+x) ? Math.max(0, Math.floor(+x)) : 0;
  working = n(working); waiting = n(waiting); live = n(live);
  // Always there as a quick link; the label turns into a live count while agents run.
  chip.hidden = false;
  chip.classList.toggle('busy', working > 0);
  chip.classList.toggle('waiting', waiting > 0);
  if (WB_KO) {
    chip.querySelector('.mtext').textContent = waiting
      ? `응답 대기 ${waiting}개${working ? ` · 작업 중 ${working}개` : ''}`
      : working ? `작업 중인 에이전트 ${working}개` : live ? `대기 중인 에이전트 ${live}개` : '미션 컨트롤';
    chip.title = '미션 컨트롤 열기';
    return;
  }
  chip.querySelector('.mtext').textContent = waiting
    ? `${waiting} waiting for you${working ? ` · ${working} working` : ''}`
    : working ? `${working} agent${working === 1 ? '' : 's'} working` : live ? `${live} agent${live === 1 ? '' : 's'} idle` : 'Mission Control';
  chip.title = 'Open Mission Control';
}

// Show the quick link right away, before the first count arrives.
document.addEventListener('DOMContentLoaded', () => missionChip({}));
