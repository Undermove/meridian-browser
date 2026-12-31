/* Meridian Studio — what fills a chat's context, seen: a click on «Context N%» under the message field.
 *
 * The window is a vessel, two hundred grains high and wide; what the chat holds falls into it, a colour
 * for each part. A part's row lights its grains and opens what it is made of; the line below is the
 * whole chat's: moved along it, the vessel shows how full it was then. The numbers are Context
 * Insights' (context-insights.js, wb.contextInsights), read on this computer.
 * And the «+» of the message field: what can go along with a message.
 */
/* global ST, STP, CI, CI_PARTS, ciK, ciLimits, ciIsClaude, ciAgentName, S, wb, $, esc, icon, basename, stCurrent, stTask, stStatus, stPanel, stShow, stSend, stPoint, stlw, stnLook, stgw */
const STC_WORDS = {
  ru: {
    title: 'Что занимает контекст', open: 'Посмотреть, чем занят контекст', of: (a, b) => `${a} из ${b}`, tokens: 'токенов', free: 'Свободно', then: (at) => `Так было в ${at}`, now: 'Сейчас',
    parts: { systemPrompt: 'Инструкции агента', systemTools: 'Встроенные инструменты', mcpTools: 'Инструменты MCP', mcpInstructions: 'Инструкции MCP', skills: 'Скиллы', memoryFiles: 'Файлы с правилами', messages: 'Разговор' },
    about: { systemPrompt: 'С этого начинается каждый чат. Место занято всегда.', systemTools: 'Описания того, что агент умеет сам: читать файлы, запускать команды.', mcpInstructions: 'Подсказки серверов MCP о том, как ими пользоваться.', skills: 'Короткие описания скиллов. Сам скилл читается, только когда понадобится.', messages: 'Твои сообщения, ответы и всё, что агент прочитал и запустил.' },
    grew: 'Как наполнялся', squeezed: (n) => `Сжимался: ${n}`, tools: 'За весь чат больше всего принесли', heavy: 'Самое тяжёлое', twice: 'Читал не один раз', times: (n) => `${n}×`,
    compact: 'Сжать разговор', wb: 'Подробнее в Workbench', wait: 'Читаю чат…', none: 'Появится после первого ответа.', cant: (a) => `${a} не записывает, чем занят контекст.`, pick: 'Выбери чат, чтобы увидеть его контекст.',
    about4: 'Доли оценены по тексту, общее число точное.', limits: 'Лимит', five: '5 часов', week: 'Неделя', resets: (at) => `обновится ${at}`,
    add: 'Добавить к сообщению', file: 'Файл или картинку', mention: 'Файл, папку или чат проекта', command: 'Команду или скилл', point: 'Место на странице', noSite: 'сначала открой сайт рядом', empty: 'в пустом сообщении',
  },
  en: {
    title: 'What fills the context', open: 'See what fills the context', of: (a, b) => `${a} of ${b}`, tokens: 'tokens', free: 'Free', then: (at) => `As it was at ${at}`, now: 'Now',
    parts: { systemPrompt: 'Agent’s instructions', systemTools: 'Built-in tools', mcpTools: 'MCP tools', mcpInstructions: 'MCP instructions', skills: 'Skills', memoryFiles: 'Files with rules', messages: 'Conversation' },
    about: { systemPrompt: 'Every chat starts with this. It always takes its room.', systemTools: 'What the agent can do by itself: read files, run commands.', mcpInstructions: 'What MCP servers say about using them.', skills: 'Short descriptions of skills. A skill itself is read only when it’s needed.', messages: 'Your messages, the answers, and everything the agent read and ran.' },
    grew: 'How it filled up', squeezed: (n) => `Compacted: ${n}`, tools: 'Brought the most over the whole chat', heavy: 'Heaviest', twice: 'Read more than once', times: (n) => `${n}×`,
    compact: 'Compact the conversation', wb: 'More in the Workbench', wait: 'Reading the chat…', none: 'Shows after the first answer.', cant: (a) => `${a} doesn’t record what fills its context.`, pick: 'Pick a chat to see its context.',
    about4: 'The parts are estimated from the text; the total is exact.', limits: 'Limit', five: '5 hours', week: 'Week', resets: (at) => `resets ${at}`,
    add: 'Add to the message', file: 'A file or a picture', mention: 'A file, folder or chat of the project', command: 'A command or a skill', point: 'A place on the page', noSite: 'open the site alongside first', empty: 'in an empty message',
  },
  ko: {
    title: '컨텍스트를 채운 내용', open: '컨텍스트를 채운 내용 보기', of: (a, b) => `${b} 중 ${a}`, tokens: '토큰', free: '여유 공간', then: (at) => `${at} 당시`, now: '현재',
    parts: { systemPrompt: '에이전트 지침', systemTools: '기본 도구', mcpTools: 'MCP 도구', mcpInstructions: 'MCP 지침', skills: '스킬', memoryFiles: '규칙 파일', messages: '대화' },
    about: { systemPrompt: '모든 채팅은 여기서 시작하며 항상 공간을 차지합니다.', systemTools: '파일 읽기, 명령 실행 등 에이전트의 기본 기능입니다.', mcpInstructions: 'MCP 서버의 사용 안내입니다.', skills: '스킬의 짧은 설명입니다. 스킬 자체는 필요할 때만 읽습니다.', messages: '내 메시지, 답변, 에이전트가 읽고 실행한 모든 내용입니다.' },
    grew: '채워진 과정', squeezed: (n) => `압축 ${n}회`, tools: '채팅 전체에서 가장 많이 사용', heavy: '가장 큰 항목', twice: '여러 번 읽음', times: (n) => `${n}×`,
    compact: '대화 압축', wb: '워크벤치에서 자세히', wait: '채팅을 읽는 중…', none: '첫 답변 후 표시됩니다.', cant: (a) => `${a}은(는) 컨텍스트 내용을 기록하지 않습니다.`, pick: '컨텍스트를 보려면 채팅을 선택하세요.',
    about4: '항목별 값은 텍스트로 추정하며 합계는 정확합니다.', limits: '한도', five: '5시간', week: '주간', resets: (at) => `${at}에 초기화`,
    add: '메시지에 추가', file: '파일 또는 이미지', mention: '프로젝트의 파일, 폴더, 채팅', command: '명령 또는 스킬', point: '페이지의 위치', noSite: '먼저 사이트를 옆에 여세요', empty: '빈 메시지에서',
  },
};
const stcw = () => STC_WORDS[ST.lang] || STC_WORDS.en;
const STC_COLS = 25, STC_GRAINS = 200;
const STC = { of: new Map(), open: '', at: -1 };

