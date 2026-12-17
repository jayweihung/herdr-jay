# herdr-jay

jayweihung's general-purpose mods and settings for [Herdr](https://github.com/herdrdev/herdr-app).
jayweihung 的 Herdr 通用 mod 與設定。

- **Text only**: JavaScript mods, Lua, JSON, Markdown, text patches. No executables, no scripts, no binaries.
  只有文字檔，沒有執行檔、腳本或 binary。
- **Herdr itself is not here**: build it from the official source (Apache-2.0) plus the text patches in `herdr-core/patches/` (and `herdr-app/patches/` when there are any).
  不含 Herdr 本體：從官方原始碼 build，再套上 `herdr-core/patches/`（和 `herdr-app/patches/`，有的話）。
- Third-party mods are not included; install them from their authors.

## Where to read / 從哪裡看

| | |
|---|---|
| **macOS** install, update, troubleshooting / Mac 安裝 | [docs/macos.md](docs/macos.md) |
| **Windows** install, update, troubleshooting, test checklist / Windows 安裝 | [docs/windows.md](docs/windows.md) |
| **For a coding agent** installing it all (PC + Linux server) / 給幫忙安裝的 agent | [docs/agent-install.md](docs/agent-install.md) |
| **Linux server** as a Herdr machine over ssh / Linux server 當遠端機器 | [docs/linux-remote.md](docs/linux-remote.md) |
| **nvim-jay** features, keys, macOS vs Windows, security / nvim 功能 | [docs/nvim-jay.md](docs/nvim-jay.md) |
| **agent-files**: the agent's files in a popup, opened in nvim-jay or your editor / agent 改過的檔 | [docs/agent-files.md](docs/agent-files.md) |
| **agent-page**: where an agent stands (進度) and the pages it wrote, beside it / agent 的進度和說明頁 | [docs/agent-page.md](docs/agent-page.md) |
| **Gerrit panel**: dashboard, change details, notifications / Gerrit 面板 | [docs/gerrit.md](docs/gerrit.md) |
| **trend**: what's trending on the social sites (hourly, no tokens) and a trend agent to ask / 熱門社群 | [docs/trend.md](docs/trend.md) |
| **kit in Herdr**: Kit button on every agent pane, repository and Agents panels / kit 面板 | [docs/kit.md](docs/kit.md) |
| **jay's layout** / jay 的畫面排法 | [docs/layout.md](docs/layout.md) |
| New Herdr default keys per release / 各版新增的預設按鍵 | [docs/keys.md](docs/keys.md) |
| Patches to Herdr's source / 對 Herdr 原始碼的修改 | [docs/patches.md](docs/patches.md) |
| What changed in herdr-jay / 更新紀錄 | [CHANGELOG.md](CHANGELOG.md) |

## Contents / 內容

| Path | What |
|---|---|
| `herdr-app/mods/nvim-jay` | Neovim beside your agent: follow the agent's files, live diff, file tree, comments to the agent, LSP, mouse |
| `herdr-app/mods/agent-files` | `cmd-o` / `ctrl-shift-j`: the files the agent read or edited in a popup; opens one in nvim-jay or your editor (needs kit 0.4.0; split by turn with 0.4.1; [docs/agent-files.md](docs/agent-files.md)) |
| `herdr-app/mods/agent-page` | a pane right of an agent: 進度 (waiting for you, doing, to do, done in the last 3 days) and the HTML pages it wrote; the page button in its header opens it (local files only; [docs/agent-page.md](docs/agent-page.md)) |
| `herdr-app/mods/kit` | kit (a separate tool, 0.3.0 or later) in Herdr: a Kit button and the context cell on every agent pane, the repository (rules / skills / MCP) and Agents panels ([docs/kit.md](docs/kit.md)) |
| `herdr-app/mods/gerrit` | Gerrit beside your agents: 輪到你 / 我送出的 / 等我 review…, a change's votes, comment threads and files, notifications; `review.js`: 在 nvim 看, a change as files in nvim-jay's review mode ([docs/gerrit.md](docs/gerrit.md)) |
| `herdr-app/mods/gerrit/claude-plugin` | the `gerrit-panel` Claude Code plugin: the skills the Gerrit panel's 問 agent buttons call (`/gerrit-panel:review` …), loaded with `--plugin-dir` ([docs/gerrit.md §8](docs/gerrit.md#8-a-gerrit-agent-step-by-step--gerrit-agent-安裝步驟)). The same four skills are in agentkit-library as `gerrit-review` … for a kit gerrit agent: change both together |
| `herdr-app/kit-plugins/nvim-jay` | the `nvim-jay` kit plugin: nvim-jay's snap and reply hooks for Claude Code, Codex and omp on macOS, Linux and Windows, nothing to edit per machine (`kit add plugin nvim-jay`; agentkit-library collects it from here; [docs/nvim-jay.md §7](docs/nvim-jay.md#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用)) |
| `herdr-app/mods/trend` | 熱門: what's trending on Reddit / HN / Digg, fetched hourly by launchd with last30days (`fetch.js`, no model, no tokens); a topic's 深入查 or your question goes to a kit trend agent, as Gerrit's 問 agent (macOS; [docs/trend.md](docs/trend.md)) |
| `herdr-app/trend` | 熱門's collector, outside the mod so it runs with the panel gone: `fetch.js` (the launchd / Task Scheduler job), `list.js`, `push.js` (sends to your site, and asks it every 20 seconds for 現在更新 pressed in Nook or the phone) ([docs/trend.md](docs/trend.md)) |
| `herdr-app/layouts/jay.json`, `jay-win.json` | jay's layout (macOS, Windows): Agents / Kit / Gerrit buttons and panels, the Kit bar on every terminal ([docs/layout.md](docs/layout.md)) |
| `herdr-core/patches/<tag>/`, `herdr-app/patches/<tag>/` | changes to Herdr's own source (only what a mod can't do), one folder per official tag |
| `docs/` | the guides above |
| `tests/` | `node tests/<mod>/run.js` per mod (no Herdr needed); `node tests/check-mods.js` runs `herdr-app check` on every mod |

