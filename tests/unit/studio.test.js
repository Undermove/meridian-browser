// Studio's transcript reader and its plain words (src/renderer/dev/studio-transcript.js,
// studio-words.js): no browser needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const ST = require('../../src/renderer/dev/studio-transcript.js');
const W = require('../../src/renderer/dev/studio-words.js');

const ROOT = '/Users/d/Brand';
const line = (o) => JSON.stringify(o);
const user = (uuid, content, extra = {}) => line({ type: 'user', uuid, sessionId: 's1', timestamp: '2026-11-26T10:00:00Z', message: { role: 'user', content }, ...extra });
const asst = (uuid, content) => line({ type: 'assistant', uuid, sessionId: 's1', timestamp: '2026-11-26T10:00:05Z', message: { role: 'assistant', content } });

test('a turn: the prompt, Claude\'s text and its steps in order, each step done when its result comes', () => {
  const m = ST.newModel();
  const text = [
    user('u1', 'Перекрась сайт под бренд'),
    asst('a1', [{ type: 'text', text: 'Сначала посмотрю сайт.' }, { type: 'tool_use', id: 'x1', name: 'mcp__meridian__open_tab', input: { url: 'https://www.example.org/' } }]),
    asst('a2', [{ type: 'tool_use', id: 'x2', name: 'mcp__meridian__screenshot', input: {} }]),
    user('r1', [{ type: 'tool_result', tool_use_id: 'x1', content: 'ok' }]),
    user('r2', [{ type: 'tool_result', tool_use_id: 'x2', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] }]),
  ].join('\n') + '\n';
  assert.equal(ST.feed(m, text, { root: ROOT }), true);
  assert.equal(m.turns.length, 1);
  assert.equal(m.turns[0].prompt, 'Перекрась сайт под бренд');
  assert.deepEqual(m.turns[0].items.map((i) => i.type), ['text', 'steps']);
  const steps = m.turns[0].items[1].steps;
  assert.deepEqual(steps.map((s) => s.state), ['ok', 'ok']);
  assert.equal(m.shots.length, 1);
  assert.match(m.shots[0].src, /^data:image\/png;base64,AAAA$/);
  assert.deepEqual(ST.sitesOf(m), ['https://www.example.org/']);
});

test('only files the task created or changed count (in the folder or not); read ones and refused ones don\'t', () => {
  const m = ST.newModel();
  ST.feed(m, [
    user('u1', 'go'),
    asst('a1', [
      { type: 'tool_use', id: 'r', name: 'Read', input: { file_path: `${ROOT}/brief.md` } },
      { type: 'tool_use', id: 'w', name: 'Write', input: { file_path: `${ROOT}/Черновики/palette.png` } },
      { type: 'tool_use', id: 'e', name: 'Edit', input: { file_path: `${ROOT}/Черновики/notes.md` } },
      { type: 'tool_use', id: 'o', name: 'Write', input: { file_path: '/etc/hosts' } },
      { type: 'tool_use', id: 'd', name: 'Edit', input: { file_path: `${ROOT}/../x.md` } },
    ]),
    user('r1', [
      { type: 'tool_result', tool_use_id: 'r', content: 'brief' },
      { type: 'tool_result', tool_use_id: 'w', content: 'ok' },
      { type: 'tool_result', tool_use_id: 'e', content: 'The user doesn\'t want to proceed with this tool use.', is_error: true },
      { type: 'tool_result', tool_use_id: 'o', content: 'ok' },
      { type: 'tool_result', tool_use_id: 'd', content: 'ok' },
    ]),
  ].join('\n') + '\n', { root: ROOT });
  assert.deepEqual([...m.files.keys()], ['Черновики/palette.png', '/etc/hosts', `${ROOT}/../x.md`]);
  assert.equal(m.files.get('Черновики/palette.png').created, true);
  assert.equal(m.files.get('Черновики/palette.png').image, true);
  assert.equal(m.files.get('Черновики/palette.png').outside, false);
  // Outside the folder: a card, no text preview (and «..» never counts as inside).
  assert.equal(m.files.get('/etc/hosts').outside, true);
  assert.equal(m.files.get(`${ROOT}/../x.md`).outside, true);
  const steps = m.turns[0].items[0].steps;
  assert.equal(steps.find((s) => s.id === 'e').state, 'denied');
});

