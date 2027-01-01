-- nvim-jay's reply hook: written by nvim-jay (herdr-jay mods/nvim-jay/nvim.js); edits here are overwritten.
-- Stop hook of Claude Code or Codex (omp: through omp_hook.js), run as: nvim -l <this file>. Before the agent stops:
-- did a message from another agent come in
-- (herdr-core's <hc from="..."> tag) since its last stop that it didn't answer with hc send to that agent, and that
-- doesn't say it wants no answer (不用回, 不用再回, 不必回, [FYI] in its first or last line, a leading （通知）)? Then keep it going once with a
-- reminder (answer, or stop if it was only a notice). How far it looked: ~/.cache/nvim-jay/reply/<session>, so each
-- message is said once. Anything wrong (no transcript, bad input): stays quiet and lets the agent stop.
-- Transcripts it reads: Claude Code's (records "user" / "assistant"), Codex's rollout ("response_item" messages,
-- "item_completed" CommandExecution) and omp's session ("message" with role user / assistant, toolCall "bash").
local ok, call = pcall(vim.json.decode, io.read("*a") or "")
if not ok or type(call) ~= "table" then return end
-- Its sub-agents, for Herdr's 關係 tab: also run on SubagentStart / SubagentStop (and every Stop), it writes
-- ~/.cache/nvim-jay/subs/<its terminal id> as { at, list = { { id, type, desc, done, start, last, path } } }: those
-- running and those done in the last 30 minutes, newest first, at most 12. Claude Code keeps each sub-agent's
-- description in <session>/subagents/agent-<id>.meta.json ("finished" once it ended). Codex and omp keep no such
-- file: their list is the one written last, changed by the event (SubagentStart adds one, SubagentStop marks it done).
local function write_cache(kind, tid, value)
  local dir = vim.uv.os_homedir() .. "/.cache/nvim-jay/" .. kind
  vim.fn.mkdir(dir, "p", 448) -- 0700
  local tmp = dir .. "/." .. tid .. ".tmp"
  local w = vim.uv.fs_open(tmp, "w", 384) -- 0600
  if not w then return end
  vim.uv.fs_write(w, vim.json.encode(value), 0)
  vim.uv.fs_close(w)
  vim.uv.fs_rename(tmp, dir .. "/" .. tid)
end
local ev = call.hook_event_name
-- agent-page's folder follows the conversation (docs/agent-page.md): a conversation opened again in a new terminal
-- (claude --resume, kit's 重開接回) gets a new terminal id, and agent-page looks in <pages>/<new id>. Every Stop writes
-- the conversation's id into its folder (.session); a SessionStart in a terminal with no folder yet takes over the
-- folder that id was written in last (a rename), so its 進度 and pages are there at once. Only on SessionStart: two
-- terminals open on one conversation would otherwise take it from each other on every stop. omp has no SessionStart
-- here (its session_start is a sub-agent's): its folder stays with the old terminal.
-- The terminal's folder name and the pages folder, nil when Herdr's folder isn't here for this user: .pages/ when
-- agent-page is installed here, else pages/ (a machine Herdr connects to, which copies it from there).
local function pages_here()
  local tid = tostring(vim.env.HC_TERMINAL_ID or ""):gsub("[^%w%-_.]", "_")
  local home = vim.env.HERDR_APP_HOME or (vim.uv.os_homedir() .. "/.config/herdr-app")
  if tid == "" or not vim.uv.fs_stat(home) then return nil end
  local mod = home .. "/mods/agent-page"
  return tid, mod .. (vim.uv.fs_stat(mod .. "/main.js") and "/.pages" or "/pages")
end
pcall(function()
  local sid = tostring(call.session_id or "")
  local tid, root = pages_here()
  if not tid or not sid:match("^[%w%-]+$") or (ev ~= "Stop" and ev ~= "SessionStart") then return end
  local function read(f)
    local fd = vim.uv.fs_open(f, "r", 0)
    local s = fd and vim.uv.fs_read(fd, 256, 0)
    if fd then vim.uv.fs_close(fd) end
    return s
  end
  local mine = root .. "/" .. tid
  if ev == "SessionStart" and not vim.uv.fs_stat(mine) then
    local from, at = nil, -1
    local it = vim.uv.fs_scandir(root)
    while it do
      local name, kind = vim.uv.fs_scandir_next(it)
      if not name then break end
      local s = kind == "directory" and read(root .. "/" .. name .. "/.session") == sid and vim.uv.fs_stat(root .. "/" .. name .. "/.session")
      if s and s.mtime.sec > at then from, at = name, s.mtime.sec end
    end
    if from then vim.uv.fs_rename(root .. "/" .. from, mine) end
  end
  -- an agent in a sandbox writes in that folder too, and this hook is in none: a link it left there is not written through
  local own = vim.uv.fs_lstat(mine)
  if own and own.type == "directory" and read(mine .. "/.session") ~= sid then
    local tmp = mine .. "/.session.tmp"
    vim.uv.fs_unlink(tmp)
    local w = vim.uv.fs_open(tmp, "wx", 420) -- 0644; only a file that was not there
    if w then vim.uv.fs_write(w, sid, 0) vim.uv.fs_close(w) vim.uv.fs_rename(tmp, mine .. "/.session") end
  end
end)
if ev == "SessionStart" then return end
-- Codex: its transcript is a rollout-<time>-<id>.jsonl (a SubagentStart's is the sub-agent's own). omp: the hook module
-- says so. Both: no meta files, the sub-agents are known from these events only.
local by_events = call.source == "omp"
  or (type(call.transcript_path) == "string" and call.transcript_path:match("rollout%-[^/\\]*%.jsonl$") ~= nil)
pcall(function()
  local tid = tostring(vim.env.HC_TERMINAL_ID or ""):gsub("[^%w%-_]", "")
  local path = type(call.transcript_path) == "string" and call.transcript_path or ""
  if tid == "" or path == "" then return end
  local dir = (path:match("^(.*)/subagents/") or path:gsub("%.jsonl$", "")) .. "/subagents"
  local ending = ev == "SubagentStop" and tostring(call.agent_id or "") or ""
  local function ms(t) return t and (t.sec * 1000 + math.floor((t.nsec or 0) / 1e6)) or 0 end
  local now, list = ms(vim.uv.clock_gettime("realtime")), {}
  if by_events then
    local fd = vim.uv.fs_open(vim.uv.os_homedir() .. "/.cache/nvim-jay/subs/" .. tid, "r", 0)
    local raw = fd and vim.uv.fs_read(fd, 262144, 0)
    if fd then vim.uv.fs_close(fd) end
    local okc, old = pcall(vim.json.decode, raw or "")
    for _, x in ipairs(okc and type(old) == "table" and type(old.list) == "table" and old.list or {}) do
      -- one never heard of again for 2 hours (its agent was killed mid-way): gone
      if type(x) == "table" and type(x.id) == "string" and now - (tonumber(x.last) or 0) < 2 * 3600000 then list[#list + 1] = x end
    end
    local id = tostring(call.agent_id or "")
    if id ~= "" and (ev == "SubagentStart" or ev == "SubagentStop") then
      local x
      for _, y in ipairs(list) do if y.id == id then x = y end end
      if not x then
        x = { id = id, type = "", desc = "", done = false, start = now }
        list[#list + 1] = x
      end
      x.last = now
      if ev == "SubagentStop" then x.done = true end
      local own = ev == "SubagentStart" and call.transcript_path or call.agent_transcript_path
      if type(own) == "string" and own ~= "" then x.path = own end
      if type(call.agent_type) == "string" and call.agent_type ~= "" then x.type = vim.fn.strcharpart(call.agent_type, 0, 40) end
      if type(call.description) == "string" then x.desc = vim.fn.strcharpart(call.description, 0, 120) end
    end
    list = vim.tbl_filter(function(x) return not x.done or now - (tonumber(x.last) or 0) < 30 * 60000 end, list)
    table.sort(list, function(a, b) return (tonumber(a.start) or 0) > (tonumber(b.start) or 0) end)
    while #list > 12 do table.remove(list) end
    return write_cache("subs", tid, { at = now, list = list })
  end
  for name, kind in vim.fs.dir(dir) do
    local id = kind == "file" and name:match("^agent%-(.+)%.meta%.json$")
    if id then
      local mp, lp = dir .. "/" .. name, dir .. "/agent-" .. id .. ".jsonl"
      local mst, lst = vim.uv.fs_stat(mp), vim.uv.fs_stat(lp)
      local fd = mst and mst.size < 65536 and vim.uv.fs_open(mp, "r", 0)
      local raw = fd and vim.uv.fs_read(fd, mst.size, 0)
      if fd then vim.uv.fs_close(fd) end
      local okm, meta = pcall(vim.json.decode, raw or "")
      if okm and type(meta) == "table" then
        local start = ms(mst.birthtime) > 0 and ms(mst.birthtime) or ms(mst.mtime)
        local last = math.max(ms(lst and lst.mtime), ms(mst.mtime))
        local done = meta.finished == true or id == ending or ("agent-" .. id) == ending
        if now - last < 30 * 60000 then
          list[#list + 1] = { id = id, type = type(meta.agentType) == "string" and meta.agentType or "",
            desc = type(meta.description) == "string" and vim.fn.strcharpart(meta.description, 0, 120) or "",
            done = done, start = start, last = last, path = lst and lp or nil }
        end
      end
    end
  end
  -- SubagentStart may come before Claude Code writes its meta file: listed by what the hook says (no description yet)
  local starting = ev == "SubagentStart" and tostring(call.agent_id or ""):gsub("^agent%-", "") or ""
  local known = starting == ""
  for _, x in ipairs(list) do known = known or x.id == starting end
  if not known then
    list[#list + 1] = { id = starting, type = type(call.agent_type) == "string" and call.agent_type or "", desc = "", done = false,
      start = now, last = now, path = dir .. "/agent-" .. starting .. ".jsonl" }
  end
  table.sort(list, function(a, b) return a.start > b.start end)
  while #list > 12 do table.remove(list) end
  write_cache("subs", tid, { at = now, list = list })
end)
if ev == "SubagentStart" or ev == "SubagentStop" then return end
-- What it said last, for Herdr's 關係 tab (做完等你看): in ~/.cache/nvim-jay/said/<its terminal id> as { at, text }, the
-- last line of its last words that asks something (？ or ?), else their last line. Every stop, a reminded one too.
-- Its last words: the agent's last_assistant_message (the transcript may not have them yet when the hook runs),
-- else the transcript's last text.
-- An assistant record's text blocks: Claude Code ("assistant"), omp ("message", role assistant), Codex
-- ("response_item" message, role assistant, output_text).
local function said_in(rec)
  local c
  if (rec.type == "assistant" or (rec.type == "message" and type(rec.message) == "table" and rec.message.role == "assistant"))
    and type(rec.message) == "table" then
    c = rec.message.content
  elseif rec.type == "response_item" and type(rec.payload) == "table" and rec.payload.type == "message" and rec.payload.role == "assistant" then
    c = rec.payload.content
  end
  local last
  for _, b in ipairs(type(c) == "table" and c or {}) do
    if type(b) == "table" and (b.type == "text" or b.type == "output_text") and type(b.text) == "string" and b.text:find("%S") then last = b.text end
  end
  return last
end
pcall(function()
  local tid = tostring(vim.env.HC_TERMINAL_ID or ""):gsub("[^%w%-_]", "")
  if tid == "" then return end
  local last = type(call.last_assistant_message) == "string" and call.last_assistant_message:find("%S") and call.last_assistant_message or nil
  local path = call.transcript_path
  local st = not last and type(path) == "string" and vim.uv.fs_stat(path)
  local r = st and vim.uv.fs_open(path, "r", 0)
  if r then
    local from = math.max(0, st.size - 512 * 1024)
    local text = vim.uv.fs_read(r, st.size - from, from) or ""
    vim.uv.fs_close(r)
    for line in text:gmatch("[^\n]+") do
      local okl, rec = pcall(vim.json.decode, line)
      last = okl and type(rec) == "table" and said_in(rec) or last
    end
  end
  if not last then return end
  local pick, ask
  for l in last:gmatch("[^\n]+") do
    l = l:gsub("%*%*", ""):gsub("\96", ""):gsub("^%s*[#>%-%*]+%s*", ""):gsub("^%s*%d+[.)]%s+", ""):gsub("^%s+", ""):gsub("%s+$", "")
    if l ~= "" and not l:find("^|") then
      pick = l
      if l:find("？", 1, true) or l:find("?", 1, true) then ask = l end
    end
  end
  local said = vim.fn.strcharpart(ask or pick or "", 0, 200)
  if said == "" then return end
  write_cache("said", tid, { at = os.time() * 1000, text = said })
end)
if call.stop_hook_active == true then return end
pcall(function()
  local path, sid = call.transcript_path, tostring(call.session_id or ""):gsub("[^%w%-_]", "")
  if type(path) ~= "string" or path == "" or sid == "" then return end
  local st = vim.uv.fs_stat(path)
  if not st then return end
  local TAIL = 4 * 1024 * 1024 -- at most this much of the newest transcript is read
  local dir = vim.uv.os_homedir() .. "/.cache/nvim-jay/reply"
  local mark = dir .. "/" .. sid
  local prev = vim.uv.fs_stat(mark) -- written at each stop: its time is where this turn began (none: the first stop)
  local from = math.max(0, st.size - 256 * 1024) -- the first look: only the last bit
  local fd = vim.uv.fs_open(mark, "r", 0)
  if fd then
    local n = tonumber(vim.uv.fs_read(fd, 32, 0) or "")
    vim.uv.fs_close(fd)
    if n and n <= st.size then from = math.max(n, st.size - TAIL) end
  end
  vim.fn.mkdir(dir, "p", 448) -- 0700
  local w = vim.uv.fs_open(mark, "w", 384) -- 0600
  if w then vim.uv.fs_write(w, tostring(st.size), 0) vim.uv.fs_close(w) end
  if st.size <= from then return end
  local r = vim.uv.fs_open(path, "r", 0)
  if not r then return end
  local text = vim.uv.fs_read(r, st.size - from, from) or ""
  vim.uv.fs_close(r)
  -- a notice no one answers: said so, or what kit and app-ci send by themselves (a wake, an event, CI queued or green, an
  -- answer kept), relayed by another agent too; one that asks something (？) still wants an answer (win-trade/t5, #152)
  local ASK = { "請", "要你", "麻煩", "幫忙", "幫我", "嗎", "呢", "哪", "什麼", "怎麼" }
  -- kit's own messages (the card or kit stopcheck carries what they hand out): no hc reply (#152 12/10, ten tabs)
  local NOTICE = { "自動通知", "等的事到了", "等的時間到了", "事件：", "站長答了", "[你的回答]", "已排第", "開始跑", "全部通過", "記在任務",
    "標成做完了", "行動都做完了", "收掉不做", "改給你了", "輪到你了", "在等你回", "開會：", "巡邏：", "通知，" }
  local QUIET = { "不用回", "不用再回", "不必回", "不必再回", "[fyi]" }
  -- s: its first line; tail: its last (kit task say --kind fyi ends it with （通知，不用回）, #152)
  local function no_reply(s, tail)
    for _, x in ipairs({ s:lower(), tail:lower() }) do
      for _, w in ipairs(QUIET) do if x:find(w, 1, true) then return true end end
    end
    -- said so first, after the time and card tag kit puts there: （通知）…; an hourly summary: 收（mac-main）…
    local head = s:gsub("^%s*%d%d?:%d%d%s+", ""):gsub("^%[#[^%]\n]-%]%s*", ""):gsub("^%d%d?:%d%d%s+", "")   -- (kit task say puts the card tag first, then the sender's own time)
    if head:find("^（通知）") or head:find("^收（[%w%-_.]+）") then return true end
    if s:find("？", 1, true) or s:find("?", 1, true) then return false end
    for _, w in ipairs(NOTICE) do if s:find(w, 1, true) then return true end end
    -- a report on a card ([#channel #N] near the start: the card keeps it, kit stopcheck the actions it hands out) is
    -- answered only when it asks or requests something: "結果：…", "我收了", "行動 20 看了…" not (t4yj, t1d6, #171)
    local tag = s:find("%[#[^%]\n]-#%d+%]")
    if tag and tag <= 40 then
      -- what another tab is asked (請 t2…, 請 home/t2…) and words quoted from a screen (「請你重開…」) ask nothing of you (#193)
      local b = s:gsub("「.-」", ""):gsub("『.-』", ""):gsub("請%s*[%w%-]*/?t%d[%w]*", ""):gsub("請%s*[%w%-]+/[%w%-]+", "")
      for _, w in ipairs(ASK) do if b:find(w, 1, true) then return false end end
      return true
    end
    return false
  end
  -- Only what really came in: a prompt that starts with the tag (typed in by herdr-core, or queued while the agent
  -- worked); never the tag inside a tool's output or the agent's own code. Answers: hc send in a command it ran.
  -- Each transcript line is one JSON record; the first one may be cut off (it then doesn't decode and is skipped).
  local wants, order, n, worked, shelled, wrote = {}, {}, 0, 0, false, false
  -- (#693, three tabs 12/19: a turn that only read and answered was asked for kit note too) what changes something: a file
  -- edited, or a command that moves a card or the code on; kit task say / meet (an answer) and reads are not
  local EDITS = { Edit = true, MultiEdit = true, Write = true, NotebookEdit = true, edit = true, write = true, apply_patch = true }
  local WRITES = { "kit task act", "kit task done", "kit task new", "kit task take", "git commit", "git push" }
  local function writes(cmd)
    for _, w in ipairs(WRITES) do if cmd:find(w, 1, true) then return true end end
    return false
  end
  -- tool calls in this turn (the agent-page check below): Claude Code tool_use, omp toolCall, Codex's calls
  local function tools(rec)
    local m, k = type(rec.message) == "table" and rec.message, 0
    if m and (rec.type == "assistant" or (rec.type == "message" and m.role == "assistant")) then
      for _, b in ipairs(type(m.content) == "table" and m.content or {}) do
        if type(b) == "table" and (b.type == "tool_use" or b.type == "toolCall") then
          k = k + 1
          wrote = wrote or EDITS[b.name] == true
        end
      end
    end
    local p = rec.type == "response_item" and type(rec.payload) == "table" and rec.payload
    if p and (p.type == "function_call" or p.type == "custom_tool_call" or p.type == "local_shell_call") then
      k = k + 1
      wrote = wrote or EDITS[p.name] == true
    end
    return k
  end
  local function texts(c, kinds)
    if type(c) == "string" then return { c } end
    local out = {}
    for _, b in ipairs(type(c) == "table" and c or {}) do
      if type(b) == "table" and kinds[b.type] and type(b.text) == "string" then out[#out + 1] = b.text end
    end
    return out
  end
  local function incoming(rec)
    if rec.type == "attachment" and type(rec.attachment) == "table" and rec.attachment.type == "queued_command" then
      return { rec.attachment.prompt }
    end
    if rec.type == "user" and type(rec.message) == "table" then return texts(rec.message.content, { text = true }) end -- Claude Code
    if rec.type == "message" and type(rec.message) == "table" and rec.message.role == "user" then -- omp
      return texts(rec.message.content, { text = true })
    end
    local p = rec.type == "response_item" and type(rec.payload) == "table" and rec.payload -- Codex (not its event_msg copy)
    if p and p.type == "message" and p.role == "user" then return texts(p.content, { input_text = true }) end
    return {}
  end
  -- a command as Codex logs it: one string, or an argv whose last item is the shell's script (zsh -lc "...")
  local function script(c)
    if type(c) == "table" then c = c[#c] end
    return type(c) == "string" and c or nil
  end
  local function commands(rec)
    local out = {}
    local m = type(rec.message) == "table" and rec.message
    if m and (rec.type == "assistant" or (rec.type == "message" and m.role == "assistant")) then
      for _, b in ipairs(type(m.content) == "table" and m.content or {}) do
        -- Claude Code: tool_use with input.command; omp: toolCall "bash" with arguments.command
        local input = type(b) == "table" and (b.type == "tool_use" and b.input or b.type == "toolCall" and b.name == "bash" and b.arguments)
        if type(input) == "table" and type(input.command) == "string" then out[#out + 1] = input.command end
      end
    end
    local p = type(rec.payload) == "table" and rec.payload
    if p and rec.type == "event_msg" and p.type == "item_completed" and type(p.item) == "table" and p.item.type == "CommandExecution" then
      out[#out + 1] = script(p.item.command) -- Codex: every command it ran (also those run from its exec tool)
    elseif p and rec.type == "response_item" and p.type == "function_call" and type(p.arguments) == "string"
      and (p.name == "exec_command" or p.name == "shell" or p.name == "shell_command") then
      local oka, a = pcall(vim.json.decode, p.arguments) -- Codex without its exec tool: the call itself
      out[#out + 1] = oka and type(a) == "table" and script(a.cmd or a.command) or nil
    end
    return out
  end
  for line in text:gmatch("[^\n]+") do
    n = n + 1
    local okl, rec = pcall(vim.json.decode, line)
    if okl and type(rec) == "table" then
      worked = worked + tools(rec)
      for _, msg in ipairs(incoming(rec)) do
        if type(msg) == "string" then
          local attrs, body = msg:match('^%s*<hc from="([^>]-)">(.*)$')
          if attrs then
            local who = attrs:match('^([^"]+)') or ""
            local addr = who:match("^(%S+)") or ""
            local id = addr:match("([^/]+)$")
            local name = who:match("^%S+%s+(.+)$")
            local reach = attrs:match('reach="(hc send %S+)')
            local first = (body:match("^(.-)\n") or body):gsub("</hc>.*$", "")
            local tail = body:gsub("</hc>.*$", ""):match("([^\n]*%S[^\n]*)%s*$") or ""
            if id and id ~= "" and id ~= vim.env.HC_TERMINAL_ID then
              if no_reply(first, tail) then
                wants[id] = nil
              else
                if not wants[id] then order[#order + 1] = id end
                wants[id] = { at = n, addr = addr, name = name, first = first, reach = reach, card = first:match("#(%d+)%]") }
              end
            end
          end
        end
      end
      for _, cmd in ipairs(commands(rec)) do
        shelled = true
        wrote = wrote or writes(cmd)
        -- answered on the card instead: kit task say N --to <it>, or kit task say N --kind reply on the card its message named
        -- its card: the number right after it; whom: every --to (a,b; machine/tab or an agent name), looked for up to the next
        -- kit task say or hc send, so a quoted ; or a message of several lines before --to doesn't hide it (#152)
        local at = 1
        while true do
          local _, e = cmd:find("kit task say%s", at)
          if not e then break end
          at = e
          local stop = math.min(cmd:find("kit task say%s", e) or #cmd + 1, cmd:find("hc send%s", e) or #cmd + 1)
          local args = cmd:sub(e, stop - 1)
          local card, tos = args:match("^%s*(%d+)"), {}
          for to in args:gmatch("%-%-to[%s=]+[\"']?([^%s\"']+)") do
            for x in to:gmatch("[^,]+") do tos[#tos + 1] = x end
          end
          for id, m in pairs(wants) do
            -- (#152 12/10: any say on the card its message named is an answer there; home tabs cannot hc send to the Mac's)
            local hit = card ~= nil and m.card == card
            for _, x in ipairs(tos) do hit = hit or x:match("([^/]+)$") == id or x == m.name end
            if n > m.at and hit then wants[id] = nil end
          end
        end
        -- every hc send in it (one line may hold several: hc send a … && hc send b …), past its options
        local pos = 1
        while true do
          local _, e = cmd:find("hc send%s+", pos)
          if not e then break end
          pos = e + 1
          local rest = cmd:sub(e + 1)
          for _ = 1, 6 do
            local nxt = rest:gsub("^%-%-if[%s=]+%S+%s+", "", 1):gsub("^%-%-timeout[%s=]+%S+%s+", "", 1):gsub("^%-%-?%w[%w%-]*%s+", "", 1)
            if nxt == rest then break end
            rest = nxt
          end
          local target = rest:match('^["\']?([^%s"\']+)') or ""
          local tid = target:match("([^/]+)$") or ""
          for id, m in pairs(wants) do
            if n > m.at and (tid == id or (m.name and target == m.name)) then wants[id] = nil end
          end
        end
      end
    end
  end
  local left, said = {}, {}
  for _, id in ipairs(order) do
    local m = not said[id] and wants[id] -- an agent that wrote again after an answer is in order twice: once here
    said[id] = true
    if m then
      local first = vim.fn.strcharpart(m.first, 0, 60)
      left[#left + 1] = m.addr .. (m.name and (" " .. m.name) or "") .. (first ~= "" and ("（開頭：「" .. first .. "」）") or "")
        .. (m.reach and ("，它要你用 " .. m.reach .. " 回報") or "")
    end
  end
  local reasons = {}
  if #left > 0 then
    reasons[#reasons + 1] = "[Herdr 回覆檢查] 這段時間有別的 agent 傳訊息給你，你還沒用 hc send 回："
      .. table.concat(left, "；") .. "。要回就用 hc send <它的位址> 回給它；只是通知或報告、不用回的話，直接結束就好（這個提醒只出現一次）。"
  end
  -- Its 進度 for agent-page (docs/agent-page.md): a turn that did work (3 tool calls or more, one of them a write) in a Herdr terminal, and
  -- its status.json not written since the last stop and for 30 minutes (or never written): keep it going once to write it. Only where
  -- this user has Herdr's folder (~/.config/herdr-app, or HERDR_APP_HOME; pages_here above).
  local tid, root = pages_here()
  -- kit writes the page (kit note --page): a tab with no kit (an account it is not installed for) is not asked (win-trade/t5, #152)
  -- and it ran a shell command: a tab with only MCP tools cannot run kit note (#492)
  if worked >= 3 and wrote and shelled and tid and vim.fn.executable("kit") == 1 then
    local file = root .. "/" .. tid .. "/status.json"
    local s = vim.uv.fs_stat(file)
    local function at(x) return x.mtime.sec + (x.mtime.nsec or 0) / 1e9 end
    -- (30 minutes, #492: asked at each stop it was 155 times in a day, 136 of them within 30 minutes of the last note)
    if not s or (prev and at(s) < at(prev) and os.time() - at(s) >= 1800) then
      reasons[#reasons + 1] = "[Herdr 進度頁] 這一輪你做了事，但旁邊說明頁的進度（" .. file .. "）"
        .. (s and "超過 30 分鐘沒更新" or "還沒有") .. "。請跑 kit note --page \"<剛做了什麼；下一步>\"："
        .. "kit 會從你卡上的行動產生整頁（在做、等誰、做完的）。待辦和在等的事寫成卡上的行動（kit task act），"
        .. "不要手寫 status.json：手寫的 kit 就不再更新，卡和說明頁會變兩份清單。"
        .. "這一輪的進度沒變的話，直接結束就好（這個提醒只出現一次）。"
    end
  end
  if #reasons == 0 then return end
  io.stdout:write(vim.json.encode({ decision = "block", reason = table.concat(reasons, "\n") }))
end)