// How many grains each part gets, in the order they lie: every part that is there has at least one, and
// together they are as many as the window is full. Pure.
function stcGrains(parts, size, all = STC_GRAINS) {
  const there = parts.filter((p) => p.tokens > 0);
  const used = there.reduce((n, p) => n + p.tokens, 0);
  if (!used || !size) return [];
  const total = Math.min(all, Math.max(there.length, Math.round((used / size) * all)));
  const out = there.map((p) => ({ key: p.key, exact: (p.tokens / used) * total }));
  for (const o of out) o.n = Math.max(1, Math.floor(o.exact));
  let left = total - out.reduce((n, o) => n + o.n, 0);
  for (const o of [...out].sort((a, b) => (b.exact - b.n) - (a.exact - a.n))) { if (left <= 0) break; o.n++; left--; }
  while (left < 0) { const big = out.reduce((a, b) => (b.n > a.n ? b : a)); big.n--; left++; }
  return out.flatMap((o) => Array(o.n).fill(o.key));
}
// The chat's numbers: the agent's own total, the parts from its record; the conversation is the rest.
function stcNumbers(u, d) {
  const size = u?.context_size || d?.contextSize || 0;
  const used = u?.context_tokens ?? d?.contextTokens ?? 0;
  const b = d?.breakdown || {};
  const parts = CI_PARTS.map(([key, , color]) => ({ key, color, tokens: Number(b[key]) || 0 }));
  const fixed = parts.reduce((n, p) => n + (p.key === 'messages' ? 0 : p.tokens), 0);
  if (used) parts.find((p) => p.key === 'messages').tokens = Math.max(0, used - fixed);
  return { size, used, parts, pct: u?.context_pct ?? (size ? (used / size) * 100 : 0) };
}

