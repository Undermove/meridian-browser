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
      // The first-run tour (Remix on the person's own site).
      tour: {
        name: 'Знакомство со Студией', ask: 'Проведите меня по Студии', start: 'Проведите меня по Студии',
        offer: 'Хотите, я покажу, что умеет Студия? Это около трёх минут — на живом сайте, все кнопки нажимаете вы.',
        show: 'Показать', later: 'Потом', laterToast: 'Экскурсию можно начать позже: подсказка «Проведите меня по Студии» под полем ввода',
        pick: 'Покажу Студию на живом сайте — около трёх минут. Все кнопки нажимаете вы, я подсвечиваю, какую. <b>На каком сайте пробуем?</b> Выберите ниже, вставьте адрес в поле или напишите в чат.',
        wiki: 'Википедия', addr: 'Адрес сайта', go: 'Открыть', urlCoach: 'Или вставьте адрес сюда', badSite: 'Нужен адрес сайта, например wikipedia.org',
        hint: 'Или словами в чат:', skip: 'Пропустить', next: 'Дальше', finish: 'Закончить',
        here: (h) => `Рядом — ${h}.`,
        rxOffer: 'И напоследок, по желанию, — <b>Ремикс</b>: он смешивает сайт с другим сайтом или идеей (около минуты, ИИ из вашей подписки). Показать?', rxShow: 'Показать Ремикс',
        remix: (h) => `<b>Ремикс</b> для ${h}: он смешивает сайт с другим сайтом или идеей — раскладка и стиль меняются, а содержимое остаётся. Нажмите <b>«Ремикс»</b> — кнопка подсвечена.`,
        remixW: 'сделай эту страницу в стиле YouTube',
        afterRemix: 'Сам сайт не изменился — ремикс видите только вы, он сохранён в «Мои ремиксы». А теперь превратим его в <b>мобильное приложение</b>: нажмите <b>«Приложение»</b>. Получится не картинка, а рабочий прототип — его можно листать и нажимать.',
        appW: 'сделай из этого мобильное приложение',
        appOn: 'Это приложение работает: полистайте, откройте карточку прямо на сайте. Вернуться к ремиксу — снова «Приложение».',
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
        end: 'Это всё основное. Всё это есть и в обычных вкладках, без Студии: значок <b>Ремикса</b> и <b>лупа инструментов</b> — справа в адресной строке ({SX}). Телефон — в инструментах.',
        done: 'Готово. Что попробуем дальше?',
        endOff: 'Это всё основное. Здесь, в Студии, инструменты работают всегда. В обычных вкладках инструменты дизайнера у вас выключены: включите их в Настройках, строка «Designer tools». Потом {SX} открывает их на любом сайте, а с зажатой {OPT} — лупа.',
        endFigma: 'Это всё основное. И дальше — <b>Claude может открыть вашу Figma рядом</b> и работать прямо в ваших файлах: напишите «Открой мою Figma, накидай экран…». Инструменты есть и в обычных вкладках: лупа справа в адресной строке ({SX}).',
        tries: [['Открой мою Figma', 'Открой мою Figma'], ['Сделай сайт теплее', 'Сделай сайт теплее'], ['Тёмная версия', 'Сделай тёмную версию сайта'], ['Проверь контраст', 'Проверь контраст']],
        noRemix: 'Ремикс сейчас не получился — ничего страшного, идём дальше.',
      },
      dock: {
        remix: 'Ремикс', remixTitle: 'Ремикс — смешать сайт с другим сайтом или идеей', app: 'Приложение', appTitle: 'Как приложение — ремикс превращается в рабочее мобильное приложение',
        tools: 'Инструменты', toolsTitle: 'Инструменты дизайнера: контраст, система, лупа, телефон · {SX}', ba: 'Было / Стало', baTitle: 'Показать сайт, каким он был, — и обратно',
        inTab: 'Открыть во вкладке', close: 'Убрать сайт', contrast: 'Контраст', system: 'Система', lens: 'Лупа', phone: 'Телефон', saveBrand: 'Сохранить как бренд',
        toolFailed: 'Инструменты не ответили — обновите страницу сайта и попробуйте ещё раз',
        closeTitle: 'Убрать сайт рядом. Вернуть — кнопкой «Инструменты» над полем ввода или {DK}',
        unfold: 'Инструменты ▸', unfoldTitle: 'Вернуть сайт рядом и инструменты · {DK}',
        rxOn: 'Ремикс включён', rxOrig: 'Показать оригинал', rxOrigTitle: 'На сайте рядом — ремикс. Показать сайт без него',
        rxOff: 'Показан оригинал', rxBack: 'Вернуть ремикс',
        phoneRemix: 'На телефоне — ремикс, как на сайте рядом. Оригинал — «Показать оригинал» в доке.', phoneOriginal: 'На телефоне — оригинал сайта, как рядом.',
      },
      rx: {
        busy: 'Claude сейчас работает в этой задаче — Ремикс не запускаю. Дождитесь ответа или начните новую задачу.',
        title: (h) => `Ремикс · ${h}`, q: 'С чем смешать?', popular: 'Популярные', tabs: 'Ваши вкладки', words: 'Или словами: «как журнал», «тёмная, крупные фото»',
        cost: 'Около минуты · ИИ из вашей подписки. Сам сайт не меняется — ремикс видите только вы.', go: 'Смешать', close: 'Закрыть', mixing: 'Смешиваю…',
        steps: (name) => [name ? `Снимаю паспорт стиля ${name}` : 'Разбираю идею', 'Читаю страницу: разделы, картинки, ссылки', 'Перестраиваю сетку и шапку', 'Проверяю контраст и пустые картинки'],
        appSteps: ['Беру ремикс за основу', 'Собираю экраны и нижние вкладки', 'Делаю карточки нажимаемыми'],
        done: (h, name) => `Готово: ${h} в стиле ${name || 'вашего описания'}. Сохранено в «Мои ремиксы».`,
        appDone: 'Готово: это работающее приложение — листайте и нажимайте прямо на сайте. Вернуться к ремиксу — снова «Приложение».',
        appOff: 'Вернул ремикс как был.', appNeedsRemix: 'Приложение строится из ремикса — сначала нажмите «Ремикс».',
        slow: 'Ремикс ещё работает — его панель у сайта показывает, на каком он шаге.',
        failed: 'Ремикс не ответил. Откройте его значок в адресной строке у сайта — там видно, что случилось.',
        taskName: (h, n, app) => (app ? `Приложение: ${h}` : `Ремикс: ${h}${n ? ` × ${n}` : ''}`),
        needWebsite: 'Ремикс работает с сайтами из интернета: откройте рядом сайт, например «открой Википедию».',
        original: 'Показать оригинал', remove: 'Убрать ремикс', removed: 'Ремикс убран', anyway: 'Показать как есть',
        rejected: (e) => `Ремикс сделан, но проверка его отклонила${e.trim() ? `: ${e.trim()}` : ''}. Можно посмотреть его всё равно.`,
        connect: 'Подключить Claude', opening: 'Открываю Ремикс у сайта', failedWhy: (e) => `Ремикс не получился: ${e}`,
        target: { site: 'Сайт', mobile: 'Мобильное приложение' }, appWish: 'Сделай из этого сайта мобильное приложение: экраны, нижние вкладки, нажимаемые карточки.',
        you: (name) => `Смешай с ${name}`, opened: (h) => `Открыл ${h} рядом.`,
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
          { id: 'remix', label: 'Ремикс: Википедия × YouTube', meta: 'около минуты', ai: true },
          { id: 'point', label: 'Ткни и скажи', meta: '20 секунд', ai: true },
          { id: 'system', label: 'Забрать систему сайта', meta: 'сразу' },
          { id: 'lens', label: 'Лупа и контраст', meta: 'сразу' },
          { id: 'shot', label: 'Снимок как баг', meta: 'сразу' },
          { id: 'app', label: 'Мобильное приложение из сайта', meta: 'около минуты', ai: true },
          { id: 'phone', label: 'Посмотреть на телефоне', meta: 'сайт, что рядом, в рамке телефона' },
        ],
        remix: {
          says: 'Смешаю Википедию с YouTube: лента, большие превью, чипы. Статьи и картинки — настоящие, с сайта.',
          cost: 'Тратит ваш AI в Meridian: 2 запроса, около минуты. Сайт меняется только у вас.',
          go: 'Смешать', opening: 'Открываю Википедию рядом', mixing: 'Ремикс смешивает — смотрите справа', slow: 'Ремикс ещё работает — его панель справа показывает, на каком он шаге',
          done: 'Готово: Википедия в стиле YouTube. Убрать ремикс или сравнить с оригиналом — кнопками над полем ввода.',
          url: 'https://ru.wikipedia.org/wiki/Заглавная_страница',
          wish: 'Сделай эту страницу в стиле YouTube.',
        },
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
        rxOffer: 'And last, if you like — <b>Remix</b>: it mixes the site with another site or an idea (about a minute, AI from your subscription). Show it?', rxShow: 'Show Remix',
        remix: (h) => `<b>Remix</b> for ${h}: it mixes the site with another site or an idea — the layout and style change, the content stays. Press <b>Remix</b> — the highlighted button.`,
        remixW: 'make this page in the style of YouTube',
        afterRemix: 'The site itself didn’t change — only you see the remix, and it’s saved in My remixes. Now let’s turn it into a <b>mobile app</b>: press <b>App</b>. It’s not a picture but a working prototype you can scroll and tap.',
        appW: 'make a mobile app out of this',
        appOn: 'This app works: scroll it, open a card right on the site. Back to the remix — press App again.',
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
        end: 'That’s the essentials. All of it is in ordinary tabs too, without Studio: the <b>Remix</b> icon and the <b>tools loupe</b> are on the right of the address bar ({SX}). The phone is in the tools.',
        done: 'Done. What shall we try next?',
        endOff: 'That’s the essentials. Here in Studio the tools always work. In ordinary tabs designer tools are off for you: turn them on in Settings › Designer tools. Then {SX} opens them on any site, and holding {OPT} shows the loupe.',
        endFigma: 'That’s the essentials. Next — <b>Claude can open your Figma beside Studio</b> and work right in your files: write “Open my Figma, sketch a screen…”. The tools are in ordinary tabs too: the loupe on the right of the address bar ({SX}).',
        tries: [['Open my Figma', 'Open my Figma'], ['Make the site warmer', 'Make the site warmer'], ['Dark version', 'Make a dark version of the site'], ['Check contrast', 'Check the contrast']],
        noRemix: 'Remix didn’t work out this time — no problem, let’s go on.',
      },
      dock: {
        remix: 'Remix', remixTitle: 'Remix — mix the site with another site or an idea', app: 'App', appTitle: 'As an app — the remix becomes a working mobile app',
        tools: 'Tools', toolsTitle: 'Designer tools: contrast, system, loupe, phone · {SX}', ba: 'Before / After', baTitle: 'Show the site as it was — and back',
        inTab: 'Open in a tab', close: 'Remove the site', contrast: 'Contrast', system: 'System', lens: 'Loupe', phone: 'Phone', saveBrand: 'Save as brand',
        toolFailed: 'The tools didn’t answer — reload the site and try again',
        closeTitle: 'Remove the site beside Studio. Bring it back with «Tools» above the input or {DK}',
        unfold: 'Tools ▸', unfoldTitle: 'Bring back the site beside Studio and its tools · {DK}',
        rxOn: 'Remix on', rxOrig: 'Show the original', rxOrigTitle: 'The site beside Studio shows a remix. Show it without',
        rxOff: 'Showing the original', rxBack: 'Bring the remix back',
        phoneRemix: 'The phone shows the remix, as the site beside Studio does. The original: «Show the original» in the dock.', phoneOriginal: 'The phone shows the original site, as beside Studio.',
      },
      rx: {
        busy: 'Claude is working in this task — Remix won’t start now. Wait for the answer or start a new task.',
        title: (h) => `Remix · ${h}`, q: 'Mix with what?', popular: 'Popular', tabs: 'Your tabs', words: 'Or in words: “like a magazine”, “dark, big photos”',
        cost: 'About a minute · AI from your subscription. The site itself doesn’t change — only you see the remix.', go: 'Mix', close: 'Close', mixing: 'Mixing…',
        steps: (name) => [name ? `Taking ${name}’s style passport` : 'Working out the idea', 'Reading the page: sections, pictures, links', 'Rebuilding the grid and the header', 'Checking contrast and empty pictures'],
        appSteps: ['Taking the remix as the base', 'Building screens and bottom tabs', 'Making the cards tappable'],
        done: (h, name) => `Done: ${h} in the style of ${name || 'your description'}. Saved in My remixes.`,
        appDone: 'Done: this is a working app — scroll and tap right on the site. Back to the remix — press App again.',
        appOff: 'Put the remix back as it was.', appNeedsRemix: 'The app is built from a remix — press Remix first.',
        slow: 'Remix is still working — its panel by the site shows the step.',
        failed: 'Remix didn’t answer. Open its icon in the address bar by the site — it shows what happened.',
        taskName: (h, n, app) => (app ? `App: ${h}` : `Remix: ${h}${n ? ` × ${n}` : ''}`),
        needWebsite: 'Remix works with websites: open one beside Studio, like “open Wikipedia”.',
        original: 'Show the original', remove: 'Remove the remix', removed: 'Remix removed', anyway: 'Show it as is',
        rejected: (e) => `Remix made a version, but the check turned it down${e.trim() ? `: ${e.trim()}` : ''}. You can see it anyway.`,
        connect: 'Connect Claude', opening: 'Opening Remix by the site', failedWhy: (e) => `Remix didn’t work: ${e}`,
        target: { site: 'Site', mobile: 'Mobile app' }, appWish: 'Make a mobile app out of this site: screens, bottom tabs, tappable cards.',
        you: (name) => `Mix with ${name}`, opened: (h) => `Opened ${h} beside Studio.`,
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
          { id: 'remix', label: 'Remix: Wikipedia × YouTube', meta: 'about a minute', ai: true },
          { id: 'point', label: 'Point and say', meta: '20 seconds', ai: true },
          { id: 'system', label: 'Take the site’s system', meta: 'instant' },
          { id: 'lens', label: 'Loupe and contrast', meta: 'instant' },
          { id: 'shot', label: 'Snapshot as a bug', meta: 'instant' },
          { id: 'app', label: 'A mobile app from the site', meta: 'about a minute', ai: true },
          { id: 'phone', label: 'See it on a phone', meta: 'the site beside Studio in a phone frame' },
        ],
        remix: {
          says: 'I’ll mix Wikipedia with YouTube: a feed, big previews, chips. The articles and pictures stay real, from the site.',
          cost: 'Uses your AI in Meridian: 2 requests, about a minute. The site changes only for you.',
          go: 'Mix', opening: 'Opening Wikipedia beside Studio', mixing: 'Remix is mixing — watch on the right', slow: 'Remix is still working — its panel on the right shows the step',
          done: 'Done: Wikipedia as YouTube. Remove the remix or compare it with the original with the buttons above the box.',
          url: 'https://en.wikipedia.org/wiki/Main_Page',
          wish: 'Make this page in the style of YouTube.',
        },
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

  const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const base = (p) => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
  const clip = (s, n = 60) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  // [icon, done text, doing text] for a step, in `lang`.
  function stepWords(tool, input, lang) {
    const ru = lang === 'ru';
    const i = input || {};
    const f = base(i.file_path || i.notebook_path || i.path);
    const site = host(i.url);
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
      if (p === 'background-color' || p === 'color') out.push(`${ru ? 'цвет' : 'colour'} ${v}`);
      else if (p === 'font-size') out.push(`${ru ? 'текст' : 'text'} ${v}`);
      else if (p === 'border-radius') out.push(`${ru ? 'скругление' : 'corners'} ${v}`);
      else if (/^padding-(left|right)$/.test(p)) { const t = `${ru ? 'отступы по бокам' : 'side spacing'} ${v}`; if (!out.includes(t)) out.push(t); }
      else if (/^padding-(top|bottom)$/.test(p)) { const t = `${ru ? 'отступы сверху и снизу' : 'top and bottom spacing'} ${v}`; if (!out.includes(t)) out.push(t); }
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


  // Sites Studio knows by name (the words in the chat; Remix's popular sources are `popular`).
  const SITES = [
    { id: 'wiki', re: /википед|wikipedia|(^|\s)вики(\s|$)/i, name: { ru: 'Википедия', en: 'Wikipedia' }, url: { ru: 'https://ru.wikipedia.org/wiki/Заглавная_страница', en: 'https://en.wikipedia.org/wiki/Main_Page' } },
    { id: 'youtube', re: /youtube|ютуб/i, name: 'YouTube', url: 'https://www.youtube.com/', popular: true, color: '#ff0033', letter: '▶' },
    { id: 'apple', re: /apple|эппл|эпл(\s|$)/i, name: 'Apple', url: 'https://www.apple.com/', popular: true, color: '#1d1d1f', letter: 'A' },
    { id: 'airbnb', re: /airbnb|эйрбнб/i, name: 'Airbnb', url: 'https://www.airbnb.com/', popular: true, color: '#ff385c', letter: 'a' },
    { id: 'spotify', re: /spotify|спотифа[йя]/i, name: 'Spotify', url: 'https://open.spotify.com/', popular: true, color: '#1db954', letter: 'S' },
    { id: 'notion', re: /notion|ноушен/i, name: 'Notion', url: 'https://www.notion.so/', popular: true, color: '#37352f', letter: 'N' },
    { id: 'github', re: /github|гитхаб/i, name: 'GitHub', url: 'https://github.com/' },
    { id: 'mdn', re: /\bmdn\b/i, name: 'MDN', url: 'https://developer.mozilla.org/' },
  ];
  const siteName = (s, lang) => (typeof s.name === 'string' ? s.name : s.name[lang === 'en' ? 'en' : 'ru']);
  const siteUrl = (s, lang) => (typeof s.url === 'string' ? s.url : s.url[lang === 'en' ? 'en' : 'ru']);
  const DOMAIN = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s«»"]*)?)/gi;
  // The sites named in a message, in the order they come: {id?, name, url, popular?}.
  function sitesIn(text, lang) {
    const out = [];
    for (const s of SITES) { const m = String(text).match(s.re); if (m) out.push({ at: m.index, id: s.id, name: siteName(s, lang), url: siteUrl(s, lang), popular: !!s.popular }); }
    for (const m of String(text).matchAll(DOMAIN)) {
      if (out.some((x) => Math.abs(x.at - m.index) < 3)) continue;
      const url = /^https?:/i.test(m[1]) ? m[1] : `https://${m[1]}`;
      out.push({ at: m.index, id: '', name: host(url), url, popular: false });
    }
    return out.sort((a, b) => a.at - b.at).map(({ at, ...x }) => x);
  }
  // What a short message in the Studio chat asks of Studio itself (not of Claude), or null:
  // remix (base site, source, wish), app, contrast, brand, phone, ba, open (a site beside Studio).
  // Only explicit commands, at the very start of the message, with a named site (or «this page»):
  // «сделай ремикс…», «смешай X и Y», «сделай X в стиле Y», «сделай мобильное приложение из X».
  // Anything else — a brief that happens to say «приложение» or «в стиле» — is Claude's.
  function intent(text, lang = 'ru') {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 120) return null;
    const low = t.toLowerCase().replace(/[.!…]+$/, '');
    const names = sitesIn(t, lang).filter((x) => !/(^|\.)figma\.com$/i.test(host(x.url)));
    const THIS = '(?:эт(?:у|от|ой|ого|о)(?: страниц[уыи]| сайт[ау]?)?|this(?: page| site)?|it)';
    // Remix: the word itself first; or «смешай/mix» + a named site; or «сделай X в стиле <site>».
    const rxWord = /^(?:(?:сделай|запусти|давай)\s+)?(?:ремикс|remix)(?=\s|$|[,:])|^(?:make|do|start)\s+a\s+remix\b/.test(low);
    const mixWord = /^(?:смешай|скрести|mix)\s/.test(low) && names.length >= 1;
    const styleM = low.match(/^(?:сделай|преврати|переделай|make|turn|restyle)\s+(.{1,40}?)\s+(?:в стиле|под|in the style of|like)\s+(.+)$/);
    const styled = !!styleM && names.length >= 1 && !!sitesIn(styleM[2], lang).length
      && (new RegExp(`^${THIS}$`).test(styleM[1]) || sitesIn(styleM[1], lang).length === 1);
    if (rxWord || mixWord || styled) {
      const base = names.length >= 2 ? names[0] : null;
      const src = names.length >= 2 ? names[1] : names[0] || null;
      return { kind: 'remix', base, src, wish: src && src.popular ? '' : t };
    }
    // A mobile app out of a named site (or the page beside Studio): «сделай мобильное приложение из X».
    const APP = '(?:мобильное\\s+)?приложение|(?:a\\s+)?(?:mobile\\s+)?app';
    const appOf = new RegExp(`^(?:сделай|преврати|собери|make|turn|build)\\s+(?:${APP})\\s+(?:из|out of|from)\\s+(.+)$`).exec(low)
      || new RegExp(`^(?:сделай|собери)\\s+из\\s+(.+?)\\s+(?:${APP})$`).exec(low)
      || new RegExp(`^(?:turn|make)\\s+(.+?)\\s+into\\s+(?:${APP})$`).exec(low);
    if (appOf) {
      const of = appOf[1].trim();
      const named = sitesIn(of, lang).filter((x) => !/(^|\.)figma\.com$/i.test(host(x.url)));
      if (named.length === 1 && of.split(' ').length <= 3) return { kind: 'app', base: named[0] };
      if (new RegExp(`^${THIS}$`).test(of)) return { kind: 'app', base: null };
      return null;
    }
    if (/^(?:проверь|check)\s+(?:the\s+)?(?:контраст|contrast)(?:\s+(?:здесь|тут|here|on this page|на этой странице))?$/.test(low)) return { kind: 'contrast' };
    if (new RegExp(`^(?:забери|возьми|сохрани|сними|take|grab|save)\\s+(?:the\\s+)?(?:бренд|brand)(?:\\s+(?:с|from)\\s+${THIS})?$`).test(low)) return { kind: 'brand' };
    if (new RegExp(`^(?:покажи|открой|show|open)(?:\\s+${THIS})?\\s+(?:на телефоне|в телефоне|on (?:a|the) phone)$`).test(low)) return { kind: 'phone' };
    if (/^(?:покажи,?\s+как было|как было|было\s*\/?\s*стало|before\s*\/?\s*after|show it as it was|as it was)$/.test(low)) return { kind: 'ba' };
    // «открой мою Figma»: Figma beside Studio (Claude then works in the person's own files there).
    if (/^(?:открой|покажи|open|show)(?:\s+(?:мою|my))?\s+(?:фигму|фигма|figma)(?:\s+(?:файлы|files))?$/.test(low)) return { kind: 'open', site: { id: 'figma', name: 'Figma', url: 'https://www.figma.com/files/recent', popular: false } };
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
    : { '{SX}': 'Ctrl+Shift+X', '{OPT}': 'Alt', '{DK}': 'Ctrl+Alt+K', '{finder}': lang === 'en' ? 'folder' : 'папке' });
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
