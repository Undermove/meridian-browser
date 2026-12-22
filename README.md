<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/banner-light.webp">
  <img alt="Meridian: your Arc workflow on real Chromium, with AI agents working beside the page" src="docs/readme/banner-light.webp" width="100%">
</picture>

<p align="center">
  <a href="https://meridianbrowser.app/download/mac/"><img src="docs/readme/btn-mac.png" height="64" alt="Download for Mac (Apple silicon)"></a>
  <a href="https://meridianbrowser.app/download/windows/"><img src="docs/readme/btn-win.png" height="64" alt="Download for Windows (x64)"></a>
  <a href="https://meridianbrowser.app/"><img src="docs/readme/btn-site.png" height="64" alt="Website: meridianbrowser.app"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS-Apple%20silicon-16132A?style=flat-square&logo=apple&logoColor=white" alt="macOS, Apple silicon">
  <img src="https://img.shields.io/badge/Windows-10%20%26%2011-16132A?style=flat-square&logo=windows&logoColor=white" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/engine-Chromium%20160-7C6BFF?style=flat-square&logo=googlechrome&logoColor=white" alt="Chromium 160">
  <img src="https://img.shields.io/badge/E2E%20tests-170%2B-FF7A59?style=flat-square" alt="170+ end-to-end tests">
  <img src="https://img.shields.io/badge/account-none%20needed-2ea44f?style=flat-square" alt="No account needed">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-FFB347?style=flat-square" alt="MIT license"></a>
  <a href="https://discord.gg/kuQRHfG39r"><img src="https://img.shields.io/badge/Discord-join%20the%20chat-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/Undermove/meridian-browser"><img src="https://api.securityscorecards.dev/projects/github.com/Undermove/meridian-browser/badge" alt="OpenSSF Scorecard" height="20"></a>
  <a href="https://www.bestpractices.dev/projects/17135"><img src="https://www.bestpractices.dev/projects/17135/badge" alt="OpenSSF Best Practices" height="20"></a>
  <a href="https://glama.ai/mcp/servers/Undermove/meridian-browser"><img src="https://glama.ai/mcp/servers/Undermove/meridian-browser/badges/score.svg" alt="Undermove/meridian-browser MCP server" height="20"></a>
