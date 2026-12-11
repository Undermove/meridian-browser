# Workbench MCP API

One agent opens terminals and chats in the Workbench, types into them and waits for their answers.  
Six tools, stable since Meridian 1.7.

## What it does

The Workbench is Meridian's IDE tab. Its terminals run shells and agent chats with Claude Code, Codex and others. Over Meridian's MCP server ([connect an agent](https://meridianbrowser.app/developers/)), an agent can:

- List terminals and chats
- Open one in a project
- Split
- Read the screen
- Read the output
- Type
- Wait for output
- Wait for a status
- Wait for the end

**Stable** The names below, their arguments and the meaning of their results don't change in later versions. New optional arguments and new result fields may be added. Ignore fields you don't know.

## Access

The tools follow the agent access level in **Settings › AI**, like every other Meridian tool:

1. **Off** Default None of them.
2. **Read only** `workbench_list`, `workbench_read` and `workbench_wait`.
3. **Ask before acting** Also `workbench_open`, `workbench_split` and `workbench_send`, each after your OK in the window.
4. **Full control** All six without asking.

Agents see only Workbench tabs in the spaces they may use (**Settings › AI › Agents can use**). A new Workbench tab opens only a folder you opened in the Workbench before.

## Terminals and positions

A terminal's id is `"<tab id>:<terminal>"`, such as `"12:t3"`. It comes from `workbench_list` and stays the same while the terminal lives.

Its **status** is the one the Chats list and Mission Control show:

| status | Means |
| --- | --- |
| `working` | The agent or program is busy. |
| `needs_you` | It waits for a person: a permission, a question, a sign-in. |
| `done` | It finished, and nobody has looked yet. |
| `idle` | Nothing going on. |
| `unknown` | The program reports nothing: a plain shell, or a tool without hooks or OSC 7501. |

Claude Code and Codex chats report through their hooks. Any other program reports with [OSC 7501](https://www.superlogical.com/rex/docs/build/program-status), the program-status sequence from Rex that Ghostty and herdr read too. Meridian reads it in every Workbench terminal and answers its feature detection.

A **position** counts the output a terminal has printed so far. `workbench_send` returns one; pass it as `since` to `workbench_wait`, and the wait finds what came after your input, even if it came before the wait began.

## workbench_list

No arguments. Returns `workbench_tabs`: one entry per Workbench tab with `tab_id`, `project` (the folder's path, or null) and `terminals`. Each terminal has:

| Field | What |
| --- | --- |
| `terminal_id` | Its id. |
| `kind` | `shell`, `claude`, `codex`, … as the Workbench started it. |
| `name` | Its tab's name. |
| `cwd` | The folder it started in. |
| `status` | As above. |
| `running` | False once its program ended. |
| `exit_code` | Once it ended. |
| `program_status` | When its program reports OSC 7501: `state`, and `kind`, `app`, `title`, `message`, `progress` when given. |
| `position` | Its output so far. |

## workbench_open

| Argument | What |
| --- | --- |
| `project` required | The project folder's absolute path. If no Workbench tab shows it, one opens in the background. |
| `kind` | `shell` (default), or an agent the Workbench offers: `claude`, `codex`, `gemini`, `copilot`, … |
| `command` | Typed and run once it starts: a shell command, or a first message to an agent. |
| `name` | Its tab's name. |

Returns the new terminal, as in `workbench_list`. An agent the person hasn't used before asks them first, in the Workbench.

## workbench_split

| Argument | What |
| --- | --- |
| `terminal_id` required | The first of the two. |
| `other_terminal_id` | Another terminal of the same tab. Omit it to open a new one next to the first, with `kind`, `command` and `name` as in `workbench_open`. |
| `direction` | `right` (default) or `down`: where the second one goes. |

Returns the new terminal, or `shown`: the two ids. Picking a third terminal in the Workbench ends the split.

## workbench_read

| Argument | What |
| --- | --- |
| `terminal_id` required | The terminal. |
| `mode` | `screen` (default): what it shows now, a line per row. `output`: its recent output as plain text, colours and other escape sequences removed. |
| `lines` | For `output`: how many of the last lines. Default 100, at most 5000. |

Returns `text` and `position`; the screen also has `cols`, `rows` and `cursor` `{x, y}`.

## workbench_send

| Argument | What |
| --- | --- |
| `terminal_id` required | The terminal. |
| `text` required | What to type, as the person would. Control characters go as themselves: `"\u0003"` is Ctrl-C. |
| `submit` | Press Enter after it. It goes a moment later, on its own, so Claude Code and Codex take the text as sent. |

Returns `position`, from just before the text.

## workbench_wait

| Argument | What |
| --- | --- |
| `terminal_id` required | The terminal. |
| `until` required | `status`, `output` or `exit`. |
| `status` | For `status`: `working`, `needs_you`, `done` or `idle`. |
| `pattern` | For `output`: a regular expression in [RE2 syntax](https://github.com/google/re2/wiki/Syntax), searched in the plain-text output. |
| `since` | For `output`: search from this position. Default: only what is printed after the call. |
| `timeout_ms` | Default 30000, at most 300000. |

Returns `matched`, `match` (the matched text), `status`, `running`, `exit_code`, `output` (the plain-text output since `since`, its last 8000 bytes) and `position`. A wait that runs out of time, or whose program ends first, returns `matched: false`; it isn't an error.

## An example

1. `workbench_open {"project": "/Users/me/app", "name": "Tests"}` → `{"terminal_id": "12:t4", …}`
2. `workbench_send {"terminal_id": "12:t4", "text": "npm test", "submit": true}` → `{"position": 312}`
3. `workbench_wait {"terminal_id": "12:t4", "until": "output", "pattern": "Tests: \\d+ passed|failed", "since": 312, "timeout_ms": 120000}`
4. `workbench_read {"terminal_id": "12:t4", "mode": "output", "lines": 40}` for the details.

## Next to Rex

[Rex](https://www.superlogical.com/rex) drives its terminals from a command line: `rex run`, `rex wait` (for the program to end), `rex capture` (the screen), `rex send` and `rex events`. The Workbench tools cover the same ground over MCP, for any agent that speaks it, and add waiting for output and for a status.

Updated December 5, 2026.
