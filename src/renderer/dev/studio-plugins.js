/* Meridian Studio — Claude Code's plugins, without the terminal: what is installed, on or off, and the
 * catalogue with a search. Claude Code itself does the work (`claude plugin …`, workbench_handler's
 * studioPlugins). A plugin brings its own commands, hooks and servers: adding one is asked first.
 */
/* global ST, wb, $, esc, icon, confirmBox, toast, stsw, stPrefsOpen, stPrefsClose */
const STG_WORDS = {
  ru: { title: 'Плагины', back: 'К настройкам', chat: 'К чату', find: 'Найти плагин', mine: 'Установлены', all: 'Каталог', load: 'Читаю каталог Claude Code…', failed: 'Каталог не прочитался', again: 'Ещё раз', add: 'Установить', del: 'Удалить', on: 'Включён', none: 'Ничего не нашлось', more: (n) => `Ещё ${n}: уточни поиск`, busy: 'Подожди…', addAsk: (n) => `Установить «${n}»?`, addText: (from) => `Источник: ${from}. Плагин сможет добавлять команды, запускать программы и подключать серверы от твоего имени. Ставь те, чьему автору доверяешь.`, delAsk: (n) => `Удалить «${n}»?`, delText: 'Плагин пропадёт из Claude Code на этом компьютере.', next: 'Заработает в новых чатах' },
  en: { title: 'Plugins', back: 'Back to settings', chat: 'Back to the chat', find: 'Find a plugin', mine: 'Installed', all: 'Catalogue', load: 'Reading Claude Code’s catalogue…', failed: 'The catalogue didn’t load', again: 'Try again', add: 'Install', del: 'Remove', on: 'On', none: 'Nothing found', more: (n) => `${n} more: narrow the search`, busy: 'Wait…', addAsk: (n) => `Install “${n}”?`, addText: (from) => `Source: ${from}. A plugin can add commands, run programs and connect servers on your behalf. Install the ones whose author you trust.`, delAsk: (n) => `Remove “${n}”?`, delText: 'It goes from Claude Code on this computer.', next: 'It works in new chats' },
  ko: { title: '플러그인', back: '설정으로', chat: '채팅으로', find: '플러그인 찾기', mine: '설치됨', all: '카탈로그', load: 'Claude Code 카탈로그를 읽는 중…', failed: '카탈로그를 불러오지 못했습니다', again: '다시 시도', add: '설치', del: '제거', on: '켜짐', none: '결과 없음', more: (n) => `${n}개 더 있음: 검색을 좁혀 보세요`, busy: '잠시만요…', addAsk: (n) => `‘${n}’을(를) 설치할까요?`, addText: (from) => `출처: ${from}. 플러그인은 명령을 추가하고, 프로그램을 실행하고, 서버를 연결할 수 있습니다. 신뢰하는 제작자의 것만 설치하세요.`, delAsk: (n) => `‘${n}’을(를) 제거할까요?`, delText: '이 컴퓨터의 Claude Code에서 사라집니다.', next: '새 채팅부터 적용됩니다' },
};
const stgw = () => STG_WORDS[ST.lang] || STG_WORDS.en;
const STG = { el: null, data: null, error: '', busy: '' };
const STG_ROWS = 60;

