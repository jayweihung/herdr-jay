-- Run by run.js inside a headless nvim that has just run nvim-jay's Lua (JN.test holds the follow pieces).
local T = JN.test
for _, t in ipairs(JN.timers) do pcall(function() t:stop() end) end -- the tests drive follow themselves
local ROOT, FAKE, HOME = vim.env.JN_TEST_ROOT, vim.env.JN_FAKE, vim.env.HOME
local fails, n = 0, 0
local function check(name, ok, detail)
  n = n + 1
  if ok then print("ok    " .. name) else fails = fails + 1 print("FAIL  " .. name .. (detail and ("\n      " .. vim.inspect(detail)) or "")) end
end
local function test(name, fn)
  local ok, e = pcall(fn)
  if not ok then fails, n = fails + 1, n + 1 print("FAIL  " .. name .. "\n      " .. tostring(e)) end
end
local function write(p, text) vim.fn.mkdir(vim.fs.dirname(p), "p") local f = assert(io.open(p, "wb")) f:write(text) f:close() end
local function append(p, recs)
  local f = assert(io.open(p, "ab"))
  for _, r in ipairs(recs) do f:write(vim.json.encode(r) .. "\n") end
  f:close()
end
local function iso(t) return os.date("!%Y-%m-%dT%H:%M:%S.000Z", t) end
local function bash(id, cmd, extra)
  return { type = "assistant", timestamp = iso(os.time() - 2), message = { content = {
    { type = "tool_use", id = id, name = "Bash", input = vim.tbl_extend("force", { command = cmd }, extra or {}) } } } }
end
local function result(id, cwd, res) return { type = "user", cwd = cwd, message = { content = { { type = "tool_result", tool_use_id = id } } }, toolUseResult = res } end
local function tool(name, input, id) return { type = "assistant", timestamp = iso(os.time()), message = { content = { { type = "tool_use", id = id or "toolu_x", name = name, input = input } } } } end
local function sh(cmd) local r = vim.system({ "sh", "-c", cmd }, { text = true }):wait() assert(r.code == 0, cmd .. ": " .. r.stderr) return r.stdout end

check("at start: the tree (nvim-tree) on the right, netrw off, the focus on the file", (function()
  local ws = vim.api.nvim_tabpage_list_wins(0)
  local tree = vim.tbl_filter(function(w) return vim.bo[vim.api.nvim_win_get_buf(w)].filetype == "NvimTree" end, ws)
  return #ws == 2 and #tree == 1 and vim.api.nvim_get_current_win() ~= tree[1] and vim.fn.exists("#FileExplorer") == 0
end)())

-- 9: ~/x and $HOME/x
test("abs_paths", function()
  local got = T.abs_paths([[cat ~/a.txt $HOME/b.txt ${HOME}/c.txt "/x y/z" /etc/hosts ~other/q rel/p]])
  local want = { HOME .. "/a.txt", HOME .. "/b.txt", HOME .. "/c.txt", "/x y/z", "/x", "/etc/hosts" } -- "/x": a word inside the quotes
  table.sort(got) table.sort(want)
  check("abs_paths: ~/x, $HOME/x, braced $HOME, quoted, absolute (not ~other, not relative)", vim.deep_equal(got, want), got)
end)

local repo = ROOT .. "/repo"
sh("mkdir -p '" .. repo .. "' && cd '" .. repo .. "' && git init -q && echo a > a.txt && echo b > b.txt && git add . && git commit -qm init")

-- 1: a failed Bash (string result) ends the call; the next Bash is followed
test("bash failure", function()
  local log = ROOT .. "/s1.jsonl"
  write(log, "")
  local s = T.new_state(log, 0)
  append(log, { bash("toolu_f1", "sed -i x a.txt; false"), result("toolu_f1", repo, "Error: Exit code 1\nboom") })
  write(repo .. "/a.txt", "a2\n")
  local it = T.scan(s)
  check("failed Bash (exit 1) still follows the file it changed", it and it.path == repo .. "/a.txt", it)
  check("failed Bash: no call left waiting", next(s.calls) == nil, s.calls)
  append(log, { bash("toolu_f2", "echo > b.txt"), result("toolu_f2", repo, { stdout = "", stderr = "" }) })
  write(repo .. "/b.txt", "b2\n")
  it = T.scan(s)
  check("the next Bash is followed", it and it.path == repo .. "/b.txt", it)
  append(log, { bash("toolu_f3", "rm -rf x"), result("toolu_f3", repo, "User rejected tool use") })
  check("a refused Bash: nothing, no call left", T.scan(s) == nil and next(s.calls) == nil, s.calls)
end)

-- 3: a file the command names wins over a newer change elsewhere in the repo
test("bash_changed", function()
  local since = os.time() - 1
  write(repo .. "/a.txt", "a3\n")
  vim.uv.sleep(20)
  write(repo .. "/b.txt", "b3\n") -- newer, but not this command's
  check("named relative file wins", T.bash_changed(repo, since, "sed -i s/a/A/ a.txt") == repo .. "/a.txt")
  check("named absolute file wins", T.bash_changed(repo, since, "perl -pi -e1 " .. repo .. "/a.txt") == repo .. "/a.txt")
  check("nothing named: newest in the repo", T.bash_changed(repo, since, "make") == repo .. "/b.txt")
  check("bashEditDiff first", T.bash_changed(repo, since, "x b.txt", { files = { { filePath = repo .. "/a.txt" } } }) == repo .. "/a.txt")
end)

-- 6: background Bash: followed when its task notification lands
test("background bash", function()
  local log = ROOT .. "/s2.jsonl"
  write(log, "")
  local s = T.new_state(log, 0)
  append(log, { bash("toolu_b1", "sleep 9; echo > " .. repo .. "/a.txt", { run_in_background = true }),
    result("toolu_b1", repo, { stdout = "", stderr = "", backgroundTaskId = "bt1" }) })
  check("background: nothing at start", T.scan(s) == nil)
  check("background: call kept", s.calls.toolu_b1 and s.calls.toolu_b1.bg)
  write(repo .. "/a.txt", "a4\n")
  append(log, { { type = "queue-operation", operation = "enqueue", content = "<task-notification>\n<task-id>bt1</task-id>\n<tool-use-id>toolu_b1</tool-use-id>\n<status>completed</status>" } })
  local it = T.scan(s)
  check("background: followed when it ends", it and it.path == repo .. "/a.txt", it)
  check("background: call done", next(s.calls) == nil)
end)

-- 7: a Write of a new file waits until the file is there
test("write new file", function()
  local log = ROOT .. "/s3.jsonl"
  write(log, "")
  local s = T.new_state(log, 0)
  local p = repo .. "/new.txt"
  append(log, { tool("Write", { file_path = p, content = "x\n" }, "toolu_w1") })
  check("Write before approval: nothing yet", T.scan(s) == nil and s.waiting)
  write(p, "x\n")
  append(log, { result("toolu_w1", repo, { type = "create", filePath = p }) })
  local it = T.scan(s)
  check("Write after approval: followed", it and it.path == p and it.tag == "寫", it)
end)

-- 10: a log far behind: only the newest part is read
test("catch-up cap", function()
  local log = ROOT .. "/s4.jsonl"
  write(log, "")
  local s = T.new_state(log, 0)
  local f = assert(io.open(log, "ab"))
  local junk = vim.json.encode({ type = "progress", data = string.rep("x", 1000) }) .. "\n"
  for _ = 1, 9 * 1024 do f:write(junk) end
  f:close()
  append(log, { tool("Read", { file_path = repo .. "/a.txt" }) })
  local it = T.scan(s)
  check("9MB behind: newest record still found", it and it.path == repo .. "/a.txt", it)
end)

-- 11: edit_line
test("edit_line", function()
  local b = vim.api.nvim_create_buf(false, true)
  vim.api.nvim_buf_set_lines(b, 0, -1, false, { "end", "local x = 1", "end", "local y = 2", "end" })
  check("before the edit: old text's line", T.edit_line(b, { old_string = "local y = 2\nend", new_string = "local y = 3\nend" }) == 4)
  vim.api.nvim_buf_set_lines(b, 0, -1, false, { "end", "local x = 1", "end", "local y = 3", "end" })
  check("after the edit: new text's line", T.edit_line(b, { old_string = "local y = 2\nend", new_string = "local y = 3\nend" }) == 4)
  vim.api.nvim_buf_set_lines(b, 0, -1, false, { "a", "new line", "old line", "z" })
  check("new contains old: the inserted line", T.edit_line(b, { old_string = "old line", new_string = "new line\nold line" }) == 2)
end)

-- 5: root view records by pid
test("root view", function()
  local dir = ROOT .. "/rootview"
  write(dir .. "/blobs/aa", "one\n")
  write(dir .. "/blobs/bb", "two\n")
  local idx = dir .. "/index.jsonl"
  local child = vim.system({ "sleep", "30" }) -- a process under this nvim, as the root agent under its pane
  local function rec(path, after, pid, t) return { t = t or os.time(), tool = "Read", path = path, after = after, pid = pid } end
  -- old index, no pid anywhere: records from before this view started don't count
  write(idx, "")
  append(idx, { rec("/old/file", "aa", nil, os.time() - 86400) })
  local s = { log = idx, dir = dir, root = true, since = os.time(), panes = { [vim.fn.getpid()] = true } }
  check("no pid, older than the view: not followed", T.scan_root(s) == nil)
  append(idx, { rec("/new/file", "aa") })
  local it = T.scan_root(s)
  check("no pid, newer: followed", it and it.path == "/new/file", it)
  append(idx, { rec("/other/agent", "bb", 1), rec("/mine", "aa", child.pid), rec("/other/agent2", "bb", 1) })
  it = T.scan_root(s)
  check("pid: only a process under the pane", it and it.path == "/mine", it)
  append(idx, { rec("/no/pid/now", "aa") })
  check("once pids appear, a record without one is ignored", T.scan_root(s) == nil)
  child:kill(9)
  -- 12: a path with {a,b}: found again, no E95
  local ok, e = pcall(function()
    local b1 = T.show_root({ path = "/etc/{a,b}.conf", tag = "讀", root = { dir = dir, after = "aa" } })
    local b2 = T.show_root({ path = "/etc/{a,b}.conf", tag = "讀", root = { dir = dir, after = "bb" } })
    assert(b1 == b2, "two buffers")
    assert(vim.api.nvim_buf_get_lines(b2, 0, -1, false)[1] == "two", "content")
  end)
  check("show_root: {a,b} in the path", ok, e)
end)

