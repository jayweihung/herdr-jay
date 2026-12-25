# nvim-jay: Neovim beside your agent / agent 旁邊的 Neovim

What it does and how to use it, the same on every OS. Installing: [macOS](macos.md) · [Windows](windows.md).
功能和用法（各系統一樣）。安裝請看 [macOS](macos.md)、[Windows](windows.md)。

The Herdr mod `nvim-jay` opens the pane. The list of the agent's files from Herdr (`cmd-o`) is the `agent-files` mod
([agent-files.md](agent-files.md)): with an nvim-jay pane in the tab, the file you pick opens there.
Needs **Neovim 0.11 or newer** (0.13 needs nvim-jay 1.15), `git`, and `hc` on the machine where the pane opens.

## Contents / 目錄

1. [Features](#1-features--功能)
2. [Keys](#2-keys--按鍵)
3. [Language servers](#3-language-servers--語言伺服器)
4. [macOS vs Windows](#4-macos-vs-windows--兩個系統的差別)
5. [How it is built](#5-how-it-is-built--程式結構)
6. [Agent running as root](#6-agent-running-as-root--agent-用-root-跑)
7. [Snapshots for Bash edits (optional)](#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用)
   ([7a reply hook](#7a-the-reply-hook-answer-the-agents-that-asked-optional--回覆檢查選用),
   [7b Codex and omp](#7b-codex-and-omp--codex-和-omp))
8. [When something goes wrong](#8-when-something-goes-wrong--出問題時)
9. [Gerrit review mode](#9-gerrit-review-mode--gerrit-review-模式)

---

## 1. Features / 功能

- **Follow the agent**: opens the file the agent beside it (Claude Code, Codex or omp) last read or edited — several
  agents: whichever touched a file last; its sub-agents count too (Claude Code's Task, Codex's spawned agents, omp's
  task agents). For Codex and omp see [7b](#7b-codex-and-omp--codex-和-omp). A file the agent writes new opens once it is
  written (after you approve it). Never while you type or with unsaved changes; files over 4 MB are skipped
  (`space o` still lists them), and a file whose last commit is over 4 MB is not marked against it. `space a f` toggles.
  跟著 agent 開檔（Claude Code、Codex、omp 都可以，含它叫出來的 sub-agent）。
- **Live reload with a diff**: files the agent edits reload every second; changed lines show like Claude Code's diff
  (red `-` old, green `+` new). Opening a file in a git repo marks what changed since the last commit.
  Outside a git repo there is no older copy to compare with, so only these get marks: changes made while the file is
  open in nvim, a file the agent wrote new (all `+`), and Bash edits with the snap hook ([7](#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用)).
  The first jump to a file the agent edited earlier shows no marks there (outside a git repo). A file follow opens
  for the first time after a Bash edit with a snapshot is marked against the snapshot (that command's change), not
  against the last commit. At most 50 removed lines show per change, then one line 「…還有 N 行」 (an agent emptying a
  big file doesn't flood nvim).
  agent 改檔時自動重讀，標出改了哪幾行。不在 git repo 裡沒有舊版可比：只有開著時的修改、新寫的檔、和有 snap hook 的 Bash 修改有標記。
- **File tree** on the right ([nvim-tree](https://github.com/nvim-tree/nvim-tree.lua), bundled in the mod, GPL-3.0),
  without git-ignored files; git's marks (✗ changed, + added, ? new) and error dots beside names; the shown file is
  highlighted and the tree moves to its folder. One click on a folder opens or closes it, one click on a file opens
  it (a double click is the same as one). Right-click: 打開／展開／收起, 新增檔案 (a `/` at the end makes a folder),
  改名, 複製路徑, 重新整理, and the agent's files and follow. Nothing in it deletes. Keys: Enter or `o` opens, `R`
  reloads; the rest is the menu.
  檔案樹：點一下資料夾就展開／收起，點一下檔案就打開；右鍵有新增、改名、複製路徑、重新整理。
- **Comments to the agent**: comment a line or a selection, list, delete, and send them all to the agent with
  `hc send`. Control characters are removed before sending, so file text can't act as keys in the agent's terminal;
  quoted lines are cut at 200 characters. Only known coding agents (Claude Code, Codex, Gemini, opencode, pi, omp, aider,
  …) count as agents — never a shell, ssh or a REPL, where the quoted lines would run as commands.
  Comment spans and message shape follow [herdr-nvim](https://github.com/ChmaraX/herdr-nvim) (MIT).
- **Files the agent touched**: a list of files the agent read or edited, newest first, plus files git shows as changed
  (Claude Code, Codex, omp).
- **Language servers**: go to definition, hover, errors — see [3](#3-language-servers--語言伺服器).
- **Mouse**: rest the pointer on a name for its type, on an error to read it. Lists open what you click with one
  click: the tree, the errors / comments list, a review's file list. The middle button does nothing (it used to paste).
  滑鼠：清單都是點一下就開；中鍵不做事（以前會貼上）。
- **One menu (right-click)**: what can be done where you clicked, only what applies, in groups: the language server
  (跳到定義, 找所有用到的地方, 改名: only on a name), errors (the list shows each place once, with short paths),
  comments for the agent (刪掉 only on a commented line, 列出 / 送給 agent only when there are some), editing (剪下 / 複製 /
  貼上 on selected lines; 開網址 on a link). The agent's files and follow are in the tree's menu. On selected lines it is about
  those lines. Drawn like a desktop app's menu: a border, a line between groups, the key on the right (␣ = space);
  the mouse picks what it is over, a ▸ item opens its menu beside it, moving the mouse never closes it; a click
  outside, Esc or q does (selected lines stay selected). Keys work too: j k ↑ ↓, Enter / l / →, h / ←. Every list nvim
  asks you to pick from (which agent, which patch set, a language server's code actions) is this menu too.
  Herdr gives right-clicks to the program only when the pane is labelled `herdr.right-click=program`; nvim-jay sets
  that label. Shift + right-click still opens Herdr's menu.
  一個選單：右鍵就有這裡能做的事（只列用得到的），選幾行再右鍵就是那幾行的；滑鼠移過去就選、▸ 會在旁邊展開，
  點外面或 Esc 關掉。
- **Typing a name or a comment**: a box opens just under the line (title says what it is for, `Enter 送出 · Esc 取消`
  at the bottom); Esc, `q` or a click outside cancels. 要打字時（新名字、留言）在游標下面開一個小框，Enter 送出、Esc 或點外面取消。
- **Two panes on one file**: a heads-up the first time you change a file another nvim also has open.
- **Bash edits**: when a shell command of the agent ends (also with an error, also one run in the background), nvim
  opens what it changed: the files Claude Code saw it change, else a changed file the command names (`/abs/path`,
  `~/x`, `$HOME/x`, or relative to the agent's folder), else the newest changed file in the repo. When nvim catches
  up on several finished commands at once (it was busy), only the last one counts. A background command counts as
  ended only by Claude Code's own task notification, not by text that quotes one (a Read of a log). Codex and omp:
  a command that ended (its result is in the log) opens a changed file the command names, else the newest changed file
  in the repo; a Codex command it knows only reads (`cat`, `rg`, `ls`) opens the file it read instead.
  Bash 指令跑完（失敗或背景跑的也算）就開它改的檔：先看指令裡寫到的檔，沒有才找 repo 裡最新改的。

## 2. Keys / 按鍵

Herdr keys (in `keys.json`, `global`) — differ per OS because Windows has no cmd key:

| | macOS | Windows |
|---|---|---|
| Open nvim-jay beside the focused pane (the tab has one already: go to it) | `cmd-e` | `ctrl-shift-i` |
| The agent's files in a popup, picked one opens here ([agent-files](agent-files.md)) | `cmd-o` | `ctrl-shift-j` |

Inside nvim (`space` is the leader), the same everywhere:

| Key | What |
|---|---|
| right-click | the menu: what can be done here (on selected lines: with them; in the tree: the file or folder) |
| one click | in the tree, the errors / comments list or a review's file list: opens that one (a folder: open / close) |
| middle click | nothing |
| `space o` | files the agent read / edited (+ git changes) |
| `space a c` | comment this line (or the selection in visual mode) |
| `space a l` | list comments |
| `space a d` | delete the comment on this line |
| `space a s` | send all comments to the agent |
| `space a f` | follow the agent on / off |
| `gd` | go to definition; `K` hover; `[d` `]d` errors (nvim's defaults) |

## 3. Language servers / 語言伺服器

Started only if installed on that machine (never as root):

| Server | For | Runs project code? | Starts |
|---|---|---|---|
| `ruff` | Python lint | no (reads files) | always |
| `pyright` | Python types, go to definition | yes: the project's Python (its venv) | always |
| `typescript-language-server` | JS / TS | yes: the project's own `node_modules/typescript` | when the project has it |

There is **no trust step** (no `:JayTrust`; removed 2026-11-09 by jay's choice): opening a `.py` / `.ts` file starts
the server right away. The cost: pyright runs the project's Python (e.g. its `.venv/bin/python`) and TypeScript its
own `node_modules/typescript`, as you. A cloned repo or a pull request can be someone else's code, and follow mode
opens files without asking, so keep repos you don't trust out of nvim (or open them where pyright isn't installed).
不用再打 `:JayTrust`：打開檔案就會啟動。代價是 pyright／TypeScript 會用你的身分跑專案裡的 Python／TypeScript；
不信任的 repo 不要用這個 nvim 開。

git, the language servers and hc are run by full path; on Windows never from the project folder (Windows would
otherwise run a `git.exe` or `ruff.exe` sitting in it). The sudo check runs `pgrep` by name; it doesn't read the
project folder for programs.

A repo can name programs in its own config that git runs. For every git call nvim makes, these are off:
`core.fsmonitor`; the repo's clean / smudge filters, set in `.git/config`, a file it includes (`include.path`,
`includeIf`) or `config.worktree` (your global filters, e.g. git-lfs, stay; with git older than 2.26 every filter is
off); hooks (`core.hooksPath` points at an empty folder) and index writes; any fetch (`protocol.allow=never`,
`GIT_NO_LAZY_FETCH`: a partial clone would fetch a missing file with a command the repo names); submodules
(`git status --ignore-submodules=all`). A repo whose filter name contains `=` (which `-c` can't switch off) gets no
git at all from nvim. The tree's git (nvim-tree's `status`, `rev-parse`) gets all of this too: that is the one
change nvim-jay makes to nvim-tree (`herdr-app/mods/nvim-jay/nvim-tree/README.md`).
別人的 repo 可以在自己的設定裡指定 git 要跑的程式；nvim 跑的每個 git 都把這些關掉（fsmonitor、filter、hook、抓取、子模組）。

## 4. macOS vs Windows / 兩個系統的差別

One `nvim.js` for both; all OS differences sit in its PLATFORM section ([5](#5-how-it-is-built--程式結構)).

| | macOS (and Linux, other machines) | Windows |
|---|---|---|
| Herdr home | `~/.config/herdr-app` | `%USERPROFILE%\.config\herdr-app` |
| Keys | `cmd-e`, `cmd-o` | `ctrl-shift-i`, `ctrl-shift-j` |
| Launcher | `unix.js`: `/bin/sh` finds nvim in `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`; `ship.js` first puts the Lua and the tree in `~/.cache/nvim-jay` on that machine (Linux takes at most 131072 bytes per argument, the Lua is longer), nvim `:source`s it | `windows.js`: writes `mods\nvim-jay\.init.lua` (a command line holds at most 32767 characters), nvim `:source`s it, the tree from `mods\nvim-jay\nvim-tree`; nvim from PATH |
| Finding the agent's session | the pane's process (`~/.claude/sessions/<pid>.json`, Claude Code up to about 2.1.309), or a process under it; then Claude Code's `~/.claude/daemon/roster.json` (background / remote-control sessions); then the agent's folder (below) | a process under the pane's (agents run inside pwsh); then the roster; then the live session in `sessions/*.json` whose folder is the pane's; then the agent's folder (below) |
| Paths | as they are | one spelling (`C:/x/y`), case ignored when comparing |
| Paths in Bash commands | `/abs/path`, `~/x`, `$HOME/x` | `C:\x`, `C:/x`, `/c/x`, `~\x`, `$HOME\x`, `$env:USERPROFILE\x` |
| Agent running as root | follows root's copies if a root view is set up, else a one-line note ([6](#6-agent-running-as-root--agent-用-root-跑)) | — |
| Opened from agent-files through | `~/.cache/nvim-jay/sock/<pid>` | `\\.\pipe\nvim-jay-<pid>` |

Codex and omp: nvim-jay reads their own logs, found the same way on every system, newest first: Codex's
`~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl` (`CODEX_HOME` if set), omp's
`~/.omp/agent/sessions/<folder>/*.jsonl` (`PI_CODING_AGENT_DIR` if set).

| | macOS / Linux | Windows |
|---|---|---|
| Codex | the rollout its process holds open (`lsof`; Linux `/proc`), else the newest one (last 14 days) whose `cwd` is the agent's folder | the newest one whose `cwd` is the agent's folder |
| omp | the session its terminal names (`~/.omp/agent/terminal-sessions/<tty>`), else the newest one whose `cwd` is the agent's folder | the newest one whose `cwd` is the agent's folder |

The fallback has the same shortcut as Claude Code's: two Codex (or two omp) in one folder may get mixed up; on
Windows that is the only way, so start one per folder there. Only plain files really inside those folders are read.
Agents on another machine (`box/t7`) are not followed, the same as Claude Code.
Codex、omp 的紀錄：macOS／Linux 先找那個程式開著的檔（omp 看它的終端機），找不到才用同一資料夾最新的；Windows 只能用後者。

Newer Claude Code (2.1.322 on macOS) no longer writes `~/.claude/sessions/<pid>.json`, so on every system nvim-jay
falls back to the agent's folder: Claude Code keeps its logs in `~/.claude/projects/<folder>/`, the folder being the
agent's cwd (the agent process's own, else the pane's) with every character but A-Z, a-z, 0-9 turned into `-`
(`/Users/me/my.app` → `-Users-me-my-app`, `C:\Users\x` → `C--Users-x`). It follows the newest `<id>.jsonl` there that changed
since that Claude Code started (known from the date of its `sessions/<pid>.<x>.key` file, never its content, or on
Linux from `/proc`; else: changed in the last 24 h). `/clear` starts a new log, and the newest one follows it.
Shortcut: two Claude Codes in the same folder may get mixed up. Only a plain file really inside `~/.claude/projects`
is read (no link leading out of it). Not for an agent under `sudo` (its log is root's; see
[6](#6-agent-running-as-root--agent-用-root-跑)). On Windows the processes under the pane are not yet tested on a real
Windows machine; start the agent in the folder the tab was opened in (no `cd` first) so the pane's folder is the
agent's.
新版 Claude Code 不再寫 `sessions/<pid>.json`：改找 agent 所在資料夾的對話紀錄，取最新的那個（同一資料夾開兩個 Claude Code 可能會搞混）。

## 5. How it is built / 程式結構

```
herdr-app/mods/nvim-jay/
  main.js     picks the launcher: Windows + a pane on this computer → windows.js, otherwise unix.js
  unix.js     macOS / Linux / other machines: /bin/sh finds nvim
  ship.js     puts the Lua and the tree in ~/.cache/nvim-jay/{init,nvim-tree}-<hash> on that machine, once per version
  send.js     how (CHECK / PUT / DONE shell scripts over Herdr exec, arguments under 100000 bytes); tested by run.js
  windows.js  Windows: .init.lua + :source
  mark.js     the argv item both launchers pass, so agent-files finds the pane; a review's --cmd and how its tab opens
  nvim.js     the Lua (one string, NVIM_INIT), run by nvim on the machine where the pane opens
                PLATFORM  every OS difference, in one table P (nothing below tests the OS)
                then: reload + diff, swap-file heads-up, tree, agent + follow, comments, keys, LSP, mouse,
                and REVIEW (a Gerrit change, §9)
  nvim-tree/  the file tree (nvim-tree v1.19.0, GPL-3.0) with one change, files.txt (what ship.js sends), README.md
  LICENSE.txt GPL-3.0: this mod folder only (it bundles nvim-tree); the rest of herdr-jay is Apache-2.0
herdr-app/mods/agent-files/      (its own mod: agent-files.md)
  main.js     finds the pane by the argv item `let g:nvim_jay = 1`; opens a file through nvim's server
              (JN.open_hex), or, without kit files, focuses it and sends alt+o (nvim: <M-o>, its own list)
```

The Lua no longer rides on nvim's command line: it did until 2026-11-14, and once it grew past 131072 bytes nvim-jay
couldn't start on Linux machines (`E2BIG`). The folders on the other machine are named by a hash of what is in them, so
a new version goes there once and two versions side by side don't mix; ones unused for 30 days are removed.

**Tests** (after changing the follow code): `node tests/nvim-jay/run.js` in herdr-jay (Node 18+, Neovim, git;
macOS / Linux). It runs the Lua in a headless nvim with a temp HOME and a fake `hc`, so nothing of yours is touched;
then a second nvim in review mode (`tests/nvim-jay/review.lua`, §9) on a small repo it makes.
改了之後跑 `node tests/nvim-jay/run.js`，全部 ok 才算過。

Programs nvim waits for get a time limit, so a stuck one can't freeze it: `hc` 2 s, `git` 5 s (a git that can't
read the repo's filters in time isn't run at all), `pgrep` 1 s. At the limit the program is killed together with
what it started (macOS / Linux: its process group; Windows: `taskkill /T /F`, since Git for Windows' `git.exe` starts
the real git), so nvim waits up to about twice the limit, usually just the limit. After `hc` times out, nvim asks
it nothing for 30 s; after a `git` call times out, no more git until that round is done (the follow tick, the file
being opened, the key pressed).
程式卡住時有時限，最多約兩倍時限就放手；hc 卡住後 30 秒內不再問，git 卡住後這一輪不再叫 git。

## 6. Agent running as root / agent 用 root 跑

When the agent beside the pane runs under `sudo`, its session log is root's: nvim-jay can't read it, says so once,
and doesn't follow that agent (everything else works). There is no root mode on purpose: an editor running as root
that any program running as you can type into (`hc keys`) would be a root door.
旁邊的 agent 用 sudo 跑時，nvim-jay 讀不到它的紀錄，只提示一次、不跟著開檔；故意不提供 root 模式。

**Root view (optional).** If something on the machine, run by root, keeps copies of what the root agent read or
changed where you can read them, nvim-jay follows those instead. nvim-jay itself never installs or runs that part;
it only reads:

- `<dir>/index.jsonl`: one JSON line per touch: `{"t": <unix time>, "tool": "Read"|"Edit"|"Write"|"Bash"|…,
  "path": "/abs/path", "before": "<sha256>"|null, "after": "<sha256>", "line": <n>|null, "pid": <n>,
  "session_id": "<id>"|null}`. `pid` is the root Claude Code process itself: nvim-jay follows a record only if that
  process runs under the pane of the agent beside it (anywhere below the pane's process: shell → sudo → claude), so
  root agents in other tabs don't move it. A record without `pid` (an older root side) counts only while no record in
  the index has one, and only if its `t` is after nvim started following (never an old touch on open).
  `session_id` is not used by nvim-jay;
- `<dir>/blobs/<sha256>`: the file's content at that moment (up to 4 MB is shown).

Put `<dir>` as the only line of `~/.config/nvim-jay/root_view` (as you, on that machine). Then the file shows as
`root:/abs/path` in a read-only buffer (colors, but no language server or plugins), the change marked against
`before`, the title bar saying 「root 的檔，複本，唯讀」, the cursor on `line`. The tree moves to the folder only if
you can open it. Without the file, a root agent gets the one-line note 「root 的 agent：跟不到（沒有 root_view）」.
有 root 端的複本（root 讀過／改過的檔複製一份給你看）時，在 `~/.config/nvim-jay/root_view` 寫它的資料夾，nvim-jay
就跟著開那份複本（唯讀）；沒有就只提示一行，不會停在「Press ENTER」。

**The kit plugin's hooks for root** (§7): an agent run as root runs them as root, so they run only files root itself
owns, in `.config/nvim-jay` under root's own home (not yours), not group- or
world-writable. Never link that folder (or a file in it) to a normal user's: the hooks then do nothing, as code that
account can write would run as root. nvim-jay runs as you, so it never writes root's copy: on root the plugin does
nothing unless root has its own copy. root 跑的 agent，kit 外掛的 hook 只跑 root 自己的檔（root 家目錄下的 `.config/nvim-jay`，
不能讓別人寫）；不要把它連到一般帳號的資料夾。nvim-jay 是用你的帳號跑，不會寫 root 那份，所以 root 沒有自己那份就什麼都不做。

## 7. Snapshots for Bash edits (optional) / Bash 改檔的快照（選用）

A file changed by a Bash command outside a git repo has no "before" to diff against. The **snap hook** keeps one:
a Claude Code PreToolUse hook that, before each Bash command, saves the files the command names by absolute path,
`~/x` or `$HOME/x` (at most 20, each up to 1 MB, not `/proc`, `/sys`, `/dev`) to `~/.cache/nvim-jay/snap/<tool_use_id>/` (only you can
read them; a copy older than 10 minutes is removed at the next Bash run). nvim-jay then marks what the command
changed. Without it those files just reload.
Keys and credentials are never copied, also not through a link to them: `~/.ssh`, `~/.aws`, `~/.gnupg`,
`~/.config/gh`, `~/.kube`, `~/.netrc` (Windows also `_netrc`), `~/.git-credentials`, `~/.docker/config.json`
(Windows: the same under `%USERPROFILE%`, plus `%APPDATA%\GitHub CLI` and `%APPDATA%\gnupg`).
repo 外的檔被 Bash 指令改掉時，沒有「改之前」可比；snap hook 會在指令跑之前先存一份，nvim-jay 才標得出改了哪裡。
金鑰、帳密檔（`~/.ssh`、`~/.aws` 等）一律不存；超過 10 分鐘的複本在下一次跑 Bash 時刪掉。

The hook is a Lua file nvim-jay writes itself, on every machine where it runs (macOS, Windows, a Linux server):
`~/.config/nvim-jay/snap_hook.lua` (Windows: under `vim.uv.os_homedir()`, usually `%USERPROFILE%`), refreshed when
nvim-jay updates. It runs with `nvim -l`, so it needs nothing but Neovim.

**Turn it on with kit** (together with the reply hook of 7a, for Claude Code, Codex and omp): on each machine where
agents run, once agentkit-library has the plugin,

    kit add plugin nvim-jay

and restart the agents. The plugin carries the hook files itself (`hooks/files`: `snap_hook.lua`, `reply_hook.lua`,
`omp_hook.js`) and runs those first, so every machine `kit sync` reaches has the current hooks, also one where nvim-jay
never ran (home, a Windows machine without Herdr); a machine whose plugin is older than 1.9 runs the ones nvim-jay
writes to `~/.config/nvim-jay`. Claude Code and Codex give the plugin's folder as `CLAUDE_PLUGIN_ROOT`; omp's module
finds `hooks/files` next to its own folder. The plugin is
[herdr-app/kit-plugins/nvim-jay](../herdr-app/kit-plugins/nvim-jay) (agentkit-library takes it with
`kit collect https://github.com/jayweihung/herdr-jay --path herdr-app/kit-plugins/nvim-jay`). Nothing to edit per
machine: its hook finds `nvim` on PATH, else in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` (Windows: the
zip's `%LOCALAPPDATA%\Programs\nvim-win64\bin`, winget's `C:\Program Files\Neovim\bin`, scoop's shims), and does
nothing (exit 0, no output) when nvim or the hook file is missing. Claude Code runs it before `Bash` and `PowerShell`
(Windows: in Git Bash, so Git for Windows is needed there; without it Claude Code shows a hook error and goes on).
Codex asks once per plugin version to trust its hooks (`/hooks`; kit reminds you with `kit pending`, and trusts a
signed version itself); on Windows it runs them in PowerShell. omp loads nvim-jay's module, `omp_hook.js` (7b).
kit 裝：每台跑 agent 的機器 `kit add plugin nvim-jay` 一次（Claude Code、Codex、omp 的 snap hook 和回覆檢查一起裝），
外掛自己帶 hook 檔（`hooks/files`），`kit sync` 到哪台那台就是最新的，不用等那台開過 nvim-jay；nvim 它自己找，不用改路徑。
Codex 要在 `/hooks` 信任一次。

**Changed a hook?** SNAP_HOOK, REPLY_HOOK and OMP_HOOK in `herdr-app/mods/nvim-jay/nvim.js` are the only source. After
changing one, add the version to nvim-jay's `CHANGES.md`, run `node tests/nvim-jay/hook-files.js` (it writes them to
the plugin's `hooks/files` and sets `plugin.json`'s version to nvim-jay's and a sum of `hooks/`: Claude Code keeps a
plugin per version, so an unchanged version keeps running the old hooks), commit both; `node tests/nvim-jay/run.js`
fails while they differ. Once the commit is on GitHub, agentkit-library takes the plugin again (the `kit collect`
above, then `kit push`); machines get it with `kit sync`. Never edit `hooks/files` by hand.
改了 hook（nvim.js 的 SNAP_HOOK、REPLY_HOOK、OMP_HOOK，唯一的來源）：`CHANGES.md` 加一版，跑
`node tests/nvim-jay/hook-files.js`（寫進外掛的 `hooks/files`、更新版本），一起 commit；上了 GitHub 之後
agentkit-library 再收一次外掛（上面的 `kit collect`，再 `kit push`），各台 `kit sync` 就拿到。不要手改 `hooks/files`。

Only files that are yours run: each hook follows links to the real file and runs it only if it and its folder are
owned by you, under your home and not group- or world-writable (Windows: under `%USERPROFILE%` with no link or
junction on the way); otherwise it does nothing, exit 0. For an agent run as root, see [§6](#6-agent-running-as-root--agent-用-root-跑).
只跑你自己的檔：連到別處、或別人寫得到的（group／world 可寫）都不跑；root 的情況看 §6。

**Added them by hand before?** After `kit add plugin nvim-jay`, take these out, or each hook runs twice (two copies
per command, the same reminder twice); keep everything else there, e.g. kit's own `sync --hook`, `handoff-hook`,
`codex-guard`:

- `~/.claude/settings.json`, under `"hooks"`: the `PreToolUse` entry whose command is `… -l …/.config/nvim-jay/snap_hook.lua`,
  and the `Stop`, `SubagentStart` and `SubagentStop` entries whose command is `… -l …/.config/nvim-jay/reply_hook.lua`
  (a list left empty goes too)
- `~/.codex/hooks.json`: the same four entries
- the file `~/.omp/agent/hooks/pre/nvim-jay.js`

以前手動加過的：加了外掛之後把上面這些拿掉，不然每個 hook 都跑兩次。

**Without kit** (only for a machine that doesn't use kit): open nvim-jay once on that machine, then add this to
Claude Code's `~/.claude/settings.json` there (back it up first; keep its other settings;
if `"PreToolUse"` already exists, add this entry to its list; no settings.json yet → wrap the snippet in `{ }`):
沒有 kit 的機器才手動加：nvim-jay 會自己把 hook 寫到每台機器上；在那台機器的 Claude Code 設定加這段就啟用：

```json
"hooks": {
  "PreToolUse": [
    { "matcher": "Bash", "hooks": [{ "type": "command", "command": "nvim -l ~/.config/nvim-jay/snap_hook.lua" }] }
  ]
}
```

`nvim` must be on the PATH Claude Code runs hooks with; if not, give its full path (macOS Homebrew
`/opt/homebrew/bin/nvim`, a Linux server `~/.local/bin/nvim`). Windows (not yet tested there): full paths, and
matcher `Bash|PowerShell`; see [windows.md §5a](windows.md#5a-snap-hook-for-claude-code--snap-hook). The hook prints nothing and
always exits 0; only if nvim itself can't start does the hook fail (`"onFailure": "continue"` keeps that from blocking).
Check: after the agent runs a Bash command naming a file, `~/.cache/nvim-jay/snap/` has a folder for it.

### 7a. The reply hook: answer the agents that asked (optional) / 回覆檢查（選用）

Agents talk with `hc send`; a message arrives tagged `<hc from="t7 review">…</hc>`. An agent sometimes reads it and
stops without answering, and the one that asked waits. The
**reply hook** is a Claude Code Stop hook that catches this at the source: when the agent is about to stop, it looks at
what came in since its last stop, and for each message from another agent that it didn't answer with `hc send` to
that agent (by its address, its id under any machine name, or its name), it keeps the agent going once with a reminder:
answer, or just stop if it was only a notice. A message that says in its first line it wants no answer (`不用回`,
`不用再回`, `不必回`, `[FYI]`) is never reminded; nor is one from the agent itself. Each message is reminded at most
once (how far it looked: `~/.cache/nvim-jay/reply/<session>`), and never twice in a row (Claude Code's
`stop_hook_active`). It reads only the newest part of the transcript (at most 4 MB), runs no other program, and
anything unexpected (no transcript, bad input) lets the agent stop.
別的 agent 用 hc send 傳來的訊息，agent 要停之前還沒用 hc send 回，就提醒它一次：要回就回，只是通知就直接結束。
訊息第一行寫了「不用回」「不用再回」「不必回」或 `[FYI]` 的不提醒；同一則只提醒一次。

Every stop (a reminded one too), inside a Herdr terminal (`HC_TERMINAL_ID`), it also writes what the agent said last
to `~/.cache/nvim-jay/said/<terminal id>` (`{ at, text }`, 0600; its last words: Claude Code's
`last_assistant_message`, else the transcript's last text): the last line of its last words that asks something
(？ or ?), else their last line, markdown marks taken off, at most 200 characters. The kit mod reads it:
when it asks you something, Herdr's own Agents list shows the agent as Needs you ([patches.md](patches.md) `0010`).
每次停下來也把它最後說的話（最後一句問句，沒有就是最後一行）記在 `~/.cache/nvim-jay/said/<terminal>`，
kit mod 讀它：那句是在問你時，Herdr 的 Agents 清單把它標成 Needs you。

In the same stop it also checks the agent's **進度** for agent-page ([agent-page.md](agent-page.md)): a turn that did
work (3 tool calls or more) in a Herdr terminal, where this user has Herdr's folder (`~/.config/herdr-app`, or
`HERDR_APP_HOME`), and whose `status.json` (`mods/agent-page/.pages/<terminal id>/`, or `pages/` where agent-page
isn't installed) wasn't written since the last stop (or never): it keeps the agent going once to rewrite it, the
format in the reminder. With an unanswered message too, both are in one reminder. Claude Code, Codex and omp alike
(omp through its hook module, §7b); it works for agents already open, as the hook file is read at each stop.
同一次也看說明頁的「進度」：這一輪做了事（3 次以上工具）卻沒更新 `status.json`，就提醒它一次去寫；
跟回覆檢查合成一則。Claude、Codex、omp 都適用，已經開著的 agent 也馬上生效。

It also keeps agent-page's folder with the **conversation**, not the terminal: each stop writes the conversation's id
into the folder (`.session`), and when a conversation starts (the plugin's SessionStart hook) in a terminal that has no
folder yet, e.g. `claude --resume` in a new terminal or kit's 重開接回, it renames the folder that id was written in
last to the new terminal's id, so its 進度 and pages are there at once. Only on SessionStart, never on a stop (two
terminals open on one conversation would take it from each other). Claude Code and Codex; omp has no SessionStart
here, its folder stays with the old terminal. The SessionStart hook is read when an agent starts: open ones get it
when they are opened again.
說明頁的資料夾跟著對話走：每次停下把對話 id 記在資料夾裡（`.session`）；同一段對話在新的格子開起來（例如
`claude --resume`、kit 的重開接回），而新格子還沒有資料夾時，把舊資料夾改名成新格子的編號，進度和說明頁馬上就在。

nvim-jay writes it next to the snap hook, `~/.config/nvim-jay/reply_hook.lua`, on every machine where it runs. The
kit plugin turns it on with the snap hook (`kit add plugin nvim-jay`, [§7](#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用)),
`SubagentStart` / `SubagentStop` included. Without kit, add a Stop entry to that machine's `~/.claude/settings.json`
(same rules as above: back it up, keep the rest, add to `"Stop"` if it is there; full `nvim` path if needed;
Windows: under `%USERPROFILE%`):

```json
"hooks": {
  "Stop": [
    { "hooks": [{ "type": "command", "command": "nvim -l ~/.config/nvim-jay/reply_hook.lua" }] }
  ],
  "SubagentStart": [
    { "hooks": [{ "type": "command", "command": "nvim -l ~/.config/nvim-jay/reply_hook.lua" }] }
  ],
  "SubagentStop": [
    { "hooks": [{ "type": "command", "command": "nvim -l ~/.config/nvim-jay/reply_hook.lua" }] }
  ]
}
```

`SubagentStart` / `SubagentStop` (optional, same file) let Herdr's Agents list show an agent that stopped while its
sub-agents still run as working ([patches.md](patches.md) `0009`): on those
two events, and on every stop, the hook writes `~/.cache/nvim-jay/subs/<terminal id>` (`{ at, list }`, 0600): the
sub-agents running, or done in the last 30 minutes, newest first, at most 12, each with its type and description
from Claude Code's `<session>/subagents/agent-<id>.meta.json`. On those two events it does nothing else and never
keeps a sub-agent going. 加上 SubagentStart／SubagentStop 兩段，它自己開的子 agent 還在跑時，Herdr 的 Agents 清單把停下來的它顯示成工作中。

Codex and omp get the same hook ([7b](#7b-codex-and-omp--codex-和-omp)); other agents aren't reminded. Sending yourself: put `不用回` (or `[FYI]`) in the first line of a message that needs no answer, so
the hook doesn't remind about it.

### 7b. Codex and omp / Codex 和 omp

Follow and `space o` need nothing: nvim-jay reads Codex's and omp's logs itself ([4](#4-macos-vs-windows--兩個系統的差別)).
The two hooks above work for them too: the kit plugin (§7) turns them on for Codex (its `hooks/hooks.json`) and omp
(its `hooks/pre/nvim-jay.js`, which loads the plugin's own `omp_hook.js`, else nvim-jay's below). Without kit, turn each on in that agent's
own settings, as below. 跟著開檔不用設定；snap hook 和回覆檢查 kit 外掛一起裝好，沒有 kit 才在 Codex、omp 各自的設定加。

**Codex** (0.167+; hooks are on by default) reads `~/.codex/hooks.json` (`CODEX_HOME` if set), in Claude Code's
format: its shell tool calls itself `Bash` there, and its `tool_use_id` (`exec-<id>`) is the id its log gives the
command, so the snapshot of a command is found. Stop's `{ decision: "block" }` keeps it going once, as for Claude
Code; SubagentStart / SubagentStop give its spawned agents (no meta files: the type is Codex's `agent_type`). Without
kit, add (keep other entries, e.g. kit's; full `nvim` path; Windows `C:/Users/<you>/...` and `nvim` from PATH, not yet
tested there):

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [{ "type": "command", "command": "/opt/homebrew/bin/nvim -l /Users/<you>/.config/nvim-jay/snap_hook.lua", "timeout": 15 }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "/opt/homebrew/bin/nvim -l /Users/<you>/.config/nvim-jay/reply_hook.lua", "timeout": 15 }] }
    ],
    "SubagentStart": [
      { "hooks": [{ "type": "command", "command": "/opt/homebrew/bin/nvim -l /Users/<you>/.config/nvim-jay/reply_hook.lua", "timeout": 15 }] }
    ],
    "SubagentStop": [
      { "hooks": [{ "type": "command", "command": "/opt/homebrew/bin/nvim -l /Users/<you>/.config/nvim-jay/reply_hook.lua", "timeout": 15 }] }
    ]
  }
}
```

Codex asks once, at its next start, to review new or changed hooks: choose to trust them (it remembers that in
`config.toml`). A Linux server: `~/.local/bin/nvim` and `/home/<you>/...`.
Codex 下次啟動會問要不要信任新的 hook，選信任就好。

**omp** (18.18+) has no hooks.json; it loads JavaScript hook modules from `~/.omp/agent/hooks/pre/` (and a plugin's
`hooks/pre/`). nvim-jay writes one next to the Lua hooks, `~/.config/nvim-jay/omp_hook.js` (kept current like them;
it runs the Lua hooks next to it); the kit plugin loads its own copy (else this one), and without kit you load it with a file of one line, `~/.omp/agent/hooks/pre/nvim-jay.js`:

```js
export { default } from "/Users/<you>/.config/nvim-jay/omp_hook.js";
```

(Windows: `"file:///C:/Users/<you>/.config/nvim-jay/omp_hook.js"`, not yet tested there.) It runs the snap hook before
each bash call, the reply hook when the main agent is about to stop (a `block` keeps it going once), and the reply
hook's SubagentStart / SubagentStop when a sub-agent starts and ends. It finds nvim where nvim-jay's launcher does
(`~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`; Windows: PATH), never blocks a tool, and gives up
after 5 s (the reply 10 s). Restart omp after adding it. omp 要在 `~/.omp/agent/hooks/pre/` 放一行的檔，指到 nvim-jay 寫的
`omp_hook.js`，重開 omp 就生效。

## 8. When something goes wrong / 出問題時

OS-specific problems (install, PATH, keys) are in each install guide. These are the same everywhere:

| What you see / 看到什麼 | Why / 原因 | Fix / 怎麼修 |
|---|---|---|
| "nvim-jay needs Neovim 0.11 or newer" | Neovim older than 0.11 (e.g. Ubuntu's apt) | install a newer Neovim (the official release or a PPA) |
| "找不到 hc" inside nvim | `hc` not found | install Herdr core; check `hc --version` |
| nvim never follows the agent | agent isn't Claude Code, Codex or omp, it runs on another machine, nothing read yet, or follow is off | `space a f`; on Windows see [4](#4-macos-vs-windows--兩個系統的差別) |
| A Codex / omp beside follows the other one in the same folder | two in one folder: the newest log wins (always on Windows) | one per folder ([4](#4-macos-vs-windows--兩個系統的差別)) |
| No hover / go-to-definition | server not installed on that machine | install it; `:checkhealth vim.lsp` |
| No "another nvim has this file" warning | the other nvim uses no swap file, or is on another machine | — |

Anything else: `:messages` in nvim, plus a photo of the error.

## 9. Gerrit review mode / Gerrit review 模式

Opened by the Gerrit panel's **在 nvim 看** ([gerrit.md §9](gerrit.md#9-read-a-change-in-nvim--在-nvim-看)), never by
`cmd-e`: a new tab in the change's own folder (a git worktree at that patch set); quitting nvim closes the tab (with
Herdr app patch 0006, [patches.md](patches.md); without it a shell stays in the tab). The panel passes
`--cmd "let g:nvim_jay_review = '<…>/review.json'"`; that file is the panel's (files, comments, base and head, a jump)
and it rewrites it when something changes. Everything else of nvim-jay stays (language servers, the mouse, the
menu); follow is off and there is no tree. nvim-jay's own comments for an agent are off in the change's files: there
you comment on Gerrit.
由 Gerrit 面板的「在 nvim 看」打開，在那個 change 自己的資料夾開新分頁；左邊是改過的檔，右邊是整個檔案。
不用記鍵：在檔案裡按右鍵（或 Enter）就有這裡能做的事，選幾行再按右鍵就是那幾行的；下面的 space r … 只是捷徑。

- **Left**: the change's files in Gerrit's order: 新增 / 刪除 / 改名, `+N -M`, `💬N（K 未解）`; ✓ on the ones you
  opened (kept per patch set in `seen.json` beside review.json); 看過 N / M. `Enter` or one click opens one.
  `o`: tests first / Gerrit's order.
- **Right**: the whole file. Changed lines are marked against the change's **base** (its parent, or the older patch set
  picked in the panel), not against HEAD; a renamed file against its old name; a deleted file shows what it had, all
  in red. It opens on the first change.
- **Comments**: this patch set's under their line, as threads: `💬 Alice（未解決）：…` in yellow, replies `↳ Bob：…`,
  resolved threads grey, your drafts blue `📝 你的草稿（還沒送出）`.
- **Right-click (or Enter) on a line** (in a file of the change): the menu (§1) with the change's part first:
  💬 留言（寫意見） and 🔧 直接改給作者看 (a suggested edit, below), 🤖 問 agent 這一行; then each thread on the line as one ▸
  item (🟡 open, ⚪ resolved: 回覆, ✅ Done, 👍 Ack, and on your own change 🤖 請 agent 照這則改) and each draft of yours
  (▸ 改草稿, 刪掉草稿); then the change: ⏩ the next unresolved thread, 🔍 看還沒推的改動 (your change), 🆕 another patch
  set (▸ only what it changed since, or all of it), 📄 commit 說明 (in a window below; q closes it). The language
  server's items follow when there is one. In the list: 開這個檔, 先看測試. Elsewhere (other files) Enter does what it did.
- **Select lines, then right-click (or Enter)**: 🤖 ask the Gerrit agent about them (the question can be empty: what
  does it do, anything wrong; the panel sends the change, file, lines, this folder's path and the diff of exactly those
  lines), 🔧 直接改給作者看: the lines open in a small window below; change them, `:w`, a note if you like (`:q!`: never
  mind). It becomes your draft with Gerrit's suggestion block (shown as ✏️ 建議改成：…), and the author applies it with
  one click. Or 複製.
  留言是寫意見，作者自己改；直接改給作者看是你改好，作者在 Gerrit 按一下就套用。
- **Older patch sets**: their threads that are still open show on the lines they are on now, 第 M 版留的.
- **Your own change** (the list says so): 🤖 請 agent 照這則改 in an unresolved thread's ▸, 🔍 看還沒推的改動 (the folder's
  diff); `]u` `[u` the next / previous unresolved thread nobody has answered.
- **Where it goes**: every one of these is a line in `from-nvim.jsonl` beside review.json (`draft`, `reply`, `edit`,
  `delete`, `update`, `ask`); the panel saves drafts on Gerrit (on the thread's patch set; they show at once, marked
  存到 Gerrit 中…), moves the folder, or asks the agent. Drafts are published with the panel's 💬 送出回覆. Nothing is
  published from nvim.
- **A newer patch set**: the panel looks once a minute; the list says 🆕 有第 N 版了, and while it downloads ⏳ (or ⚠
  why it didn't). The same folder moves; the files reload.
- **The panel's clicks**: a file clicked in the panel's list opens here too (review.json's `jump`, read every second).

| Key | What |
|---|---|
| `]f` `[f` | next / previous changed file (marks it seen) |
| `]c` `[c` | next / previous change in this file |
| `]u` `[u` | next / previous unresolved thread nobody has answered |
| right-click or `Enter` (in a file) | the menu above (lines selected: for those lines) |

Shortcuts for what the menu has (the menu shows them on the right):

| Key | What |
|---|---|
| `space r c` | 留言 on this line |
| `space r s` | 直接改給作者看 (this line, or the selected ones) |
| `space r a` | ask the Gerrit agent (this line, or the selected ones) |
| `space r u` | another patch set |
| `space r m` | the commit message |
| `space r l` | the list of files (back to it, or open it again) |
| `o` (in the list) | tests first / Gerrit's order |

The files can be edited (to try something), but the panel then can't move the folder to another patch set until you
undo them (`git checkout .`).
檔案可以改來試，但改過之後面板就換不了版本，要先還原。