test('on Windows a file in the folder counts as inside: C:\\…, either slash, any case; its name has git\'s /', () => {
  const R = 'C:\\Users\\d\\alpha';
  assert.equal(ST.inside('C:\\Users\\d\\alpha\\src\\game.js', R), 'src/game.js');
  assert.equal(ST.inside('c:/users/d/Alpha/game.js', R), 'game.js');
  assert.equal(ST.inside('C:\\Users\\d\\alpha\\', R), '');
  assert.equal(ST.inside('C:\\Users\\d\\alphabet\\x.js', R), '');
  assert.equal(ST.inside('C:\\Users\\d\\alpha\\..\\x.js', R), '');
  assert.equal(ST.inside('D:\\alpha\\x.js', R), '');
  // macOS and Linux names keep their case.
  assert.equal(ST.inside('/Users/d/brand/x.md', ROOT), '');
});

test('a Windows path in a step, a question or a permission card shows the file\'s name, not C:\\…', () => {
  assert.equal(W.stepWords('Read', { file_path: 'C:\\Users\\d\\beta\\game.js' }, 'en')[1], 'Looked at game.js');
  assert.equal(W.askWords('Edit', 'C:\\Users\\d\\Brand\\colors.css', 'en')[0], 'Allow: change colors.css?');
  assert.match(W.permWords('Write', 'C:\\Users\\d\\Brand\\compare.html', 'en').title, /compare\.html/);
  assert.doesNotMatch(W.permWords('Write', 'C:\\Users\\d\\Brand\\compare.html', 'en').title, /Users/);
});

test('commands, hook notes, meta lines, sidechains, broken and repeated lines are not the person\'s words', () => {
  const m = ST.newModel();
  ST.feed(m, [
    user('c1', '<command-name>/clear</command-name>'),
    user('c2', 'Caveat: The messages below were generated by the user while running local commands.'),
    user('c3', 'secret', { isMeta: true }),
    user('c4', 'helper prompt', { isSidechain: true }),
    user('c5', 'This session is being continued from a previous conversation…', { isCompactSummary: true }),
    user('c6', '<task-notification>\n<task-id>b1</task-id>\n</task-notification>'),
    user('c7', '<system-reminder>\nonly for the model\n</system-reminder>'),
    '{"broken',
    user('u1', '<system-reminder>\nfor the model\n</system-reminder>\nСделай отчёт'),
    user('u1', 'Сделай отчёт'),
  ].join('\n') + '\n', { root: ROOT });
  assert.deepEqual(m.turns.map((t) => t.prompt), ['Сделай отчёт']);
});

test('the plan: step i of n and what is being done now', () => {
  const m = ST.newModel();
  ST.feed(m, [user('u1', 'go'), asst('a1', [{ type: 'tool_use', id: 't', name: 'TodoWrite', input: { todos: [
    { content: 'Палитра', activeForm: 'Подбираю палитру', status: 'completed' },
    { content: 'Применить', activeForm: 'Применяю — круг 2', status: 'in_progress' },
    { content: 'Заметки', activeForm: 'Пишу заметки', status: 'pending' },
  ] } }])].join('\n') + '\n', { root: ROOT });
  assert.deepEqual(ST.planProgress(m.plan), { index: 2, total: 3, now: 'Применяю — круг 2', done: 1 });
});