## Versions / 版本

Build exactly these. **Don't build a Herdr version that isn't in this table** — wait until it is (jay checks each
release first). Upstream sometimes moves a release tag a few CI/test commits later; the commit column says which
one was checked.
只 build 這張表裡的版本；表上沒有的新版，等 jay 驗過再更新。

| herdr-jay | Herdr app | Herdr core | core patches | Checked on macOS | Checked on Windows |
|---|---|---|---|---|---|
| `main` (now) | v0.1.18 (`9a9ae13`) | v0.1.22 (`6e29846`) | core: 1 (who sent messages to whom); app: 33 (drag onto a space, a terminal's own icon, refused drop targets, a place in a space and reordering agents, `tab.new` without a shell, linked mods reload, the sent event, background work shown as working, the Agents right-click menu, web pages in mods, `layout.zoom`, a mod pane knows its own pane, a mod pane narrower than half, text in mod panels can be selected and copied, license notices for the web element, an app opened from a terminal no longer sends as it, panels remember what you saw, a hidden web page no longer takes drops, the Agents menu's 壓縮 queued and once per agent, omp's 壓縮 ends without a turn, the panels' tests; [docs/patches.md](docs/patches.md)) | 2026-11-26 | 2026-11-26 built and tested on a real Windows PC (herdr-jay and app tests pass; core: 7 official tests fail there as without patches; mods check and a person at the keys not yet) |

The app needs at least the core in its `distribution/core-version` (v0.1.18: core 0.1.11).
Neovim: **v0.12.6** (the Linux server builds this tag from source; anything ≥ 0.11 works with nvim-jay).
Neovim：server 從原始碼 build v0.12.6；0.11 以上都能用。
pyright (optional, Python go-to-definition on the server): **1.1.414**, npm's package on the server's Node
([linux-remote.md §3b](docs/linux-remote.md#3b-python-go-to-definition-pyright-optional--python-跳定義選用); also on the release `pyright-1.1.414`).
pyright（選用，server 上的 Python 跳定義）：1.1.414。

**Tags** `for-herdr-v<app version>-r<N>` mark a herdr-jay state for one Herdr version. They never move; a fix on
the same Herdr gets the next `-r`. Take the highest `-r` for your app version. Which systems a tag was checked on is
listed here (and in the tag's message):

| Tag | Herdr app / core | Checked on macOS | Checked on Windows |
|---|---|---|---|
| `for-herdr-v0.1.18-r1` | v0.1.18 / v0.1.22 | 2026-11-26 | 2026-11-26 built and tested (not yet used by a person) |
| `for-herdr-v0.1.16-r1` | v0.1.16 / v0.1.21 | 2026-11-17 | not yet |
| `for-herdr-v0.1.15-r1` | v0.1.15 / v0.1.20 | 2026-11-12 | not yet |
| `for-herdr-v0.1.13` (old, no `-r`) | v0.1.13 | yes | no Windows support |

`for-herdr-v0.1.15-r1` was tagged before the folders got Herdr's names: it has `mods/` and `patches/<repo>/<tag>/`;
checked out, follow the docs inside it. On Windows use `main` until a tag's Windows column has a date.

tag 一旦打上就不移動；同一版 Herdr 有修正就加 `-r`。`-r1` 還是舊的資料夾（`mods/`、`patches/`），切過去要照它裡面的文件。每個 tag 在哪些系統驗過看上表：`for-herdr-v0.1.18-r1` 在真的 Windows 上 build 和測試過了，還沒人實際操作；`for-herdr-v0.1.16-r1`、`for-herdr-v0.1.15-r1` 只驗過 Mac，Windows 實測通過後會在這裡寫上（要修的話會是 `-r2`）。

Never run plain `hc update`, and don't press Install / Update on Herdr's core screen or run "Update herdr-core":
they install the official core over yours.
不要跑 `hc update`，也不要按 Herdr 的「更新 core」：會換回官方版。

## Settings / 設定

jay keeps Herdr's defaults except `"appearance": "dark"` in `settings.json` (or Settings → Appearance → Dark).
Keys: only the two nvim-jay keys ([docs/nvim-jay.md](docs/nvim-jay.md#2-keys--按鍵)).
除了深色外觀和兩個 nvim-jay 按鍵，其他都是 Herdr 預設。

## License

Apache License 2.0 (the same as Herdr). See [LICENSE](LICENSE). Copyright 2026 jayweihung.

Except `herdr-app/mods/nvim-jay/`: GPL-3.0 ([its LICENSE.txt](herdr-app/mods/nvim-jay/LICENSE.txt)), because it bundles
[nvim-tree](https://github.com/nvim-tree/nvim-tree.lua) (GPL-3.0) for its file tree.
`herdr-app/mods/nvim-jay/` 這個資料夾是 GPL-3.0（裡面帶了 GPL-3.0 的 nvim-tree），其他照舊 Apache-2.0。
