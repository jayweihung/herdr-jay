# Changelog / 更新紀錄

Newest first. Each entry says what you need to do on your machine.
最新的在上面；每條寫了要做什麼。
Needs: **mods** = copy the mod folders again (macOS symlinks: nothing) · **gerrit** = copy the Gerrit panel again
(only if you installed it) · **gerrit plugin** = a line in `gerrit.json` (only if you use the Gerrit agent; the entry
says which) · **kit** = update kit itself on every machine where agents run (`kit self-update`, `kit sync`) ·
**layout** = jay's layout again (Windows: copy the file; macOS link: nothing), or your own layout as the entry says ·
**snap hook** = a line in Claude Code's `settings.json` on each machine where you added the hook (the entry says
which) · **core** / **app** = rebuild · **keys** = see [docs/keys.md](docs/keys.md).

Each mod also keeps its own `CHANGES.md` (shown in the mod as its version and 改動紀錄): when a change to a mod is
user-visible, add a bullet under a new or current version at the top of that mod's `CHANGES.md`.

## 2026-12-22, kit mod 1.207: smoother with many agents running

- What each agent said, its sub-agents' latest step and its background shells were read by one program each, 5 to 8 a
  second with 30 agents. Now one program per machine reads them all, every 15 seconds. 很多 agent 同時跑時 Herdr 比較順：
  原本每格各開一次程式去讀，現在同一台機器每 15 秒合成一次讀完。
- Needs: **mods**.

## 2026-12-21, kit mod 1.200: no "background role cell" notice for a tab just opened

- A role cell opened from 放到 space… or the left column, in the seconds before Herdr sees its Claude as an agent, was
  taken for one running in the background: a notice said it had been put in the window. It is in a tab here already:
  no notice. 剛開好的角色格不再跳「背景的角色格放進視窗了」。
- Needs: **mods**.

## 2026-12-21, kit mod 1.199: 放到 space… when the layout has no spaces list to drop on

- The Agents panel said to drag an agent onto a space in the Agents or Spaces list, but jay's layout (the office
  column in the sidebar) and Herdr's current `main` have no such list, so a drag landed nowhere. Without one, each
  card has the 放到 space… button again. Agents 面板：版面沒有可以放的 space 清單時，改回「放到 space…」按鈕。
- Needs: **mods**.

## 2026-12-20, kit mod 1.192: the key 等你 names is the one you set; side panels start closed

- 等你's box names the key `keys.json` gives `kit.office` (it said ⌘K on Windows too, where nothing was bound); how to set one: [docs/kit.md](docs/kit.md#install--安裝). 等你頁寫的快捷鍵是你真的設的那個。
- jay's layouts start with the Gerrit and Kit panels closed: both open, a 1024 px wide window had no room left for the terminal. 版面第一次打開時 Gerrit、Kit 面板是關的，終端機才有位置。
- Needs: **mods**; **keys** (optional); **layout** only for a new install.

## 2026-12-17: the 熱門 panel is gone (熱門 is in Nook now)

- Herdr's 熱門 button and panel (`herdr-app/mods/trend`) are removed: Nook's 熱門 (desktop and phone) has all of it. The collector (`herdr-app/trend`, its two jobs) keeps running and feeding Nook. 熱門按鈕和面板拿掉了，改在 Nook 看；抓資料的照常跑。
- Needs: **layout** (Windows: copy jay-win.json again), and delete `<Herdr home>/mods/trend` (your copy or link of the mod); move its `.reports/` (深入查 reports) to `<Herdr home>/trend/reports/` first if it has one.

## 2026-11-28, kit mod 1.23, Gerrit 1.5, 熱門 1.10: kit place is gone (kit 0.18.0); an agent in a space is a kit open tab

Needs: **mods**, **gerrit** (if you installed it). **kit** 0.17.0 or newer on the machines whose spaces you put agents
in (kit 0.18.0 has no `kit place`).

- Kit mod 1.23: dragging an agent onto a space (or 放到 space…) always opens a new tab there with
  `kit open <tool> --agent <name> --tab-env HC_TERMINAL_ID`, in the space's folder. A machine whose kit is older than
  0.17.0 is told 「那台的 kit 太舊：要 kit 0.17.0 以上（在那台打 kit self-update）」 and nothing opens. docs/kit.md §把 agent 放到 space.
- A folder an older kit placed an agent in (`agent:` in its `.agentkit`) becomes a plain folder at kit 0.18's next
  `kit sync`: its rules, skills and MCP stay, as the folder's own.
- Gerrit 1.5 and 熱門 1.10 find their kit gerrit / trend agent by `kit tab list --json` (a tab `kit open --agent` started,
  still running), asked every minute in the background, only of machines with a running agent, not by a folder's `.agentkit`.
- 把 agent 拖到 space 一律用 `kit open` 開新分頁（要 kit 0.17.0）；以前放過的資料夾，kit 0.18 同步後變普通資料夾。Gerrit、熱門面板改看 `kit tab list` 找它們的 agent。

## 2026-11-27, kit mod 1.21: 「Kit：~/ai」 in a space's right-click menu (app patch 0035)

Needs: **app** (rebuild with `herdr-app/patches/v0.1.18`, now 35 patches), **mods**. Without the new app the mod works
as before.

- App patch `0035`: a space's right-click menu takes items from other mods (shared `spaces.menu`, like the Agents menu's
  `agents.menu`); picking one opens that mod as a popup with `{ space, folder, machine }`.