test('steps and questions in plain words, without tool names or jargon', () => {
  const jargon = /\b(MCP|CLI|token|terminal|tool|Bash|git)\b/i;
  for (const lang of ['ru', 'en']) {
    const words = [
      W.stepWords('mcp__meridian__set_boost', {}, lang), W.stepWords('Read', { file_path: '/a/b.md' }, lang),
      W.stepWords('Bash', { command: 'npm test' }, lang), W.stepWords('mcp__figma__get_code', {}, lang),
      W.stepWords('Glob', {}, lang), W.stepWords('SomethingNew', {}, lang),
    ];
    for (const [ic, done, doing] of words) {
      assert.ok(ic && done && doing);
      assert.doesNotMatch(done, jargon);
    }
    for (const tool of ['Edit', 'Write', 'Bash', 'mcp__meridian__set_boost', 'mcp__figma__x', 'WebFetch', 'Other']) {
      const [title] = W.askWords(tool, '/Users/d/Brand/colors.css', lang);
      assert.match(title, /\?$/);
      assert.doesNotMatch(title, jargon);
    }
  }
  assert.equal(W.askWords('Edit', '/Users/d/Brand/colors.css', 'ru')[0], 'Разрешить: изменить colors.css?');
  assert.equal(W.askWords('Write', '/Users/d/Brand/compare.html', 'ru')[0], 'Разрешить: создать файл compare.html?');
  assert.equal(W.askWords('Write', '/Users/d/Brand/compare.html', 'en')[0], 'Allow: create the file compare.html?');
  assert.match(W.askWords('Bash', 'npm test', 'ru')[0], /^Разрешить: выполнить команду «npm test»\?$/);
  assert.equal(W.stepWords('Bash', { description: 'Run the checks' }, 'en')[1], 'Run the checks');
  assert.equal(W.stepWords('mcp__meridian__navigate', { url: 'https://www.example.org/x' }, 'ru')[1], 'Открыл сайт example.org');
});

test('every word exists in both languages', () => {
  const ru = Object.keys(W.T.ru).sort(), en = Object.keys(W.T.en).sort();
  assert.deepEqual(ru, en);
});

test('a page file the task wrote is a page; the links of its last answer are the result', () => {
  const m = ST.newModel();
  ST.feed(m, [
    user('u1', 'Сделай тестовый сайт'),
    asst('a1', [{ type: 'tool_use', id: 'w', name: 'Write', input: { file_path: '/tmp/x/test-site.html' } }]),
    user('r1', [{ type: 'tool_result', tool_use_id: 'w', content: 'ok' }]),
    asst('a2', [{ type: 'text', text: 'Готово: https://claude.ai/artifact/VCvkLRUxXq8QhMUVPmVLFW.\nЛокально: http://localhost:3000/ и (javascript:alert(1)), ftp://x' }]),
  ].join('\n') + '\n', { root: ROOT });
  const f = m.files.get('/tmp/x/test-site.html');
  assert.equal(f.page, true);
  assert.equal(f.outside, true);
  assert.deepEqual(ST.linksOf(m), ['https://claude.ai/artifact/VCvkLRUxXq8QhMUVPmVLFW', 'http://localhost:3000/']);
});

test('every tool has plain words: never "Did a step"', () => {
  for (const lang of ['ru', 'en']) {
    for (const tool of ['Artifact', 'Skill', 'ToolSearch', 'BashOutput', 'TaskCreate', 'Bash', 'Unknown', 'mcp__claude_ai_Slack__send', 'mcp__other__x']) {
      const [, done, doing] = W.stepWords(tool, { command: 'npm test' }, lang);
      assert.doesNotMatch(done + doing, /Did a step|Сделал шаг/);
    }
  }
  assert.equal(W.stepWords('Artifact', {}, 'ru')[1], 'Опубликовал страницу');
  assert.equal(W.stepWords('Write', { file_path: '/a/b/site.html' }, 'ru')[1], 'Создал файл site.html');
  assert.equal(W.stepWords('Bash', { command: 'npm run build' }, 'ru')[1], 'Запустил npm');
  assert.equal(W.stepWords('Bash', { command: 'weird-tool --x' }, 'ru')[1], 'Выполнил команду');
  assert.equal(W.stepWords('Unknown', {}, 'ru')[1], 'Работал над задачей');
  assert.match(W.stepDetail('Bash', { command: 'npm run build' }), /^Bash · npm run build$/);
});