</p>

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-undermove-meridian-browser-0de404e7/badge.svg)](https://www.tensorblock.co/mcp/servers/github-undermove-meridian-browser-0de404e7)

<p align="center">
  <a href="#move-in-from-arc-or-chrome">Move in</a> ·
  <a href="#the-arc-workflow">Arc workflow</a> ·
  <a href="#for-ai-agents">AI agents</a> ·
  <a href="#install">Install</a> ·
  <a href="#connect-claude-code-mcp">Connect Claude Code</a> ·
  <a href="#security">Security</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#known-limitations">Limitations</a>
</p>

**Meridian is a replacement for Arc first.** Arc stops working on December 22, 2026. If you just want the browser Arc was, that's what you get: the sidebar, Spaces and Boosts, with your whole setup brought over in one click. It's free, open source and built on Chromium, so sites, Google sign-in, passkeys and extensions work like in Chrome.

**AI agents are there if you want them.** If you work with coding agents (Claude Code, Codex and others), they get a home right next to the page they work on. If you don't, you can ignore that part and just browse.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/features-dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/features-light.webp">
  <img alt="What you get: Arc, kept; move in with one click; agents beside the page; MIT, no account, no telemetry" src="docs/readme/features-light.webp" width="100%">
</picture>

## Move in from Arc or Chrome

<p align="center"><img src="docs/readme/arc-import.webp" width="720" alt="Importing an Arc setup into Meridian in one click"></p>

One click, on your computer. Nothing leaves it, and the other browser isn't changed.

| From | What comes over |
|---|---|
| **Arc** | Spaces with their colours and icons, pinned tabs, folders, Favorites and Today, your **logins** (Arc's cookies, copied into the matching profiles; on macOS after you allow the keychain prompt), saved **passwords** and cards, history and Boosts |
| **Google Chrome** | File › Import from Chrome…: a space per Chrome profile, its bookmarks as pinned tabs and folders, the tabs you had open, sign-ins, passwords, history and extensions |

## The Arc workflow

<table>
<tr>
<td width="50%"><img src="docs/readme/spaces.webp" alt="Switching spaces"><br><b>Spaces</b> with their own colour, icon and <b>profile</b>: separate cookies and logins for work and personal. <code>⌃1…9</code> or <code>⌘⌥←/→</code> to switch.</td>
<td width="50%"><img src="docs/readme/command-bar.webp" alt="The ⌘T command bar"><br><b>⌘T command bar</b>: open tabs in every space, history, the archive, commands and the web in one list. Ask a question right there and the answer streams under it.</td>
</tr>
<tr>
<td><img src="docs/readme/split-view.webp" alt="Split view"><br><b>Split view</b> (<code>⌃⇧=</code>) with a draggable divider.</td>
<td><img src="docs/readme/boosts.gif" alt="Boosts"><br><b>Boosts</b>, as in Arc: a site your way (colour, dark mode, font, Zap to hide elements, your own CSS and JavaScript), or ask Claude to restyle it. Arc's boosts come over with the import.</td>
</tr>
</table>

- **Pinned tabs and folders** that remember their home page, **Favorites**, and a **Today** list that archives itself after 12 hours. Everything archived stays searchable (`⌥⌘A`).
- **Peek**: links from pinned tabs open in an overlay; expand to a tab or a split.
- **Little window**: links from other apps open in a small window; "Open in Meridian" moves them in.
- **Air Traffic Control** (Settings › Links): send links from other apps to the right space by domain or pattern.
- Also: private windows, a theme editor per space, built-in ad and tracker blocking, Chrome extensions, a hideable sidebar on either side, every shortcut configurable.

## For AI agents

Optional. Skip this section if you only came for the browser.

<p align="center"><img src="docs/readme/agent-asks.webp" width="820" alt="Claude Code asks before running a command, right in Meridian"></p>

<table>
<tr>
<td width="50%"><img src="docs/readme/workbench.jpg" alt="The Workbench"><br><b>Workbench</b> (<code>⇧⌘E</code>): a browser tab with a file tree, the Monaco editor and real terminals. One-click launchers for Claude Code, Codex, Gemini CLI, Copilot, OpenCode and more. Put it in split view next to your <code>localhost</code>.</td>
<td width="50%"><img src="docs/readme/context-insights.webp" alt="Context Insights"><br><b>Context Insights</b>: each Claude Code tab shows how full its context is; one click explains where the tokens went (files read twice, a cold prompt cache, compactions) and shows your 5-hour and weekly limits.</td>
</tr>
<tr>
<td><img src="docs/readme/mission-control.jpg" alt="Mission Control"><br><b>Mission Control</b> (<code>⇧⌘M</code>): every agent at work, in every space: Claude Code and Codex sessions with their subagents, MCP clients, ⌘J chats. What each one is doing, how full its context is, and who waits for you.</td>
<td><img src="docs/readme/agent-tab.jpg" alt="An agent working in a tab"><br><b>MCP server</b>: Claude Code, Claude Desktop, Codex or any MCP client can read and drive your browser with 28 tools (tabs, spaces, reading pages, clicks, typing, screenshots, split view, Boosts, translation). You choose the access level, and the tab it works in shows it.</td>
</tr>
</table>

- **Claude Code tabs come back**: after a restart or an update, the Workbench reopens your Claude Code sessions, in order, with their names and their permission mode.
- **Secrets vault**: API keys encrypted with the system keychain, given to agents only as environment variables. Meridian asks before Claude Code reads a `.env` or a key file.
- **Sandboxed agents** with Docker or OrbStack: the agent sees only your project, as a non-root user, with the network off if you want.
- **Bring your own AI** for ⌘J, Tidy and link previews: a Claude API key, GitHub Copilot, or a free local model in Ollama or LM Studio. Meridian asks before anything goes to an AI on the internet.

## Install

| | |
|---|---|
| **macOS** (Apple silicon) | [Meridian-mac-arm64.dmg](https://meridianbrowser.app/download/mac/), or in Terminal: `curl -fsSL https://meridianbrowser.app/install.sh \| bash` |
| **Homebrew** (Apple silicon) | `brew install --cask undermove/tap/meridian` |
| **Windows 10 and 11** (x64) | [Meridian-win.exe](https://meridianbrowser.app/download/windows/) |

Linux and Intel Macs aren't supported by the current version.

**First launch.** On Mac, Meridian is signed and notarized by Apple, so it opens like any other app. If macOS asks about **Meridian Safe Storage**, click **Always Allow**: that's where the key to your saved logins lives (Chrome and Arc ask the same). On Windows the installer isn't signed by Microsoft yet, so SmartScreen shows "Windows protected your PC": click **More info › Run anyway**. Every release has signed `SHA256SUMS.txt` to check the download.

**Updates** come by themselves: Meridian checks every 20 minutes, shows what's new, and restarts with your tabs.

## Verifying a download

Meridian's release files are built and signed on the maintainer's own machines (Mac and Windows), not in GitHub Actions. Every release has `SHA256SUMS.txt` (Mac) and `SHA256SUMS-win.txt` (Windows), each signed with the release key that Meridian's updater trusts. When a release is published, a [workflow](.github/workflows/release-attest.yml) checks every file against those signed checksums and records a GitHub attestation for exactly those files. To check a file you downloaded (with the [GitHub CLI](https://cli.github.com/)):

```sh
gh attestation verify Meridian-1.3.0-mac-arm64.dmg -R Undermove/meridian-browser \
  --predicate-type https://meridianbrowser.app/attestations/published-release/v1
```

Or the checksum and its signature by hand, from a clone of this repository (Node 18+):

```sh
gh release download v1.3.0 -R Undermove/meridian-browser -p 'SHA256SUMS*'
shasum -a 256 -c SHA256SUMS.txt --ignore-missing
node chromium/tools/verify_release.mjs SHA256SUMS.txt SHA256SUMS.txt.sig Meridian-1.3.0-mac-arm64.dmg
```

**What this proves:** the file is the one published in this repository's release, and it matches checksums signed with Meridian's release key. **What it doesn't prove:** that the file was built by CI or can be rebuilt bit for bit from the source; the build happens off CI. On Mac, Apple's notarization is a separate check: macOS runs it when you open the app.

## Connect Claude Code (MCP)

1. **Settings › AI**: pick an access level for agents.
2. Click **Connect** next to Claude Code or Codex. Meridian shows the exact command and runs it after you confirm.
3. Ask: *"Summarize the PRs in my open GitHub tabs"*, *"Find the Grafana dashboard I had open yesterday"*, *"Open three laptop reviews side by side"*.

Agents started in the Workbench get the browser tools for that session only; your global configs aren't touched.

Claude Code plugin: it teaches Claude when and how to use Meridian, and what to tell you when the browser isn't connected yet.

```
/plugin install meridian --marketplace Undermove/meridian-browser
```

### OpenCode

**Settings › AI › Connect** next to OpenCode does it in one click. Meridian adds a `meridian` server to `opencode.json` in OpenCode's config folder (`~/.config/opencode`, or `$XDG_CONFIG_HOME/opencode`), keeps every other key, and saves the old file as `opencode.json.meridian-backup`. It never edits `opencode.jsonc`.

To do it by hand, add this to `opencode.json` and point `command` at your Meridian app (on Windows, at `Meridian.exe`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "meridian": {
      "type": "local",
      "command": ["/Applications/Meridian.app/Contents/MacOS/Meridian", "--mcp-bridge"],
      "enabled": true
    }
  }
}
```

Keep Meridian running, start `opencode`, and ask it to work in your tabs.

Models that can't take images (many OpenAI-compatible endpoints answer HTTP 400 once a screenshot is in the conversation) need nothing from you: OpenCode's **Connect** sets the browser tools up without screenshots when its model is one of those, and Ask asks again without images when a provider refuses one, and remembers it. (Other MCP clients: `--mcp-bridge --text-only`, or `MERIDIAN_MCP_TEXT_ONLY=1`.)

## Security

Agents act inside your logged-in browser, so access is explicit:

| Level | What agents can do |
|---|---|
| **Off** (default) | Nothing. The control socket isn't even open. |
| **Read only** | List tabs and spaces, read pages, screenshots, history search. |
| **Ask before acting** | Everything, but every navigate / click / type / tab change waits for your OK. |
| **Full control** | Acts without asking, for agents you trust. |

- Running JavaScript in pages is a separate opt-in, off by default.
- MCP clients connect over a local socket (a named pipe on Windows) with a random name and token, new on every start; no TCP port, so websites can't reach it.
- Page text given to models is marked as untrusted content; models are told never to follow instructions found in pages.
- Mission Control gets only short, redacted summaries from agents (no prompts, no tool output).
- Keys are encrypted with the system keychain and never reach web pages.

Found a vulnerability? Please report it privately, as [SECURITY.md](SECURITY.md) describes.

### How the repository is checked

- **What runs:** [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/Undermove/meridian-browser) weekly (the badge above), the [OpenSSF Best Practices](https://www.bestpractices.dev/projects/17135) passing badge, CodeQL code scanning, OSV-Scanner and npm audit, Dependabot alerts and security updates, dependency review on every PR (new vulnerable dependencies and disallowed licenses fail), zizmor and actionlint on the workflows, ShellCheck, GitHub secret scanning with push protection plus gitleaks, and signed release checksums with build attestations (see [Verifying a download](#verifying-a-download)).
- **Findings:** reviewed weekly; each one is fixed, or dismissed with a written reason.

Scorecard checks that stay low by design:

- **Maintained:** the repository is younger than 90 days.
- **Code-Review / Branch-Protection:** one maintainer; every change still goes through a pull request with required CI.
- **Fuzzing:** the engine is fuzzed upstream by Chromium's OSS-Fuzz and ClusterFuzz.
- **CII-Best-Practices:** the OpenSSF Best Practices form is pending.

## Keyboard shortcuts

| | macOS | Windows |
|---|---|---|
| Command bar / edit URL | `⌘T` / `⌘L` | `Ctrl+T` / `Ctrl+L` |
| Reopen closed tab | `⇧⌘T` | `Ctrl+Shift+T` |
| Pin / unpin | `⌘D` | `Ctrl+D` |
| Toggle sidebar | `⌘S` | `Ctrl+S` |
| Ask AI | `⌘J` | `Ctrl+J` |
| Workbench / Mission Control | `⇧⌘E` / `⇧⌘M` | `Ctrl+Shift+E` / `Ctrl+Shift+M` |
| Split view / close | `⌃⇧=` / `⌃⇧-` | `Ctrl+Shift+=` / `Ctrl+Shift+-` |
| Spaces | `⌃1…9`, `⌘⌥←/→` | `Alt+1…9`, `Ctrl+Alt+←/→` |
| Little window / private window | `⌘⌥N` / `⇧⌘N` | `Ctrl+Alt+N` / `Ctrl+Shift+N` |
| Archive / downloads | `⌥⌘A` / `⇧⌘J` | `Ctrl+Alt+A` / `Ctrl+Shift+J` |
| Settings / all shortcuts | `⌘,` / `⌘/` | `Ctrl+,` / `Ctrl+/` |

## Roadmap

A new Chrome security update always ships first and can come in between any of these.

- **1.12, agents under your control.** Take over a tab and hand it back, and the agent goes on from there. One inbox shows every agent: what needs you, what runs, what is done. An agent asks before it acts on a new site, and each space sets how much freedom agents get.
- **1.13, agents that help more.** A proof card after each run with screenshots and the errors it hit. Point at something on a page and leave a note for the agent. Mention tabs in chat, save prompts as one-click skills, and see unread dots on pinned tabs.
- **1.14, a browser that keeps watch.** Get a ping when a page changes. Live folders with your GitHub pull requests and recent Google Docs. Agents on a schedule, notes next to the page, and a replay of what an agent did.

Want something else? [Open an issue](https://github.com/Undermove/meridian-browser/issues/new) and say what you need. Requests with the most 👍 move up.

## Known limitations

<details>
<summary>What doesn't work yet</summary>

- On Windows, quit Arc before importing its logins (it locks its cookie files while open); Arc's extensions don't come over there yet. Google Chrome on Windows locks its logins to itself (App-Bound Encryption), so after importing from Chrome you sign in to your sites once more; its passwords do come over.
- No password manager or sync of its own yet.
- The Windows build has had less hands-on testing than macOS.

</details>

## Build from source

Meridian is a set of patches on Chromium plus its own UI. The code and build steps are in [`chromium/`](chromium/) (about 60 GB free space and a few hours for the first build). `src/` holds the Workbench page and the few UI sources the Chromium build copies in; `mcp/` is the stand-alone MCP bridge for MCP directories. The earlier Electron version (0.4.x) is kept at the tag [`legacy-electron`](https://github.com/Undermove/meridian-browser/tree/legacy-electron). How changes and releases go: [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy

No account, no server, no telemetry. AI features talk only to the AI you connect. Details: [privacy page](https://meridianbrowser.app/privacy.html).

## License

MIT. Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Meridian is an independent project, not affiliated with or endorsed by The Browser Company. "Arc" is a trademark of its owner and is used here only to describe compatibility.

[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to/)