const stcUsage = (t) => (t && typeof CI !== 'undefined' ? CI.usage[t.id] || CI.ctx[t.id] : null);
// The record is read when the panel opens, and again when the context has changed (at most every 5 s).
async function stcLoad(t) {
  const c = STC.of.get(t.id) || { data: null, key: null, at: 0, busy: false, error: false };
  STC.of.set(t.id, c);
  const u = stcUsage(t), key = `${u?.context_tokens ?? ''}|${stTask(t).model.turns.length}|${stStatus(t)}`;
  if (c.busy || (c.key === key && !c.error) || Date.now() - c.at < 5000) return;
  Object.assign(c, { busy: true, key, at: Date.now() });
  try { c.data = await wb.contextInsights(t.id, { contextSize: u?.context_size }); c.error = false; } catch { c.error = true; }
  c.busy = false;
  if (STP.tab === 'ctx' && stCurrent() === t) stcDraw();
}

const stcHtml = (t) => (t ? `<div class="st-cx" data-cx="${esc(t.id)}"></div>` : `<p class="st-p-none">${esc(stcw().pick)}</p>`);
const stcTime = (ts) => new Date(ts * 1000).toLocaleTimeString(ST.lang, { hour: '2-digit', minute: '2-digit' });

// What a part is made of.
function stcInside(key, d) {
  const w = stcw();
  const rows = (list, most) => list.map((x) => `<li title="${esc(x.title || x.name)}"><span>${esc(x.name)}</span><i style="--w:${Math.max(2, (x.tokens / most) * 100).toFixed(1)}%"></i><small>${x.times ? `${esc(w.times(x.times))} · ` : ''}${esc(ciK(x.tokens))}</small></li>`).join('');
  const list = (head, all, n = 6) => {
    const top = all.filter((x) => x.tokens > 0).sort((a, b) => b.tokens - a.tokens).slice(0, n);
    return top.length ? `${head ? `<h4>${esc(head)}</h4>` : ''}<ul>${rows(top, top[0].tokens)}</ul>` : '';
  };
  const tool = (name) => String(name || '').replace(/^mcp__(.+?)__/, '$1 · ');
  const about = w.about[key] ? `<p>${esc(w.about[key])}</p>` : '';
  if (key === 'mcpTools') return list('', (d.mcpServers || []).map((s) => ({ name: s.server, tokens: s.tokens, title: s.tools.map((x) => x.name).join(', ') })), 12);
  if (key === 'memoryFiles') return list('', (d.memoryFiles || []).map((m) => ({ name: basename(m.path), title: m.path, tokens: m.tokens })), 12);
  if (key !== 'messages') return about;
  return about + list(w.tools, (d.tools || []).map((x) => ({ name: tool(x.name), tokens: x.tokens, times: x.calls })))
    + list(w.heavy, (d.heavyResults || []).map((x) => ({ name: [tool(x.tool), basename(String(x.target || ''))].filter(Boolean).join(' '), title: x.target, tokens: x.tokens })), 5)
    + list(w.twice, (d.rereads || []).map((x) => ({ name: basename(x.path), title: x.path, tokens: x.tokens, times: x.times })), 5);
}

// The line of the whole chat: 0…100 across, 0…40 down.
function stcLine(points, size) {
  const t0 = points[0].ts, span = Math.max(1, points[points.length - 1].ts - t0);
  const top = Math.max(size, ...points.map((p) => p.tokens)) || 1;
  return points.map((p) => ({ x: ((p.ts - t0) / span) * 100, y: 39 - (p.tokens / top) * 36 }));
}