// A huge session: what Studio reads when it opens one (the C++ side gives it the last 2 MB) parses
// fast, and older pages go in front without losing anything.
function bigTranscript(turns) {
  const lines = [];
  for (let i = 0; i < turns; i++) {
    lines.push(user(`p${i}`, `Задача номер ${i}: поправь кнопку и проверь`));
    lines.push(asst(`a${i}`, [{ type: 'text', text: 'Смотрю.' }, { type: 'tool_use', id: `t${i}`, name: 'Read', input: { file_path: `${ROOT}/f${i}.md` } }]));
    lines.push(user(`r${i}`, [{ type: 'tool_result', tool_use_id: `t${i}`, content: 'x'.repeat(300) }]));
    lines.push(asst(`b${i}`, [{ type: 'text', text: 'Готово, поменял цвет кнопки на фирменный и проверил на узком экране.' }]));
  }
  return lines.join('\n') + '\n';
}

test('a 2 MB tail of a 5000-turn session parses in well under 300 ms; older pages go in front', () => {
  const text = bigTranscript(5000);
  const tailStart = text.indexOf('\n', text.length - 2 * 1024 * 1024) + 1;
  const tail = text.slice(tailStart), head = text.slice(0, tailStart);
  const t0 = performance.now();
  const m = ST.newModel();
  ST.feed(m, tail, { root: ROOT });
  const ms = performance.now() - t0;
  assert.ok(ms < 300, `parsed the tail in ${ms.toFixed(0)} ms`);
  assert.ok(m.turns.length > 1000 && m.turns.length < 5000);
  const older = ST.newModel();
  ST.feed(older, head, { root: ROOT });
  ST.prepend(m, older);
  assert.equal(m.turns.filter((t) => t.prompt).length, 5000);
  assert.equal(m.turns[0].prompt, 'Задача номер 0: поправь кнопку и проверь');
});

test('pictures read from disk or pasted are not the task\'s snapshots; a screenshot tool\'s are', () => {
  const m = ST.newModel();
  const img = [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }];
  ST.feed(m, [
    user('u1', [{ type: 'text', text: 'вот скрин' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'BBBB' } }]),
    asst('a1', [{ type: 'tool_use', id: 'r', name: 'Read', input: { file_path: '/Users/d/Desktop/old.png' } }, { type: 'tool_use', id: 's', name: 'mcp__meridian__screenshot', input: {} }]),
    user('r1', [{ type: 'tool_result', tool_use_id: 'r', content: img }, { type: 'tool_result', tool_use_id: 's', content: img }]),
  ].join('\n') + '\n', { root: ROOT });
  assert.equal(m.shots.length, 1);
  assert.equal(m.files.size, 0);
});

test('times read as people say them', () => {
  assert.equal(W.T.ru.ago(0), 'только что');
  assert.equal(W.T.ru.ago(5), '5 мин назад');
  assert.equal(W.T.ru.ago(180), '3 ч назад');
  assert.equal(W.T.ru.ago(60 * 24), 'вчера');
  assert.equal(W.T.ru.ago(60 * 177), '7 дней назад'); // not «177 h»
  assert.equal(W.T.ru.ago(60 * 24 * 7), '7 дней назад');
  assert.equal(W.T.ru.ago(60 * 24 * 22), '22 дня назад');
  assert.equal(W.T.en.ago(60 * 24 * 7), '7 days ago');
});