- Kit mod 1.21: the item 「Kit：~/ai」 (the space's folder; 「Kit：整個帳號」 at home; 「Kit：server 的…」 on another machine)
  opens the Kit popup for that folder's layer (`kit add|rm --dir`) or the account, on the space's machine, without an
  agent there. docs/kit.md §1. Mac and Windows alike.
- space 按右鍵多「Kit：~/ai」：不用開 agent 就能改那個資料夾（或整個帳號）用的規則、技能、MCP。

## 2026-11-27, kit mod 1.20: the Kit popup, Agents and 自動重開接回 use each tab's own copy

Needs: **mods**. **kit** 0.17.0 on the machines where you want it (older kits: the mod works as before).

- The Kit popup of a tab started through `kit open`: 「這個分頁的（關掉就清掉）」 on top (`kit tab show`; 拿掉 / 加到這個分頁:
  `kit rm|add --tab`). Agents' 開啟 and drag to a space: `kit open <tool> --agent <name> --tab-env HC_TERMINAL_ID` in a
  new tab (the space's running one, by `kit tab list`, is shown instead). A closed tab's copy goes (`kit tab rm`; `kit tab
  keep` when Herdr starts). 自動重開接回 resumes such a tab through `kit open`. docs/kit.md §1, §3.
- Kit 視窗、Agents 的開啟和拖到 space、自動重開接回都改用每個分頁自己那份；分頁關掉就清掉。

## 2026-11-27, programs.json `check`; each tab its own through kit

Needs: **app** (rebuild with `herdr-app/patches/v0.1.18`, now 34 patches). **kit** 0.17.0, only if you want the new-tab
menu to start agents through kit (docs/kit.md → Install → Each tab its own).

- App patch `0034`: `programs.json` entries take `check`, the program that must be installed, when `run` starts the
  agent through a launcher (`run: ["kit", "open", "claude", …], check: "claude"`); `knownAgents()` returns it and judges
  `installed` by it (default: `run`'s first word, as before).
- docs/kit.md: the `programs.json` lines that start Claude Code, Codex and omp through `kit open --tab-env
  HC_TERMINAL_ID`, so each tab has its own rules, skills, MCP, plugins and Claude's memory.
- app 補丁 0034：programs.json 可以寫 `check`（判斷有沒有裝看它）；kit.md 加上經過 `kit open` 開、每個分頁自己一份的設定。

## 2026-11-26, Herdr app v0.1.18 and core v0.1.22; built on a real Windows PC

Needs: **core** and **app** (rebuild both on the new tags with the new patch folders: `herdr-app/patches/v0.1.18`, `herdr-core/patches/v0.1.22`; on a Linux server, its core too). **mods**: as the entry below.

- The same changes as before on the new official releases: core 1 patch (who sent messages to whom), app 33 (the 32 from v0.1.16, renumbered from `0027` on, and `0030` that makes the agents and changes panels' tests load the patched panels). See [docs/patches.md](docs/patches.md).
- First build on a real Windows PC (Rust 1.95.0, Zig 0.16.0): the app's Windows build needed `wry` listed for Windows too (it was listed for macOS only); now in `0022`. The kit mod's tests skip the sh scripts meant for Mac and Linux machines there and run its PowerShell reader with Windows PowerShell 5.1.
- docs/windows.md: clone with `core.autocrlf=false` (with Git for Windows' default `autocrlf=true`, `git am` of the patches fails).
- 換到官方 app v0.1.18、core v0.1.22（補丁內容一樣，app 編號從 0027 起有變）；第一次在真的 Windows 上 build 和測試，補上 Windows 少的 wry。

## 2026-11-26, Windows fixes: agent-page reorder, kit relaunch reason, trend writes and update

Needs: **mods** (Windows: copy agent-page, kit and trend again; trend with the new block in docs/trend.md, which keeps the agent's reports).

- agent-page 1.5: dragging a page tab saves its order on a Windows PC (it needed `sh`; it always said 分頁順序沒存到).
- kit 1.19: on Windows an agent here says Windows 還不能自動重開 without first running `sh`; adding or removing for a folder finds open agents whatever the drive letter's case.
- trend 1.9: the scheduled run and a panel run no longer share one temp file (Windows refused the second, the list stayed old); `push-key` may start with `~\`.
- docs/trend.md: the Windows update block keeps `.reports` (the agent's reports) instead of deleting it with the old folder.
- Windows 修正：說明頁拖分頁存得起來、kit 說明不能自動重開的原因、熱門列表同時寫不再擋住、更新熱門不會刪掉報告。

## 2026-11-20, trend: a video topic needs more than half its words; a word may have other names

Needs: **mods**.

- A video is kept under a topic only when its title has more than half the topic's words (`JISOO earthquake` needs both; before, `JISOO` alone let every JISOO video in). A word may list other names after `/` (`TWICE 子瑜/tzuyu/쯔위`); YouTube is searched with the first.
- 影片主題比對變嚴：標題要有主題超過一半的字；一個字可以用 / 寫別名，搜尋用第一個。

## 2026-11-20, 清空重來 and 繼續 reach an agent you looked at; omp's 壓縮 ends

The Kit context window's 清空重來 and the 繼續 typed after a usage limit reset used `hc send --if idle` for an agent
Herdr shows idle. Once you have looked at a finished agent Herdr shows it idle while the core still says done, so hc
refused: 清空重來 said 沒送出, and 繼續 was tried again every second and a half. Both are sent plainly now, as the
Agents menu does (patch 0014), still only while the agent waits (Codex refuses a command typed in while it works).
omp doesn't report anything while it compacts (its status stays done, no turn ends), so its 「壓縮中…」 waited the
full 3 minutes and then said it had stopped waiting: now it counts as done 30 seconds after the send (app patch
`0032`, kit mod 1.8). Checked with throwaway Claude Code 2.1.329, Codex 0.169.0 and omp 18.18.6 agents: Claude Code and
Codex go working, then done while they compact (a turn ends it); only Claude gets kit's "compacted".
清空重來、自動「繼續」對看過的 agent 也送得出去；omp 的壓縮 30 秒後當作好了。
Needs: mods (macOS links: nothing), app (rebuild with patch 0032).

## 2026-11-20, 壓縮 says it is queued or running, and sends once per agent

Pressing 壓縮 for an agent that was still at work looked like nothing happened (Claude Code held the `/compact` until
its turn ended), so it got pressed again and the agent got several `/compact`. Now the Agents right-click menu (app
patch `0031`) and the kit mod's context window share one compact per agent (shared `compact/<address>`): while the agent
works (or is done while its own work still runs) it is queued, 「已排隊，這輪結束後壓縮」, and typed in once it stops;
then its row, its menu and the context window say 「壓縮中…」 until it is done (a turn ends after it, or kit 0.7.5's
`kit context` says compacted; after 3 minutes a note says it stopped waiting). Pressed again meanwhile, in either place,
it only says 「已經在壓縮了」. `scripts/agents.test.ts` (herdr-app) and `tests/kit/run.js` check it.
壓縮按了會說在排隊、壓縮中；連按、兩邊都按，都只送一次。
Needs: app (rebuild with patch 0031), mods (macOS links: nothing).

## 2026-11-20, agent pages follow Herdr's Appearance

A page opened in agent-page followed the system's light/dark (WebKit's), not Herdr's. The pane now opens it with
Herdr's look in its hash (mode, six theme colors, the interface and terminal fonts); a page with the short script in docs/agent-page.md (For the
agent, step 1) takes them, and repaints when the theme changes. Pages without it look as before.
`tests/agent-page/run.js` checks the hash. 說明頁跟著 Herdr 的外觀和字型走；頁面要貼文件裡那段程式。
Needs: mods (macOS links: nothing); agents add the script to their pages.

## 2026-11-18, nvim-jay's kit plugin runs only files that are yours

An agent run as root ran the plugin's hooks as root, on whatever `~/.config/nvim-jay` held: a folder linked to a
normal user's, or a file another account could write, ran that account's code as root. Now each of the plugin's
launchers (Claude Code's and Codex's `sh` command, Codex's PowerShell `commandWindows`, omp's module) follows links to
the real file and runs it only if it and its folder are owned by you, under your home and not group- or
world-writable; Windows: under `%USERPROFILE%`, no link or junction on the way. Otherwise it does nothing (exit 0).
On root the plugin does nothing unless root has its own copy (docs/nvim-jay.md §6). `tests/nvim-jay/run.js` checks
it. kit 外掛的 hook 只跑你自己的檔；root 不要把 `~/.config/nvim-jay` 連到一般帳號的資料夾。
Needs: nothing on your own machines (nvim-jay writes its files 0644 in a 0755 folder); agentkit-library collects the
plugin again (`kit collect nvim-jay`), then `kit sync` on each machine; Codex asks to trust the changed hooks once.

## 2026-11-18, mods show their version and 改動紀錄

kit (倉庫 and Agents), Gerrit, 熱門, agent page and agent files show a small `v1.x` in their title row; a click opens
改動紀錄, one row per version (the newest open, the others open on a click), remembered per mod. Each mod's
`CHANGES.md` is where it comes from. nvim-jay has a `CHANGES.md` too but no title row of its own to show it in.

Needs: **mods**.

## 2026-11-18, Windows: run on Windows, not only type-checked

On GitHub's Windows Server 2025 (Windows PowerShell 5.1, Defender on), docs/windows.md as written: core v0.1.21 with
its patch builds and installs, `hc server restart --fresh` works, app v0.1.16 with the 30 patches builds (about 17
minutes) and installs, the five mods pass `herdr-app check`, and a mod's web page shows (example.com) while three
terminals print, Herdr stays up, its data in `%LOCALAPPDATA%\herdr-app\WebView2`. kit with agentkit-library (installed
by its README, `kit init`, skills added): 15 `kit sync --force` in a row and 6 at once with 6 `kit status`, no
failure and no temp file left. kit's own Windows tests (`tests\run.ps1` under Windows PowerShell 5.1, Git's default
`core.autocrlf=true`): kit 0.7.0 failed 12 there (signed approvals never verified on Windows, among them); kit 0.7.1
passes all 513. Not tried by a person yet: typing in a page, clicking out of it, another screen's scale.
在 GitHub 的 Windows 主機照 windows.md 實際裝好跑過：core、app、mod 檢查、網頁格都正常；kit 接 agentkit-library 連續 sync 沒出錯；
kit 自己的 Windows 測試 0.7.0 有 12 個沒過（簽過的核准紀錄在 Windows 上一直驗不過等），0.7.1 全過。
Needs: **kit** (Windows: `kit self-update`, then `kit sync`, for 0.7.1).

## 2026-11-18, nvim-jay's hooks as a kit plugin

The snap hook and the reply hook (docs/nvim-jay.md §7, §7a, §7b) are now a kit plugin,
`herdr-app/kit-plugins/nvim-jay`, for Claude Code, Codex and omp at once: `kit add plugin nvim-jay` on each machine
where agents run, once agentkit-library has collected it. Nothing to edit per machine: it finds `nvim` on PATH, else in
`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` (Windows: where docs/windows.md installs it), and does nothing
while nvim or nvim-jay's hook files are missing. Claude Code's matcher is `Bash|PowerShell`; Codex runs it in
PowerShell on Windows, Claude Code in Git Bash; omp loads nvim-jay's `omp_hook.js` through it. Checked on macOS with
kit 0.7.0 (Claude Code, Codex, omp); not run on Windows yet. Adding them by hand stays, for machines without kit.
snap hook 和回覆檢查改成 kit 外掛：`kit add plugin nvim-jay`，Claude Code、Codex、omp 一起裝，不用改路徑。
Needs: **snap hook**: after `kit add plugin nvim-jay`, take out the entries you added by hand, or each hook runs twice:
in `~/.claude/settings.json` and `~/.codex/hooks.json` the `PreToolUse` entry running `…/nvim-jay/snap_hook.lua` and
the `Stop`, `SubagentStart`, `SubagentStop` entries running `…/nvim-jay/reply_hook.lua`, and the file
`~/.omp/agent/hooks/pre/nvim-jay.js`. 加了外掛後，把以前手動加的拿掉。

## 2026-11-18, Windows: the app builds with web pages; PATH and updates without stopping

From the first Windows build at the office. `0022` (web pages on Windows) left `wry` out of the Windows dependencies, so
the app didn't build there (`unresolved import wry`); it is in now, and `any_page` (used on macOS only) no longer warns.
docs/windows.md: after adding a folder to PATH, new tabs see it; if what Herdr starts still can't find it,
`hc server restart --fresh` from a PowerShell outside Herdr (plain `restart` keeps the old PATH; terminals keep running);
the app can be updated by hand while Herdr is open (rename the running exe first); Neovim updates replace the folder;
the app's version check says 0.1.16; LLVM's `LIBCLANG_PATH` only for the no-admin archive. 熱門 (`fetch.js`, trend.md)
finds Herdr's home through `XDG_CONFIG_HOME` too, as Herdr does; the kit panel no longer runs `sh` on Windows.
Web pages on Windows (`0022`, after a review of the code; type-checked on a Mac, not run on Windows yet): a page is made
after the frame, not while Herdr draws (wry waits for WebView2 by running the window's messages: Herdr could crash when
a page first opened while a terminal printed); it moves to its place again after the window goes to a screen with
another scale; a click anywhere else in Herdr gives the keys back; pages without `persist` keep their data in
`%LOCALAPPDATA%\herdr-app\WebView2` (not beside the exe, where it could stop `just install`) and each page has its own
profile (no sign-in shared between mods). `0023`, `0025`, `0026`, `0030` only moved with it.
Windows 第一次實機 build：0022 少了 wry，app build 不起來，補上了。PATH 加完新分頁就看得到，還是找不到才跑 `hc server restart --fresh`；app 可以開著換。
網頁格：不在畫面繪製中建立（之前可能當掉）、換螢幕縮放會重新對位、點別處鍵盤會回來、資料不放安裝資料夾、每頁自己的登入。
Needs: **app** (Windows: run the app blocks of docs/windows.md 8.2 again; macOS: nothing, the build there is the same), **mods**.
The tag `for-herdr-v0.1.16-r1` still has the old `0022`: follow `main`.

## 2026-11-17, tag for Herdr app v0.1.16 / core v0.1.21

`for-herdr-v0.1.16-r1`: herdr-jay for Herdr app v0.1.16 with the 30 patches in `herdr-app/patches/v0.1.16/` (up to
0030, files dropped on a terminal) and core v0.1.21 with the one in `herdr-core/patches/v0.1.21/`. Checked on macOS;
Windows not yet (see the README tag table). 新標記：app v0.1.16＋30 個補丁、core v0.1.21＋1 個補丁；只驗過 Mac。
Needs: nothing new if you follow `main`; to pin this state, check out the tag.

## 2026-11-17, 熱門 syncs with a site of yours

Optional: 熱門's topics, stars, progress, plays, the trend agent's notes and the player's settings kept on a site of
yours through its sync page, which the panel keeps in a 1 px persistent web element (`trend-sync`) and talks to over its
`#`. Not signed in: that element becomes the whole panel with the site's sign-in page, for you to sign in. The first
sync moves your files up once (they stay as a backup); then the files `fetch.js` reads are rewritten from the synced
state. No `trend/sync-origin`: nothing changes. 熱門可以同步到自己的網站：沒登入會放大登入頁給你登入；第一次同步把本機檔搬上去，舊檔留著。
Needs: **mods**; to use it, your site's origin in `trend/sync-origin` and your local `mod.json` (docs/trend.md「Sync」).

## 2026-11-17, files dropped on a terminal reach it again

A web page that had been shown and then moved away (熱門's video, QT, 說明頁, a zoomed pane restored) still took the
files and screenshots dropped where it had been, so the terminal under it got no path. A hidden page now keeps no
frame (macOS and Windows; patch 0030). 拖到終端機的截圖、檔案不會再被藏起來的網頁格收走。
Needs: **app** (rebuild with patch 0030).

## 2026-11-16, 方案用量 has bars

The 方案用量 box in an agent's context window draws a bar under each window (5 小時, 每週…): the accent color, from
70 % yellow, from 90 % red; a window that reset is empty. 方案用量每一行下面多一條比例條。
Needs: **mods** (kit).

## 2026-11-16, Gerrit: 深入 Review

A fifth 問 agent button, **深入 Review**: the panel gets the change's code on this computer the way 在 nvim 看 does
(your clone, else a download; no nvim opened), then asks the Gerrit agent to review it in depth with the new skill
`deep-review` (kit: `gerrit-deep-review`): who calls what changed, similar code, tests, architecture. It only reads
the folder and runs nothing from the change. docs/gerrit.md §7.
問 agent 多一個「深入 Review」：先把這一版的程式放到本機（像在 nvim 看，不開 nvim），再請 agent 連呼叫端、測試、架構一起看。
If you edited the buttons with ✎ 編輯問題, the new one isn't there: press 還原成原本的, or add it yourself
(`/gerrit-panel:deep-review {change} {patchset} {url} {folder}`). 改過按鈕的話新按鈕不會出現：按「還原成原本的」或自己加。
Needs: **gerrit** (Windows: copy `gerrit` again; macOS link: nothing). A kit gerrit agent: **kit** (`kit sync` once the
kit sources have `gerrit-deep-review`).

## 2026-11-16, panels come back where you left them

Closed and opened again, after a mod reload or a Herdr restart: agent-page shows the tab you were on (and its pages
keep their localStorage); Gerrit is back on the change, file, compared patch sets or search you had open, with
resolved threads, the full commit message and passed requirements still unfolded; kit's Agents panel is back on the
agent you had open and the 關係 card you picked, 放大's window keeps its own scope click, the Kit panel's search words
and the context popup's open lists stay.
面板關掉再開、mod 重新載入或重開 Herdr，都回到你上次看的地方（分頁、change、檔案、搜尋、展開的區塊）。
Needs: **mods** (Windows: copy `agent-page`, `gerrit` and `kit` again; macOS links: nothing).

## 2026-11-16, trend: 熱門 has your topics, stars, 排列 and site chips

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- ＋ 加主題 in 熱門: your words, searched on HN, PTT, Reddit and Dcard at once and then about every hour, each its
  own section (docs/trend.md「My topics」). 熱門也能加主題：馬上去四個站搜，之後約每小時一次。
- ☆ on any card keeps it under ⭐ 收藏, by topic or subject; 排列: 最熱 / 最新進榜 / 升溫最快 / 留言最多; a chip per
  site (HN, Reddit, PTT, Dcard, Threads, Digg). 收藏、排列、各站分類。
- Brighter, still Herdr's: each site its own color (the theme's), section headings with an accent bar, cards that
  lift under the mouse. 顏色亮一點，照 Herdr 主題。
- The player's ✨ 背光 turns the player page's glow on and off (`glow=0`). 播放的背光可以開關。
- `trend/proxy` now carries fetch.js's own requests too (PTT, HN, YouTube's search), not only last30days'.
  代理也給 fetch.js 自己的請求用。
- The player: back from another tab it goes on where it got to; the panel opens on the tab you left (a restart too),
  the video's card says ▶ 上次看到; the ask box asks about the video playing; the panel hidden, the player page pauses
  itself when it hears the page go hidden. 影片切分頁回來接著播；重開回到上次的分頁；播影片時「問 agent」問這支影片；收起面板由播放頁自己暫停。

## 2026-11-16, the Agents menu's 壓縮 works again after Herdr was opened from a terminal

App patch `0028`: Herdr opened from a terminal inside Herdr (an agent running `open`) kept that terminal's hc identity,
so the Agents right-click 壓縮 / 清空 / 繼續 reached the agent as a message from that terminal and did nothing. The app
now drops it when it starts. kit's page button also says the right words right after a click.
從 Herdr 裡的終端機重開 Herdr 後，右鍵「壓縮」等會變成「某格傳來的訊息」而沒作用；app 啟動時清掉那個身分。
Needs: **app** (v0.1.16 with its 29 patches: `0029` the agents / files / changes panels remember what you saw), **mods** (kit).

## 2026-11-16, everything you can click answers the mouse

Needs: **mods** (Windows: copy `kit`, `gerrit` and `trend` again; macOS links: nothing).

- Buttons that showed no change under the mouse now do: kit's fold headers (規則、skill…, a context group), its
  「還有 N 個…」, the tool and color pickers, the live bot, 「新增」's mode chips and 「收好後加到整個帳號」; Gerrit's
  「還有 N 串已解決的」; 熱門's subject chips, 更多, its links, the 影片 tab's 加 and 看 buttons. 滑鼠移上去沒變化的按鈕都補上變化。

## 2026-11-16, trend: the 影片 tab's top row is your topics

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- The row on top is your topics: click one for its videos, ✕ takes it out with its videos (a starred one stays),
  ＋ 加主題 opens a box to type one or click a suggestion, searched at once. The suggestions no longer sit above the
  videos as if they were about them, and lose their 不要. 影片分頁上面一排就是主題：點它看影片、✕ 連影片拿掉、
  「＋ 加主題」打字或點建議，馬上搜。
- A topic keeps only videos whose title has at least half its words (YouTube filled 「tzuyu run away」 with other
  members' vlogs and a drama); ＋ 加主題 really searches now. 主題只收標題有一半以上關鍵字的影片；加主題現在真的會馬上搜。
- A topic's first search takes any upload time (the official M/V, the music shows), the later ones this week's
  uploads; topics you have got that search once on the next run. 新主題第一次搜不限時間（正版 MV 也會出來），之後只搜這週新上傳的。
- Each topic has three lists, each its own YouTube search, and a 看 bar picks one: 最相關 (YouTube's order, any
  time), 最多人看 (YouTube sorted by views), 最新上傳 (this week's, gathered 5 weeks). 每個主題三份清單，各自去 YouTube
  搜：最相關、最多人看、最新上傳，用「看」切換。
- ⭐ 收藏 is split by the topic that found each video; and a topic chip keeps the 看 list (it showed all its videos,
  as did a reload). 收藏照當初搜到的主題分開放；點主題後「看」的清單不會跑掉。
- The tabs' pages remember what you picked (the chip on top, 看, the ＋ box open) across the panel closing and Herdr
  restarts; it lasted only as long as the page did. 上面選的分類、「看」都會記住，重開 Herdr 也一樣。

## 2026-11-16, trend: every 30 minutes

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing), and the job's interval: macOS
`StartInterval` 1800 in `~/Library/LaunchAgents/com.herdr-jay.trend.plist`, then `launchctl bootout
gui/$(id -u)/com.herdr-jay.trend` and `launchctl bootstrap gui/$(id -u) <that plist>`; Windows: register the task
again with `New-TimeSpan -Minutes 30` (docs/trend.md「安裝」).

- The job runs every 30 minutes (was every hour); the line under the title says 「下次約」 by it and no longer says
  「不花 token」. Reddit, PTT, Dcard and Threads keep their own 2 to 4 hours, the 影片 searches their 3 hours.
  熱門每 30 分鐘更新一次；標題下那行不再寫「不花 token」。

## 2026-11-16, trend: PTT's texts read on every run

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- PTT post texts are read on every run (20 not yet read, most 推 first), not only when PTT's list is read again, so
  the whole list has them within a few hours; a card still without one says 「內文還沒讀到」 under **更多**. PTT 內文改成
  每輪都讀 20 篇，幾小時內讀完；還沒讀到的卡片在「更多」裡會說。

## 2026-11-16, trend: a card shows the post's first lines

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- A card shows the first three lines of the post itself (PTT's text, Dcard's excerpt, a Reddit text post, Threads'
  whole post) and **更多** opens all of it. PTT's texts are read once each (`trend/ptt-text.json`), at most 20 new ones
  a refresh. 卡片上顯示內文前三行，按「更多」看全文；PTT 每篇只讀一次，每次最多讀 20 篇新的。

## 2026-11-16, trend: what's rising, what's new, one card per story

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- `fetch.js` keeps each link's first sighting and score per run (`trend/history.json`): a card that rose in the last
  1 to 3 hours says **↑ +N**, one under 3 hours old says **新進榜** (after 6 hours of history), and the chips
  **🔥 升溫** / **🆕 新進榜** show only those. The same story on several sites or boards (PTT's `Re:` replies too) is one
  card with the others under it. 熱門標出升溫中、新進榜的；同一件事在多個站或看板合成一張卡。

## 2026-11-16, trend: the whole of each site's list, PTT's 8 boards

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- The 熱門 list shows everything the sites' own front pages gave (about 200 rows; the subject chips sort it) instead
  of the first 60, and PTT reads its 8 most popular boards instead of 4. 熱門清單不再只放 60 條，各站抓到的全部都放（約 200
  條，用主題鈕篩）；PTT 改抓熱門看板前 8 個。

## 2026-11-16, trend: Dcard and Threads in the list

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing), Chrome or Edge installed.

- Dcard's popular list (what https://www.dcard.tw/f fetches itself, in headless Chrome: its API gives scripts
  Cloudflare's 403; every 3 to 4 hours) and Threads' pick for a visitor (it has no logged-out trending list: each
  run's 10 or so posts join the last day's, most 讚 first, 30 kept) join the list, which now goes to 60. Pages that
  never go idle are driven over DevTools on 127.0.0.1. 熱門清單加了 Dcard 熱門和 Threads（訪客推薦累積 24 小時），清單放到 60 條。

## 2026-11-16, trend: PTT in the list

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- PTT's popular posts join the list (its 4 most popular boards, posts with 50 推 or more; plain HTTP, adult boards
  left out), sorted into subjects by board (Stock → 股票, HatePolitics → 政治, …) or by words; the list now goes to
  40. Reddit and PTT share one gentle schedule (every 2 to 3 hours; blocked: 6, 12, 24 hours). 熱門清單加了 PTT
  熱門看板的高推文文章，清單放到 40 條。

## 2026-11-16, trend: the list and 報告 as web pages, grouped by subject

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing).

- The 熱門 list and the 報告 tab are web pages now (cards in Herdr's colors; subject chips on top to filter; 更多 for
  the top comment and links), grouped by subject: AI, 科技, 股票, 財經, 政治, 國際, 科學, 娛樂, 遊戲, 體育, 趣聞, 其他,
  from words in the title, Digg's topic or Reddit's subreddit (no model: a few land in the wrong group).
  last30days' cross-checked topics are marked 跨站. 熱門清單和報告分頁改用網頁畫，依主題分組（多了股票、政治），上面的
  主題鈕可以篩選。

## 2026-11-16, trend: Reddit's own front page in the list

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing), Chrome or Edge installed.

- After last30days' topics, the list takes HN's, Reddit's (r/all, today) and Digg's front pages in turn. Reddit's page
  is opened by your Chrome or Edge, headless with a profile of its own (Reddit blocks scripts and proxies with 403),
  every 2 to 3 hours; blocked, it waits 6, 12, then 24 hours and the 熱門 button posts a notification. last30days
  itself runs without Reddit now (its search only got 403), and one 來源 line under the title names each site once
  (✓, or why not). 熱門清單多了 Reddit 今日熱門：用本機 Chrome／Edge 無頭開一頁（不讀你的登入），
  2 到 3 小時一次；被擋就停 6、12、24 小時並跳通知。

## 2026-11-16, trend: 影片, your own YouTube searches

Needs: **mods** (Windows: copy `trend` again; macOS link: nothing), then restart Herdr once (its `mod.json` now allows
`https://www.youtube.com`: a mod's allow list is read when Herdr opens the panel, not when the code reloads). To use
it: `~/.config/herdr-app/trend/videos.txt`, one search per line.

- The panel's new 影片 tab lists what YouTube's search found this week for each line of `videos.txt` (e.g. `TWICE
  子瑜`), with thumbnails, newest found first; click plays it in the panel (⤢ shows the panel alone in its row). `fetch.js` reads YouTube's search page
  (no key, no browser), each search at most every 3 hours, gently (your Chrome's version in the user agent, cookies
  kept); blocked, it stops for 6, 12, then 24 hours and the tab says so. 熱門面板多了「影片」分頁：videos.txt 一行一個
  YouTube 搜尋，每 3 小時最多搜一次，被擋就停 6、12、24 小時。
- Optional, just the player: a small page on an https site of yours plays the embedded player (YouTube's needs an https
  page around it), its URL in `trend/player`, its site in a local `mod.json` (docs/trend.md「Just the player」).
  只要播放器：自己的 https 網站放一頁，網址寫進 `trend/player`。
- 📝 整理重點 above a playing video: the trend agent writes its key points (from the subtitles), shown under the
  player. 播放時按「📝 整理重點」，trend agent 整理的重點顯示在播放器下面。
- 建議的主題 at the top of the 影片 tab (no tokens): channels and title words from the videos you play, and YouTube's
  search box suggestions for your searches, as small chips: ＋ adds it and searches it at once (fetch.js --videos), ✕
  never again. 影片分頁上面自動建議新主題，按 ＋ 加入並馬上搜。
- Searches take YouTube's Shorts too (the Shorts shelves of the search page). 搜尋結果也收 Shorts。
- ☆ on a video's card keeps it under ⭐ 收藏 for good (stars.json). 喜歡的影片按 ☆ 收藏，不會被擠掉。
- Leaving a video (← 影片, another tab) stops it: the player turns to a blank page (a web element lives on unseen).
  離開播放畫面影片就停。
- A video goes on from where you left it (▶ 上次看到 on its card), with the player page in docs/trend.md「Just the
  player」 (its new version reports how far you got); YouTube's watch page starts there too. 換一支再回來，會接著播。

## 2026-11-16, agent-page's 進度 stays current

Needs: **mods** (nvim-jay, kit, agent-page: macOS symlinks: nothing; Windows: copy the three again).

- nvim-jay's stop hook (the reply check) also keeps an agent going once when a turn of work (3 tool calls or more)
  didn't write its `status.json`, for Claude Code, Codex and omp, agents already open included. One reminder with
  the reply check's. 做了事卻沒更新進度，結束前提醒一次（三種 agent、已經開著的也算）。
- kit: `agents.waiting` says why (the pending's text, the line that asks); agent-page shows it first under 等你
  (「Kit 看到：…」), so 等你 and Needs you say the same thing even when the agent wrote nothing.
  「等你」最上面是 Kit 看到的原因，跟 Needs you 一致。
- agent-page: 「更新 … 前」 is the file's own time, not the `updated` the agent typed. 時間看檔案本身。

## 2026-11-16, Herdr app v0.1.16, and text in mod panels can be copied

Needs: **app** (build v0.1.16 with its 27 patches, `herdr-app/patches/v0.1.16/`; core unchanged, v0.1.21), restart
Herdr.

- App on the official v0.1.16 (`034f8b8`): the 25 patches moved onto it, unchanged in what they do. v0.1.16's own
  changes include terminal selection commands (`terminal.select_all`, …) and a fix to where a selection ends.
  app 換到官方 v0.1.16，原本 25 個 patch 照樣有。
- New `0026`: text in every mod panel (Kit, 熱門, agent-page, Gerrit, …) can be selected by dragging across it and
  copied with the copy key; with nothing selected the key goes to the terminal as before, and a plain click still
  clicks. 所有 mod 面板的字都能拖曳選取、按複製鍵複製；沒選字時複製鍵照舊給終端機。
- `0027`: the license notices list the web element's crates (no behavior change). 授權清單補齊。
- The v0.1.15 folder stays for a machine still on that tag. 還在 v0.1.15 的機器照舊用那個資料夾。
- Windows, in order: `git pull` herdr-jay ([windows.md](docs/windows.md) 8.1) → the **app** blocks of 8.2 with
  `$tag = "v0.1.16"` → quit and reopen Herdr → try copying text in the Kit panel. Then `kit self-update; kit sync`
  (agents there get the progress-note rule: they keep agent-page's 進度). Optional: 8.7, the Files / Changes buttons
  off. Windows 照順序：pull → 8.2 的 app 段落（v0.1.16）→ 重開 → 試複製 → kit 更新；選用 8.7 關掉兩個按鈕。

## 2026-11-16, trend: what's trending, beside your agents

Needs: **mods** (new `trend`: macOS `ln -s`, Windows copy), **layout** (jay's layouts have the 熱門 button and
panel), an hourly job (launchd / Task Scheduler), last30days and a trend agent in a kit source
([docs/trend.md](docs/trend.md) → Install).

- A tab-bar button 熱門 (topics you haven't seen; a ring while fetching) and its panel: what's trending on Reddit /
  HN / Digg, each topic's numbers, why it's up, top comment and sources. Every hour launchd (macOS) or Task Scheduler
  (Windows) runs `fetch.js`: last30days `--discover`, no model, no tokens. 熱門按鈕和面板：每小時抓一次，不花 token。
- 🔎 深入查, 三句話說明 and a question box send to a kit trend agent in this space (`hc send`); none here: the Kit panel
  places one and it starts on the question, as Gerrit's 問 agent. 問問題才花 token，送給這個 space 的 trend agent。
- 報告 tab: the trend agent writes each deep dive as an HTML page; the panel shows it as a web page (needs the Herdr
  build with web elements), and a topic with a report gets 📄 看報告. 深入查寫成報告，在面板裡用網頁看。
- The list shows 20: last30days' 5 to 10 topics, then HN's and Digg's own front pages in turn. 清單補到 20 條。
- kit (and the 熱門 panel): an agent Herdr never heard a status from (shown as its shell) still counts when claude /
  codex / omp runs in front, so putting it in a space, or asking it again, doesn't open a second one.
  沒回報狀態的 agent 也認得出來，不會在同一個 space 再開一個。

## 2026-11-16, agent-page: where an agent stands, and its pages, beside it

Needs: **app** (patches `0023`, `0024` for v0.1.15), **mods** (new `agent-page`, and `kit` for the button: macOS
`ln -s`, Windows copy; [docs/agent-page.md](docs/agent-page.md)).

- A pane right of an agent: the first tab, 進度, is where its work stands (等你 with the command to type, 正在做,
  還沒做, 做完的 of the last 3 days), from a `status.json` the agent keeps; then one tab per HTML page it wrote for you
  (a new one opens by itself). Local files only. agent 右邊一格：進度（等你、正在做、還沒做、最近 3 天做完的），後面是它寫給你的頁面。
- Open it from the page button in an agent pane's header (again: closes it) or 說明頁 in the Agents right-click menu.
  Opening it again doesn't add a second pane, and the keyboard goes back to the agent.
- App: a mod pane gets its own `pane` in `props`; a linked mod's `file://` pages load on macOS (they were blank).

## 2026-11-16, Herdr app: web pages in mods, zoom a panel, the Agents right-click menu

Needs: **app** (patches `0012`…`0022` for v0.1.15; [docs/patches.md](docs/patches.md)).

- A mod can show a real web page (`web.new`, sites listed in its `mod.json`; macOS WebKit, Windows WebView2). The
  page steps aside while a Herdr menu, dialog or popup is open, Herdr's shortcuts keep working while you type in it,
  copy / paste stay in the page, and `persist: true` keeps a sign-in across restarts. **Windows: written but not yet
  run there**; it needs the WebView2 Runtime ([windows.md §3](docs/windows.md#3-herdr-app)). No mod in herdr-jay uses
  it yet.
- `layout.zoom {id}`: a side panel can take its whole row (again: back), e.g. a ⤢ button in the panel.
- Right-click an agent in the Agents list: compact, clear, new, continue, interrupt, pin, close.

## 2026-11-15, Kit: 這次用了 (what this conversation used)

Needs: **mods**; **kit** 0.6.10.

- Agent popup: a line above 這個 agent 在用的 says which skills and MCP servers this conversation used so far (kit
  0.6.10 `kit used`; Claude, Codex, omp), and those rows say 這次用了 N 次, with ・剛剛 when it was after the last
  message you sent. ⟳ asks again. With an older kit the line is not shown.

## 2026-11-15, Kit: 外掛 (plugins) tab

Needs: **mods**; **kit** 0.6.9.

- Kit panel: a 外掛 tab (kit 0.6.9 `plugin` items). ＋ 新增 collects one from a URL (the same 下載看看 → 收進來 as
  skills; the note says its hooks run programs); 收好後加到整個帳號 runs `kit add plugin`. 收來的 groups, 有新版 and
  收新版 count plugins too.
- Agent popup: a plugin is for the whole account only; an agent started in a folder says so instead of a button.
  A 外掛 section lists the ones in use.
- Agent popup: click a skill, rule, MCP or plugin row to read its whole description (wrapped, selectable); click
  again to fold it. Rules now have one (their first `# ` heading, kit 0.6.9).
- Kit panel and agent popup: show the Chinese description when the item has one (`kit describe`, kit 0.6.9),
  the original under it when unfolded; search finds both.
- Kit panel Skills, 收來的: 先不收 stops the 有新版 reminder (in 關係 too) for the versions out now; the author's next
  one reminds again. 再提醒 brings them back.

## 2026-11-15, Kit: collecting skills takes fewer steps; 關係 finds root's service, 等你簽 opens 各機器, more room

Needs: **mods**; **kit** 0.6.8 for one download per repo, adding all at once, the sign card, root's service found, 已簽.

- 收進來 into your own source (push: direct): sent right away (you looked in 下載看看), and 收好後加到整個帳號 (when
  ticked) runs kit add for all of them. A source with other unsent changes is not sent (said why). A source this
  computer signs: a card with 複製指令 (`kit approve <dir> --push`), copied only.
- 關係: 等站長同意 finds an agent run with sudo (root's service) by the terminal's own process above it (kit 0.6.8's
  `up`); 等你簽 opens the Kit panel's 各機器 tab; one this computer already signed is grey, 已簽（serial N）, waiting for
  that account's sync.
- 關係: the room a wide panel (放大) has left goes between the cards, not all at one end.
- 問你: "tell me when it has happened" (機器到了跟我說) is not a question.
- Agent popup: a row's 加到… / 拿掉 says 加入中… while kit runs, then ✓ 已加到… until the list is read again.
- 收來的 skills: once a day `kit outdated --json` (kit 0.6.8) asks each author's git; rows and groups say 有新版 or
  連不到, 關係 has a line, ⟳ asks now, 收新版（N） collects them again by name (your own source: sent right after).
- 收進來: a page's address pasted from the browser (…/tree/<branch>/<folder>) is collected from that branch (kit
  0.6.8 splits it; the panel passes look's ref on).
- 等你放行: a commit the hook (agentkit-check, jay's own) blocks for what a file is (its mode, its type, a binary)
  is a card in the Kit panel, and a 等你同意 line in 關係 (a click opens the panel). 放行並送出 lets that very content
  through (allow.txt; changed later, asked again) and sends; 不要 leaves it unsent. Agents can't write that folder
  (Claude: a deny rule; Codex: its sandbox).
- 收進來: 收好後加到整個帳號 is off until you tick it (whether to use what you collect is yours to decide after
  looking; ticked, it is remembered on this computer).
- 怎麼省: no Skills line any more (it called skills unused without knowing); the tool-results
  line says to compact at a break (mid-task loses details) instead of asking the agent to read less.
收自己倉的 skill：收好直接送出、可勾「加到整個帳號」、要簽章時給一鍵複製指令。關係圖：root 服務點得到、等你簽打開各機器、放大後不擠、「到了跟我說」不算在問你；agent 視窗按「加到…」後顯示加入中、✓ 已加到，不會像還能再按。收來的 skill 一天查一次原作者：標「有新版」「連不到」、一鍵收新版。「怎麼省」拿掉 Skills 那條、工具結果那條改成告一段落再壓縮。

## 2026-11-15, Kit 送出: nothing to send is one line, not a box

Needs: **mods**.

送出 on a source that has nothing left to send (it was already sent, e.g. `kit add` pushed it) no longer opens the
送出前看一下 box with only 取消 in it: the panel says "<source>：沒有要送的，已經都送出去了。" and reads the repository again.
沒有要送的時候不再跳只有「取消」的框，面板上寫一行就好。

## 2026-11-15, pane header: no 進度 chip (關係 shows it)

Needs: **mods**.

A pane's header no longer shows what the agent wrote with `kit note`: 關係 already shows it on each agent's box (hover
for all of it), and the header only had room for half a sentence. The header is back to the name, the folder, Kit and
context, all in full; the note is still asked with the context, for 關係.
窗格上方不再顯示「進度」：關係圖每個 agent 的方塊上已經有（滑鼠停上去看全部），標題列又只擠得下半句。標題列回到名字、資料夾、Kit、context。

## 2026-11-15, 關係: a line's words stay readable when zoomed in

Needs: **mods**.

The words on 關係's lines (3 次 · 2 小時前) are drawn after every line and arrowhead, so no other line crosses them; two
that would sit on each other move apart. Zoomed in so far they would not fit between two columns, they show the count
only (the list under the drawing still says when).
關係圖線上的字最後才畫，不會再被別的線蓋住；兩個疊在一起會錯開；放大到塞不進兩欄中間時只寫次數（時間看下面的清單）。

## 2026-11-15, the context window: an omp agent's plan use too

Needs: **mods**, **kit** (0.6.7).

The 方案用量 box in an agent's context window now shows for an omp agent too: what `omp usage` says for the provider of
the model it uses (anthropic, openai-codex…), a model family's own window by name (每週（fable）). kit asks omp in the
background, at most every 5 minutes.
omp agent 的 context 視窗也有「方案用量」：照它用的模型那一家，數字是 omp 自己回報的。

## 2026-11-15, Codex and omp: 背景工作中, sub-agents on Windows, Codex with --no-daemon; install docs

Needs: **mods**; **app** only for Herdr 98 (patch 0011).

- 關係: a Codex or omp whose turn ended while its own background command still runs shows 背景工作中, not
  做完等你看. Codex: its background terminals (`zsh -lc …` under it, by `ps`). omp: its bash jobs run inside omp, so
  they are read from its session file (started, no result yet, not cancelled, within its time limit).
- On Windows itself the panel now reads Codex's and omp's sub-agents, last words and omp's background jobs too,
  through Windows PowerShell (no `sh` there); it finds each agent by its folder.
- An agent put in a space with Codex starts as `codex --no-daemon` (kit gives `codex`): without it Codex can run its
  commands in its shared background server, outside Herdr's terminal.
- Herdr 98 (app patch 0011): the Start menu and Quick Launch offer the agents Herdr knows, as the new-tab menu does:
  Codex as `codex --no-daemon`, omp when it is in your `programs.json`, and on Windows too.
- omp's sub-agent task lines that end shortly after a line break are no longer cut.
- Docs: Codex and omp next to Claude Code in windows.md, macos.md, linux-remote.md and agent-install.md (check,
  install, login, `--no-daemon`, omp in `programs.json`).
- 關係：Codex／omp 這一輪結束但背景指令還在跑，寫「背景工作中」，不再太早變成做完等你看；Windows 本機也看得到它們的子
  agent 和 omp 的背景工作（用 PowerShell）；Kit 面板放的 Codex 會加 `--no-daemon`；安裝文件補上 Codex 和 omp。

## 2026-11-15, nvim-jay follows Codex and omp; their snap and reply hooks

Needs: **mods**; optional: the hooks for Codex (`~/.codex/hooks.json`) and omp (`~/.omp/agent/hooks/pre/nvim-jay.js`),
see [docs/nvim-jay.md §7b](docs/nvim-jay.md#7b-codex-and-omp--codex-和-omp).

- nvim follows a Codex or omp beside it like a Claude Code: the files it reads and edits, a shell command's change,
  its sub-agents; `space o` lists them. It finds their logs itself (Codex's rollout, omp's session); on Windows by the
  agent's folder only (one of each per folder there).
- The snap hook and the reply hook now also work for Codex (its hooks.json, Claude Code's format) and omp (a hook
  module nvim-jay writes, `~/.config/nvim-jay/omp_hook.js`, loaded with a one-line file). The reply hook reads Codex's
  and omp's transcripts, and writes their sub-agents from SubagentStart / SubagentStop.
- The snap hook keeps Codex's command ids (`exec-…`; before, only Claude Code's were kept).
nvim-jay 現在也會跟著 Codex 和 omp 開檔；snap hook、回覆檢查也能給它們用（設定方法在 nvim-jay.md §7b）。

## 2026-11-15, Gerrit panel, nvim-jay: Codex and omp agents too
Needs: mods.
- 問 agent works with a Codex or omp gerrit agent, not only Claude Code: the panel calls the skill each tool's way
  (Codex `$gerrit-review`, omp `/skill:gerrit-review`). Opening a kit gerrit agent, the card's row 用 Claude Codex omp 開
  picks the tool; `gerrit.json` may say `agent.tool`. omp also works with `agent.start` and the two `--plugin-dir`s
  (docs/gerrit.md §7, §8).
- nvim-jay sends comments to omp too (omp reports itself as `omp`, not `pi`). The Kit panel's new-skill hint says omp's
  `/skill:名字`; the context window's switch for typing 繼續 shows for Codex too.

## 2026-11-15, 關係: a line you can click says so (›, a tooltip); Kit 送不出去 opens the Kit panel

Needs: **mods**.

A line in 關係 about an agent goes to its pane when clicked, as before; now it ends with › and says so on hover. Kit
有改動送不出去 opens the Kit panel. A line with nowhere to go (等你簽: signed on the Mac by hand) has no pointer and no ›.
關係上面的提醒：可以點的行尾有 ›（點了跳到那個 agent；Kit 那行打開 Kit 面板），不能點的不會再假裝可以點。

## 2026-11-15, Kit: 送出 shows its steps and how long it has run

Needs: **mods**.

送出 used to say only 送出中… for minutes. Now three steps from the start: 1/3 the list and kit check (then you press 確定送出), 2/3 再確認一次要送的檔案, 3/3
kit check、commit、推到每個遠端, with a bar and the seconds so far.
送出時分段顯示（1/3、2/3、3/3）和已經過幾秒，不再只有轉圈圈。

## 2026-11-15, Kit: a change that can't be sent is said at once, not first when you press 送出

Needs: **mods**.

Once the changed files of a source change (a collect, a new file), the Kit panel tries `kit push --dry-run` by itself.
If kit check would stop it: the strip turns red with kit's reasons, the header says 有問題送不出去, the thing gets a
red 送不出去, 關係 gets a line, and a notification comes once.
收進來的東西如果 kit check 會擋（例如授權檔裡有不該公開的字），馬上告訴你：Kit 面板變紅、那樣標「送不出去」、關係多一行、跳一次通知。

## 2026-11-15, the context chip after /compact: its real number, not 讀取中 until the next reply

Needs: **mods**.

Just after /compact or /clear a Claude's status line says 0 until it replies again, so the chip said 讀取中 for as
long as the agent sat idle. Now the header asks Claude Code itself (`kit context --detail`, at most once every 10
minutes per pane) and shows that number until the status line has one again.
剛壓縮（或 /clear）完、還沒回話的 Claude，context 不會再一直「讀取中」：改問 Claude Code 拿真正的數字。

## 2026-11-15, 關係: a selected card under the mouse no longer turns white

Needs: **mods**.

The theme's selected color is see-through (`#ffffff17`); the mouse over the selected card read it as solid white,
so the card went white and its name could not be read. Now it is a little brighter than the others, as meant.
選中的卡片滑鼠移上去不會再整張變白（字看不到）；只會比旁邊亮一點。

## 2026-11-15, a Codex at its usage limit too
Needs: mods, kit (0.6.6).
- A Codex that stops at its plan's usage limit gets the same red chip and 繼續 once it resets (kit 0.6.6 reads it
  from Codex's own rollout). Codex's free plan has a monthly window: shown as 每月.

## 2026-11-15, a Claude at its usage limit: until when, and 繼續 once it resets
Needs: mods, kit (0.6.5).
- When a Claude stops at its plan's usage limit (5 hours or weekly), its context chip turns into a red
  `[上限 00:10 恢復]`. A minute after the limit resets, Herdr types 繼續 for it, once, and only while it waits.
- The context window (click the chip) shows the plan's usage: how much of the 5 hours and the week this account
  used and when each resets (`kit usage`), and a switch for typing 繼續 (on by default).

## 2026-11-15, context window: what is known shows at once
Needs: mods.
- kit context --detail takes seconds on a long conversation (Claude Code's own count, then the transcript's tail),
  and the window showed only a spinner meanwhile. It now shows the header's number and the plan's use at once; opened
  again for the same agent, the last parts at once (marked as such) while kit is asked anew.

## 2026-11-15, 關係: an agent at its usage limit says until when
Needs: mods; kit 0.6.5 (api 1.7) on the agent's machine.
- A Claude stopped at its plan's usage limit (kit context's limit): its card and a line say 撞到 5 小時上限，00:10 恢復
  (the color of waiting for you); once the limit resets and 繼續 isn't typed yet, deep red and yours; 自動繼續 typed:
  已恢復，已自動繼續. Never 可以關了 while at its limit.

## 2026-11-15, 關係: colors follow what you just did within half a second
Needs: mods.
- Herdr doesn't re-render mods when an agent's status or focus changes, so after you looked at a card (or answered)
  the drawing kept its color up to 2 s and Herdr's Agents list its Needs you up to 5 s. Kit's button now notices
  such a change within 400 ms and re-renders both at once.

## 2026-11-15, 關係: 等太久 is a deep wash, not only another red
Needs: mods.
- Many themes give 等你處理 (blocked) and 等太久 (ansi1) the same red (atom-one-dark: both #e06c75), so a card that
  waited 10 minutes or more now gets a much deeper wash, and its alert line a thicker frame and a wash; the legend's
  squares are drawn the same way.

## 2026-11-14, 關係: a closing offer is not 問你
Needs: mods.
- 之後想改再跟我說 / 有需要隨時告訴我 (later, any time, if needed, 再…) no longer counts as asking you; a sentence
  with a question mark, or 要推的話跟我說, still does.

## 2026-11-14, 關係: an agent that asks you something waits for you (問你)
Needs: mods.
- Done, and its last words ask you (a question mark, or 跟我說 / 回我 / 要不要 / 你決定 / …嗎): its card is colored like
  waiting for you (orange, red after 10 minutes) and says 問你：…, on top of the alerts, and Herdr's Agents list shows
  Needs you (app patch 0010). Unlike 做完等你看 it stays while you look at it and after (Herdr: idle), until you
  answer and it works again; it is never 可以關了.

## 2026-11-14, 關係: 等你同意 colors and clears in seconds
Needs: mods.
- What waits for a person is asked again every 5 s on this computer and every 15 s elsewhere (was every minute), so
  a card's color keeps up with its own line (kit note, every 15 s) instead of lagging up to a minute behind it.

## 2026-11-14, 關係: a new 等你同意 / 等站長同意 shows within a minute
Needs: mods.
- What waits for a person (kit status's pending) is asked again every minute on each machine that answered (and
  root's report file read again), not only with the 10-minute load: a `kit pending add` colors its card and Herdr's
  Agents list within about a minute instead of up to 10.

## 2026-11-14, 關係: this computer's kit pending says 等你同意
Needs: mods.
- A `kit pending add` on this computer waits for you, so its card and line say 等你同意 (orange, red after 10
  minutes), even while you are looking at that terminal; another machine's still says 等站長同意.

## 2026-11-14, 關係: 等站長同意 on the agent that waits

Needs: **mods**, **snap hook** (reply hook), **app** (patch 0010).

- 等站長同意 (kit pending add) finds the agent that waits: kit keeps its pid, the panel asks Herdr (hc get) which
  terminal on that machine runs it. The line names it and a click goes to its card; the card is colored like waiting
  for you (orange, red after 10 minutes) and says 等站長同意 51 分, not plain blue 做完.
- The mouse over a card no longer turns its frame blue (it hid the status color and could read as a new state): the
  frame keeps its color and the card gets a little brighter in it. Selected: its color, stronger. Mac and Windows alike.
- Reply hook: a command with several hc send (hc send a … && hc send b …) counted only the first, so an answer sent
  second was reported as not sent; options with a value (--if idle, --timeout 30) are skipped too. Needs **snap hook**
  again: the hook file (~/.config/nvim-jay/reply_hook.lua) on each machine, written by nvim-jay.
- Herdr's own Agents list (app patch 0010, needs **app**): an agent waiting for the owner's OK shows Needs you, and one
  waiting for you 10 minutes or more turns red, like the 關係 tab; background work spins there with patch 0009. The
  kit mod sets shared `agents.waiting` from its always-running button (kit status every 10 minutes).

## 2026-11-14, 倉庫: collect many skills from one URL at once; skills grouped by where they came from

Needs: **mods**.

- ＋ 新增 → 從網址收別人的: a repo with several skills ticks every one that can be collected (✓ / ○ / ✕ with why
  not), 全選 / 全不選, and 收進來（N 個） collects them one by one (kit collect each), showing 12/39; what could not be
  collected is listed with kit's reason. kit itself is unchanged.
- Skills list: 自己寫的 first, then 收來的 grouped by the URL they came from (third_party.lock): ▸ author/repo N 個,
  closed until clicked (remembered), open while searching; a URL with one skill is one row that says 收自 author/repo.
- An agent's Kit list: a search box over the whole list, and 還沒用的 grouped the same way (收自 author/repo, read from
  third_party.lock on the agent's machine); each skill still has its own 加到這個資料夾.

## 2026-11-14, 關係: omp's and Codex's sub-agents and last words; colors that say whose turn

Needs: **mods**.

- The context chip says 讀取中 (dim to bright) while there is no number yet: just after /compact or /clear, or a
  new agent, until its next reply. It used to say 0%.
- omp and Codex: 子 N on the card, each sub-agent with what it is doing now, and 做完等你看 with what the agent
  last said, like Claude Code. Nothing to install: the panel reads their own files on the agent's machine every 15 s
  (omp: `~/.omp/agent/terminal-sessions`, its session folder; Codex: the rollout files its process holds open, found
  with `lsof` or `/proc`). Not on a local Windows yet.
- Colored all over now means your turn only: waiting for you, 等太久, done for you to look, and a stuck chain.
  停了沒回／互等 has its own color (the theme's magenta, ansi5), on the cards, the line and the alert, apart from
  waiting for you. 同一個資料夾 is a frame only. A one-line legend above the drawing says what each color means.
- A card at work (or with its own work still running) has a frame that breathes, dim to bright, drawn by Herdr
  itself (no timer). The legend words only the colored-all-over kinds; the two frames are not in it.
- An agent waiting for you is on top of the list from the start (not only after 10 minutes), with what it asks:
  「server 在問你 50 秒：「要選 A 還是 B？ (A · B)」」; red past 10 minutes.
- An asker still working when the other stopped, and going on for over a minute, isn't waiting either (it read the
  answer off the other's screen).
- 還沒回 counts from the other's first stop after the message: when it worked on other things later, the asker
  having moved on in between still ends the wait.

## 2026-11-14, 關係: no 卡住 when the asker already moved on

Needs: **mods**.

- 還沒回／卡住 no longer shows when A, after B stopped, worked again or messaged anyone: A got its answer some other
  way (read B's screen, was told) and isn't waiting. Before, an agent that answered on its own screen instead of
  with hc send stayed 「停了但沒回」 forever.
- 提醒它回 no longer fails with "cx is no longer valid", and now also goes to a B that is done (stopped, not looked
  at: what a silent one usually is); hc's `--if` knows idle only, so it failed with "is done, not idle". Still never
  while B works or waits on a dialog; when it can't go it says why.
- 還沒回 stays when A only finished the turn it sent in after B stopped; it ends when A begins working again.

## 2026-11-14, 關係: background work isn't your turn

Needs: **mods**; for Herdr's own Agents list too, **app** (patch 0009).

- An agent whose turn ended while its own work still runs (a command Claude Code runs in the background, or a
  sub-agent) shows as working, 背景工作中：<the command>, and isn't listed as 做完等你看 until that work is over.
  Background shells are seen with `ps` on the agent's machine every 15 s (macOS, Linux), also while the panel is
  closed. With app patch 0009, Herdr's own Agents list shows them as working too (the kit mod sets `agents.busy`).
- 做完等你看 now also finds what the agent said when the hook was still writing it, and Claude Code's own one-line
  summary (Herdr's `report.msg`) where there is no hook.

## 2026-11-14, 關係: an agent's own sub-agents

Needs: **mods**; on each machine, nvim-jay opened there once (it rewrites the reply hook) and the reply hook's
command also under `"SubagentStart"` and `"SubagentStop"` in Claude Code's `settings.json`
([docs/nvim-jay.md](docs/nvim-jay.md) §7a).

- A card says 子 N when the agent's own sub-agents (Claude Code's Agent tool) are running; selecting it lists each
  one (description, type, running since / done when). The reply hook writes them on SubagentStart / SubagentStop
  and every stop (`~/.cache/nvim-jay/subs/<terminal>`); the panel reads them every 15 s while the agent works.
  Each running one also says its latest step (正在：Read：src/a.rs), read from its own transcript every 15 s; hovering
  子 N shows the list. Codex and omp sub-agents are not shown yet.

## 2026-11-14, 關係: what a done agent asked you; cards waiting for you are colored

Needs: **mods**; on other machines, open nvim-jay there once (it rewrites the reply hook file).

- 做完等你看 now says what the agent said when it stopped: the last line of its last words that asks something (？ or ?),
  else their last line, on its card (「做完：srv root 要不要升到 0.6.3？」) and in its own alert line. The reply hook
  writes it (`~/.cache/nvim-jay/said/<terminal>`, on every stop, from Claude Code's `last_assistant_message`); the
  panel reads it from the agent's machine. Without it, the one line the program reported with its status (Claude
  Code's short summary, `status.msg` in herdr-core's record); with neither, the plain 「做完 · 等你看」.
- A card waiting for you (等你允許 / 在問你 from the start, or done and not looked at) has a thick border in its color and
  a tint of it all over; still yellow → red for long waits.

## 2026-11-14, Agents answer each other: 不用回, 提醒它回, the reply hook

Needs: **mods**; for the hook, a Stop entry in Claude Code's `settings.json` on each machine where you want it
(after nvim-jay has opened there once).

- A message whose first line says it wants no answer (`不用回`, `不用再回`, `不必回`, `[FYI]`) no longer counts as
  waiting in the 關係 tab.
- 提醒它回 next to 還沒回 / 卡住: types a reminder into the agent that stopped without answering (only while it is
  idle; once per message).
- The reply hook (Claude Code Stop hook, `~/.config/nvim-jay/reply_hook.lua`, written by nvim-jay): before an agent
  stops, a message from another agent it didn't answer with `hc send` keeps it going once with a reminder.
  [docs/nvim-jay.md](docs/nvim-jay.md) §7a.
- 關係 in a narrow panel: columns that don't fit go on below (like the Agents list), nothing to scroll sideways.
- 關係 also says 等你簽 / 等站長同意 from kit status's `pending` (kit 0.6.3, api 1.6) on every machine and in root's
  report file (the ones the Kit panel's 各機器 reads), asked again every 10 minutes while the tab is open.
- 關係 also says 做完等你看 (done, not looked at yet; no longer counted as 可以關了) and context 快滿 (80 % or more:
  write HANDOFF.md first); each card shows its context %.

## 2026-11-14, Agents panel: 關係 matches the Agents list; waits, idle, offline; 放大

Needs: **mods**.

關係 now reads like the Agents list next to it: one column per space (not per machine), in the list's order, each
card named the way the list names its row, with the list's time and status mark. Lines that pass a column go around
the cards in the gap between rows, so no label lands on a card. A card waiting for you warms up after 2 min and goes
red after 10 (and says what it waits for); one stopped for over 30 min that nobody waits for is dimmed with
「可以關了」 (never closed for you); an offline machine's column turns red with how long. 放大 opens the graph in a big
window. [docs/kit.md](docs/kit.md) §3.

## 2026-11-14, Agents panel: 關係, who talks to whom

Needs: **core**, **app**, **mods** (and the core on each Linux server, so its agents' messages count too).

The Agents panel has two tabs now: 定義 (as before) and 關係: the agents running now in this space (or all), one card
each (status, tab, which CLI and model, its kit note), one column per machine, and a line for every `hc send` between
them (how many, how long ago; dashed: who started whom). Click a card for its lines in words, double-click to go to it.
On top it says what needs a look: an agent that stopped without answering a message (還沒回), a chain of agents each
waiting for the next that ends at one needing you or not answering (卡住; 互等 when it loops), two agents working at
once in one folder. 時間軸 shows each agent's status over the last 15 min / 1 h / 6 h with every message as an arrow,
from a log the Agents button keeps on this computer for a day.
herdr-core `0001` keeps who each terminal sent to; herdr-app `0008` keeps the list current. [docs/kit.md](docs/kit.md) §3.

## 2026-11-14, Herdr app: linked mods reload when edited

Needs: **app** (rebuild with herdr-app patch 0007).

- macOS links herdr-jay's mods into `~/.config/herdr-app/mods`; editing them in the repo now reloads them at once (before:
  only after making the link again or restarting Herdr). Layouts, themes and settings files kept as links too.
mod 用連結裝的，在 repo 裡改完就會自己重新載入（要用打了 0007 patch 的 app）。

## 2026-11-14, kit: the note gets room first in a narrow header

Needs: **mods** (kit; Windows: copy it again).

- When an agent has a note and its header is narrow, the rest gives way in turn so the note shows: the folder (then
  in the note's tooltip), the context chip's numbers (just the %), the Kit chip's counts (just "Kit"; both in their
  tooltips), and last the name. A wide header, or one with no note, looks as before.
標題列窄時進度優先：資料夾、context 數字、Kit 數字依序收起來（都在提示裡）。

## 2026-11-14, kit: what the agent wrote about where it is, in its header

Needs: **mods** (kit; Windows: copy it again) and **kit** 0.6.0 (kit api 1.4) on the agents' machines.

- An agent's header shows `[進度 …]` after the folder: the first line of what the agent wrote with `kit note`
  (the whole note and when in the tooltip, right-click copies, dim after two hours). Asked with the context
  (`kit note --pid <pid> --json`). Older kit: nothing changes ([docs/kit.md §1](docs/kit.md#1-agent-視窗上的-kit-按鈕)).
agent 用 `kit note` 寫的進度顯示在它的標題列（要 kit 0.6.0）。

## 2026-11-14, Gerrit review in nvim: quitting nvim closes its tab

Needs: **app** (rebuild with herdr-app patch 0006) and **mods** (nvim-jay; Windows: copy it again).

- 在 nvim 看 opens nvim by itself in its tab (`tab.new {shell: false}`, [patches.md](docs/patches.md)), so `:q` closes
  the tab instead of leaving a shell. On an app without the patch, the tab still keeps a shell (as before).
nvim 關掉，review 分頁就一起關（要用打了 0006 patch 的 app）。

## 2026-11-14, Gerrit panel: 切到 nvim only while nvim runs

Needs: **gerrit** (Windows: copy the Gerrit panel again).

- After you quit nvim in a review tab, the tab keeps a shell. The panel took that shell for nvim: it kept showing
  切到 nvim (which went to the shell), and 清掉資料夾 said nvim still had it open. Now only a pane where nvim itself
  still runs counts; the button goes back to 🔍 在 nvim 看, which opens a new one.
nvim 關掉後，面板不再把留下的 shell 當成 nvim：按鈕回到「在 nvim 看」，清掉資料夾也不會被擋。

## 2026-11-14, nvim-jay: a real file tree, one-click lists, a typing box; works on Linux again

Needs: **mods** (Windows: copy nvim-jay again, it now has a `nvim-tree` folder), then open nvim again.

- The file tree is nvim-tree (bundled; the `nvim-jay` mod folder is now GPL-3.0, the rest stays Apache-2.0). One click
  on a folder opens or closes it, one click on a file opens it; right-click: 新增檔案, 改名, 複製路徑, 重新整理, and the
  agent's files and follow (moved here from the code menu). Its git runs with nvim-jay's protections.
- One click opens in every list (errors, comments, a review's files). The errors list shows each place once, with
  short paths. The middle button no longer pastes.
- The code menu shows 跳到定義 / 找所有用到的地方 / 改名 only on a name; 看型別 is gone (rest the pointer on the name).
- Typing a name or a comment: a box under the line (Enter 送出 · Esc 取消, a click outside cancels) instead of the
  bottom line.
- Fixed: since the 「在 nvim 看」 entry below, nvim-jay couldn't start on Linux machines (its Lua was over Linux's 131072-byte limit for one
  argument). The Lua and the tree now go to `~/.cache/nvim-jay` on that machine first, once per version.
檔案樹換成 nvim-tree（點一下就開）；清單都點一下就開；中鍵不再貼上；打字改在游標下面的小框；Linux 機器上又能開了。

## 2026-11-14, nvim-jay: one menu on right-click

Needs: **mods** (Windows: copy nvim-jay again), then open nvim again.

- Right-click in nvim opens one menu with what can be done there, only what applies, drawn like a desktop app's menu
  (a border, lines between groups, the key on the right, ▸ items that open beside them). The mouse picks what it is
  over and moving it no longer closes the menu; a click outside or Esc does, and selected lines stay selected.
- In a Gerrit change, right-click and Enter open the same menu: 留言, 直接改給作者看, 問 agent, then each thread on
  the line (▸ 回覆 / Done / Ack / 請 agent 照這則改) and each draft of yours (▸ 改 / 刪), then the change (next unresolved
  thread, another patch set, commit 說明). Selected lines: ask, suggest an edit, copy. nvim-jay's own comments for an
  agent are off in a change's files.
- Gone: nvim's own right-click menu, and `space r r` / `r d` / `r k` / `r e` / `r x` (they took the line's first thread
  or draft; the menu names each one). The commit message opens in a window below (q closes it).
- Lists nvim asks you to pick from (which agent, which patch set, code actions) use the same menu.
右鍵（或 review 裡的 Enter）只有一個選單，只列這裡用得到的；滑鼠移動不會關掉；舊的五個 space r 捷徑拿掉。

## 2026-11-14, Gerrit panel: 在 nvim 看 (a change as files, in nvim)

Needs: **gerrit** and **mods** (nvim-jay too; Windows: copy both again), restart Herdr.

- A change's page has **在 nvim 看**: the patch set shown (or two compared) goes into a folder of its own,
  `~/src/review/<project>-<change>`, made from your clone when there is one (a git worktree beside it), else from a
  download of only that patch set and its parent (asked first, once per project). It downloads in the background with
  a progress bar and 取消, then opens nvim in a new tab.
- nvim-jay's review mode: the changed files on the left (seen ones ticked), the whole file with the changes marked
  against the base, this patch set's comments under their lines, `]f` / `]c` to move on, `space r c` writes a comment
  that the panel saves as your Gerrit draft. A file clicked in the panel opens in nvim too.
- The home page lists these folders; 清掉資料夾 moves one to the Trash. Settings: `review` in `gerrit.json`.
- Also fixed: since 880e059, opening a change in the panel that polls could replace its notification memory.
- A change's page that is open while you write comments in nvim reloads, so their 📝 drafts show right away.
- Fixed: multi-line text in the panel (commit message, 紀錄, comments) ran its lines together; line breaks and
  blank lines now show, and links in it stay links.
- In nvim, **Enter on a line** shows what you can do there; no keys to remember. Comments show as threads, and you
  can reply, Done, Ack, or edit / delete your draft (all saved as Gerrit drafts, published from the panel).
- **A newer patch set**: nvim says so; its Enter menu moves the folder there, only what changed since if you like. The
  change's page reloads and offers the same.
- **Select lines, then Enter**: asks the Gerrit agent about them, with their diff and the folder's path.
- **Suggest an edit**: select lines, Enter, 建議改法: change them in a small window, `:w`; the author applies it with one
  click on Gerrit's page.
- On a newer patch set, older patch sets' unresolved threads show where those lines are now.
- **Your own change**: ask the Gerrit agent to change the files as a thread asks (no commit, no push; nvim marks what it
  changed), see what isn't pushed yet, `]u` to the next unresolved thread.
- Details: [docs/gerrit.md](docs/gerrit.md) §9, [docs/nvim-jay.md](docs/nvim-jay.md) §9.
在 nvim 看：把這一版拉到這台電腦（有自己的 clone 就用它），背景下載有進度條，開好在 nvim 裡左邊是改過的檔、右邊整個檔案和留言；在 nvim 留言會存成 Gerrit 草稿。在檔案裡按 Enter 就有這一行能做的事（留言、回覆、Done、問 agent、換到新的一版），選幾行按 Enter 就問 agent。

## 2026-11-14, Gerrit panel: the owner's buttons only on your changes; votes on the patch set you read

Needs: **gerrit** (Windows: copy it again), restart Herdr.

- Rebase, WIP/Ready, Abandon/Restore, Topic ✎, 合併 (Submit) and Jenkins ▶ show only on your own change, even where
  Gerrit would let you (a project owner, an admin).
- Labels CI votes on (`ci_labels` in `gerrit.json`, default Build and Verified) are shown, never pressed.
- On your own change Code-Review goes up to +1.
- A new patch set arriving while you read: a line says so; replies go to the one you read, no scores or 合併 until you
  press 看第 N 版. Details: [docs/gerrit.md](docs/gerrit.md) §3.
作者才能按的按鈕只在自己的 change 出現；CI 的分數不給按；自己不能 +2；中途有新版會提醒，分數不會打到沒看過的版本。

## 2026-11-13, Gerrit panel: pick the question first; a kit gerrit agent

Needs: **mods**, **gerrit**; for a kit gerrit agent, **kit** (`kit sync` after adding it to your kit source).

- 問 agent: the presets (Review, 整理留言, 為什麼沒過, 幫我回覆) work with no Gerrit agent open. The panel opens one in
  the space you are in and gives it the question as its first message, so it answers once it's up. The
  **＋ 開 gerrit agent** button is gone.
- A kit agent named gerrit counts as a Gerrit agent (its folder's `.agentkit` says `agent:gerrit`) and is what the panel
  opens when your kit sources have one (through the Kit button, like a drag from the Kit panel). It is asked with its
  kit skills (`/gerrit-review …`); the skills are in agentkit-library. Setup: [docs/gerrit.md](docs/gerrit.md) §7.
- Without a kit gerrit agent, `gerrit.json`'s `agent.start` still works: it now opens in a new tab of this space.
- Kit: a place asked for an agent already open in that space sends the question to that one.
- Jenkins ▶ (e.g. ▶ Preflight) shows only on your own changes: the owner runs it. ▶ 只在自己的 change 顯示。
Gerrit 面板：先選問題，沒有 Gerrit agent 就在這個 space 開一個、開好就回答；kit 的 gerrit agent 也算，kit 來源有就用它。

## 2026-11-13, Herdr app: drop at a place in a space; reorder agents by dragging

Needs: **app** (same v0.1.15, now five patches: rebuild it; core unchanged), **mods**.

- `herdr-app/patches/v0.1.15/0005-…`: in the Agents panel grouped by space, every agent row under a space takes a drop
  too, and a line shows where it lands (the header: first; a row: right after it). An agent dragged from the Kit panel
  opens its tab there. Rows also drag to another place in their own space (the tab moves; other spaces refuse it).
- The Kit panel's agent tab icon is its logo cropped to the drawing, as big as the programs' icons.
- The Kit panel shows 放到 space… only on a Herdr that can't drag (dragging shows where it lands).
- Build steps: [docs/macos.md](docs/macos.md) §3/§8, [docs/windows.md](docs/windows.md) §3/§8.2 (app blocks only).
app 同樣是 v0.1.15，多了第五個 patch：Agents 面板裡可以放在 space 的某個位置、也能拖 agent 排順序；Kit 放的 agent 圖示跟其他程式一樣大。要重新 build app。

## 2026-11-13, Herdr app: a placed agent's own logo; one of each agent per space

Needs: **app** (same v0.1.15, now four patches: rebuild it; core unchanged), **kit** 0.5.2, **mods**.

- `herdr-app/patches/v0.1.15/0003-…`: a terminal can have its own icon in the lists (`tab.new {icon}`,
  `terminal.icon`, label `herdr.icon`). An agent dragged onto a space (or 放到 space…) now shows its own logo in the
  Agents panel instead of Claude's ([docs/kit.md](docs/kit.md)). An older app opens it with the program's icon.
- Dropping an agent on a space where it already runs opens no second one: its tab is shown (no toast). With
  `0004-…` you see it while dragging: that space dims, the chip says it's already open there, the pointer shows the
  not-allowed sign, and letting go does nothing.
- kit 0.5.2: placing an agent no longer shows the Claude tools.only note (its author sees it in `kit check`); Claude's
  tool limits no longer name `MultiEdit` (newer Claude Code warned "Deny rule MultiEdit matches no tool").
- Build steps: [docs/macos.md](docs/macos.md) §3/§8, [docs/windows.md](docs/windows.md) §3/§8.2 (the app blocks only;
  they already apply every patch in the folder).
app 同樣是 v0.1.15，多了第三、第四個 patch（agent 自己的 logo；拖的時候看得出哪個 space 已經開著），要重新 build app；同一個 space 不會開第二個同樣的 agent；kit 升到 0.5.2。

## 2026-11-13, Herdr core v0.1.21

Needs: **core** (v0.1.20 → official v0.1.21, no patches: [herdr-core/patches/v0.1.21](herdr-core/patches/v0.1.21/README.md)).
On the Linux server too ([docs/linux-remote.md](docs/linux-remote.md) §2).

- Windows: Herdr sees the program running in a PowerShell / cmd terminal, so agents started from a shell show their
  name and status; terminals start when PowerShell 7 isn't on PATH.
- Remote Linux: cores started over SSH get your login profile's environment (tools in `~/.local/bin` are found);
  a failing SSH login retries after 2, 5, then every 10 minutes; Herdr warns when logging out would stop your programs.
- Official notes: the herdr-core CHANGELOG, 0.1.21.
core 升到官方 v0.1.21（不用 patch）。Windows 看得到 PowerShell 裡跑的 agent；遠端 Linux 讀登入時的環境。

## 2026-11-13, Herdr app: drag onto a space

Needs: **app** (same v0.1.15, now with two patches: rebuild it; core unchanged), **kit** 0.5.0, **mods**.

- `herdr-app/patches/v0.1.15/`: a mod can make what it draws draggable and learns when it is dropped on a space in
  the sidebar Agents (grouped by space) or Spaces panel. The Kit panel uses it: drag an agent card onto a space and
  it gets its own folder there, with a tab running it ([docs/kit.md](docs/kit.md)). Without the patches the Kit panel
  shows 「放到 space…」 instead, which does the same.
- Build steps apply them: [docs/macos.md](docs/macos.md) §3/§8, [docs/windows.md](docs/windows.md) §3/§8.2 (the app
  blocks only). [docs/patches.md](docs/patches.md) says what they change.
app 同樣是 v0.1.15，多了兩個 patch（拖到 space），要重新 build app；core 不用動。

## 2026-11-13, kit: fixes to pasted MCP setups, placing agents, 各機器

Needs: **mods** (the kit mod changed: Windows copies it again; macOS symlink: nothing, Herdr picks it up on its next
start).
要做：mods（kit mod 有改）。

- **貼上設定**: the file the paste goes to kit in (`<Herdr's settings folder>/kit-tmp/mcp-paste.txt`) is made
  private first on Mac / Linux (folder 700, file 600; not written when that fails), is also blanked when the panel
  closes while kit reads it (Herdr quit, another layout, the window closed), and one left over is blanked the next
  time the panel opens. A blank that fails is said (a notification), not swallowed. A server picked from a paste with
  several is sent by kit's name (`MCP_DOCKER` → `mcp-docker`), so kit no longer refuses it.
  貼上的設定：暫存檔先設成只有自己能讀；kit 還在讀時面板被關掉也會清，下次打開也會清；清不掉會說。好幾個 server 時點的名字改用 kit 的寫法交給 kit。
- **Put an agent in a space** from the Agents window: handed to the tab-bar Agents button, so closing the window
  right after no longer cancels it. A place cut off by its panel closing gives the lock back at once (the other kit
  buttons no longer stay grey for 3 minutes) and says 「視窗關了，分頁沒開：再放一次」.
  從 Agents 視窗放 agent：交給分頁列的按鈕去跑，關掉視窗也會做完；被關掉中斷的會說，按鈕不會卡住變灰。
- **各機器**: the approval serial and the approved commits come from machines asked directly; an account's own report
  file counts only when no machine asked has approvals, labelled 「（自報）」. A slow load (many machines, older kits)
  is no longer restarted every minute.
  各機器：核准號碼和核准的 commit 先看直接問到的機器，自己回報的只在沒有時才用，標「（自報）」；慢的讀取不會一直重來。

## 2026-11-13, kit: an agent in a space, pasted MCP setups

Needs: **mods** (the kit mod changed: Windows copies it again; macOS symlink: nothing, Herdr picks it up on its next
start), **kit** 0.5.0 on the machines where you use these (`kit self-update`, `kit sync`). Dragging also needs a
Herdr with the drag API (`on_drag`, `nextDrop()`); without it, use the 放到 space… button.
要做：mods（kit mod 有改）、kit 0.5.0（用到的機器）。用拖的要有拖放功能的 Herdr；沒有的話按「放到 space…」。

- **Put an agent in a space** ([docs/kit.md](docs/kit.md#把-agent-放到-spacekit-050-以上)): drag its card from the
  Agents panel onto a space, or 放到 space… and pick one. On the space's machine `kit place <agent> <space
  folder>/<agent> --tool <tool> --json` makes that folder the agent; then a new tab in that space runs the command kit
  gave (`claude`, `codex` or `omp`) there. Progress and errors as notifications; another agent's folder or files
  kit didn't put there are left alone and said so.
  把 agent 拖到 space（或按「放到 space…」）：在那個 space 的資料夾裡建 agent 自己的資料夾，開新分頁跑它。
- **倉庫 → MCP → ＋ 新增 → 貼上設定**: paste an MCP setup (JSON, `claude mcp add …`, `codex mcp add …`, Codex TOML);
  「看看會變成什麼」 shows the yaml, the `${VAR}` names (never values), the pinned package, what it needs; 「建立」
  writes it and opens the file. Several servers: pick one. The paste goes to kit in a file in Herdr's own folder,
  blanked right after, never as an argument.
  貼上別人的 MCP 設定：先看會寫成什麼（token 換成變數名字），再建立。
- **MCP rows in an agent's Kit list** say which `${VAR}`s this machine hasn't set (names only) and 「每次啟動時下載
  <package>@<version>」 with 裝套件 (`kit install-deps mcp <name>`, after showing what it runs).
- 各機器 knows kit 0.5.0 (api 1.3): 貼上 MCP 設定, 各機器的核准和來源, 把 agent 放到 space.

## 2026-11-13, kit: 各機器

Needs: **mods** (the kit mod changed: Windows copies it again; macOS symlink: nothing, Herdr picks it up on its next
start). Optional: `kit-machines.json` for accounts that report themselves; a kit with `kit status` (coming in kit's
next version) for the 核准 and 來源 parts.
要做：mods（kit mod 有改）。自己回報的帳號要用的話，寫 `kit-machines.json`；「核准」「來源」要等有 `kit status` 的新版 kit。

- **The repository panel has a fourth tab, 各機器** ([docs/kit.md](docs/kit.md#各機器倉庫的第四個分頁)): every machine
  and account this Herdr knows, its kit version, and what it lacks next to the newest one, by name
  (「沒有：按輪分段」, else 「齊全」), with 「升到 kit 0.4.1 就有」 and a button that **copies** the upgrade command
  (`kit self-update && kit sync`; Windows: `kit self-update; if ($?) { kit sync }`), never runs it. 核准: which signed
  approval an account uses and whether its commits are the approved ones; 來源: this computer's kit and sources, each
  commit against the approved one. Loaded only when the tab is opened, every machine at once; kept until ⟳ or 10
  minutes. Machines that can't be reached are grey with the reason.
  倉庫多一個「各機器」分頁：每台、每個帳號的 kit 版本，少了什麼直接寫出來，「複製升級指令」只複製不執行；核准和來源的 commit。
- **Accounts the mod can't ask (a server's root)** write `kit status --json` to a file themselves; list those files in
  `<Herdr's settings folder>/kit-machines.json` and the tab reads them (read only, at most 64 KB, only kit status's
  fields, never run; only on machines this Herdr knows). The mod never uses sudo or another account.
  mod 不能問的帳號（例如 root）自己寫回報檔，在 kit-machines.json 列出來，分頁就會讀（只讀、不執行）。

## 2026-11-13, agent-files by turn

Needs: **mods** (agent-files changed: Windows copies it again; macOS symlink: nothing), **kit** (0.4.1 for the
turns; with 0.4.0 the list stays as it was).
要做：mods（agent-files 有改）、kit（0.4.1 才有按輪分段；0.4.0 照舊）。

- **agent-files splits the list by turn** (each message you sent and what the agent did until the next), newest
  first, like Claude Code's `/rewind`: 「第 12 輪 · 03:41 · <the start of your message>」, then that turn's files;
  git's changes last ([docs/agent-files.md](docs/agent-files.md)). Needs `kit files` from **kit 0.4.1**
  (`kit api` 1.2): `kit self-update`, `kit sync` where agents run.
  agent-files 的清單按輪分段（像 Claude Code 的 /rewind）；要 kit 0.4.1。
- **Picking a file did nothing**: the popup closed before the file was opened, and Herdr cancels a closed popup's
  unfinished work. It now shows 「開啟中…」 and closes once the file is open.
  選了檔沒反應的問題修好了：跳出視窗等檔案開好才關。

Windows: copy `herdr-app\mods\agent-files` again (see [agent-files.md → Install](docs/agent-files.md#install--安裝)).

## 2026-11-13, agent logos

Needs: **mods** (the kit mod changed: Windows copies it again; macOS symlink: nothing, Herdr picks it up on its next
start).
要做：mods（kit mod 有改）。

- **Every agent in the Agents panel has a logo**: a cute animal-robot head, drawn by the kit mod itself with
  [Zdog](https://zzz.dog) (nothing to install). Ten animals, each in its own colors and with something only it has
  (the cat's stripes, the rabbit's folded ear, the frog's crown, the panda's bamboo leaf ...), or in one of ten
  colors. In the list a still SVG (kept in `~/.config/herdr-app/data/kit/bots/`); in an agent's page drawn live: it
  turns its head and blinks. 「換 logo…」 picks the animal and color (or 隨機): it's written in the agent file as
  `bot: <animal>` or `bot: <animal> <color>` and sent with kit push like the rest; without one, the agent's name
  picks the animal, the same on every computer.
  Agents 面板每個 agent 都有一個動物機器人 logo（Zdog 畫的，點進去會轉頭眨眼）；「換 logo…」選動物和顏色，寫進 agent 檔的 `bot:`。

## 2026-11-13, later (agent-files)

Needs: **kit** (0.4.0 or later, for the new list; optional, see below), **mods** (a new folder, an old one removed;
nvim-jay changed), **keys** (one line); then close the nvim panes opened before the update.
要做：kit（0.4.0 以上，新清單要用；沒有也能用，見下面）、mods（新增 agent-files、拿掉 nvim-jay-agent-files、nvim-jay 有改）、keys（一行）；最後關掉更新前開的 nvim 格子。

- **nvim-jay-agent-files is now agent-files** ([docs/agent-files.md](docs/agent-files.md)), no longer tied to nvim:
  `cmd-o` / `ctrl-shift-j` shows the files the agent read or edited (then what git shows changed) in a Herdr popup;
  the one you pick opens in the tab's nvim-jay pane, else in a new pane with your editor (`agent-files.json`:
  `"editor"`, else `$VISUAL` / `$EDITOR`, else `vi`; `"gui": true` for VS Code and the like). Claude Code, Codex
  and omp, on this computer or on another machine. The list comes from **`kit files`** (kit 0.4.0, `kit api` 1.1)
  where the agent runs. Without it: the popup says so, and with an nvim-jay pane in the tab, nvim-jay's own list
  opens instead (as before).
  nvim-jay-agent-files 改成 agent-files：清單在 Herdr 的跳出視窗，選了用 nvim-jay 或你的編輯器開；要 kit 0.4.0。
- **nvim-jay** listens for agent-files (`~/.cache/nvim-jay/sock/<pid>`, a folder only you can enter; Windows
  `\\.\pipe\nvim-jay-<pid>`). A pane opened before the update doesn't: close it and open a new one. nvim-jay no
  longer finds panes by the name before the rename (`g:jay_nvim`).
  nvim-jay 多了讓 agent-files 叫它開檔的入口；更新前開的 nvim 格子要關掉重開。

What to do / 要做的事:

1. **kit** (optional), on every machine where agents run: `kit self-update`, `kit sync`; `kit api` prints `1.1` or
   higher. At the company: once the company's Git server has kit 0.4.0. Until then agent-files uses nvim-jay's
   own list; nothing breaks.
   kit：每台 `kit self-update`、`kit sync`，`kit api` 要 1.1 以上。公司要等 Git 伺服器有 kit 0.4.0；之前 agent-files 會改用 nvim-jay 自己的清單。
2. **mods**. macOS (links):

   ```sh
   cd ~/.config/herdr-app/mods
   rm -f nvim-jay-agent-files                   # the old link
   ln -sfn ~/src/herdr-jay/herdr-app/mods/agent-files .
   herdr-app check ~/.config/herdr-app/mods/agent-files
   ```

   Windows (PowerShell):

   ```powershell
   $j = "$env:USERPROFILE\src\herdr-jay"; $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
   Remove-Item -Recurse -Force "$h\mods\nvim-jay", "$h\mods\nvim-jay-agent-files", "$h\mods\agent-files" -ErrorAction SilentlyContinue
   Copy-Item -Recurse -Force "$j\herdr-app\mods\nvim-jay", "$j\herdr-app\mods\agent-files" "$h\mods\"
   Set-Content -Encoding ascii "$h\mods\nvim-jay\.herdr-jay" (git -C $j describe --tags --always --match "for-herdr-v*-r*")
   herdr-app check "$h\mods\nvim-jay" | Out-Host
   herdr-app check "$h\mods\agent-files" | Out-Host
   ```
3. **keys**: in `keys.json`, the `cmd-o` line (Windows `ctrl-shift-j`) becomes

   ```json
   "cmd-o": "mod.open:agent-files",
   ```

   ```json
   "ctrl-shift-j": "mod.open:agent-files",
   ```
4. Close every nvim pane opened before the update (PC and server) and open new ones (`cmd-e` / `ctrl-shift-i`).
   Quit and reopen Herdr if `herdr-app status` shows an error about `nvim-jay-agent-files`.
   關掉更新前開的 nvim 格子，再開新的。

## 2026-11-13 (kit mod, nvim-jay)

Needs: **kit** (0.3.0 or later, step 1 first), **mods** (new folders, old ones removed), **gerrit** (Windows),
**layout**, **keys** (two lines), **gerrit plugin** (one line), **snap hook** (one line); then restart Herdr and
close the old nvim panes.
要做：kit（0.3.0 以上，先做第 1 步）、mods（新資料夾、刪掉舊的）、gerrit（Windows 重新複製）、layout、keys（兩行）、gerrit.json（一行）、snap hook（一行）；最後重開 Herdr、關掉舊的 nvim 格子。

- **jay-nvim is now nvim-jay**, **jay-nvim-pick is now nvim-jay-agent-files** (same features: `cmd-o` / Windows
  `ctrl-shift-j` jumps to nvim and lists the files the agent read or edited). Everything moved with the names: the
  mod folders, `tests/nvim-jay`, `docs/nvim-jay.md` (was `docs/nvim.md`), `~/.cache/nvim-jay`,
  `~/.config/nvim-jay/snap_hook.lua`, `~/.config/nvim-jay/root_view`. The `.herdr-jay` marker keeps its name. Until
  the next release nvim-jay-agent-files also finds nvim panes opened before the rename.
  jay-nvim 改名 nvim-jay，jay-nvim-pick 改名 nvim-jay-agent-files，功能不變；快取、hook 檔的路徑也跟著改。
- **The kit mod is here now** (`herdr-app/mods/kit`, [docs/kit.md](docs/kit.md)): what an older kit installed itself
  as three mods (`kit`, `kit-agents`, `kit-pane`) is one mod `kit` with a role per part (`repo`, `repo-toggle`,
  `agent`, `agents`, `agents-toggle`, `header`, `context`; the older names `panel`, `toggle`, `pane` still work). It
  runs `kit` from PATH (`kit.cmd` on Windows), else from kit's install folder; no `config.json`. It needs **kit 0.3.0
  or later** (`kit api` prints `1.0`): with an older kit the panels say 「kit 太舊」 (`kit self-update`); with a kit
  newer than the mod, 「Herdr 的 kit mod 太舊」 (update herdr-jay). kit's own `kit herdr-panel install` is gone; don't
  run it any more. It reads only kit's JSON (what changed and what 送出 sends: `kit list --json`, `kit push --json`),
  no git of its own. A layout with Kit's button but an older kit's pieces gets 「更新版面」 in the Kit panel.
  kit 的 Herdr 面板搬到 herdr-jay：三個 mod 合成一個 `kit`，要 kit 0.3.0 以上。
- **The Gerrit panel's skills moved into the gerrit mod**: the `gerrit-panel` plugin is now
  `herdr-app/mods/gerrit/claude-plugin` (was `agents/gerrit-panel`), so it is installed and updated with the mod.
  The buttons still call `/gerrit-panel:…`.
  Gerrit 面板的 skill 搬進 gerrit mod 裡（claude-plugin）。
- jay's layouts (`jay.json`, `jay-win.json`) use the `kit` mod and its roles.

What to do / 要做的事:

1. **kit** (only if you use it), first, on this computer **and** on every machine where agents run:

   ```sh
   kit self-update
   kit sync
   kit api          # must print 1.0 (any 1.x)
   ```

   `kit api` prints anything else (an error, `沒有這個指令`, a `0.`): **stop here and tell jay** — the company's
   Git server doesn't have the new kit yet. Until it does, skip step 3: keep the old kit mods (`kit`, `kit-agents`,
   `kit-pane`) and your layout as they are (they keep working with the old kit). Steps 2 and 4–6 are fine.
   有用 kit：每台都先 `kit self-update`、`kit sync`，`kit api` 要印出 `1.0`。印的不是 1.x 就停下來告訴 jay（公司的 Git 伺服器還沒有新版 kit），先不要刪舊的 kit mod、不要動 layout。
2. **mods** (nvim-jay; Windows also gerrit). macOS (links):

   ```sh
   cd ~/.config/herdr-app/mods
   rm -f jay-nvim jay-nvim-pick                 # the old links
   ln -sfn ~/src/herdr-jay/herdr-app/mods/nvim-jay ~/src/herdr-jay/herdr-app/mods/nvim-jay-agent-files .
   ```

   Windows (PowerShell): the old folders out, then [windows.md §8.4](docs/windows.md#84-mods) (copies `nvim-jay`,
   `nvim-jay-agent-files`; and `gerrit` again if you use it: the skills now come with it):

   ```powershell
   $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
   Remove-Item -Recurse -Force "$h\mods\jay-nvim", "$h\mods\jay-nvim-pick" -ErrorAction SilentlyContinue
   ```

   Mac 重新連結；Windows 刪掉舊資料夾，再照 §8.4 複製。
3. **kit mod and layout** (only after step 1 printed `1.x`). The older kit's own mods out:

   ```sh
   cd ~/.config/herdr-app/mods                  # macOS
   rm -rf kit-agents kit-pane                   # an older kit's mods, now part of kit
   [ -L kit ] || rm -rf kit                     # an older kit's own copy of kit (a folder, not a link)
   ```
   ```powershell
   Remove-Item -Recurse -Force "$h\mods\kit-agents", "$h\mods\kit-pane" -ErrorAction SilentlyContinue   # Windows ($h as in step 2)
   ```

   then the kit mod: [kit.md → Install](docs/kit.md#install--安裝). The layout:
   - **jay's layout**: macOS nothing (a link); Windows copy `jay-win.json` again ([layout.md](docs/layout.md#install--安裝) step 3).
   - **Your own layout** (one where an older kit put its buttons): after the restart (step 5) open the Kit panel and
     press 「更新版面」. Or by hand, three places in your layout's JSON:
     `{ "mod": "kit-agents", "props": { "role": "toggle" } }` → `{ "mod": "kit", "props": { "role": "agents-toggle" } }`;
     `{ "mod": "kit-agents" }` → `{ "mod": "kit", "props": { "role": "agents" } }`;
     the pane header's `{ "mod": "kit-pane" }` → `{ "mod": "kit", "props": { "role": "header" } }`.
     Until then those places show an error.
   自己的 layout：重開後在 Kit 面板按「更新版面」，或手動改上面三個地方。
4. **keys** and **gerrit plugin**. In `keys.json` the two lines become:

   ```json
   "cmd-e": "mod.open:nvim-jay",
   "cmd-o": "mod.open:nvim-jay-agent-files",
   ```

   Windows:

   ```json
   "ctrl-shift-i": "mod.open:nvim-jay",
   "ctrl-shift-j": "mod.open:nvim-jay-agent-files",
   ```

   Gerrit agent (only if `gerrit.json` has `agent.start`): its second `--plugin-dir`, `…/herdr-jay/agents/gerrit-panel`,
   becomes `<Herdr home>/mods/gerrit/claude-plugin` (e.g. `C:/Users/you/.config/herdr-app/mods/gerrit/claude-plugin`,
   macOS `/Users/you/.config/herdr-app/mods/gerrit/claude-plugin`; [gerrit.md §8 step 5](docs/gerrit.md#8-a-gerrit-agent-step-by-step--gerrit-agent-安裝步驟)).
   Then close the Gerrit agent's pane and start it again with ＋.
   keys.json 那兩行改成新名字；gerrit.json 的第二個 `--plugin-dir` 改成 Herdr 家目錄裡的 `mods/gerrit/claude-plugin`。
5. **Restart**: quit and reopen Herdr. Then **close every nvim pane opened before the update**, on the PC and on the
   server (restarting Herdr doesn't close them; they still run the old code), and open new ones (`cmd-e` /
   `ctrl-shift-i`). `herdr-app check` each mod.
   重開 Herdr，然後把更新前開的 nvim 格子全部關掉（PC 和 server 都要；重開 Herdr 不會關掉它們），再開新的。
6. **snap hook**, on every machine where you added it (the PC, a Mac, a Linux server): first open a new nvim pane
   there (step 5; it writes the new hook file). Then in Claude Code's `settings.json` (`~/.claude/settings.json`;
   Windows `%USERPROFILE%\.claude\settings.json`), in the PreToolUse hook's `command` (or `args`), replace
   `/.config/jay-nvim/` with `/.config/nvim-jay/`; keep the rest of the line (the `nvim` path, Windows' `<home>`).
   Without the change the old hook keeps its copies where nvim-jay no longer looks (no red / green for Bash edits
   outside a repo). Restart Claude Code (or `/hooks`). A `root_view` file moves from `~/.config/jay-nvim/` to
   `~/.config/nvim-jay/`. Then the old folders can be deleted: `~/.config/jay-nvim` and `~/.cache/jay-nvim`; on
   Windows `<home>\.config\jay-nvim` and `<home>\.cache\jay-nvim`, where `<home>` is nvim's home folder
   ([windows.md §6 step 3](docs/windows.md#6-test-checklist--實測清單)), which may not be `%USERPROFILE%`.
   每台有裝 snap hook 的機器：先開一格新的 nvim（寫出新的 hook 檔），再把 settings.json 那一行裡的 `/.config/jay-nvim/` 改成 `/.config/nvim-jay/`，重開 Claude Code。

## 2026-11-12 (folders)

Needs: **mods** (they moved: copy again from the new folder; macOS symlinks: link again).

- The repo now uses Herdr's own folder names, so a path here says where it goes: `herdr-app/mods/<mod>` →
  `~/.config/herdr-app/mods/<mod>`; patches to Herdr's source are in `herdr-core/patches/<tag>/` and
  `herdr-app/patches/<tag>/` (were `patches/<repo>/<tag>/`); `patches/README.md` is now [docs/patches.md](docs/patches.md).
  資料夾改用 Herdr 自己的名字：`herdr-app/mods/…` 就是裝到 `~/.config/herdr-app/mods/…`；補丁在 `herdr-core/patches/`。
  macOS: `cd ~/.config/herdr-app/mods && ln -sfn ~/src/herdr-jay/herdr-app/mods/jay-nvim ~/src/herdr-jay/herdr-app/mods/jay-nvim-pick .`
  (and `gerrit` the same way if you use it).
  Windows: the copy block in [windows.md §8.4](docs/windows.md#84-mods) (already uses the new folder); the mods'
  content didn't change, so this is only needed before copying a newer version.
- New `herdr-app/layouts/jay.json` (macOS) and `jay-win.json` (Windows: the buttons sit left of the tabs, away from
  the window's ─ □ ✕): jay's layout (Agents, Kit, Gerrit buttons and panels; the Kit bar on every terminal).
  Optional, needs kit (at the company from its own Git server): [docs/layout.md](docs/layout.md).
  jay 的 layout，Mac 用 jay.json、Windows 用 jay-win.json；要先有 kit。
- Docs: Windows paths follow `HERDR_APP_HOME` everywhere; the Gerrit agent's download sites are in
  [windows.md §0](docs/windows.md#0-before-you-start--開始前); [docs/patches.md](docs/patches.md) has one apply
  command for any tag.
- [linux-remote.md §2](docs/linux-remote.md#2-herdr-core-for-the-server-built-on-the-pc--server-的-core在-pc-上-build):
  the commands to build the server's core on the PC (`rust-lld`, no Linux compiler) and to copy it over safely.

## 2026-11-12

Needs: **core** (build v0.1.20, no patches), **app** (build v0.1.15), in that order; restart Herdr.

- Herdr core v0.1.20 (`de97ea5`) and app v0.1.15 (`9950887`), checked on macOS. Core v0.1.20 needs **no patches**:
  the one v0.1.19 had (skip Ghostty's xcframework) is in the official source now (#182);
  `herdr-core/patches/v0.1.20/` (then `patches/herdr-core/v0.1.20/`) holds only a README.md. Applying the old v0.1.19 patch on v0.1.20 breaks the build.
  core v0.1.20 不用 patch（官方已收進去）；app v0.1.15。
- No default key changes, no hc API change; the mod API change (`knownAgents()` rejects when its check fails, parent
  addresses) doesn't affect these mods (`herdr-app check` ok on all).
- macOS: terminals opened by a core older than 0.1.20 can still end when Herdr quits. Install core first; after
  that, close and reopen old terminals when convenient (or restart the Mac).
- Tag `for-herdr-v0.1.15-r1`: checked on macOS only so far (see the README tag table).
- **jay-nvim finds newer Claude Code's session** ([docs/nvim-jay.md](docs/nvim-jay.md)). Needs **mods** (macOS symlinks:
  nothing; reopen the nvim pane). Claude Code 2.1.322 no longer writes `~/.claude/sessions/<pid>.json`, so follow
  found nothing. Now, after that file: Claude Code's `~/.claude/daemon/roster.json` (background / remote-control
  sessions: the worker whose `pid` or `replPid` is the agent or under the pane), then, on every system, the agent's
  transcript folder `~/.claude/projects/<cwd with non-A-Z a-z 0-9 as ->`: the newest log changed since that Claude
  Code started (else in the last 24 h); `/clear`'s new log is followed. Two Claude Codes in one folder may swap.
  Only a plain file inside `~/.claude/projects` is followed (no link out of it). Snap hook unchanged.
  新版 Claude Code 不再寫 `sessions/<pid>.json`，跟檔改從 roster 或 agent 所在資料夾找對話紀錄。
- **jay-nvim follow fixes** ([docs/nvim-jay.md](docs/nvim-jay.md)). Needs **mods** (macOS symlinks: nothing; reopen the nvim
  pane). Follow keeps going after a Bash command that fails, follows a background Bash when it ends, follows
  sub-agents (Task), opens a new file the agent writes once it is there, prefers the files a Bash command names over
  other changes in the repo, `~/x` and `$HOME/x` count as paths (also in the snap hook, which jay-nvim rewrites
  itself), a stuck `hc` or `git` no longer freezes nvim, size caps (files over 4 MB are not opened by follow), a first
  open after a snapshotted Bash edit marks that edit (not everything since the last commit), the Edit line comes from
  `old_string` first. Root view: records carry `pid`; only the root agent under this pane counts. Tests:
  `node tests/jay-nvim/run.js`.
  jay-nvim 跟檔修正：Bash 失敗後還會跟、背景 Bash、sub-agent、新寫的檔、hc／git 卡住不再凍住 nvim 等。
- **jay-nvim review fixes** ([docs/nvim-jay.md](docs/nvim-jay.md)). Needs **mods** (macOS symlinks: nothing; reopen the nvim
  pane). The 4 MB cap now also holds for the committed copy a file is marked against (a committed 20 MB log the agent
  emptied no longer makes millions of red lines), and at most 50 removed lines show per change, then 「…還有 N 行」.
  A program nvim gave up on is killed with what it started (Windows: `taskkill /T /F`, for Git for Windows' launcher
  `git.exe`); after `hc` times out nvim asks it nothing for 30 s, after a `git` call times out no more git that round;
  a catch-up read looks at only the last Bash result; a background Bash ends only by its own task notification, not
  by a tool result quoting one.
  **Snap hook changed**: it never copies keys or credentials (`~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`,
  `~/.kube`, `~/.netrc`, `~/.git-credentials`, `~/.docker/config.json`, also through a link). jay-nvim rewrites
  `~/.config/jay-nvim/snap_hook.lua` itself the next time it opens on a machine; a copy you made by hand anywhere
  else must be copied again (the settings.json entry stays the same). Copies older than 10 minutes are removed at the
  next Bash run (they always were).
  jay-nvim 審查修正：HEAD 也受 4 MB 上限、刪除行每段最多 50 行、卡住的程式連子程序一起砍、hc 卡住後 30 秒不問；
  snap hook 不再存金鑰／帳密檔（hook 檔有改，手動複製的那份要重抄）。

## 2026-11-10

- **Gerrit panel: the 問 agent buttons call skills** ([docs/gerrit.md §7](docs/gerrit.md#7-ask-an-agent--問-agent)): Review, 整理留言, 為什麼沒過 and 幫我回覆 now send `/gerrit-panel:review <change> <patch set> <url>` and so on; how to do each job is in the `gerrit-panel` plugin (`agents/gerrit-panel`). Needs **gerrit** (Windows: copy it again), a second `--plugin-dir` in `gerrit.json` `agent.start` ([§8 step 5](docs/gerrit.md#8-a-gerrit-agent-step-by-step--gerrit-agent-安裝步驟)), restart Herdr and the Gerrit agent; buttons you edited before: ✎ → 還原成原本的.
- **Gerrit panel: 為什麼沒過 brings the submit requirements**: the Gerrit tools don't return them, and an agent once went around them with its own REST calls. The button now adds what the panel sees (`{requirements}`), and the skills use only the Gerrit tools (no curl, never the MCP's config file with the password). Needs **gerrit** (Windows: copy it again), restart Herdr and the Gerrit agent.
- **Gerrit panel: 問 agent** ([docs/gerrit.md §7](docs/gerrit.md#7-ask-an-agent--問-agent)): on a change's page, send the Gerrit agent (opened by its ＋ button, so it has the Gerrit tools; other agents aren't offered) a preset request about the change (Review, 整理留言, 為什麼沒過, 幫我回覆; answers in Traditional Chinese; ✎ 編輯問題 edits them in the panel) by `hc send`; your own prompts and a start button in `gerrit.json` `agent`. Needs **gerrit**, restart Herdr.

- **Gerrit panel: name the ▶ button**: `"start_label": "Preflight"` in the `jenkins` block shows 「▶ Preflight」. Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: ▶ Preflight without watching Jenkins**: a `jenkins` block with `start_job` and no `jobs` gives only the start button (the results come back as messages under 合併條件). Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: check systems under 合併條件**: the bots that report back to Gerrit (build, test, any system, Jenkins or not) show under the requirement they vote on, from their messages on the latest patch set: ⏳ running for how long / ✓ / ✗, the message's first line and its links (click to open in the browser). Optional `bots` in `gerrit.json` names the accounts. Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: Jenkins builds** ([docs/gerrit.md §6](docs/gerrit.md#6-jenkins-builds--jenkins-build)): a change's page lists the Jenkins builds that have its number in a parameter: progress (跑了 / 平常), result, queue, the log's last lines live, ▶ to start the job, and a notification when one finishes. Needs **gerrit** (Windows: copy it again), a `jenkins` block in `gerrit.json` with an API token, restart Herdr.
- **Gerrit panel: 合併條件** on a change's page: Gerrit's submit requirements, what is still missing first (⊘, who voted), passed ones folded when many. Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: ← 返回 goes back one page** like a browser: after clicking a topic, a change in 「同一個 topic」, a search result or a file, it returns to the page you were on (before, a topic search had no way back). Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: topics** ([docs/gerrit.md §3](docs/gerrit.md#3-what-you-see--畫面)): the topic on a change (click: search it; ✎ set / change / remove) and on list rows; 「同一個 topic」 lists its other changes in any project; with whole-topic submit the merge button says how many it merges. Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: compare two patch sets** ([docs/gerrit.md §3](docs/gerrit.md#3-what-you-see--畫面)): pick 從 (Base or an older patch set) and 到; the files and diffs show only what changed between them, comments on their side. Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: search, rebase / abandon / WIP** ([docs/gerrit.md §3](docs/gerrit.md#3-what-you-see--畫面)): a search box above the sections (a number or pasted Gerrit link opens the change; other text is a Gerrit search; Enter works), `{"search":"…"}` for a search in its own tab; on a change, Rebase, Ready / WIP, Abandon (press twice) and Restore, shown only when Gerrit allows them. Needs **gerrit** (Windows: copy it again), restart Herdr.
- **Gerrit panel: Reviewer／CC** on a change's page: see them, add (search by name → 加 Reviewer / 加 CC), move between the two, remove (on your own changes). Score rows show the label's full name (Code-Review, Build, Verified …). Needs **gerrit** (Windows: copy it again), restart Herdr.
- Gerrit panel: tests (`node tests/gerrit/run.js`, no Herdr or Gerrit needed): settings file, login errors, change ids with "/", one section per change, old Gerrit without attention, notifications, reply / thread reply / submit requests, diff folding, and drawing every page without Herdr's render errors.
- **Gerrit panel: each change in one section** ([docs/gerrit.md §3](docs/gerrit.md#3-what-you-see--畫面)): 輪到你 no longer repeats under the others, which are now 我送出的（等對方）and 我在 review（等對方）. The 在瀏覽器開 button is gone (long diffs load more in place). Needs **gerrit**, restart Herdr.

- **Gerrit panel: diffs** ([docs/gerrit.md §3](docs/gerrit.md#3-what-you-see--畫面)): click a file for its diff in the panel (red / green rows, folded unchanged lines, comments inline, previous / next file), click a line to comment. The change page reads like Gerrit's: files, comments, then reply / vote. No width limit (drag the edge; a panel moved with 移到上排 before today: delete `"max"` of `gerrit-panel` in your layout). `props {open, diff}` starts a copy on a change. Fixed: projects with a "/" in the name (change id escaped twice: details, diffs and every reply failed with 404). Needs **gerrit**, restart Herdr.

- **Gerrit panel: reply, vote, submit without the web page** ([docs/gerrit.md §3](docs/gerrit.md#3-what-you-see--畫面)): big score buttons per label, a reply box, 💬 送出回覆 (message + scores + drafts), ✅ 合併 (press twice); under comment threads ✓ Done / Ack / 💬 回覆. Tested against a local Gerrit 3.14. Needs **gerrit**, restart Herdr.

- **jay-nvim follows a root agent through a root view** ([docs/nvim-jay.md §6](docs/nvim-jay.md#6-agent-running-as-root--agent-用-root-跑)): when a root-side hook keeps copies you can read (`index.jsonl` + `blobs/`), name its folder in `~/.config/jay-nvim/root_view` and nvim opens root's file as a read-only copy, marked and at the line. The root-agent notice is one short line (no more "Press ENTER"), kept in `:messages`. Needs **mods**; nothing to do on machines without a root agent.

- **Gerrit panel sits with the other panels**: a **Gerrit** button in the tab bar (number = changes waiting for you) opens and closes it, and keeps checking and notifying while it's closed. A panel still docked outside shows a **移到上排** button that moves it there (on Herdr's own layout it first makes `main-jay`). Header buttons are bigger. Fixed: on Gerrit 3.14+ four default sections said 讀不到 (`-is:ignored` no longer exists there; dropped). Needs **gerrit** (copy `mods/gerrit`), restart Herdr, press 移到上排 once.

## 2026-11-09

Needs: **mods** (copy both again), **app** (build v0.1.14), and once per machine running Claude Code: the snap hook in its settings.

- **New: Gerrit panel** (`mods/gerrit`, [docs/gerrit.md](docs/gerrit.md)), step 1: Gerrit's dashboard sections (輪到你, WIP, 我送出的, 等我 review, CC, 最近合併), a change's votes, comment threads, files, commit message, patch sets and log, notifications when it turns to you or someone replies. Settings in `<home>/.config/herdr-app/gerrit.json` (HTTP password). Tested on a public Gerrit without a login only. Needs **gerrit** (copy `mods/gerrit`).
- **jay-nvim**: the tree lists a file the agent just created when nvim follows it (no closing and reopening). docs: nvim.md says which edits get marks outside a git repo. Needs **mods**.
- **jay-nvim follow fix**: newer Claude Code logs `api-request-blob` records that repeat earlier tool calls; jay-nvim read them as new and jumped back to an older file. Only the agent's own records count now. Needs **mods**.
- docs: windows.md §4 — Neovim on Windows can be skipped when you only work on a Linux server.
- **jay-nvim: no trust step** (jay's choice): pyright / TypeScript start in every project, no `:JayTrust` (command removed; `~/.config/jay-nvim/trust` no longer read). They run the project's own Python / TypeScript as you: don't open repos you don't trust. Needs **mods**.
- docs: [linux-remote.md §3b](docs/linux-remote.md#3b-python-go-to-definition-pyright-optional--python-跳定義選用): Python go-to-definition on the server with npm's pyright 1.1.414 on the server's own Node (online or offline `.tgz`, tested offline on Mac), how to use it (`:JayTrust`, right-click 跳到定義, `gd`, `ctrl-o`) and what to check when the right-click menu is missing. Ask the company first: it is packed JavaScript, not source. The `.tgz` is also on herdr-jay's release `pyright-1.1.414` (same sha256 as npm's).
- docs: Neovim is built **on the Linux server** (not on the PC like herdr-core) said plainly in linux-remote §3, windows §8, agent-install; §3a can pack the source on any Linux / Mac that can download (tested: 14 files). Company server: built and following.
- Install guides now include the **snap hook** step: [windows.md §5a](docs/windows.md#5a-snap-hook-for-claude-code--snap-hook),
  [linux-remote.md §4](docs/linux-remote.md#4-agents-on-the-server--server-上的-agent), and row 8 of
  [agent-install.md](docs/agent-install.md). Each machine running Claude Code adds the hook once.
  安裝文件補上 snap hook：每台跑 Claude Code 的機器加一次。
  Windows: matcher `Bash|PowerShell`, and the home folder is the one nvim reports (may be `H:\`), not always `C:\Users\<you>`.
- **Snap hook fixes** (review): the `/proc` `/sys` `/dev` skip never applied (a Lua `and nil or` slip), so e.g.
  `/proc/self/environ` was copied; a file swapped for a FIFO after the check could stall the command; jay-nvim now
  writes the hook file via a temp file + rename, so a hook starting meanwhile never runs half a file.
  修 snap hook：/proc 等沒真的跳過、FIFO 可能卡住、寫 hook 檔改成先寫暫存再換名。
- docs/nvim-jay.md: §4 (macOS vs Windows), §5 (how it is built) and §6 (agent as root) were cut by mistake in the
  previous change; back.
- docs/windows.md: build tools reduced to the versions needed; **§8 Updating** now covers everything that gets
  updated — herdr-jay, core on the PC and the Linux server, app, mods, Neovim — in one order. README names the Neovim version.
  更新步驟集中在 §8：PC 和 server 的 core、app、mod、Neovim。
- **jay-nvim security fixes** (review): an untrusted repo could still make nvim's own git calls run a program — a
  filter name containing `=`, the `post-index-change` hook through `git status`, a partial clone's lazy fetch
  (`uploadpack` / `sshCommand`), a submodule's filter, and netrw's `git ls-files` on git older than 2.31. Now every git
  call has hooks, index writes and fetching off, `status` skips submodules, a `=` filter name means no git there, and
  netrw's call is guarded through `GIT_CONFIG_PARAMETERS`. Also: follow mode was one hour off in daylight-saving time
  zones. 修正：別人的 repo 還有幾種方法讓 nvim 的 git 跑程式，全部擋掉；夏令時間差一小時。
- **Snap hook** (jay-nvim): the Claude Code hook that saves a file before a Bash command changes it is now part of
  jay-nvim (Lua, run with `nvim -l`, written to `~/.config/jay-nvim/snap_hook.lua` on every machine jay-nvim runs on;
  macOS, Windows, Linux). Turn it on in Claude Code's settings: [docs/nvim-jay.md §7](docs/nvim-jay.md#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用).
  snap hook 進 jay-nvim，三個系統都能用。
- docs/linux-remote.md: the server's herdr-core is now **built on the Windows PC** for Linux
  (`x86_64-unknown-linux-musl`) and copied over; the server needs no Rust or Zig and builds nothing for it. Only
  Neovim v0.12.6 is built on the server, from source (needs `gcc`, `make`, `cmake`); a server without internet gets
  Neovim's source + libraries as a pack from the PC (§3a). pip `ruff` / `pyright` are prebuilt: not for a
  source-only server. 公司 server：core 在 Windows 上 build 好複製過去，server 只 build Neovim。
- docs/windows.md: IT allow-list also names `%TEMP%\hc-local-*` (the core install script runs from there).
- Security fix (jay-nvim): the git guard missed filters set in a file the repo's `.git/config` includes
  (`include.path` / `includeIf`) or in `config.worktree`; nvim's own `git status` in such a repo ran them. Now
  read with `--includes --show-scope`. 修正：別人的 repo 用 include 藏的 git filter 會被執行。

- Herdr app v0.1.14 (`2405bf3`; core stays v0.1.19). No default key changes; the mod API change (exec timeout) doesn't
  affect these mods. First tag checked on both OSes will be `for-herdr-v0.1.14-r1`.
- New [docs/linux-remote.md](docs/linux-remote.md): a Linux server as a Herdr machine over ssh (key login, herdr-core
  built on the PC for Linux and copied, Neovim built on the server, agents on the server).
- New [docs/agent-install.md](docs/agent-install.md): runbook for a coding agent installing PC + server. jay-nvim also finds `~/.local/bin/herdr-core`.

- nvim opens in the focused pane's folder (it could start in the space's folder).
- Root handoff removed: a sudo'd agent beside the pane gets a one-time warning, no follow (docs/nvim-jay.md 6).
- git safety: also the repo's own clean / smudge filters are off for nvim's git calls (not only fsmonitor);
  no git at all on Windows when only a project-folder git exists.
- Re-sourcing keeps the tree and unsent comments; trust-file lines for home or above are ignored.
- Fixes: UTF-8-safe cut of long comments, renames in the pick list, pick reports a failed key send,
  two Windows opens at once, `--out=/path` and paths inside quoted code in Bash commands.
- docs: Windows TLS revocation / AppLocker / tar / winget-less notes, blocks that work in a fresh window;
  macOS Intel PATH, update block stops on a bad tag and checks the core version before installing.

## 2026-11-08 (review 2)

Needs: **mods** (copy again; both mods changed together — use them as a pair).

- History rewritten once (2026-11-08) to remove session links from old commit messages; file contents unchanged.
  The old tag `for-herdr-v0.1.13` was re-created on the rewritten commit (the one exception to "tags never move").
  A clone from before: `git fetch --force --tags && git reset --hard origin/main` (or clone again).

- jay-nvim-pick always sends alt+o (`<M-o>`); finds the pane by a marker argv item, not the word "jay-nvim".
- Comments go only to known coding agents (never a shell / ssh / REPL), in this tab (by tab id); long lines cut.
- `:JayTrust` refuses home and above; git runs with `core.fsmonitor` off.
- Windows: programs under your home (scoop, npm) are found again; paths compared ignoring case everywhere;
  `C:\Program Files\…` and `/c/…` paths in Bash commands.
- Neovim older than 0.11 now says so instead of a Lua error; re-sourcing doesn't double timers.
- docs: zsh-safe macOS commands, safer update blocks (macOS and Windows), Windows TLS / PATH / SDK notes.

## 2026-11-08

Needs: **mods**, and **core** (apply `patches/herdr-core/v0.1.19`).

- herdr-core v0.1.19 now means upstream's moved tag `06793ed` (2 CI/test commits after `2e8ebb3`): `git fetch --tags --force`
  before checking it out. Built on `2e8ebb3` already? Nothing changes for you; rebuilding is optional.

- Install guides for macOS and Windows ([docs/macos.md](docs/macos.md), [docs/windows.md](docs/windows.md)),
  jay-nvim guide [docs/nvim-jay.md](docs/nvim-jay.md), this changelog, [docs/keys.md](docs/keys.md), versions table in README.
- Core patch: skip Ghostty's xcframework, so core builds with only the macOS Command Line Tools (harmless on Windows).
- jay-nvim:
  - split into `main.js` / `unix.js` / `windows.js`; every OS difference in the Lua's PLATFORM section.
  - Windows: finds Claude Code's session behind pwsh; one spelling for paths; pwsh / cmd count as shells;
    home like Claude Code; paths in Bash commands (`C:\`, `C:/`, `/c/`); the init file is `:source`d (no trouble with
    `#`, `%` or non-English user names); programs never run from the project folder.
  - Security: control characters are removed from comments sent to the agent; pyright and the TypeScript server
    (which run project code) start only in folders you trust (`:JayTrust`).
  - jay-nvim-pick sends no Esc first (could type an "o" on Windows); nvim maps the pick key in every mode.
  - Neovim 0.11 is enough (was 0.12).
  - "another nvim has this file" and `gd` compare paths correctly on Windows.
- License: Apache-2.0 for everything.
