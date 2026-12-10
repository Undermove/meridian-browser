# Альтернатива Arc для Windows

Meridian работает на Windows 10 и 11, с привычным по Arc сайдбаром.  
Он импортирует ваши спейсы, вкладки и логины из Arc.

## Что вы получаете на Windows

- **Спейсы** У каждого свой цвет, иконка и профиль, поэтому рабочие и личные логины не смешиваются. `Alt+1…9` или `Ctrl+Alt+←/→`
- **Закреплённое** Закреплённые вкладки и папки, плюс избранное и список Today, который архивируется сам. `Ctrl+S` прячет сайдбар
- **Командная строка** Открытые вкладки, история, архив и веб в одном списке. `Ctrl+T`
- **Сплит-вью** А ещё Peek, Boosts и маленькое окно. `Ctrl+Shift+=`
- **На Chromium** Сайты, вход через Google, ключи доступа и расширения из Chrome Web Store работают как в Chrome.
- **Обновляется сам** Проверяет обновления каждые 20 минут, показывает, что нового, и перезапускается с вашими вкладками.

Работаете с ИИ-агентами?

- [Workbench и MCP-сервер](https://meridianbrowser.app/ru/developers/)

## Импорт из Arc на Windows

1. **Сначала закройте Arc.**  
   Пока он открыт, Arc держит занятыми файлы с вашими логинами.
2. **Выберите Import from Arc.**  
   Приветственный тур предложит его при первом запуске Meridian. Потом он есть в настройках.

Переносятся:

- Спейсы
- Закреплённые вкладки
- Папки
- Избранное
- Логины
- Пароли
- История

**Пока нет: расширения** Расширения Arc на Windows пока не переносятся. Поставьте их заново из Chrome Web Store.

- [Всё, что переносит импорт](https://meridianbrowser.app/ru/import-from-arc/)

## Установка

- [Скачать Meridian для Windows](https://github.com/Undermove/meridian-browser/releases/latest/download/Meridian-win.exe)

Работает на Windows 10 и 11, на процессорах x64. Windows на ARM не поддерживается.

Windows может предупредить: «Система Windows защитила ваш компьютер». Это SmartScreen. У Meridian пока нет платного сертификата Microsoft.

- **Чтобы пройти SmartScreen** `Подробнее` › `Выполнить в любом случае`

**Проверьте загрузку** У каждого релиза есть подписанные контрольные суммы, в `SHA256SUMS-win.txt`.

**Честно** Сборку для Windows тестировали руками меньше, чем для Mac.  
Если что-то сломалось, пожалуйста, [напишите нам](https://github.com/Undermove/meridian-browser/issues).

## Нужны только вертикальные вкладки?

Возможно, новый браузер вам не нужен: в Microsoft Edge вертикальные вкладки есть из коробки.

- **В Microsoft Edge** `Search tabs` › `Turn on Vertical Tabs`

**Search tabs** это значок в левом верхнем углу окна. В русском Edge пункты называются по-русски.

Или нажмите `Ctrl+Shift+,`.

**Edge или Meridian?** Нужны только вкладки сбоку? Хватит Edge.  
Нужны ещё спейсы, закреплённые вкладки и папки? Это Meridian.

Смотрите другие варианты?

- [Сравнение альтернатив Arc](https://meridianbrowser.app/ru/arc-alternatives/)

## Источники

- Microsoft: [Vertical tabs in Microsoft Edge](https://explore.microsoft.com/en-us/edge/features/vertical-tabs)
- Meridian: [github.com/Undermove/meridian-browser](https://github.com/Undermove/meridian-browser)

Обновлено 20 ноября 2026 года.