test('a question Claude asks: its text in the step, its options for the card, even from cut JSON', () => {
  const input = { questions: [{ question: 'Какие две картинки сравнить?', header: 'Картинки', multiSelect: false,
    options: [{ label: 'Старый и новый логотип', description: 'Рядом, в одном размере' }, { label: 'Две версии баннера' }] }] };
  assert.equal(W.stepWords('AskUserQuestion', input, 'ru')[1], 'Спросил: Какие две картинки сравнить?');
  assert.equal(W.stepWords('AskUserQuestion', input, 'en')[1], 'Asked: Какие две картинки сравнить?');
  assert.equal(W.stepWords('AskUserQuestion', {}, 'en')[1], 'Asked a question');
  const qs = W.questionsOf(JSON.stringify(input));
  assert.equal(qs.length, 1);
  assert.deepEqual(qs[0].options.map((o) => o.label), ['Старый и новый логотип', 'Две версии баннера']);
  assert.equal(qs[0].options[1].description, '');
  assert.deepEqual(W.questionsOf(JSON.stringify(input).slice(0, 40)), []);
  assert.deepEqual(W.questionsOf({ questions: [{ nope: 1 }] }), []);
  for (const lang of ['ru', 'en']) {
    const t = W.T[lang];
    for (const k of ['qAsks', 'qOwn', 'qSend', 'qAnswered']) assert.ok(t[k], `${lang}.${k}`);
  }
});

test('permission cards say what, why, what stays safe and why Studio asks — for every kind, in both languages', () => {
  const p = W.permWords('Write', '/Users/d/Studio/Two pictures/compare.html', 'ru', 'Сделаю страницу, чтобы сравнить картинки рядом.');
  assert.equal(p.title, 'Claude хочет создать файл compare.html');
  assert.equal(p.why, 'Зачем: сделаю страницу, чтобы сравнить картинки рядом.');
  assert.match(p.safe, /ничего за её пределами/);
  assert.equal(p.kind, 'create');
  const jargon = /\b(MCP|CLI|tool|Bash|stdin|token)\b/i;
  for (const lang of ['ru', 'en']) {
    for (const [tool, sum] of [['Write', '/a/b.html'], ['Edit', '/a/c.css'], ['Bash', 'npm test'], ['WebFetch', 'https://www.example.org/x'], ['mcp__meridian__set_boost', ''], ['mcp__meridian__click', ''], ['mcp__figma__get_code', ''], ['Read', '/x/y.md'], ['SomethingNew', 'x']]) {
      const q = W.permWords(tool, sum, lang, '');
      assert.ok(q.title && q.whyAsk && q.icon && q.kind, `${lang} ${tool}`);
      assert.doesNotMatch(`${q.title} ${q.safe} ${q.whyAsk}`, jargon, `${lang} ${tool}`);
      assert.equal(q.why, '');
    }
    const t = W.T[lang];
    for (const k of ['allowOnce', 'allowTask', 'whyAsk', 'trustFailed', 'tasksSplitter']) assert.ok(t[k], `${lang}.${k}`);
  }
  assert.equal(W.taskName('Сделай две картинки. И ещё что-нибудь'), 'Сделай две картинки.');
  assert.ok(W.taskName('x '.repeat(80)).length <= 48);
});