function stcDraw() {
  const t = stCurrent(), box = t && $(`#st-pbody [data-cx="${CSS.escape(t.id)}"]`);
  if (!box) return;
  const w = stcw(), c = STC.of.get(t.id), d = c?.data?.available === false ? null : c?.data;
  const n = stcNumbers(stcUsage(t), d);
  if (!d || !n.used || !n.size) {
    const say = c?.data?.available === false ? w.cant(ciAgentName(t)) : !c || c.busy ? w.wait : w.none;
    box.innerHTML = `<p class="st-p-none">${esc(say)}</p>`;
    box.dataset.key = '';
    return;
  }
  const grains = stcGrains(n.parts, n.size), color = Object.fromEntries(n.parts.map((p) => [p.key, p.color]));
  const points = (d.growth || []).filter((p) => p.ts > 0), line = points.length > 1 ? stcLine(points, n.size) : null;
  const rows = n.parts.filter((p) => p.tokens > 0), pct = (x) => `${((x / n.size) * 100).toFixed(x / n.size < 0.1 ? 1 : 0)}%`;
  const l = ciIsClaude(t) ? ciLimits() : null;
  const limit = (name, p, at) => { const ms = at ? at * (at < 1e12 ? 1000 : 1) : 0; return p == null ? '' : `<div class="st-cx-lim"><span>${esc(name)}</span><i style="--w:${Math.min(100, p)}%"></i><small>${Math.round(p)}%${ms > Date.now() ? ` · ${esc(w.resets(new Date(ms).toLocaleString(ST.lang, ms - Date.now() > 72e6 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })))}` : ''}</small></div>`; };
  const limits = l ? limit(w.five, l.five_hour_pct, l.five_hour_reset) + limit(w.week, l.seven_day_pct, l.seven_day_reset) : '';
  const idle = ciIsClaude(t) && !t.exited && stStatus(t) !== 'work' && stStatus(t) !== 'needs';
  const key = JSON.stringify([n, points.length, limits, d.tools, d.memoryFiles, d.compactions?.length, idle]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const first = !box.querySelector('.st-cx-jar');
  if (first) {
    box.innerHTML = `<header><b></b><div><span></span><small></small></div></header><div class="st-cx-jar enter" role="img">${Array.from({ length: STC_GRAINS }, (_, i) => `<i style="--d:${Math.round((i / STC_COLS) * 62 + ((i * 7919) % 97) * 1.6)}ms;--h:${60 + ((i * 31) % 90)}px"></i>`).join('')}</div><div class="st-cx-line"></div><div class="st-cx-parts"></div><div class="st-cx-foot"></div>`;
    // (Once they have fallen, a grain only fades in and out.)
    setTimeout(() => box.querySelector('.st-cx-jar')?.classList.remove('enter'), 1500);
  }
  box._cx = { n, points, line, grains };
  [...box.querySelectorAll('.st-cx-jar i')].forEach((g, i) => { g.dataset.k = grains[i] || ''; g.style.setProperty('--c', color[grains[i]] || ''); });
  box.querySelector('.st-cx-jar').setAttribute('aria-label', rows.map((p) => `${w.parts[p.key]} ${pct(p.tokens)}`).join(', '));
  const squeezed = d.compactions?.length || 0;
  box.querySelector('.st-cx-line').innerHTML = line ? `<h3>${esc(w.grew)}${squeezed ? `<small>${esc(w.squeezed(squeezed))}</small>` : ''}</h3><div class="st-cx-chart"><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="M0,40L${line.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join('L')}L100,40Z"/><path class="line" d="M${line.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join('L')}"/></svg><i class="st-cx-at" hidden></i><input type="range" min="0" max="${points.length - 1}" value="${points.length - 1}" step="1" aria-label="${esc(w.grew)}"></div>` : '';
  box.querySelector('.st-cx-parts').innerHTML = rows.map((p, i) => { const inside = stcInside(p.key, d), on = STC.open === p.key; return `<div class="st-cx-part${on ? ' open' : ''}" data-k="${p.key}" style="--c:${p.color};--i:${i}"><button type="button" data-cxpart="${p.key}" aria-expanded="${on}"><i></i><span>${esc(w.parts[p.key])}</span><small>${esc(ciK(p.tokens))}</small><b>${pct(p.tokens)}</b></button><div class="st-cx-in"><div>${inside}</div></div></div>`; }).join('')
    + `<div class="st-cx-part free"><div><i></i><span>${esc(w.free)}</span><small>${esc(ciK(Math.max(0, n.size - n.used)))}</small><b>${pct(Math.max(0, n.size - n.used))}</b></div></div>`;
  box.querySelector('.st-cx-foot').innerHTML = `${limits ? `<h3>${esc(w.limits)}</h3>${limits}` : ''}<div class="st-cx-acts">${idle ? `<button type="button" class="st-btn" data-cxdo="compact">${esc(w.compact)}</button>` : ''}<button type="button" class="st-link-btn" data-cxdo="wb">${esc(w.wb)}</button></div><p>${esc(w.about4)}</p>`;
  stcAt(box, -1);
  if (first) stcCount(box.querySelector('header b'), n.pct);
}
// The percent runs up while the grains fall.
function stcCount(el, to) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = performance.now(), end = el.textContent;
  const step = (now) => {
    const p = Math.min(1, (now - from) / 900);
    if (!el.isConnected || el.dataset.held) return;
    el.textContent = p < 1 ? `${Math.round(to * (1 - (1 - p) ** 3))}%` : end;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// The vessel at a point of the line; -1: now.
function stcAt(box, i) {
  const { n, points, line, grains } = box._cx, w = stcw(), p = i >= 0 && i < points.length - 1 ? points[i] : null;
  const used = p ? p.tokens : n.used, full = p ? Math.round((used / n.used) * grains.length) : grains.length;
  box.querySelectorAll('.st-cx-jar i').forEach((g, x) => g.classList.toggle('off', x >= full));
  const head = box.querySelector('header');
  if (p) head.querySelector('b').dataset.held = '1'; else delete head.querySelector('b').dataset.held;
  head.querySelector('b').textContent = `${Math.round(p ? (used / n.size) * 100 : n.pct)}%`;
  head.querySelector('span').textContent = `${w.of(ciK(used), ciK(n.size))} ${w.tokens}`;
  head.querySelector('small').textContent = p ? w.then(stcTime(p.ts)) : w.now;
  const mark = box.querySelector('.st-cx-at');
  if (mark) { mark.hidden = !p; if (p) { mark.style.left = `${line[i].x}%`; mark.style.top = `${(line[i].y / 40) * 100}%`; } }
}

function stcBuild(el) {
  const body = $('#st-pbody', el);
  const boxOf = (e) => e.target.closest?.('.st-cx');
  const light = (box, key) => { const jar = box.querySelector('.st-cx-jar'); if (!jar) return; jar.classList.toggle('lit', !!key); jar.querySelectorAll('i').forEach((g) => g.classList.toggle('on', !!key && g.dataset.k === key)); };
  body.addEventListener('pointerover', (e) => { const box = boxOf(e); if (box) light(box, e.target.closest('.st-cx-part[data-k]')?.dataset.k || e.target.closest('.st-cx-jar i')?.dataset.k || ''); });
  body.addEventListener('pointerout', (e) => { const box = boxOf(e); if (box && !box.contains(e.relatedTarget)) light(box, ''); });
  body.addEventListener('focusin', (e) => { const box = boxOf(e); if (box) light(box, e.target.closest('.st-cx-part[data-k]')?.dataset.k || ''); });
  // Along the line: with the pointer over it, or the arrow keys.
  body.addEventListener('pointermove', (e) => {
    const box = boxOf(e), chart = e.target.closest?.('.st-cx-chart');
    if (!box?._cx?.line || !chart) return;
    const r = chart.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 100;
    const i = box._cx.line.reduce((best, p, at, all) => (Math.abs(p.x - x) < Math.abs(all[best].x - x) ? at : best), 0);
    chart.querySelector('input').value = i;
    stcAt(box, i);
  });
  body.addEventListener('pointerout', (e) => { const box = boxOf(e), chart = e.target.closest?.('.st-cx-chart'); if (box?._cx && chart && !chart.contains(e.relatedTarget)) { chart.querySelector('input').value = box._cx.points.length - 1; stcAt(box, -1); } });
  body.addEventListener('input', (e) => { const box = boxOf(e); if (box?._cx && e.target.type === 'range') stcAt(box, Number(e.target.value)); });
  body.addEventListener('click', (e) => {
    const box = boxOf(e);
    if (!box) return;
    const part = e.target.closest('[data-cxpart]')?.dataset.cxpart || e.target.closest('.st-cx-jar i')?.dataset.k;
    if (part) {
      STC.open = STC.open === part ? '' : part;
      for (const x of box.querySelectorAll('.st-cx-part[data-k]')) { const on = x.dataset.k === STC.open; x.classList.toggle('open', on); x.querySelector('button').setAttribute('aria-expanded', String(on)); }
      return;
    }
    const act = e.target.closest('[data-cxdo]')?.dataset.cxdo, t = stCurrent();
    if (act === 'compact' && t) stSend(t, '/compact');
    if (act === 'wb' && t) { CI.termId = t.id; stShow('workbench'); if (typeof openPanel === 'function') openPanel('insights'); }
  });
}
// «Context N%» with its ring, before what is left of the limit.
function stcButton(pct) {
  const p = Math.round(pct);
  return `<button type="button" class="st-cx-btn${p >= 90 ? ' bad' : p >= 70 ? ' warn' : ''}" data-cxopen title="${esc(stcw().open)}"><i style="--p:${Math.min(100, p)}"></i>${esc(stlw().ctx(p))}</button>`;
}

// ---------------------------------------------------------------- «+»

function stAddMenu(btn) {
  const was = $('#st-add-menu');
  if (was) { was.remove(); return; }
  const w = stcw(), input = $('#st-input'), t = stCurrent(), site = !!t && !!(stTask(t).site || stTask(t).resultOpened);
  const row = (what, mark, name, off = '') => `<button type="button" role="menuitem" data-add="${what}"${off ? ' disabled' : ''}>${mark}<span>${esc(name)}${off ? `<small>${esc(off)}</small>` : ''}</span></button>`;
  const menu = document.createElement('div');
  menu.id = 'st-add-menu';
  menu.className = 'st-tmenu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', w.add);
  menu.innerHTML = row('file', icon('file', 14), w.file) + row('mention', '<b class="st-add-ch">@</b>', w.mention) + row('command', '<b class="st-add-ch">/</b>', w.command, input.value.trim() ? w.empty : '') + row('point', `<b class="st-add-ch">${stCursorIcon()}</b>`, w.point, site ? '' : w.noSite);
  ST.el.appendChild(menu);
  const b = btn.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, b.left))}px`;
  menu.style.top = `${Math.max(8, b.top - menu.offsetHeight - 6)}px`;
  btn.setAttribute('aria-expanded', 'true');
  const close = () => { menu.remove(); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!e.target.closest('#st-add-menu, #st-attach')) close(); };
  document.addEventListener('pointerdown', away, true);
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...menu.querySelectorAll('button:not(:disabled)')];
    all[(all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus();
  });
  menu.addEventListener('click', (e) => {
    const what = e.target.closest('[data-add]')?.dataset.add;
    if (!what) return;
    close();
    if (what === 'file') { $('#st-attach-files').click(); return; }
    if (what === 'point') { stPoint(true); return; }
    // Typed in, as by hand: its list opens by itself.
    input.focus({ preventScroll: true });
    if (what === 'command') input.select();
    const before = input.value.slice(0, input.selectionStart);
    document.execCommand('insertText', false, what === 'command' ? '/' : `${before && !/\s$/.test(before) ? ' ' : ''}@`);
  });
  menu.querySelector('button').focus();
}
