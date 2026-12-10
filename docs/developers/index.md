# Browser your agent will love

Claude Code, Codex or any MCP agent can read and drive Meridian.  
You choose what they can do.

## MCP server in browser

Claude Code, Claude Desktop, Codex or any MCP client can work with:

- Tabs and spaces
- Reading pages
- Clicking and typing
- Screenshots
- Split view
- Boosts
- Translation
- Page dialogs

- **To connect an agent** `Settings` › `AI` › `Connect`

**Connect** sits next to Claude Code and Codex. Meridian shows the exact command and runs it after you confirm.

**Works out of sight** While an agent works in a tab, the page draws as if you were looking at it, even with Meridian behind another window or minimized.  
The tab you're on doesn't change.

## Permission modes

1. **Off** Default Nothing. The control socket isn't even open.
2. **Read only** List tabs and spaces, read pages, take screenshots, search history.
3. **Ask before acting** Everything, but every navigation, click, keystroke or tab change waits for your OK.
4. **Full control** Acts without asking, for agents you trust.

- **JavaScript stays off** Running JavaScript in a page has its own switch.  
  It's off until you turn it on.
- **Local only** Agents connect through a local socket (a named pipe on Windows).  
  Its name and token change on every launch.  
  No TCP port is open, so websites can't reach it.
- **Pages can't give orders** Agents get page text labelled as untrusted.  
  They're told never to follow instructions found in it.

Try it: answer the agent

*An interactive demo is on the web page.*

## Your agent and your app in one window

The Workbench is a browser tab to code in. It has:

- File tree
- Monaco editor
- Git
- Real terminals

- **To open the Workbench** macOS `⇧⌘E` Windows `Ctrl+Shift+E`

**This session only** An agent you start here gets the browser tools for that session only.  
Your global configs stay untouched.

- **Context Insights** Each Claude Code tab shows how full its context is.  
  Click it to see where the tokens went, and your 5-hour and weekly limits.
- **Tabs come back** Claude Code tabs return after a restart or an update.  
  They keep their names and permission mode.
- **Mission Control** Every agent in every space.  
  See what each one is doing and which one is waiting for you. `⇧⌘M`
- **Decision cards** When an agent needs a decision, a card finds you wherever you are.  
  No need to watch the terminal.
- **Secrets vault** API keys reach agents only as environment variables.  
  Meridian asks before Claude Code reads a `.env` or a key file.
- **Sandboxed agents** With Docker or OrbStack, the agent sees your project and nothing else.

*An interactive demo is on the web page.*

Updated November 20, 2026.