test('words for Studio itself: a site to open beside it; the rest is for Claude', () => {
  const it = (t, l = 'ru') => W.intent(t, l);
  assert.equal(it('открой википедию').site.id, 'wiki');
  assert.match(it('открой википедию').site.url, /ru\.wikipedia\.org/);
  assert.match(it('open Wikipedia', 'en').site.url, /en\.wikipedia\.org/);
  assert.equal(it('открой example.com').site.url, 'https://example.com');
  // Claude's: a change, a brief, a long message that happens to name a site.
  assert.equal(it('сделай кнопку синей'), null);
  assert.equal(it('сделай Википедию в стиле YouTube'), null);
  assert.equal(it('проверь контраст'), null);
  assert.equal(it('Открой фигму, накидай в ней простой дизайн приложения в стиле минимализма с заказом в одну кнопку'), null);
  assert.equal(it('открой википедию и найди статью про кофе'), null);
  // «Открой мою Figma»: Figma beside Studio.
  assert.match(it('Открой мою Figma').site.url, /^https:\/\/www\.figma\.com\//);
  assert.match(it('открой фигму').site.url, /figma\.com/);
  assert.equal(it(`Открой ${'очень длинное описание задачи '.repeat(8)}`), null);
});

test('the dock has every word in both languages', () => {
  assert.deepEqual(Object.keys(W.T.en.dock).sort(), Object.keys(W.T.ru.dock).sort());
});

test('beside Studio: the places the task works in — Claude\'s tabs, its Figma file, the app it runs; not pages it only read', () => {
  const m = ST.newModel();
  ST.feed(m, [
    user('p1', 'Сделай из макета в Figma рабочее приложение'),
    asst('b1', [{ type: 'tool_use', id: 'w1', name: 'WebFetch', input: { url: 'https://docs.example.com/' } }]),
    user('q1', [{ type: 'tool_result', tool_use_id: 'w1', content: 'docs' }]),
    asst('b2', [{ type: 'tool_use', id: 'f1', name: 'mcp__plugin_figma_figma__get_design_context', input: { fileKey: 'AbC123xyz', nodeId: '1:2' } }]),
    user('q2', [{ type: 'tool_result', tool_use_id: 'f1', content: 'design' }]),
    asst('b3', [{ type: 'tool_use', id: 'h1', name: 'Bash', input: { command: 'npm run dev' } }]),
    user('q3', [{ type: 'tool_result', tool_use_id: 'h1', content: '  VITE v5  ready\n  ➜  Local:   http://localhost:5173/\n' }]),
  ].join('\n') + '\n', { root: ROOT });
  assert.deepEqual(ST.sitesOf(m), ['https://www.figma.com/design/AbC123xyz/', 'http://localhost:5173/']);
  assert.equal(ST.placeIn('mcp__figma__create_new_file', 'Created: https://www.figma.com/design/Zx9/Order-in-one-tap?node-id=0-1'), 'https://www.figma.com/design/Zx9/Order-in-one-tap?node-id=0-1');
  assert.equal(ST.placeIn('Bash', 'Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ...'), 'http://localhost:8000/');
  assert.equal(ST.placeIn('Read', 'http://localhost:3000/'), '');
  // A server Claude checked with curl is the app too.
  const m2 = ST.newModel();
  ST.feed(m2, [user('p2', 'запусти'), asst('c1', [{ type: 'tool_use', id: 'k1', name: 'Bash', input: { command: 'sleep 2 && curl -s http://localhost:4173/ | head -5' } }]),
    user('k1r', [{ type: 'tool_result', tool_use_id: 'k1', content: '<!doctype html>' }])].join('\n') + '\n', { root: ROOT });
  assert.deepEqual(ST.sitesOf(m2), ['http://localhost:4173/']);
});

test('live status and the result cards have their words in both languages', () => {
  for (const part of ['live', 'place', 'viewer']) assert.deepEqual(Object.keys(W.T.en[part]).sort(), Object.keys(W.T.ru[part]).sort(), part);
  assert.equal(W.T.ru.live.secs(75), '1 мин 15 с');
  assert.equal(W.T.en.live.secs(9), '9 s');
});

test('item 14: every mode the button can name is in its menu, in both languages (the models: studio_files.test.js); the transcript says which model answered', () => {
  for (const lang of ['ru', 'en']) {
    const cc = W.T[lang].cc;
    // The button can say any of cc.modes: each has its hint in the menu (no «Auto» that matches nothing).
    assert.deepEqual(Object.keys(cc.modeHints).sort(), Object.keys(cc.modes).sort(), lang);
  }
  const m = ST.newModel();
  ST.feed(m, [user('u9', 'привет'), line({ type: 'assistant', uuid: 'a9', sessionId: 's1', timestamp: '2026-11-26T10:00:05Z', message: { role: 'assistant', model: 'claude-sonnet-4-5-20250929', content: [{ type: 'text', text: 'Привет' }] } })].join('\n') + '\n', { root: ROOT });
  assert.match(m.llm, /sonnet/);
});

test('a browser step says what it did and where, never a bare «step in the browser»', () => {
  assert.equal(W.stepWords('mcp__meridian__open_tab', { url: 'https://www.figma.com/file/x' }, 'ru')[1], 'Открыл сайт figma.com');
  assert.equal(W.stepWords('mcp__meridian__open_tab', { url: 'https://www.figma.com/' }, 'en')[1], 'Opened figma.com');
  assert.equal(W.stepWords('mcp__meridian__activate_tab', {}, 'ru')[1], 'Переключил вкладку');
  assert.equal(W.stepWords('mcp__meridian__press_key', { key: 'Enter' }, 'en')[1], 'Pressed Enter');
  assert.equal(W.stepWords('mcp__meridian__some_new_tool', { url: 'https://figma.com/' }, 'ru')[1], 'Браузер: some new tool · figma.com');
  for (const name of ['activate_tab', 'close_tab', 'hover', 'press_key', 'history_nav', 'run_javascript', 'some_new_tool']) {
    for (const lang of ['ru', 'en']) assert.doesNotMatch(W.stepWords(`mcp__meridian__${name}`, {}, lang)[1], /шаг в браузере|step in the browser/);
  }
  assert.doesNotMatch(W.askWords('mcp__meridian__activate_tab', '', 'en')[0], /^Allow: a step in the browser\?$/);
});

test('«Было / Стало» needs an explicit pair: named snapshots or an edit between them; two screens are not one', () => {
  const s = (at, label = '') => ({ at, label, src: 'x' });
  assert.equal(ST.beforeAfter([s(1), s(2)], 0), null, 'home and cart of a prototype');
  assert.equal(ST.beforeAfter([s(1)], 5), null);
  const named = [s(1, 'before.png'), s(2, 'menu'), s(3, 'после правки'), s(4, 'cart')];
  assert.deepEqual(ST.beforeAfter(named, 0), { before: named[0], after: named[2] });
  const ru = [s(1, 'было'), s(2, 'стало')];
  assert.deepEqual(ST.beforeAfter(ru, 0), { before: ru[0], after: ru[1] });
  // «добавить» / «before-ish» words don't count; the label must say it.
  assert.equal(ST.beforeAfter([s(1, 'добавить'), s(2, 'beforehand')], 0), null);
  const edit = [s(1), s(2), s(6), s(7)];
  assert.deepEqual(ST.beforeAfter(edit, 5), { before: edit[1], after: edit[3] });
  assert.equal(ST.beforeAfter([s(6), s(7)], 5), null, 'nothing from before the edit');
});

test('a snapshot keeps the name Claude gave it (for before/after)', () => {
  const m = ST.newModel();
  ST.feed(m, [
    user('u1', 'go'),
    asst('a1', [{ type: 'tool_use', id: 'x', name: 'mcp__meridian__screenshot', input: { name: 'before' } }]),
    user('r1', [{ type: 'tool_result', tool_use_id: 'x', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] }]),
  ].join('\n') + '\n', { root: ROOT });
  assert.equal(m.shots[0].label, 'before');
});

