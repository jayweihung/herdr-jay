-- nvim-jay's snap hook: written by nvim-jay (herdr-jay mods/nvim-jay/nvim.js); edits here are overwritten.
-- PreToolUse hook of Claude Code or Codex (matcher Bash; omp: through omp_hook.js), run as: nvim -l <this file>.
-- Before a command runs, keep a copy of each
-- file it names by absolute path (at most 20, each up to 1 MB; not /proc, /sys, /dev, never keys or credentials: ~/.ssh,
-- ~/.aws, ~/.gnupg, ~/.config/gh, ~/.kube, ~/.netrc, ~/.git-credentials, ~/.docker/config.json), so nvim-jay can mark
-- what the command changed in a file outside any git repo. Copies: ~/.cache/nvim-jay/snap/<tool_use_id>/<sha256 of the
-- path>, only you can read them, removed at the next Bash run after 10 minutes. Never blocks the command: prints
-- nothing, always exits 0.
pcall(function()
local P = { win = vim.fn.has("win32") == 1 }
-- Home: like node (so like Claude Code). Windows: USERPROFILE, not nvim's HOMEDRIVE guess (often a network drive).
P.home = P.win and vim.uv.os_homedir() or vim.env.HOME or vim.uv.os_homedir() or ""
-- One spelling per file. Windows: nvim, git and the agent mix \ and / and drive-letter case, so C:/x/y.
function P.norm(p)
  if not P.win or type(p) ~= "string" then return p end
  return ((p:gsub("\\", "/"):gsub("^(%a):", function(d) return d:upper() .. ":" end)))
end
-- Absolute paths a shell command names. Windows: C:\x, C:/x, and Git Bash's /c/x. Everywhere: ~/x, $HOME/x and
-- $HOME in braces (Windows also ~\x and PowerShell's $env:USERPROFILE\x) as the home folder.
local NAME = "[^%s'\"<>|;&()=]+"
local HOME_SEP = P.win and "([\\/].*)$" or "(/.*)$"
local function from_home(w)
  local rest = w:match("^~" .. HOME_SEP) or w:match("^%$HOME" .. HOME_SEP) or w:match("^%$%{HOME%}" .. HOME_SEP)
    or (P.win and w:lower():match("^%$env:userprofile" .. HOME_SEP) and w:sub(17))
  return (rest and P.home ~= "") and P.home .. rest or w
end
function P.abs_paths(cmd)
  local out = {}
  cmd = type(cmd) == "string" and cmd or ""
  local function add(w)
    local p = from_home(w)
    if P.win and p:match("^%a:[\\/]") then out[#out + 1] = P.norm(p)
    elseif P.win and p:match("^/%a/") then out[#out + 1] = p:sub(2, 2):upper() .. ":" .. p:sub(3)
    elseif not P.win and p:match("^/") then out[#out + 1] = p end
  end
  -- quoted strings first, whole (paths with spaces), then the rest of the command word by word
  local rest = cmd:gsub([=[(["'])(.-)%1]=], function(_, q)
    add(q)
    return " " .. q:gsub("[\"']", " ") .. " " -- and the words inside it (python -c "open('/tmp/x')")
  end)
  for w in rest:gmatch(NAME) do add(w) end
  return out
end
-- A shell call's id as the name of its snapshot folder (~/.cache/nvim-jay/snap/<id>): Claude Code's toolu_x, Codex's
-- exec-<uuid>, omp's (whatever its model's provider gives). Any other character becomes "_", so the hook and nvim name
-- the same folder and no id reaches outside it (no "/", no "."). nil: no id, or one over 128 characters.
function P.snap_id(id)
  if type(id) ~= "string" or id == "" or #id > 128 then return nil end
  return (id:gsub("[^%w_%-]", "_"))
end

  local ok, call = pcall(vim.json.decode, io.read("*a") or "")
  if not ok or type(call) ~= "table" then return end
  local id = P.snap_id(call.tool_use_id)
  if not id then return end
  local input = type(call.tool_input) == "table" and call.tool_input or {}
  local dir = P.home .. "/.cache/nvim-jay/snap"
  vim.fn.mkdir(dir, "p", 448) -- 0700
  local now = os.time()
  for name in vim.fs.dir(dir) do
    local st = vim.uv.fs_stat(dir .. "/" .. name)
    if st and now - st.mtime.sec > 600 then vim.fn.delete(dir .. "/" .. name, "rf") end
  end
  local function under(q, tops)
    for _, top in ipairs(tops) do
      if q == top or q:sub(1, #top + 1) == top .. "/" then return true end
    end
  end
  local SPECIAL = { "/proc", "/sys", "/dev" } -- reading one can hang (/proc/kmsg), also through a link
  -- Keys and credentials stay out of the cache, also through a link. Compared in lower case (macOS and Windows names
  -- ignore case; elsewhere a miss only means no copy). Windows: the same names under %USERPROFILE%, plus %APPDATA%'s.
  local SECRET = {}
  for _, h in ipairs({ P.norm(P.home), P.norm(vim.uv.fs_realpath(P.home) or P.home) }) do
    h = h:gsub("/$", ""):lower()
    if h ~= "" then
      for _, s in ipairs({ ".ssh", ".aws", ".gnupg", ".config/gh", ".kube", ".netrc", "_netrc", ".git-credentials",
        ".docker/config.json" }) do SECRET[#SECRET + 1] = h .. "/" .. s end
    end
  end
  if P.win and vim.env.APPDATA then
    local a = P.norm(vim.env.APPDATA):gsub("/$", ""):lower()
    SECRET[#SECRET + 1] = a .. "/github cli"
    SECRET[#SECRET + 1] = a .. "/gnupg"
  end
  for n, p in ipairs(P.abs_paths(input.command)) do
    if n > 20 then break end
    local real = vim.uv.fs_realpath(p) or p
    local skip = (not P.win and (under(p, SPECIAL) or under(real, SPECIAL)))
      or under(P.norm(p):lower(), SECRET) or under(P.norm(real):lower(), SECRET)
    local st = not skip and vim.uv.fs_stat(p)
    if st and st.type == "file" and st.size <= 1048576 then
      -- Non-blocking open, then check the opened file itself: the path may have become a FIFO since the stat.
      local c = vim.uv.constants or {}
      local fd = vim.uv.fs_open(p, (not P.win and c.O_NONBLOCK) and ((c.O_RDONLY or 0) + c.O_NONBLOCK) or "r", 0)
      local ft = fd and vim.uv.fs_fstat(fd)
      local data = ft and ft.type == "file" and ft.size <= 1048576 and vim.uv.fs_read(fd, 1048576, 0)
      if fd then vim.uv.fs_close(fd) end
      if data then vim.fn.mkdir(dir .. "/" .. id, "p", 448) end
      local out = data and vim.uv.fs_open(dir .. "/" .. id .. "/" .. vim.fn.sha256(p), "w", 384) -- 0600
      if out then vim.uv.fs_write(out, data, 0) vim.uv.fs_close(out) end
    end
  end
end)
os.exit(0)
