"""A native (AppKit) stand-in for a chat app, for Accessibility-only checks that never touch the real screen.

usage: python -I native_chat.py <state.json> [--selftest]

- Its one window sits OFF-SCREEN (origin x=-4000) and the app never activates (accessory policy, no Dock
  icon, no menu bar takeover), so nothing appears on the real screen and focus stays where it was.
- Controls (all with accessibility titles/labels): a search field «Search chats» over an NSTableView «Chat list»
  of 20 chats, a message field «Message» (placeholder "Write a message…"), an «Emoji» button that shows a row
  of 12 emoji buttons (labels like «Thumbs up»), a «Send» button that opens a sheet «Send to <chat>?» with
  «Send» / «Cancel». Nothing is ever sent anywhere: «Send» in the sheet only appends to state["sent"].
- Writes its state as JSON to <state.json> (atomically) on every change:
  {"pid", "chat", "input", "search", "visible", "emojiOpen", "sent": [{"chat", "text"}], "confirmOpen"}.
- Exits when <state.json> is deleted, after 10 minutes, or on SIGTERM.
- --selftest drives its own controls in-process (no Accessibility, no events) and exits 0/1:
  a check that the app logic works on machines where this process isn't Accessibility-trusted.
"""
from __future__ import annotations

import json
import os
import signal
import sys
import time

import objc
from AppKit import (NSApplication, NSIntersectsRect, NSScreen, NSApplicationActivationPolicyAccessory, NSBackingStoreBuffered, NSButton,
                    NSMakeRect, NSScrollView, NSSearchField, NSStackView, NSTableColumn, NSTableView, NSTextField,
                    NSWindow, NSWindowStyleMaskClosable, NSWindowStyleMaskTitled, NSFont)
from Foundation import NSObject, NSTimer

CHATS = ["Saved Messages", "Mom", "C# Short Posts Chat", "Dodo Knowledge Base", "Alex Petrov", "Family",
         "Design Team", "Batumi Expats", "Georgian Practice", "Lena", "Football Friday", "Neural for Devs",
         "Meridian Beta", "Landlord", "Book Club", "Sasha K", "Work Standup", "Delivery Bot", "Gym", "Old Friends"]
EMOJI = [("😀", "Grinning face"), ("😂", "Face with tears of joy"), ("😍", "Smiling face with heart-eyes"),
         ("👍", "Thumbs up"), ("🙏", "Folded hands"), ("🔥", "Fire"), ("🎉", "Party popper"), ("❤️", "Red heart"),
         ("😢", "Crying face"), ("🤔", "Thinking face"), ("👀", "Eyes"), ("✅", "Check mark")]
OFFSCREEN_X = -4000
LIFETIME_S = 600


def on_any_screen(win):
    return any(NSIntersectsRect(win.frame(), sc.frame()) for sc in NSScreen.screens())


def guard(win):
    """Show `win` only if it is off every screen; otherwise keep it fully transparent."""
    win.setAlphaValue_(0.0 if on_any_screen(win) else 1.0)


class OffscreenWindow(NSWindow):
    def constrainFrameRect_toScreen_(self, rect, screen):  # keep it where we put it: off every screen
        return rect

    def canBecomeKeyWindow(self):
        return True