test('a plan is kept as a document: asked, sent back with notes, accepted; the step is never a failed one', () => {
  const m = ST.newModel();
  const plan = (id, text) => asst(`a${id}`, [{ type: 'tool_use', id, name: 'ExitPlanMode', input: { plan: text, planFilePath: '/p.md' } }]);
  const back = (id, content, is_error) => user(`r${id}`, [{ type: 'tool_result', tool_use_id: id, content, is_error }]);
  ST.feed(m, [user('u1', 'go'), plan('p1', '# Discount\n\nOne')].join('\n') + '\n', { root: ROOT });
  assert.deepEqual([m.planDoc.id, m.planDoc.state, m.planDoc.text], ['p1', 'asked', '# Discount\n\nOne']);
  ST.feed(m, back('p1', 'Notes on the plan', true) + '\n', { root: ROOT });
  assert.equal(m.planDoc.state, 'notes');
  assert.equal(m.turns[0].items.flatMap((i) => i.steps || [])[0].state, 'ok');
  ST.feed(m, [plan('p2', '# Discount\n\nTwo'), back('p2', 'User has approved your plan', false)].join('\n') + '\n', { root: ROOT });
  assert.deepEqual([m.planDoc.id, m.planDoc.state], ['p2', 'ok']);
});

test('a plan in the parts a note can be left on', () => {
  const text = '# Plan\n\n## Add a **discount**\n\n1. First\n   - inner\n2) Second\n\n---\n```js\na();\n\nb();\n```\n| a | b |\n|---|---|\n| 1 | 2 |\nEnd';
  const b = ST.planBlocks(text);
  assert.deepEqual(b.map((x) => x.text), ['# Plan', '## Add a **discount**', 'First', 'inner', 'Second', '```js\na();\n\nb();\n```', '| a | b |\n|---|---|\n| 1 | 2 |', 'End']);
  assert.deepEqual(b.filter((x) => x.mark).map((x) => [x.mark, x.depth]), [['1.', 0], ['•', 1], ['2)', 0]]);
  assert.equal(ST.planTitle(text), 'Add a discount');
  assert.equal(ST.planTitle('# Plan\n\nJust `do` it.'), 'Just do it.');
  assert.equal(ST.planTitle(''), '');
  assert.equal(ST.planBlocks('```\nnever closed').length, 1);
});

