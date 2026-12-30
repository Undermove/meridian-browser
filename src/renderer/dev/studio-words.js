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
      claude: 'Claude', you: 'Вы',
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
      ownFiles: 'Работать с моими файлами…',
      ownTitle: 'Работать с вашими файлами', ownHint: 'Выберите папку с файлами. Claude будет работать с копиями файлов из этой папки, оригиналы не тронет.', ownPick: 'Выбрать папку',
      reveal: 'Показать в {finder}', more: 'Ещё',

      // The first-run tour (on the person's own site).

      dock: {
        tools: 'Инструменты', toolsTitle: 'Инструменты страницы: контраст, система, лупа, телефон · {SX}', ba: 'Было / Стало', baTitle: 'Показать сайт, каким он был, — и обратно',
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
        screenAskTitle: 'Claude ждёт вашего ответа', screenAllow: 'Разрешить', screenDeny: 'Запретить', screenTerm: 'Показать терминал',
        answerFirst: 'Сначала ответьте Claude на вопрос выше — сообщение подождёт в поле.',
        modeTitle: 'Как Claude работает в этой задаче',
        attachBtn: 'Добавить файлы', attach: (paths, pics) => `${pics ? 'Картинки' : 'Файлы'} к задаче (прочитай их):\n${paths.map((x) => `- ${x}`).join('\n')}`, attached: (n, pic) => `${pic ? 'картинка' : 'файл'}: ${n}`, attachNo: 'Не все файлы добавились: папка, пустой файл или больше 50 МБ.', unattach: 'Убрать',
      },
      // «Попробуйте»: one-click demos on the empty table. `ai` ones spend the person's AI (said honestly).

      // Starters: each one complete, with what it needs asked inline and a result you see.
      // need: 'site' (an open tab or an address) | 'text' (a few words) | '' (runs at once).

      allow: 'Разрешить', once: 'Только в этот раз', no: 'Нет', allowed: 'Разрешено', denied: 'Не разрешено',
      answerInWorkbench: 'Ответить можно в Workbench', openWorkbench: 'Открыть Workbench',
      inTab: 'Во вкладке', trustFailed: 'Не получилось ответить на вопрос о папке — ответьте в Workbench',
      allowOnce: 'Разрешить', allowTask: 'Разрешить всегда для этой задачи', allowTaskAdds: '«Разрешить всегда для этой задачи» добавит правила:', whyAsk: 'Почему спрашиваем?',
      qAsks: 'Claude спрашивает', qOwn: 'Своими словами — в Workbench', qSend: 'Ответить', qAnswered: 'Ответ',
      filesTitle: 'Файлы по ходу работы', created: 'новый', changed: 'изменён', shot: 'скриншот', shots: 'Снимки', shotBefore: 'Было', shotAfter: 'Стало', wipeHint: 'было ← шторка → стало',
      siteShow: 'Показать сайт', siteHide: 'Скрыть сайт', siteRight: (h) => `${h} открыт справа`,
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

      showPage: 'Открыть рядом', pageAlongside: 'Открыта рядом со Студией — меняется вместе с задачей.', outsideFolder: 'Этот файл лежит вне папки задачи: показать его здесь не получится.',
      splitter: 'Ширина чата', tasksSplitter: 'Ширина списка задач', splitterHint: 'Потяните, чтобы изменить ширину; двойной щелчок — как было',
      step: (i, n) => `шаг ${i} из ${n}`,

      openFile: 'Показать в папке', taskFallback: 'Без названия', notStarted: 'Не удалось запустить Claude',
      details: 'Подробнее',

      point: 'Ткни и скажи', pointTitle: 'Покажите на странице, что поменять: скажите словами или поправьте руками', pointNoSite: 'Сначала откройте сайт рядом',
      tasksShow: 'Список задач', rename: 'Переименовать', deleteTask: 'Удалить', undoDelete: 'Отменить',
      renameHint: 'Нажмите, чтобы переименовать', pastTasks: 'Прошлые чаты', pastNone: 'Прошлых чатов пока нет', pastOpen: 'Открыть снова',
      dot: { needs: 'Ждёт вашего ответа', work: 'Claude работает', done: 'Готово — вы ещё не смотрели' },
      deleted: (n) => `Задача «${n}» удалена`,
      handChip: (n, h) => `Правки руками: ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'элемент' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'элемента' : 'элементов'}${h ? ` на ${h}` : ''}`,
      aboutChip: (n, h) => `Показано на странице: ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'элемент' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'элемента' : 'элементов'}${h ? ` · ${h}` : ''}`,
      anElement: 'элемент',

      pickTitle: 'Выбрать элемент на странице — сообщение будет про него', unpick: 'Убрать выбор',
      pinYes: (n, t) => `Да, сделай то, что ты предложил в пине ${n}: ${t}`, andMore: (n) => `и ещё ${n}`,
      handTitle: 'Вы поправили руками:', handNext: 'Claude узнает об этом со следующим сообщением.',
      handPrompt: (host, lines) => `Я поправил руками на странице ${host}. Это уже в Boost сайта (тот же, что показывает get_boost), в блоке между «/* Studio · hand edits */» и «/* /Studio · hand edits */». Сохраняй этот блок как есть: свои правила добавляй после него, не перезаписывай:\n${lines}`,
      sayPrompt: (host, list, text) => `На странице ${host} я показал на:\n${list}\n\n${text}\n\nМеняй только это (через Boost на этом сайте), остальное не трогай.`,
      brand: 'Бренд', palette: 'Палитра', fonts: 'Шрифты', remove: 'Убрать',

      figmaOpen: 'Открыть Figma',

      cards: 'Карточки', chat: 'Чат', all: 'Все', look: 'Посмотреть',

      trustTitle: 'Разрешить Claude работать в этой папке?', trustDetail: (n) => `Claude будет смотреть файлы в папке ${n} и спрашивать, прежде чем что-то поменять.`,
    },
    en: {
      studio: 'Studio', workbench: 'Workbench', tasks: 'Tasks', newTask: 'New task',
      placeholder: 'Say what to do…', send: 'Send', stop: 'Stop',
      claude: 'Claude', you: 'You',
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
      ownFiles: 'Work with my files…',
      ownTitle: 'Work with your files', ownHint: 'Pick a folder with your files. Claude works on copies of the files in it and leaves the originals as they are.', ownPick: 'Choose a folder',
      reveal: 'Show in {finder}', more: 'More',

      dock: {
        tools: 'Tools', toolsTitle: 'Page tools: contrast, system, loupe, phone · {SX}', ba: 'Before / After', baTitle: 'Show the site as it was — and back',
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
        screenAskTitle: 'Claude is waiting for your answer', screenAllow: 'Allow', screenDeny: 'Deny', screenTerm: 'Show the terminal',
        answerFirst: 'Answer Claude’s question above first — your message waits in the box.',
        modeTitle: 'How Claude works in this task',
        attachBtn: 'Add files', attach: (paths, pics) => `${pics ? 'Pictures' : 'Files'} for the task (read them):\n${paths.map((x) => `- ${x}`).join('\n')}`, attached: (n, pic) => `${pic ? 'picture' : 'file'}: ${n}`, attachNo: 'Some files weren’t added: a folder, an empty file or one over 50 MB.', unattach: 'Remove',
      },

      allow: 'Allow', once: 'Just this once', no: 'No', allowed: 'Allowed', denied: 'Not allowed',
      answerInWorkbench: 'This one is answered in the Workbench', openWorkbench: 'Open Workbench',
      inTab: 'In a tab', trustFailed: 'Couldn’t answer the folder question here — answer it in the Workbench',
      allowOnce: 'Allow', allowTask: 'Always allow for this task', allowTaskAdds: '“Always allow for this task” adds these rules:', whyAsk: 'Why are we asking?',
      qAsks: 'Claude asks', qOwn: 'In my own words — Workbench', qSend: 'Answer', qAnswered: 'Answer',
      filesTitle: 'Files from this task', created: 'new', changed: 'changed', shot: 'screenshot', shots: 'Snapshots', shotBefore: 'Before', shotAfter: 'After', wipeHint: 'before ← drag → after',
      siteShow: 'Show the site', siteHide: 'Hide the site', siteRight: (h) => `${h} is open on the right`,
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

      showPage: 'Open alongside', pageAlongside: 'Open next to Studio — it changes along with the task.', outsideFolder: 'This file is outside the task’s folder: it can’t be shown here.',
      splitter: 'Chat width', tasksSplitter: 'Task list width', splitterHint: 'Drag to change the width; double-click to reset',
      step: (i, n) => `step ${i} of ${n}`,

      openFile: 'Show in folder', taskFallback: 'Untitled', notStarted: 'Couldn’t start Claude',
      details: 'Details',

      point: 'Point and say', pointTitle: 'Show on the page what to change: say it, or change it by hand', pointNoSite: 'Open the site alongside first',
      tasksShow: 'Task list', rename: 'Rename', deleteTask: 'Delete', undoDelete: 'Undo',
      renameHint: 'Click to rename', pastTasks: 'Past chats', pastNone: 'No past chats yet', pastOpen: 'Open again',
      dot: { needs: 'Waiting for your answer', work: 'Claude is working', done: 'Done — not looked at yet' },
      deleted: (n) => `Task “${n}” deleted`,
      handChip: (n, h) => `Changed by hand: ${n} ${n === 1 ? 'element' : 'elements'}${h ? ` on ${h}` : ''}`,
      aboutChip: (n, h) => `Pointed at: ${n} ${n === 1 ? 'element' : 'elements'}${h ? ` · ${h}` : ''}`,
      anElement: 'an element',

      pickTitle: 'Pick an element on the page — your message will be about it', unpick: 'Clear the pick',
      pinYes: (n, t) => `Yes, do what you suggested in pin ${n}: ${t}`, andMore: (n) => `and ${n} more`,
      handTitle: 'You changed by hand:', handNext: 'Claude hears about it with the next message.',
      handPrompt: (host, lines) => `I changed these by hand on ${host}. They are already in the site's Boost (the one get_boost shows), in the block between "/* Studio · hand edits */" and "/* /Studio · hand edits */". Keep that block as it is: add your rules after it, never overwrite it:\n${lines}`,
      sayPrompt: (host, list, text) => `On ${host} I pointed at:\n${list}\n\n${text}\n\nChange only that (through a Boost on this site), leave the rest.`,
      brand: 'Brand', palette: 'Palette', fonts: 'Fonts', remove: 'Remove',

      figmaOpen: 'Open Figma',

      cards: 'Cards', chat: 'Chat', all: 'All', look: 'Look',

      trustTitle: 'Let Claude work in this folder?', trustDetail: (n) => `Claude will look at the files in ${n} and ask before it changes anything.`,
    },
  };

  // Keep fallback strings separate: forPlatform replaces shortcuts in place.
  const korean = {
    studio: '스튜디오', workbench: '워크벤치', tasks: '작업', newTask: '새 작업',
    placeholder: '할 일을 입력하세요…', send: '보내기', stop: '중지', you: '나',

    ago: n => n < 1 ? '방금' : n < 60 ? `${n}분 전` : n < 1440 ? `${Math.floor(n / 60)}시간 전` : n < 2880 ? '어제' : `${Math.floor(n / 1440)}일 전`,
    earlier: '이전 내용 보기', allFiles: n => `전체 보기 (${n}개)`,
    homeFailed: '작업 폴더를 만들지 못했습니다', retry: '다시 시도',
    ownFiles: '내 파일로 작업하기…',
    ownTitle: '내 파일로 작업하기', ownHint: '파일이 있는 폴더를 선택하세요. Claude는 복사본으로 작업하며 원본은 그대로 둡니다.', ownPick: '폴더 선택',
    reveal: '{finder}에서 보기', more: '더 보기',

    dock: {
      tools: '도구', toolsTitle: '디자인 도구 · 대비, 시스템, 돋보기, 휴대전화 · {SX}', ba: '변경 전 / 후', baTitle: '원래 사이트와 변경된 모습 비교',
      inTab: '탭에서 열기', close: '사이트 닫기', contrast: '대비', system: '시스템', lens: '돋보기', phone: '휴대전화', saveBrand: '브랜드로 저장',
      toolFailed: '도구가 응답하지 않습니다. 사이트를 새로고침하고 다시 시도하세요.',
      closeTitle: '스튜디오 옆 사이트를 닫습니다. 입력란 위의 ‘도구’ 또는 {DK}로 다시 열 수 있습니다.',
      unfold: '도구 ▸', unfoldTitle: '사이트와 도구 다시 열기 · {DK}',
      needSite: '먼저 스튜디오 옆에 사이트를 여세요. ‘위키백과 열어 줘’처럼 입력하세요.',
      phoneOriginal: '휴대전화에도 원본 사이트가 표시됩니다.',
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
      screenAskTitle: 'Claude가 답변을 기다리고 있습니다', screenAllow: '허용', screenDeny: '거부', screenTerm: '터미널 보기',
      answerFirst: '위의 Claude 질문에 먼저 답하세요. 메시지는 입력란에 보관됩니다.',
      modeTitle: '이 작업에서 Claude가 작업하는 방식', attachBtn: '파일 추가', attached: (n, pic) => `${pic ? '이미지' : '파일'} ${n}`,
      attachNo: '일부 파일을 추가하지 못했습니다. 폴더이거나 비어 있거나 50MB를 초과합니다.', unattach: '삭제',
    },

    busy: 'Claude가 아직 작업 중입니다. 작업이 끝나면 보냅니다.',
    pageAlongside: '스튜디오 옆에서 열기 · 작업과 함께 바뀝니다', splitterHint: '드래그하면 너비를 바꾸고 두 번 클릭하면 초기화합니다.',

    handChip: (n, h) => `직접 변경한 항목 ${n}개 · ${h}`, aboutChip: (n, h) => `선택한 요소 ${n}개 · ${h}`,

    pickTitle: '페이지에서 요소를 선택하면 해당 요소에 대해 메시지를 보낼 수 있습니다.', handNext: '다음 메시지를 보낼 때 Claude에게 전달됩니다.',

    allow: '허용', once: '이번만 허용', no: '아니요', allowed: '허용됨', denied: '거부됨',
    answerInWorkbench: '워크벤치에서 답하세요', openWorkbench: '워크벤치 열기', inTab: '탭에서 열기', trustFailed: '폴더 접근 요청에 답하지 못했습니다',
    allowOnce: '허용', allowTask: '이 작업에서 항상 허용', allowTaskAdds: '이 작업에서 항상 허용하면 다음 규칙이 추가됩니다.',
    whyAsk: '왜 묻나요?', qAsks: 'Claude의 질문', qOwn: '워크벤치에서 직접 답하기', qSend: '답변 보내기', qAnswered: '답변',
    filesTitle: '이 작업의 파일', created: '새 파일', changed: '변경됨', shot: '스크린샷', shots: '스냅샷', shotBefore: '변경 전', shotAfter: '변경 후',
    wipeHint: '변경 전 ← 드래그 → 변경 후', siteShow: '사이트 보기', siteHide: '사이트 숨기기',
    siteRight: h => `오른쪽에 ${h} 사이트를 열었습니다`,
    before: '변경 전', after: '변경 후', undo: '실행 취소', undoTitle: '변경 전 사이트로 복원',
    place: { app: '앱 실행 중', appFile: '앱 준비 완료', open: '열기', liveBeside: '오른쪽에서 실행 중', phone: '휴대전화 화면', full: '전체 너비', figma: 'Claude가 Figma 파일에서 작업 중입니다', figmaOpen: 'Figma에서 열기', besideHint: '작업 중인 Figma 파일, 사이트 또는 앱이 오른쪽에 표시됩니다.' },
    viewer: { shot: 'Claude가 찍은 스크린샷', notes: 'Claude의 메모', picture: 'Claude가 만든 이미지', file: 'Claude가 작성한 파일', notesLine: n => `Claude의 작업 메모 · ${n}`, reveal: '{finder}에서 보기', copy: '복사', copied: '복사됨', close: '닫기', showPage: '옆에 열기' },
    live: { starting: 'Claude 시작 중…', thinking: '답변 준비 중', after: x => `${x} 이후 생각 중`, secs: n => n < 60 ? `${n}초` : `${Math.floor(n / 60)}분 ${n % 60}초`, stuckTitle: 'Claude가 아직 답하지 않았습니다', stuckText: '메시지가 전달되지 않았거나 Claude Code가 터미널에서 입력을 기다리고 있습니다.', stuckRetry: '다시 보내기', stuckTerm: '터미널 보기' },
    working: '작업 중…', waiting: '응답 필요', done: '완료', idle: '완료', queued: '대기 중', showPage: '옆에 열기',
    outsideFolder: '작업 폴더 밖에 있는 파일입니다', splitter: '채팅 너비', tasksSplitter: '작업 목록 너비', step: (i,n) => `전체 ${n}단계 중 ${i}단계`,
    openFile: '폴더에서 보기', taskFallback: '제목 없음', notStarted: 'Claude를 시작하지 못했습니다', details: '세부 정보',

    point: '선택하고 설명하기', pointTitle: '페이지에서 변경할 대상 선택', pointNoSite: '먼저 사이트를 옆에 여세요', tasksShow: '작업 목록',
    rename: '이름 변경', deleteTask: '삭제', undoDelete: '실행 취소', renameHint: '클릭하여 이름 변경', pastTasks: '지난 채팅', pastNone: '지난 채팅이 없습니다', pastOpen: '다시 열기',
    dot: { needs: '답변 대기 중', work: 'Claude 작업 중', done: '완료 · 미확인' }, deleted: n => `‘${n}’ 작업을 삭제했습니다`,
    anElement: '요소',
    unpick: '선택 해제', andMore: n => `외 ${n}개`, handTitle: '직접 변경한 항목',
    brand: '브랜드', palette: '색상표', fonts: '글꼴', remove: '삭제',

    figmaOpen: 'Figma 열기',

    cards: '카드', chat: '채팅', all: '전체', look: '보기',

    trustTitle: '이 폴더에서 Claude의 작업을 허용할까요?', trustDetail: n => `Claude가 ${n} 폴더의 파일을 확인하고 변경하기 전에 허락을 요청합니다.`,
  };
  function withFallback(en, local) {
    if (Array.isArray(en)) return local ?? en.map(x => withFallback(x));
    if (en && typeof en === 'object') {
      return Object.fromEntries(Object.entries(en).map(([k, v]) => [k, withFallback(v, local?.[k])]));
    }
    return local ?? en;
  }
  // Simplified Chinese, the same way: anything left out falls back to English.
  const chinese = {
    studio: 'Studio', workbench: 'Workbench', tasks: '任务', newTask: '新任务',
    placeholder: '说说要做什么…', send: '发送', stop: '停止', you: '你',

    ago: n => n < 1 ? '刚刚' : n < 60 ? `${n} 分钟前` : n < 1440 ? `${Math.floor(n / 60)} 小时前` : n < 2880 ? '昨天' : `${Math.floor(n / 1440)} 天前`,
    earlier: '显示更早的内容', allFiles: n => `全部显示（${n}）`,
    homeFailed: '无法创建任务文件夹', retry: '重试',
    ownFiles: '使用我的文件…',
    ownTitle: '使用你的文件', ownHint: '选择存放文件的文件夹。Claude 会使用其中文件的副本，不会改动原件。', ownPick: '选择文件夹',
    reveal: '在{finder}中显示', more: '更多',

    dock: {
      tools: '工具', toolsTitle: '设计工具 · 对比度、系统、放大镜、手机 · {SX}', ba: '前 / 后', baTitle: '对比原网站和修改后的样子',
      inTab: '在标签页中打开', close: '关闭网站', contrast: '对比度', system: '系统', lens: '放大镜', phone: '手机', saveBrand: '保存为品牌',
      toolFailed: '工具没有响应。请刷新网站后重试。',
      closeTitle: '关闭 Studio 旁边的网站。可通过输入框上方的“工具”或 {DK} 重新打开。',
      unfold: '工具 ▸', unfoldTitle: '重新打开网站和工具 · {DK}',
      needSite: '请先在 Studio 旁边打开一个网站，例如输入“打开维基百科”。',
      phoneOriginal: '手机上也显示原网站。',
    },
    who: {
      title: '由哪个智能体来做', more: '更多…', own: '使用智能体自己设置的模型', signIn: '需要登录 · 将打开智能体的窗口',
      newTaskHint: '开始新任务', newTask: n => `新任务 · ${n}`, install: '安装 · 将打开 Workbench',
      note: 'Claude Code 以外的智能体使用各自设置的模型。开始任务的智能体会一直负责到底。',
      screenNote: '这是智能体屏幕上显示的回答，不会在这台电脑上留下记录。',
    },
    cc: {
      edit: '编辑', editTitle: '回到这条消息并修改', editQ: '回到这条消息？',
      editWhat: '此后 Claude 的步骤、回答和文件改动都会被撤销。',
      editGo: '回到这里并修改', editCancel: '取消', editBusy: '正在回退…',
      edited: n => `已回到这条消息，撤销了 ${n} 个步骤和文件改动。修改后再发送。`,
      editFailed: 'Claude Code 没能打开消息列表。请在它完成后重试。',
      modes: { ask: '先询问', edits: '自动编辑', plan: '先做计划', auto: '自动' },
      modeHints: { ask: '每次修改前都会询问', edits: '这个任务的文件直接修改，其他操作先征求同意。', plan: '先提出计划，你同意之前不做任何修改', auto: '自己判断什么需要询问' },
      screenAskTitle: 'Claude 在等你回答', screenAllow: '允许', screenDeny: '拒绝', screenTerm: '查看终端',
      answerFirst: '请先回答上面 Claude 的问题。你的消息会保留在输入框中。',
      modeTitle: 'Claude 在这个任务中的工作方式', attachBtn: '添加文件', attached: (n, pic) => `${pic ? '图片' : '文件'} ${n}`,
      attachNo: '有些文件没能添加：它们是文件夹、空文件或超过 50 MB。', unattach: '移除',
    },

    busy: 'Claude 还在工作，完成后就会发送。',
    pageAlongside: '在 Studio 旁边打开 · 随任务一起变化', splitterHint: '拖动可调整宽度，双击恢复默认。',

    handChip: (n, h) => `你亲手改动了 ${n} 处 · ${h}`, aboutChip: (n, h) => `已选择 ${n} 个元素 · ${h}`,

    pickTitle: '在页面上选择一个元素，然后针对它发送消息。', handNext: '会随下一条消息一起发给 Claude。',

    allow: '允许', once: '仅此一次', no: '不允许', allowed: '已允许', denied: '已拒绝',
    answerInWorkbench: '在 Workbench 中回答', openWorkbench: '打开 Workbench', inTab: '在标签页中打开', trustFailed: '没能回应文件夹访问请求',
    allowOnce: '允许', allowTask: '在这个任务中始终允许', allowTaskAdds: '选择“在这个任务中始终允许”会添加以下规则：',
    whyAsk: '为什么要询问？', qAsks: 'Claude 的问题', qOwn: '在 Workbench 中自己回答', qSend: '发送回答', qAnswered: '回答',
    filesTitle: '这个任务的文件', created: '新建', changed: '已修改', shot: '截图', shots: '截图', shotBefore: '修改前', shotAfter: '修改后',
    wipeHint: '修改前 ← 拖动 → 修改后', siteShow: '显示网站', siteHide: '隐藏网站',
    siteRight: h => `已在右侧打开 ${h}`,
    before: '修改前', after: '修改后', undo: '撤销', undoTitle: '恢复网站原来的样子',
    place: { app: '应用正在运行', appFile: '应用已就绪', open: '打开', liveBeside: '在右侧运行', phone: '手机框', full: '全宽', figma: 'Claude 正在处理 Figma 文件', figmaOpen: '在 Figma 中打开', besideHint: '正在处理的 Figma 文件、网站或应用会显示在右侧。' },
    viewer: { shot: 'Claude 拍的截图', notes: 'Claude 的笔记', picture: 'Claude 生成的图片', file: 'Claude 写的文件', notesLine: n => `Claude 的工作笔记 · ${n}`, reveal: '在{finder}中显示', copy: '复制', copied: '已复制', close: '关闭', showPage: '在旁边打开' },
    live: { starting: '正在启动 Claude…', thinking: '正在思考回答', after: x => `${x}之后正在思考`, secs: n => n < 60 ? `${n} 秒` : `${Math.floor(n / 60)} 分 ${n % 60} 秒`, stuckTitle: 'Claude 还没有回答', stuckText: '消息可能没有送达，或者 Claude Code 正在终端里等待输入。', stuckRetry: '重新发送', stuckTerm: '查看终端' },
    working: '工作中…', waiting: '需要你回应', done: '完成', idle: '完成', queued: '排队中', showPage: '在旁边打开',
    outsideFolder: '这个文件在任务文件夹之外', splitter: '对话宽度', tasksSplitter: '任务列表宽度', step: (i, n) => `第 ${i} 步，共 ${n} 步`,
    openFile: '在文件夹中显示', taskFallback: '无标题', notStarted: 'Claude 没能启动', details: '详细信息',

    point: '选择并说明', pointTitle: '在页面上选择要修改的地方', pointNoSite: '请先在旁边打开一个网站', tasksShow: '任务列表',
    rename: '重命名', deleteTask: '删除', undoDelete: '撤销', renameHint: '点击可重命名', pastTasks: '以前的对话', pastNone: '还没有以前的对话', pastOpen: '重新打开',
    dot: { needs: '等你回答', work: 'Claude 正在工作', done: '已完成 · 未查看' }, deleted: n => `已删除“${n}”`,
    anElement: '元素',
    unpick: '取消选择', andMore: n => `另外 ${n} 个`, handTitle: '你亲手改动的地方',
    brand: '品牌', palette: '调色板', fonts: '字体', remove: '移除',

    figmaOpen: '打开 Figma',

    cards: '卡片', chat: '对话', all: '全部', look: '查看',

    trustTitle: '允许 Claude 在这个文件夹中工作吗？', trustDetail: n => `Claude 在查看和修改“${n}”文件夹中的文件之前会先征求你的同意。`,
  };
  T.ko = withFallback(T.en, korean);
  T.zh = withFallback(T.en, chinese);

  const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const base = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');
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

  function chineseStep(tool, i, f, site) {
    const pair = (icon, text) => [icon, '已' + text, '正在' + text];
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool);
    if (mcp) {
      const server = mcp[1].toLowerCase(), name = mcp[2];
      if (server.includes('figma')) return pair('palette', '查看 Figma 文件');
      if (!server.includes('meridian')) return pair('puzzle', '使用 ' + server.replace(/^claude_ai_/, '').replace(/[_-]+/g, ' '));
      const step = {
        navigate: ['globe', `打开 ${site || '网站'}`], open_tab: ['globe', `打开 ${site || '网站'}`],
        screenshot: ['camera', '截图'], read_page: ['file', '阅读页面'], get_interactive_elements: ['file', '查看页面元素'],
        set_boost: ['palette', '修改网站样式'], get_boost: ['palette', '查看网站样式'], click: ['sparkles', '点击页面'],
        type_text: ['pencil', '输入文字'], scroll: ['sparkles', '滚动页面'], list_tabs: ['layers', '查看打开的标签页'],
        search_tabs: ['layers', '搜索标签页'], split_view: ['layers', '打开分屏'], translate_page: ['globe', '翻译页面'],
        wait_for: ['history', '等待页面加载'],
      }[name];
      if (Array.isArray(step)) return pair(...step);
      const action = {
        activate_tab: '切换标签页', close_tab: '关闭标签页', hover: '悬停', press_key: `按 ${clip(i.key,16)} 键`.trim(),
        history_nav: '返回上一页', highlight: '突出显示元素', clear_highlights: '取消突出显示', upload_file: '上传文件',
        handle_dialog: '回应对话框', run_javascript: '运行脚本', search_history: '搜索历史记录',
        organize_tab: '整理标签页', wait_for_user: '等待你的回应',
      }[name];
      return pair('globe', (site ? site + ' · ' : '') + (typeof action === 'string' ? action : '浏览器操作'));
    }
    switch (tool) {
      case 'Read': case 'NotebookRead': return pair('file', `查看 ${f || '文件'}`);
      case 'Write': return pair('pencil', `创建 ${f || '文件'}`);
      case 'Edit': case 'MultiEdit': case 'NotebookEdit': return pair('pencil', `修改 ${f || '文件'}`);
      case 'Artifact': return pair('globe', '发布页面');
      case 'ArtifactComments': return pair('chat', '查看页面评论');
      case 'ArtifactData': return pair('layers', '更新页面数据');
      case 'Skill': return pair('sparkles', `使用 ${clip(i.skill,30) || '技能'}`);
      case 'ToolSearch': return pair('search', '准备工具');
      case 'BashOutput': case 'KillShell': case 'KillBash': case 'TaskOutput': case 'TaskStop': return pair('history', '查看进度');
      case 'TaskCreate': case 'TaskUpdate': case 'TaskList': case 'TaskGet': return pair('layers', '更新任务计划');
      case 'Glob': case 'Grep': case 'LS': return pair('search', '搜索文件');
      case 'WebFetch': return pair('globe', `打开 ${site || '页面'}`);
      case 'WebSearch': return pair('search', `在网上搜索 ${clip(i.query,40)}`.trim());
      case 'TodoWrite': return pair('layers', '制定计划');
      case 'Task': case 'Agent': return pair('sparkles', `请求帮手 · ${clip(i.description,40)}`);
      case 'Bash': case 'PowerShell': case 'SlashCommand': {
        const d = clip(i.description,56);
        return d ? ['wand', d, d] : pair('wand', '运行命令');
      }
      case 'ExitPlanMode': return pair('layers', '提出计划');
      case 'AskUserQuestion': {
        const q = clip(questionsOf(i)[0]?.question,70);
        return q ? ['chat', `提问 · ${q}`, `正在提问 · ${q}`] : ['chat', '提问', '正在提问'];
      }
      default: return ['sparkles', '已完成', '工作中'];
    }
  }

  // [icon, done text, doing text] for a step, in `lang`.
  function stepWords(tool, input, lang) {
    const ru = lang === 'ru';
    const i = input || {};
    const f = base(i.file_path || i.notebook_path || i.path);
    const site = host(i.url);
    if (lang === 'ko') return koreanStep(tool, i, f, site);
    if (lang === 'zh') return chineseStep(tool, i, f, site);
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
    const parts = s.split(/[\\/]/).filter(Boolean);
    const folder = parts.length > 1 ? parts[parts.length - 2] : '';
    const file = clip(parts[parts.length - 1] || '', 60);
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool || '');
    if (lang === 'zh') {
      const request = (what, hint = '') => [`允许${what}吗？`, hint];
      const location = folder ? ` · 文件夹 ${folder}` : '';
      if (tool === 'Write') return request(`创建文件 ${file}`.trim(), '只会新建文件。' + location);
      if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) return request(`修改文件 ${file}`.trim(), '可以撤销。' + location);
      if (tool === 'Read') return request(`读取文件 ${file}`.trim(), '不会修改文件。' + location);
      if (mcp && mcp[1].toLowerCase().includes('meridian')) {
        const name = mcp[2];
        if (name === 'set_boost') return request('修改网站样式', '增强只在你的浏览器中生效，可以撤销。');
        if (name === 'navigate' || name === 'open_tab') return request(`打开 ${host(s) || '网站'}`, s);
        if (name === 'click') return request('点击页面');
        if (name === 'type_text') return request('在页面中输入文字');
        return request(`浏览器操作 ${name.replace(/_/g, ' ')}`, host(s));
      }
      if (mcp && mcp[1].toLowerCase().includes('figma')) return request('读取 Figma 设计', '只读取，不会修改 Figma 文件。');
      if (tool === 'Bash' || tool === 'PowerShell') return request('运行命令', clip(s,160));
      if (tool === 'WebFetch') return request(`打开 ${host(s) || '页面'}`, s);
      if (tool === 'WebSearch') return request(`搜索“${clip(s,40)}”`);
      if (tool === 'ExitPlanMode') return ['执行 Claude 提出的计划吗？', ''];
      if (mcp) return request(`使用 ${mcp[1].replace(/^claude_ai_/, '').replace(/[_-]+/g,' ')}`);
      if (tool === 'Task' || tool === 'Agent') return request('请求帮手', clip(s,160));
      return ['允许下一步吗？', clip(s,160)];
    }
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
      if (p === 'background-color' || p === 'color') out.push(`${ru ? 'цвет' : lang === 'ko' ? '색상' : lang === 'zh' ? '颜色' : 'colour'} ${v}`);
      else if (p === 'font-size') out.push(`${ru ? 'текст' : lang === 'ko' ? '글자 크기' : lang === 'zh' ? '字号' : 'text'} ${v}`);
      else if (p === 'border-radius') out.push(`${ru ? 'скругление' : lang === 'ko' ? '모서리 반경' : lang === 'zh' ? '圆角' : 'corners'} ${v}`);
      else if (/^padding-(left|right)$/.test(p)) { const t = `${ru ? 'отступы по бокам' : lang === 'ko' ? '좌우 여백' : lang === 'zh' ? '左右间距' : 'side spacing'} ${v}`; if (!out.includes(t)) out.push(t); }
      else if (/^padding-(top|bottom)$/.test(p)) { const t = `${ru ? 'отступы сверху и снизу' : lang === 'ko' ? '상하 여백' : lang === 'zh' ? '上下间距' : 'top and bottom spacing'} ${v}`; if (!out.includes(t)) out.push(t); }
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
    const file = clip(s.split(/[\\/]/).filter(Boolean).pop() || '', 60);
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool || '');
    const reason = clip(String(why || '').replace(/[.!…]+$/, ''), 140);
    const end = /[.!?…]$/.test(reason) ? '' : '.';
    if (lang === 'zh') {
      const card = (kind, icon, title, safe, whyAsk) => ({ kind, icon, title, safe, whyAsk, why: reason ? `原因：${reason}${end === '.' ? '。' : end}` : '' });
      const target = file ? `文件“${file}”` : '一个文件';
      if (tool === 'Write') return card('create', 'file', `Claude 想创建${target}`, '只会改动这个任务的文件夹，不涉及其他地方。', 'Studio 在每个新文件之前都会询问，这样电脑上不会出现你不知道的东西。');
      if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) return card('edit', 'pencil', `Claude 想修改${target}`, '只改动任务文件夹中的副本，你的原件保持不变，一切都可以撤销。', '文件的改动你一定想提前看到。');
      if (tool === 'Bash' || tool === 'PowerShell') return card('run', 'terminal', 'Claude 想在你的电脑上运行一条命令', '命令本身在“详细信息”中。如果看着陌生，请选“不允许”：Claude 会换个办法。', '命令可以改动电脑上的任何东西，所以 Studio 会把每条新命令给你看。');
      const meridian = mcp && mcp[1].toLowerCase().includes('meridian');
      if (tool === 'WebFetch' || (meridian && /^(navigate|open_tab)$/.test(mcp[2]))) return card('web', 'globe', `Claude 想打开 ${host(s) || '一个网站'}`, '只是查看页面：不会提交或购买任何东西。', '网站会知道自己被打开了，所以 Studio 会询问新的地址。');
      if (meridian && mcp[2] === 'set_boost') return card('style', 'palette', 'Claude 想修改网站的样式', '只改变它在你浏览器中的样子，一个按钮就能恢复。', '网站看起来和别人看到的不一样时，你应该知道。');
      if (meridian) return card('browser', 'globe', 'Claude 想在打开的页面上操作', '只在这个页面上点击或输入。', '点击可能会发送信息，所以要先确认。');
      if (mcp && mcp[1].toLowerCase().includes('figma')) return card('figma', 'palette', 'Claude 想查看 Figma 文件', '只读取，不会修改 Figma 文件。', '读取设计之前先征求同意。');
      if (tool === 'Read') return card('read', 'eye', `Claude 想读取${target}`, '只读取，不会修改文件。', '这个文件在任务文件夹之外，所以要先确认。');
      return card('other', 'sparkles', askWords(tool, summary, lang)[0], '', '修改之前先确认。');
    }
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
  const siteName = (s, lang) => (typeof s.name === 'string' ? s.name : s.name[(lang === 'en' || lang === 'ko' || lang === 'zh') ? 'en' : 'ru']);
  const siteUrl = (s, lang) => (typeof s.url === 'string' ? s.url : s.url[(lang === 'en' || lang === 'ko' || lang === 'zh') ? 'en' : 'ru']);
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

  // Hand edits (point and say) live in the site's own Boost, the one Meridian's get_boost/set_boos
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
  // A site's Boosts (as Studio's 'get' lists them) with these hand rules merged in: into the firs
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
    : { '{SX}': 'Ctrl+Shift+X', '{OPT}': 'Alt', '{DK}': 'Ctrl+Alt+K', '{finder}': lang === 'ko' ? '폴더' : lang === 'zh' ? '文件夹' : lang === 'en' ? 'folder' : 'папке' });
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
