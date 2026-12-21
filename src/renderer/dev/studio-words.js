/* Meridian Studio — its words, in Russian and English, and what each of Claude Code's steps is
 * called in plain words (no tool names, commands or paths unless the person opens the details).
 * Pure: node tests require it.
 */
(function (root) {
  'use strict';

  const T = {
    ru: {
      studio: 'Студия', workbench: 'Workbench', tasks: 'Задачи', newTask: 'Новая задача',
      placeholder: 'Напишите, что сделать…', send: 'Отправить', stop: 'Остановить',
      claude: 'Claude', you: 'Вы', minutes: (n) => (n < 1 ? 'только что' : n < 60 ? `${n} мин` : `${Math.floor(n / 60)} ч`),
      ago: (n) => {
        if (n < 1) return 'только что';
        if (n < 60) return `${n} мин назад`;
        const h = Math.floor(n / 60);
        if (h < 24) return `${h} ч назад`;
        const d = Math.floor(h / 24);
        if (d === 1) return 'вчера';
        const w = d % 10 === 1 && d % 100 !== 11 ? 'день' : [2, 3, 4].includes(d % 10) && ![12, 13, 14].includes(d % 100) ? 'дня' : 'дней';
        return `${d} ${w} назад`;
      },
      earlier: 'Показать раньше', allFiles: (n) => `Показать все (${n})`,
      homeFailed: 'Не получилось создать папку для задач', retry: 'Попробовать ещё раз',
      ownFiles: 'Работать с моими файлами…', ownChange: 'Другая папка…', backHome: 'Вернуться в Meridian Studio',
      ownTitle: 'Работать с вашими файлами', ownHint: 'Выберите папку с файлами. Claude будет работать с копиями файлов из этой папки, оригиналы не тронет.', ownPick: 'Выбрать папку',
      inFolder: (n) => `Папка «${n}»`, reveal: 'Показать в {finder}', more: 'Ещё',
      emptyTitle: 'Что сделаем?', helloTitle: 'С чего <em>начнём?</em>', emptyHint: 'Опишите своими словами. Claude покажет каждый шаг и спросит, прежде чем что-то менять.',
      roles: { designer: 'Дизайнер:', manager: 'Менеджер:', developer: 'Разработчику:', everyday: 'Можно так:' },
      // The first-run tour (on the person's own site).
      tour: {
        name: 'Знакомство со Студией', ask: 'Проведите меня по Студии', start: 'Проведите меня по Студии',
        offer: 'Хотите, я покажу, что умеет Студия? Это около трёх минут — на живом сайте, все кнопки нажимаете вы.',
        show: 'Показать', later: 'Потом', laterToast: 'Экскурсию можно начать позже: подсказка «Проведите меня по Студии» под полем ввода',
        pick: 'Покажу Студию на живом сайте — около трёх минут. Все кнопки нажимаете вы, я подсвечиваю, какую. <b>На каком сайте пробуем?</b> Выберите ниже, вставьте адрес в поле или напишите в чат.',
        wiki: 'Википедия', addr: 'Адрес сайта', go: 'Открыть', urlCoach: 'Или вставьте адрес сюда', badSite: 'Нужен адрес сайта, например wikipedia.org',
        hint: 'Или словами в чат:', skip: 'Пропустить', next: 'Дальше', finish: 'Закончить',
        here: (h) => `Рядом — ${h}.`,
        point: 'Теперь главное: <b>«Ткни и скажи»</b>. Нажмите эту кнопку, кликните на сайте по любому элементу — заголовку, карточке, кнопке — и скажите, что поменять, или выберите готовое: Крупнее, Круглее, Другой цвет, Убрать. Как заказчику, без промптов.',
        pointW: 'сделай заголовок крупнее', pointOn: 'Наведите мышь на сайт — элемент подсветится. Кликните по нему',
        pointSaid: 'Claude взялся за этот элемент. Прежде чем что-то поменять, он спросит разрешения — карточка появится здесь, в чате. Поменяется только этот элемент.',
        wipeW: 'покажи, как было',
        wipe: 'Сравним: нажмите <b>«Было / Стало»</b> — сайт покажется таким, каким был до Студии. Ещё раз — вернутся правки. Любую правку отменяет кнопка со стрелкой.',
        kit: 'Начнём с <b>инструментов дизайнера</b>: контраст, система цветов и шрифтов, лупа, телефон. Работают на любом сайте и без ИИ. Нажмите <b>«Инструменты»</b>.',
        contrastW: 'проверь контраст',
        contrastBad: (n) => `Нашёл ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'текст, который' : 'текстов, которые'} трудно прочитать: на сайте они отмечены красным, наведите на метку — увидите цифры. Подсказка: удерживайте {OPT} и наведите курсор — увидите цвет и шрифт любого элемента.`,
        contrastOk: 'Контраст проверен: здесь все тексты читаются, красных меток нет. На сайтах с бледным текстом появятся метки. Подсказка: удерживайте {OPT} и наведите курсор — увидите цвет и шрифт любого элемента.',
        contrastMaybe: 'Красные метки на сайте — тексты, которые трудно прочитать; наведите на метку — увидите цифры. Нет меток — значит, всё читается. Подсказка: удерживайте {OPT} и наведите курсор — увидите цвет и шрифт любого элемента.',
        brand: 'Теперь — <b>забрать бренд</b>. Нажмите <b>«Система»</b>: соберу все цвета и шрифты сайта. Потом «Сохранить как бренд» — и Claude будет делать правки в этих цветах.',
        brandW: 'забери бренд с этого сайта',
        brandSaved: 'Бренд сохранён — он на вкладке <b>«Бренд»</b> над чатом. Дальше Claude правит в этих цветах и шрифтах.',
        done: 'Готово. Что попробуем дальше?',
        endOff: 'Это всё основное. Здесь, в Студии, инструменты работают всегда. В обычных вкладках инструменты дизайнера у вас выключены: включите их в Настройках, строка «Designer tools». Потом {SX} открывает их на любом сайте, а с зажатой {OPT} — лупа.',
        endFigma: 'Это всё основное. И дальше — <b>Claude может открыть вашу Figma рядом</b> и работать прямо в ваших файлах: напишите «Открой мою Figma, накидай экран…». Инструменты есть и в обычных вкладках: лупа справа в адресной строке ({SX}).',
        tries: [['Открой мою Figma', 'Открой мою Figma'], ['Сделай сайт теплее', 'Сделай сайт теплее'], ['Тёмная версия', 'Сделай тёмную версию сайта'], ['Проверь контраст', 'Проверь контраст']],
      },
      dock: {
        tools: 'Инструменты', toolsTitle: 'Инструменты дизайнера: контраст, система, лупа, телефон · {SX}', ba: 'Было / Стало', baTitle: 'Показать сайт, каким он был, — и обратно',
        inTab: 'Открыть во вкладке', close: 'Убрать сайт', contrast: 'Контраст', system: 'Система', lens: 'Лупа', phone: 'Телефон', saveBrand: 'Сохранить как бренд',
        toolFailed: 'Инструменты не ответили — обновите страницу сайта и попробуйте ещё раз',
        closeTitle: 'Убрать сайт рядом. Вернуть — кнопкой «Инструменты» над полем ввода или {DK}',
        unfold: 'Инструменты ▸', unfoldTitle: 'Вернуть сайт рядом и инструменты · {DK}',
        phoneOriginal: 'На телефоне — тот же сайт, что рядом.',
        needSite: 'Сначала откройте сайт рядом: напишите, какой, например «открой Википедию».',
      },
      // Claude Code's own controls, as buttons (its keys and menus driven in its terminal).
      // Who works: the agent (and Claude Code's model). The agents' names are filled in (studio-agents.js).
      who: {
        title: 'Кто работает над задачей', more: 'Ещё…', own: 'модель — как настроено в нём самом',
        signIn: 'нужно войти — откроется окно агента', newTaskHint: 'начнёт новую задачу',
        newTask: (n) => `Новая задача — ${n}`, install: 'установить — откроется Workbench',
        note: 'Модель у агентов кроме Claude Code — из их собственных настроек. Задача, начатая с одним агентом, продолжается с ним.',
        screenNote: 'Ответ — как на экране агента: свой журнал он на этом компьютере не ведёт.',
      },
      cc: {
        edit: 'Изменить', editTitle: 'Вернуться к этому сообщению и изменить его',
        editQ: 'Вернуться к этому сообщению?', editWhat: 'Всё, что Claude сделал после него, отменится: шаги, ответы и изменения файлов.',
        editGo: 'Вернуться и изменить', editCancel: 'Отмена', editBusy: 'Возвращаю…',
        edited: (n) => `Вернулись к сообщению: отменено ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'шаг' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'шага' : 'шагов'} и изменения файлов. Поправьте текст и отправьте.`,
        editFailed: 'Не получилось вернуться — Claude Code не открыл свой список сообщений. Попробуйте, когда он закончит.',
        modes: { ask: 'Спрашивает', edits: 'Правит сам', plan: 'Сначала план', auto: 'Авто' },
        modeHints: { ask: 'спрашивает перед каждым изменением', edits: 'меняет файлы задачи без вопросов, остальное спрашивает', plan: 'сначала план, ничего не меняет, пока вы не согласитесь', auto: 'сам решает, о чём спросить' },
        models: { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' },
        modelHints: { opus: 'самая сильная, расходует лимит быстрее', sonnet: 'быстрая и умная — по умолчанию на Pro', haiku: 'самая быстрая для простых правок' },
        modelTitle: 'Модель Claude в этой задаче', modelLater: 'Сменю модель, когда Claude закончит',
        screenAskTitle: 'Claude ждёт вашего ответа', screenAllow: 'Разрешить', screenDeny: 'Запретить', screenTerm: 'Показать терминал',
        answerFirst: 'Сначала ответьте Claude на вопрос выше — сообщение подождёт в поле.',
        modeTitle: 'Как Claude работает в этой задаче',
        attach: (paths) => `Картинки к задаче (прочитай их):\n${paths.map((x) => `- ${x}`).join('\n')}`, attached: (n) => `картинка: ${n}`, attachNo: 'Это не картинка: можно положить PNG, JPG, GIF или WebP.', unattach: 'Убрать',
      },
      // «Попробуйте»: one-click demos on the empty table. `ai` ones spend the person's AI (said honestly).
      demos: {
        kicker: 'Попробуйте', title: 'Один клик, и вы увидите, что умеет Студия',
        lead: 'Примеры идут на сайте, который вы выберете. Ваши файлы не трогаем.',
        exSite: 'Сайт для примеров', exAddr: 'Другой адрес', exGo: 'Открыть', exBad: 'Нужен адрес сайта, например apple.com', exNeed: 'Сначала выберите сайт для примеров — он над карточками.',
        tools: 'Инструменты', again: 'Ещё раз', all: 'Все примеры', noAi: 'без AI', ai: 'Claude',
        failed: 'Пример не запустился. Попробуйте ещё раз.', phoneFailed: 'Телефон не открылся. Обновите страницу сайта и попробуйте ещё раз.', siteSlow: 'Сайт ещё открывается…',
        list: [
          { id: 'point', label: 'Ткни и скажи', meta: '20 секунд', ai: true },
          { id: 'system', label: 'Забрать систему сайта', meta: 'сразу' },
          { id: 'lens', label: 'Лупа и контраст', meta: 'сразу' },
          { id: 'shot', label: 'Снимок как баг', meta: 'сразу' },
          { id: 'phone', label: 'Посмотреть на телефоне', meta: 'сайт, что рядом, в рамке телефона' },
        ],
        point: {
          name: 'Ткни и скажи · пример',
          says: 'Ткните на сайте рядом в любой элемент — например, в заголовок — и скажите «крупнее». Claude поменяет только его и сначала спросит разрешения.',
        },
        keysOff: 'В обычных вкладках эти инструменты включаются в Настройках › Designer tools.',
        system: { says: 'Пробегаю сайт и собираю его систему: цвета, шрифты, радиусы. Без AI, за пару секунд.', after: 'Система — на странице справа. Копируйте как CSS, Tailwind или токены, добавляйте цвета в бренд.', keys: 'На любом сайте: {SX}, потом G.' },
        lens: { says: 'Контраст всей страницы: красное не проходит AA. Наведите на элемент — увидите цифры.', after: 'Лупа: зажмите {OPT} над любым элементом — настоящие пиксели, цвет, шрифт и отступы.', keys: 'На любом сайте: {SX}, потом C — контраст; {OPT} — лупа.' },
        shot: { says: 'Снимок карточки с адресом, размером и браузером — сразу готов для Slack, Jira или Linear.', after: 'Напишите, что не так, и отправьте как баг — синей кнопкой. Наведите на другой блок — рамка прилипнет к нему.', keys: 'На любом сайте: {SX}, потом S. Или правый клик → «Снимок элемента».' },
        phone: { says: 'Та же страница — в рамке телефона, рядом. Правите — видно оба размера.', after: 'Переключайте iPhone, Pixel и iPad, тёмную тему и медленную сеть в панели телефона.', keys: 'На любом сайте: {SX}, потом P.' },
      },
      // Starters: each one complete, with what it needs asked inline and a result you see.
      // need: 'site' (an open tab or an address) | 'text' (a few words) | '' (runs at once).
      starters: {
        designer: [
          { id: 'restyle', label: 'Перекрась сайт под наш бренд', need: 'site', ask: 'Какой сайт перекрасить?',
            prompt: (v) => `Перекрась сайт ${v} под наш бренд. Открой его в браузере (он уже открыт рядом со Studio), сделай скриншот «до». Возьми цвета и шрифты из brand.json в этой папке; если его нет — возьми основной цвет из логотипа сайта и собери из него спокойную палитру. Перекрась через Boost этого сайта (set_boost, только CSS), сделай скриншот «после». В конце в 2–3 строках скажи, что поменял.` },
          { id: 'board', label: 'Собери референсы в доску', need: 'text', ask: 'О чём доска?', placeholder: 'например: книжные магазины в скандинавском стиле',
            prompt: (v) => `Собери доску референсов на тему «${v}». Найди в интернете 9–12 хороших примеров (сайты, интерьеры, упаковка — что подходит теме). Сделай в папке «Черновики» файл board.html: сетка карточек — картинка (по прямой ссылке на изображение), короткая подпись, чем пример хорош, и ссылка на источник; светлый фон, аккуратная типографика. Ничего не публикуй. В конце одной строкой скажи, что получилось.` },
          { id: 'audit', label: 'Найди несостыковки на странице', need: 'site', ask: 'Какую страницу проверить?',
            prompt: (v) => `Проверь страницу ${v} (она открыта рядом со Studio) на несостыковки дизайна: разные оттенки одного цвета, разные шрифты и размеры у одинаковых элементов, разные отступы и скругления у похожих блоков, кнопки разного вида. Каждую найденную отметь на странице пином: [[pin: <CSS-селектор> | <что не так, коротко>]] — не больше 12. Ничего не меняй. В конце дай список по важности.` },
        ],
        manager: [
          { id: 'report', label: 'Сделай отчёт по задачам за неделю', need: 'text', ask: 'Откуда взять задачи?', placeholder: 'ссылка на доску или пара слов',
            prompt: (v) => `Сделай отчёт за неделю по задачам: ${v}. Сделай в папке «Черновики» файл report.html: что сделано, что в работе, что мешает, на одну страницу, без жаргона. Ничего никуда не отправляй.` },
          { id: 'compare', label: 'Сравни два документа', need: 'text', ask: 'Какие два документа?', placeholder: 'ссылки или названия файлов',
            prompt: (v) => `Сравни два документа: ${v}. Сделай в папке «Черновики» файл compare.html: они рядом, различия подсвечены, сверху — короткий итог, что поменялось.` },
          { id: 'agenda', label: 'Подготовь повестку встречи', need: 'text', ask: 'О чём встреча?', placeholder: 'тема и кто будет',
            prompt: (v) => `Подготовь повестку встречи: ${v}. Сделай в папке «Черновики» файл agenda.html: цель, пункты со временем, кто что готовит, решения, которые нужно принять.` },
        ],
        developer: [
          { id: 'bug', label: 'Найди и почини баг на странице', need: 'site', ask: 'На какой странице?',
            prompt: (v) => `На странице ${v} (она открыта рядом со Studio) найди, что сломано: ошибки в консоли, то, что не работает или съехало. Покажи пином [[pin: <селектор> | <что не так>]] и предложи исправление; если это наш проект в этой папке — поправь копию в «Черновиках».` },
          { id: 'explain', label: 'Объясни, как устроен этот проект', need: '',
            prompt: () => 'Объясни простыми словами, как устроен проект в этой папке. Сделай в папке «Черновики» файл overview.html: из чего он состоит, как части связаны (схема), откуда начать читать.' },
        ],
        everyday: [
          { id: 'read', label: 'Сделай сайт удобнее для чтения', need: 'site', ask: 'Какой сайт?',
            prompt: (v) => `Сделай сайт ${v} удобнее для чтения через Boost (только CSS): крупнее текст, спокойнее фон, шире межстрочный, убери отвлекающее. Скриншоты до и после.` },
          { id: 'notes', label: 'Собери заметки из этих страниц', need: 'site', ask: 'Из какой страницы?',
            prompt: (v) => `Собери главное со страницы ${v} в заметку: сделай в папке «Черновики» файл notes.html — суть в 5–7 пунктах, цитаты со ссылками.` },
        ],
      },
      starterGo: 'Начать', starterOther: 'Другой адрес…', starterNoTabs: 'Откройте сайт во вкладке или вставьте адрес', starterCancel: 'Отмена',
      chips: {
        designer: ['Перекрась сайт под наш бренд', 'Собери референсы в доску', 'Найди несостыковки на странице'],
        manager: ['Сделай отчёт по задачам за неделю', 'Сравни два документа', 'Подготовь повестку встречи'],
        developer: ['Найди и почини баг на странице', 'Объясни, как устроен этот проект'],
        everyday: ['Сделай сайт удобнее для чтения', 'Собери заметки из этих страниц'],
      },
      allow: 'Разрешить', once: 'Только в этот раз', no: 'Нет', allowed: 'Разрешено', denied: 'Не разрешено',
      answerInWorkbench: 'Ответить можно в Workbench', openWorkbench: 'Открыть Workbench',
      inTab: 'Во вкладке', trustFailed: 'Не получилось ответить на вопрос о папке — ответьте в Workbench',
      allowOnce: 'Разрешить', allowTask: 'Разрешить всегда для этой задачи', allowTaskAdds: '«Разрешить всегда для этой задачи» добавит правила:', whyAsk: 'Почему спрашиваем?',
      qAsks: 'Claude спрашивает', qOwn: 'Своими словами — в Workbench', qSend: 'Ответить', qAnswered: 'Ответ',
      filesTitle: 'Файлы по ходу работы', created: 'новый', changed: 'изменён', shot: 'скриншот', shots: 'Снимки', shotBefore: 'Было', shotAfter: 'Стало', wipeHint: 'было ← шторка → стало',
      siteBar: 'Результат', showSite: 'Показать живой сайт рядом', siteShow: 'Показать сайт', siteHide: 'Скрыть сайт', siteRight: (h) => `${h} открыт справа`, lastShot: 'последний снимок', boostUndo: 'Boost · можно отменить', boostUndone: 'Вернули как было',
      before: 'До', after: 'После', undo: 'Отменить', undoTitle: 'Вернуть сайт как был до задачи',
      place: {
        app: 'Приложение запущено', appFile: 'Приложение готово', open: 'Открыть', liveBeside: 'работает справа', phone: 'В рамке телефона', full: 'На всю ширину',
        figma: 'Claude работает в файле Figma', figmaOpen: 'Открыть в Figma', besideHint: 'Справа появится то, с чем работает задача: Figma, сайт или ваше приложение.',
      },
      viewer: {
        shot: 'Снимок экрана, который сделал Claude', notes: 'Заметки Claude', picture: 'Картинка, которую сделал Claude', file: 'Файл, который написал Claude',
        notesLine: (n) => `Claude записал заметки: что сделано · ${n}`, reveal: 'Показать в {finder}', copy: 'Скопировать', copied: 'Скопировано', close: 'Закрыть', showPage: 'Открыть рядом',
      },
      live: { starting: 'Запускаю Claude…', thinking: 'Думает над ответом', after: (x) => `Думает после шага: ${x}`, secs: (n) => (n < 60 ? `${n} с` : `${Math.floor(n / 60)} мин ${n % 60} с`),
        stuckTitle: 'Claude пока не ответил', stuckText: 'Сообщение не дошло или Claude Code ждёт чего-то в терминале.', stuckRetry: 'Отправить ещё раз', stuckTerm: 'Показать терминал' },
      working: 'Работаю…', waiting: 'Ждёт вас', done: 'Готово', idle: 'Готово',
      busy: 'Claude ещё работает — отправлю, когда закончит.', queued: 'В очереди',
      startedInWorkbench: 'Начато в Workbench: здесь Claude правит файлы сразу, без черновиков.',
      showPage: 'Открыть рядом', pageAlongside: 'Открыта рядом со Студией — меняется вместе с задачей.', outsideFolder: 'Этот файл лежит вне папки задачи: показать его здесь не получится.',
      splitter: 'Ширина чата', tasksSplitter: 'Ширина списка задач', splitterHint: 'Потяните, чтобы изменить ширину; двойной щелчок — как было', taskView: 'Задача',
      step: (i, n) => `шаг ${i} из ${n}`, noFiles: 'Здесь появятся файлы, которые Claude создаст или поменяет.',
      resultEmpty: 'Здесь будет результат: сайт, картинки и документы, которые получатся.',
      openFile: 'Показать в папке', taskFallback: 'Без названия', notStarted: 'Не удалось запустить Claude',
      details: 'Подробнее', consent: 'Задачи выполняет Claude от Anthropic: то, что вы пишете, и файлы, которые он смотрит, уходят в Anthropic.',
      consentOk: 'Понятно, начать',
      point: 'Ткни и скажи', pointTitle: 'Покажите на странице, что поменять: скажите словами или поправьте руками', pointNoSite: 'Сначала откройте сайт рядом',
      tasksShow: 'Список задач', rename: 'Переименовать', deleteTask: 'Удалить', undoDelete: 'Отменить',
      renameHint: 'Нажмите, чтобы переименовать', pastTasks: 'Прошлые задачи', pastNone: 'Прошлых задач пока нет', pastOpen: 'Открыть снова',
      dot: { needs: 'Ждёт вашего ответа', work: 'Claude работает', done: 'Готово — вы ещё не смотрели' },
      deleted: (n) => `Задача «${n}» удалена`,
      handChip: (n, h) => `Правки руками: ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'элемент' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'элемента' : 'элементов'}${h ? ` на ${h}` : ''}`,
      aboutChip: (n, h) => `Показано на странице: ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'элемент' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'элемента' : 'элементов'}${h ? ` · ${h}` : ''}`,
      anElement: 'элемент',
      brandClear: 'Очистить', brandCleared: (n) => `Бренд ${n} очищен`, brandReplaceQ: (a, b) => `Сейчас бренд — ${a}. Заменить его цветами и шрифтами ${b}?`, brandReplace: 'Заменить', brandKeep: 'Оставить как есть',
      pointChip: 'Показать на странице', pickTitle: 'Выбрать элемент на странице — сообщение будет про него', unpick: 'Убрать выбор',
      pinYes: (n, t) => `Да, сделай то, что ты предложил в пине ${n}: ${t}`, andMore: (n) => `и ещё ${n}`,
      handTitle: 'Вы поправили руками:', handNext: 'Claude узнает об этом со следующим сообщением.',
      handPrompt: (host, lines) => `Я поправил руками на странице ${host}. Это уже в Boost сайта (тот же, что показывает get_boost), в блоке между «/* Studio · hand edits */» и «/* /Studio · hand edits */». Сохраняй этот блок как есть: свои правила добавляй после него, не перезаписывай:\n${lines}`,
      sayPrompt: (host, list, text) => `На странице ${host} я показал на:\n${list}\n\n${text}\n\nМеняй только это (через Boost на этом сайте), остальное не трогай.`,
      brand: 'Бренд', fromSite: 'с сайта', readOnly: 'только смотрю', palette: 'Палитра', fonts: 'Шрифты', fontSample: 'Свежий кофе', headings: 'заголовки', bodyText: 'текст', remove: 'Убрать',
      brandNone: 'Бренд ещё не задан', brandNoneHint: 'Студия будет красить только цветами бренда и замечать, что на сайте из него выбивается.',
      brandFromSite: (h) => `Взять цвета и шрифты с ${h}`, brandNeedSite: 'Сначала откройте сайт в задаче', brandRetake: 'Взять заново с сайта', brandNoColors: 'На странице не нашлось цветов',
      brandCheck: 'Проверить сайт по бренду', brandAllGood: 'Всё на странице — в цветах бренда.',
      driftTitle: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'цвет' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'цвета' : 'цветов'} на сайте не из бренда — заменить?`,
      driftFix: 'Заменить все', driftWhere: 'Показать где', driftKeep: 'Оставить',
      figmaOff: 'не подключена', figmaOn: 'подключена', figmaNotRunning: 'не подключена — Figma не отвечает', figmaOpen: 'Открыть Figma',
      figmaLinkHint: 'Вставьте ссылку на файл с цветами и шрифтами (Styles / Variables)',
      siteAddress: 'Адрес сайта', takeFromSite: 'Забрать с сайта', siteBad: 'Нужен адрес сайта, например wikipedia.org', figmaConnect: 'Подключить Figma', figmaLink: 'Ссылка на файл бренда в Figma', figmaTake: 'Взять бренд',
      figmaHow: 'Откройте Figma на этом компьютере и один раз включите: меню Figma → Настройки → Dev Mode MCP Server. Студия только читает макеты.',
      figmaBadLink: 'Нужна ссылка вида https://www.figma.com/…',
      figmaPrompt: (l) => `Возьми бренд из Figma (только читай, ничего в Figma не меняй): ${l}\nНайди цвета и шрифты бренда (переменные и стили) и запиши их в brand.json в этой папке так: {"source":"figma","name":"<название>","colors":[{"name":"<имя>","value":"#RRGGBB"}],"fonts":[{"family":"<шрифт>","use":"head" или "text"}]}. Коротко скажи, что нашёл.`,
      cards: 'Карточки', chat: 'Чат', allTasks: 'Все задачи', all: 'Все', inWork: 'В работе', look: 'Посмотреть',
      handoff: 'Передать разработчику', handoffHint: 'Соберу описание и изменения, чтобы передать разработчику — ничего не отправлю без вашего «да»', ownWords: 'Или своими словами…',
      taskCount: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'задача' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'задачи' : 'задач'}`,
      needsCount: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'ждёт' : 'ждут'} вас`, filesCount: (n) => `Файлов: ${n}`,
      handoffPrompt: 'Подготовь это для разработчиков: в папке «Черновики» собери handoff.md — что поменяли и зачем, скриншоты до и после, точные цвета, шрифты и отступы, и какие файлы сайта это затронет. Если это сайт в git-репозитории — подготовь ветку с правками и черновик pull request, но ничего не отправляй и не публикуй без моего «да». Пиши без жаргона.',
      whoTitle: 'Кто вы?', whoLead: 'Выберите героя — Meridian подстроится под вашу работу. Поменять можно в любой момент.', skip: 'Пропустить',
      whoNote: 'Догадка — по приложениям на этом компьютере. Никуда не отправляется.', whoChange: 'Студия и Workbench всегда в один клик — выбор решает, что открывается первым.',
      guess: 'Похоже на вас', roleChange: 'Кто вы? Поменять роль',
      personas: {
        developer: { name: 'Разработчик', cls: 'Нетраннер', role: 'код и агенты', perks: [['term', 'Код и терминал в Workbench'], ['cursor', 'Агенты водят браузер'], ['grid', 'Все агенты — в Mission Control']], gets: 'Откроется <b>Workbench</b>', cta: 'Я разработчик — дальше' },
        designer: { name: 'Дизайнер', cls: 'Чародейка', role: 'макеты и сайты', perks: [['brush', 'Правки словами на сайте'], ['drop', 'Бренд из Figma не уплывёт'], ['undo', 'Любую правку можно отменить']], gets: 'Откроется <b>Студия</b>', cta: 'Я дизайнер — дальше' },
        manager: { name: 'Менеджер', cls: 'Волшебница', role: 'задачи и отчёты', perks: [['doc', 'Отчёт из задач на глазах'], ['shield', 'Наружу — только после «да»'], ['split', 'Работа и личное — раздельно']], gets: 'Откроется <b>Студия</b>', cta: 'Я менеджер — дальше' },
        everyday: { name: 'Просто пользуюсь', cls: 'Путешественник', role: 'сайты и почта', perks: [['tabs', 'Вкладки сами в порядке'], ['search', 'Поиск по открытым вкладкам'], ['spark', 'AI — только по просьбе']], gets: 'Откроется <b>Студия</b>, без лишнего', cta: 'Просто пользуюсь — дальше' },
      },
      trustTitle: 'Разрешить Claude работать в этой папке?', trustDetail: (n) => `Claude будет смотреть файлы в папке ${n} и спрашивать, прежде чем что-то поменять.`,
    },
    en: {
      studio: 'Studio', workbench: 'Workbench', tasks: 'Tasks', newTask: 'New task',
      placeholder: 'Say what to do…', send: 'Send', stop: 'Stop',
      claude: 'Claude', you: 'You', minutes: (n) => (n < 1 ? 'just now' : n < 60 ? `${n} min` : `${Math.floor(n / 60)} h`),
      ago: (n) => {
        if (n < 1) return 'just now';
        if (n < 60) return `${n} min ago`;
        const h = Math.floor(n / 60);
        if (h < 24) return `${h} h ago`;
        const d = Math.floor(h / 24);
        return d === 1 ? 'yesterday' : `${d} days ago`;
      },
      earlier: 'Show earlier', allFiles: (n) => `Show all (${n})`,
      homeFailed: 'Couldn’t make a folder for your tasks', retry: 'Try again',
      ownFiles: 'Work with my files…', ownChange: 'Another folder…', backHome: 'Back to Meridian Studio',
      ownTitle: 'Work with your files', ownHint: 'Pick a folder with your files. Claude works on copies of the files in it and leaves the originals as they are.', ownPick: 'Choose a folder',
      inFolder: (n) => `Folder “${n}”`, reveal: 'Show in {finder}', more: 'More',
      emptyTitle: 'What shall we make?', helloTitle: 'Where shall we <em>start?</em>', emptyHint: 'Say it in your own words. Claude shows every step and asks before it changes anything.',
      roles: { designer: 'Designer:', manager: 'Manager:', developer: 'Developer:', everyday: 'Try:' },
      tour: {
        name: 'Studio tour', ask: 'Show me around Studio', start: 'Show me around Studio',
        offer: 'Want me to show what Studio can do? About three minutes, on a live site, and you press every button.',
        show: 'Show me', later: 'Later', laterToast: 'You can take the tour later: the «Show me around Studio» hint under the box',
        pick: 'I’ll show Studio on a live site, about three minutes. You press every button; I highlight which one. <b>Which site shall we try?</b> Pick one below, paste an address into the field or type it in the chat.',
        wiki: 'Wikipedia', addr: 'Site address', go: 'Open', urlCoach: 'Or paste an address here', badSite: 'Needs a site address, like wikipedia.org',
        hint: 'Or in words in the chat:', skip: 'Skip', next: 'Next', finish: 'Finish',
        here: (h) => `${h} is open beside Studio.`,
        point: 'Now the main thing: <b>Point and say</b>. Press it, click any element on the site — a heading, a card, a button — and say what to change, or pick one: Bigger, Rounder, Another colour, Remove. Like a client, no prompts.',
        pointW: 'make the heading bigger', pointOn: 'Move the mouse over the site — an element lights up. Click it',
        pointSaid: 'Claude took on this element. Before changing anything it asks your permission — the card shows up here in the chat. Only this element changes.',
        wipeW: 'show it as it was',
        wipe: 'Let’s compare: press <b>Before / After</b> — the site shows as it was before Studio. Again — the edits come back. The arrow button undoes any edit.',
        kit: 'Let’s start with the <b>designer tools</b>: contrast, the colour and font system, the loupe, the phone. They work on any site, no AI. Press <b>Tools</b>.',
        contrastW: 'check the contrast',
        contrastBad: (n) => `Found ${n} ${n === 1 ? 'text that is' : 'texts that are'} hard to read: they’re marked red on the site; hover a mark to see the numbers. Tip: hold {OPT} and hover to see any element’s colour and font.`,
        contrastOk: 'Contrast checked: every text here is readable, no red marks. Sites with pale text get marks. Tip: hold {OPT} and hover to see any element’s colour and font.',
        contrastMaybe: 'Red marks on the site are texts that are hard to read; hover a mark to see the numbers. No marks means everything reads well. Tip: hold {OPT} and hover to see any element’s colour and font.',
        brand: 'Now — <b>take the brand</b>. Press <b>System</b>: I’ll collect the site’s colours and fonts. Then Save as brand — and Claude makes edits in these colours.',
        brandW: 'take the brand from this site',
        brandSaved: 'Brand saved — it’s on the <b>Brand</b> tab above the chat. From now on Claude edits in these colours and fonts.',
        done: 'Done. What shall we try next?',
        endOff: 'That’s the essentials. Here in Studio the tools always work. In ordinary tabs designer tools are off for you: turn them on in Settings › Designer tools. Then {SX} opens them on any site, and holding {OPT} shows the loupe.',
        endFigma: 'That’s the essentials. Next — <b>Claude can open your Figma beside Studio</b> and work right in your files: write “Open my Figma, sketch a screen…”. The tools are in ordinary tabs too: the loupe on the right of the address bar ({SX}).',
        tries: [['Open my Figma', 'Open my Figma'], ['Make the site warmer', 'Make the site warmer'], ['Dark version', 'Make a dark version of the site'], ['Check contrast', 'Check the contrast']],
      },
      dock: {
        tools: 'Tools', toolsTitle: 'Designer tools: contrast, system, loupe, phone · {SX}', ba: 'Before / After', baTitle: 'Show the site as it was — and back',
        inTab: 'Open in a tab', close: 'Remove the site', contrast: 'Contrast', system: 'System', lens: 'Loupe', phone: 'Phone', saveBrand: 'Save as brand',
        toolFailed: 'The tools didn’t answer — reload the site and try again',
        closeTitle: 'Remove the site beside Studio. Bring it back with «Tools» above the input or {DK}',
        unfold: 'Tools ▸', unfoldTitle: 'Bring back the site beside Studio and its tools · {DK}',
        phoneOriginal: 'The phone shows the same site as beside Studio.',
        needSite: 'Open a site beside Studio first: say which, like “open Wikipedia”.',
      },
      who: {
        title: 'Who works on the task', more: 'More…', own: 'its model as set up in it',
        signIn: 'needs signing in — the agent’s window opens', newTaskHint: 'starts a new task',
        newTask: (n) => `New task — ${n}`, install: 'install — the Workbench opens',
        note: 'Agents other than Claude Code use the model set up in them. A task started with one agent goes on with it.',
        screenNote: 'The answer as the agent’s screen shows it: it keeps no record on this computer.',
      },
      cc: {
        edit: 'Edit', editTitle: 'Go back to this message and change it',
        editQ: 'Go back to this message?', editWhat: 'Everything Claude did after it is undone: steps, answers and file changes.',
        editGo: 'Go back and edit', editCancel: 'Cancel', editBusy: 'Going back…',
        edited: (n) => `Back at that message: ${n} step${n === 1 ? '' : 's'} and the file changes undone. Change the text and send it.`,
        editFailed: 'Couldn’t go back — Claude Code didn’t open its message list. Try again when it’s done.',
        modes: { ask: 'Asks first', edits: 'Edits on its own', plan: 'Plan first', auto: 'Auto' },
        modeHints: { ask: 'asks before every change', edits: 'changes the task’s files without asking, asks for the rest', plan: 'a plan first, changes nothing until you agree', auto: 'decides itself what to ask about' },
        models: { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' },
        modelHints: { opus: 'the strongest, uses the limit faster', sonnet: 'fast and smart — the default on Pro', haiku: 'the fastest, for simple edits' },
        modelTitle: 'Claude’s model in this task', modelLater: 'I’ll switch the model when Claude is done',
        screenAskTitle: 'Claude is waiting for your answer', screenAllow: 'Allow', screenDeny: 'Deny', screenTerm: 'Show the terminal',
        answerFirst: 'Answer Claude’s question above first — your message waits in the box.',
        modeTitle: 'How Claude works in this task',
        attach: (paths) => `Pictures for the task (read them):\n${paths.map((x) => `- ${x}`).join('\n')}`, attached: (n) => `picture: ${n}`, attachNo: 'Not a picture: PNG, JPG, GIF or WebP work.', unattach: 'Remove',
      },
      demos: {
        kicker: 'Try it', title: 'One click, and you’ll see what Studio can do',
        lead: 'The examples run on the site you pick. Your files stay as they are.',
        exSite: 'Site for the examples', exAddr: 'Another address', exGo: 'Open', exBad: 'Needs a site address, like apple.com', exNeed: 'Pick a site for the examples first — it’s above the cards.',
        tools: 'Tools', again: 'Again', all: 'All examples', noAi: 'no AI', ai: 'Claude',
        failed: 'The example didn’t start. Try again.', phoneFailed: 'The phone didn’t open. Reload the site and try again.', siteSlow: 'The site is still opening…',
        list: [
          { id: 'point', label: 'Point and say', meta: '20 seconds', ai: true },
          { id: 'system', label: 'Take the site’s system', meta: 'instant' },
          { id: 'lens', label: 'Loupe and contrast', meta: 'instant' },
          { id: 'shot', label: 'Snapshot as a bug', meta: 'instant' },
          { id: 'phone', label: 'See it on a phone', meta: 'the site beside Studio in a phone frame' },
        ],
        point: {
          name: 'Point and say · example',
          says: 'Point at any element on the site beside Studio — the heading, say — and say “bigger”. Claude changes only that and asks first.',
        },
        keysOff: 'In ordinary tabs, turn these tools on in Settings › Designer tools.',
        system: { says: 'Sweeping the site for its system: colours, fonts, radii. No AI, a couple of seconds.', after: 'The system is on the page on the right. Copy it as CSS, Tailwind or tokens, add colours to the brand.', keys: 'On any site: {SX}, then G.' },
        lens: { says: 'The whole page’s contrast: red fails AA. Hover an element to see the numbers.', after: 'The loupe: hold {OPT} over anything — real pixels, colour, font and spacing.', keys: 'On any site: {SX}, then C for contrast; {OPT} for the loupe.' },
        shot: { says: 'A snapshot of the card with its address, size and browser — ready for Slack, Jira or Linear.', after: 'Say what’s wrong and send it as a bug with the blue button. Hover another block — the frame snaps to it.', keys: 'On any site: {SX}, then S. Or right-click → «Snapshot of element».' },
        phone: { says: 'The same page in a phone frame, beside it. Change it and see both sizes.', after: 'Switch iPhone, Pixel and iPad, dark mode and slow network in the phone’s panel.', keys: 'On any site: {SX}, then P.' },
      },
      starters: {
        designer: [
          { id: 'restyle', label: 'Restyle our site in our brand', need: 'site', ask: 'Which site?',
            prompt: (v) => `Restyle the site ${v} in our brand. Open it in the browser (it's already open next to Studio) and take a "before" screenshot. Take the colours and fonts from brand.json in this folder; if there is none, take the main colour from the site's logo and build a calm palette from it. Restyle it with this site's Boost (set_boost, CSS only) and take an "after" screenshot. Finish with 2–3 lines on what you changed.` },
          { id: 'board', label: 'Collect references into a board', need: 'text', ask: 'What is the board about?', placeholder: 'e.g. Scandinavian-style bookshops',
            prompt: (v) => `Make a reference board about "${v}". Find 9–12 good examples on the web (sites, interiors, packaging — whatever fits). In the Drafts folder write board.html: a grid of cards — a picture (a direct image link), a short line on why it's good, and a link to the source; light background, tidy type. Publish nothing. Finish with one line on what you made.` },
          { id: 'audit', label: 'Find inconsistencies on a page', need: 'site', ask: 'Which page should I check?',
            prompt: (v) => `Check the page ${v} (open next to Studio) for design inconsistencies: different shades of one colour, different fonts and sizes on the same kind of element, different spacing and corner radii on similar blocks, buttons that don't match. Mark each one on the page with a pin: [[pin: <CSS selector> | <what's wrong, briefly>]] — at most 12. Change nothing. Finish with a list by importance.` },
        ],
        manager: [
          { id: 'report', label: 'Write a weekly report from our tasks', need: 'text', ask: 'Where are the tasks?', placeholder: 'a board link or a few words',
            prompt: (v) => `Write this week's report on the tasks: ${v}. In the Drafts folder make report.html: done, in progress, what's in the way — one page, no jargon. Send nothing anywhere.` },
          { id: 'compare', label: 'Compare two documents', need: 'text', ask: 'Which two documents?', placeholder: 'links or file names',
            prompt: (v) => `Compare two documents: ${v}. In the Drafts folder make compare.html: side by side, differences highlighted, a short summary of what changed on top.` },
          { id: 'agenda', label: 'Prepare a meeting agenda', need: 'text', ask: 'What is the meeting about?', placeholder: 'topic and who comes',
            prompt: (v) => `Prepare a meeting agenda: ${v}. In the Drafts folder make agenda.html: the goal, items with times, who prepares what, decisions to take.` },
        ],
        developer: [
          { id: 'bug', label: 'Find and fix a bug on the page', need: 'site', ask: 'On which page?',
            prompt: (v) => `On the page ${v} (open next to Studio) find what's broken: console errors, things that don't work or are misplaced. Pin each one [[pin: <selector> | <what's wrong>]] and suggest a fix; if it's our project in this folder, fix a copy in Drafts.` },
          { id: 'explain', label: 'Explain how this project works', need: '',
            prompt: () => 'Explain in plain words how the project in this folder works. In the Drafts folder make overview.html: what it is made of, how the parts connect (a diagram), where to start reading.' },
        ],
        everyday: [
          { id: 'read', label: 'Make the site easier to read', need: 'site', ask: 'Which site?',
            prompt: (v) => `Make the site ${v} easier to read with a Boost (CSS only): bigger text, calmer background, more line spacing, less distraction. Screenshots before and after.` },
          { id: 'notes', label: 'Collect notes from a page', need: 'site', ask: 'Which page?',
            prompt: (v) => `Collect the main points of the page ${v} into a note: in the Drafts folder make notes.html — the gist in 5–7 points, quotes with links.` },
        ],
      },
      starterGo: 'Start', starterOther: 'Another address…', starterNoTabs: 'Open the site in a tab or paste its address', starterCancel: 'Cancel',
      chips: {
        designer: ['Restyle our site in our brand', 'Collect references into a board', 'Find inconsistencies on a page'],
        manager: ['Write a weekly report from our tasks', 'Compare two documents', 'Prepare a meeting agenda'],
        developer: ['Find and fix a bug on the page', 'Explain how this project works'],
        everyday: ['Make the site easier to read', 'Collect notes from a page'],
      },
      allow: 'Allow', once: 'Just this once', no: 'No', allowed: 'Allowed', denied: 'Not allowed',
      answerInWorkbench: 'This one is answered in the Workbench', openWorkbench: 'Open Workbench',
      inTab: 'In a tab', trustFailed: 'Couldn’t answer the folder question here — answer it in the Workbench',
      allowOnce: 'Allow', allowTask: 'Always allow for this task', allowTaskAdds: '“Always allow for this task” adds these rules:', whyAsk: 'Why are we asking?',
      qAsks: 'Claude asks', qOwn: 'In my own words — Workbench', qSend: 'Answer', qAnswered: 'Answer',
      filesTitle: 'Files from this task', created: 'new', changed: 'changed', shot: 'screenshot', shots: 'Snapshots', shotBefore: 'Before', shotAfter: 'After', wipeHint: 'before ← drag → after',
      siteBar: 'Result', showSite: 'Show the live site alongside', siteShow: 'Show the site', siteHide: 'Hide the site', siteRight: (h) => `${h} is open on the right`, lastShot: 'latest snapshot', boostUndo: 'Boost · can be undone', boostUndone: 'Back as it was',
      before: 'Before', after: 'After', undo: 'Undo', undoTitle: 'Put the site back as it was before the task',
      place: {
        app: 'The app is running', appFile: 'The app is ready', open: 'Open', liveBeside: 'live on the right', phone: 'In a phone frame', full: 'Full width',
        figma: 'Claude is working in a Figma file', figmaOpen: 'Open in Figma', besideHint: 'What the task works on shows up on the right: Figma, a site or your app.',
      },
      viewer: {
        shot: 'A screenshot Claude took', notes: 'Claude’s notes', picture: 'A picture Claude made', file: 'A file Claude wrote',
        notesLine: (n) => `Claude wrote notes on what was done · ${n}`, reveal: 'Show in {finder}', copy: 'Copy', copied: 'Copied', close: 'Close', showPage: 'Open beside',
      },
      live: { starting: 'Starting Claude…', thinking: 'Thinking about the answer', after: (x) => `Thinking after: ${x}`, secs: (n) => (n < 60 ? `${n} s` : `${Math.floor(n / 60)} min ${n % 60} s`),
        stuckTitle: 'Claude hasn’t answered yet', stuckText: 'The message didn’t get through, or Claude Code is waiting for something in the terminal.', stuckRetry: 'Send again', stuckTerm: 'Show the terminal' },
      working: 'Working…', waiting: 'Needs you', done: 'Done', idle: 'Done',
      busy: 'Claude is still working — I’ll send it when it’s done.', queued: 'Queued',
      startedInWorkbench: 'Started in the Workbench: here Claude edits files directly, without drafts.',
      showPage: 'Open alongside', pageAlongside: 'Open next to Studio — it changes along with the task.', outsideFolder: 'This file is outside the task’s folder: it can’t be shown here.',
      splitter: 'Chat width', tasksSplitter: 'Task list width', splitterHint: 'Drag to change the width; double-click to reset', taskView: 'Task',
      step: (i, n) => `step ${i} of ${n}`, noFiles: 'Files Claude creates or changes show up here.',
      resultEmpty: 'The result shows here: the site, pictures and documents it makes.',
      openFile: 'Show in folder', taskFallback: 'Untitled', notStarted: 'Couldn’t start Claude',
      details: 'Details', consent: 'Tasks are done by Claude from Anthropic: what you write and the files it looks at go to Anthropic.',
      consentOk: 'Got it, start',
      point: 'Point and say', pointTitle: 'Show on the page what to change: say it, or change it by hand', pointNoSite: 'Open the site alongside first',
      tasksShow: 'Task list', rename: 'Rename', deleteTask: 'Delete', undoDelete: 'Undo',
      renameHint: 'Click to rename', pastTasks: 'Past tasks', pastNone: 'No past tasks yet', pastOpen: 'Open again',
      dot: { needs: 'Waiting for your answer', work: 'Claude is working', done: 'Done — not looked at yet' },
      deleted: (n) => `Task “${n}” deleted`,
      handChip: (n, h) => `Changed by hand: ${n} ${n === 1 ? 'element' : 'elements'}${h ? ` on ${h}` : ''}`,
      aboutChip: (n, h) => `Pointed at: ${n} ${n === 1 ? 'element' : 'elements'}${h ? ` · ${h}` : ''}`,
      anElement: 'an element',
      brandClear: 'Clear', brandCleared: (n) => `Brand ${n} cleared`, brandReplaceQ: (a, b) => `The brand now is ${a}. Replace it with the colours and fonts of ${b}?`, brandReplace: 'Replace', brandKeep: 'Keep it',
      pointChip: 'Show on the page', pickTitle: 'Pick an element on the page — your message will be about it', unpick: 'Clear the pick',
      pinYes: (n, t) => `Yes, do what you suggested in pin ${n}: ${t}`, andMore: (n) => `and ${n} more`,
      handTitle: 'You changed by hand:', handNext: 'Claude hears about it with the next message.',
      handPrompt: (host, lines) => `I changed these by hand on ${host}. They are already in the site's Boost (the one get_boost shows), in the block between "/* Studio · hand edits */" and "/* /Studio · hand edits */". Keep that block as it is: add your rules after it, never overwrite it:\n${lines}`,
      sayPrompt: (host, list, text) => `On ${host} I pointed at:\n${list}\n\n${text}\n\nChange only that (through a Boost on this site), leave the rest.`,
      brand: 'Brand', fromSite: 'from the site', readOnly: 'read only', palette: 'Palette', fonts: 'Fonts', fontSample: 'Fresh ideas', headings: 'headings', bodyText: 'text', remove: 'Remove',
      brandNone: 'No brand yet', brandNoneHint: 'Studio paints only with the brand’s colours and notices what on the site falls out of it.',
      brandFromSite: (h) => `Take colours and fonts from ${h}`, brandNeedSite: 'Open the site in a task first', brandRetake: 'Take again from the site', brandNoColors: 'No colours found on the page',
      brandCheck: 'Check the site against the brand', brandAllGood: 'Everything on the page is in brand colours.',
      driftTitle: (n) => `${n} colour${n === 1 ? '' : 's'} on the site ${n === 1 ? 'isn’t' : 'aren’t'} from the brand — replace?`,
      driftFix: 'Replace all', driftWhere: 'Show where', driftKeep: 'Keep',
      figmaOff: 'not connected', figmaOn: 'connected', figmaNotRunning: 'not connected — Figma isn’t answering', figmaOpen: 'Open Figma',
      figmaLinkHint: 'Paste a link to the file with the colours and fonts (Styles / Variables)',
      siteAddress: 'Site address', takeFromSite: 'Take from the site', siteBad: 'It needs a site address, like wikipedia.org', figmaConnect: 'Connect Figma', figmaLink: 'Link to the brand file in Figma', figmaTake: 'Take the brand',
      figmaHow: 'Open Figma on this computer and switch on, once: Figma menu → Preferences → Dev Mode MCP Server. Studio only reads designs.',
      figmaBadLink: 'It needs a link like https://www.figma.com/…',
      figmaPrompt: (l) => `Take the brand from Figma (read only, change nothing in Figma): ${l}\nFind the brand colours and fonts (variables and styles) and write them to brand.json in this folder as: {"source":"figma","name":"<name>","colors":[{"name":"<name>","value":"#RRGGBB"}],"fonts":[{"family":"<font>","use":"head" or "text"}]}. Say briefly what you found.`,
      cards: 'Cards', chat: 'Chat', allTasks: 'All tasks', all: 'All', inWork: 'Working', look: 'Look',
      handoff: 'Hand over to a developer', handoffHint: 'I’ll put together a description and the changes for a developer — nothing goes out without your yes', ownWords: 'Or in your own words…',
      taskCount: (n) => `${n} task${n === 1 ? '' : 's'}`,
      needsCount: (n) => `${n} need${n === 1 ? 's' : ''} you`, filesCount: (n) => `Files: ${n}`,
      handoffPrompt: 'Get this ready for the developers: in the Drafts folder write handoff.md — what changed and why, before and after screenshots, the exact colours, fonts and spacing, and which files of the site it touches. If the site is a git repository, prepare a branch with the changes and a draft pull request, but send or publish nothing without my yes. No jargon.',
      whoTitle: 'Who are you?', whoLead: 'Pick a hero — Meridian fits itself to your work. Change it any time.', skip: 'Skip',
      whoNote: 'The guess comes from the apps on this computer. Nothing is sent anywhere.', whoChange: 'Studio and the Workbench are always a click apart — this decides which opens first.',
      guess: 'Looks like you', roleChange: 'Who are you? Change the role',
      personas: {
        developer: { name: 'Developer', cls: 'Netrunner', role: 'code and agents', perks: [['term', 'Code and terminal in the Workbench'], ['cursor', 'Agents drive the browser'], ['grid', 'Every agent in Mission Control']], gets: 'Opens the <b>Workbench</b>', cta: 'I’m a developer — next' },
        designer: { name: 'Designer', cls: 'Enchantress', role: 'mockups and sites', perks: [['brush', 'Change the site in words'], ['drop', 'The Figma brand stays put'], ['undo', 'Every change can be undone']], gets: 'Opens <b>Studio</b>', cta: 'I’m a designer — next' },
        manager: { name: 'Manager', cls: 'Sorceress', role: 'tasks and reports', perks: [['doc', 'Reports from tasks, live'], ['shield', 'Nothing goes out without a yes'], ['split', 'Work and personal apart']], gets: 'Opens <b>Studio</b>', cta: 'I’m a manager — next' },
        everyday: { name: 'Just browsing', cls: 'Traveller', role: 'sites and mail', perks: [['tabs', 'Tabs that tidy themselves'], ['search', 'Find any open tab'], ['spark', 'AI only when asked']], gets: 'Opens <b>Studio</b>, nothing extra', cta: 'Just browsing — next' },
      },
      trustTitle: 'Let Claude work in this folder?', trustDetail: (n) => `Claude will look at the files in ${n} and ask before it changes anything.`,
    },
  };

  // Keep fallback strings separate: forPlatform replaces shortcuts in place.
  const korean = {
    studio: '스튜디오', workbench: '워크벤치', tasks: '작업', newTask: '새 작업',
    placeholder: '할 일을 입력하세요…', send: '보내기', stop: '중지', you: '나',
    minutes: n => n < 1 ? '방금' : n < 60 ? `${n}분` : `${Math.floor(n / 60)}시간`,
    ago: n => n < 1 ? '방금' : n < 60 ? `${n}분 전` : n < 1440 ? `${Math.floor(n / 60)}시간 전` : n < 2880 ? '어제' : `${Math.floor(n / 1440)}일 전`,
    earlier: '이전 내용 보기', allFiles: n => `전체 보기 (${n}개)`,
    homeFailed: '작업 폴더를 만들지 못했습니다', retry: '다시 시도',
    ownFiles: '내 파일로 작업하기…', ownChange: '다른 폴더…', backHome: 'Meridian 스튜디오로 돌아가기',
    ownTitle: '내 파일로 작업하기', ownHint: '파일이 있는 폴더를 선택하세요. Claude는 복사본으로 작업하며 원본은 그대로 둡니다.', ownPick: '폴더 선택',
    inFolder: n => `‘${n}’ 폴더`, reveal: '{finder}에서 보기', more: '더 보기',
    emptyTitle: '무엇을 만들까요?', helloTitle: '무엇부터 <em>시작할까요?</em>', emptyHint: '원하는 작업을 편하게 설명하세요. Claude가 각 단계를 보여 주고 내용을 바꾸기 전에 허락을 구합니다.',
    roles: { designer: '디자이너', manager: '업무 관리자', developer: '개발자', everyday: '사용해 보기' },
    tour: {
      remixW: '이 페이지를 YouTube 스타일로 바꿔 주세요', afterRemix: '원본 사이트는 그대로입니다. 나에게만 보이는 리믹스는 내 리믹스에 저장됩니다. <b>앱</b>을 누르면 스크롤하고 탭할 수 있는 모바일 앱 시제품이 만들어집니다.',
      appW: '이 사이트를 모바일 앱으로 만들어 주세요', appOn: '스크롤하거나 카드를 열어 보세요. 리믹스로 돌아가려면 앱을 다시 누르세요.',
      point: '<b>선택하고 설명하기</b>를 누른 뒤 제목, 카드, 버튼 등을 클릭하세요. 원하는 변경 사항을 설명하거나 크기, 모서리, 색상, 삭제 중 하나를 선택하세요.',
      pointW: '제목을 키워 주세요', wipeW: '원래 모습을 보여 주세요', contrastW: '대비를 검사해 주세요',
      contrastBad: n => `읽기 어려운 텍스트 ${n}곳을 빨간색으로 표시했습니다. 표시 위에 마우스를 올리면 수치가 보입니다. {OPT} 키를 누른 채 마우스를 올리면 색상과 글꼴을 확인할 수 있습니다.`,
      contrastOk: '대비 검사 결과 모든 텍스트를 읽기 쉽습니다. {OPT} 키를 누른 채 요소에 마우스를 올리면 색상과 글꼴이 보입니다.',
      contrastMaybe: '읽기 어려운 텍스트에 빨간색 표시가 나타납니다. 마우스를 올리면 수치가 보입니다. {OPT} 키를 누른 채 마우스를 올리면 색상과 글꼴도 확인할 수 있습니다.',
      brand: '<b>시스템</b>을 눌러 사이트의 색상과 글꼴을 가져오세요. 브랜드로 저장하면 Claude가 이 색상과 글꼴을 사용합니다.',
      brandW: '이 사이트에서 브랜드를 가져와 주세요', brandSaved: '브랜드를 저장했습니다. 채팅 위 <b>브랜드</b> 탭에서 확인할 수 있습니다. 이제 Claude가 이 색상과 글꼴을 사용합니다.',
      end: '일반 탭에서도 주소 표시줄 오른쪽의 <b>리믹스</b>와 <b>돋보기</b>를 사용할 수 있습니다. 도구({SX})에서 휴대전화 화면도 열 수 있습니다.',
      endOff: '스튜디오에서는 항상 디자인 도구를 사용할 수 있습니다. 일반 탭에서도 사용하려면 설정 › 디자인 도구에서 켜세요. {SX}로 도구를 열고 {OPT}로 돋보기를 표시합니다.',
      endFigma: '이제 <b>Claude가 스튜디오 옆에서 Figma 파일을 열고 작업</b>할 수 있습니다. ‘내 Figma를 열고 화면을 그려 주세요’라고 입력하세요. 일반 탭에서도 주소 표시줄 오른쪽 돋보기({SX})로 도구를 열 수 있습니다.',
      tries: [['내 Figma 열기', '내 Figma를 열어 주세요'], ['따뜻한 색감', '사이트 색감을 따뜻하게 바꿔 주세요'], ['다크 모드', '사이트를 어둡게 바꿔 주세요'], ['대비 검사', '대비를 검사해 주세요']],
      name: '스튜디오 둘러보기', ask: '스튜디오 둘러보기', start: '스튜디오 둘러보기',
      offer: '실제 사이트에서 스튜디오 기능을 직접 사용해 보시겠어요? 약 3분 걸립니다.',
      show: '둘러보기', later: '나중에', laterToast: '입력란 아래의 ‘스튜디오 둘러보기’에서 다시 시작할 수 있습니다.',
      pick: '약 3분 동안 실제 사이트에서 직접 버튼을 눌러 보세요. 누를 버튼을 표시해 드립니다. <b>어떤 사이트에서 해볼까요?</b> 아래에서 선택하거나 주소를 붙여넣거나 채팅에 입력하세요.',
      wiki: '위키백과', addr: '사이트 주소', go: '열기', urlCoach: '여기에 주소를 붙여넣어도 됩니다', badSite: 'wikipedia.org 같은 사이트 주소를 입력하세요',
      hint: '채팅에 직접 입력할 수도 있습니다.', skip: '건너뛰기', next: '다음', finish: '마치기',
      here: h => `스튜디오 옆에 ${h} 사이트를 열었습니다.`,
      rxOffer: '마지막으로 다른 사이트의 스타일이나 아이디어를 섞는 <b>리믹스</b>를 해볼까요? 구독 중인 AI를 사용하며 약 1분 걸립니다.', rxShow: '리믹스 보기',
      remix: h => `${h}에 다른 사이트의 스타일이나 아이디어를 적용해 보세요. 내용은 유지하고 배치와 스타일만 바꿉니다. 강조된 <b>리믹스</b> 버튼을 누르세요.`,
      pointOn: '사이트에 마우스를 올리면 요소가 강조됩니다. 원하는 요소를 클릭하세요.',
      pointSaid: 'Claude가 선택한 요소만 수정합니다. 변경하기 전에 이 채팅에서 권한을 요청합니다.',
      wipe: '<b>변경 전 / 후</b>를 누르면 원래 사이트가 보입니다. 다시 누르면 수정한 화면으로 돌아갑니다. 화살표 버튼으로 변경을 취소할 수 있습니다.',
      kit: '<b>디자인 도구</b>로 대비, 색상과 글꼴, 돋보기, 휴대전화 화면을 확인할 수 있습니다. AI 없이 모든 사이트에서 사용할 수 있습니다. <b>도구</b>를 누르세요.',
      done: '완료했습니다. 다음에는 무엇을 해볼까요?', noRemix: '리믹스를 적용하지 못했습니다. 다음 단계로 넘어갑니다.',
    },
    dock: {
      remix: '리믹스', remixTitle: '다른 사이트의 스타일이나 아이디어 섞기', app: '앱', appTitle: '리믹스를 모바일 앱으로 실행하기',
      tools: '도구', toolsTitle: '디자인 도구 · 대비, 시스템, 돋보기, 휴대전화 · {SX}', ba: '변경 전 / 후', baTitle: '원래 사이트와 변경된 모습 비교',
      inTab: '탭에서 열기', close: '사이트 닫기', contrast: '대비', system: '시스템', lens: '돋보기', phone: '휴대전화', saveBrand: '브랜드로 저장',
      toolFailed: '도구가 응답하지 않습니다. 사이트를 새로고침하고 다시 시도하세요.',
      closeTitle: '스튜디오 옆 사이트를 닫습니다. 입력란 위의 ‘도구’ 또는 {DK}로 다시 열 수 있습니다.',
      unfold: '도구 ▸', unfoldTitle: '사이트와 도구 다시 열기 · {DK}',
      rxOn: '리믹스 적용 중', rxOrig: '원본 보기', rxOrigTitle: '스튜디오 옆에 리믹스를 적용하지 않은 원본 표시',
      rxOff: '원본 표시 중', rxBack: '리믹스 다시 보기',
      phoneRemix: '휴대전화에도 스튜디오 옆의 리믹스가 표시됩니다. 원본은 ‘원본 보기’를 누르세요.', phoneOriginal: '휴대전화에도 원본 사이트가 표시됩니다.',
    },
    rx: {
      steps: name => [name ? `${name} 스타일 분석 중` : '아이디어 분석 중', '페이지 구성과 이미지, 링크 확인 중', '그리드와 헤더 재구성 중', '대비와 누락된 이미지 확인 중'],
      appSteps: ['리믹스 불러오는 중', '화면과 하단 탭 구성 중', '카드에 터치 동작 추가 중'],
      done: (h, name) => `${h}에 ${name || '요청한'} 스타일을 적용했습니다. 내 리믹스에 저장했습니다.`,
      appDone: '앱을 만들었습니다. 스크롤하고 탭해 보세요.', appOff: '리믹스로 돌아왔습니다.', appNeedsRemix: '리믹스로 앱을 만듭니다. 먼저 리믹스를 누르세요.',
      slow: '아직 리믹스가 진행 중입니다. 사이트 옆 패널을 확인하세요.', failed: '리믹스가 응답하지 않습니다. 주소 표시줄에서 리믹스 아이콘을 여세요.',
      taskName: (h,n,app) => app ? `앱 · ${h}` : `리믹스 · ${h}${n ? ` × ${n}` : ''}`,
      needWebsite: '리믹스를 사용하려면 스튜디오 옆에 웹사이트를 여세요.', original: '원본 보기', remove: '리믹스 삭제', removed: '리믹스를 삭제했습니다',
      anyway: '그대로 보기', rejected: e => `리믹스 결과가 검사를 통과하지 못했습니다${e.trim() ? ` (${e.trim()})` : ''}. 그래도 확인할 수 있습니다.`,
      connect: 'Claude 연결', opening: '사이트 옆에 리믹스를 여는 중', failedWhy: e => `리믹스 실패 · ${e}`,
      target: { site: '사이트', mobile: '모바일 앱' }, you: name => `${name} 스타일로 섞기`, opened: h => `스튜디오 옆에 ${h} 사이트를 열었습니다.`,
      needSite: '먼저 스튜디오 옆에 사이트를 여세요. wikipedia.org처럼 주소를 입력하세요.',
      busy: 'Claude가 작업 중입니다. 응답을 기다리거나 새 작업을 시작한 뒤 리믹스를 실행하세요.',
      title: h => `리믹스 · ${h}`, q: '무엇과 섞을까요?', popular: '인기 사이트', tabs: '내 탭', words: '원하는 스타일을 설명하세요. 예를 들어 ‘잡지처럼’ 또는 ‘어두운 배경에 큰 사진’',
      cost: '구독 중인 AI를 사용하며 약 1분 걸립니다. 원본 사이트는 바뀌지 않으며 리믹스는 나에게만 보입니다.', go: '섞기', close: '닫기', mixing: '섞는 중…',
    },
    who: {
      title: '작업할 에이전트', more: '더 보기…', own: '에이전트에 설정된 모델 사용', signIn: '로그인 필요 · 에이전트 창이 열립니다',
      newTaskHint: '새 작업 시작', newTask: n => `새 작업 · ${n}`, install: '설치 · 워크벤치가 열립니다',
      note: 'Claude Code 외의 에이전트는 자체 설정된 모델을 사용합니다. 작업을 시작한 에이전트가 계속 담당합니다.',
      screenNote: '에이전트 화면에 표시된 응답입니다. 이 컴퓨터에 기록을 남기지 않습니다.',
    },
    cc: {
      edit: '수정', editTitle: '이 메시지로 돌아가 수정하기', editQ: '이 메시지로 돌아갈까요?',
      editWhat: '이후 Claude가 수행한 작업 단계, 응답, 파일 변경 사항이 모두 취소됩니다.',
      editGo: '돌아가서 수정', editCancel: '취소', editBusy: '돌아가는 중…',
      edited: n => `메시지로 돌아가 ${n}단계와 파일 변경을 취소했습니다. 내용을 수정한 뒤 전송하세요.`,
      editFailed: 'Claude Code가 메시지 목록을 열지 못했습니다. 작업이 끝나면 다시 시도하세요.',
      modes: { ask: '먼저 묻기', edits: '자동 수정', plan: '계획 먼저', auto: '자동' },
      modeHints: { ask: '변경할 때마다 묻습니다', edits: '이 작업에 속한 파일은 승인 없이 수정하고, 그 밖의 작업은 먼저 승인을 요청합니다.', plan: '계획을 먼저 제안하고 동의하기 전까지 변경하지 않습니다', auto: '무엇을 물어볼지 직접 판단합니다' },
      modelHints: { opus: '성능이 가장 높고 한도를 빨리 소진합니다', sonnet: '빠르고 성능이 우수한 Pro 기본 모델입니다', haiku: '가장 빠르고 간단한 수정에 적합합니다' },
      modelTitle: '이 작업의 Claude 모델', modelLater: 'Claude의 작업이 끝나면 모델을 변경합니다',
      screenAskTitle: 'Claude가 답변을 기다리고 있습니다', screenAllow: '허용', screenDeny: '거부', screenTerm: '터미널 보기',
      answerFirst: '위의 Claude 질문에 먼저 답하세요. 메시지는 입력란에 보관됩니다.',
      modeTitle: '이 작업에서 Claude가 작업하는 방식', attached: n => `이미지 ${n}`,
      attachNo: 'PNG, JPG, GIF 또는 WebP 이미지를 선택하세요.', unattach: '삭제',
    },
    demos: {
      kicker: '사용해 보기', title: '스튜디오 기능을 직접 사용해 보세요', lead: '선택한 사이트에서 예시를 실행합니다. 내 파일은 변경되지 않습니다.',
      exSite: '예시에 사용할 사이트', exAddr: '다른 주소', exGo: '열기', exBad: 'apple.com 같은 사이트 주소를 입력하세요',
      exNeed: '먼저 예시에 사용할 사이트를 선택하세요.', tools: '도구', again: '다시 하기', all: '모든 예시', noAi: 'AI 미사용',
      failed: '예시를 실행하지 못했습니다. 다시 시도하세요.', phoneFailed: '휴대전화 화면을 열지 못했습니다. 사이트를 새로고침하고 다시 시도하세요.', siteSlow: '사이트를 여는 중입니다…',
      list: [
        { id: 'remix', label: '리믹스 · 위키백과 × YouTube', meta: '약 1분', ai: true },
        { id: 'point', label: '선택하고 설명하기', meta: '20초', ai: true },
        { id: 'system', label: '사이트 디자인 시스템 가져오기', meta: '즉시' },
        { id: 'lens', label: '돋보기와 대비', meta: '즉시' },
        { id: 'shot', label: '스냅샷으로 오류 신고하기', meta: '즉시' },
        { id: 'app', label: '사이트를 모바일 앱으로 만들기', meta: '약 1분', ai: true },
        { id: 'phone', label: '휴대전화로 보기', meta: '스튜디오 옆 사이트를 휴대전화 화면에 표시' },
      ],
      remix: {
        says: '위키백과에 YouTube의 피드와 큰 썸네일을 적용합니다. 내용은 그대로 유지됩니다.',
        cost: 'Meridian에 연결한 AI를 두 번 호출하며 약 1분 걸립니다. 변경 사항은 나에게만 표시됩니다.',
        go: '섞기', opening: '스튜디오 옆에 위키백과를 여는 중', mixing: '리믹스 적용 중 · 오른쪽을 확인하세요',
        slow: '아직 리믹스가 진행 중입니다. 오른쪽 패널에서 진행 상황을 확인하세요.',
        done: '위키백과에 YouTube 스타일을 적용했습니다. 원래대로 돌아가려면 리믹스를 삭제하세요.',
      },
      point: { name: '선택하고 설명하기 예시', says: '스튜디오 옆 사이트에서 요소를 선택하고 무엇을 바꿀지 설명하세요.' },
      keysOff: '일반 탭에서 사용하려면 설정 › 디자인 도구에서 켜세요.',
      system: { says: '사이트의 색상과 글꼴 등 디자인 체계를 확인합니다.', after: '오른쪽 페이지에서 디자인 시스템을 확인하고 복사할 수 있습니다.', keys: '어느 사이트에서나 {SX}를 누른 다음 G를 누르세요.' },
      lens: { says: '전체 페이지의 대비를 검사합니다. 빨간색은 AA 기준에 미달하는 부분입니다. 마우스를 올려 수치를 확인하세요.', after: '{OPT} 키를 누른 채 요소에 마우스를 올리면 실제 픽셀과 색상, 글꼴이 표시됩니다.', keys: '대비는 {SX}를 누른 다음 C, 돋보기는 {OPT}를 사용하세요.' },
      shot: { says: '주소와 크기를 포함해 카드의 스냅샷을 찍습니다.', after: '문제를 설명하고 스냅샷과 함께 오류를 신고하세요.', keys: '{SX}를 누른 다음 S를 누르세요.' },
      phone: { says: '같은 페이지를 옆에 있는 휴대전화 화면에서 확인합니다.', after: 'iPhone, Pixel, iPad로 전환하거나 다크 모드와 화면 방향을 바꿔 보세요.', keys: '{SX}를 누른 다음 P를 누르세요.' },
    },
    busy: 'Claude가 아직 작업 중입니다. 작업이 끝나면 보냅니다.', startedInWorkbench: '워크벤치에서 시작한 작업입니다. Claude가 초안을 만들지 않고 파일을 직접 수정합니다.',
    pageAlongside: '스튜디오 옆에서 열기 · 작업과 함께 바뀝니다', splitterHint: '드래그하면 너비를 바꾸고 두 번 클릭하면 초기화합니다.',
    resultEmpty: '작업 결과인 사이트, 이미지와 파일이 여기에 표시됩니다.',
    handChip: (n, h) => `직접 변경한 항목 ${n}개 · ${h}`, aboutChip: (n, h) => `선택한 요소 ${n}개 · ${h}`,
    brandReplaceQ: (a,b) => `현재 브랜드 ‘${a}’을 ‘${b}’로 교체할까요?`,
    pickTitle: '페이지에서 요소를 선택하면 해당 요소에 대해 메시지를 보낼 수 있습니다.', handNext: '다음 메시지를 보낼 때 Claude에게 전달됩니다.',
    driftTitle: n => `브랜드와 다른 사이트 색상 ${n}개`, figmaLinkHint: '색상과 글꼴이 담긴 파일의 링크를 붙여넣으세요.',
    figmaHow: '이 컴퓨터에서 Figma를 열고 Figma 메뉴 → Preferences → Dev Mode MCP Server를 켜세요. 스튜디오는 디자인을 읽기만 합니다.',
    figmaBadLink: 'https://www.figma.com/… 형식의 링크가 필요합니다.', handoffHint: '개발자에게 전달할 설명과 변경 사항을 정리합니다.',
    starterGo: '시작', starterOther: '다른 주소…', starterNoTabs: '탭에서 사이트를 열거나 주소를 붙여넣으세요', starterCancel: '취소',
    allow: '허용', once: '이번만 허용', no: '아니요', allowed: '허용됨', denied: '거부됨',
    answerInWorkbench: '워크벤치에서 답하세요', openWorkbench: '워크벤치 열기', inTab: '탭에서 열기', trustFailed: '폴더 접근 요청에 답하지 못했습니다',
    allowOnce: '허용', allowTask: '이 작업에서 항상 허용', allowTaskAdds: '이 작업에서 항상 허용하면 다음 규칙이 추가됩니다.',
    whyAsk: '왜 묻나요?', qAsks: 'Claude의 질문', qOwn: '워크벤치에서 직접 답하기', qSend: '답변 보내기', qAnswered: '답변',
    filesTitle: '이 작업의 파일', created: '새 파일', changed: '변경됨', shot: '스크린샷', shots: '스냅샷', shotBefore: '변경 전', shotAfter: '변경 후',
    wipeHint: '변경 전 ← 드래그 → 변경 후', siteBar: '결과', showSite: '사이트를 옆에 열기', siteShow: '사이트 보기', siteHide: '사이트 숨기기',
    siteRight: h => `오른쪽에 ${h} 사이트를 열었습니다`, lastShot: '최신 스냅샷', boostUndo: '부스트 · 실행 취소 가능', boostUndone: '원래대로 복원했습니다',
    before: '변경 전', after: '변경 후', undo: '실행 취소', undoTitle: '변경 전 사이트로 복원',
    place: { app: '앱 실행 중', appFile: '앱 준비 완료', open: '열기', liveBeside: '오른쪽에서 실행 중', phone: '휴대전화 화면', full: '전체 너비', figma: 'Claude가 Figma 파일에서 작업 중입니다', figmaOpen: 'Figma에서 열기', besideHint: '작업 중인 Figma 파일, 사이트 또는 앱이 오른쪽에 표시됩니다.' },
    viewer: { shot: 'Claude가 찍은 스크린샷', notes: 'Claude의 메모', picture: 'Claude가 만든 이미지', file: 'Claude가 작성한 파일', notesLine: n => `Claude의 작업 메모 · ${n}`, reveal: '{finder}에서 보기', copy: '복사', copied: '복사됨', close: '닫기', showPage: '옆에 열기' },
    live: { starting: 'Claude 시작 중…', thinking: '답변 준비 중', after: x => `${x} 이후 생각 중`, secs: n => n < 60 ? `${n}초` : `${Math.floor(n / 60)}분 ${n % 60}초`, stuckTitle: 'Claude가 아직 답하지 않았습니다', stuckText: '메시지가 전달되지 않았거나 Claude Code가 터미널에서 입력을 기다리고 있습니다.', stuckRetry: '다시 보내기', stuckTerm: '터미널 보기' },
    working: '작업 중…', waiting: '응답 필요', done: '완료', idle: '완료', queued: '대기 중', showPage: '옆에 열기',
    outsideFolder: '작업 폴더 밖에 있는 파일입니다', splitter: '채팅 너비', tasksSplitter: '작업 목록 너비', taskView: '작업', step: (i,n) => `전체 ${n}단계 중 ${i}단계`,
    noFiles: 'Claude가 만들거나 변경한 파일이 여기에 표시됩니다.', openFile: '폴더에서 보기', taskFallback: '제목 없음', notStarted: 'Claude를 시작하지 못했습니다', details: '세부 정보',
    consent: 'Anthropic의 Claude가 작업을 수행합니다. 입력한 내용과 Claude가 열어 보는 파일은 Anthropic에 전송됩니다.', consentOk: '확인하고 시작',
    point: '선택하고 설명하기', pointTitle: '페이지에서 변경할 대상 선택', pointNoSite: '먼저 사이트를 옆에 여세요', tasksShow: '작업 목록',
    rename: '이름 변경', deleteTask: '삭제', undoDelete: '실행 취소', renameHint: '클릭하여 이름 변경', pastTasks: '지난 작업', pastNone: '지난 작업이 없습니다', pastOpen: '다시 열기',
    dot: { needs: '답변 대기 중', work: 'Claude 작업 중', done: '완료 · 미확인' }, deleted: n => `‘${n}’ 작업을 삭제했습니다`,
    anElement: '요소', brandClear: '지우기', brandCleared: n => `‘${n}’ 브랜드를 지웠습니다`, brandReplace: '교체', brandKeep: '유지',
    pointChip: '페이지에서 보기', unpick: '선택 해제', andMore: n => `외 ${n}개`, handTitle: '직접 변경한 항목',
    brand: '브랜드', fromSite: '사이트에서 가져옴', readOnly: '읽기 전용', palette: '색상표', fonts: '글꼴', fontSample: '새로운 아이디어', headings: '제목', bodyText: '본문', remove: '삭제',
    brandNone: '브랜드 없음', brandNoneHint: '스튜디오는 브랜드 색상만 사용하고 사이트에서 다른 색상을 찾아냅니다.',
    brandFromSite: h => `${h}에서 색상과 글꼴 가져오기`, brandNeedSite: '먼저 작업에서 사이트를 여세요', brandRetake: '사이트에서 다시 가져오기',
    brandNoColors: '페이지에서 색상을 찾지 못했습니다', brandCheck: '사이트와 브랜드 비교', brandAllGood: '페이지의 모든 색상이 브랜드 색상과 일치합니다.',
    driftFix: '모두 교체', driftWhere: '위치 보기', driftKeep: '유지', figmaOff: '연결되지 않음', figmaOn: '연결됨', figmaNotRunning: 'Figma가 실행 중이 아닙니다',
    figmaOpen: 'Figma 열기', siteAddress: '사이트 주소', takeFromSite: '사이트에서 가져오기', siteBad: 'wikipedia.org 같은 사이트 주소를 입력하세요',
    figmaConnect: 'Figma 연결', figmaLink: 'Figma 브랜드 파일 링크', figmaTake: '브랜드 가져오기',
    cards: '카드', chat: '채팅', allTasks: '모든 작업', all: '전체', inWork: '작업 중', look: '보기', handoff: '개발자에게 전달', ownWords: '직접 입력하세요…',
    taskCount: n => `작업 ${n}개`, needsCount: n => `응답 필요 ${n}개`, filesCount: n => `파일 ${n}개`,
    whoTitle: '어떤 일을 하시나요?', whoLead: '역할을 선택하면 Meridian이 그에 맞게 설정됩니다.', skip: '건너뛰기', whoNote: '이 컴퓨터에 설치된 앱을 바탕으로 추천합니다. 외부로 전송되는 정보는 없습니다.',
    whoChange: '처음 열리는 화면만 정합니다. 스튜디오와 워크벤치는 언제든 전환할 수 있습니다.', guess: '추천', roleChange: '역할 변경',
    trustTitle: '이 폴더에서 Claude의 작업을 허용할까요?', trustDetail: n => `Claude가 ${n} 폴더의 파일을 확인하고 변경하기 전에 허락을 요청합니다.`,
  };
  function withFallback(en, local) {
    if (Array.isArray(en)) return local ?? en.map(x => withFallback(x));
    if (en && typeof en === 'object') {
      return Object.fromEntries(Object.entries(en).map(([k, v]) => [k, withFallback(v, local?.[k])]));
    }
    return local ?? en;
  }
  T.ko = withFallback(T.en, korean);
  // Keep the same action IDs, input kinds and agent prompts for all locales.
  const starterLabels = {
    restyle: ['사이트에 브랜드 적용하기', '어떤 사이트인가요?'],
    board: ['참고 자료 모아 보드 만들기', '보드 주제가 무엇인가요?', '북유럽풍 서점'],
    audit: ['페이지에서 일관되지 않은 부분 찾기', '어떤 페이지를 확인할까요?'],
    report: ['작업 목록으로 주간 보고서 작성하기', '작업 목록이 어디에 있나요?', '보드 링크 또는 간단한 설명'],
    compare: ['문서 두 개 비교하기', '어떤 문서를 비교할까요?', '링크 또는 파일 이름'],
    agenda: ['회의 안건 준비하기', '어떤 회의인가요?', '주제와 참석자'],
    bug: ['페이지 오류 찾아 수정하기', '어떤 페이지인가요?'], explain: ['프로젝트 동작 방식 설명하기'],
    read: ['사이트 가독성 개선하기', '어떤 사이트인가요?'], notes: ['페이지 핵심 내용 정리하기', '어떤 페이지인가요?'],
  };
  for (const [role, items] of Object.entries(T.ko.starters)) {
    for (const item of items) {
      const labels = starterLabels[item.id];
      if (!labels) continue;
      item.label = labels[0];
      if (labels[1]) item.ask = labels[1];
      if (labels[2]) item.placeholder = labels[2];
    }
    T.ko.chips[role] = items.map(item => item.label);
  }
  const personas = {
    developer: ['개발자', '코드와 에이전트', '워크벤치의 코드와 터미널', '에이전트로 브라우저 제어', '미션 컨트롤에서 모든 에이전트 확인'],
    designer: ['디자이너', '목업과 사이트', '말로 사이트 수정', 'Figma 브랜드 유지', '모든 변경 실행 취소 가능'],
    manager: ['업무 관리자', '작업과 보고서', '작업으로 보고서 작성', '승인한 내용만 전송', '업무와 개인 용도 분리'],
    everyday: ['일상용', '사이트와 메일', '탭 자동 정리', '열린 탭 검색', '요청할 때만 AI 사용'],
  };
  for (const [role, [name, description, ...perks]] of Object.entries(personas)) {
    const p = T.ko.personas[role];
    p.name = name;
    p.role = description;
    p.perks.forEach((perk, i) => { perk[1] = perks[i]; });
    p.gets = role === 'developer' ? '<b>워크벤치</b> 열기' : '<b>스튜디오</b> 열기';
    p.cta = `${name} 선택 후 계속`;
  }


  const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const base = (p) => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
  const clip = (s, n = 60) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  function koreanStep(tool, i, f, site) {
    const pair = (icon, text) => [icon, text + ' 완료', text + ' 중'];
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool);
    if (mcp) {
      const server = mcp[1].toLowerCase(), name = mcp[2];
      if (server.includes('figma')) return pair('palette', 'Figma 파일 확인');
      if (!server.includes('meridian')) return pair('puzzle', server.replace(/^claude_ai_/, '').replace(/[_-]+/g, ' ') + ' 사용');
      const step = {
        navigate: ['globe', `${site || '사이트'} 열기`], open_tab: ['globe', `${site || '사이트'} 열기`],
        screenshot: ['camera', '스크린샷 촬영'], read_page: ['file', '페이지 읽기'], get_interactive_elements: ['file', '페이지 요소 확인'],
        set_boost: ['palette', '사이트 스타일 변경'], get_boost: ['palette', '사이트 스타일 확인'], click: ['sparkles', '페이지 클릭'],
        type_text: ['pencil', '텍스트 입력'], scroll: ['sparkles', '페이지 스크롤'], list_tabs: ['layers', '열린 탭 확인'],
        search_tabs: ['layers', '탭 검색'], split_view: ['layers', '분할 보기 열기'], translate_page: ['globe', '페이지 번역'],
        wait_for: ['history', '페이지 로드 대기'],
      }[name];
      if (Array.isArray(step)) return pair(...step);
      const action = {
        activate_tab: '탭 전환', close_tab: '탭 닫기', hover: '마우스 올리기', press_key: `${clip(i.key,16)} 키 입력`.trim(),
        history_nav: '이전 페이지 이동', highlight: '요소 강조', clear_highlights: '강조 해제', upload_file: '파일 업로드',
        handle_dialog: '대화상자 응답', run_javascript: '스크립트 실행', search_history: '방문 기록 검색',
        organize_tab: '탭 정리', wait_for_user: '사용자 응답 대기',
      }[name];
      return pair('globe', (site ? site + ' · ' : '') + (typeof action === 'string' ? action : '브라우저 작업'));
    }
    switch (tool) {
      case 'Read': case 'NotebookRead': return pair('file', `${f || '파일'} 확인`);
      case 'Write': return pair('pencil', `${f || '파일'} 생성`);
      case 'Edit': case 'MultiEdit': case 'NotebookEdit': return pair('pencil', `${f || '파일'} 수정`);
      case 'Artifact': return pair('globe', '페이지 게시');
      case 'ArtifactComments': return pair('chat', '페이지 댓글 확인');
      case 'ArtifactData': return pair('layers', '페이지 데이터 업데이트');
      case 'Skill': return pair('sparkles', `${clip(i.skill,30) || '스킬'} 사용`);
      case 'ToolSearch': return pair('search', '도구 준비');
      case 'BashOutput': case 'KillShell': case 'KillBash': case 'TaskOutput': case 'TaskStop': return pair('history', '진행 상황 확인');
      case 'TaskCreate': case 'TaskUpdate': case 'TaskList': case 'TaskGet': return pair('layers', '작업 계획 업데이트');
      case 'Glob': case 'Grep': case 'LS': return pair('search', '파일 검색');
      case 'WebFetch': return pair('globe', `${site || '페이지'} 열기`);
      case 'WebSearch': return pair('search', `${clip(i.query,40)} 웹 검색`.trim());
      case 'TodoWrite': return pair('layers', '계획 작성');
      case 'Task': case 'Agent': return pair('sparkles', `도움 요청 · ${clip(i.description,40)}`);
      case 'Bash': case 'PowerShell': case 'SlashCommand': {
        const d = clip(i.description,56);
        return d ? ['wand', d, d] : pair('wand', '명령 실행');
      }
      case 'ExitPlanMode': return pair('layers', '계획 제안');
      case 'AskUserQuestion': {
        const q = clip(questionsOf(i)[0]?.question,70);
        return q ? ['chat', `질문 · ${q}`, `질문 중 · ${q}`] : pair('chat','질문');
      }
      default: return ['sparkles', '작업 완료', '작업 중'];
    }
  }

  // [icon, done text, doing text] for a step, in `lang`.
  function stepWords(tool, input, lang) {
    const ru = lang === 'ru';
    const i = input || {};
    const f = base(i.file_path || i.notebook_path || i.path);
    const site = host(i.url);
    if (lang === 'ko') return koreanStep(tool, i, f, site);
    const say = (icon, r, e, rNow, eNow) => [icon, ru ? r : e, ru ? (rNow || r) : (eNow || e)];
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool);
    if (mcp) {
      const server = mcp[1].toLowerCase(), name = mcp[2];
      if (server.includes('meridian')) {
        switch (name) {
          case 'navigate': case 'open_tab': return say('globe', `Открыл сайт ${site}`.trim(), `Opened ${site || 'a site'}`, `Открываю ${site}`.trim(), `Opening ${site || 'a site'}`);
          case 'screenshot': return say('camera', 'Снял скриншот', 'Took a screenshot', 'Снимаю скриншот', 'Taking a screenshot');
          case 'read_page': case 'get_interactive_elements': return say('file', 'Прочитал страницу', 'Read the page', 'Читаю страницу', 'Reading the page');
          case 'set_boost': return say('palette', 'Применил новый стиль к сайту', 'Restyled the site', 'Применяю стиль к сайту', 'Restyling the site');
          case 'get_boost': return say('palette', 'Посмотрел текущий стиль сайта', 'Checked the site’s style');
          case 'click': return say('sparkles', 'Нажал на странице', 'Clicked on the page');
          case 'type_text': return say('pencil', 'Ввёл текст на странице', 'Typed on the page');
          case 'scroll': return say('sparkles', 'Прокрутил страницу', 'Scrolled the page');
          case 'list_tabs': case 'search_tabs': return say('layers', 'Посмотрел открытые вкладки', 'Looked at the open tabs');
          case 'split_view': return say('layers', 'Открыл страницы рядом', 'Put pages side by side');
          case 'translate_page': return say('globe', 'Перевёл страницу', 'Translated the page');
          case 'wait_for': return say('history', 'Подождал, пока страница загрузится', 'Waited for the page');
          default: {
            // What it did, in words, and where: never a bare «step in the browser».
            const W = { activate_tab: ['Переключил вкладку', 'Switched tabs'], close_tab: ['Закрыл вкладку', 'Closed a tab'], hover: ['Навёл курсор на странице', 'Hovered on the page'],
              press_key: [`Нажал клавишу${i.key ? ' ' + clip(i.key, 16) : ''}`, `Pressed${i.key ? ' ' + clip(i.key, 16) : ' a key'}`], history_nav: ['Вернулся по истории', 'Went back in history'],
              highlight: ['Подсветил элемент на странице', 'Highlighted on the page'], clear_highlights: ['Убрал подсветку', 'Cleared the highlights'], upload_file: ['Загрузил файл на страницу', 'Uploaded a file'],
              handle_dialog: ['Ответил на окно страницы', 'Answered the page’s dialog'], run_javascript: ['Выполнил скрипт на странице', 'Ran a script on the page'],
              search_history: ['Поискал в истории', 'Searched the history'], organize_tab: ['Разложил вкладки', 'Organized tabs'], wait_for_user: ['Подождал вас', 'Waited for you'] }[name];
            const words = name.replace(/_/g, ' ');
            const [r, e] = W || [`Браузер: ${words}`, `Browser: ${words}`];
            return say('globe', site ? `${r} · ${site}` : r, site ? `${e} · ${site}` : e);
          }
        }
      }
      if (server.includes('figma')) return say('palette', 'Посмотрел макет в Figma', 'Looked at the Figma file', 'Смотрю макет в Figma', 'Looking at the Figma file');
      const svc = server.replace(/^claude_ai_/, '').replace(/[_-]+/g, ' ').trim();
      const nice = svc ? svc.charAt(0).toUpperCase() + svc.slice(1) : '';
      return say('puzzle', nice ? `Обратился к ${nice}` : 'Воспользовался подключённым сервисом', nice ? `Used ${nice}` : 'Used a connected service', nice ? `Обращаюсь к ${nice}` : 'Обращаюсь к сервису', nice ? `Using ${nice}` : 'Using a service');
    }
    switch (tool) {
      case 'Read': case 'NotebookRead': return say('file', `Посмотрел ${f || 'файл'}`, `Looked at ${f || 'a file'}`, `Смотрю ${f || 'файл'}`, `Looking at ${f || 'a file'}`);
      case 'Write': return say('pencil', `Создал файл ${f}`, `Created ${f}`, `Создаю файл ${f}`, `Creating ${f}`);
      case 'Edit': case 'MultiEdit': case 'NotebookEdit': return say('pencil', `Изменил ${f}`, `Changed ${f}`, `Меняю ${f}`, `Changing ${f}`);
      case 'Artifact': return say('globe', 'Опубликовал страницу', 'Published a page', 'Публикую страницу', 'Publishing a page');
      case 'ArtifactComments': return say('chat', 'Посмотрел комментарии к странице', 'Read the page’s comments');
      case 'ArtifactData': return say('layers', 'Обновил данные страницы', 'Updated the page’s data');
      case 'Skill': return say('sparkles', `Взял навык${i.skill ? `: ${clip(i.skill, 30)}` : ''}`, `Used a skill${i.skill ? `: ${clip(i.skill, 30)}` : ''}`);
      case 'ToolSearch': return say('search', 'Подготовил инструменты', 'Got its tools ready');
      case 'BashOutput': case 'KillShell': case 'KillBash': case 'TaskOutput': case 'TaskStop': return say('history', 'Проверил, как идёт работа', 'Checked on the work');
      case 'TaskCreate': case 'TaskUpdate': case 'TaskList': case 'TaskGet': return say('layers', 'Обновил план', 'Updated the plan');
      case 'SlashCommand': return say('wand', 'Выполнил команду', 'Ran a command');
      case 'Glob': case 'Grep': case 'LS': return say('search', 'Поискал по файлам', 'Searched the files', 'Ищу по файлам', 'Searching the files');
      case 'WebFetch': return say('globe', `Открыл страницу ${site}`.trim(), `Opened ${site || 'a page'}`, `Открываю ${site}`.trim(), `Opening ${site || 'a page'}`);
      case 'WebSearch': return say('search', `Поискал в интернете: ${clip(i.query, 40)}`, `Searched the web: ${clip(i.query, 40)}`);
      case 'TodoWrite': return say('layers', 'Составил план', 'Made a plan');
      case 'Task': case 'Agent': return say('sparkles', `Позвал помощника: ${clip(i.description, 40)}`, `Asked a helper: ${clip(i.description, 40)}`);
      case 'Bash': case 'PowerShell': {
        const d = clip(i.description, 56) || cmdWords(i.command, ru);
        return d ? say('wand', d, d) : say('wand', 'Выполнил команду', 'Ran a command', 'Выполняю команду', 'Running a command');
      }
      case 'ExitPlanMode': return say('layers', 'Предложил план', 'Proposed a plan');
      case 'AskUserQuestion': {
        const q = clip(questionsOf(i)[0]?.question, 70);
        return q ? say('chat', `Спросил: ${q}`, `Asked: ${q}`, `Спрашивает: ${q}`, `Asking: ${q}`) : say('chat', 'Задал вопрос', 'Asked a question', 'Задаёт вопрос', 'Asking a question');
      }
      default: return say('sparkles', 'Работал над задачей', 'Worked on the task', 'Работаю над задачей', 'Working on the task');
    }
  }

  // A command in a few words, when Claude gave it no description.
  function cmdWords(cmd, ru) {
    const c = String(cmd || '').trim();
    if (!c) return '';
    const first = c.split(/\s+/)[0].replace(/^.*\//, '');
    const known = {
      npm: ['Запустил npm', 'Ran npm'], npx: ['Запустил инструмент', 'Ran a tool'], node: ['Запустил скрипт', 'Ran a script'], python3: ['Запустил скрипт', 'Ran a script'], python: ['Запустил скрипт', 'Ran a script'],
      git: ['Посмотрел историю изменений', 'Checked the history'], ls: ['Посмотрел, что в папке', 'Looked at the folder'], cat: ['Посмотрел файл', 'Looked at a file'],
      mkdir: ['Создал папку', 'Made a folder'], cp: ['Скопировал файлы', 'Copied files'], mv: ['Переместил файлы', 'Moved files'], open: ['Открыл файл', 'Opened a file'],
      curl: ['Скачал страницу', 'Fetched a page'], grep: ['Поискал по файлам', 'Searched the files'], rg: ['Поискал по файлам', 'Searched the files'], find: ['Поискал файлы', 'Looked for files'],
    };
    const k = known[first];
    return k ? (ru ? k[0] : k[1]) : '';
  }

  // The technical line under «Подробнее»: the tool and what it was given.
  function stepDetail(tool, input) {
    const i = input || {};
    const what = i.command || i.file_path || i.notebook_path || i.url || i.query || i.pattern || i.path || i.description || i.skill || '';
    return `${tool}${what ? ` · ${clip(what, 160)}` : ''}`;
  }

  // The questions of an AskUserQuestion, from its input (an object or its JSON,
  // which may come cut): [{question, header, multiSelect, options: [{label, description}]}].
  function questionsOf(input) {
    let i = input;
    if (typeof i === 'string') { try { i = JSON.parse(i); } catch { i = null; } }
    const qs = Array.isArray(i?.questions) ? i.questions : [];
    return qs.filter((q) => q && typeof q.question === 'string').map((q) => ({
      question: q.question, header: typeof q.header === 'string' ? q.header : '', multiSelect: !!q.multiSelect,
      options: (Array.isArray(q.options) ? q.options : []).filter((o) => o && typeof o.label === 'string')
        .map((o) => ({ label: o.label, description: typeof o.description === 'string' ? o.description : '' })),
    }));
  }

  // A permission question in plain words, saying what exactly: [title, detail].
  // «Разрешить: создать файл compare.html?»
  function askWords(tool, summary, lang) {
    const ru = lang === 'ru';
    const s = String(summary || '');
    const parts = s.split('/').filter(Boolean);
    const folder = parts.length > 1 ? parts[parts.length - 2] : '';
    const file = clip(parts[parts.length - 1] || '', 60);
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool || '');
    if (lang === 'ko') {
      const request = (what, hint = '') => [`${what} 권한을 허용할까요?`, hint];
      const location = folder ? ` · 폴더 ${folder}` : '';
      if (tool === 'Write') return request(`파일 생성 ${file}`.trim(), '새 파일만 만듭니다.' + location);
      if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) return request(`파일 수정 ${file}`.trim(), '원래대로 되돌릴 수 있습니다.' + location);
      if (tool === 'Read') return request(`파일 읽기 ${file}`.trim(), '파일은 변경되지 않습니다.' + location);
      if (mcp && mcp[1].toLowerCase().includes('meridian')) {
        const name = mcp[2];
        if (name === 'set_boost') return request('사이트 스타일 변경', '부스트는 내 브라우저에서만 적용되며 되돌릴 수 있습니다.');
        if (name === 'navigate' || name === 'open_tab') return request(`${host(s) || '사이트'} 열기`, s);
        if (name === 'click') return request('페이지 클릭');
        if (name === 'type_text') return request('페이지에 텍스트 입력');
        return request(`브라우저 작업 ${name.replace(/_/g, ' ')}`, host(s));
      }
      if (mcp && mcp[1].toLowerCase().includes('figma')) return request('Figma 디자인 읽기', '읽기만 하며 Figma 파일은 변경하지 않습니다.');
      if (tool === 'Bash' || tool === 'PowerShell') return request('명령 실행', clip(s,160));
      if (tool === 'WebFetch') return request(`${host(s) || '페이지'} 열기`, s);
      if (tool === 'WebSearch') return request(`‘${clip(s,40)}’ 검색`);
      if (tool === 'ExitPlanMode') return ['Claude가 제안한 계획을 실행할까요?', ''];
      if (mcp) return request(`${mcp[1].replace(/^claude_ai_/, '').replace(/[_-]+/g,' ')} 사용`);
      if (tool === 'Task' || tool === 'Agent') return request('도움 요청', clip(s,160));
      return ['다음 단계를 허용할까요?', clip(s,160)];
    }
    const ask = (r, e) => (ru ? `Разрешить: ${r}?` : `Allow: ${e}?`);
    const where = folder ? (ru ? ` Папка ${folder}.` : ` Folder ${folder}.`) : '';
    if (tool === 'Write') {
      return [file ? ask(`создать файл ${file}`, `create the file ${file}`) : ask('создать файл', 'create a file'),
        (ru ? 'Новый файл, остальное не трогаю.' : 'A new file; nothing else is touched.') + where];
    }
    if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
      return [file ? ask(`изменить ${file}`, `change ${file}`) : ask('изменить файл', 'change a file'),
        (ru ? 'Всё можно вернуть.' : 'Everything can be undone.') + where];
    }
    if (tool === 'Read') return [file ? ask(`посмотреть ${file}`, `look at ${file}`) : ask('посмотреть файл', 'look at a file'), where.trim()];
    if (mcp && mcp[1].toLowerCase().includes('meridian')) {
      const n = mcp[2];
      if (n === 'set_boost') return [ask('перекрасить сайт', 'restyle the site'), ru ? 'Это Boost: меняется только вид у вас в браузере, его можно отменить одной кнопкой.' : 'It’s a Boost: only how it looks in your browser changes, and one button undoes it.'];
      if (n === 'navigate' || n === 'open_tab') return [ask(`открыть ${host(s) || 'сайт'}`, `open ${host(s) || 'a site'}`), s];
      if (n === 'click') return [ask('нажать на странице', 'click on the page'), ''];
      if (n === 'type_text') return [ask('ввести текст на странице', 'type on the page'), ''];
      return [ask(`действие в браузере: ${n.replace(/_/g, ' ')}${host(s) ? ` на ${host(s)}` : ''}`, `a browser step: ${n.replace(/_/g, ' ')}${host(s) ? ` on ${host(s)}` : ''}`), ''];
    }
    if (mcp && mcp[1].toLowerCase().includes('figma')) return [ask('посмотреть макет в Figma', 'read the Figma file'), ru ? 'Только чтение: в Figma ничего не меняется.' : 'Read only: nothing changes in Figma.'];
    if (tool === 'Bash' || tool === 'PowerShell') {
      const c = clip(s.split('\n')[0], 48);
      return [c ? ask(`выполнить команду «${c}»`, `run the command “${c}”`) : ask('выполнить команду', 'run a command'), ru ? 'Команда целиком — в «Подробнее».' : 'The whole command is under Details.'];
    }
    if (tool === 'WebFetch') return [ask(`открыть ${host(s) || 'страницу'}`, `open ${host(s) || 'a page'}`), s];
    if (tool === 'WebSearch') return [ask(`поискать «${clip(s, 40)}»`, `search for “${clip(s, 40)}”`), ''];
    if (tool === 'ExitPlanMode') return [ru ? 'Claude предлагает план. Начинать?' : 'Claude has a plan. Start?', ''];
    if (mcp) {
      const svc = mcp[1].replace(/^claude_ai_/, '').replace(/[_-]+/g, ' ').trim();
      const nice = svc ? svc.charAt(0).toUpperCase() + svc.slice(1) : '';
      return [nice ? ask(`обратиться к ${nice}`, `use ${nice}`) : ask('обратиться к подключённому сервису', 'use a connected service'), s ? clip(s, 160) : ''];
    }
    if (tool === 'Task' || tool === 'Agent') return [ask('позвать помощника', 'ask a helper'), s ? clip(s, 160) : ''];
    return [ask('следующий шаг', 'the next step'), s ? clip(s, 160) : ''];
  }
  // Hand changes (CSS properties) in words.
  function handWords(props, lang) {
    const ru = lang === 'ru';
    const out = [];
    for (const [p, v] of Object.entries(props || {})) {
      if (p === 'background-color' || p === 'color') out.push(`${ru ? 'цвет' : lang === 'ko' ? '색상' : 'colour'} ${v}`);
      else if (p === 'font-size') out.push(`${ru ? 'текст' : lang === 'ko' ? '글자 크기' : 'text'} ${v}`);
      else if (p === 'border-radius') out.push(`${ru ? 'скругление' : lang === 'ko' ? '모서리 반경' : 'corners'} ${v}`);
      else if (/^padding-(left|right)$/.test(p)) { const t = `${ru ? 'отступы по бокам' : lang === 'ko' ? '좌우 여백' : 'side spacing'} ${v}`; if (!out.includes(t)) out.push(t); }
      else if (/^padding-(top|bottom)$/.test(p)) { const t = `${ru ? 'отступы сверху и снизу' : lang === 'ko' ? '상하 여백' : 'top and bottom spacing'} ${v}`; if (!out.includes(t)) out.push(t); }
      else out.push(`${p} ${v}`);
    }
    return out;
  }

  // A permission card in friendly words: what Claude wants to do and why, what it can't touch, and why
  // Studio asks at all. `why`: Claude's own reason when there is one (the command's description, or
  // what it last said), else none. {kind, icon, title, why, safe, whyAsk}.
  function permWords(tool, summary, lang, why) {
    const ru = lang === 'ru';
    const s = String(summary || '');
    const file = clip(s.split('/').filter(Boolean).pop() || '', 60);
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool || '');
    const reason = clip(String(why || '').replace(/[.!…]+$/, ''), 140);
    const end = /[.!?…]$/.test(reason) ? '' : '.';
    if (lang === 'ko') {
      const card = (kind, icon, title, safe, whyAsk) => ({ kind, icon, title, safe, whyAsk, why: reason ? `요청 이유 · ${reason}${end}` : '' });
      const target = file ? `‘${file}’ 파일` : '파일';
      if (tool === 'Write') return card('create', 'file', `Claude가 ${target}을 만들려고 합니다`, '이 작업의 폴더 안에서만 변경됩니다.', '모르는 사이에 파일이 생성되지 않도록 매번 확인합니다.');
      if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) return card('edit', 'pencil', `Claude가 ${target}을 수정하려고 합니다`, '작업 폴더의 복사본만 수정합니다. 원본은 그대로이며 실행을 취소할 수 있습니다.', '파일 변경 사항을 미리 확인할 수 있도록 묻습니다.');
      if (tool === 'Bash' || tool === 'PowerShell') return card('run', 'terminal', 'Claude가 이 컴퓨터에서 명령을 실행하려고 합니다', '세부 정보에서 명령을 확인하세요. 낯선 명령이면 거부하세요. Claude가 다른 방법을 찾습니다.', '명령이 컴퓨터 전반에 영향을 줄 수 있어 새 명령마다 확인합니다.');
      const meridian = mcp && mcp[1].toLowerCase().includes('meridian');
      if (tool === 'WebFetch' || (meridian && /^(navigate|open_tab)$/.test(mcp[2]))) return card('web', 'globe', `Claude가 ${host(s) || '사이트'} 페이지를 열려고 합니다`, '페이지만 확인하며 제출하거나 구매하지 않습니다.', '사이트에서 방문 사실을 알 수 있어 새 주소를 열기 전에 확인합니다.');
      if (meridian && mcp[2] === 'set_boost') return card('style', 'palette', 'Claude가 사이트 스타일을 바꾸려고 합니다', '내 브라우저에서만 바뀌며 버튼으로 되돌릴 수 있습니다.', '다른 사람에게 보이는 화면과 달라질 수 있어 확인합니다.');
      if (meridian) return card('browser', 'globe', 'Claude가 열린 페이지에서 작업하려고 합니다', '이 페이지에서만 클릭하거나 입력합니다.', '클릭으로 정보가 전송될 수 있어 확인합니다.');
      if (mcp && mcp[1].toLowerCase().includes('figma')) return card('figma', 'palette', 'Claude가 Figma 파일을 보려고 합니다', '읽기만 하며 Figma 파일은 변경하지 않습니다.', '디자인을 읽기 전에 허락을 구합니다.');
      if (tool === 'Read') return card('read', 'eye', `Claude가 ${target}을 읽으려고 합니다`, '읽기만 하며 파일을 변경하지 않습니다.', '작업 폴더 밖의 파일이라 확인합니다.');
      return card('other', 'sparkles', askWords(tool, summary, lang)[0], '', '변경하기 전에 확인합니다.');
    }
    const so = reason ? (ru ? `Зачем: ${lowerFirst(reason)}${end}` : `Why: ${lowerFirst(reason)}${end}`) : '';
    const inFolder = ru ? 'Меняется только папка этой задачи — ничего за её пределами.' : 'Only this task’s folder changes — nothing outside it.';
    const W = (kind, icon, title, safe, whyAsk) => ({ kind, icon, title, why: so, safe, whyAsk });
    if (tool === 'Write') {
      return W('create', 'file', ru ? `Claude хочет создать файл ${file || ''}`.trim() : `Claude wants to create ${file || 'a file'}`, inFolder,
        ru ? 'Studio спрашивает перед каждым новым файлом, чтобы на компьютере не появлялось ничего без вашего ведома.' : 'Studio asks before each new file so nothing appears on your computer without you knowing.');
    }
    if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
      return W('edit', 'pencil', ru ? `Claude хочет изменить ${file || 'файл'}` : `Claude wants to change ${file || 'a file'}`,
        ru ? 'Меняется копия в папке задачи, ваш оригинал остаётся как был. Всё можно вернуть.' : 'A copy in the task’s folder changes; your original stays as it was. Everything can be undone.',
        ru ? 'Изменения в файлах — то, что вы точно захотите увидеть заранее.' : 'Changes to files are something you’ll want to see coming.');
    }
    if (tool === 'Bash' || tool === 'PowerShell') {
      return W('run', 'terminal', ru ? 'Claude хочет выполнить команду на компьютере' : 'Claude wants to run a command on your computer',
        ru ? 'Сама команда — в «Подробнее». Если она вам незнакома, нажмите «Нет»: Claude найдёт другой путь.' : 'The command itself is under Details. If it looks unfamiliar, say No: Claude will find another way.',
        ru ? 'Команды могут менять что угодно на компьютере, поэтому каждую новую Studio показывает вам.' : 'Commands can change anything on the computer, so Studio shows you each new one.');
    }
    if (tool === 'WebFetch' || (mcp && mcp[1].toLowerCase().includes('meridian') && /^(navigate|open_tab)$/.test(mcp[2]))) {
      const h = host(s) || (ru ? 'сайт' : 'a site');
      return W('web', 'globe', ru ? `Claude хочет открыть ${h}` : `Claude wants to open ${h}`,
        ru ? 'Только посмотреть страницу: ничего не отправляется и не покупается.' : 'Only to look at the page: nothing is sent or bought.',
        ru ? 'Сайты видят, что их открыли, поэтому Studio спрашивает о новых адресах.' : 'Sites see they were opened, so Studio asks about new addresses.');
    }
    if (mcp && mcp[1].toLowerCase().includes('meridian') && mcp[2] === 'set_boost') {
      return W('style', 'palette', ru ? 'Claude хочет перекрасить сайт' : 'Claude wants to restyle the site',
        ru ? 'Меняется только вид у вас в браузере; одна кнопка возвращает как было.' : 'Only how it looks in your browser changes; one button puts it back.',
        ru ? 'Вы должны знать, когда сайт выглядит не так, как у всех.' : 'You should know when a site looks different from what everyone else sees.');
    }
    if (mcp && mcp[1].toLowerCase().includes('meridian')) {
      return W('browser', 'globe', ru ? 'Claude хочет действовать на открытой странице' : 'Claude wants to act on the open page',
        ru ? 'Нажать или ввести текст — только на этой странице.' : 'To click or type — on this page only.',
        ru ? 'Нажатия на сайте могут что-то отправить, поэтому Studio спрашивает.' : 'Clicks on a site can send something, so Studio asks.');
    }
    if (mcp && mcp[1].toLowerCase().includes('figma')) {
      return W('figma', 'palette', ru ? 'Claude хочет посмотреть макет в Figma' : 'Claude wants to look at the Figma file',
        ru ? 'Только чтение: в Figma ничего не меняется.' : 'Read only: nothing changes in Figma.',
        ru ? 'Макеты — ваша работа; Studio спрашивает, прежде чем их читать.' : 'Designs are your work; Studio asks before reading them.');
    }
    if (tool === 'Read') {
      return W('read', 'eye', ru ? `Claude хочет посмотреть ${file || 'файл'}` : `Claude wants to look at ${file || 'a file'}`,
        ru ? 'Только прочитать: файл не меняется.' : 'Only to read it: the file doesn’t change.',
        ru ? 'Этот файл вне папки задачи — поэтому спрашиваем.' : 'This file is outside the task’s folder — that’s why we ask.');
    }
    const [t] = askWords(tool, summary, lang);
    return W('other', 'sparkles', t.replace(/^(Разрешить|Allow):\s*/, ru ? 'Claude хочет: ' : 'Claude wants to: ').replace(/\?$/, ''), '',
      ru ? 'Studio спрашивает перед шагами, которые что-то меняют.' : 'Studio asks before steps that change things.');
  }
  function lowerFirst(t) { return t ? t.charAt(0).toLowerCase() + t.slice(1) : t; }

  // A task's name from the first message: its first sentence, a few words.
  function taskName(text) {
    const one = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s/)[0];
    if (one.length <= 48) return one;
    return `${one.slice(0, 47).replace(/[\s,.:;—-]+\S*$/, '')}…`;
  }


  // Sites Studio knows by name (the words in the chat).
  const SITES = [
    { id: 'wiki', re: /википед|wikipedia|(^|\s)вики(\s|$)/i, name: { ru: 'Википедия', en: 'Wikipedia' }, url: { ru: 'https://ru.wikipedia.org/wiki/Заглавная_страница', en: 'https://en.wikipedia.org/wiki/Main_Page' } },
    { id: 'youtube', re: /youtube|ютуб/i, name: 'YouTube', url: 'https://www.youtube.com/' },
    { id: 'apple', re: /apple|эппл|эпл(\s|$)/i, name: 'Apple', url: 'https://www.apple.com/' },
    { id: 'airbnb', re: /airbnb|эйрбнб/i, name: 'Airbnb', url: 'https://www.airbnb.com/' },
    { id: 'spotify', re: /spotify|спотифа[йя]/i, name: 'Spotify', url: 'https://open.spotify.com/' },
    { id: 'notion', re: /notion|ноушен/i, name: 'Notion', url: 'https://www.notion.so/' },
    { id: 'github', re: /github|гитхаб/i, name: 'GitHub', url: 'https://github.com/' },
    { id: 'mdn', re: /\bmdn\b/i, name: 'MDN', url: 'https://developer.mozilla.org/' },
  ];
  const siteName = (s, lang) => (typeof s.name === 'string' ? s.name : s.name[(lang === 'en' || lang === 'ko') ? 'en' : 'ru']);
  const siteUrl = (s, lang) => (typeof s.url === 'string' ? s.url : s.url[(lang === 'en' || lang === 'ko') ? 'en' : 'ru']);
  const DOMAIN = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s«»"]*)?)/gi;
  // The sites named in a message, in the order they come: {id?, name, url}.
  function sitesIn(text, lang) {
    const out = [];
    for (const s of SITES) { const m = String(text).match(s.re); if (m) out.push({ at: m.index, id: s.id, name: siteName(s, lang), url: siteUrl(s, lang) }); }
    for (const m of String(text).matchAll(DOMAIN)) {
      if (out.some((x) => Math.abs(x.at - m.index) < 3)) continue;
      const url = /^https?:/i.test(m[1]) ? m[1] : `https://${m[1]}`;
      out.push({ at: m.index, id: '', name: host(url), url });
    }
    return out.sort((a, b) => a.at - b.at).map(({ at, ...x }) => x);
  }
  // A site a short message in the Studio chat names to open beside Studio (the tour's question «на
  // каком сайте пробуем?»), or null: {kind: 'open', site}. Anything else is Claude's.
  function intent(text, lang = 'ru') {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 120) return null;
    const low = t.toLowerCase().replace(/[.!…]+$/, '');
    const names = sitesIn(t, lang).filter((x) => !/(^|\.)figma\.com$/i.test(host(x.url)));
    // «открой мою Figma»: Figma beside Studio (Claude then works in the person's own files there).
    if (/^(?:открой|покажи|open|show)(?:\s+(?:мою|my))?\s+(?:фигму|фигма|figma)(?:\s+(?:файлы|files))?$/.test(low)) return { kind: 'open', site: { id: 'figma', name: 'Figma', url: 'https://www.figma.com/files/recent' } };
    // «открой википедию», «open example.com»: the site and nothing more.
    const op = low.match(/^(?:открой|покажи|open|show)\s+(.+)$/);
    if (op && names.length === 1 && op[1].split(' ').length <= 2 && sitesIn(op[1], lang).length === 1) return { kind: 'open', site: names[0] };
    return null;
  }


  // Hand edits (point and say) live in the site's own Boost, the one Meridian's get_boost/set_boost
  // show Claude, as one marked block: Claude sees them and adds after them; nothing is ever dropped.
  // (Until 1.5.3 they were a second Boost «Studio · <host>» that Claude couldn't see.)
  const HAND_A = '/* Studio · hand edits */', HAND_Z = '/* /Studio · hand edits */';
  const handLegacy = (b, h) => !!b && (b.id === `studio-hand-${h}` || b.name === `Studio · ${h}`);
  // sel { prop: value !important; ... } → Map(sel → {prop: value}).
  function handRules(css) {
    const out = new Map();
    for (const m of String(css || '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
      if (!sel) continue;
      const props = { ...(out.get(sel) || {}) };
      for (const d of m[2].split(';')) {
        const i = d.indexOf(':');
        if (i < 1) continue;
        const p = d.slice(0, i).trim(), v = d.slice(i + 1).replace(/!important/g, '').trim();
        if (p && v) props[p] = v;
      }
      out.set(sel, props);
    }
    return out;
  }
  function handBlockOf(css) {
    const s = String(css || ''), a = s.indexOf(HAND_A), z = s.indexOf(HAND_Z);
    return a < 0 ? '' : s.slice(a + HAND_A.length, z > a ? z : s.length);
  }
  function handBlock(rules) {
    const lines = [...rules].map(([sel, p]) => `${sel} { ${Object.entries(p).map(([k, v]) => `${k}: ${v} !important;`).join(' ')} }`);
    return lines.length ? `${HAND_A}\n${lines.join('\n')}\n${HAND_Z}` : '';
  }
  // The css with this block in place of the old one (or first, when it had none).
  function withHand(css, block) {
    const s = String(css || ''), a = s.indexOf(HAND_A), z = s.indexOf(HAND_Z);
    const rest = a < 0 ? s : (s.slice(0, a) + (z > a ? s.slice(z + HAND_Z.length) : '')).trim();
    return [block, rest.trim()].filter(Boolean).join('\n');
  }
  // A site's Boosts (as Studio's 'get' lists them) with these hand rules merged in: into the first
  // Boost (what get_boost/set_boost act on), with the old «Studio · host» Boost folded into it.
  function handMerge(list, h, rules) {
    const all = (Array.isArray(list) ? list : []).map((b) => ({ ...b }));
    const legacy = all.filter((b) => handLegacy(b, h));
    const rest = all.filter((b) => !handLegacy(b, h));
    let target = rest[0];
    if (!target) { target = { host: h, name: h, enabled: true, css: '' }; rest.unshift(target); }
    const merged = handRules(handBlockOf(target.css));
    const add = (m) => { for (const [sel, p] of m) merged.set(sel, { ...(merged.get(sel) || {}), ...p }); };
    for (const b of legacy) add(handRules(b.css));
    add(rules instanceof Map ? rules : new Map(Object.entries(rules || {})));
    target.css = withHand(target.css, handBlock(merged));
    target.enabled = true;
    return rest;
  }
  // After a set_boost that left the block out: the first Boost with it back (null when it's there).
  function handKeep(list, h, block) {
    const all = (Array.isArray(list) ? list : []).filter((b) => !handLegacy(b, h));
    if (!block || !all.length || String(all[0].css || '').includes(HAND_A)) return null;
    const out = (Array.isArray(list) ? list : []).map((b) => ({ ...b }));
    const i = out.findIndex((b) => !handLegacy(b, h));
    out[i].css = withHand(out[i].css, block);
    return out;
  }

  // Keys and the file manager as this computer calls them: tokens in the words above ({SX}, {OPT},
  // {finder}) become ⇧⌘X / ⌥ / Finder on a Mac, Ctrl+Shift+X / Alt / «папке» elsewhere. Once, at start.
  const keysFor = (isMac, lang) => (isMac ? { '{SX}': '⇧⌘X', '{OPT}': '⌥', '{DK}': '⌥⌘K', '{finder}': 'Finder' }
    : { '{SX}': 'Ctrl+Shift+X', '{OPT}': 'Alt', '{DK}': 'Ctrl+Alt+K', '{finder}': lang === 'ko' ? '폴더' : lang === 'en' ? 'folder' : 'папке' });
  function forPlatform(isMac) {
    for (const lang of Object.keys(T)) {
      const map = keysFor(!!isMac, lang);
      const sub = (x) => (typeof x === 'string' ? x.replace(/\{SX\}|\{OPT\}|\{DK\}|\{finder\}/g, (k) => map[k]) : x);
      const deep = (v) => {
        if (typeof v === 'string') return sub(v);
        if (typeof v === 'function') { const f = v; return (...a) => deep(f(...a)); }
        if (Array.isArray(v)) return v.map(deep);
        if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = deep(v[k]); return v; }
        return v;
      };
      deep(T[lang]);
    }
  }

  const api = { T, forPlatform, taskName, permWords, stepWords, askWords, questionsOf, host, handWords, stepDetail, SITES, sitesIn, intent, siteName, siteUrl, HAND_A, HAND_Z, handRules, handBlock, handBlockOf, withHand, handMerge, handKeep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudioWords = api;
})(typeof window !== 'undefined' ? window : globalThis);