test('a turn in short: its answer, not every remark on the way', () => {
  const say = (text, reply) => ({ type: 'text', text, ...(reply ? { reply: true } : {}) });
  const did = (...tools) => ({ type: 'steps', steps: tools.map((tool) => ({ tool, state: 'ok' })) });
  const of = (items, running) => ST.outline({ items }, running);
  const long = 'x'.repeat(300);
  assert.deepEqual(of([say('Looking'), did('Read'), say('Fixing'), did('Edit'), say('Done')]), { answer: [4], also: [] });
  assert.deepEqual(of([did('Read'), say('Done'), say('And one more thing')]).answer, [1, 2]);
  assert.deepEqual(of([did('Read'), say('Done'), did('TodoWrite')]).answer, [1], 'ticking the plan is not work');
  assert.deepEqual(of([say('Looking'), did('Read'), say('Fixing'), did('Edit')]).answer, [2], 'stopped on a step: its last words');
  assert.deepEqual(of([did('Read')]), { answer: [], also: [] });
  assert.deepEqual(of([say('Looking'), did('Read'), say('Fixing'), did('Edit')], true), { answer: [2], also: [] });
  // Woken again by a background job: only the last round; the real answer stays over a bare line.
  assert.deepEqual(of([did('Bash'), say(long, true), say('Still building.', true)]), { answer: [2], also: [1] });
  assert.deepEqual(of([did('Bash'), say(long, true), did('Bash'), say(long, true)]), { answer: [3], also: [] });
  assert.deepEqual(of([did('Bash'), say('short', true), did('Bash'), say('Done', true)]).also, []);
  // What a question was asked with.
  assert.deepEqual(of([did('Read'), say('Two ways to do it'), did('AskUserQuestion'), did('Edit'), say(long)]), { answer: [4], also: [1] });
  assert.equal(ST.workSteps({ items: [did('Read', 'TodoWrite'), did('Edit')] }).length, 2);
});

test('what was said to the person is told from remarks on the way; the filler for no answer is not shown', () => {
  const m = ST.newModel();
  const a = (uuid, text, stop_reason, model = 'claude-opus-5-6') => JSON.stringify({ type: 'assistant', uuid, message: { role: 'assistant', model, stop_reason, content: [{ type: 'text', text }] } });
  ST.feed(m, [JSON.stringify({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Go' } }), a('1', 'Looking', 'tool_use'), a('2', 'Done', 'end_turn'), a('3', 'No response requested.', 'stop_sequence', '<synthetic>')].join('\n'));
  assert.deepEqual(m.turns[0].items.map((x) => [x.text, !!x.reply]), [['Looking', false], ['Done', true]]);
});