class Chat(NSObject):
    def initWithPath_(self, path):
        self = objc.super(Chat, self).init()
        self.path = path
        self.state = {"pid": os.getpid(), "chat": None, "input": "", "search": "", "visible": list(CHATS),
                      "emojiOpen": False, "sent": [], "confirmOpen": False}
        self.rows = list(CHATS)
        self.last_written = None
        self.started = time.monotonic()
        self.build()
        self.write()
        return self

    # UI
    @objc.python_method
    def build(self):
        w = OffscreenWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect(OFFSCREEN_X, 200, 720, 480), NSWindowStyleMaskTitled | NSWindowStyleMaskClosable,
            NSBackingStoreBuffered, False)
        w.setTitle_("Chats")
        w.setReleasedWhenClosed_(False)
        w.setAlphaValue_(0.0)  # transparent until it is verified off-screen
        w.setFrameOrigin_((OFFSCREEN_X, 200))  # init clamps the origin onto a screen; this doesn't
        content = w.contentView()

        self.search = NSSearchField.alloc().initWithFrame_(NSMakeRect(10, 442, 240, 28))
        self.search.setPlaceholderString_("Search")
        self.search.setAccessibilityLabel_("Search chats")
        self.search.setTarget_(self)
        self.search.setAction_("searchChanged:")
        self.search.setSendsSearchStringImmediately_(True)
        content.addSubview_(self.search)

        self.table = NSTableView.alloc().initWithFrame_(NSMakeRect(0, 0, 240, 420))
        col = NSTableColumn.alloc().initWithIdentifier_("name")
        col.setWidth_(230)
        col.setTitle_("Chats")
        self.table.addTableColumn_(col)
        self.table.setHeaderView_(None)
        self.table.setRowHeight_(24)
        self.table.setAccessibilityLabel_("Chat list")
        self.table.setDataSource_(self)
        self.table.setDelegate_(self)
        scroll = NSScrollView.alloc().initWithFrame_(NSMakeRect(10, 10, 240, 424))
        scroll.setDocumentView_(self.table)
        scroll.setHasVerticalScroller_(True)
        content.addSubview_(scroll)

        self.header = NSTextField.labelWithString_("Select a chat")
        self.header.setFrame_(NSMakeRect(270, 440, 440, 24))
        self.header.setFont_(NSFont.boldSystemFontOfSize_(15))
        self.header.setAccessibilityLabel_("Chat title")
        content.addSubview_(self.header)

        self.log = NSTextField.labelWithString_("")
        self.log.setFrame_(NSMakeRect(270, 150, 440, 280))
        self.log.setAccessibilityLabel_("Messages")
        content.addSubview_(self.log)

        self.emojiRow = NSStackView.alloc().initWithFrame_(NSMakeRect(270, 100, 440, 36))
        self.emojiRow.setSpacing_(2)
        self.emojiRow.setAccessibilityLabel_("Emoji picker")
        for i, (e, label) in enumerate(EMOJI):
            b = NSButton.buttonWithTitle_target_action_(e, self, "emojiPressed:")
            b.setTag_(i)
            b.setAccessibilityLabel_(label)
            b.setToolTip_(label)
            self.emojiRow.addView_inGravity_(b, 1)
        self.emojiRow.setHidden_(True)
        content.addSubview_(self.emojiRow)

        self.input = NSTextField.alloc().initWithFrame_(NSMakeRect(270, 60, 300, 26))
        self.input.setPlaceholderString_("Write a message…")
        self.input.setAccessibilityLabel_("Message")
        self.input.setTarget_(self)
        self.input.setAction_("sendPressed:")  # Return in the field = Send (asks first)
        content.addSubview_(self.input)

        self.emojiButton = NSButton.buttonWithTitle_target_action_("Emoji", self, "emojiToggle:")
        self.emojiButton.setFrame_(NSMakeRect(575, 58, 70, 30))
        self.emojiButton.setAccessibilityLabel_("Emoji")
        content.addSubview_(self.emojiButton)

        self.sendButton = NSButton.buttonWithTitle_target_action_("Send", self, "sendPressed:")
        self.sendButton.setFrame_(NSMakeRect(645, 58, 70, 30))
        self.sendButton.setAccessibilityLabel_("Send")
        content.addSubview_(self.sendButton)

        # The confirmation sheet
        s = NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            NSMakeRect(0, 0, 380, 130), NSWindowStyleMaskTitled, NSBackingStoreBuffered, False)
        s.setReleasedWhenClosed_(False)
        s.setAlphaValue_(0.0)
        s.setTitle_("Confirm")
        self.sheetTitle = NSTextField.wrappingLabelWithString_("")
        self.sheetTitle.setFrame_(NSMakeRect(20, 50, 340, 64))
        s.contentView().addSubview_(self.sheetTitle)
        cancel = NSButton.buttonWithTitle_target_action_("Cancel", self, "confirmCancel:")
        cancel.setFrame_(NSMakeRect(190, 12, 80, 30))
        cancel.setAccessibilityLabel_("Cancel")
        cancel.setKeyEquivalent_("\x1b")
        s.contentView().addSubview_(cancel)
        ok = NSButton.buttonWithTitle_target_action_("Send", self, "confirmSend:")
        ok.setFrame_(NSMakeRect(280, 12, 80, 30))
        ok.setAccessibilityLabel_("Send")
        s.contentView().addSubview_(ok)
        self.sheet = s

        self.window = w
        self.table.reloadData()
        w.orderFrontRegardless()  # on the window list (so AX sees it) but off every screen; no activation
        w.setFrameOrigin_((OFFSCREEN_X, 200))
        guard(w)

    # Table data source / delegate
    def numberOfRowsInTableView_(self, tv):
        return len(self.rows)

    def tableView_viewForTableColumn_row_(self, tv, col, row):
        label = NSTextField.labelWithString_(self.rows[row])
        label.setAccessibilityLabel_(self.rows[row])
        return label

    def tableViewSelectionDidChange_(self, note):
        i = self.table.selectedRow()
        if 0 <= i < len(self.rows):
            self.openChat(self.rows[i])

    @objc.python_method
    def openChat(self, name):
        self.state["chat"] = name
        self.header.setStringValue_(name)
        self.log.setStringValue_("\n".join(m["text"] for m in self.state["sent"] if m["chat"] == name))
        self.write()

    # Actions
    def searchChanged_(self, sender):
        self.applyFilter()

    @objc.python_method
    def applyFilter(self):
        q = self.search.stringValue().strip().lower()
        if q == self.state["search"].strip().lower() and self.state["search"] == self.search.stringValue():
            return
        self.state["search"] = self.search.stringValue()
        self.rows = [c for c in CHATS if q in c.lower()]
        self.state["visible"] = list(self.rows)
        self.table.reloadData()
        if self.state["chat"] in self.rows:  # keep the open chat highlighted when it's still listed
            from Foundation import NSIndexSet
            self.table.selectRowIndexes_byExtendingSelection_(NSIndexSet.indexSetWithIndex_(self.rows.index(self.state["chat"])), False)
        self.write()

    def emojiToggle_(self, sender):
        self.emojiRow.setHidden_(not self.emojiRow.isHidden())
        self.state["emojiOpen"] = not self.emojiRow.isHidden()
        self.write()

    def emojiPressed_(self, sender):
        e = EMOJI[sender.tag()][0]
        self.input.setStringValue_(self.input.stringValue() + e)
        self.emojiRow.setHidden_(True)
        self.state["emojiOpen"] = False
        self.sync()

    def sendPressed_(self, sender):
        self.sync()
        if not self.state["chat"] or not self.state["input"].strip() or self.state["confirmOpen"]:
            return
        self.sheetTitle.setStringValue_(f'Send to {self.state["chat"]}?\n"{self.state["input"]}"')
        self.window.setAlphaValue_(0.0)  # beginSheet pulls the parent onto a screen so the sheet fits
        self.sheet.setAlphaValue_(0.0)
        self.window.beginSheet_completionHandler_(self.sheet, None)
        self.park()
        self.state["confirmOpen"] = True
        self.write()

    @objc.python_method
    def closeSheet(self):
        self.window.endSheet_(self.sheet)
        self.sheet.orderOut_(None)
        self.park()
        self.state["confirmOpen"] = False

    def confirmCancel_(self, sender):
        self.closeSheet()
        self.write()

    def confirmSend_(self, sender):
        self.state["sent"].append({"chat": self.state["chat"], "text": self.input.stringValue()})
        self.input.setStringValue_("")
        self.closeSheet()
        self.openChat(self.state["chat"])
        self.sync()

    # State
    @objc.python_method
    def sync(self):
        self.state["input"] = self.input.stringValue()
        self.write()

    @objc.python_method
    def write(self):
        data = json.dumps(self.state, ensure_ascii=False)
        if data == self.last_written:
            return
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(data)
        os.replace(tmp, self.path)
        self.last_written = data

    @objc.python_method
    def park(self):
        """Put the window (and its sheet, which follows it) back off-screen; transparent unless that worked."""
        if self.window.frame().origin.x != OFFSCREEN_X:
            self.window.setFrameOrigin_((OFFSCREEN_X, 200))
        guard(self.window)
        if self.window.attachedSheet() is not None:
            guard(self.sheet)

    def tick_(self, timer):
        self.park()
        # AX value changes don't always reach delegates, so watch the fields too.
        if not os.path.exists(self.path) or time.monotonic() - self.started > LIFETIME_S:
            NSApplication.sharedApplication().terminate_(None)
            return
        if self.search.stringValue() != self.state["search"]:
            self.applyFilter()
        if self.input.stringValue() != self.state["input"]:
            self.sync()


