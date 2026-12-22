# Herdr + herdr-jay on Windows / 在 Windows 上用

Build Herdr from the official source (plus jay's text patches), then copy two mod folders.
This repo holds only text; the build runs the official projects' own `just install` (PowerShell installers).
If your company blocks scripts, every `just install` below has a **by hand** version.
Commands are for **PowerShell**. Last built by hand from this page on a real Windows PC
with Herdr app v0.1.18 and core v0.1.22 (2026-11-26: Rust 1.95.0, Zig 0.16.0, by hand `cargo build`; herdr-jay's tests and the app's Rust tests passed; the core's
Rust tests failed in 7 places there exactly as on the official tag without patches: code page 950, no desktop session,
no `cat`). A person at the keys: not yet.
從官方原始碼 build Herdr（加上 jay 的文字補丁），再複製兩個 mod 資料夾。指令都在 **PowerShell** 打。
公司擋腳本的話，每個 `just install` 下面都有「手動」做法。

| Step / 步驟 | |
|---|---|
| [0](#0-before-you-start--開始前) | Before you start: folder, long paths, admin, network / 開始前 |
| [1](#1-build-tools--build-工具一次) | Build tools (once) / build 工具 |
| [2](#2-herdr-core-hc) | Herdr core (`hc`) |
| [3](#3-herdr-app) | Herdr app |
| [4](#4-neovim) | Neovim (≥ 0.11) and optional LSP tools |
| [5](#5-install-herdr-jay--安裝-herdr-jay) | Install herdr-jay: copy two folders, add two keys |
| [6](#6-test-checklist--實測清單) | Test checklist (15 min) / 實測清單 |
| [7](#7-when-something-goes-wrong--出問題時) | When something goes wrong / 出問題時 |
| [8](#8-updating--更新) | Updating / 更新 |

**PATH**: installers and `setx` change only *new* windows. After each install, open a **new PowerShell** fresh
from the Start menu: a new tab in an open VS Code terminal or in an already running Windows Terminal keeps the old PATH.
Herdr started from the Start menu afterwards sees the new PATH too.
裝完東西後要從開始選單開**新的 PowerShell** 才看得到（已開著的 VS Code / Windows Terminal 開新分頁不算）。

**`herdr-app` prints after the prompt**: it is a windowed program, so PowerShell doesn't wait for it.
Add `| Out-Host` (as below) to see its output in order.
`herdr-app` 的輸出會跑到提示字元後面，後面加 `| Out-Host` 就正常。


A **Linux server** to work on over ssh (agents there, nvim-jay there): after this guide, see
[docs/linux-remote.md](linux-remote.md).
An agent doing the install for you: [docs/agent-install.md](agent-install.md).

---

## 0. Before you start / 開始前

**Official Herdr installed? / 裝過官方版 Herdr？** Quit it, stop its core (quitting the app leaves the core and
its terminals running, and Windows can't delete a running program; this **ends those terminals**), then delete it
and its Start-menu entry:
先關掉官方版 Herdr，停掉它的 core（會結束那些終端機），再刪掉：

```powershell
hc server stop
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\Programs\herdr-app*", "$env:LOCALAPPDATA\Programs\herdr-core*"
Remove-Item "$([Environment]::GetFolderPath('Programs'))\Herdr.lnk" -ErrorAction SilentlyContinue
Test-Path "$env:LOCALAPPDATA\Programs\herdr-core\herdr-core.exe"     # must be False
```

(If `Test-Path` says True, something still runs it: sign out and in, then delete again.)

**Git first / 先裝 Git**: everything below uses it. `winget install Git.Git --scope user` (no admin), or the company
software center; then open a **new PowerShell** and check `git --version`.

winget notes: `winget` not found → install "App Installer" from the Microsoft Store, or use each tool's own
installer / the company software center. First run asks to accept terms: add
`--accept-source-agreements --accept-package-agreements`.
找不到 `winget`：從 Microsoft Store 裝「App Installer」，或用各工具自己的安裝程式／公司軟體中心。

**Admin rights / 管理員權限**: Visual Studio Build Tools need admin (or IT / the software center); LLVM too, unless you
use LLVM's no-admin release archive.
Everything else here can be installed per user. No admin → ask IT for
"Visual Studio 2022 Build Tools with **Desktop development with C++**" and "LLVM".
沒有管理員權限：請 IT 裝「Visual Studio 2022 Build Tools（勾 Desktop development with C++）」和「LLVM」。

**Network / 網路**: installing and building downloads from these hosts.
If something is blocked, give IT this list. Behind a proxy: `setx HTTPS_PROXY http://proxy:port` (new windows; the ConPTY download uses the system proxy instead).
安裝和 build 時會從這些網站下載；被擋就把清單給 IT。

- `github.com`, `codeload.github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`
  (Herdr, Ghostty, git dependencies, ConPTY, Neovim / LLVM downloads)
- `cdn.winget.microsoft.com`, `aka.ms`, `download.visualstudio.microsoft.com` (winget, Visual Studio Build Tools)
- `win.rustup.rs`, `static.rust-lang.org` (rustup, Rust), `index.crates.io`, `static.crates.io` (Rust libraries)
- `deps.files.ghostty.org`, `ziglang.org` (Zig packages)
- optional LSP tools (step 4): `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`
- optional Gerrit agent ([gerrit.md §8](gerrit.md#8-a-gerrit-agent-step-by-step--gerrit-agent-安裝步驟)):
  `gerrit.googlesource.com`, `pypi.org`, `files.pythonhosted.org`, `github.com` (uv, Python)

**Time and disk / 時間和空間**: the first build of each repo takes a long time (tens of minutes on a laptop)
and several GB. Windows Defender scanning makes it much slower: ask IT to exclude `%USERPROFILE%\src`
`%USERPROFILE%\.cargo` and `%USERPROFILE%\.rustup` if allowed.

**One short folder for everything / 全部放一個短路徑**: not under OneDrive or Documents (Windows' 260-character limit).

```powershell
git config --global core.longpaths true
git config --global http.sslBackend schannel        # company TLS inspection: use Windows' certificate store
New-Item -ItemType Directory -Force "$env:USERPROFILE\src" | Out-Null
```

Get herdr-jay now (step 2 needs its `herdr-core\patches`) / 先抓 herdr-jay（第 2 步要用）:

Every clone here has `-c core.autocrlf=false`: with Git for Windows' usual `autocrlf=true` the files are checked out
with CRLF and `git am` of the patches fails. 每個 clone 都加 `-c core.autocrlf=false`，不然 `git am` 會套不上。

```powershell
Set-Location "$env:USERPROFILE\src"
git clone -c core.autocrlf=false https://github.com/jayweihung/herdr-jay.git
```

Then `git -C herdr-jay checkout <commit>`, the herdr-jay column of the newest [README](../README.md#versions--版本) row tried
on Windows (both dates filled in), and follow the docs of that commit. Trying out a new version yourself: stay on `main`.
接著切到 README 第一張版本表裡試過的那個 commit，照那個 commit 的文件做；自己要試新版才留在 `main`。

Or on GitHub **Code → Download ZIP**, extract into `%USERPROFILE%\src` and rename the folder that directly contains
`herdr-app` and `docs` to `herdr-jay` (Explorer's "Extract All" nests it: `herdr-jay-main\herdr-jay-main`; take the inner one).
Check / 檢查:

```powershell
Test-Path "$env:USERPROFILE\src\herdr-jay\herdr-app\mods\nvim-jay\mod.json"   # must be True
```

Every block below sets the folders it uses, so it works in any new window (except where it says "same window").

---

## 1. Build tools / build 工具（一次）

Install them the way your company does; the versions are what matter (the build fails or differs without them):
用公司的方式裝；版本要對：

| Tool | Version / what | Check (new PowerShell) |
|---|---|---|
| Git for Windows | any recent | `git --version` |
| Visual Studio 2022 Build Tools | **Desktop development with C++** + a **Windows 11 SDK** | `link.exe` found by the build |
| Rust | **1.95.0**, MSVC (`x86_64-pc-windows-msvc`); for the Linux server's core also the target `x86_64-unknown-linux-musl` | `rustc --version` |
| Zig | **0.16.0** | `zig version` |
| LLVM (only for the app) | any recent; the no-admin archive also needs `setx LIBCLANG_PATH "<its folder>\bin"` (then a new PowerShell) | `Get-ChildItem "$env:LIBCLANG_PATH", "C:\Program Files\LLVM\bin" -Filter libclang.dll -ErrorAction SilentlyContinue` |
| just | any | `just --version` |

### Add a folder to PATH

Per user, no admin, adds it only once. Change the first line to the folder you are adding:

```powershell
$add = "$env:LOCALAPPDATA\Programs\nvim-win64\bin"
$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
$p = [string]$k.GetValue("Path", "", "DoNotExpandEnvironmentNames")
if (($p -split ";") -notcontains $add) { $k.SetValue("Path", (($p.TrimEnd(";"), $add) -join ";").TrimStart(";"), "ExpandString"); [Environment]::SetEnvironmentVariable("HERDR_JAY_X", "1", "User"); [Environment]::SetEnvironmentVariable("HERDR_JAY_X", $null, "User") }
$k.Close()
```

It keeps entries like `%USERPROFILE%\…` as they are; the last two calls on the long line only tell Explorer that
PATH changed (so new windows see it).

New Herdr tabs see it (the core reads PATH again for each new terminal); tabs already open keep the old one: close and
reopen them. Mods see it after you quit Herdr and open it again from the Start menu. If something Herdr starts (a new
tab, nvim-jay's nvim) still can't find it: in a new PowerShell from the Start menu (not inside Herdr) run
`hc server restart --fresh` once (plain `hc server restart` keeps the PATH the core started with); terminals keep running.
新開的分頁看得到；已開的分頁要關掉重開，mod 要 Herdr 整個關掉從開始選單重開。還是找不到：在 Herdr 外面新開的 PowerShell 跑 `hc server restart --fresh`（不加 `--fresh` 會沿用舊的 PATH），終端機不會斷。

If PowerShell refuses ("method invocation is supported only on core types"), or simply to do it by hand:
`rundll32 sysdm.cpl,EditEnvironmentVariables` → your user **Path** → **New** → paste the folder → OK.
手動也可以：上面那個指令打開「環境變數」→ 使用者的 Path → 新增 → 貼上資料夾。

---

## 2. Herdr core (`hc`)

Install the core **before** the app: an app that finds no core offers to download the official one.
先裝 core 再裝 app。

```powershell
Set-Location "$env:USERPROFILE\src"
git clone -c core.autocrlf=false --recurse-submodules --shallow-submodules https://github.com/herdrdev/herdr-core.git
Set-Location herdr-core
git checkout v0.1.23
git rev-parse --short HEAD                          # must be d214843 (README versions table)
git submodule update --init --recursive
```

A fresh clone gets the right commit. An older clone: run `git fetch --tags --force` before `git checkout`.
舊的 clone 要先 `git fetch --tags --force`。

**jay's patches / jay 的修改** — every `.patch` file in the version's folder, in order ([patches.md](patches.md) explains the main ones).
The block below applies whatever the folder holds.
`$j` = the herdr-jay folder from step 0:

```powershell
Set-Location "$env:USERPROFILE\src\herdr-core"
$j = "$env:USERPROFILE\src\herdr-jay"
$pd = "$j\herdr-core\patches\v0.1.23"
$ps = @(Get-ChildItem "$pd\*.patch" -ErrorAction SilentlyContinue | Sort-Object Name).FullName
if ($ps) { git -c user.name=me -c user.email=me@local am -3 $ps } else { "no patches" }
```

If `git am` stops with an error: `git am --abort` and bring the message to jay.

Build and install:

**At the company (no downloaded executables)**: skip `just install`, which downloads Microsoft's ConPTY binaries; use the
by-hand block under [If `just install` fails](#if-just-install-fails--just-install-失敗時) (Windows' own ConPTY), or have IT
supply the ConPTY package as that section says.
**公司（不能下載執行檔）**：不要跑 `just install`（它會下載微軟編好的 ConPTY），改用下面「`just install` 失敗時」的手動那段
（用 Windows 內建的 ConPTY），或請 IT 從公司管道拿那個 ConPTY 套件、照那段放好。

At home, or wherever downloads are allowed / 家裡或可以下載時:

```powershell
Set-Location "$env:USERPROFILE\src\herdr-core"
just install
```

It builds `herdr-core.exe`, downloads Microsoft's ConPTY (`conpty\conpty.dll` + `conpty\x64\OpenConsole.exe`, pinned and
hash-checked), installs into `%LOCALAPPDATA%\Programs\herdr-core`, adds that to PATH, and makes `hc.exe` (a hard link)
if you had no `hc`. No admin needed.

**Check** (new PowerShell): `hc --version` → `hc 0.1.23`.
`Test-Path "$env:LOCALAPPDATA\Programs\herdr-core\conpty\conpty.dll"` → `True` = Microsoft's ConPTY in use; `False`
after the company's by-hand install is right (Windows' own ConPTY). 公司照手動那段裝的，這行是 `False` 才對。

**Never run plain `hc update`** (without `--from`): it replaces this build with the official one. Update as in [step 8](#8-updating--更新).
**不要跑 `hc update`**，會換回官方版。

### If `just install` fails / `just install` 失敗時

- **ConPTY download blocked**: get `Microsoft.Windows.Console.ConPTY.1.24.260710001.nupkg` from
  github.com/microsoft/terminal releases (tag `v1.24.11911.0`) some other way, copy it to
  `"$([IO.Path]::GetTempPath())hc-conpty-1.24.260710001.zip"` (that exact name; e.g.
  `Copy-Item <file> "$([IO.Path]::GetTempPath())hc-conpty-1.24.260710001.zip"`), and run `just install` again: the script uses it and
  still checks its hash.
- **"running scripts is disabled on this system"**, or no ConPTY at all — by hand.
  The core then uses Windows' own ConPTY, which drops some terminal answers (programs may act up a little):

```powershell
Set-Location "$env:USERPROFILE\src\herdr-core"
cargo build --release --locked
$d = "$env:LOCALAPPDATA\Programs\herdr-core"
New-Item -ItemType Directory -Force $d | Out-Null
Copy-Item -Force target\release\herdr-core.exe $d
if (-not (Test-Path "$d\hc.exe")) { New-Item -ItemType HardLink -Path "$d\hc.exe" -Target "$d\herdr-core.exe" | Out-Null }
```

Then add it to PATH: [Add to PATH](#add-a-folder-to-path) with the first line `$add = "$env:LOCALAPPDATA\Programs\herdr-core"`.
Later updates by hand, while it runs: `hc update --from target\release\herdr-core.exe` (terminals kept).

### 2a. Managing this PC over ssh / 從 ssh 遠端管這台時

Don't start the core from an ssh session (`hc server start` / `restart` typed over ssh). Every program started under Windows'
OpenSSH server has RedirectionGuard: a junction a non-admin account made is refused ("untrusted mount point"). Agents in
that core then can't read through the junctions kit makes (`node_modules`, `.venv`): files look missing.
不要從 ssh 開 core：從 Windows OpenSSH 開的程式跟不過一般帳號建的 junction，裡面的 agent 讀不到 kit 建的 `node_modules`、`.venv`。

Start it from a scheduled task instead. Which kind depends on whether someone is signed in to that account's desktop.
Task names are shared by every account on the PC, and one account can't see or delete another's task: name it
`herdr-core-<account>`.
改用排程工作開。看這個帳號平常有沒有人登入桌面。工作名稱整台電腦共用、也刪不到別人的，所以取名 `herdr-core-<帳號>`：

- **Someone is signed in at the desktop / 有人登入桌面** — the account itself, no admin, a task that runs when this account
  signs in. A normal account gets `Access is denied` from `Register-ScheduledTask` (CIM) and from `schtasks /SC ONLOGON`
  (that trigger is for every user), so give `schtasks` the task as XML, the trigger limited to this account:
  一般帳號用 `Register-ScheduledTask` 或 `schtasks /SC ONLOGON` 都會被拒，改用 XML 建，觸發只限自己：

```powershell
$u = "$env:USERDOMAIN\$env:USERNAME"
$hc = "$env:LOCALAPPDATA\Programs\herdr-core\hc.exe"
$x = "$env:TEMP\herdr-core-task.xml"
@"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>$u</UserId></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>$u</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries></Settings>
  <Actions Context="Author"><Exec><Command>$hc</Command><Arguments>server restart</Arguments></Exec></Actions>
</Task>
"@ | Set-Content -Encoding Unicode $x
schtasks /Create /TN "herdr-core-$env:USERNAME" /XML $x; Remove-Item $x
```

  It runs only while that account is signed in; `schtasks /Run` does nothing otherwise (Last Result `267011`, never ran).

- **Nobody signs in (a build or service account) / 沒人登入的帳號** — an admin makes it once, for that account (`<user>`),
  running at boot with no stored password (S4U). A normal account can't make this kind itself (`Access is denied`):

  ```powershell
  schtasks /Create /TN herdr-core-<user> /RU <user> /NP /SC ONSTART /RL LIMITED /TR "C:\Users\<user>\AppData\Local\Programs\herdr-core\hc.exe server restart"
  ```

  `schtasks` may still ask for the account's password (it did on our PC): the task then keeps it, and has to be made
  again when that password changes. 就算加了 `/NP`，`schtasks` 也可能要密碼：輸入後工作會存著，那個帳號改密碼就要重建。
  Without a stored password (S4U) the core has no network credentials and no DPAPI (Credential Manager): `git push` over
  https with Git Credential Manager, `gh` sign-in and other tokens kept there may fail; ssh keys in files and public
  fetches work. 沒存密碼（S4U）時：沒有網路憑證、開不了認證管理員，用 GCM 推送、`gh` 登入可能會壞，檔案裡的 ssh 金鑰沒問題。

The task runs `hc server restart`: with no core running it starts one; with one running it restarts it, programs kept.
On Windows the `hc` that asks for the restart starts the new core itself, so over ssh never type `hc server restart`
(or `start`); run the task:
工作跑的是 `hc server restart`：沒有 core 就開一個，有就重開（程式不斷）。Windows 上新的 core 是下指令的那個 `hc` 開的，所以從 ssh 不要自己打 `hc server restart`，叫排程工作：

```powershell
schtasks /Run /TN "herdr-core-$env:USERNAME"
```

With no core running, any `hc` typed over ssh (`hc ls`, `hc send`, …) starts one, under ssh again: run the task first.
沒有 core 時，從 ssh 打任何 `hc` 都會在 ssh 底下開一個 core，所以先叫排程工作。

Terminals that were already open stay under ssh's limits; tabs opened after this don't have them. Check in a new tab:
make a junction (`New-Item -ItemType Junction -Path j -Target t`, with a file in `t`) and `Test-Path j\<file>` → `True`.
重開前已經開著的分頁還是 ssh 的限制，之後新開的分頁才沒有。

---

## 3. Herdr app

```powershell
Set-Location "$env:USERPROFILE\src"
git clone -c core.autocrlf=false --recurse-submodules --shallow-submodules https://github.com/herdrdev/herdr-app.git
Set-Location herdr-app
git checkout v0.1.21
git rev-parse --short HEAD                          # must be 4e6c8b3 (README versions table)
git submodule update --init --recursive
$j = "$env:USERPROFILE\src\herdr-jay"
$pd = "$j\herdr-app\patches\v0.1.21"
$ps = @(Get-ChildItem "$pd\*.patch" -ErrorAction SilentlyContinue | Sort-Object Name).FullName
if ($ps) { git -c user.name=me -c user.email=me@local am -3 $ps } else { "no patches" }
```

As in step 2: an older clone needs `git fetch --tags --force` before `git checkout`.

```powershell
Set-Location "$env:USERPROFILE\src\herdr-app"
just install
```

Installs `%LOCALAPPDATA%\Programs\herdr-app`, adds it to PATH, and puts **Herdr** in the Start menu. No admin needed.

**By hand** (scripts blocked): quit Herdr first if it runs.

```powershell
Set-Location "$env:USERPROFILE\src\herdr-app"
cargo build --release --locked
$a = "$env:LOCALAPPDATA\Programs\herdr-app"
New-Item -ItemType Directory -Force $a | Out-Null
Copy-Item -Force target\release\herdr-app.exe $a
```

Add it to PATH: [Add to PATH](#add-a-folder-to-path) with the first line `$add = "$env:LOCALAPPDATA\Programs\herdr-app"`. No Start-menu entry this way: right-click
`herdr-app.exe` in Explorer → **Pin to Start**, and open Herdr from that pin (below: "from the Start menu").

**Check**: `herdr-app --version | Out-Host` → `herdr-app 0.1.21`. Then open **Herdr** once from the Start menu:
it creates its home (`%USERPROFILE%\.config\herdr-app`, or `HERDR_APP_HOME` if you set it) with `keys.json`, `settings.json` and `mods\`.
先從開始選單打開 Herdr 一次，它會建立設定目錄。

**Web pages in mods** (patches `0015`…`0030`) use the **WebView2 Runtime**, part of Windows 11 and of current
Windows 10 (it comes with Edge). Check: `Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue | Select-Object pv`
shows a version (or the same path under `HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\…` for a per-user install).
Missing: install the Evergreen Runtime from Microsoft, or ask the company software center. Without it a mod's web
element shows "cannot open a web view" and the rest of Herdr works. **Run on Windows** (2026-11-18, GitHub's Windows
Server 2025, these steps as written): the app builds and installs, a mod's page shows while terminals print, Herdr
stays up, the page's data goes to `%LOCALAPPDATA%\herdr-app\WebView2`. Not yet tried by a person: typing in a page,
clicking out of it, a second screen with another scale. If a page is invisible, misplaced or keys get lost, photo +
note which, and tell jay.
網頁格（patch 0015–0030）要 WebView2 Runtime（Windows 11 內建，新的 Windows 10 也隨 Edge 有）。已在 GitHub 的 Windows 主機照這份步驟
裝好跑過：網頁顯示得出來、終端機一直輸出時也不會當。還沒有人實際打字、點進點出、換螢幕縮放試過；有問題拍照告訴 jay。

---

## 4. Neovim

nvim-jay does **not** install Neovim. It needs **Neovim 0.11 or newer** on PATH. Any one of:
nvim-jay 不會幫你裝 Neovim，要 **0.11 以上**：

**Only working on a Linux server?** Then skip this step: next to a server pane nvim-jay opens nvim **on the server**
(its own Neovim, [linux-remote.md §3](linux-remote.md#3-neovim-and-git-on-the-server--server-上的-neovim-和-git)), and the snap hook (§5a) is only for a Claude Code running
on this PC. Windows' Neovim is needed only for nvim beside a **local** Windows pane.
只在 Linux server 上工作的話可以跳過這步：server 那格旁邊的 nvim 開在 server 上；Windows 的 Neovim 只有本機的格子要用。

**Not using nvim-jay at all** (only Herdr and agents, e.g. colleagues who just run Claude Code / Codex)? Skip this step and §5: Herdr itself doesn't need Neovim.
完全不用 nvim-jay（只用 Herdr 跑 agent，例如只用 Claude Code 的同事）的話，這步和 §5 都不用做：Herdr 本身不需要 Neovim。

- `winget install Neovim.Neovim` (an MSI for all users: may need admin)
- `scoop install neovim` (per user; needs scoop, which itself needs scripts allowed)
- no admin, no winget: download `nvim-win64.zip` from <https://github.com/neovim/neovim/releases>, unzip it with
  `Expand-Archive -Force "$env:USERPROFILE\Downloads\nvim-win64.zip" "$env:LOCALAPPDATA\Programs"` (or wherever your browser saved it; gives
  `nvim-win64\bin\nvim.exe`; not Explorer's "Extract All", which adds an extra folder level), and add
  `%LOCALAPPDATA%\Programs\nvim-win64\bin` to PATH ([Add to PATH](#add-a-folder-to-path))
- or IT / the software center ("Neovim")

**Check** (new PowerShell): `nvim --version` → first line `NVIM v0.11` or newer.

**Claude Code**: `claude --version` must work in a new PowerShell (it needs Git for Windows from step 0).
If it is missing, install it the way your company allows.
`claude --version` 要能跑；沒有就照公司允許的方式裝。

**Codex / omp** (optional: only if you use them, instead of or beside Claude Code / 選用，有用才裝):

- **Check** (new PowerShell): `codex --version` → `codex-cli 0.167.0` or newer, and `codex --help` lists `--no-daemon`;
  `omp --version` → `omp/18.18.6` or newer.
- Missing: install it the way your company allows (Codex: `npm i -g @openai/codex`, needs Node.js; omp: the ways
  on <https://omp.sh>), then check again in a new PowerShell. 沒有就照公司允許的方式裝。
- **Login**, once per computer (a browser opens; jay does it): `codex login` (check: `codex login status` →
  `Logged in using …`), `omp login` (pick the provider; or `/login` inside omp). 登入一次（jay 自己來）。
- **In Herdr, Codex runs as `codex --no-daemon`**: Herdr's new-tab menu starts it so, and the Kit panel adds it to
  the agents it places. Typing it yourself in a tab: `codex --no-daemon`, not `codex` (a shared Codex daemon runs
  its commands outside Herdr's terminal, and later Codex sessions stop with the first one). Codex 在 Herdr 裡要加
  `--no-daemon`。
- omp isn't in Herdr's new-tab menu by default. To have it there (and in Herdr 98's Start menu), add it to
  `programs.json` in Herdr's home (`$h` as in §5 step 2; merge into the file if it already exists):

  ```json
  { "programs": { "omp": { "name": "omp", "icon": "icons/pi.svg", "tint": true, "run": ["omp"] } } }
  ```

Optional, for go-to-definition and errors (skip if Node or Python are not allowed; nvim-jay works without them)
選用（LSP），公司不准裝 Node / Python 就跳過：

- Python: `npm i -g pyright`, `py -m pip install --user ruff` (then `ruff --version` must work in a new PowerShell; if not, add pip's
  `Scripts` folder to PATH)
- TypeScript: `npm i -g typescript-language-server`; it starts only in projects that have `node_modules\typescript`

---

## 5. Install herdr-jay / 安裝 herdr-jay

1. herdr-jay is already in `%USERPROFILE%\src\herdr-jay` (step 0).
2. Copy the two mod folders:

   ```powershell
   $j = "$env:USERPROFILE\src\herdr-jay"
   Test-Path "$j\herdr-app\mods\nvim-jay\mod.json"          # must be True; otherwise fix $j
   $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
   New-Item -ItemType Directory -Force "$h\mods" | Out-Null
   Copy-Item -Recurse -Force "$j\herdr-app\mods\nvim-jay", "$j\herdr-app\mods\agent-files" "$h\mods\"
   Set-Content -Encoding ascii "$h\mods\nvim-jay\.herdr-jay" (git -C $j describe --tags --always --match "for-herdr-v*-r*")   # which herdr-jay you copied
   ```

   Got herdr-jay as a ZIP (no git)? Use this instead for the last line:
   `Set-Content -Encoding ascii "$h\mods\nvim-jay\.herdr-jay" "zip $(Get-Date -Format yyyy-MM-dd)"`

   (`$h` is Herdr's home: `HERDR_APP_HOME` if set, else `XDG_CONFIG_HOME\herdr-app`, else `%USERPROFILE%\.config\herdr-app`.
   設了 `HERDR_APP_HOME` 的話，Herdr 的設定目錄在那裡，上面這行會自己找對。)
3. Add the keys / 加按鍵:

   ```powershell
   $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
   notepad "$h\keys.json"
   ```

   Find the line `  "global": {` and paste these two lines **directly under it** (keep the quotes and commas), then save (Ctrl+S):
   找到 `"global": {` 那一行，把下面兩行貼在它**正下方**（引號、逗號都要），存檔：

   ```json
   "ctrl-shift-i": "mod.open:nvim-jay",
   "ctrl-shift-j": "mod.open:agent-files",
   ```

   Herdr reloads `keys.json` by itself. Once you edit it, new Herdr versions no longer add their new default keys:
   [docs/keys.md](keys.md) lists them per release.
4. Check / 檢查 → both print `check passed: ...`:

   ```powershell
   $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
   herdr-app check "$h\mods\nvim-jay" | Out-Host
   herdr-app check "$h\mods\agent-files" | Out-Host
   ```
5. Optional, only if you use **kit** (kit 0.3.0 or later, installed per kit's own guide) / 選用，有用 kit 才要：the
   `kit` mod (Kit buttons on every agent pane, the repository and Agents panels): the Windows block in
   [kit.md → Install](kit.md#install--安裝). It needs a layout with kit in it: jay's layout, the next step.
   kit 的 mod：有裝 kit 0.3.0 以上才放，照 kit.md 的 Windows 步驟；要配 jay 的 layout（下一步）。
6. Optional / 選用: jay's layout (Agents / Kit / Gerrit buttons; needs kit and the kit mod above) → [layout.md](layout.md); the
   Gerrit panel → [gerrit.md](gerrit.md). 想要 jay 的畫面排法看 layout.md。

### 5a. Snap hook for Claude Code / snap hook

Lets nvim-jay mark what a Bash command changed in a file **outside** a git repo ([nvim-jay.md §7](nvim-jay.md#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用)).
Do it during §6 (step 3 sends you here): nvim-jay's first start (§6 step 2) writes `<home>\.config\nvim-jay\snap_hook.lua`. `<home>` is
the **first** folder §6 step 3 prints (`vim.uv.os_homedir()`): usually `C:\Users\<you>`, but a company may set it to
another drive (e.g. `H:\`); use that one below.
nvim-jay 開過一次後，在 Claude Code 設定加這個 hook（一次就好，之後 nvim-jay 會自己更新 hook 檔）。

**With kit**: `kit add plugin nvim-jay` instead of the steps below turns on this hook, the reply hook (step 4) and
Codex's and omp's (step 5), with nothing to edit (it finds `nvim.exe` itself; Claude Code runs it in Git Bash, from
Git for Windows of step 0): [nvim-jay.md §7](nvim-jay.md#7-snapshots-for-bash-edits-optional--bash-改檔的快照選用). Entries
you added by hand before: take them out (that section lists them). The steps below are for a PC without kit.
有 kit 就 `kit add plugin nvim-jay`，下面的步驟不用做；以前手動加的要拿掉（清單在 nvim-jay.md §7）。

1. Back up `%USERPROFILE%\.claude\settings.json` (if it exists).
2. Merge into it (keep everything else; if `"hooks"` already has `"PreToolUse"`, add this entry to that list).
   Write `<home>` in full with forward slashes (no `~`, no `%…%`). The matcher also names `PowerShell` because
   Claude Code on Windows may run commands with its PowerShell tool instead of Bash:

   ```json
   "hooks": {
     "PreToolUse": [
       { "matcher": "Bash|PowerShell", "hooks": [{ "type": "command", "timeout": 15,
         "onFailure": "continue",
         "command": "nvim -l <home>/.config/nvim-jay/snap_hook.lua" }] }
     ]
   }
   ```

   e.g. `"nvim -l C:/Users/amy/.config/nvim-jay/snap_hook.lua"`. `"onFailure": "continue"` keeps a failed start
   of nvim from blocking commands (older Claude Code ignores it).
   `nvim` not found by the hook → write nvim.exe's full path (`where.exe nvim`) with forward slashes, e.g.
   `C:/Users/amy/AppData/Local/Programs/nvim-win64/bin/nvim.exe -l …`. A path with a space (winget's
   `C:/Program Files/Neovim/…`): Claude Code runs hook commands in Git Bash if it finds it, otherwise PowerShell, and
   the two quote differently; use the no-shell form instead (newer Claude Code): `"command": "C:/Program Files/Neovim/bin/nvim.exe"`,
   `"args": ["-l", "<home>/.config/nvim-jay/snap_hook.lua"]`.
3. Restart Claude Code (or `/hooks` once). **Check**: §6 step 7 — after Claude changes a file outside the repo with
   a shell command, `<home>\.cache\nvim-jay\snap\` has a new folder and nvim shows red / green.
4. Optional, the **reply hook** ([nvim-jay.md §7a](nvim-jay.md#7a-the-reply-hook-answer-the-agents-that-asked-optional--回覆檢查選用)):
   reminds an agent, before it stops, to answer a message another agent sent it. Same file, same `nvim` path as
   step 2, a `"Stop"` list next to `"PreToolUse"`:
   選用：要 agent 停之前先回別的 agent 的訊息，再加這段：

   ```json
     "Stop": [
       { "hooks": [{ "type": "command", "timeout": 15,
         "command": "nvim -l <home>/.config/nvim-jay/reply_hook.lua" }] }
     ]
   ```

   The same command under `"SubagentStart"` and `"SubagentStop"` too lets Herdr's Agents list show an agent that
   stopped while its sub-agents still run as working. 同一行也放在 `"SubagentStart"`、`"SubagentStop"` 底下，子 agent 還在跑時，Herdr 的 Agents 清單就把停下來的它顯示成工作中。
   omp and Codex agents need no hook: the kit mod reads their own files (on this Windows computer through Windows
   PowerShell, finding each one by its folder, so two Codex or two omp in one folder show the newest one's).
   omp、Codex 不用 hook：kit mod 自己讀它們的檔（Windows 本機用 PowerShell，照資料夾找；同一個資料夾開兩個只看得到最新那個）。
   Background commands still running after an agent stopped (Herdr's Agents list shows it as working): omp's are read from its session
   file here too; Claude Code's and Codex's need `ps`, so on this Windows computer only their sub-agents count.
   背景指令：omp 的 Windows 本機也看得到；Claude Code、Codex 的要 `ps`，Windows 本機只看子 agent。
5. Optional, **Codex and omp** ([nvim-jay.md §7b](nvim-jay.md#7b-codex-and-omp--codex-和-omp); not yet tested on
   Windows). nvim follows them without any hook (on Windows by the newest log in the agent's folder: one Codex, one
   omp per folder). For the snap and reply hooks:
   - Codex: `%USERPROFILE%\.codex\hooks.json` (back it up; keep other entries), the same entries as §7b with
     `"command": "nvim -l <home>/.config/nvim-jay/snap_hook.lua"` under `"PreToolUse"` (matcher `Bash`) and
     `"command": "nvim -l <home>/.config/nvim-jay/reply_hook.lua"` under `"Stop"`, `"SubagentStart"`, `"SubagentStop"`
     (each `"timeout": 15`). At Codex's next start, trust the new hooks when it asks.
   - omp: a file `%USERPROFILE%\.omp\agent\hooks\pre\nvim-jay.js` with one line (forward slashes, `file:///`):
     `export { default } from "file:///C:/Users/<you>/.config/nvim-jay/omp_hook.js";` — the hook module nvim-jay
     writes next to the Lua hooks; it finds `nvim` on PATH. Restart omp.
   Codex、omp 跟著開檔不用設定；要 snap hook 和回覆檢查就照上面加（Windows 上還沒實測）。

---

## 6. Test checklist / 實測清單

About 15 minutes. What each step does is explained in [docs/nvim-jay.md](nvim-jay.md). If a step fails, take a photo of
the screen and of `:messages` in nvim, note the step number, go on.
大約 15 分鐘；哪一步失敗就拍照（含 nvim 的 `:messages`），記下第幾步，繼續下一步。

1. New PowerShell: `nvim --version`, `hc --version`, `git --version` → NVIM ≥ 0.11, `hc 0.1.23`, a git version.
2. In Herdr make a space for a git project (`ctrl-shift-n`, pick the folder); in a tab there run `claude`
   (no `cd` first; nvim-jay's steps below are written for Claude Code). With that pane focused: `ctrl-shift-i` → nvim on the right in that pane's folder, file tree beside it, and
   `Test-Path "$h\mods\nvim-jay\.init.lua"` is True (`$h` as in §5 step 2).
3. In nvim: `:lua print(vim.uv.os_homedir(), vim.env.USERPROFILE)` → the same `C:\Users\<you>` twice.
   If the first is another drive (e.g. `H:\`), write it down. That first folder is `<home>`: now do
   [§5a](#5a-snap-hook-for-claude-code--snap-hook), then restart `claude` in the step-2 tab (or run `/hooks` there).
4. Tree: `.gitignore`d folders (e.g. `node_modules`) are missing; the open file's line is highlighted.
5. Ask Claude to read a file → within ~2 s nvim opens it, the bar on top shows `agent 讀` (only `讀` in a window narrower than 30 columns).
6. Ask Claude to edit a line → the file reloads, old line red `-`, new line green `+`, cursor there.
7. Ask Claude to change a repo file with a shell command (e.g. `sed -i`) → nvim follows it.
   Then a file **outside** the repo by absolute path → nvim should follow it too; note which path form Claude used
   (`C:\…`, `C:/…` or `/c/…`). With the snap hook (§5a): old lines red, new green, and
   `<home>\.cache\nvim-jay\snap\` (§5a) has a new folder. Without it the file just reloads.
8. In nvim `space o` → files Claude touched (newest first) plus git changes; pick one → it opens.
9. Focus Claude's pane, press `ctrl-shift-j` → a popup lists Claude's files, and in a git repo what git shows changed (needs kit 0.4.0: [agent-files.md](agent-files.md)); pick one →
   it opens in nvim and nvim gets the focus. `:set modified?` → `nomodified` (nothing typed into the file).
   Without kit 0.4.0: nvim's own list opens instead (alt+o); again from insert mode (`i` first).
10. `space a c` on a line, type `test`, Enter; `space a l` lists it; `space a s` → Claude gets one message, sent once.
11. Python file, pyright installed: no note, nothing to type (no `:JayTrust` any more). Rest the mouse on a function name → a type popup after ~0.6 s. Right-click → the Chinese menu
    (Shift + right-click → Herdr's).
12. Put an error in the Python file → a message shows inline; `gd` on a name → jumps to its definition.
13. A second nvim-jay (another tab, same file): type in one → a yellow note "… 的 nvim 也開著這個檔".
14. `hc get <nvim pane>` (the address in Herdr, e.g. `t3`) → labels include `herdr.right-click=program`.
15. Bring jay the photos plus the lines of [8.0](#80-what-do-i-have--目前裝的是什麼).

No desktop on the PC (only ssh, nobody signed in)? Start the app with `$env:HERDR_APP_OFFSCREEN = '1'` (set it in that
window only): it runs without showing a window, and `herdr-app shot <file.png>` still saves the picture (needs app 84b4e84 or newer).
沒有人登入桌面、只能 ssh 時：先設 `$env:HERDR_APP_OFFSCREEN = '1'` 再開 App，畫面不會出現，但 `herdr-app shot <檔.png>` 照樣存得到圖。

---

## 7. When something goes wrong / 出問題時

nvim itself (follow, LSP, comments): [docs/nvim-jay.md → 8](nvim-jay.md#8-when-something-goes-wrong--出問題時).
Here: install and Windows.

| What you see / 看到什麼 | Why / 原因 | Fix / 怎麼修 |
|---|---|---|
| `ctrl-shift-i` does nothing | key missing, or a typo in `keys.json` | with Herdr open: `herdr-app status \| Out-Host` shows keys.json errors; check quotes and commas |
| Error "nvim: not found on PATH" | Neovim not installed / not on PATH | step 4; `nvim --version` in a new PowerShell |
| Notification "nvim-jay 開不起來" | could not write `mods\nvim-jay\.init.lua` | the home folder must be writable; bring the message to jay |
| "找不到 hc" inside nvim | `hc` not on PATH | `hc --version`; step 2 |
| nvim never follows Claude | Claude started after a `cd`, or two Claudes in one folder | start Claude in the tab's own folder (step 6.2) |
| Herdr shows a core setup screen | no core found, or older than the app needs | **don't press Install / Update there** (it installs the official core); do step 2 (or 8), then reopen Herdr |
| "running scripts is disabled on this system" | company script policy | the **by hand** parts of steps 2 and 3 |
| "This app has been blocked" / herdr-app.exe or a build step won't start | AppLocker / WDAC / SmartScreen | ask IT to allow `%LOCALAPPDATA%\Programs\herdr-*`, `%USERPROFILE%\src\*\target`, `%TEMP%\hc-local-*` and `%TEMP%\hc-install-*` (the core install runs its script and the new exe from there), `%LOCALAPPDATA%\Programs\zig-*`, `%LOCALAPPDATA%\Programs\nvim-win64`, `%USERPROFILE%\.cargo\bin`, `%USERPROFILE%\.rustup\toolchains` (the real compilers), and if you used winget `%LOCALAPPDATA%\Microsoft\WinGet\Packages` + `…\WinGet\Links` (Zig, just); or use the by-hand part of step 2 (no `%TEMP%`) |
| Build: `libclang` not found | LLVM missing or `LIBCLANG_PATH` unset | step 1, LLVM row; new PowerShell |
| Build: `link.exe` not found | Build Tools without C++ | step 1, Build Tools row (C++ workload + Windows SDK) |
| Build: Zig errors | wrong Zig | `zig version` must be `0.16.0` |
| `git am`: `patch does not apply` / `corrupt patch` on a clean checkout of the right tag | the clone was made with Git's `core.autocrlf=true` (`git config core.autocrlf` says `true`): files and patches have CRLF | in that repo and in herdr-jay: `git config core.autocrlf false; git rm -r --cached -q .; git reset --hard -q` (only with no changes of your own there), then the block again |
| Build: path too long / file not found deep in `vendor` | 260-char limit | step 0: `core.longpaths`, short folder |
| Build: download / TLS errors | network blocked | step 0 host list to IT; `HTTPS_PROXY` |
| `SSL certificate problem: unable to get local issuer certificate` | company TLS inspection | `git config --global http.sslBackend schannel` |
| `CRYPT_E_NO_REVOCATION_CHECK` / "unable to check revocation" (git or cargo) | company TLS inspection | `git config --global http.schannelCheckRevoke false` and `setx CARGO_HTTP_CHECK_REVOKE false` (then a new PowerShell) |
| Build: "Failed to find fxc.exe" | Windows SDK missing | Visual Studio Installer → Modify → tick a **Windows 11 SDK** |

Anything else: copy the exact error text (a photo is fine) and bring it to jay.
其他狀況：把錯誤訊息原文抄下來（拍照也行）帶回家。

---

## 8. Updating / 更新

What gets updated, and where / 要更新的東西：

| What | Where it runs | How | When |
|---|---|---|---|
| herdr-jay | PC | `git pull` (8.1) | first, always |
| herdr-core | PC (Windows) **and** the Linux server | build the README tag + patches for both, install / copy (8.2, 8.3) | the README table names a new core |
| Herdr app | PC | build the README tag + patches (8.2) | the README table names a new app |
| nvim-jay mods (`nvim-jay`, `agent-files`) | PC (they open nvim on the server too) | copy the two folders (8.4) | the CHANGELOG says **mods** |
| kit mod (optional) | PC (it asks kit on the server too) | the Windows block in [kit.md → Install](kit.md#install--安裝) | the CHANGELOG says **mods** or **kit** |
| kit itself (optional) | PC and every machine where agents run | `kit self-update`, then `kit sync` (kit's own guide) | the CHANGELOG says **kit**, or the kit panel says so |
| Gerrit panel (optional; needed with jay's layout) | PC | copy `mods\gerrit` (8.4) | the CHANGELOG says **gerrit** |
| Neovim | PC (Windows build) and the server (**built on the server** from source) | new version (8.5) | only when the README says so (needs ≥ 0.11) |
| pyright (optional) | the server | [linux-remote.md §3b](linux-remote.md#3b-python-go-to-definition-pyright-optional--python-跳定義選用) with the new version | only when the README says so |
| Claude Code snap hook | wherever nvim-jay runs | nothing: nvim-jay rewrites the hook file. Except when the CHANGELOG says **snap hook**: then change the line in `settings.json` as it says (on the PC and the server) | the CHANGELOG says **snap hook** |

Windows follows **herdr-jay**, never upstream directly: build only the versions in the
[README versions table](../README.md#versions--版本). Something new is there when its first table has a newer
row with both dates (8.1); what it asks of you: the [CHANGELOG](../CHANGELOG.md), each entry starts with what it **Needs**. Order: herdr-jay → core (PC, then server) → app → mods → keys, restart.
**Never plain `hc update`, never "Update herdr-core" in Herdr, never `hc machine update`** (they install official builds).
Windows 只跟 herdr-jay：只 build README 版本表裡的版本。順序：herdr-jay → core（PC，再 server）→ app → mod。

### 8.0 What do I have / 目前裝的是什麼

```powershell
$j = "$env:USERPROFILE\src\herdr-jay"; $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
hc --version
herdr-app --version | Out-Host
git -C $j describe --tags --always --match "for-herdr-v*-r*"
Get-Content "$h\mods\nvim-jay\.herdr-jay"
nvim --version | Select-Object -First 1
hc machine ls                                        # the server: connected, its version = hc --version
ssh <user>@<server> '~/.local/bin/herdr-core --version; ~/.local/bin/nvim --version | head -1'
```

Send these lines to jay when reporting a problem.

### 8.1 herdr-jay

Open the [README on GitHub](https://github.com/jayweihung/herdr-jay#versions--版本) and take the newest row of its first
versions table with a date in **both** "Built from source" and "Used". No newer row than yours: nothing to update.
到 GitHub 的 README 看第一張版本表，拿「自己編過」「用過」兩欄都有日期的最新一列；沒有比你新的就不用更新。

```powershell
Set-Location "$env:USERPROFILE\src\herdr-jay"
$old = git rev-parse --short HEAD
git fetch --tags origin; git checkout <the herdr-jay column of that row>
git diff --stat $old HEAD -- herdr-core/patches herdr-app/patches     # what to rebuild, see 8.2
```

From here on follow the docs of that commit. ZIP: delete the old folder, download that commit's ZIP, rename to `herdr-jay`.

### 8.2 Core and app on the PC

Only what changed, as the last line of 8.1 printed: files under `herdr-core/patches` → the core and the server, under
`herdr-app/patches` → the app; nothing printed → skip to [8.4](#84-mods). Order: **core** checkout block → its build block → [8.3](#83-core-on-the-linux-server)
(server) → **app** checkout block (`$repo = "herdr-app"`, the app version) → its build block.
In the first line replace `<version from the README table>` with that version (e.g. `v0.1.21`).
Paste each block with **Ctrl+V as one block** (not right-click, not line by line).
第一行換成 README 表裡的版本；整段用 Ctrl+V 一次貼上（不要右鍵、不要一行一行貼）。

```powershell
$repo = "herdr-core"; $tag = "<version from the README table>"     # then: $repo = "herdr-app"; $tag = "<app version>"
$j = "$env:USERPROFILE\src\herdr-jay"
$rd = "$j\$repo\patches"; $pd = "$rd\$tag"
if ((Test-Path $rd) -and -not (Test-Path $pd)) { "STOP: herdr-jay has no patches for $repo $tag yet: stay on your version" } else {
  Set-Location "$env:USERPROFILE\src\$repo"; git am --abort 2>$null; git fetch --tags --force; git checkout --force $tag
  git submodule update --init --recursive
  $ps = @(Get-ChildItem "$pd\*.patch" -ErrorAction SilentlyContinue | Sort-Object Name).FullName
  if ($ps) { git -c user.name=me -c user.email=me@local am -3 $ps } else { "no patches" } }
```

If it printed `STOP`, nothing changed: stay on your version. A version folder holding only `README.md` (no `.patch`
files) means jay checked that tag and it needs no patches: the block prints `no patches` and goes on.
If `git am` printed an error, **don't build**; see the rollback below.
印出 `STOP` 或 `git am` 出錯，就**不要** build。

For the app, also check it fits the core: `Get-Content distribution\core-version` must be ≤ `hc --version`.
**At the company, the core skips this block**: `just install` would download Microsoft's ConPTY again; use the core half of
"Scripts blocked" below. The app's `just install` downloads nothing and is fine.
**公司更新 core 不要跑下面這段**（`just install` 會再下載 ConPTY），改用下面「Scripts blocked」那行 core 的做法；app 的 `just install` 不下載東西，照跑。
Ran the core's `just install` there before? Its download is still in the core checkout and `hc update` would install it again:
`Remove-Item -Recurse -Force "$env:USERPROFILE\src\herdr-core\target\release\conpty" -ErrorAction SilentlyContinue` first.
以前跑過 core 的 `just install`：先刪掉 core 原始碼裡的 `target\release\conpty`，不然更新時會把那份下載的再裝一次。

Then, in the **same window** (it uses `$repo`):

```powershell
Set-Location "$env:USERPROFILE\src\$repo"
just install                                        # terminals keep running
```

Scripts blocked: core `cargo build --release --locked` then `hc update --from target\release\herdr-core.exe`;
app: `cargo build --release --locked`, then copy `target\release\herdr-app.exe` as in step 3; Herdr may stay open if you
first rename the running one (`Remove-Item "$env:LOCALAPPDATA\Programs\herdr-app\herdr-app.exe.old*" -ErrorAction SilentlyContinue; Rename-Item "$env:LOCALAPPDATA\Programs\herdr-app\herdr-app.exe" "herdr-app.exe.old-$(Get-Random)"`:
Windows lets a running program be renamed, not overwritten; an `.old` still running stays until next time), then quit and reopen it.
**Check**: `hc --version` / `herdr-app --version | Out-Host` print the new versions.

Rollback (`git am` failed, or the new one misbehaves): `git am --abort`, rebuild the version you had (same block
with your old `$tag`), and bring the message to jay. Your old `$tag` is the number `hc --version` (core) or
`herdr-app --version` (app) printed, with a `v` in front, e.g. `$tag = "v0.1.19"`.

### 8.3 Core on the Linux server

Right after the PC's core, from the **same checkout** (so both are the same tag + patches): build herdr-core for
Linux (`x86_64-unknown-linux-musl`) and put it on the server as in
[linux-remote.md step 2](linux-remote.md#2-herdr-core-for-the-server-built-on-the-pc--server-的-core在-pc-上-build):
`~/.local/bin/herdr-core`, then `~/.local/bin/herdr-core server restart` (the server's terminals keep running).
**Check**: `hc machine ls` shows the server `connected`, same version as `hc --version`. Until both match, Herdr may
show it as `needs_update` and suggest `hc machine update`: **don't** run that (official build); copy yours.
PC 的 core 更新完，用同一份原始碼 build Linux 版，複製到 server；不要用 `hc machine update`。

### 8.4 Mods

Remove the old folders first so deleted files don't linger (the names before 2026-11-13 are removed once by the
CHANGELOG's 2026-11-13 steps):

```powershell
$j = "$env:USERPROFILE\src\herdr-jay"; $h = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } elseif ($env:XDG_CONFIG_HOME) { "$env:XDG_CONFIG_HOME\herdr-app" } else { "$env:USERPROFILE\.config\herdr-app" }
Remove-Item -Recurse -Force "$h\mods\nvim-jay", "$h\mods\agent-files" -ErrorAction SilentlyContinue
Copy-Item -Recurse -Force "$j\herdr-app\mods\nvim-jay", "$j\herdr-app\mods\agent-files" "$h\mods\"
Set-Content -Encoding ascii "$h\mods\nvim-jay\.herdr-jay" (git -C $j describe --tags --always --match "for-herdr-v*-r*")
herdr-app check "$h\mods\nvim-jay" | Out-Host
herdr-app check "$h\mods\agent-files" | Out-Host
```

kit mod, only if you use kit: the Windows block in [kit.md → Install](kit.md#install--安裝).

Gerrit panel, only if you installed it ([gerrit.md](gerrit.md)): the same for `mods\gerrit`, then quit and reopen Herdr
(your `gerrit.json` is outside the folder and stays). jay's layout, if you use it: when the CHANGELOG says
**layout**, copy the layout file again ([layout.md](layout.md#install--安裝) step 3).

Nothing to copy to the server: when nvim-jay opens a pane there, it puts its Lua and the file tree (`nvim-jay\nvim-tree`,
since 2026-11-14) in `~/.cache/nvim-jay` on the server, once per version. Already open nvim panes keep the old version
until you close and reopen them. If `check` fails, go back to your previous herdr-jay
(`git checkout <old tag or commit>`) and copy again.
server 不用複製：nvim-jay 開格子時會把程式和檔案樹放到 server 的 `~/.cache/nvim-jay`（每個版本一次）；開著的 nvim 要關掉重開才是新版。

### 8.5 Neovim

Only when the README says so (nvim-jay needs ≥ 0.11). PC: the same way you installed it (step 4: winget / scoop /
a new `nvim-win64.zip`: close every nvim pane first, `Remove-Item -Recurse -Force "$env:LOCALAPPDATA\Programs\nvim-win64"`, then step 4's `Expand-Archive` line). Server: **build it on the server** (not on the PC; it only builds on Linux), [linux-remote.md step 3](linux-remote.md#3-neovim-and-git-on-the-server--server-上的-neovim-和-git)
with the new tag (`rm -rf build .deps` first; from a pack: a new pack). **Check**: `nvim --version` on both.

### 8.6 Keys, then restart

If the new app version adds default keys, paste them from [docs/keys.md](keys.md). Quit and reopen Herdr.

### 8.7 Optional: no Files / Changes buttons / 拿掉 Files、Changes 按鈕（選用）

Herdr's own tab bar has **Files** (the pane's folder as a tree) and **Changes** (its git diff). They look only at the
folder the pane started in, not where an agent edits, so jay turned them off (2026-11-16). The setting is per PC (not in
the layout file): Ctrl+K → `Welcome` → **Next** twice → **Choose your panels** → turn **Files** and **Changes** off →
close the window (×). The buttons go at once; the same page turns them back on.
分頁列的 Files、Changes 只看那格一開始的資料夾，jay 關掉了。每台自己關：Ctrl+K 搜 Welcome → Next 兩次 →
「Choose your panels」把兩個關掉 → 關視窗。要回來也是這一頁。