// The catalogue's rows for what is typed: names first, then descriptions; what is installed is above.
function stgFound(data, query) {
  const q = query.trim().toLowerCase(), have = new Set(data.installed.map((p) => p.id));
  const rest = data.available.filter((p) => !have.has(p.id));
  if (!q) return rest;
  const name = rest.filter((p) => p.name.toLowerCase().includes(q));
  const seen = new Set(name);
  return [...name, ...rest.filter((p) => !seen.has(p) && p.about.toLowerCase().includes(q))];
}
function stgDraw() {
  if (!STG.el) return;
  const w = stgw(), q = STG.el.querySelector('input').value, body = STG.el.querySelector('.st-pg-body');
  if (!STG.data) {
    body.innerHTML = STG.error ? `<p class="st-as-err" role="alert">${esc(w.failed)}: ${esc(STG.error)}</p><button type="button" class="st-btn" data-pg="again">${esc(w.again)}</button>` : `<p class="st-as-wait" role="status">${esc(w.load)}</p>`;
    return;
  }
  const about = new Map(STG.data.available.map((p) => [p.id, p.about]));
  const wait = (id, html) => (STG.busy === id ? `<span class="st-as-wait" role="status">${esc(w.busy)}</span>` : html);
  const mine = STG.data.installed.filter((p) => !q.trim() || p.id.toLowerCase().includes(q.trim().toLowerCase()));
  const found = stgFound(STG.data, q);
  const dis = STG.busy ? ' disabled' : '';
  body.innerHTML = (mine.length ? `<h3>${esc(w.mine)}</h3>${mine.map((p) => `<div class="st-pg-row"><div><b>${esc(p.id.split('@')[0])}</b><small>${esc(p.id.split('@')[1] || '')}</small><p>${esc(about.get(p.id) || '')}</p></div>${wait(p.id, `<button type="button" class="st-link-btn" data-pg="uninstall" data-id="${esc(p.id)}"${dis}>${esc(w.del)}</button><button type="button" class="st-au-sw" role="switch" aria-checked="${p.enabled}" aria-label="${esc(w.on)}: ${esc(p.id)}" data-pg="${p.enabled ? 'disable' : 'enable'}" data-id="${esc(p.id)}"${dis}><i></i></button>`)}</div>`).join('')}` : '')
    + `<h3>${esc(w.all)}</h3>${found.slice(0, STG_ROWS).map((p) => `<div class="st-pg-row"><div><b>${esc(p.name)}</b><small>${esc(p.from)}</small><p>${esc(p.about)}</p></div>${wait(p.id, `<button type="button" class="st-btn" data-pg="install" data-id="${esc(p.id)}"${dis}>${esc(w.add)}</button>`)}</div>`).join('') || `<p class="st-au-lead">${esc(w.none)}</p>`}`
    + (found.length > STG_ROWS ? `<p class="st-au-lead">${esc(w.more(found.length - STG_ROWS))}</p>` : '');
  // (The pressed button is drawn anew: the keyboard stays on the page.)
  if (!STG.el.contains(document.activeElement) && document.activeElement === document.body) STG.el.focus({ preventScroll: true });
}
async function stgLoad() {
  STG.error = '';
  try { STG.data = await wb.studioPlugins('list', ''); } catch (e) { STG.error = String(e?.message || '').slice(0, 300); }
  stgDraw();
}
async function stgAct(op, id) {
  const w = stgw(), name = id.split('@')[0];
  if (op === 'install' && !(await confirmBox(w.addAsk(name), w.addText(id.split('@')[1] || ''), w.add))) return;
  if (op === 'uninstall' && !(await confirmBox(w.delAsk(name), w.delText, w.del, true))) return;
  STG.busy = id;
  stgDraw();
  try {
    await wb.studioPlugins(op, id);
    toast(w.next);
    await stgLoad();
  } catch (e) { toast(String(e?.message || w.failed).slice(0, 300), 7000); } finally { STG.busy = ''; stgDraw(); }
}
function stPluginsClose() { STG.el?.remove(); STG.el = null; }
// `alone`: from the list of chats, not from Studio's settings: closed, the chat is back.
function stPluginsOpen(alone = false) {
  stPluginsClose();
  const w = stgw(), el = document.createElement('div');
  el.id = 'st-plugins';
  el.className = 'st-over';
  el.tabIndex = -1;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', w.title);
  el.innerHTML = `<div class="st-au-page"><button type="button" class="st-link-btn" data-pg="back">${icon('arrowLeft', 13)} ${esc(alone ? w.chat : w.back)}</button><h2>${esc(w.title)}</h2><input type="text" class="st-pg-find" spellcheck="false" placeholder="${esc(w.find)}" aria-label="${esc(w.find)}"><div class="st-pg-body"></div></div>`;
  const back = () => { stPluginsClose(); if (!alone) stPrefsOpen(); };
  el.addEventListener('input', stgDraw);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); back(); } });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled) return;
    if (b.dataset.pg === 'back') back(); else if (b.dataset.pg === 'again') { stgDraw(); stgLoad(); } else if (!STG.busy) stgAct(b.dataset.pg, b.dataset.id);
  });
  STG.el = el;
  $('.st-body', ST.el).appendChild(el);
  stgDraw();
  el.querySelector('input').focus({ preventScroll: true });
  stgLoad();
}