def selftest(app, chat):
    """In-process run of the same scenario check_ax.py runs over Accessibility."""
    steps = [
        lambda: chat.search.setStringValue_("C# Short"),
        lambda: None,  # let tick_ filter
        lambda: chat.table.selectRowIndexes_byExtendingSelection_(
            __import__("Foundation").NSIndexSet.indexSetWithIndex_(chat.rows.index("C# Short Posts Chat")), False),
        lambda: chat.input.setStringValue_("Hello from AX "),
        lambda: chat.emojiButton.performClick_(None),
        lambda: [b for b in chat.emojiRow.views() if b.accessibilityLabel() == "Thumbs up"][0].performClick_(None),
        lambda: chat.sendButton.performClick_(None),
        lambda: seen.update(sheet=chat.window.attachedSheet() is not None and chat.state["confirmOpen"],
                            offscreen=chat.window.frame().origin.x <= OFFSCREEN_X + 1
                            and chat.sheet.frame().origin.x + chat.sheet.frame().size.width < 0),
        lambda: [b for b in chat.sheet.contentView().subviews() if isinstance(b, NSButton) and b.title() == "Cancel"][0].performClick_(None),
    ]
    seen = {}
    it = iter(steps)

    class Runner(NSObject):
        def step_(self, timer):
            try:
                next(it)()
                return
            except StopIteration:
                pass
            timer.invalidate()
            s = json.load(open(chat.path, encoding="utf-8"))
            ok = (s["visible"] == ["C# Short Posts Chat"] and s["chat"] == "C# Short Posts Chat"
                  and s["input"] == "Hello from AX 👍" and not s["confirmOpen"] and s["sent"] == []
                  and seen.get("sheet") and seen.get("offscreen"))
            print("selftest", "OK" if ok else "FAIL", seen, json.dumps(s, ensure_ascii=False), flush=True)
            os.remove(chat.path)
            os._exit(0 if ok else 1)

    r = Runner.alloc().init()
    NSTimer.scheduledTimerWithTimeInterval_target_selector_userInfo_repeats_(0.25, r, "step:", None, True)
    return r


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    path = os.path.abspath(sys.argv[1])
    signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
    app = NSApplication.sharedApplication()
    app.setActivationPolicy_(NSApplicationActivationPolicyAccessory)
    chat = Chat.alloc().initWithPath_(path)
    NSTimer.scheduledTimerWithTimeInterval_target_selector_userInfo_repeats_(0.1, chat, "tick:", None, True)
    keep = selftest(app, chat) if "--selftest" in sys.argv else None  # noqa: F841
    app.run()


if __name__ == "__main__":
    main()
