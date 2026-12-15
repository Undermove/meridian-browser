# Test stand-ins for Space Dive

Fake apps to drive in tests, instead of the owner's real Telegram, Mail and the rest. They need no network
and no external JS or CSS. Nothing on them sends anything: every "Send" opens a confirmation first, and
even the confirmed send only writes to `window.__state` or the state file.

## Web pages (`pages/`)

Open them as `file://…/pages/<name>.html` in the headless shell from `../cdp.py`. Each page keeps a live
`window.__state` that it updates on every change.

| Page | What it is | `window.__state` |
|---|---|---|
| `chat.html` | A Telegram-like chat. Left side: a search field («Search chats», filters by name, Enter opens the first match) and a `role=listbox` with 20 chats as `role=option` (includes «C# Short Posts Chat» and «Dodo Knowledge Base»). Right side: the message pane, an «Emoji» button that opens 12 emoji buttons with aria-labels («Thumbs up», …), an input with the placeholder "Write a message…", and «Send». Send (or Enter in the input) opens a dialog «Send to \<chat\>? "\<text\>"» with Send/Cancel. Escape closes the dialog. | `{chat, input, sent: [{chat, text}], confirmOpen, events: [{kind, t, …}]}`. Event kinds: `open`, `search`, `type`, `picker`, `emoji`, `confirm-open`, `confirm-cancel`, `sent`, `send-ignored` |
| `mail.html` | A compose window with To, Subject and a contenteditable body. Toolbar: Bold, Italic, Underline (each a `<button>` with `aria-pressed`), plus «Font family» and «Font size» `<select>`s. The toolbar formats the current selection through `document.execCommand`. Send opens a Send/Cancel confirmation. | `{to, subject, html, sent, confirmOpen}`. `html` is the body's innerHTML, e.g. `<u>quarterly</u>`, `<font face="Georgia">…` |
| `2048.html` | A playable 2048: arrow keys move the tiles, plus a «New game» button and a score. `?seed=N` makes the tiles repeatable. | `{score, moves, board: 4×4 numbers (0 = empty), over}`. A move that changes nothing does not count |
| `canvas.html` | A minimal Excalidraw-like canvas. Toolbar: Selection, Rectangle, Ellipse, Arrow, Text (buttons with aria-labels). Drag on the `<canvas>` to draw. With Text, click, type, then press Enter. After each shape the tool goes back to Selection, as in Excalidraw. Keyboard shortcuts: r/o/a/t/v. | `{tool, shapes: [{type, x, y, w, h, text}]}` (an arrow keeps a signed w/h) |

`check_web.py` drives all four with CDP Input events (mouse at element centres, `insertText`, key events)
inside the headless shell and checks `__state`:
`python -I check_web.py [chat,mail,2048,canvas]`. The font `<select>` is set from JS because headless
pop-up menus can't be clicked.

## Native app

`native_chat.py <state.json> [--selftest]` is the same chat built with AppKit (pyobjc). The window sits off
every screen at x=-4000 and the app never activates: it uses the accessory policy, has no Dock icon and
doesn't take focus. As a guard, a window becomes fully transparent if it ever lands on a screen; for
example, `beginSheet` pulls the parent onto a screen, so the app moves it back. Its controls:

- an NSSearchField «Search chats» above an NSTableView «Chat list» with the same 20 chats;
- an NSTextField «Message»;
- an «Emoji» button that shows a row of 12 emoji buttons;
- a «Send» button that opens a sheet with «Send» and «Cancel».

The app writes `{pid, chat, input, search, visible, emojiOpen, sent, confirmOpen}` to the state file on
every change, with an atomic replace. It exits when the file is deleted, after 10 minutes, or on SIGTERM.
`--selftest` runs the check_ax scenario in-process, without Accessibility, and exits 0 or 1.

`check_ax.py` drives native_chat.py through Accessibility calls only, with no events and no screen. It
sets the search field, selects the row, sets the input's AXValue, and presses Emoji → Thumbs up → Send →
Cancel. Then it asserts on the state file and prints each step's time in ms. It needs an
Accessibility-trusted process, so run it under the trusted helper:

    /private/tmp/claude-501/s/902852283113/scratchpad/spacedive/owner-profile/hands/venv/bin/python -I check_ax.py
