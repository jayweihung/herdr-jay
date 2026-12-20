# 改動紀錄

## 1.8（2026-12-20）
- 設定檔 gerrit.json 改放 Herdr 自己的資料夾（有設 `HERDR_APP_HOME` 或 `XDG_CONFIG_HOME` 就照它），面板提示的位置也跟著對。之前一律讀 `~/.config/herdr-app/gerrit.json`；那裡有舊檔、新位置沒有的，照樣讀，不用搬

## 1.7（2026-12-20）
- Windows：「在 nvim 看」「深入 Review」會下載了。之前在只有內建 PowerShell 5.1 的電腦上，下載的腳本一開始就讀錯（中文變亂碼），什麼都沒跑；腳本檔開頭加上 BOM

## 1.6（2026-12-10）
- 上排的 Gerrit 按鈕不再拖慢整個視窗（卡 #273）：原本每秒讓整個視窗重畫一次（每秒檢查 nvim review 時不管有沒有事都重畫），每畫一次還把 change 清單從 Herdr 讀兩次。現在有下載在跑、nvim 有新留言才重畫；清單用自己剛抓到的那份。
- 每次去 Gerrit 抓清單（預設一分鐘一次）：清單一樣就不寫回共用資料，也不再寫「更新中」那個開關，所以不會每次都讓所有面板重畫。
- 模擬一分鐘：按鈕跟 Herdr 拿資料每秒 15 次、105 KB → 7 次、15 KB；自己叫的重畫每秒 1.1 次 → 0。
## 1.5（2026-11-28）
- 找 kit 的 gerrit agent 改看 `kit tab list`（經過 kit open 開、還在跑的分頁），不再看資料夾的 `.agentkit`（kit 0.18.0 拿掉了放資料夾）。要 kit 0.17.0 以上

## 1.4（2026-11-16）
- 「深入 Review」：先下載這個 change 的程式碼，再讓 agent 深入審查
- 面板重新載入、重開或重開 Herdr 後，回到你上次看的地方
- 「還有 N 串已解決的」可以用滑鼠點開
## 1.3（2026-11-15）
- 也能問 Codex 或 omp 的 gerrit agent，並可選 kit 的 gerrit agent 用哪個工具開
## 1.2（2026-11-14）
- 「在 nvim 看」：把一個 patch set 的檔案打開在 nvim 裡 review，可選幾行提問、回覆、看建議修改和舊版的討論串
- 「切到 nvim」只在 review 分頁的 nvim 還開著時出現
- 打開的 change 會顯示 nvim 剛存的草稿，文字保留換行
- 作者才有的按鈕只出現在你自己的 change；投票投在你正在看的那一版
## 1.1（2026-11-13）
- 先選要問的問題，再交給 kit 的 gerrit agent
- Jenkins ▶ 只出現在你自己的 change
- 搭配的 Claude 外掛放進這個 mod 裡
## 1.0（2026-11-12）
- Gerrit 面板：輪到你的 change、回覆、投票、看改了什麼