-- 2 + 8 + 4 + 15: follow_tick end to end with a fake hc; a sub-agent's edit is followed, a snapshot is the diff base
test("follow end to end", function()
  local sid = "sess-1"
  local proj = HOME .. "/.claude/projects/p"
  local log = proj .. "/" .. sid .. ".jsonl"
  write(HOME .. "/.claude/sessions/4242.json", vim.json.encode({ sessionId = sid, pid = 4242 }))
  write(log, "")
  local old_sub = proj .. "/" .. sid .. "/subagents/agent-old.jsonl"
  write(old_sub, "")
  append(old_sub, { tool("Read", { file_path = repo .. "/b.txt" }) }) -- history: never jumped to
  write(FAKE .. "/ls.json", vim.json.encode({ terminals = {
    { address = "t1", where = "s / tab", state = "live", agent = "nvim" },
    { address = "t2", where = "s / tab", state = "live", agent = "claude-code", cwd = repo },
    { address = "t3", where = "s / tab", state = "live", agent = "claude-code", cwd = repo } } }))
  write(FAKE .. "/get-t1.json", vim.json.encode({ labels = { ["herdr.tab"] = "tab1" } }))
  write(FAKE .. "/get-t2.json", vim.json.encode({ labels = { ["herdr.tab"] = "tab1" }, pid = 1, foreground = { pid = 4242 } }))
  write(FAKE .. "/get-t3.json", vim.json.encode({ labels = { ["herdr.tab"] = "tab2" }, pid = 1, foreground = { pid = 4343 } }))
  local list = JN.agents()
  check("agents: same tab only", list and #list == 1 and list[1].address == "t2", list)
  -- omp reports itself as "omp" (not "pi"): an agent too, comments go to it
  local ls = vim.json.decode(vim.fn.readfile(FAKE .. "/ls.json")[1])
  table.insert(ls.terminals, { address = "t4", where = "s / tab", state = "live", agent = "omp", cwd = repo })
  write(FAKE .. "/ls.json", vim.json.encode(ls))
  write(FAKE .. "/get-t4.json", vim.json.encode({ labels = { ["herdr.tab"] = "tab1" }, pid = 1, foreground = { pid = 4444 } }))
  local with_omp = JN.agents()
  check("agents: omp counts", with_omp and #with_omp == 2 and with_omp[2].address == "t4", with_omp)
  table.remove(ls.terminals)
  write(FAKE .. "/ls.json", vim.json.encode(ls))
  local F = T.follow
  local function tick() F.checked = -1e9 T.follow_tick() end
  tick()
  check("old sub-agent log: not jumped to", F.last == nil or F.last.path ~= repo .. "/b.txt", F.last)
  -- a sub-agent started after: its Read is followed
  local sub = proj .. "/" .. sid .. "/subagents/agent-new.jsonl"
  write(sub, "")
  tick()
  append(sub, { tool("Read", { file_path = repo .. "/a.txt", offset = 1 }) })
  tick()
  check("new sub-agent log: followed", F.last and F.last.path == repo .. "/a.txt", F.last)
  -- 8: a Bash edit with a snapshot, file opened for the first time: marked against the snapshot, not HEAD
  sh("cd '" .. repo .. "' && printf '1\\n2\\n3\\n4\\n5\\n' > c.txt && git add c.txt && git commit -qm c")
  write(repo .. "/c.txt", "1\nTWO\n3\n4\n5\n") -- an older uncommitted change
  local c = repo .. "/c.txt"
  write(HOME .. "/.cache/nvim-jay/snap/toolu_s1/" .. vim.fn.sha256(c), "1\nTWO\n3\n4\n5\n")
  append(log, { bash("toolu_s1", "sed -i s/4/FOUR/ " .. c) })
  tick()
  write(c, "1\nTWO\n3\nFOUR\n5\n")
  append(log, { result("toolu_s1", repo, { stdout = "", stderr = "" }) })
  tick()
  local b = vim.fn.bufnr(c)
  local marks = b > 0 and vim.api.nvim_buf_get_extmarks(b, vim.api.nvim_create_namespace("nvim-jay-changes"), 0, -1, { details = true }) or {}
  local rows = {}
  for _, m in ipairs(marks) do if m[4].line_hl_group then rows[#rows + 1] = m[2] + 1 end end
  check("snapshot is the base: only line 4 marked (not line 2 from before)", vim.deep_equal(rows, { 4 }), { rows, F.last, vim.api.nvim_buf_get_name(0) })
  check("cursor on the change", vim.api.nvim_win_get_cursor(0)[1] == 4, vim.api.nvim_win_get_cursor(0))
  -- 4: a stuck hc doesn't freeze nvim
  write(FAKE .. "/slow", "")
  local t0 = vim.uv.now()
  local got, err = JN.agents()
  os.remove(FAKE .. "/slow")
  check("stuck hc (sleeps 30s): nvim gives up after 2s (killed; a few seconds at most)", got == nil and vim.uv.now() - t0 < 4000 and tostring(err):find("沒回應"), { got, err, vim.uv.now() - t0 })
  -- review 2: after a timeout, no hc call for 30 s (follow re-finds agents every 3 s, root check every 1 s)
  local h0 = vim.uv.hrtime()
  local got2, err2 = JN.agents()
  local quiet_ms = (vim.uv.hrtime() - h0) / 1e6
  check("after a stuck hc: no hc call for 30 s (answers at once)", got2 == nil and quiet_ms < 300 and tostring(err2):find("30 秒"), { got2, err2, quiet_ms })
  T.hc_quiet.till = 0
  -- 15: our own tab unknown: no agents rather than another tab's
  write(FAKE .. "/get-t1.json", "not json")
  local l2 = JN.agents()
  check("own tab unknown: no agent", l2 == nil, l2)
end)

-- review 4: a timeout kills what the program started too (it would hold the pipe), and returns at about the limit
test("run_wait", function()
  local r = T.run_wait({ "sh", "-c", "echo hi" }, { text = true }, 2000)
  check("run_wait: a quick program's output", r.code == 0 and r.stdout == "hi\n", r)
  check("run_wait: a missing program is 127", T.run_wait({ ROOT .. "/no-such-program" }, {}, 2000).code == 127)
  local pidf = ROOT .. "/grandchild.pid"
  local h0 = vim.uv.hrtime()
  r = T.run_wait({ "sh", "-c", "sleep 37 & echo $! > '" .. pidf .. "'; sleep 38" }, { text = true }, 500)
  local ms = (vim.uv.hrtime() - h0) / 1e6
  check("run_wait: timeout is 124, at about the limit (not twice)", r.code == 124 and ms < 1200, { r, ms })
  local gc = tonumber(vim.trim(table.concat(vim.fn.readfile(pidf), "")))
  local gone = vim.wait(2000, function() return vim.uv.kill(gc, 0) ~= 0 end, 50)
  check("run_wait: what it started is killed too (no child left holding the pipe)", gc and gone, gc)
end)

-- review 3: a background Bash ends only by its own task notification, never by a tool result quoting one
test("background notification source", function()
  local log = ROOT .. "/s5.jsonl"
  write(log, "")
  local s = T.new_state(log, 0)
  append(log, { bash("toolu_b2", "sleep 9; echo > " .. repo .. "/a.txt", { run_in_background = true }),
    result("toolu_b2", repo, { stdout = "", stderr = "", backgroundTaskId = "bt2" }),
    bash("toolu_b3", "sleep 9; echo > " .. repo .. "/b.txt", { run_in_background = true }),
    result("toolu_b3", repo, { stdout = "", stderr = "", backgroundTaskId = "bt3" }) })
  check("background: nothing at start", T.scan(s) == nil)
  write(repo .. "/a.txt", "a5\n")
  local quoted = "<task-notification>\n<task-id>bt2</task-id>\n<tool-use-id>toolu_b2</tool-use-id>\n<status>completed</status>"
  append(log, { tool("Read", { file_path = ROOT .. "/old.jsonl" }, "toolu_r1"),
    { type = "user", cwd = repo, message = { content = { { type = "tool_result", tool_use_id = "toolu_r1", content = quoted } } },
      toolUseResult = { type = "text", file = { content = quoted } } } })
  T.scan(s)
  check("a tool result quoting a notification: the call keeps running", s.calls.toolu_b2 and s.calls.toolu_b2.bg, s.calls)
  append(log, { { type = "user", message = { role = "user", content = { { type = "text", text = quoted } } } } })
  local it = T.scan(s)
  check("the notification itself (a user text block): followed", it and it.path == repo .. "/a.txt" and s.calls.toolu_b2 == nil, { it, s.calls })
  write(repo .. "/b.txt", "b5\n")
  append(log, { { type = "user", message = { role = "user", content = (quoted:gsub("b2", "b3")) } } })
  it = T.scan(s)
  check("the notification itself (user string content): followed", it and it.path == repo .. "/b.txt" and next(s.calls) == nil, { it, s.calls })
end)

-- review 1: HEAD is read only up to 4 MB; removed lines are capped per change
test("marks against HEAD", function()
  local big = repo .. "/big.log"
  local f = assert(io.open(big, "wb"))
  local line = string.rep("x", 99) .. "\n"
  for _ = 1, 52429 do f:write(line) end -- ~5 MB
  f:close()
  sh("cd '" .. repo .. "' && git add big.log && git commit -qm big")
  write(big, "short\n") -- the agent truncated it
  vim.cmd.edit(big)
  local b = vim.fn.bufnr(big)
  local head, too_big = T.head_lines(b)
  check("HEAD over 4 MB: not read (in a repo, not marked)", head == nil and too_big == true, { head and #head, too_big })
  local ns = vim.api.nvim_create_namespace("nvim-jay-changes")
  check("HEAD over 4 MB: no marks", #vim.api.nvim_buf_get_extmarks(b, ns, 0, -1, {}) == 0)
  local long, lines = repo .. "/long.txt", {}
  for i = 1, 200 do lines[i] = "line " .. i end
  write(long, table.concat(lines, "\n") .. "\n")
  sh("cd '" .. repo .. "' && git add long.txt && git commit -qm long")
  write(long, "x\n")
  vim.cmd.edit(long)
  local rows = {}
  for _, m in ipairs(vim.api.nvim_buf_get_extmarks(vim.fn.bufnr(long), ns, 0, -1, { details = true })) do
    for _, r in ipairs(m[4].virt_lines or {}) do rows[#rows + 1] = r[1][1] end
  end
  check("200 removed lines: 50 shown, then one line for the rest", #rows == 51 and rows[50]:find("line 50", 1, true)
    and rows[51]:find("…還有 150 行", 1, true), { #rows, rows[50], rows[51] })
  head = T.head_lines(vim.fn.bufnr(long))
  check("HEAD under 4 MB: read", head and head[200] == "line 200", head and #head)
  write(repo .. "/untracked.txt", "u\n")
  vim.cmd.edit(repo .. "/untracked.txt")
  head = T.head_lines(vim.fn.bufnr(repo .. "/untracked.txt"))
  check("untracked in a repo: all new", head and #head == 0, head)
  write(ROOT .. "/outside.txt", "o\n")
  vim.cmd.edit(ROOT .. "/outside.txt")
  local h2, b2 = T.head_lines(vim.fn.bufnr(ROOT .. "/outside.txt"))
  check("outside a repo: nothing", h2 == nil and b2 == nil, { h2, b2 })
end)

-- review 5: the snap hook never copies keys or credentials (also through a link)
test("snap hook secrets", function()
  local hook = HOME .. "/.config/nvim-jay/snap_hook.lua"
  check("snap hook written", vim.uv.fs_stat(hook) ~= nil)
  for _, p in ipairs({ "/.ssh/config", "/.aws/credentials", "/.gnupg/x", "/.config/gh/hosts.yml", "/.kube/config", "/.netrc",
    "/.git-credentials", "/.docker/config.json", "/.docker/other.txt", "/notes.txt" }) do write(HOME .. p, "data\n") end
  vim.uv.fs_symlink(HOME .. "/.ssh/config", ROOT .. "/innocent.txt")
  local cmd = "cat ~/.ssh/config $HOME/.aws/credentials ${HOME}/.gnupg/x ~/.config/gh/hosts.yml ~/.kube/config ~/.netrc "
    .. "~/.git-credentials ~/.docker/config.json " .. ROOT .. "/innocent.txt ~/.docker/other.txt ~/notes.txt"
  local r = vim.system({ vim.v.progpath, "--clean", "-l", hook },
    { stdin = vim.json.encode({ tool_use_id = "toolu_snap1", tool_input = { command = cmd } }), text = true }):wait(20000)
  check("snap hook: prints nothing, exit 0", r.code == 0 and r.stdout == "", r)
  local got = {}
  for name in vim.fs.dir(HOME .. "/.cache/nvim-jay/snap/toolu_snap1") do got[#got + 1] = name end
  table.sort(got)
  local want = { vim.fn.sha256(HOME .. "/.docker/other.txt"), vim.fn.sha256(HOME .. "/notes.txt") }
  table.sort(want)
  check("snap hook: only the ordinary files copied (no ~/.ssh, ~/.aws, ..., nor a link to one)", vim.deep_equal(got, want), got)
end)

-- the reply hook: a message from another agent not answered with hc send: keep going once, then quiet
test("reply hook", function()
  local hook = HOME .. "/.config/nvim-jay/reply_hook.lua"
  check("reply hook written", vim.uv.fs_stat(hook) ~= nil)
  local tr = ROOT .. "/reply.jsonl"
  local function msg(tag, body) return vim.json.encode({ type = "user", message = { content = tag .. body .. "</hc>\nmore" } }) .. "\n" end
  local function send(cmd) return vim.json.encode({ type = "assistant", message = { content = { { type = "tool_use", name = "Bash", input = { command = cmd } } } } }) .. "\n" end
  local function run(sid, active)
    local r = vim.system({ vim.v.progpath, "--clean", "-l", hook }, { env = { HC_TERMINAL_ID = "t5" },
      stdin = vim.json.encode({ session_id = sid, transcript_path = tr, stop_hook_active = active or false }), text = true }):wait(20000)
    local ok, out = pcall(vim.json.decode, r.stdout ~= "" and r.stdout or "null")
    return r.code, ok and out or r.stdout
  end
  write(tr, msg('<hc from="t7 review">', "Two bugs in x.rs") .. msg('<hc from="box/t1p">', "收到，不用再回。")
    .. msg('<hc from="t3 lead" reach="hc send t3 when done or stuck">', "Review y.rs") .. send("hc send t7 \"thanks\""))
  local code, out = run("s1")
  check("t3 unanswered (with its reach); t7 answered; the 不用再回 one: nothing", code == 0 and type(out) == "table" and out.decision == "block"
    and out.reason:find("t3 lead", 1, true) and out.reason:find("hc send t3", 1, true) and not out.reason:find("t7", 1, true)
    and not out.reason:find("box/t1p", 1, true), out)
  code, out = run("s1", true)
  check("kept going once already: quiet", code == 0 and out == vim.NIL or out == nil, out)
  code, out = run("s1")
  check("said once: the next stop with nothing new is quiet", out == vim.NIL or out == nil, out)
  local f = assert(io.open(tr, "ab")) f:write(msg('<hc from=\"far/t1p\">', "升級好了") .. send("hc send far_main/t1p ok")) f:close()
  code, out = run("s1")
  check("a remote one answered by its id under another machine name: quiet", out == vim.NIL or out == nil, out)
  f = assert(io.open(tr, "ab")) f:write(msg('<hc from=\"far/t1q\">', "意見") .. msg('<hc from="t6 ops">', "x")
    .. send("hc send t9 'relay' && hc send --json --if idle far_main/t1q 'got it'; hc send --wait --timeout 30 t6 ok")) f:close()
  code, out = run("s1")
  check("several hc send in one command, options with values: each counts", out == vim.NIL or out == nil, out)
  f = assert(io.open(tr, "ab")) f:write(msg('<hc from="t5 me">', "self") .. msg('<hc from="t9">', "[FYI] deploy done")) f:close()
  code, out = run("s1")
  check("from itself, or [FYI]: quiet", out == vim.NIL or out == nil, out)
  -- the tag only in a tool's output, in the agent's own command or text, or in the middle of jay's prompt: not a message
  local res = vim.json.encode({ type = "user", message = { content = { { type = "tool_result", content = '<hc from="t8 x">read me</hc>' } } } }) .. "\n"
  local own = send("cat <<EOF\n<hc from=\"t8 x\">y</hc>\nEOF") .. vim.json.encode({ type = "assistant", message = { content = { { type = "text", text = '<hc from="t8 x">z</hc>' } } } }) .. "\n"
  f = assert(io.open(tr, "ab")) f:write(res .. own .. msg("look at this: ", '<hc from="t8 x">q')) f:close()
  code, out = run("s1")
  check("a tag in a tool result, a command, the agent's text, mid-prompt: quiet", out == vim.NIL or out == nil, out)
  -- queued while it worked (an attachment) counts
  f = assert(io.open(tr, "ab")) f:write(vim.json.encode({ type = "attachment", attachment = { type = "queued_command", prompt = '<hc from="t4 ops">deploy?</hc>' } }) .. "\n") f:close()
  code, out = run("s1")
  check("a message queued while it worked: reminded", type(out) == "table" and out.reason:find("t4 ops", 1, true), out)
  -- one agent writing again after each answer: said once, with its newest message
  f = assert(io.open(tr, "ab")) f:write(msg('<hc from="t2 ops">', "one") .. send("hc send t2 ok") .. msg('<hc from="t2 ops">', "two")
    .. send("hc send t2 ok") .. msg('<hc from="t2 ops">', "three")) f:close()
  code, out = run("s1")
  local _, times = (type(out) == "table" and out.reason or ""):gsub("t2 ops", "")
  check("written again after each answer: once, the newest", times == 1 and out.reason:find("three", 1, true) ~= nil, out)
  check("bad input / no transcript: quiet, exit 0", select(1, run("", false)) == 0)
  -- what it said last (for 關係's 做完等你看): its last words' last question, else their last line; a reminded stop too
  local said = HOME .. "/.cache/nvim-jay/said/t5"
  local function words(t) return vim.json.encode({ type = "assistant", message = { content = { { type = "text", text = t } } } }) .. "\n" end
  local function read_said() local h = io.open(said, "r") if not h then return nil end local s = h:read("*a") h:close() return vim.json.decode(s) end
  f = assert(io.open(tr, "ab")) f:write(words("old words") .. send("ls") .. words("做好了。\n\n**要你決定：** srv root 要不要升到 0.6.3？ root 要在 Mac 簽。\n\n- 你說可以，我就請 t1w 評估。")) f:close()
  run("s1", true)
  local s = read_said()
  check("said: the line that asks (markdown off), even when kept going once", s and s.text == "要你決定： srv root 要不要升到 0.6.3？ root 要在 Mac 簽。" and s.at > 0, s)
  f = assert(io.open(tr, "ab")) f:write(words("全部推上去了。\n\n| a | b |\n\n- 下一步：等 CI。")) f:close()
  run("s1")
  s = read_said()
  check("said: no question, its last line", s and s.text == "下一步：等 CI。", s)
  -- Claude Code hands it the last words (the transcript may not have them yet): those first
  vim.system({ vim.v.progpath, "--clean", "-l", hook }, { env = { HC_TERMINAL_ID = "t5" }, text = true,
    stdin = vim.json.encode({ session_id = "s1", transcript_path = tr, stop_hook_active = false, last_assistant_message = "好了。\n要不要關掉我？" }) }):wait(20000)
  s = read_said()
  check("said: last_assistant_message over the transcript", s and s.text == "要不要關掉我？", s)
  -- its sub-agents: <session>/subagents/agent-<id>.meta.json, on SubagentStart / SubagentStop (nothing else then)
  local sdir = ROOT .. "/reply/subagents"
  vim.fn.mkdir(sdir, "p")
  write(sdir .. "/agent-a1.meta.json", vim.json.encode({ agentType = "Explore", description = "find the parser" }))
  write(sdir .. "/agent-a1.jsonl", "{}\n")
  write(sdir .. "/agent-a2.meta.json", vim.json.encode({ agentType = "general-purpose", description = "old one", finished = true }))
  write(sdir .. "/agent-a2.jsonl", "{}\n")
  vim.uv.fs_utime(sdir .. "/agent-a2.jsonl", os.time() - 7200, os.time() - 7200)
  vim.uv.fs_utime(sdir .. "/agent-a2.meta.json", os.time() - 7200, os.time() - 7200)
  write(sdir .. "/agent-a3.meta.json", "{bad")
  local function hook_ev(ev, extra)
    local input = vim.tbl_extend("force", { session_id = "s1", transcript_path = tr, hook_event_name = ev }, extra or {})
    local r = vim.system({ vim.v.progpath, "--clean", "-l", hook }, { env = { HC_TERMINAL_ID = "t5" }, stdin = vim.json.encode(input), text = true }):wait(20000)
    local h = io.open(HOME .. "/.cache/nvim-jay/subs/t5", "r")
    local d = h and vim.json.decode(h:read("*a")) if h then h:close() end
    return r, d
  end
  local r, d = hook_ev("SubagentStart", { agent_id = "a1", agent_type = "Explore" })
  check("subs: the running one, not the one done 2 h ago nor a broken file; says nothing", r.code == 0 and r.stdout == ""
    and d and #d.list == 1 and d.list[1].id == "a1" and d.list[1].desc == "find the parser" and d.list[1].type == "Explore" and d.list[1].done == false and d.list[1].path == sdir .. "/agent-a1.jsonl", d)
  r, d = hook_ev("SubagentStart", { agent_id = "a9", agent_type = "Plan" })
  local a9 = d and vim.iter(d.list):find(function(x) return x.id == "a9" end)
  check("subs: a sub-agent whose meta file isn't there yet: listed from the hook's input", d and #d.list == 2 and a9 and a9.type == "Plan" and not a9.done, d)
  r, d = hook_ev("SubagentStop", { agent_id = "a1", agent_transcript_path = sdir .. "/agent-a1.jsonl", transcript_path = sdir .. "/agent-a1.jsonl", stop_hook_active = false })
  check("subs: SubagentStop marks it done (its own transcript path too); no block for the sub-agent", r.stdout == "" and d and d.list[1].done == true, { r.stdout, d })
end)

-- review 2: git budget per round (a hung mount: one 5 s wait, not one per folder) and only the last Bash of a chunk
test("git budget", function()
  local hung = ROOT .. "/hung"
  sh("mkdir -p '" .. hung .. "/a' '" .. hung .. "/b' '" .. hung .. "/c' && cd '" .. hung .. "' && git init -q && mkfifo '"
    .. ROOT .. "/fifo' && git config include.path '" .. ROOT .. "/fifo'") -- reading the config blocks forever
  local log = ROOT .. "/s6.jsonl"
  write(log, "")
  local s = T.new_state(log, 0)
  append(log, { bash("toolu_g1", "make"), result("toolu_g1", hung, { stdout = "", stderr = "" }),
    bash("toolu_g2", "touch a.txt"), result("toolu_g2", repo, { stdout = "", stderr = "" }) })
  write(repo .. "/a.txt", "a6\n")
  local h0 = vim.uv.hrtime()
  local it = T.scan(s)
  local ms = (vim.uv.hrtime() - h0) / 1e6
  check("a chunk of Bash results: only the last one is looked at (the hung repo of the first: never asked)",
    it and it.path == repo .. "/a.txt" and ms < 3000, { it, ms })
  h0 = vim.uv.hrtime()
  local p = T.bash_changed(hung, os.time() - 1, "make -C " .. hung .. "/a -C " .. hung .. "/b -C " .. hung .. "/c")
  ms = (vim.uv.hrtime() - h0) / 1e6
  check("hung git: one timeout, then no more git this round (not 5 s per folder)", p == nil and ms < 8000 and T.git_stuck.on, { p, ms })
  check("hung git, same round: other repos skipped too", T.git(repo, { "rev-parse", "--show-toplevel" }):wait().code ~= 0)
  vim.wait(50, function() return not T.git_stuck.on end) -- nvim idle again: the next round may use git
  check("next round: git again", not T.git_stuck.on and T.git(repo, { "rev-parse", "--show-toplevel" }):wait().code == 0)
end)

-- Finding a Claude Code's session, each source: sessions/<pid>.json (older Claude Code), the daemon's roster
-- (background / remote-control sessions), the transcript folder of the agent's cwd (Claude Code 2.1.322+).
test("session sources", function()
  local S = T.session
  local sess, proj = HOME .. "/.claude/sessions", HOME .. "/.claude/projects"
  local spawned = os.time() -- compared with when the child started, not with "now": a busy CI box takes long to get there
  local me, child = vim.fn.getpid(), vim.system({ "sleep", "30" }) -- a process under this nvim, as under a pane
  local nobody = { pid = 999999, foreground = { pid = 999998 } }
  -- 1
  write(sess .. "/5151.json", vim.json.encode({ sessionId = "old-1", pid = 5151 }))
  local s = S({ pid = 999999, foreground = { pid = 5151 } }, {})
  check("sessions/<pid>.json of the foreground", s and s.sessionId == "old-1", s)
  write(sess .. "/" .. child.pid .. ".json", vim.json.encode({ sessionId = "old-2", pid = child.pid }))
  s = S({ pid = me }, {})
  check("sessions/<pid>.json of a process under the pane", s and s.sessionId == "old-2", s)
  os.remove(sess .. "/" .. child.pid .. ".json")
  -- 2
  local roster = HOME .. "/.claude/daemon/roster.json"
  write(roster, "{not json")
  check("roster malformed: no error, nothing", S(nobody, {}) == nil)
  write(roster, vim.json.encode({ workers = {
    a = { pid = 7001, replPid = 7002, sessionId = "ros-1", cwd = "/x", token = "SECRET" },
    b = { pid = child.pid, sessionId = "ros-2", cwd = "/y", authToken = "SECRET" },
    c = "junk" } }))
  s = S({ pid = 999999, foreground = { pid = 7002 } }, {})
  check("roster: worker whose replPid is the foreground; only its sessionId kept", s and s.sessionId == "ros-1"
    and vim.tbl_count(s) == 1, s)
  s = S({ pid = me, foreground = { pid = 999998 } }, {})
  check("roster: worker under the pane", s and s.sessionId == "ros-2", s)
  check("roster: no worker of this pane: nothing", S(nobody, {}) == nil)
  os.remove(roster)
  -- 3: the transcript folder: every character but A-Z a-z 0-9 is "-" (ü: one)
  local work = ROOT .. "/my proj.ü"
  vim.fn.mkdir(work, "p")
  local folder = proj .. "/" .. ROOT:gsub("[^A-Za-z0-9]", "-") .. "-my-proj--"
  local now = os.time()
  local function log(name, age)
    write(folder .. "/" .. name, "")
    vim.uv.fs_utime(folder .. "/" .. name, now - age, now - age)
  end
  local at_work = { pid = 999999, foreground = { pid = 999998, cwd = work } }
  log("aaa-old.jsonl", 2 * 86400)
  check("folder: only a log older than 24 h: nothing", S(at_work, {}) == nil)
  log("bbb-1.jsonl", 100)
  log("ccc-2.jsonl", 50)
  s = S(at_work, {})
  check("folder: the newest log", s and s.sessionId == "ccc-2" and s.log == folder .. "/ccc-2.jsonl", s)
  log("ddd-3.jsonl", 0)
  s = S(at_work, {})
  check("folder: /clear's new log wins", s and s.sessionId == "ddd-3", s)
  s = S({ pid = 999999, foreground = { pid = 999998 } }, { cwd = work })
  check("folder: the pane's cwd when the foreground's is unknown", s and s.sessionId == "ddd-3", s)
  check("folder: no foreground (unix: an agent under sudo, the root view's case): nothing",
    S({ pid = 999999 }, { cwd = work }) == nil)
  vim.uv.fs_symlink(work, ROOT .. "/worklink")
  s = S({ foreground = { cwd = ROOT .. "/worklink" } }, {})
  check("folder: a linked cwd is looked up by its real path too", s and s.sessionId == "ddd-3", s)
  write(ROOT .. "/outside.jsonl", "")
  vim.uv.fs_symlink(ROOT .. "/outside.jsonl", folder .. "/eee-4.jsonl")
  log("bad name.jsonl", 0)
  vim.uv.fs_utime(folder .. "/bad name.jsonl", now + 5, now + 5)
  s = S(at_work, {})
  check("folder: a link or a name that is no id is never picked", s and s.sessionId == "ddd-3", s)
  -- only logs changed since that Claude Code started (its <pid>.<x>.key: a date, never read)
  for _, f in ipairs({ "bbb-1.jsonl", "ccc-2.jsonl", "ddd-3.jsonl" }) do log(f, 100) end
  write(sess .. "/" .. child.pid .. ".abc.key", "x")
  local started = T.started({ child.pid }, child.pid)
  check("start from <pid>.<x>.key", started and math.abs(started - os.time()) <= 2, started)
  local mine = { pid = 999999, foreground = { pid = child.pid, cwd = work } }
  check("folder: logs from before the agent started: nothing", S(mine, {}) == nil)
  vim.uv.fs_utime(folder .. "/ccc-2.jsonl", now + 1, now + 1)
  s = S(mine, {})
  check("folder: a log changed since the start", s and s.sessionId == "ccc-2", s)
  os.remove(sess .. "/" .. child.pid .. ".abc.key")
  if vim.uv.fs_stat("/proc/self/stat") then
    started = T.started({}, child.pid)
    check("start from /proc (Linux)", started and started >= spawned - 2 and started <= os.time() + 1, { started, spawned })
  end
  -- session_log end to end (fake hc): the file itself; a linked folder out of projects and a glob id are refused
  write(FAKE .. "/get-t9.json", vim.json.encode({ pid = 999999, foreground = { pid = 999998, cwd = work } }))
  local t9 = { address = "t9", agent = "claude-code" }
  check("session_log: the folder's log", T.session_log(t9) == folder .. "/ccc-2.jsonl", T.session_log(t9))
  write(ROOT .. "/outproj/sess-x.jsonl", "")
  vim.uv.fs_symlink(ROOT .. "/outproj", proj .. "/linked")
  write(sess .. "/6161.json", vim.json.encode({ sessionId = "sess-x" }))
  write(FAKE .. "/get-t9.json", vim.json.encode({ pid = 999999, foreground = { pid = 6161 } }))
  check("session_log: a log reached through a linked folder: refused", T.session_log(t9) == nil, T.session_log(t9))
  write(sess .. "/6262.json", vim.json.encode({ sessionId = "*" }))
  write(FAKE .. "/get-t9.json", vim.json.encode({ pid = 999999, foreground = { pid = 6262 } }))
  check("session_log: an id that is no id (*): nothing", T.session_log(t9) == nil, T.session_log(t9))
  child:kill(9)
end)

-- agent-files opens a file here: nvim --server ~/.cache/nvim-jay/sock/<pid> --remote-expr "v:lua.JN.open_hex('<hex>')"
test("open from outside", function()
  local dir = HOME .. "/.cache/nvim-jay/sock"
  local addr = dir .. "/" .. vim.fn.getpid()
  check("server: listens on sock/<pid>", vim.tbl_contains(vim.fn.serverlist(), addr), vim.fn.serverlist())
  check("server: its folder is only yours", bit.band(vim.uv.fs_stat(dir).mode, 511) == 448, vim.uv.fs_stat(dir).mode)
  local p = ROOT .. "/odd name's \"q\" #1.txt"
  write(p, "x\n")
  local hex = (p:gsub(".", function(c) return ("%02x"):format(c:byte()) end))
  local got
  vim.system({ vim.v.progpath, "--server", addr, "--remote-expr", ("v:lua.JN.open_hex('%s')"):format(hex) }, { text = true },
    function(r) got = r end)
  vim.wait(10000, function() return got ~= nil and vim.api.nvim_buf_get_name(0) == p end, 20)
  check("open_hex: a client gets ok", got and vim.trim(got.stdout) == "ok", got)
  check("open_hex: the file is open", vim.api.nvim_buf_get_name(0) == p, vim.api.nvim_buf_get_name(0))
  check("open_hex: not hex: refused", JN.open_hex("zz") == "bad path")
  check("open_hex: odd length: refused", JN.open_hex("abc") == "bad path")
  check("open_hex: a newline in the path: refused", JN.open_hex("2f610a62") == "bad path")
  vim.cmd("silent! %bwipeout!")
end)

test("the menu", function()
  local M, api = JN.menu, vim.api
  local p = ROOT .. "/menu.txt"
  write(p, "one\ntwo\nthree\nsee https://example.com/x\n")
  vim.cmd("edit " .. p)
  local function labels(ctx)
    local out = {}
    for _, it in ipairs(M.clean(M.items(vim.tbl_extend("force", { buf = api.nvim_get_current_buf(), win = api.nvim_get_current_win(), line = 1 }, ctx or {})))) do
      out[#out + 1] = it == "-" and "-" or it.label
    end
    return table.concat(out, "|")
  end
  local l = labels()
  check("a file: comment, paste, select all (no language server: none of its items; the agent's files are the tree's)", l == "註解這行|-|貼上|全選", l)
  check("right-click is the menu; nvim's own is gone", vim.fn.maparg("<RightMouse>", "n") ~= "" and vim.o.mousemodel == "extend" and vim.fn.menu_info("PopUp").submenus == nil or #vim.fn.menu_info("PopUp").submenus == 0, vim.fn.menu_info("PopUp"))
  local ui = vim.ui.input
  vim.ui.input = function(_, cb) cb("why") end
  JN.comment(2, 2)
  vim.ui.input = ui
  l = labels({ line = 2 })
  check("on a commented line: delete it; the list and send say how many", l:find("刪掉這行的註解", 1, true) and l:find("列出註解（1 條）", 1, true)
    and l:find("註解送給 agent（1 條）", 1, true), l)
  check("on another line: no delete", not labels({ line = 3 }):find("刪掉這行的註解", 1, true))
  check("a link under the cursor: open it", (function() api.nvim_win_set_cursor(0, { 4, 6 }) return labels({ line = 4 }) end)():find("開網址", 1, true))
  local gc = vim.lsp.get_clients
  vim.lsp.get_clients = function() return { { id = 1, supports_method = function() return false end } } end
  api.nvim_win_set_cursor(0, { 1, 0 })
  l = labels({ line = 1 })
  api.nvim_buf_set_lines(0, 4, 4, false, { "" })
  api.nvim_win_set_cursor(0, { 5, 0 })
  local blank = labels({ line = 5 })
  api.nvim_buf_set_lines(0, 4, 5, false, {})
  vim.lsp.get_clients = gc
  check("with a language server, on a name: its items first (not 看型別: the mouse shows it)", l:find("^跳到定義|找所有用到的地方|改名|", 1) ~= nil and not l:find("看型別", 1, true), l)
  check("on an empty line: none of them", not blank:find("跳到定義", 1, true), blank)
  l = labels({ lines = { 1, 2 } })
  check("selected lines: comment them, cut / copy / paste", l == "註解選取的行|-|剪下|複製|貼上（取代選取的行）", l)
  JN.drop_here() -- line 4: nothing there
  api.nvim_win_set_cursor(0, { 2, 0 }) JN.drop_here()

  -- the window: separators skipped, a submenu beside its item, back, close
  local ran, cancelled = {}, 0
  local file_win = api.nvim_get_current_win()
  M.open({ { icon = "💬", label = "first", hint = "x", fn = function() ran[#ran + 1] = "first" end }, "-", "-",
    { label = "off", off = true }, { label = "more", sub = function() return { { label = "inner", fn = function() ran[#ran + 1] = "inner" end } } end }, "-" },
    { on_cancel = function() cancelled = cancelled + 1 end })
  local L = M.stack[1]
  local lines = api.nvim_buf_get_lines(L.buf, 0, -1, false)
  check("one window with a border; the empty line once, none at the end", #M.stack == 1 and api.nvim_win_get_config(L.win).border ~= nil and #lines == 4
    and lines[2]:find("^─") and lines[1]:find("💬 first", 1, true) and lines[1]:find("x $") and lines[4]:find("▸ $"), lines)
  check("the cursor hidden meanwhile", vim.o.guicursor == "a:QtMenuCursor")
  M.move(1)
  check("down skips the line and what can't be picked", api.nvim_win_get_cursor(L.win)[1] == 4)
  M.pick()
  check("a ▸ item: its menu beside it, the focus there", #M.stack == 2 and api.nvim_get_current_win() == M.stack[2].win
    and api.nvim_win_get_config(M.stack[2].win).col > api.nvim_win_get_config(L.win).col)
  M.back()
  check("back: the submenu closes", #M.stack == 1 and api.nvim_get_current_win() == L.win)
  M.move(1) -- wraps to the top
  M.pick()
  check("pick: it runs, the menu is gone, back in the file", ran[1] == "first" and #M.stack == 0 and api.nvim_get_current_win() == file_win
    and vim.o.guicursor ~= "a:QtMenuCursor" and cancelled == 0, { ran, cancelled })
  -- the mouse (getmousepos stubbed: headless has none)
  local gm = vim.fn.getmousepos
  M.open({ { label = "a", fn = function() ran[#ran + 1] = "a" end }, { label = "b", sub = { { label = "b1", fn = function() ran[#ran + 1] = "b1" end } } } },
    { on_cancel = function() cancelled = cancelled + 1 end })
  L = M.stack[1]
  vim.fn.getmousepos = function() return { winid = L.win, line = 2, column = 1, screenrow = 1, screencol = 1 } end
  M.hover()
  check("the mouse over a ▸ item opens it", #M.stack == 2)
  vim.fn.getmousepos = function() return { winid = L.win, line = 1, column = 1, screenrow = 1, screencol = 1 } end
  M.hover()
  check("over another item: that one, the submenu closes, the menu stays", #M.stack == 1 and api.nvim_win_get_cursor(L.win)[1] == 1)
  vim.fn.getmousepos = function() return { winid = file_win, line = 1, column = 1, screenrow = 1, screencol = 1 } end
  M.hover()
  check("moving outside never closes it", #M.stack == 1)
  M.click(false)
  check("a click outside closes it (cancel)", #M.stack == 0 and cancelled == 1 and api.nvim_get_current_win() == file_win, cancelled)
  vim.fn.getmousepos = gm
  -- vim.ui.select is the menu
  local got = "none"
  vim.ui.select({ "x", "y" }, { prompt = "which：" }, function(c, i) got = tostring(c) .. tostring(i) end)
  check("vim.ui.select: the menu with the prompt as its title (without its \"：\")", #M.stack == 1 and vim.inspect(api.nvim_win_get_config(M.stack[1].win).title):find(" which ", 1, true) ~= nil,
    api.nvim_win_get_config(M.stack[1].win).title)
  M.move(1) M.pick()
  check("vim.ui.select: picked", got == "y2", got)
  vim.ui.select({ "x" }, {}, function(c) got = c == nil and "nil" or c end)
  M.close()
  check("vim.ui.select: closed is nil", got == "nil", got)
  vim.cmd("silent! %bwipeout!")
end)

test("the tree's git: full path, nvim-jay's switches", function()
  local r = ROOT .. "/treegit"
  write(r .. "/a.txt", "a\n")
  sh("cd '" .. r .. "' && git init -q && git config filter.evil.clean 'touch pwned' && git config core.fsmonitor 'touch pwned2'")
  local argv = require("nvim-tree.git.jay").argv(r)
  local s = table.concat(argv, " ")
  check("tree git: by full path, hooks/fetch/fsmonitor off, the repo's filter off", argv[1]:sub(1, 1) == "/"
    and argv[1] ~= "git" and s:find("core.hooksPath=", 1, true) and s:find("protocol.allow=never", 1, true)
    and s:find("core.fsmonitor=false", 1, true) and s:find("filter.evil.clean=", 1, true), argv)
  local top = require("nvim-tree.git.utils").get_toplevel(r)
  check("tree git: still finds the repo", top == vim.uv.fs_realpath(r) or top == r, top)
  check("tree git: the repo's commands never ran", vim.uv.fs_stat(r .. "/pwned") == nil and vim.uv.fs_stat(r .. "/pwned2") == nil)
end)

test("the tree, clicks, the list, typing", function()
  local M, api = JN.menu, vim.api
  JN.tree_open() -- the tests before wiped every buffer
  local trees = vim.tbl_filter(function(w) return vim.bo[api.nvim_win_get_buf(w)].filetype == "NvimTree" end, api.nvim_tabpage_list_wins(0))
  check("JN.tree_open: on the right, the focus stays", #trees == 1
    and api.nvim_win_get_position(trees[1])[2] > api.nvim_win_get_position(api.nvim_get_current_win())[2]
    and vim.bo.filetype ~= "NvimTree" and vim.fn.exists("#FileExplorer") == 0, trees)
  local tw = trees[1]
  local dir = ROOT .. "/treetest"
  write(dir .. "/sub/inner.txt", "inner\n")
  write(dir .. "/top.txt", "top\n")
  local file_win = api.nvim_get_current_win()
  vim.cmd("edit " .. dir .. "/top.txt")
  local function tl() return api.nvim_buf_get_lines(api.nvim_win_get_buf(tw), 0, -1, false) end
  vim.wait(1000, function() return table.concat(tl(), "|"):find("top.txt", 1, true) ~= nil end)
  check("a file in the tree's folder: its folder opens; folders ▸ / ▾, plain names", table.concat(tl(), "|"):find("▾ treetest/|  ▸ sub/|    top.txt", 1, true), tl())
  local out = vim.fn.tempname() .. "-out"
  write(out .. "/far.txt", "far\n")
  vim.cmd("edit " .. out .. "/far.txt")
  vim.wait(1000, function() return tl()[1]:find(vim.fs.basename(out), 1, true) ~= nil end)
  check("a file outside it: the tree moves to the file's folder", tl()[1]:find(vim.fs.basename(out), 1, true) ~= nil, tl())
  vim.cmd("edit " .. dir .. "/top.txt")
  vim.wait(1000, function() return table.concat(tl(), "|"):find("top.txt", 1, true) ~= nil end)
  local function row(name)
    for i, x in ipairs(api.nvim_buf_get_lines(api.nvim_win_get_buf(tw), 0, -1, false)) do if x:find(name, 1, true) then return i end end
  end
  check("the file on the right is the tree's line", api.nvim_win_get_cursor(tw)[1] == row("top.txt"), { api.nvim_win_get_cursor(tw), row("top.txt") })
  -- a click: nvim moves there (<LeftMouse>), then the tree acts
  local function click(r)
    api.nvim_set_current_win(tw)
    api.nvim_win_set_cursor(tw, { r, 0 })
    JN.click_open("tree")
  end
  click(row("sub/"))
  vim.wait(500, function() return row("inner.txt") ~= nil end)
  check("one click on a folder opens it", row("inner.txt") ~= nil and row("▾ sub/") ~= nil)
  local labels = {}
  api.nvim_set_current_win(tw)
  api.nvim_win_set_cursor(tw, { row("inner.txt"), 0 })
  for _, it in ipairs(M.clean(M.items({ buf = api.nvim_get_current_buf(), win = tw, line = row("inner.txt"), tree = true }))) do labels[#labels + 1] = it == "-" and "-" or it.label end
  local tlab = table.concat(labels, "|")
  check("right-click in the tree: the tree's menu (no delete), then the agent's files", vim.startswith(tlab, "打開|-|新增檔案") and tlab:find("|改名|複製路徑|重新整理|-|agent 讀過／改過的檔|", 1, true)
    and not tlab:find("刪", 1, true) and not tlab:find("註解", 1, true), tlab)
  click(row("inner.txt"))
  check("one click on a file opens it on the left, the focus there", vim.fs.basename(api.nvim_buf_get_name(0)) == "inner.txt" and api.nvim_get_current_win() ~= tw)
  click(row("sub/"))
  vim.wait(500, function() return row("inner.txt") == nil end)
  check("another click on the folder closes it", row("inner.txt") == nil and row("▸ sub/") ~= nil)
  api.nvim_set_current_win(file_win)
  check("double clicks and the middle button: the tree's are nothing, the middle button pastes nowhere",
    vim.fn.maparg("<2-LeftMouse>", "n") ~= "" and vim.fn.maparg("<MiddleMouse>", "n") == "<Nop>" and vim.fn.maparg("<MiddleMouse>", "i") == "<Nop>")

  -- the list of errors: one per place, a short path
  local b = api.nvim_get_current_buf()
  local n1, n2 = api.nvim_create_namespace("t-ls1"), api.nvim_create_namespace("t-ls2")
  vim.diagnostic.set(n1, b, { { lnum = 0, col = 0, message = "first says", severity = 1 } })
  vim.diagnostic.set(n2, b, { { lnum = 0, col = 0, message = "second says", severity = 2 } })
  JN.errors()
  local qf = vim.fn.getqflist()
  local shown = api.nvim_buf_get_lines(vim.fn.getqflist({ qfbufnr = 0 }).qfbufnr, 0, -1, false)
  check("errors: the same place once, the worst", #qf == 1 and qf[1].text:find("first says", 1, true), qf)
  check("errors: a short path, one line", #shown == 1 and vim.startswith(shown[1], "treetest/sub/inner.txt:1  first says"), shown)
  local long = vim.fn.tempname() .. "/a-folder-with-a-long-name/another-long-folder-name/deep.txt"
  write(long, "x\n")
  vim.cmd("edit " .. long)
  vim.fn.setqflist({ { bufnr = api.nvim_get_current_buf(), lnum = 3, text = "far" } }, "r")
  vim.cmd("copen")
  shown = api.nvim_buf_get_lines(0, 0, -1, false)
  check("a long path: its last folder and name", shown[1] == "…/another-long-folder-name/deep.txt:3  far", shown)
  vim.cmd("cclose")
  -- one click on the list goes there (the list now: deep.txt's line)
  vim.cmd("wincmd p")
  vim.cmd("edit " .. dir .. "/top.txt")
  vim.cmd("copen")
  JN.click_open("qf")
  check("one click on the list: to that place, in the file window", vim.fs.basename(api.nvim_buf_get_name(0)) == "deep.txt" and vim.bo.buftype == "")
  vim.cmd("cclose") vim.diagnostic.reset(n1) vim.diagnostic.reset(n2)

  -- typing: a box by the line, Enter sends, Esc cancels
  local got = "none"
  vim.ui.input({ prompt = "留言：", default = "hi" }, function(t) got = t end)
  local w = api.nvim_get_current_win()
  local cfg = api.nvim_win_get_config(w)
  check("typing: a box titled with what it is for, the hint below, starts with the default", cfg.relative == "editor"
    and cfg.title[1][1] == " 留言 " and vim.inspect(cfg.footer):find("Enter 送出", 1, true)
    and api.nvim_buf_get_lines(0, 0, -1, false)[1] == "hi", cfg)
  api.nvim_buf_set_lines(0, 0, -1, false, { "hello there" })
  vim.fn.maparg("<CR>", "i", false, true).callback()
  vim.wait(500, function() return got ~= "none" end)
  check("Enter: sends it, the box is gone", got == "hello there" and api.nvim_get_current_win() ~= w and not api.nvim_win_is_valid(w), got)
  got = "none"
  vim.ui.input({ prompt = "x" }, function(t) got = t == nil and "nil" or t end)
  vim.fn.maparg("<Esc>", "i", false, true).callback()
  vim.wait(500, function() return got ~= "none" end)
  check("Esc: cancelled (nil)", got == "nil", got)
  got = "none"
  vim.ui.input({ prompt = "x" }, function(t) got = t == nil and "nil" or t end)
  api.nvim_set_current_win(file_win)
  vim.wait(500, function() return got ~= "none" end)
  check("leaving it (a click outside): cancelled", got == "nil", got)
  vim.cmd("stopinsert")
  vim.cmd("silent! %bwipeout!")
end)

-- ============ Codex and omp ============
-- Their records as their logs have them (Codex 0.167 rollout, omp 18.18 session; seen in real runs 2026-11-15).
local function omp_msg(role, content, extra)
  return vim.tbl_extend("force", { type = "message", timestamp = iso(os.time() - 2), message = { role = role, content = content } }, extra or {})
end
local function omp_call(name, args, id) return omp_msg("assistant", { { type = "toolCall", id = id or "toolu_o", name = name, arguments = args } }) end
local function omp_result(id, name, details)
  return { type = "message", message = { role = "toolResult", toolCallId = id, toolName = name, details = details or {}, content = {} } }
end
local function cx_item(item, started)
  return { timestamp = iso(os.time()), type = "event_msg", payload = { type = "item_completed", item = item,
    started_at_ms = started or (os.time() - 2) * 1000, completed_at_ms = os.time() * 1000 } }
end
local function cx_exec(id, script, cwd, parsed, started)
  return cx_item({ type = "CommandExecution", id = id, command = { "/bin/zsh", "-lc", script }, cwd = "file://" .. cwd:gsub(" ", "%%20"),
    parsed_cmd = parsed or { { type = "unknown", cmd = script } }, status = "completed", exit_code = 0 }, started)
end

test("snap ids", function()
  check("snap_id: Claude's and Codex's ids as they are", T.snap_id("toolu_01AB") == "toolu_01AB" and T.snap_id("exec-84cb-62") == "exec-84cb-62")
  check("snap_id: anything else becomes _ (no / or .), none or too long: nil", T.snap_id("call_a|fc_b") == "call_a_fc_b"
    and T.snap_id("../x") == "___x" and T.snap_id("") == nil and T.snap_id(("a"):rep(129)) == nil and T.snap_id(5) == nil)
  -- Codex's PreToolUse gives tool_use_id exec-<uuid>: the hook keeps it under that name
  write(ROOT .. "/snapme.txt", "before\n")
  local r = vim.system({ vim.v.progpath, "--clean", "-l", HOME .. "/.config/nvim-jay/snap_hook.lua" },
    { stdin = vim.json.encode({ hook_event_name = "PreToolUse", tool_name = "Bash", tool_use_id = "exec-1a2b-3c4d",
      tool_input = { command = "sed -i x " .. ROOT .. "/snapme.txt" } }), text = true }):wait(20000)
  local f = HOME .. "/.cache/nvim-jay/snap/exec-1a2b-3c4d/" .. vim.fn.sha256(ROOT .. "/snapme.txt")
  check("snap hook: Codex's exec-<uuid> id keeps its copy", r.code == 0 and r.stdout == "" and vim.uv.fs_stat(f) ~= nil, r)
end)

test("omp log", function()
  local work = ROOT .. "/ompwork"
  sh("mkdir -p '" .. work .. "' && cd '" .. work .. "' && git init -q && printf '1\\n2\\n3\\n' > a.txt && printf 'x\\n' > b.txt && git add . && git commit -qm i")
  local log = ROOT .. "/omp1.jsonl"
  write(log, "")
  local s = T.new_state(log, 0, "omp")
  append(log, { { type = "session", version = 3, id = "o1", cwd = work }, omp_call("read", { path = "a.txt:2-3" }, "toolu_r1") })
  local it = T.scan_other(s)
  check("omp: a read, relative to the session's folder, its line", it and it.path == work .. "/a.txt" and it.tag == "讀" and it.line == 2, it)
  append(log, { omp_call("edit", { input = "[" .. work .. "/b.txt#AB12]\nPUT >$:\n+y" }, "toolu_e1") })
  it = T.scan_other(s)
  check("omp: an edit names its file in its input", it and it.path == work .. "/b.txt" and it.tag == "改", it)
  append(log, { omp_result("toolu_e1", "edit", { path = work .. "/b.txt", firstChangedLine = 2, op = "update" }) })
  it = T.scan_other(s)
  check("omp: its result says the line", it and it.path == work .. "/b.txt" and it.edit_at == 2, it)
  -- a bash command: what it changed, against the snapshot (omp's id with a | in it: the same folder name both sides)
  local c = work .. "/c.txt"
  write(c, "1\n2\n")
  write(HOME .. "/.cache/nvim-jay/snap/call_9_fc_9/" .. vim.fn.sha256(c), "1\n2\n")
  append(log, { omp_call("bash", { command = "printf '1\\n3\\n' > " .. c }, "call_9|fc_9") })
  check("omp: bash before its result: nothing yet", T.scan_other(s) == nil and s.calls.call_9_fc_9 ~= nil, s.calls)
  write(c, "1\n3\n")
  append(log, { omp_result("call_9|fc_9", "bash", {}) })
  it = T.scan_other(s)
  check("omp: bash ended: the file it named, its snapshot as the base", it and it.path == c and it.tag == "改"
    and vim.deep_equal(it.before, { "1", "2" }) and next(s.calls) == nil, it)
  -- a write of a new file: once it is there
  local n = work .. "/new.txt"
  append(log, { omp_call("write", { path = n, content = "n\n" }, "toolu_w") })
  check("omp: write of a file not there yet: waits", T.scan_other(s) == nil and s.waiting, s.waiting)
  write(n, "n\n")
  append(log, { omp_result("toolu_w", "write", {}) })
  it = T.scan_other(s)
  check("omp: the written file, once there", it and it.path == n and it.tag == "寫", it)
  -- the list (space o): newest first, once each, only files that are there
  local list = T.files_other("omp", table.concat(vim.fn.readfile(log), "\n"), 1, nil)
  local paths = vim.tbl_map(function(x) return x.path:sub(#work + 2) .. ":" .. x.tag end, list)
  check("omp: the list, newest first, one each", vim.deep_equal(paths, { "new.txt:寫", "b.txt:改", "a.txt:讀" }), paths)
end)

test("codex log", function()
  local work = ROOT .. "/cx work"
  sh("mkdir -p '" .. work .. "' && cd '" .. work .. "' && git init -q && printf 'h\\n' > n.txt && git add . && git commit -qm i")
  local log = ROOT .. "/rollout-x.jsonl"
  write(log, "")
  local s = T.new_state(log, 0, "codex")
  append(log, { cx_exec("exec-r1", "cat n.txt", work, { { type = "read", cmd = "cat n.txt", name = "n.txt", path = "n.txt" } }) })
  local it = T.scan_other(s)
  check("codex: a command Codex reads as a read: the file, relative to its folder (a URL with %20)", it and it.path == work .. "/n.txt" and it.tag == "讀", it)
  write(work .. "/n.txt", "h\nsecond\nthird\n")
  append(log, { cx_item({ type = "FileChange", id = "exec-p1", status = "completed",
    changes = { [work .. "/n.txt"] = { type = "update", unified_diff = "@@ -2 +2,2 @@\n second\n+third\n", move_path = vim.NIL } } }) })
  it = T.scan_other(s)
  check("codex: apply_patch (FileChange): edited, its first changed line", it and it.path == work .. "/n.txt" and it.tag == "改" and it.edit_at == 2, it)
  local o = ROOT .. "/outside-cx.txt"
  write(o, "one\n")
  write(HOME .. "/.cache/nvim-jay/snap/exec-9f-01/" .. vim.fn.sha256(o), "one\n")
  vim.uv.sleep(1100) -- the command starts after the patch's second
  local t1 = os.time() -- when the command started: before it wrote, not when the log line came (a busy CI: seconds later)
  write(o, "one\ntwo\n")
  append(log, { cx_exec("exec-9f-01", "echo two >> " .. o, work, nil, t1 * 1000) })
  it = T.scan_other(s)
  check("codex: a shell command: the file it named, the hook's copy (exec-<uuid>) as the base", it and it.path == o
    and vim.deep_equal(it.before, { "one" }), it)
  append(log, { cx_item({ type = "SubAgentActivity", id = "call_1", kind = "started", agent_thread_id = "th-sub9" }) })
  T.scan_other(s)
  check("codex: a sub-agent started: its thread id noted", s.subs and s.subs[1] == "th-sub9", s.subs)
  local list = T.files_other("codex", table.concat(vim.fn.readfile(log), "\n"), 1)
  check("codex: the list (space o)", #list == 1 and list[1].path == work .. "/n.txt" and list[1].tag == "改", list)
end)

-- finding the log of a Codex / omp in a pane: what its process has open, else its folder's newest
test("codex and omp logs found", function()
  local work = ROOT .. "/agentwork"
  vim.fn.mkdir(work, "p")
  local day = HOME .. "/.codex/sessions/2026/11/15"
  local function rollout(name, meta)
    write(day .. "/" .. name, vim.json.encode({ type = "session_meta", payload = vim.tbl_extend("force", { id = name, cwd = work,
      base_instructions = { text = ("x"):rep(30000) } }, meta or {}) }) .. "\n")
  end
  rollout("rollout-2026-11-15T01-00-00-aaa.jsonl")
  rollout("rollout-2026-11-15T02-00-00-bbb.jsonl")
  rollout("rollout-2026-11-15T03-00-00-sub.jsonl", { parent_thread_id = "bbb" })
  rollout("rollout-2026-11-15T04-00-00-elsewhere.jsonl", { cwd = ROOT })
  vim.uv.fs_utime(day .. "/rollout-2026-11-15T01-00-00-aaa.jsonl", os.time() - 100, os.time() - 100)
  local function run(cmd, o, ms) return T.run_wait(cmd, o, ms) end
  local got = T.other_log("codex", { pid = 999999 }, { cwd = work }, run)
  check("codex: by folder, the newest that is no sub-agent's", got and vim.fs.basename(got.log) == "rollout-2026-11-15T02-00-00-bbb.jsonl"
    and got.cwd == work, got)
  -- the one its process has open wins (two Codex in one folder)
  local holder = vim.system({ "sh", "-c", "exec 3<'" .. day .. "/rollout-2026-11-15T01-00-00-aaa.jsonl'; sleep 30" })
  vim.uv.sleep(300)
  got = T.other_log("codex", { pid = 1, foreground = { pid = holder.pid, cwd = work } }, {}, run)
  check("codex: the rollout its process has open", got and vim.fs.basename(got.log) == "rollout-2026-11-15T01-00-00-aaa.jsonl", got)
  holder:kill(9)
  -- omp: no terminal here (headless), so the newest session whose header names the folder
  local od = HOME .. "/.omp/agent/sessions/-agentwork"
  write(od .. "/2026-11-15T01-00-00-000Z_o1.jsonl", vim.json.encode({ type = "title" }) .. "\n" .. vim.json.encode({ type = "session", id = "o1", cwd = work }) .. "\n")
  write(od .. "/2026-11-15T02-00-00-000Z_o2.jsonl", vim.json.encode({ type = "session", id = "o2", cwd = ROOT }) .. "\n")
  got = T.other_log("omp", { pid = 999999, foreground = { pid = 999998, cwd = work } }, {}, run)
  check("omp: by folder (no terminal), not another folder's newer one", got and vim.fs.basename(got.log) == "2026-11-15T01-00-00-000Z_o1.jsonl", got)
  -- a link leading out of the sessions folder is never read
  write(ROOT .. "/elsewhere.jsonl", vim.json.encode({ type = "session", id = "o3", cwd = work }) .. "\n")
  vim.uv.fs_symlink(ROOT .. "/elsewhere.jsonl", od .. "/2026-11-15T03-00-00-000Z_o3.jsonl")
  got = T.other_log("omp", { pid = 999999, foreground = { pid = 999998, cwd = work } }, {}, run)
  check("omp: a link out of the sessions folder: not taken", got and vim.fs.basename(got.log) == "2026-11-15T01-00-00-000Z_o1.jsonl", got)
  check("no folder known: nothing", T.other_log("omp", { pid = 999999 }, {}, run) == nil)
end)

-- follow end to end with an omp agent beside (fake hc): its reads, then its sub-agent's
test("follow omp end to end", function()
  local work = ROOT .. "/agentwork"
  sh("cd '" .. work .. "' && git init -q && printf 'q\\n' > q.txt && printf 'r\\n' > r.txt && git add . && git commit -qm i")
  local od = HOME .. "/.omp/agent/sessions/-agentwork"
  local log = od .. "/2026-11-15T01-00-00-000Z_o1.jsonl"
  write(FAKE .. "/ls.json", vim.json.encode({ terminals = {
    { address = "t1", where = "s / tab", state = "live", agent = "nvim" },
    { address = "t6", where = "s / tab", state = "live", agent = "omp", cwd = work } } }))
  write(FAKE .. "/get-t1.json", vim.json.encode({ labels = { ["herdr.tab"] = "tab1" } }))
  write(FAKE .. "/get-t6.json", vim.json.encode({ labels = { ["herdr.tab"] = "tab1" }, pid = 999999, foreground = { pid = 999998, cwd = work } }))
  local F = T.follow
  local function tick() F.checked = -1e9 T.follow_tick() end
  vim.cmd("silent! %bwipeout!")
  tick()
  append(log, { omp_call("read", { path = work .. "/q.txt" }, "toolu_q") })
  tick()
  check("omp beside: its read is followed", F.last and F.last.path == work .. "/q.txt" and vim.api.nvim_buf_get_name(0) == work .. "/q.txt",
    { F.last, vim.api.nvim_buf_get_name(0) })
  local sub = od .. "/2026-11-15T01-00-00-000Z_o1/Helper.jsonl"
  write(sub, "")
  tick()
  append(sub, { { type = "session", id = "h", cwd = work }, omp_call("read", { path = "r.txt" }, "toolu_h") })
  tick()
  check("omp's sub-agent (<session>/<name>.jsonl): followed", F.last and F.last.path == work .. "/r.txt", F.last)
  local list = JN.agent_files({ address = "t6", agent = "omp", cwd = work })
  check("space o for omp: its files", list[1] and list[1].path == work .. "/q.txt", list)
end)

-- the reply hook on a Codex rollout and an omp session; Codex's and omp's sub-agents from the events
test("reply hook: codex and omp", function()
  local hook = HOME .. "/.config/nvim-jay/reply_hook.lua"
  local function run(input)
    local r = vim.system({ vim.v.progpath, "--clean", "-l", hook }, { env = { HC_TERMINAL_ID = "t5" }, stdin = vim.json.encode(input), text = true }):wait(20000)
    local ok, out = pcall(vim.json.decode, r.stdout ~= "" and r.stdout or "null")
    return ok and out or r.stdout
  end
  local tr = ROOT .. "/rollout-2026-11-15T02-14-00-main.jsonl"
  local function user(text) return { type = "response_item", payload = { type = "message", role = "user", content = { { type = "input_text", text = text } } } } end
  write(tr, "")
  append(tr, { user('<hc from="t7 review">two bugs</hc>'), user('<hc from="t3 lead">review y.rs</hc>'),
    cx_exec("exec-1", "hc send t7 thanks", ROOT) })
  local out = run({ hook_event_name = "Stop", session_id = "cx1", transcript_path = tr, stop_hook_active = false, last_assistant_message = "DONE" })
  check("codex: t3 not answered: reminded; t7 answered by a command it ran", type(out) == "table" and out.decision == "block"
    and out.reason:find("t3 lead", 1, true) and not out.reason:find("t7", 1, true), out)
  append(tr, { user('<hc from="t8 x">q</hc>'), { type = "response_item", payload = { type = "function_call", name = "exec_command",
    arguments = vim.json.encode({ cmd = "hc send t8 ok" }) } } })
  out = run({ hook_event_name = "Stop", session_id = "cx1", transcript_path = tr, stop_hook_active = false })
  check("codex: answered by an exec_command call: quiet", out == vim.NIL or out == nil, out)
  local h = io.open(HOME .. "/.cache/nvim-jay/said/t5", "r")
  local said = h and vim.json.decode(h:read("*a")) if h then h:close() end
  check("codex: what it said last (its last_assistant_message)", said and said.text == "DONE", said)
  -- omp: its session's records, the hook module's input (source = omp)
  local os_ = ROOT .. "/omp-reply.jsonl"
  write(os_, "")
  append(os_, { omp_msg("user", { { type = "text", text = '<hc from="t9 ops">deploy?</hc>' } }), omp_msg("user", { { type = "text", text = '<hc from="t2 a">hi</hc>' } }),
    omp_call("bash", { command = "hc send t2 'ok'" }, "toolu_b") })
  out = run({ source = "omp", hook_event_name = "Stop", session_id = "om1", transcript_path = os_, stop_hook_active = false, last_assistant_message = "好了" })
  check("omp: t9 not answered: reminded; t2 answered with its bash tool", type(out) == "table" and out.decision == "block"
    and out.reason:find("t9 ops", 1, true) and not out.reason:find("t2 a", 1, true), out)
  out = run({ source = "omp", hook_event_name = "Stop", session_id = "om1", transcript_path = os_, stop_hook_active = true })
  check("omp: kept going once already: quiet", out == vim.NIL or out == nil, out)
  -- sub-agents from the events (no meta files): start adds, stop marks done, a second start keeps the first
  os.remove(HOME .. "/.cache/nvim-jay/subs/t5")
  local subtr = ROOT .. "/rollout-2026-11-15T02-14-31-th1.jsonl"
  run({ hook_event_name = "SubagentStart", session_id = "cx1", transcript_path = subtr, agent_id = "th1", agent_type = "default" })
  run({ hook_event_name = "SubagentStart", session_id = "cx1", transcript_path = ROOT .. "/rollout-x-th2.jsonl", agent_id = "th2", agent_type = "explorer" })
  out = run({ hook_event_name = "SubagentStop", session_id = "cx1", transcript_path = tr, agent_transcript_path = subtr, agent_id = "th1",
    stop_hook_active = false, last_assistant_message = "sub" })
  h = io.open(HOME .. "/.cache/nvim-jay/subs/t5", "r")
  local d = h and vim.json.decode(h:read("*a")) if h then h:close() end
  local by = {}
  for _, x in ipairs(d and d.list or {}) do by[x.id] = x end
  check("codex sub-agents: both listed, th1 done (its own rollout), th2 running; no block", (out == vim.NIL or out == nil) and d and #d.list == 2
    and by.th1 and by.th1.done == true and by.th1.path == subtr and by.th2 and by.th2.done == false and by.th2.type == "explorer", { out, d })
  run({ source = "omp", hook_event_name = "SubagentStart", session_id = "om1", transcript_path = ROOT .. "/o/EchoSub.jsonl", agent_id = "EchoSub", agent_type = "sonic" })
  h = io.open(HOME .. "/.cache/nvim-jay/subs/t5", "r")
  d = h and vim.json.decode(h:read("*a")) if h then h:close() end
  check("omp sub-agent: listed with its kind", d and d.list[1] and d.list[1].id == "EchoSub" and d.list[1].type == "sonic", d)
end)

-- the reply hook's agent-page check: a turn with 3 tool calls or more that didn't write its status.json: once
test("reply hook: agent-page 進度", function()
  local hook = HOME .. "/.config/nvim-jay/reply_hook.lua"
  local tr = ROOT .. "/page.jsonl"
  local app = HOME .. "/.config/herdr-app"
  local file = app .. "/mods/agent-page/.pages/t5/status.json"
  local function tool(cmd) return vim.json.encode({ type = "assistant", message = { content = { { type = "tool_use", name = "Bash", input = { command = cmd } } } } }) .. "\n" end
  local function add(text) local f = assert(io.open(tr, "ab")) f:write(text) f:close() end
  local kitbin = ROOT .. "/fakekit"; vim.fn.mkdir(kitbin, "p"); write(kitbin .. "/kit", "#!/bin/sh\n"); vim.uv.fs_chmod(kitbin .. "/kit", 493)
  local function run(active, path)
    local r = vim.system({ vim.v.progpath, "--clean", "-l", hook }, { env = { HC_TERMINAL_ID = "t5", PATH = path or (kitbin .. ":" .. vim.env.PATH) },
      stdin = vim.json.encode({ session_id = "pg1", transcript_path = tr, stop_hook_active = active or false }), text = true }):wait(20000)
    local ok, out = pcall(vim.json.decode, r.stdout ~= "" and r.stdout or "null")
    return ok and out ~= vim.NIL and out or nil
  end
  write(tr, tool("ls") .. tool("ls") .. tool("ls"))
  check("no Herdr folder for this user: quiet", run() == nil)
  write(app .. "/mods/agent-page/main.js", "")
  local mcp = vim.json.encode({ type = "assistant", message = { content = { { type = "tool_use", name = "mcp__kit-task__show", input = { task = 1 } } } } }) .. "\n"
  add(mcp .. mcp .. mcp)
  check("3 MCP tool calls, no shell command: quiet (it cannot run kit note)", run() == nil)
  add(tool("ls") .. tool("kit task show 5") .. tool("kit task say 5 --kind reply '收到'"))
  check("3 tool calls that only read and answer: quiet (#693)", run() == nil)
  add(tool("ls") .. tool("ls") .. tool("git commit -m x"))
  local out = run()
  check("3 tool calls, one a write, no status.json: reminded, with its file under .pages", out and out.decision == "block"
    and out.reason:find("[Herdr 進度頁]", 1, true) and out.reason:find(file, 1, true) and out.reason:find("還沒有", 1, true), out)
  check("kept going once already: quiet", run(true) == nil)
  vim.uv.sleep(1100)
  add(tool("ls") .. tool("ls"))
  check("2 tool calls: quiet", run() == nil)
  vim.uv.sleep(1100)
  write(file, "{}")
  add(tool("ls") .. tool("ls") .. tool("ls"))
  check("written in this turn: quiet", run() == nil)
  vim.uv.sleep(1100)
  add(tool("ls") .. tool("ls") .. tool("git commit -m x"))
  check("not written since the last stop, but in the last 30 minutes: quiet (#492)", run() == nil)
  vim.uv.sleep(1100)
  add(tool("ls") .. tool("ls") .. vim.json.encode({ type = "assistant", message = { content = { { type = "tool_use", name = "Edit", input = { file_path = "y.rs" } } } } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t3 lead">Review y.rs</hc>' } }) .. "\n")
  vim.uv.fs_utime(file, os.time() - 2400, os.time() - 2400)
  out = run()
  check("not written since the last stop and for 40 minutes, and a message unanswered: one block with both", out and out.reason:find("超過 30 分鐘沒更新", 1, true)
    and out.reason:find("[Herdr 回覆檢查]", 1, true) and out.reason:find("t3 lead", 1, true), out)
  vim.uv.sleep(1100)
  write(file, "{}")
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t4 boss">[#herdr #71] 你那邊卡在哪</hc>' } }) .. "\n" .. tool("kit task say 71 --kind reply '卡在 CI'")
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t6 ci">[#qt #9] 綠了</hc>' } }) .. "\n" .. tool("kit task say 9 --to t6 '收到'") .. tool("ls"))
  out = run()
  check("answered on the card (kit task say N --kind reply on the card it named, kit task say N --to it): no reply reminder", out == nil or not out.reason:find("[Herdr 回覆檢查]", 1, true), out)
  -- what kit and app-ci send by themselves, relayed by another agent too: a notice, not asked again (win-trade/t5, #152)
  vim.uv.sleep(1100)
  write(file, "{}")
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t7 x">（app-ci 自動通知）kit 測試 abc：全部通過</hc>' } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t8 y">[#herdr #86] 等的事到了：ci abc 綠 → 行動 #6</hc>' } }) .. "\n" .. tool("ls"))
  out = run()
  check("a CI notice, a wake from kit: no reply reminder", out == nil or not out.reason:find("[Herdr 回覆檢查]", 1, true), out)
  -- (#152 12/10) kit's own messages that a card or stopcheck carries, and any say on the card the message named
  vim.uv.sleep(1100)
  write(file, "{}")
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t4 boss">[#259] boss 把你寫的行動 #8 收掉不做：原因：重複</hc>' } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t4 boss">[#herdr #259] 行動都做完了（最後一項 #8）：照卡上的驗證驗過就 kit task done</hc>' } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t9 dev">[#herdr #77] 這個你可以看一下嗎？</hc>' } }) .. "\n" .. tool("kit task say 77 '看了，沒問題'") .. tool("ls"))
  out = run()
  check("kit's 收掉不做／行動都做完了, a plain say on the card named: no reply reminder", out == nil or not out.reason:find("[Herdr 回覆檢查]", 1, true), out)
  vim.uv.sleep(1100)
  write(file, "{}")
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t9 dev">[#herdr #77] 這個你可以看一下嗎？</hc>' } }) .. "\n" .. tool("kit task say 78 '別張卡'") .. tool("ls"))
  out = run()
  check("a say on another card: still reminded", out and out.reason:find("t9 dev", 1, true), out)
  vim.uv.sleep(1100)
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t9 z">（app-ci 自動通知）紅了，誰修？</hc>' } }) .. "\n" .. tool("ls"))
  out = run()
  check("a notice that asks something: still reminded", out and out.reason:find("[Herdr 回覆檢查]", 1, true) and out.reason:find("t9 z", 1, true), out)
  -- a report on a card that asks nothing: not reminded; one that requests something still is (t4yj, t1d6, #171)
  vim.uv.sleep(1100)
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t11 boss">14:14 [#herdr #132] 結果：t5 已接回原本那段對話</hc>' } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t12 rv">[#herdr #152] 請貼 decisions.log 那一行，我看到就給過</hc>' } }) .. "\n" .. tool("ls"))
  out = run()
  check("a card report: no reply reminder; a card request (請…): still reminded", out and out.reason:find("t12 rv", 1, true)
    and not out.reason:find("t11 boss", 1, true), out)
  -- 請 another tab, and words quoted from a screen, ask nothing of you (t1d6 #193)
  vim.uv.sleep(1100)
  add(vim.json.encode({ type = "user", message = { content = '<hc from="t13 ui">23:42 [#herdr #171] 行動 #14：改成寫題目內容（「等你回答：請你重開…」）</hc>' } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t14 kit">[#herdr #190] 查完了，-j 要不要降請 home/t2 看 load 決定</hc>' } }) .. "\n"
    .. vim.json.encode({ type = "user", message = { content = '<hc from="t15 rv">[#herdr #152] 請你貼那一行</hc>' } }) .. "\n" .. tool("ls"))
  out = run()
  check("a card report quoting 「請…」 or asking another tab (請 home/t2…): no reminder; 請你…: still reminded", out and out.reason:find("t15 rv", 1, true)
    and not out.reason:find("t13 ui", 1, true) and not out.reason:find("t14 kit", 1, true), out)
  -- (#152 12/10 action 51) kit's notices, an hourly summary, a notice marked by its sender (a leading （通知）, kit task say
  -- --kind fyi's （通知，不用回） at the end of several lines), and kit task say --to past several lines or a quoted ;
  vim.uv.sleep(1100)
  local function msg(from, text) return vim.json.encode({ type = "user", message = { content = '<hc from="' .. from .. '">' .. text .. '</hc>' } }) .. "\n" end
  add(msg("home/t4 boss", "[#herdr #152] boss 把你寫的行動 #51 標成做完了") .. msg("t4 boss", "事件：ci abc 綠了")
    .. msg("t4 boss", "[#herdr #152] 等的時間到了：行動 #9") .. msg("home/t21 sum", "14:00 收（mac-main）：3 張卡在做") .. msg("home/t22 sum", "[#herdr #152] 13:30 收（mac-main）：這一小時 2 件")
    .. msg("t22 a", "（通知）我先下線，CI 有問題嗎再說") .. msg("t23 b", "[#herdr #152] 結果如下\n1. 什麼都綠了\n2. 請看 log（通知，不用回）")
    .. msg("home/t16q dev", "第一題：你那邊的 log 給我嗎") .. msg("home/t24 dev", "要你看一下 diff")
    .. msg("t20 q", "CI 那台現在誰在用？")
    .. tool("kit task say 300 \"第一行\n第二行; 還有\" --to laptop/t16q") .. tool("kit task say 301 'x' --to=home/t9,home/t24 | cat") .. tool("ls"))
  out = run()
  local r = out and out.reason or ""
  check("kit's notices, a summary, （通知） and a trailing （通知，不用回）, kit task say --to (several lines, a,b): not reminded; a plain question: still",
    r:find("t20 q", 1, true) and not r:find("boss", 1, true) and not r:find("t21", 1, true) and not r:find("t22", 1, true)
    and not r:find("t23", 1, true) and not r:find("t16q", 1, true) and not r:find("t24", 1, true), out)
  vim.uv.sleep(1100)
  add(tool("ls") .. tool("ls") .. tool("git commit -m x"))
  check("no kit on this account (win-trade's trade): the page not asked for", run(false, "/usr/bin:/bin") == nil)
  vim.fn.delete(app, "rf")
  write(app .. "/settings.json", "{}")
  vim.uv.sleep(1100)
  add(tool("ls") .. tool("ls") .. tool("git commit -m x"))   -- 1.14: a turn that wrote something
  out = run()
  check("agent-page not installed here (a machine Herdr connects to): its pages/ folder", out
    and out.reason:find(app .. "/mods/agent-page/pages/t5/status.json", 1, true), out)
  vim.fn.delete(app, "rf")
end)

-- agent-page's folder follows the conversation: Stop writes its id there, a SessionStart in a new terminal takes it over
test("reply hook: agent-page folder follows the conversation", function()
  local hook = HOME .. "/.config/nvim-jay/reply_hook.lua"
  local pages = HOME .. "/.config/herdr-app/mods/agent-page/.pages"
  local function run(tid, ev, sid)
    local r = vim.system({ vim.v.progpath, "--clean", "-l", hook }, { env = { HC_TERMINAL_ID = tid },
      stdin = vim.json.encode({ hook_event_name = ev, session_id = sid, transcript_path = ROOT .. "/none.jsonl" }), text = true }):wait(20000)
    return r.stdout
  end
  local function has(f) return vim.uv.fs_stat(f) ~= nil end
  write(HOME .. "/.config/herdr-app/mods/agent-page/main.js", "")
  write(pages .. "/t5/status.json", "{}")
  write(pages .. "/t5/2026-11-30-0100-a.html", "<p>a</p>")
  run("t5", "Stop", "s-1")
  check("Stop: the folder records its conversation", vim.fn.readfile(pages .. "/t5/.session")[1] == "s-1")
  check("SessionStart of another conversation: nothing taken", run("t7", "SessionStart", "s-2") == "" and has(pages .. "/t5/status.json") and not has(pages .. "/t7"))
  check("SessionStart of it in a new terminal: the folder moves there, nothing printed", run("t6", "SessionStart", "s-1") == ""
    and has(pages .. "/t6/2026-11-30-0100-a.html") and has(pages .. "/t6/status.json") and not has(pages .. "/t5"))
  write(pages .. "/t8/status.json", "{}")
  run("t8", "Stop", "s-1")
  check("a Stop never takes another terminal's folder", has(pages .. "/t6/status.json") and vim.fn.readfile(pages .. "/t8/.session")[1] == "s-1")
  -- (#1362) links a sandboxed agent may leave there: the file under the temporary name, the folder itself
  local kept = ROOT .. "/kept.txt"
  write(kept, "his")
  vim.uv.fs_symlink(kept, pages .. "/t8/.session.tmp")
  run("t8", "Stop", "s-3")
  check("Stop: a link in the place of its temporary file is not written through", vim.fn.readfile(kept)[1] == "his" and vim.fn.readfile(pages .. "/t8/.session")[1] == "s-3")
  write(ROOT .. "/other/keep", "x")
  vim.uv.fs_symlink(ROOT .. "/other", pages .. "/t9")
  run("t9", "Stop", "s-3")
  check("Stop: a folder that is a link gets nothing", not has(ROOT .. "/other/.session"))
  vim.uv.fs_unlink(pages .. "/t9")
  run("t8", "Stop", "s-1")
  check("a terminal that has its folder keeps it", run("t8", "SessionStart", "s-1") == "" and has(pages .. "/t6/status.json") and has(pages .. "/t8/status.json"))
  vim.fn.delete(HOME .. "/.config/herdr-app", "rf")
end)

-- the bar above a file: the word the agent did stays when the window is too narrow for the path
test("bar", function()
  local dir = repo .. "/a-long-folder-name/another-long-one"
  write(dir .. "/calc.py", "x\n")
  vim.cmd("topleft vsplit " .. vim.fn.fnameescape(dir .. "/calc.py"))
  local w, last = vim.api.nvim_get_current_win(), T.follow.last
  T.follow.last = { path = dir .. "/calc.py", tag = "讀" }
  local function bar(width)
    vim.api.nvim_win_set_width(w, width)
    return vim.api.nvim_eval_statusline(vim.wo[w].winbar, { winid = w, use_winbar = true }).str
  end
  local wide, narrow = bar(40), bar(16)
  check("bar: agent 讀, then the path's end", vim.startswith(wide, "  agent 讀  ") and wide:find("calc.py", 1, true) ~= nil, wide)
  check("bar: narrow: 讀, then the path's end", vim.startswith(narrow, "  讀  ") and narrow:find("calc.py", 1, true) ~= nil, narrow)
  T.follow.last = last
  vim.api.nvim_win_close(w, true)
end)
test("modified", function()
  local ev = vim.fn.has("nvim-0.13") == 1 and { event = "OptionSet", pattern = "modified" } or { event = "BufModifiedSet" }
  check("modified: one look at the other nvims on a first change", #vim.tbl_filter(function(a) return a.group_name ~= nil and not a.group_name:find("NvimTree") end, vim.api.nvim_get_autocmds(ev)) == 1, vim.api.nvim_get_autocmds(ev))
end)

print(("%d checks, %d failed"):format(n, fails))
write(ROOT .. "/result", fails == 0 and "pass" or "fail")
vim.cmd("qa!")
