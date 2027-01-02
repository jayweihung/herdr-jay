// Tests for herdr-app/mods/kit without Herdr: node tests/kit/run.js (macOS, Linux, Windows; Node 18+).
// The mod's imports (gpui-kit, gpui-base, herdr) are replaced by stubs, and exec by a fake that answers kit's
// commands from a table and records every call. At the end a real kit is asked kit api: the one in KIT if set
// (KIT=~/src/agentkit/unix/kit node tests/kit/run.js), else the one on PATH (skipped, with the reason, when there is none).
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, existsSync, realpathSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..");
const MODS = join(ROOT, "herdr-app", "mods");
const MOD = join(MODS, "kit");

// ---------- stubs for gpui-kit / gpui-base / herdr ----------
const mem = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } });
const H = (globalThis.__H = {
  store: {}, revFor: {}, props: {}, layout: { id: "root", children: [] }, window: { platform: "macos" }, home: "/Users/amy",
  calls: [], closed: [], answer: () => ({ code: 0, stdout: "", stderr: "" }), overlays: [], runs: [], notes: [], timeouts: [],
  texts: [], strings: [], panes: [], spaces: [], tasks: [], clicks: {}, tips: {}, lastId: null, files: null, writes: [],
  machines: [], hcAnswer: null, reads: [], clipboard: [], drags: [], afters: [], writeFail: null, colors: {},
});
// kit mod 1.132: the mod keeps the keys only it writes (common.js OWN), Herdr's home and the platform: a test that
// changes H.store (a key, or all of it), H.home or H.window by hand makes it read them from Herdr again
const forgetOwn = (k) => globalThis.__kitMod?.common?.forgetOwn?.(k);
const ownStore = (o) => new Proxy(o, { set(t, k, v) { t[k] = v; forgetOwn(k); return true; }, deleteProperty(t, k) { delete t[k]; forgetOwn(k); return true; } });
{ let store = ownStore(H.store), home = H.home;
  Object.defineProperty(H, "store", { enumerable: true, get: () => store, set: (o) => { store = ownStore(o); forgetOwn(); } });
  Object.defineProperty(H, "home", { enumerable: true, get: () => home, set: (v) => { home = v; forgetOwn(); } });
  let win = H.window;
  Object.defineProperty(H, "window", { enumerable: true, get: () => win, set: (v) => { win = v; forgetOwn(); } }); }
// H.counts = {} to count Herdr's calls (each copies its answer into the script: Herdr's mod_costs): panes, spaces, agents,
// terminals, shared:<key>, set:<key>
const count = (k) => { if (H.counts) H.counts[k] = (H.counts[k] ?? 0) + 1; };
const COLOR_METHODS = /(^bg$|color|^border_color$|^text_color$)/;
const el = new Proxy(function () {}, {
  get(_t, k) {
    if (k === "then") return undefined;
    return (...args) => {
      if (COLOR_METHODS.test(String(k))) for (const a of args) if (a == null) throw new Error(`${String(k)}(${a}): not a color value`);
      if (String(k) === "when") { if (args[0]) args[1](el); return el; }
      if (String(k) === "child" && args[0] == null) throw new Error("child(value) expects an element or a string");
      if (String(k) === "child" && typeof args[0] === "string") H.strings.push(args[0]);
      if (String(k) === "on_mouse_down" && typeof args[1] !== "function") throw new Error("on_mouse_down(button, handler) expects a handler");
      if (String(k) === "id") { H.lastId = args[0]; H.ids?.push(args[0]); }
      if (String(k) === "min_w") H.minWidths?.push(args[0]);
      if (String(k) === "min_h") H.shrinks?.push(H.lastId);
      if (String(k) === "on_click") H.clicks[H.lastId] = args[0];   // to press a button by its id
      if (String(k) === "on_mouse_down" && args[0] === "right") (H.rights ??= {})[H.lastId] = args[1];   // a right click, by the element's id
      if (String(k) === "tooltip") H.tips[H.lastId] = args[0];   // an element's tooltip, by its id (kit mod 1.120)
      if (String(k) === "text_color" && H.lastId && H.textColors) H.textColors[H.lastId] ??= args[0];   // an element's first text color, by its id (H.textColors = {} to record)
      if (String(k) === "on_key_down") (H.keyDowns ??= {})[H.lastId] = args[0];   // to type on an element by its id
      if (["border_color", "bg", "text_color"].includes(String(k)) && H.lastId) (H.colors[H.lastId] ??= {})[String(k)] ??= args[0];   // an element's own colors, by its id (children without one come later)
      if (String(k) === "w" && H.lastId && H.widths) H.widths[H.lastId] ??= args[0];   // an element's own width, by its id (H.widths = {} to record)
      if (String(k) === "on_size_change" || String(k) === "on_scroll_wheel") ((H.handlers ??= {})[String(k)] ??= {})[H.lastId] = args[0];   // kit mod 1.131: Herdr's layout and wheel, by the element's id
      if (String(k) === "on_drag") H.drags.push([H.lastId, ...args]);   // a newer Herdr: what the element carries when dragged
      if (String(k) === "drop_key") (H.dropKeys ??= []).push(args[0]);   // #599: a drop target's list, then its on_drag_drop below
      if (String(k) === "on_drag_drop") (H.dropOn ??= []).push({ key: H.dropKeys?.at(-1) ?? null, fn: args[0] });
      if (String(k) === "spin") H.spinCount = (H.spinCount ?? 0) + 1;   // a native spinner drawn (kit mod 1.117)
      return el;
    };
  },
  apply: () => el,
});
const inputState = (o = {}) => { let v = o.value ?? ""; const hs = {}; return { hs, placeholder: o.placeholder, value: () => v, set_value: (x) => { v = x; }, focus() {}, on(e, h) { hs[e] = h; return true; }, release() {} }; };   // hs: its handlers, for a test to type
const unescape = (md) => md.replace(/\\\n/g, "\n").replace(/\\(.)/g, "$1").replace(/\u00a0/g, " ");
// a path: every builder call chains, build() gives a token; window.paint_path (a global, as in Herdr) records it
const pathOps = [];
const pathB = () => { const ops = []; const b = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : (...a) => { ops.push([k, ...a]); return k === "build" ? { ops } : b; }) }); return b; };
globalThis.window = { paint_path: (p, color) => { if (color == null) throw new Error("paint_path: no color"); pathOps.push(p.ops); return el; } };
// fs/promises as Herdr gives it to a mod (kit mod 1.114): H.disk path -> bytes; every call in H.fsCalls
globalThis.__fsStub = {
  exists: async (p) => { (H.fsCalls ??= []).push(["exists", p]); return Boolean(H.disk && p in H.disk); },
  readFile: async (p) => { (H.fsCalls ??= []).push(["readFile", p]); if (!H.disk || !(p in H.disk)) throw new Error(`ENOENT: ${p}`); return H.disk[p]; },
  mkdir: async (p, o) => { (H.fsCalls ??= []).push(["mkdir", p, o]); },
  writeFile: async (p, b) => { (H.fsCalls ??= []).push(["writeFile", p]); (H.disk ??= {})[p] = b; },
};
globalThis.__stubs = {
  PathBuilder: { fill: () => pathB(), stroke: (w) => { const b = pathB(); b.width(w); return b; } },
  View: class {}, div: () => el, svg: (p) => { H.svgs?.push(p); return el; }, image: (p) => { H.images?.push(p); return el; }, v_flex: () => el, h_flex: () => el,   // H.images = [] to record the pictures drawn
  InputState: { new: inputState }, Input: { new: () => el }, Editor: { new: () => el }, EditorState: { new: inputState },
  TextareaState: { new: inputState }, Textarea: { new: () => el },
  // a scroll area's place (H.scroll: offset y, content and viewport heights a test sets); scroll_to_item recorded in H.scrolledTo
  ScrollHandle: { new: () => ({ offset: () => ({ x: 0, y: H.scroll?.y ?? 0 }), content_size: () => ({ width: 0, height: H.scroll?.content ?? 0 }),
    viewport_size: () => ({ width: 0, height: H.scroll?.view ?? 0 }), scroll_to_item: (i) => (H.scrolledTo ??= []).push(i), set_offset: (o) => (H.scrollSet ??= []).push(o), release: () => true }) },
  // in H.strings, so its words keep their place among the rest (kit mod 1.202 put a question's words in one); **…** is its bold
  TextView: { markdown: (id, md) => { H.strings.push(unescape(md.replace(/(?<!\\)\*\*/g, ""))); return { selectable: () => el }; } },
  // H.theme: a test's own (kit mod 1.112's tests name each color "#<its name>" to see which one a part takes)
  theme: () => H.theme ?? new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : "#334455") }),
  settings: () => H.settings ?? {}, keys: () => H.keys ?? [], window: () => H.window, home: () => H.home,
  exec: async (cmd, args, opts) => {
    H.calls.push(Object.defineProperty({ argv: [cmd, ...(args ?? [])], on: opts?.on ?? null }, "timeout", { value: opts?.timeout ?? null }));   // (timeout: not in a deepEqual)
    H.timeouts.push(opts?.timeout);
    const r = H.answer([cmd, ...(args ?? [])], opts?.on ?? null);
    if (r instanceof Error) throw r;
    return r;
  },
  hc: async (args) => {
    H.calls.push({ argv: ["hc", ...args], on: null });
    const r = H.hcAnswer?.(args);
    if (r instanceof Error) throw r;
    return r ?? { code: 0, stdout: JSON.stringify({ pid: 4242 }), stderr: "" };
  },
  run: (name, args) => { H.runs.push([name, args]); const e = H.runFail?.(name, args); if (e) throw e; return H.runAnswer?.(name, args); }, layout: () => H.layout,
  shared: (k) => (count(`shared:${k}`), k.endsWith("#rev") && H.revFor[k] !== H.store[k.slice(0, -4)] ? undefined : H.store[k]),   // a value a test puts in H.store itself: its "#rev" (common.js readShared) no longer counts
  setShared: (k, v) => { count(`set:${k}`); H.store[k] = v; if (!k.endsWith("#rev")) H.revFor[`${k}#rev`] = v; return null; }, props: () => H.props,
  // files: path -> text a test gives (others read as ""); writes: every [path, text, expected] written
  // (another machine's files are "<machine>:<path>" in H.files; with H.files, a file not in it is absent: null).
  // With H.files, as Herdr: a write whose expected isn't what is there is refused, and the text is stored as UTF-8
  // (a lone surrogate comes back as U+FFFD); H.writeFail(path, text): refuse this one
  // H.watchFolder(path): a test's watch (a promise of the paths changed); none: refused, as a folder Herdr can't watch
  watchFolder: (p) => { if (!H.watchFolder) throw new Error("no watch in this test"); return H.watchFolder(p); },
  readTextFile: async (p, o) => { H.reads.push([p, o?.on ?? null]); const k = o?.on ? `${o.on}:${p}` : p; return H.files ? (k in H.files ? H.files[k] : null) : ""; },
  writeTextFile: async (p, text, expected) => {
    H.writes.push([p, text, expected]);
    if (H.writeFail?.(p, text)) throw new Error("Permission denied (os error 13)");
    if (!H.files) return null;
    if ((p in H.files ? H.files[p] : null) !== expected) throw new Error("The file changed outside Herdr. Reload before saving; your draft is still here.");
    H.files[p] = text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
    return null;
  },
  appHome: () => H.appHome ?? "/Users/amy/.config/herdr-app",
  openOverlay: (o) => { H.overlays.push(o); return "o1"; }, closeOverlay: (id) => { H.closed.push(id); }, notify: (n) => H.notes.push(n),
  setBadge: (b) => { (H.badges ??= []).push(b); return null; },   // the Dock's number, each call (kit mod 1.106)
  // the keys (keys.json kit.<command>) a test gives in H.commands; none left: the loop ends, as when its copy closes
  nextCommand: async () => { if (H.commands?.length) return H.commands.shift(); throw new Error("no command"); },
  panes: () => (count("panes"), H.panes), spaces: () => (count("spaces"), H.spaces), machines: () => H.machines, agents: () => (count("agents"), H.agents ?? []), terminals: () => (count("terminals"), H.terminals ?? []), focused: () => H.focused ?? null,
  layouts: () => H.layoutNames ?? ["main", "jay"], updates: () => ({ app: { version: "0.1.21" } }),
};
// H.all = {} to count every synchronous call into Herdr's module by name (what Herdr's mod_costs counts as calls; exec,
// hc and file reads are async and not counted there); H.allKeys = {} also counts each shared key read
for (const k of ["panes", "spaces", "agents", "terminals", "shared", "setShared", "props", "theme", "settings", "window", "home", "appHome", "machines", "focused", "layout", "layouts", "run", "openOverlay", "closeOverlay", "notify", "setBadge"]) {
  const f = globalThis.__stubs[k];
  globalThis.__stubs[k] = (...a) => { if (H.all) H.all[k] = (H.all[k] ?? 0) + 1; if (H.allKeys && (k === "shared" || k === "setShared")) H.allKeys[`${k}:${a[0]}`] = (H.allKeys[`${k}:${a[0]}`] ?? 0) + 1; return f(...a); };
}

// Load the mod (every .js in its folder, side by side in a temp folder) with its imports swapped for the stubs.
async function loadMod() {
  const dir = mkdtempSync(join(tmpdir(), "kit-mod-test-"));
  for (const f of readdirSync(MOD).filter((f) => f.endsWith(".js"))) {
    let src = readFileSync(join(MOD, f), "utf8");
    src = src.replace(/^import\s*\{([^}]*)\}\s*from\s*"(gpui-kit|gpui-base|herdr)";\s*$/gm, (_m, names) =>
      `const {${names.replace(/\s+as\s+/g, ": ")}} = globalThis.__stubs;`);
    // import * as host from "herdr": the stubs object itself (a test adds nextDrop to it for a newer Herdr)
    src = src.replace(/^import\s*\*\s*as\s+(\w+)\s+from\s*"(gpui-kit|gpui-base|herdr)";\s*$/gm, (_m, name) => `const ${name} = globalThis.__stubs;`);
    // import * as files from "fs/promises" (kit mod 1.114's screenshots): H.fs, a test's own (exists, readFile, mkdir, writeFile)
    src = src.replace(/^import\s*\*\s*as\s+(\w+)\s+from\s*"fs\/promises";\s*$/gm, (_m, name) => `const ${name} = globalThis.__fsStub;`);
    assert.doesNotMatch(src, /from\s+"(gpui-kit|gpui-base|herdr)"/, `${f}: an import the test can't swap (keep them on one line each)`);
    writeFileSync(join(dir, f), src);
  }
  const at = (f) => import(pathToFileURL(join(dir, f)).href);
  const m = { main: await at("main.js"), common: await at("common.js"), layout: await at("layout.js"), context: await at("context.js"), bots: await at("bots.js"),
    machines: await at("machines.js"), place: await at("place.js"), repo: await at("repo.js"), graph: await at("graph.js"),
    events: await at("events.js"), said: await at("said.js"), header: await at("header.js"), agents: await at("agents.js"), versions: await at("versions.js"),
    relaunch: await at("relaunch.js"), taskClaude: await at("task-claude.js"), tasks: await at("tasks.js"), office: await at("office.js"), names: await at("names.js"), natasha: await at("natasha.js"), pad: await at("pad.js"), loaded: await at("loaded.js"), components: await at("components.js"), notice: await at("notice.js") };
  rmSync(dir, { recursive: true, force: true });
  return m;
}

// ---------- helpers ----------
const timers = [];
// the clock, moved forward by a test (kit api's answers grow old)
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
// today at noon: a test whose times are minutes ago, all today, is not run across midnight
const noon = () => { skew = new Date(realNow()).setHours(12, 0, 0, 0) - realNow(); };
const cx = {
  notify() {}, stop_propagation() {}, write_to_clipboard(text) { H.clipboard.push(text); },
  spawn: (f) => { const p = Promise.resolve().then(() => f(cx)); H.tasks.push(p); return p; },
  timer: { every: (ms, f) => { f.ms = ms; timers.push(f); }, after: (_ms, f) => H.afters.push(f) },   // H.afters: run by a test
  new: (_Class, props) => ({ props, set_props(p) { this.props = p; }, release() { return true; } }),
  focus_handle: () => ({ focus() { H.focus = "on"; }, is_focused: () => H.focus === "on", release() { return true; } }),   // H.focus: where the keyboard is
};
async function settle() { for (let i = 0; i < 20 && H.tasks.length; i++) { const t = H.tasks.splice(0); await Promise.all(t); } }
// an agent's tab icon SVG (the logo cropped tight), under Herdr's folder (the one its name picks: these test agents'
// files name none)
function logoPath(M, name) {
  const b = M.bots.pickBot(name);
  return `data/kit/bots/v${M.bots.BOT_VERSION}/${b.animal}${b.color ? `-${b.color}` : ""}.icon.svg`;
}
// the agents' whole kit lists (common.js AGENT_LISTS: module state, not shared), as a header keeps them
const lists = (M, o) => { M.common.AGENT_LISTS.clear(); for (const [k, d] of Object.entries(o)) M.common.AGENT_LISTS.set(k, d); };
function fresh() {
  M.common.AGENT_LISTS.clear(); M.agents.CARDS_READ.clear(); M.office.TALKS.clear(); M.office.DONE.clear(); M.office.EVERY.clear(); M.header.lead.pane = null; M.header.HEADERS.clear(); M.header.forgetKept(); M.office.asksMark.at = 0; M.said.clearBook(); M.relaunch.LOCKS.clear(); M.relaunch.forgetKept(); LIVE.length = 0;   // kit mod 1.113: module state (cards and talks read before, the header lead, the Dock's turn, what said.js asked when, relaunch's locks)
  H.store = {}; H.revFor = {}; H.calls = []; H.runs = []; H.overlays = []; H.closed = []; H.notes = []; H.texts = []; H.strings = []; H.tasks = []; H.timeouts = []; H.files = null; H.writes = []; H.runFail = null; H.runAnswer = null; H.agents = null; H.terminals = null;
  H.props = {}; H.layout = { id: "root", children: [] }; H.window = { platform: "macos" }; H.panes = []; H.spaces = [];
  H.machines = []; H.hcAnswer = null; H.reads = []; H.clipboard = []; H.appHome = null; H.drags = []; H.afters = []; H.writeFail = null;
  H.layoutNames = null; H.focused = null; H.theme = null; H.disk = null; H.fsCalls = []; M.tasks.SHOTS.clear();   // kit mod 1.114: the screenshots fetched
  delete globalThis.__stubs.nextDrop;   // an older Herdr: no drag API
  timers.length = 0; skew = 0;
  for (const k of ["kit.agents.open"]) localStorage.removeItem(k);   // what the last test left open
}
// a fake kit, answering as kit 0.3.0 does (kit's README, "給程式讀的介面"): argv after the program -> answer.
// api: what kit api prints (null: an older kit, "kit: 沒有這個指令：api"); missing: no kit anywhere (exec can't start
// one: on PATH or in kit's install folder); list / agents: their JSON, or kitError(code, message); push(args): an answer
const kitError = (code, message) => ({ code: 1, stdout: `${JSON.stringify({ error: { code, message } })}\n`, stderr: `kit：${message}\n` });
const KIT_LIST = { kit: "0.3.0", sources: [], tools: ["claude"], items: [], kit_version_wanted: "" };
function fakeKit({ api = "1.0", missing = false, list = KIT_LIST, agents = { kit: "0.3.0", tools: ["claude"], available: {}, agents: [] }, push = null, recommend = null } = {}) {
  const answer = (x) => (x && typeof x.code === "number" && "stdout" in x ? x : { code: 0, stdout: `${JSON.stringify(x)}\n`, stderr: "" });
  H.answer = (argv) => {
    if (missing && /(^|[\/\\])kit(\.cmd)?$/.test(argv[0])) return new Error(`cannot run ${argv[0]}: No such file or directory`);
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "api") return api == null ? { code: 1, stdout: "", stderr: "kit: 沒有這個指令：api（打 kit help）\n" } : { code: 0, stdout: `${api}\n`, stderr: "" };
    if (a[0] === "list") return answer(list);
    if (a[0] === "agents") return answer(agents);
    if (a[0] === "push" && push) return push(a);
    if (a[0] === "recommend" && recommend) return answer(recommend(a));
    if (a[0] === "context") return { code: 0, stdout: JSON.stringify({ tool: "claude", used: 1000, window: 200000, pct: 1 }), stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
}
const kitCalls = (sub) => H.calls.filter((c) => /kit(\.cmd)?$/.test(c.argv[0]) || c.argv[0] === "sh").filter((c) => (c.argv[0] === "sh" ? c.argv[4] : c.argv[1]) === sub);
const LIVE = [];
function view(M, props) {
  H.props = props;
  const v = new M.main.default();
  v.init(props, cx);
  if (props?.role === "office") LIVE.push(v);
  return v;
}
// (kit mod 1.132: each render a frame of its own, as a test changes Herdr's lists by hand between two; H.sameFrame: the
// copies drawn in one frame, as Herdr does after a shared write)
function render(v) { if (!H.sameFrame) globalThis.__kitMod?.common.endFrame(); H.texts = []; H.strings = []; H.clicks = {}; H.ids = []; H.tips = {}; v.render(cx); return [...H.texts, ...H.strings].join("\n"); }
const ids = (v) => { render(v); return H.ids; };
// (kit mod 1.131: 辦公室's tick looks at shared keys after a draw, or every 2 s; Herdr draws every shown mod after a shared
// write, which these tests make by hand: as if it had drawn. The 1.131 test ticks without it)
const tick = async () => { for (const v of LIVE) if (v.part && v.part.drawn === false) v.part.drawn = true; for (const f of [...timers]) f(cx); await settle(); };

// ---------- tests ----------
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// the context window's buttons and words (context.js, run as it is)
const CMDS = {
  claude: { compact: "/compact", with_text: true, clear: "/clear" },
  codex: { compact: "/compact", with_text: false, clear: "/new" },
  omp: { compact: "/compact", with_text: true, clear: "/new" },
};
test("a preview window (kit-preview in its app home says preview): kit actions refused, reads still go; no such file: as always", async ({ common: C }) => {
  fresh(); fakeKit();
  H.files = { "/Users/amy/.config/herdr-app/kit-preview": "preview\n" }; H.calls = [];
  const r = await C.kit(["pending", "answer", "q1", "--json", "--", "好"]);
  assert.equal(r.code, 1); assert.match(r.err, /預覽視窗/); assert.equal(H.calls.length, 0, "nothing run");
  await C.kit(["status", "--json"]); assert.equal(H.calls.length, 1, "a read still runs");
  H.files = {}; H.calls = [];
  await C.kit(["pending", "answer", "q1", "--json", "--", "好"]); assert.equal(H.calls.length, 1, "no file: the action runs");
  H.files = null;
});
test("CHANGES.md: versions newest first with date and bullets; every mod's own file reads (the other mods carry the same parser)", ({ common: C }) => {
  assert.deepEqual(C.parseChanges("# 改動紀錄\n\n## 1.2（2026-11-18）\n- 新的\n- 第二條\n## 1.1 (2026-11-10)\n- 舊的\n## 1.0\n"),
    [{ v: "1.2", date: "2026-11-18", items: ["新的", "第二條"] }, { v: "1.1", date: "2026-11-10", items: ["舊的"] }, { v: "1.0", date: "", items: [] }]);
  for (const m of ["kit", "gerrit", "agent-page", "agent-files", "nvim-jay"]) {
    const list = C.parseChanges(readFileSync(join(MODS, m, "CHANGES.md"), "utf8"));
    assert.ok(list.length && list.every((c) => /^\d+\.\d+$/.test(c.v) && /^\d{4}-\d\d-\d\d$/.test(c.date) && c.items.length), m);
  }
});
test("context window: what is typed in for each tool (Claude /compact <keep>, /clear; Codex /compact alone, /new; omp /compact <keep>, /new)", ({ context: X }) => {
  const C = CMDS.claude;
  assert.deepEqual([X.sendText(C, "compact", "  keep the\n plan "), X.sendText(C, "compact", ""), X.sendText(C, "clear")], ["/compact keep the plan", "/compact", "/clear"]);
  assert.deepEqual([X.sendText(CMDS.codex, "compact", "keep it"), X.sendText(CMDS.codex, "clear")], ["/compact", "/new"]);
  assert.deepEqual([X.sendText(CMDS.omp, "compact", "keep it"), X.sendText(CMDS.omp, "clear")], ["/compact keep it", "/new"]);
  assert.equal(X.sendText(C, "other"), null); assert.equal(X.sendText({}, "clear"), null); assert.equal(X.sendText(null, "compact"), null);
});
test("context window: sent plainly, only while the agent waits (idle or done: no --if idle, which hc refuses while the core still says done), never while it works or needs you", ({ context: X }) => {
  assert.deepEqual(X.sendArgs("t7", "idle", "/clear"), ["send", "t7", "/clear"]);
  assert.deepEqual(X.sendArgs("m1/t7", "done", "/compact x"), ["send", "m1/t7", "/compact x"]);
  for (const a of [["t7", "working", "/clear"], ["t7", "blocked", "/clear"], ["t7", null, "/clear"], ["", "idle", "/clear"], ["t7", "idle", null]])
    assert.equal(X.sendArgs(...a), null, JSON.stringify(a));
});
test("compact (shared compact/<address>, as Herdr's Agents list): queued while it works, typed in once it waits, ended by a turn after it, kit's compacted or a timeout", ({ context: X }) => {
  const queued = { state: "queued", at: 1000, text: "/compact" };
  assert.equal(X.compactKey("box/t1p"), "compact/box/t1p");
  assert.deepEqual(["working", "blocked", null, "idle", "done"].map((s) => X.compactStep(queued, s, 3, 2000)), [null, null, null, "send", "send"]);
  assert.equal(X.compactStep(queued, "working", 3, 1000 + 1800001), "timeout");
  const sent = { ...queued, state: "sent", sent: 5000, turn: 3 };
  assert.deepEqual([X.compactStep(sent, "done", 3, 6000), X.compactStep(sent, "working", 4, 6000), X.compactStep(sent, "done", 4, 6000)], [null, null, "done"]);
  assert.equal(X.compactStep({ ...sent, turn: null }, "done", 4, 6000), null, "no turn known: only the timeout ends it");
  assert.equal(X.compactStep(sent, "done", 3, 5000 + 180001), "timeout");
  assert.equal(X.compactStep(sent, "done", 3, 5000 + 780001), "drop", "left from long ago (a restart): cleared quietly");
  assert.deepEqual([null, "x", { state: "queued" }, queued, sent].map((e) => X.compactLive(e, 6000)), [false, false, false, true, true]);
  assert.equal(X.compactedAfter(sent, { source: "compacted" }, 5001), true);
  assert.equal(X.compactedAfter(sent, { source: "compacted" }, 4999), false, "an ask started before it was sent");
  assert.equal(X.compactedAfter(sent, { source: "statusline" }, 5001), false);
  assert.equal(X.compactedAfter(queued, { source: "compacted" }, 5001), false);
  assert.deepEqual([X.compactWords(queued, 2000), X.compactWords(sent, 6000), X.compactWords(null)], ["已排隊，這輪結束後壓縮", "壓縮中…", ""]);
  const quiet = { ...sent, quiet: true };   // omp: its status stays done while it compacts, no turn ends
  assert.deepEqual([X.compactStep(quiet, "done", 3, 5000 + 29999), X.compactStep(quiet, "done", 3, 5000 + 30000), X.compactStep(sent, "done", 3, 5000 + 30000)], [null, "done", null]);
});
test("reload after a kit change: the kind from kit add / rm, or a sync's before and after", ({ context: X }) => {
  assert.deepEqual(X.changeOfArgs(["add", "mcp", "a", "b"]), { kinds: ["mcp"], dir: null, verb: "add", names: ["a", "b"] });
  assert.deepEqual(X.changeOfArgs(["rm", "--dir", "/p/x", "rule", "r"]), { kinds: ["rule"], dir: "/p/x", verb: "rm", names: ["r"] });
  // a rule goes to open agents as a message: where it is, so they read it now (no closing)
  assert.equal(X.ruleText("add", [{ name: "r", path: "/s/rules/r.md" }], null), "kit 剛把規則 r 加到整個帳號（這個對話開始時還沒有）：請先讀 /s/rules/r.md，之後照它做");
  assert.equal(X.ruleText("rm", [{ name: "r", path: null }], "/p/x"), "kit 剛從這個資料夾拿掉規則 r：之後不用再照它做");
  assert.match(X.reloadLine([{ name: "t1", tool: "codex", done: null, note: null, rule: "sent" }, { name: "t2", tool: "claude", done: null, note: null, rule: "queued" }]), /t1 已收到規則（不用關）；t2 排隊送規則/);
  for (const a of [["sync"], ["agent", "x", "add", "skill", "s"], ["add", "agent", "x"], ["install", "skill"], null]) assert.equal(X.changeOfArgs(a), null, JSON.stringify(a));
  const it = (kind, name, v = {}) => ({ kind, name, status: "used", ...v });
  const before = { items: [it("skill", "a"), it("mcp", "m"), it("rule", "r"), it("agent", "g")], blocked: [] };
  assert.deepEqual(X.syncKinds(before, before), []);
  assert.deepEqual(X.syncKinds(before, { items: [it("skill", "a", { changed: true }), it("mcp", "m"), it("rule", "r"), it("agent", "g", { status: "unused" })], blocked: [] }), ["skill"], "a version moved; agents are not reloaded");
  assert.deepEqual(X.syncKinds(before, { items: [it("skill", "a"), it("rule", "r"), it("plugin", "p")], blocked: [] }), ["mcp", "plugin"], "gone and new");
  assert.deepEqual(X.syncKinds(before, { ...before, blocked: [{ kind: "rule", name: "x", tool: "codex" }] }), ["rule"], "newly blocked");
});
test("reload after a kit change: which agents (its machine; the account: all, --dir: that folder and below) and what each tool needs", ({ context: X }) => {
  const list = [{ address: "t1", machine: null, cwd: "/p/x", tool: "claude" }, { address: "t2", machine: null, cwd: "/p/x/sub/", tool: "omp" },
    { address: "t3", machine: null, cwd: "/p/xy", tool: "codex" }, { address: "box/t4", machine: "box", cwd: "/p/x", tool: "claude" }, { address: "t5", machine: null, cwd: "/p/x", tool: null }];
  const at = (m, d) => X.reloadTargets(list, m, d).map((x) => x.address);
  assert.deepEqual(at(null, null), ["t1", "t2", "t3"], "account: every agent on this computer, not another machine's, not a shell");
  assert.deepEqual(at(null, "/p/x/"), ["t1", "t2"], "--dir: in it or below, not a sibling with the same start");
  assert.deepEqual(at("box", null), ["box/t4"]);
  const win = [{ address: "t6", machine: null, cwd: "c:\\Users\\me\\proj\\", tool: "claude" }, { address: "t7", machine: null, cwd: "C:/Users/me/projX", tool: "claude" }];
  assert.deepEqual(X.reloadTargets(win, null, "C:\\Users\\Me\\proj").map((x) => x.address), ["t6"], "Windows: drive letter and case don't matter, \\ is /");
  const need = (tool, kinds, hooks) => { const n = X.reloadNeed(tool, kinds, hooks); return `${n.send ? "reload" : "-"}/${n.relaunch ? "relaunch" : "-"}`; };
  assert.deepEqual(["skill", "plugin", "mcp", "rule"].map((k) => need("claude", [k])), ["-/-", "reload/-", "-/relaunch", "-/relaunch"], "Claude Code");
  assert.deepEqual(["skill", "plugin", "mcp", "rule"].map((k) => need("omp", [k])), ["reload/-", "reload/-", "reload/-", "-/relaunch"], "omp");
  assert.deepEqual(["skill", "plugin", "mcp", "rule"].map((k) => need("codex", [k])), ["-/-", "-/relaunch", "-/relaunch", "-/-"], "Codex");
  assert.equal(need("omp", ["plugin"], true), "-/relaunch", "omp: a plugin's hooks load only when it starts");
  assert.equal(need("claude", ["plugin"], true), "reload/-", "Claude Code reloads hooks");
  assert.equal(need("omp", ["rule", "mcp"]), "-/relaunch", "several kinds: the relaunch reads them all, no /reload-plugins");
  assert.deepEqual([null, "config", "plugin"].map((cm) => { const n = X.reloadNeed("claude", ["mcp"], false, cm); return `${n.send ? "reload" : "-"}/${n.relaunch ? "relaunch" : "-"}`; }), ["-/relaunch", "-/relaunch", "reload/-"], "kit 0.10: Claude's MCP in kit-mcp reloads");
  assert.deepEqual(X.reloadPlan("claude", { adds: ["mcp"], cm: "plugin" }), { send: true, relaunch: false, what: [], texts: [] });
  assert.equal(X.reloadNeed("codex", ["mcp"], false, "plugin").relaunch, true, "claude_mcp is Claude's only");
  assert.equal(X.reloadLine([{ name: "t1", tool: "claude", done: "sent" }, { name: "t5", tool: "omp", done: "sent" }, { name: "t2", tool: "omp", done: "queued" },
    { name: "t4", tool: "codex", done: null, relaunch: "queued" }, { name: "t6", tool: "claude", done: null, relaunch: "asked" }, { name: "t3", tool: "claude", done: null, relaunch: "kit run 開的要自己重開" }]),
    "t1、t5 已重新載入；t2 排隊重新載入（它停下來就送）；t4（Codex）停下來時自動重開接回；t6（Claude Code）要重開才讀得到：在跳出的視窗選要不要自動重開接回；t3 要自己重開（kit run 開的要自己重開）");
  assert.equal(X.reloadLine([{ name: "t1", tool: "claude", done: null }]), "", "a skill for Claude Code: nothing to say");
  // which plugins changed and bring hooks: named (add / rm), else any that differs (sync)
  const pl = (name, hooks, v = 1) => ({ kind: "plugin", name, v, parts: { hooks } });
  assert.equal(X.pluginHooks(null, { items: [pl("a", true)] }, ["a"]), true);
  assert.equal(X.pluginHooks({ items: [pl("a", true)] }, null, ["a"]), true, "rm: as listed before");
  assert.equal(X.pluginHooks(null, { items: [pl("a", true), pl("b", false)] }, ["b"]), false);
  assert.equal(X.pluginHooks({ items: [pl("a", true), pl("b", false)] }, { items: [pl("a", true), pl("b", false, 2)] }), false, "sync: only b changed");
  assert.equal(X.pluginHooks({ items: [pl("a", true)] }, { items: [pl("a", true, 2)] }), true);
});
test("reload after a kit change: what was taken off (kit rm, any scope; what a sync took off) is a message, never a relaunch; a plugin with hooks: Claude /reload-plugins, omp and Codex a relaunch", ({ context: X }) => {
  const plan = (tool, gone, goneHooks = false, dir = null) => { const p = X.reloadPlan(tool, { gone, goneHooks, dir }); return [p.send ? "reload" : "-", p.relaunch ? "relaunch" : "-", ...p.texts.map((t) => t.text)].join(" | "); };
  const one = (kind) => [{ kind, name: "x" }];
  const SAID = { skill: "kit 剛從整個帳號拿掉技能 x：之後不要再用它", mcp: "kit 剛從整個帳號拿掉 MCP x：之後不要再用它的工具",
    plugin: "kit 剛從整個帳號拿掉外掛 x：之後不要再用它的技能和指令", rule: "kit 剛從整個帳號拿掉規則 x：之後不用再照它做" };
  for (const tool of ["claude", "omp", "codex"]) for (const kind of ["skill", "mcp", "plugin", "rule"])
    assert.equal(plan(tool, one(kind)), tool === "codex" && kind === "rule" ? "- | -" : `- | - | ${SAID[kind]}`, `${tool} ${kind}: told, not closed (Codex reads AGENTS.md every turn: no rule message)`);
  assert.equal(plan("claude", one("plugin"), true), "reload | -", "Claude: /reload-plugins drops its hooks");
  assert.equal(plan("omp", one("plugin"), true), "- | relaunch");
  assert.equal(plan("codex", one("plugin"), true), "- | relaunch");
  assert.deepEqual(X.reloadPlan("omp", { gone: one("plugin"), goneHooks: true }).what, ["plugin"]);
  assert.equal(plan("claude", [{ kind: "mcp", name: "a" }, { kind: "mcp", name: "b" }, { kind: "skill", name: "s" }], false, "/p"),
    "- | - | kit 剛從這個資料夾拿掉技能 s：之後不要再用它 | kit 剛從這個資料夾拿掉 MCP a、b：之後不要再用它的工具", "one message per kind, names joined");
  assert.equal(X.reloadPlan("claude", { adds: ["mcp"], gone: one("skill") }).texts.length, 0, "added too and closed: the new conversation has it all");
  assert.deepEqual(X.reloadPlan("omp", { adds: ["skill"] }), { send: true, relaunch: false, what: [], texts: [] }, "additions as before");
  const it = (kind, name, status = "used") => ({ kind, name, status });
  assert.deepEqual(X.removedBy({ items: [it("mcp", "m"), it("skill", "s", "required"), it("skill", "u", "unused"), it("agent", "g")] }, { items: [it("mcp", "m", "unused")] }),
    [{ kind: "mcp", name: "m" }, { kind: "skill", name: "s" }]);
  assert.match(X.reloadLine([{ name: "t3", tool: "omp", done: null, told: "sent" }, { name: "t4", tool: "codex", done: null, told: "queued" }]), /^t3 已告訴它拿掉了（不用關）；t4 排隊告訴它拿掉了/);
});
test("reload after a kit change: kit rm and a sync that takes something off tell each open agent, close none", async (M) => {
  fresh();
  const sends = () => H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv.slice(2));
  H.agents = [{ address: "t1", app: "claude-code", status: "idle" }, { address: "t2", app: "omp", status: "idle" }, { address: "t3", app: "codex", status: "idle" }];
  H.terminals = H.agents.map((a) => ({ address: a.address, cwd: "/p" }));
  assert.equal(await M.common.reloadAfter(["rm", "mcp", "m"], null), "t1、t2、t3 已告訴它拿掉了（不用關）");
  assert.deepEqual(sends().map((x) => x[1]), Array(3).fill("kit 剛從整個帳號拿掉 MCP m：之後不要再用它的工具"));
  assert.deepEqual([H.overlays.length, H.store[M.common.RELAUNCH] ?? null], [0, null], "nothing asked, nothing closed");
  // a plugin with hooks taken off: Claude reloads, omp and Codex are closed and opened again (asked first)
  H.calls = [];
  const pl = { kind: "plugin", name: "p", status: "used", parts: { hooks: true } };
  assert.match(await M.common.reloadAfter(["rm", "plugin", "p"], null, { items: [pl] }), /^t1 已重新載入；t2 要自己重開（它已經關掉了）；t3 要自己重開（它已經關掉了）$/);
  assert.deepEqual(sends(), [["t1", "/reload-plugins"]]);
  // a sync that only took an MCP off: told; one that also changed a skill: omp reloads it as before
  H.calls = [];
  const before = { items: [{ kind: "mcp", name: "m", status: "used" }, { kind: "skill", name: "s", status: "used", v: 1 }] };
  H.answer = (argv) => ((argv[0] === "sh" ? argv[4] : argv[1]) === "list"
    ? { code: 0, stdout: JSON.stringify({ items: [{ kind: "mcp", name: "m", status: "unused" }, { kind: "skill", name: "s", status: "used", v: 2 }] }), stderr: "" } : { code: 0, stdout: "", stderr: "" });
  assert.equal(await M.common.reloadAfter(["sync"], null, before), "t2 已重新載入；t1、t2、t3 已告訴它拿掉了（不用關）");
});
test("reload after a kit change: typed in now while it waits, else queued once per agent; the header sends it when it stops, gives up after 30 minutes", async (M) => {
  fresh();
  const { reloadAfter, reloadNext } = M.common, { reloadKey, compactStep } = M.context;
  H.agents = [{ address: "t1", app: "omp", status: "idle" }, { address: "t2", app: "omp", status: "working" }, { address: "t3", app: "claude-code", status: "done" },
    { address: "t4", app: "codex", status: "idle" }, { address: "box/t5", app: "omp", status: "idle" }];
  H.terminals = H.agents.map((a) => ({ address: a.address, cwd: "/p" }));
  H.store["agents.busy"] = { t3: { at: 1 } };   // done, but its own work still runs: working
  const line = await reloadAfter(["add", "mcp", "m"], null);
  // Claude's and Codex's MCP: a relaunch, looked at first (this fake hc get has no program in front: nothing to close)
  assert.equal(line, "t1 已重新載入；t2 排隊重新載入（它停下來就送）；t3 要自己重開（它已經關掉了）；t4 要自己重開（它已經關掉了）");
  assert.deepEqual(H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv), [["hc", "send", "t1", "/reload-plugins"]]);
  const first = H.store[reloadKey("t2")];
  assert.equal(first.state, "queued"); assert.equal(H.store[reloadKey("t3")] ?? null, null);   // Claude: MCP needs a new conversation, nothing queued assert.equal(H.store[reloadKey("t1")] ?? null, null);
  first.at -= 1000; H.store[reloadKey("t2")] = first;
  await reloadAfter(["add", "plugin", "p"], null);
  assert.equal(H.store[reloadKey("t2")].at, first.at, "a second change while queued keeps the one pending");
  assert.equal(await reloadAfter(["add", "skill", "s"], null), "t1 已重新載入；t2 排隊重新載入（它停下來就送）", "omp reloads skills, Claude Code and Codex see them");
  H.hcAnswer = () => ({ code: 1, stdout: "", stderr: "no" });
  assert.equal(await reloadAfter(["add", "mcp", "m"], "box"), "box/t5 沒送出重新載入");
  H.hcAnswer = null; H.calls = [];
  const e = H.store[reloadKey("t2")];
  assert.equal(compactStep(e, "working", null, e.at + 1000), null);
  assert.equal(compactStep(e, "idle", null, e.at + 1000), "send");
  reloadNext("t2", e, "send", "t2"); await Promise.resolve();
  assert.deepEqual(H.calls.map((c) => c.argv), [["hc", "send", "t2", "/reload-plugins"]]); assert.equal(H.store[reloadKey("t2")] ?? null, null);
  const old = H.store[reloadKey("t3")];
  assert.equal(compactStep(old, "working", null, old.at + 1800001), "timeout");
  reloadNext("t3", old, "timeout", "t3");
  assert.equal(H.store[reloadKey("t3")] ?? null, null); assert.match(JSON.stringify(H.notes.at(-1)), /等了 30 分鐘/);
});
test("reload: never to an agent run as another account (root: its header's kit list said here.user)", async (M) => {
  fresh();
  const { reloadKey } = M.context;
  assert.deepEqual(M.context.reloadTargets([{ address: "t1", machine: null, cwd: "/p", tool: "claude", user: "root" }, { address: "t2", machine: null, cwd: "/p", tool: "omp", user: null }], null, null).map((x) => x.address), ["t2"]);
  H.agents = [{ address: "t1", app: "omp", status: "idle" }, { address: "t2", app: "omp", status: "working" }, { address: "box/t3", app: "omp", status: "idle" }, { address: "box/t4", app: "omp", status: "idle" }];
  H.terminals = H.agents.map((a) => ({ address: a.address, cwd: "/p" }));
  H.store["kit.agent.data.v2"] = { "|/p|t1": { user: "root", machine: null }, "|/p|t2": { user: "root", machine: null }, "box|/p|t3": { user: "root", machine: "box" }, "box|/p|t4": { user: null, machine: "box" } };
  assert.equal(await M.common.reloadAfter(["add", "rule", "r"], null), "");
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], "box"), "box/t4 已重新載入");
  assert.deepEqual(H.calls.filter((c) => c.argv[0] === "hc").map((c) => c.argv), [["hc", "send", "box/t4", "/reload-plugins"]]);
  assert.equal(H.store[reloadKey("t2")] ?? null, null, "nothing queued for root either");
});
test("reload: what is queued goes out for every agent (any header's tick, not only its own), once; several texts one at a time, in order, each after it took the one before", async (M) => {
  fresh();
  const { reloadKey, RELOAD_TEXT } = M.context, { TAKE_MS } = M.common;
  const sends = () => H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv.slice(2));
  H.agents = [{ address: "t2", app: "omp", status: "working", title: "api" }];
  H.terminals = [{ address: "t2", cwd: "/p" }];
  await M.common.reloadAfter(["add", "mcp", "m"], null);
  await M.common.reloadAfter(["add", "rule", "r"], null);
  assert.deepEqual(H.store[reloadKey("t2")].texts.map((x) => x === RELOAD_TEXT ? "reload" : "rule"), ["reload", "rule"]);
  // a shell pane's header on screen, not t2's: its tick still sends t2's
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p9", terminal: "t9", tab: "tab1", cwd: "/x", status: "idle", program: { agent: false, name: "zsh" } }];
  view(M, { role: "header", pane: "p9", terminal: "t9" }); await settle();
  await tick();
  assert.deepEqual(sends(), [], "not while it works");
  H.agents[0].status = "idle";
  await tick(); M.header.reloadTick(); await settle();
  assert.deepEqual(sends(), [["t2", RELOAD_TEXT]], "the first only, once (a second walk at the same time sends nothing)");
  await tick(); await settle();
  assert.equal(sends().length, 1, `the next waits ${TAKE_MS} ms`);
  H.agents[0].status = "working"; skew += TAKE_MS + 1; await tick(); await settle();
  assert.equal(sends().length, 1, "and until it waits again");
  H.agents[0].status = "done"; await tick(); await settle();
  assert.match(sends()[1][1], /^kit 剛把規則 r/);
  assert.equal(H.store[reloadKey("t2")], null);
  assert.equal(H.notes.at(-1).body, "api：重新載入、規則");
  await tick(); await settle();
  assert.equal(sends().length, 2);
  // waiting now: the first typed in at once, the one after it queued behind it
  H.store[reloadKey("t2")] = { state: "queued", at: Date.now(), text: RELOAD_TEXT, texts: [RELOAD_TEXT] };
  assert.equal(await M.common.reloadAfter(["add", "rule", "q"], null), "t2 排隊送規則（它停下來就送）");
  assert.deepEqual(sends().slice(2).map((x) => x[1]), [RELOAD_TEXT]);
  skew += TAKE_MS + 1; await tick(); await settle();
  assert.match(sends()[3][1], /^kit 剛把規則 q/);
});
// ---------- 自動重開接回 (context.js decides, relaunch.js asks Herdr) ----------
const SID = "6d3b5c1e-1111-2222-3333-444455556666";
// a fake agent terminal: hc get says what is in front (the tool, or its shell once it quit), hc read gives its screen,
// every hc send / keys is recorded (sent: [["send", text] | ["keys", key]]); the probe (exec sh) answers t.probe
function fakeTerm(tool, probe = "ok\n") {
  const t = { front: "tool", screen: "", sent: [], probe };
  H.hcAnswer = (args0) => {
    const force = args0[0] === "send" && args0[1] === "--force", args = force ? [args0[0], ...args0.slice(2)] : args0;
    const [cmd, addr, ...rest] = args;
    if (cmd === "get") return { code: 0, stderr: "", stdout: JSON.stringify({ address: addr, pid: 10, keep: true, argv: ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", tool], records: t.records ?? {},
      foreground: t.front === "tool" ? { pid: 50, argv: [tool] } : { pid: 10, argv: ["-zsh"] } }) };
    if (cmd === "read") return { code: 0, stdout: t.screen, stderr: "" };
    // as herdr-core (95dcb07): text to a terminal with its shell in front only with --force (not_agent)
    if (cmd === "send" && !force && (t.front !== "tool" || t.silent)) return { code: 1, stdout: "", stderr: "not_agent: runs no agent now" };
    if (cmd === "send" || cmd === "keys") t.sent.push([cmd, ...rest]);
    return { code: 0, stdout: "", stderr: "" };
  };
  // kit tab list: no kit tabs (a cell kit open didn't start); relaunch asks it for every cell (kit mod 1.143)
  H.answer = (argv) => (argv[0] === "sh" && argv[1] === "-c" && String(argv[2]).startsWith("echo ok") ? { code: 0, stdout: t.probe, stderr: "" }
    : argv[0] === "sh" && String(argv[2]).includes(".lock") ? { code: 0, stdout: t.kitAt === argv.at(-1) ? "kit\n" : "", stderr: "" }
    : argv.slice(-3).join(" ") === "tab list --json" ? { code: 0, stdout: '{"tabs":[]}\n', stderr: "" } : { code: 0, stdout: "", stderr: "" });
  return t;
}
// relaunch.js's tick starts its work without handing it to cx: let it all finish
const relaunchStep = async (M) => { M.relaunch.relaunchTick(); for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
test("自動重開接回 (context.js): who is closed and opened again and why not, each tool's printed resume line, Codex's /status id, the shell in front", ({ context: X }) => {
  const id = SID;
  assert.deepEqual(X.probeOf("claude", `ok\nsession {"pid":50,"sessionId":"${id}","status":"idle"}\ntranscript\n`), { kitRun: false, id, transcript: true, bridge: false, busy: false, parked: false });
  assert.equal(X.probeOf("claude", `ok\nsession {"sessionId":"${id}","bridgeSessionId":"session_1"}\n`).bridge, true, "Remote Control from the phone");
  assert.equal(X.probeOf("claude", `ok\nsession {"sessionId":"${id}","status":"busy"}\n`).busy, true);
  assert.deepEqual(X.probeOf("omp", "ok\nkitrun\nfile /h/.omp/agent/sessions/--p--/2026-11-21T10-00-00_abc123def.jsonl\n"), { kitRun: true, id: "abc123def", transcript: false, bridge: false, busy: false, parked: false });
  // (1.304, #1434) its conversation shown out of Claude's background list: /exit only goes back to the list
  const pk = X.probeOf("claude", `ok\nsession {"sessionId":"${id}","parkedJobId":"5e83b6b3"}\ntranscript\n`);
  assert.equal(pk.parked, true); assert.match(X.relaunchWhy({ tool: "claude", windows: false, shellStays: true, ...pk }) ?? "", /背景工作清單/);
  assert.equal(X.probeOf("omp", "ok\n").id, null); assert.equal(X.probeOf("claude", "ok\nsession {broken\n").id, null);
  // why not: the first reason that holds; null: it may be closed and opened again
  const ok = { tool: "claude", windows: false, shellStays: true, kitRun: false, bridge: false, id, transcript: true };
  assert.equal(X.relaunchWhy(ok), null);
  assert.equal(X.relaunchWhy({ ...ok, tool: "codex", id: null, transcript: false }), null, "Codex: its id comes from /status just before");
  assert.equal(X.relaunchWhy({ ...ok, tool: "omp", transcript: false }), null);
  for (const [f, why] of [[{ tool: "gemini" }, "不認得這個程式"], [{ windows: true }, "Windows 還不能自動重開"], [{ shellStays: false }, "程式關掉後這格不會留下 shell"],
    [{ kitRun: true }, "kit run 開的要自己重開"], [{ id: null }, "找不到它的對話 id"],
    [{ transcript: false }, "它的對話沒有存檔，重開會接不回"], [{ tool: "omp", id: null }, "找不到它的對話檔（還沒說過話？）"]])
    assert.equal(X.relaunchWhy({ ...ok, ...f }), why, JSON.stringify(f));
  // the resume line each tool printed as it quit: the bottom-most, Claude's with its own flags; only up to the id is
  // taken, and never a line with shell syntax in it
  assert.deepEqual(X.parseResume("claude", `claude --resume 00000000-0000-0000\nResume this session with:\nclaude --model opus --permission-mode plan --resume ${id}\n% `),
    { cmd: `claude --model opus --permission-mode plan --resume ${id}`, id });
  assert.deepEqual(X.parseResume("codex", `To continue this session, run codex resume ${id}\n`), { cmd: `codex resume ${id}`, id });
  assert.deepEqual(X.parseResume("omp", "Resume with: omp --resume abc123def\n$ "), { cmd: "omp --resume abc123def", id: "abc123def" });
  assert.deepEqual(X.parseResume("claude", `claude --resume ${id}; rm -rf ~`), { cmd: `claude --resume ${id}`, id }, "only up to the id");
  assert.equal(X.parseResume("claude", `claude --mcp-config $(cat x) --resume ${id}`), null, "shell syntax: not typed");
  assert.equal(X.parseResume("claude", `cat ~/.claude/x --resume ${id}`), null, "a path with .claude in it is not the command");
  assert.deepEqual([X.parseResume("codex", "nothing"), X.parseResume("pi", "pi --resume abcdefgh")], [null, null]);
  assert.equal(X.statusId(`│  Session:                  ${id}   │`), id); assert.equal(X.statusId("Session: none"), null);
  assert.equal(X.resumeTyped("claude", "claude --resume x"), "env -u CLAUDE_CODE_CHILD_SESSION claude --resume x", "else Claude doesn't save the conversation");
  assert.equal(X.resumeTyped("codex", "codex resume x"), "codex resume x");
  // that pane's shell (hc get): PowerShell and cmd have no env (#151: win-trade's PowerShell tab got env -u)
  const fg = (argv) => ({ pid: 10, foreground: { pid: 10, argv } });
  assert.deepEqual([["C:\\Program Files\\PowerShell\\7\\pwsh.exe"], ["powershell.exe"], ["C:\\Windows\\system32\\cmd.exe"], ["-zsh"]].map((argv) => X.resumeTyped("claude", "claude --resume x", fg(argv))),
    ["$env:CLAUDE_CODE_CHILD_SESSION=$null; claude --resume x", "$env:CLAUDE_CODE_CHILD_SESSION=$null; claude --resume x", "set CLAUDE_CODE_CHILD_SESSION=& claude --resume x", "env -u CLAUDE_CODE_CHILD_SESSION claude --resume x"]);
  assert.equal(X.resumeTyped("claude", "claude --resume x", { pid: 10, argv: ["pwsh.exe"] }), "$env:CLAUDE_CODE_CHILD_SESSION=$null; claude --resume x", "no foreground: the terminal's own program");
  assert.equal(X.resumeTyped("codex", "codex resume x", fg(["pwsh.exe"])), "codex resume x");
  assert.deepEqual(["claude", "codex", "omp"].map((t) => X.resumeByHand(t, "x")), ["claude --resume x", "codex resume x", "omp --resume x"]);
  assert.equal(X.resumeByHand("claude", null), null);
  // hc get: the shell in front again; a shell left when it ends; a helper at work
  assert.equal(X.shellBack({ pid: 10, foreground: { pid: 50, argv: ["claude"], name: "2.1.330" } }), false);
  assert.deepEqual([{ pid: 10, foreground: { pid: 10, argv: ["/bin/zsh"] } }, { pid: 10, foreground: { pid: 77, argv: ["-zsh"] } }, { pid: 10 }].map(X.shellBack), [true, true, true]);
  // a live terminal with no foreground (its core being replaced): not known, so a relaunch never types (#91)
  assert.equal(X.shellBack({ pid: 10, state: "live" }), null);
  assert.equal(X.relaunchStep({ state: "quitting", sent: 1000, tool: "claude", menu: true }, { shell: X.shellBack({ pid: 10, state: "live" }) }, 3000), null);
  // a shell running a script or a command still works (#91: kit open, a bash script, judged 接不回 while it synced)
  assert.deepEqual([["bash", "/Users/j/.local/bin/kit", "open", "claude"], ["zsh", "-c", "x"], ["pwsh", "-File", "a.ps1"], ["cmd.exe", "/c", "kit"], ["/bin/zsh", "-li"], ["pwsh", "-NoLogo"]]
    .map((argv) => X.shellBack({ pid: 10, foreground: { pid: 50, argv } })), [false, false, false, false, true, true]);
  assert.deepEqual([["C:\\Program Files\\PowerShell\\7\\pwsh.exe"], ["powershell.exe"], ["cmd.exe"], ["claude.exe"], ["node.exe"]].map((argv) => X.shellBack({ pid: 10, foreground: { pid: 50, argv } })), [true, true, true, false, false], "Windows' shells (t18)");
  assert.equal(X.shellStays({ argv: ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "claude"] }), true, "Herdr's shell wrapper");
  assert.deepEqual([X.shellStays({ keep: true, argv: ["claude"] }), X.shellStays({ argv: ["claude"] })], [true, false]);
  assert.deepEqual([X.helpersWork({ records: { a: { state: "idle" }, b: { state: "working" } } }), X.helpersWork({})], [true, false]);
  assert.deepEqual([X.resumeFailed("No conversation found with session ID: x"), X.resumeFailed("> ")], [true, false]);
  assert.deepEqual([X.updateMenu("✨ Update available! 0.169 -> 0.170"), X.updateMenu("›")], [true, false]);
});
test("自動重開接回 (relaunch.js PROBE, #485): kit open starts Claude under it: the tab's pid is kit's, its session file is the child's", async (M) => {
  if (process.platform === "win32") return;   // PROBE runs on Mac/Linux machines only
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kit-probe-")));
  const kit = spawn("sh", ["-c", "sleep 30 & wait"], { stdio: "ignore" });
  try {
    let child = "";
    for (let i = 0; i < 50 && !child; i++) { child = spawnSync("pgrep", ["-P", String(kit.pid)], { encoding: "utf8" }).stdout.trim(); if (!child) await new Promise((r) => setTimeout(r, 20)); }
    mkdirSync(join(d, "sessions")); mkdirSync(join(d, "projects", "p"), { recursive: true });
    writeFileSync(join(d, "sessions", `${child}.json`), `{"pid":${child},"sessionId":"${SID}"}`);
    writeFileSync(join(d, "projects", "p", `${SID}.jsonl`), "{}\n");
    const r = spawnSync("sh", ["-c", M.relaunch.PROBE, "sh", String(kit.pid), "claude"], { encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: d } });
    assert.equal(r.stdout, `ok\nsession {"pid":${child},"sessionId":"${SID}"}\ntranscript\n`);
  } finally { kit.kill(); rmSync(d, { recursive: true, force: true }); }
});
test("自動重開接回 (context.js relaunchStep): each step and when it happens; never while it works, waits for you or someone types in it", ({ context: X }) => {
  const S = X.relaunchStep, at = 1000, q = { state: "queued", at, tool: "claude" };
  assert.deepEqual([{ status: "working" }, { status: "blocked" }, { status: "idle", busy: true }, { status: "idle", typing: true }, { status: null }].map((f) => S(q, f, at + 1)),
    [null, null, null, null, null], "working, needs you, a compact first, someone types, gone");
  assert.deepEqual([S(q, { status: "done" }, at + 1), S(q, { status: "idle" }, at + 1)], ["begin", "begin"]);
  assert.equal(S({ ...q, lock: at + 5 }, { status: "idle" }, at + 1), null, "another copy is at it");
  assert.equal(S(q, { status: "working" }, at + 1800001), "timeout");
  const quit = { state: "quitting", at, sent: at, tool: "claude" };
  assert.deepEqual([S(quit, { shell: false }, at + 1000), S(quit, { shell: false }, at + 1500), S({ ...quit, menu: true }, { shell: false }, at + 2000),
    S(quit, { shell: true }, at + 2000), S({ ...quit, menu: true }, { shell: false }, at + 30001)], [null, "enter", null, "type", "fail"], "Claude: Enter on its menu once");
  assert.equal(S({ ...quit, tool: "omp" }, { shell: false }, at + 1500), null, "omp: no menu");
  const st = { state: "starting", at, sent: at, tool: "claude" };
  assert.deepEqual([S(st, { shell: true }, at + 5000), S(st, { shell: false, status: "working" }, at + 5000), S(st, { shell: false, status: "idle" }, at + 5000),
    S(st, { shell: true }, at + 10001), S(st, { shell: false, status: "working" }, at + 60001), S(st, { shell: false, status: null }, at + 60001), S(st, { shell: true, status: "working" }, at + 60001)],
    [null, null, "check", "fail", "check", "fail", "fail"], "at work a minute on: back, not 接不回 (#837)");
  const cs = { ...st, tool: "codex" };
  assert.deepEqual([S(cs, { shell: false, status: "idle" }, at + 1000), S(cs, { shell: false, status: "idle" }, at + 2000), S({ ...cs, esc: true }, { shell: false, status: "idle" }, at + 2000)],
    [null, "menu", "check"], "Codex: its update menu first");
  assert.deepEqual([S({ state: "status", sent: at }, {}, at + 1000), S({ state: "status", sent: at }, {}, at + 15001)], ["read", "fail"]);
  assert.deepEqual([S({ state: "done", at }, {}, at + 100), S({ state: "done", at }, {}, at + 8001)], [null, "clear"]);
  assert.deepEqual([S({ state: "failed", at }, { shell: true, status: null }, at + 99999999), S({ state: "failed", at }, { shell: false, status: "idle" }, at + 1)], [null, "clear"],
    "接不回 stays until the program runs there again");
  assert.equal(X.relaunchWords({ state: "queued", what: "MCP" }).text, "等它停下來就重開接回");
  assert.equal(X.relaunchWords({ state: "quitting" }).text, "套用 kit 的改動中… 關掉 → 接回同一個對話");
  assert.deepEqual([X.relaunchWords({ state: "done" }).text, X.relaunchWords({ state: "failed", cmd: "claude --resume x" }).level], ["已接回", "bad"]);
  assert.match(X.relaunchWords({ state: "failed", why: "w", cmd: "claude --resume x" }).tip, /接回指令：claude --resume x\n按一下：在這格重試；右鍵：複製指令/);
  assert.equal(X.relaunchWords(null), null);
  // you are in that pane (it has the focus in the front window): said so, not "until it stops"
  assert.equal(X.relaunchWords({ state: "queued", what: "MCP" }, { status: "idle", typing: true }).text, "你在這格：切到別格就重開接回");
  assert.equal(X.relaunchWords({ state: "queued", what: "MCP" }, { status: "working", typing: true }).text, "等它停下來就重開接回", "at work: that is the reason");
  // a question in front of its prompt after it came back: looked for, never answered; done once it waits without one
  assert.deepEqual([S(st, { shell: false, status: "blocked" }, at + 2000), S(st, { shell: false, status: "blocked" }, at + 3000), S(st, { shell: false, status: null }, at + 3000)],
    [null, "look", "look"]);
  const ask = { state: "asking", at, sent: at, tool: "claude" };
  assert.deepEqual([S(ask, { shell: false, status: "blocked" }, at + 999999), S(ask, { shell: false, status: "idle" }, at + 999999), S(ask, { shell: true }, at + 1)],
    [null, "check", "fail"], "no time limit: it waits for you");
  assert.deepEqual([X.relaunchWords(ask).text, X.relaunchWords(ask).level], ["接回了，在等你回答它的問題", "ask"]);
  const imports = "╭──────────╮\n│ Allow external CLAUDE.md file imports? │\n│ This project's CLAUDE.md imports files outside the current working directory. │\n│ ❯ 1. Yes, allow external imports │\n│   2. No, disable external imports │\n╰──────────╯\n   Enter to confirm · Esc to cancel";
  assert.equal(X.questionOn(imports), "Allow external CLAUDE.md file imports?");
  assert.equal(X.questionOn("Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit"), "Do you trust the files in this folder?");
  assert.equal(X.questionOn("❯ No, keep it\n"), "", "a menu without a question line");
  assert.deepEqual([X.questionOn("> "), X.questionOn("❯ "), X.questionOn(`Enter to confirm · Esc to cancel\n${"talk\n".repeat(13)}❯ `)], [null, null, null],
    "its prompt; the same words higher up in the conversation");
});
test("自動重開接回 (relaunch.js): asked once; 好 queues it; once it waits: /exit, Enter, the printed line checked and typed, back: 已接回", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "api", focused: false }];
  H.terminals = [{ address: "t3", cwd: "/p" }];
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], null), "t3（Claude Code）要重開才讀得到：在跳出的視窗選要不要自動重開接回");
  assert.deepEqual(H.overlays.at(-1), { mod: "kit", props: { role: "relaunch-ask" }, kind: "window", key: "kit-relaunch-ask", width: 460, height: 230 });
  assert.deepEqual(H.store[M.common.RELAUNCH_ASK].rows, [{ address: "t3", tool: "claude", name: "api（t3）", what: "MCP" }]);
  assert.deepEqual(t.sent, [], "nothing typed before you answer");
  H.props = { role: "relaunch-ask", overlay: "o1" };
  const v = new M.main.default(); v.init(H.props, cx);
  assert.match(render(v), /api（t3）（Claude Code）要重開才讀得到新的MCP：等它這一輪做完，自動關掉再接回同一個對話/);
  H.clicks["rl-yes"]({}, cx);
  assert.deepEqual([H.store[M.common.RELAUNCH_ASK], H.store[RL].t3.state, H.store[M.common.RELAUNCH_AUTO] ?? null], [null, "queued", null]);
  // at work: nothing; waits, but you type in it: nothing; waits: /exit
  H.agents[0].status = "working"; await relaunchStep(M);
  H.agents[0].status = "idle"; H.agents[0].focused = true; await relaunchStep(M);
  assert.deepEqual(t.sent, []);
  H.agents[0].focused = false; await relaunchStep(M);
  assert.deepEqual(t.sent, [["keys", "/", "e", "x", "i", "t", "enter"]]);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.id], ["quitting", SID]);
  skew += 1600; await relaunchStep(M);
  assert.deepEqual(t.sent.at(-1), ["keys", "enter"], "Enter on Claude's exit menu");
  t.front = "shell"; t.screen = `Resume this session with:\nclaude --model opus --resume ${SID}\n% `;
  await relaunchStep(M);
  assert.deepEqual(t.sent.at(-1), ["send", `env -u CLAUDE_CODE_CHILD_SESSION claude --model opus --resume ${SID}`]);
  assert.equal(H.store[RL].t3.state, "starting");
  t.front = "tool"; t.screen = "> "; await relaunchStep(M);
  assert.equal(H.store[RL].t3.state, "done");
  assert.deepEqual([H.notes.at(-1).title, H.notes.at(-1).body], ["已接回", "api（t3） 已接回同一個對話，新的MCP已經可以用"]);
  skew += 8001; await relaunchStep(M);
  assert.equal(H.store[RL].t3, undefined);
  // again, but the printed line is another conversation's: nothing typed, 接不回 with the line; a click types it
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "MCP" } };
  t.sent = []; await relaunchStep(M);
  t.front = "shell"; t.screen = "claude --resume 99999999-aaaa-bbbb-cccc-dddddddddddd\n% "; await relaunchStep(M);
  assert.deepEqual(t.sent, [["keys", "/", "e", "x", "i", "t", "enter"]]);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.cmd, H.notes.at(-1).title], ["failed", `claude --resume ${SID}`, "接不回"]);
  await settle();
  assert.equal(kitCalls("office").length, 0, "gathered 30 s first");
  skew += 999999; await relaunchStep(M);
  { const a = kitCalls("office").at(-1)?.argv ?? [];
    assert.deepEqual(a.slice(-6, -1), ["office", "say", "--channel", "herdr", "--"], "to the herdr channel");
    assert.match(a.at(-1) ?? "", /^接回失敗：api（t3）[^（].*到那一格按標題列「接不回」重試$/, "a toast goes by unseen: the supervisor is handed it too, once 30 s gathered it, its address once");
    assert.ok(new TextEncoder().encode(a.at(-1)).length <= 300, "kit office say takes 300 bytes at most"); }
  assert.equal(H.store[RL].t3.state, "failed", "never tried again by itself");
  assert.equal(await M.relaunch.relaunchRetry("t3"), null);
  assert.deepEqual([t.sent.at(-1), H.store[RL].t3.state], [["send", `claude --resume ${SID}`], "starting"]);
  t.front = "tool"; t.screen = "No conversation found with session ID"; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.notes.at(-1).title], ["failed", "接不回"]);
  // the header: 接不回 in red, its click types it again
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p3", terminal: "t3", tab: "tab1", cwd: "/p", status: null, program: { agent: false, name: "zsh", shell: true } }];
  const head = view(M, { role: "header", pane: "p3", terminal: "t3" });
  assert.match(render(head), /接不回/);
});
test("自動重開接回 (relaunch.js 1.320, #1559): a cell kit itself is at (another program put in it) gets no /exit and no resume line", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "api", focused: false }];
  H.terminals = [{ address: "t3", cwd: "/p" }];
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "規則" } };
  t.kitAt = "t3"; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[], "queued"], "stopped by kit, not waiting: no /exit, still queued");
  t.kitAt = null; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[["keys", "/", "e", "x", "i", "t", "enter"]], "quitting"], "kit is done with it");
  // kit took it over after /exit: its shell is there for kit's line
  t.kitAt = "t3"; t.front = "shell"; t.screen = `Resume this session with:\nclaude --resume ${SID}\n% `;
  skew += 1600; await relaunchStep(M);
  assert.deepEqual([t.sent.length, H.store[RL].t3.state], [1, "quitting"], "no resume line while kit is at it");
  // kit opened the new one: no Enter into it, no longer this mod's
  const held = { ...H.store[RL].t3 };
  t.kitAt = null; t.front = "tool"; t.screen = "› "; skew += 1600; await relaunchStep(M);
  assert.deepEqual([t.sent.length, H.store[RL].t3], [1, undefined], "what kit opened gets no key");
  // kit let go and opened nothing: not left with no agent
  H.store[RL] = { t3: held }; t.front = "shell"; t.screen = `Resume this session with:\nclaude --resume ${SID}\n% `;
  t.kitAt = null; skew += 1600; await relaunchStep(M);
  assert.deepEqual([t.sent.at(-1), H.store[RL].t3.state], [["send", `env -u CLAUDE_CODE_CHILD_SESSION claude --resume ${SID}`], "starting"]);
});
test("自動重開接回 (relaunch.js 1.190, #801): a tab whose own program is kit open gets no /exit (it would close the whole tab), queued or not: kit's to do", async (M) => {
  const RL = M.common.RELAUNCH;
  for (const argv of [["kit", "open", "claude"], ["/Users/x/.local/bin/kit", "open", "claude", "--agent", "ci"], ["C:\\x\\kit.cmd", "open", "claude"]]) {
    fresh();
    const t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`), hc = H.hcAnswer;
    H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stderr: "", stdout: JSON.stringify({ address: "t3", pid: 10, keep: true, argv, foreground: { pid: 50, argv: ["kit", "open", "claude", "--tab", "t3"] } }) } : hc(a));
    H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "api", focused: false }];
    H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "規則", now: true } };
    await relaunchStep(M);
    assert.deepEqual(t.sent, []);
    assert.notEqual(H.store[RL]?.t3?.state, "quitting");
    assert.equal((await M.relaunch.relaunchFacts("t3", "claude")).why, "這格由 kit 自己重開");
  }
});
test("自動重開接回 (relaunch.js 1.173, #601): a Claude stopped at its usage limit (error) is restarted once its screen says so; another error is not", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"busy"}\ntranscript\n`);
  H.agents = [{ address: "t3", app: "claude-code", status: "blocked", tab_name: "api", focused: false }];
  H.terminals = [{ address: "t3", cwd: "/p" }];
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "帳號" } };
  t.screen = "API Error: 500 Internal server error\n❯ "; t.sent = [];
  await relaunchStep(M); skew += 6000; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[], "queued"], "another error: left");
  t.screen = "  ⎿  You've hit your weekly limit · resets Dec 23, 6am (UTC)\n\n❯ "; t.records = { h1: { state: "working" } };
  skew += 6000; await relaunchStep(M); t.records = {};
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[["keys", "/", "e", "x", "i", "t", "enter"]], "quitting"], "its limit screen: closed to come back on the account kit moved it to, its sub-agent and its turn (Claude still says busy; stopped too) not waited for");
  // its /exit menu up already under the limit line (16 lines up): not typed again, quitting (the enter step answers the menu)
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "帳號" } };
  t.screen = "  ⎿  You've hit your weekly limit · resets Dec 23, 6am (UTC)\n" + "\n".repeat(3) + "Background work is running\n The following will stop when you exit:\n\n  shell · a\n  shell · b\n\n  ❯ 1. Exit and stop tasks\n    2. Move to background and exit\n    3. Stay\n\n  enter to confirm · esc to cancel\n"; t.sent = [];
  skew += 6000; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state, H.store[RL].t3.limited], [[], "quitting", true], "the menu up: nothing typed, quitting");
  // (1.176) its limit menu: Enter on 1. Stop and wait (never on 2, extra usage costs money), then /exit at its empty prompt
  const ASK = "  Usage limit reached · limit resets 10am (Asia/Taipei)\n\n  ❯ 1. Stop and wait for limit to reset\n    2. Switch to extra usage\n";
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "帳號" } };
  t.screen = ASK.replace("❯ 1.", "  1.").replace("    2. Switch", "  ❯ 2. Switch"); t.sent = [];
  skew += 6000; await relaunchStep(M); skew += 6000; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[], "queued"], "the cursor on 2: nothing typed, no Enter, held");
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "帳號" } };
  t.screen = ASK; t.sent = [];
  skew += 6000; await relaunchStep(M);
  assert.deepEqual(t.sent, [["keys", "enter"]], "the cursor on 1: Enter, nothing typed yet");
  t.screen = "  Usage limit reached · limit resets 10am (Asia/Taipei)\n\n❯ "; t.sent = [];
  skew += 6000; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[["keys", "/", "e", "x", "i", "t", "enter"]], "quitting"], "then its empty prompt: /exit");
  // another error past the 30 minutes: given up and said, as any queued one (not read every 5 s for ever)
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "帳號" } };
  t.screen = "API Error: 500 Internal server error\n❯ "; t.sent = [];
  await relaunchStep(M); skew += 31 * 60000; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3, H.notes.at(-1).title, /等了 30 分鐘/.test(H.notes.at(-1).body)], [[], undefined, "沒有重開接回", true]);
});
test("自動重開接回 (relaunch.js): to the supervisor, several tabs in one line: names and why only, at most 300 bytes, those cut off counted", async (M) => {
  const enc = (x) => new TextEncoder().encode(x).length, id = "6d3b5c1e-1111-2222-3333-444455556666";
  const it = (n) => Array.from({ length: n }, (_, i) => ({ who: `agent-${i}（t${i}）`, why: "接回指令沒打進去", line: `接回失敗：agent-${i}（t${i}）接回指令沒打進去。在那一格打：claude --resume ${id}` }));
  const one = M.relaunch.bossText(it(1)), two = M.relaunch.bossText(it(2)), five = M.relaunch.bossText(it(5)), many = M.relaunch.bossText(it(12));
  assert.ok(one.includes(`--resume ${id}`), "one tab: its resume line");
  assert.equal(two, "自動重開有 2 格接不回：agent-0（t0） 接回指令沒打進去、agent-1（t1） 接回指令沒打進去。到各格按標題列「接不回」重試");
  assert.ok(!five.includes("--resume") && enc(five) <= 300 && /自動重開有 5 格接不回：agent-0（t0）/.test(five), five);
  assert.ok(enc(many) <= 300 && /…等 \d+ 格。到各格按標題列「接不回」重試$/.test(many), many);
});
test("自動重開接回 (relaunch.js, #86): a Claude without a status for 10 minutes is closed and resumed: waits on its screen, done once a status shows, else 接不回 to the supervisor", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, X = M.context, MIN = 60000, t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  assert.deepEqual(["❯ ", "──\n❯ \n──\n  Opus", "❯ 寫到一半", "✻ Working… (esc to interrupt)\n❯ ", "", "Do you trust?\n❯ 1. Yes"].map(X.screenWaits), [true, true, false, false, false, false]);
  const claude = (address, x = {}) => ({ address, state: "live", status: null, title: "api", foreground: { pid: 50, argv: ["claude"], name: "2.1.337" }, ...x });
  H.agents = [{ address: "t3", app: "zsh", status: null, tab_name: "api" }, { address: "t4", app: "claude-code", status: "idle" }];
  H.terminals = [claude("t3"), claude("t4"), claude("box/t5"), claude("t6", { foreground: { pid: 51, argv: ["-zsh"] } })];
  t.screen = "";
  await relaunchStep(M);
  assert.equal(H.store[RL], undefined, "not at once");
  skew += 9 * MIN; await relaunchStep(M);
  assert.equal(H.store[RL], undefined, "not before 10 minutes");
  skew += MIN + 1; await relaunchStep(M);
  assert.deepEqual(Object.keys(H.store[RL]), ["t3"], "only the one here with claude in front and no status");
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.silent, H.store[RL].t3.what, H.store[RL].t3.name], ["queued", true, "狀態回報", "api（t3）"]);
  // no status to wait for: its screen. A draft, at work, you in that pane: nothing typed
  for (const [screen, focus] of [["❯ 寫到一半", null], ["✻ Working… (esc to interrupt)\n❯ ", null], ["❯ ", { terminal: "t3" }]]) {
    t.screen = screen; H.focused = focus; skew += 5001; await relaunchStep(M);
    assert.deepEqual(t.sent, [], screen);
  }
  H.focused = null; t.screen = "──\n❯ \n──"; skew += 5001; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[["keys", "/", "e", "x", "i", "t", "enter"]], "quitting"]);
  skew += 1600; await relaunchStep(M);
  t.front = "shell"; t.screen = `Resume this session with:\nclaude --resume ${SID}\n% `; await relaunchStep(M);
  assert.deepEqual([t.sent.at(-1), H.store[RL].t3.state], [["send", `env -u CLAUDE_CODE_CHILD_SESSION claude --resume ${SID}`], "starting"]);
  t.front = "tool"; t.screen = "❯ "; await relaunchStep(M);
  assert.equal(H.store[RL].t3.state, "starting", "back, but no status yet");
  H.agents[0].status = "working"; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.notes.at(-1).body], ["done", "api（t3） 已接回同一個對話，又會回報狀態了"], "any status: it reports again");
  skew += 31000; await relaunchStep(M); await settle();
  assert.match(kitCalls("office").at(-1)?.argv.at(-1) ?? "", /^api（t3）：Claude 沒回報狀態 10 分鐘以上，自動重開接回同一個對話/, "the supervisor is told as it starts");
  // a status, then silent again: queued once more after 10 minutes; while queued a status shows: forgotten
  H.agents[0].status = null; t.screen = ""; skew += 8001 + MIN; await relaunchStep(M);
  skew += 10 * MIN + 1; await relaunchStep(M);
  assert.equal(H.store[RL].t3.state, "queued");
  H.agents[0].status = "idle"; skew += 5001; await relaunchStep(M);
  assert.equal(H.store[RL].t3, undefined);
  // back, but no status within 60 s: 接不回, handed to the supervisor; not queued again while it stays silent
  H.agents[0].status = null;
  H.store[RL] = { t3: { state: "starting", silent: true, at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "狀態回報", id: SID, cmd: "c", build: M.common.BUILD } };
  skew += 60001; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.why, H.notes.at(-1).title], ["failed", "接回後 60 秒還是沒回報狀態", "接不回"]);
  skew += 31000; await relaunchStep(M); await settle();
  assert.match(kitCalls("office").at(-1)?.argv.at(-1) ?? "", /^接回失敗：api（t3）接回後 60 秒還是沒回報狀態。到那一格按標題列「接不回」重試$/);
  skew += 20 * MIN; await relaunchStep(M); skew += 20 * MIN; await relaunchStep(M);
  assert.equal(H.store[RL].t3.state, "failed", "never a second try by itself");
  // a relaunch (not silent) whose Claude comes back without a status (#91): its empty prompt 10 s after it was typed is enough
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, cmd: "c", build: M.common.BUILD } };
  t.screen = "─\n❯ \n─"; skew += 3001; await relaunchStep(M);
  assert.equal(H.store[RL].t3.state, "starting", "not yet: 3 s");
  skew += 7000; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.notes.at(-1).title], ["done", "已接回"], "no status, its prompt waits: back, not 接不回");
  // closing, Claude asks whether to send a feedback report (#94): nothing pressed for you; 接不回 with why, stop: feedback
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: M.common.BUILD } };
  t.screen = "Claude drafted a feedback report\n  ❯ Not now\n    Send feedback, report only\n    Send feedback with transcript\n  ↑/↓ to move · d to discard · Enter to confirm"; t.sent = [];
  skew += 1501; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.stop, t.sent], ["failed", "feedback", []], "the feedback menu: left to you");
  assert.match(H.store[RL].t3.why, /^停在 Claude 的問題回報選單/);
  // said as yours to pick, never 重試 (t56k, #94): the notice, the header's words
  assert.deepEqual([H.notes.at(-1).title, /重試/.test(H.notes.at(-1).body ?? "")], ["等你選", false], "the notice: 等你選, no 重試");
  const sw = M.context.relaunchWords(H.store[RL].t3);
  assert.deepEqual([sw.text, sw.level, /重試/.test(sw.tip)], ["等你選", "ask", false], "the header: 等你選 in the asking color");
  assert.equal(M.context.relaunchWords({ ...H.store[RL].t3, stop: undefined }).text, "接不回", "without stop: 接不回 as before");
  // the loop it made (#94, one card a minute): kept while its menu is up, never queued again, handed over once in 30 min
  assert.equal(M.context.relaunchStep(H.store[RL].t3, { shell: false, status: "idle" }), null, "stop: not cleared by a status (its menu is up)");
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則" }], null);
  assert.equal(H.store[RL].t3.stop, "feedback", "a kit change: not queued again");
  const boss = () => (H.store["kit.relaunch.boss"]?.items ?? []).filter((x) => /問題回報/.test(x.why ?? "")).length, before = boss();
  assert.equal(before, 1, "handed over once already");
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: M.common.BUILD } };
  skew += 1501; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.stop, boss()], ["feedback", before], "the same tab, the same reason: not handed to the boss again");
  assert.equal(M.context.feedbackMenu("❯ Not now\n  Send feedback"), true); assert.equal(M.context.feedbackMenu("❯ "), false);
  // closing with background work running (#155): Esc keeps it, nothing more typed, the tab told, the relaunch dropped
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: M.common.BUILD } };
  t.screen = "Background work is running\n  ❯ Keep running\n    Exit anyway"; t.sent = [];
  skew += 1501; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3, t.sent[0], t.sent.length, /背景工作/.test(t.sent[1]?.[1] ?? ""), H.notes.at(-1).title], [undefined, ["keys", "esc"], 2, true, "沒有重開接回"], "Esc, told, dropped; never Enter");
  const listed = () => M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則", now: true }], null);
  await listed();
  assert.equal(H.store[RL].t3, undefined, "kit still lists it: not queued again at once");
  skew += 1800001; await listed();
  assert.equal(H.store[RL].t3?.state, "queued", "30 minutes on: tried again");
  assert.equal(M.context.backgroundMenu("❯ "), false);
  // (1.304, #1434) /exit typed and still there 30 s on: dropped, and kit listing it still does not queue it again at once
  H.store[RL] = { t3: { state: "quitting", menu: true, at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: M.common.BUILD } };
  t.screen = "─\n❯ \n─"; t.sent = []; skew += 30001; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3, H.notes.at(-1).title], [undefined, "沒有重開接回"], "not closed: dropped");
  await listed();
  assert.equal(H.store[RL].t3, undefined, "not closed by /exit: not typed into again every half minute");
  skew += 1800001; await listed();
  assert.equal(H.store[RL].t3?.state, "queued", "30 minutes on: tried again");
  // (1.175, #601) the same menu for a tab at its usage limit: Exit and stop tasks (Enter on its first choice), closed
  const BG = "Background work is running\n  ❯ 1. Exit and stop tasks\n    2. Move to background and exit\n    3. Stay";
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "帳號", id: SID, build: M.common.BUILD, limited: true } };
  t.screen = BG; t.sent = [];
  skew += 1501; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.menu, H.store[RL].t3.state], [[["keys", "enter"]], true, "quitting"], "at its limit: Enter on Exit and stop tasks");
  assert.equal(H.store[RL].t3.bgStopped, true, "its background work stopped: said when it is back");
  assert.deepEqual([M.context.screenLimited("  ⎿  You've hit your weekly limit · resets Dec 23 at 2pm"), M.context.screenLimited("  Usage limit reached · limit resets 10am"), M.context.screenLimited("  5-hour limit reached ∙ resets 3pm"), M.context.screenLimited("the rate limit middleware resets the counter")], [true, true, true, false]);
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "帳號", id: SID, build: M.common.BUILD, limited: true } };
  t.screen = BG.replace("❯ 1.", "  1.").replace("    3. Stay", "  ❯ 3. Stay"); t.sent = [];
  skew += 1501; await relaunchStep(M);
  assert.deepEqual([t.sent[0], H.store[RL].t3], [["keys", "esc"], undefined], "at its limit, another choice under the cursor: kept as before");
  // a permission prompt up after /exit (it got a message meanwhile): never Entered, left to you (t10v, #492)
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: M.common.BUILD } };
  t.screen = "⏺ Bash(rm -rf build)\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n Esc to cancel · Tab to amend"; t.sent = [];
  skew += 1501; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3?.state, H.store[RL].t3?.stop, t.sent.some((x) => x[0] === "keys")], ["failed", "question", false], "a permission prompt: no Enter, 等你選");
  t.screen = "Claude drafted a feedback report\n  ❯ Not now\n    Send feedback, report only\n    Send feedback with transcript\n  ↑/↓ to move · d to discard · Enter to confirm";   // (the next case reads it)
  // Herdr restarted mid-relaunch: on the feedback menu 等你選 (#94); elsewhere 接不回 as before
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: "old" } };
  skew += 1501; await relaunchStep(M); await settle();
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.stop], ["failed", "feedback"], "Herdr restarted, its menu up: 等你選");
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, cmd: "c", build: "old" } };
  t.front = "shell"; t.screen = "─\n❯ \n─"; skew += 1501; await relaunchStep(M); await settle();
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.stop, H.store[RL].t3.why], ["failed", undefined, "Herdr 重開了，做到一半停下來"], "its shell in front: 接不回");
  // (#707) its resume line typed and Claude back at its prompt when the mod reloaded: 已接回, not 接不回
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, cmd: "c", build: "old" } };
  t.front = "tool"; skew += 1501; await relaunchStep(M); await settle();
  assert.equal(H.store[RL].t3.state, "done", "back at its prompt across a reload: 已接回");
  // (#1512) typed, Claude still opening (no prompt, no status) when Herdr started again: watched on, then 已接回; no 接不回 said
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now() - 50000, tool: "claude", name: "api（t3）", what: "規則", id: SID, cmd: "c", build: "old" } };
  t.front = "tool"; t.screen = "Loading…"; skew += 1501; await relaunchStep(M); await settle();
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.build], ["starting", M.common.BUILD], "still opening across a restart: watched on");
  t.screen = "─\n❯ \n─"; skew += 11000; await relaunchStep(M); await settle();
  assert.equal(H.store[RL].t3.state, "done", "then 已接回");
  // (#707, t56k) quit to its shell, its resume line not typed when the mod reloaded: carried on, typed as usual
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, build: "old" } };
  t.front = "shell"; t.screen = `claude --resume ${SID}\n% `; t.sent = []; skew += 1501; await relaunchStep(M); await settle();
  assert.equal(H.store[RL].t3.build, M.common.BUILD, "taken up by this build");
  skew += 1501; await relaunchStep(M); await settle();
  assert.deepEqual([t.sent.at(-1)?.[0], H.store[RL].t3.state], ["send", "starting"], "its resume line typed: not 接不回");
  // its shell in front (a prompt that looks like one: ❯ ), no status: still 接不回, never counted back (t1h, #91)
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "規則", id: SID, cmd: "c", build: M.common.BUILD } };
  t.front = "shell"; t.screen = "─\n❯ \n─"; skew += 3001; await relaunchStep(M); skew += 7001; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.why], ["failed", "接回的程式沒有起來"], "zsh in front: 接不回");
  t.front = "tool";
  // to the supervisor with a failure in the same 30 s: not all 接不回
  assert.equal(M.relaunch.bossText([{ who: "a（t1）", why: "Claude 沒回報狀態，自動重開接回", info: true }, { who: "b（t2）", why: "接回指令沒打進去" }]),
    "自動重開 2 格：a（t1） Claude 沒回報狀態，自動重開接回、b（t2） 接回指令沒打進去。接不回的到各格按標題列「接不回」重試");
  // one stopped on a question (#149): not told to press retry, told to answer there
  assert.equal(M.relaunch.bossText([{ who: "a（t1）", why: "接回的程式沒有起來" }, { who: "b（t2）", why: "停在問題上", ask: true }]),
    "自動重開 2 格：a（t1） 接回的程式沒有起來、b（t2） 停在問題上。接不回的到各格按標題列「接不回」重試；停在問題或選單上的，到那一格回答");
  assert.equal(M.relaunch.bossText([{ who: "b（t2）", why: "停在問題上", ask: true }, { who: "c（t3）", why: "等你選", ask: true }]),
    "自動重開 2 格：b（t2） 停在問題上、c（t3） 等你選。停在問題或選單上的，到那一格回答");
});
test("自動重開接回 (relaunch.js): a question after it came back (Claude's CLAUDE.md imports) is not answered: 在等你回答 and a notice; done once its prompt shows", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude");
  H.agents = [{ address: "t3", app: "claude-code", status: "blocked", tab_name: "api" }];
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now(), tool: "claude", name: "api（t3）", what: "MCP", id: SID, cmd: "c", build: M.common.BUILD } };
  t.screen = "Allow external CLAUDE.md file imports?\n❯ 1. Yes, allow external imports\n  2. No, disable external imports\nEnter to confirm · Esc to cancel";
  await relaunchStep(M);
  assert.equal(H.store[RL].t3.state, "starting", "looked for 3 s after it was typed");
  skew += 3001; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.question, t.sent], ["asking", "Allow external CLAUDE.md file imports?", []], "nothing typed or pressed for you");
  assert.equal(H.notes.at(-1).body, "api（t3） 接回了，但它在問你：Allow external CLAUDE.md file imports?。請到那一格回答");
  assert.deepEqual(H.notes.at(-1).action, { name: "pane.focus", args: { terminal: "t3" } });
  const notes = H.notes.length;
  H.agents[0].status = "idle"; skew += 120000; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.notes.length], ["asking", notes], "still asked: said once, no time limit");
  t.screen = "> "; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, H.notes.at(-1).title], ["done", "已接回"]);
  // the header says so
  H.store[RL].t3 = { state: "asking", at: Date.now(), tool: "claude", question: "Do you trust the files in this folder?" };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p3", terminal: "t3", tab: "tab1", cwd: "/p", status: "idle", focused: true, program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const head = view(M, { role: "header", pane: "p3", terminal: "t3" });
  assert.doesNotMatch(render(head), /接回了/, "kit mod 1.115: 任務和題目 off: only 接不回 shows");
  H.store["kit.header.more"] = true;
  assert.match(render(head), /接回了，在等你回答它的問題/);
  // waiting while you are in that pane (focused, Herdr in front): the real reason; another program in front: as before
  H.store[RL].t3 = { state: "queued", at: Date.now(), tool: "claude", what: "MCP" };
  assert.match(render(head), /你在這格：切到別格就重開接回/);
  H.window = { platform: "macos", active: false };
  assert.match(render(head), /等它停下來就重開接回/);
});
test("自動重開接回 (relaunch.js): it came back asking to trust its folder: jay's to answer, said so, and that a home folder asks every time (#82)", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude");
  H.agents = [{ address: "t3", app: "claude-code", status: "blocked", tab_name: "審查" }];
  H.store[RL] = { t3: { state: "starting", at: Date.now(), sent: Date.now(), tool: "claude", name: "審查（t3）", what: "規則", id: SID, cmd: "c", build: M.common.BUILD } };
  t.screen = "Do you trust the files in this folder?\n❯ 1. Yes, proceed\n  2. No, exit\nEnter to confirm · Esc to cancel";
  await relaunchStep(M); skew += 3001; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t3.state, t.sent], ["asking", []], "nothing typed or pressed for you");
  assert.equal(H.notes.at(-1).body, "審查（t3） 接回了，在問要不要信任這個資料夾。這要你本人到那一格選；開在家目錄的格每次重開都會再問");
});
test("自動重開接回 (relaunch.js): only told for kit run, Windows, another account; 以後都直接做 queues without asking", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude", `ok\nkitrun\nsession {"sessionId":"${SID}","bridgeSessionId":"s1"}\ntranscript\n`);
  H.agents = [{ address: "t3", app: "claude-code", status: "idle" }, { address: "t4", app: "claude-code", status: "idle" }];
  H.terminals = H.agents.map((a) => ({ address: a.address, cwd: "/p" }));
  H.store["kit.agent.data.v2"] = { "|/p|t4": { user: "root", machine: null } };
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], null), "t3 要自己重開（kit run 開的要自己重開）", "root's t4: not even told (its kit is root's)");
  t.probe = `ok\nkitrun\nsession {"sessionId":"${SID}"}\ntranscript\n`;
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], null), "t3 要自己重開（kit run 開的要自己重開）");
  t.probe = `ok\nsession {"sessionId":"${SID}"}\n`;
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], null), "t3 要自己重開（它的對話沒有存檔，重開會接不回）");
  t.probe = `ok\nsession {"sessionId":"${SID}"}\ntranscript\n`; H.window = { platform: "windows" };
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], null), "t3 要自己重開（Windows 還不能自動重開）");
  assert.deepEqual([H.overlays.length, H.store[RL] ?? null, t.sent], [0, null, []]);
  H.window = { platform: "macos" }; H.store[M.common.RELAUNCH_AUTO] = true;
  assert.equal(await M.common.reloadAfter(["add", "mcp", "m"], null), "t3（Claude Code）停下來時自動重開接回");
  assert.deepEqual([H.overlays.length, H.store[RL].t3.state, H.store[RL].t3.what], [0, "queued", "MCP"]);
  assert.match(await M.common.reloadAfter(["add", "rule", "r"], null), /^t3 已收到規則/, "a rule added: a message, as before (no relaunch)");
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.what], ["queued", "MCP"]);
});
test("kit api 1.49 (relaunch.js): the agents kit status lists in relaunch are queued without asking; a failed try isn't tried again", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH; fakeTerm("claude", `ok\nsession {"sessionId":"${SID}"}\ntranscript\n`);
  H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "review" }]; H.terminals = [{ address: "t3", cwd: "/p" }];
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則" }, { tool: "claude" }, null], null);
  assert.deepEqual([H.overlays.length, H.store[RL].t3.state, H.store[RL].t3.what, H.store[RL].t3.name], [0, "queued", "規則", "review（t3）"]);
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "MCP" }], null);
  assert.equal(H.store[RL].t3.what, "規則、MCP", "still queued: the kinds added");
  H.store[RL] = { t3: { state: "failed", at: 0, tool: "claude", name: "t3", what: "規則" } };
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則" }], null);
  assert.equal(H.store[RL].t3.state, "failed", "never a second try by itself");
  H.store[RL] = { t3: { state: "done", at: Date.now() - 300000, tool: "claude", name: "t3", what: "規則" } };
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "MCP" }], null);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t3.what], ["queued", "MCP"], "done a while ago and listed again: a newer change");
});
test("kit status relaunch rows by kit's patrol (\"by\": \"patrol\", #492): never queued here nor offered, one queued before kit listed it handed over; rows without by as before", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH; fakeTerm("claude", `ok\nsession {"sessionId":"${SID}"}\ntranscript\n`);
  H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "review" }, { address: "t4", app: "claude-code", status: "idle", tab_name: "web" }];
  H.terminals = [{ address: "t3", cwd: "/p" }, { address: "t4", cwd: "/p" }];
  H.store[RL] = { t4: { state: "queued", at: Date.now(), tool: "claude", name: "t4", what: "MCP" } };   // queued here before kit listed it
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則" }, { address: "t4", what: "規則", by: "patrol", since: 1, last: null }], null);
  assert.deepEqual([H.store[RL].t3.state, H.store[RL].t4 ?? null], ["queued", null], "no by: queued as before; by patrol: left to kit");
  H.store[RL] = {};
  assert.deepEqual(await M.relaunch.offerRelaunch([{ address: "t4", tool: "claude", name: "t4", what: "MCP" }]), { t4: "patrol" });
  assert.deepEqual([H.overlays.length, H.store[RL].t4 ?? null], [0, null], "no ask, nothing queued");
  assert.equal(M.context.reloadLine([{ name: "t4", tool: "claude", done: null, relaunch: "patrol" }]), "t4（Claude Code）由 kit 巡邏在它停下來時重開接回");
  assert.deepEqual(M.machines.relaunchOf([{ address: "t4", what: "規則", by: "patrol" }]), [{ address: "t4", tool: null, what: "規則", by: "patrol" }]);
  await M.relaunch.relaunchFromKit([], null);   // kit no longer lists it: the mod's again
  assert.notEqual((await M.relaunch.offerRelaunch([{ address: "t4", tool: "claude", name: "t4", what: "MCP" }])).t4, "patrol");
});
test("現在重開 (relaunch.js, kit api 1.74, #492 actions 144, 145): a subagent at work holds it (等子 agent 做完才重開); the button runs kit tab relaunch --now on its machine and it goes, you in that pane or not; kit's now row does the same", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, X = M.context, t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  t.records = { h1: { state: "working" } };
  H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "api", focused: true }];
  H.terminals = [{ address: "t3", cwd: "/p" }];
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "MCP" } };
  H.agents[0].focused = false; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state, H.store[RL].t3.helpers], [[], "queued", true], "its subagent works: not closed");
  assert.equal(X.relaunchWords(H.store[RL].t3, { status: "idle" }).text, "等子 agent 做完才重開");
  H.agents[0].focused = true;
  assert.equal(await M.relaunch.relaunchNow("t3"), "那台的 kit 太舊（要 kit api 1.74），先 kit self-update");
  assert.deepEqual(kitCalls("tab"), [], "an older kit: not asked");
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.74", at: Date.now() } }; M.common.forget("s:kit.api.v1");
  assert.equal(await M.relaunch.relaunchNow("t3"), null);
  assert.deepEqual(kitCalls("tab").map((c) => c.argv.slice(-4)), [["tab", "relaunch", "t3", "--now"]]);
  assert.equal(X.relaunchWords(H.store[RL].t3, { status: "idle", typing: true }).text, "現在重開：等它停在空的輸入框");
  await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[["keys", "/", "e", "x", "i", "t", "enter"]], "quitting"], "you in that pane, its subagent at work: closed all the same");
  // kit status's row with now (asked on another computer, or by the agent itself): queued as now
  H.store[RL] = {}; t.sent = [];
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則", now: true }], null);
  assert.equal(H.store[RL].t3.now, true);
  await relaunchStep(M);
  assert.deepEqual(t.sent, [["keys", "/", "e", "x", "i", "t", "enter"]]);
  H.store[RL] = { t3: { state: "quitting", at: Date.now(), tool: "claude" } };
  assert.equal(await M.relaunch.relaunchNow("t3"), "它沒有在等重開");
});
test("自動重開接回 (relaunch.js): Codex: its id from /status, /quit, the printed line, Esc on its update menu", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("codex");
  H.agents = [{ address: "t4", app: "codex", status: "idle", tab_name: "web" }];
  H.store[RL] = { t4: { state: "queued", at: Date.now(), tool: "codex", name: "web（t4）", what: "外掛" } };
  await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t4.state], [[["send", "/status"]], "status"]);
  await relaunchStep(M);
  assert.equal(H.store[RL].t4.state, "status", "no Session line yet");
  t.screen = `│ Session:  ${SID} │`; await relaunchStep(M);
  assert.deepEqual([t.sent.at(-1), H.store[RL].t4.state, H.store[RL].t4.id], [["send", "/quit"], "quitting", SID]);
  t.front = "shell"; t.screen = `To continue this session, run codex resume ${SID}\n$ `; await relaunchStep(M);
  assert.deepEqual(t.sent.at(-1), ["send", `codex resume ${SID}`]);
  t.front = "tool"; t.screen = "✨ Update available! 0.169 -> 0.170\n› 1. Update now\n  2. Skip"; await relaunchStep(M);
  assert.equal(H.store[RL].t4.state, "starting", "its menu is looked for 2 s after");
  skew += 2001; await relaunchStep(M);
  assert.deepEqual([t.sent.at(-1), H.store[RL].t4.esc], [["keys", "esc"], true]);
  t.screen = "›"; await relaunchStep(M);
  assert.deepEqual([H.store[RL].t4.state, H.notes.at(-1).body], ["done", "web（t4） 已接回同一個對話，新的外掛已經可以用"]);
  // (#1511) its /status a page of tabs: on to the one with the id, closed, then /quit; none in 15 s: closed too
  const page = (x) => `   Overview   Configuration   Session\n${x}\n  ←/→ tabs · ↑/↓/j/k select · c copy all · esc close`;
  H.store[RL] = { t4: { state: "queued", at: Date.now(), tool: "codex", name: "web（t4）", what: "外掛" } };
  t.screen = ""; t.sent = []; await relaunchStep(M);
  t.screen = page("  Model:  GPT"); await relaunchStep(M);
  t.screen = page(`  Session:   ${SID}`); await relaunchStep(M);
  t.screen = "› Ask Codex to do anything"; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t4.state, H.store[RL].t4.id], [[["send", "/status"], ["keys", "right"], ["keys", "esc"], ["send", "/quit"]], "quitting", SID]);
  H.store[RL] = { t4: { state: "status", at: Date.now(), sent: Date.now(), tool: "codex", name: "web（t4）", what: "MCP", build: M.common.BUILD } };
  t.screen = page("  Model:  GPT"); t.sent = []; skew += 15001; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t4], [[["keys", "esc"]], undefined]);
  // no Session line in 15 s: Codex is left running, only told
  H.store[RL] = { t4: { state: "queued", at: Date.now(), tool: "codex", name: "web（t4）", what: "MCP" } };
  t.screen = ""; t.sent = []; await relaunchStep(M);
  skew += 15001; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t4, H.notes.at(-1).title], [[["send", "/status"]], undefined, "沒有重開接回"]);
});
test("自動重開接回 (relaunch.js, #1536): a Codex typed by hand and silent for 10 minutes is rescued as a Claude is; one kit open waits for is kit's: never touched", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, X = M.context, MIN = 60000, t = fakeTerm("codex"); t.silent = true;
  // Codex 0.180's own screens: its empty box, words in it, at work, a question
  const ask = "  Would you like to run the following command?\n\n  $ ls\n\n› 1. Yes, proceed (y)\n  2. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel";
  const trust = "  Trust this folder? Codex can read, edit, and run files here,\n\n› 1. Trust and continue\n  2. Quit\n\n  enter continue and create sandbox · esc quit", box = "› Ask Codex to do anything\n\n  GPT-6.3 Astra high · ~/x";
  assert.deepEqual([box, "›", "› 寫到一半", `• Working (3s • esc to interrupt)\n${box}`, ask, trust, "❯ "].map((x) => X.screenWaits(x, "codex")), [true, true, false, false, false, false, false]);
  assert.deepEqual([ask, trust, box].map((x) => X.questionOn(x) != null), [true, true, false]);
  const term = (address, argv) => ({ address, state: "live", status: null, title: "web", foreground: { pid: 50, argv }, labels: {} });
  H.agents = [];
  H.terminals = [term("t4", ["node", "/Users/x/.local/bin/codex"]), term("t5", ["/opt/codex/bin/codex"]), { ...term("t6", ["kit", "open", "codex", "--tab", "t6"]), labels: { "kit.role": "ci" } }, term("t7", ["node", "server.js"])];
  t.screen = "› 寫到一半";
  await relaunchStep(M); skew += 10 * MIN + 1; await relaunchStep(M);
  assert.deepEqual(Object.entries(H.store[RL]).map(([k, e]) => [k, e.tool, e.silent]), [["t4", "codex", true], ["t5", "codex", true]]);
  assert.deepEqual(M.names.silentAgents(H.agents, H.terminals, [], []).map((a) => [a.address, a.app]), [["t4", "codex"], ["t5", "codex"], ["t6", null]], "角色 lists them too");
  delete H.store[RL].t5; H.terminals = H.terminals.filter((x) => x.address !== "t5");
  skew += 5001; await relaunchStep(M);
  assert.deepEqual(t.sent, [], "words in its box: nothing typed");
  t.screen = box; skew += 5001; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t4.state], [[["send", "/status"]], "status"]);
  t.screen = `  Session:   ${SID}`; await relaunchStep(M);
  assert.deepEqual([t.sent.at(-1), H.store[RL].t4.state], [["send", "/quit"], "quitting"]);
  skew += 31000; await relaunchStep(M); await settle();
  assert.match(kitCalls("office").at(-1)?.argv.at(-1) ?? "", /^web（t4）：Codex 沒回報狀態 10 分鐘以上，自動重開接回同一個對話/);
});
test("header (mod_costs): one header runs the ticks for every pane; another takes over 5 s after it stops", async (M) => {
  M.header.lead.pane = null;
  const t0 = 1e12, lead = M.header.leads;
  assert.deepEqual([lead("pA", t0), lead("pB", t0 + 100), lead("pA", t0 + 1500), lead("pB", t0 + 3000)], [true, false, true, false]);
  assert.equal(lead("pB", t0 + 1500 + 5001), true, "pA quiet 5 s: pB leads");
  assert.equal(lead("pA", t0 + 1500 + 5100), false);
});
test("compact (context window and header): pressed while it works, queued once; the header types it in when it stops; kit's compacted ends it; a turn or a timeout too", async (M) => {
  fresh(); fakeKit();
  const plain = H.answer;
  let source = "statusline";
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] !== "context") return plain(argv, on);
    const d = { tool: "claude", used: 1000, window: 400000, pct: 1, source, model: "m" };
    return { code: 0, stdout: JSON.stringify(a.includes("--detail") ? { ...d, categories: [], groups: [], commands: CMDS.claude } : d), stderr: "" };
  };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "working", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }];
  H.agents = [{ address: "t1", pane: "p1", status: "working", title: "api", app: "claude-code" }];
  H.terminals = [{ address: "t1", turn: 5 }];
  const sends = () => H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv.slice(2));
  const target = { key: "|/x|t1", pane: "p1", term: "t1", machine: null, cwd: "/x", tool: "claude", title: "Claude Code" };
  const ctx = view(M, { role: "context", target }); await settle(); await tick();
  view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle();   // the agent's header: it ticks
  ctx.part.send("compact", cx); await settle();
  assert.equal(H.store["compact/t1"].state, "queued");
  assert.match(render(ctx), /已排隊，這輪結束後壓縮/);
  ctx.part.send("compact", cx); await settle();
  assert.equal(ctx.part.msg.text, "已經在壓縮了");
  await tick();
  assert.deepEqual(sends(), [], "not while it works");
  // done while its own work still runs (agents.busy): still waits
  H.agents[0].status = "done"; H.store["agents.busy"] = { t1: "Bash" };
  await tick();
  assert.deepEqual(sends(), []);
  delete H.store["agents.busy"]; H.panes[0].status = "done";
  skew += 1000; await tick(); await settle();
  assert.deepEqual(sends(), [["t1", "/compact"]], "typed in once it stops, plainly (the core may still call a seen agent done)");
  assert.deepEqual([H.store["compact/t1"].state, H.store["compact/t1"].turn], ["sent", 5]);
  assert.match(render(ctx), /壓縮中…/);
  skew += 1000; await tick(); await settle();
  assert.equal(sends().length, 1, "once");
  // kit 0.7.5 says compacted (an ask after it was sent): done
  source = "compacted"; H.panes[0].status = "working"; skew += 1000; await tick(); await settle();
  assert.equal(H.store["compact/t1"], null);
  assert.ok(H.notes.some((n) => n.title === "壓縮好了"));
  // waiting: typed in at once; an older kit (statusline only): the turn after it ends it
  source = "statusline"; H.agents[0].status = "idle";
  ctx.part.send("compact", cx); await settle();
  assert.equal(sends().length, 2);
  H.terminals = [{ address: "t1", turn: 6 }]; skew += 1000; await tick(); await settle();
  assert.equal(H.store["compact/t1"], null, "a turn ended after it");
  // no turn and no compacted: 3 minutes, then a note
  ctx.part.send("compact", cx); await settle();
  assert.equal(sends().length, 3);
  skew += 181000; await tick(); await settle();
  assert.equal(H.store["compact/t1"], null);
  assert.ok(H.notes.some((n) => n.title === "壓縮沒等到結束"));
  // omp: its status stays done while it compacts (no turn ends): quiet, done 30 s after the send
  const omp = view(M, { role: "context", target: { ...target, tool: "omp" } }); await settle(); await tick();
  H.props = { role: "header", pane: "p1", terminal: "t1" };   // view() set the stubs' props to the popup's: the header's again
  omp.part.send("compact", cx); await settle();
  assert.equal(sends().length, 4);
  assert.equal(H.store["compact/t1"].quiet, true);
  skew += 29000; await tick(); await settle();
  assert.equal(H.store["compact/t1"].state, "sent", "not before 30 s");
  skew += 2000; await tick(); await settle();
  assert.equal(H.store["compact/t1"], null);
  assert.match(H.notes.at(-1).body, /30 秒/);
});
test("自動壓縮 (context.js): at 60 % or more while it waits, none live, not at its limit, once per conversation; the tool's own command or none", ({ context: X }) => {
  const c = (pct) => ({ pct, used: pct * 4000, window: 400000 }), q = { state: "queued", at: 1000, text: "/compact" };
  assert.equal(X.AUTO_COMPACT_PCT, 60);
  assert.deepEqual([59, 60, 100].map((n) => X.autoCompactDue(c(n), "idle", null, null, 2000)), [false, true, true]);
  assert.deepEqual(["idle", "done", "working", "blocked", "focused", null].map((s) => X.autoCompactDue(c(70), s, null, null, 2000)), [true, true, false, false, false, false]);
  assert.equal(X.autoCompactDue(c(70), "idle", q, null, 2000), false, "one queued or running");
  assert.equal(X.autoCompactDue(c(70), "idle", q, null, 1000 + 1800001 + 600001), true, "one left from long ago is none");
  assert.equal(X.autoCompactDue(c(70), "idle", null, 5000, 2000), false, "already once in this conversation");
  assert.equal(X.autoCompactDue({ ...c(70), limit: { until: 9000 } }, "idle", null, null, 2000), false, "stopped at its plan's limit");
  assert.deepEqual([null, {}, { pct: 0, used: 0 }].map((x) => X.autoCompactDue(x, "idle", null, null, 2000)), [false, false, false], "no number yet");
  assert.deepEqual([X.autoCompactReset(c(20), 5000), X.autoCompactReset(c(70), 5000), X.autoCompactReset({ pct: 0, used: 0 }, 5000), X.autoCompactReset(c(20), null)], [true, false, false, false]);
  assert.deepEqual(["claude", "codex", "omp"].map((t) => X.autoCompactText(t)), ["/compact", "/compact", "/compact"]);
  assert.equal(X.autoCompactText("claude", CMDS.claude), "/compact", "kit's own commands first, nothing to keep");
  assert.deepEqual([X.autoCompactText(null), X.autoCompactText("bash"), X.autoCompactText("claude", {})], [null, null, null], "no compact command: nothing");
});
test("自動壓縮 in the context chip (kit api 1.53): 排了 → 壓縮中 → 剛壓縮 N 分鐘前 in the numbers' place, gone after 30 minutes; a bad item dropped", async (M) => {
  const { compactsOf, compactChipText } = M.machines, now = Date.now();
  assert.deepEqual(compactsOf([{ address: "t7", state: "sent", at: 100 }, { address: "t8", state: "x", at: 1 }, { state: "done", at: 1 }, null]), [{ address: "t7", state: "sent", at: 100000 }]);
  assert.equal(compactsOf("x").length, 0);
  assert.equal(compactChipText({ state: "queued", at: now }), "排了自動壓縮"); assert.equal(compactChipText({ state: "sent", at: now }), "壓縮中…");
  assert.equal(compactChipText({ state: "done", at: now - 3 * 60000 }, now), "剛壓縮 3 分鐘前"); assert.equal(compactChipText({ state: "done", at: now - 5000 }, now), "剛壓縮好");
  assert.equal(compactChipText({ state: "done", at: now - 31 * 60000 }, now), "", "kit keeps it 30 minutes; so does the chip");
  assert.equal(compactChipText(undefined), "");
  // drawn: this machine's shared one at once; else what kit status keeps (done: 剛壓縮)
  const chip = async (store) => {
    fresh(); fakeKit({ api: "1.53" }); const plain = H.answer;
    H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      return a[0] === "context" ? { code: 0, stdout: JSON.stringify({ tool: "claude", used: 200000, window: 400000, pct: 50, source: "statusline", model: "m" }), stderr: "" } : plain(argv, on); };
    H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
    H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }];
    H.agents = [{ address: "t1", pane: "p1", status: "idle", title: "api", app: "claude-code" }];
    Object.assign(H.store, store);
    const w = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick(); await settle();
    const out = render(w); await w.close(cx); return out;
  };
  assert.match(await chip({ "compact/t1": { state: "sent", at: now, sent: now, text: "/compact" } }), /context\n50%\n壓縮中…/, "sent from here: at once");
  assert.match(await chip({ "kit.machines.v1": { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.53", hasStatus: true,
    pending: [], tasks: [], compact: [{ address: "t1", state: "done", at: now - 3 * 60000 }] }] } }), /context\n50%\n剛壓縮/, "done: what kit status keeps (the office's read, in shared)");
  assert.match(await chip({}), /context\n50%\n200k\/400k/, "none: the numbers");
});
test("自動壓縮 (header): at 60 % once it waits, typed in as 壓縮 is, said once; not again until the number drops, then again; a failed send not tried again", async (M) => {
  fresh(); fakeKit();
  const plain = H.answer;
  let pct = 50;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] !== "context") return plain(argv, on);
    return { code: 0, stdout: JSON.stringify({ tool: "claude", used: pct * 4000, window: 400000, pct, source: "statusline", model: "m" }), stderr: "" };
  };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "working", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }];
  H.agents = [{ address: "t1", pane: "p1", status: "working", title: "api", app: "claude-code" }];
  H.terminals = [{ address: "t1", turn: 5 }];
  const sends = () => H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv.slice(2));
  const ask = async () => { skew += 61000; await tick(); await settle(); await tick(); await settle(); };
  view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle();
  await ask();
  assert.deepEqual(sends(), [], "below 60 %");
  pct = 75; await ask();
  assert.deepEqual(sends(), [], "not while it works");
  H.agents[0].status = "blocked"; H.panes[0].status = "blocked"; await ask();
  assert.deepEqual(sends(), [], "not while it asks you");
  H.agents[0].status = "idle"; H.panes[0].status = "idle"; await ask();
  assert.deepEqual(sends(), [["t1", "/compact"]]);
  assert.deepEqual([H.store["compact/t1"].state, H.store["compact/t1"].auto], ["sent", true]);
  assert.deepEqual(H.notes.filter((n) => /壓縮/.test(n.title)).map((n) => n.title), ["自動壓縮：api（用到 75%）"], "said once (no 壓縮中…)");
  H.terminals = [{ address: "t1", turn: 6 }]; await ask();
  assert.equal(H.store["compact/t1"], null, "a turn ended after it");
  await ask(); await ask();
  assert.equal(sends().length, 1, "still 75 %: not again in this conversation");
  pct = 20; await ask();
  assert.equal(H.store["kit.autoCompact.v1"]["|/x|t1"], undefined, "below again: the mark goes");
  pct = 65; await ask();
  assert.equal(sends().length, 2, "filled up again: once more");
  // a send hc refuses: said, not tried again
  H.terminals = [{ address: "t1", turn: 7 }]; pct = 10; await ask(); await ask();
  H.hcAnswer = (a) => (a[0] === "send" ? { code: 1, stdout: "", stderr: "no" } : null);
  pct = 90; await ask();
  assert.equal(sends().length, 3);
  assert.ok(H.notes.some((n) => n.title === "沒有送出壓縮"));
  await ask(); await ask();
  assert.equal(sends().length, 3, "not tried again");
});
test("context window: kit context's arguments, the tool from what the agent reports", ({ context: X }) => {
  assert.deepEqual(X.ctxArgs(42, "claude", "/x y", true, true), ["context", "--pid", "42", "--tool", "claude", "--dir", "/x y", "--detail", "--fresh"]);
  assert.deepEqual(X.ctxArgs(42, null, "", false, true), ["context", "--pid", "42"]);
  assert.equal(X.toolOf("pi", "x"), "omp"); assert.equal(X.toolOf(null, "claude"), "claude"); assert.equal(X.toolOf("claude-code"), "claude");
  assert.equal(X.toolOf("Codex"), "codex"); assert.equal(X.toolOf("bash", "shell"), null);
});
test("這次用了: kit used's arguments, a row's count (a plugin: its skills together), 剛剛 in the last turn, the line above the list", ({ context: X }) => {
  assert.deepEqual(X.usedArgs(42, "omp", "/x y"), ["used", "--pid", "42", "--tool", "omp", "--dir", "/x y", "--json"]);
  assert.deepEqual(X.usedArgs(42, null, ""), ["used", "--pid", "42", "--json"]);
  const u = { turn: 3, skills: [{ name: "pt-review", plugin: "pt", count: 2, turn: 3 }, { name: "pt", plugin: "pt", count: 1, turn: 1 }, { name: "brainstorming", count: 1, turn: 2 }],
    mcp: [{ name: "kit-ping", count: 4, turn: 1 }] };
  assert.deepEqual(X.usedOf(u, "skill", "brainstorming"), { count: 1, recent: false });
  assert.deepEqual(X.usedOf(u, "plugin", "pt"), { count: 3, recent: true });
  assert.deepEqual(X.usedOf(u, "mcp", "kit-ping"), { count: 4, recent: false });
  for (const a of [[u, "skill", "nope"], [u, "rule", "brainstorming"], [null, "skill", "pt"], [{ turn: 0, skills: [] }, "skill", "x"]]) assert.equal(X.usedOf(...a), null);
  assert.deepEqual(X.usedOf({ turn: 0, skills: [{ name: "a", count: 1, turn: 0 }] }, "skill", "a"), { count: 1, recent: false });
  assert.equal(X.usedLine(u), "這次對話用了：技能 pt-review（2 次・剛剛）、技能 brainstorming（1 次）、技能 pt（1 次）、MCP kit-ping（4 次）");
  assert.equal(X.usedLine({ turn: 2, skills: [], mcp: [] }), "這次對話還沒用到技能或 MCP");
  assert.equal(X.usedLine(null), "");
});
test("a plugin's parts: one line, empty without them", ({ common: X }) => {
  assert.equal(X.partsLine({ skills: ["pt", "pt-review"], commands: [], agents: [], mcp: [], hooks: true }), "裡面有：2 個 技能（pt、pt-review）、hook");
  assert.equal(X.partsLine({ skills: [], commands: ["go"], agents: [], mcp: ["db"], hooks: false }), "裡面有：1 個 指令（go）、1 個 MCP（db）");
  assert.equal(X.partsLine({ skills: [], commands: [], agents: [], mcp: [], hooks: false }), "");
  assert.equal(X.partsLine(undefined), "");
});
test("context window: 拿掉 only what kit manages (folder: kit rm --dir; home: the account; required never)", ({ context: X }) => {
  const items = [{ kind: "skill", name: "a", status: "used" }, { kind: "rule", name: "sec", status: "required", path: "C:\\s\\rules\\sec.md" },
    { kind: "rule", name: "style", status: "used", path: "/s/rules/style.md" }, { kind: "mcp", name: "gerrit", status: "used" }, { kind: "skill", name: "b", status: "unused" }];
  const home = { items, here: { folder: { dir: "/h", why: "家目錄就是整個帳號", items: [] } } };
  const inDir = { items, here: { folder: { dir: "/p", why: "", items: ["skill:a", "skill:b"] } } };
  assert.deepEqual(X.removal(home, "skills", "a").args, ["rm", "skill", "a"]);
  assert.deepEqual(X.removal(home, "mcp", "mcp__gerrit").args, ["rm", "mcp", "gerrit"]);
  assert.deepEqual(X.removal(home, "memory", "~/s/rules/style.md", "/s/rules/style.md").args, ["rm", "rule", "style"]);
  assert.equal(X.removal(home, "memory", "x", "C:/s/rules/sec.md").required, true);
  assert.equal(X.removal(home, "skills", "b"), null); assert.equal(X.removal(home, "msgs", "a"), null);
  assert.deepEqual(X.removal(inDir, "skills", "a").args, ["rm", "--dir", "/p", "skill", "a"]);
  assert.deepEqual(X.removal(inDir, "skills", "b").args, ["rm", "--dir", "/p", "skill", "b"]);
  assert.equal(X.removal(inDir, "mcp", "gerrit"), null);
  assert.equal(X.removal({ ...home, here: { user: "root" } }, "skills", "a"), null); assert.equal(X.removal({ error: "x" }, "skills", "a"), null);
});
test("context window: 怎麼省 only from the numbers; the 複製 summary", ({ context: X }) => {
  const full = { tool: "claude", used: 330000, window: 400000, compact_at: 367000, commands: CMDS.claude, categories: [{ id: "mcp_tools", tokens: 30000 }, { id: "skills", tokens: 800 }],
    groups: [{ id: "tool_results", items: [{ name: "Read", tokens: 90000 }, { name: "Bash", tokens: 1000 }] }, { id: "mcp", items: [{ name: "gerrit", tokens: 25000 }, { name: "other", tokens: 5000 }] },
      { id: "memory", items: [{ name: "~/.claude/CLAUDE.md", tokens: 2500 }] }] };
  const tips = X.ctxTips(full, (g, n) => g === "mcp" && n === "gerrit");
  assert.equal(tips.length, 4);
  assert.ok(tips[0].startsWith("快滿了（到 367k 會自動壓縮）"), tips[0]);
  assert.ok(tips[1].includes("「Read」的呼叫和結果約 90.0k（27%）"), tips[1]);
  assert.ok(tips[2].includes("用不到的（gerrit）可以在下面「MCP」拿掉"), tips[2]);
  assert.ok(tips[3].startsWith("~/.claude/CLAUDE.md 有 2.5k"), tips[3]);
  assert.equal(X.ctxTips({ ...full, used: 20000, compact_at: 0, categories: [], groups: [] }).length, 0);
  assert.equal(X.ctxTips(null).length, 0);
  const d = { tool: "claude", used: 130000, window: 400000, pct: 33, model: "claude-opus-5-5", exact: true, compact_at: 367000, commands: CMDS.claude,
    categories: [{ id: "system_tools", name: "系統工具（延後載入）", kind: "deferred", tokens: 13000 }, { id: "other", name: "其他／自上次更新以來", kind: "used", tokens: 15000 }],
    groups: [{ id: "mcp", name: "MCP", tokens: 2500, items: [{ name: "gerrit", tokens: 2500, note: "2 個工具" }] }] };
  const sum = X.summaryText(d, "Claude Code", "這台電腦 · ~/x").split("\n");
  assert.equal(sum[0], "Claude Code 的 context · 這台電腦 · ~/x");
  assert.equal(sum[1], "已使用 33% · 130,000 / 400,000 tokens · claude-opus-5-5");
  for (const l of ["  系統工具（延後載入）：用到才載入（13,000）", "  其他／自上次更新以來：15,000（3.8%）", "  gerrit：2,500（2 個工具）"]) assert.ok(sum.includes(l), l);
  assert.equal(sum.at(-1), "距自動壓縮還有 237,000");
});
test("context window: the bar, the shares, the footer line, the chip's numbers (context.js, from plain values)", ({ context: X, common: C }) => {
  const d = { used: 150000, window: 200000, compact_at: 167000, categories: [
    { id: "system_prompt", kind: "used", tokens: 20000 }, { id: "messages", kind: "used", tokens: 130000 }, { id: "tiny", kind: "used", tokens: 50 },
    { id: "system_tools", kind: "deferred", tokens: 9000 }, { id: "free", kind: "free", tokens: 17000 }, { id: "buffer", kind: "buffer", tokens: 33000 }] };
  assert.deepEqual(X.barSegments(d), { used: [{ id: "system_prompt", pct: 10 }, { id: "messages", pct: 65 }], buffer: 16.5 });
  // never past 100 % in all
  const over = X.barSegments({ used: 300, window: 100, categories: [{ id: "a", kind: "used", tokens: 80 }, { id: "b", kind: "used", tokens: 80 }, { kind: "buffer", tokens: 50 }] });
  assert.deepEqual(over, { used: [{ id: "a", pct: 80 }, { id: "b", pct: 20 }], buffer: null });
  assert.equal(X.catShare({ kind: "used", tokens: 20000 }, 200000), "10.0%");
  assert.equal(X.catShare({ kind: "deferred", tokens: 9000 }, 200000), "—"); assert.equal(X.catShare({ kind: "used", tokens: 1 }, 0), "—");
  assert.deepEqual(X.compactLine(d), { left: 17000, line: "距自動壓縮還有 17.0k（到 167k 會自動壓縮）" });
  assert.deepEqual(X.compactLine({ used: 10000, window: 400000 }), { left: 390000, line: "還有 390k 可用" });
  assert.deepEqual(X.compactLine({ used: 10 }), { left: null, line: "" });
  assert.deepEqual(X.chipNumbers({ pct: 35, used: 139000, window: 400000 }), { has: true, pct: 35, nums: "139k/400k", copy: "35% 139000 / 400000", loading: false });
  assert.equal(X.chipNumbers({ pct: 120, used: 1500000, window: 1000000 }).nums, "1.5M/1M");
  assert.equal(X.chipNumbers({ pct: 120 }).pct, 100);
  assert.equal(X.chipNumbers(null).nums, "讀取中"); assert.equal(X.chipNumbers({ busy: true }).nums, "讀取中"); assert.equal(X.chipNumbers({}).nums, "—");
  // just after /compact: 0 tokens is no number yet, not 0 %
  assert.deepEqual(X.chipNumbers({ pct: 0, used: 0, window: 400000 }), { has: false, pct: null, nums: "讀取中", copy: "", loading: true });
  assert.equal(X.chipNumbers({ pct: 0, used: 900, window: 400000 }).pct, 0, "a real count under 1 % stays");
  assert.equal(X.chipNumbers({ pct: 35, used: 139000, window: 400000 }).loading, false);
  // just compacted (status line 0): Claude Code is asked with --detail, at most once every 10 minutes per pane
  const zero = { tool: "claude", used: 0, pct: 0, window: 400000, source: "statusline" };
  assert.equal(X.askZero(zero, null, "claude", 1e9), true);
  assert.equal(X.askZero(zero, { zeroAt: 1e9 - 60000 }, "claude", 1e9), false, "asked a minute ago");
  assert.equal(X.askZero(zero, { zeroAt: 1e9 - X.ZERO_EVERY }, "claude", 1e9), true, "ten minutes on: again");
  assert.equal(X.askZero({ ...zero, used: 5 }, null, "claude"), false, "a real number");
  assert.equal(X.askZero(zero, null, "codex"), false, "only Claude's status line says 0 like that");
  assert.equal(X.askZero({ tool: "claude", used: null, pct: null, user: "root", why: "x" }, null, "claude"), false, "run as another user: nothing to ask");
  assert.deepEqual(X.zeroNumbers({ used: 33100, window: 400000, pct: 8, model: "m", categories: [] }, null), { used: 33100, window: 400000, pct: 8, model: "m", exact: true });
  assert.equal(X.zeroNumbers({ used: 0 }, null), null);
  assert.deepEqual(X.zeroNumbers(null, { zeroAt: 5, used: 33100, window: 400000, pct: 8 }).used, 33100, "kept until asked again");
  assert.equal(X.zeroNumbers(null, { used: 33100 }), null, "an old number from before the compaction is not kept");
  assert.equal(X.chipNumbers({ ...zero, ...X.zeroNumbers({ used: 33100, window: 400000, pct: 8 }, null), zeroAt: 1 }).nums, "33k/400k");
  assert.deepEqual([X.level(null), X.level(69), X.level(70), X.level(90)], ["", "", "high", "full"]);
  assert.equal(X.howCounted({ exact: true, tool: "claude" }), "Claude Code 自己算的"); assert.equal(X.howCounted({ tool: "codex" }), "總數是 Codex 記的，細項估算");
  assert.equal(X.ago(1000, 1030000), "30 秒前"); assert.equal(X.ago(1000, 1000000 + 180000), "3 分鐘前");
  // kit note (kit api 1.4): 關係's line, tooltip, copy, dim after two hours
  assert.deepEqual(X.noteArgs(4321), ["note", "--pid", "4321", "--json"]);
  assert.equal(X.noteView(null), null); assert.equal(X.noteView({ text: null }), null); assert.equal(X.noteView({ text: "  " }), null);
  const nv = X.noteView({ text: "改好 parser；下一步跑測試\n目標：修 #12", at: 1000 }, 1000000 + 90000);
  assert.deepEqual(nv, { line: "改好 parser；下一步跑測試", tip: "改好 parser；下一步跑測試\n目標：修 #12\n（1 分鐘前寫的；右鍵複製）", copy: "改好 parser；下一步跑測試\n目標：修 #12", old: false });
  assert.equal(X.noteView({ text: "x", at: 1000 }, 1000000 + 7200000).old, true);
  assert.match(X.noteView({ text: "x", at: 1000 }, 1000000 + 3 * 86400000).tip, /3 天前寫的/);
  assert.equal(X.catColorKey("skills"), "ansi5"); assert.equal(X.catColorKey("whatever"), "dim");
  // one place for the number formats
  assert.deepEqual([C.num(1234567), C.kfmt(13500), C.kfmt(139000), C.kfmt(1250000), C.kShort(13500), C.kShort(1000000)], ["1,234,567", "13.5k", "139k", "1.25M", "14k", "1M"]);
});

// roles
test("roles: each part by props.role, the older names too; no role: a header on a pane, else the repository; a misspelled one: a card", async (M) => {
  const { main } = M;
  for (const r of ["repo", "repo-toggle", "agent", "space", "editor", "agents", "agents-toggle", "header", "context", "office-say", "office", "office-nav", "office-toggle"]) assert.equal(main.roleOf({ role: r }), r);
  assert.deepEqual(["panel", "toggle", "pane"].map((r) => main.roleOf({ role: r })), ["repo", "repo-toggle", "agent"]);
  assert.equal(main.roleOf({ pane: "p1", terminal: "t1" }), "header");
  assert.equal(main.roleOf({ role: "header", pane: "p1", terminal: "t1" }), "header");
  assert.equal(main.roleOf({}), "repo"); assert.equal(main.roleOf(null), "repo"); assert.equal(main.roleOf({ role: "" }), "repo");
  for (const r of ["toString", "nope", "Repo", 7]) assert.equal(main.roleOf({ role: r }), "unknown", String(r));
  fresh(); fakeKit();
  const v = view(M, { role: "agnets" }); render(v); await settle();
  assert.match(render(v), /不認得的 role「agnets」/);
  assert.equal(H.calls.length, 0, "a card, nothing run");
});

// kit api
test("one kit action at a time: a lock another build took (the mod reloaded or Herdr restarted mid-action) is let go at once", ({ common: C }) => {
  fresh();
  H.store["kit.busy"] = { label: "收", at: Date.now(), ttl: 5280000, id: "old", build: "an earlier build" };
  assert.equal(C.busyNow(), null, "not grey for the 88 minutes its ttl says");
  H.store["kit.busy"] = { label: "收", at: Date.now(), ttl: 5280000, id: "old" };
  assert.equal(C.busyNow(), null, "a lock from before builds were written down");
  C.dropStaleBusy(); assert.equal(H.store["kit.busy"], null);
  const id = C.takeBusy("收", 60000); assert.ok(id); assert.equal(C.busyNow(), "收");
  assert.equal(C.takeBusy("同步", 60000), null, "this build's lock still holds");
  C.giveBusy(id); assert.equal(C.busyNow(), null);
});
test("kit api: 1.x is ok (a plain 1 is 1.0); 2.x: update herdr-jay's kit mod; failing, 0.x or not a number: kit self-update; no kit: install it; no answer: wait", ({ common: C }) => {
  assert.deepEqual(C.KIT_API, { major: 1, minor: 0 });
  for (const out of ["1\n", "1.0\n", "1.3", " 1.12 "]) assert.equal(C.readApi({ code: 0, out }).ok, true, out);
  assert.equal(C.readApi({ code: 0, out: "1" }).api, "1.0");
  for (const out of ["2\n", "2.0", "10.1"]) {
    const newer = C.readApi({ code: 0, out });
    assert.equal(newer.kind, "newer", out); assert.match(newer.text, /herdr-jay/); assert.match(newer.text, /herdr-app\/mods\/kit/); assert.match(newer.text, /只認得 1\.x/);
  }
  assert.match(C.readApi({ code: 0, out: "2" }).text, /kit api 是 2\.0/);
  for (const r of [{ code: 1, out: "", err: "kit: 沒有這個指令：api（打 kit help）" }, { code: 0, out: "0" }, { code: 0, out: "0.9" }, { code: 0, out: "abc" },
    { code: 0, out: "" }, { code: 0, out: "1.0.1" }, { code: 0, out: "v1" }, { code: 3, out: "1.0" }]) {
    const a = C.readApi(r);
    assert.equal(a.kind, "old", JSON.stringify(r)); assert.match(a.text, /kit self-update/); assert.match(a.title, /kit 太舊/); assert.match(a.text, /kit 0\.3\.0 以上/);
  }
  assert.match(C.readApi({ code: 0, out: "0.9" }).text, /kit api 是 0\.9，這個 mod 要 1\.0 以上/);
  const slow = C.readApi({ code: -1, out: "", err: "kit 沒在 40 秒內回應", timedOut: true });
  assert.equal(slow.kind, "timeout"); assert.match(slow.title, /沒回應/); assert.match(slow.text, /40 秒/); assert.doesNotMatch(slow.text, /裝好 kit/);
  const none = C.readApi({ code: -1, out: "", err: "找不到 kit：這台電腦的 PATH 上沒有 kit", missing: true });
  assert.equal(none.kind, "missing"); assert.match(none.title, /找不到 kit/); assert.match(none.text, /PATH/);
  const away = C.readApi({ code: -1, out: "", err: "連不到 box，或那台沒裝 kit", missing: true }, "box");
  assert.match(away.title, /box/); assert.match(away.text, /在 box/);
  assert.match(C.readApi({ code: 1, out: "" }, "box").text, /在 box 的終端機/);
  for (const err of ["ssh: connect to host box: Connection reset", "sh: kit: Text file busy"]) {
    const a = C.readApi({ code: 255, out: "", err }, "box");
    assert.equal(a.kind, "error", err); assert.equal(a.title, "kit 不能用"); assert.match(a.text, /結束碼 255/); assert.doesNotMatch(a.text, /self-update/);
  }
});
test("running kit: kit from PATH here (kit.cmd on Windows), else kit's install folder; another machine: sh (PATH, ~/.local/bin), then kit.cmd", async ({ common: C }) => {
  fresh(); fakeKit();
  await C.kit(["api"]);
  assert.deepEqual(H.calls[0], { argv: ["kit", "api"], on: null });
  H.window = { platform: "windows" }; H.calls = [];
  await C.kit(["api"]);
  assert.deepEqual(H.calls[0].argv, ["kit.cmd", "api"]);
  H.window = { platform: "macos" }; H.calls = [];
  await C.kit(["list", "--json"], 1000, "box");
  assert.equal(H.calls[0].argv[0], "sh"); assert.equal(H.calls[0].on, "box"); assert.deepEqual(H.calls[0].argv.slice(4), ["list", "--json"]);
  H.answer = (argv) => (argv[0] === "sh" ? { code: 127, stdout: "", stderr: "sh: kit: not found" } : { code: 0, stdout: "1\n", stderr: "" });
  H.calls = [];
  const r = await C.kit(["api"], 1000, "winbox");
  assert.deepEqual(H.calls.map((c) => c.argv[0]), ["sh", "kit.cmd"]); assert.equal(r.out, "1\n");
  fakeKit({ missing: true }); H.calls = [];
  const m = await C.kit(["api"]);
  assert.equal(m.missing, true); assert.match(m.err, /PATH 上沒有 kit/);
  assert.deepEqual(H.calls.map((c) => c.argv[0]), ["kit", "/Users/amy/.local/bin/kit"]);
  H.window = { platform: "windows" }; H.home = "C:\\Users\\amy"; H.calls = [];
  await C.kit(["api"]);
  assert.deepEqual(H.calls.map((c) => c.argv[0]), ["kit.cmd", "C:\\Users\\amy\\AppData\\Local\\Programs\\agentkit\\kit.cmd"]);
  // kit mod 1.223: window() not there yet: the home folder says which, and the platform is still read once it is
  H.window = null; H.calls = [];
  await C.kit(["api"]);
  assert.equal(H.calls[0].argv[0], "kit.cmd"); assert.equal(H.calls.length, 2);
  H.home = "/Users/amy"; assert.equal(C.isWindows(), false);
  H.window = { platform: "macos" };
});
test("running kit, when it fails: only a kit that can't start is missing; kit's own exit codes are kit's; a timeout is said apart", async ({ common: C }) => {
  fresh();
  // not on PATH (a Linux desktop launcher): ~/.local/bin/kit
  H.answer = (argv) => (argv[0] === "kit" ? new Error("cannot run kit: No such file or directory (os error 2)") : { code: 0, stdout: "1.0\n", stderr: "" });
  let r = await C.kit(["api"]);
  assert.equal(r.out, "1.0\n"); assert.deepEqual(H.calls.map((c) => c.argv[0]), ["kit", "/Users/amy/.local/bin/kit"]);
  // here, a kit that ran and said 127 (or 9009) is kit's answer, not "no kit"
  for (const code of [127, 9009, 2]) {
    H.calls = []; H.answer = () => ({ code, stdout: "", stderr: "kit: 出錯了" });
    r = await C.kit(["list", "--json"]);
    assert.equal(r.code, code); assert.ok(!r.missing, String(code)); assert.equal(H.calls.length, 1, "no second way");
  }
  // another machine: kit.cmd that cmd can't find (9009) is missing; one that ran and failed is kit's answer
  H.calls = []; H.answer = (argv) => (argv[0] === "sh" ? new Error("cannot start sh") : { code: 9009, stdout: "", stderr: "'kit.cmd' is not recognized" });
  r = await C.kit(["api"], 1000, "winbox");
  assert.equal(r.missing, true); assert.match(r.err, /winbox/); assert.deepEqual(H.calls.map((c) => c.argv[0]), ["sh", "kit.cmd"]);
  H.answer = (argv) => (argv[0] === "sh" ? new Error("cannot start sh") : { code: 1, stdout: "", stderr: "kit: 不行" });
  r = await C.kit(["api"], 1000, "winbox");
  assert.equal(r.code, 1); assert.ok(!r.missing);
  // the machine can't be reached: missing, with why
  H.answer = () => new Error("machine box is not connected");
  r = await C.kit(["api"], 1000, "box");
  assert.equal(r.missing, true); assert.match(r.err, /連不到 box/); assert.match(r.err, /not connected/);
  // too slow: not "no kit", no second way, its own words
  for (const machine of [null, "box"]) {
    H.calls = []; H.answer = () => new Error(`kit took longer than 40 s${machine ? ` on ${machine}` : ""} and was stopped`);
    r = await C.kit(["api"], 40000, machine);
    assert.equal(r.timedOut, true); assert.ok(!r.missing); assert.match(r.err, /kit 沒在 40 秒內回應/); assert.equal(H.calls.length, 1);
    assert.equal(C.readApi(r, machine).kind, "timeout");
  }
});
test("kit api: the first ask waits 40 s (a slow virus scan), later ones 15 s; an answer is asked again once it is old", async (M) => {
  fresh(); fakeKit();
  const v = view(M, { role: "repo" }); await settle();
  assert.equal(kitCalls("api").length, 1); assert.equal(H.timeouts[0], 40000);
  await tick();
  assert.equal(kitCalls("api").length, 1, "a fresh answer is reused");
  // five minutes later the answer is old: asked again, with the shorter wait
  skew += 300001;
  await tick();
  assert.equal(kitCalls("api").length, 2);
  assert.equal(H.timeouts[H.calls.indexOf(kitCalls("api")[1])], 15000);
  // a bad answer is asked again sooner (30 s)
  fakeKit({ api: null });
  skew += 300001;
  await tick();
  assert.equal(M.common.apiState(null).kind, "old");
  fakeKit();
  skew += 20000;
  await tick();
  assert.equal(M.common.apiState(null).kind, "old", "within 30 s: not asked again");
  skew += 10001;
  await tick();
  assert.equal(M.common.apiState(null).ok, true);
  render(v);
});
test("no config.json, no kit herdr-panel: nothing in the mod reads one or tells you to run it", () => {
  for (const e of readdirSync(MOD, { withFileTypes: true }).filter((e) => e.isFile() && !/^jsconfig\.json$|\.d\.ts$/.test(e.name))) {   // not what herdr-app check writes
    const f = e.name, s = readFileSync(join(MOD, f), "utf8");
    assert.doesNotMatch(s, /herdr-panel/, f); assert.doesNotMatch(s, /config\.json/, f); assert.doesNotMatch(s, /\/usr\/bin\/env/, f);
  }
});

test("repository: kit api first; an older kit: the panel says kit self-update and runs nothing else; ⟳ asks again", async (M) => {
  fresh(); fakeKit({ api: null });
  const v = view(M, {});
  await settle();
  assert.equal(kitCalls("api").length, 1);
  await tick(); await tick();
  assert.equal(kitCalls("list").length, 0, "no kit list while kit is too old");
  const shown = render(v);
  assert.match(shown, /kit 太舊/); assert.match(shown, /kit self-update/);
  // updated: the ⟳ in the card asks kit api again, then the panel loads
  fakeKit();
  H.clicks["api-again-repo"]({}, cx); await settle();
  assert.equal(M.common.apiState(null).ok, true);
  await tick();
  assert.equal(kitCalls("list").length, 1);
  assert.doesNotMatch(render(v), /kit 太舊/);
});
test("repository: no kit on PATH: 找不到 kit, how to get it; a newer kit api: update herdr-jay's kit mod", async (M) => {
  fresh(); fakeKit({ missing: true });
  let v = view(M, {}); await settle();
  let shown = render(v);
  assert.match(shown, /找不到 kit/); assert.match(shown, /PATH/);
  fresh(); fakeKit({ api: "2.0" });
  v = view(M, { role: "panel" }); await settle(); await tick();
  shown = render(v);
  assert.match(shown, /Herdr 的 kit mod 太舊/); assert.match(shown, /herdr-jay/);
  assert.equal(kitCalls("list").length, 0);
});
test("one kit api for many copies starting together; both tab-bar buttons show ! while kit can't be used", async (M) => {
  fresh(); fakeKit({ api: null });
  view(M, {}); view(M, { role: "agents" }); view(M, { role: "repo" });
  await settle();
  assert.equal(kitCalls("api").length, 1);
  for (const role of ["repo-toggle", "toggle", "agents-toggle"]) assert.match(render(view(M, { role })), /^!$/m, role);
  fresh(); fakeKit();
  view(M, {}); await settle();
  for (const role of ["repo-toggle", "agents-toggle"]) assert.doesNotMatch(render(view(M, { role })), /^!$/m, role);
});
test("agents: kit api first; ok: kit agents --json; too old: the card, no kit agents", async (M) => {
  fresh(); fakeKit({ agents: { agents: [{ name: "reviewer", rules: [], skills: ["a"], mcp: [], source: "team", path: "/s/agents/reviewer.md" }] } });
  let v = view(M, { role: "agents" }); await settle(); await tick();
  assert.equal(kitCalls("agents").length, 1);
  assert.match(render(v), /reviewer/);
  fresh(); fakeKit({ api: null });
  v = view(M, { role: "agents" }); await settle(); await tick();
  assert.equal(kitCalls("agents").length, 0);
  assert.match(render(v), /kit self-update/);
});
test("角色 (#86): a Claude in front with no status (a resumed big conversation, Herdr lists no agent) still listed, said 沒回報狀態; a shell, another machine's without a role, a listed one: not", (M) => {
  fresh();
  const claude = { key: "claude", name: "Claude Code", icon: "c.svg" };
  H.agents = [{ address: "t1", app: "claude-code", status: "idle", program: claude, space_name: "全域" }];
  H.terminals = [{ address: "t1", state: "live", status: "idle", foreground: { argv: ["claude"] } },
    { address: "t2", state: "live", status: null, title: "◑ 設計", foreground: { argv: ["claude", "--resume", "x"], name: "2.1.337" } },
    { address: "t3", state: "live", status: null, foreground: { name: "2.1.337" } }, { address: "t4", state: "live", status: null, foreground: { argv: ["zsh"] } },
    { address: "srv/t5", state: "live", status: null, foreground: { argv: ["claude"] } }, { address: "t6", state: "dead", foreground: { argv: ["claude"] } },
    { address: "srv/t7", state: "live", status: null, labels: { "kit.role": "ci" }, foreground: { argv: ["claude"] } }];
  H.panes = [{ pane: "p2", terminal: "t2", tab: "tb2" }]; H.spaces = [{ id: "s1", name: "全域", tabs: [{ id: "tb2", name: "herdr-app 設計" }] }];
  const s = M.names.silentAgents(H.agents, H.terminals, H.panes, H.spaces);
  assert.deepEqual(s.map((a) => a.address), ["t2", "t3", "srv/t7"], "Claude in front by argv or by its version name, another machine's when it is a role's (#1434: its row went 沒開 after 2 minutes); not a shell, another machine's without a role, a dead one, one Herdr lists");
  assert.deepEqual([s[0].silent, s[0].status, s[0].program, s[0].tab_name, s[0].space_name, s[0].pane], [true, null, claude, "herdr-app 設計", "全域", "p2"], "shaped as Herdr's rows, its tab and space");
  H.agents.push({ address: "t9", app: "claude-code", status: "idle", program: claude, space_name: "QT" });
  const D = M.office.officeData();
  assert.deepEqual(D.ags.map((a) => a.address), ["t1", "t2", "t9", "t3", "srv/t7"], "角色: each under its own space (t2 in 全域 after t1), one with no space at the end");
});
test("kit mod 1.312 (#1434): a role cell moved between Claude and GPT has kit open in front: with no status its row stays; kit open without a role, another kit command: not", (M) => {
  fresh(); H.agents = [];
  const term = (address, argv, labels = { "kit.role": "ci" }) => ({ address, state: "live", status: null, foreground: { argv, name: "kit-rs" }, labels });
  H.terminals = [term("t1", ["kit", "open", "claude", "--tab", "t1"]), term("srv/t2", ["/home/x/.local/bin/kit-rs", "open", "codex"]), term("t3", ["C:\\x\\kit.exe", "open", "claude"]),
    term("t4", ["kit", "open", "claude"], {}), term("t5", ["kit", "status"]), term("t6", ["kit"])];
  assert.deepEqual(M.office.officeData().ags.map((a) => [a.address, a.silent, a.program]), [["t1", true, null], ["srv/t2", true, null], ["t3", true, null]]);
});
test("kit mod 1.219 (#1064): a role cell whose Claude is being restarted (a shell in front, Herdr lists no agent) keeps its row, 重開中, for 2 minutes; a closed one and a plain terminal: gone at once", (M) => {
  fresh();
  const row = (address) => ({ address, app: "claude-code", status: "working", focused: true, program: { key: "claude", name: "Claude Code" }, space_name: "全域", title: address });
  const term = (address, x = {}) => ({ address, state: "live", foreground: { argv: ["sh"], name: "sh" }, labels: { "kit.role": "ci" }, ...x });
  const at = 1798056000000, addrs = (ms) => M.office.officeData(at + ms).ags.map((a) => a.address);
  H.agents = ["t1", "srv/t2", "t3", "t4"].map(row); H.terminals = [term("t1"), term("srv/t2"), term("t3", { labels: {} }), term("t4", { state: "dead" })];
  assert.deepEqual(addrs(0), ["t1", "srv/t2", "t3", "t4"]);
  H.agents = [row("t1")];
  const D = M.office.officeData(at + 15000), a = D.ags.find((x) => x.address === "srv/t2");
  assert.deepEqual(D.ags.map((x) => x.address), ["t1", "srv/t2"]);
  assert.deepEqual([a.restarting, a.status, a.focused, a.title], [true, null, false, "srv/t2"]);
  assert.deepEqual(addrs(119000), ["t1", "srv/t2"]); assert.deepEqual(addrs(121000), ["t1"]);
  H.agents = ["t1", "srv/t2"].map(row); assert.equal(M.office.officeData(at + 122000).ags[1].restarting, undefined, "back: its own row");
});
const ag = (address, status, extra = {}) => ({ address, space: "s1", tab_name: address, app: "claude-code", status, program: { key: "claude" }, ...extra });
// kit mod 1.135 (#427): 關係 is gone; who waits for the owner is in Herdr's own Agents list (agents.waiting) and 辦公室
test("agents.waiting: 等站長同意 finds its agent by the pid kit pending keeps (hc get there); run with sudo, by the terminal's own process above it", async (M) => {
  const MIN = 60000;
  const waits = async (pending, get) => {
    fresh(); fakeKit();
    H.agents = [ag("srv/t1p", "done"), ag("srv/t31", "done"), ag("t9", "idle")];
    H.terminals = ["srv/t1p", "srv/t31", "t9"].map((address) => ({ address, status_ms: Date.now() - 52 * MIN, cwd: "/home/u/q" }));
    H.store["kit.machines.v1"] = { done: true, at: Date.now(), rows: [{ key: "m:srv", machine: "srv", state: "ok", pending: [pending] }] };
    H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stdout: JSON.stringify(get(a[1])), stderr: "" } : null);
    view(M, { role: "agents-toggle" }); await settle();
    for (let i = 0; i < 3; i++) { await tick(); await settle(); }
    return H.store["agents.waiting"] ?? {};
  };
  // kit status's pending (pid 4374 on srv) -> hc get on srv's agents -> the one whose program is 4374
  let w = await waits({ kind: "owner", id: "k", what: "要你同意：升 kit", since: Date.now() - 51 * MIN, machine: "q", dir: "/home/u/q", pid: 4374 },
    (a) => ({ pid: 1, foreground: { pid: a === "srv/t1p" ? 4374 : 77 } }));
  assert.deepEqual([w["srv/t1p"]?.hot, w["srv/t1p"]?.why, w["srv/t31"]], [true, "要你同意：升 kit", undefined], "51 minutes: red; the other one in the same folder: not it");
  // run with sudo (root's service): its claude isn't the terminal's program, but the terminal's shell is above it (up)
  w = await waits({ kind: "owner", id: "r", what: "要你同意：root 升 kit", since: Date.now() - 5 * MIN, machine: "q", dir: "/root", pid: 9001, up: [9001, 9000, 555, 1] },
    (a) => ({ pid: a === "srv/t1p" ? 555 : 77 }));
  assert.deepEqual([w["srv/t1p"]?.hot, w["srv/t1p"]?.why], [false, "要你同意：root 升 kit"], "found by the terminal's own process above it");
});
test("a computer where nobody opened the Agents panel: the button reads which channel each role is in (kit agents --json), once", async (M) => {
  fresh(); fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [{ name: "ci", path: "/k/ci.md", channels: ["infra"] }] } });
  H.store["kit.agents.data.v1"] = null; H.store["kit.agents.load"] = null;
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.76", title: "", text: "", busy: false, started: Date.now(), at: Date.now() } };
  view(M, { role: "agents-toggle" }); await settle();
  for (let i = 0; i < 3; i++) { await tick(); await settle(); }
  assert.deepEqual(H.store["kit.agents.data.v1"]?.agents?.map((a) => [a.name, a.channels]), [["ci", ["infra"]]]);
  assert.equal(kitCalls("agents").length, 1, "read once, not on every tick");
  // an hour on, kit busy: the list in hand stays (its cells would all fall under no channel), asked again a minute later
  fakeKit({ agents: { code: 1, stdout: JSON.stringify({ error: { code: "busy", message: "kit 正在更新" } }), stderr: "" } });
  H.store["kit.agents.data.v1"] = { ...H.store["kit.agents.data.v1"], at: Date.now() - 3700000 };
  await tick(); await settle();
  assert.equal(kitCalls("agents").length, 2, "read again after an hour");
  assert.deepEqual(H.store["kit.agents.data.v1"].agents?.map((a) => a.name), ["ci"]);
  await tick(); await settle();
  assert.equal(kitCalls("agents").length, 2, "not at once");
});
test("#1256: the Agents panel opened (Herdr opened again) while kit can't answer: the roles in hand stay, their cells under their channels; asked again after a minute, not on every tick", async (M) => {
  fresh(); const good = { kit: "0.3.0", tools: ["claude"], available: {}, agents: [{ name: "ci", title: "測試", path: "/k/ci.md", channels: ["infra"], rules: [], skills: [], mcp: [] }] };
  fakeKit({ agents: { code: 1, stdout: JSON.stringify({ error: { code: "busy", message: "kit 正在更新" } }), stderr: "" } });
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.76", title: "", text: "", busy: false, started: Date.now(), at: Date.now() } };
  M.common.setShared("kit.agents.data.v1", { ...good, at: Date.now() - 600000 }); H.store["kit.agents.load"] = null;
  // srv/t4 runs it and is in no channel's own list: only its role's file puts it under #infra
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.76", hasStatus: true, pending: [], office: null, tasks: [],
    channels: M.machines.channelsOf([{ name: "infra", agents: ["t99"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  H.agents = [{ address: "srv/t4", title: "x", status: "working" }]; H.terminals = [{ address: "srv/t4", cwd: "/p", labels: { "kit.role": "ci" } }]; M.common.TABS.set("srv", [{ tab: "t4", agent: "ci", live: true }]);
  const v = view(M, { role: "agents" }); await settle();
  for (let i = 0; i < 4; i++) { await tick(); await settle(); }
  assert.deepEqual(H.store["kit.agents.data.v1"].agents?.map((a) => a.name), ["ci"], "the list in hand");
  const nav = view(M, { role: "office-nav" }); await settle(); const col = render(nav);
  assert.ok(H.ids.includes("kit-office-nav-in-infra-srv/t4"), "still under its channel"); assert.match(col, /測試/); assert.doesNotMatch(col, /沒在頻道的格/); await nav.close?.(cx); M.common.TABS.delete("srv");
  assert.equal(kitCalls("agents").length, 1, "not on every tick");
  assert.match(render(v), /1 個 agent，這次沒讀到，先用 .+ 的（kit 正在更新）/, "said, with the list's own time and why"); const got = H.store["kit.agents.data.v1"].failed.got;
  skew += 61000; await tick(); await settle(); assert.equal(kitCalls("agents").length, 2, "again after a minute"); assert.equal(H.store["kit.agents.data.v1"].failed.got, got, "still the time it was read");
  fakeKit({ agents: good }); skew += 61000; await tick(); await settle();
  assert.equal(H.store["kit.agents.data.v1"].failed, undefined); assert.doesNotMatch(render(v), /沒讀到/);
});
test("#1256: no list in hand (an error was kept in its place): asked every minute until kit answers, 2 minutes given to each; one a closed Herdr left under way isn't waited for", async (M) => {
  fresh(); const list = { kit: "0.3.0", tools: ["claude"], available: {}, agents: [{ name: "ci", path: "/k/ci.md", channels: ["infra"] }] };
  fakeKit({ agents: { code: 1, stdout: JSON.stringify({ error: { code: "timeout", message: "kit 沒回應" } }), stderr: "" } });
  const t0 = Date.now(), api = () => { H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.76", title: "", text: "", busy: false, started: Date.now(), at: Date.now() } }; };
  api(); M.common.setShared("kit.agents.data.v1", { error: "kit 沒在 60 秒內回應", code: "timeout", at: t0 - 61000 });
  M.common.setShared("kit.agents.load", { seq: 4, at: t0 - 100000000, done: false });
  view(M, { role: "agents-toggle" }); await settle();
  await tick(); await settle(); assert.equal(kitCalls("agents").length, 1); assert.equal(kitCalls("agents")[0].timeout, 120000);
  for (const n of [2, 3]) { skew += 62000; api(); await tick(); await settle(); assert.equal(kitCalls("agents").length, n); }
  fakeKit({ agents: list }); skew += 62000; api(); await tick(); await settle();
  assert.deepEqual(H.store["kit.agents.data.v1"].agents?.map((a) => a.name), ["ci"]);
  M.common.setShared("kit.agents.data.v1", null); M.common.setShared("kit.agents.load", null);
});
test("#1256: a machine whose kit tab list didn't answer is asked again in a minute, then 2, 4 …; answered: left alone", async (M) => {
  M.common.ROLES_READ.clear(); M.common.TABS.clear(); fresh(); fakeKit({ api: "1.71" });
  let down = true; const kitAnswer = H.answer, tabsAsked = () => kitCalls("tab").length;
  const up = tabKit(kitAnswer, () => [{ tab: "t1", agent: "ci", live: true }]);
  H.answer = (argv, o) => (down && argv.includes("tab") && argv.includes("list") ? { code: 1, stdout: "", stderr: "busy" } : up(argv, o));
  H.agents = [{ address: "t1", title: "x", status: "done" }];
  const nav = view(M, { role: "office-nav" }), t0 = Date.now(); await settle();
  const n0 = tabsAsked(); assert.ok(n0 >= 1);
  const at = async (s) => { skew += t0 + s * 1000 - Date.now(); await tick(); await settle(); return tabsAsked() - n0; };
  assert.deepEqual([await at(30), await at(62), await at(130), await at(184)], [0, 1, 1, 2]);
  down = false; assert.equal(await at(430), 3); assert.equal(M.common.TABS.get("")?.[0]?.agent, "ci");
  assert.equal(await at(590), 3, "answered: not every few minutes any more");   // (not past 10 minutes: fresh() sets the clock back, and what this column asked then would be ahead of the next test)
  await nav.close?.(cx); M.common.ROLES_READ.clear(); M.common.TABS.clear();
});
test("kit pending's choices (kit api 1.27): answered in one click there (kit pending answer); an older kit or a report file: no buttons", async (M) => {
  const { pendingOf, pendingRows } = M.machines;
  assert.deepEqual(pendingOf([{ kind: "owner", id: "a", what: "x", choices: ["好", 3, "", "x".repeat(81), "不要", "c", "d", "e", "f", "g"] }])[0].choices, ["好", "不要", "c", "d", "e", "f"]);
  assert.deepEqual(pendingOf([{ kind: "owner", id: "a", what: "x" }])[0].choices, [], "an older kit: none");
  assert.deepEqual([900, 2500].map((n) => pendingOf([{ kind: "owner", id: "a", what: "x".repeat(n) }])[0].what.length), [900, 2000], "a long question (#797: over 300 it was dropped, the row showed its id)");
  // kit api 1.55: 擋住上線 first (before the 100 are cut), the words to type and where; 27 open all show (#152 12/9: 20 hid the 23rd)
  const bl = pendingOf([...Array.from({ length: 105 }, (_, i) => ({ kind: "owner", id: `n${i}`, what: "x" })), { kind: "owner", id: "b", what: "y", blocking: true, say: "你合 #5593", in: "home/t2" }]);
  assert.deepEqual([bl.length, bl[0].id, bl[0].blocking, bl[0].say, bl[0].in, bl[1].blocking, bl[1].say], [100, "b", true, "你合 #5593", "home/t2", false, null]);
  assert.equal(pendingOf(Array.from({ length: 27 }, (_, i) => ({ kind: "owner", id: `m${i}`, what: "x" }))).length, 27, "27 open: all 27");
  const rows = (api, more = {}) => [{ key: "r", machine: "srv", state: "ok", api, ...more, pending: [{ kind: "owner", id: "a", what: "x", choices: [] }] }];
  assert.deepEqual([rows("1.27"), rows("1.26"), rows("1.100"), rows("1.27", { reported: true })].map((r) => pendingRows(r)[0].answer), [true, false, true, false]);
  // the buttons (辦公室, a pane's header): an owner's OK at kit api 1.27, not 放行, a signature or an older kit; a 要你做 has no 你自己決定
  const own = (id, what = `要你同意：${id}`) => ({ kind: "owner", id, what, since: Date.now() - 60000, machine: "q", choices: ["好"] });
  const p = pendingRows([{ key: "m:srv", machine: "srv", state: "ok", api: "1.27", pending: [own("up"), own("allow-lib"), { kind: "sign", name: "lib", what: "等核准" }, own("key", "要你做：換一把新 key")] },
    { key: "here", machine: null, here: true, state: "ok", api: "1.26", pending: [own("old")] }]);
  assert.deepEqual(p.filter(M.graph.answerable).map((x) => [x.id, M.graph.selfOk(x)]).sort(), [["key", false], ["up", true]]);
});
test("辦公室: an ask to sign (kit api 1.34's sign) is answered with a fingerprint: kit there builds the message, herdr-sign signs it here, kit there takes it with the same --at / --host; no herdr-sign or key: nothing sent; Windows: no buttons", async (M) => {
  const { pendingOf } = M.machines;
  assert.deepEqual([true, "yes", undefined].map((sign) => pendingOf([{ kind: "owner", id: "a", what: "x", sign }])[0].sign), [true, false, false]);
  fresh(); fakeKit();
  const MSG = "herdr-decision-v1\nbuy\n-\n要你同意：買\n買\n1765000000\nmac1", kitAnswer = H.answer;
  let hs = 0;   // herdr-sign's exit here (127: none, 126: no key yet, 1: the fingerprint cancelled)
  H.answer = (argv) => {
    if (argv[0] === "sh" && /herdr-sign/.test(argv[2] ?? "")) return argv[4] === "host" ? { code: hs === 1 ? 0 : hs, stdout: hs > 1 ? "" : "mac1\n", stderr: "" }
      : { code: hs, stdout: hs ? "" : "MEUCIQ==\n", stderr: hs ? "canceled\n" : "" };
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "sign-message") return { code: 0, stdout: `${JSON.stringify({ message: MSG, at: 1765000000, host: "mac1" })}\n`, stderr: "" };
    if (a[0] === "pending" && a[1] === "answer") atAnswer = render(v);   // what the panel showed while kit there took it
    return kitAnswer(argv);
  };
  let atAnswer = null;
  H.spaces = [{ id: "s1", name: "web", active: true, tabs: [] }];
  H.agents = [ag("t9", "idle")]; H.terminals = [{ address: "t9", status_ms: Date.now() - 60000 }];
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.35",
    pending: [{ kind: "owner", id: "buy", what: "要你同意：買", since: Date.now() - 60000, machine: "q", choices: ["買", "不買"], sign: true }] }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  // this Mac has herdr-sign and a key: the probe (sh -c "command -v herdr-sign && [ -f key.blob ]") answers 0
  const v = view(M, { role: "office", page: "mine" }); render(v); await settle();
  assert.match(render(v), /按了要指紋/);
  { const was = H.theme; H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) }); H.colors = {}; render(v);
    assert.notEqual(H.colors["kit-graph-answer-buy-0"].bg, "#solid", "one to sign: no solid button (kit mod 1.274)"); assert.ok(H.colors["kit-graph-answer-buy-0"].border_color); H.theme = was; }
  H.calls = [];
  H.clicks["kit-graph-answer-buy-0"]({}, cx);
  // kit mod 1.121 (#379): the pressed answer says 請按指紋… at once, the other greyed; signed, 送出中… while kit takes it
  const pressed = render(v);
  assert.match(pressed, /請按指紋…/); assert.doesNotMatch(pressed, /送出中…/); assert.ok(!H.clicks["kit-graph-answer-buy-0"] && !H.clicks["kit-graph-answer-buy-1"], "both greyed");
  await settle();
  assert.match(atAnswer, /送出中…/); assert.doesNotMatch(atAnswer, /請按指紋…/);
  const sh = H.calls.filter((c) => c.argv[0] === "sh" && /herdr-sign/.test(c.argv[2]));
  assert.deepEqual(sh.map((c) => [c.on, c.argv.slice(4)]), [[null, ["host"]], [null, ["sign", MSG]]], "signed here, the message as kit built it");
  const c = kitCalls("pending").map((x) => [x.on, x.argv.slice(5)]), at = c[0]?.[1][3];
  assert.match(String(at), /^\d{10}$/);
  assert.deepEqual(c, [["srv", ["sign-message", "buy", "--at", at, "--host", "mac1", "--json", "--", "買"]],
    ["srv", ["answer", "buy", "--sig", "MEUCIQ==", "--at", at, "--host", "mac1", "--json", "--", "買"]]], "on the ask's machine, the same time and name");
  assert.match(render(v), /已答：買/);
  for (const [code, said] of [[127, /要簽章：手機 Herdr App › 等你 › 這題 › 放行 › 指紋/], [126, /herdr-sign init/], [1, /沒簽成/]]) {
    hs = code; H.calls = []; H.store["kit.answered"] = {};   // signed and answered above: gone from the list (kit mod 1.100)
    render(v); H.clicks["kit-graph-answer-buy-1"]({}, cx); await settle();
    assert.match(render(v), said, String(code));
    assert.ok(!kitCalls("pending").some((x) => x.argv.includes("answer")), `${code}: not answered`);
  }
  H.window = { platform: "windows" };
  const out = render(v);
  assert.match(out, /要簽章：手機 Herdr App › 等你 › 這題 › 放行 › 指紋/);
  assert.ok(!Object.keys(H.clicks).some((k) => k.startsWith("kit-graph-answer-buy")), "no buttons on Windows");
  // a Mac with no herdr-sign key (the Macs now: signing is in the phone App): no buttons either, where to answer it
  H.window = { platform: "macos" }; H.store["kit.sign.here"] = { ok: false, at: Date.now() };
  assert.match(render(v), /要簽章：手機 Herdr App › 等你 › 這題 › 放行 › 指紋/);
  assert.ok(!Object.keys(H.clicks).some((k) => k.startsWith("kit-graph-answer-buy")), "no buttons without a key");
});
test("#253 task progress: aligned counts and an empty slot, compact on the next line", (M) => {
  const t = new Proxy({}, { get: (_, k) => String(k) });
  for (const z of [13, 16]) {
    const S = M.common.sizes(z);
    for (const more of [0, 117, 9998]) {
      H.minWidths = []; H.strings = [];
      M.components.taskRow(t, S, "row", { num: 1, title: "長標題".repeat(40), steps: [{ tone: "done" }], more });
      assert.ok(H.minWidths.includes(6 * S.meta));
      assert.ok(H.strings.includes(`${more + 1}/${more + 1}`));
    }
    H.widths = {};
    M.components.taskRow(t, S, "empty", { num: 1, title: "沒有行動" });
    assert.equal(H.widths["empty-steps"], 64 + 8 + 6 * S.meta);
    H.minWidths = [];
    M.components.taskRow(t, S, "narrow", { num: 1, title: "窄版", narrow: true, steps: [{ tone: "done" }] });
    assert.ok(H.minWidths.includes(36));
    H.minWidths = H.widths = null;
  }
});
test("任務 (kit api 1.28): every machine's task cards; 辦公室 opens one (kit task show there), says a line on it (kit task say there); private and older kits", async (M) => {
  const { tasksOf, taskRows } = M.machines;
  const MIN = 60000, now = Date.now();
  const t3 = { id: 3, title: "修 parser 的 bug", channel: "agentkit", state: "doing", agents: ["dev"], tabs: ["t7"], since: now - 60 * MIN, at: now - 5 * MIN,
    last: { at: now - 5 * MIN, kind: "reply", agent: "dev", tab: "t7", text: "改好了", extra: null }, private: false,
    acts: [{ k: 1, text: "寫測試", agent: "dev", after: [], done: true, at: now - 40 * MIN }, { k: 2, text: "改 parser", agent: null, after: [], done: false, at: now - 30 * MIN },
      { k: 3, text: "上線", agent: "ops", after: [1, 2], done: false, at: now - 20 * MIN }],
    meets: [{ m: 1, topic: "parser 怎麼拆", with: ["dev", "ops"], open: true, at: now - 10 * MIN, replies: 1 }, { m: 2, topic: "要不要先上線", with: ["ops"], open: false, at: now - 30 * MIN, replies: 1 }, { m: "x" }] };
  const parsed = tasksOf([t3, { id: 4, title: "秘密", channel: null, state: "new", agents: [], tabs: [], since: now - MIN, at: now - MIN, last: { text: "x" }, private: true }, { id: "x" }, null]);
  assert.deepEqual(parsed.map((x) => [x.id, x.title, x.channel, x.last?.text ?? null, x.asks]), [[3, "修 parser 的 bug", "agentkit", "改好了", 0], [4, "（私人）", null, null, 0]]);
  assert.equal(tasksOf(undefined), null, "an older kit: no task cards");
  assert.deepEqual(parsed[0].acts.map((a) => [a.k, a.text, a.agent, a.after, a.done]), [[1, "寫測試", "dev", [], true], [2, "改 parser", null, [], false], [3, "上線", "ops", [1, 2], false]], "kit api 1.30's acts");
  assert.deepEqual(parsed[1].acts, [], "a private card: no acts");
  assert.deepEqual(tasksOf([{ ...t3, acts: undefined }])[0].acts, [], "an older kit: no acts");
  { // kit mod 1.198 (#766): a done act in the list keeps only its words; an open one all of it
    const [y] = tasksOf([{ id: 5, state: "doing", agents: [], tabs: [], acts: [
      { k: 1, text: "做完的", agent: "t2", done: true, proof: "abc1234 綠", wait: { kind: "ci", key: "abc1234" }, now: { state: "done", who: "t2", last: { at: 1, who: "t2", text: "好了" } } },
      { k: 2, text: "還沒", agent: "t3", after: [1], wait: { kind: "review", key: "def5678" } }] }]);
    assert.deepEqual([y.acts[0].proof, y.acts[0].wait, y.acts[0].now, y.acts[0].text, y.acts[0].done], [null, null, null, "做完的", true]);
    assert.deepEqual([y.acts[1].wait.kind, y.acts[1].after], ["review", [1]]);
    assert.deepEqual(y.steps.map((s) => s.tone), ["done", "wait"]); assert.equal(y.doneActs, 1);
  }
  { // kit mod 1.260 (#693): a card with more than 50 acts keeps every one not done and the newest done ones, and says how many it left out
    const { actsOf, actsMore } = M.machines, long = Array.from({ length: 120 }, (_, i) => ({ k: i + 1, text: `事 ${i + 1}`, after: i === 119 ? [1, 60] : [], done: ![60, 110, 120].includes(i + 1) }));
    const got = actsOf(long);
    assert.equal(got.length, 50); assert.deepEqual(got.filter((a) => !a.done).map((a) => a.k), [60, 110, 120], "all still to do, wherever they are");
    assert.deepEqual([got[0].k, got[1].k, got[2].k], [60, 72, 73], "the newest done ones, in kit's order");
    assert.equal(actsMore(long, got), 70); assert.equal(actsMore(long, got, 9), 79, "and those kit left out itself");
    assert.equal(actsOf(long.map((a) => ({ ...a, done: false }))).length, 120, "none to do is ever cut");
    assert.equal(actsMore(long.slice(0, 5), actsOf(long.slice(0, 5)), undefined), 0, "a short card, an older kit: nothing left out");
    const [y] = tasksOf([{ id: 5, state: "doing", agents: [], tabs: [], acts: long.slice(-50), acts_more: 70 }]);
    assert.deepEqual([y.acts.length, y.actsMore, y.doneActs], [50, 70, 118]);
    const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
    const card = () => { H.strings = []; H.clicks = {}; M.tasks.cardView(t, 14, { key: "h#5", id: 5 }, { data: { meets: [], thread: [], acts: got, actsMore: 70 } }, {}, () => {}, Date.now()); return H.strings.join("\n"); };
    let out = card();
    for (const w of [/✓ 117 個做完 ›/, /行動 117\/120/, /▸ 做完 117 個/, /#110\n事 110/, /#120\n事 120/, /\n等 60\n/]) assert.match(out, w);
    assert.doesNotMatch(out, /更早做完的沒列出來/, "folded: not said yet");
    H.clicks["kit-task-done-h#5"]({}, cx); out = card();
    assert.match(out, /#119\n事 119/); assert.match(out, /還有 70 個更早做完的沒列出來\n[^]*▾ 做完 117 個/); H.clicks["kit-task-done-h#5"]({}, cx);
    H.strings = []; M.components.taskRow(t, M.common.sizes(14), "r", { num: 5, title: "長的", steps: y.steps, more: y.actsMore });
    assert.ok(H.strings.includes("118/120"), "the list's count is of all of them");
  }
  assert.deepEqual(parsed[0].meets.map((m) => [m.m, m.topic, m.with, m.open, m.replies]), [[1, "parser 怎麼拆", ["dev", "ops"], true, 1], [2, "要不要先上線", ["ops"], false, 1]], "kit api 1.32's meets");
  assert.deepEqual(parsed[1].meets, [], "a private card: no meets");
  assert.deepEqual(tasksOf([{ ...t3, meets: undefined }])[0].meets, [], "an older kit: no meets");
  assert.equal(tasksOf([{ ...t3, asks: [{ id: "a" }, { id: "b" }] }])[0].asks, 2, "kit api 1.29's asks: counted when there");
  assert.equal(M.machines.readStatus({ kit: "0.23.0", api: "1.28", tasks: [t3] }).tasks[0].id, 3);
  assert.equal(taskRows([{ key: "r", reported: true, state: "ok", tasks: parsed }, { key: "m:old", machine: "old", state: "ok", api: "1.27", tasks: null }]), null, "a report file or an older kit only: none");
  fresh(); fakeKit();
  const base = H.answer, talk = [];
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ ...t3, goal: "parser 不再當掉", verify: null,
      thread: [{ at: now - 60 * MIN, kind: "new", agent: null, tab: null, text: t3.title, extra: "agentkit" }, { at: now - 50 * MIN, kind: "take", agent: "dev", tab: "t7", text: "", extra: null },
        ...["先看 log", "找到了", "是 parser", "要拆"].map((text, i) => ({ at: now - (40 - i) * MIN, kind: "reply", agent: "dev", tab: "t7", text, extra: null })),
        { at: now - 30 * MIN, kind: "wait", agent: "dev", tab: "t7", text: "time:1796693400", extra: "3|1796693400" },
        { at: now - 5 * MIN, kind: "reply", agent: "dev", tab: "t7", text: "改好了", extra: null },
        { at: now - 4 * MIN, kind: "act", agent: "dev", tab: "t7", text: "上線", extra: null }, { at: now - 3 * MIN, kind: "actdone", agent: "dev", tab: "t7", text: "寫測試", extra: null },
        { at: now - 2 * MIN, kind: "notice", agent: null, tab: null, text: "行動 #3 可以開始了", extra: null },
        { at: now - 2 * MIN, kind: "meet", agent: "dev", tab: "t7", text: "parser 怎麼拆", extra: "dev,ops" }, { at: now - MIN, kind: "meetend", agent: "ops", tab: "t8", text: "先修再上線", extra: null }, ...talk] }), stderr: "" };
    if (a[0] === "task" && a[1] === "say") { talk.push({ at: Date.now(), kind: "reply", agent: null, tab: null, text: a[a.indexOf("--") + 1], extra: "dev", answered: false }); return { code: 0, stdout: JSON.stringify({ id: 3, kind: "reply", sent: true, to: ["t7"], asked: "dev" }), stderr: "" }; }
    return base(argv, on);
  };
  H.spaces = [{ id: "s1", name: "web", active: true, tabs: [] }];
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [
    { key: "m:srv", machine: "srv", state: "ok", api: "1.28", hasStatus: true, pending: [], tasks: tasksOf([t3]) },
    { key: "here", machine: null, here: true, state: "ok", api: "1.28", hasStatus: true, pending: [], tasks: parsed.slice(1) },
    { key: "m:old", machine: "old", state: "ok", api: "1.27", hasStatus: true, pending: [], tasks: null }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const v = view(M, { role: "office", page: "tasks" }); await settle();
  let out = render(v);
  assert.doesNotMatch(out, /秘密/);
  H.calls = [];
  v.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows).find((x) => x.id === 3 && x.host === "srv"), cx); await settle();
  const show = kitCalls("task");
  assert.deepEqual(show.map((c) => [c.on, c.argv.slice(c.argv[0] === "sh" ? 4 : 1)]), [["srv", ["task", "show", "3", "--json"]]], "on the card's machine");
  v.part.width = 1500; out = render(v);
  // the card (the office plan's 畫面 4-1): labelled rows, acts with ✓ and who they wait for, then the talk folded to its last 6 lines
  assert.match(out, /目標\n/); assert.match(out, /parser 不再當掉/); assert.match(out, /還沒寫\n邊界條件、驗收方式/, "#731: no verify yet: said, not left out (1.274: the ones missing in one line)"); assert.match(out, /驗證結果\n還沒驗/); assert.match(out, /成員 \d+\n/);
  assert.match(out, /✓\n#1\n寫測試\ndev\n/); assert.match(out, /\n#2\n改 parser\n#3\n上線/, "no agent, no wait: nothing (kit mod 1.114: a grey dot, no ○)"); assert.match(out, /#3\n上線\nops\n等 2\n/, "waits only on the undone");
  assert.match(out, /行動 還有 2 個\n/, "the acts' title says how many are left (kit mod 1.274; done/total is in the head)");
  assert.match(out, /#1\nparser 怎麼拆\n進行中\n1\/2\n問 dev、ops/, "a meeting: #, topic, state, answered of asked, whom"); assert.match(out, /#2\n要不要先上線\n已結論\n1\/1\n問 ops/);
  assert.ok(out.indexOf("1 寫測試") < out.indexOf("parser 怎麼拆\n進行中") && H.ids.includes("kit-office-talk-side"), "acts, then meetings; the talk beside the card");
  assert.match(out, /先修再上線\n決定/, "the meetings' conclusions: 決定");
  assert.doesNotMatch(out, /記下行動|行動做完|time:/, "the talk: what was said; acts and waits are in 行動 above");
  // kit mod 1.114: kit's notice and the meeting's events in a row: one line, a click opens them
  assert.match(out, /改好了\n3 則系統紀錄 ›/); assert.doesNotMatch(out, /行動 #3 可以開始了|開會：parser/);
  H.clicks[H.ids.find((i) => i.startsWith("kit-task-sys-m:srv#3-"))]({}, cx); out = render(v);
  assert.match(out, /3 則系統紀錄 ‹/); assert.match(out, /行動 #3 可以開始了/);
  assert.match(out, /開會：parser 怎麼拆（dev、ops）/); assert.match(out, /會議結論：先修再上線/);
  assert.doesNotMatch(out, /先看 log/, "folded: the first lines wait behind 看全部");
  assert.match(out, /看全部（8）/);
  H.clicks["kit-task-all-m:srv#3"]({}, cx);
  out = render(v);
  assert.match(out, /先看 log/); assert.doesNotMatch(out, /開了這張|接下了/, "opening and taking: the title and 格子 say them"); assert.match(out, /收起/);
  H.clicks["kit-task-all-m:srv#3"]({}, cx);
  H.calls = [];
  v.part.say.set_value("記得補測試");
  H.clicks["kit-office-send-line"]({}, cx);
  assert.match(render(v), /記得補測試\n送出中…/, "kit mod 1.100: the line on the card at once, greyed, before kit answers or the card is read again");
  await settle();
  assert.deepEqual(kitCalls("task").filter((c) => c.argv.includes("say")).map((c) => [c.on, c.argv.slice(c.argv[0] === "sh" ? 4 : 1)]), [["srv", ["task", "say", "3", "--json", "--", "記得補測試"]]]);
  assert.ok(kitCalls("task").some((c) => c.argv.includes("show")), "the card read again");
  out = render(v);
  assert.match(out, /記在任務 #3 了，送給 dev 了，等 dev 回/, "kit api 1.45: whom it waits for"); assert.match(out, /記得補測試/);
  assert.match(out, /記得補測試\n● 問了 dev · 還沒回/, "your line not answered yet: under it, who was asked (kit mod 1.307: not 已送給, kit does not say it got there)");
  assert.equal(out.match(/記得補測試/g).length, 1, "the card read again has it: shown once, not also the greyed one");
  { const was = H.answer; H.answer = (argv, on) => ((argv[0] === "sh" ? argv[5] : argv[2]) === "say" ? kitError("not_found", "沒有這張卡") : was(argv, on));
    v.part.say.set_value("這句沒送到"); H.clicks["kit-office-send-line"]({}, cx); assert.match(render(v), /這句沒送到\n送出中…/);
    await settle(); out = render(v);
    assert.equal(out.match(/這句沒送到/g)?.length ?? 0, 0, "not kept: off the card"); assert.equal(v.part.say.value(), "這句沒送到", "given back to the box");
    v.part.say.set_value(""); H.answer = was; }
  // the open card read again every 5 s: an answer someone wrote meanwhile shows without a click; one read at a time
  const again = timers.filter((f) => f.ms === 5000).at(-1);
  talk.push({ at: Date.now(), kind: "reply", agent: "boss", tab: "t4", text: "主管回了", extra: null });
  talk[0].answered = true;   // kit: an agent said one after it
  H.calls = []; again(cx); again(cx); await settle();
  assert.equal(kitCalls("task").filter((c) => c.argv.includes("show")).length, 1, "read again once, not twice at a time");
  out = render(v);
  assert.match(out, /主管回了/, "the answer shows on the open card"); assert.doesNotMatch(out, /還沒回/, "answered: the wait is gone");
  v.part.closeCard(cx);
  assert.doesNotMatch(render(v), /記得補測試/, "closed");
  H.calls = []; again(cx); await settle();
  assert.equal(kitCalls("task").length, 0, "a closed card is not read");
  await v.close(cx);
});
test("任務卡 (kit api 1.40): an act's wait (kit task act --wait): what it waits for, CI's progress, met, overdue (the eta again from running); an older kit: none", async (M) => {
  const { actsOf, waitOf, waitText, waitDue } = M.machines;
  const MIN = 60000, now = Date.now(), since = now - 30 * MIN;
  const ci = { kind: "ci", key: "34be41c0a1b2c3d4", since, eta: now - 10 * MIN, met: null, progress: { at: now - 3 * MIN, result: "queued", note: "排第 2，約 03:40" } };
  assert.deepEqual(waitOf(ci), { kind: "ci", key: "34be41c0a1b2c3d4", since, eta: now - 10 * MIN, met: null, progress: { at: now - 3 * MIN, result: "queued", note: "排第 2，約 03:40" } });
  for (const bad of [null, "ci:x", [], { kind: "CI x", key: "a" }, { kind: "ci", key: "" }, { kind: "ci", key: "x".repeat(201) }]) assert.equal(waitOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(waitOf({ kind: "ask", key: "a", since: "x", eta: -1, met: { result: "ok" }, progress: [] }), { kind: "ask", key: "a", since: null, eta: null, met: null, progress: null }, "bad parts dropped");
  assert.equal(waitOf({ kind: "ci", key: "a", met: { at: now, result: "x".repeat(41), note: 5 } }).met.result, "", "a too long result: empty");
  assert.deepEqual(actsOf([{ k: 1, text: "x" }])[0].wait, null, "an older kit: no wait");
  // queued past its eta: the eta window again from the queue's word (kit 467f872, #188: a queue isn't late)
  let w = waitText(waitOf(ci), now);
  assert.deepEqual(w, { text: "等 CI 34be41c · 排第 2，約 03:40（3 分鐘前）", over: false, met: false });
  assert.match(waitText(waitOf({ ...ci, progress: { at: now - 25 * MIN, result: "queued", note: null } }), now).text, /超過預計 5 分$/, "a queue that hangs: overdue");
  // running: the eta window (20 min) again from when it came
  const run = { ...ci, progress: { at: now - 5 * MIN, result: "running", note: null } };
  assert.equal(waitDue(waitOf(run)), now + 15 * MIN);
  assert.deepEqual(waitText(waitOf(run), now), { text: "等 CI 34be41c · running（5 分鐘前）", over: false, met: false });
  assert.equal(waitText(waitOf({ ...run, progress: { at: now - 25 * MIN, result: "running" } }), now).text, "等 CI 34be41c · running（25 分鐘前） · 超過預計 5 分", "a run that hangs: still overdue");
  assert.deepEqual(waitText(waitOf({ ...ci, met: { at: now, result: "ok", note: "全綠" } }), now), { text: "等 CI 34be41c · 到了：ok（全綠）", over: false, met: true }, "met: never overdue");
  assert.match(M.tasks.lineText({ kind: "wait", text: "time:1796693400" }), /^等時間 (\d+\/\d+ )?\d\d:\d\d$/, "a wait line in words, never time:<epoch> (a task's last line)");
  assert.equal(waitText(waitOf({ kind: "ask", key: "sign-accept", since, eta: null, met: null, progress: null }), now).text, "等你回答一題", "an ask not in the list: not its id (jay #171)");
  H.store["kit.machines.v1"] = { rows: [{ state: "ok", here: true, api: "1.59", pending: [{ kind: "owner", id: "press-switch", what: "請你：重開電腦版，按「改走模擬」並送出" }] }] };
  assert.equal(waitText(waitOf({ kind: "ask", key: "press-switch", since, eta: null, met: null, progress: null }), now).text, "等你回答：請你：重開電腦版，按「改走模擬」並送出", "the question's own words");
  delete H.store["kit.machines.v1"];
  assert.equal(waitText(waitOf({ kind: "on", key: "home-core-upgrade", since }), now).text, "等事件", "kit mod 1.119: an event's own key is never shown");
  assert.equal(waitText(waitOf({ kind: "review", key: "abc1234", since, eta: now + MIN }), now).text, "等審查 abc1234", "before its eta: no warning");
  // kit mod 1.254 (#253): a wait on another act: its card and number, never kit's own key; kinds not known here: 等別的事
  const act = (key, kind = "act") => waitText(waitOf({ kind, key, since }), now).text, step = (key, kind = "act") => M.machines.actStepsOf([{ k: 9, text: "x", wait: waitOf({ kind, key, since }) }])[0].what;
  assert.deepEqual([act("945#20"), act("#3"), act("3"), act("abc1234", "scratch"), act("xyz", "newkind")], ["等 #945 行動 20 做完", "等行動 3 做完", "等別項做完", "等試跑 abc1234", "等別的事"], "a wait in words");
  assert.deepEqual([step("945#20"), step("#3"), step("abc1234", "deploy"), step("xyz", "newkind")], ["等 #945 行動 20", "等行動 3", "等上線", "等別的事"], "a step's few words too");
  assert.equal(waitText(waitOf({ kind: "zap", key: "x", since }), now).text, "等別的事", "a newer kind: not kit's own name (#253)");
  // on the card: under the act's text, the warning color when overdue
  H.strings = [];
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  M.tasks.cardView(t, 14, { key: "h#3", id: 3 }, { data: { goal: "g", verify: null, meets: [], thread: [],
    acts: actsOf([{ k: 1, text: "推 ci", agent: "dev", after: [], done: false, wait: ci }, { k: 2, text: "上線", after: [], done: false }]) } }, {}, () => {}, now);
  const out = H.strings.join("\n");
  assert.match(out, /#1\n推 ci\n等 CI 34be41c · 排第 2，約 03:40（3 分鐘前）\ndev\n/, "queued: the eta again from then, not late (#188)");
  assert.match(out, /#2\n上線\n行動 0\/2/, "no wait: nothing more");
});
test("任務卡 (kit api 1.58): each act's now (在做／在等／還沒動, who, since, the last word) and the card's 卡在 line; an older kit: as before", async (M) => {
  const { actsOf, nowOf, nowText } = M.machines;
  const MIN = 60000, HOUR = 60 * MIN, now = Date.now();
  for (const bad of [null, "idle", [], { state: "busy" }, { who: "a1" }]) assert.equal(nowOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(nowOf({ state: "doing", who: "a1", since: now - HOUR, wait: null, next: null, last: { at: now - 12 * MIN, who: "a1", text: "  CI\n跑中 " } }),
    { state: "doing", who: "a1", since: now - HOUR, wait: null, next: null, last: { at: now - 12 * MIN, who: "a1", text: "CI 跑中" } });
  assert.equal(nowOf({ state: "idle", last: { at: 1, text: "  " } }).last, null, "an empty last word: none");
  assert.deepEqual(nowText(nowOf({ state: "idle", who: "srv/a2", since: now - 5 * HOUR }), now), { text: "srv/a2 · 還沒動 · 5 小時前派的", tone: "idle" });
  assert.deepEqual(nowText(nowOf({ state: "doing", who: "a1", since: now - HOUR, last: { at: now - 12 * MIN, who: "a1", text: "x" } }), now), { text: "a1 · 在做 · 12 分鐘前回報", tone: "doing" });
  assert.equal(nowText(nowOf({ state: "waiting", who: "a1", since: now, wait: "after:#1,#2" }), now).text, "a1 · 等 #1、#2 先做完");
  assert.match(nowText(nowOf({ state: "waiting", who: "a1", since: now, wait: "ci:abc1234", next: now + HOUR }), now).text, /^a1 · 在等 · \d\d:\d\d 叫醒$/);
  assert.equal(nowText(nowOf({ state: "done", who: "a1", since: now }), now), null, "done: the ✓ says it");
  assert.equal(actsOf([{ k: 1, text: "x" }])[0].now, null, "an older kit: no now");
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const card = (data) => { H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3 }, { data: { goal: "g", verify: null, meets: [], thread: [], ...data } }, {}, () => {}, now); return H.strings.join("\n"); };
  const out = card({ stuck: "行動 #2 還沒動（srv/a2，5 小時）", acts: actsOf([
    { k: 1, text: "寫規則", agent: "a1", after: [], done: true, now: { state: "done", who: "a1", since: now } },
    { k: 2, text: "做成機制", agent: "srv/a2", after: [], done: false, now: { state: "idle", who: "srv/a2", since: now - 5 * HOUR } },
    { k: 3, text: "截圖", agent: "a1", after: [2], done: false, now: { state: "waiting", who: "a1", since: now, wait: "after:#2" } },
    { k: 4, text: "修偵測", agent: "a3", after: [], done: false, now: { state: "doing", who: "a3", since: now - HOUR, last: { at: now - 12 * MIN, who: "a3", text: "CI 跑中" } } }]) });
  assert.match(out, /^接著：#2 做成機制$/m, "#240, kit mod 1.119: not on you, nobody started it: 接著 and the act's words (not kit's sentence)");
  assert.doesNotMatch(out, /卡在|不用你處理/);
  assert.ok(out.indexOf("接著：#2") < out.indexOf("目標"), "above the goal");
  assert.match(out, /#2\n做成機制/, "#240: each act with its #k, as the sentence names it");
  assert.match(card({ stuck: "行動 #2 還沒動（你，5 小時）", stuckYou: true, acts: [] }), /等你：行動 #2 還沒動（你，5 小時）/, "#240: on you (kit api 1.61 stuck_you): the orange band");
  assert.match(M.tasks.cardView ? (H.strings = [], M.tasks.cardView(t, 14, { key: "h#3", id: 3, agents: ["mac-main"], tabs: ["t16q"] }, { data: { stuck: "x", meets: [], thread: [], acts: [] } }, {}, () => {}, now), H.strings.join("\n")) : "", /^m\nmac-main\n接的\n格子 ›\n成員/m, "kit mod 1.277: who took it once, with their cell (t16q)");
  assert.match(out, /srv\/a2 · 還沒動 · 5 小時前派的/);
  assert.match(out, /a1 · 等 #2 先做完/);
  assert.match(out, /a3 · 在做 · 12 分鐘前回報\n「CI 跑中」/, "the last word under who is doing it");
  assert.doesNotMatch(out, /^等 2$/m, "with now, no 等 2 on the right too");
  // an older kit: no 卡在, who on the right as before
  const old = card({ acts: actsOf([{ k: 2, text: "做成機制", agent: "srv/a2", after: [], done: false }]) });
  assert.doesNotMatch(old, /卡在|在等|還沒動/);
  assert.match(old, /^srv\/a2$/m);
});
test("任務卡 (kit mod 1.97, #240 jay's design): 輪到你 band only when stuck_you, with the question's buttons; a dot per act; done/total and the pill; no 正在做 unless Herdr says working", async (M) => {
  const { actsOf, actStepsOf, stepText, tasksOf } = M.machines;
  const MIN = 60000, now = Date.now();
  const acts = actsOf([
    { k: 1, text: "手機", done: true, now: { state: "done", since: now } },
    { k: 2, text: "等 CI", done: false, wait: { kind: "ci", key: "abc1234", since: now - 12 * MIN, progress: { at: now - 10 * MIN, result: "running" } }, now: { state: "waiting", wait: "ci:abc1234" } },
    { k: 3, text: "驗收", done: false, wait: { kind: "ask", key: "accept-1", since: now - MIN }, now: { state: "waiting", wait: "ask:accept-1" } },
    { k: 4, text: "改", done: false, now: { state: "doing", since: now - MIN } },
    { k: 5, text: "上線", done: false, now: { state: "waiting", wait: "after:#3,#4" } },
    { k: 6, text: "補", done: false, wait: { kind: "ci", key: "def5678", since: now - MIN, met: { at: now, result: "fail" } }, now: { state: "waiting" } },
    { k: 7, text: "舊", done: false }]);
  const steps = actStepsOf(acts, "行動 #3 等你回答（t16q，1 分鐘）", true, now);
  assert.deepEqual(steps.map((x) => [x.k, x.tone, stepText(x, now)]), [[1, "done", "做完"], [2, "ci", "跑 12 分"], [3, "you", "等你"], [4, "doing", "在做"], [5, "wait", "等 #3、#4"], [6, "bad", "沒過"], [7, "wait", ""]]);
  assert.equal(steps[2].ask, "accept-1", "the stuck act's question");
  assert.equal(actStepsOf(acts, "行動 #3 等你回答（t16q，1 分鐘）", false, now)[2].tone, "wait", "not stuck_you: no orange dot");
  assert.equal(actStepsOf(acts, null, false, now)[1].tone, "ci", "CI running without a stuck sentence: still running");
  const [row] = tasksOf([{ id: 9, title: "字大小", state: "doing", agents: [], tabs: ["t2"], stuck: "行動 #3 等你回答（t16q，1 分鐘）", stuck_you: true, acts: acts.map((a) => ({ ...a, wait: a.wait && { ...a.wait } })) }]);
  assert.equal(row.doneActs, 1); assert.deepEqual(row.pill, { text: "等你", tone: "you" });
  assert.deepEqual(tasksOf([{ id: 9, state: "doing", agents: [], tabs: [], acts: [{ k: 1, done: false, wait: { kind: "ci", key: "abc1234", since: now, progress: { at: now, result: "queued" } } }] }])[0].pill, { text: "● 等 CI", tone: "run" });
  assert.equal(tasksOf([{ id: 9, state: "doing", agents: [], tabs: [], acts: [{ k: 1, done: false }] }])[0].pill.text, null, "an older kit: its state's words");
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const ask = { kind: "owner", id: "accept-1", what: "驗收：字大小", answer: true, choices: ["通過", "要改"] }, other = { kind: "owner", id: "o2", what: "另一題", answer: true, choices: ["好"] };
  const card = (x, data, opts = {}) => { H.strings = []; H.clicks = {}; H.colors = {}; M.tasks.cardView(t, 14, { key: "h#9", id: 9, tabs: ["t2"], host: "home", agents: ["dev"], last: { at: now - 2 * MIN }, ...x },
    { data: { meets: [], thread: [], acts, ...data } }, {}, () => {}, now, opts); return H.strings.join("\n"); };
  const answered = [];
  let out = card({}, { stuck: "行動 #3 等你回答（t16q，1 分鐘）", stuckYou: true, steps }, { asks: [other, ask], onAnswer: (p, c) => answered.push([p.id, c]) });
  assert.match(out, /^等你：驗收：字大小\n通過\n要改/, "the band first: the stuck act's question and its buttons");
  assert.ok(!H.colors["kit-task-you-h#9"]?.bg, "kit mod 1.112: a to-do line in its color, not a solid orange block");
  H.clicks["kit-graph-answer-accept-1-0"]({}, cx); assert.deepEqual(answered, [["accept-1", "通過"]]);
  assert.equal(out.match(/驗收：字大小/g).length, 1, "not again under 等你"); assert.match(out, /另一題/, "the other question stays under 等你");
  assert.match(out, /#3\n驗收\n[^]*#6\n補\n[^]*#2\n等 CI\n[^]*#4\n改\n[^]*#5\n上線\n[^]*#7\n舊\n/, "what needs a look first, the list alone: none has an order here (kit mod 1.274)"); assert.doesNotMatch(out, /個做完 ›/);
  H.store["kit.answered"] = { "home|accept-1": { at: now, text: "通過" } };
  out = card({}, { stuck: "行動 #3 等你回答（t16q，1 分鐘）", stuckYou: true, steps }, { asks: [other], onAnswer: () => {} });
  assert.doesNotMatch(out, /^等你：/m, "kit mod 1.100: its question just answered here: the band goes before the card is read again"); assert.doesNotMatch(out, /輪到你/);
  H.store["kit.answered"] = {};
  out = card({}, { stuck: "行動 #2 等 CI abc1234（t2，3 分鐘）", stuckYou: false });
  assert.doesNotMatch(out, /^等你：/m, "not on you: no band"); assert.doesNotMatch(out, /輪到你/); assert.match(out, /在等：CI 跑完/, "kit mod 1.119: 在等 in plain words, not kit's sentence");
  H.agents = undefined;
  assert.match(card({}, {}), /d\ndev\n接的\n格子 ›\n2 分鐘前更新\n成員/, "status unknown: no 正在做, who took it and when it moved");
  H.agents = [{ address: "home/t2", status: "idle" }];
  assert.doesNotMatch(card({}, {}), /正在做/, "not working: none");
  H.agents = [{ address: "home/t2", status: "working" }];
  assert.match(card({}, {}), /dev\n接的 · 在忙(\n|$)/, "kit mod 1.119 (#295 誰在做): working, but at none of this card's acts: not 正在做 here");
  assert.doesNotMatch(card({}, {}), /正在做/);
  const at = acts.map((a) => (a.k === 4 ? { ...a, agent: "t2", move: { k: "moving", c: "t2" } } : a));
  assert.match(card({}, { acts: at }), /\n接的 · 正在做/, "at one of its acts now (home/t2 for the card's t2 on home): 正在做");
  assert.match(card({ tabs: ["home/t2"], host: null }, { acts: at.map((a) => (a.k === 4 ? { ...a, agent: "home/t2" } : a)) }), /接的 · 正在做/, "a tab kit wrote as machine/tab");
  H.agents = undefined;
});
test("任務卡 (kit mod 1.81, #171 盤點 #10): a waiting act is one line, who and what it waits for; a wait's key kit wrote as its last word is not shown; after: as before", async (M) => {
  const { actsOf, actLine } = M.machines;
  const MIN = 60000, now = new Date(2026, 11, 8, 19, 30).getTime(), at20 = Math.floor(new Date(2026, 11, 8, 20, 0).getTime() / 1000);
  const [a] = actsOf([{ k: 3, text: "收齊", agent: "a1", after: [], done: false, wait: { kind: "time", key: String(at20), since: now - MIN },
    now: { state: "waiting", who: "a1", since: now - MIN, wait: `time:${at20}`, next: at20 * 1000, last: { at: now - MIN, who: "a2", text: `time:${at20}` } } }]);
  assert.deepEqual(actLine(a, now), { text: "a1 · 等時間 20:00", tone: "waiting", said: null });
  const [b] = actsOf([{ k: 4, text: "x", agent: "a1", after: [], done: false, now: { state: "doing", who: "a1", since: now - MIN, last: { at: now - MIN, who: "a1", text: "CI 跑中" } } }]);
  assert.equal(actLine(b, now).said.text, "CI 跑中", "a real word stays");
  const [c] = actsOf([{ k: 5, text: "x", agent: "a1", after: [2], done: false, now: { state: "waiting", who: "a1", since: now, wait: "after:#2" } }]);
  assert.equal(actLine(c, now).text, "a1 · 等 #2 先做完");
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3 }, { data: { goal: "g", verify: null, meets: [], thread: [], acts: [a] } }, {}, () => {}, now);
  const out = H.strings.join("\n");
  assert.match(out, /#3\n收齊\na1 · 等時間 20:00\n/);
  assert.doesNotMatch(out, /time:\d|叫醒/, "no raw key, no second line for the same time");
});
test("說明頁 (#180, kit e410398): a question's and a card's pages, checked; 看說明頁 opens it in an agent-page tab on its folder (another machine's as <machine>_<term>)", async (M) => {
  const { pagesOf, pageAt, pendingOf } = M.machines;
  const P = "/home/u/.config/herdr-app/mods/agent-page/.pages/a1/20261208-1950-設計稿.html";
  assert.deepEqual(pagesOf([{ path: P, title: "設計稿", machine: null }, { path: "/etc/passwd" }, { path: "/x/agent-page/.pages/a1/../b.html" }, null, { path: P.replace(".pages", "pages"), title: 3 }]),
    [{ path: P, url: null, title: "設計稿", machine: null }, { path: P.replace(".pages", "pages"), url: null, title: null, machine: null }], "an agent-page .html only, no ..");
  assert.deepEqual(pagesOf([{ path: null, url: "https://example.com/a", title: "稿", machine: null }, { path: null, url: "javascript:alert(1)" }, { path: null, url: "file:///etc/passwd" }]),
    [{ path: null, url: "https://example.com/a", title: "稿", machine: null }], "kit 3ad669c's web address: http(s) only");
  assert.deepEqual(pagesOf("x"), []);
  assert.deepEqual(pageAt({ path: P, machine: null }), { dir: "a1", file: "20261208-1950-設計稿.html", machine: null, term: "a1" });
  assert.deepEqual(pageAt({ path: P, machine: "srv" }), { dir: "srv_a1", file: "20261208-1950-設計稿.html", machine: "srv", term: "a1" }, "another machine's: agent-page copies it from there");
  assert.equal(pageAt({ path: P, machine: null }, "srv").dir, "srv_a1", "null on a remote kit: that kit's machine");
  assert.deepEqual(pendingOf([{ kind: "owner", id: "q", what: "看稿", pages: [{ path: P, title: "設計稿" }] }])[0].pages, [{ path: P, url: null, title: "設計稿", machine: null }]);
  assert.deepEqual(pendingOf([{ kind: "owner", id: "q", what: "舊 kit" }])[0].pages, [], "an older kit: none");
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3, host: "srv" }, { data: { goal: "g", verify: null, acts: [], meets: [], thread: [], pages: [{ path: P, title: "2026-11-30-0315-辦公室三分頁設計稿", machine: null }] } }, {}, () => {}, Date.now());
  assert.ok(H.strings.includes("說明頁") && H.strings.includes("看說明頁：辦公室三分頁設計稿"), "a 說明頁 row with its button");
  H.runs = []; H.store = {};
  M.tasks.openPageTab({ path: P, title: "設計稿", machine: null }, "srv");
  assert.equal(H.store["agent-page/srv_a1/tab"], "20261208-1950-設計稿.html", "that page's tab picked");
  assert.deepEqual(H.runs, [["tab.new", { name: "設計稿", mod: "agent-page", props: { dir: "srv_a1", machine: "srv", term: "a1", page: "20261208-1950-設計稿.html" } }]]);
  H.runs = []; H.calls = [];
  M.tasks.openPageTab({ path: null, url: "https://example.com/a", title: "稿", machine: null });
  assert.deepEqual(H.runs, [], "a web address: no agent-page tab");
  assert.ok(H.calls.some((c) => JSON.stringify(c).includes("/usr/bin/open") && JSON.stringify(c).includes("https://example.com/a")), "the browser, with the address");
});
test("任務卡 (kit api 1.43, #731): 目標、邊界條件、驗收方式、驗證結果 always (還沒寫／還沒驗 when kit has none), 為什麼 when written; the members and the acts each owns", async (M) => {
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const card = (data) => { H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3 }, { data: { goal: "g", verify: null, acts: [], meets: [], thread: [], ...data } }, {}, () => {}, Date.now()); return H.strings.join("\n"); };
  assert.match(card({ why: "使用者卡住", bounds: "不改畫面" }), /目標\ng\n邊界條件\n不改畫面\n還沒寫\n驗收方式\n驗證結果\n還沒驗\n為什麼\n使用者卡住\n/);
  assert.doesNotMatch(card({ why: null, bounds: null }), /為什麼/);
  // kit mod 1.308 (#1264): on 辦公室's page a long 邊界條件 is two lines until a click, 目標 is always whole
  const long = "很長的邊界條件".repeat(30), page = () => { H.strings = []; M.tasks.cardView(t, 14, { key: "h#5", id: 5 }, { data: { goal: long, bounds: long, verify: "短的", acts: [], meets: [], thread: [] } }, {}, () => {}, Date.now(), { plain: true, w: 900 }); return H.strings; };
  let said = page(); assert.equal(said.filter((x) => x === long).length, 1, "目標 whole, 邊界條件 cut"); assert.ok(said.some((x) => x.endsWith("…") && long.startsWith(x.slice(0, -1))) && said.includes("短的")); assert.equal(H.tips["kit-task-spec-h#5-邊界條件"], "看全文"); assert.ok(!("kit-task-spec-h#5-驗收方式" in H.tips), "a short one has nothing to open");
  H.clicks["kit-task-spec-h#5-邊界條件"]({}, { notify() {} }); said = page(); assert.equal(said.filter((x) => x === long).length, 2, "a click: whole"); H.clicks["kit-task-spec-h#5-邊界條件"]({}, { notify() {} });
  assert.match(card({ state: "done", proof: "CI 綠 abc" }), /\nCI 綠 abc\n驗證結果\n/); assert.match(card({ state: "done" }), /驗證結果\n收卡時沒寫/);
  const acts = [{ k: 1, text: "畫", agent: "dev", done: true, after: [] }, { k: 2, text: "審", agent: "rev", done: false, after: [] }, { k: 3, text: "改", agent: "dev", done: false, after: [] }];
  const ms = M.tasks.membersOf({ agents: ["dev"] }, acts);
  assert.deepEqual(ms.map((m) => [m.name, m.took, m.todo, m.done]), [["dev", true, [3], [1]], ["rev", false, [2], []]], "who took it first, each one's acts");
  assert.match(card({ acts }), /成員\n/);
  assert.deepEqual(M.tasks.membersIn([{ tab: "t5", agent: "dev", took: true, open: [3], done: [1, "x"] }, { tab: "t9" }, {}]).map((m) => [m.name, m.took, m.todo, m.done, m.doneN]), [["dev", true, [3], [1], 2], ["t9", false, [], [], 0]], "kit's members win; a tab without a role by its tab");
  assert.match(card({ acts, members: M.tasks.membersIn([{ agent: "kitrole", open: [2] }]) }), /kitrole\n手上 1 個\n/);
  assert.equal(M.tasks.verifiedIn({ state: "none" }), null);
  // 1.292 (#1264): who checked, by its role's name
  M.names.setWho({ names: {}, agents: {}, titles: { dev: "開發的" } });
  assert.match(card({ verified: M.tasks.verifiedIn({ state: "done", by: "dev", how: "abc", result: "好" }) }), /\n好\n開發的\n怎麼驗/, "not the role's id");
  M.names.setWho({ names: {}, agents: {} });
  // a done card: how many acts were left when it was closed, and no 「這張 3 小時沒動」 beside 成員
  const left = (state) => { H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3, last: { at: Date.now() - 3 * 3600000 } }, { data: { state, goal: "g", acts, meets: [], thread: [] } }, {}, () => {}, Date.now(), { plain: true }); return H.strings.join("\n"); };
  assert.match(left("doing"), /這張 3 小時沒動/); assert.match(left("doing"), /行動 還有 2 個/);
  assert.doesNotMatch(left("done"), /沒動/); assert.match(left("done"), /行動 收的時候還有 2 個沒做/);
  assert.match(card({ verified: M.tasks.verifiedIn({ state: "answered", by: "站長", how: "手機走一遍", result: "通過" }) }), /\n通過\n站長\n怎麼驗\n手機走一遍\n驗證結果/);
  assert.match(card({ verified: M.tasks.verifiedIn({ state: "asking" }) }), /\n驗收題還沒答\n驗證結果/); assert.match(card({ acts }), /#2\n審[\s\S]*\nrev\n/, "each act's owner on its row");
  assert.match(card({ verified: M.tasks.verifiedIn({ state: "done" }), proof: "CI 綠 abc" }), /\nCI 綠 abc\n驗證結果\n/, "verified with nothing written in it: the card's proof (as the phone)");
  // jay 12/20 03:00: 「這些請用 agents panel agent 的名字」: kit's label on a member's row, its title on an act's owner and a face; the address in the tooltip
  const kms = M.tasks.membersIn([{ tab: "home/t1h", agent: "reviewer", title: "reviewer", label: "#herdr › reviewer", open: [2] }, { tab: "t5", agent: "dev", title: "Herdr 設計", label: "#herdr › Herdr 設計", took: true, open: [3], done: [1] }]);
  assert.deepEqual(kms.map((m) => [m.name, m.short, m.tab]), [["#herdr › reviewer", "reviewer", "home/t1h"], ["#herdr › Herdr 設計", "Herdr 設計", "t5"]]);
  assert.equal(M.tasks.memberOf(kms, "dev")?.short, "Herdr 設計", "a role finds its member too"); assert.equal(M.tasks.memberOf(kms, "home/t5"), null, "another machine's t5 is not this one's");
  const named = card({ acts: [{ k: 2, text: "審", agent: "home/t1h", after: [], done: false }], members: kms });
  { // kit mod 1.224 (#733): two cells of one role by their addresses; an act that names only the role: the role alone; who took it isn't said twice
    const two = M.tasks.membersIn([{ tab: "home/t1h", agent: "reviewer", title: "審查", label: "#infra › 審查", took: true, open: [2] }, { tab: "t2c", agent: "reviewer", title: "審查", label: "#infra › 審查", open: [3] }, { tab: "t5", agent: "dev", title: "Herdr 設計", open: [] }], "box");
    assert.deepEqual(two.map((m) => [m.name, m.short]), [["#infra › 審查（home/t1h）", "審查（home/t1h）"], ["#infra › 審查（box/t2c）", "審查（box/t2c）"], ["Herdr 設計", "Herdr 設計"]]);
    assert.equal(M.tasks.memberOf(two, "reviewer").short, "審查", "which of the two isn't known"); assert.equal(M.tasks.memberOf(two, "t2c").short, "審查（box/t2c）");
    H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3, tabs: ["home/t1h"], agents: ["reviewer"] }, { data: { goal: "g", verify: null, acts: [], meets: [], thread: [], members: two } }, {}, () => {}, Date.now());
    assert.match(H.strings.join("\n"), /還沒驗\n審\n審查（home\/t1h）\n接的 · 手上 1 個\n/, "once"); }
  assert.match(named, /\nreviewer\n手上 1 個\n/); card({ members: kms }); assert.equal(H.tips["kit-task-member-h#3-home/t1h"], "#herdr › reviewer\nhome/t1h", "the Agents panel's whole name and the address in the tooltip"); assert.match(named, /#2\n審[\s\S]*\nreviewer\n/, "the act's owner by its Agents panel name"); assert.doesNotMatch(named, /\nhome\/t1h\n/, "not the address");
});
test("任務卡 (kit api 1.46, kit mod 1.49): a meeting's steps, who handed in what, the ways with the supervisor's pick, a closed one's conclusion folded; 放行: the 3 shas, kit's ok and same; an older kit: as before", async (M) => {
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const card = (data) => { H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3 }, { data: { goal: "g", verify: null, acts: [], meets: [], thread: [], ...data } }, {}, () => {}, Date.now()); return H.strings.join("\n"); };
  const at = new Date(2026, 11, 7, 1, 55).getTime();
  const meets = M.machines.meetsOf([{ m: 1, topic: "手機看盤卡頓", with: ["front", "chart", "back"], open: true, at, replies: 2, step: 2,
    members: [{ agent: "front", replied: true, at, text: "縮放時先畫粗的" }, { agent: "back", replied: false, at: null, text: null }],
    options: [{ n: 1, text: "A＋B 一起", recommended: true }, { n: 2, text: "A 就好", recommended: false }], conclusion: null },
    { m: 2, topic: "要不要先上線", with: ["ops"], open: false, at, replies: 1, step: 4, members: [{ agent: "ops", replied: true, at, text: "先上" }], options: [], conclusion: "先上線，下週再看" }]);
  let out = card({ meets });
  assert.match(out, /#1\n手機看盤卡頓\n進行中\n1 先問清楚\n2 各自提做法\n3 選做法\n4 寫成任務\nfront\n交了\n縮放時先畫粗的\n01:55\nback\n還沒交\n\n1\nA＋B 一起\n主管建議\n2\nA 就好\n/);
  assert.match(out, /#2\n要不要先上線\n已結論\n結論：先上線，下週再看\n看經過\n/); assert.doesNotMatch(out, /先上\n/, "a closed one: its talk folded");
  const shas = (x) => M.machines.shasOf(x);
  assert.equal(shas({ sent: null, reviewed: null, live: "abc1234", ok: false, same: false }), null, "nothing sent: no 放行");
  out = card({ shas: shas({ sent: "a3f91c2aa", reviewed: "a3f91c2aa", live: null, ok: true, same: false }) });
  assert.match(out, /送審\na3f91c2\n審查 OK\na3f91c2\n✓\n實際裝的\n—\n審查看過的就是送審的那個，還沒裝\n放行/);
  assert.match(card({ shas: shas({ sent: "7c2e1d4", reviewed: "a3f91c2", live: "a3f91c2", ok: false, same: false }) }), /審查 OK 的不是最新送審的，要重看/);
  { const k = "h#3", out = card({ shas: shas({ sent: "a3f91c2aa", reviewed: "a3f91c2aa", live: "7c2e1d4ff", ok: true, same: false }) });
    assert.match(out, /裝的跟審查看過的不一樣/, "installed not the reviewed: the worst, said");
    H.clicks[`kit-task-sha-${k}-live`]({}, cx); assert.equal(H.clipboard.at(-1), "7c2e1d4ff", "a click copies the whole sha");
    assert.match(card({ shas: shas({ sent: "a3f91c2aa", reviewed: "a3f91c2aa", live: "7c2e1d4ff", ok: true, same: false }) }), /已複製/); }
  assert.match(card({ shas: shas({ sent: "a3f91c2", reviewed: "a3f91c2", live: "a3f91c2", ok: true, same: true }) }), /裝的就是審查看過的/);
  assert.match(card({ shas: shas({ sent: "a3f91c2", reviewed: "a3f91c2", live: "7c2e1d4", ok: true, same: false }) }), /裝的跟審查看過的不一樣/, "installed not the reviewed: said (red)");
  // kit 0.32.1: each machine's: all the same says how many; one that differs is named
  const each = (live) => shas({ sent: "a3f91c2", reviewed: "a3f91c2", live, ok: true, same: false });
  assert.match(card({ shas: each([{ machine: "mac", sha: "a3f91c2", same: true, how: "reported" }]) }), /實際裝的 · 1 台 · 有回報的/, "kit 0.32.1: one reported, not read: said");
  assert.match(card({ shas: each([{ machine: null, kind: "git", sha: "a3f91c2", same: true, how: "read" }]) }), /實際裝的\na3f91c2\n✓\n裝的就是審查看過的/, "an old single live (machine null): as before");
  assert.match(card({ shas: each([{ machine: "home", kind: "file", sha: "9e8d7c6b", same: null, how: "read" }]) }), /home：9e8d7c6b 種類不同，沒辦法比/, "same null: can't compare, not red");
  assert.match(card({ shas: shas({ sent: "9e8d7c6b5a", sent_kind: "file", sent_how: "reported", reviewed: "9e8d7c6b5a", reviewed_kind: "file", live: [], ok: true, same: false }) }),
    /送審 · 回報的\n9e8d7c6b\n/, "sent: a file's 8, reported said");
  assert.match(card({ shas: each([{ machine: "mac", sha: "a3f91c2", tree: "t", same: true }, { machine: "home", sha: "b1b1b1b", tree: "t", same: true }]) }), /實際裝的 · 2 台\na3f91c2\n✓\n2 台裝的都是審查看過的/);
  assert.match(card({ shas: each([{ machine: "mac", sha: "a3f91c2", same: true }, { machine: "win-trade", sha: "7c2e1d4ff", same: false }]) }), /win-trade：7c2e1d4 裝的跟審查看過的不一樣/);
  assert.match(card({ shas: each([{ machine: "home", sha: "9e8d7c6b5a", kind: "file", same: true }]) }), /實際裝的（檔案 sha256） · 1 台\n9e8d7c6b\n/, "a host script's: its file's sha256, 8 of it, said so");
  assert.doesNotMatch(card({ meets: M.machines.meetsOf([{ m: 1, topic: "x", with: ["a"], open: true, replies: 0 }]) }), /先問清楚/, "an older kit: no steps");
});
test("分工中 (kit api 1.51): an open 分工 meeting says who hasn't answered; closed or another topic: nothing", async (M) => {
  const { splitText, meetsOf } = M.machines;
  assert.equal(splitText({ meets: meetsOf([{ m: 3, topic: "分工", with: ["t2", "t56k"], open: true, replies: 0,
    members: [{ agent: "t2", replied: true }, { agent: "t56k", replied: false }] }]) }), "分工中 · 等 t56k回");
  assert.equal(splitText({ meets: meetsOf([{ m: 3, topic: "分工", with: ["a", "b", "c"], open: true, replies: 1 }]) }), "分工中 · 等 2 個回", "no members: how many");
  assert.equal(splitText({ meets: meetsOf([{ m: 3, topic: "分工", with: ["a"], open: true, replies: 1 }]) }), "分工中");
  assert.equal(splitText({ meets: meetsOf([{ m: 3, topic: "分工", with: ["a"], open: false }]) }), null, "closed");
  assert.equal(splitText({ meets: meetsOf([{ m: 3, topic: "CI 紅", with: ["a"], open: true }]) }), null, "another topic");
  assert.equal(splitText({}), null);
});
test("kit api 1.31: the office (kit status), 卡住的 from kit office patrol (a read, this computer only); an older kit: nothing", async (M) => {
  const { officeOf, stuckOf, officeRow, readStatus, askKit, tasksOf } = M.machines;
  const MIN = 60000, now = Date.now();
  assert.deepEqual(officeOf({ boss: "boss", tab: null }), { boss: "boss", tab: null }); assert.equal(officeOf(undefined), null);
  { const { channelsOf } = M.machines;
    assert.deepEqual(channelsOf([{ name: "qt-app", repos: ["qt-app"], agents: ["t1d6", "home/t1d", 3], configured: true }, { repos: [] }]),
      [{ name: "qt-app", repos: ["qt-app"], agents: ["t1d6", "home/t1d"], configured: true, lead: null, leadTab: null, parent: null, order: [], open: 0 }], "kit status channels: kept, bad entries and names dropped");
    assert.equal(channelsOf([{ name: "qt-app", lead: "t1d6" }])[0].lead, "t1d6", "kit api 1.44: its lead");
    assert.equal(channelsOf(undefined), null); }
  assert.deepEqual(stuckOf([{ id: 5, why: "idle", since: now - 90 * MIN, text: "修 CI" }, { id: "x" }, null]), [{ id: 5, why: "idle", since: now - 90 * MIN, text: "修 CI" }]);
  assert.deepEqual(readStatus({ kit: "0.26.0", api: "1.31", office: { boss: "boss", tab: "t3" } }).office, { boss: "boss", tab: "t3" });
  assert.equal(officeRow([{ key: "here", here: true, state: "ok", api: "1.30", office: null }]), null, "kit api 1.30: no office");
  fresh(); fakeKit();
  const base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "status") return { code: 0, stdout: JSON.stringify({ kit: "0.26.0", api: "1.31", office: { boss: "boss", tab: "t3" }, tasks: [] }), stderr: "" };
    if (a[0] === "office" && a[1] === "patrol") return { code: 0, stdout: JSON.stringify({ stuck: [{ id: 5, why: "ask", since: now - 90 * MIN, text: "x" }] }), stderr: "" };
    return base(argv, on);
  };
  H.calls = [];
  assert.deepEqual((await askKit(null)).stuck.map((x) => [x.id, x.why]), [[5, "ask"]], "this computer: patrolled");
  assert.equal((await askKit("srv")).stuck, null, "another machine: not patrolled");
  assert.deepEqual(kitCalls("office").map((c) => [c.on, c.argv.slice(1)]), [[null, ["office", "patrol", "--json"]]]);
  { // kit api 1.67 (kit mod 1.129): --since-hash; {"same": true} → the last answer is used, an unknown hash → asked again in full
    const prev = H.answer, st = { kit: "0.32.52", api: "1.67", office: { boss: "boss", tab: "t3" }, tasks: [] }, seen = [];
    const api0 = H.store["kit.api.v1"]; H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.67", at: Date.now() } }; M.common.forget("s:kit.api.v1");
    H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      if (a[0] !== "status" || on) return prev(argv, on);
      if (a.includes("--since-hash")) assert.ok(a.includes("--lite"), "kit mod 1.260: the short form (api 1.67 has both)");
      const i = a.indexOf("--since-hash"); seen.push(i < 0 ? null : a[i + 1]);
      return { code: 0, stdout: JSON.stringify(i >= 0 && a[i + 1] === "h1" ? { same: true, hash: "h1" } : { ...st, ...(i >= 0 ? { hash: "h1" } : {}) }), stderr: "" }; };
    M.machines.patrolAged(); H.calls = [];
    const pat = () => kitCalls("office").filter((c) => c.argv.includes("patrol")).length;
    const a1 = await askKit(null); await new Promise((r) => setTimeout(r, 1)); const a2 = await askKit(null);
    assert.equal(a1.office.tab, "t3"); assert.equal(a2.office.tab, "t3", "same: the last answer");
    assert.deepEqual(seen, ["", "h1"], "first with an empty hash, then the one kit gave");
    // kit mod 1.171 (#633): kit status the same: the patrol (2 s of a core) not asked again within 30 s, its stuck list kept
    assert.equal(pat(), 1, "status unchanged within 30 s: one patrol, not two");
    assert.deepEqual(a2.stuck.map((x) => x.id), [5], "the kept stuck list");
    // nothing changes (no event): the patrol is still asked once 30 s passed
    M.machines.patrolAged(); await askKit(null);
    assert.equal(pat(), 2, "no change for 30 s: asked again");
    // a change (a new hash): asked at once
    st.tasks = [{ id: 1 }]; seen.length = 0;
    H.answer = ((inner) => (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      if (a[0] === "status" && !on) return { code: 0, stdout: JSON.stringify({ ...st, hash: "h2" }), stderr: "" }; return inner(argv, on); })(H.answer);
    await askKit(null);
    assert.equal(pat(), 3, "kit status changed: the patrol asked at once");
    H.answer = prev; H.store["kit.api.v1"] = api0; M.common.forget("s:kit.api.v1"); }
  { // kit mod 1.261 (#693): another machine's kit asked in the short form too; one that refuses it: the plain form, and so for an hour
    const prev = H.answer, api0 = H.store["kit.api.v1"], up = { ok: true, kind: "ok", api: "1.76", at: Date.now() };
    H.store["kit.api.v1"] = { "": up, old: up, fresh: up, down: up }; M.common.forget("s:kit.api.v1");
    const seen = { old: [], fresh: [], down: [] };
    H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      if (a[0] !== "status" || !seen[on]) return prev(argv, on);
      const lite = a.includes("--lite"); seen[on].push(lite);
      if (on === "down" || (on === "old" && lite)) return { code: 1, stdout: "", stderr: "kit: 別台叫的 kit 這台不做「kit status」" };
      return { code: 0, stdout: JSON.stringify({ kit: "0.32.60", api: "1.76", office: { boss: on, tab: "t3" }, tasks: [], hash: "h" }), stderr: "" }; };
    const wait = () => new Promise((r) => setTimeout(r, 1)), hour = skew;
    assert.equal((await askKit("fresh")).office.boss, "fresh"); await wait(); await askKit("fresh");
    assert.deepEqual(seen.fresh, [true, true], "let in: always the short form");
    assert.equal((await askKit("old")).office.boss, "old", "refused: read all the same"); await wait(); await askKit("old");
    assert.deepEqual(seen.old, [true, false, false], "refused once, not each time");
    skew += 3700000; await askKit("old"); skew = hour;
    assert.deepEqual(seen.old.slice(3), [true, false], "an hour on: the short form tried again");
    await askKit("down"); assert.equal(seen.down.length, 2); await wait(); await askKit("down");
    assert.deepEqual(seen.down.slice(2), [true, false], "failed both ways: not taken for a refusal");
    H.answer = prev; H.store["kit.api.v1"] = api0; M.common.forget("s:kit.api.v1"); }
  H.calls = [];
  await Promise.all([M.common.kit(["office", "patrol", "--json"], 5000), M.common.kit(["office", "patrol", "--json"], 5000)]);
  assert.equal(kitCalls("office").length, 1, "patrol is a read: two at once share one run");
});
test("header (kit api 1.31): the task its terminal took (from the kept kit status, no kit call) as #N 標題 + state, a click opens it in a window (role task: kit task show / say there); 開成任務 on every agent's pane: ⌘K's 交給主管 dialog with this pane as the source; role newtask: kit task new -- <text>, hc asks that tab to take it; an older kit: no chip", async (M) => {
  const { tasksOf } = M.machines, now = Date.now();
  fresh(); fakeKit({ api: "1.31" });
  const base = H.answer, made = [];
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "修 parser 的 bug", state: "doing", goal: "parser 不再當掉", thread: [] }), stderr: "" };
    if (a[0] === "task" && a[1] === "say") return { code: 0, stdout: JSON.stringify({ id: 3, kind: "reply", sent: true, to: ["t1"] }), stderr: "" };
    if (a[0] === "task" && a[1] === "new") { made.push([on, a]); return { code: 0, stdout: JSON.stringify({ id: 9, title: a.at(-1), state: "new" }), stderr: "" }; }
    return base(argv, on);
  };
  const card = (x) => ({ title: "", channel: null, state: "doing", agents: [], tabs: [], since: now, at: now, private: false, ...x });
  const rows = (api, tasks) => ({ done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [
    { key: "here", machine: null, here: true, state: "ok", api, hasStatus: true, pending: [], tasks: tasksOf(tasks) },
    { key: "m:box", machine: "box", state: "ok", api: "1.31", hasStatus: true, pending: [], tasks: tasksOf([card({ id: 7, title: "別台的", tabs: ["t1"] })]) }] });
  H.store["kit.machines.v1"] = rows("1.31", [card({ id: 3, title: "修 parser 的 bug", tabs: ["t1"] }), card({ id: 4, private: true, tabs: ["t2"] })]);
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }, { id: "s2", machine: "box", tabs: [{ id: "tab2" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" },
    { pane: "p2", terminal: "t2", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" },
    { pane: "p3", terminal: "box/t1", tab: "tab2", cwd: "/y", status: "idle", program: { agent: true, name: "Codex" }, app: "codex" }];
  H.agents = [{ pane: "p2", address: "t2", status: "idle" }];
  const head = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle();
  H.calls = [];
  let out = render(head);
  assert.doesNotMatch(out, /#3|開成任務/, "kit mod 1.115: 任務和題目 off (the default): no task, no 開成任務"); assert.match(out, /^Claude Code\n…\nKit/, "the name and the Kit badge");
  H.store["kit.header.more"] = true; out = render(head);
  assert.match(out, /#3 修 parser 的 bug\n在做\n開成任務/, "開成任務 beside the task too");
  assert.equal(H.calls.length, 0, "render asks nothing");
  H.clicks["kit-task-chip-p1"]({}, cx);
  assert.deepEqual(H.overlays.at(-1), { kind: "window", key: "kit-task", mod: "kit", props: { role: "task", host: null, id: 3 }, width: 420, height: 0.7 });
  H.props = { role: "header", pane: "p2", terminal: "t2" }; head.part.paneId = "p2";   // (kit mod 1.132: a header is its pane's for good, as Herdr gives props once: the same copy made another pane's)
  assert.match(render(head), /#4（私人）\n在做/);
  H.props = { role: "header", pane: "p3", terminal: "box/t1" }; head.part.paneId = "p3";
  assert.match(render(head), /#7 別台的/, "another machine's pane: that machine's tasks");
  H.clicks["kit-task-chip-p3"]({}, cx);
  assert.equal(H.overlays.at(-1).props.host, "box");
  // a layout with a terminals' block: the chip opens 任務 (kit mod 1.119: not 等你; the one Kit tab, made once) with that
  // task's card, no window
  H.layout = gridLayout(); H.store.layout = "jay"; H.runs = []; const opened = H.overlays.length;
  H.clicks["kit-task-chip-p3"]({}, cx);
  assert.deepEqual({ ...H.store["kit.office.open"], at: 0 }, { host: "box", id: 7, at: 0 }); assert.ok(H.store["kit.office.open"].at > 0, "at: asked now");
  assert.deepEqual(H.runs, [["tab.new", { name: "任務", space: "s1", mod: "kit", props: { role: "office", page: "tasks" } }]]);
  assert.equal(H.store["kit.office.page"], "tasks");
  assert.equal(H.overlays.length, opened);
  H.layout = { id: "root", children: [] };
  // the window: the card read on its machine, a line said there
  const w = view(M, { role: "task", host: null, id: 3, overlay: "o7" }); await settle();
  out = render(w);
  assert.match(out, /#3\n修 parser 的 bug\n在做/); assert.match(out, /parser 不再當掉/); assert.match(out, /還沒寫\n邊界條件、驗收方式/, "#731: not written: said"); assert.match(out, /還沒有人說話/);
  w.part.input.set_value("-補測試"); H.clicks["kit-task-say-here#3"]({}, cx); await settle();
  assert.ok(kitCalls("task").some((c) => c.argv.slice(1).join(" ") === "task say 3 --json -- -補測試"));
  assert.match(render(w), /記在任務 #3 了（送給 t1）/);
  H.clicks["kit-task-close"]({}, cx);
  assert.deepEqual(H.closed, ["o7"]);
  // 開成任務: there without a hover; ⌘K's dialog, told where it came from
  H.props = { role: "header", pane: "p2", terminal: "t2" }; head.part.paneId = "p2";
  H.store["kit.machines.v1"] = rows("1.31", []);
  head.part.hovered = false; render(head);
  H.clicks["kit-newtask-p2"]({}, cx);
  assert.deepEqual(H.overlays.at(-1), { mod: "kit", props: { role: "office-say", from: { name: "Claude Code", address: "t2" } }, kind: "dialog", width: 480, modal: false });
  // role newtask (kit task new, then that tab asked to take it)
  const d = view(M, { role: "newtask", host: null, term: "t2", address: "t2", name: "Claude Code", overlay: "o8" });
  assert.match(render(d), /把 Claude Code 在做的事開成任務/);
  H.calls = []; H.overlays = []; H.closed = [];
  d.part.input.set_value("-修 CI 紅燈"); H.clicks["kit-newtask-ok"]({}, cx); await settle();
  assert.deepEqual(made, [[null, ["task", "new", "--json", "--", "-修 CI 紅燈"]]]);
  assert.deepEqual(H.calls.find((c) => c.argv[0] === "hc").argv, ["hc", "send", "--json", "t2", "請 kit task take 9（站長把你在做的開成任務 #9）"]);
  assert.deepEqual(H.closed, ["o8"]);
  assert.deepEqual(H.overlays.at(-1).props, { role: "task", host: null, id: 9, msg: { ok: true, text: "開了任務 #9；已請那格跑 kit task take 9" } });
  H.store["kit.machines.v1"] = rows("1.31", [card({ id: 9, title: "-修 CI 紅燈", state: "new" })]);
  H.props = { role: "header", pane: "p2", terminal: "t2" }; head.part.paneId = "p2";
  assert.match(render(head), /#9 -修 CI 紅燈\n新的/, "the new one shows before its tab takes it");
  // hc can't reach it: said, in red
  H.hcAnswer = () => ({ code: 1, stdout: "", stderr: "no such terminal" });
  const d2 = view(M, { role: "newtask", host: null, term: "t5", address: "t5", overlay: "o9" });
  d2.part.input.set_value("x"); render(d2); H.clicks["kit-newtask-ok"]({}, cx); await settle();
  assert.equal(H.overlays.at(-1).props.msg.text, "開了任務 #9；請那格跑 kit task take 9（沒傳到那格：no such terminal）");
  // kit task new fails: kept in the dialog
  H.answer = (argv, on) => ((argv[0] === "sh" ? argv[4] : argv[1]) === "task" ? { code: 1, stdout: JSON.stringify({ error: { code: "usage", message: "壞了" } }), stderr: "" } : base(argv, on));
  const d3 = view(M, { role: "newtask", host: null, term: "t6", address: "t6", overlay: "o10" });
  d3.part.input.set_value("y"); render(d3); H.clicks["kit-newtask-ok"]({}, cx); await settle();
  assert.match(render(d3), /沒開成：壞了/); assert.equal(d3.part.input.value(), "y");
  // an older kit: the header as before
  H.store["kit.machines.v1"] = rows("1.30", [card({ id: 3, title: "修 parser 的 bug", tabs: ["t2"] })]);
  out = render(head);
  assert.doesNotMatch(out, /#3/);
});
test("header: what this pane's agent asks you (kit pending add, its agent found by its process) in place of the folder, with its buttons, answered as 辦公室's are (kit pending answer there); kit's words for a moment; another pane's ask: not there", async (M) => {
  fresh(); fakeKit({ api: "1.31" });
  const ask = { kind: "owner", id: "up", what: "要你同意：升級 core", since: Date.now() - 60000, machine: "q", pid: 42, choices: ["升", "先不要"] };
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.31", hasStatus: true, pending: [ask], tasks: [] }] };
  H.store["kit.who.v1"] = { "|42": { address: "t1", at: Date.now() } };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x/proj", status: "blocked", program: { agent: true, name: "Claude Code" }, app: "claude-code" },
    { pane: "p2", terminal: "t2", tab: "tab1", cwd: "/x/other", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  H.agents = [{ pane: "p1", address: "t1", status: "blocked" }, { pane: "p2", address: "t2", status: "idle" }];
  const head = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle();
  H.counts = {}; let out = render(head);
  assert.match(out, /…\nKit/, "kit mod 1.115: off (the default): the Kit badge, no question"); assert.doesNotMatch(out, /proj|升級 core/);
  assert.equal(H.counts["shared:kit.who.v1"] ?? 0, 0, "off: who asked is not looked up");
  H.store["kit.header.more"] = true; H.counts = {}; out = render(head);
  assert.equal(H.counts["shared:kit.who.v1"], 1, "on: the WHO table read once per draw (it was once per question)"); H.counts = null;
  assert.match(out, /問你\n升級 core\n升\n先不要\n你自己決定/); assert.match(out, /\nKit\n/, "the Kit badge stays while it asks"); assert.doesNotMatch(out, /proj/, "the question in place of the folder");
  H.calls = [];
  H.clicks["kit-graph-answer-up-0"]({}, cx); await settle();
  assert.deepEqual(kitCalls("pending").map((x) => [x.on, x.argv.slice(x.argv[0] === "sh" ? 4 : 1)]), [[null, ["pending", "answer", "up", "--json", "--", "升"]]]);
  assert.match(render(head), /已回答：升/);
  // kit mod 1.195, 1.283: a narrow header gives its width to those words: the counts go first, then the context's numbers, then the role, then the name (its icon stays)
  H.store[M.common.AGENT_CACHE] = { "|/x/proj|t1": { counts: [["規則", 17], ["技能", 3]], agent: "設計格", text: "x", level: "ok" } };
  H.store[M.common.CTX] = { "|/x/proj|t1": { pct: 15, used: 151000, window: 1000000, at: Date.now() } }; H.panes[0].program.icon = "c.svg";
  const wide = (w) => { H.handlers.on_size_change["kit-head-p1"]({ width: w, height: 30 }, cx); const o = render(head); return [/規則/, /151k\/1M/, /設計格/, /Claude Code/, /15%/].map((x) => x.test(o)); };
  assert.deepEqual([1400, 1100, 1000, 600, 412].map((w) => wide(w).filter(Boolean).length), [5, 4, 3, 2, 1]);
  assert.match(H.tips["kit-btn-p1"], /設計格 · 規則 17 · 技能 3/); assert.match(H.tips["kit-ctx-p1"], /151k\/1M/); assert.equal(H.tips["kit-head-i-p1"], "Claude Code");
  const other = view(M, { role: "header", pane: "p2", terminal: "t2" }); await settle();
  out = render(other);
  assert.doesNotMatch(out, /升級 core/); assert.match(out, /Claude Code/);
});
test("等你's box names the key keys.json gives kit.office, as this system writes it; none bound: no key (#822)", async (M) => {
  const ph = (platform, keys) => { fresh(); fakeKit({ api: "1.31" }); H.window = { platform }; H.keys = keys; return view(M, { role: "office", page: "home" }).part.placeholder(); };
  const bound = (k) => [{ section: "global", keys: "cmd-o", action: "mod.open:agent-files" }, { section: "global", keys: k, action: "kit.office" }];
  assert.match(ph("macos", bound("cmd-k")), /（⌘K 在哪都能叫出來）$/);
  await settle();
  assert.match(ph("windows", bound("ctrl-shift-m")), /（Ctrl\+Shift\+M 在哪都能叫出來）$/);
  await settle();
  assert.equal(ph("windows", []), "跟主管說，會開成一個任務…");
  H.keys = null;
});
test("辦公室 keys: kit.office opens the 交給主管 dialog (one copy acts: the Agents button)", async (M) => {
  fresh(); fakeKit({ api: "1.31" });
  const said = [], base = H.answer;
  let sayAnswer = { id: 9, boss: "boss", tab: "t3", sent: true };
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "say") { said.push(a); return sayAnswer instanceof Error ? { code: 1, stdout: JSON.stringify({ error: { code: "error", message: sayAnswer.message } }), stderr: "" } : { code: 0, stdout: JSON.stringify(sayAnswer), stderr: "" }; }
    return base(argv, on);
  };
  H.commands = ["office"];
  view(M, { role: "header", pane: "p1", terminal: "t1" }); view(M, { role: "repo-toggle" }); await settle();
  assert.deepEqual(H.commands, ["office"], "only the Agents button listens");
  view(M, { role: "agents-toggle" }); await settle();
  assert.deepEqual(H.overlays.map((o) => [o.props.role, o.kind, o.width, o.modal]), [["office-say", "dialog", 480, false]]);
  // the dialog: kit's answer under the line; gone 1.5 s after it went; a failure keeps the line
  H.props = { role: "office-say", overlay: "o1" };
  const d = view(M, H.props); await settle();
  let out = render(d);
  assert.match(out, /交給主管/); assert.doesNotMatch(out, /0\.26\.0/);
  d.part.input.set_value("-看一下 CI"); H.clicks["kit-office-send"]({}, cx); await settle();
  assert.deepEqual(said.pop(), ["office", "say", "--json", "--", "-看一下 CI"]);
  assert.match(render(d), /開了任務 #9，交給主管 boss（t3）/); assert.equal(d.part.input.value(), "");
  for (const f of H.afters.splice(0)) f(cx);
  assert.deepEqual(H.closed, ["o1"], "closed after 1.5 s");
  H.closed = []; sayAnswer = new Error("kit 忙");
  d.part.input.set_value("第二件"); H.clicks["kit-office-send"]({}, cx); await settle();
  assert.match(render(d), /沒送出：kit 忙/); assert.equal(d.part.input.value(), "第二件", "kept");
  for (const f of H.afters.splice(0)) f(cx);
  assert.deepEqual(H.closed, [], "a failure stays open");
  sayAnswer = { id: 10, boss: "boss", tab: null, sent: false };
  H.clicks["kit-office-send"]({}, cx); await settle();
  assert.match(render(d), /開了任務 #10，但還沒有主管格來接（office.conf 設 boss=）/);
  // ⌘K again while it is open: closed
  H.commands = ["office"]; view(M, { role: "agents-toggle" }); await settle();
  assert.deepEqual(H.closed, ["o1"]); await d.close(cx);
  // opened from a pane's 開成任務: the pane said in the dialog and with the sentence
  const fromPane = view(M, { role: "office-say", overlay: "o2", from: { name: "Claude Code", address: "box/t2" } }); await settle();
  assert.match(render(fromPane), /從 Claude Code（box\/t2）開成任務/);
  fromPane.part.input.set_value("修登入頁"); H.clicks["kit-office-send"]({}, cx); await settle();
  assert.deepEqual(said.pop(), ["office", "say", "--json", "--", "修登入頁（來源：Claude Code box/t2）"]);
  await fromPane.close(cx);
  // an older kit: says so, no line
  fresh(); fakeKit({ api: "1.30" });
  const old = view(M, { role: "office-say", overlay: "o1" }); await settle();
  out = render(old);
  assert.match(out, /這台 kit 要 0\.26\.0 才能交給主管/); assert.ok(!H.clicks["kit-office-send"]);
  await old.close(cx);
  await settle();
});
// a grid layout as an older kit left it: the tab bar with its 格子｜辦公室 switch, the terminals' block (with kit's pane
// header), a side panel, Herdr's spaces list in the sidebar
const gridLayout = () => ({ id: "root", type: "row", children: [{ id: "sidebar", type: "column", children: [{ id: "spaces", type: "block", content: { mod: "spaces" } }] },
  { id: "work", type: "column", children: [
    { id: "tabs-row", type: "row", children: [{ id: "tabs", type: "block", content: { mod: "tabs" } }, { id: "kit-office-toggle", type: "block", content: { mod: "kit", props: { role: "office-toggle" } } }] },
    { id: "work-body", type: "row", children: [{ id: "main", type: "block", content: { tab: "active", pane: { header: { content: { mod: "kit", props: { role: "header" } } } } }, size: { weight: 1 } },
      { id: "kit-panel", type: "column", hidden: true, children: [{ id: "kit", type: "block", content: { mod: "kit" } }] }] }] }] });
const NAV_BLOCK = { id: "kit-office-nav", type: "block", content: { mod: "kit", props: { role: "office-nav" } }, size: { weight: 1 } };
test("辦公室 is the one screen: the sidebar's lists become its left column, the 格子｜辦公室 switch goes, the terminals' block stays; once; on load: an older office layout left, 首頁 opened first", async (M) => {
  const { officeTree } = M.tasks;
  const grid = gridLayout(), tree = officeTree(grid);
  assert.deepEqual(tree.children[0].children, [NAV_BLOCK], "Herdr's spaces list -> the office's left column");
  assert.deepEqual(tree.children[1].children[0].children.map((c) => c.id), ["tabs"], "the switch out of the tab bar");
  assert.deepEqual(tree.children[1].children[1], grid.children[1].children[1], "the terminals' block and the panels as they were");
  assert.equal(officeTree(tree), null, "again: nothing to change");
  assert.ok(grid.children[1].children[0].children.length === 2, "the layout given: untouched");
  // jay's: the brand and footer stay, both lists out, the Agents button and the panels as they were
  const jay = { id: "root", type: "row", children: [
    { id: "sidebar", type: "column", children: [{ id: "brand", type: "block", content: { mod: "workspace-chrome" } },
      { id: "sidebar-lists", type: "column", children: [{ id: "spaces", type: "block", content: { mod: "spaces" }, size: { weight: 1 } }, { id: "agents", type: "block", content: { mod: "agents" }, size: { weight: 1 } }] },
      { id: "sidebar-footer", type: "block", content: { mod: "workspace-chrome", props: { footer: true } } }] },
    { id: "work", type: "column", children: [{ id: "tabs-row", type: "row", children: [{ id: "tabs", type: "block", content: { mod: "tabs" } },
      { id: "kit-agents-toggle", type: "block", content: { mod: "kit", props: { role: "agents-toggle" } } }, { id: "kit-toggle", type: "block", content: { mod: "kit", props: { role: "repo-toggle" } } },
      { id: "kit-office-toggle", type: "block", content: { mod: "kit", props: { role: "office-toggle" } } }] },
      { id: "work-body", type: "row", children: [{ id: "main", type: "block", content: { tab: "active" } }, { id: "other-panel", type: "column", children: [] }] },
      { id: "status", type: "block", content: { mod: "workspace-status" } }] }] };
  const j = officeTree(jay);
  assert.deepEqual(j.children[0].children.map((c) => c.id), ["brand", "sidebar-lists", "sidebar-footer"]);
  assert.deepEqual(j.children[0].children[1].children.map((c) => c.id), ["kit-office-nav"]);
  assert.deepEqual(j.children[1].children[0].children.map((c) => c.id), ["tabs", "kit-agents-toggle", "kit-toggle"], "the Agents button stays (its timer reads kit status)");
  assert.deepEqual(j.children[1].children.slice(1), jay.children[1].children.slice(1), "terminals, panels, status bar: as they were (nothing hidden)");
  assert.equal(M.layout.layoutNeeds(jay), "old"); assert.equal(M.layout.layoutNeeds(j), null);
  assert.equal(officeTree({ id: "root", type: "column", children: [{ id: "tabs", type: "block", content: { mod: "tabs" } }, { id: "main", type: "block", content: { tab: "active" } }] }), null, "no lists, no switch: nothing");
  // 放進上排 on a layout without kit's buttons: the buttons (no switch) and the left column
  assert.equal(M.layout.layoutNeeds(grid), "missing");
  const p = M.layout.placed(grid, false);
  assert.ok(!JSON.stringify(p).includes("office-toggle")); assert.deepEqual(p.children[0].children, [NAV_BLOCK]); assert.equal(M.layout.layoutNeeds(p), null);
  assert.equal(M.layout.layoutNeeds(M.layout.placed(p, false)), null, "placed again: the left column kept");
  // the shipped layouts are the one screen already
  for (const f of ["jay.json", "jay-win.json"]) {
    const l = JSON.parse(readFileSync(join(ROOT, "herdr-app", "layouts", f), "utf8"));
    assert.equal(officeTree(l), null, f); assert.ok(JSON.stringify(l).includes("office-nav"), f); assert.equal(M.layout.layoutNeeds(l), null, f);
  }
  // on load (the Agents button's copy): Herdr's lists not read yet -> tried again later
  fresh(); fakeKit({ api: "1.31" });
  H.layout = grid; H.store.layout = "mine"; H.layoutNames = ["main", "jay", "mine"];
  view(M, { role: "agents-toggle" });
  assert.deepEqual(H.runs, []); assert.equal(H.afters.length, 1);
  H.spaces = [{ id: "box/s9", machine: "box", tabs: [] }, { id: "s1", machine: null, active: true, tabs: [{ id: "tab1", name: "zsh", active: true }] }];
  H.afters.shift()(cx);
  assert.deepEqual(H.runs, [["layout.set", { layout: tree }], ["tab.new", { name: "等你", space: "s1", mod: "kit", props: { role: "office", page: "home" } }], ["tab.move", { index: 1 }]],
    "the layout turned, 等你 made in this computer's space and moved first");
  assert.equal(H.afters.length, 0, "done: not again");
  // kit mod 1.119 (#283): an older kit mod's 首頁 tab (and its 找我的 one) on load: 等你, renamed once; the second closed
  H.runs = []; H.layout = tree; H.panes = [{ pane: "p9", mod: "kit", tab: "tab9", terminal: null }, { pane: "p8", mod: "kit", tab: "tab8", terminal: null }];
  H.spaces[1].tabs.push({ id: "tab9", name: "首頁" }, { id: "tab8", name: "找我的" });
  view(M, { role: "agents-toggle" });
  assert.deepEqual(H.runs, [["tab.rename", { id: "tab9", name: "等你" }], ["tab.close", { id: "tab8" }]]);
  // kit mod 1.297 (#253): the only Kit tab another computer's: not renamed, not closed, none made at load; a page pressed
  // makes this computer's own; with both there, only this one's is turned
  { const was = [H.spaces, H.panes, H.store["kit.office.page"]];
    H.store["kit.office.page"] = "tasks";
    H.spaces = [{ id: "box/s9", machine: "box", active: true, tabs: [{ id: "box/k", name: "頻道", active: true }, { id: "box/k2", name: "任務" }] }, { id: "s1", machine: null, tabs: [{ id: "tab1", name: "zsh" }] }];
    H.panes = [{ pane: "box/p", mod: "kit", tab: "box/k", terminal: null }, { pane: "box/p2", mod: "kit", tab: "box/k2", terminal: null }];
    H.runs = []; view(M, { role: "agents-toggle" });
    assert.deepEqual(H.runs, [], "another computer's Kit tabs are left as they are");
    const nav = view(M, { role: "office-nav" }); render(nav); M.tasks.nameOfficePanes(); assert.deepEqual(H.runs, [], "nor its pane named");
    assert.equal(H.colors["kit-office-nav-tasks"]?.bg != null, true, "it is the tab shown: its page lit");
    H.clicks["kit-office-nav-tasks"]({}, cx);
    assert.deepEqual(H.runs, [["tab.new", { name: "任務", space: "s1", mod: "kit", props: { role: "office", page: "tasks" } }]]);
    H.spaces[1].tabs.push({ id: "own", name: "任務" }); H.panes.push({ pane: "po", mod: "kit", tab: "own", terminal: null });
    H.runs = []; render(nav); H.clicks["kit-office-nav-home"]({}, cx);
    assert.deepEqual(H.runs.filter(([n]) => n.startsWith("tab.")), [["tab.rename", { id: "own", name: "等你" }], ["tab.select", { id: "own" }]], "only this computer's");
    [H.spaces, H.panes, H.store["kit.office.page"]] = was; }
  // done already (the layout turned, 等你 there): nothing
  H.runs = []; H.spaces[1].tabs = H.spaces[1].tabs.filter((tb) => tb.id !== "tab8").map((tb) => (tb.id === "tab9" ? { ...tb, name: "等你" } : tb)); H.panes = H.panes.slice(0, 1);
  view(M, { role: "agents-toggle" });
  assert.deepEqual(H.runs, []);
  // Herdr's own layout (read-only): left as it is
  H.store.layout = "main"; H.layout = grid;
  view(M, { role: "agents-toggle" });
  assert.deepEqual(H.runs, []);
  // an older kit's office layout shown: back to the grid it came from, turned the next time
  H.store.layout = "office"; H.store["kit.office.back"] = "mine"; H.layoutNames = ["main", "jay", "mine", "office"];
  view(M, { role: "agents-toggle" });
  assert.deepEqual(H.runs, [["layout.switch", { name: "mine" }]]); assert.equal(H.afters.length, 1);
  H.store.layout = "mine"; H.runs = []; H.afters.shift()(cx);
  assert.deepEqual(H.runs, [["layout.set", { layout: tree }]]);
  // ⌘⇧O (an older keys.json): nothing
  H.runs = []; H.commands = ["office-window"]; view(M, { role: "agents-toggle" }); await settle();
  assert.equal(H.runs.filter((r) => r[0].startsWith("layout.switch")).length, 0);
  // the old switch's role still drawn by an older layout: nothing, no error
  assert.equal(render(view(M, { role: "office-toggle" })), "");
});
test("辦公室 (the office plan's 畫面 1-1, 2-2, 4-1): the left column changes the middle; 首頁 等你 → 在做 → 卡住 with 主管早報; 任務 by state with channel chips; a channel; a role; any row opens the card on the right, Esc closes it", async (M) => {
  fresh(); fakeKit({ api: "1.31" });
  const now = Date.now(), MIN = 60000;
  const own = (id, task, choices, since) => ({ kind: "owner", id, what: `要你同意：${id} 要上嗎`, since, machine: "q", task, choices });
  const card = (x) => ({ title: "", channel: null, state: "doing", agents: [], tabs: [], since: now, at: now, private: false, ...x });
  const base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: 5, title: "修 CI", goal: "CI 綠", verify: "重跑三次都綠",
      acts: [{ k: 1, text: "找出哪步紅", agent: "ci", after: [], done: true }, { k: 2, text: "修好", agent: "ci", after: [1], done: false }], meets: [],
      thread: Array.from({ length: 9 }, (_, i) => ({ at: now - (9 - i) * MIN, kind: "fyi", tab: "t7", text: `第 ${i + 1} 句` })) }), stderr: "" };
    return base(argv, on);
  };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "m:srv", machine: "srv", state: "ok", api: "1.31", hasStatus: true, pending: [own("up", 5, ["升", "先不要"], now - 5 * MIN), own("other", null, [], now - 90 * MIN)],
      tasks: M.machines.tasksOf([card({ id: 5, title: "修 CI", channel: "herdr", tabs: ["t7"], asks: [{ id: "up" }], last: { at: now - MIN, kind: "fyi", tab: "t7", text: "等 CI（a3f91c2）" } })]) },
    { key: "here", machine: null, here: true, state: "ok", api: "1.31", hasStatus: true, pending: [{ kind: "sign", name: "lib", what: "lib 有 1 個新 commit 等核准", since: now - 30 * MIN }],
      tasks: M.machines.tasksOf([card({ id: 5, title: "這台的 #5", channel: "qt-app", tabs: ["t3"] }), card({ id: 6, title: "K 線頁手勢", channel: "qt-app", state: "review", agents: ["front"], last: { at: now - MIN, kind: "fyi", agent: "front", text: "送審了（7c2e1d4）" } }),
        card({ id: 7, title: "成交量對不齊", state: "new", meets: [{ m: 1, topic: "怎麼修", with: ["front"], open: true }], agents: ["boss"] }),
        card({ id: 8, title: "還沒人接的", channel: "qt-app", state: "new" })]),
      office: { boss: "boss", tab: "t3" }, stuck: [{ id: 5, why: "idle", since: now - 3 * 60 * MIN, text: "x" }] }] };
  H.spaces = [{ id: "s1", name: "web", tabs: [{ id: "tab1", name: "主管", named: true }] }, { id: "s2", name: "srv", machine: "srv", tabs: [{ id: "tab2", name: "ci", named: true }] }];
  H.agents = [{ address: "t3", tab: "tab1", space_name: "web", status: "working", title: "boss" }, { address: "srv/t7", tab: "tab2", space_name: "srv", status: "blocked", title: "ci" }];
  H.store["kit.note.v1"] = { "x|t3": { text: "排早報；下一步巡邏" } };
  // the left column (kit mod 1.119, #283: two pages, 等你 and 任務)
  const nav = view(M, { role: "office-nav" });
  let out = render(nav);
  assert.match(out, /^辦公室\n等你\n任務\n/, "the office's name; 等你 first, then 任務, no numbers");
  assert.ok(!ids(nav).includes("kit-office-nav-mine"), "no 找我的 (it is 等你)"); assert.doesNotMatch(out, /首頁|找我的/);
  for (const x of ["任務", "herdr", "qt-app", "還沒分", "主管", "ci"]) assert.ok(out.includes(x), x);
  assert.match(out, /\nqt-app\n[^#]*\nt3\n/, "kit mod 1.127 (#385): a channel's cells under it, with their address");
  assert.match(out, /\nherdr\n[^#]*\nsrv\/t7\n/, "another machine's machine/tab (kit mod 1.48)");
  assert.ok(out.indexOf("herdr") < out.indexOf("qt-app") && out.indexOf("qt-app") < out.indexOf("還沒分"), "channels by name, 還沒分 last");
  H.clicks["kit-office-nav-fold-ch"]({}, cx);
  render(nav); assert.ok(!H.ids.includes("kit-office-nav-ch-qt-app"), "頻道 folded"); H.clicks["kit-office-nav-fold-ch"]({}, cx);
  // 等你 (its tab: role office, no page or page home)
  H.store["kit.office.open"] = null; H.layout = { id: "root", children: [{ id: "kit-office-nav", type: "block", content: { mod: "kit", props: { role: "office-nav" } } }] };
  H.props = { role: "office" };
  const w = view(M, H.props); await settle();
  out = render(w);
  assert.match(out, /^等你 3\n全部\n題目\n3\n回你\n剛剛更新\n帶我走（3）\n/, "kit mod 1.119 (#295 頁首): one line, 等你 N, its pills, how old the data is (dim), 帶我走 the one solid button");
  { const at = new Date(2026, 11, 7, 15, 30).getTime();   // a time wait: 15:30, not unix seconds (kit mod 1.48)
    assert.match(M.machines.waitText({ kind: "time", key: String(at / 1000) }, at - 60000).text, /^等時間 15:30/);
    assert.match(M.machines.waitText({ kind: "time", key: String(at / 1000) }, at - 86400000).text, /^等時間 12\/7 15:30/); }
  { const m = H.store["kit.machines.v1"], { rows, done, started } = m;   // the first read not done: reading, not a row of zeros (kit mod 1.48)
    // kit mod 1.114: nothing the first second, then a grey skeleton; every machine asked and none read: why, 重試
    m.rows = rows.map((r) => ({ ...r, state: "loading" })); m.done = false; m.started = Date.now();
    let o = render(w); assert.doesNotMatch(o, /讀取|沒有要你做/); assert.ok(!H.ids.includes("kit-skeleton"), "the first second: nothing");
    m.started = Date.now() - 1100; o = render(w); assert.ok(H.ids.includes("kit-skeleton"), "then a skeleton"); assert.doesNotMatch(o, /沒有|主管早報/, "nothing that says none");
    m.rows = rows.map((r) => ({ ...r, state: "down", why: "連不到 srv" })); m.done = true; o = render(w);
    assert.match(o, /讀不到 kit：連不到 srv\n重試/); assert.ok(H.clicks["kit-office-load-again"]); assert.ok(!H.ids.includes("kit-skeleton"));
    Object.assign(m, { rows, done, started }); render(w); }
  const at = (x) => { const i = out.indexOf(x); assert.ok(i >= 0, x); return i; };
  // every question by channel and task (kit mod 1.117's grouping), 沒有任務 last; 卡住 and CI are 任務's now
  assert.ok(at("#herdr") < at("up 要上嗎") && at("up 要上嗎") < at("沒有任務") && at("沒有任務") < at("other 要上嗎") && at("other 要上嗎") < at("lib 有 1 個新 commit"), "kit mod 1.117: by channel and card (#5 under #herdr), 沒有任務 last; the oldest first");
  assert.doesNotMatch(out, /這台的 #5|巡邏|現在\n|主管早報|新的沒人接/, "no 卡住, 現在, 主管早報 or task table on 等你");
  assert.ok(H.clicks["kit-graph-answer-up-0"] && H.clicks["kit-office-sign-lib"], "buttons on their rows: answer, 到 Kit 簽");
  assert.match(out, /#5\n#herdr\n選一個\n5 分鐘前\nup 要上嗎\n修 CI · srv\n/, "kit mod 1.203 (#876): #N #頻道 · 誰 with what it wants and how long on the right; the question; its card's title and where, dim");
  assert.equal(H.colors["kit-graph-answer-up-0"]?.bg, "#334455", "the recommended answer (the first, none says 建議) solid");
  // a card 交給主管 made opens on the right once kit lists it
  w.part.wanted = { id: 6, until: Date.now() + 30000 }; w.part.wantedCard(cx); assert.equal(w.part.taskOpen, "here#6"); assert.equal(w.part.wanted, null); w.part.closeCard(cx);
  out = render(w);
  assert.ok(!H.clicks["kit-office-go-home"], "the left column is there: no 等你 / 任務 buttons up here");
  // the box at the bottom hands a line to the supervisor
  w.part.say.set_value("看一下 CI"); H.calls = []; H.clicks["kit-office-send-line"]({}, cx); await settle();
  assert.deepEqual(kitCalls("office").map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1)), [["office", "say", "--json", "--", "看一下 CI"]]);
  // 帶我走 opens the dialog; its 看清單 comes back to 等你
  render(w); H.overlays = []; H.clicks["kit-office-guide"]({}, cx);
  assert.deepEqual(H.overlays.map((o) => [o.props.role, o.kind]), [["guide", "dialog"]]);
  { const g = view(M, { role: "guide", overlay: "o1" }); render(g); H.runs = []; H.clicks["kit-guide-list"]({}, cx); assert.equal(H.store["kit.office.view"].home.v, "home"); await g.close(cx); }
  // an old saved view or press for 找我的 is 等你
  M.office.goView({ v: "mine", f: "q" }); assert.deepEqual({ ...H.store["kit.office.view"].home, at: 0 }, { v: "home", f: "q", at: 0 }); assert.equal(H.store["kit.office.page"], "home");
  render(w); H.clicks["kit-mine-f-q"]({}, cx); { const o = render(w); assert.ok(o.includes("up 要上嗎") && o.includes("lib 有 1 個新 commit"), "題目: every question, 要你做 and 選一個 alike"); }
  H.clicks["kit-mine-f-all"]({}, cx); out = render(w);
  // an answer from its row
  H.calls = [];
  render(w); H.clicks["kit-graph-answer-up-0"]({}, cx); await settle();
  assert.deepEqual(kitCalls("pending").filter((c) => c.argv.includes("answer")).map((c) => [c.on, c.argv.slice(c.argv[0] === "sh" ? 4 : 1)]), [["srv", ["pending", "answer", "up", "--json", "--", "升"]]]);
  const wm = w; w.part.sendFail = null;   // (交給主管 above went nowhere: the fake kit answers nothing)
  await tick(); out = render(wm);
  assert.match(out, /已答：升　up 要上嗎/, "what you answered stays a moment, saying so (kit mod 1.114: the snackbar)"); assert.match(out, /已處理\n1\n/); assert.doesNotMatch(out, /up 要上嗎\n選一個/, "not as a question");
  assert.ok(!ids(wm).includes("kit-office-msg"), "kit mod 1.109: your own answer is said where you pressed it, not again at the top");
  H.store["kit.agents.msg"] = { ...H.store["kit.agents.msg"], ok: true, label: "任務", text: "交給主管了", at: Date.now() };
  assert.ok(ids(wm).includes("kit-office-msg"), "kit's other words: one quiet line (kit mod 1.47)");
  H.store["kit.agents.msg"] = { ...H.store["kit.agents.msg"], at: Date.now() - 9000 }; assert.ok(!ids(wm).includes("kit-office-msg"), "a good one goes after 8 s");
  H.store["kit.agents.msg"] = { ok: false, label: "回答", text: "kit 壞了（打 kit pending 看有哪些）", at: Date.now() - 5000 };
  wm.part.viewAt = Date.now() - 6000;   // the filter pressed above, before it (the tick above saw it only now)
  out = render(wm); assert.match(out, /沒做成：kit 壞了/, "a failure stays a while, said so"); assert.doesNotMatch(out, /打 kit/, "kit's terminal hint left out (kit mod 1.98)");
  H.store["kit.agents.msg"] = { ok: false, part: true, label: "任務", text: "開了任務 #3，但還沒有主管格來接", at: Date.now() };
  out = render(wm); assert.match(out, /開了任務 #3，但還沒有主管格來接/); assert.doesNotMatch(out, /沒做成/, "kit mod 1.271 (#253): the task was made, only not told: not a failure");
  H.store["kit.agents.msg"] = { ok: false, label: "回答", text: "kit 壞了", at: Date.now() - 5000 };
  H.store["kit.agents.msg"].at = Date.now() - 11000; assert.ok(!ids(wm).includes("kit-office-msg"), "a failure goes after 10 s (kit mod 1.98: one stayed for hours)");
  H.store["kit.agents.msg"] = { ok: false, label: "回答", text: "kit 壞了", at: Date.now() }; assert.ok(ids(wm).includes("kit-office-msg"));
  H.store["kit.agents.msg"].at = Date.now() - 1; wm.part.viewAt = Date.now(); assert.ok(!ids(wm).includes("kit-office-msg"), "another page, channel or card: the one from before goes");
  H.store["kit.agents.msg"] = { ok: false, label: "回答", text: "kit 壞了", at: Date.now() + 1 }; assert.ok(ids(wm).includes("kit-office-msg"), "the next action's words show");
  H.store["kit.agents.msg"] = null;
  // 卡片: the table; 誰 goes to that agent, not the card; one not in the list says where it is
  H.store["kit.office.page"] = null;   // kit mod 1.111: no page picked for the one Kit tab: each view shows its own
  const wk = view(M, { role: "office", page: "tasks" }); await settle();
  out = render(wk);
  assert.match(out, /#6\n#qt-app\n·\nfront\n剛剛\nK 線頁手勢\n/, "kit mod 1.203 (#876): #N #頻道 · 誰 first, when on the right; its title under it");
  assert.match(out, /#5\n#herdr\n·\nci\n剛剛\n修 CI\n/, "its question answered above: no 等你 line");
  assert.match(out, /\n#8\n#qt-app\n剛剛\n還沒人接的\n/, "#198 行動 5: nobody, no acts: no 誰, no face");
  assert.match(out, /\n!\n#5\n#qt-app\n·\n主管\n剛剛\n這台的 #5\n卡住：很久沒動靜\n/, "kit mod 1.119: 卡住 here (the patrol's words, its red ! in front of the row), not on 等你");
  assert.match(out, /^任務\n定期\n頻道 ▾\n卡住\n1\n剛剛更新\n/, "the head: 任務, 頻道 ▾ (#731: one pill for the channels), 卡住 N; no CI pill without kit office mine; 定期 first, by 全部 (kit mod 1.178: last, a narrow window cut it off)");
  assert.match(out, /主管早報\n巡邏發現 1 個卡住\n›/, "主管早報 one line on top (#283)");
  H.clicks["kit-office-brief-line"]({}, cx); out = render(wk);
  assert.match(out, /巡邏發現\n#5 這台的 #5：很久沒動靜/); assert.match(out, /主管在做\n排早報；下一步巡邏/); assert.match(out, /動態\nci\n#5\n剛剛\n等 CI（a3f91c2）\nfront\n#6\n剛剛\n送審了（7c2e1d4）\n/, "opened: the patrol, the supervisor's note, 動態");
  H.clicks["kit-office-brief-line"]({}, cx); out = render(wk);
  H.runs = []; H.clicks["kit-task-who-here#5"]({}, cx); assert.deepEqual(H.runs.at(-1), ["pane.focus", { terminal: "t3" }]); assert.equal(wk.part.taskOpen ?? null, null);
  const ags = H.agents; H.agents = []; H.runs = []; H.clicks["kit-task-who-here#5"]({}, cx);
  assert.equal(H.runs.length, 0); assert.match(H.store["kit.agents.msg"].text, /^主管 現在不在清單上（這台電腦沒連上，或格子關了）$/); H.agents = ags; H.store["kit.agents.msg"] = null;
  // a row opens its card on the right, a thread panel; Esc closes it
  render(wk); H.clicks["kit-task-m:srv#5"]({}, cx); await settle();
  out = render(wk);
  assert.equal(wk.part.taskOpen, "m:srv#5"); assert.deepEqual(H.store["kit.office.open"], { host: "srv", id: 5 });
  assert.ok(H.clicks["kit-office-card-close"], "×"); assert.match(out, /等你 1 題\n· #herdr · ci · srv/);
  assert.match(out, /目標\nCI 綠/); assert.match(out, /驗收方式\n重跑三次都綠/); assert.match(out, /✓\n#1\n找出哪步紅/); assert.match(out, /\n#2\n修好\nci/);
  assert.match(out, /行動 還有 1 個\n/); assert.match(out, /看全部（9）/); assert.doesNotMatch(out, /第 3 句/, "the talk folded to its last 6"); assert.match(out, /第 9 句/);
  assert.equal(Object.entries(H.tips).filter(([k, v]) => /^kit-task-line-.*-who$/.test(k) && v === "t7").length, 1, "the talk as messages: the same one again shows no name (kit mod 1.110: Herdr's name; 1.120: its tab only as the name's tooltip)");
  assert.doesNotMatch(out, /t7 · /, "kit mod 1.120 (#295 名字): no address written beside the name");
  assert.ok(H.clicks["kit-task-cell-srv/t7"], "格子: its terminal, a click goes there");
  H.runs = []; H.clicks["kit-task-cell-srv/t7"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["pane.focus", { terminal: "srv/t7" }]);
  wk.part.render(cx);   // the key handler: the root's
  wk.part.closeCard(cx);
  await tick(); assert.equal(H.store["kit.office.open"], null, "closed: none kept"); assert.match(render(wk), /主管早報/);
  // kit didn't answer the card's show (a busy machine): the list's acts still there, a grey line why, not an empty card
  const answer2 = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1); return a[0] === "task" && a[1] === "show" ? { code: 1, stdout: "", stderr: "kit: 忙" } : answer2(argv, on); };
  wk.part.taskShown = null; M.agents.CARDS_READ.clear(); render(wk); H.clicks["kit-task-m:srv#5"]({}, cx); await settle();
  out = render(wk);
  assert.match(out, /先顯示清單上的，等一下自己再讀/); assert.doesNotMatch(out, /目標\n/, "no goal it doesn't know");
  assert.ok(ids(wk).includes("kit-office-composer") && !H.ids.includes("kit-task-say-m:srv#5"), "the box still there: the bar at the bottom (kit mod 1.103), none inside the card");
  H.answer = answer2; wk.part.closeCard(cx);
  // a pane header's chip asks for a card while 首頁 is open: shown at the next tick
  H.store["kit.office.open"] = { host: "srv", id: 5, at: Date.now() }; await tick();
  assert.equal(w.part.taskOpen, "m:srv#5"); w.part.closeCard(cx);
  // the left column shows a page in its tab: made once, then selected
  H.runs = []; render(nav); H.clicks["kit-office-nav-tasks"]({}, cx);
  assert.equal(H.store["kit.office.view"].tasks.v, "tasks"); assert.ok(H.store["kit.office.view"].tasks.at > 0, "kit mod 1.111: each press a new one (the list again)");
  assert.deepEqual(H.runs, [["tab.new", { name: "任務", space: "s1", mod: "kit", props: { role: "office", page: "tasks" } }]]);
  // Herdr just installed, no space yet (kit mod 1.256): one is made first, the page opens in it
  const was = H.spaces, wasPanes = H.panes; H.spaces = []; H.panes = []; H.runs = []; H.clicks["kit-office-nav-tasks"]({}, cx);
  assert.deepEqual(H.runs, [["space.new", {}], ["tab.new", { name: "任務", mod: "kit", props: { role: "office", page: "tasks" } }]]);
  H.spaces = was; H.panes = wasPanes;
  H.panes = [...H.panes, { pane: "pk", mod: "kit", tab: "tk", terminal: null }]; H.spaces[0].tabs.push({ id: "tk", name: "卡片" });   // kit mod 1.71–1.117's 卡片 tab
  // Herdr's bar over that pane shows its name, the mod's until renamed: an office page's pane is named 辦公室, once (kit mod 1.47)
  H.panes.at(-1).name = "kit"; H.runs = []; M.tasks.nameOfficePanes(); M.tasks.nameOfficePanes();
  assert.deepEqual(H.runs.filter((r) => r[0] === "pane.rename"), [["pane.rename", { pane: "pk", name: "辦公室" }]]);
  H.panes.push({ pane: "pz", mod: "kit", tab: "tk", terminal: null, name: "我的" }); H.runs = []; M.tasks.nameOfficePanes();
  assert.equal(H.runs.length, 0, "one the user named: left as it is");
  H.runs = []; render(nav); H.clicks["kit-office-nav-tasks"]({}, cx); render(nav);
  assert.deepEqual(H.runs, [["tab.rename", { id: "tk", name: "任務" }], ["tab.select", { id: "tk" }]], "12/10: the old 卡片 tab is 任務 again, renamed once");
  // 任務 (its own tab): by state, a channel's chip filters
  const wt = view(M, { role: "office", page: "tasks" }); await settle();
  out = render(wt);
  assert.ok(!H.clicks["kit-office-chip-qt-app"] && out.includes("頻道 ▾"), "#731: the channels behind one 頻道 ▾ (a row of them overflowed)");
  H.clicks["kit-office-chan-pick"]({}, cx); out = render(wt);
  assert.match(out, /#herdr\n1/); assert.match(out, /#qt-app\n3/); assert.match(out, /還沒分\n1/);
  out = out.slice(out.indexOf("主管早報"));   // (the head's pills say 卡住 N too)
  assert.ok(at("等你\n1") < at("卡住\n1") && at("卡住\n1") < at("還在討論\n1") && at("還在討論\n1") < at("等審查\n1") && at("等審查\n1") < at("新的沒人接\n1"), "kit mod 1.102: 等你 first, 卡住 second, then by state");
  assert.doesNotMatch(out, /已派出/, "kit mod 1.102: one set of words (在做, as the channel bars)");
  assert.match(out, /#7\n·\nboss\n剛剛\n成交量對不齊/); assert.match(out, /#6\n#qt-app\n·\nfront\n剛剛\nK 線頁手勢/);
  H.clicks["kit-office-chip-qt-app"]({}, cx);
  assert.deepEqual({ ...H.store["kit.office.view"].tasks, at: 0 }, { v: "tasks", ch: "qt-app", at: 0 });
  out = render(wt);
  assert.doesNotMatch(out, /修 CI|成交量對不齊/); assert.match(out, /K 線頁手勢/);
  assert.ok(out.includes("#qt-app ▾") && !out.includes("全部頻道"), "#731: picked, the list closes and 頻道 says which");
  await tick(); assert.equal(w.part.kind, "tasks", "kit mod 1.111: one Kit tab, the page picked in the left column (an older tab too)");
  wt.part.find.set_value("#8"); out = render(wt);
  assert.match(out, /還沒人接的/); assert.doesNotMatch(out, /K 線頁手勢/);
  // a channel: its members, its tasks by state, its latest lines as messages; the box says it in that channel
  render(nav); H.clicks["kit-office-nav-ch-herdr"]({}, cx);
  const wc = view(M, { role: "office", page: "channel" }); await settle();
  out = render(wc);
  assert.match(out, /# herdr\n成員 1\n/, "kit mod 1.119: the head one line (成員 N a pill), no line under it"); assert.match(out, /成員\n1/); assert.ok(H.clicks["kit-office-member-srv/t7"]);
  // its members as faces (kit mod 1.48; 1.110: under the head once 成員 N is pressed): a click goes to that agent
  assert.ok(!H.clicks["kit-office-member-face-srv/t7"], "kit mod 1.110: not always taking room");
  H.clicks["kit-office-members-btn"]({}, cx); out = render(wc);
  assert.ok(H.clicks["kit-office-member-face-srv/t7"], "a face per member under the head");
  H.runs = []; H.clicks["kit-office-member-face-srv/t7"]({}, cx); assert.deepEqual(H.runs.at(-1), ["pane.focus", { terminal: "srv/t7" }]);
  H.agents[0].status = "working"; H.agents.find((g) => g.address === "srv/t7").status = "working";
  out = render(wc);
  if (out.includes("對話\n")) assert.match(out, /ci 正在做…/, "under the talk: who is at work now"); H.agents.find((g) => g.address === "srv/t7").status = "blocked";
  assert.match(out, /最近的話\n1/); assert.match(out, /ci\n[^\n]+\n等 CI（a3f91c2）\n#5 修 CI/);
  wc.part.say.set_value("誰來看"); H.calls = []; H.clicks["kit-office-send-line"]({}, cx); await settle();
  assert.deepEqual(kitCalls("office").map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1)), [["office", "say", "--json", "--channel", "herdr", "--", "誰來看"]], "an older kit: to the supervisor, in that channel");
  assert.doesNotMatch(out, /負責：|對話/, "an older kit: no lead, no talk");
  // a role in the left column: its terminal; a member: its page (what it does, what it asks, its tasks)
  H.runs = []; render(nav); H.clicks["kit-office-nav-in-herdr-srv/t7"]({}, cx);
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "srv/t7" }]]);
  // #570: an agent whose file names the channel and has no cell open in it: a grey row under it; one open there (ci): none
  const agentsWas = M.common.shared("kit.agents.data.v1");
  M.common.setShared("kit.agents.data.v1", { agents: [{ name: "teacher", channels: ["herdr"] }, { name: "ci", channels: ["herdr"] }, { name: "solo" }, { name: "server-root", channels: ["herdr"] }, { name: "gerrit", channels: ["herdr"], on_demand: true }] });
  const tabsWas = M.common.TABS.get("srv"); M.common.TABS.set("srv", [{ tab: "t7", agent: "ci", live: true }]);   // srv/t7 was opened as ci
  out = render(nav);
  assert.ok(H.clicks["kit-office-nav-tpl-herdr-teacher"], "a template under its channel"); assert.match(out, /沒開\nteacher/);
  assert.ok(!H.clicks["kit-office-nav-tpl-herdr-ci"], "its cell is open there: the cell only"); assert.ok(!Object.keys(H.clicks).some((k) => k.includes("tpl-") && k.endsWith("-solo")), "no channels: not under one");
  assert.ok(!H.clicks["kit-office-nav-tpl-herdr-server-root"], "a root role: never opened here, not listed");
  assert.ok(!H.clicks["kit-office-nav-tpl-herdr-gerrit"], "#613: an on_demand role not open: not listed");
  // #570 行動 96: a right click shows its page in the Agents panel; a click opens it as a tab in the shown space, from the
  // home folder (kit open moves it into ~/agents/<tab>, trusted), 開啟中 while kit open runs, a second click no second one
  H.runs = []; H.rights["kit-office-nav-tpl-herdr-teacher"]({}, cx);
  assert.equal(M.common.shared("kit.agents.show")?.name, "teacher", "a right click shows its page in the Agents panel, no cell opened");
  assert.ok(!H.runs.some((r) => r[0] === "tab.new"));
  const spacesWas = H.spaces; H.spaces = [{ id: "s9", name: "work", folder: "/w", machine: null, tabs: [] }, { id: "s1", name: "main", folder: "/m", machine: null, active: true, tabs: [] }]; H.focused = { space: "s9" };
  const busyWas = H.store["kit.busy"]; delete H.store["kit.busy"]; const answerWas = H.answer; H.answer = tabKit(H.answer);
  H.clicks["kit-office-nav-tpl-herdr-teacher"]({}, cx);
  assert.match(render(nav), /開啟中\nteacher/, "its row says 開啟中 while kit open runs");
  H.clicks["kit-office-nav-tpl-herdr-teacher"]({}, cx); await settle(); await tick();
  const opened = H.runs.filter((r) => r[0] === "tab.new");
  assert.equal(opened.length, 1, `clicked twice: one tab`);
  assert.equal(opened[0][1].name, "teacher"); assert.equal(opened[0][1].space, "s9", "the shown space"); assert.equal(opened[0][1].folder, "/Users/amy", "the home folder");
  assert.deepEqual(opened[0][1].argv.slice(0, 5), ["kit", "open", "claude", "--agent", "teacher"]);
  assert.match(render(nav), /開啟中\nteacher/, "kit open done: still 開啟中 for a minute, until its cell shows");
  H.clicks["kit-office-nav-tpl-herdr-teacher"]({}, cx); await settle(); await tick();
  assert.equal(H.runs.filter((r) => r[0] === "tab.new").length, 1, "clicked after kit open: no second tab while its cell isn't listed yet");
  // #570 決定 #4: a role whose file says machine: srv (a machine Herdr knows) opens in srv's space from srv's home folder
  // (""), whatever space is shown; no space of srv's: said, none opened
  const tplWas = M.common.shared("kit.agents.data.v1"), machWas = H.store["kit.machines.v1"];
  M.common.setShared("kit.agents.data.v1", { agents: [{ name: "tutor", title: "家教", channels: ["herdr"], machine: "srv" }] });
  if (!(machWas?.rows ?? []).some((r) => r.machine === "srv")) H.store["kit.machines.v1"] = { ...machWas, rows: [...(machWas?.rows ?? []), { key: "m:srv", machine: "srv", state: "ok" }] };
  H.runs = []; render(nav); H.clicks["kit-office-nav-tpl-herdr-tutor"]({}, cx); await settle(); await tick();
  assert.ok(!H.runs.some((r) => r[0] === "tab.new"), "no space of srv's: none opened"); assert.match(render(nav), /沒開\n家教/);
  H.spaces = [...H.spaces, { id: "srv/s5", name: "box", folder: "/srv/w", machine: "srv", tabs: [] }];
  // it couldn't open (srv's kit tab list unreadable: said): 沒開 again at once, clickable, not held for a minute
  const okAnswer = H.answer; H.answer = (argv, on) => ((argv[0] === "sh" ? argv.slice(4) : argv.slice(1)).join(" ") === "tab list --json" ? { code: 1, stdout: "", stderr: "down" } : okAnswer(argv, on));
  H.clicks["kit-office-nav-tpl-herdr-tutor"]({}, cx); await settle(); await tick();
  assert.ok(!H.runs.some((r) => r[0] === "tab.new")); assert.match(render(nav), /沒開\n家教/, "a failed open: 沒開 again, clickable");
  H.answer = okAnswer;
  H.clicks["kit-office-nav-tpl-herdr-tutor"]({}, cx); await settle(); await tick();
  const far = H.runs.filter((r) => r[0] === "tab.new");
  assert.equal(far.length, 1); assert.equal(far[0][1].space, "srv/s5", "srv's space, not the shown one"); assert.equal(far[0][1].folder, "", "srv's home folder (kit moves it into ~/agents/<tab>, trusted)");
  assert.equal(far[0][1].name, "家教", "#581: the row and the tab show the role's title, not its code name");
  M.common.setShared("kit.agents.data.v1", tplWas); H.store["kit.machines.v1"] = machWas;
  H.spaces = spacesWas; H.focused = null; H.answer = answerWas; busyWas == null ? delete H.store["kit.busy"] : (H.store["kit.busy"] = busyWas);
  // its cell open elsewhere (t3, not in #herdr): that cell under the channel, a click goes there; no 沒開, not 沒在頻道的格 too
  const hereWas = M.common.TABS.get(""); M.common.TABS.set("", [{ tab: "t3", agent: "teacher", live: true }]);
  out = render(nav);
  const t3rows = H.ids.filter((x) => /^kit-office-nav-in-.+-t3$/.test(x));
  assert.ok(t3rows.length === 1 && !H.clicks["kit-office-nav-tpl-herdr-teacher"], "#570: its open cell once (行動 115: in the channel it's in), never a second one opened");
  assert.doesNotMatch(out, /沒開\nteacher|沒在頻道的格/);
  H.runs = []; H.clicks[t3rows[0]]({}, cx); assert.deepEqual(H.runs, [["pane.focus", { terminal: "t3" }]]);
  hereWas ? M.common.TABS.set("", hereWas) : M.common.TABS.delete("");
  M.common.setShared("kit.agents.data.v1", agentsWas ?? null);
  tabsWas ? M.common.TABS.set("srv", tabsWas) : M.common.TABS.delete("srv");
  render(wc); H.clicks["kit-office-member-srv/t7"]({}, cx);
  const wr = view(M, { role: "office", page: "role" }); await settle();
  out = render(wr);
  assert.match(out, /ci\n等你 · srv\/t7\n打開那格/); assert.match(out, /任務\n1/); assert.match(out, /修 CI/);
  H.runs = []; H.clicks["kit-office-role-open"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["pane.focus", { terminal: "srv/t7" }]);
  H.store["kit.office.view"] = { role: { v: "role", a: "gone" } };
  assert.match(render(wr), /gone 現在不在/);
  for (const x of [w, wt, wc, wr]) await x.close(cx);
  // no left column in the layout: 首頁 / 任務 up here
  H.layout = { id: "root", children: [] }; H.store["kit.office.view"] = null;
  const w2 = view(M, { role: "office" }); await settle();
  render(w2); assert.ok(H.clicks["kit-office-go-tasks"]);
  await w2.close(cx);
});
test("kit mod 1.100 (#247), 1.113 (#273): a press shows at once (the question gone, 答好了, a double click sends once), before kit took it; a failure puts it back with kit's words", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), base = H.answer, ran = [];
  let fail = null, hold = null;   // fail: kit's error for the answer; hold: the read after it (kit status) waits for this
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "answer") { ran.push(a.at(-1)); return fail ?? { code: 0, stdout: JSON.stringify({ id: a[2], answer: a.at(-1), sent: true }), stderr: "" }; }
    if (a[0] === "status" && hold) return hold.then(() => base(argv, on));
    return base(argv, on);
  };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true,
    pending: [{ kind: "owner", id: "up", what: "驗收：字大小", since: now - 60000, machine: "srv", choices: ["通過", "要改"] }], tasks: [] },
    { key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  const wm = view(M, { role: "office", page: "mine" }); await settle(); render(wm);
  let release; hold = new Promise((r) => { release = r; });
  const press = H.clicks["kit-graph-answer-up-0"];
  press({}, cx); press({}, cx);   // a double click, before anything ran
  let out = render(wm);
  assert.ok(!H.clicks["kit-graph-answer-up-0"] && !H.clicks["kit-graph-answer-up-1"] && !H.clicks["kit-graph-answer-up-self"], "kit mod 1.113: gone from the list in the same frame, nothing to press again");
  assert.match(out, /已答：通過　驗收：字大小/, "kit mod 1.113: 已答 (1.114: the snackbar) in the same frame (no tick, kit not done)"); assert.match(out, /已處理\n1\n/, "kit mod 1.114: 已處理, folded");
  await flush();
  assert.deepEqual(ran, ["通過"], "a double click sends once");
  assert.equal(H.store["kit.busy"] ?? null, null, "kit mod 1.103: an answer takes no kit.busy (a kit sync doesn't hold it up)");
  assert.ok(kitCalls("status").length > 0, "the read after it started and still waits");
  out = render(wm);
  assert.ok(!H.clicks["kit-graph-answer-up-0"], "answered: gone before the read after it"); assert.match(out, /已處理\n1\n/);
  for (const f of [...timers]) f(cx);   // the 400 ms tick (not settle: the read after it is held)
  out = render(wm); assert.match(out, /已答：通過/); assert.doesNotMatch(out, /已回答：通過/, "kit mod 1.109: said where pressed, not twice");
  assert.doesNotMatch(out, /送出中…/);
  release(); hold = null; await settle();
  assert.ok(!H.clicks["kit-graph-answer-up-0"], "kit's read still lists it (not caught up): stays gone");
  // kit didn't take it: the question back, its buttons live, kit's words in red
  H.store["kit.answered"] = {}; H.store["kit.agents.msg"] = null; ran.length = 0;
  fail = kitError("busy", "kit 在忙，等一下再按");
  render(wm); H.clicks["kit-graph-answer-up-1"]({}, cx);
  render(wm); assert.ok(!H.clicks["kit-graph-answer-up-0"], "kit mod 1.113: gone at the press");
  await settle(); for (const f of [...timers]) f(cx); out = render(wm);
  assert.deepEqual(ran, ["要改"]);
  assert.ok(H.clicks["kit-graph-answer-up-0"] && H.clicks["kit-graph-answer-up-1"], "the question back, its buttons live");
  // kit mod 1.114: on that question in red with 重試 (the same answer again), not at the top
  assert.match(out, /✕ 沒送出：kit 在忙，等一下再按\n重試\n通過\n要改/); assert.doesNotMatch(out, /送出中…|已答：|沒做成/);
  fail = null; H.clicks["kit-graph-retry-up"]({}, cx); await settle(); for (const f of [...timers]) f(cx); out = render(wm);
  assert.deepEqual(ran, ["要改", "要改"], "重試 sends the same answer"); assert.doesNotMatch(out, /沒送出/); assert.match(out, /已答：要改/);
  await wm.close(cx);
});
test("kit mod 1.103 (#251): a card open, the bar says on it (none inside the card); the wide card on every page; answers not behind kit.busy, one in flight per question; 等你 answers every one (kit mod 1.119)", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), MIN = 60000, base = H.answer, ran = [];
  const holds = {};   // question id -> a promise its kit pending answer waits on
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "answer") { ran.push([a[2], a.at(-1)]); const ok = { code: 0, stdout: JSON.stringify({ id: a[2], answer: a.at(-1), sent: true }), stderr: "" };
      return holds[a[2]] ? holds[a[2]].then(() => ok) : ok; }
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: 5, title: "修 CI", acts: [{ k: 1, text: "a", after: [], done: false }], meets: [],
      thread: [{ at: now - MIN, kind: "fyi", tab: "t7", text: "跑完第一輪" }] }), stderr: "" };
    return base(argv, on);
  };
  const q = (id, mins, extra = {}) => ({ kind: "owner", id, what: `要你同意：題${id}`, since: now - mins * MIN, machine: "srv", choices: ["好", "不要"], ...extra });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true,
    pending: [q("q1", 5), q("q2", 50), q("q3", 500), q("q4", 30), q("q5", 1, { blocking: true }), { kind: "owner", id: "s1", what: "要你做：打密碼", since: now - 900 * MIN, machine: "srv", choices: [], say: "sudo x" }],
    tasks: M.machines.tasksOf([{ id: 5, title: "修 CI", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [{ k: 1, text: "a" }] }]) },
    { key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office" }); await settle();
  // 4: 等你 (kit mod 1.119: 首頁 and 找我的 in one) lists every question, 擋住上線 first, then the oldest; their buttons
  let out = render(w);
  const at = (x) => { const i = out.indexOf(x); assert.ok(i >= 0, x); return i; };
  // kit mod 1.152 (#564): more than 5, so 剛來的 (the 3 newest within 2 hours, newest first) on top, then the rest oldest first
  assert.ok(at("等你 6") < at("剛來的") && at("剛來的") < at("題q5") && at("題q5") < at("題q1") && at("題q1") < at("題q4") && at("題q4") < at("打密碼") && at("打密碼") < at("題q3") && at("題q3") < at("題q2"), "剛來的 q5 q1 q4, then the oldest first, 要你做 too (kit mod 1.116, 1.152)");
  assert.match(out, /擋住上線：先做這件\n題q5/, "kit mod 1.119: the blocking one says so on its card");
  assert.match(out, /要你做\n[^\n]*前\n/, "kit mod 1.116: each says what it wants of him (1.203: on its first line's right, before when)"); assert.match(out, /選一個\n[^\n]*前\n/);
  assert.ok(H.clicks["kit-graph-answer-q3-0"], "its buttons, answerRow's");
  // 3: a kit sync holds kit.busy: answers still go, each question on its own; the pressed one 送出中…, its row grey, a double click once
  H.store["kit.busy"] = { label: "同步", at: Date.now(), ttl: 600000, id: "sync", build: M.common.BUILD };
  let release; holds.q3 = new Promise((r) => { release = r; });
  render(w); assert.ok(H.clicks["kit-graph-answer-q3-0"] && H.clicks["kit-graph-answer-q5-0"], "not grey behind the sync");
  const press = H.clicks["kit-graph-answer-q3-0"]; press({}, cx); press({}, cx);
  out = render(w);
  assert.doesNotMatch(out, /^題q3$/m, "kit mod 1.113: q3 gone at the press"); assert.match(out, /已答：好　題q3/, "kit mod 1.114: the snackbar says so"); assert.ok(!H.clicks["kit-graph-answer-q3-1"] && !H.clicks["kit-graph-answer-q3-self"], "nothing of q3 to press again");
  assert.ok(H.clicks["kit-graph-answer-q5-1"], "q5 still live while q3 goes");
  H.clicks["kit-graph-answer-q5-1"]({}, cx);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(ran, [["q3", "好"], ["q5", "不要"]], "both sent, q3 once");
  assert.equal(H.store["kit.busy"].id, "sync", "the sync's lock untouched");
  release(); await settle(); out = render(w);
  assert.doesNotMatch(out, /^題q3$|送出中…/m, "answered: gone");
  H.store["kit.busy"] = null; H.store["kit.answered"] = {};
  // an answer pressed (it took no lock: q5 back in the list), then a sync starts: no button says 送出中…
  render(w);
  { const b = M.common.takeBusy("同步", 60000); assert.doesNotMatch(render(w), /送出中…/); M.common.giveBusy(b); }
  // 1 + 2: a card opened on 等你: the main area, its 討論串 the third beside it, the bar says on the card
  assert.match(w.part.sayPh, /跟主管說/);
  const x = M.machines.taskRows(H.store["kit.machines.v1"].rows)[0];
  w.part.openTask(x, cx); await settle();
  assert.equal(w.part.sayPh, "在 #5 上說一句…");
  w.part.width = 1500; H.widths = {}; out = render(w);
  assert.ok(H.ids.indexOf("kit-office-card-col") >= 0 && H.ids.indexOf("kit-office-card-col") < H.ids.indexOf("kit-office-talk-side"), "the card on the left, its talk on the right");
  assert.equal(H.widths["kit-office-talk-side"], 500); assert.doesNotMatch(out, /主管早報/);
  assert.ok(!H.ids.some((i) => i.startsWith("kit-task-say-")), "no box inside the card"); assert.equal(H.ids.filter((i) => i === "kit-office-composer").length, 1, "one box");
  assert.ok(H.ids.indexOf("kit-office-talk-side") < H.ids.indexOf("kit-office-composer"), "the box under the talk");
  assert.match(out, /討論串 1/); assert.match(out, /跑完第一輪/);
  w.part.say.set_value("記得補測試"); H.calls = []; H.clicks["kit-office-send-line"]({}, cx);
  assert.match(render(w), /記得補測試\n送出中…/, "on the card's talk at once (1.100's line)");
  await settle();
  assert.deepEqual(kitCalls("task").filter((c) => c.argv.includes("say")).map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1)), [["task", "say", "5", "--json", "--", "記得補測試"]]);
  assert.equal(kitCalls("office").length, 0, "no stray card");
  w.part.width = 800; out = render(w);
  assert.match(out, /任務 #5\n討論串\n1\n/, "narrow: a switch"); assert.ok(H.ids.includes("kit-office-split-seg-plate"), "the picked one's plate slides (kit mod 1.299)"); assert.ok(H.ids.includes("kit-office-card-col") && !H.ids.includes("kit-office-talk-side") && H.ids.includes("kit-office-composer"));
  H.clicks["kit-office-show-talk"]({}, cx); out = render(w); assert.ok(!H.ids.includes("kit-office-card-col") && H.ids.includes("kit-office-talk-side")); assert.match(out, /跑完第一輪/);
  H.clicks["kit-office-show-card"]({}, cx); render(w); H.clicks["kit-office-card-close"]({}, cx); assert.match(w.part.sayPh, /跟主管說/, "closed: the bar hands it to the supervisor again");
  // 任務 and an older kit mod's 找我的 tab (等你 now) too
  for (const page of ["tasks", "mine"]) { const wp = view(M, { role: "office", page }); await settle(); wp.part.openTask(x, cx); await settle(); wp.part.width = 1500; H.widths = {};
    render(wp); assert.equal(H.widths["kit-office-talk-side"], 500, page); assert.equal(wp.part.sayPh, "在 #5 上說一句…", page); await wp.close(cx); }
  H.widths = null;
  await w.close(cx);
});
test("kit api 1.46 in 辦公室 (kit mod 1.49): an answer says --from desktop and 收回 shows until kit's undo time; 看就好 is not counted and 知道了 takes it off; a channel line says where it went (delivered) and whom it was relayed for; the lead is kit's lead_tab", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), MIN = 60000, ran = [], base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "report") return { code: 0, stdout: JSON.stringify({ at: Math.floor(now / 1000) - 3600, agent: "boss", tab: "t3", text: "今天先修 CI，再上線" }), stderr: "" };
    if (a[0] === "pending" && ["answer", "undo", "done"].includes(a[1])) { ran.push([on, a]);
      return { code: 0, stdout: a[1] === "answer" ? JSON.stringify({ id: a[2], answer: a.at(-1), sent: true, undo: Date.now() + 10000, from: "desktop", host: "srv", tab: null }) : "{}", stderr: "" }; }
    if (a[0] === "channel" && a[1] === "show") return { code: 0, stdout: JSON.stringify([
      { id: 1, from: null, for: null, at: Math.floor((now - 9 * MIN) / 1000), text: "可以上線了嗎？", reply_to: null, answered: false, delivered: { to: "ci", tab: "t7", state: "queued" } },
      { id: 2, from: "t7", for: "t9", at: Math.floor((now - 5 * MIN) / 1000), text: "t9 說它在跑測試", reply_to: null, answered: false, delivered: null },
      { id: 3, from: null, for: null, at: Math.floor((now - 2 * MIN) / 1000), text: "那 Windows 呢？", reply_to: null, answered: false, delivered: { to: "nobody", tab: null, state: "failed" } }]), stderr: "" };
    return base(argv, on);
  };
  const own = (id, fyi = false) => ({ kind: "owner", id, what: `要你同意：${id}`, since: now - MIN, machine: "srv", choices: ["好"], fyi });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true,
    pending: [own("up"), own("note", true)], tasks: M.machines.tasksOf([{ id: 5, title: "修 CI", channel: "herdr", state: "doing", agents: [], tabs: ["t7"], since: now, at: now, private: false }]),
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["ci"], configured: true, lead: "ci", lead_tab: "t7" }]) },
    { key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.spaces = [{ id: "s2", name: "srv", machine: "srv", tabs: [{ id: "tab2", name: "ci", named: true }, { id: "tab9", name: "test", named: true }] }];
  H.agents = [{ address: "srv/t7", tab: "tab2", space_name: "srv", status: "idle", title: "ci" }, { address: "srv/t9", tab: "tab9", space_name: "srv", status: "idle", title: "test" }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { home: { v: "home" }, channel: { v: "channel", ch: "herdr" } };
  const w = view(M, { role: "office" }); await settle();
  let out = render(w);
  assert.match(out, /^等你 1\n/, "看就好 not counted");
  { const wt = view(M, { role: "office", page: "tasks" }); await settle(); out = render(wt);   // kit mod 1.119: 主管早報 is 任務's, one line until opened
    assert.match(out, /主管早報\n今天先修 CI，再上線\n›/); H.clicks["kit-office-brief-line"]({}, cx); out = render(wt);
    assert.match(out, /早報\n今天先修 CI，再上線\nboss · 1 小時前\n巡邏發現/, "the morning report (kit office report) above the patrol's"); await wt.close(cx); }
  const wm = view(M, { role: "office", page: "mine" }); await settle(); out = render(wm);   // #171: the questions are on 找我的 { const i = out.indexOf("看就好"); assert.ok(i >= 0, "看就好 section"); assert.match(out.slice(i), /^看就好\n1\n不用按，知道就好\n/, JSON.stringify(out.slice(i, i + 120))); }
  H.clicks["kit-office-fyi-ok-srv-note"]({}, cx); await settle();
  assert.deepEqual(ran.at(-1), ["srv", ["pending", "done", "note"]], "知道了: kit pending done");
  H.clicks["kit-graph-answer-up-0"]({}, cx); await settle();
  assert.deepEqual(ran.at(-1), ["srv", ["pending", "answer", "up", "--from", "desktop", "--json", "--", "好"]], "said as the desktop's");
  out = render(wm); assert.match(out, /已答：好　up\n撤銷/, "kit mod 1.114: 撤銷 on the snackbar while kit takes it back");
  H.clicks["kit-office-undo-srv|up"]({}, cx); await settle();
  assert.deepEqual(ran.at(-1), ["srv", ["pending", "undo", "up", "--from", "desktop", "--json"]]); assert.match(H.store["kit.agents.msg"].text, /收回了「好」/);
  assert.ok(ids(wm).includes("kit-office-msg"), "kit mod 1.102: 收回's words show in 辦公室 too");
  { const until = Date.now() + 10000, q = (id) => ({ kind: "owner", id, host: "srv", what: `要你同意：${id}`, choices: ["好"] });   // two answers: each keeps its 收回
    M.common.markAnswered(q("a1"), "好", until); M.common.markAnswered(q("a2"), "不要", until);
    render(wm); H.clicks["kit-office-done"]({}, cx); const o = render(wm);   // kit mod 1.114: in 已處理, each its own 撤銷
    assert.ok(H.ids.includes("kit-office-done-undo-srv|a1") && H.ids.includes("kit-office-done-undo-srv|a2"), "a second answer leaves the first's 收回 (kit mod 1.102)");
    assert.match(o, /已答：不要　a2\n撤銷/, "the snackbar: the newest only"); H.clicks["kit-office-done"]({}, cx); H.store["kit.answered"] = {}; }
  // 等你 by keyboard (kit mod 1.49): only with the keyboard on the office; ↓ picks, a digit arms, Enter sends, Esc lets go
  { const key = (k, mods = {}) => H.keyDowns["kit-office-root"]({ key: k, keystroke: k, modifiers: mods }, cx);
    render(wm); H.focus = "box"; key("down"); assert.doesNotMatch(render(wm), /按 1–/, "the keyboard in a box (an IME there): nothing");
    H.focus = "on"; key("down"); out = render(wm);
    assert.match(out, /按 1–2 選答案（1 好、2 你自己決定）· ↑↓ 換題/);
    const n = ran.length; key("1", { platform: true }); key("1"); out = render(wm);
    assert.match(out, /按 Enter 送出「好」· Esc 取消/); assert.equal(ran.length, n, "a digit alone sends nothing");
    key("escape"); assert.match(render(wm), /按 1–2 選答案/, "Esc lets the answer go, the question stays picked");
    // kit mod 1.307 (#253): the one Enter sends is the solid one, not the recommended one still
    { const was = H.theme, solid = () => { H.colors = {}; render(wm); return ["0", "self"].filter((i) => H.colors[`kit-graph-answer-up-${i}`]?.bg === "#solid"); };
      H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
      assert.deepEqual(solid(), ["0"], "none armed: the recommended one"); key("2"); assert.deepEqual(solid(), ["self"], "armed: that one"); H.theme = was; render(wm); }
    key("enter"); await settle();
    assert.deepEqual(ran.at(-1), ["srv", ["pending", "answer", "up", "--from", "desktop", "--json", "--", "照 decide-yourself 規則自己決定，做完說一聲"]], "Enter sends the armed one"); }
  // 等你 by typing (kit mod 1.52): a box under each question; 送出 shows once there are words; Enter or 送出 sends them
  { H.store["kit.answered"] = {}; render(wm); wm.part.tick(cx); out = render(wm);
    const box = wm.part.typed?.get("srv|up");
    assert.ok(box, "a box for the question"); assert.equal(box.state.placeholder, "或打你自己的回答，Enter 送出");
    assert.match(out, /\n自己打…\n/, "kit mod 1.102: folded behind 自己打…"); assert.doesNotMatch(out, /或打你自己的回答/, "no box open yet");
    H.clicks["kit-office-type-open-srv|up"]({}, cx); out = render(wm); assert.doesNotMatch(out, /\n自己打…\n/, "a click opens it");
    assert.ok(!("kit-office-type-send-srv|up" in H.clicks), "no 送出 while empty");
    const n0 = ran.length; box.state.hs.submit({}, cx); await settle(); assert.equal(ran.length, n0, "empty Enter sends nothing");
    box.state.set_value("  先上 staging 看一天  "); box.state.hs.change({}, cx); render(wm);
    H.clicks["kit-office-type-send-srv|up"]({}, cx); await settle();
    assert.deepEqual(ran.at(-1), ["srv", ["pending", "answer", "up", "--from", "desktop", "--json", "--", "先上 staging 看一天"]], "the typed words, as the desktop's");
    assert.equal(box.state.value(), "", "the box emptied");
    box.state.set_value("改用方案 B"); box.state.hs.submit({}, cx); await settle();
    assert.equal(ran.at(-1)[1].at(-1), "改用方案 B", "Enter sends too"); }
  await wm.close(cx);
  await w.close(cx);
  // the channel: kit's lead_tab, each line's where it went and whom it was relayed for
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const wc = view(M, { role: "office", page: "channel" }); await settle();
  out = render(wc);
  assert.match(out, /負責 ci\n/, "the lead by kit's lead_tab");
  assert.match(out, /可以上線了嗎？\n已送到 ci · 對方在忙，排隊中/, "kit mod 1.120: by Herdr's name, no address"); assert.match(out, /ci（代 test）\n[^\n]+\nt9 說它在跑測試/);
  assert.match(out, /那 Windows 呢？\n沒送到 nobody/);
  await wc.close(cx);
});
test("#171 找我的 (kit api 1.60, kit mod 1.85, 1.119): kit office mine checked; 任務's 卡住 and CI from it; 等你 lists 回你, a filter, 清掉 runs kit office mine --clear", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now(), base = H.answer, ran = [];
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "mine") { ran.push(a); return { code: 0, stdout: "", stderr: "" }; }
    return base(argv, on);
  };
  const mine = M.machines.mineOf({ counts: { ask: { n: 9 }, stuck: { n: 2, oldest: now - 7200000, card: 4 }, red: { n: 1, step: "win-build · kit 599/1" }, reply: { n: 1 } },
    channels: [{ channel: "herdr", waits: 1, stuck: 2 }, { channel: "bad name;", waits: 1 }],
    items: [{ id: "ask:x", kind: "ask", text: "裝 foo" }, { id: "reply:4:1", kind: "reply", card: 4, title: "手機三分頁", text: "收到，<先做>首頁", who: "mac-main", at: now - 60000, n: 2 },
      { id: "ci:ab", kind: "ci", card: null, text: "kit 測試紅", who: "home/jay", at: now - 120000, repo: "agentkit" }, { id: "stuck:4:1", kind: "stuck", card: 4, title: "手機三分頁", text: "很久沒有動靜：手機三分頁", at: now - 7200000, n: 1 },
      { id: "w", kind: "weird", text: "x" }, { id: "", kind: "reply", text: "no id" }] });
  assert.deepEqual(mine.counts.stuck, { n: 2, oldest: now - 7200000, card: 4 }); assert.deepEqual(mine.channels, [{ channel: "herdr", waits: 1, stuck: 2 }], "a bad channel dropped");
  assert.deepEqual(mine.items.map((i) => i.id), ["reply:4:1", "ci:ab", "stuck:4:1"], "ask and turn are kit status's pending; an unknown kind or no id dropped");
  assert.equal(M.machines.mineOf(null), null); assert.equal(M.machines.mineOf([]), null);
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true, office: { boss: "boss", tab: "t3" }, stuck: [{ id: 9, why: "idle", since: now - 60000, text: "patrol's" }], mine,
      pending: M.machines.pendingOf([{ kind: "owner", id: "key", what: "要你做：貼公鑰", since: now - 60000, say: "sudo sh -c 'echo k > /etc/x'", in: null }]),
      tasks: M.machines.tasksOf([{ id: 4, title: "手機三分頁", channel: "herdr", state: "doing", agents: [], tabs: [], acts: [{ k: 1, text: "畫", agent: "front", done: false }, { k: 2, text: "舊", agent: "old", done: true }], meets: [] }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { home: { v: "home" } };
  // kit mod 1.119 (#283): 卡住 and CI are 任務's: its pills (kit office mine's counts, not patrol's 1), CI 紅 first, 主管早報
  H.store["kit.office.view"] = null;
  const w = view(M, { role: "office", page: "tasks" }); await settle();
  let out = render(w);
  assert.match(out, /卡住\n2\nCI 紅\n1\n/, "卡住 by card and CI 紅, from kit office mine (not patrol's 1)");
  assert.match(out, /CI 沒過\n1\n[^]*home\/jay\nCI 沒過\n2 分鐘前\n✕\nagentkit CI 沒過\nkit 測試紅\n/, "CI 紅 on top: who, CI 沒過 in words and when on the right, what, where it failed under it (kit mod 1.203)");
  assert.match(out, /#4\n#herdr\n·\nfront\n手機三分頁\n[^]*卡住：2 小時沒有動靜\n/, "the task 卡住 (kit office mine's words, plain)");
  { const H0 = H.store["kit.tab"]; H.clicks["kit-mine-ci:ab"]({}, cx); assert.equal(H.store["kit.tab"], "machines", "CI 紅 with no card: 各機器"); H.store["kit.tab"] = H0; }
  H.clicks["kit-office-brief-line"]({}, cx); out = render(w);
  assert.match(out, /巡邏發現\n#4 很久沒有動靜：手機三分頁\n/, "早報's 卡住: kit office mine's, a card once"); assert.doesNotMatch(out, /patrol's/);
  H.clicks["kit-office-chip-ci"]({}, cx); out = render(w);
  assert.ok(out.includes("kit 測試紅") && !out.includes("手機三分頁\nherdr"), "the CI pill: CI only");
  await w.close(cx); H.store["kit.office.page"] = null;   // (the pill picked 任務 for the one Kit tab)
  const wm = view(M, { role: "office", page: "home" }); await settle();
  let om = render(wm);
  assert.match(om, /#herdr\n1\n[^]*#4\n#herdr\n·\nmac-main\n1 分鐘前\n去那格\n✕\n回你：收到，<先做>首頁\n手機三分頁 · 另 1 件\n/, "回你 (kit mod 1.203, #876): #N #頻道 · who replied, when, 去那格 and 清掉 (✕) on the right; the words; its card's title, how many more under it");
  assert.doesNotMatch(om, /CI 沒過|沒有動靜/, "kit mod 1.119: no 卡住 or CI on 等你");
  // kit mod 1.102: 去那格 goes to the cell that replied (‹ 回到 #4 back)
  { const ags = H.agents; H.agents = [{ address: "mac-main", tab: "tab1", status: "idle", title: "mac" }]; H.runs = [];
    H.clicks["kit-mine-go-reply:4:1"]({}, cx); assert.deepEqual(H.runs.at(-1), ["pane.focus", { terminal: "mac-main" }]);
    assert.equal(H.store["kit.task.jump"]?.id, 4, "jumpTo: back to #4");
    H.agents = ags; H.store["kit.task.jump"] = null; }
  assert.match(om, /沒有任務\n1\n/);
  assert.match(om, /打：sudo sh -c 'echo k > \/etc\/x'\n複製\n/, "what to type, a 複製 beside it (#171 行動 16)");
  H.clicks["kit-office-say-copy-key"]({}, cx); assert.deepEqual(H.clipboard, ["sudo sh -c 'echo k > /etc/x'"], "copied as it is");
  H.clicks["kit-mine-f-reply"]({}, cx); om = render(wm);
  assert.ok(om.includes("收到") && !om.includes("貼公鑰"), "the 回你 filter");
  H.clicks["kit-mine-clear-reply:4:1"]({}, cx); await settle();
  assert.deepEqual(ran.filter((a) => a.includes("--clear")), [["office", "mine", "--clear", "reply:4:1"]], "(kit mod 1.113: read again with kit status, not after it)");
  assert.match(render(wm), /這類沒有/, "cleared: gone at once");
  await wm.close(cx);
  // 誰 (#198 行動 5): nobody took it: the agent of its act not done (not the done one's)
  H.store["kit.office.page"] = null; H.store["kit.office.view"] = null;   // kit mod 1.111: each view its own page (the CI pill off)
  const wk = view(M, { role: "office", page: "tasks" }); await settle(); om = render(wk);
  assert.match(om, /#4\n#herdr\n·\nfront\n[^]*?手機三分頁\n/, "its act's agent"); assert.doesNotMatch(om, /\nold\n/);
  await wk.close(cx); H.answer = base;
});
test("kit mod 1.117 (站長: 「是卡還是行動？沒有編號」「沒有頻道」「分組不對」), 1.119: 等你 by channel, then by card, its questions then its 回你; the group 擋住上線 first, 沒有任務 last; a card's steps as dots; 任務 says 卡住 in plain words", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now(), MIN = 60000, HOUR = 60 * MIN;
  const q = (id, mins, extra = {}) => ({ kind: "owner", id, what: `要你同意：題${id}`, since: now - mins * MIN, choices: ["好", "不要"], ...extra });
  const mine = M.machines.mineOf({ counts: { stuck: { n: 1 } }, items: [
    { id: "stuck:226:1", kind: "stuck", card: 226, channel: "herdr", text: "等的行動都做完了還沒開始：撤 key-tradetest 的舊金鑰", who: "t2", at: now - 14 * HOUR, n: 3 },
    { id: "reply:7:1", kind: "reply", card: 7, text: "收到，先做首頁", who: "t5", at: now - 2 * MIN, n: 1 }] });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true,
    office: { boss: "boss", tab: "t3" }, stuck: [], mine,
    pending: M.machines.pendingOf([q("a", 30, { task: 226 }), q("b", 5, { task: 7, blocking: true }), q("c", 100), q("d", 20, { task: 999 })]),
    tasks: M.machines.tasksOf([
      { id: 226, title: "tradetest 金鑰", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, acts: [{ k: 1, text: "做新金鑰", done: true }, { k: 2, text: "換上", done: true }, { k: 3, text: "撤 key-tradetest 的舊金鑰", agent: "t2", after: [2] }], meets: [] },
      { id: 7, title: "手機", channel: "qt-app", state: "doing", agents: [], tabs: [], since: now, at: now, acts: [{ k: 1, text: "畫", agent: "t5" }], meets: [] }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  // plain words, not the patrol's sentence
  assert.deepEqual(M.office.mineWords({ kind: "stuck", text: "行動 #16 派了還沒動：寫測試", who: "t1d6", at: now - 10 * HOUR }, null, {}, now),
    { k: 16, head: "第 16 步交給 t1d6，10 小時沒動", detail: "寫測試" });
  assert.deepEqual(M.office.mineWords({ kind: "stuck", text: "等的行動都做完了還沒開始：撤舊金鑰", who: "t2" }, null, {}, now).head, "前面都做完了，下一步還沒人開始", "kit mod 1.119: 卡住 says itself (卡住：…)");
  const wm = view(M, { role: "office", page: "mine" }); await settle();   // an older kit mod's 找我的 tab: 等你
  let out = render(wm);
  const at = (x) => { const i = out.indexOf(x); assert.ok(i >= 0, x); return i; };
  // #qt-app (its question 擋住上線) → #7 → its question, its 回你; #herdr → #226 → its question; 頻道不明 → #999; 沒有任務 last
  const order = ["#qt-app", "#7\n#qt-app", "題b", "#7\n#qt-app\n·\nt5", "回你：", "#herdr\n1", "#226\n#herdr", "題a", "頻道不明", "#999", "題d", "沒有任務", "題c"];
  order.slice(1).forEach((x, i) => assert.ok(at(order[i]) < at(x), `${order[i]} before ${x}`));
  assert.match(out, /#qt-app\n2\n擋住上線\n/, "the channel band: its count; the one holding a blocking question says so");
  assert.doesNotMatch(out, /卡住|前面都做完了/, "kit mod 1.119 (#283): 卡住 is 任務's");
  assert.doesNotMatch(out, /2\/3 做完/, "kit mod 1.203 (#876): no card heads on 等你 (a card's steps are on 任務)");
  assert.match(out, /#226\n#herdr\n選一個\n30 分鐘前\n題a\ntradetest 金鑰 · 這台電腦\n好\n不要\n你自己決定\n/, "a question: #N #頻道, what and when; bold; its card's title and where, dim; its answers");
  assert.deepEqual(wm.part.keyAsks.map((p) => p.id), ["b", "a", "d", "c"], "↑↓ walks the questions as drawn");
  assert.doesNotMatch(out, /24 小時內|3 天內|更早/, "no age bands");
  H.clicks[Object.keys(H.clicks).find((k) => /^kit-office-lead-.*-a-task$/.test(k))]({}, cx); assert.equal(wm.part.taskOpen, "here#226", "its #N opens the card");
  wm.part.closeCard(cx); render(wm); H.clicks[Object.keys(H.clicks).find((k) => /^kit-office-q-.*-a-words$/.test(k))]({}, cx); assert.equal(wm.part.taskOpen, "here#226", "its words too (kit mod 1.307)");
  wm.part.closeCard(cx);
  await wm.close(cx);
  // 任務: #226 卡住 in plain words, its stuck step red among its dots
  H.store["kit.office.page"] = null;
  const w = view(M, { role: "office", page: "tasks" }); await settle(); out = render(w);
  assert.match(out, /#226\n#herdr\n·\nt2\n剛剛\n題a\n2\/3\n第 3 步卡住\n等你 · tradetest 金鑰\n/, "the row: how far, the step it is stuck at said; a question on it is its title, its own name under it (kit mod 1.124)");
  // the channel's dot: one color for a channel wherever it is (找我的's head, 首頁's question and 卡住 rows), the phone's hash
  const hue = M.office.CHAN_HUES.dark[[..."herdr"].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 0) % 6];
  assert.equal(M.office.chanHue("#herdr"), M.office.chanHue("herdr"), "a leading # left out");
  assert.equal(H.colors["kit-task-here#226-lead-dot"]?.bg, hue, "a task row's channel");
  { H.store["kit.office.page"] = null; const w2 = view(M, { role: "office", page: "home" }); await settle(); render(w2); assert.equal(H.colors["kit-mine-ch-dot-herdr"]?.bg, hue, "等你's channel head"); await w2.close(cx); }
  assert.equal(M.office.CHAN_HUES.light.length, 6); assert.equal(M.office.CHAN_HUES.dark.length, 6);
  assert.equal(M.office.chanColor({ background: "#fcfcfc" }, "herdr"), M.office.CHAN_HUES.light[M.office.chanHue("herdr")], "light themes: the light values");
  await w.close(cx);
});
test("kit mod 1.117: a working agent spins while Herdr isn't the key window (window active false): the left column, the task list (1.119: only the task it is at)", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now();
  H.window = { platform: "macos", active: false };
  H.agents = [{ address: "t2", app: "claude-code", status: "working", title: "api", space_name: "main" }];
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true, pending: [],
    office: { boss: "boss", tab: "t3" }, stuck: [], tasks: M.machines.tasksOf([{ id: 3, title: "改字", channel: "herdr", state: "doing", agents: [], tabs: ["t2"], since: now, at: now, acts: [], meets: [] }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const spins = (v) => { H.spinCount = 0; render(v); return H.spinCount; };
  const nav = view(M, { role: "office-nav" }); await settle();
  assert.ok(spins(nav) > 0, "the left column: a spinner, not a still dot");
  const w = view(M, { role: "office", page: "tasks" }); await settle();
  assert.equal(spins(w), 0, "kit mod 1.119 (#295 誰在做): t2 works, but on none of #3's acts: the task doesn't spin");
  H.store["kit.machines.v1"].rows[0].tasks = M.machines.tasksOf([{ id: 3, title: "改字", channel: "herdr", state: "doing", agents: [], tabs: ["t2"], since: now, at: now, meets: [],
    acts: [{ k: 1, text: "改", agent: "t2", now: { state: "doing", who: "t2", since: now - 60000, last: { at: now - 60000, who: "t2", text: "改中" } } }] }]);
  assert.ok(spins(w) > 0, "at one of its acts now: the task list spins");
  H.agents = [{ ...H.agents[0], status: "idle" }];
  assert.equal(spins(nav), 0, "not working: no spinner");
  await w.close(cx); await nav.close(cx);
});
test("#198 要你做 as steps (kit mod 1.90): a number a step, 複製指令 and its grey line, 做好了; kit's check: 檢查中…, ✓ one green line (steps folded), ✗ why and 再檢查一次", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now(), base = H.answer, ran = [];
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "answer") { ran.push(a); return { code: 0, stdout: JSON.stringify({ id: a[2], answer: a.at(-1), sent: true }), stderr: "" }; }
    return base(argv, on);
  };
  const P = (cr) => M.machines.pendingOf([{ kind: "owner", id: "pin", what: "要你做：把手機簽章公鑰釘在 Mac", since: now - 3 * 3600000, choices: ["做好了"], say: "sudo sh -c 'x'",
    steps: [{ text: "手機 設定›簽章鑰匙 → 產生／顯示" }, { text: "到 Mac 終端機貼上（要管理員密碼）", copy: "sudo sh -c 'x'", note: "把手機那把公鑰寫進 /etc/herdr" }, { text: "指紋一樣才打 y" }, { copy: "no words" }],
    check: "Mac 上的公鑰跟手機那把一樣", check_result: cr }]);
  assert.equal(P(null)[0].steps.length, 3, "a step with no words dropped"); assert.equal(P({ state: "weird" })[0].check_result, null);
  const put = (cr) => { H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true, office: { boss: "boss", tab: "t3" }, stuck: [], mine: null, tasks: [], pending: P(cr) }] }; };
  put(null);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const wm = view(M, { role: "office", page: "mine" }); await settle();
  let out = render(wm);
  assert.match(out, /1\n手機 設定›簽章鑰匙 → 產生／顯示\n2\n到 Mac 終端機貼上（要管理員密碼）\n複製指令\n把手機那把公鑰寫進 \/etc\/herdr\n3\n指紋一樣才打 y\n/, "a number a step; the command a button and a grey line");
  assert.doesNotMatch(out, /打：sudo/, "the command not laid out (it is the step's 複製指令)");
  H.clicks["kit-office-step-copy-pin-1"]({}, cx); assert.deepEqual(H.clipboard, ["sudo sh -c 'x'"]);
  H.clicks["kit-graph-answer-pin-0"]({}, cx); await settle();
  assert.equal(ran.at(-1).at(-1), "做好了", "做好了 is the answer");
  assert.match(render(wm), /1\n手機 設定›簽章鑰匙/, "a question kit checks stays (not 已回 for 10 s): a check that fails keeps it");
  put({ state: "running" }); out = render(wm);
  assert.match(out, /檢查中…（Mac 上的公鑰跟手機那把一樣）/); assert.match(out, /指紋一樣才打 y\n檢查中…/, "checking: no 做好了 under the steps");
  put({ state: "fail", at: now, why: "還沒寫進去：/etc/herdr/decision-sign.pub 不存在" }); out = render(wm);
  assert.match(out, /✗ 還沒寫進去：\/etc\/herdr\/decision-sign.pub 不存在\n再檢查一次/, "fail: why, red, 再檢查一次"); assert.match(out, /1\n手機 設定/, "the steps stay");
  const n = ran.length; H.clicks["kit-office-check-again-pin"]({}, cx);
  assert.match(render(wm), /送出中…/, "kit mod 1.121 (#379): pressed, 再檢查一次 says 送出中… till kit is back"); assert.ok(!H.clicks["kit-office-check-again-pin"], "and can't be pressed again meanwhile");
  await settle(); assert.equal(ran.length, n + 1); assert.equal(ran.at(-1).at(-1), "做好了");
  wm.part.answered?.clear?.();
  const at = new Date(2026, 11, 9, 1, 10).getTime();
  put({ state: "ok", at }); out = render(wm);
  assert.match(out, /✓ Mac 上的公鑰跟手機那把一樣（01:10）/, "ok: one green line with its time"); assert.doesNotMatch(out, /手機 設定›簽章鑰匙/, "the steps folded");
  await wm.close(cx); H.answer = base;
});
test("kit api 1.49 in 辦公室 (kit mod 1.52): 早報 says yesterday's commits that name a task card, all and each repo's (under 90% marked); 停下來就重開 lists the agents kit restarts by itself, a click goes to the cell", async (M) => {
  fresh(); fakeKit({ api: "1.49" });
  const now = Date.now(), base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "report") return { code: 0, stdout: JSON.stringify({ at: null, agent: null, tab: null, text: null,
      commits: [{ repo: "herdr-jay", task: 9, all: 9 }, { repo: "qt-app", task: 12, all: 14 }, { repo: "bad", task: 3, all: 2 }], split: { talked: 2, all: 3 } }), stderr: "" };
    return base(argv, on);
  };
  assert.deepEqual(M.machines.relaunchOf([{ address: "t7", tool: "claude", what: "MCP、規則" }, { tool: "x" }, null]), [{ address: "t7", tool: "claude", what: "MCP、規則" }], "one with no address dropped");
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.49", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [],
      relaunch: M.machines.relaunchOf([{ address: "t7", tool: "claude", what: "MCP、規則" }]) },
    { key: "m:srv", machine: "srv", state: "ok", api: "1.49", hasStatus: true, pending: [], tasks: [], relaunch: M.machines.relaunchOf([{ address: "t2", tool: "codex", what: null }, { address: "t9", what: "規則", by: "patrol", since: 1, why: "輸入框有字", last: null }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { home: { v: "home" } };
  const w = view(M, { role: "office", page: "tasks" }); await settle();   // kit mod 1.119: 主管早報 is on 任務, opened from its line
  render(w); H.clicks["kit-office-brief-line"]({}, cx); const out = render(w);
  assert.doesNotMatch(out, /(^|\n)早報\n/, "no words this morning: no 早報 head");
  assert.match(out, /程式改動有寫是哪張卡\n昨天 21\/23（91%）\nherdr-jay\n9\/9\nqt-app\n12\/14\n/, "all, then each repo; a bad count dropped");
  assert.match(out, /開工先講分工\n昨天 3 個任務問了分工，2 個有人回\n/, "kit api 1.51: yesterday's 分工 meetings");
  // 停下來就重開 is on 等你 (#171; kit mod 1.119: 找我的 is 等你)
  H.store["kit.office.page"] = null; const wm = view(M, { role: "office", page: "home" }); await settle(); const om = render(wm);
  assert.match(om, /srv\/t9\n重開後讀到新的規則 · 輸入框有字\n巡邏會重開/, "#492: kit's patrol restarts it; #766: and why not yet");
  assert.match(om, /停下來就重開\n3\n等它做完這一輪，kit 自動重開、接回同一段對話\n/);
  assert.match(om, /t7\n重開後讀到新的MCP、規則\nclaude\n/); assert.match(om, /srv\/t2\n重開後讀到新的設定\ncodex/, "another machine's, addressed from here");
  H.clicks["kit-office-relaunch-srv/t2"]({}, cx); await wm.close(cx);
  assert.ok(H.calls.some((c) => c.action === "pane.focus" && c.args?.terminal === "srv/t2") || H.runs?.some?.((r) => r[0] === "pane.focus" && r[1]?.terminal === "srv/t2"), "goes to that cell");
  await w.close(cx);
});
test("辦公室指標 (kit api 1.52, kit mod 1.59): a measure a row, yesterday's % / target, short of it marked with who fell short most, no data said so, unreached machines under them; commit and 分工 lines not twice", async (M) => {
  fresh(); fakeKit({ api: "1.52" });
  const now = Date.now(), base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "report") return { code: 0, stdout: JSON.stringify({ at: null, agent: null, tab: null, text: null,
      commits: [{ repo: "herdr-jay", task: 9, all: 9 }], split: { talked: 2, all: 3 }, metrics: "昨天的指標沒到目標" }), stderr: "" };
    if (a[0] === "office" && a[1] === "metrics") return { code: 0, stdout: JSON.stringify({ date: "2026-12-06", days: 7, unmeasured: ["win-build"], metrics: [
      { name: "commit", label: "commit 有寫 Task", yes: 26, all: 516, pct: 5, target: 90, ok: false, miss: [{ who: "srv/a1", n: 147 }, { who: "srv/a2", n: 27 }], trend: [{ date: "2026-12-05", pct: null }, { date: "2026-12-06", pct: 5 }] },
      { name: "send", label: "hc send 自己標卡", yes: 0, all: 0, pct: null, target: 90, ok: null, miss: [], trend: [] },
      { name: "wait", label: "說在等的行動有 --wait", yes: 50, all: 51, pct: 98, target: 90, ok: true, miss: [{ who: "t6f", n: 1 }], trend: [{ date: "2026-12-06", pct: 98 }] },
      { label: "" }, null] }), stderr: "" };
    return base(argv, on);
  };
  assert.equal(M.office.metricsOf({ metrics: "x" }), null); assert.equal(M.office.metricsOf({ metrics: [{ label: "" }] }), null, "nothing to draw");
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.52", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { home: { v: "home" } };
  const w = view(M, { role: "office", page: "tasks" }); await settle();   // kit mod 1.119: 主管早報 is on 任務, opened from its line
  render(w); H.clicks["kit-office-brief-line"]({}, cx); const out = render(w);
  assert.match(out, /辦公室指標 · 12\/6\ncommit 有寫 Task\n5%\n\/ 90\n沒到：srv\/a1 147、srv\/a2 27\n/, "short of its target: who fell short most");
  assert.match(out, /hc send 自己標卡\n沒有資料\n/, "no data that day"); assert.match(out, /說在等的行動有 --wait\n98%\n\/ 90\n50\/51\n/, "on target: the counts");
  assert.match(out, /沒量到：win-build（連不到）/);
  assert.doesNotMatch(out, /commit 對到任務卡|開工先講分工/, "the two older lines are measures here");
  await w.close(cx);
});
test("hold (kit api 1.49's kit status hold, office.conf hold=): offerRelaunch on that machine offers none and says why; out of it again: as before", async (M) => {
  fresh();
  M.relaunch.noteHold("trade", "08:30-13:40 1-5");
  const out = await M.relaunch.offerRelaunch([{ address: "trade/t5", tool: "claude", name: "t5", what: "規則" }]);
  assert.equal(out["trade/t5"], "那台在 hold=08:30-13:40 1-5 的時段裡（例如盤中），先不重開");
  M.relaunch.noteHold("trade", null);
  assert.notEqual((await M.relaunch.offerRelaunch([{ address: "trade/t5", tool: "claude", name: "t5", what: "規則" }]))["trade/t5"], out["trade/t5"], "out of it: looked at as before");
});
test("cards on another machine (#961): its Herdr restarts the other machines' cells, never this one too (two typed the resume line into t6); this computer's cells as before", async (M) => {
  fresh(); fakeKit(); fakeTerm("claude", `ok\nsession {"sessionId":"${SID}"}\ntranscript\n`);
  const RL = M.common.RELAUNCH;
  M.common.noteCards("store", "laptop");
  await M.relaunch.relaunchFromKit([{ address: "t6", tool: "claude", what: "規則" }], "store");
  assert.equal(H.store[RL]?.["store/t6"], undefined);
  assert.deepEqual(await M.relaunch.offerRelaunch([{ address: "store/t6", tool: "claude", name: "t6", what: "規則" }]), { "store/t6": "由 store 的 Herdr 重開" });
  await M.relaunch.relaunchFromKit([{ address: "t3", tool: "claude", what: "規則" }], null);
  assert.equal(H.store[RL].t3.state, "queued");
  M.common.noteCards(null, null);
  await M.relaunch.relaunchFromKit([{ address: "t6", tool: "claude", what: "規則" }], "store");
  assert.equal(H.store[RL]["store/t6"].state, "queued", "the cards are here: this Herdr does it");
});
test("目標數字 (kit api 1.59, kit mod 1.78): on top of 主管早報, a goal a row: its number / its max, short of it with who carries it and its card, not measured said so; an older kit: none", async (M) => {
  fresh(); fakeKit({ api: "1.59" });
  const now = Date.now(), base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "metrics") return { code: 0, stdout: JSON.stringify({ date: "2026-12-07", days: 7, unmeasured: [], metrics: [
      { name: "wait", label: "說在等的行動有 --wait", yes: 50, all: 51, pct: 98, target: 90, ok: true, miss: [], trend: [] }], goals: [
      { key: "merge_to_live_median_min", label: "合併到上線中位數（分）", value: 59.9, max: 30, ok: false, owner: "home/t2", card: 160, at: now - 120000 },
      { key: "main_reruns_today", label: "main CI 重跑（次）", value: 0, max: 1, ok: true, owner: "t6f", card: null, at: now - 120000 },
      { key: "gone", label: "沒量到的", value: null, max: 5, ok: null, owner: "t6f", card: null, at: null }, { label: "" }] }), stderr: "" };
    return base(argv, on);
  };
  assert.deepEqual(M.office.goalsOf({}), []); assert.deepEqual(M.office.goalsOf({ goals: [{ label: "x" }] }), [], "no max: nothing to draw");
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.59", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { home: { v: "home" } };
  const w = view(M, { role: "office", page: "tasks" }); await settle();   // kit mod 1.119: 主管早報 is on 任務, opened from its line
  render(w); H.clicks["kit-office-brief-line"]({}, cx); const out = render(w);
  assert.match(out, /目標數字 · [^\n]+\n合併到上線中位數（分）\n59\.9\n\/ 30 · home\/t2 #160\nmain CI 重跑（次）\n0\n\/ 1\n沒量到的\n沒量到\n\/ 5\n/, "short: who and its card; on target: the max only");
  assert.ok(out.indexOf("目標數字") < out.indexOf("辦公室指標"), "on top");
  await w.close(cx);
});
test("頻道 talk (kit api 1.44): the lead in the page's head, the box asks there (kit channel say), the talk as messages with answers under their question, one not answered waits for the lead, 開成任務 #N opens that card; an older kit: the box hands it to the supervisor with --channel", async (M) => {
  fresh(); fakeKit({ api: "1.44" });
  const now = Date.now(), MIN = 60000, said = [], base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "channel" && a[1] === "show") return { code: 0, stdout: JSON.stringify([
      { id: 1, from: "jay", at: Math.floor((now - 30 * MIN) / 1000), text: "CI 為什麼紅？", reply_to: null, answered: true },
      { id: 2, from: "srv/t7", at: Math.floor((now - 20 * MIN) / 1000), text: "flaky test，已開成任務 #5", reply_to: 1, answered: false },
      { id: 3, from: null, at: Math.floor((now - 5 * MIN) / 1000), text: "那 Windows 呢？", reply_to: null, answered: false },
      { id: 4, from: null, at: Math.floor((now - 4 * MIN) / 1000), text: "srv/t7：我看一下", reply_to: 3, answered: false }]), stderr: "" };
    if (a[0] === "channel" && a[1] === "say") { said.push([on, a]); return { code: 0, stdout: JSON.stringify({ channel: "herdr", id: 4, lead: "srv/t7", sent: true }), stderr: "" }; }
    if (a[0] === "office" && a[1] === "say") { said.push([on, a]); return { code: 0, stdout: JSON.stringify({ id: 9, boss: "boss", tab: "t3", sent: true }), stderr: "" }; }
    return base(argv, on);
  };
  const rows = (api) => ({ done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api, hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([{ id: 5, title: "修 CI", channel: "herdr", state: "doing", agents: [], tabs: ["t7"], since: now, at: now, private: false }]),
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["srv/t7"], configured: true, lead: "srv/t7" }]) }] });
  H.store["kit.machines.v1"] = rows("1.44");
  H.spaces = [{ id: "s2", name: "srv", machine: "srv", tabs: [{ id: "tab2", name: "ci", named: true }] }];
  H.agents = [{ address: "srv/t7", tab: "tab2", space_name: "srv", status: "idle", title: "ci" }];
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office", page: "channel" }); await settle();
  const shows = () => kitCalls("channel").filter((c) => c.argv.includes("show")).map((c) => [c.on, c.argv.slice(c.argv[0] === "sh" ? 4 : 1)]);
  assert.deepEqual(shows(), [["srv", ["channel", "show", "herdr", "--json", "--limit", "50"]]], "read on the machine with the channels");
  assert.equal(w.part.sayPh, "在 #herdr 問一句，ci 會回…");
  let out = render(w);
  assert.match(out, /負責 ci\n成員 1\n/, "kit mod 1.110: the lead and 成員 N in the head; no 對話 head over the talk"); assert.doesNotMatch(out, /對話\n4/);
  assert.ok(!H.ids.includes("kit-office-ch-tasks") && H.ids.indexOf("kit-office-chan-talk") < H.ids.indexOf("kit-office-chan-side"), "kit mod 1.120: wide, the tasks on the right (no 任務 N button)");
  assert.doesNotMatch(out, /正在做…/, "nobody at work: no line");
  H.agents[0].status = "working"; assert.match(render(w), /ci 正在做…/, "under the talk, as 正在輸入: who is at work now (kit mod 1.48)"); H.agents[0].status = "idle";
  // kit mod 1.130 (#295 行動 10): the answers folded under their question in the phone's words; a click shows them
  { const { repliesLine, clockText } = M.office, hm = (ms) => clockText(Math.floor(ms / 1000) * 1000);
    assert.match(out, new RegExp(`CI 為什麼紅？\n↳ 1 則回覆 · ci · 最後 ${hm(now - 20 * MIN)}\n`)); assert.match(out, new RegExp(`↳ 1 則回覆 · ci · 最後 ${hm(now - 4 * MIN)}\n`));
    assert.doesNotMatch(out, /flaky test|我看一下/, "folded: not shown");
    const at = new Date(2026, 11, 13, 9, 5).getTime(), rs = ["a", "b", "a", "c", "d"].map((who, i) => ({ who, at: at + i * MIN }));
    assert.equal(repliesLine(rs, (r) => r.who), "↳ 5 則回覆 · a、b、c · 最後 09:09", "who: the first 3, each once; the last one's clock");
    assert.equal(repliesLine([{ who: "你", at: null }], (r) => r.who), "↳ 1 則回覆 · 你", "no time: no 最後");
    H.clicks["kit-office-replies-1"]({}, cx); H.clicks["kit-office-replies-3"]({}, cx); out = render(w);
    assert.ok(!H.ids.includes("kit-office-replies-1"), "opened: the answers in its place, as on the phone"); }
  assert.ok(out.indexOf("CI 為什麼紅？") < out.indexOf("flaky test") && out.indexOf("flaky test") < out.indexOf("那 Windows 呢？"), "each answer under its question");
  assert.match(out, /jay\n[^\n]+\nCI 為什麼紅？\n/); assert.doesNotMatch(out, /CI 為什麼紅？\n等 ci 回/, "answered");
  // (the text is made before its row here, so its strings come first)
  assert.match(out, /\n#5\n修 CI ›\nflaky test，已開成任務 #5\nc\nci\n20 分鐘前\n/, "kit mod 1.120: the task it names a link over its text");
  assert.match(out, /那 Windows 呢？\n等 ci 回/); assert.match(out, /\n你\n[^\n]+\n那 Windows 呢？/, "no sender: you said it, not ?");
  H.agents[0].status = "working"; assert.match(render(w), /那 Windows 呢？\nci 在跑，等它回/, "the lead at it now (kit mod 1.48)"); H.agents[0].status = "idle";
  H.clicks["kit-office-talk-2"]({}, cx); await settle();
  assert.equal(w.part.taskOpen, "m:srv#5", "開成任務 #5: its card");
  // a line relayed for an agent (no sender, its text starts with its address): that agent's name, not 你 (kit mod 1.48)
  assert.match(out, /\n你\n[^\n]+\n那 Windows 呢？/); assert.match(out, /\nci\n[^\n]+\nsrv\/t7：我看一下/, "a relayed line under its agent's name");
  // kit mod 1.120: the box is under the channel's talk: a card open, it still asks in the channel (對 #5 says on the card)
  assert.equal(w.part.sayPh, "在 #herdr 問一句，ci 會回…");
  w.part.closeCard(cx); assert.equal(w.part.sayPh, "在 #herdr 問一句，ci 會回…");
  // the box asks in the channel, and the talk is read again
  w.part.say.set_value("Windows 也紅"); render(w); H.clicks["kit-office-send-line"]({}, cx); await settle();
  assert.deepEqual(said, [["srv", ["channel", "say", "herdr", "--json", "--", "Windows 也紅"]]]);
  assert.equal(shows().length, 2); assert.doesNotMatch(render(w), /問了 #herdr/, "asked: the talk says it, no second line above (kit mod 1.48)");
  await w.close(cx);
  // an older kit (api 1.43): no lead, no talk, only the tasks; the box goes to the supervisor as a task of this channel
  said.length = 0; H.calls = [];
  H.store["kit.machines.v1"] = rows("1.43");
  const w2 = view(M, { role: "office", page: "channel" }); await settle();
  out = render(w2);
  assert.doesNotMatch(out, /負責：|對話/); assert.match(out, /修 CI/); assert.equal(shows().length, 0);
  assert.equal(w2.part.sayPh, "在 #herdr 說一句（交給主管，開成這個頻道的任務）…");
  w2.part.say.set_value("Windows 也紅"); render(w2); H.clicks["kit-office-send-line"]({}, cx); await settle();
  assert.deepEqual(said, [[null, ["office", "say", "--json", "--channel", "herdr", "--", "Windows 也紅"]]]);
  await w2.close(cx);
});
test("頻道好讀 (kit mod 1.98, #245): kit's 開工 line on one line with 分工 ›; a run of old lines by one folded; a long line clamped with 展開; a card open on the right: only the lines naming it; the card's title cut to 2 lines and a done bar; a quote line once; a gone question in plain words", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), MIN = 60000, HOUR = 60 * MIN, base = H.answer, sec = (ms) => Math.floor(ms / 1000);
  assert.deepEqual(M.machines.startOf("[#qt-app #196] 開工：K 線頁手勢。分工：t2 做前端，t7 做 API"), { n: 196, title: "K 線頁手勢", split: "t2 做前端，t7 做 API" });
  assert.equal(M.machines.startOf("[#qt-app #196] 開工：x。請回自己接哪塊：kit task act 196").split, "請回自己接哪塊：kit task act 196");
  assert.equal(M.machines.startOf("開工了"), null);
  const long = "很長的一段話。".repeat(40), day0 = new Date(now - 24 * HOUR).setHours(0, 0, 0, 0);
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "channel" && a[1] === "show") return { code: 0, stdout: JSON.stringify([
      // (yesterday 01:00–03:00: one day whatever the hour now; now - 20 h and now - 19 h straddled midnight between 19:00 and 20:00)
      { id: 1, from: "t7", at: sec(day0 + 1 * HOUR), text: "[#herdr #3] 開工：舊的一張。分工：t7 全做", reply_to: null },
      { id: 2, from: "t7", at: sec(day0 + 2 * HOUR), text: "[#herdr #4] 開工：又一張。分工：t7 全做", reply_to: null },
      { id: 3, from: "t7", at: sec(day0 + 3 * HOUR), text: "#3 做完了", reply_to: null },
      { id: 4, from: "t7", at: sec(now - 10 * MIN), text: "[#herdr #5] 開工：修 CI 的那個很長很長的標題。分工：t7 查 flaky test，t9 看 Windows 那台為什麼紅", reply_to: null },
      { id: 5, from: null, at: sec(now - 5 * MIN), text: long, reply_to: null },
      { id: 6, from: null, at: sec(now - 4 * MIN), text: "#5 好了嗎？", reply_to: null },
      { id: 7, from: "t7", at: sec(now - 3 * MIN), text: "快了", reply_to: 6 }]), stderr: "" };
    return base(argv, on);
  };
  const title = "修 CI：Windows 那台的 flaky test 一直紅，要找出是哪個測試在搶同一個暫存資料夾，然後修好再請 CI 重跑一次確認";
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([{ id: 5, title, channel: "herdr", state: "doing", agents: [], tabs: ["t7"], since: now, at: now, private: false,
      acts: [{ k: 1, text: "a", done: true }, { k: 2, text: "b", done: true }, { k: 3, text: "c", done: false }] },
      { id: 8, title: "別的", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false }]),
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["ci"], configured: true, lead: "ci", lead_tab: "t7" }]) }] };
  H.spaces = [{ id: "s2", name: "srv", machine: "srv", tabs: [{ id: "tab2", name: "ci", named: true }] }];
  H.agents = [{ address: "srv/t7", tab: "tab2", space_name: "srv", status: "working", title: "ci" }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  const w = view(M, { role: "office", page: "channel" }); await settle();
  let out = render(w);
  // 1. (kit mod 1.110) kit's 開工 lines: one grey line a run, a click opens them with their 分工; older lines not folded
  assert.match(out, /2 則通知：#3 開工：舊的一張、#4 開工：又一張\n›/, "a run of kit's lines: one line");
  assert.match(out, /#5 開工：修 CI 的那個很長很長的標題\n›/, "kit's 開工 line: one line");
  assert.doesNotMatch(out, /t9 看 Windows 那台為什麼紅/, "the 分工 text folded");
  H.clicks["kit-office-notes-4"]({}, cx); out = render(w);
  assert.match(out, /#5 開工：修 CI 的那個很長很長的標題\n分工：t7 查 flaky test，t9 看 Windows 那台為什麼紅/, "opened on click");
  assert.match(out, /#3 做完了/, "a day's line instead of 早先 N 則");
  assert.ok(out.includes(long) && /展開/.test(out), "a long line: clamped, 展開 under it");
  assert.doesNotMatch(out, /的對話|看整個頻道/, "no card open: the whole channel, no head");
  // 5. (kit mod 1.120: the whole channel stays on the left, so it keeps its place) a card open: on the right, under ‹ 回到 #herdr
  w.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows).find((x) => x.id === 5), cx); await settle();
  out = render(w);
  assert.doesNotMatch(out, /的對話|看整個頻道/); assert.match(out, /#3 做完了/); assert.ok(out.includes(long), "the whole channel");
  assert.match(out, /‹ 回到 #herdr\n#5\n/, "the card in the right column under its way back");
  // 6 and 3: the card's head: the title cut (…) with the whole one on click; the done bar
  assert.ok(out.includes("2/3 做完"), "done acts / all");
  const cut = out.split("\n").find((l) => l.endsWith("…") && title.startsWith(l.slice(0, -1))) ?? "", n = (o, x) => o.split("\n").filter((l) => l === x).length;
  assert.ok(cut.endsWith("…") && cut.length < title.length && n(out, cut) === 1, "a long title cut, … at its end");
  assert.ok(!H.ids.includes("kit-office-card-live-srv/t7"), "kit mod 1.119 (#295 誰在做): t7 works, but kit says none of this task's acts is its now: no ring");
  // kit mod 1.264 (#733): the column at its narrowest (340): cut to what two lines hold there, the … still seen
  { const was = w.part.width; w.part.width = 800; const o = render(w), S = M.common.sizes(), k = M.office.titleChars(340, S, 5), short = M.common.clip(title, k);
    assert.ok(k < 34 && k * S.title <= 2 * (340 - 72) && n(o, short) === 1 && short.endsWith("…"), "narrow column: a shorter cut");
    { const v = M.office.titleChars(181, S, 829); assert.ok(v >= 4 && v * S.title <= 2 * (181 - 72 - 4 * S.meta * 0.62), "kit mod 1.265: 700 wide at 150%, still what two lines hold"); }
    assert.equal(M.office.titleChars(900, S, 5), 64, "wide: two whole lines (kit mod 1.274)"); w.part.width = was; render(w); }
  H.clicks["kit-office-card-title"]({}, cx); out = render(w); assert.ok(n(out, cut) === 0 && n(out, title) === 1, "a click shows the whole title (kit mod 1.99: the channel's task list left out while a card is open)");
  assert.equal(M.common.clip("短標題", 34), "短標題");
  H.clicks["kit-office-chan-back"]({}, cx); out = render(w); assert.equal(w.part.taskOpen, null, "‹ 回到 #herdr: closed");
  assert.match(out, /很長的一段話/); assert.ok(H.ids.includes("kit-office-chan-tasks"), "the list again");
  await w.close(cx);
  // 4. an owner's last line (now.last, the same under each of its acts) quoted once, under its first act not done
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : "#334455") });
  const last = { at: now - MIN, who: "t2", text: "477 已經裝好" };
  H.strings = []; M.tasks.cardView(t, 14, { key: "h#3", id: 3 }, { data: { goal: "g", verify: null, meets: [], thread: [], acts: M.machines.actsOf([1, 2, 3].map((k) => ({ k, text: `act ${k}`, agent: "t2", now: { state: "doing", who: "t2", since: now, last } }))) } }, {}, () => {}, now);
  assert.equal(H.strings.filter((s) => s.includes("477 已經裝好")).length, 1, "the same quote once, not under every act");
  assert.match(H.strings.join("\n"), /#1\nact 1\n[^]*「477 已經裝好」\n[^]*#2\nact 2\n/, "under the first act");
  // 2. a question gone (kit's not_found): plain words, not kit's hint to type kit pending
  H.answer = (argv) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1); return a[0] === "pending" ? kitError("not_found", "沒有 gh-rebase-push2 這一項（打 kit pending 看有哪些）") : { code: 0, stdout: "", stderr: "" }; };
  M.agents.answerPending({}, { id: "gh-rebase-push2", host: "srv", from: true }, "好", cx); await settle();
  assert.equal(H.store["kit.agents.msg"].text, "那一題已經不在了（可能已經答過或收掉）");
});
test("卡片當主畫面＋流程圖 (kit mod 1.99, #245): a card open on a channel page is the main area (about 2/3), its talk the right third; narrow: one column with 卡片 / 對話 N 則; the acts as columns by after, the done ones one ✓ node, the 1.97 colors", async (M) => {
  const { levelsOf, flowOf, actsOf, actStepsOf } = M.machines;
  // levels: no after -> 0, in k order; after -> 1 + the highest; one outside the set counts as met; a loop doesn't hang
  const A = (list) => actsOf(list.map(([k, after = [], done = false]) => ({ k, text: `act ${k}`, after, done })));
  assert.deepEqual(levelsOf(A([[3], [1], [2]])), [[1, 2, 3]], "no after: one column, in k order");
  assert.deepEqual(levelsOf(A([[1], [2, [1]]])), [[1], [2]], "a 2-level chain");
  assert.deepEqual(levelsOf(A([[1], [2], [3, [1]], [4, [3]], [5, [2, 4]]])), [[1, 2], [3], [4], [5]], "the highest of what it waits on");
  assert.deepEqual(levelsOf(A([[2, [9]]])), [[2]], "after an act not in the set: level 0");
  assert.deepEqual(levelsOf(A([[1, [2]], [2, [1]]])).flat().sort(), [1, 2], "a loop: cut, both shown");
  // the done ones apart: a todo after a done act starts the chart; label: the first 12 characters
  const now = Date.now(), MIN = 60000;
  const acts = actsOf([
    { k: 1, text: "第一步做完了的那件事情很長很長", done: true, proof: "abc1234 CI 綠" }, { k: 2, text: "也做完", done: true },
    { k: 3, text: "等 CI", after: [1], wait: { kind: "ci", key: "abc", since: now - 5 * MIN, progress: { at: now, result: "running" } } },
    { k: 4, text: "驗收", after: [3], wait: { kind: "ask", key: "acc", since: now } },
    { k: 5, text: "改", after: [], now: { state: "doing", since: now } },
    { k: 6, text: "補", after: [4], wait: { kind: "ci", key: "d", since: now, met: { at: now, result: "fail" } } },
    { k: 7, text: "上線", after: [4, 6] }]);
  const steps = actStepsOf(acts, "行動 #4 等你回答", true, now), flow = flowOf(acts, steps);
  assert.deepEqual(flow.done.cols.map((c) => c.map((s) => s.k)), [[1, 2]]);
  assert.deepEqual(flow.todo.cols.map((c) => c.map((s) => s.k)), [[3, 5], [4], [6], [7]], "by after, the done ones left out");
  assert.equal(flow.done.cols[0][0].label, "第一步做完了的那件事情很長很長"); assert.deepEqual(flow.todo.cols[0][0].after, [], "after a done act: nothing to wait on in the chart");
  assert.deepEqual(flow.todo.cols[3][0].after, [4, 6]);
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const card = () => { H.strings = []; H.clicks = {}; H.colors = {}; H.ids = [];
    M.tasks.cardView(t, 14, { key: "h#9", id: 9 }, { data: { meets: [], thread: [], acts, steps, flow, stuck: "行動 #4 等你回答", stuckYou: true } }, {}, () => {}, now); return H.strings.join("\n"); };
  let out = card();
  assert.match(out, /✓ 2 個做完 ›\n#3\n等 CI\n跑 5 分\n#5\n改\n在做\n→\n!\n#4\n驗收\n等你\n→\n✕\n#6\n補\n沒過\n→\n#7\n上線\n/, "the done ones one node, then the columns left to right");
  assert.equal((out.match(/^→$/gm) ?? []).length, 3, "an arrow between columns, none after the done ones' line");
  assert.ok(!H.ids.includes("kit-task-node-h#9-1"), "done acts folded into the ✓ node");
  const c = (k) => H.colors[`kit-task-node-h#9-${k}-st`].text_color, box = (k) => H.colors[`kit-task-node-h#9-${k}`];
  assert.equal(c(3), "#working", "CI running: yellow"); assert.equal(c(5), "#working", "doing: yellow");
  assert.equal(c(4), "#accent", "on you: the accent, 等你's one color"); assert.equal(c(6), "#ansi1", "CI failed: red");
  assert.deepEqual([3, 4, 5, 6, 7].map((k) => box(k).border_color), [undefined, "#accent", undefined, undefined, undefined], "kit mod 1.250 (#1188): a line round the one on you alone");
  H.clicks["kit-task-flow-done-h#9"]({}, cx); out = card();
  assert.match(out, /✓ 2 個做完 ‹\n✓\n#1\n第一步做完了的那件事情很長很長\n做完\n✓\n#2/, "a click: the done ones as nodes");
  assert.equal(c(1), "#muted", "done: grey, its ✓ green");
  assert.doesNotMatch(out, /證明：/); H.clicks["kit-task-node-h#9-1"]({}, cx); out = card();
  H.clicks["kit-task-flow-done-h#9"]({}, cx); H.clicks["kit-task-node-h#9-1"]({}, cx);
  assert.match(out, /#1\n第一步做完了的那件事情很長很長\n證明：abc1234 CI 綠/, "a node clicked: its row below with its proof");
  // the layout: wide, the card main and the talk a third; narrow, one of them
  assert.deepEqual(M.office.cardSplit(1500), { stacked: false, talk: 500 }); assert.ok(1500 - M.office.cardSplit(1500).talk > 2 * 500 - 1, "the card about 2/3");
  assert.equal(M.office.cardSplit(0).stacked, false, "width not known yet: side by side"); assert.equal(M.office.cardSplit(899).stacked, true);
  assert.equal(M.office.cardSplit(960).talk, 320, "the talk at least 320");
  // (a channel's page: kit mod 1.120's own layout, tested there)
});
test("kit mod 1.274 (#1264, was 1.263's grid): only an order is drawn; acts with none are the list alone, what needs a look first, eight of a long one", (M) => {
  const { actsOf, actStepsOf, flowOf } = M.machines, now = Date.now(), t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const nums = (re) => H.ids.filter((i) => re.test(i)).map((i) => Number(i.split("-").at(-1)));
  const shown = (raw, stuck = null) => { const acts = actsOf(raw), steps = actStepsOf(acts, stuck, Boolean(stuck), now), flow = flowOf(acts, steps, 733);
    H.strings = []; H.clicks = {}; H.ids = [];
    M.tasks.cardView(t, 14, { key: "h#733", id: 733 }, { data: { meets: [], thread: [], acts, steps, flow, stuck, stuckYou: Boolean(stuck) } }, {}, () => {}, now, { plain: true, w: 700 });
    return { flow, out: H.strings.join("\n"), nodes: nums(/^kit-task-node-h#733-\d+$/), rows: nums(/^kit-task-act-h#733-\d+$/) }; };
  const free = (n, from = 1) => Array.from({ length: n }, (_x, i) => ({ k: from + i, text: `事 ${from + i}` }));
  // 13 with no order: no chart; #9 on you, #7 failed, #5 being done come first; eight listed, the rest a press away
  let raw = [{ k: 1, text: "做完", done: true }, ...free(13, 2)];
  Object.assign(raw[4], { now: { state: "doing", since: now } }); Object.assign(raw[6], { wait: { kind: "ci", key: "d", since: now, met: { at: now, result: "fail" } } }); Object.assign(raw[8], { wait: { kind: "ask", key: "q", since: now } });
  let r = shown(raw, "行動 #9 等你回答");
  assert.deepEqual(r.nodes, [], "no order: nothing drawn twice"); assert.deepEqual(r.rows, [9, 7, 5, 2, 3, 4, 6, 8, 1]);
  assert.match(r.out, /行動 還有 13 個/); assert.match(r.out, /還有 5 個還沒做 ›/);
  H.clicks["kit-task-fold-todo:h#733"]({}, cx); r = shown(raw, "行動 #9 等你回答"); assert.equal(r.rows.length, 14, "a press: all of them");
  // ten: all listed
  assert.equal(shown(free(10)).rows.length, 10); assert.ok(!H.clicks["kit-task-fold-todo:h#733"]);
  // an order: the chart has those, how many have none is said; the list has every act once
  r = shown([...free(4), { k: 5, text: "先" }, { k: 6, text: "後", after: [5] }]);
  assert.deepEqual(r.flow.todo.cols.map((c) => c.map((s) => s.k)), [[5], [6]]); assert.deepEqual(r.nodes, [5, 6]); assert.match(r.out, /^→$/m);
  assert.match(r.out, /還有 4 項不分先後，在下面的清單/); assert.deepEqual([...r.rows].sort(), [1, 2, 3, 4, 5, 6]);
  // waits on an act of this card (act:733#1, or #1) are an order too; on another card's, or met: not. Six wait on #1: four drawn
  const on = (key, met = null) => ({ kind: "act", key, since: now, ...(met ? { met } : {}) });
  r = shown([{ k: 1, text: "先" }, ...free(5, 2).map((a) => ({ ...a, wait: on("733#1") })), { k: 7, text: "也等", wait: on("#1") }, { k: 8, text: "別張", wait: on("829#1") }, { k: 9, text: "到了", wait: on("733#1", { at: now, result: "ok" }) }, { k: 10, text: "自己" }]);
  assert.deepEqual(r.flow.todo.cols.map((c) => c.map((s) => s.k)), [[1], [2, 3, 4, 5, 6, 7]]); assert.deepEqual(r.flow.todo.loose.map((s) => s.k), [8, 9, 10]);
  assert.deepEqual(r.nodes, [1, 2, 3, 4, 5]); assert.match(r.out, /^還有 2 項$/m);
  assert.deepEqual(shown(free(2)).nodes, [], "two with no order: the list alone"); assert.deepEqual(shown(free(12).map((a) => ({ ...a, done: true }))).nodes, []); assert.match(H.strings.join("\n"), /行動 都做完了/);
});
test("kit mod 1.274 (#1264): the task's page: what is asked of you first, its pictures over its buttons, one to sign with no solid button; three questions, the rest a press; how it was checked in lines; an act in two lines, whole on a press, its owner once", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) }), long = "把每一台的紀錄都對過一次".repeat(12);
  const ask = (id, what, more = {}) => ({ kind: "owner", id, what, answer: true, choices: ["通過", "要改"], task: 9, ...more }), wanted = [];
  const card = (data = {}, opts = {}) => { H.strings = []; H.clicks = {}; H.colors = {}; H.ids = [];
    M.tasks.cardView(t, 14, { key: "h#9", id: 9, tabs: ["t2"], agents: ["dev"] }, { data: { goal: "看得懂", meets: [], thread: [], acts: [], ...data } }, {}, () => {}, now, { plain: true, w: 700, onAnswer: () => {}, onShots: (p) => wanted.push(p.id), ...opts });
    return H.strings.join("\n"); };
  let out = card({}, { asks: [ask("accept-9", "驗收：新的一頁", { shots: [{ path: "/s/after.png", name: "after.png", at: now }] })] });
  assert.match(out, /^驗收：新的一頁\n[^]*通過\n要改\n[^]*目標\n看得懂\n還沒寫\n邊界條件、驗收方式\n/, "the question, then what the task is for");
  const shot = H.ids.findIndex((i) => i.startsWith("kit-task-ask-shots-h#9-accept-9")), press = H.ids.indexOf("kit-graph-answer-accept-9-0");
  assert.ok(shot >= 0 && shot < press, "its pictures over its buttons (#1097)"); assert.deepEqual(wanted, ["accept-9"], "and asked for");
  assert.equal(H.colors["kit-graph-answer-accept-9-0"].bg, "#solid"); assert.ok(H.ids.indexOf("kit-task-now-h#9") < H.ids.indexOf("kit-task-who-h#9"), "who after");
  // five: three, the rest a press
  const five = { asks: [1, 2, 3, 4, 5].map((n) => ask(`q${n}`, `第 ${n} 題`)) };
  out = card({}, five); assert.match(out, /第 3 題/); assert.doesNotMatch(out, /第 4 題/); assert.match(out, /還有 2 題要你答 ›/);
  H.clicks["kit-task-fold-asks:h#9"]({}, cx); assert.match(card({}, five), /第 5 題[^]*收起/); H.clicks["kit-task-fold-asks:h#9"]({}, cx);
  // how it was checked
  const how = (v) => M.tasks.verifiedParts(M.tasks.verifiedIn({ state: "answered", by: "站長", result: "通過", how: v })).how;
  assert.deepEqual(how("身分：站長；在哪：電腦，Kit 面板；跑了：點開三張；都看過"), [["身分", "站長"], ["在哪", "電腦，Kit 面板"], ["跑了", "點開三張；都看過"]]);
  assert.deepEqual(how("手機走一遍"), [["怎麼驗", "手機走一遍"]]); assert.equal(M.tasks.verifiedParts(null), null);
  // kit mod 1.292 (#1264): kit's own name for the question under the same words goes, anything it adds stays; who checked by name; a done card
  const own = (result, h) => M.tasks.verifiedParts(M.tasks.verifiedIn({ state: "done", result, how: h })).how;
  assert.deepEqual(own("站長驗收通過", "站長驗收通過：accept-9（#9 的驗收題）"), []); assert.deepEqual(own("修好了", "修好了"), []);
  assert.deepEqual(own("修好了", "修好了：CI 全綠 abc1234，手機走一遍"), [["怎麼驗", "修好了：CI 全綠 abc1234，手機走一遍"]], "evidence that starts with the result's words is shown whole");
  // an act: two lines, whole on a press; its owner once, under it on a narrow page
  const acts = M.machines.actsOf([{ k: 1, text: long, agent: "dev", now: { state: "waiting", who: "dev", since: now }, wait: { kind: "time", key: String(Math.floor(now / 1000) + 3600), since: now } }]);
  const mixed = acts.concat(M.machines.actsOf([{ k: 100, text: "核對" }, { k: 1169, text: long, done: true }]));
  for (const w of [700, 400]) {
    H.minWidths = [];
    card({ acts }, { w });
    assert.ok(H.minWidths.includes(Math.ceil(2 * M.common.sizes(14).meta * 0.6) + 4), "#1 does not reserve four digits");
    H.minWidths = [];
    out = card({ acts: mixed }, { w });
    assert.equal(H.minWidths.filter(x => x === 3 * M.common.sizes(14).meta + 4).length, 3, "one column for short, long and done act numbers");
    H.minWidths = null;
    assert.match(out, /#100\n核對/);
    H.clicks["kit-task-num-h#9-1169"]({}, cx); assert.ok(card({ acts: mixed }, { w }).includes("#1169\n" + long));
    H.clicks["kit-task-act-h#9-1169"]({}, cx); assert.ok(!card({ acts: mixed }, { w }).includes(long));
    out = card({ acts }, { w }); assert.ok(!out.includes(long)); assert.match(out, /#1\n把每一台[^\n]*…\n/);
    const row = out.slice(out.indexOf("#1\n把"), out.indexOf("\nd\n")); assert.equal(row.match(/dev/g).length, 1, `${w} wide: its owner once`); assert.match(row, w === 400 ? /…\ndev\n等時間/ : /…\n等時間[^\n]*\ndev/);
    H.clicks["kit-task-act-h#9-1"]({}, cx); assert.ok(card({ acts }, { w }).includes(long)); H.clicks["kit-task-act-h#9-1"]({}, cx);
  }
});
test("正在做，然後呢 (kit mod 1.101, #250): a working cell says what it does and a click shows its terminal, 回到 #N brings the card back; an act quiet for 2 hours greys out; 接著 on top", async (M) => {
  const { actsOf, nowOf, nowText, actStepsOf, stepText, nextOf, tasksOf, flowOf } = M.machines;
  const MIN = 60000, HOUR = 60 * MIN, now = Date.now();
  // 3. 在做 with no move for more than 2 hours: grey 「N 小時沒動靜」 (the node, the act's line, the list's pill)
  assert.deepEqual(nowText(nowOf({ state: "doing", who: "t2", since: now - 5 * HOUR, last: { at: now - 3 * HOUR, who: "t2", text: "x" } }), now), { text: "t2 · 3 小時沒動靜", tone: "stale" });
  assert.equal(nowText(nowOf({ state: "doing", who: "t2", since: now - 5 * HOUR, last: { at: now - HOUR, who: "t2", text: "x" } }), now).tone, "doing", "a word an hour ago: still 在做");
  const acts = actsOf([
    { k: 1, text: "做完的", done: true },
    { k: 2, text: "改字大小", agent: "t2", now: { state: "doing", who: "t2", since: now - 4 * HOUR } },
    { k: 3, text: "等 CI", after: [2], wait: { kind: "ci", key: "abc1234", since: now }, now: { state: "waiting", who: "t2", wait: "ci:abc1234" } }]);
  const steps = actStepsOf(acts, null, false, now);
  assert.deepEqual([steps[1].tone, stepText(steps[1], now)], ["stale", "4 小時沒動靜"]);
  assert.deepEqual(tasksOf([{ id: 9, state: "doing", agents: [], tabs: [], acts: [{ k: 1, done: false, now: { state: "doing", since: Math.floor((now - 3 * HOUR) / 1000) } }] }])[0].pill.tone, "wait", "the pill grey, not 在做's yellow");
  // 4. 接著 / 在等 / 都做完了
  assert.deepEqual(nextOf(acts, now), { text: "接著：#2 t2 改字大小", wait: false }, "the first not done, its after done, not waiting");
  const waits = actsOf([{ k: 1, text: "a", after: [], wait: { kind: "ci", key: "abc1234", since: now } }, { k: 2, text: "b", after: [1] }]);
  assert.deepEqual(nextOf(waits, now), { text: "在等：CI abc1234", wait: true }, "all left wait: what for");
  assert.equal(nextOf(actsOf([{ k: 1, text: "a", done: true }]), now).text, "都做完了，等收尾");
  assert.equal(nextOf([], now), null);
  // 1. the card: 接著 on top; a working cell's line (Herdr's status line, else its last word on the card)
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const thread = [M.machines.lineOf({ at: now - 30 * MIN, kind: "reply", tab: "t2", agent: "dev", text: "在改 sizes()，等一下推 ci" })];
  // (kit mod 1.119: 正在做 only for a cell at one of this card's acts now: #2 is t2's, as showTask's moveOf would say)
  const data = { meets: [], thread, acts: acts.map((a) => (a.k === 2 ? { ...a, move: { k: "moving", c: "t2" } } : a)), steps, flow: flowOf(acts, steps), next: nextOf(acts, now), said: M.tasks.saidBy(thread, acts) };
  const x = { key: "h#9", id: 9, tabs: ["t2", "t7"], host: "home", agents: ["dev"], last: { at: now - 2 * MIN } };
  const card = () => { H.strings = []; H.clicks = {}; H.colors = {}; H.ids = []; M.tasks.cardView(t, 14, x, { data }, {}, () => {}, now, { back: "tabC" }); return H.strings.join("\n"); };
  H.agents = [{ address: "home/t2", status: "working" }]; H.terminals = [{ address: "home/t2", report: { msg: "跑 tests/kit/run.js" } }];
  let out = card();
  assert.match(out, /^接著：#2 t2 改字大小\n/, "接著 first");
  assert.match(out, /\n接的 · 正在做[^\n]*\n(?:格子 ›\n)?跑 tests\/kit\/run\.js/, "what it does now: Herdr's status line");
  assert.equal(H.colors["kit-task-node-h#9-2-st"].text_color, "#dim", "quiet for 4 hours: grey, not yellow"); assert.match(out, /#2\nt2\n改字大小\n4 小時沒動靜/);
  H.terminals = [];
  assert.match(card(), /\n在改 sizes\(\)，等一下推 ci\n/, "no status line: its last word on this card");
  // 2. a click on its face or its line shows its terminal; the card stays open (kit.office.open untouched) and where it was kept
  H.store["kit.office.open"] = { host: "home", id: 9 }; H.runs = [];
  H.clicks["kit-task-doing-h#9-t2"]({}, cx);
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "home/t2" }]], "the line: that cell's terminal");
  card(); H.clicks["kit-task-who-h#9-t2"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["pane.focus", { terminal: "home/t2" }], "the face too");
  assert.deepEqual(H.store["kit.office.open"], { host: "home", id: 9 }, "the open card kept");
  assert.equal(H.store["kit.task.jump"].id, 9); assert.equal(H.store["kit.task.jump"].tab, "tabC"); assert.equal(H.store["kit.task.jump"].to, "home/t2");
  H.runs = []; card(); H.clicks["kit-task-who-h#9-t7"]({}, cx);
  assert.deepEqual([H.runs, H.clipboard.at(-1)], [[], "home/t7"], "not in Herdr's list (another machine not joined): its address copied");
  // 回到 #9 on that terminal's header; a click: the page's tab again, the chip gone
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }, { id: "tabC" }] }];
  H.store["kit.task.jump"] = { to: "t2", host: "home", id: 9, tab: "tabC", at: Date.now() };
  H.panes = [{ pane: "p2", terminal: "t2", tab: "tab1", cwd: "/p", status: "working", program: { agent: false, name: "zsh" } }];
  const head = view(M, { role: "header", pane: "p2", terminal: "t2" });
  assert.match(render(head), /‹ 回到 #9/);
  H.runs = []; H.clicks["kit-back-p2"]({}, cx);
  assert.deepEqual(H.runs, [["tab.select", { id: "tabC" }]], "back to the page the card is open on");
  assert.equal(H.store["kit.task.jump"], null); assert.doesNotMatch(render(head), /回到 #/);
  // that tab closed since: 首頁 with the card open
  H.store["kit.task.jump"] = { to: "t2", host: "home", id: 9, tab: "gone", at: Date.now() }; H.store["kit.office.open"] = null;
  H.layout = { id: "root", children: [{ id: "b", content: { tab: 0 } }] }; H.runs = [];
  M.tasks.backToCard();
  assert.deepEqual([H.store["kit.office.open"].host, H.store["kit.office.open"].id], ["home", 9], "the card asked for again");
  assert.ok(H.runs.some(([n]) => n === "tab.new" || n === "tab.select"), "首頁 shown");
  H.agents = null; H.terminals = null;
});
test("在做 only while its cell is at it (kit mod 1.104, #250, the phone's 0.0.189): moving yellow (turning) only when Herdr says its cell works and it reported on this act in the last 10 minutes; else grey 已接 / 正在忙別的; the acts' cells among 誰在做's faces", async (M) => {
  const { actsOf, moveOf, actStepsOf, actLine, stepText } = M.machines;
  const MIN = 60000, now = Date.now();
  const act = (ago, who = "t2") => actsOf([{ k: 4, text: "改字", agent: "home/t2", now: { state: "doing", who, since: now - 60 * MIN, last: { at: now - ago * MIN, who, text: "CI 跑中" } } }])[0];
  const on = (msg = "") => () => ({ on: true, msg }), off = () => ({ on: false, msg: "" });
  let a = act(5); a.move = moveOf(a, on(), now);
  assert.deepEqual(a.move, { k: "moving", c: "t2" });
  assert.deepEqual(actStepsOf([a], null, false, now).map((s) => [s.tone, s.live]), [["doing", true]], "moving: yellow and turning");
  assert.equal(actLine(a, now).text, "t2 · 在做 · 5 分鐘前回報");
  a.move = moveOf(a, off, now);   // its cell not working
  assert.deepEqual(actLine(a, now), { text: "t2 已接，上次 5 分鐘前回報", tone: "stale", said: null });
  let st = actStepsOf([a], null, false, now)[0];
  assert.deepEqual([st.tone, st.live, stepText(st, now)], ["wait", false, "已接"], "quiet: grey 已接");
  assert.equal(moveOf(a, () => null, now).k, "quiet", "not in Herdr's list: unknown, never made up as moving");
  a = act(30); a.move = moveOf(a, on("改 #171"), now);   // working, but nothing here for 30 minutes
  assert.deepEqual(actLine(a, now), { text: "t2 正在忙別的：改 #171", tone: "stale", said: null });
  assert.equal(stepText(actStepsOf([a], null, false, now)[0], now), "忙別的");
  assert.equal(moveOf(act(180), on(), now), null, "quiet for hours: 1.101's N 小時沒動靜 stays");
  assert.equal(actStepsOf([act(5)], null, false, now)[0].tone, "doing", "not worked out (the list's rows): as before");
  // the card as read (showTask): each act's move from Herdr's word then; owners: the cells of the acts not done
  fresh(); fakeKit(); const base = H.answer;
  const raw = { id: 250, title: "在做", state: "doing", agents: ["dev"], tabs: ["t1"], thread: [], acts: [
    { k: 1, text: "做完的", agent: "t9", done: true },
    { k: 2, text: "改字大小", agent: "home/t2", now: { state: "doing", who: "home/t2", since: now - 60 * MIN, last: { at: now - 3 * MIN, who: "home/t2", text: "推了" } } },
    { k: 3, text: "上線", agent: "t5", after: [2], now: { state: "idle", who: "t5", since: now - 60 * MIN } }] };
  H.answer = (argv, o) => { const q = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    return q[0] === "task" && q[1] === "show" ? { code: 0, stdout: JSON.stringify(raw), stderr: "" } : base(argv, o); };
  const x = { key: "home#250", id: 250, host: "home", tabs: ["t1"], agents: ["dev"] };
  H.agents = [{ address: "home/t1", status: "idle" }, { address: "home/t2", status: "working" }, { address: "home/t5", status: "working" }];
  let d = await M.tasks.showTask(x);
  assert.deepEqual(d.owners, ["home/t2", "t5"], "the acts not done: their cells");
  assert.equal(d.acts[1].move.k, "moving"); assert.equal(d.flow.todo.cols.flat().find((n) => n.k === 2).live, true);
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const card = () => { H.strings = []; H.clicks = {}; H.colors = {}; H.ids = []; M.tasks.cardView(t, 14, x, { data: d }, {}, () => {}, now); return H.strings.join("\n"); };
  let out = card();
  assert.ok(["t1", "home/t2", "t5"].every((c) => H.ids.includes(`kit-task-who-home#250-${c}`)), "a face for the one that took it and for each act's cell");
  assert.match(out, /home\/t2\n正在做 · 手上 1 個/, "the one at its act now: 正在做");
  assert.match(out, /t5\n在忙 · 手上 1 個/, "kit mod 1.119 (#295 誰在做): t5 works, but its act here is idle: not 正在做 on this card");
  assert.equal(H.colors["kit-task-node-home#250-2-st"].text_color, "#working");
  assert.match(out, /home\/t2 · 在做 · 3 分鐘前回報/);
  H.runs = []; H.clicks["kit-task-who-home#250-t5"]({}, cx);
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "home/t5" }]], "a click on an act's cell: its terminal");
  H.agents[1].status = "idle"; d = await M.tasks.showTask(x); out = card();   // read again (every 5 s): its cell stopped
  assert.equal(d.acts[1].move.k, "quiet"); assert.equal(H.colors["kit-task-node-home#250-2-st"].text_color, "#muted", "grey, not yellow");
  assert.match(out, /home\/t2 已接，上次 3 分鐘前回報/); assert.match(out, /#2\nhome\/t2\n改字大小\n已接/); assert.doesNotMatch(out, /home\/t2 · 在做/);
  H.agents[1].status = "working"; raw.acts[1].now.last.at = now - 30 * MIN; H.terminals = [{ address: "home/t2", report: { msg: "  改 #171\n第 3 步 " } }];
  d = await M.tasks.showTask(x); out = card();
  assert.match(out, /home\/t2 正在忙別的：改 #171 第 3 步/, "busy elsewhere: its own status line"); assert.match(out, /#2\nhome\/t2\n改字大小\n忙別的/);
  H.agents = null; H.terminals = null;
});
test("kit pending tied to a task card (kit api 1.29): its #N kept", (M) => {
  assert.equal(M.machines.pendingOf([{ kind: "owner", id: "a", what: "x", task: 7 }])[0].task, 7);
});
test("#839: what each agent waits for or does (kit status's cells, api 1.75); #1456: not in its header", async (M) => {
  const at = new Date(2026, 11, 21, 14, 5).getTime();
  const cells = M.machines.cellsOf([{ cell: "mac/t1", kind: "you", text: "等你回答：換新版好嗎", since: 1, eta: null }, { cell: "mac/t2", kind: "wait", text: "等 CI 跑完：換上（#9）", since: 1, eta: at },
    { cell: "mac/t3", kind: "todo", text: "還沒做：寫說明（#9）", since: 1, eta: null }, { cell: "srv/t1", kind: "wait", text: "等審查：x（#8）", eta: 0 }, { cell: "mac/t4", kind: "you", text: "等你回答：A" }, { cell: "x", kind: "other", text: "" }]);
  assert.equal(cells.length, 5);
  const list = [["t1", "idle"], ["t2", "done"], ["t3", "idle"], ["srv/t1", "idle"], ["t4", "working"], ["t5", "idle"], ["t6", "done"], ["t7", "working"]].map(([address, status]) => ({ address, status }));
  const rows = [{ here: true, machine: null, state: "ok", cells }, { machine: "srv", state: "ok", cells: [] }];
  const waiting = { t6: { why: "要推嗎？" } }, notes = { t4: "改面板；下一步：測" };
  assert.deepEqual(M.agents.cellLines(list, rows, waiting, notes), { t1: { k: "you", text: "等你：換新版好嗎" }, t2: { k: "wait", text: "等 CI 跑完：換上（#9）（預計 14:05）" }, t3: { k: "todo", text: "停著，還沒做：寫說明（#9）" },
    "srv/t1": { k: "wait", text: "等審查：x（#8）" }, t4: { k: "do", text: "在做：改面板；下一步：測", you: true }, t5: { k: "none", text: "沒在等，也沒有要做的事" }, t6: { k: "you", text: "等你：要推嗎？" }, t7: { k: "do", text: "在做：（沒寫進度）" } });
  // an older kit (no cells): nothing made up about a stopped one
  assert.deepEqual(M.agents.cellLines([{ address: "t5", status: "idle" }], [{ here: true, state: "ok", cells: null }]), {});
  // #1456: not in the header (the owner: in the way there); it stays in the Agents list. A shell's header: its folder
  fresh(); fakeKit();
  H.spaces = [{ id: "s1", tabs: [{ id: "tab839" }] }];
  H.panes = [{ pane: "p839", terminal: "t839", tab: "tab839", cwd: "/work/site", status: "idle", program: { agent: true, name: "Claude Code" } }];
  H.store["kit.cell-lines.v1"] = { t839: { k: "do", text: "在做：改面板", you: true } };
  const v = view(M, { role: "header", pane: "p839", terminal: "t839" }); await settle(); await tick();
  assert.doesNotMatch(render(v), /有題等你|在做|\/work\/site/); assert.match(render(v), /Claude Code/);
  H.store[M.common.AGENT_CACHE] = { "|/work/site|t839": { counts: [["規則", 17], ["技能", 3]], agent: "設計格", text: "x", level: "ok" } };
  H.store[M.common.CTX] = { "|/work/site|t839": { pct: 15, used: 151000, window: 1000000, at: Date.now() } };
  const wide = (w) => { H.handlers.on_size_change["kit-head-p839"]({ width: w, height: 30 }, cx); const o = render(v); return [/規則/, /151k\/1M/, /設計格/, /15%/].map((r) => r.test(o)); };
  render(v);
  for (const w of [1400, 600, 250]) assert.deepEqual(wide(w), [true, true, true, true], `${w}: nothing to give way to`);
  H.panes[0].program = null;
  assert.match(render(v), /\/work\/site/, "a shell");
});
test("agents.waiting (for Herdr's own Agents list, app patch 0010): who waits for the owner's OK, and who waits for you too long", async (M) => {
  const MIN = 60000, now = 100 * MIN, { waitingNow } = M.agents;
  const terms = [{ address: "t1", status: "blocked", status_ms: now - 11 * MIN }, { address: "t2", status: "blocked", status_ms: now - MIN }, { address: "t3", status: "done", status_ms: now - 50 * MIN }];
  const pending = [{ kind: "owner", who: "t3", since: now - 2 * MIN, what: "要你同意：裝  v2" }, { kind: "owner", who: null, since: 1 }, { kind: "sign", who: "t9" }, { kind: "owner", who: "srv/t1p", since: now - 51 * MIN }];
  assert.deepEqual(waitingNow(pending, terms, now), { t1: { since: now - 11 * MIN, hot: true, why: "在等你允許或回答它（畫面上的提問）" }, t3: { since: now - 2 * MIN, hot: false, why: "要你同意：裝 v2" }, "srv/t1p": { since: now - 51 * MIN, hot: true, why: "" } },
    "blocked 1 minute: Herdr shows it already; signing has no agent");
  const ws = waitingNow([], [{ address: "t5", status: "done", status_ms: now - 2 * MIN }, { address: "t6", status: "done", status_ms: now - 2 * MIN },
    { address: "t7", status: "done", status_ms: now - 2 * MIN }, { address: "t8", status: "done", status_ms: now - 20 * MIN, report: { msg: "要我推上去嗎？" } }], now,
    { t5: { at: now - 2 * MIN, text: "要推的話跟我說。" }, t6: { at: now - 2 * MIN, text: "做好了。" }, t7: { at: now - 2 * MIN, text: "要推嗎？" } }, { t7: { at: now - MIN, jobs: ["make"] } });
  assert.deepEqual(ws, { t5: { since: now - 2 * MIN, hot: false, why: "要推的話跟我說。" }, t8: { since: now - 20 * MIN, hot: true, why: "要我推上去嗎？" } }, "asking: in Herdr's list too (not while its own work runs)");
  assert.deepEqual(waitingNow([], [{ address: "t5", status: "idle", status_ms: now - MIN }, { address: "t6", status: "idle", status_ms: now - MIN }], now,
    { t5: { at: now - 3 * MIN, text: "要推的話跟我說。" }, t6: { at: now - 3 * MIN, text: "好了" } }), { t5: { since: now - 3 * MIN, hot: false, why: "要推的話跟我說。" } }, "looked at, not answered: still there");
  // the always-running button keeps it current: kit status (each 10 minutes), the agent by its pid, then the shared key
  fresh(); fakeKit();
  H.agents = [ag("srv/t1p", "done")]; H.terminals = [{ address: "srv/t1p", status_ms: Date.now() - 52 * MIN, cwd: "/q" }];
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), rows: [{ key: "m:srv", machine: "srv", state: "ok",
    pending: [{ kind: "owner", id: "k", what: "要你同意：升 kit", since: Date.now() - 51 * MIN, machine: "q", dir: "/q", pid: 4374 }] }] };
  H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stdout: JSON.stringify({ foreground: { pid: 4374 } }), stderr: "" } : null);
  view(M, { role: "agents-toggle" }); await settle();
  for (let i = 0; i < 3; i++) { await tick(); await settle(); }
  assert.equal(H.store["agents.waiting"]?.["srv/t1p"]?.hot, true);
  // a kit pending add between the 10-minute loads: its pending alone asked again within 15 s, nothing else replaced
  fresh(); fakeKit();
  const status = { kit: "0.6.4", api: "1.6", self: { name: "kit", commit: "abcdef1" }, approvals: { serial: 13, used: 13, valid: true }, sources: [],
    pending: [{ kind: "owner", id: "hook", what: "要你同意：更新 hook", since: Date.now() - 2 * MIN, machine: "q", dir: "/q", pid: 4374 }] };
  const plain = H.answer;
  H.answer = (argv, on) => ((argv[0] === "sh" ? argv[4] : argv[1]) === "status" && on === "srv" ? { code: 0, stdout: JSON.stringify(status), stderr: "" } : plain(argv, on));
  H.agents = [ag("srv/t1p", "done")]; H.terminals = [{ address: "srv/t1p", status_ms: Date.now() - 3 * MIN, cwd: "/q" }];
  H.store["kit.machines.v1"] = { done: true, seq: 4, at: Date.now() - 2 * MIN, pendAt: Date.now() - 2 * MIN,
    rows: [{ key: "m:srv", machine: "srv", state: "ok", hasStatus: true, kit: "0.6.3", pending: [] }, { key: "m:off", machine: "off", state: "down", pending: [] }] };
  H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stdout: JSON.stringify({ foreground: { pid: 4374 } }), stderr: "" } : null);
  assert.equal(M.machines.pendingDue(), "all", "two minutes since: every machine due");
  view(M, { role: "agents-toggle" }); await settle();
  for (let i = 0; i < 3; i++) { await tick(); await settle(); }
  const d = H.store["kit.machines.v1"];
  assert.deepEqual(d.rows[0].pending.map((p) => p.id), ["hook"], "the new one is there");
  assert.equal(d.rows[0].kit, "0.6.3", "the rest of the row stays as the 10-minute load had it");
  assert.equal(d.seq, 4, "not a full load");
  assert.equal(kitCalls("status").filter((c) => c.on === "off").length, 0, "a machine that is down is not asked");
  assert.equal(H.store["agents.waiting"]?.["srv/t1p"]?.hot, false, "Herdr's Agents list has it (orange: 2 minutes)");
  assert.equal(M.machines.pendingDue(), null, "asked just now: not yet");
  // this computer's every 5 s, between the 15-second rounds: only it is asked
  H.store["kit.machines.v1"] = { ...H.store["kit.machines.v1"], pendAt: Date.now() - 8000, pendHereAt: Date.now() - 8000,
    rows: [{ key: "here", here: true, machine: null, state: "ok", hasStatus: true, pending: [] }, ...H.store["kit.machines.v1"].rows] };
  assert.equal(M.machines.pendingDue(), "here");
  H.calls = [];
  M.machines.refreshPending(cx, "here"); await settle();
  assert.deepEqual(kitCalls("status").map((c) => c.on), [null], "this computer only");
  assert.equal(M.machines.pendingDue(), null);
  // you look at one (focus) or it starts: within one 400 ms round, a key every mod re-renders on, and Herdr's list
  fresh(); fakeKit();
  H.agents = [ag("t1", "blocked")]; H.terminals = [{ address: "t1", status: "blocked", status_ms: Date.now() - 11 * MIN }];
  const tg = view(M, { role: "agents-toggle" }); await settle();
  const fast = timers.filter((f) => f.ms === 400);
  for (const f of fast) f(cx); await settle();
  assert.ok(H.store["agents.waiting"]?.t1, "waiting too long: in Herdr's list");
  const before = H.store["kit.agents.sig"];
  H.agents = [ag("t1", "working", { focused: true })]; H.terminals = [{ address: "t1", status: "working", status_ms: Date.now() }];
  render(tg);   // Herdr draws the button again: its list changed (kit mod 1.130: the tick looks after a draw)
  for (const f of fast) f(cx); await settle();
  assert.notEqual(H.store["kit.agents.sig"], before, "changed: said at once");
  assert.equal(H.store["agents.waiting"]?.t1, undefined, "answered: off Herdr's list at once, not 5 s later");
});
test("said.js: what an agent said when it stopped (the reply hook's said file), whether it asks you, read while you look at it or once it is idle", async (M) => {
  const { parseSaid, saidNow, asks } = M.said;
  const MIN = 60000, now = 100 * MIN;
  assert.equal(parseSaid("{bad"), null);
  assert.equal(parseSaid(JSON.stringify({ at: 5, text: "  " })), null, "nothing said");
  assert.deepEqual(parseSaid(JSON.stringify({ at: 5, text: "a\n b" })), { at: 5, text: "a b" });
  assert.equal([...parseSaid(JSON.stringify({ at: 5, text: "字".repeat(300) })).text].length, 200, "kept short");
  const said = { t5: { at: now - 45 * MIN + 2000, text: "srv root 要不要升到 0.6.3？" }, t6: { at: now - 3 * 3600000, text: "old words" } };
  assert.equal(saidNow(said, "t6", now - 45 * MIN), "", "said before this stop (no hook there): nothing");
  // asking without a question mark
  assert.deepEqual(["要推的話跟我說。", "要更新就回我「更新」。", "這樣可以嗎", "要不要先跑測試", "做好了。", "測試都過了，已推上去。"].map(asks), [true, true, true, true, false, false]);
  assert.deepEqual(["顏色和 skill 那兩件，之後想改再跟我說。", "有需要隨時告訴我。", "有問題再回我", "做好了。之後想改再跟我說。要推嗎？", "這樣可以嗎。之後再說。"].map(asks),
    [false, false, false, true, true], "a closing offer (later, any time, 再…) is not a question; a sentence that asks still is");
  assert.deepEqual(["接下來就是等機器到貨。到了跟我說，我帶你做開箱。", "你那邊裝好跟我說", "機器到了嗎？"].map(asks), [false, false, true],
    "tell me when it has happened: nothing to answer now");
  // its words are read while you look at it, and once it is idle (looked at): they may ask you; working: not read
  fresh();
  M.said.saidTick([ag("t3", "idle", { focused: true }), ag("t4", "done", { focused: true }), ag("t5", "working")],
    [{ address: "t3", status_ms: 7 }, { address: "t4", status_ms: 8 }, { address: "t5", status_ms: 9 }], cx);
  await settle();   // (kit mod 1.113: asked, marked in the module; nothing written until something was read)
  assert.deepEqual(H.reads.map(([p]) => p.split("/").slice(-2).join("/")).filter((p) => p.startsWith("said/")).sort(), ["said/t3", "said/t4"]);
});
test("kit mod 1.207 (#891): what the tick reads on a machine goes in one program: 6 agents there and a sub-agent of each are 2 programs (the lists, then the transcripts), again only once 15 s passed; one that can't run: nothing lost", async (M) => {
  if (process.platform === "win32") return;   // the script is run for real (sh)
  fresh();
  const now = Date.now(), dir = realpathSync(mkdtempSync(join(tmpdir(), "kit-reads-"))), ids = [1, 2, 3, 4, 5, 6];
  for (const d of ["subagents", ".cache/nvim-jay/subs"]) mkdirSync(join(dir, d), { recursive: true });
  const step = (text) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: text } }] } });
  for (const i of ids) {
    const path = join(dir, "subagents", `agent-${i}.jsonl`);
    writeFileSync(path, `${step("old")}\n@@kit-meta@@\n${step(`run ${i}`)}\n`);
    writeFileSync(join(dir, ".cache/nvim-jay/subs", `t${i}`), JSON.stringify({ at: now, list: [{ id: `s${i}`, type: "t", desc: "d", start: now, path }] }));
  }
  let fail = false;
  H.answer = (argv, on) => {
    if (argv[0] !== "sh" || on !== "srv") return { code: 0, stdout: "", stderr: "" };
    if (fail) return new Error("srv is away");
    const r = spawnSync("sh", argv.slice(1), { encoding: "utf8", env: { ...process.env, HOME: dir } });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const ags = ids.map((i) => ag(`srv/t${i}`, "working")), terms = ids.map((i) => ({ address: `srv/t${i}`, status_ms: now - 1000 }));
  const ran = () => H.calls.filter((c) => c.argv[0] === "sh").length, tick = async () => { M.said.saidTick(ags, terms, cx); await settle(); };
  M.said.clearBook(); H.calls = [];
  await tick(); assert.equal(ran(), 1, "the six lists: one program");
  assert.deepEqual(Object.keys(H.store["kit.subs.v1"]).sort(), ids.map((i) => `srv/t${i}`));
  await tick(); assert.equal(ran(), 2, "the six transcripts: one more");
  assert.deepEqual(ids.map((i) => H.store["kit.steps.v1"][`srv/t${i}|s${i}`]?.text ?? null), ids.map((i) => `Bash：run ${i}`), "each its own, the newest step");
  skew += 15000; fail = true; H.calls = []; await tick();
  assert.ok(ran() >= 1 && ran() <= 2, "15 s on: asked again, together"); assert.equal(H.store["kit.steps.v1"]["srv/t3|s3"].text, "Bash：run 3", "it can't run: what was read stays");
  skew = 0; rmSync(dir, { recursive: true, force: true });
});
test("said.js: omp's and Codex's sub-agents and last words, read from their own files (no hook): parsed, and Codex's script run for real", async (M) => {
  const { parseOwnSubs, saidOf, lastStep, ompDesc, ownKind, CODEX_SH } = M.said;
  const now = Date.parse("2026-11-14T12:40:00Z");
  const j = (o) => JSON.stringify(o);
  // omp: one running (its tail), one done; the main session's tail says what it said
  const ompTask = "Complete assignment thoroughly:\n\n# Target\nShell only.\n\n# Change\n- 在 shell 執行：sleep 60\n\n# Acceptance\nReport it.";
  const ompOut = [
    "", `@@kit-sub@@\tRulingAnglerfish\t${(now - 20000) / 1000}\t0`, `"timestamp":"2026-11-14T12:39:24.358Z`, `"task":"${JSON.stringify(ompTask).slice(1, -1)}`, `"agent":"task`,
    "@@kit-tail@@", `{"cut line`, j({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "bash", arguments: { command: "sleep 60 && echo hi" } }] } }),
    `@@kit-sub@@\tOldWhale\t${(now - 60000) / 1000}\t1`, `"timestamp":"2026-11-14T12:30:00.000Z`, `"task":"Fix the build`, `"agent":"task`,
    `@@kit-sub@@\tAncient\t${(now - 40 * 60000) / 1000}\t1`, `"task":"long ago`,
    "@@kit-said@@", j({ type: "message", message: { role: "assistant", content: [{ type: "text", text: "做好了。\n\n要我也**更新文件**嗎？\n- 好" }] } }),
  ].join("\n");
  const o = parseOwnSubs(ompOut, "omp", now);
  assert.deepEqual(o.list.map((x) => [x.id, x.type, x.desc, x.done]), [["RulingAnglerfish", "task", "在 shell 執行：sleep 60", false], ["OldWhale", "task", "Fix the build", true]], "newest first; done over 30 min ago left out");
  assert.equal(o.list[0].start, Date.parse("2026-11-14T12:39:24.358Z"));
  assert.deepEqual(o.steps, { RulingAnglerfish: "bash：sleep 60 && echo hi" }, "the running one's step");
  assert.equal(o.said, "要我也更新文件嗎？", "the last line that asks, marks gone");
  assert.equal(o.list[0].path, "", "no path: the Claude Code step reader leaves it alone");
  // Codex: only the sub-agents (and theirs) of the agent's own thread; done from task_complete / turn_aborted
  const sub = (id, parent, path, nick, tail, mt) => [`@@kit-sub@@\trollout-${id}.jsonl\t${mt / 1000}\t`, `"timestamp":"2026-11-14T12:35:54.575Z`, `"id":"${id}`, `"parent_thread_id":"${parent}`, `"agent_nickname":"${nick}`, `"agent_path":"${path}`, "@@kit-tail@@", tail].join("\n");
  const started = j({ type: "event_msg", payload: { type: "task_started" } }), complete = j({ type: "event_msg", payload: { type: "task_complete", last_agent_message: "hi" } });
  const call = j({ type: "response_item", payload: { type: "custom_tool_call", name: "exec", input: 'const r = await tools.exec_command({cmd:"sleep 60 && echo \\"hi\\"", yield_time_ms:30000});' } });
  const cxOut = ["", "@@kit-root@@\tROOT",
    sub("S1", "ROOT", "/main/run_sleep", "Godel", [started, call].join("\n"), now - 5000),
    sub("S2", "S1", "/main/run_sleep/inner_check", "Ada", [started, complete].join("\n"), now - 3000),
    sub("X1", "OTHER", "/main/not_mine", "Boyle", started, now - 1000),
    sub("S3", "ROOT", "/main/stopped", "Curie", [started, j({ type: "event_msg", payload: { type: "turn_aborted" } })].join("\n"), now - 9000),
    "@@kit-said@@", [j({ type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "還在想" }] } }),
      j({ type: "event_msg", payload: { type: "task_complete", last_agent_message: "子 agent 回報的輸出是：hi。" } })].join("\n"),
  ].join("\n");
  const c = parseOwnSubs(cxOut, "codex", now);
  assert.deepEqual(c.list.map((x) => [x.id, x.type, x.desc, x.done]).sort(), [["S1", "Godel", "run sleep", false], ["S2", "Ada", "inner check", true], ["S3", "Curie", "stopped", true]], "another thread's sub-agent left out; a sub-agent's own one kept");
  assert.deepEqual(c.steps, { S1: 'exec：sleep 60 && echo "hi"' }, "Codex's code mode: the command inside");
  assert.equal(c.said, "子 agent 回報的輸出是：hi。");
  assert.deepEqual(parseOwnSubs("", "codex", now), { at: now, list: [], steps: {}, said: "", jobs: [] }, "nothing there");
  assert.deepEqual(parseOwnSubs("@@kit-sub@@\tx", "omp", now).list, [], "a block cut short: nothing made up");
  // Codex's function calls; Claude Code's steps as before
  assert.equal(lastStep(j({ type: "response_item", payload: { type: "function_call", name: "exec_command", arguments: j({ cmd: "ls -la" }) } })), "exec_command：ls -la");
  assert.equal(lastStep(j({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "src/a.rs" } }] } })), "Read：src/a.rs");
  assert.equal(saidOf(j({ type: "assistant", message: { content: [{ type: "text", text: "1. 第一\n| 表 | 格 |\n最後一行" }] } })), "最後一行", "no question: the last line; table rows skipped");
  assert.equal(ompDesc("# Goal\n\nmake it fast"), "make it fast");
  assert.equal(ompDesc("just do it\nmore"), "just do it");
  assert.deepEqual([ownKind({ app: "omp" }), ownKind({ app: "codex" }), ownKind({ app: "claude-code" }), ownKind({ program: { key: "codex" } }), ownKind({})], ["omp", "codex", null, "codex", null]);
  // CODEX_SH for real: this process holds a root rollout open; a sub-agent's rollout sits in the same day's folder
  if (process.platform === "win32") return;   // CODEX_SH runs on Mac/Linux machines only; Windows itself uses OWN_PS
  const lsof = spawnSync("sh", ["-c", "command -v lsof || ls /proc/self/fd"], { encoding: "utf8" });
  if (lsof.status !== 0) return;
  const { openSync, closeSync } = await import("node:fs");
  const base = mkdtempSync(join(tmpdir(), "kit-codex-")), day = join(base, "sessions", "2026", "11", "14");
  mkdirSync(day, { recursive: true });
  const meta = (id, parent) => j({ timestamp: "2026-11-14T12:35:54.575Z", type: "session_meta", payload: { id, ...(parent ? { parent_thread_id: parent } : {}), agent_nickname: "Godel", agent_path: "/main/run_sleep", base_instructions: "x".repeat(5000) } });
  const rootFile = join(day, "rollout-2026-11-14T20-35-42-ROOT.jsonl");
  writeFileSync(rootFile, [meta("ROOT"), complete].join("\n") + "\n");
  writeFileSync(join(day, "rollout-2026-11-14T20-35-54-S1.jsonl"), [meta("S1", "ROOT"), started, call].join("\n") + "\n");
  writeFileSync(join(day, "rollout-2026-11-14T20-36-00-X1.jsonl"), [meta("X1", "OTHER"), started].join("\n") + "\n");
  const fd = openSync(rootFile, "r");
  try {
    const r = spawnSync("sh", ["-c", CODEX_SH, "sh", String(process.pid)], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "", "no complaints from sh, grep, find");
    const got = parseOwnSubs(r.stdout, "codex", Date.now());
    assert.deepEqual(got.list.map((x) => [x.id, x.type, x.desc, x.done]), [["S1", "Godel", "run sleep", false]]);
    assert.equal(got.steps.S1, 'exec：sleep 60 && echo "hi"');
    assert.equal(got.said, "hi");
  } finally { closeSync(fd); rmSync(base, { recursive: true, force: true }); }
  // a process holding no rollout: nothing, quietly
  const none = spawnSync("sh", ["-c", CODEX_SH, "sh", "1"], { encoding: "utf8" });
  assert.deepEqual([none.status, parseOwnSubs(none.stdout, "codex").list], [0, []]);
});
test("said.js: omp's and Codex's own background work: omp's bash jobs from its session file, Codex's background terminals from ps; Windows through PowerShell", async (M) => {
  const { ompJobs, bgJobs, parseOwnSubs, OMP_JOBS, ownPs, busyOf } = M.said;
  const j = (o) => JSON.stringify(o);
  const now = Date.parse("2026-11-14T18:18:20Z"), L = (...f) => f.join("\t");
  // started, not ended since, not killed, not past the deadline (+1 minute); 600 s by default; 0: none, then 6 hours
  const lines = [
    L("start", "bg_0", "running", "bash", "2026-11-14T13:00:00.000Z", "0", '"command":"npm run dev'),
    L("start", "bg_1", "running", "bash", "2026-11-14T18:17:19.987Z", "300", String.raw`"command":"sleep 240; echo \"done\"\nmore`),
    L("start", "bg_2", "running", "bash", "2026-11-14T18:17:20.000Z", "", '"command":"npm test'), L("end", "bg_2", "completed"),
    L("start", "bg_3", "running", "bash", "2026-11-14T18:10:00.000Z", "60", '"command":"too old'),
    L("start", "Scan", "running", "task", "2026-11-14T18:17:00.000Z", "", ""),
    L("start", "bg_4", "running", "bash", "2026-11-14T18:17:30.000Z", "600", '"command":"cancelled'), L("kill", "bg_4"),
    L("start", "bg_5", "running", "bash", "2026-11-14T18:17:40.000Z", "600", '"command":"long one, cut \\'), L("end", "bg_5", "running"),
  ].join("\n");
  assert.deepEqual(ompJobs(lines, now), ["long one, cut", 'sleep 240; echo "done"', "npm run dev"], "newest first; a wait's snapshot saying running keeps it");
  assert.deepEqual(ompJobs(lines, now + 7 * 3600000), [], "after 6 hours even one without a deadline counts as gone");
  assert.deepEqual(ompJobs(L("start", "bg_9", "running", "bash", "", "", ""), now), ["bg_9"], "no command: its id");
  // the session file's records (omp 18.18), read by OMP_JOBS for real (grep, awk)
  const base = mkdtempSync(join(tmpdir(), "kit-omp-")), sess = join(base, "s.jsonl");
  const call = (id, cmd, ts) => j({ type: "custom", customType: "tool_execution_start", data: { toolCallId: id, toolName: "bash", startedAt: ts, args: { command: cmd }, intent: "x" }, id: "e1", timestamp: ts });
  const result = (id, job, ts, extra = {}) => j({ type: "message", id: "m1", parentId: "e1", timestamp: ts, runtime: { version: "18.18.6" },
    message: { role: "toolResult", toolCallId: id, toolName: "bash", content: [{ type: "text", text: `Backgrounded as job ${job}` }], details: { async: { state: "running", jobId: job, type: "bash" }, ...extra }, isError: false, timestamp: 1 } });
  const delivered = (job) => j({ type: "custom_message", customType: "async-result", content: `<system-notice>\nBackground job ${job} (x) has completed.\n"jobId":"bg_1"\n</system-notice>`, display: true,
    details: { meta: { source: { type: "report", value: "background job delivery" } }, jobs: [{ jobId: job, type: "bash", status: "completed", label: "x", durationMs: 1 }] }, timestamp: "2026-11-14T18:18:00.000Z" });
  writeFileSync(sess, [j({ type: "session", version: 3, id: "S", timestamp: "2026-11-14T18:17:06.167Z", cwd: "/w" }),
    call("toolu_A", "sleep 240; echo 'done'", "2026-11-14T18:17:19.985Z"), result("toolu_A", "bg_1", "2026-11-14T18:17:19.987Z", { timeoutSeconds: 300 }),
    call("toolu_B", "npm test", "2026-11-14T18:17:21.000Z"), result("toolu_B", "bg_2", "2026-11-14T18:17:21.001Z"), delivered("bg_2"),
    j({ type: "message", message: { role: "assistant", content: [{ type: "text", text: 'about "async":{"state":"running" in words' }] } })].join("\n") + "\n");
  try {
    if (process.platform !== "win32") {   // OMP_JOBS runs on Mac/Linux machines only; Windows itself uses OWN_PS
      const r = spawnSync("sh", ["-c", `s="$1"\n${OMP_JOBS}`, "sh", sess], { encoding: "utf8" });
      assert.equal(r.stderr, "", "no complaints from grep, awk");
      assert.deepEqual(ompJobs(r.stdout, now), ["sleep 240; echo 'done'"], r.stdout);
    }
  } finally { rmSync(base, { recursive: true, force: true }); }
  // OMP_SH's output with a jobs part: the jobs, and the sub-agents and words as before
  const out = ["", `@@kit-sub@@\tW\t${(now - 1000) / 1000}\t0`, `"task":"x`, "@@kit-tail@@", "tail",
    "@@kit-jobs@@", L("start", "bg_1", "running", "bash", new Date(Date.now() - 1000).toISOString(), "300", '"command":"sleep 240'),
    "@@kit-said@@", j({ type: "message", message: { role: "assistant", content: [{ type: "text", text: "started" }] } })].join("\n");
  const o = parseOwnSubs(out, "omp", now);
  assert.deepEqual([o.jobs, o.list.map((x) => x.id), o.said], [["sleep 240"], ["W"], "started"]);
  assert.deepEqual(parseOwnSubs(out.replace(/\n/g, "\r\n"), "omp", now).jobs, ["sleep 240"], "PowerShell's line ends too");
  assert.deepEqual(parseOwnSubs(out, "codex", now).jobs, [], "Codex's come from ps");
  const short = parseOwnSubs(`\n@@kit-sub@@\tW\t${now / 1000}\t1\n"task":"# Goal\\n修好測試\n"agent":"ta\\u00`, "omp", now).list[0];
  assert.deepEqual([short.desc, short.type], ["修好測試", "ta"], "a short value isn't cut after its last escape; an escape cut in half is");
  // Codex's background terminals: <shell> -lc <command> under its process (as ps showed for Codex 0.167), maybe in its sandbox
  const ps = ["  54461 /bin/zsh -lc sleep 300; echo done", "  54461 /opt/homebrew/Caskroom/codex/0.167.0/bin/codex-code-mode-host",
    "  54461 /opt/homebrew/bin/python3 /Users/amy/tools/kit_ping_mcp.py", "  54461 /usr/bin/sandbox-exec -p (version 1)", "  54461 /bin/bash -c not-codex",
    "  999 /bin/zsh -lc another's"].join("\n");
  assert.deepEqual(bgJobs(ps, 54461, "codex"), ["sleep 300; echo done", "shell"]);
  assert.deepEqual(bgJobs(ps, 54461), [], "Claude Code's rule: only shells sourcing its shell-snapshots");
  // the panel: omp's jobs come with its sub-agents (no ps for it); Codex is asked with ps
  fresh();
  const omp = ag("t7", "done", { app: "omp", program: { key: "omp" } }), cx_ = ag("t8", "done", { app: "codex", program: { key: "codex" } });
  H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stdout: j({ foreground: { pid: a[1] === "t7" ? 77 : 88, cwd: "C:\\Users\\amy\\proj" } }), stderr: "" } : null);
  H.answer = (argv) => (argv[0] === "sh" && /terminal-sessions/.test(argv[2]) ? { code: 0, stdout: out, stderr: "" }
    : argv[0] === "sh" && argv[5] === "kids" ? { code: 0, stdout: `  88 /bin/zsh -lc pytest -x\n\n@@${argv[4]}@@\n`, stderr: "" } : { code: 0, stdout: "", stderr: "" });
  const terms = [{ address: "t7", status_ms: now - 60000 }, { address: "t8", status_ms: now - 60000 }];
  M.said.saidTick([omp, cx_], terms, cx);
  await settle();
  assert.deepEqual(H.calls.filter((c) => c.argv[5] === "kids").map((c) => c.argv.slice(5)), [["kids", "88"]], "no ps for omp");
  const bg = H.store["kit.bg.v1"];
  assert.deepEqual([bg.t7.jobs, bg.t8.jobs], [["sleep 240"], ["pytest -x"]]);
  assert.deepEqual(Object.keys(busyOf([omp, cx_], terms.map((t) => ({ ...t, status_ms: 1 })), { t7: { at: 2, jobs: ["sleep 240"] }, t8: bg.t8 }, {}, now)).sort(), ["t7", "t8"]);
  // Windows itself: no sh; PowerShell finds the agent by its folder
  fresh();
  H.window = { platform: "windows" }; H.home = "C:\\Users\\amy";
  H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stdout: j({ foreground: { pid: 77, cwd: "C:\\Users\\amy\\it's" } }), stderr: "" } : null);
  H.answer = (argv) => (argv[0] === "powershell" ? { code: 0, stdout: out, stderr: "" } : new Error("cannot start sh"));
  M.said.saidTick([omp], [terms[0]], cx);
  await settle();
  H.home = "/Users/amy";
  const pc = H.calls.find((c) => c.argv[0] === "powershell");
  assert.ok(pc && !H.calls.some((c) => c.argv[0] === "sh"), "PowerShell, not sh");
  assert.deepEqual(pc.argv.slice(1, 4), ["-NoProfile", "-NonInteractive", "-Command"]);
  assert.match(pc.argv[4], /\$H = 'C:\\Users\\amy'; \$C = 'C:\\Users\\amy\\it''s'; \$K = 'omp'/, "values single-quoted, ' doubled");
  assert.deepEqual([H.store["kit.subs.v1"].t7.list.map((x) => x.id), H.store["kit.bg.v1"].t7.jobs, H.store["kit.said.v1"].t7.text], [["W"], ["sleep 240"], "started"]);
  assert.equal(ownPs("omp", "C:\\x", "C:\\a\nb"), null, "a newline can't be quoted: not run");
  // no PowerShell 7-only syntax: Windows has 5.1
  const script = ownPs("codex", "h", "c");
  assert.doesNotMatch(script.replace(/'[^']*'/g, "''"), /\?\?|\?\.|\s&&\s|\s\|\|\s|`/, "5.1 syntax only, no backtick");
  // the script for real, where PowerShell is (pwsh on a Mac or Linux, powershell on Windows): omp by its folder
  // (-<under home>), Codex by its rollout's cwd
  // on Windows the one kit runs: Windows PowerShell 5.1
  const pwsh = (process.platform === "win32" ? ["powershell"] : ["pwsh", "powershell"]).find((p) => spawnSync(p, ["-NoProfile", "-Command", "1"], { encoding: "utf8" }).status === 0);
  if (!pwsh) { console.log("      (PowerShell not found: OWN_PS not run for real)"); return; }
  const top = realpathSync(mkdtempSync(join(tmpdir(), "kit-ps-"))), home = join(top, "home"), cwd = join(home, "proj");
  try {
    const od = join(home, ".omp", "agent", "sessions", "-proj"), sid = "2026-11-14T18-17-06-167Z_S", subd = join(od, sid);
    mkdirSync(subd, { recursive: true });
    writeFileSync(join(od, `${sid}.jsonl`), [j({ type: "title", v: 1, title: "" }), j({ type: "session", version: 3, id: "S", timestamp: "2026-11-14T18:17:06.167Z", cwd: "/elsewhere" }),
      call("toolu_A", "sleep 240", "2026-11-14T18:17:19.985Z"), result("toolu_A", "bg_1", new Date(Date.now() - 1000).toISOString(), { timeoutSeconds: 300 }),
      j({ type: "message", message: { role: "assistant", content: [{ type: "text", text: "等一下，背景在跑。\n要我先推嗎？" }] } })].join("\n") + "\n");
    writeFileSync(join(subd, "Whale.jsonl"), [j({ type: "session", version: 3, id: "W", timestamp: "2026-11-14T18:17:30.000Z", cwd }),
      j({ type: "session_init", task: "# Goal\n修好測試", agent: "task" }), j({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "bash", arguments: { command: "npm test" } }] } })].join("\n") + "\n");
    const run = (kind) => {
      const r = spawnSync(pwsh, ["-NoProfile", "-NonInteractive", "-Command", ownPs(kind, home, cwd)], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return parseOwnSubs(r.stdout, kind);
    };
    const po = run("omp");
    assert.deepEqual([po.list.map((x) => [x.id, x.type, x.desc, x.done]), po.steps, po.jobs, po.said], [[["Whale", "task", "修好測試", false]], { Whale: "bash：npm test" }, ["sleep 240"], "要我先推嗎？"]);
    const day = join(home, ".codex", "sessions", "2026", "11", "14");
    mkdirSync(day, { recursive: true });
    const meta = (id, parent, dir) => j({ timestamp: "2026-11-14T12:35:54.575Z", type: "session_meta", payload: { id, ...(parent ? { parent_thread_id: parent } : {}), cwd: dir, agent_nickname: "Godel", agent_path: "/main/run_sleep", base_instructions: "x".repeat(5000) } });
    const started = j({ type: "event_msg", payload: { type: "task_started" } });
    writeFileSync(join(day, "rollout-2026-11-14T20-35-40-OTHER.jsonl"), meta("OTHER", null, join(home, "other")) + "\n");
    writeFileSync(join(day, "rollout-2026-11-14T20-35-42-ROOT.jsonl"), [meta("ROOT", null, cwd), j({ type: "event_msg", payload: { type: "task_complete", last_agent_message: "子 agent 還在跑。" } })].join("\n") + "\n");
    writeFileSync(join(day, "rollout-2026-11-14T20-35-54-S1.jsonl"), [meta("S1", "ROOT", cwd), started].join("\n") + "\n");
    writeFileSync(join(day, "rollout-2026-11-14T20-36-00-X1.jsonl"), [meta("X1", "OTHER", cwd), started].join("\n") + "\n");
    const pc2 = run("codex");
    assert.deepEqual([pc2.list.map((x) => [x.id, x.type, x.desc, x.done]), pc2.said], [[["S1", "Godel", "run sleep", false]], "子 agent 還在跑。"]);
    const none = spawnSync(pwsh, ["-NoProfile", "-NonInteractive", "-Command", ownPs("codex", home, join(home, "nowhere"))], { encoding: "utf8" });
    assert.deepEqual([none.status, none.stdout], [0, ""], "no agent's files there: nothing, quietly");
  } finally { rmSync(top, { recursive: true, force: true }); }
});
test("said.js: an agent's own sub-agents (the reply hook's subs file) and each one's latest step", (M) => {
  const { parseSubs, subsNow } = M.said;
  const MIN = 60000, now = 100 * MIN;
  assert.equal(parseSubs("{bad"), null);
  assert.equal(parseSubs(JSON.stringify({ at: 0, list: [] })), null);
  const file = parseSubs(JSON.stringify({ at: now - MIN, list: [{ id: "a1", type: "Explore", desc: "find  the parser", done: false, start: now - 2 * MIN, last: now - MIN },
    { id: "a2", type: "general-purpose", desc: "review", done: true, start: now - 9 * MIN, last: now - 3 * MIN }, { desc: "no id" }, "x"] }));
  assert.deepEqual(file.list.map((x) => [x.id, x.desc, x.done]), [["a1", "find the parser", false], ["a2", "review", true]]);
  const all = { t1: file, t2: { ...file, at: now - 40 * MIN } };
  assert.equal(subsNow(all, "t2", now).length, 0, "an old file of an agent not working: nothing");
  assert.equal(subsNow(all, "t2", now, true).length, 2, "working: a long sub-agent may write nothing for a while");
  // its latest step: the last tool call (or words) in its own transcript's tail
  const { lastStep } = M.said;
  const rec = (c) => JSON.stringify({ type: "assistant", message: { content: c } });
  const tail = ["half a line", rec([{ type: "text", text: "Let me look.\nmore" }]), JSON.stringify({ type: "user", message: { content: "x" } }),
    rec([{ type: "tool_use", name: "Bash", input: { command: "ls ~/.codex/sessions\nsecond line", description: "list" } }])].join("\n");
  assert.equal(lastStep(tail), "Bash：ls ~/.codex/sessions");
  assert.equal(lastStep(rec([{ type: "tool_use", name: "Read", input: { file_path: "/w/a.rs" } }])), "Read：/w/a.rs");
  assert.equal(lastStep("garbage"), "");
  assert.equal(parseSubs(JSON.stringify({ at: 1, list: [{ id: "a", path: "/etc/passwd" }] })).list[0].path, "", "only a sub-agent transcript path is kept");
});
test("said.js: done but its own work still runs (a background shell, a sub-agent): busy in Herdr's own Agents list (agents.busy), not done", (M) => {
  const { bgJobs } = M.said;
  const MIN = 60000, now = 100 * MIN;
  const ps = [
    `  700 /bin/zsh -c source /Users/amy/.claude/shell-snapshots/snapshot-zsh-1.sh 2>/dev/null || true && eval 'pwsh tests/run.ps1 2>&1 | tail -5' < /dev/null && pwd -P >| /tmp/x`,
    `  700 /bin/zsh -c source /Users/amy/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'echo '"'"'hi'"'"'' < /dev/null && pwd -P`,
    "  700 /opt/homebrew/bin/python3 /Users/amy/tools/mcp.py", "  700 caffeinate -i -t 300", "  701 /bin/zsh -c source x/shell-snapshots/s.sh && eval 'other' < /dev/null",
  ].join("\n");
  assert.deepEqual(bgJobs(ps, 700), ["pwsh tests/run.ps1 2>&1 | tail -5", "echo 'hi'"], "only its own shells; not MCP servers, caffeinate, another's");
  const agents = [ag("t1", "done"), ag("t2", "done"), ag("t3", "done")];
  const terms = [{ address: "t1", status_ms: now - MIN }, { address: "t2", status_ms: now - MIN }, { address: "t3", status_ms: now - MIN }];
  const bg = { t1: { at: now - 30000, jobs: ["pwsh tests/run.ps1"] }, t3: { at: now - 2 * MIN, jobs: ["old"] } };
  const subs = { t2: { at: now - MIN, list: [{ id: "a", type: "Explore", desc: "x", done: false, start: now - 2 * MIN, last: now }] } };
  assert.deepEqual(M.said.busyOf(agents, terms, bg, subs, now), { t1: "pwsh tests/run.ps1", t2: "子 agent 1 個" }, "a shell seen before it stopped doesn't count");
});
test("kit mod 1.198 (#766): the Agents button clears the old event log once and keeps no new one; notes by address stay", (M) => {
  fresh(); fakeKit();
  H.store["kit.events.v1"] = { last: {}, log: [{ at: 1, k: "status", a: "t1", v: "idle" }] }; localStorage.setItem("kit.agent-events", "{\"log\":[]}");
  H.spaces = [{ id: "s1", name: "web", active: true, tabs: [] }];
  H.agents = [ag("t1", "idle"), ag("t2", "working")];
  H.terminals = [{ address: "t1" }, { address: "t2", cwd: "/w/app" }];
  view(M, { role: "agents-toggle" });
  for (const f of [...timers]) f(cx);
  H.agents = [ag("t1", "working"), ag("t2", "idle")];
  for (const f of [...timers]) f(cx);
  assert.equal(H.store["kit.events.v1"] ?? null, null, "the shared log is gone and not written again");
  assert.equal(localStorage.getItem("kit.agent-events") || "", "", "the saved copy too");
  assert.deepEqual(M.events.notesByAddr({ "|/w|t1": { text: "改 parser\n細節" }, "|/w|t2": { text: "" } }), { t1: "改 parser" });
});
test("agent logo: bot: in the frontmatter is read, set after description, replaced, taken out; line ends and the prompt kept", (M) => {
  const { readBot, withBot } = M.bots;
  const file = "---\nname: hi\ndescription: 測試\nrules: [zh-tw]\n---\nbot: not this one\n";
  assert.equal(readBot(file), null);
  const set = withBot(file, { animal: "fox", color: "amber" });
  assert.equal(set, "---\nname: hi\ndescription: 測試\nbot: fox amber\nrules: [zh-tw]\n---\nbot: not this one\n");
  assert.deepEqual(readBot(set), { animal: "fox", color: "amber" });
  assert.equal(withBot(set, { animal: "owl", color: "sky" }), set.replace("bot: fox amber", "bot: owl sky"));
  assert.equal(withBot(set, null), file);
  const crlf = file.replace(/\n/g, "\r\n");
  assert.equal(withBot(crlf, { animal: "cat", color: "mint" }), set.replace("fox amber", "cat mint").replace(/\n/g, "\r\n"));
  assert.equal(readBot("---\nname: x\nbot: fox purple\n---\n"), null, "a color there isn't");
  assert.deepEqual(readBot("---\nname: x\nbot: fox\n---\n"), { animal: "fox", color: null }, "an animal alone: its own colors");
  assert.equal(withBot(file, { animal: "fox", color: null }), set.replace("fox amber", "fox"));
  assert.equal(withBot("no frontmatter\n", { animal: "cat", color: "mint" }), null);
});
test("Kit's search words and the context popup's open lists come back after a reload or restart", async (M) => {
  fresh(); fakeKit();
  localStorage.setItem("kit.filter", "Review ");
  const v = view(M, { role: "repo" }); await settle();
  assert.equal(v.part.filter, "review");
  assert.equal(v.part.input.value(), "Review ");
  localStorage.removeItem("kit.filter");
  assert.equal(view(M, { role: "repo" }).part.filter, "");
  const target = { key: "|/x|t1", pane: "p1", term: "t1", machine: null, cwd: "/x", tool: "claude", title: "Claude Code" };
  localStorage.setItem("kit.ctx.open", JSON.stringify({ msgs: false, memory: true }));
  assert.deepEqual(view(M, { role: "context", target }).part.open, { msgs: false, memory: true });
  localStorage.setItem("kit.ctx.open", "[1]");
  assert.deepEqual(view(M, { role: "context", target }).part.open, { msgs: true }, "not what it keeps: the default");
  localStorage.removeItem("kit.ctx.open");
});
test("kit mod 1.166 (#615): 找到的工具 in Agents: kit recommend list, new ones first with 收進來 / 不要, taken ones after; plain words, https only; none: no section", async (M) => {
  fresh();
  const R = [{ id: 2, status: "new", role: "reviewer", url: "https://github.com/koalaman/shellcheck", saves: "送審前先掃引號漏掉", license: "GPL-3.0", updated: "2 週前", task: "615", by: "t7s3", time: 200 },
    { id: 1, status: "take", role: "", url: "https://github.com/mozilla/sccache.git", saves: "重編 Rust 拿快取", license: "", updated: "", task: "615", by: "", time: 100 },
    { id: 3, status: "drop", role: "", url: "https://x.dev/a", saves: "拿掉的", license: "", updated: "", task: "", by: "", time: 300 },
    { id: 4, status: "new", role: "", url: "http://plain.dev/b", saves: "不是 https", license: "", updated: "", task: "", by: "", time: 400 },
    { id: 5, status: "new", role: "bad role;", url: "https://example.com/tools/zed", saves: "a\u0007b", license: "", updated: "", task: "x", by: "", time: 50 }];
  const list = M.agents.foundOf({ recommend: R });
  assert.deepEqual(list.map((x) => [x.id, x.name, x.src]), [[2, "shellcheck", "koalaman/shellcheck"], [5, "zed", "example.com"], [1, "sccache", "mozilla/sccache"]], "new first (newest first), then taken; drop and http left out");
  assert.deepEqual([list[1].role, list[1].saves, list[1].task], ["", "a b", ""], "a bad role, control character, card number: dropped");
  assert.equal(M.agents.foundOf({ error: { code: "usage" } }), null);
  const calls = [];
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [] }, recommend: (a) => { calls.push(a); return a[1] === "list" ? { recommend: R } : { id: Number(a[2]), status: a[1] }; } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const out = render(v);
  assert.match(out, /找到的工具/); assert.match(out, /· 2 新/); assert.match(out, /幫 reviewer：送審前先掃引號漏掉/); assert.match(out, /koalaman\/shellcheck · GPL-3.0 · 2 週前 · t7s3 找的/);
  assert.match(out, /收進來了 · #615/);
  assert.ok(H.clicks["ag-found-take-2"] && H.clicks["ag-found-drop-2"] && !H.clicks["ag-found-take-1"], "buttons on a new one only");
  H.clicks["ag-found-take-2"]({ }, cx); await settle();
  assert.deepEqual(calls.find((a) => a[1] === "take"), ["recommend", "take", "2", "--json"]);
  assert.match(render(v), /shellcheck 要收進來：卡 #615 開了一項/);
  H.clicks["ag-found"]({}, cx); assert.ok(!render(v).includes("送審前先掃") && localStorage.getItem("kit.agents.found.fold") === "1", "folds, kept");
  localStorage.removeItem("kit.agents.found.fold");
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [] } });
  const v2 = view(M, { role: "agents" }); await settle(); await tick();
  render(v2); assert.ok(!H.clicks["ag-found"], "a kit without kit recommend: no section");
});
test("kit mod 1.167 (#615): an agent's detail lists what was found for it (推薦給它的工具), others' not; taken ones say 加上… applies them", async (M) => {
  fresh();
  const R = [{ id: 2, status: "new", role: "reviewer", url: "https://github.com/koalaman/shellcheck", saves: "送審前先掃引號漏掉", license: "", updated: "", task: "", by: "", time: 200 },
    { id: 1, status: "take", role: "reviewer", url: "https://github.com/mozilla/sccache", saves: "重編 Rust 拿快取", license: "", updated: "", task: "615", by: "", time: 100 },
    { id: 3, status: "new", role: "boss", url: "https://github.com/a/zed", saves: "別人的", license: "", updated: "", task: "", by: "", time: 300 }];
  const ag = (name) => ({ name, description: "", rules: [], skills: [], mcp: [], source: "team", path: `/s/agents/${name}.md` });
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [ag("reviewer"), ag("mac-main")] }, recommend: () => ({ recommend: R }) });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  render(v); H.clicks["ag-reviewer"]({}, cx);
  const out = render(v);
  assert.match(out, /推薦給它的工具/); assert.match(out, /送審前先掃引號漏掉/); assert.match(out, /收進來了 · #615/);
  assert.ok(!out.includes("別人的") && !out.includes("幫 reviewer"), "only its own, no 幫 <role>");
  assert.match(out, /收好後出現在下面的「加上…」/);
  assert.ok(H.clicks["ag-found-take-2"] && !H.clicks["ag-found"], "收進來 there; no fold");
  H.clicks["back"]({}, cx); render(v); H.clicks["ag-mac-main"]({}, cx);
  assert.ok(!render(v).includes("推薦給它的工具"), "nothing for it: no section");
});
test("agents: grouped by their main channel (#570), 其他 last; a group folds and stays folded; one group: no headers", async (M) => {
  fresh();
  const ag = (name, channels) => ({ name, description: "", rules: [], skills: [], mcp: [], source: "team", path: `/s/agents/${name}.md`, ...(channels ? { channels } : {}) });
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [ag("zed"), ag("teacher", ["nook", "herdr"]), ag("boss", ["herdr"])] } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const out = render(v), ids = Object.keys(H.clicks).filter((k) => /^ag-/.test(k));
  assert.deepEqual(ids, ["ag-group-herdr", "ag-boss", "ag-group-nook", "ag-teacher", "ag-group--", "ag-zed"]); assert.match(out, /其他/);
  H.clicks["ag-group-nook"]({}, cx); render(v);
  assert.ok(!H.clicks["ag-teacher"] && H.clicks["ag-boss"], "folded: its agents hidden");
  assert.deepEqual(JSON.parse(localStorage.getItem("kit.agents.fold")), ["nook"]);
  localStorage.removeItem("kit.agents.fold");
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [ag("zed"), ag("boss")] } });
  const v2 = view(M, { role: "agents" }); await settle(); await tick(); render(v2);
  assert.ok(!Object.keys(H.clicks).some((k) => /^ag-group-/.test(k)), "one group: no headers");
});
test("agents: the agent open in detail is kept for a reload or restart; one page, no 關係 / 定義 tabs (kit mod 1.135, #427)", async (M) => {
  fresh();
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [{ name: "reviewer", description: "看 PR", rules: [], skills: [], mcp: [], source: "team", path: "/s/agents/reviewer.md" }] } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  render(v); H.clicks["ag-reviewer"]({}, cx);
  const again = view(M, { role: "agents" }); await settle();
  assert.equal(again.part.open, "reviewer");
  assert.match(render(again), /← 回去/);
  H.clicks["back"]({}, cx);
  const back = view(M, { role: "agents" });
  assert.equal(back.part.open, null);
  render(back); assert.match(render(back), /reviewer/);
  assert.ok(!H.ids.some((i) => /^kit-agents-tab-(rel|defs)$/.test(i)) && !H.clicks["kit-agents-tab-rel"] && !H.clicks["kit-agents-tab-defs"], "no tab bar");
});
test("agents: 改名 in the detail opens its box there (kit mod 1.145: 1.142 drew it in the list only, so the click showed nothing); kit agent <old> rename <new>", async (M) => {
  fresh();
  fakeKit({ api: "1.70", agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [{ name: "mac-main", description: "程式", rules: [], skills: [], mcp: [], source: "team", path: "/s/agents/mac-main.md" }] } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  render(v); H.clicks["ag-mac-main"]({}, cx);
  render(v); H.clicks["rename"]({}, cx);
  assert.match(render(v), /把角色 mac-main 改名/);
  assert.ok(H.clicks["rename-yes"], "its 改名 button is there");
  // kit mod 1.147: typed with a space and capitals, it is said as kit's name and sent so
  v.part.renameInput().set_value("中文名");
  assert.match(render(v), /名字只能用英文、數字和 -/);
  v.part.renameInput().set_value("Herdr-kit  Architecture");
  assert.match(render(v), /會叫：herdr-kit-architecture/);
  H.clicks["rename-yes"]({}, cx); await settle();
  assert.deepEqual(kitCalls("agent").map((c) => c.argv.slice(-4)), [["agent", "mac-main", "rename", "herdr-kit-architecture"]]);
});
test("agents: 換 logo — an animal / color click writes bot: into the agent's file (as it was read) and shows it at once; 照名字 takes it out", async (M) => {
  fresh();
  const path = "/s/agents/reviewer.md", orig = "---\nname: reviewer\ndescription: 看 PR\n---\nprompt\n";
  H.files = { [path]: orig };
  fakeKit({ agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [{ name: "reviewer", description: "看 PR", rules: [], skills: [], mcp: [], source: "team", path }] } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const agent = () => H.store["kit.agents.data.v1"].agents[0];
  assert.equal(agent().bot, null, "no bot: line: its name picks one");
  const mine = () => H.writes.filter((w) => w[0] === path);   // (the logos' SVGs are written too)
  render(v); H.clicks["ag-reviewer"]({}, cx);
  render(v); H.clicks["bot-pick"]({}, cx);
  render(v); H.clicks["bot-animal-owl"]({}, cx); await settle();
  assert.deepEqual(mine(), [[path, "---\nname: reviewer\ndescription: 看 PR\nbot: owl\n---\nprompt\n", orig]], "its name's pick is in its own colors: the animal alone");
  assert.deepEqual(agent().bot, { animal: "owl", color: null });
  render(v); H.clicks["bot-color-teal"]({}, cx); await settle();
  assert.match(H.files[path], /^bot: owl teal$/m);
  render(v); H.clicks["bot-reset"]({}, cx); await settle();
  assert.equal(H.files[path], orig);
  assert.equal(agent().bot, null);
});
test("agents: ＋ 新增 agent — a name, which source, kit new agent --to, then its file opens to write; 刪除 (kit api 1.26) asks once more, kit agent <name> delete, back to the list", async (M) => {
  fresh();
  const path = "/s/agents/reviewer.md", npath = "/home/u/lib/agents/helper.md";
  H.files = { [path]: "---\nname: reviewer\n---\nx\n", [npath]: "---\nname: helper\ndescription: （這個 agent 做什麼）\n---\n" };
  const ags = { kit: "0.21.0", tools: ["claude"], available: {}, agents: [{ name: "reviewer", description: "看 PR", rules: [], skills: [], mcp: [], source: "team", path }] };
  fakeKit({ api: "1.26", agents: ags });
  const base = H.answer;
  H.answer = (argv) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "new" && a[2] === "helper") ags.agents = [...ags.agents, { name: "helper", description: "", rules: [], skills: [], mcp: [], source: "lib", path: npath, git: "new" }];
    if (a[0] === "agent" && a[2] === "delete") ags.agents = ags.agents.filter((x) => x.name !== a[1]);
    return base(argv);
  };
  H.store["kit.data.v2"] = { sources: [{ name: "team", dir: "/s", push: "pr", changed: [] }, { name: "lib", dir: "/home/u/lib", push: "direct", changed: [] }] };
  const v = view(M, { role: "agents" }); await settle(); await tick();
  render(v); H.clicks["new-agent"]({}, cx);
  let out = render(v);
  assert.match(out, /新增 agent/);
  assert.ok(H.clicks["new-to-lib"], "more than one source: pick one");
  H.clicks["new-to-lib"]({}, cx);
  v.part.newName.set_value("Bad Name"); render(v); H.clicks["make-agent"]({}, cx); await settle();
  assert.equal(kitCalls("new").length, 0, "a bad name: not run");
  assert.match(render(v), /名字只能用小寫英文、數字和 -/);
  v.part.newName.set_value("helper"); out = render(v);
  assert.match(out, /會建立 \/home\/u\/lib\/agents\/helper\.md/);
  H.clicks["make-agent"]({}, cx); await settle(); await settle();
  const nc = kitCalls("new");
  assert.deepEqual(nc.at(-1).argv.slice(nc.at(-1).argv[0] === "sh" ? 4 : 1), ["new", "agent", "helper", "--to", "lib"]);
  assert.equal(v.part.open, "helper", "the new one is open");
  assert.equal(v.part.edit?.path, npath, "its file is open to write");
  assert.equal(v.part.making, null);
  v.part.closeFile(cx);
  // 刪除: not before asking; then kit agent helper delete, back to the list
  out = render(v);
  H.clicks["delete"]({}, cx);
  assert.equal(kitCalls("agent").length, 0, "the first click only asks");
  assert.match(render(v), /刪掉 agent helper？/);
  H.clicks["delete-yes"]({}, cx); await settle(); await settle();
  const dc = kitCalls("agent").at(-1);
  assert.deepEqual(dc.argv.slice(dc.argv[0] === "sh" ? 4 : 1), ["agent", "helper", "delete"]);
  assert.equal(v.part.open, null, "back to the list");
  out = render(v);
  assert.ok(!H.clicks["ag-helper"], "gone from the list");
  assert.ok(H.clicks["ag-reviewer"]);
  // an older kit (api < 1.26): no 刪除
  fresh(); fakeKit({ api: "1.25", agents: { kit: "0.20.0", tools: ["claude"], available: {}, agents: [{ name: "reviewer", rules: [], skills: [], mcp: [], source: "team", path }] } });
  const old = view(M, { role: "agents" }); await settle(); await tick();
  render(old); H.clicks["ag-reviewer"]({}, cx); render(old);
  assert.ok(!H.clicks["delete"], "kit too old to delete: no button");
});
test("agents toggle: shows / hides the Agents panel; without one in the layout, opens the Agents window (mod kit, role agents)", async (M) => {
  fresh(); fakeKit();
  const v = view(M, { role: "agents-toggle" });
  render(v);
  H.clicks["toggle-kit-agents"]({}, cx);
  assert.equal(H.overlays.length, 1);
  assert.equal(H.overlays[0].mod, "kit"); assert.deepEqual(H.overlays[0].props, { role: "agents" }); assert.equal(H.overlays[0].kind, "window");
  H.layout = { id: "root", children: [{ id: "kit-agents-panel", type: "column", hidden: true, children: [] }] };
  render(v);
  H.clicks["toggle-kit-agents"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["layout.toggle", { id: "kit-agents-panel" }]);
  await settle();
  assert.equal(H.calls.length, 0, "the button never runs kit");
});
test("header: an agent pane asks kit api, then kit list --dir --pid and kit context; too old: 'kit 太舊' on the button, nothing else asked", async (M) => {
  fresh(); fakeKit({ list: { items: [{ kind: "skill", name: "a", status: "used" }], here: { items: [] } } });
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/Users/amy/x", status: "idle", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }];
  let v = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick();
  const list = kitCalls("list").find((c) => c.argv.includes("--dir"));   // (any header also looks at the repository: 有改動還沒送出)
  assert.ok(list, "kit list asked");
  assert.deepEqual(list.argv.slice(1), ["list", "--json", "--dir", "/Users/amy/x", "--pid", "4242"]);
  assert.equal(kitCalls("context").length, 1);
  assert.match(render(v), /技能/);
  fresh(); fakeKit({ api: null });
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" } }];
  v = view(M, { pane: "p1", terminal: "t1" }); await settle(); await tick();
  assert.equal(kitCalls("list").length + kitCalls("context").length, 0);
  assert.match(render(v), /kit 太舊/);
});
test("header: kit api 1.14 also gets --tool (which agent), so kit list fills loaded; the agent's own process, not its shell", async (M) => {
  fresh(); fakeKit({ api: "1.14", list: { items: [], here: { items: [] } } });
  H.hcAnswer = (a) => (a[0] === "get" ? { code: 0, stdout: JSON.stringify({ pid: 4242, foreground: { pid: 5151 } }), stderr: "" } : null);
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "omp", key: "omp" }, app: "omp" }];
  view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick();
  assert.deepEqual(kitCalls("list").find((c) => c.argv.includes("--dir")).argv.slice(1), ["list", "--json", "--dir", "/x", "--pid", "5151", "--tool", "omp"]);
});
test("versions.js: an item's version in words, 舊版 and why (not synced here, or read before it changed), the popup's one line", ({ versions: X }) => {
  const v = (o = {}) => ({ id: "a1b2c3d4", date: "2026-11-21", n: 1, commit: "c".repeat(40), message: "fix wording", dirty: false, ...o });
  assert.equal(X.monthDay("2026-01-05"), "1/5"); assert.equal(X.monthDay(null), null);
  assert.equal(X.versionText({ name: "x" }), null, "an older kit: nothing");
  assert.equal(X.oldReason({ name: "x", kind: "rule" }, "claude"), null);
  // own
  assert.equal(X.versionText({ version: v() }).text, "11/21 版");
  assert.equal(X.versionText({ version: v({ n: 3 }) }).text, "11/21 版（3）");
  assert.equal(X.versionText({ version: v({ dirty: true, commit: null }) }).text, "改了還沒送出");
  assert.equal(X.versionText({ version: v() }).tip, "2026-11-21 · fix wording · 指紋 a1b2c3d4");
  // collected
  const col = { version: v({ date: "2026-11-15", n: 2 }), upstream: { commit: "u", date: "2026-11-10", collected: "2026-11-15" } };
  assert.equal(X.versionText(col).text, "原作者 11/10 版");
  assert.match(X.versionText(col).tip, /原作者 2026-11-10 · 收進來 2026-11-15$/);
  assert.equal(X.versionText({ ...col, upstream: { ...col.upstream, date: null } }).text, "11/15 版");
  // old: not synced for that tool; read before it changed; not synced wins
  const it = (o) => ({ kind: "rule", name: "zh-tw", version: v(), installed: { claude: { id: "a1b2c3d4", at: 1 }, codex: { id: "old00000", at: 1 }, omp: null }, ...o });
  assert.deepEqual(["claude", "codex", "omp", null].map((tool) => X.oldReason(it(), tool)?.why ?? null), [null, "倉庫有新版（最新是 11/21 版），這台還沒換", null, null]);
  assert.deepEqual(X.oldReason(it({ loaded: "old" }), "claude"), { kind: "relaunch", why: "這次對話開始後改過（11/21 版），重開接回同一個對話才會讀到" });
  assert.deepEqual(X.oldReason(it({ kind: "skill", loaded: "old" }), "claude"), { kind: "new", why: "這次對話用的是舊版，開新對話才會讀到新的" });
  assert.deepEqual(X.oldReason(it({ kind: "plugin", loaded: "old" }), "claude"), { kind: "reload", why: "這次對話開始後改過（11/21 版），打 /reload-plugins 就會讀到" }, "Claude reloads plugins");
  assert.equal(X.oldReason(it({ kind: "mcp", loaded: "old" }), "claude", "plugin").why, "這次對話開始後改過（11/21 版），打 /reload-plugins 就會讀到", "kit 0.10: Claude's MCP in kit-mcp");
  assert.equal(X.oldReason(it({ kind: "mcp", loaded: "old" }), "claude", "config").kind, "relaunch");
  assert.equal(X.oldReason(it({ kind: "plugin", loaded: "old", parts: { hooks: true }, installed: { omp: { id: "a1b2c3d4", at: 1 } } }), "omp").why, "這次對話開始後改過（11/21 版），重開接回同一個對話才會讀到", "omp: hooks load only when it starts");
  assert.equal(X.oldReason(it({ kind: "plugin", loaded: "old", installed: { omp: { id: "a1b2c3d4", at: 1 } } }), "omp").kind, "reload", "omp: a plugin without hooks reloads");
  assert.deepEqual(X.oldReason(it({ kind: "skill", loaded: "old" }), "omp"), { kind: "reload", why: "這次對話用的是舊版，打 /reload-plugins 就會讀到新的" });
  assert.equal(X.oldReason(it({ kind: "mcp", loaded: "old", installed: { codex: { id: "a1b2c3d4", at: 1 } } }), "codex").why, "這次對話開始後改過（11/21 版），重開接回同一個對話才會讀到");
  assert.equal(X.oldSummary([{ kind: "relaunch" }, { kind: "relaunch" }, { kind: "new" }]), "3 項舊版：2 項按同步，1 項開新對話才會讀到");
  assert.equal(X.oldSummary([{ kind: "relaunch" }, { kind: "reload" }, { kind: "sync" }, { kind: "relaunch" }, { kind: "reload" }]), "5 項舊版：按同步", "同步 brings, reloads or relaunches them all");
  assert.equal(X.oldReason(it({ loaded: "old", installed: { codex: { id: "a1b2c3d4", at: 1 } } }), "codex"), null, "Codex re-reads its rules each turn");
  assert.equal(X.oldSummary([{ kind: "new" }, { kind: "new" }]), "2 項舊版：開新對話才會讀到", "only what 同步 can't fix: what to do");
  assert.deepEqual(["new", "unknown", null].map((l) => X.oldReason(it({ loaded: l }), "claude")), [null, null, null]);
  assert.equal(X.oldReason(it({ loaded: "old" }), "codex").kind, "sync");
  // summary
  assert.deepEqual([[null, null], []].map((r) => X.oldSummary(r)), ["全部最新", "全部最新"]);
  assert.equal(X.oldSummary([{ kind: "new" }, { kind: "new" }, { kind: "sync" }, null]), "3 項舊版：1 項按同步，2 項開新對話才會讀到");
  // held (kit hold, kit api 1.17): kept on purpose, not old
  assert.deepEqual(X.oldReason(it({ held: true }), "codex"), { kind: "held", why: "固定在這台現在用的這一版（倉庫有新的：最新是 11/21 版）" });
  assert.equal(X.oldReason(it({ held: true }), "claude"), null, "held, and the machine has the newest: nothing");
  assert.equal(X.oldSummary([{ kind: "held" }, null]), "全部最新"); assert.equal(X.oldSummary([{ kind: "held" }, { kind: "sync" }]), "1 項舊版：按同步");
});
test("usage limit (context.js): names, times, the lines of kit usage, when 繼續 is due", ({ context: X }) => {
  const now = new Date(2026, 10, 15, 9, 0).getTime(), at = (d, h, m) => new Date(2026, 10, d, h, m).getTime();
  assert.equal(X.whenText(at(15, 23, 5), now), "23:05"); assert.equal(X.whenText(at(16, 0, 10), now), "明天 00:10"); assert.equal(X.whenText(at(20, 10, 0), now), "11/20 10:00");
  assert.deepEqual(["five_hour", "seven_day", "primary"].map((k, i) => X.windowName(k, [null, null, 43200][i])), ["5 小時", "每週", "每月"]);
  assert.equal(X.limitOf({ limit: { until: 5, kind: "monthly" } }, 1).name, "每月");   // Codex free plan (kit 0.6.6)
  assert.deepEqual(X.usageLines({ windows: [{ id: "five_hour", pct: 41, minutes: 300, resets_at: at(15, 14, 0) }, { id: "secondary", pct: 62, minutes: 10080, resets_at: at(15, 8, 0) }, { id: "x", pct: null }] }, now).map((x) => x.text),
    ["5 小時：用了 41%，14:00 重置", "每週：已重新計算（08:00 重置過）"], "a reset that passed: started again; no pct: left out");
  assert.deepEqual(X.usageLines(null), []);
  // omp (kit 0.6.7): the provider of the agent's model; a model family's own window by name
  const ou = { omp: { anthropic: { at: 1, windows: [{ id: "5h", pct: 56, minutes: 300, resets_at: null }, { id: "7d:fable", pct: 44, minutes: 10080, resets_at: null }] } } };
  assert.deepEqual(X.usageLines(X.ompUsage(ou, "anthropic/claude-opus-5-5").u, now).map((x) => x.text), ["5 小時：用了 56%", "每週（fable）：用了 44%"]);
  assert.equal(X.ompUsage(ou, "openai-codex/gpt-6"), null); assert.equal(X.ompUsage(ou, ""), null); assert.equal(X.ompUsage(null, "anthropic/x"), null);
  const c = { limit: { until: now - X.LIMIT_GRACE, kind: "five_hour" } };
  assert.deepEqual(X.limitOf({ limit: { until: now + 1, kind: "seven_day" } }, now), { until: now + 1, name: "每週", back: false });
  assert.equal(X.limitOf({ pct: 3 }, now), null);
  assert.equal(X.continueDue(c, "idle", null, now), true); assert.equal(X.continueDue(c, "done", undefined, now), true);
  assert.equal(X.continueDue(c, "working", null, now), false, "never while it works"); assert.equal(X.continueDue(c, "blocked", null, now), false, "or asks you");
  assert.equal(X.continueDue(c, "idle", c.limit.until, now), false, "once per stop");
  assert.equal(X.continueDue({ limit: { until: now - 1000 } }, "idle", null, now), false, "a minute after the reset");
  assert.equal(X.continueDue(c, "idle", null, now, false), false, "turned off");
});
test("usage limit (header): the chip says until when; once it reset, 繼續 is typed once for an agent that waits; turned off: never", async (M) => {
  let until = Date.now() + 3600000;
  const setup = () => {
    fresh(); fakeKit();
    const base = H.answer;
    H.answer = (argv, on) => {
      const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      return a[0] === "context" ? { code: 0, stdout: `${JSON.stringify({ tool: "claude", used: 1000, window: 400000, pct: 1, source: "statusline", model: "m", limit: { until, kind: "five_hour" } })}\n`, stderr: "" } : base(argv, on);
    };
    H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
    H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "done", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }];
  };
  const sends = () => H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv.slice(1));
  setup();
  let v = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick(); await settle();
  assert.match(render(v), /上限[\s\S]*恢復/, "the chip in the context chip's place");
  assert.deepEqual(sends(), [], "not before the reset");
  until = Date.now() - 120000;
  setup(); try { localStorage.removeItem("kit.autoContinue"); } catch {}
  // Herdr shows it idle (someone looked at it), the core still says done: hc would refuse --if idle
  H.agents = [{ address: "t1", pane: "p1", status: "idle", app: "claude-code" }];
  H.hcAnswer = (args) => (args.includes("--if") ? { code: 1, stdout: "", stderr: "status_mismatch: t1 is done" } : undefined);
  v = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick(); await settle(); await tick(); await settle();
  assert.deepEqual(sends(), [["send", "t1", "繼續"]]);
  await tick(); await settle(); await tick(); await settle();
  assert.equal(sends().length, 1, "once for this stop, though kit context still says it");
  setup(); localStorage.setItem("kit.autoContinue", "off");
  v = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick(); await settle(); await tick(); await settle();
  assert.deepEqual(sends(), []);
  assert.match(render(v), /已恢復/);
  localStorage.removeItem("kit.autoContinue");
});
test("header: a pane on another machine asks that machine's kit api", async (M) => {
  fresh(); fakeKit({ api: null });
  H.spaces = [{ id: "s2", machine: "box", tabs: [{ id: "tab2" }] }];
  H.panes = [{ pane: "p2", terminal: "box/t3", tab: "tab2", cwd: "/home/amy", status: "idle", program: { agent: true, name: "Codex" } }];
  const v = view(M, { role: "header", pane: "p2", terminal: "box/t3" }); await settle();
  const api = kitCalls("api")[0];
  assert.equal(api.on, "box");
  assert.equal(M.common.apiState("box").kind, "old");
  assert.equal(M.common.apiState(null), null, "this computer not asked");
  assert.match(render(v), /kit 太舊/);
});
test("header: the Kit button opens the agent popup and the context chip the context popup, both mod kit; its ids are kit-head-*", async (M) => {
  fresh(); fakeKit();
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const v = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick();
  v.part.openContext(H.panes[0]);
  assert.equal(H.overlays[0].mod, "kit"); assert.equal(H.overlays[0].props.role, "context");
  render(v);
  H.clicks["kit-btn-p1"]({}, cx);
  assert.equal(H.overlays[1].mod, "kit"); assert.equal(H.overlays[1].props.role, "agent"); assert.equal(H.overlays[1].props.target.key, "|/x|t1");
  for (const id of ["kit-head-p1", "kit-head-r-p1", "kit-head-d-p1", "kit-head-z-p1", "kit-head-x-p1"]) assert.ok(ids(v).includes(id), id);
  for (const src of readdirSync(MOD).filter((f) => f.endsWith(".js"))) {
    const s = readFileSync(join(MOD, src), "utf8");
    assert.doesNotMatch(s, /kit-pane-head|kph-|kitag/, src);
    for (const m of s.matchAll(/openOverlay\(\{ mod: "([^"]+)"/g)) assert.equal(m[1], "kit", `${src}: openOverlay of ${m[1]}`);
    for (const m of s.matchAll(/role: "([a-z-]+)"/g)) assert.notEqual(M.main.roleOf({ role: m[1] }), "unknown", `${src}: role ${m[1]}`);
  }
});
test("header: the 說明頁 button (agent-page installed) opens agent-page right of an agent (on another machine: with machine and term), again closes it; the menu offers it", async (M) => {
  fresh(); fakeKit();
  H.files = { "/Users/amy/.config/herdr-app/mods/agent-page/main.js": "x", "/Users/amy/.config/herdr-app/mods/agent-files/main.js": "x" };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const v = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick(); await settle();
  assert.ok(H.store["agents.menu"].kit.items.some((i) => i.id === "page"), "in the Agents right-click menu");
  v.part.hovered = true; render(v);
  assert.ok(ids(v).includes("kit-head-p-p1-off"));
  H.runs = [];
  H.clicks["kit-head-p-p1-off"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["pane.split", { direction: "right", pane: "p1", mod: "agent-page", props: { dir: "t1", beside: "p1" }, share: 0.35 }]);
  H.store["agent-page/t1"] = "p9";
  H.panes.push({ pane: "p9", terminal: null, mod: "agent-page", tab: "tab1" });
  v.part.hovered = false; render(v);
  assert.ok(ids(v).includes("kit-head-p-p1-on") && !ids(v).includes("kit-head-p-p1-off"), "a new id once open: its tooltip starts again with the new words");
  H.clicks["kit-head-p-p1-on"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["pane.close", { pane: "p9" }], "open: shown without hover, and closes it");
  H.spaces = [{ id: "s2", machine: "box", tabs: [{ id: "tab2" }] }];
  H.panes = [{ pane: "p2", terminal: "box/t3", tab: "tab2", cwd: "/h", status: "idle", program: { agent: true, name: "Codex" } }];
  const w = view(M, { role: "header", pane: "p2", terminal: "box/t3" }); await settle();
  w.part.hovered = true; render(w);
  H.clicks["kit-head-p-p2-off"]({}, cx);
  assert.deepEqual(H.runs.at(-1), ["pane.split", { direction: "right", pane: "p2", mod: "agent-page", props: { dir: "box_t3", beside: "p2", machine: "box", term: "t3" }, share: 0.35 }], "another machine: agent-page copies from there");
});
test("agent popup (and its old name pane): shows what the header's kit list said; kit there too old: the card, nothing run", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  lists(M, { [target.key]: { items: [{ kind: "skill", name: "pdf", status: "used" }], here: { items: [] } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  for (const role of ["agent", "pane"]) {
    const v = view(M, { role, target }); await settle();
    assert.match(render(v), /pdf/, role);
  }
  fresh(); fakeKit({ api: null });
  const v = view(M, { role: "agent", target: { ...target, machine: "box" } }); await settle();
  assert.match(render(v), /kit 太舊/); assert.match(render(v), /在 box 的終端機/);
  assert.equal(kitCalls("list").length, 0);
});
test("agent popup: an MCP whose pinned package is not installed: no 加到… until it is (先裝好才能加); 安裝中… on its row while kit installs", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  const pk = { kind: "npm", package: "rea-agents", version: "6.10.1", ok: false, had: false, install: "npm install --ignore-scripts", bad: "" };
  const mcp = (extra = {}) => ({ kind: "mcp", name: "rea", status: "unused", source: "lib", description: "d", packages: [pk], ...extra });
  lists(M, { [target.key]: { items: [mcp()], here: { items: [] } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle();
  let shown = render(v);
  assert.match(shown, /先裝好才能加/); assert.ok(!Object.keys(H.clicks).some((k) => /^add(dir)?-mcp-rea$/.test(k)), "no 加到…");
  H.clicks["need-rea-mcp"]({}, cx); render(v); H.clicks["need-go-rea-mcp"]({}, cx);
  assert.match(render(v), /安裝中…/);
  await settle();
  lists(M, { [target.key]: { items: [mcp({ packages: [{ ...pk, ok: true }] })], here: { items: [] } } });
  render(v); assert.ok("add-mcp-rea" in H.clicks || "adddir-mcp-rea" in H.clicks, "installed: 加到… is back");
  lists(M, { [target.key]: { items: [mcp({ packages: [{ ...pk, bad: "not on npm" }] })], here: { items: [] } } });
  render(v); assert.ok("add-mcp-rea" in H.clicks || "adddir-mcp-rea" in H.clicks, "kit can't install it: adding stays (it downloads each start)");
});
test("agent popup: one render reads the shared list once, not once per row (in Herdr each read copies every agent's list: ~15 ms a row)", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  const items = Array.from({ length: 30 }, (_, k) => ({ kind: "skill", name: `s${k}`, status: k < 10 ? "used" : "unused", source: "lib", description: "d" }));
  lists(M, { [target.key]: { items, here: { items: [] }, at: Date.now() } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle(); render(v);
  const real = H.store; let reads = 0;
  H.store = new Proxy(real, { get: (o, k) => { if (k === "kit.agent.data.v2" || k === "kit.busy") reads++; return o[k]; } });
  try { render(v); } finally { H.store = real; }
  assert.ok(reads <= 4, `read ${reads} times for 30 rows`);
});
test("agent popup: a long 還沒用的 starts closed and builds 20 rows at a time (100 at once passed Herdr's 50 ms render budget)", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  const items = Array.from({ length: 45 }, (_, k) => ({ kind: "skill", name: `s${k}`, status: "unused", source: "lib", description: "d" }));
  lists(M, { [target.key]: { items, here: { items: [] } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle();
  const rows = () => ids(v).filter((k) => /^add-skill-s\d+$/.test(k)).length;
  assert.equal(rows(), 0, "a long 還沒用的 starts closed"); render(v); H.clicks["sec-paneMore"]({}, cx);
  assert.equal(rows(), 20); assert.match(render(v), /再顯示 20 個（還有 25 個）/);
  H.clicks["more-rows"]({}, cx); assert.equal(rows(), 40);
  H.clicks["more-rows"]({}, cx); assert.equal(rows(), 45); assert.ok(!("more-rows" in H.clicks));
});
test("agent popup: a row's 加到… says 加入中… while kit runs, then ✓ 已加到… until the list shows it (never looks pressable twice)", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  const sk = (name, extra = {}) => ({ kind: "skill", name, status: "unused", source: "lib", description: `${name} desc`, ...extra });
  lists(M, { [target.key]: { items: [sk("calm")], here: { items: [] } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle();
  render(v);
  const id = ["add-skill-calm", "adddir-skill-calm"].find((k) => k in H.clicks);
  assert.ok(id, "a button to add it");
  H.clicks[id]({}, cx);
  let shown = render(v);
  assert.match(shown, /加入中…/); assert.ok(!(id in H.clicks), "no button while kit runs");
  await settle(); shown = render(v);
  assert.match(shown, /✓ 已加到/); assert.ok(!(id in H.clicks), "done, the list not read again yet: still no button");
  const used = id === "add-skill-calm" ? { status: "used" } : {};
  lists(M, { [target.key]: { items: [sk("calm", used)], here: { items: id === "add-skill-calm" ? [] : [{ scope: "folder", kind: "skill", name: "calm" }] } } });
  shown = render(v);
  assert.doesNotMatch(shown, /✓ 已加到/, "the list shows it: the row as usual");
});
test("agent popup: after its own 從資料夾拿掉 the list is read again at once, even while an older read hangs (that one's answer is dropped); ⟳ works while it reads", async (M) => {
  fresh();
  let inDir = true, hold = null;
  const list = () => ({ code: 0, stdout: `${JSON.stringify({ ...KIT_LIST, items: [{ kind: "mcp", name: "m", status: "unused" }], here: { items: [], folder: { dir: "/x", why: "", items: inDir ? ["mcp:m"] : [] } } })}\n`, stderr: "" });
  fakeKit();
  const plain = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "list" && a.includes("--dir")) { const r = list(); return hold === true ? new Promise((ok) => { hold = () => ok(r); }) : r; }
    if (a[0] === "rm") inDir = false;
    return plain(argv, on);
  };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const hp = { role: "header", pane: "p1", terminal: "t1" }, key = "|/x|t1", here = () => M.common.AGENT_LISTS.get(key)?.here?.folder?.items;
  const head = view(M, hp); await settle(); await tick();
  assert.deepEqual(here(), ["mcp:m"]);
  // a read that hangs (its copy closed, a slow kit), started before the change
  const target = { key, term: "t1", machine: null, cwd: "/x", title: "Claude Code", app: "claude-code" };
  const pop = view(M, { role: "agent", target, overlay: "o7" }); H.props = hp;
  skew += 5; render(pop); H.clicks.reload({}, cx); H.props = hp;
  hold = true; skew += 1600; head.part.tick(cx);
  const wait = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  await wait();
  assert.equal(typeof hold, "function", "the old read is under way");
  assert.equal(pop.part.loading, true); render(pop);
  assert.ok("reload" in H.clicks, "⟳ can be pressed while it reads");
  skew += 5; render(pop); H.clicks["rmdir-mcp-m"]({}, cx); await wait();
  assert.equal(inDir, false, "kit rm ran");
  skew += 1600; head.part.tick(cx); await wait();
  assert.deepEqual([here(), pop.part.loading], [[], false], "read again at once, not after the old one");
  render(pop); assert.ok(!("rmdir-mcp-m" in H.clicks), "the popup no longer offers to take it off the folder");
  inDir = true; hold(); await settle();
  assert.deepEqual(here(), [], "the older read's answer, from before the change, is dropped");
});
test("kit(): identical reads under way share one run; a read after a change (markChanged, a kit rm done) runs anew and the older answer doesn't replace the newer; actions never shared", async (M) => {
  fresh();
  const C = M.common, held = [];
  H.answer = (argv) => new Promise((ok) => held.push((out) => ok({ code: 0, stdout: out, stderr: "" })));
  const wait = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
  const args = ["used", "--pid", "45", "--tool", "claude", "--json"];
  const three = [C.kit(args), C.kit(args), C.kit(args)]; await wait();
  assert.equal(kitCalls("used").length, 1, "one kit run for three identical asks");
  held.shift()("u1");
  assert.deepEqual((await Promise.all(three)).map((r) => r.out), ["u1", "u1", "u1"]);
  assert.equal(kitCalls("used").length, 1);
  C.kit(args); await wait(); held.shift()(""); await wait();
  assert.equal(kitCalls("used").length, 2, "one that finished isn't kept: asked again later, it runs again");
  // a change while an older read is under way: the read after it runs anew, and only the newest answer is kept
  const L = "test.load", D = "test.data", list = () => C.kit(["list", "--json"]).then((r) => ({ out: r.out }));
  const old = C.loadNewest(L, D, list); await wait();
  C.markChanged(null);
  const now = C.loadNewest(L, D, list); await wait();
  assert.equal(kitCalls("list").length, 2, "not given the run from before the change");
  held.pop()("new"); await now; held.pop()("old"); await old;
  assert.equal(H.store[D].out, "new", "the older answer doesn't replace the newer");
  const before = C.kit(["list", "--json"]); await wait();
  const rm = C.kit(["rm", "mcp", "m"]); await wait(); held.pop()(""); await rm;
  const after = C.kit(["list", "--json"]); await wait();
  assert.equal(kitCalls("list").length, 4, "a kit rm that finished is a change too");
  held.splice(0).forEach((f) => f("")); await Promise.all([before, after]);
  // actions: never shared
  const two = [C.kit(["sync"]), C.kit(["sync"])]; await wait();
  assert.equal(kitCalls("sync").length, 2);
  held.splice(0).forEach((f) => f("")); await Promise.all(two);
});
test("agent header: a tick doesn't start an agent's kit list / kit context again while its last one still runs (a busy machine, past LOAD_TTL)", async (M) => {
  fresh(); fakeKit();
  const plain = H.answer, held = [];
  H.answer = (argv, on) => {
    const a = argv.slice(1);
    return a[0] === "list" || a[0] === "context" ? new Promise((ok) => held.push(() => ok(plain(argv, on)))) : plain(argv, on);
  };
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const head = view(M, { role: "header", pane: "p1", terminal: "t1" });
  const wait = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const asks = () => [kitCalls("list").length, kitCalls("context").length, H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "get").length];
  await wait(); head.part.tick(cx); await wait();
  const first = asks();
  assert.deepEqual(first.slice(0, 2), [1, 1]);
  skew += 100000; head.part.tick(cx); await wait();
  assert.deepEqual(asks(), first, "still running: no new load beside it (not even its hc get)");
  held.splice(0).forEach((f) => f()); await settle();
  assert.ok(M.common.AGENT_LISTS.get("|/x|t1"), "its answer kept");
});
test("agent header: shared keeps a summary of kit list (machine, user, claude_mcp), the whole list stays in the mod; the button says the same; none kept (a new version): asked again", async (M) => {
  const sk = (name, status = "used") => ({ kind: "skill", name, status, source: "lib", description: "d".repeat(200) });
  const list = { ...KIT_LIST, claude_mcp: "plugin", items: [{ kind: "rule", name: "r1", status: "used", description: "d".repeat(200) }, sk("a"), sk("b"), sk("c", "unused"),
    { kind: "mcp", name: "m", status: "used", description: "d".repeat(200) }], here: { items: [] } };
  fresh(); fakeKit({ list });
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  H.store["kit.agent.data.v1"] = { "|/x|t1": list };   // an older version's whole lists: dropped
  const head = view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle(); await tick();
  assert.equal(H.store["kit.agent.data.v1"], null);
  assert.deepEqual(H.store["kit.agent.data.v2"], { "|/x|t1": { machine: null, user: null, claude_mcp: "plugin" } });
  assert.doesNotMatch(JSON.stringify(H.store["kit.agent.data.v2"]), /items|rules/);
  assert.equal(M.common.AGENT_LISTS.get("|/x|t1").items.length, 5, "the whole list: in the mod");
  assert.match(render(head), /規則\n1\n技能\n2\nMCP\n1\n/);
  M.common.AGENT_LISTS.clear(); H.calls = [];
  skew += 1600; head.part.tick(cx); await settle();
  assert.equal(kitCalls("list").length, 1, "none kept: kit list again, not after 5 minutes");
  assert.ok(M.common.AGENT_LISTS.get("|/x|t1"));
});
test("agent header: at most 2 kit lists run at once over every header (12 side by side held a busy Mac); the others start on a later tick", async (M) => {
  fresh(); fakeKit();
  const plain = H.answer, held = [];
  H.answer = (argv, on) => (argv.slice(1)[0] === "list" ? new Promise((ok) => held.push(() => ok(plain(argv, on)))) : plain(argv, on));
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1" }] }];
  H.panes = [1, 2, 3].map((n) => ({ pane: `p${n}`, terminal: `t${n}`, tab: "tab1", cwd: `/x${n}`, status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }));
  const wait = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const heads = [1, 2, 3].map((n) => { const hp = { role: "header", pane: `p${n}`, terminal: `t${n}` }; H.props = hp; return [view(M, hp), hp]; });
  await wait();
  for (const [h, hp] of heads) { H.props = hp; h.part.tick(cx); } await wait();
  assert.equal(kitCalls("list").length, 2, "the third waits");
  held.shift()(); await wait();
  for (const [h, hp] of heads) { H.props = hp; skew += 10; h.part.tick(cx); } await wait();
  assert.equal(kitCalls("list").length, 3, "one finished: the third starts");
  held.splice(0).forEach((f) => f()); await settle();
});
test("agent popup: the 要重開才讀得到 window its own change opened isn't left under it (Herdr keeps windows under popups): the popup closes itself", async (M) => {
  fresh();
  const t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  H.agents = [{ address: "t1", app: "claude-code", status: "idle", tab_name: "api" }];
  H.terminals = [{ address: "t1", cwd: "/x" }];
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code", app: "claude-code" };
  lists(M, { [target.key]: { items: [{ kind: "mcp", name: "m", status: "unused" }], here: { items: [], folder: { dir: "/x", why: "", items: [] } } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const pop = view(M, { role: "agent", target, overlay: "o7" });
  skew += 5; render(pop);
  H.clicks["adddir-mcp-m"]({}, cx); render(pop);
  assert.deepEqual(H.closed, [], "not while its own kit add runs");
  await settle();
  assert.equal(H.overlays.at(-1)?.props?.role, "relaunch-ask");
  render(pop);
  assert.deepEqual(H.closed, ["o7"]);
  assert.deepEqual(t.sent, []);
  // opened again while the window is still there: it stays
  H.closed = []; const again = view(M, { role: "agent", target, overlay: "o8" }); render(again);
  assert.deepEqual(H.closed, []);
});
test("relaunch ask: an agent is called by its tab name, or by its title when the tab only has its number", async (M) => {
  assert.equal(M.relaunch.agentName({ tab_name: "api", title: "Claude Code", address: "t1" }), "api（t1）");
  assert.equal(M.relaunch.agentName({ tab_name: "2", title: "api 測試", address: "t9" }), "api 測試（t9）");
});
test("agent popup (kit api 1.18): a row the machine has not got the newest of: 同步這個 (kit sync --only), any kind; held: 固定, 換成新版, 取消固定; the big one 全部同步（N）", async (M) => {
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code", app: "claude-code" };
  const it = (kind, name, o = {}) => ({ kind, name, status: "used", version: { id: "v2", date: "2026-11-21" }, installed: { claude: { id: "v1" } }, loaded: "new", ...o });
  const run = async (rows) => {
    fresh(); fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`); const probe = H.answer, calls = [];
    H.answer = (argv, on) => {
      if (argv[0] !== "kit") return probe(argv, on);
      const a = argv.slice(1);
      if (a[0] === "api") return { code: 0, stdout: "1.18\n", stderr: "" };
      if (a[0] === "list") return { code: 0, stdout: `${JSON.stringify({ ...KIT_LIST, items: rows, here: { items: [], folder: { dir: "/x", why: "", items: [] } } })}\n`, stderr: "" };
      if (a[0] === "sync" || a[0] === "hold") calls.push(a);
      return probe(argv, on);
    };
    H.agents = [{ address: "t1", app: "claude-code", status: "idle", tab_name: "api" }]; H.terminals = [{ address: "t1", cwd: "/x" }];
    lists(M, { [target.key]: { items: rows, here: { items: [], folder: { dir: "/x", why: "", items: [] } } } });
    H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
    const v = view(M, { role: "agent", target, overlay: "o7" }); await settle(); await tick(); await settle();
    return { v, calls, shown: render(v) };
  };
  let r = await run([it("skill", "tdd"), it("rule", "zh-tw"), it("mcp", "rea", { version: { id: "v1" } })]);
  assert.match(r.shown, /全部同步（2）/, "two of this agent's wait (rea is the newest)");
  assert.match(r.shown, /tdd[\s\S]*舊版[\s\S]*倉庫有新版（最新是 11\/21 版），這台還沒換[\s\S]*同步這個/);
  assert.ok(H.clicks["only-rule-zh-tw"], "a rule too"); assert.ok(!H.clicks["only-mcp-rea"], "the newest: none");
  H.clicks["only-rule-zh-tw"]({}, cx); await settle(); await settle();
  assert.deepEqual(r.calls, [["sync", "--only", "rule:zh-tw"]]);
  r = await run([it("skill", "tdd", { held: true })]);
  assert.match(r.shown, /tdd[\s\S]*固定[\s\S]*固定在這台現在用的這一版（倉庫有新的[\s\S]*換成新版[\s\S]*取消固定/); assert.match(r.shown, /全部最新/); assert.doesNotMatch(r.shown, /舊版|全部同步（/);
  H.clicks["take-skill-tdd"]({}, cx); await settle(); await settle(); H.clicks["unhold-skill-tdd"]({}, cx); await settle();
  assert.deepEqual(r.calls, [["sync", "--only", "skill:tdd"], ["hold", "skill", "tdd", "--off"]]);
});

test("agent popup: 同步 brings this agent up to date: kit sync, its list read again, /reload-plugins once, the relaunch ask once (also when reloadAfter did it), 全部最新", async (M) => {
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code", app: "claude-code" }, key = "kit.msg.agent:|/x|t1";
  const it = (kind, name, old, id = "v2") => ({ kind, name, status: "used", version: { id, date: "2026-11-21" }, installed: { claude: { id } }, loaded: old ? "old" : "new" });
  // rows(synced): kit list's items before / after kit sync (no --dir: reloadAfter's; --dir: the popup's own read)
  const press = async (rows) => {
    fresh();
    const t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`), probe = H.answer;
    let synced = false;
    H.answer = (argv, on) => {
      if (argv[0] !== "kit") return probe(argv, on);
      const a = argv.slice(1);
      if (a[0] === "api") return { code: 0, stdout: "1.14\n", stderr: "" };
      if (a[0] === "sync") { synced = true; return { code: 0, stdout: "同步好了\n", stderr: "" }; }
      if (a[0] === "list") return { code: 0, stdout: `${JSON.stringify({ ...KIT_LIST, items: rows(synced), here: { items: [], folder: { dir: "/x", why: "", items: [] } } })}\n`, stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    };
    H.agents = [{ address: "t1", app: "claude-code", status: "idle", tab_name: "api" }];
    H.terminals = [{ address: "t1", cwd: "/x" }];
    lists(M, { [target.key]: { items: rows(false), here: { items: [], folder: { dir: "/x", why: "", items: [] } } } });
    H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
    const v = view(M, { role: "agent", target, overlay: "o7" }); await settle();
    skew += 5; render(v); H.clicks.sync({}, cx); await settle();
    return { t, v, text: H.store[key]?.text ?? "", asks: H.overlays.filter((o) => o.props?.role === "relaunch-ask").length,
      reloads: t.sent.filter((x) => x[1] === "/reload-plugins").length };
  };
  // nothing old after the sync
  let r = await press(() => [it("plugin", "p", false)]);
  assert.match(r.text, /^同步好了，這個 agent 全部最新/); assert.deepEqual([r.reloads, r.asks], [0, 0]);
  // a plugin read before it changed (Claude: /reload-plugins), the sync changed nothing: sent once
  r = await press(() => [it("plugin", "p", true)]);
  assert.match(r.text, /^同步好了；t1：送了 \/reload-plugins\n/); assert.deepEqual([r.reloads, r.asks], [1, 0]);
  // an MCP and a rule (read only when it starts): the ask, once, for this agent, both kinds; a skill already read: said
  r = await press(() => [it("mcp", "m", true), it("rule", "r", true), it("skill", "s", true)]);
  assert.match(r.text, /^同步好了；t1：要重開接回（在跳出的視窗選），1 項要開新對話才會讀到/);
  assert.deepEqual([r.reloads, r.asks, r.t.sent], [0, 1, []]);
  assert.deepEqual(H.store[M.common.RELAUNCH_ASK].rows, [{ address: "t1", tool: "claude", name: "api（t1）", what: "MCP、規則" }]);
  // still not the newest here after the sync: said, nothing sent
  r = await press(() => [{ ...it("skill", "s", false, "v2"), installed: { claude: { id: "v1" } } }]);
  assert.match(r.text, /^同步好了；t1：1 項同步後還是舊的（同步沒帶來/); assert.deepEqual([r.reloads, r.asks], [0, 0]);
  // the sync changed them: reloadAfter already sent /reload-plugins / asked about this agent: not again
  r = await press((s) => [it("plugin", "p", true, s ? "v2" : "v1")]);
  assert.match(r.text, /^同步好了；t1：送了 \/reload-plugins/); assert.deepEqual([r.reloads, r.asks], [1, 0]);
  r = await press((s) => [it("mcp", "m", true, s ? "v2" : "v1"), it("plugin", "p", true)]);
  // a relaunch coming: the popup sends no /reload-plugins of its own 
  assert.match(r.text, /^同步好了；t1：要重開接回（在跳出的視窗選）/);
  assert.deepEqual([r.reloads, r.asks], [0, 1]);
  // the relaunch window its 同步 opened: the popup steps aside once it is over (not under it)
  render(r.v); assert.deepEqual(H.closed, ["o7"]);
});
test("agent popup: kit 0.7.0's blocked: 被擋下 with why; 收進 kit into an own source (URL: kit collect --allow → agentkit-library; none: kit new --from → my-own), not added; no blocked key: as before", async (M) => {
  fresh(); fakeKit();
  try { localStorage.removeItem("kit.folded"); } catch {}
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  const sources = [{ name: "agentkit-library", push: "direct" }, { name: "my-own", push: "direct" }, { name: "team", push: "pr" }];
  const base = { items: [{ kind: "skill", name: "pdf", status: "used" }], here: { items: [{ scope: "user", kind: "skill", name: "mine", path: "/Users/amy/.claude/skills/mine" }] }, sources };
  lists(M, { [target.key]: base });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle();
  const before = render(v);
  assert.match(before, /這個帳號（不是 kit 的）/); assert.doesNotMatch(before, /被擋下/);
  lists(M, { [target.key]: { ...base, blocked: [] } });
  assert.equal(render(v), before, "nothing blocked: the same list");
  const bl = { kind: "skill", name: "brand", tool: "claude", path: "/Users/amy/.claude/skills/brand", scope: "account" };
  lists(M, { [target.key]: { ...base, blocked: [bl, { kind: "mcp", name: "x", tool: "codex", path: "/Users/amy/.codex/config.toml", scope: "account" }] } });
  let shown = render(v);
  assert.match(shown, /被擋下的（2）/); assert.match(shown, /不是公司的，也不是 kit 放的/);
  assert.match(shown, /不是公司的，也不是 kit 放的，所以工具不載入它們/); assert.match(shown, /到倉庫貼上設定/);
  const key = `claude-skill-brand-${bl.path}`;
  H.clicks[`take-${key}`]({}, cx); render(v);
  assert.ok("take-to-my-own" in H.clicks && !("take-to-team" in H.clicks), "own sources (push: direct) only");
  H.clicks[`take-go-${key}`]({}, cx);
  assert.match(render(v), /收進中…/);
  await settle();
  assert.deepEqual(kitCalls("new")[0].argv.slice(1), ["new", "skill", "brand", "--from", bl.path, "--to", "my-own"]);
  assert.equal(kitCalls("add").length, 0, "only collected: adding is a step of its own");
  assert.match(render(v), /✓ 已收進 kit/); assert.match(H.store["kit.msg.agent:|/x|t1"].text, /已收進 my-own：brand。還沒有 agent 會用/);
  v.part.pend = null; render(v);
  H.clicks[`take-${key}`]({}, cx);
  const url = "https://github.com/x/y/tree/main/skills/brand";
  v.part.takeUrl.set_value(url); render(v);
  H.clicks[`take-go-${key}`]({}, cx); await settle();
  assert.deepEqual(kitCalls("collect")[0].argv.slice(1), ["collect", url, "--to", "agentkit-library", "--allow"]);
});
test("agent popup: 還沒用的 grouped by the URL a skill was collected from (third_party.lock there), closed until clicked; 找 over the whole list", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  const sk = (name, extra = {}) => ({ kind: "skill", name, status: "unused", source: "lib", description: `${name} desc`, ...extra });
  lists(M, { [target.key]: { items: [sk("pdf", { status: "used" }), sk("calm"), sk("tdd", { from: "mattpocock/skills" }), sk("triage", { from: "mattpocock/skills" }), sk("archify", { from: "tt/archify" })], here: { items: [] } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  try { localStorage.removeItem("kit.folded"); } catch {}
  const v = view(M, { role: "agent", target }); await settle();
  let shown = render(v);
  assert.match(shown, /還沒用的（4）/); assert.match(shown, /calm/);
  assert.match(shown, /收自 tt\/archify · archify desc/, "one from a URL: a plain row, where from first");
  assert.match(shown, /收自 mattpocock\/skills（2）/); assert.doesNotMatch(shown, /tdd desc/, "closed");
  H.clicks["sec-from-mattpocock/skills"]({}, cx); shown = render(v);
  assert.match(shown, /tdd desc/); assert.ok("adddir-skill-tdd" in H.clicks || "add-skill-tdd" in H.clicks, "each one its own button");
  H.clicks["sec-from-mattpocock/skills"]({}, cx); assert.doesNotMatch(render(v), /tdd desc/);
  v.part.filter = "triage"; shown = render(v);
  assert.match(shown, /triage desc/, "open while searching"); assert.doesNotMatch(shown, /calm desc/); assert.doesNotMatch(shown, /pdf desc/);
  v.part.filter = "nothing-like-it"; assert.match(render(v), /還沒用的裡面找不到符合的/);
  // the header's kit list: from third_party.lock on the agent's machine
  fresh(); fakeKit({ list: { ...KIT_LIST, sources: [{ name: "lib", dir: "/home/u/lib", push: "direct", changed: [] }], items: [sk("tdd")] } });
  H.files = { "box:/home/u/lib/third_party.lock": "tdd\thttps://github.com/mattpocock/skills\tskills/tdd\n" };
  const d = await M.header.loadAgent("box", "/x", null);
  assert.equal(d.items[0].from, "mattpocock/skills");
  assert.ok(H.reads.some(([p, on]) => p === "/home/u/lib/third_party.lock" && on === "box"), "read on that machine");
});
test("context popup: kit context --detail only once kit api says ok there; too old: the card, no --detail; ⟳ asks kit api again", async (M) => {
  fresh(); fakeKit({ api: null });
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const target = { key: "|/x|t1", pane: "p1", term: "t1", machine: null, cwd: "/x", tool: "claude", title: "Claude Code" };
  const v = view(M, { role: "context", target }); await settle(); await tick();
  assert.equal(kitCalls("context").length, 0, "no --detail while kit is too old");
  assert.match(render(v), /kit 太舊/);
  fakeKit();
  H.clicks["ctx-reload"]({}, cx); await settle();
  assert.equal(M.common.apiState(null).ok, true);
  await tick();
  const c = kitCalls("context");
  assert.equal(c.length, 1); assert.ok(c[0].argv.includes("--detail"));
  // opened: what is known shows at once (the header's number), the parts when kit answers; opened again: the last
  // answer at once, marked as such, while kit is asked anew
  fresh(); fakeKit();
  const plain = H.answer, detail = { tool: "claude", used: 243000, window: 400000, pct: 61, exact: true, categories: [{ id: "msgs", name: "對話訊息", tokens: 200000 }], groups: [] };
  H.answer = (argv, on) => (argv.includes("--detail") ? { code: 0, stdout: JSON.stringify(detail), stderr: "" } : plain(argv, on));
  H.panes = [{ pane: "p2", terminal: "t2", tab: "tab1", cwd: "/y", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const tg2 = { key: "|/y|t2", pane: "p2", term: "t2", machine: null, cwd: "/y", tool: "claude", title: "Claude Code" };
  H.store["kit.ctx.v1"] = { [tg2.key]: { pct: 61, used: 243000, window: 400000 } };
  const v1 = view(M, { role: "context", target: tg2 });
  let out = render(v1);
  assert.match(out, /已使用 61%/, "the number known already, before kit answers");
  assert.match(out, /正在問 Claude Code各部分用了多少/);
  await settle(); await tick();
  out = render(v1);
  assert.match(out, /對話訊息/, "kit answered: the parts");
  assert.doesNotMatch(out, /的數字，正在問/);
  const before = kitCalls("context").length;
  const v2 = view(M, { role: "context", target: tg2 });
  out = render(v2);
  assert.match(out, /對話訊息/, "opened again: the last answer at once");
  assert.match(out, /的數字，正在問 Claude Code最新的/);
  await settle(); await tick();
  assert.equal(kitCalls("context").length, before + 1, "and asked anew once");
  assert.doesNotMatch(render(v2), /的數字，正在問/);
});

// kit's JSON (kit 0.3.0: list --json changed, push --json, error codes)
test("kit's JSON: data on exit 0; {error:{code,message}} on failure, an unknown code is error; no JSON, a missing kit, a timeout said apart", ({ common: C }) => {
  assert.deepEqual(C.kitJson({ code: 0, out: '{"kit":"0.3.0","items":[]}\n' }, "x"), { data: { kit: "0.3.0", items: [] } });
  assert.deepEqual(C.kitJson({ code: 1, out: '{"error": {"code": "not_init", "message": "還沒設定：先打  kit init <網址或資料夾>"}}\n', err: "kit：還沒設定" }, "x"),
    { error: { code: "not_init", message: "還沒設定：先打  kit init <網址或資料夾>" } });
  assert.equal(C.kitJson({ code: 1, out: '{"error": {"code": "brand_new", "message": "m"}}' }, "x").error.code, "error");
  // what the parser said comes along (#693 act 191); JSON that isn't an answer: no such words
  assert.match(C.kitJson({ code: 0, out: "abc" }, "kit list --json").error.message, /^kit list --json 的輸出讀不懂（[^（]*(JSON|token)[^（]*；kit 太舊？請打 kit self-update）$/);
  assert.deepEqual(C.kitJson({ code: 0, out: "[]" }, "kit list --json").error, { code: "error", message: "kit list --json 的輸出讀不懂（kit 太舊？請打 kit self-update）" });
  assert.deepEqual(C.kitJson({ code: 2, out: "", err: "kit: 壞了" }, "x").error, { code: "error", message: "壞了" });
  assert.deepEqual(C.kitJson({ code: 0, out: '{"error": {"code": "busy", "message": "b"}}' }, "x").error, { code: "busy", message: "b" });
  // the script engine out of memory (null: even the error didn't fit): said as that, not as an old kit (#693)
  for (const e of [new Error("out of memory"), new Error("Allocation failed while creating object"), null])
    assert.match(C.kitJson({ code: 0, out: { toString() { throw e; } } }, "kit status --json").error.message, /記憶體用完了，讀不下 kit status --json：重開 Herdr 就好/);
  assert.equal(C.kitJson({ code: -1, out: "", err: "找不到 kit", missing: true }, "x").error.code, "missing");
  assert.equal(C.kitJson({ code: -1, out: "", err: "kit 沒在 60 秒內回應", timedOut: true }, "x").error.code, "timeout");
  for (const code of ["usage", "not_init", "busy", "no_source", "not_git", "check_failed", "no_git_identity", "author_not_allowed", "bad_push_mode",
    "no_origin", "no_remote", "not_on_branch", "out_of_sync", "host_not_allowed", "push_failed", "not_maintainer", "not_allowed", "download_failed", "no_skill", "error"])
    assert.ok(C.KIT_ERRORS.includes(code), code);
});
const TEAM = { name: "team", source: "https://git.example.org/acme/team", dir: "C:\\Users\\amy\\.agentkit\\team", push: "pr",
  changed: ["rules/security.md", "skills/quote/SKILL.md", "skills/quote/notes.md", "agents/reviewer.md"] };
const TEAM_LIST = { kit: "0.3.0", tools: ["claude"], kit_version_wanted: "", sources: [TEAM, { name: "mine", source: "/x", dir: "/x", push: "direct", changed: [] }],
  items: [{ kind: "rule", name: "security", status: "required", new: false, changed: true, source: "team", description: "", path: "C:\\Users\\amy\\.agentkit\\team\\rules\\security.md" },
    { kind: "skill", name: "quote", status: "used", new: false, changed: true, source: "team", description: "quotes", path: "C:\\Users\\amy\\.agentkit\\team\\skills\\quote\\SKILL.md" },
    { kind: "skill", name: "calm", status: "unused", new: true, changed: false, source: "mine", description: "", path: "/x/skills/calm/SKILL.md" },
    { kind: "agent", name: "reviewer", status: "agent", new: false, changed: true, source: "team", description: "", path: "C:\\Users\\amy\\.agentkit\\team\\agents\\reviewer.md" }] };
test("repository: what is unsent comes from kit list --json (sources[].changed, items[].changed); git is never run", async (M) => {
  fresh(); fakeKit({ list: TEAM_LIST }); H.window = { platform: "windows" };
  const v = view(M, { role: "repo" }); await settle(); await tick();
  const d = H.store["kit.data.v2"];
  assert.deepEqual(d.dirty.map(({ sig, ...x }) => x), [{ name: "team", push: "pr", items: 3, agents: 1 }]);
  assert.equal(d.dirty[0].sig, "agents/reviewer.md\nrules/security.md\nskills/quote/SKILL.md\nskills/quote/notes.md", "which files: asked again when they change");
  assert.deepEqual(d.items.map((i) => [i.name, i.changed, i.rel]), [["security", true, "rules/security.md"], ["quote", true, "skills/quote/SKILL.md"], ["calm", false, "skills/calm/SKILL.md"]]);
  const shown = render(v);
  assert.match(shown, /有改動還沒送出/); assert.match(shown, /team：security、quote、agent 1 個（4 個檔案）/);
  assert.equal(H.calls.filter((c) => c.argv[0] === "git").length, 0, "no git status of our own");
  for (const f of readdirSync(MOD).filter((f) => f.endsWith(".js"))) {
    const src = readFileSync(join(MOD, f), "utf8");
    assert.doesNotMatch(src, /exec\("git"|ITEM_FILE|sendList|沒有要送的\/|\/PR\||\/kit init\//, f);
  }
});
test("有改動 30 分鐘還沒送出: nothing before 30 minutes, told once at 30 (opens the Kit panel), again only 2 hours later, forgotten once sent; kit asked at most every 5 minutes", async (M) => {
  fresh(); fakeKit({ list: TEAM_LIST });
  const MIN = 60000, look = async () => { for (let i = 0; i < 2; i++) { M.repo.unsentTick(cx); await settle(); } };   // twice: the first may only ask kit api
  await look();
  assert.equal(kitCalls("list").length, 1); assert.ok(H.store["kit.unsent.v1"].src.team, "first seen"); assert.equal(H.notes.length, 0);
  skew += 2 * MIN; await look();
  assert.equal(kitCalls("list").length, 1, "not asked again within 5 minutes");
  skew += 27 * MIN; await look();
  assert.equal(kitCalls("list").length, 2); assert.equal(H.notes.length, 0, "29 minutes: not yet");
  skew += 6 * MIN; await look();
  assert.equal(H.notes.length, 1, "35 minutes: told");
  assert.equal(H.notes[0].title, "team 有改動 30 分鐘還沒送出：其他機器拿不到");
  assert.deepEqual(H.notes[0].action, { name: "layout.show", args: { id: "kit-panel" } });
  for (let i = 0; i < 4; i++) { skew += 25 * MIN; await look(); }
  assert.equal(H.notes.length, 1, "not again within 2 hours");
  skew += 25 * MIN; await look();
  assert.equal(H.notes.length, 2, "again after 2 hours");
  fakeKit({ list: { ...TEAM_LIST, sources: TEAM_LIST.sources.map((s) => ({ ...s, changed: [] })) } });
  skew += 6 * MIN; await look();
  assert.deepEqual(H.store["kit.unsent.v1"].src, {}, "sent: forgotten");
  fakeKit({ list: TEAM_LIST });
  skew += 6 * MIN; await look(); skew += 25 * MIN; await look();
  assert.equal(H.notes.length, 2, "changed again: its 30 minutes start over");
  skew += 6 * MIN; await look();
  assert.equal(H.notes.length, 3);
});
test("repository: kit's errors by code: not_init says kit init; another code shows kit's words", async (M) => {
  fresh(); fakeKit({ list: kitError("not_init", "還沒設定：先打  kit init <網址或資料夾>") });
  let v = view(M, { role: "repo" }); await settle(); await tick();
  let shown = render(v);
  assert.match(shown, /kit 出錯了/); assert.match(shown, /還沒設定/); assert.match(shown, /第一次用要先在終端機打  kit init/);
  fresh(); fakeKit({ list: kitError("busy", "另一個 kit 正在跑，等一下再試（會提到 kit init 也不算）") });
  v = view(M, { role: "repo" }); await settle(); await tick();
  shown = render(v);
  assert.match(shown, /另一個 kit 正在跑/); assert.doesNotMatch(shown, /第一次用要先/);
});
test("送出: kit push --dry-run --json lists the files; 確定送出 checks the list again (as JSON), then kit push --json; a PR says where the files went", async (M) => {
  const dry = { source: "team", dir: "/s/team", push: "pr", dry_run: true, files: ["rules/security.md", "skills/quote/SKILL.md"], skipped: ["notes.txt"],
    commit: "kit: update rule:security, skill:quote", branch: "kit/security-quote-20261113", into: "main", remotes: ["origin"], sent: false, pr_url: null, compare_url: null };
  let files = dry.files, pushed = 0;
  const say = "kit：要送的檔案（team）：\n  rules/security.md\n  skills/quote/SKILL.md\nkit：分支：kit/security-quote-20261113（PR 到 main）\n";
  fresh(); fakeKit({ list: { ...TEAM_LIST, sources: [TEAM] }, push: (a) => {
    if (a.includes("--dry-run")) return { code: 0, stdout: `${JSON.stringify({ ...dry, files })}\n`, stderr: say };
    pushed++;
    return { code: 0, stdout: `${JSON.stringify({ ...dry, files, dry_run: false, sent: true, pr_url: "https://git.example.org/acme/team/pulls/7" })}\n`, stderr: "kit：已送出分支 kit/security-quote-20261113\n" };
  } });
  const v = view(M, { role: "repo" }); await settle(); await tick();
  render(v); H.clicks.push({}, cx); await settle();
  const runs = kitCalls("push");
  assert.deepEqual(runs[0].argv.slice(1), ["push", "--to", "team", "--dry-run", "--json"]);
  let shown = render(v);
  assert.match(shown, /送出前看一下/); assert.match(shown, /rules\/security\.md/); assert.match(shown, /確定送出/);
  // someone saved meanwhile: the second dry run lists other files: nothing sent
  files = [...dry.files, "mcp/x.yaml"];
  H.clicks["push-team"]({}, cx); await settle();
  assert.equal(pushed, 0); assert.match(render(v), /跟剛才列的不一樣了/);
  // the same list twice: sent
  render(v); H.clicks["push-team"]({}, cx); await settle();
  assert.equal(pushed, 1);
  assert.deepEqual(kitCalls("push").at(-1).argv.slice(1), ["push", "--to", "team", "--json"]);
  shown = render(v);
  assert.match(shown, /已送出分支/); assert.match(shown, /pulls\/7/); assert.match(shown, /改的檔案現在在送出的分支上/);
});
test("送出: nothing to send (files []) has no box, just a line; a failure shows kit's words (stderr), not the JSON", async (M) => {
  fresh(); fakeKit({ list: { ...TEAM_LIST, sources: [TEAM] }, push: () => ({ code: 0, stdout: `${JSON.stringify({ source: "team", dir: "/s", push: "pr", dry_run: true,
    files: [], skipped: ["notes.txt"], commit: null, branch: null, into: null, remotes: [], sent: false, pr_url: null, compare_url: null })}\n`, stderr: "kit：沒有要送的（team 裡沒有改過的 rule、skill、mcp、agent）\n" }) });
  let v = view(M, { role: "repo" }); await settle(); await tick();
  render(v); H.clicks.push({}, cx); await settle();
  let shown = render(v);
  assert.match(shown, /team：沒有要送的，已經都送出去了/); assert.doesNotMatch(shown, /送出前看一下/); assert.ok(!("push-team" in H.clicks), "no 確定送出");
  fresh(); fakeKit({ list: { ...TEAM_LIST, sources: [TEAM] }, push: () => kitError("check_failed", "kit check 有問題，什麼都沒送（改好再 kit push）") });
  v = view(M, { role: "repo" }); await settle(); await tick();
  render(v); H.clicks.push({}, cx); await settle();
  shown = render(v);
  assert.match(shown, /kit check 有問題/); assert.doesNotMatch(shown, /"error"/); assert.ok(!("push-team" in H.clicks));
});
test("送不出去 is said at once: a change kit check would stop (a collect) is checked by itself, red in the strip, the header, a badge and a notification", async (M) => {
  const C = M.common;
  const said = "kit: agents/hello.md: tools.only 在 Claude …\nkit check: skills/quote/fonts/A-OFL.txt:1: 有不該公開的字\nkit check: skills/quote/fonts/B-OFL.txt:1: 有不該公開的字\nkit check: rules/security.md:3: 網址不行\nkit: kit check 有問題，什麼都沒送（改好再 kit push）";
  assert.deepEqual(C.checkProblems(said), [{ kind: "skill", name: "quote", why: "有不該公開的字" }, { kind: "rule", name: "security", why: "網址不行" }]);
  assert.equal(C.checkLine("team", C.checkProblems(said)), "team 有改動送不出去（quote：有不該公開的字；security：網址不行）");
  const { checkDue } = M.repo;
  assert.equal(checkDue({ sig: "a" }, null, 1e9), true, "never asked");
  assert.equal(checkDue({ sig: "a" }, { sig: "a", ok: false }, 1e9), false, "the same files: the answer stays");
  assert.equal(checkDue({ sig: "a\nb" }, { sig: "a", ok: true }, 1e9), true, "other files (a collect): again");
  assert.equal(checkDue({ sig: "a" }, { sig: "a", busy: true, started: 1e9 - 1000 }, 1e9), false, "another copy asks");
  assert.equal(checkDue({ sig: "a" }, { sig: "a", busy: true, started: 1e9 - 600000 }, 1e9), true, "an ask that never came back");
  let pushes = 0;
  fresh(); fakeKit({ list: { ...TEAM_LIST, sources: [TEAM], items: [{ kind: "skill", name: "quote", source: "team", path: "/s/skills/quote/SKILL.md", changed: true }] },
    push: () => { pushes++; return { ...kitError("check_failed", "kit check 有問題，什麼都沒送（改好再 kit push）"), stderr: said }; } });
  const v = view(M, { role: "repo" }); await settle(); await tick(); await tick();
  assert.equal(pushes, 1, "asked by itself, once");
  const c = H.store["kit.pushCheck.v1"].team;
  assert.equal(c.ok, false); assert.equal(c.bad.length, 2);
  assert.equal(H.notes.length, 1, "a notification"); assert.match(H.notes[0].body, /team 有改動送不出去（quote：有不該公開的字/);
  const shown = render(v);
  assert.match(shown, /有改動送不出去：kit check 擋下了/); assert.match(shown, /有問題送不出去/); assert.match(shown, /送不出去/);
  assert.match(shown, /B-OFL\.txt:1: 有不該公開的字/, "kit's own lines in the strip");
  await tick(); await tick();
  assert.equal(pushes, 1, "the same files: not asked again"); assert.equal(H.notes.length, 1, "nor told again");
  // fixed outside the files (the private words): 送出 asks again and its answer is kept; ⟳ forgets them all
  H.answer = ((base) => (argv) => ((argv[0] === "sh" ? argv[4] : argv[1]) === "push" ? { code: 0, stdout: `${JSON.stringify({ source: "team", push: "pr", dry_run: true, files: ["skills/quote/SKILL.md"], sent: false })}\n`, stderr: "" } : base(argv)))(H.answer);
  render(v); await H.clicks.push({}, cx); await settle();
  assert.equal(H.store["kit.pushCheck.v1"].team.ok, true, "送出's dry run kept");
  assert.doesNotMatch(render(v), /有問題送不出去/);
  render(v); H.clicks.reload({}, cx); await settle();
  assert.deepEqual(H.store["kit.pushCheck.v1"], {}, "⟳: every answer forgotten, asked again");
  // 送出 in steps, with its seconds (kit says nothing while it runs)
  const { stageText } = M.repo;
  assert.equal(stageText({ step: 1, of: 2, text: "再確認一次要送的檔案（約 1 分鐘）", started: 1e9 - 35000 }, 1e9), "1/2 再確認一次要送的檔案（約 1 分鐘） · 已 35 秒");
  assert.equal(stageText({ step: 2, of: 2, text: "推", started: 1e9 - 95000 }, 1e9), "2/2 推 · 已 1 分 35 秒");
  assert.equal(stageText({ step: 1, of: 1, text: "列出", started: 1e9 }, 1e9), "列出 · 已 0 秒");
  assert.equal(stageText(null), "");
});
test("下載看看: kit collect --look's JSON is shown; its error JSON shows kit's words", async (M) => {
  const look = { url: "https://git.example.org/a/r@abc", source: "mine", id: "git.example.org/a", allowed: true, can_allow: false,
    skills: [{ name: "pdf", path: "skills/pdf", description: "PDFs", license: "MIT", scripts: "", skipped: 0, valid: true, exists: "", dest: "/x/skills/pdf/SKILL.md" }] };
  let answer = { code: 0, stdout: `${JSON.stringify(look)}\n`, stderr: "kit：下載中…\n" };
  fresh(); fakeKit({ list: TEAM_LIST });
  const base = H.answer;
  H.answer = (argv) => (argv[1] === "collect" ? answer : base(argv));
  const v = view(M, { role: "repo" }); await settle(); await tick();
  render(v); H.clicks.new({}, cx); render(v); H.clicks["mode-collect"]({}, cx);
  v.part.newUrl.set_value("https://git.example.org/a/r");
  render(v); H.clicks.look({}, cx); await settle();
  assert.match(render(v), /授權：MIT/);
  answer = kitError("not_allowed", "git.example.org/a 不在 collect_sources");
  render(v); H.clicks.look({}, cx); await settle();
  const shown = render(v);
  assert.match(shown, /不在 collect_sources/); assert.doesNotMatch(shown, /"error"/);
});
test("收進來（N 個）: several skills ticked (every one that can be, at first), one kit collect each, what failed listed", async (M) => {
  const sk = (name, extra = {}) => ({ name, path: `skills/${name}`, description: `${name} does it`, license: "MIT", scripts: "", skipped: 0, valid: true, exists: "", dest: `/x/skills/${name}/SKILL.md`, ...extra });
  const look = { url: "https://github.com/a/r", source: "mine", id: "github.com/a/r", allowed: false, can_allow: true,
    skills: [sk("tdd"), sk("triage", { scripts: "run.sh", license: "GPL" }), sk("nolic", { license: "" }), sk("calm", { exists: "own" })] };
  fresh(); fakeKit({ list: TEAM_LIST });
  const base = H.answer;
  H.answer = (argv) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] !== "collect") return base(argv);
    if (a.includes("--look")) return { code: 0, stdout: `${JSON.stringify(look)}\n`, stderr: "" };
    return a.includes("skills/triage") ? { code: 1, stdout: "", stderr: "kit: 下載中…\nkit: 沒辦法下載 https://github.com/a/r\n" } : { code: 0, stdout: "", stderr: "kit：已收\n" };
  };
  const v = view(M, { role: "repo" }); await settle(); await tick();
  render(v); H.clicks.new({}, cx); render(v); H.clicks["mode-collect"]({}, cx);
  v.part.newUrl.set_value("https://github.com/a/r");
  render(v); H.clicks.look({}, cx); await settle();
  let shown = render(v);
  assert.match(shown, /這個 repo 有 4 個技能，勾了 2 個/, "no LICENSE and a name of your own: not ticked");
  assert.match(shown, /✓ tdd/); assert.match(shown, /✕ nolic/); assert.match(shown, /✕ calm/);
  assert.match(shown, /其中 1 個有會執行的程式/); assert.match(shown, /其中 1 個是 GPL/); assert.match(shown, /會一起加進 mine 的允許清單/);
  assert.match(shown, /加進清單並收進來（2 個）/);
  H.clicks["pick-2"]({}, cx); shown = render(v);
  assert.match(shown, /勾了 2 個/, "one that can't be collected can't be ticked"); assert.match(shown, /不能收：沒有 LICENSE/);
  H.clicks["pick-0"]({}, cx); assert.match(render(v), /勾了 1 個/);
  H.clicks["pick-none"]({}, cx); assert.match(render(v), /勾了 0 個/);
  H.clicks["pick-all"]({}, cx); assert.match(render(v), /勾了 2 個/);
  H.clicks["collect-many"]({}, cx); await settle();
  const runs = kitCalls("collect").filter((c) => !c.argv.includes("--look")).map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1));
  assert.deepEqual(runs, [["collect", "https://github.com/a/r", "--to", "mine", "--path", "skills/tdd", "--allow"], ["collect", "https://github.com/a/r", "--to", "mine", "--path", "skills/triage", "--allow"]]);
  shown = render(v);
  assert.match(shown, /收了 1 個（github.com\/a\/r）：tdd/); assert.match(shown, /1 個沒收：\s*triage：沒辦法下載/);
  assert.equal(v.part.making, null, "the box closes once something was collected");
  assert.deepEqual(JSON.parse(localStorage.getItem("kit.groups")), ["a/r"], "its group open in the list");
});
test("收進來, your own source (push: direct): sent right after, never added anywhere (that is the agent's Kit list), the sign card when this computer signs it; other changes there: not sent", async (M) => {
  const sk = (name) => ({ name, path: `skills/${name}`, description: name, license: "MIT", scripts: "", skipped: 0, valid: true, exists: "", dest: `/s/mine/skills/${name}/SKILL.md` });
  const look = { url: "https://github.com/a/r", ref: "dev", source: "mine", push: "direct", id: "github.com/a/r", allowed: true, can_allow: false, skills: [sk("tdd"), sk("grill")] };
  const list = (changed) => ({ ...TEAM_LIST, sources: [{ name: "mine", source: "/s/mine", dir: "/s/mine", push: "direct", changed }],
    sign: { approvals: "/s/appr", serial: 19, approved: [{ name: "mine", commit: "c".repeat(40) }] } });
  const go = async (changed) => {
    fresh(); fakeKit({ api: "1.8", list: list(changed), push: () => ({ code: 0, stdout: `${JSON.stringify({ source: "mine", push: "direct", files: ["skills/tdd/SKILL.md"], sent: true })}\n`, stderr: "kit：已送出\n" }) });
    const base = H.answer;
    H.answer = (argv) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      return a[0] === "collect" ? (a.includes("--look") ? { code: 0, stdout: `${JSON.stringify(look)}\n`, stderr: "" } : { code: 0, stdout: "", stderr: "kit：已收\n" }) : base(argv); };
    const v = view(M, { role: "repo" }); await settle(); await tick();
    render(v); H.clicks.new({}, cx); render(v); H.clicks["mode-collect"]({}, cx);
    v.part.newUrl.set_value("https://github.com/a/r");
    render(v); H.clicks.look({}, cx); await settle();
    return v;
  };
  let v = await go([]);
  let shown = render(v);
  assert.match(shown, /收好就直接送出（mine 是你自己的倉/); assert.match(shown, /只是收進來，還沒有 agent 會用/);
  assert.ok(!("collect-add" in H.clicks), "no 加到整個帳號 here: collecting and adding are separate");
  H.clicks["collect-many"]({}, cx); await settle(); await settle();
  const args = (sub) => kitCalls(sub).map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1));
  assert.deepEqual(args("collect").filter((a) => !a.includes("--look")), [["collect", "https://github.com/a/r", "--to", "mine", "--path", "skills/tdd", "--ref", "dev"],
    ["collect", "https://github.com/a/r", "--to", "mine", "--path", "skills/grill", "--ref", "dev"]], "the branch kit took from a page's address (look's ref)");
  assert.deepEqual(args("push"), [["push", "--to", "mine", "--json"]], "sent once, no dry run (looked at in 下載看看)");
  assert.deepEqual(args("add"), [], "only collected");
  shown = render(v);
  assert.match(shown, /收了 2 個/); assert.match(shown, /mine 已推上去/); assert.match(shown, /還沒有 agent 會用/);
  assert.match(shown, /請簽 mine/); assert.match(shown, /kit approve \/s\/mine --push/);
  render(v); H.clicks["sign-copy"]({}, cx); assert.deepEqual(H.clipboard, ["kit approve /s/mine --push"], "copied, nothing run");
  assert.equal(kitCalls("approve").length, 0);
  render(v); H.clicks["sign-close"]({}, cx); assert.doesNotMatch(render(v), /請簽 mine/);
  // not ticked (the default): not added; other changes in the source: collected, not sent
  localStorage.removeItem("kit.collect.add");
  v = await go(["rules/x.md"]);
  shown = render(v); assert.match(shown, /還有別的改動沒送：收好不會自動送出/);
  H.clicks["collect-many"]({}, cx); await settle(); await settle();
  assert.deepEqual([args("push"), args("add")], [[], []]);
  assert.match(render(v), /沒有自動送出：mine 還有別的改動沒送/);
  localStorage.removeItem("kit.collect.add");
  // the command to sign: only for a source this computer signs (kit list's sign names it); a folder with a space quoted
  const { signHint } = M.repo;
  assert.equal(signHint({ sign: { approved: [{ name: "a" }] }, sources: [{ name: "a", dir: "/x/my src" }] }, "a"), "kit approve '/x/my src' --push");
  assert.equal(signHint({ sign: { approved: [{ name: "b" }] }, sources: [{ name: "a", dir: "/x" }] }, "a"), null);
  assert.equal(signHint({ sources: [{ name: "a", dir: "/x" }] }, "a"), null, "an older kit: no sign");
});
test("收進來（N 個）: a run the mod's reload (or a restart) stopped goes on with what is left, the one in flight last; one message at the end", async (M) => {
  fresh(); fakeKit({ list: TEAM_LIST });
  const base = H.answer;
  H.answer = (argv) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    return a[0] === "collect" ? { code: 0, stdout: "", stderr: "kit：已收\n" } : base(argv);
  };
  H.store["kit.collecting"] = { url: "https://github.com/a/r", id: "github.com/a/r", source: "mine", allow: true, total: 5, ok: ["x"], bad: ["y：壞了"],
    todo: [{ name: "a", path: "skills/a" }, { name: "b", path: "skills/b" }, { name: "c", path: "skills/c" }], build: "an earlier build" };
  H.store["kit.busy"] = { label: "收", at: Date.now(), ttl: 5280000, id: "old", build: "an earlier build" };
  H.store["kit.data.v2"] = { at: Date.now(), ...TEAM_LIST, items: TEAM_LIST.items ?? [] };   // loaded already: the list is shown at once
  const v = view(M, { role: "repo" }); await settle();
  assert.match(render(v), /收進來中 2\/5：a（已收好 1 個，在下面清單；1 個沒收）/, "shown with no 新增 box open");
  await tick(); await settle();
  const runs = kitCalls("collect").map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1).join(" "));
  assert.deepEqual(runs, ["collect https://github.com/a/r --to mine --path skills/b --allow", "collect https://github.com/a/r --to mine --path skills/c --allow",
    "collect https://github.com/a/r --to mine --path skills/a --allow"], "a (in flight when it stopped) last, each once");
  const shown = render(v);
  assert.match(shown, /收了 4 個（github.com\/a\/r）：x、b、c、a/); assert.match(shown, /1 個沒收：\s*y：壞了/);
  assert.equal(H.store["kit.collecting"], null); assert.equal(H.store["kit.busy"] ?? null, null);
  await tick(); await settle();
  assert.equal(kitCalls("collect").length, 3, "not run again");
});
test("Skills 清單: your own first, then what was collected, one group per URL (third_party.lock); closed until clicked", async (M) => {
  const R = M.repo;
  assert.deepEqual(R.lockFrom("# third_party.lock - written by kit collect\ntdd\thttps://github.com/mattpocock/skills.git\tskills/tdd\t-\tabc\tMIT\t2026-11-14\r\nx\tgit@git.example.org:team/x\t.\n\nbad"),
    { tdd: "mattpocock/skills", x: "team/x" });
  assert.equal(R.urlId("https://user@github.com/a/b/"), "a/b");
  const g = R.groupRows([{ name: "b", from: "z/r" }, { name: "a", from: "" }, { name: "c", from: "a/r" }, { name: "d", from: "z/r" }]);
  assert.deepEqual(g.map((x) => [x.from, x.rows.map((i) => i.name)]), [["", ["a"]], ["a/r", ["c"]], ["z/r", ["b", "d"]]]);
  const skill = (name, source = "mine") => ({ kind: "skill", name, status: "unused", new: false, changed: false, source, description: `${name} desc`, path: `/x/skills/${name}/SKILL.md` });
  fresh();
  fakeKit({ list: { ...TEAM_LIST, sources: [{ name: "mine", source: "/x", dir: "/x", push: "direct", changed: [] }], items: [skill("calm"), skill("tdd"), skill("triage"), skill("archify")] } });
  H.files = { "/x/third_party.lock": "tdd\thttps://github.com/mattpocock/skills\tskills/tdd\ntriage\thttps://github.com/mattpocock/skills\tskills/triage\narchify\thttps://github.com/tt/archify\t.\n" };
  try { localStorage.removeItem("kit.groups"); } catch {}
  const v = view(M, { role: "repo" }); await settle(); await tick();
  let shown = render(v);
  assert.match(shown, /自己寫的[\s\S]*calm[\s\S]*收來的（照網址分）/);
  assert.match(shown, /收自 tt\/archify · archify desc/, "one from a URL: a plain row that says where from");
  assert.match(shown, /mattpocock\/skills[\s\S]*2 個/); assert.doesNotMatch(shown, /tdd desc/, "closed");
  H.clicks["group-mattpocock/skills"]({}, cx); shown = render(v);
  assert.match(shown, /tdd desc/); assert.match(shown, /triage desc/);
  H.clicks["group-mattpocock/skills"]({}, cx); assert.doesNotMatch(render(v), /tdd desc/, "closed again");
  v.part.filter = "triage"; shown = render(v);
  assert.match(shown, /triage desc/, "open while searching"); assert.doesNotMatch(shown, /calm desc/);
});

test("收來的: kit outdated --json once a day (kit api 1.8): 原作者有新版 / 連不到 on rows and groups; 更新 collects them again by name and sends your own", async (M) => {
  const C = M.common;
  const o = C.outdatedFrom({ skills: [{ source: "mine", name: "tdd", state: "new", now: "b" }, { source: "mine", name: "archify", state: "unreachable" }, { source: "mine", name: "triage", state: "latest" }] }, 5);
  assert.equal(C.outdatedOf(o, { src: "mine", name: "tdd" }), "new"); assert.equal(C.outdatedOf(o, { source: "x", name: "tdd" }), null);
  assert.deepEqual(C.outdatedLine(o), { kind: "kit", what: "Kit：收來的技能，原作者有新版：tdd；連不到原作者：archify。到 Kit 面板「技能」看", where: "這台", since: 5, panel: "skill" });
  assert.equal(C.outdatedLine(C.outdatedDone(C.outdatedDone(o, "mine", ["tdd"]), "mine", ["archify"])), null, "collected again: nothing to tell");
  assert.equal(C.outdatedLine(null), null);
  // 先不收: no reminder for that version, 有新版先不收 instead; the author's next one reminds again; 再提醒 undoes it
  const l = C.outdatedLater(o);
  assert.equal(C.outdatedOf(l, { src: "mine", name: "tdd" }), "later");
  assert.deepEqual(C.outdatedLine(l)?.what, "Kit：收來的技能，連不到原作者：archify。到 Kit 面板「技能」看");
  const l2 = C.outdatedFrom({ skills: [{ source: "mine", name: "tdd", state: "new", now: "b" }] }, 6, l.later);
  assert.equal(C.outdatedLine(l2), null, "checked again, the same newer one: still later");
  const l3 = C.outdatedFrom({ skills: [{ source: "mine", name: "tdd", state: "new", now: "c" }] }, 7, l.later);
  assert.equal(C.outdatedOf(l3, { src: "mine", name: "tdd" }), "new", "an even newer one reminds again");
  assert.equal(C.outdatedOf(C.outdatedRemind(l), { src: "mine", name: "tdd" }), "new");
  // the panel
  const skill = (name) => ({ kind: "skill", name, status: "used", new: false, changed: false, source: "mine", description: `${name} desc`, path: `/x/skills/${name}/SKILL.md` });
  const row = (name, state) => ({ source: "mine", name, url: "https://github.com/a/r", path: `skills/${name}`, ref: "", commit: "a".repeat(40), now: state === "unreachable" ? "" : "b".repeat(40), state });
  let out = { kit: "0.6.8", api: "1.8", at: 1, skills: [row("tdd", "new"), row("triage", "latest"), row("archify", "unreachable"), row("gadget", "unreachable")] };
  fresh();
  fakeKit({ api: "1.8", list: { ...TEAM_LIST, sources: [{ name: "mine", source: "/x", dir: "/x", push: "direct", changed: [] }], items: [skill("calm"), skill("tdd"), skill("triage"), skill("archify"), { ...skill("gadget"), kind: "plugin" }] },
    push: () => ({ code: 0, stdout: `${JSON.stringify({ source: "mine", push: "direct", files: ["skills/tdd/SKILL.md"], sent: true })}\n`, stderr: "kit：已送出\n" }) });
  const base = H.answer;
  H.answer = (argv) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    return a[0] === "outdated" ? { code: 0, stdout: `${JSON.stringify(out)}\n`, stderr: "" } : a[0] === "collect" ? { code: 0, stdout: "", stderr: "kit：已收\n" } : base(argv); };
  H.files = { "/x/third_party.lock": "tdd\thttps://github.com/a/r\tskills/tdd\ntriage\thttps://github.com/a/r\tskills/triage\narchify\thttps://github.com/tt/archify\t.\ngadget\thttps://github.com/tt/gadget\t.\n" };
  for (const k of ["kit.outdated", "kit.groups"]) try { localStorage.removeItem(k); } catch {}
  const args = (sub) => kitCalls(sub).map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1));
  const v = view(M, { role: "repo" }); await settle(); await tick(); await settle(); await tick(); await settle();
  assert.deepEqual(args("outdated"), [["outdated", "--json"]]);
  let shown = render(v);
  assert.match(shown, /收來的（照網址分）[\s\S]*原作者有 1 個新版、1 個連不到原作者/, "a plugin's is said on 外掛, not here (#766)");
  assert.match(shown, /更新（1）/);
  assert.match(shown, /archify[\s\S]*連不到[\s\S]*收自 tt\/archify/, "a single row: its badge");
  assert.match(shown, /a\/r[\s\S]*2 個[\s\S]*1 個原作者有新版/, "the group says how many");
  H.clicks["group-a/r"]({}, cx); assert.match(render(v), /tdd[\s\S]*原作者有新版[\s\S]*tdd desc/);
  await tick(); await settle(); assert.equal(args("outdated").length, 1, "once a day");
  assert.equal(JSON.parse(localStorage.getItem("kit.outdated")).skills["mine|tdd"].state, "new", "kept on this computer");
  H.clicks["outdated-collect"]({}, cx); await settle(); await settle();
  assert.deepEqual(args("collect"), [["collect", "tdd", "--to", "mine"]], "by name: the lock's URL, path and ref");
  assert.deepEqual(args("push"), [["push", "--to", "mine", "--json"]], "your own source: sent");
  assert.deepEqual(args("add"), [], "already in use: not added again");
  shown = render(v);
  assert.match(shown, /收了 1 個（原作者的新版）：tdd/); assert.doesNotMatch(shown, /更新（\d+）/); assert.match(shown, /1 個連不到原作者/);
  out = { ...out, skills: [row("tdd", "latest"), row("triage", "latest"), row("archify", "latest")] };
  H.clicks["outdated-check"]({}, cx); await settle();
  assert.equal(args("outdated").length, 2, "⟳ asks now"); assert.match(render(v), /都是原作者最新的/);
  // an older kit: never asked
  fresh(); fakeKit({ api: "1.7", list: { ...TEAM_LIST, sources: [{ name: "mine", source: "/x", dir: "/x", push: "direct", changed: [] }], items: [skill("tdd")] } });
  H.files = { "/x/third_party.lock": "tdd\thttps://github.com/a/r\tskills/tdd\n" };
  try { localStorage.removeItem("kit.outdated"); } catch {}
  const v2 = view(M, { role: "repo" }); await settle(); await tick(); await settle(); await tick(); await settle();
  assert.equal(kitCalls("outdated").length, 0); assert.doesNotMatch(render(v2), /outdated-check|查原作者/);
});

test("看改了什麼 (kit api 1.16): kit outdated --diff for that row; its commits and files; a file's diff, + and - lines; 只更新這個 collects that one only", async (M) => {
  const skill = (name) => ({ kind: "skill", name, status: "used", new: false, changed: false, source: "mine", description: `${name} desc`, path: `/x/skills/${name}/SKILL.md` });
  const row = (name) => ({ source: "mine", name, url: "https://github.com/a/r", path: `skills/${name}`, ref: "", commit: "a".repeat(40), now: "b".repeat(40), state: "new" });
  const diff = { kit: "0.11.0", api: "1.16", source: "mine", name: "tdd", url: "https://github.com/a/r", path: "skills/tdd", ref: "", commit: "a".repeat(40), commit_date: "2026-11-09",
    now: "b".repeat(40), now_date: "2026-11-19", license: false, commits: [{ commit: "c".repeat(40), date: "2026-11-19", subject: "Stop over-editing" }],
    files: [{ path: "SKILL.md", status: "M", added: 2, removed: 1 }, { path: "logo.png", status: "A", added: null, removed: null }] };
  const file = { kit: "0.11.0", api: "1.16", name: "tdd", file: "SKILL.md", commit: "a".repeat(40), now: "b".repeat(40), diff: "diff --git a/SKILL.md b/SKILL.md\nindex 1..2 100644\n--- a/SKILL.md\n+++ b/SKILL.md\n@@ -1,2 +1,3 @@\n keep\n-old line\n+new line\n+more\n", diff_cut: false };
  fresh();
  fakeKit({ api: "1.16", list: { ...TEAM_LIST, sources: [{ name: "mine", source: "/x", dir: "/x", push: "direct", changed: [] }], items: [skill("tdd"), skill("calm")] },
    push: () => ({ code: 0, stdout: `${JSON.stringify({ source: "mine", push: "direct", files: [], sent: true })}\n`, stderr: "" }) });
  const base = H.answer;
  H.answer = (argv) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "outdated") return { code: 0, stdout: `${JSON.stringify(a.includes("--diff") ? (a.includes("--file") ? file : diff) : { kit: "0.11.0", api: "1.16", at: 1, skills: [row("tdd"), row("calm")] })}\n`, stderr: "" };
    return a[0] === "collect" ? { code: 0, stdout: "", stderr: "kit：已收\n" } : base(argv); };
  H.files = { "/x/third_party.lock": "tdd\thttps://github.com/a/r\tskills/tdd\ncalm\thttps://github.com/a/r\tskills/calm\n" };
  for (const k of ["kit.outdated", "kit.groups"]) try { localStorage.removeItem(k); } catch {}
  const args = (sub) => kitCalls(sub).map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1));
  const v = view(M, { role: "repo" }); await settle(); await tick(); await settle(); await tick(); await settle();
  render(v);   // (a click needs the drawn element)
  H.clicks["group-a/r"]({}, cx);
  assert.match(render(v), /tdd[\s\S]*原作者有新版[\s\S]*看改了什麼/);
  H.clicks["diff-mine-tdd"]({}, cx); await settle(); await settle();
  assert.deepEqual(args("outdated").filter((x) => x.includes("--diff")), [["outdated", "--diff", "tdd", "--to", "mine", "--json"]]);
  let shown = render(v);
  assert.match(shown, /你的是 2026-11-09 的版本，原作者現在是 2026-11-19/);
  assert.match(shown, /原作者改了 1 次[\s\S]*2026-11-19[\s\S]*Stop over-editing/);
  assert.match(shown, /改了哪些檔（2 個[\s\S]*改了[\s\S]*SKILL\.md[\s\S]*\+2[\s\S]*−1[\s\S]*新增[\s\S]*logo\.png/);
  assert.match(shown, /只更新這個/);
  H.clicks["diff-file-mine|tdd-SKILL.md"]({}, cx); await settle(); await settle();
  assert.deepEqual(args("outdated").filter((x) => x.includes("--file")), [["outdated", "--diff", "tdd", "--to", "mine", "--file", "SKILL.md", "--json"]]);
  shown = render(v);
  assert.match(shown, /@@ -1,2 \+1,3 @@[\s\S]*keep[\s\S]*-old line[\s\S]*\+new line/); assert.doesNotMatch(shown, /index 1\.\.2|\+\+\+ b\/SKILL/, "git's header lines left out");
  H.clicks["diff-take-mine|tdd"]({}, cx); await settle(); await settle();
  assert.deepEqual(args("collect"), [["collect", "tdd", "--to", "mine"]], "only that one, not calm");
});

test("等你放行: what the commit hook blocked (ask.txt) is a card; 放行並送出 adds that very content to allow.txt, clears the ask and kit pending, sends; 不要 only clears", async (M) => {
  const C = M.common, b1 = "a".repeat(40), b2 = "b".repeat(40);
  const ask = `/s/mine\t${b1}\tskills/x/run\tfile mode 100755 not allowed\n/s/mine\t${b1}\tskills/x/run\tfile type not allowed\n/s/mine\t${b2}\tskills/x/logo.png\tbinary file\n/s/other\t${b1}\ty\tz\nbad line\n`;
  assert.deepEqual(C.asksFrom(ask).map((g) => [g.name, g.files.map((f) => [f.path, f.why.length])]), [["mine", [["skills/x/run", 2], ["skills/x/logo.png", 1]]], ["other", [["y", 1]]]]);
  assert.equal(C.allowAdd(`${b1} skills/x/run\n`, C.asksFrom(ask)[0].files), `${b1} skills/x/run\n${b2} skills/x/logo.png\n`, "each line once");
  assert.equal(C.askDrop(ask, "/s/mine"), `/s/other\t${b1}\ty\tz\nbad line\n`);
  const run = async (click) => {
    fresh();
    fakeKit({ api: "1.8", list: { ...TEAM_LIST, sources: [{ name: "mine", source: "/s/mine", dir: "/s/mine", push: "direct", changed: ["skills/x/run"] }], items: [] },
      push: () => ({ code: 0, stdout: `${JSON.stringify({ source: "mine", push: "direct", files: ["skills/x/run"], sent: true })}\n`, stderr: "" }) });
    H.files = { "/Users/amy/.config/agentkit-dev/ask.txt": ask };
    const v = view(M, { role: "repo" }); await settle(); await tick(); await settle();
    const shown = render(v);
    assert.match(shown, /等你放行：mine 送出被擋，2 個檔案/); assert.match(shown, /skills\/x\/run[\s\S]*file mode 100755 not allowed；file type not allowed/);
    assert.match(shown, /agent 不能自己放行/);
    H.clicks[`allow-${click}-mine`]({}, cx); await settle(); await settle();
    return v;
  };
  const args = (sub) => kitCalls(sub).map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1));
  let v = await run("yes");
  assert.equal(H.files["/Users/amy/.config/agentkit-dev/allow.txt"], `${b1} skills/x/run\n${b2} skills/x/logo.png\n`);
  assert.equal(H.files["/Users/amy/.config/agentkit-dev/ask.txt"], `/s/other\t${b1}\ty\tz\nbad line\n`, "the other repo still asks");
  assert.deepEqual(args("pending"), [["pending", "done", "allow-mine"]]);
  assert.deepEqual(args("push"), [["push", "--to", "mine", "--json"]]);
  let shown = render(v); assert.match(shown, /已放行，mine 已推上去/); assert.doesNotMatch(shown, /等你放行：mine/); assert.match(shown, /等你放行：other/);
  v = await run("no");
  assert.equal(H.files["/Users/amy/.config/agentkit-dev/allow.txt"], undefined, "nothing allowed");
  assert.deepEqual([args("pending"), args("push")], [[["pending", "done", "allow-mine"]], []]);
  assert.match(render(v), /沒放行，mine 的改動還在這台，沒有送出/);
});

// ---------- kit mod 1.105 (#252): 現在送, kit push --status, kit push --auto (kit 0.32.33, kit api 1.62) ----------
const MINE_SRC = { name: "mine", source: "/s/mine", dir: "/s/mine", push: "direct", changed: ["rules/a.md"] };
const MINE_LIST = { ...TEAM_LIST, sources: [MINE_SRC], items: [{ kind: "rule", name: "a", status: "used", new: false, changed: true, source: "mine", description: "", path: "/s/mine/rules/a.md" }] };
const SENT = { source: "mine", push: "direct", dry_run: false, files: ["rules/a.md"], sent: true };
// a kit 0.32.33: kit push --status says st() (null: no record), kit push answers send(); every kit push's args kept
function autoKit({ api = "1.62", list = MINE_LIST, st = () => null, send = () => SENT } = {}) {
  const pushes = [];
  fakeKit({ api, list, push: (a) => {
    pushes.push(a);
    if (a.includes("--status")) { const e = st(); return { code: 0, stdout: `${JSON.stringify({ pushes: e ? [e] : [] })}\n`, stderr: "" }; }
    if (a.includes("--dry-run")) return { code: 0, stdout: `${JSON.stringify({ ...SENT, dry_run: true, sent: false })}\n`, stderr: "" };
    const r = send();
    return r && typeof r.code === "number" ? r : { code: 0, stdout: `${JSON.stringify(r)}\n`, stderr: "kit：已推到 one\n" };
  } });
  return pushes;
}
const pushEntry = (o = {}) => ({ source: "mine", dry_run: false, step: 2, of: 5, text: "跑 kit check", started: Date.now() - 12000, beat: Date.now() - 1000, pid: 4242, done: false, result: null, stalled: false, ...o });
const sends = (pushes) => pushes.filter((a) => !a.includes("--status") && !a.includes("--dry-run"));
test("kit push --status (kit mod 1.105, #252): a push under way (--auto's) shows kit's own step and seconds, read every 2 s by the timer (never while drawing); stalled: 好像卡住了 + 再試一次; done: 送出了 for 10 s and the list read again", async (M) => {
  const { pushView, pushDoneText, pushFinished } = M.repo, now = 1e12;
  assert.equal(pushView(pushEntry({ dry_run: true, beat: now, started: now }), null, now), null, "a dry run (the 送不出去 check) isn't shown");
  assert.equal(pushView(pushEntry({ beat: now - 3600001 }), null, now), null, "an hour quiet: an old record");
  assert.deepEqual(pushView(pushEntry({ done: true, beat: now - 11000, result: { sent: true } }), null, now), null, "done 10 s ago: gone");
  assert.equal(pushView(pushEntry({ started: now - 60000, beat: now - 50000 }), { at: now - 1000, build: M.common.BUILD, done: null }, now).text, "開始送出 · 已 1 秒", "a record from before this press: not this push's");
  assert.deepEqual([pushDoneText({ error: "沒網路" }), pushDoneText({ sent: true, pr_url: "https://g/p/7" }).text, pushDoneText({ sent: false }, "沒有要送的").text],
    [{ ok: false, text: "沒送出：沒網路" }, "送出了，開了 PR：https://g/p/7（合併、kit sync 之後才回到這裡）", "沒有要送的"]);
  assert.deepEqual(pushFinished([pushEntry({ started: 5 })], [pushEntry({ started: 5, done: true, beat: now })], now), ["mine"]);
  assert.deepEqual(pushFinished([pushEntry({ started: 5, done: true, beat: now })], [pushEntry({ started: 5, done: true, beat: now })], now), [], "seen done before");
  fresh(); let e = pushEntry();
  const pushes = autoKit({ st: () => e }), status = () => pushes.filter((a) => a.includes("--status"));
  const v = view(M, { role: "repo" }); await settle(); await tick(); await tick();
  assert.deepEqual(status()[0], ["push", "--status", "--json"]);
  let out = render(v);
  assert.match(out, /mine：1 個改動，沒問題的會自動送出/); assert.match(out, /2\/5 跑 kit check · 已 1[23] 秒/);
  assert.match(out, /送出中…/); assert.ok(!H.clicks["push-now-mine"], "being sent: 現在送 grey");
  assert.ok(!("push" in H.clicks), "no 送出 → 確定送出"); assert.match(out, /10 分鐘沒再改的改動會自動送出/);
  const n = H.calls.length; render(v); assert.equal(H.calls.length, n, "render asks nothing");
  const k = status().length; await tick(); assert.equal(status().length, k, "not again within 2 s");
  skew += 2000; await tick(); assert.equal(status().length, k + 1, "again after 2 s");
  e = pushEntry({ stalled: true, beat: Date.now() - 50000 });
  skew += 2000; await tick(); out = render(v);
  assert.match(out, /好像卡住了（5\d 秒沒動靜）/); assert.ok(H.clicks["push-retry-mine"], "再試一次");
  H.clicks["push-retry-mine"]({}, cx); await settle();
  assert.deepEqual(sends(pushes), [["push", "--to", "mine", "--json"]], "再試一次: kit push again");
  // --auto sent it: 送出了, the list read again, gone 10 s later
  fresh(); e = pushEntry();
  autoKit({ st: () => e });
  const v2 = view(M, { role: "repo" }); await settle(); await tick(); await settle();
  const lists = kitCalls("list").length;
  e = pushEntry({ done: true, step: 5, text: "送出了", beat: Date.now(), result: { sent: true, pr_url: null, error: null } });
  skew += 2000; await tick(); await tick();
  assert.ok(kitCalls("list").length > lists, "sent by itself: the list read again");
  assert.match(render(v2), /\n送出了/);
  skew += 11000; await tick(); assert.doesNotMatch(render(v2), /\n送出了/, "gone after 10 s");
});
test("kit push --status how often (kit mod 1.105): every 2 s only while a push goes (a 現在送 from here, or kit's last answer has one not done); just unsent changes: every 30 s; one panel asks", async (M) => {
  const { pushEvery } = M.repo, now = 1e12, B = M.common.BUILD;
  assert.equal(pushEvery([], {}, now), 30000, "nothing going");
  assert.equal(pushEvery([pushEntry({ beat: now, started: now })], {}, now), 2000, "kit says one is going (--auto's)");
  assert.equal(pushEvery([pushEntry({ stalled: true, beat: now - 50000 })], {}, now), 2000, "stalled: still not done");
  assert.equal(pushEvery([pushEntry({ done: true, beat: now })], {}, now), 30000, "done");
  assert.equal(pushEvery([pushEntry({ dry_run: true, beat: now })], {}, now), 30000, "a dry run (the 送不出去 check) doesn't count");
  assert.equal(pushEvery([], { mine: { at: now - 1000, build: B, done: null } }, now), 2000, "a 現在送 from here");
  assert.equal(pushEvery([], { mine: { at: now - 1000, build: B, done: { ok: true, text: "送出了", at: now } } }, now), 30000);
  fresh(); let e = null;
  const pushes = autoKit({ st: () => e }), status = () => pushes.filter((a) => a.includes("--status")).length;
  const v = view(M, { role: "repo" }), v2 = view(M, { role: "repo" }); await settle(); await tick(); await tick();
  const k = status();
  assert.equal(k, 1, "asked once, by one of the two panels");
  for (let i = 0; i < 13; i++) { skew += 2000; await tick(); }
  assert.equal(status(), k, "26 s with only unsent changes: not again");
  e = pushEntry({ started: Date.now(), beat: Date.now() });   // --auto starts sending
  skew += 4000; await tick(); assert.equal(status(), k + 1, "30 s: asked, a push is going");
  skew += 2000; await tick(); assert.equal(status(), k + 2, "now every 2 s");
  assert.match(render(v), /2\/5 跑 kit check/);
  e = pushEntry({ done: true, beat: Date.now(), result: { sent: true } });
  skew += 2000; await tick(); assert.equal(status(), k + 3);
  skew += 2000; await tick(); assert.equal(status(), k + 3, "done: back to every 30 s");
  void v2;
});
test("現在送 (kit mod 1.105, #252): one press is kit push --to <source> --json at once (no dry run, no 確定送出, no kit.busy); a double click sends once; 送出了 for 10 s; kit check stopping it: why in plain words, its lines red", async (M) => {
  fresh(); let busyAt = "unset";
  const pushes = autoKit({ send: () => { busyAt = H.store["kit.busy"] ?? null; return SENT; } });
  const v = view(M, { role: "repo" }); await settle(); await tick(); await settle();
  render(v); const press = H.clicks["push-now-mine"];
  assert.equal(M.common.sendWord(), "現在送", "the help texts (collected, new, 30-minute reminder) name 現在送");
  for (const f of ["repo.js", "agents.js", "agent.js"]) assert.doesNotMatch(readFileSync(join(MOD, f), "utf8"), /黃色那條(的)?按?「送出」|倉庫(的|按)「送出」/, f);
  press({}, cx);
  let out = render(v);
  assert.match(out, /開始送出 · 已 0 秒/, "at once, before kit says anything"); assert.match(out, /送出中…/); assert.ok(!H.clicks["push-now-mine"]);
  press({}, cx); await settle();
  assert.deepEqual(sends(pushes), [["push", "--to", "mine", "--json"]], "once, no dry run first");
  assert.equal(busyAt, null, "no kit.busy held while it sends");
  assert.match(render(v), /\n送出了/);
  skew += 11000; await tick(); assert.doesNotMatch(render(v), /\n送出了/, "gone after 10 s");
  fresh();
  autoKit({ send: () => ({ ...kitError("check_failed", "kit check 有問題，什麼都沒送（改好再 kit push）"), stderr: "kit check: rules/a.md:1: 有不該公開的字\nkit：kit check 有問題，什麼都沒送（改好再 kit push）\n" }) });
  const w = view(M, { role: "repo" }); await settle(); await tick(); await settle();
  render(w); H.clicks["push-now-mine"]({}, cx); await settle();
  out = render(w);
  assert.match(out, /沒送出：kit check 有問題，什麼都沒送/); assert.match(out, /有改動送不出去：kit check 擋下了/);
  assert.match(out, /mine：1 個改動，kit check 擋下了，改好才會送出/); assert.match(out, /rules\/a\.md:1: 有不該公開的字/);
});
test("現在送 (kit mod 1.105): a kit older than 0.32.33 (kit api 1.61, no --status): 送出 → 確定送出 as before, kit push --status never asked", async (M) => {
  fresh(); const pushes = autoKit({ api: "1.61" });
  const v = view(M, { role: "repo" }); await settle(); await tick(); skew += 2000; await tick(); await settle();
  const out = render(v);
  assert.ok("push" in H.clicks && !("push-now-mine" in H.clicks)); assert.match(out, /按了會先列出要上傳的檔案/); assert.doesNotMatch(out, /沒問題的會自動送出/);
  assert.equal(pushes.filter((a) => a.includes("--status")).length, 0);
  assert.equal(M.common.sendWord(), "送出", "the help texts name 送出");
  H.clicks.push({}, cx); await settle(); assert.match(render(v), /送出前看一下/);
});
test("放行並送出 (kit mod 1.105, kit api 1.62): one press approves as before (that content in allow.txt, kit pending done) and sends in the same go, 現在送's way (no kit.busy while it sends, its line)", async (M) => {
  const b1 = "a".repeat(40), ask = `/s/mine\t${b1}\tskills/x/run\tfile mode 100755 not allowed\n`;
  fresh(); let busyAt = "unset";
  const pushes = autoKit({ list: { ...TEAM_LIST, sources: [{ ...MINE_SRC, changed: ["skills/x/run"] }], items: [] }, send: () => { busyAt = H.store["kit.busy"] ?? null; return SENT; } });
  H.files = { "/Users/amy/.config/agentkit-dev/ask.txt": ask };
  const v = view(M, { role: "repo" }); await settle(); await tick(); await settle();
  assert.match(render(v), /等你放行：mine 送出被擋，1 個檔案/);
  // #377: held, 現在送 can only fail (「commit 失敗」): the row points at 放行並送出 instead
  assert.match(render(v), /mine：1 個改動，送出被擋，1 個檔案等你放行/); assert.ok(!H.clicks["push-now-mine"], "held: no 現在送");
  H.clicks["allow-yes-mine"]({}, cx); await settle(); await settle();
  assert.equal(H.files["/Users/amy/.config/agentkit-dev/allow.txt"], `${b1} skills/x/run\n`, "approved as before");
  assert.deepEqual(kitCalls("pending").map((c) => c.argv.slice(1)), [["pending", "done", "allow-mine"]]);
  assert.deepEqual(sends(pushes), [["push", "--to", "mine", "--json"]], "sent in the same press");
  assert.equal(busyAt, null, "the send holds no kit.busy");
  const out = render(v);
  assert.match(out, /已放行，mine 已推上去/); assert.match(out, /\n送出了/); assert.doesNotMatch(out, /等你放行：mine/);
});

// ---------- kit mod 1.105 (#253): leftovers of the interaction review ----------
test("卡片清單 (kit mod 1.105, #253): a row's pill says 在做 only while that act's cell really works on it now (1.104's dots), else 已接 / 忙別的; the others as before; 辦公室's table too", async (M) => {
  fresh(); fakeKit({ api: "1.61" });
  const now = Date.now(), MIN = 60000;
  const task = (acts, o = {}) => ({ id: 7, title: "改字大小", channel: "herdr", state: "doing", agents: [], tabs: ["t2"], since: now, at: now, private: false, acts, ...o });
  const doing = (ago) => ({ k: 1, text: "改字", agent: "t2", now: { state: "doing", who: "t2", since: now - 60 * MIN, last: { at: now - ago * MIN, who: "t2", text: "推了" } } });
  const rows = (tasks, machine = null) => [{ key: machine ? `m:${machine}` : "here", machine, here: !machine, state: "ok", api: "1.61", hasStatus: true, pending: [], tasks: M.machines.tasksOf(tasks) }];
  const pill = (t, machine) => M.machines.taskRows(rows([t], machine))[0].pill;
  H.agents = [{ address: "t2", status: "working" }];
  assert.deepEqual(pill(task([doing(3)])), { text: "在做", tone: "run" }, "its cell at it now");
  H.agents[0].status = "idle"; assert.deepEqual(pill(task([doing(3)])), { text: "已接", tone: "wait", move: true });
  H.agents[0].status = "working"; assert.deepEqual(pill(task([doing(30)])), { text: "忙別的", tone: "wait", move: true }, "working, nothing here for 30 minutes");
  H.agents = []; assert.equal(pill(task([doing(3)])).text, "已接", "not in Herdr's list: never 在做");
  H.agents = [{ address: "srv/t2", status: "working" }]; assert.equal(pill(task([doing(3)]), "srv").text, "在做", "another machine's cell, by its address there");
  assert.deepEqual(pill(task([{ k: 1, text: "a", agent: "t2", now: { state: "idle", who: "t2", since: now } }])), { text: "還沒動", tone: "wait" }, "no act in the doing: as before");
  assert.deepEqual(pill(task([doing(3)], { stuck_you: true })), { text: "等你", tone: "you" });
  assert.deepEqual(M.machines.tasksOf([task([doing(3)])])[0].pill, { text: "在做", tone: "run" }, "kit's read alone (no Herdr word yet): as before");
  // the list rows (tasks.js pillEl) and 辦公室's table read it
  H.agents = [{ address: "t2", status: "idle" }];
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: rows([task([doing(3)])]) };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office", page: "tasks" }); await settle();
  let out = render(w); assert.match(out, /#herdr\n·\nt2\n剛剛\n改字大小\n已接：#1 /, "kit mod 1.119: its cell not at it: grey 已接"); assert.doesNotMatch(out, /在做：/);
  H.agents[0].status = "working"; out = render(w); assert.match(out, /改字大小\n在做：#1 /);
  await w.close(cx); H.agents = null;
});
test("頻道開著卡 (kit mod 1.105, #253; 1.120): the box can talk on the card too (對頻道 / 對 #N, the channel first each time: the box is under the channel's talk)", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), base = H.answer, said = [];
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "channel" && a[1] === "show") return { code: 0, stdout: "[]", stderr: "" };
    if ((a[0] === "channel" || a[0] === "task") && a[1] === "say") { said.push(a.slice(0, 3)); return { code: 0, stdout: JSON.stringify({ channel: "herdr", id: 4, lead: "ci", sent: true }), stderr: "" }; }
    return base(argv, on); };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([{ id: 5, title: "修 CI", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [{ k: 1, text: "a" }] }]),
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["ci"], configured: true, lead: "ci", lead_tab: "t7" }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  const w = view(M, { role: "office", page: "channel" }); await settle();
  render(w); assert.ok(!H.ids.includes("kit-office-say-chan"), "no card open: no switch");
  const x = M.machines.taskRows(H.store["kit.machines.v1"].rows)[0];
  w.part.openTask(x, cx); await settle(); w.part.width = 1500;
  let out = render(w);
  assert.match(out, /對頻道\n對 #5/); assert.match(w.part.sayPh, /^在 #herdr 問一句/, "the channel first");
  w.part.say.set_value("頻道的"); H.clicks["kit-office-send-line"]({}, cx); await settle();
  H.clicks["kit-office-say-card"]({}, cx); render(w);
  assert.equal(w.part.sayPh, "在 #5 上說一句…"); assert.ok(H.ids.includes("kit-office-card-col"), "the card stays open");
  w.part.say.set_value("卡上的"); H.clicks["kit-office-send-line"]({}, cx); await settle();
  assert.deepEqual(said, [["channel", "say", "herdr"], ["task", "say", "5"]]);
  H.clicks["kit-office-say-chan"]({}, cx); assert.match(w.part.sayPh, /^在 #herdr 問一句/);
  H.clicks["kit-office-say-card"]({}, cx); w.part.closeCard(cx); w.part.openTask(x, cx); await settle();
  assert.match(w.part.sayPh, /^在 #herdr 問一句/, "opened again: the channel first");
  w.part.closeCard(cx); assert.match(w.part.sayPh, /^在 #herdr 問一句/);
  await w.close(cx);
});
test("收回 (kit mod 1.105, #253): kit pending undo takes no kit.busy (a sync running doesn't hold it), the question's own marker as 1.103's answers: 送出中… and once on a double click", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const base = H.answer, ran = []; let release;
  const hold = new Promise((r) => { release = r; });
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "undo") { ran.push([on, a]); return hold.then(() => ({ code: 0, stdout: "{}", stderr: "" })); }
    return base(argv, on); };
  H.store["kit.busy"] = { label: "同步", at: Date.now(), ttl: 600000, id: "sync", build: M.common.BUILD };
  const u = { id: "up", host: "srv", until: Date.now() + 10000, text: "好" }, owner = {};
  M.agents.undoAnswer(owner, u, cx); M.agents.undoAnswer(owner, u, cx);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(ran, [["srv", ["pending", "undo", "up", "--from", "desktop", "--json"]]], "sent once, behind no sync");
  assert.equal(M.common.answeringNow(u), "收回", "its own marker while it goes");
  assert.equal(H.store["kit.busy"].id, "sync", "the sync's lock untouched");
  release(); await settle();
  assert.equal(M.common.answeringNow(u), null); assert.match(H.store["kit.agents.msg"].text, /收回了「好」/);
  H.store["kit.busy"] = null;
});
test("卡片視窗 (kit mod 1.105, #253): the card's own window (from a pane header's chip) reads the card again every 5 s, as the panel does; a read that fails keeps the card", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const base = H.answer; let title = "第一版", fail = false;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return fail ? { code: 1, stdout: JSON.stringify({ error: { code: "error", message: "壞了" } }), stderr: "" } : { code: 0, stdout: JSON.stringify({ id: 3, title, state: "doing", thread: [], acts: [] }), stderr: "" };
    return base(argv, on); };
  const w = view(M, { role: "task", host: null, id: 3, overlay: "o7" }); await settle();
  assert.match(render(w), /第一版/);
  assert.ok(timers.some((f) => f.ms === 5000), "a 5 s timer");
  title = "第二版"; await tick();
  assert.match(render(w), /第二版/, "read again");
  fail = true; await tick();
  assert.match(render(w), /第二版/, "a failed read again keeps it");
});

test("卡片視窗 (kit mod 1.174, #633): a card whose file changes here is read again then; once seen so, the 5 s tick reads only every 60 s; not seen (kit reads it from another machine): every 5 s; a change during a read: read once more", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const base = H.answer, fire = [], dirs = [], flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
  let title = "第一版", shows = 0, hold = null;
  const card = () => ({ code: 0, stdout: JSON.stringify({ id: 3, title, state: "doing", thread: [], acts: [] }), stderr: "" });
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") { shows++; return hold ? new Promise((r) => { hold = () => r(card()); }) : card(); }
    return base(argv, on); };
  H.watchFolder = (p) => { dirs.push(p); return new Promise((r) => fire.push(r)); };
  try {
    const w = view(M, { role: "task", host: null, id: 3, overlay: "o7" }), tick5 = async () => { timers.filter((f) => f.ms === 5000).at(-1)(cx); await flush(); };
    await flush();
    assert.deepEqual([shows, dirs], [1, ["/Users/amy/.config/agentkit/notes/tasks"]], "read once; its folder watched");
    await tick5();
    assert.equal(shows, 2, "its file not seen here yet (on another machine kit reads it there): the 5 s tick reads");
    fire.shift()(["/Users/amy/.config/agentkit/notes/tasks/4.tsv"]); await flush();
    assert.equal(shows, 2, "another card changed: not read");
    title = "第二版"; fire.shift()(["/Users/amy/.config/agentkit/notes/tasks/3.tsv"]); await flush();
    assert.equal(shows, 3, "its file changed: read at once");
    assert.match(render(w), /第二版/);
    await tick5();
    assert.equal(shows, 3, "seen here: the 5 s tick does not read");
    skew += 60000; await tick5();
    assert.equal(shows, 4, "60 s on: the tick reads (a change the watch missed)");
    // a change while a read is under way: once it ends, read again (not left to the 60 s)
    hold = true; fire.shift()(["/Users/amy/.config/agentkit/notes/tasks/3.tsv"]); await flush();
    assert.equal(shows, 5, "read started");
    fire.shift()(["/Users/amy/.config/agentkit/notes/tasks/3.tsv"]); await flush();
    assert.equal(shows, 5, "not a second read at a time");
    const done = hold; hold = null; done(); await flush();
    assert.equal(shows, 6, "read once more after it");
  } finally { H.watchFolder = undefined; while (fire.length) fire.shift()([]); await settle(); }
});
// ---------- kit mod 1.124 (#390): what needs the fingerprint on top of 任務 (any channel) and of 等你 ----------
test("kit mod 1.124 (#390: jay looked in #herdr for a question of another channel's to sign): 要你簽 on top of 任務 and 等你, the newest first, its channel and task under it; 任務 three and the rest a press away", async (M) => {
  const sg = (i) => ({ kind: "owner", id: `key-s${i}`, what: `要你簽章同意（#276）：第${i}題`, since: Date.now() - i * 3600000, choices: ["同意"], sign: true, task: 276 });
  const now = Date.now(), task = (id, channel, title) => ({ id, title, channel, state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [] });
  const rows = (pending) => ({ done: true, at: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, office: { boss: "boss", tab: "t3" }, stuck: [],
    pending: M.machines.pendingOf(pending), tasks: M.machines.tasksOf([task(276, "qt-app", "紙上交易測試"), task(5, "herdr", "別的")]) }] });
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.machines.v1"] = rows([sg(2), sg(1), { kind: "owner", id: "hold", what: "要你決定：擋住的", since: 1, choices: ["好"], blocking: true }]);
  H.store["kit.office.view"] = { tasks: { v: "tasks", ch: "herdr" } };
  const w = view(M, { role: "office", page: "tasks" }); await settle();
  let out = render(w);
  assert.match(out, /要你簽 2 題\n到等你簽 ›\n最新：第1題（#qt-app · #276 紙上交易測試）\n/, "#731: one line on top, the newest with its channel and task, to 等你");
  assert.ok(out.indexOf("要你簽") < out.indexOf("\n別的") && !out.slice(0, out.indexOf("\n別的")).includes("擋住的"), "before the tasks; only the ones to sign");
  assert.doesNotMatch(out, /#276\n/, "#herdr's tasks only: #276 itself is not listed");
  H.store["kit.machines.v1"] = rows([1, 2, 3, 4, 5].map(sg)); await settle(); out = render(w);
  assert.ok(out.includes("要你簽 5 題") && !out.includes("第2題") && !out.includes("第4題"), "#731: still one line, however many");
  H.clicks["kit-office-sign-line"]({}, cx); assert.equal(H.store["kit.office.view"].home?.v ?? H.store["kit.office.view"].tasks?.v, "home", "a press: 等你");
  await w.close(cx);
  const h = view(M, { role: "office" }); await settle();
  H.store["kit.machines.v1"] = rows([sg(2), sg(1), { kind: "owner", id: "hold", what: "要你決定：擋住的", since: 1, choices: ["好"], blocking: true }]); await settle(); out = render(h);
  assert.ok(out.indexOf("第1題") < out.indexOf("第2題") && out.indexOf("第2題") < out.indexOf("擋住的") && out.split("第1題").length === 2, "等你: on top, once");
  assert.deepEqual(h.part.keyAsks.map((p) => p.id), ["key-s1", "key-s2", "hold"], "↑↓ in the order drawn");
  assert.deepEqual(M.office.guideOrder(h.part.keyAsks).map((p) => p.id), ["key-s1", "key-s2", "hold"], "帶我走: the same order");
  // #1124 (jay 12/30 15:04: another question lay over it, he answered 打不進去): a root tab waiting for its fingerprint is first
  H.store["kit.machines.v1"] = rows([sg(2), sg(1), { kind: "owner", id: "hold", what: "要你決定：擋住的", since: 1, choices: ["好"], blocking: true },
    { kind: "owner", id: "root-open-67cc88d8", what: "一直開通打字（號碼 0215）", since: 1, choices: ["開通", "不要"], sign: true }]); await settle(); out = render(h);
  assert.ok(out.indexOf("號碼 0215") < out.indexOf("要你簽") && out.split("號碼 0215").length === 2, "等你: on top of 要你簽, once");
  assert.deepEqual(h.part.keyAsks.map((p) => p.id), ["root-open-67cc88d8", "key-s1", "key-s2", "hold"], "↑↓ the same");
  assert.deepEqual(M.office.guideOrder(h.part.keyAsks).map((p) => p.id), ["root-open-67cc88d8", "key-s1", "key-s2", "hold"], "帶我走 too");
  await h.close(cx);
});

test("kit mod 1.125 (#390): a question of a card not among the tasks listed still says its card's name and channel (kit's task_title, task_channel), and no id in front of it", async (M) => {
  const now = Date.now(), q = { kind: "owner", id: "key-x", what: "key-x：要你簽：產一把金鑰", since: now, choices: ["可以"], task: 282, task_title: "舊的卡", task_channel: "qt-app", agent: "qt-backend" };   // agent: kit's role of a cell on another machine (no pid here)
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const rows = (p) => ({ done: true, at: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, office: { boss: "boss", tab: "t3" }, stuck: [], pending: M.machines.pendingOf([p]), tasks: [] }] });
  H.store["kit.machines.v1"] = rows({ ...q, sign: true });
  const h = view(M, { role: "office" }); await settle();
  assert.match(render(h), /\n#282\n#qt-app\n·\nqt-backend\n要簽章\n剛剛\n產一把金鑰\n舊的卡/, "to sign: #N #頻道 · who asked (kit\'s agent when its cell isn\'t found), 要簽章 on its right (1.203); its card\'s title under it (1.202)");
  H.store["kit.machines.v1"] = rows(q); await settle();
  const out = render(h);
  assert.ok(out.includes("舊的卡") && !out.includes("頻道不明") && !out.includes("key-x："), "by channel: under its own, named");
  await h.close(cx);
});

// ---------- kit mod 1.106 (#256): 帶我走, 有一件要你做, the Dock's number ----------
const guideRows = (M, pending, more = []) => ({ done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [
  { key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, pending, tasks: M.machines.tasksOf([{ id: 7, title: "上線 web", channel: "herdr", state: "doing", agents: [], tabs: [], since: 1, at: 1, private: false, acts: [{ k: 1, text: "a" }] }]) },
  { key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }, ...more] });
const gq = (id, mins, extra = {}) => ({ kind: "owner", id, what: `要你同意：題${id}`, since: Date.now() - mins * 60000, machine: "srv", choices: ["好", "不要"], ...extra });
test("#564 (jay 18:22: 要你簽 21, 12 of them Natasha's --sign; the question just asked at the bottom of 60): 要你簽 by its id; 剛來的 on top past 5; a cell asking 3 or more one row; the card not named twice", async (M) => {
  const now = Date.now(), H1 = 3600000, task = (id, channel, title) => ({ id, title, channel, state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [] });
  const nat = (i) => ({ kind: "owner", id: `natasha-${i}`, what: `要你決定（Natasha）：#${150 + i} 第${i}件事`, since: now - (20 + i) * H1, choices: ["開會", "不做"], sign: true, tab: "home/natasha", task: 600 + i, task_title: `Natasha 問：#${150 + i} 第${i}件事`, task_channel: "nook" });
  const pending = [nat(1), nat(2), nat(3), { kind: "owner", id: "dbw-x", what: "要你同意：寫正式庫", since: now - 50 * H1, choices: ["可以"], sign: true },
    { kind: "owner", id: "accept-q", what: "驗收：一鍵授權", since: now - 12 * 60000, choices: ["通過", "不行"], task: 460 }, { kind: "owner", id: "old-q", what: "要你決定：舊的", since: now - 30 * H1, choices: ["好"], task: 5 }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.machines.v1"] = { done: true, at: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, office: { boss: "boss", tab: "t3" }, stuck: [],
    pending: M.machines.pendingOf(pending), tasks: M.machines.tasksOf([task(460, "herdr", "qt-app 換鑰匙"), task(5, "herdr", "別的")]) }] };
  const h = view(M, { role: "office" }); await settle(); let out = render(h);
  const at = (x) => out.indexOf(x);
  assert.ok(at("剛來的") >= 0 && at("驗收：一鍵授權") < at("要你簽") && /要你簽\n1\n/.test(out), "剛來的 first; 要你簽 only the dbw- one");
  assert.ok(at("要你簽") < at("Natasha 問的 3 題") && at("Natasha 問的 3 題") < at("舊的") && !out.includes("第2件事\n"), "Natasha's 3 one row, folded, before the rest");
  assert.deepEqual(M.office.guideOrder(M.machines.pendingOf(pending), now).map((p) => p.id).slice(0, 2), ["accept-q", "dbw-x"], "帶我走: 剛來的, then 要你簽");
  assert.equal(M.office.lotsOf(M.machines.pendingOf([...pending, { ...nat(4), blocking: true }]))[0][1].length, 3, "one holding up a release is not folded");
  await h.close(cx);
});
test("#1272 (jay 12/27: the question he had just talked about, asked at 04:40, was 25th): the cell you last sent a message to: its questions on top, however old", async (M) => {
  const now = Date.now(), H1 = 3600000, q = (id, h, tab, extra = {}) => ({ kind: "owner", id, what: `要你決定：題${id}`, since: now - h * H1, choices: ["好"], agent: "cell", tab, ...extra });
  // kit's status: this computer's t1 was typed to 1 minute ago, srv's t1 (another cell) 90, t3 3 hours; t4 never
  const claude = (talked) => M.machines.claudeOf({ claude_accounts: [], claude_tabs: Object.fromEntries(Object.entries(talked).map(([id, x]) => [id, { account: "auto", model: "opus", talked: x }])) });
  const pending = [q("morning", 9, "t1"), q("sign", 1, "t1", { sign: true }), q("other", 8, "srv/t1"), q("late", 10, "t3"), q("new", 0.2, "t4"), q("old", 30, "t4")];
  const rowsOf = (here, srv = {}, list = pending, far = []) => [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, office: { boss: "boss", tab: "t3" }, stuck: [], pending: M.machines.pendingOf(list), tasks: [], claude: claude(here) },
    { key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, stuck: [], pending: M.machines.pendingOf(far), claude: claude(srv) }];
  const told = { t1: now - 60000, t3: now - 3 * H1, t4: "soon" }, rows = rowsOf(told, { t1: now - 90 * 60000 }), list = M.machines.pendingRows(rows), ids = (l) => l.map((p) => p.id);
  assert.deepEqual(ids(M.office.guideOrder(list, now)), ["morning", "new", "sign", "old", "late", "other"], "帶我走: 剛剛談到的, 剛來的, 要你簽, the oldest");
  assert.deepEqual(ids(M.office.guideOrder([...list, { ...list.find((p) => p.id === "sign"), id: "root-open-1" }], now)).slice(0, 2), ["root-open-1", "morning"], "#1124: a root tab's fingerprint over 剛剛談到的");
  assert.deepEqual(ids(M.office.talkOf(list, now + 2 * H1)), [], "2 hours later: as before");
  assert.deepEqual(ids(M.office.talkOf(list.slice(0, 3), now)), ["morning"], "few questions: still first");
  assert.deepEqual(M.office.talkOf(M.machines.pendingRows(rowsOf({}, {})), now), [], "an older kit says nothing");
  assert.deepEqual(ids(M.office.talkOf(M.machines.pendingRows(rowsOf({ t1: now - 60000 }, { t1: now - 1000 })), now)), ["other"], "srv's t1, listed here: its time is in srv's status; this computer's t1 is another cell");
  assert.deepEqual(ids(M.office.talkOf(M.machines.pendingRows(rowsOf({ t1: now - 60000 }, { t9: now - 1000 }, [], [q("far", 9, "t9"), q("mine", 9, "studio/t1")])), now)), ["far"], "listed on srv: its own cell without a machine name");
  assert.deepEqual(ids(M.office.talkOf(M.machines.pendingRows(rowsOf({ t1: now - 1000 }, {}, [], [q("mine", 9, "studio/t1")])), now)), ["mine"], "srv's name for this computer");
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.machines.v1"] = { done: true, at: now, rows };
  const h = view(M, { role: "office" }); await settle(); const out = render(h), at = (x) => out.indexOf(x);
  assert.ok(at("剛剛談到的") >= 0 && at("剛剛談到的") < at("題morning") && at("題morning") < at("剛來的") && at("剛來的") < at("題new") && at("題new") < at("要你簽"), "等你: its own band on top");
  assert.equal(out.split("題morning").length, 2, "drawn once");
  await h.close(cx);
  // 帶我走 left on another one before you talked: opens on the talked one; left after: goes on where it was
  for (const [at, key] of [[now - 5 * 60000, "morning"], [now - 1000, "old"]]) {
    H.store["kit.guide.at"] = { key: M.common.askKey(list.find((p) => p.id === "old")), at }; delete H.store["kit.guide.go"];
    const g = view(M, { role: "guide" }); await settle(); assert.ok(render(g).includes(`題${key}`), `opens on ${key}`); await g.close(cx);
  }
});
test("帶我走 order (kit mod 1.106): 擋住上線 first, then the oldest; an answered one gone: the one after it, 第 n 題 goes on; 跳過 goes round", ({ office: O }) => {
  const now = Date.now(), at = (m) => now - m * 60000;
  const a = { host: "srv", id: "a", since: at(5) }, b = { host: "srv", id: "b", since: at(50) }, c = { host: "srv", id: "c", since: at(1), blocking: true }, d = { host: null, id: "d", since: at(500) };
  assert.deepEqual(O.guideOrder([a, b, c, d], now).map((p) => p.id), ["c", "d", "b", "a"]);
  const g = { cur: null, prev: [], seen: [] };
  let s = O.guideStep(g, [a, b, c, d], now); assert.deepEqual([s.p.id, s.n, s.total, s.left], ["c", 1, 4, 4]);
  O.guideSkip(g); s = O.guideStep(g, [a, b, c, d], now); assert.deepEqual([s.p.id, s.n, s.total], ["d", 2, 4], "跳過: the next");
  s = O.guideStep(g, [a, b, c], now); assert.deepEqual([s.p.id, s.n, s.total], ["b", 3, 4], "d answered: the one after it, counted done (c skipped stays ahead)");
  s = O.guideStep(g, [a, c], now); assert.deepEqual([s.p.id, s.n, s.total], ["a", 4, 4]);
  O.guideSkip(g); s = O.guideStep(g, [a, c], now); assert.deepEqual([s.p.id, s.n], ["c", 3], "after the last: the first again");
  s = O.guideStep(g, [a], now); assert.deepEqual([s.p.id, s.n, s.total, s.left], ["a", 4, 4, 1], "the last one, wherever it was");
  s = O.guideStep(g, [], now); assert.deepEqual([s.p, s.total, s.left], [null, 4, 0]);
});
test("帶我走 dialog (kit mod 1.106, #256): one question big with its card and where; 按了之後 only with kit's then; an answer goes on to the next by itself; 都答完了 and 回等你 (kit mod 1.114, 1.119); 等你 has 帶我走（N）", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const base = H.answer, ran = [];
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "answer") { ran.push([a[2], a.at(-1)]); return { code: 0, stdout: JSON.stringify({ id: a[2], answer: a.at(-1), sent: true }), stderr: "" }; }
    return base(argv, on);
  };
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5, { then: "web 上線，網址寄給你", how: "身分：nook-app；在哪：Mac 的 App；跑了：開晶片頁按跑模擬", task: 7 }), gq("q2", 50), gq("q3", 1, { blocking: true, steps: [{ text: "打開設定頁" }], choices: ["做好了"] })]);
  // 等你 (kit mod 1.119: 找我的 is 等你): 帶我走（3）, the head's one solid button, opens it on the first
  const wm = view(M, { role: "office", page: "mine" }); await settle();
  assert.match(render(wm), /帶我走（3）/); H.overlays = []; H.clicks["kit-office-guide"]({}, cx);
  assert.deepEqual(H.overlays.map((o) => [o.props.role, o.kind, o.width, o.height]), [["guide", "dialog", 560, undefined]], "kit mod 1.111: no height, as tall as it shows");
  H.clicks["kit-office-guide"]({}, cx); assert.equal(H.overlays.length, 1, "one at a time");
  const g = view(M, { role: "guide", overlay: "o1" }); await settle();
  let out = render(g);
  assert.match(out, /第 1 題／共 3 題/); assert.match(out, /擋住上線：先做這件\n題q3/); assert.match(out, /打開設定頁/);
  assert.doesNotMatch(out, /按了之後|怎麼驗的/, "no then, no how: no line"); assert.ok(H.clicks["kit-guide-skip"], "跳過，下一題");
  H.clicks["kit-graph-answer-q3-0"]({}, cx); await settle(); await tick();
  out = render(g);
  assert.deepEqual(ran, [["q3", "做好了"]]); assert.match(out, /第 2 題／共 3 題/); assert.match(out, /題q2/);
  H.clicks["kit-guide-skip"]({}, cx); out = render(g);
  assert.match(out, /第 3 題／共 3 題\n看清單\n#7\n#herdr\n題q1\n上線 web · srv · 5 分鐘前\n/, "kit mod 1.119 (#295 題目), 1.202: #N (a link) #頻道 · 誰問 on top, the question, then its title, where and when"); assert.match(out, /按了之後\nweb 上線，網址寄給你/, "kit 0.32.34's then; kit mod 1.203: its label in a column of its own"); assert.match(out, /怎麼驗的\n身分：nook-app；在哪：Mac 的 App；跑了：開晶片頁按跑模擬/, "kit mod 1.180 (#703): a 驗收's how (1.203: its label in its own column)");
  H.clicks["kit-graph-answer-q1-1"]({}, cx); await settle(); await tick();
  assert.match(render(g), /題q2/, "round to the skipped one");
  H.clicks["kit-graph-answer-q2-0"]({}, cx); await settle(); await tick();
  // kit mod 1.114: 都答完了 stays, with 回首頁 (no closing by itself); the last answer on the snackbar
  out = render(g); assert.match(out, /都答完了\n沒有要你做的了\n回等你/); assert.match(out, /已答：好　題q2/); assert.ok(!H.clicks["kit-guide-skip"]);
  for (const f of H.afters.splice(0)) f(cx); assert.deepEqual(H.closed, [], "not closed by itself");
  H.clicks["kit-guide-home"]({}, cx); assert.deepEqual(H.closed, ["o1"]); assert.equal(H.store["kit.office.page"], "home", "回等你: 等你, the dialog closed");
  await g.close(cx);
  // the toast's command opens it on that question; the open one jumps there
  H.overlays = []; H.commands = ["guide:srv|q9"]; view(M, { role: "agents-toggle" }); await settle();
  assert.equal(H.overlays.at(-1)?.props.role, "guide"); assert.equal(H.store["kit.guide.go"].key, "srv|q9");
  H.store["kit.machines.v1"] = guideRows(M, [gq("q8", 50), gq("q9", 5)]);
  const g2 = view(M, { role: "guide", overlay: "o1" }); await settle();
  assert.match(render(g2), /第 2 題／共 2 題\n看清單\n題q9/, "on q9, not the oldest");
  H.commands = ["guide"]; view(M, { role: "agents-toggle" }); await settle(); await tick();
  assert.equal(H.overlays.filter((o) => o.props.role === "guide").length, 1, "open: not twice"); assert.match(render(g2), /題q9/, "no question named: stays");
  // this computer's question: the grey line has no machine (nor who asked)
  H.store["kit.machines.v1"] = guideRows(M, []); H.store["kit.machines.v1"].rows[1].pending = [{ kind: "owner", id: "h1", what: "要你同意：本機", since: Date.now() - 3 * 60000, choices: ["好"], task: null, pid: 9 }];
  await tick(); assert.match(render(g2), /第 \d 題／共 \d 題\n看清單\n本機\n3 分鐘前\n/);
  await g2.close(cx);
});
test("kit mod 1.225 (#1097): a question shows its pictures itself, on 等你 and in 帶我走: under its words, before the buttons, fetched once by the timer, a click opens one big; none without a card or from an older kit", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const base = H.answer, PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), A = "1798000000-say-a.png", B = "1798000001-say-b.png";
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1); return a[0] === "task" && a[1] === "shot" ? { code: 0, stdout: `${Buffer.from(PNG).toString("base64")}\n`, stderr: "" } : base(argv, on); };
  H.disk = {};
  const pend = M.machines.pendingOf([gq("q1", 50, { task: 41, shots: [{ name: A, at: 5, by: "t7" }, { name: B, at: 6, by: "t7" }, { name: "../x", at: 7 }] }), gq("q2", 5, { task: 42 }), gq("q3", 4, { shots: [{ name: A }] }), gq("q4", 3, { task: 43, shots: Array.from({ length: 9 }, (_, i) => ({ name: `${i}.png` })) })]);
  assert.deepEqual(pend.map((p) => p.shots.length), [2, 0, 1, 6], "a bad name left out, six at most, an older kit: none");
  H.store["kit.machines.v1"] = guideRows(M, pend.slice(0, 3));
  const asked = () => kitCalls("task").filter((c) => c.argv.includes("shot")).map((c) => [c.on, c.argv.slice(c.argv[0] === "sh" ? 4 : 1).slice(2)]);
  const w = view(M, { role: "office", page: "mine" }); await settle(); H.calls = []; H.ids = []; render(w); assert.deepEqual(asked(), [], "not while drawing");
  await tick(); await tick(); render(w);
  assert.deepEqual(asked(), [["srv", ["41", A, "--base64"]], ["srv", ["41", B, "--base64"]]], "each once, from its machine");
  assert.ok(H.ids.includes(`kit-office-shots-q1-${A}`) && H.ids.includes(`kit-office-shots-q1-${B}`)); assert.ok(!H.ids.some((x) => /^kit-office-shots-q[23]/.test(x)), "no pictures, or no card to fetch them from");
  H.overlays = []; H.clicks[`kit-office-shots-q1-${A}`]({}, cx); assert.deepEqual(H.overlays.map((o) => [o.props.role, o.props.file]), [["shot", `data/kit/shots/srv-41-${A}`]]);
  const g = view(M, { role: "guide", overlay: "o1" }); await settle(); H.ids = []; assert.match(render(g), /題q1/); await tick(); render(g);
  assert.ok(H.ids.includes(`kit-office-shots-q1-${A}`), "帶我走 too"); assert.equal(asked().length, 2, "not fetched again");
  await g.close(cx); await w.close(cx);
});
test("kit mod 1.115 (站長 02:27): 看說明頁 pressed in 帶我走 closes the dialog (Herdr draws no web page under it); opened again it goes on at the same question", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const page = { path: "/Users/amy/.config/herdr-app/mods/agent-page/.pages/t9/20261210-0220-tradetest-link.html", title: "tradetest-link" };
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 50), gq("q2", 5, { pages: [page] })]);
  const g = view(M, { role: "guide", overlay: "o1" }); await settle();
  assert.match(render(g), /題q1/); H.clicks["kit-guide-skip"]({}, cx);
  const out = render(g); assert.match(out, /題q2/); assert.match(out, /看說明頁：tradetest-link/);
  const id = H.ids.find((x) => /^kit-office-page-.*-0$/.test(x)); assert.ok(id, "its page's button");
  H.props = { role: "guide", overlay: "o1" }; H.runs = []; H.closed = [];
  H.clicks[id]({}, cx);
  assert.deepEqual(H.runs.map(([n, a]) => [n, a.mod]), [["tab.new", "agent-page"]], "the page's tab"); assert.deepEqual(H.closed, ["o1"], "the dialog goes");
  await settle(); await g.close(cx);
  const g2 = view(M, { role: "guide", overlay: "o2" }); await settle();
  assert.match(render(g2), /題q2/, "opened again: the question it was on, not the first");
  await g2.close(cx);
  // a web address: the browser, the dialog goes too
  H.store["kit.machines.v1"] = guideRows(M, [gq("q3", 5, { pages: [{ url: "https://example.test/x", title: "網頁" }] })]);
  const g3 = view(M, { role: "guide", overlay: "o3" }); await settle(); render(g3);
  H.props = { role: "guide", overlay: "o3" }; H.closed = []; H.calls = [];
  H.clicks[H.ids.find((x) => /^kit-office-page-.*-0$/.test(x))]({}, cx);
  assert.ok(H.calls.some((c) => c.argv.includes("https://example.test/x")), "opened in the browser"); assert.deepEqual(H.closed, ["o3"]);
  await g3.close(cx);
  // a step's web address (kit pending add --open <url>): 打開, the step's own button, in the browser; the dialog stays
  const url = "https://home.example.test:8765/tradetest/start";
  H.store["kit.machines.v1"] = guideRows(M, [gq("q4", 5, { steps: [{ text: "打開確認頁，按同意", open: { url, title: "start", path: null } }], check: "確認頁按了同意" })]);
  const g4 = view(M, { role: "guide", overlay: "o4" }); await settle(); let o4 = render(g4);
  assert.match(o4, /打開確認頁，按同意\n打開\n在瀏覽器開/); assert.doesNotMatch(o4, /看說明頁：start/, "not 看說明頁：<the address's last part>");
  assert.doesNotMatch(o4, /kit 會自己發現/);
  const bid = H.ids.find((x) => /^kit-office-step-open-.*-0$/.test(x));
  H.props = { role: "guide", overlay: "o4" }; H.closed = []; H.calls = [];
  H.clicks[bid]({}, cx);
  assert.ok(H.calls.some((c) => c.argv.includes(url)), "the browser"); assert.deepEqual(H.closed, [], "the dialog stays (the browser is outside Herdr)");
  assert.match(render(g4), /在瀏覽器開\n做好了 kit 會自己發現/, "its check: kit finds it done");
  await g4.close(cx);
});
test("有一件要你做 and the Dock (kit mod 1.106, #256): first load records (no toast for the backlog); a new question one toast that opens 帶我走 on it; several in a turn one 「有 N 件」; a machine first read records; the Dock's number set only when it changes", async (M) => {
  fresh(); fakeKit({ api: "1.46" }); H.badges = [];
  const O = M.office, at0 = Date.now(), t = (n) => at0 + n * 10000;
  H.hcAnswer = (a) => (a[0] === "doc" ? { code: 0, stdout: JSON.stringify({ value: null, version: 0 }), stderr: "" } : null);
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5), gq("q2", 50)]);
  O.asksTick(cx, t(0)); await settle();
  assert.deepEqual(H.notes, [], "the backlog: no toast"); assert.deepEqual(H.badges, ["2"]);
  O.asksTick(cx, t(0) + 1000); assert.deepEqual(H.badges, ["2"], "too soon: nothing");
  O.asksTick(cx, t(1)); await settle(); assert.deepEqual(H.notes, []); assert.deepEqual(H.badges, ["2"], "same number: not set again");
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5), gq("q2", 50), gq("q3", 0, { what: `要你同意：${"很長的一句".repeat(30)}` })]);
  O.asksTick(cx, t(2)); await settle();
  assert.equal(H.notes.length, 1); assert.equal(H.notes[0].title, "有一件要你做"); assert.ok(H.notes[0].body.length <= 80 && H.notes[0].body.startsWith("很長的一句"));
  assert.deepEqual(H.notes[0].action, { name: "kit.guide:srv|q3" }); assert.deepEqual(H.badges, ["2", "3"]);
  O.asksTick(cx, t(3)); await settle(); assert.equal(H.notes.length, 1, "once per question");
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5), gq("q4", 0), gq("q5", 0)]);
  O.asksTick(cx, t(4)); await settle();
  assert.equal(H.notes.length, 2); assert.equal(H.notes[1].title, "有 2 件要你做"); assert.deepEqual(H.notes[1].action, { name: "kit.guide" });
  // a machine read for the first time: what waits there is recorded, not told
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5), gq("q4", 0), gq("q5", 0)], [{ key: "m:box", machine: "box", state: "ok", api: "1.46", hasStatus: true, pending: [gq("b1", 9, { machine: "box" })], tasks: [] }]);
  O.asksTick(cx, t(5)); await settle(); assert.equal(H.notes.length, 2); assert.deepEqual(H.badges.at(-1), "4");
  // none left: the Dock cleared once
  H.store["kit.machines.v1"] = guideRows(M, []); O.asksTick(cx, t(6)); O.asksTick(cx, t(7)); await settle();
  assert.deepEqual(H.badges.slice(-2), ["4", null]);
  // not read yet (a fresh start): neither a 0 nor anything told
  fresh(); H.badges = []; O.asksTick(cx, t(8)); assert.deepEqual([H.badges, H.notes], [[], []]);
});
test("有一件要你做 from kit's notice.kit-ask (kit 0.32.34, kit mod 1.106): Herdr core's doc read on each machine every 30 s; a new id the toast (its body, 帶我走 on its ask); a machine with the doc no longer by ids; told once whichever saw it first", async (M) => {
  fresh(); fakeKit({ api: "1.46" }); H.badges = [];
  const O = M.office, at0 = Date.now(), t = (n) => at0 + n * 30000, doc = { srv: null, "": null };
  H.hcAnswer = (a) => (a[0] === "doc" && a[1] === "get" && a[2] === "notice.kit-ask" ? { code: 0, stdout: JSON.stringify({ value: doc[a.includes("--on") ? a[a.indexOf("--on") + 1] : ""], version: 1 }), stderr: "" } : null);
  doc.srv = { id: "n1", title: "有一件要你做", body: "舊的", task: 7, ask: "q1" };
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5)]);
  O.asksTick(cx, t(0)); await settle();
  assert.deepEqual(H.calls.filter((c) => c.argv[0] === "hc").map((c) => c.argv.slice(1)).sort(), [["doc", "get", "notice.kit-ask", "--json"], ["doc", "get", "notice.kit-ask", "--json", "--on", "srv"]]);
  assert.deepEqual(H.notes, [], "first read: recorded");
  doc.srv = { id: "n2", title: "有一件要你做", body: "要上線 web：按同意就上", task: 7, ask: "q2" };
  H.calls = []; O.asksTick(cx, t(0) + 20000); await settle(); assert.equal(H.calls.filter((c) => c.argv[0] === "hc").length, 0, "not again within 30 s");
  O.asksTick(cx, t(1)); await settle();
  assert.deepEqual(H.notes.map((n) => [n.title, n.body, n.action.name]), [["有一件要你做", "要上線 web：按同意就上", "kit.guide:srv|q2"]]);
  // srv now speaks through the doc: its new question in the list is not told again, nor one told by the doc
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5), gq("q2", 0), gq("q3", 0)]);
  O.asksTick(cx, t(2)); await settle(); assert.equal(H.notes.length, 1);
  // this computer (no doc yet: an older kit): by ids; then its doc names the same question: not twice
  H.store["kit.machines.v1"].rows[1].pending = [{ kind: "owner", id: "h1", what: "要你同意：本機", since: Date.now(), choices: ["好"] }];
  O.asksTick(cx, t(3)); await settle(); assert.equal(H.notes.length, 2); assert.deepEqual(H.notes[1].action, { name: "kit.guide:|h1" });
  doc[""] = { id: "n9", title: "有一件要你做", body: "本機", ask: "h1" };
  O.asksTick(cx, t(4)); await settle(); assert.equal(H.notes.length, 2, "told once");
  // a machine whose hc can't read docs (an older core): ids, as before
  H.hcAnswer = () => ({ code: 1, stdout: "", stderr: "unknown command doc" });
  O.asksTick(cx, t(5)); await settle(); assert.equal(H.notes.length, 2);
});

// ---------- an agent in a space (place.js, agents.js): kit open in a new tab there (kit 0.17.0 there) ----------
const AGENTS = { kit: "0.5.0", tools: ["claude", "codex"], available: {}, agents: [{ name: "reviewer", description: "看 PR", rules: [], skills: [], mcp: [], source: "team", path: "/s/agents/reviewer.md" }] };
const OPEN_ARGV = (agent = "reviewer", tool = "claude") => ["kit", "open", tool, "--agent", agent, "--tab-env", "HC_TERMINAL_ID", ...(tool === "codex" ? ["--", "--no-daemon"] : [])];
// a fake kit 0.17 (kit api 1.22 on this computer and those machines) answering kit tab list --json with tabs(on)
function openKit(machines = [], tabs = () => []) {
  fakeKit({ api: "1.22", agents: AGENTS });
  H.answer = tabKit(H.answer, tabs);
  H.store["kit.api.v1"] = API_22(...machines);
}
// once armed (the Agents panel's own load reads it before), kit tab list answers only when the test says (release),
// or never: the task waits on it as long as it likes. Released, it answers at once again (the reload after it too)
function slowTabs(forever = false) {
  const s = { armed: false, waiting: [], release: () => { s.armed = false; s.waiting.splice(0).forEach((f) => f()); } };
  const base = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (!s.armed || a[0] !== "tab" || a[1] !== "list") return base(argv, on);
    return new Promise((r) => { if (!forever) s.waiting.push(() => r(base(argv, on))); });
  };
  return s;
}
const newTabs = () => H.runs.filter((r) => r[0] === "tab.new");
const pickSpace = (v, id = "s1") => { render(v); H.clicks["place-reviewer"]({}, cx); render(v); H.clicks[`place-reviewer-${id}`]({}, cx); };
// a newer Herdr: nextDrop hands out these drops, then stops (as when the panel closes: the loop ends); the layout has
// Herdr's Spaces list to drop on
const SPACES_LIST = { id: "root", children: [{ id: "sidebar", children: [{ id: "spaces", type: "block", content: { mod: "spaces" } }] }] };
function dropping(drops) {
  H.layout = SPACES_LIST;
  const q = [...drops];
  globalThis.__stubs.nextDrop = async () => { if (!q.length) throw new Error("closed"); return q.shift(); };
}
test("place: what a card carries, what a drop is read as", ({ place: P }) => {
  assert.equal(P.dragPayload({ name: "reviewer", source: "team" }, "codex"), '{"agent":"reviewer","source":"team","tool":"codex"}');
  assert.deepEqual(P.readPayload(P.dragPayload({ name: "reviewer" })), { agent: "reviewer", tool: "claude" });
  assert.deepEqual(P.readPayload('{"agent":"a-1","tool":"vim"}'), { agent: "a-1", tool: "claude" });
  for (const bad of ["x", "", null, '{"agent":"../x"}', '{"agent":"Big"}', '{"name":"a"}', "[1]"]) assert.equal(P.readPayload(bad), null, String(bad));
});
test("agents, a newer Herdr: cards are draggable (payload, its name as the label), no 放到 space… button; a drop runs kit open on the space's machine, in a new tab in its folder", async (M) => {
  fresh();
  const space = { id: "box/s2", machine: "box", name: "proj", folder: "/home/amy/proj" };
  dropping([{ payload: "not one of ours", space }, { payload: M.place.dragPayload({ name: "reviewer", source: "team" }, "codex"), space }]);
  openKit(["box"]);
  const v = view(M, { role: "agents" }); await settle(); await tick();
  assert.deepEqual(newTabs(), [["tab.new", { name: "reviewer", space: "box/s2", folder: "/home/amy/proj", argv: OPEN_ARGV("reviewer", "codex"), icon: logoPath(M, "reviewer") }]],
    "the payload that isn't an agent card does nothing; Codex in Herdr: --no-daemon, so its commands run in Herdr's terminal");
  assert.deepEqual(kitCalls("tab").filter((c) => c.on === "box").map(tabArgs), [["tab", "list", "--json"]], "kit tab list there first");
  assert.equal(kitCalls("place").length, 0, "no kit place");
  assert.ok(H.writes.some(([p]) => p === `/Users/amy/.config/herdr-app/${logoPath(M, "reviewer")}`), "its logo's SVG is written first");
  const done = H.notes.at(-1);
  assert.equal(done.level, "success"); assert.match(done.title, /reviewer 放到 proj 了/); assert.match(done.body, /kit open/);
  assert.equal(H.notes[0].level, "info", "progress first"); assert.equal(H.notes[0].body, "kit open codex --agent reviewer（在 box）");
  assert.equal(H.store["kit.busy"] ?? null, null, "the lock is given back");
  render(v);
  assert.deepEqual(H.drags.map((d) => d.slice(1)), [['{"agent":"reviewer","source":"team","tool":"claude"}', "reviewer"]], "one card, its payload and label");
  assert.match(render(v), /拖到 Agents 或 Spaces 面板的 space 上[\s\S]*kit open/);
  assert.doesNotMatch(render(v), /放到 space…/, "dragging says where: no 放到 space… button");
});
test("bots: a tab's icon is the logo cropped to a square just around the drawing (as big as the programs' icons); the page's logo keeps its room", ({ bots: B }) => {
  const box = (svg) => /viewBox="([^"]+)"/.exec(svg)[1].split(" ").map(Number);
  const b = { animal: "bear", color: null };
  assert.deepEqual(box(B.botSvg(b)), [0, 0, 128, 128]);
  const [x, y, w, h] = box(B.botSvg(b, true));
  assert.equal(w, h, "square");
  assert.ok(w < 110 && w > 60, `about the drawing: ${w}`);
  const pts = [...B.botSvg(b, true).matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(pts.every(([px, py]) => px >= x - 0.2 && px <= x + w + 0.2 && py >= y - 0.2 && py <= y + h + 0.2), "all of it inside");
  assert.equal(B.botSvg(b, true).replace(/viewBox="[^"]+"/, ""), B.botSvg(b).replace(/viewBox="[^"]+"/, ""), "the same drawing");
});
test("place: the tab's own icon is the agent's logo; an older Herdr that doesn't know icon opens it without; other errors stay", ({ place: P }) => {
  fresh();
  P.openTab({ name: "a", space: "s1" }, "data/kit/bots/v2/fox.svg");
  assert.deepEqual(H.runs, [["tab.new", { name: "a", space: "s1", icon: "data/kit/bots/v2/fox.svg" }]]);
  fresh();
  H.runFail = (_n, a) => (a.icon ? new Error("tab.new: unknown argument(s): icon; valid arguments: name, space, folder, argv, task, mod, props") : null);
  P.openTab({ name: "a", space: "s1" }, "data/kit/bots/v2/fox.svg");
  assert.deepEqual(H.runs.map((r) => r[1]), [{ name: "a", space: "s1", icon: "data/kit/bots/v2/fox.svg" }, { name: "a", space: "s1" }]);
  fresh();
  H.runFail = () => new Error("no space \"s9\"");
  assert.throws(() => P.openTab({ name: "a", space: "s9" }, "data/kit/bots/v2/fox.svg"), /no space/);
  assert.equal(H.runs.length, 1, "not tried again: icon wasn't the trouble");
  fresh();
  P.openTab({ name: "a", space: "s1" }, null);
  assert.deepEqual(H.runs, [["tab.new", { name: "a", space: "s1" }]], "no logo: no icon");
  H.runFail = null;
});
test("place: one of each agent per space: its running tab there (kit tab list) is shown, no new tab, no toast but the progress one; an agent Herdr hasn't heard from counts by the program in front", async (M) => {
  const P = M.place;
  const s1 = { id: "s1", machine: null, name: "web", folder: "/Users/amy/web" };
  const tabs = [{ tab: "t9", agent: "reviewer", live: true }, { tab: "t7", agent: "reviewer", live: true }];
  fresh();
  // an agent that never reported to Herdr (agents() lacks it, or shows its shell): the program in front decides
  H.agents = [];
  H.terminals = [{ address: "t7", labels: { "herdr.space": "s1", "herdr.tab": "tb7" }, foreground: { argv: ["claude", "a question"] } }];
  assert.deepEqual(P.tabHere(s1, "reviewer", tabs), { tab: "tb7", address: "t7" }, "claude in front counts");
  H.terminals[0].foreground = { argv: ["/bin/zsh"] };
  assert.equal(P.tabHere(s1, "reviewer", tabs), null, "a shell doesn't");
  // #1434: on another machine too, where the terminal's labels have the ids without the machine (this window: srv/s1)
  H.terminals = [{ address: "srv/t7", labels: { "herdr.space": "s1", "herdr.tab": "tb7", "kit.role": "reviewer" }, foreground: { argv: ["claude"] } }];
  assert.deepEqual(P.tabHere({ id: "srv/s1", machine: "srv" }, "reviewer", tabs), { tab: "srv/tb7", address: "srv/t7" }, "another machine's silent one is shown, not opened again");
  assert.equal(P.tabHere(s1, "reviewer", tabs), null, "this computer's space of the same id: not it");
  // through placeAgent: shown, nothing else
  openKit([], () => tabs);
  H.agents = [{ address: "t9", space: "s1", tab: "tb9" }]; H.terminals = [{ address: "t9" }];
  assert.equal(P.placeAgent("reviewer", s1, "claude", cx), true);
  await settle();
  assert.deepEqual(H.runs, [["tab.select", { id: "tb9" }]]);
  assert.equal(kitCalls("place").length, 0); assert.deepEqual(H.notes.filter((n) => n.level !== "info"), []);
  assert.match(H.store["kit.agents.msg"].text, /reviewer 已經在 web 開著了（t9）/);
  assert.equal(H.store["kit.busy"] ?? null, null, "the lock is given back");
  // with a first message (the Gerrit panel's question): it goes to the one already there
  H.runs = [];
  H.hcAnswer = (a) => (a[0] === "send" ? { code: 0, stdout: "", stderr: "" } : null);
  assert.equal(P.placeAgent("reviewer", s1, "claude", cx, "Gerrit 面板", {}, "/gerrit-review 7"), true);
  await settle();
  assert.deepEqual(H.calls.filter((c) => c.argv[1] === "send").map((c) => c.argv), [["hc", "send", "t9", "/gerrit-review 7"]]);
  assert.deepEqual(newTabs(), []);
  assert.deepEqual(H.notes.filter((n) => n.level !== "info"), [], "sent: nothing to say");
});
test("place: while dragging, the spaces where that agent already runs are refused (ids one per line, and the chip's text there)", async (M) => {
  const P = M.place;
  fresh();
  H.spaces = [{ id: "s1", name: "web", folder: "/Users/amy/web" }, { id: "s2", name: "api", folder: "/Users/amy/api" },
    { id: "b/s3", machine: "b", name: "ops", folder: "/home/amy/ops" }, { id: "o/s4", machine: "old", name: "old", folder: "/o" }];
  H.agents = [{ address: "t9", space: "s1", tab: "tb9" }, { address: "b/t2", space: "b/s3", tab: "b/tb2" }, { address: "t7", space: "s2", tab: "tb7" },
    { address: "old/t4", space: "o/s4", tab: "o/tb4" }];
  openKit(["b"], (on) => (on === "b" ? [{ tab: "t2", agent: "reviewer", live: true }] : on === "old" ? [{ tab: "t4", agent: "reviewer", live: true }]
    : [{ tab: "t9", agent: "reviewer", live: true }, { tab: "t7", agent: "writer", live: true }]));
  H.store["kit.api.v1"].old = { ok: true, kind: "ok", api: "1.21", at: Date.now() };
  for (const m of [null, "b", "old"]) await M.common.tabList(m);
  assert.deepEqual(P.openSpaces("reviewer"), ["s1", "b/s3"], "where it runs, by the last kit tab list there; another agent's tab and an older kit's machine don't count");
  assert.deepEqual(P.openSpaces("tester"), []);
  dropping([]);   // a newer Herdr
  const el = (args) => ({ on_drag: (...a) => { args.push(a); return "dragged"; } });
  let got = [];
  assert.equal(P.draggable(el(got), { name: "reviewer", source: "team" }, "claude"), "dragged");
  assert.deepEqual(got, [['{"agent":"reviewer","source":"team","tool":"claude"}', "reviewer", "s1\nb/s3", "reviewer 已經在這個 space 開著了"]]);
  got = [];
  P.draggable(el(got), { name: "tester" }, "claude");
  assert.deepEqual(got, [['{"agent":"tester","source":"","tool":"claude"}', "tester"]], "nowhere yet: payload and label only");
});
test("agents: dropped at a place among the space's tabs (a newer Herdr's index), the new tab is moved there; without one it stays last", async (M) => {
  for (const [index, moves] of [[2, [["tab.move", { id: "tb7", index: 2 }]]], [null, []]]) {
    fresh();
    const space = { id: "s1", machine: null, name: "web", folder: "/Users/amy/web", index: 4 };
    H.runAnswer = (n) => (n === "tab.new" ? { space: "s1", tab: "tb7", terminal: "t7" } : null);
    dropping([{ payload: M.place.dragPayload({ name: "reviewer" }), space, index }]);
    openKit();
    view(M, { role: "agents" }); await settle(); await tick();
    assert.equal(H.runs[0][0], "tab.new");
    assert.deepEqual(H.runs.slice(1), moves, "the space's own index (its place among spaces) isn't the tab's");
  }
});
test("agents: put in a space whose kit is older than 0.17.0 (kit api < 1.22): said to update kit there, no kit place, no tab, no lock; not known yet: kit api asked there first", async (M) => {
  const P = M.place, now = Date.now();
  for (const [machine, api, answer, want, asked] of [
    [null, { "": { ok: true, kind: "ok", api: "1.21", at: now } }, "1.21", /^這台的 kit 太舊：要 kit 0\.17\.0 以上（在這台打 kit self-update）$/, false],
    ["box", { box: { ok: true, kind: "ok", api: "1.3", at: now } }, "1.3", /^那台的 kit 太舊：要 kit 0\.17\.0 以上（在那台打 kit self-update）$/, false],
    ["box", { box: { ok: false, kind: "old", api: null, at: now } }, null, /^那台的 kit 太舊/, false],
    ["box", {}, "1.21", /^那台的 kit 太舊/, true]]) {
    fresh();
    fakeKit({ api: answer, agents: AGENTS }); H.store["kit.api.v1"] = api;
    assert.equal(P.placeAgent("reviewer", { id: machine ? `${machine}/s1` : "s1", machine, name: "web", folder: "/w" }, "claude", cx), true);
    if (!asked) assert.equal(H.store["kit.busy"] ?? null, null, "no lock taken");
    await settle();
    assert.equal(kitCalls("api").length, asked ? 1 : 0, machine ?? "here");
    assert.deepEqual([kitCalls("place").length, kitCalls("tab").length, newTabs().length], [0, 0, 0]);
    const n = H.notes.at(-1);
    assert.equal(n.level, "error"); assert.match(n.body, want); assert.match(H.store["kit.agents.msg"].text, want);
    assert.equal(H.store["kit.busy"] ?? null, null);
  }
  // not known yet, and no kit to ask: kit api's own words
  fresh(); fakeKit({ missing: true }); H.store["kit.api.v1"] = {};
  P.placeAgent("reviewer", { id: "s1", machine: null, name: "web", folder: "/w" }, "claude", cx); await settle();
  assert.match(H.notes.at(-1).body, /找不到 kit/); assert.equal(newTabs().length, 0);
});
test("agents, a newer Herdr whose layout lists no spaces (jay's: kit's 辦公室 column in the sidebar; Herdr's main): nothing to drop on, so no drag and the 放到 space… button", async (M) => {
  fresh();
  dropping([]);
  H.layout = { id: "root", children: [{ id: "sidebar", children: [{ id: "kit-office-nav", type: "block", content: { mod: "kit", props: { role: "office-nav" } } }, { id: "side", type: "block", content: { mod: "sheet-side", props: { part: "spaces" } } }] }] };
  H.spaces = [{ id: "s1", name: "web", machine: null, folder: "/Users/amy/web" }];
  openKit([]);
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const shown = render(v);
  assert.deepEqual(H.drags, []);
  assert.match(shown, /按「放到 space…」/); assert.doesNotMatch(shown, /拖到/);
  H.clicks["place-reviewer"]({}, cx);
  assert.match(render(v), /web/);
});
test("agents, an older Herdr (no nextDrop): nothing draggable, no drop loop; 放到 space… lists the spaces, a click opens it there", async (M) => {
  fresh();
  H.spaces = [{ id: "s1", name: "web", machine: null, folder: "/Users/amy/web" }, { id: "w/s3", name: "win", machine: "winbox", folder: "C:\\src" }];
  openKit(["winbox"]);
  const v = view(M, { role: "agents" }); await settle(); await tick();
  let shown = render(v);
  assert.deepEqual(H.drags, []);
  assert.match(shown, /按「放到 space…」/); assert.doesNotMatch(shown, /拖到/);
  H.clicks["place-reviewer"]({}, cx);
  shown = render(v);
  assert.match(shown, /web/); assert.match(shown, /winbox · C:\\src/); assert.match(shown, /kit open --agent reviewer/);
  H.clicks["place-reviewer-w/s3"]({}, cx); await settle();
  assert.deepEqual(kitCalls("tab").filter((c) => c.on === "winbox").map(tabArgs), [["tab", "list", "--json"]]);
  assert.deepEqual(newTabs()[0][1], { name: "reviewer", space: "w/s3", folder: "C:\\src", argv: OPEN_ARGV(), icon: logoPath(M, "reviewer") });
  assert.ok(!ids(v).includes("place-reviewer-s1"), "the picker closes");
  render(v); H.clicks["place-reviewer"]({}, cx); render(v); H.clicks["place-cancel-reviewer"]({}, cx);
  assert.ok(!ids(v).includes("place-reviewer-s1"));
});
const runTimers = async () => { for (const f of [...timers]) f(cx); await new Promise((r) => setTimeout(r, 20)); };
test("agents: the panel closed while kit open is under way (the task cancelled, no finally): its close gives the lock back and says the tab wasn't opened", async (M) => {
  fresh();
  H.spaces = [{ id: "s1", name: "web", machine: null, folder: "/Users/amy/web" }];
  openKit(); const s = slowTabs(true);
  const v = view(M, { role: "agents" }); await settle(); await tick();
  s.armed = true; pickSpace(v);
  await cancelTasks();
  M.common.markChanged(null);   // kit's reads under way are shared until a change: the next one isn't the one that never answers
  assert.equal(H.store["kit.busy"].label, "放 reviewer");
  assert.ok(v.part.mine, "its lock id kept by the copy");
  await v.close(cx);
  assert.equal(H.store["kit.busy"] ?? null, null, "not grey for 3 minutes");
  assert.equal(H.store["kit.agents.msg"].text, M.place.CLOSED_TEXT);
  assert.equal(H.store["kit.agents.msg"].ok, false);
  assert.equal(H.notes.at(-1).level, "error"); assert.equal(H.notes.at(-1).body, "視窗關了，分頁沒開：再放一次");
  assert.equal(newTabs().length, 0);
});
test("agents window: a place is handed to the tab-bar button, so closing the window doesn't cancel it; no button: the window runs it itself; closed before anyone took it: said", async (M) => {
  fresh();
  const space = { id: "s1", name: "web", machine: null, folder: "/Users/amy/web" };
  H.spaces = [space];
  openKit(); let s = slowTabs();
  const button = view(M, { role: "agents-toggle" });
  const win = view(M, { role: "agents", overlay: "o1" }); await settle(); await tick();
  s.armed = true; pickSpace(win);
  assert.equal(H.store["kit.busy"] ?? null, null, "handed over, not run in the window");
  assert.equal(H.store["kit.place.ask"].length, 1);
  render(button); await runTimers();   // the button takes it (Herdr draws it again after the write: kit mod 1.130, its tick looks after a draw)
  assert.deepEqual(H.store["kit.place.ask"], []);
  assert.equal(win.part.mine ?? null, null); assert.ok(button.part.mine, "the button holds the lock");
  await win.close(cx);
  assert.equal(H.store["kit.agents.msg"] ?? null, null, "nothing to say: the button has it");
  assert.equal(H.store["kit.busy"].label, "放 reviewer");
  s.release(); await settle();
  assert.deepEqual(newTabs()[0][1], { name: "reviewer", space: "s1", folder: "/Users/amy/web", argv: OPEN_ARGV(), icon: logoPath(M, "reviewer") });
  assert.equal(H.store["kit.busy"] ?? null, null);
  assert.match(H.store["kit.agents.msg"].text, /在 web 開了 reviewer（kit open）/);
  H.afters.splice(0).forEach((f) => f(cx)); await settle();
  assert.equal(newTabs().length, 1, "the window's fallback finds it taken");
  // the button closed while it runs it: the same as any copy
  fresh(); H.spaces = [space]; openKit(); s = slowTabs(true);
  const b2 = view(M, { role: "agents-toggle" });
  const w2 = view(M, { role: "agents", overlay: "o1" }); await settle(); await tick();
  s.armed = true; pickSpace(w2);
  render(b2); await runTimers(); await cancelTasks();
  M.common.markChanged(null);   // kit's reads under way are shared until a change: the next one isn't the one that never answers
  await b2.close(cx);
  assert.equal(H.store["kit.busy"] ?? null, null); assert.equal(H.store["kit.agents.msg"].text, M.place.CLOSED_TEXT);
  // no button (a layout without it): after ASK_WAIT the window runs it itself
  fresh(); H.spaces = [space]; openKit();
  const w3 = view(M, { role: "agents", overlay: "o1" }); await settle(); await tick();
  pickSpace(w3);
  assert.equal(newTabs().length, 0);
  H.afters.splice(0).forEach((f) => f(cx)); await settle();
  assert.equal(newTabs().length, 1);
  assert.deepEqual(H.store["kit.place.ask"], []);
  // closed before anyone took it: taken back, said
  fresh(); H.spaces = [space]; openKit();
  const w4 = view(M, { role: "agents", overlay: "o1" }); await settle(); await tick();
  pickSpace(w4);
  await w4.close(cx);
  assert.deepEqual(H.store["kit.place.ask"], []); assert.equal(H.store["kit.agents.msg"].text, M.place.CLOSED_TEXT);
  const late = view(M, { role: "agents-toggle" }); await runTimers();
  assert.equal(newTabs().length, 0, "nobody runs it later");
  // an ask too old (Herdr quit before anyone took it) is dropped, never run
  H.store["kit.place.ask"] = [{ id: "x", agent: "reviewer", space, tool: "claude", label: "放到 space", at: Date.now() - M.place.ASK_OLD - 1 }];
  render(late); await runTimers();
  assert.equal(newTabs().length, 0); assert.deepEqual(H.store["kit.place.ask"], []);
});
test("another mod's place ask (the Gerrit panel's) with a first message: the tab-bar button runs it, tab.new carries it as task", async (M) => {
  fresh();
  const space = { id: "s1", name: "web", machine: null, folder: "/Users/amy/web" };
  H.spaces = [space]; openKit();
  const tg = view(M, { role: "agents-toggle" }); await settle(); await tick();
  H.store["kit.place.ask"] = [{ id: "g1", agent: "gerrit", space, tool: "claude", label: "Gerrit 面板", at: Date.now(), task: "/gerrit-review 7 2 https://g/c/p/+/7" }];
  render(tg); await runTimers(); await settle();   // the write draws the button again (kit mod 1.130)
  assert.deepEqual(newTabs()[0][1],
    { name: "gerrit", space: "s1", folder: "/Users/amy/web", argv: OPEN_ARGV("gerrit"), task: "/gerrit-review 7 2 https://g/c/p/+/7", icon: logoPath(M, "gerrit") });
  assert.deepEqual(H.store["kit.place.ask"], []);
});
test("FEATURES: kit 0.5.0 (api 1.3) adds 貼上 MCP 設定, 各機器的核准和來源; kit 0.17.0 (api 1.22) 把 agent 放到 space", ({ machines: X }) => {
  assert.deepEqual(X.FEATURES.filter((f) => f.api === "1.3").map((f) => [f.name, f.kit]), [["貼上 MCP 設定", "0.5.0"], ["各機器的核准和來源", "0.5.0"]]);
  assert.deepEqual(X.missing({ api: "1.2" }, { api: [1, 3] }).lacks.map((f) => f.name), ["貼上 MCP 設定", "各機器的核准和來源"]);
  assert.deepEqual(X.missing({ api: "1.13" }, { api: [1, 14] }).lacks, [{ name: "版本和舊版", kit: "0.9.0" }], "kit 0.9.0 (api 1.14)");
  assert.deepEqual(X.missing({ api: "1.21" }, { api: [1, 22] }).lacks, [{ name: "把 agent 放到 space", kit: "0.17.0" }], "kit 0.17.0 (api 1.22)");
});

// ---------- 倉庫 → MCP → ＋ 新增 → 貼上設定 (kit new mcp --config <file>) ----------
const PASTE = '{"mcpServers": {"github": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"], "env": {"GITHUB_PERSONAL_ACCESS_TOKEN": "ghp_secret123"}}}}';
const LOOK = { name: "github", source: "team", path: "/x/mcp/github.yaml", exists: false, type: "stdio",
  yaml: "command: npx\nargs: [-y, \"@modelcontextprotocol/server-github@2025.4.8\"]\nenv:\n  GITHUB_PERSONAL_ACCESS_TOKEN: ${GITHUB_PERSONAL_ACCESS_TOKEN}\n",
  secrets: [{ where: "env.GITHUB_PERSONAL_ACCESS_TOKEN", var: "GITHUB_PERSONAL_ACCESS_TOKEN" }], vars: ["GITHUB_PERSONAL_ACCESS_TOKEN"], requires: ["node"],
  packages: [{ kind: "npm", package: "@modelcontextprotocol/server-github", version: "2025.4.8", bad: "" }], warnings: ["略過了 timeout"] };
const MCP_LIST = { ...TEAM_LIST, kit: "0.5.0", items: [...TEAM_LIST.items, { kind: "mcp", name: "github", status: "unused", new: true, changed: true, source: "team", description: "", path: "/x/mcp/github.yaml" }] };
async function pastePanel(M, newAnswer, { api = "1.3" } = {}) {
  fresh(); fakeKit({ api, list: MCP_LIST }); H.files = { "/x/mcp/github.yaml": LOOK.yaml };
  const base = H.answer;
  H.answer = (argv, on) => (argv[1] === "new" ? newAnswer(argv.slice(1)) : base(argv, on));
  const v = view(M, { role: "repo" }); await settle(); await tick();
  render(v); H.clicks["tab-mcp"]({}, cx); render(v); H.clicks.new({}, cx); render(v); H.clicks["mode-paste"]({}, cx);
  return v;
}
const FILE = "/Users/amy/.config/herdr-app/kit-tmp/mcp-paste.txt";
test("MCP 貼上設定: the paste goes to kit in a file under the app's home (never an argument), blanked right after; --look shows the yaml, the variable names, the pinned package, needs, warnings", async (M) => {
  const asked = [];
  const v = await pastePanel(M, (a) => { asked.push([...a, H.files[FILE]]); return { code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" }; });
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.equal(kitCalls("new").length, 0, "nothing pasted: kit isn't asked");
  assert.match(render(v), /先把設定貼在上面的框裡/);
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.deepEqual(asked, [["new", "mcp", "--config", FILE, "--to", "team", "--look", PASTE]], "kit read the paste from the file while it ran");
  for (const c of H.calls) assert.ok(!c.argv.some((x) => String(x).includes("ghp_secret123") || String(x).includes("mcpServers")), "never an argument");
  assert.deepEqual(H.writes.filter((w) => w[0] === FILE), [[FILE, PASTE, null], [FILE, "", PASTE]], "written (a new file: it must not be there), then blanked");
  const shown = render(v);
  assert.match(shown, /GITHUB_PERSONAL_ACCESS_TOKEN: \$\{GITHUB_PERSONAL_ACCESS_TOKEN\}/);
  assert.match(shown, /每台電腦要先設定環境變數（只有名字，值各自設）：GITHUB_PERSONAL_ACCESS_TOKEN/);
  assert.match(shown, /套件 @modelcontextprotocol\/server-github 固定在 2025\.4\.8 版/);
  assert.match(shown, /它要的程式：node/); assert.match(shown, /⚠ 略過了 timeout/);
  assert.match(shown, /kit install-deps mcp github/); assert.match(shown, /送出/);
  assert.doesNotMatch(shown, /ghp_secret123/);
  assert.ok(ids(v).includes("paste-make"));
});
test("MCP 貼上設定: 建立 runs it without --look (the same paste and name), then opens the file; changed since: look again first", async (M) => {
  const asked = [];
  const v = await pastePanel(M, (a) => { asked.push(a); return a.includes("--look") ? { code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" } : { code: 0, stdout: "", stderr: "kit：已建立 mcp/github.yaml（在 team）\n" }; });
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  v.part.pasteCode().set_value(PASTE + " ");
  render(v); H.clicks["paste-make"]({}, cx); await settle();
  assert.equal(asked.length, 1, "changed after the look: not created");
  assert.match(render(v), /再按一次「看看會變成什麼」/);
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  render(v); H.clicks["paste-make"]({}, cx); await settle();
  assert.deepEqual(asked.at(-1), ["new", "mcp", "--config", FILE, "--to", "team"]);
  assert.deepEqual(H.writes.filter((w) => w[0] === FILE).at(-1), [FILE, "", PASTE]);
  assert.equal(v.part.making, null); assert.equal(v.part.pasteCode().value(), "", "the paste box is emptied");
  assert.ok(H.reads.some((r) => r[0] === "/x/mcp/github.yaml"), "the new file is opened");
  assert.match(H.store["kit.msg.repo"].text, /已建立 mcp:github（在 team）/);
});
test("MCP 貼上設定: several servers / a name not in it: pick one (re-looked with that name); bad_config, bad_name, exists in plain words; Windows: the file with \\", async (M) => {
  let answer = kitError("several_servers", "設定裡有好幾個 server，要寫名字：github、notion");
  answer.stdout = `${JSON.stringify({ error: { code: "several_servers", message: "設定裡有好幾個 server，要寫名字：github、notion", servers: ["github", "notion"] } })}\n`;
  const asked = [];
  const v = await pastePanel(M, (a) => { asked.push(a); return answer; });
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.match(render(v), /有好幾個 server：點一個/);
  answer = { code: 0, stdout: `${JSON.stringify({ ...LOOK, name: "notion" })}\n`, stderr: "" };
  render(v); H.clicks["paste-server-notion"]({}, cx); await settle();
  assert.deepEqual(asked.at(-1), ["new", "mcp", "notion", "--config", FILE, "--to", "team", "--look"]);
  assert.equal(v.part.newName.value(), "notion");
  for (const [code, want] of [["bad_config", /kit 看不懂貼上的設定[^\n]*JSON 讀不懂/], ["bad_name", /只能用小寫英文/], ["no_name", /在上面寫一個名字/]]) {
    answer = kitError(code, code === "bad_config" ? "JSON 讀不懂（是不是少了括號、逗號或引號？）" : "m");
    render(v); H.clicks["paste-look"]({}, cx); await settle();
    assert.match(render(v), want, code);
  }
  answer = { code: 0, stdout: `${JSON.stringify({ ...LOOK, exists: true })}\n`, stderr: "" };
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.match(render(v), /已經有同名的/); assert.ok(!ids(v).includes("paste-make"), "exists: nothing to create");
  fresh();
  const w = await pastePanel(M, (a) => { asked.push(a); return { code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" }; });
  H.window = { platform: "windows" }; H.appHome = "C:\\Users\\amy\\AppData\\Roaming\\herdr-app\\";
  w.part.pasteCode().set_value(PASTE);
  render(w); H.clicks["paste-look"]({}, cx); await settle();
  assert.equal(asked.at(-1)[asked.at(-1).indexOf("--config") + 1], "C:\\Users\\amy\\AppData\\Roaming\\herdr-app\\kit-tmp\\mcp-paste.txt");
});
// a task Herdr cancels (its copy closed): what it awaits never settles, so neither does the rest of it (no finally)
const never = () => new Promise(() => {});
const cancelTasks = async () => { H.tasks.splice(0); await new Promise((r) => setTimeout(r, 20)); };
const shCalls = (re) => H.calls.filter((c) => c.argv[0] === "sh" && re.test(c.argv[2] ?? ""));
test("MCP 貼上設定: its folder made private first (Mac / Linux: umask 077, 0700, the file 0600); refused, nothing is written", async (M) => {
  const v = await pastePanel(M, () => ({ code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" }));
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  const [mk] = shCalls(/umask 077/);
  assert.ok(mk, "kit-tmp made by sh");
  assert.match(mk.argv[2], /umask 077 && mkdir -p "\$1" && chmod 700 "\$1" && touch "\$2" && chmod 600 "\$2"/);
  assert.deepEqual(mk.argv.slice(3), ["sh", "/Users/amy/.config/herdr-app/kit-tmp", FILE], "paths as arguments, never in the script");
  assert.ok(H.calls.indexOf(mk) < H.calls.findIndex((c) => c.argv[1] === "new"), "before kit runs");
  // sh refuses: the paste is not written, and kit isn't run
  const base = H.answer;
  H.answer = (argv, on) => (argv[0] === "sh" && /umask/.test(argv[2]) ? { code: 1, stdout: "", stderr: "chmod: Operation not permitted" } : base(argv, on));
  H.writes = []; const n = kitCalls("new").length;
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.deepEqual(H.writes.filter((w) => w[1] === PASTE), [], "not written");
  assert.equal(kitCalls("new").length, n);
  assert.match(render(v), /沒辦法設成只有自己能讀，貼上的設定沒寫進去[\s\S]*Operation not permitted/);
  // Windows: the profile is the user's already: no sh
  const w = await pastePanel(M, () => ({ code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" }));
  H.window = { platform: "windows" };
  w.part.pasteCode().set_value(PASTE);
  render(w); H.clicks["paste-look"]({}, cx); await settle();
  assert.equal(H.calls.filter((c) => c.argv[0] === "sh").length, 0);
  assert.ok(H.writes.some((x) => x[1] === PASTE));
});
test("MCP 貼上設定: the panel closed while kit reads the paste (the task cancelled, no finally): close() empties it (sh : >), blanks it over what it reads, gives the lock back", async (M) => {
  const v = await pastePanel(M, () => never());
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx);
  await cancelTasks();
  assert.equal(H.files[FILE], PASTE, "kit has it");
  assert.equal(H.store["kit.busy"].label, "看設定");
  await v.close(cx);
  const [cut] = shCalls(/^: > "\$1"$/);
  assert.deepEqual(cut?.argv.slice(3), ["sh", FILE], "emptied by exec (at quit only exec is sure to run)");
  assert.deepEqual(H.writes.at(-1), [FILE, "", PASTE], "and blanked over what was read");
  assert.equal(H.files[FILE], "");
  assert.equal(H.store["kit.busy"] ?? null, null, "the lock given back");
  // 建立 cancelled the same way
  const w = await pastePanel(M, (a) => (a.includes("--look") ? { code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" } : never()));
  w.part.pasteCode().set_value(PASTE);
  render(w); H.clicks["paste-look"]({}, cx); await settle();
  render(w); H.clicks["paste-make"]({}, cx);
  await cancelTasks();
  assert.equal(H.files[FILE], PASTE);
  await w.close(cx);
  assert.equal(H.files[FILE], ""); assert.equal(H.store["kit.busy"] ?? null, null);
  // nothing in use: close leaves the file alone
  const u = await pastePanel(M, () => ({ code: 0, stdout: "{}", stderr: "" }));
  const n = H.writes.length, cuts = shCalls(/^: >/).length;
  await u.close(cx);
  assert.equal(H.writes.length, n); assert.equal(shCalls(/^: >/).length, cuts);
});
test("MCP 貼上設定: a paste left from a task that never finished (Herdr quit) is blanked when the panel starts, unless a paste is under way elsewhere", async (M) => {
  fresh(); fakeKit({ api: "1.3", list: MCP_LIST }); H.files = { [FILE]: PASTE };
  view(M, { role: "repo" }); await settle();
  assert.equal(H.files[FILE], ""); assert.deepEqual(H.writes, [[FILE, "", PASTE]]);
  fresh(); fakeKit({ api: "1.3", list: MCP_LIST }); H.files = { [FILE]: "" };
  view(M, { role: "repo" }); await settle();
  assert.deepEqual(H.writes, [], "blank already: nothing written");
  fresh(); fakeKit({ api: "1.3", list: MCP_LIST }); H.files = { [FILE]: PASTE };
  H.store["kit.busy"] = { label: "看設定", at: Date.now(), ttl: 120000, id: "other", build: M.common.BUILD };
  view(M, { role: "repo" }); await settle();
  assert.equal(H.files[FILE], PASTE, "another copy's kit is reading it");
  fresh(); fakeKit({ api: "1.3", list: MCP_LIST }); H.files = { [FILE]: PASTE };
  view(M, { role: "repo-toggle" }); view(M, { role: "editor" }); await settle();
  assert.equal(H.files[FILE], PASTE, "only the panel does it");
});
test("MCP 貼上設定: blanked over what the file holds now (a lone surrogate comes back as U+FFFD); a blank that fails is said, never swallowed", async (M) => {
  const v = await pastePanel(M, () => ({ code: 0, stdout: `${JSON.stringify(LOOK)}\n`, stderr: "" }));
  v.part.pasteCode().set_value(PASTE + "\uD800");
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.equal(H.files[FILE], "", "blank, though it didn't read back as written");
  assert.deepEqual(H.writes.at(-1), [FILE, "", PASTE + "�"]);
  assert.ok(!H.notes.some((n) => n.level === "error"));
  H.writeFail = (p, text) => p === FILE && text === "";
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  const n = H.notes.at(-1);
  assert.equal(n.level, "error"); assert.match(n.body, /沒能從 \/Users\/amy\/\.config\/herdr-app\/kit-tmp\/mcp-paste\.txt 清掉（Permission denied[^）]*）：裡面可能有 token，請自己刪掉這個檔案/);
  assert.match(H.store["kit.msg.repo"].text, /請自己刪掉這個檔案/);
  assert.equal(H.store["kit.busy"] ?? null, null);
});
test("MCP 貼上設定: a server picked from the paste is shown as written there and sent as kit's name (MCP_DOCKER -> mcp-docker)", async (M) => {
  const R = M.repo;
  assert.deepEqual(["MCP_DOCKER", "github", "--My  Server--", "a.b_c", "ÉX", "数"].map(R.serverName), ["mcp-docker", "github", "my-server", "a-b-c", "x", "数"]);
  let answer = { code: 1, stdout: `${JSON.stringify({ error: { code: "several_servers", message: "m", servers: ["MCP_DOCKER", "notion"] } })}\n`, stderr: "" };
  const asked = [];
  const v = await pastePanel(M, (a) => { asked.push(a); return answer; });
  v.part.pasteCode().set_value(PASTE);
  render(v); H.clicks["paste-look"]({}, cx); await settle();
  assert.match(render(v), /MCP_DOCKER/);
  answer = { code: 0, stdout: `${JSON.stringify({ ...LOOK, name: "mcp-docker" })}\n`, stderr: "" };
  render(v); H.clicks["paste-server-MCP_DOCKER"]({}, cx); await settle();
  assert.deepEqual(asked.at(-1).slice(0, 3), ["new", "mcp", "mcp-docker"]);
  assert.equal(v.part.newName.value(), "mcp-docker");
});
test("MCP 貼上設定: an older kit (api 1.2) says kit self-update", async (M) => {
  const v = await pastePanel(M, () => ({ code: 1, stdout: "", stderr: "" }), { api: "1.2" });
  assert.match(render(v), /貼上設定要 kit 0\.5\.0 以上/);
});
test("agent popup: an MCP's unset variables (names only) and its package downloaded each start; 裝套件 → kit install-deps mcp <name>", async (M) => {
  fresh(); fakeKit();
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code" };
  lists(M, { [target.key]: { items: [{ kind: "mcp", name: "github", status: "used", type: "stdio",
    vars: [{ name: "GITHUB_TOKEN", set: false }, { name: "HOME_URL", set: true }], needs: [],
    packages: [{ kind: "npm", package: "@x/server", version: "1.2.3", ok: false, had: false, install: "npm install --ignore-scripts", bad: "" }] }], here: { items: [] } } });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle();
  const shown = render(v);
  assert.match(shown, /這台沒設環境變數：GITHUB_TOKEN（/); assert.doesNotMatch(shown, /HOME_URL/);
  assert.match(shown, /每次啟動時下載 @x\/server@1\.2\.3/);
  H.clicks["need-github-mcp"]({}, cx); render(v); H.clicks["need-go-github-mcp"]({}, cx); await settle();
  assert.deepEqual(kitCalls("install-deps").map((c) => c.argv.slice(-3)), [["install-deps", "mcp", "github"]]);
});

// placing the panel in a layout of your own (放進上排)
const userLayout = (paneHeader = { content: { mod: "pane" } }) => ({ id: "root", type: "column", children: [
  { id: "bar", type: "row", children: [{ id: "tabs", type: "block", content: { mod: "tabs" }, size: { weight: 1 } }], size: { px: 42 } },
  { id: "body", type: "row", children: [{ id: "main", type: "block", content: { tab: "active", pane: { header: paneHeader } } },
    { id: "old-agents", type: "column", children: [{ id: "x", type: "block", content: { mod: "kit-agents" } }] }] }] });
test("放進上排: Agents and Kit buttons after the tab bar (Mac) or before it (window buttons in the bar); kit's pane headers; old mods gone", ({ layout: panel }) => {
  let t = panel.placed(userLayout(), false);
  const bar = t.children[0], body = t.children[1];
  assert.deepEqual(bar.children.map((c) => c.id), ["tabs", "kit-agents-toggle", "kit-toggle"]);
  assert.deepEqual(bar.children.slice(1).map((c) => c.content), [{ mod: "kit", props: { role: "agents-toggle" } }, { mod: "kit", props: { role: "repo-toggle" } }]);
  assert.deepEqual(body.children.map((c) => c.id), ["main", "kit-panel", "kit-agents-panel"]);
  assert.deepEqual(body.children[2].children[0].content, { mod: "kit", props: { role: "agents" } });
  assert.equal(body.children[2].hidden, true);
  assert.deepEqual(body.children[0].content.pane.header.content, { mod: "kit", props: { role: "header" } });
  assert.doesNotMatch(JSON.stringify(t), /kit-pane"|"kit-agents"\}/);
  t = panel.placed(userLayout({ content: { mod: "kit-pane" } }), true);
  assert.deepEqual(t.children[0].children.map((c) => c.id), ["kit-agents-toggle", "kit-toggle", "tabs"]);
  assert.deepEqual(t.children[1].children[0].content.pane.header.content, { mod: "kit", props: { role: "header" } });
  // a tab bar in a column (Herdr's own layouts): a row around it, its size kept
  const col = { id: "root", type: "column", children: [{ id: "status", type: "block", content: { mod: "status" } },
    { id: "tabs", type: "block", content: { mod: "tabs" }, size: { px: 42 } }, { id: "main", type: "block", content: { tab: "active" } }] };
  t = panel.placed(col, false);
  const row = t.children[1];
  assert.equal(row.id, "kit-tabs-row"); assert.deepEqual(row.size, { px: 42 });
  assert.deepEqual(row.children.map((c) => c.id), ["tabs", "kit-agents-toggle", "kit-toggle"]);
  // placed again: not twice
  const again = panel.placed(t, false);
  assert.equal(JSON.stringify(again).split('"kit-toggle"').length - 1, 1);
  assert.equal(panel.placed({ id: "root", children: [] }), null);
  assert.equal(panel.layoutNeeds(t), null, "placed: nothing more to do");
});
test("更新版面: a layout with Kit's button but an older kit's kit-pane / kit-agents (or Herdr's pane header) says so; the button puts it right", async (M) => {
  const { layoutNeeds, placed } = M.layout;
  assert.equal(layoutNeeds(userLayout()), "missing");
  const current = placed(userLayout(), false);
  assert.equal(layoutNeeds(current), null);
  // Kit's button there, and an older kit's pieces beside it
  const old = JSON.parse(JSON.stringify(current));
  old.children[1].children[0].content.pane.header.content = { mod: "kit-pane" };
  old.children[1].children.push({ id: "old-agents", type: "column", children: [{ id: "x", type: "block", content: { mod: "kit-agents" } }] });
  assert.equal(layoutNeeds(old), "old");
  const herdrs = JSON.parse(JSON.stringify(current));
  herdrs.children[1].children[0].content.pane.header.content = { mod: "pane" };
  assert.equal(layoutNeeds(herdrs), "old");
  const agentsOnly = JSON.parse(JSON.stringify(current));
  agentsOnly.children[0].children[1].content = { mod: "kit-agents", props: { role: "toggle" } };
  assert.equal(layoutNeeds(agentsOnly), "old");
  // an older kit's 格子｜辦公室 switch beside them (kit mod 1.35 to 1.43): 更新版面 takes it out
  const withSwitch = JSON.parse(JSON.stringify(current));
  withSwitch.children[0].children.push({ id: "kit-office-toggle", type: "block", content: { mod: "kit", props: { role: "office-toggle" } } });
  assert.equal(layoutNeeds(withSwitch), "old");
  assert.deepEqual(placed(withSwitch, false).children[0].children.map((c) => c.id), ["tabs", "kit-agents-toggle", "kit-toggle"]);
  // the repository panel: 更新版面, and pressing it sets the layout placed() makes
  fresh(); fakeKit(); H.layout = old; H.window = { platform: "macos" };
  H.store.layout = "mine";
  const v = view(M, { role: "repo" }); await settle(); await tick();
  const shown = render(v);
  assert.match(shown, /更新版面/); assert.doesNotMatch(shown, /放進上排/);
  H.clicks.move({}, cx); await settle();
  const set = H.runs.find(([name]) => name === "layout.set");
  assert.ok(set, "layout.set");
  assert.equal(layoutNeeds(set[1].layout), null);
  assert.doesNotMatch(JSON.stringify(set[1].layout), /"mod":"kit-pane"|"mod":"kit-agents"|"old-agents"/);
  // not in the bar yet: 放進上排
  H.layout = userLayout();
  assert.match(render(v), /放進上排/);
});

// the files around the mod
test("layouts: jay.json and jay-win.json are JSON, use mod kit with its roles; buttons right of the tabs (Mac), left (Windows); 辦公室's left column in the sidebar", () => {
  for (const [f, order] of [["jay.json", ["tabs", "kit-agents-toggle", "kit-toggle", "gerrit-toggle"]], ["jay-win.json", ["kit-agents-toggle", "kit-toggle", "gerrit-toggle", "tabs"]]]) {
    const text = readFileSync(join(ROOT, "herdr-app", "layouts", f), "utf8");
    const l = JSON.parse(text);
    assert.doesNotMatch(text, /"mod": "kit-(agents|pane|panel)"/, f);
    const nodes = [];
    const walk = (n) => { if (n && typeof n === "object") { if (n.id) nodes.push(n); Object.values(n).forEach(walk); } };
    walk(l);
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    assert.deepEqual(byId["kit-agents-toggle"].content, { mod: "kit", props: { role: "agents-toggle" } }, f);
    assert.deepEqual(byId["kit-toggle"].content, { mod: "kit", props: { role: "repo-toggle" } }, f);
    assert.ok(!byId["kit-office-toggle"] && !byId.spaces && !byId.agents, f);
    assert.deepEqual(byId["sidebar-lists"].children.map((c) => c.id), ["kit-office-nav"], f);
    assert.deepEqual(byId["kit-office-nav"].content, { mod: "kit", props: { role: "office-nav" } }, f);
    assert.deepEqual(byId.kit.content, { mod: "kit" }, f);
    assert.deepEqual(byId["kit-agents"].content, { mod: "kit", props: { role: "agents" } }, f);
    assert.deepEqual(byId.main.content.pane.header.content, { mod: "kit", props: { role: "header" } }, f);
    assert.deepEqual(byId["tabs-row"].children.map((c) => c.id), order, f);
    for (const id of ["panel", "gerrit-panel", "kit-panel", "kit-agents-panel"]) assert.equal(byId[id].hidden, true, `${f}: ${id} starts closed`);
  }
});
// ---------- 各機器 (machines.js) ----------
const SHA = (c) => c.repeat(40).slice(0, 40);
const STATUS = (o = {}) => ({ kit: "0.4.1", api: "1.2", user: "amy", at: Math.floor(Date.now() / 1000) - 720,
  self: { name: "agentkit", commit: SHA("a"), approved: null }, approvals: null,
  sources: [{ name: "team", source: "https://git.example.org/team", dir: "/x/team", commit: SHA("b"), approved: null }], ...o });
// kit on each machine ("" = this computer): { status } (kit status --json), else an older kit { kit, api }, or an Error
function fleet(by) {
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1), m = by[on ?? ""];
    if (m instanceof Error) return m;
    if (!m) return new Error(`machine ${on} is not connected`);
    if (a[0] === "list") return { code: 0, stdout: JSON.stringify(KIT_LIST), stderr: "" };
    if (a[0] === "status") return m.status ? { code: 0, stdout: `${JSON.stringify(m.status)}\n`, stderr: "" }
      : { code: 1, stdout: "", stderr: "kit: 沒有這個指令：status（打 kit help）\n" };
    if (a[0] === "api") return { code: 0, stdout: `${m.status?.api ?? m.api}\n`, stderr: "" };
    if (a[0] === "--version") return { code: 0, stdout: `kit ${m.status?.kit ?? m.kit}\n`, stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
}
const SETTINGS = "/Users/amy/.config/herdr-app/kit-machines.json";
const machineRows = () => H.store["kit.machines.v1"]?.rows ?? [];
const rowOf = (key) => machineRows().find((r) => r.key === key);
// a repository panel with the 各機器 tab not yet opened; then open it
async function machinesPanel(M) {
  localStorage.setItem("kit.kind", "skill");
  const v = view(M, { role: "repo" }); await settle(); await tick();
  return { v, open: async () => { render(v); H.clicks["tab-machines"]({}, cx); await settle(); return render(v); } };
}
const machinesTest = (name, fn) => test(name, async (M) => { try { await fn(M); } finally { localStorage.setItem("kit.kind", "skill"); } });

machinesTest("各機器: plain values — api and kit versions compared, kit status JSON read field by field, report and settings files checked", ({ machines: X }) => {
  assert.deepEqual([X.apiOf("1.2"), X.apiOf("1"), X.apiOf(" 2.10\n"), X.apiOf("x"), X.apiOf(null)], [[1, 2], [1, 0], [2, 10], null, null]);
  assert.ok(X.verCmp("0.4.1", "0.4.0") > 0 && X.verCmp("0.10.0", "0.9.9") > 0 && X.verCmp("0.4", "0.4.0") === 0 && X.verCmp("dev", "0.1.0") < 0);
  const now = 1e12;
  assert.deepEqual([5e3, 12 * 6e4, 5 * 36e5, 3 * 864e5].map((d) => X.agoText(now - d, now)), ["剛剛", "12 分鐘前", "5 小時前", "3 天前"]);
  const s = X.readStatus({ ...STATUS({ at: 100, approvals: { serial: 7, used: 6, valid: true, extra: 1 } }), run: "rm -rf /", hosts: ["x"],
    sources: [{ name: "team", commit: "not a sha", approved: SHA("c"), dir: "/x", evil: true }, { commit: SHA("d") }, "x"] });
  assert.deepEqual(s, { kit: "0.4.1", api: "1.2", user: "amy", at: 100000, self: { name: "agentkit", commit: SHA("a"), approved: null },
    approvals: { serial: 7, used: 6, valid: true }, sources: [{ name: "team", commit: null, approved: SHA("c") }], pending: [], tasks: null, office: null, channels: null, relaunch: [], compact: [], answered: [], claude: null, codex: null, cells: null });
  // kit api 1.6's pending: each field checked; root's report too
  const pend = X.readStatus({ ...STATUS(), pending: [
    { kind: "sign", name: "agentkit", what: "agentkit 有 3 個新 commit 等核准", commits: 3, head: SHA("e"), since: 5e11, machine: "srv", run: "x" },
    { kind: "owner", id: "deploy", what: "要你同意：要上線 web", since: "soon", machine: "srv", pid: 9, up: [9, 7, "x", 1, 3], then: "web 上線，網址寄給你" }, { kind: "sign" }, "x"] }).pending;
  assert.deepEqual(pend, [
    { kind: "sign", what: "agentkit 有 3 個新 commit 等核准", name: "agentkit", commits: 3, since: 5e11, machine: "srv", id: null, dir: null, pid: null, up: [], head: SHA("e"), task: null, taskTitle: null, taskChannel: null, choices: [], shots: [], sign: false, fyi: false, say: null, in: null, blocking: false, asker: null, tab: null, pages: [], steps: [], check: null, check_result: null, then: null, how: null },
    { kind: "owner", what: "要你同意：要上線 web", name: null, commits: null, since: null, machine: "srv", id: "deploy", dir: null, pid: 9, up: [9, 7, 3], head: null, task: null, taskTitle: null, taskChannel: null, choices: [], shots: [], sign: false, fyi: false, say: null, in: null, blocking: false, asker: null, tab: null, pages: [], steps: [], check: null, check_result: null, then: "web 上線，網址寄給你", how: null }]);
  const rows = [{ here: true, state: "ok", pending: [] }, { reported: true, label: "srv root", state: "ok", pending: pend }, { machine: "x", state: "down", pending: pend }];
  const pr = X.pendingRows(rows);
  assert.deepEqual(pr.map((p) => p.where), ["srv root", "srv root"], "only rows that answered");
  assert.deepEqual(X.pendingRows([{ here: true, state: "ok", pending: pend.slice(1) }]).map((p) => p.here), [true], "this computer's rows say so");
  for (const bad of [null, [], "x", { kit: "0.4.1" }, { kit: "0.4.1", api: "one" }, { api: "1.2" }]) assert.equal(X.readStatus(bad), null, JSON.stringify(bad));
  assert.match(X.readReport(null, "/r.json").why, /還沒有回報檔/);
  assert.match(X.readReport(" ".repeat(X.REPORT_MAX + 1), "/r.json").why, /太大/);
  assert.match(X.readReport("{nope", "/r.json").why, /不是 JSON/);
  assert.match(X.readReport('{"error": {"code": "x"}}', "/r.json").why, /不是 kit status --json/);
  assert.equal(X.readReport(JSON.stringify(STATUS()), "/r.json").status.kit, "0.4.1");
  assert.deepEqual(X.readSettings(null), { reported: [], error: null });
  assert.match(X.readSettings("[1]").error, /"reported"/);
  assert.match(X.readSettings("{").error, /不是 JSON/);
  const st = X.readSettings(JSON.stringify({ reported: [{ label: "box root", machine: "box", file: "/r.json", run: "x" }, { label: "here", file: "C:\\r.json" }, { label: "no file" }, { file: "/f" }] }));
  assert.deepEqual(st.reported, [{ label: "box root", machine: "box", file: "/r.json" }, { label: "here", machine: null, file: "C:\\r.json" }]);
  assert.match(st.error, /2 筆/);
  assert.deepEqual([X.upgradeFor("sh"), X.upgradeFor("cmd"), X.upgradeFor(undefined)], ["kit self-update && kit sync", "kit self-update; if ($?) { kit sync }", "kit self-update && kit sync"]);
});

machinesTest("各機器: what a row lacks is named (no counts), from the api table; the newest kit and approval serial; ✓ only when every commit is the approved one", ({ machines: X }) => {
  const rows = [{ state: "ok", kit: "0.4.1", api: "1.2", approvals: { serial: 7, valid: true } }, { state: "ok", kit: "0.4.0", api: "1.1", approvals: { serial: 9, valid: false } },
    { state: "down", kit: "0.9.0", api: "9.0" }];
  const top = X.newest(rows);
  assert.deepEqual(top, { kit: "0.4.1", api: [1, 2], serial: 7, serialReported: false });
  assert.deepEqual(X.missing(rows[0], top), { lacks: [], kit: null });
  assert.deepEqual(X.missing(rows[1], top), { lacks: [{ name: "按輪分段", kit: "0.4.1" }], kit: "0.4.1" });
  assert.deepEqual(X.missing({ api: "1.0" }, top).lacks.map((f) => f.name), ["agent-files 清單", "按輪分段"]);
  assert.deepEqual(X.missing({ api: null }, top).lacks.map((f) => f.name), ["Kit 面板", "agent-files 清單", "按輪分段"]);
  // a kit newer than the table knows: said as that kit's new things
  const t2 = X.newest([...rows, { state: "ok", kit: "0.6.0", api: "1.4" }]);
  assert.deepEqual(X.missing({ api: "1.3" }, t2), { lacks: [{ name: "kit 0.6.0 的新功能", kit: "0.6.0" }], kit: "0.6.0" });
  assert.deepEqual(X.missing(rows[0], t2).lacks.map((f) => f.name), ["貼上 MCP 設定", "各機器的核准和來源", "kit 0.6.0 的新功能"]);
  assert.equal(X.atApproved({ self: { commit: SHA("a"), approved: SHA("a") }, sources: [{ commit: SHA("b"), approved: SHA("b") }, { commit: SHA("c"), approved: null }] }), true);
  assert.equal(X.atApproved({ self: { commit: SHA("a"), approved: SHA("e") }, sources: [] }), false);
  assert.equal(X.atApproved({ self: { commit: SHA("a"), approved: null }, sources: [] }), null);
  const ref = X.approvedRef([{ state: "ok", approvals: { serial: 3, valid: true }, self: { name: "agentkit", approved: SHA("3") } },
    { state: "ok", approvals: { serial: 7, valid: true }, self: { name: "agentkit", approved: SHA("7") }, sources: [{ name: "team", approved: SHA("t") }] },
    { state: "ok", approvals: { serial: 9, valid: false }, self: { name: "agentkit", approved: SHA("9") } }]);
  assert.deepEqual([ref.row.approvals.serial, ref.of("agentkit"), ref.of("team"), ref.of("other")], [7, SHA("7"), SHA("t"), null]);
  assert.equal(X.approvedRef([{ state: "ok", approvals: null }]), null);
});

machinesTest("各機器: nothing is asked until the tab is opened; then this computer and every machine Herdr knows, at once; one that is away is not asked", async (M) => {
  fresh();
  fleet({ "": { status: STATUS() }, box: { status: STATUS({ user: "amy" }) }, winbox: { kit: "0.4.0", api: "1.1" } });
  H.spaces = [{ id: "s1", machine: null, tabs: [] }, { id: "box/s2", machine: "box", tabs: [] }];
  H.machines = [{ name: null, layout: "ready" }, { name: "box", layout: "ready" }];
  H.hcAnswer = (a) => (a[0] === "machine" ? { code: 0, stderr: "", stdout: JSON.stringify({ machines: [{ name: "box", state: "connected" }, { name: "winbox", state: "connected" }, { name: "away", state: "disconnected" }] }) } : null);
  const { v, open } = await machinesPanel(M);
  await tick(); await tick();
  assert.equal(kitCalls("status").length, 0, "no kit status before the tab is opened");
  assert.equal(H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "machine").length, 0);
  const text = await open();
  assert.deepEqual(kitCalls("status").map((c) => c.on).sort(), [null, "box", "winbox"].sort());
  assert.ok(!H.calls.some((c) => c.on === "away"), "a machine that isn't connected is not asked");
  assert.deepEqual(machineRows().map((r) => [r.key, r.state]), [["here", "ok"], ["m:away", "down"], ["m:box", "ok"], ["m:winbox", "ok"]]);
  assert.match(text, /最新：kit 0\.4\.1/);
  assert.doesNotMatch(text, /核准簽到/, "no approval serial known");
  assert.match(text, /齊全/);
  assert.match(text, /沒有：按輪分段/); assert.match(text, /升到 kit 0\.4\.1 就有/);
  assert.doesNotMatch(text, /少 \d|api/i, "no counts, no api column");
  assert.match(text, /沒連上（disconnected）/);
  // an older kit (no kit status): kit api and kit --version, and nothing about approvals
  assert.equal(rowOf("m:winbox").kit, "0.4.0"); assert.equal(rowOf("m:winbox").hasStatus, false);
  assert.equal(kitCalls("api").filter((c) => c.on === "winbox").length, 1);
  // kept: opening the tab again doesn't ask again; ⟳ does
  const n = kitCalls("status").length;
  render(v); H.clicks["tab-skill"]({}, cx); render(v); H.clicks["tab-machines"]({}, cx); await settle(); await tick();
  assert.equal(kitCalls("status").length, n);
  render(v); H.clicks["machines-reload"]({}, cx); await settle();
  assert.equal(kitCalls("status").length, n + 3);
});

test("#1094: a load of the mod tells kit its version once, then every 10 minutes that the window is open; an older kit: told again then; a preview tells nothing", async (M) => {
  const L = M.loaded;
  fresh(); H.calls = [];
  const said = () => H.calls.map((c) => c.argv.slice(1).join(" ")).filter((x) => x.startsWith("mods")), MIN = 60000;
  let has = false;
  H.answer = (argv) => (argv[1] === "mods" && !has ? { code: 1, stdout: "", stderr: "kit: 沒有這個指令：mods（打 kit help）" } : { code: 0, stdout: "", stderr: "" });
  const t0 = Date.now() + 1e9, want = "mods loaded kit --ver 1.226 --app 0.1.21", tell = (n, ver = "1.226") => L.loadedTick(t0 + n * MIN, ver);
  try {
    H.files = { "/Users/amy/.config/herdr-app/kit-preview": "preview\n" };
    await tell(-20, null); await tell(0); assert.deepEqual(said(), [], "its version not read yet, or a preview window");
    H.files = null;
    await tell(10); assert.deepEqual(said(), [want]);
    await tell(11); assert.equal(said().length, 1, "not again within 10 minutes"); assert.equal(H.notes.length, 0, "an older kit: nothing shown");
    assert.match(L.notTold(), /沒有這個指令：mods/, "kept for 各機器");
    has = true;
    await tell(20); assert.deepEqual(said(), [want, want], "not taken yet: the version again");
    await tell(30); assert.equal(said()[2], "mods open kit"); assert.equal(L.notTold(), null);
    // a window with no terminal has no pane header: the top bar's Agents button tells (here with no version read: said why)
    timers.length = 0; view(M, { role: "agents-toggle" }); for (const f of timers.filter((f) => f.ms === 60000)) f(cx);
    assert.equal(L.notTold(), "讀不到自己的版本"); await tell(40); assert.equal(L.notTold(), null);
    // 1.230: only the top bar in a window just opened (the mod loaded anew, its version not read by any panel): it is read and told
    H.appHome = dirname(MODS); H.calls = []; timers.length = 0;
    const M2 = await loadMod(); assert.equal(M2.common.myVersion(), null);
    view(M2, { role: "agents-toggle" }); await settle(); for (const f of timers.filter((f) => f.ms === 60000)) f(cx);
    for (let i = 0; i < 20 && !said().length; i++) await new Promise((ok) => setTimeout(ok, 5));
    assert.deepEqual(said(), [`mods loaded kit --ver ${M2.common.myVersion()} --app 0.1.21`]); assert.match(M2.common.myVersion(), /^1\.\d+$/);
  } finally { H.files = null; }
});
machinesTest("各機器 (#1094): the mod versions each computer's window runs, an old one named; a closed or unknown one is not called old; a kit without kit mods: no such part", async (M) => {
  fresh();
  const L = M.loaded, x = (machine, mod, ver, o = {}) => ({ machine, mod, ver, app: "0.1.21", sha: SHA("a"), loaded: 1, seen: Date.now(), open: true, behind: 0, state: "new", ...o });
  assert.equal(L.modsOf(undefined), null); assert.deepEqual(L.modsOf([null, { mod: "kit" }, 3]), []);
  assert.deepEqual([x("a", "kit", "1.2"), x("a", "kit", "1.1", { behind: 2, state: "behind" }), x("a", "kit", "1.1", { behind: 2, state: "behind", open: false }), x("a", "kit", "1.2", { behind: null, state: "stale" }), x("a", "kit", "1.2", { behind: null, state: "unknown" }), x("a", "kit", null, { seen: null, open: false, state: "none" }), null].map((y) => L.modCell(y).kind), ["ok", "old", "off", "unknown", "old", "none", "none"]);
  fleet({ "": { status: STATUS() } });
  const base = H.answer; let list = [x("studio", "kit", "1.226"), x("studio", "board", "1.32"), x("air", "kit", "1.225", { behind: 1, state: "behind" }), x("pc", "kit", "1.200", { open: false, behind: 9, state: "behind", seen: Date.now() - 3 * 36e5 })];
  H.answer = (argv, on) => (argv[1] === "mods" ? (list ? { code: 0, stdout: JSON.stringify({ mods: list }), stderr: "" } : { code: 1, stdout: "", stderr: "kit: 沒有這個指令" }) : base(argv, on));
  H.store["mod.title.board"] = "看板";
  const { v, open } = await machinesPanel(M), text = await open();
  assert.match(text, /每台視窗現在用的面板版本/); assert.match(text, /air 還是舊的/); assert.doesNotMatch(text, /pc[^\n]*還是舊的/);
  assert.match(text, /1\.225 舊的/); assert.match(text, /沒開（3 小時前）/); assert.match(text, /看板/);
  assert.match(text, /studio[\s\S]*?開著[\s\S]*?Kit[\s\S]*?1\.226[\s\S]*?看板[\s\S]*?1\.32[\s\S]*?Herdr[\s\S]*?0\.1\.21/, "each mod named beside its version (#766)");
  const again = async () => { render(v); H.clicks["machines-reload"]({}, cx); await settle(); return render(v); };
  list = [x("studio", "kit", "1.226")]; assert.match(await again(), /開著的都是最新/);
  list = [x("studio", "kit", "1.226", { behind: null, state: "stale" })]; assert.match(await again(), /有的比不出來/);
  list = [x("studio", "kit", "1.226", { behind: null, state: "unknown" }), { machine: "new-pc", mod: null, ver: null, seen: null, open: false, state: "none" }];
  const odd = await again(); assert.match(odd, /studio 還是舊的/); assert.match(odd, /1\.226 不認得/); assert.match(odd, /沒回報/);
  const card = (l, why) => { let c; const text = render({ render() { c = L.modsCard(M.common.theme(), 13, l, () => "", why); } }); return c && text; };
  assert.equal(card([], null), null); assert.match(card([], "沒有這個指令"), /這個視窗沒回報成，10 分鐘後再試：沒有這個指令/);
  assert.doesNotMatch(card([], "沒有這個指令"), /沒有開著的視窗/);
  list = null; assert.doesNotMatch(await again(), /每台視窗現在用的面板版本/);
});

machinesTest("各機器: 複製升級指令 copies (Mac / Linux, or PowerShell where kit runs as kit.cmd) and runs nothing", async (M) => {
  fresh();
  // winbox: sh can't find kit (127), kit.cmd answers: a Windows machine
  const old = { status: STATUS({ kit: "0.4.0", api: "1.1" }) };
  fleet({ "": { status: STATUS() }, box: old, winbox: old });
  const answer = H.answer;
  H.answer = (argv, on) => (on === "winbox" && argv[0] === "sh" ? { code: 127, stdout: "", stderr: "sh: kit: not found" } : answer(argv, on));
  H.spaces = [{ machine: "box", tabs: [] }, { machine: "winbox", tabs: [] }];
  const { v, open } = await machinesPanel(M);
  await open();
  assert.equal(rowOf("m:winbox").via, "cmd"); assert.equal(rowOf("m:box").via, "sh");
  const before = H.calls.length;
  render(v); H.clicks["upgrade-m:box"]({}, cx); H.clicks["upgrade-m:winbox"]({}, cx);
  assert.deepEqual(H.clipboard, ["kit self-update && kit sync", "kit self-update; if ($?) { kit sync }"]);
  assert.equal(H.calls.length, before, "nothing run");
  assert.match(H.notes.at(-1).body, /只複製，沒有執行/);
  assert.equal(H.clicks["upgrade-here"], undefined, "a complete row has no button");
});

machinesTest("各機器: self-reported accounts (kit-machines.json): read, never run, only on machines this Herdr knows; only kit status's fields used", async (M) => {
  fresh();
  fleet({ "": { status: STATUS() }, box: { status: STATUS() } });
  H.spaces = [{ machine: "box", tabs: [] }];
  const root = STATUS({ user: "root", at: Math.floor(Date.now() / 1000) - 720, approvals: { serial: 7, used: 7, valid: true },
    self: { name: "agentkit", commit: SHA("a"), approved: SHA("a") }, sources: [{ name: "team", commit: SHA("c"), approved: SHA("c") }], command: "touch /tmp/pwned" });
  H.files = { [SETTINGS]: JSON.stringify({ reported: [
    { label: "box root", machine: "box", file: "/var/report.json" }, { label: "elsewhere", machine: "stranger", file: "/r.json" },
    { label: "gone", machine: "box", file: "/none.json" }, { label: "big", machine: "box", file: "/big.json" }] }),
    "box:/var/report.json": JSON.stringify(root), "box:/big.json": " ".repeat(70000) };
  const { open } = await machinesPanel(M);
  const text = await open();
  assert.deepEqual(H.reads.filter(([p]) => p !== SETTINGS && !p.endsWith("mcp-paste.txt") && !p.endsWith("agentkit-dev/ask.txt")).map(([p, on]) => `${on}:${p}`).sort(), ["box:/big.json", "box:/none.json", "box:/var/report.json"]);
  assert.ok(!H.calls.some((c) => c.on === "stranger"), "a machine this Herdr doesn't know: nothing asked");
  assert.ok(!H.calls.some((c) => c.argv.join(" ").includes("pwned") || c.argv.includes("sudo")), "nothing from a report is run");
  const r = rowOf("r:0");
  assert.equal(r.state, "ok"); assert.equal(r.user, "root"); assert.deepEqual(r.approvals, { serial: 7, used: 7, valid: true }); assert.equal(r.command, undefined);
  assert.match(rowOf("r:1").why, /不認得 stranger/); assert.match(rowOf("r:2").why, /還沒有回報檔/); assert.match(rowOf("r:3").why, /太大/);
  assert.match(text, /最新：kit 0\.4\.1 · 核准簽到第 7 號（自報）/, "only a report file has approvals: labelled so");
  assert.match(text, /box root[\s\S]*?12 分鐘前（自己回報）\s+kit 0\.4\.1\s+齊全\s+核准 #7 ✓\s+elsewhere/, "its name and when on one line, the rest under it (#766)");
  assert.doesNotMatch(text, /機器 \/ 帳號|上次回報/, "no columns: they left the name no room");
  // this computer's sources against root's approved commits
  assert.match(text, /核准紀錄：第 7 號（box root root 回報的）（自報）/);
  assert.match(text, /agentkit[\s\S]*✓ 跟核准的一樣/);
  assert.match(text, /⚠ 跟核准的不一樣（核准的是 ccccccc）/);
});

machinesTest("各機器: this computer's kit without kit status: 核准 and 來源 say —; a machine whose kit doesn't answer is grey with why", async (M) => {
  fresh();
  fleet({ "": { kit: "0.4.1", api: "1.2" }, slow: new Error("kit took longer than 20 s on slow and was stopped") });
  H.spaces = [{ machine: "slow", tabs: [] }];
  const { open } = await machinesPanel(M);
  const text = await open();
  assert.equal(rowOf("here").hasStatus, false);
  assert.match(text, /還沒有 kit status/);
  assert.equal(rowOf("m:slow").state, "down"); assert.match(rowOf("m:slow").why, /沒在 20 秒內回應/);
  assert.equal(kitCalls("status").filter((c) => c.on === "slow").length, 1, "no second try after a timeout");
});

machinesTest("各機器 (kit mod 1.50): read again, a machine keeps what was read before; not read this time (kit too slow): it stays, said in 辦公室's head", async (M) => {
  fresh();
  const tasks = [{ id: 5, title: "修 CI", channel: "herdr", state: "doing", agents: [], tabs: [], since: Date.now(), at: Date.now(), private: false }];
  fleet({ "": { status: STATUS({ api: "1.47", kit: "0.32.1", tasks, pending: [{ kind: "owner", id: "up", what: "要你同意：上線", choices: ["好"] }] }) } });
  const { open } = await machinesPanel(M); await open();
  assert.equal(rowOf("here").tasks.length, 1);
  fleet({ "": new Error("kit took longer than 20 s and was stopped") });
  M.machines.loadMachines(cx);
  assert.equal(rowOf("here").state, "ok", "while read again: what was read stays"); assert.equal(rowOf("here").tasks.length, 1);
  await settle();
  const here = rowOf("here");
  assert.equal(here.state, "ok"); assert.equal(here.tasks.length, 1, "not read this time: the tasks stay"); assert.match(here.stale.why, /沒在 20 秒內回應/);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office" }); await settle();
  const out = render(w);
  assert.match(out, /這台 這次沒讀到（那台回得太慢），顯示 剛剛讀到的/); assert.match(out, /^等你 1\n/, "its asks still counted");
  await w.close(cx);
  fleet({ "": { status: STATUS({ api: "1.47", kit: "0.32.1", tasks: [], pending: [] }) } });
  M.machines.loadMachines(cx); await settle();
  assert.equal(rowOf("here").stale, null, "read again: fresh"); assert.equal(rowOf("here").tasks.length, 0);
});

machinesTest("各機器: a broken kit-machines.json says so and the other rows still load (Windows: the settings file by appHome's own separator)", async (M) => {
  fresh();
  fleet({ "": { status: STATUS() } });
  H.files = { [SETTINGS]: "{ not json" };
  const { open } = await machinesPanel(M);
  const text = await open();
  assert.match(text, /kit-machines\.json 不是 JSON/); assert.equal(rowOf("here").state, "ok");
  fresh(); fleet({ "": { status: STATUS() } });
  H.window = { platform: "windows" }; H.home = "C:\\Users\\amy"; H.appHome = "C:\\Users\\amy\\.config\\herdr-app"; H.files = {};
  try {
    const w = await machinesPanel(M);
    await w.open();
    assert.ok(H.reads.some(([p]) => p === "C:\\Users\\amy\\.config\\herdr-app\\kit-machines.json"), JSON.stringify(H.reads));
    assert.deepEqual(kitCalls("status").map((c) => c.argv[0]), ["kit.cmd"]);
    render(w.v);
    assert.equal(H.clicks["upgrade-here"], undefined);
  } finally { H.home = "/Users/amy"; }
});
// ---------- the cards on another machine (#961): kit status's tasks_on ----------
// laptop (this computer) keeps its cards on store; store's kit names its own cells t3 and laptop's laptop/t6
const PAGE_AT = (t) => `/x/mods/agent-page/.pages/${t}/a.html`;
const farHere = (o = {}) => ({ code: 0, stdout: JSON.stringify({ ...STATUS({ api: "1.76", kit: "0.33.0", tasks: [], office: { boss: "", tab: null }, channels: [], cells: [], tasks_on: "store", tasks_as: "laptop",
  pending: [{ kind: "sign", name: "team", what: "team 有 1 個新 commit 等核准", commits: 1 }] }), ...o }), stderr: "" });
const farThere = (o = {}) => ({ code: 0, stdout: JSON.stringify({ ...STATUS({ api: "1.76", kit: "0.33.0", office: { boss: "boss", tab: "t1" },
  channels: [{ name: "herdr", agents: ["t3", "laptop/t6", "box/t2"], lead: "main", lead_tab: "laptop/t6", configured: true }],
  tasks: [{ id: 5, title: "t3", channel: "herdr", state: "doing", agents: [], tabs: ["laptop/t6"], since: 1, at: 1, private: false },
    { id: 6, title: "box/t2 和 t3 一起看", channel: "herdr", state: "doing", agents: [], tabs: ["t3", "box/t2"], since: 1, at: 1, private: false }],
  cells: [{ cell: "store/t3", kind: "wait", text: "等 CI" }, { cell: "laptop/t6", kind: "todo", text: "還沒做：x" }],
  pending: [{ kind: "owner", id: "q", what: "要你同意：上線", tab: "t3", pid: 77, up: [77, 9], choices: ["好"], pages: [{ path: PAGE_AT("t3"), title: "a" }, { path: PAGE_AT("t6"), title: "b", machine: "laptop" }] },
    { kind: "sign", name: "agentkit", what: "agentkit 有 2 個新 commit 等核准", commits: 2 }],
  answered: [{ id: "old", question: "可以嗎", answer: "可以", at: 5 }] }), ...o }), stderr: "" });
const farApi = (M) => { H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.76", at: Date.now() }, store: { ok: true, kind: "ok", api: "1.76", at: Date.now() } }; M.common.forget("s:kit.api.v1"); };
const argsOf = (c) => (c.argv[0] === "sh" ? c.argv.slice(4) : c.argv.slice(1));
machinesTest("the cards on another machine (kit mod 1.211, #961): this computer's row has them as if they were here, that machine's row only its own; not reached: what was read stays, said", async (M) => {
  fresh(); farApi(M);
  let far = farThere();
  H.answer = (argv, on) => {
    const a = argsOf({ argv });
    if (a[0] === "status") return on === "store" ? far : on ? new Error(`machine ${on} is not connected`) : farHere();
    if (a[0] === "office" && a[1] === "patrol") return { code: 0, stdout: JSON.stringify({ stuck: on === "store" ? [{ id: 5, why: "ask", since: 1, text: "x" }] : [] }), stderr: "" };
    if (a[0] === "office" && a[1] === "mine") return { code: 0, stdout: JSON.stringify({ counts: {}, channels: [], items: [{ id: "r1", kind: "reply", text: "好了", who: "t3" }] }), stderr: "" };
    return { code: 0, stdout: "1.76\n", stderr: "" };
  };
  H.spaces = [{ machine: "store", tabs: [] }];
  M.machines.mineAgain(); M.machines.patrolAged();
  M.machines.loadMachines(cx); await settle();
  const here = rowOf("here"), there = rowOf("m:store");
  assert.deepEqual(here.tasks.map((x) => [x.id, x.tabs]), [[5, ["t6"]], [6, ["store/t3", "box/t2"]]], "its cells named from here");
  assert.equal(here.tasks[1].title, "box/t2 和 t3 一起看", "a text with an address in it is left as it is");
  assert.deepEqual(here.office, { boss: "boss", tab: "store/t1" });
  assert.deepEqual([here.channels[0].agents, here.channels[0].leadTab], [["store/t3", "t6", "box/t2"], "t6"]);
  assert.deepEqual(here.cells.map((x) => x.cell), ["store/t3", "t6"]);
  assert.deepEqual(here.stuck.map((x) => x.id), [5], "stuck: that machine's patrol");
  assert.equal(here.mine.items[0].who, "store/t3");
  assert.deepEqual(here.answered.map((x) => x.id), ["old"]);
  assert.deepEqual(here.pending.map((p) => [p.name ?? p.id, p.pid, p.up]), [["team", null, []], ["q", null, []]], "its own source to approve, and the questions there (their pid is no program here)");
  assert.deepEqual(here.pending[1].pages.map((p) => M.machines.pageAt(p, null)), [{ dir: "store_t3", file: "a.html", machine: "store", term: "t3" }, { dir: "t6", file: "a.html", machine: null, term: "t6" }], "a page is read from where it is");
  assert.deepEqual([there.tasks, there.channels, there.cells, there.stuck, there.answered, there.pending.map((p) => p.name)], [null, null, null, null, [], ["agentkit"]]);
  assert.deepEqual(M.machines.taskRows(machineRows()).map((x) => [x.id, x.host]), [[5, null], [6, null]], "each card once");
  assert.deepEqual([M.tasks.paneTask(machineRows(), null, "t6"), M.tasks.paneTask(machineRows(), "store", "store/t3")].map((x) => [x.host, x.task?.id]), [[null, 5], [null, 6]], "a pane's card, here and there");
  // not reached: the same cards, said; nothing goes to 0
  far = new Error("machine store is not connected");
  M.machines.refreshPending(cx, "here"); await settle();
  const down = rowOf("here");
  assert.deepEqual([down.state, down.tasks.length, down.pending.length, down.channels.length, down.stale.on], ["ok", 2, 2, 1, "store"]);
  M.machines.loadMachines(cx); await settle();
  assert.deepEqual([rowOf("here").tasks.length, rowOf("here").stale.on, rowOf("m:store").tasks], [2, "store", null]);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office" }); await settle();
  assert.match(render(w), /(?<!、)store 這次沒讀到（那台回得太慢），顯示 剛剛讀到的/); await w.close(cx);
  far = farThere({ tasks: [] });
  M.machines.refreshPending(cx, "here"); await settle();
  assert.deepEqual([rowOf("here").tasks.length, rowOf("here").stale], [0, null], "read again");
  H.store["kit.cards.on"] = null; M.common.forgetOwn();
});
machinesTest("kit mod 1.300 (#1362): on the first read, unreachable remote cards leave the local account in Agents and retry", async (M) => {
  fresh(); fakeKit({ api: "1.76" }); farApi(M); M.common.forgetOwn();
  const base = H.answer;
  let far = new Error("machine store is not connected"), cells = 4;
  H.answer = (argv, on) => argsOf({ argv })[0] === "status" ? on === "store" ? far : farHere({ codex_account: { logged_in: true, cells, opus: "GPT-6.3 Astra high" } }) : base(argv, on);
  M.machines.loadMachines(cx); await settle();
  const v = view(M, { role: "agents" }); await settle(); await tick();
  assert.match(render(v), /Opus → GPT-6.3 Astra high/); assert.match(render(v), /4 格/);
  assert.equal(rowOf("here").tasks, null);
  cells = 3; M.machines.refreshPending(cx, "here"); await settle();
  assert.match(render(v), /3 格/);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office" }); await settle();
  assert.match(render(w), /任務卡在 store：連不到 store/);
  const answer = H.answer;
  H.answer = (argv, on) => !on && argsOf({ argv })[0] === "status" ? new Error("kit timed out") : answer(argv, on);
  M.machines.loadMachines(cx); await settle();
  assert.match(render(w), /任務卡在 store：連不到 store/);
  assert.doesNotMatch(render(w), /顯示.*讀到的|這台的 kit 太舊/);
  assert.match(render(v), /3 格/);
  H.answer = answer; cells = 2;
  M.machines.refreshPending(cx, "here"); await settle();
  assert.match(render(v), /2 格/);
  assert.match(render(w), /任務卡在 store：連不到 store/);
  assert.doesNotMatch(render(w), /顯示.*讀到的|這台的 kit 太舊/);
  far = farThere();
  M.machines.refreshPending(cx, "here"); await settle();
  assert.deepEqual(rowOf("here").tasks.map((x) => x.id), [5, 6]);
  assert.doesNotMatch(render(w), /任務卡在 store：連不到 store|顯示.*讀到的|這台的 kit 太舊/);
  await w.close(cx); await v.close(cx);
  H.store["kit.cards.on"] = null; M.common.forgetOwn();
});
test("the cards on another machine (#961): kit's words turned both ways in one place; a picture's bytes, not its path; the cards here: nothing turned, nothing more asked", async (M) => {
  fresh(); fakeKit(); const { kit, noteCards, cardsOn } = M.common;
  let said = {};
  const base = H.answer;
  H.answer = (argv, on) => { const a = argsOf({ argv });
    if (a[0] === "task" && a[1] === "shot") return { code: 0, stdout: "aGk=\n", stderr: "" };
    return ["task", "pending", "channel", "office", "tab"].includes(a[0]) ? { code: 0, stdout: JSON.stringify(said), stderr: "" } : base(argv, on); };
  const ran = async (args, on = null) => { H.calls = []; const r = await kit(args, 5000, on); return [argsOf(H.calls[0]), H.calls[0].on ?? null, r.out, H.calls.length]; };
  noteCards("store", "laptop");
  said = { tab: "t3", with: ["laptop/t6", "box/t2"], by: { "laptop/t6": "t3：好" }, id: 5 };
  let [a, on, out] = await ran(["task", "act", "5", "--agent", "t6,store/t3,box/t2", "--to", "reviewer", "--json", "--", "t6"]);
  assert.deepEqual([a, on], [["task", "act", "5", "--agent", "laptop/t6,t3,box/t2", "--to", "reviewer", "--json", "--", "t6"], null], "run here (kit sends it on), the owner's words as typed");
  assert.deepEqual(JSON.parse(out), { tab: "store/t3", with: ["t6", "box/t2"], by: { t6: "t3：好" }, id: 5 });
  [a] = await ran(["task", "set", "5", "claude", "store/t3", "--model", "opus"]); assert.equal(a[4], "t3");
  [a] = await ran(["channel", "order", "herdr", "--member", "t6", "--before", "store/t3"]); assert.deepEqual(a.slice(3), ["--member", "laptop/t6", "--before", "t3"]);
  // this computer's own: its patrol, its tabs, and what is asked on a machine by name
  for (const [args, m] of [[["office", "patrol", "--json"], null], [["tab", "list", "--json"], null], [["task", "show", "5", "--json"], "box"]]) {
    [a, on, out] = await ran(args, m); assert.deepEqual([a, on, JSON.parse(out)], [args, m, said]); }
  H.calls = []; await M.tasks.loadShots({ id: 5, host: null }, [{ name: "far961.png" }]);
  assert.deepEqual(H.calls.map((c) => [argsOf(c), c.on ?? null]), [[["task", "shot", "5", "far961.png", "--base64"], null]], "the picture's path is there: its bytes asked");
  // the cards back here
  noteCards(null, null); assert.equal(cardsOn(), null);
  [a, on, out] = await ran(["task", "act", "5", "--agent", "t6", "--json"]); assert.deepEqual([a, JSON.parse(out)], [["task", "act", "5", "--agent", "t6", "--json"], said]);
  H.answer = (argv, on) => { const a = argsOf({ argv }); return a[0] === "status" ? { code: 0, stdout: JSON.stringify({ ...STATUS({ api: "1.31" }), tasks: [{ id: 1, title: "x", tabs: ["t3"] }] }), stderr: "" } : a[0] === "office" ? { code: 0, stdout: "{\"stuck\": []}", stderr: "" } : base(argv, on); };
  H.calls = []; M.machines.patrolAged();
  const row = await M.machines.askKit(null);
  assert.deepEqual([row.tasks[0].tabs, "tasksOn" in row, "stale" in row], [["t3"], false, false]);
  assert.deepEqual(H.calls.map((c) => [argsOf(c).slice(0, 2).join(" "), c.on ?? null]), [["status --json", null], ["office patrol", null]], "no more kit runs than before");
  assert.equal("kit.cards.on" in H.store && H.store["kit.cards.on"] != null, false);
});
test("every mod has a mod.json (JSON) and a main.js; no .ts or jsconfig.json is tracked", () => {
  for (const m of readdirSync(MODS)) {
    const json = JSON.parse(readFileSync(join(MODS, m, "mod.json"), "utf8"));
    assert.ok(json.place, `${m}: place`);
    assert.ok(existsSync(join(MODS, m, "main.js")), `${m}: main.js`);
  }
  const git = spawnSync("git", ["-C", ROOT, "ls-files", "herdr-app"], { encoding: "utf8" });
  if (git.status === 0) assert.doesNotMatch(git.stdout, /\.ts$|jsconfig\.json$/m);
});

machinesTest("各機器: the approvals come from machines asked directly; a self-reported file (anyone who can write it) only when there is none, labelled （自報）", async (M) => {
  const X = M.machines;
  const here = { here: true, state: "ok", approvals: null, self: { name: "agentkit", commit: SHA("a"), approved: null }, sources: [] };   // Windows: kit has no approvals
  const box = { key: "m:box", machine: "box", state: "ok", approvals: { serial: 3, valid: true }, self: { name: "agentkit", approved: SHA("3") } };
  const fake = { key: "r:0", reported: true, label: "root", state: "ok", approvals: { serial: 99, valid: true }, self: { name: "agentkit", approved: SHA("9") } };
  assert.deepEqual(X.newest([here, fake, box]).serial, 3);
  assert.equal(X.newest([here, fake, box]).serialReported, false);
  assert.equal(X.approvedRef([here, fake, box]).row, box, "the asked row, though the report's serial is higher");
  assert.equal(X.approvedRef([here, fake, box]).of("agentkit"), SHA("3"));
  assert.deepEqual([X.newest([here, fake]).serial, X.newest([here, fake]).serialReported], [99, true]);
  assert.equal(X.approvedRef([here, fake]).row, fake, "no asked row has approvals: the report, labelled");
  assert.equal(X.approvedRef([here, { ...box, approvals: { serial: 5, valid: false } }, fake]).row, fake, "an asked row with a bad signature doesn't count");
  // on screen
  fresh();
  fleet({ "": { status: STATUS() }, box: { status: STATUS({ approvals: { serial: 3, used: 3, valid: true }, self: { name: "agentkit", commit: SHA("a"), approved: SHA("a") } }) } });
  H.spaces = [{ machine: "box", tabs: [] }];
  H.files = { [SETTINGS]: JSON.stringify({ reported: [{ label: "root", machine: "box", file: "/r.json" }] }),
    "box:/r.json": JSON.stringify(STATUS({ approvals: { serial: 99, used: 99, valid: true }, self: { name: "agentkit", commit: SHA("a"), approved: SHA("e") } })) };
  const { open } = await machinesPanel(M);
  const text = await open();
  assert.match(text, /核准簽到第 3 號/); assert.doesNotMatch(text, /第 99 號|自報）/);
  assert.match(text, /核准紀錄：第 3 號（box amy 回報的）/);
  assert.match(text, /agentkit[\s\S]*✓ 跟核准的一樣/);
});
machinesTest("各機器: a slow load (hc machine ls, a kit by sh then kit.cmd, an older kit's fallbacks) still counts as loading: the tab doesn't start it again", ({ machines: X }) => {
  fresh();
  const worst = 30000 + 2 * 20000 + 2 * 15000;
  assert.ok(X.LOAD_TTL > worst, `LOAD_TTL ${X.LOAD_TTL} > ${worst}`);
  H.store["kit.machines.v1"] = { seq: 1, started: Date.now(), done: false, rows: [{ key: "here", state: "loading" }] };
  skew = worst;
  assert.equal(X.machinesLoading(), true); assert.equal(X.machinesDue(), false);
  skew = X.LOAD_TTL + 1;
  assert.equal(X.machinesLoading(), false, "older than that: it never finished (Herdr quit)"); assert.equal(X.machinesDue(), true);
  skew = 0;
});
// ---------- the real kit (KIT, else the one on PATH) ----------
async function realKit(M) {
  const win = process.platform === "win32";
  let exe = process.env.KIT ? process.env.KIT.replace(/^~(?=$|[\/\\])/, homedir()) : "";
  if (exe && !existsSync(exe)) throw new Error(`KIT=${process.env.KIT}: no such file`);
  if (!exe) {
    const which = win ? spawnSync("where", ["kit.cmd"], { encoding: "utf8" }) : spawnSync("sh", ["-c", "command -v kit"], { encoding: "utf8" });
    if (which.status !== 0 || !which.stdout.trim()) return "skipped: no kit on PATH (install kit, or KIT=<path to kit> node tests/kit/run.js)";
    exe = which.stdout.trim().split(/\r?\n/)[0];
  }
  // the mod's own runner, with exec running that kit for real
  fresh();
  H.window = { platform: win ? "windows" : "macos" };
  H.answer = (argv) => {
    const cmd = /^kit(\.cmd)?$/.test(argv[0]) ? exe : argv[0];
    const r = spawnSync(cmd, argv.slice(1), { encoding: "utf8", timeout: 40000, shell: win });
    return r.error ? r.error : { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const r = await M.common.kit(["api"]);
  const direct = spawnSync(exe, ["api"], { encoding: "utf8", shell: win });
  const a = M.common.readApi(r);
  assert.equal(r.code, direct.status); assert.equal(r.out, direct.stdout);
  const m = direct.status === 0 ? direct.stdout.trim().match(/^(\d+)(?:\.(\d+))?$/) : null;
  const want = !m ? "old" : Number(m[1]) > 1 ? "newer" : Number(m[1]) === 1 ? "ok" : "old";
  assert.equal(a.kind, want);
  let json = "";
  if (a.ok) {
    // a kit the mod can read: its JSON commands, read the mod's way, in an empty home (nothing of yours is read or
    // written): each one either answers JSON or fails with {"error": {"code": "not_init", ...}}
    // its real path: on a Mac the temp folder is behind a link (/var → /private/var), and kit 0.3.0 then sees the
    // source twice (kit check: 名字重複)
    const home = realpathSync(mkdtempSync(join(tmpdir(), "kit-home-")));
    try {
      writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = t\n\temail = t@example.org\n[init]\n\tdefaultBranch = main\n");
      var env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local", "share"),
        GIT_CONFIG_GLOBAL: join(home, ".gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
      H.answer = (argv) => {
        const cmd = /^kit(\.cmd)?$/.test(argv[0]) ? exe : argv[0];
        const r = spawnSync(cmd, argv.slice(1), { encoding: "utf8", timeout: 40000, shell: win, cwd: home, env });
        return r.error ? r.error : { code: r.status, stdout: r.stdout, stderr: r.stderr };
      };
      const said = [];
      for (const args of [["list", "--json"], ["agents", "--json"], ["push", "--dry-run", "--json"]]) {
        const r = await M.common.kit(args);
        const j = M.common.kitJson(r, `kit ${args[0]}`);
        if (j.data) assert.ok(typeof j.data === "object", args.join(" "));
        else {
          assert.ok(M.common.KIT_ERRORS.includes(j.error.code), `${args.join(" ")}: ${j.error.code}`);
          assert.doesNotThrow(() => JSON.parse(r.out), `${args.join(" ")}: stdout is JSON`);
          assert.notEqual(j.error.message, "", args.join(" "));
        }
        said.push(`kit ${args.join(" ")} -> ${j.data ? "JSON" : j.error.code}`);
      }
      json = `; in an empty home: ${said.join(", ")}`;
      if (!win) json += await realFar(M, exe, home, env);
      if (!win) json += await realRepo(M, exe, home, env);
    } finally { rmSync(home, { recursive: true, force: true }); }
  }
  return `ok    real kit (${process.env.KIT ? `KIT=${process.env.KIT}` : exe}): kit api -> ${JSON.stringify(direct.stdout.trim() || direct.stderr.trim())}, the mod says: ${a.ok ? "ok" : a.title}${json}`;
}

// kit mod 1.180 (#492): what the mod asks of another machine's kit, as that kit sees it (HC_PEER: core's hc exec from another
// machine), is not refused there: twice a read the mod added (kit api, status; then an agent's list, context, note) was
// off kit's list for other machines and every far cell's chip said 出錯了 with nothing red. A new far ask goes in here.
const kitUses = (exe, home, env) => /use_from/.test(spawnSync(exe, ["tab", "use"], { cwd: home, env, encoding: "utf8" }).stderr);
async function realFar(M, exe, home, env) {
  const pid = "12345", far = "far1";
  // (core passes on only the env names its [peers.X] env lists: none of this machine's KIT_*, HC_*)
  const farEnv = { ...Object.fromEntries(Object.entries(env).filter(([k]) => !/^(KIT_|HC_)/i.test(k))), HC_PEER: far };
  H.answer = (argv, on) => {
    if (argv[0] === "hc" && argv[1] === "get") return { code: 0, stdout: JSON.stringify({ foreground: { pid: Number(pid) } }), stderr: "" };
    const remote = on && argv[0] === "sh";
    const cmd = remote || /^kit(\.cmd)?$/.test(argv[0]) ? exe : argv[0];
    const r = spawnSync(cmd, remote ? argv.slice(4) : argv.slice(1), { encoding: "utf8", timeout: 40000, cwd: home, env: remote ? farEnv : env });
    return r.error ? r.error : { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const asks = [["api"], ["status", "--json", "--since-hash", ""], ["tab", "list", "--json"], ["tab", "show", "t5", "--json"],
    ["list", "--json", "--dir", home, "--pid", pid, "--tool", "claude"], M.context.ctxArgs(pid, "claude", home), M.context.noteArgs(pid)];
  for (const a of asks) {
    const r = await M.common.kit(a, 40000, far);
    assert.doesNotMatch(`${r.out}${r.err}`, /這台不做|別台叫的|far1 叫的/, `kit ${a.join(" ")} from another machine`);
  }
  // the header's own read of a far agent, with its flags
  const d = await M.header.loadAgent(far, home, `${far}/t5`, "claude");
  assert.doesNotMatch(String(d.error ?? ""), /這台不做|別台叫的|far1 叫的/, "the header's kit list of a far agent");
  // #1504: which LLM a far cell uses, as its menu asks: taken once that machine's office.conf lists this one (use_from; an
  // older kit has no such list). The answer there is about the cell (none by that name here), not about who asks
  let use = 0;
  if (kitUses(exe, home, env)) {
    mkdirSync(join(home, ".config/agentkit"), { recursive: true });
    writeFileSync(join(home, ".config/agentkit/office.conf"), `use_from=${far}\n`);
    for (const a of [["tab", "use", "t5", "codex", "--check"], ["tab", "use", "t5", "claude"], ["tab", "use", "t5", "codex"], ["tab", "use", "t5", "codex", "--model", "gpt-6.2-sol"], ["tab", "use", "root/t13", "codex", "--check"]]) {
      const r = await M.common.kit(a, 40000, far); use++;
      assert.match(`${r.out}${r.err}`, /這台沒有|可以換成/, `kit ${a.join(" ")} from another machine`);
    }
    rmSync(join(home, ".config/agentkit/office.conf"));
  }
  return `; from another machine (HC_PEER): ${asks.length + 1 + use} of the mod's asks taken`;
}

// The repository panel with that real kit, all in the empty home: a source of your own (push: direct, a bare repo
// beside it as its remote), one rule changed; the panel lists it as unsent, 送出 → 確定送出 sends it, then nothing is.
async function realRepo(M, exe, home, env) {
  const git = (cwd, ...a) => { const r = spawnSync("git", a, { cwd, env, encoding: "utf8" }); assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`); return r.stdout; };
  const src = join(home, "mine"), remote = join(home, "remote.git");
  mkdirSync(join(src, "rules"), { recursive: true });
  writeFileSync(join(src, "rules", "hello.md"), "---\nname: hello\ndescription: hi\n---\nbe nice\n");
  writeFileSync(join(src, "kit.yaml"), "push: direct\n");
  git(home, "init", "-q", "--bare", remote);
  git(src, "init", "-q"); git(src, "add", "."); git(src, "commit", "-qm", "init");
  git(src, "remote", "add", "one", remote); git(src, "push", "-q", "one", "HEAD:refs/heads/main");
  const init = spawnSync(exe, ["init", src], { cwd: home, env, encoding: "utf8" });
  assert.equal(init.status, 0, `kit init: ${init.stderr}`);
  writeFileSync(join(src, "rules", "hello.md"), "---\nname: hello\ndescription: hi\n---\nbe nicer\n");
  const answer = H.answer;
  fresh(); H.answer = answer;
  const v = view(M, { role: "repo" }); await settle(); await tick();
  const d = H.store["kit.data.v2"];
  assert.ok(!d.error, d.error);
  assert.deepEqual(d.dirty.map(({ sig, ...x }) => x), [{ name: "mine", push: "direct", items: 1, agents: 0 }]);
  assert.deepEqual(d.items.filter((i) => i.changed).map((i) => [i.name, i.rel]), [["hello", "rules/hello.md"]]);
  // kit api 1.62 (kit mod 1.105): 現在送 sends at once, its steps read from kit push --status; older: 送出 → 確定送出
  const auto = M.common.apiAtLeast(null, 62);
  if (auto) {
    assert.match(render(v), /mine：1 個改動，沒問題的會自動送出/);
    H.clicks["push-now-mine"]({}, cx); await settle();
    assert.equal(H.store["kit.pushNow.v1"].mine.done.ok, true, H.store["kit.pushNow.v1"].mine.done.text);
    skew += 2000; await tick();
    const st = H.store["kit.pushStatus.v1"].list.find((e) => e.source === "mine");
    assert.deepEqual([st.done, st.result.sent, st.text], [true, true, "送出了"], "kit push --status says how it ended");
  } else {
    render(v); H.clicks.push({}, cx); await settle();
    assert.match(render(v), /rules\/hello\.md/);
    H.clicks["push-mine"]({}, cx); await settle();
    const msg = H.store["kit.msg.repo"];
    assert.equal(msg.ok, true, msg.text);
  }
  assert.match(git(remote, "log", "--format=%s", "-1", "main"), /^kit: update rule:hello/);
  await tick();
  assert.deepEqual(H.store["kit.data.v2"].dirty, [], "nothing unsent after 送出");
  return auto ? "; a source of its own: listed as unsent, sent by 現在送 (kit push --status read)" : "; a source of its own: listed as unsent, sent by 送出 → 確定送出";
}

// ---------- kit 0.17 (api 1.22): each tab its own copy (kit open --tab, kit tab) ----------
const API_22 = (...machines) => Object.fromEntries(["", ...machines].map((m) => [m, { ok: true, kind: "ok", api: "1.22", at: Date.now() }]));
const tabArgs = (c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1);
// a kit answering kit tab list --json with tabs() (on: the machine) and kit tab show with show(id) (null: no_tab); else base
function tabKit(base, tabs = () => [], show = () => null) {
  return (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "tab" && a[1] === "list") return { code: 0, stdout: `${JSON.stringify({ kit: "0.17.0", api: "1.22", tabs: tabs(on) })}\n`, stderr: "" };
    if (a[0] === "tab" && a[1] === "show") { const d = show(a[2]); return d ? { code: 0, stdout: `${JSON.stringify(d)}\n`, stderr: "" } : kitError("no_tab", `沒有分頁 ${a[2]}`); }
    return base(argv, on);
  };
}
test("kit 0.17 (context.js): a tab's resume through kit open; what was taken off a tab said as the tab's", ({ context: X }) => {
  assert.equal(X.tabResume("claude", `claude --model opus --resume ${SID}`), `kit open claude --tab-env HC_TERMINAL_ID -- --model opus --resume ${SID}`);
  assert.equal(X.tabResume("codex", "codex resume x"), "kit open codex --tab-env HC_TERMINAL_ID -- resume x");
  assert.equal(X.tabResume("omp", null), null);
  assert.equal(X.resumeTyped("claude", X.tabResume("claude", "claude --resume x")), "env -u CLAUDE_CODE_CHILD_SESSION kit open claude --tab-env HC_TERMINAL_ID -- --resume x");
  assert.equal(X.goneText("skill", ["s"], { tab: true }), "kit 剛從這個分頁拿掉技能 s：之後不要再用它");
  assert.equal(X.ruleText("rm", [{ name: "r" }], { tab: true }), "kit 剛從這個分頁拿掉規則 r：之後不用再照它做");
  assert.equal(X.goneText("mcp", ["m"], "/p"), "kit 剛從這個資料夾拿掉 MCP m：之後不要再用它的工具", "a folder: as before");
});
test("kit 0.17 (place.js): an agent put in a space opens through kit open in a new tab in the space's folder; its running tab there (kit tab list) is shown instead; the drag refuses that space; kit.cmd there: through cmd", async (M) => {
  const P = M.place;
  assert.deepEqual(P.openArgv("claude", "hello"), ["kit", "open", "claude", "--agent", "hello", "--tab-env", "HC_TERMINAL_ID"]);
  assert.deepEqual(P.openArgv("codex", "hello", true), ["cmd.exe", "/d", "/c", "kit.cmd", "open", "codex", "--agent", "hello", "--tab-env", "HC_TERMINAL_ID", "--", "--no-daemon"]);
  let tabs = [];
  const start = () => { fresh(); fakeKit({ api: "1.22", agents: AGENTS }); H.answer = tabKit(H.answer, () => tabs); H.store["kit.api.v1"] = API_22("winbox"); };
  const s1 = { id: "s1", machine: null, name: "web", folder: "/Users/amy/web" };
  start();
  assert.equal(P.placeAgent("reviewer", s1, "codex", cx), true); await settle();
  assert.equal(kitCalls("place").length, 0, "no kit place");
  assert.deepEqual(H.runs.find((r) => r[0] === "tab.new")[1], { name: "reviewer", space: "s1", folder: "/Users/amy/web",
    argv: ["kit", "open", "codex", "--agent", "reviewer", "--tab-env", "HC_TERMINAL_ID", "--", "--no-daemon"], icon: logoPath(M, "reviewer") });
  assert.equal(H.notes.at(-1).level, "success"); assert.match(H.notes.at(-1).body, /分頁關掉就清掉/);
  assert.equal(H.store["kit.busy"] ?? null, null, "the lock is given back");
  // running there (kit tab list: reviewer, live, t9 is in s1): shown, nothing opened; one not running: a new tab
  start();
  tabs = [{ tab: "t9", tool: "claude", agent: "reviewer", dir: "/Users/amy/web", made: 1, live: true, items: 2 }, { tab: "t8", agent: "reviewer", live: true }];
  H.agents = [{ address: "t9", space: "s1", tab: "tb9" }, { address: "t8", space: "s2", tab: "tb8" }];
  P.placeAgent("reviewer", s1, "claude", cx); await settle();
  assert.deepEqual(H.runs, [["tab.select", { id: "tb9" }]]);
  assert.match(H.store["kit.agents.msg"].text, /reviewer 已經在 web 開著了（t9）/);
  H.spaces = [s1, { id: "s2", name: "api", folder: "/Users/amy/api" }, { id: "s3", name: "x", folder: "/Users/amy/x" }];
  assert.deepEqual(P.openSpaces("reviewer"), ["s1", "s2"], "the drag: by the last kit tab list read");
  assert.deepEqual(P.openSpaces("writer"), []);
  start(); tabs = [{ tab: "t9", agent: "reviewer", live: false }]; H.agents = [{ address: "t9", space: "s1", tab: "tb9" }];
  P.placeAgent("reviewer", s1, "claude", cx); await settle();
  assert.equal(H.runs[0][0], "tab.new", "its tool no longer runs: a new one");
  // another machine whose kit is kit.cmd (Windows); a space without a folder: the machine's home (tab.new's own)
  start(); tabs = [];
  const base = H.answer;
  H.answer = (argv, on) => (on === "winbox" && argv[0] === "sh" ? { code: 127, stdout: "", stderr: "kit: not found" } : base(argv, on));
  P.placeAgent("reviewer", { id: "w/s1", machine: "winbox", name: "win", folder: "" }, "claude", cx); await settle();
  assert.deepEqual(kitCalls("tab").filter((c) => c.argv[0] === "kit.cmd").map((c) => [c.on, ...tabArgs(c)]), [["winbox", "tab", "list", "--json"]], "sh found no kit there: kit.cmd");
  assert.deepEqual(H.runs.find((r) => r[0] === "tab.new")[1].argv, ["cmd.exe", "/d", "/c", "kit.cmd", "open", "claude", "--agent", "reviewer", "--tab-env", "HC_TERMINAL_ID"]);
  assert.equal("folder" in H.runs.find((r) => r[0] === "tab.new")[1], false);
  // 開啟 in the Agents panel: kit open too (this computer, kit api 1.22 here); an older kit: kit run as before
  for (const [api, want] of [["1.22", ["kit", "open", "claude", "--agent", "reviewer", "--tab-env", "HC_TERMINAL_ID"]], ["1.3", ["kit", "run", "reviewer", "--tool", "claude"]]]) {
    start(); H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api, at: Date.now() } };
    H.spaces = [{ id: "s1", name: "web", folder: "/Users/amy/web", active: true }];
    const v = view(M, { role: "agents" }); await settle();
    v.part.openAgent("reviewer", cx); await settle();
    assert.deepEqual(H.runs.find((r) => r[0] === "tab.new")[1].argv, want, api);
  }
});
test("kit 0.17 (place.js tabTick): kit tab keep <its terminals> once per machine; a closed tab's copy: kit tab rm once its tool no longer runs; one that comes back, a machine away, an older kit: nothing", async (M) => {
  fresh();
  let tabs = [];
  H.answer = tabKit(() => ({ code: 0, stdout: "", stderr: "" }), () => tabs);
  H.store["kit.api.v1"] = { ...API_22("away"), old: { ok: true, kind: "ok", api: "1.18", at: Date.now() } };
  H.machines = [{ name: null, layout: "ready" }, { name: "old", layout: "ready" }, { name: "away", layout: "unavailable" }];
  H.terminals = [{ address: "t1" }, { address: "t2" }, { address: "t3" }, { address: "old/t5" }, { address: "away/t6" }];
  const calls = () => kitCalls("tab").map((c) => [c.on, ...tabArgs(c)]);
  const step = async (ms = 0) => { skew += ms; M.place.tabTick(cx); await settle(); };
  await step();
  assert.deepEqual(calls(), [[null, "tab", "keep", "t1", "t2", "t3"]], "this computer only: the old kit and the machine away are not asked");
  await step(6000);
  assert.equal(calls().length, 1, "once");
  // t2 closed, its tool still dying: looked at again; then gone: kit tab rm. t3 gone a moment and back: kept
  H.terminals = H.terminals.filter((x) => x.address !== "t2" && x.address !== "t3");
  tabs = [{ tab: "t2", live: true }, { tab: "t3", live: false }];
  await step();
  assert.equal(calls().length, 1, "just gone: not yet");
  H.terminals.push({ address: "t3" });
  await step(6000);
  assert.deepEqual(calls().slice(1), [[null, "tab", "list", "--json"]], "t2 still runs: not taken; t3 came back");
  tabs = [{ tab: "t2", live: false }, { tab: "t3", live: false }];
  await step(6000);
  assert.deepEqual(calls().slice(2), [[null, "tab", "list", "--json"], [null, "tab", "rm", "t2"]]);
  await step(6000);
  assert.equal(calls().length, 4, "nothing more");
  // a terminal that was never a kit tab: looked up once, forgotten
  H.terminals = H.terminals.filter((x) => x.address !== "t1"); tabs = [];
  await step(6000); await step(6000);
  assert.deepEqual(calls().slice(4), [[null, "tab", "list", "--json"]]);
});
test("kit 0.17 (agent popup): a tab kit open started: 這個分頁的 on top (拿掉: kit rm --tab, then told), 加到這個分頁 in 還沒用的 (kit add --tab, then the relaunch ask when kit says it needs a restart); a tab kit doesn't know: said; the header asks kit tab show", async (M) => {
  const target = { key: "|/x|t1", term: "t1", machine: null, cwd: "/x", title: "Claude Code", app: "claude-code" }, key = "kit.msg.agent:|/x|t1";
  const sk = (kind, name, status = "unused") => ({ kind, name, status, source: "lib", description: `${name} desc` });
  let show = { kit: "0.17.0", api: "1.22", tab: "t1", tool: "claude", agent: "hello", dir: "/x", made: 1, live: true,
    items: [{ kind: "skill", name: "kit-hello", from: "agent", below: null, restart: false }, { kind: "rule", name: "zh", from: "tab", below: "account", restart: true }],
    folder: { dir: null, items: [] }, account: [{ kind: "rule", name: "zh" }] };
  const items = [sk("skill", "kit-hello"), sk("mcp", "m"), sk("skill", "calm"), sk("rule", "zh", "used")];
  fresh();
  const t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  H.answer = tabKit((argv, on) => (argv[0] === "kit" && argv[1] === "list" ? { code: 0, stdout: `${JSON.stringify({ ...KIT_LIST, items })}\n`, stderr: "" } : t && fakeTermAnswer(argv, on)), () => [], () => show);
  function fakeTermAnswer(argv) { return argv[0] === "sh" ? { code: 0, stdout: t.probe, stderr: "" } : { code: 0, stdout: "", stderr: "" }; }
  H.store["kit.api.v1"] = API_22();
  H.agents = [{ address: "t1", app: "claude-code", status: "idle", tab_name: "api" }];
  H.terminals = [{ address: "t1", cwd: "/x" }];
  // the header's read: kit list and kit tab show for its terminal
  const d = await M.header.loadAgent(null, "/x", "t1", "claude");
  assert.deepEqual(kitCalls("tab").map(tabArgs), [["tab", "show", "t1", "--json"]]);
  assert.equal(d.tabShow.agent, "hello");
  lists(M, { [target.key]: d });
  H.store["kit.agent.v1"] = { [target.key]: { started: Date.now(), at: Date.now() } };
  const v = view(M, { role: "agent", target }); await settle();
  let shown = render(v);
  assert.match(shown, /這個分頁的（關掉就清掉）[\s\S]*kit-hello[\s\S]*hello 帶的[\s\S]*整個帳號也有[\s\S]*另外也讀到的/);
  assert.ok("rmtab-skill-kit-hello" in H.clicks && "addtab-mcp-m" in H.clicks && "addtab-skill-calm" in H.clicks);
  assert.ok(!("addtab-skill-kit-hello" in H.clicks), "the tab's own is not in 還沒用的");
  // 加到這個分頁 an MCP: kit add --tab, then (kit tab show: restart) the relaunch ask for this agent
  show = { ...show, items: [...show.items, { kind: "mcp", name: "m", from: "tab", below: null, restart: true }] };
  H.clicks["addtab-mcp-m"]({}, cx); await settle();
  assert.deepEqual(kitCalls("add").map(tabArgs), [["add", "--tab", "t1", "mcp", "m"]]);
  assert.match(H.store[key].text, /已加到這個分頁：m[\s\S]*t1（Claude Code）要重開才讀得到/);
  assert.deepEqual(H.store[M.common.RELAUNCH_ASK].rows, [{ address: "t1", tool: "claude", name: "api（t1）", what: "MCP" }]);
  // 拿掉 the agent's skill: kit rm --tab, then told (no closing)
  render(v); H.clicks["rmtab-skill-kit-hello"]({}, cx); await settle();
  assert.deepEqual(kitCalls("rm").map(tabArgs), [["rm", "--tab", "t1", "skill", "kit-hello"]]);
  assert.deepEqual(t.sent.at(-1), ["send", "kit 剛從這個分頁拿掉技能 kit-hello：之後不要再用它"]);
  assert.match(H.store[key].text, /t1 已告訴它拿掉了/);
  // a tab kit doesn't know (kit tab show: no_tab): one line, no tab buttons
  show = null;
  const n = await M.header.loadAgent(null, "/x", "t1", "claude");
  assert.equal(n.noTab, true);
  lists(M, { [target.key]: n });
  shown = render(v);
  assert.match(shown, /這個分頁沒經過 kit 開/); assert.doesNotMatch(shown, /這個分頁的（關掉就清掉）/);
  assert.ok(!Object.keys(H.clicks).some((k) => k.startsWith("addtab-")));
  // an older kit: no kit tab show at all
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.18", at: Date.now() } }; H.calls = [];
  const o = await M.header.loadAgent(null, "/x", "t1", "claude");
  assert.deepEqual([kitCalls("tab").length, o.noTab, o.tabShow], [0, undefined, undefined]);
});
test("kit 0.17 (relaunch.js): a tab kit open started is resumed through kit open (kit tab list has it), so it keeps its copy; the line by hand too", async (M) => {
  fresh();
  const RL = M.common.RELAUNCH, t = fakeTerm("claude", `ok\nsession {"sessionId":"${SID}","status":"idle"}\ntranscript\n`);
  H.answer = tabKit(H.answer, () => [{ tab: "t3", tool: "claude", agent: null, live: true }]);
  H.store["kit.api.v1"] = API_22();
  H.agents = [{ address: "t3", app: "claude-code", status: "idle", tab_name: "api", focused: false }];
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "MCP" } };
  await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.tab], [[["keys", "/", "e", "x", "i", "t", "enter"]], true]);
  skew += 1600; await relaunchStep(M);
  t.front = "shell"; t.screen = `Resume this session with:\nclaude --model opus --resume ${SID}\n% `;
  await relaunchStep(M);
  assert.deepEqual(t.sent.at(-1), ["send", `env -u CLAUDE_CODE_CHILD_SESSION kit open claude --tab-env HC_TERMINAL_ID -- --model opus --resume ${SID}`]);
  // (#693) another Herdr window typed it already: not typed again, watched as if this one had
  const typed = `env -u CLAUDE_CODE_CHILD_SESSION kit open claude --tab-env HC_TERMINAL_ID -- --resume ${SID}`;
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "MCP" } };
  t.front = "tool"; await relaunchStep(M); t.sent = [];
  t.front = "shell"; t.screen = `${typed}\nclaude --resume ${SID}\n% ${typed}\n`; await relaunchStep(M);
  assert.deepEqual([t.sent, H.store[RL].t3.state], [[], "starting"]);
  // (one typed before the tool printed its own is the last restart's: typed as ever)
  assert.equal(M.context.resumeTold("claude", `% ${typed}\nclaude --resume ${SID}\n% `), false);
  // the printed line is another conversation's: 接不回 with the kit open line to type
  H.store[RL] = { t3: { state: "queued", at: Date.now(), tool: "claude", name: "api（t3）", what: "MCP" } };
  t.front = "tool"; t.sent = []; await relaunchStep(M);
  t.front = "shell"; t.screen = "claude --resume 99999999-aaaa-bbbb-cccc-dddddddddddd\n% "; await relaunchStep(M);
  assert.equal(H.store[RL].t3.cmd, `kit open claude --tab-env HC_TERMINAL_ID -- --resume ${SID}`);
});

test("space menu (app patch 0035): any header offers 「Kit：<folder>」 per space in shared spaces.menu; its popup (role space) reads and changes that folder's layer, or the account at home, on the space's machine", async (M) => {
  fresh(); fakeKit();
  H.spaces = [{ id: "s1", folder: "/Users/amy/ai", machine: null }, { id: "s2", folder: "", machine: null }, { id: "s3", folder: "/Users/amy/", machine: null },
    { id: "box/s4", folder: "", machine: "box" }, { id: "box/s5", folder: "/home/amy/ai", machine: "box" }];
  view(M, { role: "header", pane: "p1", terminal: "t1" }); await settle();   // no agent in that pane: said all the same
  const kit = H.store["spaces.menu"].kit;
  assert.deepEqual(kit.items.map((i) => [i.id, i.label, i.props, i.width, i.height]), [["kit", "Kit…", { role: "space" }, M.header.POPUP_W, M.header.POPUP_H]]);
  assert.deepEqual(kit.items[0].labels, { s1: "Kit：~/ai", s2: "Kit：整個帳號", s3: "Kit：整個帳號", "box/s4": "Kit：box 的整個帳號", "box/s5": "Kit：box 的 /home/amy/ai" });
  M.header.offerSpaceMenu(kit.at + 1000); assert.equal(H.store["spaces.menu"].kit, kit, "nothing changed: not said again");
  H.spaces = H.spaces.slice(1); M.header.offerSpaceMenu(kit.at + 1000);
  assert.equal(H.store["spaces.menu"].kit.items[0].labels.s1, undefined, "a space gone: said again");
  // the popup Herdr's space menu opens: kit list --dir that folder (its own ask: no pane header has it), 加到這個資料夾, read again
  let inDir = false;
  const sk = { kind: "skill", name: "calm", status: "unused", source: "lib", description: "d" };
  const plain = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1), d = a.indexOf("--dir");
    if (a[0] === "list") return { code: 0, stdout: `${JSON.stringify({ ...KIT_LIST, items: [sk], here: d < 0 ? null : { items: [], folder: { dir: a[d + 1], why: "", items: inDir ? ["skill:calm"] : [] } } })}\n`, stderr: "" };
    if (a[0] === "add" && d > 0) inDir = true;
    return plain(argv, on);
  };
  H.store["kit.api.v1"] = API_22("box");
  const v = view(M, { role: "space", space: "s1", folder: "/Users/amy/ai", machine: null, overlay: "o3" }); await settle();
  assert.deepEqual(kitCalls("list").map((c) => [c.argv.slice(1), c.on]), [[["list", "--json", "--dir", "/Users/amy/ai"], null]]);
  let shown = render(v);
  assert.match(shown, /Kit：~\/ai/); assert.match(shown, /在這裡開的 agent 會讀到的/); assert.doesNotMatch(shown, /這次對話用了|全部同步|讀不到這個 agent/);
  H.clicks["adddir-skill-calm"]({}, cx); await settle();
  assert.deepEqual(kitCalls("add").at(-1).argv.slice(1), ["add", "--dir", "/Users/amy/ai", "skill", "calm"]);
  const mine = () => kitCalls("list").filter((c) => c.argv.includes("--dir")).length;   // (the add's own reload asks kit list too)
  await tick();
  assert.equal(mine(), 2, "after a kit change there: read again");
  assert.match(render(v), /Kit · 這個資料夾/);
  await tick(); assert.equal(mine(), 2, "nothing changed: not read again");
  render(v); H.clicks.reload({}, cx); await settle(); assert.equal(mine(), 3, "⟳");
  // at the machine's home (another machine's: no folder): the account, no --dir; 加到整個帳號 there
  H.calls = [];
  const w = view(M, { role: "space", space: "box/s4", folder: "", machine: "box" }); await settle();
  assert.deepEqual(kitCalls("list").map((c) => [c.argv.slice(4), c.on]), [[["list", "--json"], "box"]]);
  shown = render(w); assert.match(shown, /Kit：box 的整個帳號/); assert.ok(!("adddir-skill-calm" in H.clicks), "no folder buttons");
  H.clicks["add-skill-calm"]({}, cx); await settle();
  assert.deepEqual([kitCalls("add").at(-1).argv.slice(4), kitCalls("add").at(-1).on], [["add", "skill", "calm"], "box"]);
  H.calls = [];
  view(M, { role: "space", space: "s3", folder: "/Users/amy/", machine: null }); await settle();
  assert.deepEqual(kitCalls("list").map((c) => c.argv.slice(1)), [["list", "--json"]], "this computer's home: the account too");
});

test("kit mod 1.107 (#259 這卡我是？): the card lists show the cards that are yours by default, 只看跟你有關的｜全部 remembered; each card says 跟你的關係; --by-owner on kit api 1.65 only; an older kit as before", async (M) => {
  fresh(); fakeKit({ api: "1.65" }); localStorage.removeItem("kit.office.cards"); M.office.setShowAll(false); localStorage.removeItem("kit.office.cards");
  const now = Date.now();
  const card = (x) => ({ title: "", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, ...x });
  const mine = [card({ id: 1, title: "要你答的", for_you: "ask", for_you_why: "有 1 題要你答" }), card({ id: 2, title: "要你驗收的", for_you: "accept", for_you_why: "要你驗收" }),
    card({ id: 3, title: "你開的那張", for_you: "opened", for_you_why: "你開的" }), card({ id: 4, title: "內部修東西", for_you: "none", for_you_why: "不用你做事" })];
  const parsed = M.machines.tasksOf(mine);
  assert.deepEqual(parsed.map((x) => [x.forYou, x.forYouWhy]), [["ask", "有 1 題要你答"], ["accept", "要你驗收"], ["opened", "你開的"], ["none", "不用你做事"]]);
  assert.deepEqual(M.machines.tasksOf([card({ id: 9, for_you: "boss" })]).map((x) => [x.forYou, x.forYouWhy]), [[null, null]], "a word kit doesn't say: nothing");
  const store = (tasks, api = "1.65") => ({ done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api, hasStatus: true, pending: [], tasks }] });
  H.store["kit.machines.v1"] = store(parsed);
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.65", at: Date.now() } };
  const wk = view(M, { role: "office", page: "tasks" }); await settle();
  let out = render(wk);
  assert.match(out, /^任務\n跟你有關\n3\n全部\n4\n/, "kit mod 1.119 (#295 篩選): the head's first pills, 跟你有關 N｜全部 M");
  assert.doesNotMatch(out, /內部修東西/, "a card that isn't yours: not listed by default");
  assert.match(out, /要你答的/); assert.doesNotMatch(out, /跟你的關係/, "kit mod 1.119: no relation line (the pills and groups say it)");
  // the toggle: 全部 shows every card, and is remembered
  H.clicks["kit-office-rel-all"]({}, cx); out = render(wk);
  assert.match(out, /內部修東西/); assert.match(out, /^任務\n跟你有關\n3\n全部\n4\n/);
  assert.equal(localStorage.getItem("kit.office.cards"), "all");
  H.clicks["kit-office-rel-mine"]({}, cx); assert.doesNotMatch(render(wk), /內部修東西/); assert.equal(localStorage.getItem("kit.office.cards"), "mine");
  // a channel page lists the ones that are yours, the same pills first
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  const wc = view(M, { role: "office", page: "channel" }); await settle(); out = render(wc);
  assert.match(out, /^# herdr\n跟你有關\n3\n全部\n4\n/); assert.match(out, /要你答的/); assert.doesNotMatch(out, /內部修東西/);
  // kit mod 1.259 (#693): a channel's 全部 is its own count, and how many of them kit did not list
  const chOpen = [{ name: "herdr", agents: [], configured: true, tasks: { new: 1, doing: 36, done: 408 } }, { name: "nook", agents: [], tasks: { review: 3, done: 9 } }];
  const withCh = store(parsed); withCh.rows[0].channels = M.machines.channelsOf(chOpen); H.store["kit.machines.v1"] = withCh; M.office.setShowAll(true); out = render(wc);
  assert.match(out, /全部\n37\n/); assert.match(out, /還有 33 個比較舊的任務沒列出來/);
  H.store["kit.machines.v1"] = store(parsed); M.office.setShowAll(false); render(wc);
  render(wk); H.clicks["kit-task-here#1"]({}, cx); await settle(); render(wk);
  assert.ok(!H.ids.includes("kit-task-rel-here#1"), "kit mod 1.119: the open card has no relation line either");
  // --by-owner: kit api 1.65 on this computer; the box at the bottom and 開成任務's kit task new
  wk.part.closeCard(cx);
  H.calls = []; await M.tasks.sayOffice("看一下");
  assert.deepEqual(kitCalls("office").map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1)), [["office", "say", "--json", "--by-owner", "--", "看一下"]]);
  H.calls = []; await M.tasks.newTask(null, "修登入");
  assert.deepEqual(kitCalls("task").map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1)), [["task", "new", "--json", "--by-owner", "--", "修登入"]]);
  H.calls = []; await M.tasks.newTask("srv", "別台");
  assert.ok(!kitCalls("task")[0].argv.includes("--by-owner"), "another machine whose kit api isn't known: no flag");
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.64", at: Date.now() } };
  H.calls = []; await M.tasks.sayOffice("舊的");
  assert.deepEqual(kitCalls("office").map((c) => c.argv.slice(c.argv[0] === "sh" ? 4 : 1)), [["office", "say", "--json", "--", "舊的"]], "kit api 1.64: no flag");
  // kit mod 1.258 (#693): 定期 lists everyone's rules: neither side is lit (no plate under one); a click goes back to the cards
  await settle(); H.ids = []; render(wk); assert.ok(H.ids.includes("kit-office-rel-seg-plate"));
  H.clicks["kit-office-chip-every"]({}, cx); await settle(); H.ids = []; render(wk); assert.ok(H.ids.includes("kit-office-rel-seg") && !H.ids.includes("kit-office-rel-seg-plate"), "定期: 跟你有關｜全部 not lit");
  H.clicks["kit-office-rel-mine"]({}, cx); await settle(); H.ids = []; assert.match(render(wk), /要你答的/, "跟你有關: back to the cards"); assert.ok(H.ids.includes("kit-office-rel-seg-plate"));
  // kit mod 1.259 (#693): 全部 counts every task not done, from the channels' counts (kit status lists only some of them); under
  // 全部 how many it did not list, under 跟你有關 nothing. kit's own list is not cut at 30 again
  H.store["kit.machines.v1"] = withCh; out = render(wk); assert.match(out, /^任務\n跟你有關\n3\n全部\n40\n/); assert.doesNotMatch(out, /沒列出來/);
  H.clicks["kit-office-rel-all"]({}, cx); out = render(wk); assert.match(out, /還有 36 個比較舊的任務沒列出來/);
  M.office.setShowAll(false); render(wk);
  assert.equal(M.machines.readStatus({ kit: "1", api: "1.76", tasks: Array.from({ length: 52 }, (_, i) => card({ id: i + 1 })) }).tasks.length, 52);
  // an older kit (no for_you): every card, no toggle, no relation line
  H.store["kit.machines.v1"] = store(M.machines.tasksOf(mine.map(({ for_you, for_you_why, ...x }) => x)), "1.64");
  out = render(wk);
  assert.match(out, /內部修東西/);
  assert.doesNotMatch(out, /跟你有關|跟你的關係/); assert.ok(!H.ids.includes("kit-office-rel-mine"));
});

// ---------- kit mod 1.108 (#253): 首頁 is the overview; an open card keeps up and goes once it is closed ----------
test("kit mod 1.108 (#253): an open card picks up its state on the next 5 s read; done or gone: 這張已經收了, the page underneath after 3 s; 首頁's card not kept (tab left, 10 min untouched, 首頁 pressed), ‹ 等你 back (kit mod 1.119: 首頁 is 等你)", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), base = H.answer;
  let state = "doing";
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "舊卡", state, acts: [{ k: 1, text: "a", done: state === "done" }], meets: [], thread: [] }), stderr: "" };
    return base(argv, on); };
  const card = (id) => ({ id, title: "舊卡", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [{ k: 1, text: "a" }] });
  const put = (ids) => { H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: M.machines.tasksOf(ids.map(card)), office: { boss: "boss", tab: "t3" }, stuck: [] }] }; };
  put([240, 241]);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.panes = [{ pane: "ph", mod: "kit", tab: "th", terminal: null }, { pane: "pt", mod: "kit", tab: "tt", terminal: null }];
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "th", name: "等你", active: true }, { id: "tt", name: "任務" }, { id: "tz", name: "zsh" }] }];
  const shown = (id) => { for (const tb of H.spaces[0].tabs) tb.active = tb.id === id; };
  // 1. the open card's state as the 5 s read says, though the list's row is the old one
  const wk = view(M, { role: "office", page: "tasks" }); await settle();
  render(wk); H.clicks["kit-task-here#240"]({}, cx); await settle();
  assert.match(render(wk), /在做\n· #herdr/);
  state = "review"; await tick();
  assert.match(render(wk), /等審查\n· #herdr/, "the next read's state, the list not read again");
  // 2. closed: 做完 and 這張已經收了 on it; 3 s later the page underneath, nothing kept
  state = "done"; await tick(); await tick();   // the read, then the 400 ms tick that sees it
  let out = render(wk);
  assert.match(out, /做完\n· #herdr/); assert.match(out, /這張已經收了，馬上回到任務/); assert.doesNotMatch(out, /1\/1 做完/, "1.292: no bar once done");
  await tick(); assert.equal(wk.part.taskOpen, "here#240", "still there before 3 s");
  wk.part.gone.at -= 3100; await tick();
  assert.equal(wk.part.taskOpen, null, "back to 卡片"); assert.equal(H.store["kit.office.open"], null); assert.doesNotMatch(render(wk), /已經收了/);
  // gone from its machine's list (kit no longer lists it): the same
  state = "doing"; render(wk); H.clicks["kit-task-here#241"]({}, cx); await settle(); put([240]); await tick();
  assert.match(render(wk), /這張已經收了/); wk.part.gone.at -= 3100; await tick(); assert.equal(wk.part.taskOpen, null);
  put([240, 241]);
  // 3. 首頁: a card opened there shows, ‹ 首頁 in the title brings the overview back
  const wh = view(M, { role: "office" }); await settle(); await tick();
  wh.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows)[0], cx); await settle();
  out = render(wh);
  assert.equal(wh.part.taskOpen, "here#240"); assert.match(out, /‹ 等你/); assert.doesNotMatch(out, /沒有要你做的了/);
  { const was = H.layout; assert.doesNotMatch(out, /跟 Natasha 談/); H.layout = M.layout.natashaTree(M.layout.placed(userLayout(), false)); H.store["kit.natasha.fake"] = { linked: true };   // #1278
    assert.match(render(wh), /跟 Natasha 談/); H.runs = []; H.clicks["kit-office-natasha"]({}, cx); assert.deepEqual(H.runs.map((r) => r[0]), ["layout.toggle", "natasha.open"]);
    M.common.find(H.layout, "kit-natasha-panel").hidden = false; assert.doesNotMatch(render(wh), /跟 Natasha 談/, "open: she sees this page by herself"); H.layout = was; H.store["kit.natasha.fake"] = null; render(wh); }
  H.clicks["kit-office-back-home"]({}, cx); out = render(wh);
  assert.equal(wh.part.taskOpen, null); assert.match(out, /沒有要你做的了 ✓/); assert.doesNotMatch(out, /‹ 等你/);
  // kit mod 1.219 (#1064): Herdr opened again shows the card that was open, 任務 too; the keyboard stays where it was
  wh.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows)[0], cx); await settle();
  assert.deepEqual(H.store["kit.office.open"], { host: null, id: 240 });
  H.focus = null; const wh2 = view(M, { role: "office" }); await settle(); await tick();
  assert.equal(wh2.part.taskOpen, "here#240", "reopened 首頁: the card"); assert.equal(H.focus, null, "the keyboard not taken"); await wh2.close(cx);
  const wk2 = view(M, { role: "office", page: "tasks" }); await settle();
  assert.equal(wk2.part.taskOpen, "here#240", "任務 too"); await wk2.close(cx);
  // a pane header's chip asking for it just now still opens it there
  H.store["kit.office.open"] = { host: null, id: 240, at: Date.now() };
  const wh3 = view(M, { role: "office" }); await settle(); await tick(); assert.equal(wh3.part.taskOpen, "here#240", "asked for now: shown");
  // another tab shown: 首頁 drops its card
  await tick(); assert.equal(wh.part.taskOpen, "here#240");
  shown("tz"); await tick();
  assert.equal(wh.part.taskOpen, null, "tab left: the overview when you come back"); shown("th"); await tick();
  // 10 minutes untouched: the overview; 9 is not enough; a move of the mouse or a key counts
  wh.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows)[0], cx); await settle();
  wh.part.touchedAt = Date.now() - 9 * 60000; await tick(); assert.equal(wh.part.taskOpen, "here#240");
  wh.part.touchedAt = Date.now() - 10 * 60000 - 1; await tick(); assert.equal(wh.part.taskOpen, null, "10 minutes untouched");
  // 首頁 pressed in the left column while a card is open there: the overview
  wh.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows)[0], cx); await settle();
  const nav = view(M, { role: "office-nav" }); render(nav); H.clicks["kit-office-nav-home"]({}, cx); await tick();
  assert.equal(wh.part.taskOpen, null, "首頁 pressed: the overview");
  // 回到 #N from a cell shown from 首頁's card: 首頁 asks for that card again (it dropped it when its tab was left)
  H.layout = { id: "root", children: [NAV_BLOCK, { id: "b", content: { tab: 0 } }] };
  // (asked for in a later ms than the last one above: a fast machine runs all of this in one, and the same at is the same ask)
  await new Promise((r) => setTimeout(r, 2));
  H.store["kit.task.jump"] = { to: "t2", host: null, id: 240, tab: "th", at: Date.now() }; H.runs = [];
  M.tasks.backToCard();
  assert.equal(H.store["kit.office.open"].id, 240); assert.ok(H.store["kit.office.open"].at > 0); assert.deepEqual(H.runs, [["tab.select", { id: "th" }]]);
  await tick(); assert.equal(wh.part.taskOpen, "here#240", "the card on 首頁 again");
});

// ---------- kit mod 1.109 (#253): after an answer, 答好了 where it was pressed and the next step ----------
test("kit mod 1.109 (#253): an answer says 答好了 (and 按了之後) where it was pressed for 4 s, then 還有 N 件等你 › 帶我走 on the next one, or 沒有要你做的了 ✓ (a card from 首頁: back to the overview); 你驗收通過，這張收了", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), MIN = 60000, base = H.answer;
  let state = "doing";
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "pending" && a[1] === "answer") return { code: 0, stdout: JSON.stringify({ id: a[2], answer: a.at(-1), sent: true }), stderr: "" };
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "字大小", state, acts: [{ k: 1, text: "a", done: false }], meets: [], thread: [] }), stderr: "" };
    return base(argv, on); };
  const acc = { kind: "owner", id: "acc", what: "驗收：字大小", task: 7, since: now - 50 * MIN, machine: "srv", choices: ["通過", "要改"], then: "這張卡收掉" };
  const other = { kind: "owner", id: "q2", what: "要你同意：升 kit", since: now - 5 * MIN, machine: "srv", choices: ["好", "不要"] };
  const put = (pending) => { H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, pending,
    tasks: M.machines.tasksOf([{ id: 7, title: "字大小", channel: "herdr", state: "review", agents: [], tabs: [], since: now, at: now, private: false, acts: [{ k: 1, text: "a" }] }]) },
    { key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: [], office: { boss: "boss", tab: "t3" }, stuck: [] }] }; };
  put([acc, other]);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const card = () => M.machines.taskRows(H.store["kit.machines.v1"].rows).find((x) => x.id === 7);
  // 1. on a card opened on 等你, another one waiting: 答好了：通過, kit's 按了之後, 還有 1 件等你 › 帶我走 at once
  const w = view(M, { role: "office" }); await settle(); await tick();
  w.part.openTask(card(), cx); await settle(); render(w);
  H.clicks["kit-graph-answer-acc-0"]({}, cx); await settle(); await tick();
  let out = render(w);
  assert.match(out, /已答：通過/); assert.match(out, /按了之後：這張卡收掉/); assert.match(out, /還有 1 件等你 › 帶我走/);
  assert.ok(H.ids.indexOf("kit-office-card-col") < H.ids.indexOf("kit-office-after"), "on the card, where it was pressed");
  assert.ok(!H.ids.includes("kit-office-msg"), "not said again at the top");
  H.overlays = []; H.clicks["kit-office-after-guide"]({}, cx);
  assert.equal(H.store["kit.guide.go"].key, "srv|q2", "帶我走 on the next one"); assert.equal(H.overlays.at(-1)?.props?.role, "guide");
  // 4 s on: the words go, the next step stays; 20 s: all gone; the card stays (one still waits)
  w.part.after.at -= 4100; await tick(); out = render(w);
  assert.doesNotMatch(out, /按了之後/); assert.match(out, /還有 1 件等你 › 帶我走/); assert.equal(w.part.taskOpen, "m:srv#7");
  w.part.after.at -= 16000; await tick(); out = render(w);
  assert.ok(!H.ids.includes("kit-office-after"), "20 s: gone"); assert.equal(w.part.taskOpen, "m:srv#7");
  // 2. none left: 沒有要你做的了 ✓, and 4 s later 首頁's overview again
  H.store["kit.answered"] = {}; put([acc]); render(w);
  H.clicks["kit-graph-answer-acc-0"]({}, cx); await settle(); await tick(); out = render(w);
  assert.match(out, /已答：通過/); assert.match(out, /✓\n都答完了\n回等你/, "kit mod 1.114: 都答完了 and the way back"); assert.doesNotMatch(out, /件等你/);
  w.part.after.at -= 3000; await tick(); assert.equal(w.part.taskOpen, "m:srv#7", "not before 4 s");
  w.part.after.at -= 1100; await tick(); out = render(w);
  assert.equal(w.part.taskOpen, null, "back to 等你"); assert.match(out, /沒有要你做的了 ✓/); assert.doesNotMatch(out, /都答完了/, "the words gone with it");
  // 3. 等你's questions (kit mod 1.119): the block above them; another card opened meanwhile drops it
  H.store["kit.answered"] = {}; put([acc, other]); render(w);
  H.clicks["kit-graph-answer-q2-0"]({}, cx); await settle(); await tick(); out = render(w);
  // kit mod 1.307 (#253): nothing comes in above them (they moved down, and up again 20 s later under the pointer): the head's button stays, on the next one
  assert.match(out, /已答：好/); assert.match(out, /帶我走（1）/); assert.ok(!H.ids.includes("kit-office-after"), "no line of its own above the questions");
  H.clicks["kit-office-guide"]({}, cx); assert.equal(H.store["kit.guide.go"].key, "srv|acc", "帶我走 on the next one");
  w.part.openTask(card(), cx); await tick(); assert.equal(w.part.after, null, "another card: dropped");
  // 4. an older kit mod's 找我的 tab (等你): 帶我走（N） stays in the head (kit mod 1.307), none left there too
  H.store["kit.answered"] = {}; put([acc, other]); w.part.closeCard(cx);
  const wm = view(M, { role: "office", page: "mine" }); await settle(); await tick();
  assert.match(render(wm), /帶我走（2）/);
  H.clicks["kit-graph-answer-q2-1"]({}, cx); await settle(); await tick(); out = render(wm);
  assert.match(out, /已答：不要/); assert.match(out, /帶我走（1）/); assert.doesNotMatch(out, /件等你 ›/);
  // not taken by kit: no 答好了, kit's red words
  H.store["kit.answered"] = {}; const plain = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1); return a[0] === "pending" && a[1] === "answer" ? kitError("busy", "kit 在忙") : plain(argv, on); };
  render(wm); H.clicks["kit-graph-answer-q2-0"]({}, cx); await settle(); await tick(); out = render(wm);
  assert.doesNotMatch(out, /已答/); assert.match(out, /✕ 沒送出：kit 在忙\n重試/); assert.equal(wm.part.after, null);
  H.answer = plain; await wm.close(cx);
  // 5. kit closes the card after your 通過: 你驗收通過，這張收了 (another answer, or none: 這張已經收了 as 1.108)
  H.store["kit.answered"] = {}; put([acc, other]);
  const wk = view(M, { role: "office", page: "tasks" }); await settle(); await tick();
  wk.part.openTask(card(), cx); await settle(); render(wk);
  H.clicks["kit-graph-answer-acc-0"]({}, cx); await settle();
  state = "done"; await tick(); await tick();
  assert.match(render(wk), /你驗收通過，這張收了，馬上回到任務/);
  wk.part.gone.at -= 3100; await tick(); assert.equal(wk.part.taskOpen, null);
  state = "doing"; H.store["kit.answered"] = {}; wk.part.openTask(card(), cx); await settle(); render(wk);
  H.clicks["kit-graph-answer-acc-1"]({}, cx); await settle();
  state = "done"; await tick(); await tick();
  out = render(wk); assert.match(out, /這張已經收了，馬上回到任務/); assert.doesNotMatch(out, /你驗收通過/, "要改 was the last answer");
  await wk.close(cx); await w.close(cx);
});

test("kit mod 1.110 (#264): the channel reads like a chat app: the newest at the bottom and kept there (↓ N 則新訊息 when reading higher up), kit's notices one grey line, 成員 N in the head, day lines and 以下是新訊息, a sender's lines in 5 minutes one group, a card's lines one row 「#N 標題 · N 則回覆」, times as 23:41 / N 分鐘前; who by Herdr's name, renamed: the next tick", async (M) => {
  fresh(); noon(); fakeKit({ api: "1.46" });
  const { talkItems, dayText, talkTime } = M.office, MIN = 60000, HOUR = 60 * MIN, now = Date.now(), sec = (ms) => Math.floor(ms / 1000);
  // the days and times, on fixed clocks
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
  assert.equal(dayText(at(9, 1), at(9, 23)), "今天"); assert.equal(dayText(at(8, 23), at(9, 0, 5)), "昨天");
  assert.equal(dayText(at(8, 10), at(10, 10)), "12/8"); assert.equal(dayText(new Date(2025, 11, 8).getTime(), at(10, 10)), "2025/12/8");
  assert.equal(talkTime(at(9, 23, 41), at(9, 23, 43)), "2 分鐘前"); assert.equal(talkTime(at(9, 23, 41), at(10, 1)), "23:41", "older than an hour: the clock");
  const mid = new Date(now); mid.setHours(0, 0, 0, 0);
  const T0 = mid.getTime(), today = (ms) => Math.max(T0 + 60000, now - ms);
  const talk = [
    { id: 1, from: "lead-agent", at: sec(T0 - 50 * HOUR), text: "[#herdr #5] 開工：修 CI。分工：t7 查 flaky test", reply_to: null },
    { id: 2, from: "lead-agent", at: sec(T0 - 2 * HOUR), text: "早，CI 我在看", reply_to: null },
    { id: 3, from: "lead-agent", at: sec(T0 - 2 * HOUR + 2 * MIN), text: "應該是 flaky", reply_to: null },
    { id: 4, from: "lead-agent", at: sec(T0 - 2 * HOUR + 20 * MIN), text: "再看一下", reply_to: null },
    { id: 5, from: "t9", at: sec(today(10 * MIN)), text: "[#herdr #5] 測試修好了", reply_to: null },
    { id: 6, from: null, at: sec(today(9 * MIN)), text: "好，謝謝", reply_to: 5 },
    { id: 7, from: "t7", at: sec(today(8 * MIN)), text: "不客氣", reply_to: 5 },
    { id: 8, from: "boss", at: sec(today(3 * MIN)), text: "CI 綠了：a3f91c2", reply_to: null, kind: "notice" },
    { id: 9, from: null, at: sec(today(MIN)), text: "大家好", reply_to: null }];
  const base = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    return a[0] === "channel" && a[1] === "show" ? { code: 0, stdout: JSON.stringify(talk), stderr: "" } : base(argv, on); };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([{ id: 5, title: "修 CI", channel: "herdr", state: "doing", agents: ["lead-agent"], tabs: ["t7"], since: now, at: now, private: false }]),
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["srv/t7"], configured: true, lead: "lead-agent", lead_tab: "t7" }]) }] };
  H.spaces = [{ id: "s2", name: "srv", machine: "srv", tabs: [{ id: "tab2", name: "ci 設計", named: true }] }];
  H.agents = [{ address: "srv/t7", tab: "tab2", space_name: "srv", status: "idle", title: "ci" }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  localStorage.setItem("kit.office.seen", JSON.stringify({ herdr: 4 }));   // the last line seen here before
  H.scrolledTo = []; H.scroll = { y: 0, content: 400, view: 500 };
  const w = view(M, { role: "office", page: "channel" }); await settle();
  // the layout as items: worked out from the talk once, not while drawing
  const items = talkItems(M.machines.talkOf(talk), { seen: 4 });
  assert.deepEqual(items.map((it) => it.k), ["day", "notes", "day", "msg", "msg", "msg", "day", "new", "thread", "notes", "msg"]);
  assert.deepEqual(items.filter((it) => it.k === "msg").map((it) => it.same), [false, true, false, false], "5. one sender within 5 minutes: one group; 18 minutes later: its name again");
  assert.deepEqual(talkItems(M.machines.talkOf(talk), { seen: 9 }).filter((it) => it.k === "new"), [], "nothing after the last seen: no line");
  let out = render(w);
  // 1. oldest first, the newest at the bottom
  const pos = (s) => out.indexOf(s);
  assert.ok(pos("修 CI") < pos("早，CI 我在看") && pos("早，CI 我在看") < pos("以下是新訊息") && pos("以下是新訊息") < pos("2 則回覆") && pos("2 則回覆") < pos("CI 綠了") && pos("CI 綠了") < pos("大家好"), "the newest at the bottom");
  // 4. day lines and 以下是新訊息
  assert.match(out, /\n昨天\n/); assert.match(out, /\n今天\n/); assert.match(out, /\n以下是新訊息\n/);
  // 2. kit's lines: one grey line, a click opens them
  assert.match(out, /#5 開工：修 CI\n›/); assert.match(out, /CI 綠了：a3f91c2\n›/); assert.doesNotMatch(out, /分工：t7 查 flaky test/);
  H.clicks["kit-office-notes-1"]({}, cx); out = render(w); assert.match(out, /#5 開工：修 CI\n分工：t7 查 flaky test/, "opened: in full");
  // 7. names: Herdr's, the tab grey beside (no kit agent name); times as clocks or minutes
  assert.doesNotMatch(out, /lead-agent/, "kit's agent name: not shown when a terminal matches");
  assert.equal(out.match(/\nci 設計\n\d\d:\d\d\n/g)?.length, 2, "5. a group shows the name once: two groups");
  assert.equal(Object.entries(H.tips).filter(([k, v]) => /^kit-office-talk-\d+-who$/.test(k) && v === "srv/t7").length, 2, "kit mod 1.120 (#295 名字): its address only as the name's tooltip");
  assert.match(out, /\n你\n\d+ 分鐘前\n大家好/); assert.doesNotMatch(out, /早，CI 我在看\n等 /, "the lead's own line waits for no one");
  assert.match(out, /負責 ci 設計\n/);
  // 6. a card's lines: one row, its replies not opened; a click opens the card
  assert.match(out, /#5\n修 CI\n2 則回覆\n\d+ 分鐘前\nci 設計：不客氣/); assert.doesNotMatch(out, /好，謝謝/);
  // 3. 成員 N: a button; its faces only once pressed
  assert.match(out, /成員 1\n/); assert.ok(!H.ids.includes("kit-office-member-list"));
  H.clicks["kit-office-members-btn"]({}, cx); render(w); assert.ok(H.ids.includes("kit-office-member-list") && H.clicks["kit-office-member-face-srv/t7"]);
  H.clicks["kit-office-members-btn"]({}, cx); render(w); assert.ok(!H.ids.includes("kit-office-member-list"), "pressed again: closed");
  // 1. kit mod 1.120 (#295 §4 站長: 開在最舊): opened at the newest line, 以下是新訊息 still a line above what is new. Kept
  // at the newest after it; the last line seen kept for 以下是新訊息
  await tick(); assert.equal(H.scrolledTo.at(-1), w.part.talkLast); assert.ok(w.part.talkLast > 5);
  // 1.289: to the empty line under the rows, not to the last row (taller than the area, Herdr would show it from its top)
  { render(w); const rows = H.ids.filter((x) => /^kit-office-talk-(row-\d+|end)$/.test(x)); assert.equal(rows.at(-1), "kit-office-talk-end"); assert.equal(rows.length - 1, H.scrolledTo.at(-1)); }
  await tick();
  assert.equal(JSON.parse(localStorage.getItem("kit.office.seen")).herdr, 9);
  // reading higher up: a new line counts in ↓ 1 則新訊息, pressed: to the bottom
  H.scroll = { y: 0, content: 2000, view: 500 }; await tick();
  talk.push({ id: 10, from: "t7", at: sec(now), text: "又紅了", reply_to: null });
  w.part.loadTalk(cx, true); await settle(); render(w); const n = H.scrolledTo.length; await tick();
  assert.equal(H.scrolledTo.length, n, "not moved while you read"); out = render(w);
  assert.match(out, /↓ 1 則新訊息/); H.clicks["kit-office-talk-new"]({}, cx);
  assert.equal(H.scrolledTo.at(-1), w.part.talkLast); assert.doesNotMatch(render(w), /則新訊息/, "pressed: at once, gone");
  // at the bottom: a new line scrolls there by itself
  H.scroll = { y: 1500, content: 2000, view: 500 }; await tick();
  talk.push({ id: 11, from: "t7", at: sec(now), text: "好了", reply_to: null });
  w.part.loadTalk(cx, true); await settle(); render(w); const m = H.scrolledTo.length; await tick();
  assert.equal(H.scrolledTo.length, m + 1); assert.doesNotMatch(render(w), /則新訊息/);
  // who is who follows Herdr: the tab renamed, the next tick shows the new name (the card's talk alike)
  assert.equal(M.names.whoName("lead-agent").name, "ci 設計");
  H.spaces[0].tabs[0].name = "CI 守門"; await tick(); out = render(w);
  assert.equal(out.match(/\nCI 守門\n\d\d:\d\d\n/g)?.length, 2); assert.doesNotMatch(out, /ci 設計/);
  assert.deepEqual(M.names.whoName("lead-agent"), { name: "CI 守門", cell: "srv/t7" });
  assert.deepEqual(M.names.whoName("nobody"), { name: "nobody", cell: null }, "no terminal matches: kit's name");
  // 6. the card's row opens the card
  H.clicks["kit-office-thread-5"]({}, cx); await settle();
  assert.equal(w.part.taskOpen, "m:srv#5");
  H.scroll = null; H.scrolledTo = null; localStorage.removeItem("kit.office.seen");
  await w.close(cx);
});
// ---------- kit mod 1.131 (#295 行動 11): the day line held at the top of a channel's talk ----------
test("kit mod 1.131 (#295 行動 11, as the phone's): scrolled past the talk's first day line, the day being read stays over the talk's top (from the rows' heights, zoom taken out); the tick, a wheel or a pointer move looks again; drawn only when the day changes", async (M) => {
  fresh(); noon(); fakeKit({ api: "1.46" });
  const MIN = 60000, HOUR = 60 * MIN, now = Date.now(), sec = (ms) => Math.floor(ms / 1000), mid = new Date(now); mid.setHours(0, 0, 0, 0);
  const T0 = mid.getTime(), today = (ms) => Math.max(T0 + 60000, now - ms);
  const talk = [
    { id: 1, from: "t7", at: sec(T0 - 50 * HOUR), text: "前天的話", reply_to: null },
    { id: 2, from: "t7", at: sec(T0 - 2 * HOUR), text: "昨天的話", reply_to: null },
    { id: 3, from: "t7", at: sec(T0 - 2 * HOUR + 30 * MIN), text: "昨天的第二句", reply_to: null },
    { id: 4, from: null, at: sec(today(MIN)), text: "今天的話", reply_to: null }];
  const base = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    return a[0] === "channel" && a[1] === "show" ? { code: 0, stdout: JSON.stringify(talk), stderr: "" } : base(argv, on); };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "m:srv", machine: "srv", state: "ok", api: "1.46", hasStatus: true, pending: [], tasks: [],
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["srv/t7"], configured: true, lead: "lead-agent", lead_tab: "t7" }]) }] };
  H.spaces = [{ id: "s2", name: "srv", machine: "srv", tabs: [{ id: "tab2", name: "ci 設計", named: true }] }];
  H.agents = [{ address: "srv/t7", tab: "tab2", space_name: "srv", status: "idle", title: "ci" }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  localStorage.setItem("kit.office.seen", JSON.stringify({ herdr: 4 }));
  H.scroll = { y: 0, content: 2000, view: 300 }; H.handlers = {};
  const w = view(M, { role: "office", page: "channel" }); await settle();
  let out = render(w);
  const days = w.part.talkDays, n = w.part.talkLast;
  assert.deepEqual(days.map((d) => d.words.replace(/^(\d{4}\/)?\d+\/\d+$/, "N/N")), ["N/N", "昨天", "今天"], "the talk's day lines, each at its row");
  // Herdr lays the rows out: 40 px each at zoom 1.5 (window px: 60)
  H.settings = { zoom: 1.5 }; render(w);
  for (let i = 0; i < n; i++) H.handlers.on_size_change[`kit-office-talk-row-${i}`]({ width: 600, height: 60 });
  const top = (j) => days[j].i * 44, count = (o, s) => o.split("\n").filter((x) => x === s).length;
  let notes = 0; const cx2 = { ...cx, notify() { notes++; } };
  // at the top: the first day line is on screen itself, nothing held
  w.part.stickyDay(cx2); assert.equal(w.part.stuckDay, null); assert.equal(count(render(w), "昨天"), 1); assert.equal(notes, 0);
  // past the first day line: that day held over the top (its words twice: held and in the talk)
  H.scroll.y = top(0) + 1; w.part.stickyDay(cx2); assert.equal(w.part.stuckDay, days[0].words); assert.equal(notes, 1);
  w.part.stickyDay(cx2); assert.equal(notes, 1, "the same day: not drawn again");
  out = render(w); assert.equal(count(out, days[0].words), 2);
  // into yesterday, just above today's line, then today's
  H.scroll.y = top(1) + 10; w.part.stickyDay(cx2); assert.equal(w.part.stuckDay, "昨天");
  H.scroll.y = top(2) - 1; w.part.stickyDay(cx2); assert.equal(w.part.stuckDay, "昨天", "today's line still under the top");
  H.scroll.y = top(2) + 1; w.part.stickyDay(cx2); assert.equal(w.part.stuckDay, "今天"); assert.equal(notes, 3);
  out = render(w); assert.equal(count(out, "今天"), 2); assert.equal(count(out, "昨天"), 1);
  // a wheel over the talk: looked at again just after (the scroll ran), once however many came
  H.afters = []; H.scroll.y = 0;
  H.handlers.on_scroll_wheel["kit-office-talk-area"]({ delta: { x: 0, y: 30 } }, cx2); H.handlers.on_scroll_wheel["kit-office-talk-area"]({ delta: { x: 0, y: 30 } }, cx2);
  assert.equal(H.afters.length, 1); H.afters.shift()(cx2); assert.equal(w.part.stuckDay, null, "back at the top: none held");
  // the scrollbar dragged (no wheel): the 400 ms tick sees it
  H.scroll.y = top(1) + 1; await tick(); assert.equal(w.part.stuckDay, "昨天");
  // a row grew (a line opened): the day lines below move with it
  H.handlers.on_size_change["kit-office-talk-row-0"]({ width: 600, height: 60 + 1.5 * 400 }); w.part.stickyDay(cx2);
  assert.equal(w.part.stuckDay, days[0].words, "yesterday's line now 400 px lower: still the first day");
  H.scroll = null; H.settings = null; H.afters = []; localStorage.removeItem("kit.office.seen"); H.answer = base;
  await w.close(cx);
});
// ---------- kit mod 1.111 (#253): one Kit tab; 卡片 lets a closed card go; 決定 once; 帶我走 shows its card ----------
test("kit mod 1.111 (#253): the left column turns one Kit tab (selected, renamed, the older Kit tabs closed; none: made once); the pane follows the page; 卡片 drops its card (tab left, pressed again, reload), ‹ 任務; 回到 #N gives that page back", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), base = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "卡", state: "doing", acts: [], meets: [], thread: [] }), stderr: "" };
    return base(argv, on); };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([{ id: 240, title: "卡", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [] }]), office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.layout = { id: "root", children: [NAV_BLOCK, { id: "b", content: { tab: 0 } }] };
  // none yet: made once, in this computer's space
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "tz", name: "zsh", active: true }] }];
  const nav = view(M, { role: "office-nav" }); render(nav);
  H.runs = []; H.clicks["kit-office-nav-home"]({}, cx);
  assert.deepEqual(H.runs, [["tab.new", { name: "等你", space: "s1", mod: "kit", props: { role: "office", page: "home" } }], ["tab.move", { index: 1 }]]);
  assert.equal(H.store["kit.office.page"], "home");
  // there (and two an older kit mod made, one per page): that one selected and renamed, the other Kit tabs closed; a
  // tab with a terminal beside its Kit pane is not ours to close
  H.panes = [{ pane: "pm", mod: "kit", tab: "tm", terminal: null }, { pane: "ph", mod: "kit", tab: "th", terminal: null }, { pane: "pc", mod: "kit", tab: "tc", terminal: null },
    { pane: "px", mod: "kit", tab: "tx", terminal: null }, { pane: "py", tab: "tx", terminal: "t9" }];
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "th", name: "首頁" }, { id: "tm", name: "找我的", active: true }, { id: "tc", name: "任務" }, { id: "tx", name: "角色" }, { id: "tz", name: "zsh" }] }];
  const w = view(M, { role: "office", page: "mine" }); await settle(); await tick();
  H.runs = []; render(nav); H.clicks["kit-office-nav-tasks"]({}, cx);
  assert.deepEqual(H.runs, [["tab.rename", { id: "tm", name: "任務" }], ["tab.select", { id: "tm" }], ["tab.close", { id: "th" }], ["tab.close", { id: "tc" }]], "the shown Kit tab turned; no new tab");
  H.spaces[0].tabs = H.spaces[0].tabs.filter((tb) => !["th", "tc"].includes(tb.id)); H.spaces[0].tabs[0].name = "任務";
  H.runs = []; render(nav); H.clicks["kit-office-nav-tasks"]({}, cx);
  assert.deepEqual(H.runs, [["tab.select", { id: "tm" }]], "its name already: only selected");
  // the pane shows the page picked; the left column lights it
  await tick(); assert.equal(w.part.kind, "tasks"); assert.match(render(w), /^任務\n[^]*\n#240\n#herdr\n剛剛\n卡\n/);
  render(nav); assert.equal(H.colors["kit-office-nav-tasks"]?.bg != null, true, "卡片 lit");
  // 卡片: a card opened there goes when 卡片 is pressed again, ‹ 任務 in the title, and when its tab is left
  render(w); H.clicks["kit-task-here#240"]({}, cx); await settle();
  assert.equal(w.part.taskOpen, "here#240"); assert.match(render(w), /‹ 任務/);
  H.clicks["kit-office-back-home"]({}, cx); assert.equal(w.part.taskOpen, null, "‹ 任務: the list");
  render(w); H.clicks["kit-task-here#240"]({}, cx); await settle(); await tick();
  render(nav); H.clicks["kit-office-nav-tasks"]({}, cx); await tick(); assert.equal(w.part.taskOpen, null, "卡片 pressed again: the list");
  render(w); H.clicks["kit-task-here#240"]({}, cx); await settle(); await tick();
  H.spaces[0].tabs.forEach((tb) => { tb.active = tb.id === "tz"; }); await tick(); assert.equal(w.part.taskOpen, null, "tab left: the list when you come back");
  H.spaces[0].tabs.forEach((tb) => { tb.active = tb.id === "tm"; });
  // 等你 doesn't keep its card either (kit mod 1.119: 找我的, which kept it, is 等你); an older kit mod's "mine" is 等你
  H.store["kit.office.page"] = "mine"; await tick(); assert.equal(w.part.kind, "home"); render(w);
  w.part.openTask(M.machines.taskRows(H.store["kit.machines.v1"].rows)[0], cx); await settle();
  H.store["kit.office.page"] = "tasks"; await tick(); assert.equal(w.part.kind, "tasks"); assert.equal(w.part.taskOpen, null, "another page: the card goes");
  H.store["kit.office.page"] = "home"; await tick(); assert.equal(w.part.taskOpen ?? null, null, "等你 again: the list");
  // 回到 #N from a cell shown from that card: the Kit tab, that page, the card asked for again
  H.store["kit.task.jump"] = { to: "t2", host: null, id: 240, tab: "tm", page: "tasks", at: Date.now() }; H.runs = [];
  M.tasks.backToCard();
  assert.deepEqual(H.runs, [["tab.select", { id: "tm" }]]); assert.equal(H.store["kit.office.page"], "tasks");
  await tick(); assert.equal(w.part.kind, "tasks"); assert.equal(w.part.taskOpen, "here#240", "the card on 卡片 again");
  assert.equal(M.tasks.pageTab("tasks"), "tm"); assert.equal(M.tasks.pageTab("home"), null);
  H.answer = base; await w.close(cx);
});
test("kit mod 1.111 (#253): 決定 says a conclusion once; 帶我走 names its card (a click opens it, the dialog goes) and goes back with 上一題", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const now = Date.now(), t = new Proxy({}, { get: () => "#334455" });
  const x = { key: "here#9", id: 9, host: null, title: "卡", acts: [], meets: [], tabs: [], agents: [] };
  const d = { acts: [], meets: [], thread: [{ at: now - 2000, kind: "meetend", agent: "ops", text: "先修再上線" }, { at: now - 1000, kind: "meetend", agent: "ops", text: "先修再上線 " }, { at: now, kind: "meetend", agent: "ops", text: "再說" }] };
  H.strings = []; M.tasks.cardView(t, 13, x, { key: x.key, data: d }, null, null, now, { plain: true, talk: false });
  const out = H.strings.join("\n");
  assert.equal(out.match(/^先修再上線$/gm)?.length, 1, "the same line once"); assert.match(out, /先修再上線\n再說\n決定/);
  // 帶我走: #7 and its title under the question (kit mod 1.119); 上一題 and 跳過 go both ways round
  H.store["kit.machines.v1"] = guideRows(M, [gq("q1", 5, { task: 7 }), gq("q2", 50), gq("q3", 10)]);
  H.layout = { id: "root", children: [NAV_BLOCK, { id: "b", content: { tab: 0 } }] }; H.spaces = [{ id: "s1", active: true, tabs: [] }];
  const g = view(M, { role: "guide", overlay: "o1" }); await settle();
  assert.match(render(g), /第 1 題／共 3 題\n看清單\n(?:[^\n]*\n)?題q2/);   // 1.202: its dim line above it
  // kit mod 1.244: each question's box has its own id, by which Herdr keeps where it was scrolled to: the next one opens at its top
  const box = () => { H.ids = []; render(g); const v = H.ids.filter((x) => String(x).startsWith("kit-guide-body")); H.ids = null; return v.join(); }, first = box();
  H.clicks["kit-guide-skip"]({}, cx); assert.notEqual(box(), first); H.clicks["kit-guide-prev"]({}, cx); assert.equal(box(), first);
  // kit mod 1.245: in a low window the question gives way (Herdr shrinks a dialog's root with min_h(0)), not the row under it
  H.shrinks = []; render(g); assert.ok(H.shrinks.includes("kit-guide") && H.shrinks.some((x) => String(x).startsWith("kit-guide-body-"))); H.shrinks = null;
  H.clicks["kit-guide-prev"]({}, cx); let o = render(g); assert.match(o, /第 3 題／共 3 題\n看清單\n#7\n#herdr\n題q1\n上線 web/, "before the first: the last");
  H.clicks["kit-guide-prev"]({}, cx); assert.match(render(g), /題q3/);
  H.clicks["kit-guide-skip"]({}, cx); assert.match(render(g), /題q1/);
  H.runs = []; render(g); H.clicks["kit-guide-lead-task"]({}, cx);
  assert.deepEqual([H.store["kit.office.open"].host, H.store["kit.office.open"].id], ["srv", 7], "its card asked for on 任務 (kit mod 1.119)");
  assert.ok(H.runs.some(([n]) => n === "tab.new")); assert.deepEqual(H.closed, ["o1"], "the dialog goes");
  await g.close(cx);
});
// ---------- kit mod 1.248 (#1188): gpui-kit's own parts on 任務 ----------
test("kit mod 1.248 (#1188): 頻道 is a menu (Herdr's Popover: opens, up/down and Enter pick, a pick closes it, no taller than the page), a face has a card over it (HoverCard: its inside only for the face the pointer is on, a click on the face goes to the cell); a Herdr without them draws the pills and the plain face", async (M) => {
  const now = Date.now(), S0 = globalThis.__stubs, task = (id, channel, o = {}) => ({ id, title: `題 ${id}`, channel, state: "doing", agents: [], tabs: ["t2"], since: now, at: now, private: false, acts: [], ...o });
  const row = () => ({ done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([task(7, "herdr"), task(8, "infra"), task(9, "nook", { tabs: ["t9"] })]), office: { boss: "boss", tab: "t3" }, stuck: [] }] });
  const open = async () => { fresh(); fakeKit({ api: "1.46" }); H.store["kit.machines.v1"] = row(); H.layout = { id: "root", children: [NAV_BLOCK] };
    H.agents = [{ address: "t2", app: "claude-code", status: "working", title: "x" }];
    H.store["kit.office.view"] = { v: "tasks", r: "all" }; const w = view(M, { role: "office", page: "tasks" }); await settle(); await tick(); return w; };
  // without: as before
  let w = await open(), out = render(w);
  assert.ok(!H.ids.includes("kit-office-chan-pick-menu") && !("Popover" in S0)); H.clicks["kit-office-chan-pick"]({}, cx); render(w);
  assert.ok(H.ids.includes("kit-office-chan-chips"), "no Popover: the pills on a line of their own"); await w.close(cx);
  // with: the stub draws a popover's content while it is open, a hover card's always (as Herdr's describes it)
  const seen = { pop: {}, cards: {} };
  const part = (rec) => ({ new: (id) => { const o = { id }; rec[id] = o; const p = new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : (...a) => { if (k === "when") { if (a[0]) a[1](p); return p; } o[k] = a[0]; return p; }), apply: () => p }); return p; } });
  S0.Popover = part(seen.pop); S0.HoverCard = part(seen.cards);
  const hover = {}, realOn = H.handlers;
  try {
    w = await open(); out = render(w);
    const pop = () => seen.pop["kit-office-chan-pick-pop"];
    assert.equal(pop().open, false); assert.ok(!H.ids.includes("kit-office-chan-pick-menu"), "shut: no items made");
    pop().on_open_change(true, cx); render(w);
    assert.equal(pop().open, true); assert.ok(["all", "#herdr", "#infra", "#nook"].every((c) => H.ids.includes(`kit-office-chip-${c.replace("#", "")}`)), "its items: 全部頻道 and each channel");
    assert.ok(!H.ids.includes("kit-office-chan-chips"), "no line of pills under the head");
    const key = (k) => { H.keyDowns["kit-office-chan-pick-menu"]({ key: k }, { ...cx, stop_propagation() {} }); render(w); };
    key("down"); key("down"); key("up"); key("down"); assert.equal(w.part.menuAt, 1);
    key("enter"); out = render(w);
    assert.equal(w.part.chanOpen, false, "a pick shuts it"); const picked = out.match(/#(7|8|9)\n/g) ?? []; assert.equal(new Set(picked).size, 1, `one channel's tasks: ${picked}`);
    pop().on_open_change(true, cx); render(w); key("up"); key("enter"); out = render(w);
    for (const n of [7, 8, 9]) assert.match(out, new RegExp(`#${n}\n`), "全部頻道: all of them again");
    // the card over a face: only the one the pointer is on has an inside
    const ids = Object.keys(seen.cards); assert.ok(ids.includes("kit-task-hc-here#7"), `a card on the face: ${ids}`);
    assert.ok(!H.ids.some((id) => /^kit-task-hc-.*-card$/.test(id)), "nobody hovered: no card's inside");
    w.part.faceOn = "kit-task-hc-here#7"; H.ids.length = 0; out = render(w);
    assert.deepEqual(H.ids.filter((id) => /^kit-task-hc-.*-card$/.test(id)), ["kit-task-hc-here#7-card"]);
    assert.match(out, /手上\n#7 題 7\n#8 題 8\n去那格\n/, "what it has; 去那格"); assert.ok(H.clicks["kit-office-hc-go"] && H.clicks["kit-task-hc-here#7-face"], "the face itself goes there too: nothing only by hovering");
    // kit mod 1.251: up/down bring the item into view (14 channels at 150%: it went out of sight); near the window's foot the card opens over the face
    pop().on_open_change(true, cx); render(w); H.scrolledTo = []; key("down"); key("down"); assert.deepEqual(H.scrolledTo, [0, 1]); pop().on_open_change(false, cx); render(w);
    const face = () => seen.cards["kit-task-hc-here#8"], C = M.components;
    assert.equal(face().anchor, "top_left");
    for (const [y, h, zoom, up] of [[100, 788, 1, false], [700, 788, 1, true], [450, 788, 1, false], [450, 788, 1.5, true], [160, 300, 1, true], [100, 300, 1, false]]) {
      window.mouse_position = () => ({ x: 0, y }); window.viewport_size = () => ({ width: 700, height: h }); assert.equal(C.cardUp(zoom), up, `${y} of ${h} at ${zoom}`); }
    w.part.faceUp = true; render(w); assert.equal(face().anchor, "bottom_left");
    // a page 180 wide: 跟你有關｜全部 without their counts, the box to find by no wider than the page
    const segs = (fit) => { H.widths = {}; C.segChips(M.common.theme(), { small: 13, meta: 12 }, "x", [{ id: "a", label: "跟你有關", n: 10, on: true, click() {} }, { id: "b", label: "全部", n: 30, click() {} }], fit); return H.widths.a + H.widths.b + 6; };
    assert.ok(segs(158) <= 158 && segs(0) > 158 && segs(400) === segs(0), `${segs(158)} ${segs(0)}`);
    await w.close(cx);
  } finally { delete S0.Popover; delete S0.HoverCard; delete window.mouse_position; delete window.viewport_size; }
});
// kit mod 1.299 (#1188): the Kit panel's 規則｜技能｜… are 任務's segments: the picked one a plate that slides; narrow: the counts go, no word cut
machinesTest("kit mod 1.299: the Kit panel's tabs are the sliding segments, and fit a narrow panel", async (M) => {
  fleet({ "": { status: STATUS() } });
  const { v } = await machinesPanel(M), ids = ["rule", "skill", "mcp", "plugin", "machines"].map((k) => `tab-${k}`);
  const look = (w) => { H.handlers.on_size_change["kit-root"]({ width: w, height: 600 }, cx); H.ids = []; H.widths = {}; render(v); return { w: ids.reduce((a, id) => a + H.widths[id], 6), plate: H.widths["kit-repo-kinds-plate"] }; };
  render(v); const wide = look(900);
  assert.ok(H.ids.includes("kit-repo-kinds-plate") && wide.plate === H.widths["tab-skill"], "the plate is as wide as the picked one");
  H.clicks["tab-mcp"]({}, cx); H.ids = []; H.widths = {}; render(v); assert.equal(H.widths["kit-repo-kinds-plate"], H.widths["tab-mcp"], "and goes to the next pick");
  const narrow = look(wide.w + 60); assert.ok(narrow.w < wide.w && narrow.w <= wide.w - 40, `narrow: the counts go ${narrow.w} ${wide.w}`);
});
// ---------- kit mod 1.112 (#265): the CI panel's look ----------
test("kit mod 1.112 (#265): sections are plain heads (1.250); card lists are job rows (a mark, #id title and its tag, grey n/m · who · when; no table head); buttons two kinds at one height; 首頁's counts are pills; a card is three blocks", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const now = Date.now(), base = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "改字大小", state: "doing", goal: "字 15", acts: [{ k: 1, text: "量", done: true }, { k: 2, text: "改", done: false }], meets: [],
      thread: [{ at: now - 60000, kind: "say", agent: "dev", tab: "t2", text: "改好了" }] }), stderr: "" };
    return base(argv, on); };
  const q = { kind: "owner", id: "q1", what: "要你同意：升 kit", since: now - 5 * 60000, choices: ["好（建議）", "不要"], task: 7 };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.46", hasStatus: true, pending: [q],
    tasks: M.machines.tasksOf([{ id: 7, title: "改字大小", channel: "herdr", state: "doing", agents: [], tabs: ["t2"], since: now, at: now, private: false, acts: [{ k: 1, text: "量", done: true }, { k: 2, text: "改" }] },
      { id: 8, title: "沒人接的", channel: "herdr", state: "new", agents: [], tabs: [], since: now, at: now, private: false, acts: [] }]), office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const look = (v) => { H.colors = {}; return render(v); };   // each element's colors from this render
  // 等你 (kit mod 1.119, #295 頁首): one head line (its name, its pills, 帶我走 the one solid button)
  const w = view(M, { role: "office" }); await settle(); await tick();
  let out = look(w);
  assert.match(out, /^等你 1\n全部\n題目\n1\n回你\n剛剛更新\n帶我走（1）\n/, "the head: the name, its pills, 帶我走 on the right");
  assert.equal(H.colors["kit-office-guide"].bg, "#solid", "帶我走 solid");
  assert.deepEqual([H.colors["kit-mine-filters-plate"].bg, H.colors["kit-mine-f-q"]?.bg], ["#selected", undefined], "the picked one on the raised plate (kit mod 1.248)");
  assert.equal(H.colors["kit-graph-answer-q1-0"].bg, "#solid", "the suggested answer solid"); assert.equal(H.colors["kit-graph-answer-q1-1"].border_color, "#foreground", "the others bordered");
  assert.ok(H.ids.some((id) => id.startsWith("kit-mine-ch-")) && !H.ids.some((id) => id.startsWith("kit-office-asks-")), "kit mod 1.117: by channel, no age bands");
  // 任務: no table head; a row: #id, its title, ● channel · when; under it its dots, where it stands, who
  H.store["kit.office.page"] = "tasks"; await tick(); out = look(w);
  assert.doesNotMatch(out, /\n#\n任務\n狀態\n/, "no table head"); assert.ok(!H.ids.some((id) => /group-.*-head/.test(id)));
  assert.match(out, /在做\n1\n(?:[^\n]\n)?#7\n#herdr\n·\nt2\n剛剛\n升 kit\n1\/2\n等你 · 改字大小\n/, "the band (its count), then the row: #N #頻道 · 誰, its question the title (kit mod 1.124), its dots and where (1.203)");
  assert.match(out, /新的沒人接\n1\n#8\n#herdr\n剛剛\n沒人接的\n/, "not taken: no who");
  assert.ok(![H.colors["kit-office-group-doing"], H.colors["kit-task-here#7"]].some((c) => c?.bg === "#chrome" || c?.border_color), "kit mod 1.250 (#1188): no band behind a group's name, no line under it or between rows");
  H.clicks["kit-office-brief-line"]({}, cx); look(w);
  assert.ok(!H.colors["kit-office-brief-巡邏發現"]?.border_color, "主管早報's parts: the same heads");
  H.clicks["kit-office-brief-line"]({}, cx);
  // a card: what it is for, 行動, 成員, plain titles (kit mod 1.274)
  look(w); H.clicks["kit-task-here#7"]({}, cx); await settle(); out = look(w);
  assert.ok(H.ids.includes("kit-task-now-here#7") && H.ids.includes("kit-task-acts-here#7"), "現在 and 行動 blocks");
  assert.ok(["kit-task-now-here#7", "kit-task-acts-here#7-hd"].every((i) => !H.colors[i]?.bg && !H.colors[i]?.border_color), "kit mod 1.250: a plain title, no box, no band"); assert.doesNotMatch(out, /\n現在\n/, "kit mod 1.274: no title over what it is for"); assert.match(out, /行動 還有 1 個\n/); assert.match(out, /成員 1\n/); assert.doesNotMatch(out, /\n資料\n/, "nothing in it: not drawn (1.277)");
  assert.match(out, /目標\n字 15/, "目標 in 現在");
  // every button 辦公室 draws is one of two kinds at one height (solid for the one to press, else bordered)
  const src = ["office.js", "components.js"].map((f) => readFileSync(join(MOD, f), "utf8")).join("\n"), calls = src.match(/\bbtn\(t, [^\n]*/g);
  assert.ok(calls.length > 15);
  for (const c of calls) assert.match(c, /\{ small: true, kind: "(primary|outline)"/, c.slice(0, 120));
  assert.doesNotMatch(src, /kind: "(text|suggest)"|roomy: true, kind|tiny: true/, "no third kind, no other height");
  assert.doesNotMatch(src, /\bT\(t, 0\.\d+\)|tint\(t\.foreground/, "theme names, not the text color at a few %");
  H.answer = base; await w.close(cx);
});
// ---------- kit mod 1.113 (#273): a press draws at once; the timers share, skip what didn't change ----------
test("kit mod 1.113 (#273 站長: 按下去、切過去畫面都頓很久): the page picked, a card read before, an answer show in the render after the press (no tick, no kit); the timers ask Herdr and kit once and draw again only when something changed", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now(), base = H.answer;
  let shows = 0, status = null, hold = null;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") { shows++; return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "卡", state: "doing", goal: "字 15", acts: [], meets: [], thread: [] }), stderr: "" }; }
    if (a[0] === "pending" && a[1] === "answer") return hold.then(() => ({ code: 0, stdout: JSON.stringify({ id: a[2], sent: true }), stderr: "" }));
    if (a[0] === "status" && status) return { code: 0, stdout: JSON.stringify(status), stderr: "" };
    return base(argv, on); };
  const q = { kind: "owner", id: "q1", what: "驗收：字大小", since: now - 60000, choices: ["通過", "要改"] };
  const card = { id: 240, title: "卡", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [] };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true,
    pending: M.machines.pendingOf([q]), tasks: M.machines.tasksOf([card]), office: { boss: "boss", tab: "t3" }, stuck: [] }] };
  H.layout = { id: "root", children: [NAV_BLOCK, { id: "b", content: { tab: 0 } }] };
  H.panes = [{ pane: "pk", mod: "kit", tab: "tk", terminal: null }];
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "tk", name: "等你", active: true }, { id: "tz", name: "zsh" }] }];
  const nav = view(M, { role: "office-nav" }), w = view(M, { role: "office" }); await settle();
  assert.equal(w.part.kind, "home");
  // 1. a page picked in the left column: the pane draws it in the next render, no tick between
  render(nav); H.clicks["kit-office-nav-tasks"]({}, cx);
  assert.match(render(w), /^任務\n/, "任務 at once (it waited for the 400 ms tick)"); assert.equal(w.part.kind, "tasks");
  render(nav); H.clicks["kit-office-nav-home"]({}, cx); assert.match(render(w), /^等你 1\n/);
  // 2. a card read before opens with what it said at once, read again behind it
  render(nav); H.clicks["kit-office-nav-tasks"]({}, cx); render(w);
  H.clicks["kit-task-here#240"]({}, cx); await settle(); assert.equal(shows, 1); assert.match(render(w), /字 15/);
  w.part.closeCard(cx); render(w); H.clicks["kit-task-here#240"]({}, cx);
  assert.match(render(w), /字 15/, "its goal in the same frame, before kit task show answers"); await settle(); assert.equal(shows, 2, "read again behind it");
  // the 5-second read again said the same: not drawn again
  let drawn = 0; const c2 = { ...cx, notify() { drawn++; }, spawn: (f) => { const p = Promise.resolve().then(() => f(c2)); H.tasks.push(p); return p; } };
  w.part.loadTask(w.part.taskOpenTask, c2); drawn = 0; await settle(); assert.equal(drawn, 0, "the same card: no redraw");
  w.part.closeCard(cx);
  // 3. an answer: gone and 答好了 in the same frame, kit still at it; taken: stays gone
  let release; hold = new Promise((r) => { release = r; });
  render(nav); H.clicks["kit-office-nav-home"]({}, cx); render(w); H.clicks["kit-graph-answer-q1-0"]({}, cx);
  let out = render(w);
  assert.ok(!H.clicks["kit-graph-answer-q1-0"], "the question gone at the press"); assert.match(out, /已答：通過/);
  release(); await settle(); render(w); assert.ok(!H.clicks["kit-graph-answer-q1-0"]);
  // 4. the timers: a page of 辦公室 keeps none of these (the log, what agents said, who waits, kit agents --json): the
  // Agents button's do; Herdr's lists asked once each per draw of the left column
  H.calls = []; H.counts = {};
  for (const f of timers.filter((f) => f.ms === 2000)) f(cx); await settle();
  assert.equal(kitCalls("agents").length, 0, "no kit agents --json for a page of 辦公室");
  assert.equal(H.counts["shared:kit.events.v1"] ?? 0, 0, "no event log from a page"); assert.equal(H.counts["shared:kit.subs.v1"] ?? 0, 0, "no 做完等你看 from a page");
  H.counts = {}; render(nav);
  assert.ok(H.counts.spaces <= 2 && H.counts.panes <= 2, `the left column: Herdr's tabs looked at once or twice (${H.counts.spaces} spaces, ${H.counts.panes} panes)`);
  H.counts = {}; for (const f of timers.filter((f) => f.ms === 400)) f(cx); await settle();
  assert.equal(H.counts.spaces ?? 0, 0, "the 400 ms tick: no card open, Herdr's tabs not asked");
  // 5. pending read again with the same answer: nothing written (no redraw for every mod), the time kept in the module
  status = { kit: "0.32.40", api: "1.60", pending: [], tasks: [card], office: { boss: "boss", tab: "t3" } };
  M.machines.refreshPending(cx, "here"); await settle();
  H.counts = {}; H.calls = [];
  M.machines.refreshPending(cx, "here"); await settle();
  assert.equal(kitCalls("status").length, 1, "asked");
  assert.equal(H.counts["set:kit.machines.v1"] ?? 0, 0, "the same: not written"); assert.equal(M.machines.pendingDue(), null, "asked just now: not due");
  status = { ...status, pending: [{ ...q, id: "q2" }] }; M.machines.refreshPending(cx, "here"); await settle();
  assert.equal(H.counts["set:kit.machines.v1"], 1, "changed: written once"); assert.deepEqual(M.machines.pendingRows(H.store["kit.machines.v1"].rows).map((p) => p.id), ["q2"]);
  // #1504: which LLM each cell is in comes with this read too, not with the 10-minute load
  status = { ...status, gpt_models: [{ id: "gpt-a", name: "GPT-A" }], swap_tabs: { t1: { gpt: true, model: "gpt-a", want: "codex", want_model: "" } } };
  M.machines.refreshPending(cx, "here"); await settle();
  assert.equal(H.store["kit.machines.v1"].rows[0].swap?.tabs.t1?.gpt, true, "a cell just moved to GPT: seen at the next read");
  // asked while a read runs (an answer pressed then): once more after it, not dropped
  H.calls = []; let go; const slow = new Promise((r) => { go = r; }), plain = H.answer;
  H.answer = (argv, on) => ((argv[0] === "sh" ? argv[4] : argv[1]) === "status" ? slow.then(() => plain(argv, on)) : plain(argv, on));
  M.machines.refreshPending(cx, "here"); M.machines.refreshPending(cx, "here"); go(); await settle();
  assert.equal(kitCalls("status").length, 2, "the second ask ran after the first, not dropped");
  // a read that never ends (the script engine out of memory, #693 12/26): the next ones wait LOAD_TTL for it, then go on
  H.calls = []; let late; const turns = () => new Promise((r) => setTimeout(r, 20)), never = new Promise((r) => { late = r; });
  H.answer = (argv, on) => ((argv[0] === "sh" ? argv[4] : argv[1]) === "status" ? never.then(() => plain(argv, on)) : plain(argv, on));
  M.machines.refreshPending(cx, "here"); await turns(); H.answer = plain;
  skew += 60000; assert.equal(M.machines.pendingDue(), null, "a minute on: it may still come");
  skew += M.machines.LOAD_TTL; assert.equal(M.machines.pendingDue(), "all", "past what a read can take: due again");
  status = { ...status, pending: [{ ...q, id: "q3" }] }; M.machines.refreshPending(cx, "here"); await turns();
  assert.deepEqual(M.machines.pendingRows(H.store["kit.machines.v1"].rows).map((p) => p.id), ["q3"], "read again, not the dead run's promise waited for");
  late(); await turns(); assert.equal(M.machines.pendingDue(), "all", "the old one ending late changes nothing");
  // 6. what an agent said / its sub-agents, read again the same: nothing written (each write drew the whole window again)
  M.said.clearBook(); H.files = { "/Users/amy/.cache/nvim-jay/said/t9": JSON.stringify({ at: now, text: "做好了。" }), "/Users/amy/.cache/nvim-jay/subs/t9": JSON.stringify({ at: now, list: [] }) };
  const t9 = [ag("t9", "done")], r9 = [{ address: "t9", status_ms: now - 1000 }];
  H.counts = {}; M.said.saidTick(t9, r9, cx); await settle();
  assert.equal(H.counts["set:kit.said.v1"], 1, "read the first time: written"); assert.equal(H.store["kit.said.v1"].t9.text, "做好了。");
  skew += 70000; H.counts = {}; H.reads = [];
  M.said.saidTick(t9, r9, cx); await settle();
  assert.ok(H.reads.some(([p]) => p.endsWith("said/t9")), "read again (a minute on)");
  assert.equal((H.counts["set:kit.said.v1"] ?? 0) + (H.counts["set:kit.subs.v1"] ?? 0) + (H.counts["set:kit.bg.v1"] ?? 0), 0, "the same: nothing written");
  skew = 0; H.files = null;
  // 7. the header's lead, the Dock's turn, a relaunch that waits on you (looked at each tick): no shared write each tick
  H.counts = {}; M.header.leads("pA", now); M.header.leads("pA", now + 2500);
  assert.equal(H.counts["set:kit.header.lead"] ?? 0, 0);
  H.agents = [ag("t7", "idle")]; H.store["kit.relaunch.v1"] = { t7: { state: "failed", at: now - 60000, tool: "claude", name: "t7", what: "規則", why: "停在選單", stop: "feedback", lock: 0 } };
  H.counts = {}; for (let i = 0; i < 3; i++) { M.relaunch.relaunchTick(); await settle(); }
  assert.ok((H.counts["set:kit.relaunch.v1"] ?? 0) === 0, `looked at, nothing changed: not written (${H.counts["set:kit.relaunch.v1"]})`);
  assert.equal(H.store["kit.relaunch.v1"].t7.state, "failed");
  H.answer = base; H.counts = null; await w.close(cx);
});
// ---------- kit mod 1.114 (#234 screenshots on a card; ui-feel's ten points) ----------
// ---------- kit mod 1.115 (#273 round 2): pane headers share one tick; a draw asks Herdr once per list ----------
test("kit mod 1.115 (#273): one header ticks every header's pane with Herdr's lists read once; a pane in a hidden tab every 4th round; the same context numbers are not written; a draw reads each list once; the Agents button reads kit agents' list only when it changed", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "tab1", active: true }, { id: "tab2", active: false }] }];
  H.panes = [1, 2, 3].map((n) => ({ pane: `p${n}`, terminal: `t${n}`, tab: n === 3 ? "tab2" : "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }));
  H.agents = H.panes.map((p) => ({ address: p.terminal, pane: p.pane, status: "idle", app: "claude-code" })); H.terminals = H.agents.map((a) => ({ address: a.address, turn: 1 }));
  const heads = H.panes.map((p) => { const hp = { role: "header", pane: p.pane, terminal: p.terminal }; H.props = hp; return view(M, hp); });
  await settle(); for (let i = 0; i < 3; i++) { skew += 1600; for (const h of heads) h.part.tick(cx); await settle(); }   // kit api, kit list, context: asked
  // a round: the lead does all three panes; each of Herdr's lists once
  H.counts = {}; skew += 1600; for (const h of heads) h.part.tick(cx);
  for (const k of ["panes", "spaces", "agents", "terminals"]) assert.ok((H.counts[k] ?? 0) <= 1, `${k} asked ${H.counts[k]} times in a round (once at most)`);
  assert.ok((H.counts["shared:kit.ctx.v1"] ?? 0) <= 1, "kit.ctx.v1 read once for every pane");
  // the context asked again with the same numbers: nothing written
  await settle(); H.calls = []; H.counts = {}; skew += 66000;
  for (let i = 0; i < 4; i++) { for (const h of heads) h.part.tick(cx); await settle(); skew += 1600; }
  const asked = kitCalls("context").length;
  assert.ok(asked >= 2, `the contexts asked again a minute on (${asked})`); assert.equal(H.counts["set:kit.ctx.v1"] ?? 0, 0, "the same numbers: kit.ctx.v1 not written");
  // a hidden tab's pane: every 4th round only
  H.store["compact/t3"] = { state: "queued", at: Date.now(), text: "/compact" }; H.store["compact/t1"] = { state: "queued", at: Date.now(), text: "/compact" };
  H.calls = []; for (let i = 0; i < 3; i++) { skew += 1600; heads[0].part.tick(cx); await settle(); }
  const sent = () => H.calls.filter((c) => c.argv[0] === "hc" && c.argv[1] === "send").map((c) => c.argv[2]);
  assert.ok(sent().includes("t1"), "the shown pane's queued compact typed in");
  for (let i = 0; i < 4; i++) { skew += 1600; heads[0].part.tick(cx); await settle(); }
  assert.ok(sent().includes("t3"), "the hidden one within 4 rounds");
  // a draw: each list once, whatever the header shows
  H.counts = {}; H.props = { role: "header", pane: "p1", terminal: "t1" }; render(heads[0]);
  for (const k of ["panes", "spaces", "agents"]) assert.ok((H.counts[k] ?? 0) <= 1, `a header's draw: ${k} ${H.counts[k]}`);
  // the Agents button: kit agents' list read only when it changed (its #rev)
  M.common.writeShared("kit.agents.data.v1", { agents: [{ name: "a", git: "new" }] });
  const tg = view(M, { role: "agents-toggle" }); render(tg); H.counts = {}; render(tg); render(tg);
  assert.equal(H.counts["shared:kit.agents.data.v1"] ?? 0, 0, "drawn twice: the list not copied again");
  H.counts = null; for (const h of heads) await h.close(cx); await tg.close(cx);
});
// ---------- kit mod 1.118 (#273 round 3): the Agents button's timers and the pane headers read Herdr less ----------
test("kit mod 1.118 (#273): with 10 agents and nothing changing, each of the Agents button's timers asks Herdr a few times per tick (each list once); a header round reads no agent-page keys for agents without pages", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now(), N = 10, st = ["idle", "working", "done"];
  H.spaces = [{ id: "s1", name: "main", active: true, tabs: Array.from({ length: N }, (_, i) => ({ id: `tab${i + 1}`, active: i < 4 })) }];
  H.panes = Array.from({ length: N }, (_, i) => ({ pane: `p${i + 1}`, terminal: `t${i + 1}`, tab: `tab${i + 1}`, cwd: `/x/${i}`, status: st[i % 3], program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code" }));
  H.agents = H.panes.map((p) => ag(p.terminal, p.status, { pane: p.pane }));
  H.terminals = H.agents.map((a, i) => ({ address: a.address, status: a.status, status_ms: now - 60000 * (i + 1), turn: 3 }));
  M.common.writeShared("kit.machines.v1", { done: true, at: now, seq: 1, rows: [{ key: "here", here: true, machine: null, state: "ok", hasStatus: true, pending: [] }] });   // with its #rev, as kit writes it
  const tg = view(M, { role: "agents-toggle" }); await settle();
  const own = [...timers];
  for (let i = 0; i < 3; i++) { skew += 5000; for (const f of own) f(cx); await settle(); }   // settled: the log, what they said, pending
  const per = {};
  for (const f of own) {
    H.counts = {}; f(cx); await settle();
    per[f.ms] = Object.values(H.counts).reduce((a, b) => a + b, 0);
    for (const k of ["agents", "terminals"]) assert.ok((H.counts[k] ?? 0) <= 1, `${f.ms} ms tick: ${k} asked ${H.counts[k]} times (once at most)`);
    assert.ok(!Object.keys(H.counts).some((k) => k.startsWith("set:")), `${f.ms} ms tick, nothing changed: nothing written (${Object.keys(H.counts)})`);
  }
  assert.deepEqual(own.map((f) => f.ms), [60000, 400, 2000, 5000], "three timers, and the version told (#1094)");
  assert.ok(per[400] <= 2, `400 ms: ${per[400]} calls`);
  assert.ok(per[2000] <= 10, `2 s: ${per[2000]} calls`);
  assert.ok(per[5000] <= 10, `5 s: ${per[5000]} calls`);
  H.counts = null; await tg.close(cx);
  // the headers: one round of the lead, agents without pages: agent-page's keys not read
  timers.length = 0;
  const heads = H.panes.map((p) => { const hp = { role: "header", pane: p.pane, terminal: p.terminal }; H.props = hp; return view(M, hp); });
  await settle(); for (let i = 0; i < 4; i++) { skew += 1600; for (const h of heads) h.part.tick(cx); await settle(); }
  H.counts = {}; skew += 1600; for (const h of heads) h.part.tick(cx); await settle();
  assert.deepEqual(Object.keys(H.counts).filter((k) => k.startsWith("shared:agent-page/")), [], "no pages: agent-page's keys not read");
  H.counts = null; for (const h of heads) await h.close(cx);
});
test("kit mod 1.114 (#234): a card's screenshots: small pictures under their act and under the line said with them, fetched once into Herdr's folder (this computer: kit's --path read; another machine's: --base64), a click opens it big (Esc closes); read again: not fetched again; a card without any: no kit task shot", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  const now = Date.now(), base = H.answer, PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 250, 255]), b64 = Buffer.from(PNG).toString("base64");
  { const native = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");   // Herdr's QuickJS has it, an older node not: both ways
    for (const on of [true, false]) {
      if (!on && native) delete Uint8Array.fromBase64;
      try { assert.deepEqual([...M.tasks.fromBase64(b64)], [...PNG]); assert.equal(new TextDecoder().decode(M.tasks.fromBase64("aGVs\nbG8=\n")), "hello"); }
      finally { if (native) Object.defineProperty(Uint8Array, "fromBase64", native); }
    } }
  const OK = "1796900000-2-ok.png", UI = "1796900100-say-ui.png", BAD = "1796900200-say-gone.png";
  const shots = [{ name: OK, at: now - 60000, act: 2, by: "t7", bytes: 13 }, { name: UI, at: now - 30000, act: null, by: "t7", bytes: 13 }, { name: BAD, at: now - 20000, act: null, by: "t7", bytes: 13 }, { name: "../x", act: null }];
  const thread = [{ at: now - 70000, kind: "actdone", agent: "dev", tab: "t7", text: "修好", extra: "2" }, { at: now - 60000, kind: "shot", agent: "dev", tab: "t7", text: OK, extra: "2|13" },
    { at: now - 30000, kind: "reply", agent: "dev", tab: "t7", text: "畫面長這樣", extra: null }, { at: now - 30000, kind: "shot", agent: "dev", tab: "t7", text: UI, extra: "|13" },
    { at: now - 20000, kind: "reply", agent: "dev", tab: "t7", text: "還有這張", extra: null }, { at: now - 20000, kind: "shot", agent: "dev", tab: "t7", text: BAD, extra: "|13" }];
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "show") { const none = a[2] === "9"; return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "卡", state: "doing", acts: [{ k: 1, text: "查", done: true }, { k: 2, text: "修好", done: true }],
      meets: [], thread: none ? [] : thread, shots: none ? [] : shots }), stderr: "" }; }
    if (a[0] === "task" && a[1] === "shot") return a[3] === BAD ? kitError("not_found", "截圖的檔不見了") : a.includes("--path") ? { code: 0, stdout: `/Users/amy/.config/agentkit/tasks/${a[2]}.shots/${a[3]}\n`, stderr: "" } : { code: 0, stdout: `${b64}\n`, stderr: "" };
    return base(argv, on); };
  H.disk = { [`/Users/amy/.config/agentkit/tasks/234.shots/${OK}`]: PNG, [`/Users/amy/.config/agentkit/tasks/234.shots/${UI}`]: PNG };
  const card = (id) => ({ id, title: `卡${id}`, channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [{ k: 1, text: "查" }] });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true, pending: [], tasks: M.machines.tasksOf([card(234), card(9)]), office: { boss: "boss", tab: "t3" }, stuck: [] },
    { key: "m:srv", machine: "srv", state: "ok", api: "1.60", hasStatus: true, pending: [], tasks: M.machines.tasksOf([card(77)]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const shotCalls = () => kitCalls("task").filter((c) => c.argv.includes("shot")).map((c) => [c.on, c.argv.slice(c.argv[0] === "sh" ? 4 : 1).slice(2)]);
  const dir = "/Users/amy/.config/herdr-app/data/kit/shots";
  const w = view(M, { role: "office", page: "tasks" }); await settle(); render(w);
  // a card without screenshots: kit task show only
  H.calls = []; H.clicks["kit-task-here#9"]({}, cx); await settle(); render(w);
  assert.deepEqual(shotCalls(), [], "no pictures: kit is asked nothing more"); w.part.closeCard(cx); render(w);
  // this computer's card: kit gives each one's path, read and written under Herdr's folder; a name kit wouldn't make: left out
  H.clicks["kit-task-here#234"]({}, cx); await settle();
  assert.deepEqual(shotCalls(), [[null, ["234", OK, "--path"]], [null, ["234", UI, "--path"]], [null, ["234", BAD, "--path"]]]);
  assert.deepEqual(H.disk[`${dir}/here-234-${OK}`], PNG, "kit's file, copied where Herdr draws pictures from");
  let out = render(w);
  assert.ok(H.ids.includes(`kit-task-shots-here#234-2-${OK}`), "under its act (#2)");
  assert.ok(H.ids.includes(`kit-task-shots-here#234-line-0-${UI}`), "under the line said with it");
  assert.match(out, /還有這張\n✕ 讀不到圖\n/, "one kit couldn't give: said on its box"); assert.doesNotMatch(out, /1796900|\.\.\/x/, "no file names as lines of talk");
  // kit mod 1.271 (#253): a failed one clicked is read again, that one only (it stayed 讀不到圖 till Herdr was opened again)
  { const id = H.ids.find((x) => x.startsWith("kit-task-shots-here#234-") && x.endsWith(BAD)); H.calls = []; H.clicks[id]({}, cx); await settle();
    assert.deepEqual(shotCalls(), [[null, ["234", BAD, "--path"]]]); out = render(w); }
  // a click: big, in a dialog; Esc (or ×, or a click on it) closes it
  H.overlays = []; H.clicks[`kit-task-shots-here#234-2-${OK}`]({}, cx);
  assert.deepEqual(H.overlays.map((o) => [o.kind, o.props.role, o.props.file, o.width, o.height]), [["dialog", "shot", `data/kit/shots/here-234-${OK}`, 0.8, 0.85]]);
  const sv = view(M, { ...H.overlays[0].props, overlay: "o7" }); assert.match(render(sv), /#234 · 1796900000-2-ok.png · t7\nEsc 關\n×/);
  H.closed = []; H.keyDowns["kit-shot"]({ key: "escape" }, cx); assert.deepEqual(H.closed, ["o7"]);
  assert.match(render(view(M, { role: "shot", file: "../../etc/x.png", overlay: "o8" })), /沒有這張圖/, "only a file under data/kit/shots");
  // read again (the 5-second read, another copy): nothing fetched again; the one that failed isn't asked again either
  H.calls = []; w.part.loadTask(w.part.taskOpenTask, cx); await settle(); render(w);
  const w2 = view(M, { role: "office", page: "tasks" }); await settle(); render(w2); assert.equal(w2.part.taskOpen, "here#234", "kit mod 1.219: the card open there"); render(w2);
  assert.deepEqual(shotCalls(), [], "read before: not fetched again"); await w2.close(cx);
  // another machine's card: in base64 from there, written here
  w.part.closeCard(cx); render(w); H.calls = []; H.clicks["kit-task-m:srv#77"]({}, cx); await settle();
  assert.deepEqual(shotCalls().slice(0, 2), [["srv", ["77", OK, "--base64"]], ["srv", ["77", UI, "--base64"]]]);
  assert.deepEqual([...H.disk[`${dir}/srv-77-${UI}`]], [...PNG]);
  // a file written before (Herdr restarted): not fetched
  M.tasks.SHOTS.clear(); H.calls = []; w.part.closeCard(cx); render(w); H.clicks["kit-task-here#234"]({}, cx); await settle();
  assert.deepEqual(shotCalls(), [[null, ["234", BAD, "--path"]]], "only the one not there");
  H.answer = base; await w.close(cx);
});
test("kit mod 1.271 (#253): a task's talk leaves out what kit notes for itself (sent, reviewed, byowner: a word and a sha); the rest in words, a page by its file's name", ({ tasks: T }) => {
  const line = (kind, extra, text) => ({ kind, extra, text, at: 1, tab: "t1", agent: null });
  const own = [line("set", "sent", "b56a73652aef fc425a69"), line("set", "reviewed", "b56a73652aef"), line("set", "byowner", "1"), line("everyrun", "3|44", "")];
  const said = [line("set", "state", "verify"), line("set", "level", "優先"), line("page", null, "/data/pages/a-plan.html"), line("give", "18|t3", "修登入"), line("retext", "33", "改成別的")];
  assert.equal(T.talkCount({ data: { thread: [...own, ...said] } }), 5);
  assert.deepEqual(said.map(T.lineText), ["把狀態改成：在驗證", "把等級改成：優先", "附了一頁：a-plan.html", "行動 #18 交給 t3", "行動 #33 改寫成：改成別的"]);
});
test("kit mod 1.114 (ui-feel): 已答…撤銷 at the bottom for 6 s; 已處理 keeps kit's answers of the day; a line that didn't go: the box red, its words kept, 重試; a card's head says where it is stuck or what is next; its spinner only after a second; 等你 says when nothing waits (kit mod 1.119)", async (M) => {
  fresh(); fakeKit({ api: "1.60" });
  H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const now = Date.now(), MIN = 60000, base = H.answer;
  let say = kitError("busy", "kit 在忙"), saidTexts = [];
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "office" && a[1] === "say") { saidTexts.push(a.at(-1)); return say; }
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "卡", state: "doing", stuck: a[2] === "5" ? "行動 #2 等 CI 綠" : null,
      acts: [{ k: 1, text: "查", done: true }, { k: 2, text: "修", done: false, agent: "dev" }], meets: [], thread: [] }), stderr: "" };
    return base(argv, on); };
  const card = (id) => ({ id, title: `卡${id}`, channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, acts: [{ k: 1, text: "查" }] });
  const item = (id, kind, k) => ({ id, kind, text: `${kind} ${k}`, card: kind === "stuck" ? 5 : null, at: now - k * MIN });
  const mine = M.machines.mineOf({ counts: { stuck: { n: 4 }, red: { n: 1, step: "test" } }, items: [1, 2, 3, 4].map((k) => item(`s${k}`, "stuck", k)).concat([item("c1", "ci", 1)]) });
  H.store["kit.machines.v1"] = { done: true, at: now - 3 * MIN, pendAt: now - 3 * MIN, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.60", hasStatus: true,
    pending: [], tasks: M.machines.tasksOf([card(5), card(6)]), office: { boss: "boss", tab: "t3" }, stuck: [], mine,
    answered: M.machines.answeredOf([{ id: "acc-1", question: "驗收：字大小", answer: "通過", at: now - 20 * MIN, host: "mac", from: "phone" }, { id: "bad" }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] };
  // 等你 (kit mod 1.119): how old in the head; nothing for you: says so, and how the tasks are (a click: 任務)
  const w = view(M, { role: "office" }); await settle();
  let out = render(w);
  assert.match(out, /^等你 0\n全部\n題目\n回你\n3 分鐘前更新\n沒有要你做的了 ✓\n2 個任務 · 4 個卡住 · CI 紅 1 ›\n/, "#295 §3 空的: one line, then how the tasks are");
  H.clicks["kit-office-empty-tasks"]({}, cx); assert.equal(H.store["kit.office.page"], "tasks");
  { out = render(w); assert.match(out, /CI 沒過\n1\nCI 沒過\n1 分鐘前\n✕\nCI 沒過\nci 1\n/, "任務: CI 紅 on top, what failed under it");
    assert.match(out, /#5\n#herdr\n剛剛\n卡5\n卡住：stuck 1\n0\/1\n/, "卡住 on 任務, kit office mine's first line for it"); assert.doesNotMatch(out, /stuck 4/); }
  H.store["kit.office.page"] = null;
  // the snackbar: the newest answer, 撤銷 while kit takes it back, gone at 6 s (drawn again by the tick, nothing else)
  const q = { kind: "owner", id: "up", host: null, what: "要你同意：升 kit", choices: ["好"] };
  M.common.markAnswered(q, "好", Date.now() + 10000); await tick(); out = render(w);
  assert.match(out, /✓\n已答：好　升 kit\n撤銷\n/); assert.ok(H.ids.indexOf("kit-office-snack") > H.ids.indexOf("kit-office-body"), "at the bottom, over the box");
  H.store["kit.answered"]["|up"].at -= 6100; let drawn = 0; const c2 = { ...cx, notify() { drawn++; } };
  for (const f of timers.filter((f) => f.ms === 400)) f(c2); assert.ok(drawn > 0, "the tick draws it away"); assert.doesNotMatch(render(w), /已答/);
  // 已處理 on 等你 (an older 找我的 view is 等你): folded, kit's answers of the day (and ones just given here kit doesn't list yet)
  M.office.goView({ v: "mine" }); out = render(w);
  assert.match(out, /已處理\n2\n一天內答過的/); assert.doesNotMatch(out, /驗收：字大小/, "folded");
  H.clicks["kit-office-done"]({}, cx); out = render(w);
  assert.match(out, /✓\n升 kit\n撤銷\n答：好 · 剛剛\n/, "just answered here, kit not listing it yet: 撤銷 while kit takes it back"); assert.match(out, /✓\n驗收：字大小\n答：通過 · 手機 · 這台電腦 · 20 分鐘前/);
  H.clicks["kit-office-done"]({}, cx); H.store["kit.answered"] = {};
  // a line that didn't go: the box red, why, 重試; the words stay in it; 重試 sends them again
  H.store["kit.office.page"] = "home"; render(w);
  w.part.say.set_value("幫我看 CI"); w.part.compose(cx); await settle(); H.colors = {}; out = render(w);
  assert.match(out, /✕\n沒送出：kit 在忙\n重試/); assert.equal(H.colors["kit-office-composer"].border_color, "#ansi1"); assert.equal(w.part.say.value(), "幫我看 CI", "the words kept");
  assert.ok(!H.ids.includes("kit-office-msg"), "said on the box, not again at the top");
  say = { code: 0, stdout: JSON.stringify({ id: 12, boss: "boss", tab: "t3", sent: true }), stderr: "" };
  H.clicks["kit-office-send-retry"]({}, cx); await settle(); out = render(w);
  assert.deepEqual(saidTexts, ["幫我看 CI", "幫我看 CI"]); assert.doesNotMatch(out, /沒送出/);
  // a card's head: where it is stuck (or what is next), one line that stays while the card scrolls
  H.store["kit.office.page"] = "tasks"; render(w); H.clicks["kit-task-here#5"]({}, cx); await settle(); out = render(w);
  assert.match(out, /!\n卡住：stuck 1\n/, "kit mod 1.119: the patrol flagged it: 卡住, its words"); assert.doesNotMatch(out, /卡在：|不用你處理/); assert.ok(H.ids.indexOf("kit-office-card-where") < H.ids.indexOf("kit-office-card"), "in the head, not the scrolled body");
  w.part.closeCard(cx); render(w); H.clicks["kit-task-here#6"]({}, cx); await settle(); out = render(w);
  assert.ok(H.ids.includes("kit-office-card-where")); assert.match(out, /接著：#2 修\n/, "not flagged: what comes next, grey"); assert.doesNotMatch(out, /卡在|卡住：|不用你處理/);
  // a card not read yet: nothing its first second, then 讀取中…
  w.part.closeCard(cx); M.agents.CARDS_READ.clear(); w.part.taskShown = null; w.part.taskOpen = "here#6"; w.part.taskOpenTask = M.machines.taskRows(H.store["kit.machines.v1"].rows).find((x) => x.id === 6);
  w.part.taskShown = { key: "here#6", loading: true, since: Date.now() }; out = render(w); assert.doesNotMatch(out, /讀取中/);
  w.part.taskShown.since -= 1100; drawn = 0; for (const f of timers.filter((f) => f.ms === 400)) f(c2); assert.ok(drawn > 0, "drawn again at a second");
  assert.match(render(w), /讀取中/);
  H.answer = base; await w.close(cx);
});

// ---------- kit mod 1.119 (#295 整套畫面重審): one look per thing, five color meanings, two pages ----------
test("kit mod 1.119 (#295 §2 顏色): office.js, tasks.js and components.js name only the spec's colors (等你 accent, 出錯／卡住 ansi1, 在做 working, 做完 done, the greys and the theme's surfaces); a hex color only the channels' six, in components.js", (M) => {
  const ALLOWED = new Set(["accent", "ansi1", "working", "done", "foreground", "muted", "dim", "border", "background", "surface", "chrome", "raised", "hover", "selected", "popover", "solid", "solid_foreground", "is_dark", "appearance"]);
  const hues = new Set([...M.components.CHAN_HUES.light, ...M.components.CHAN_HUES.dark].map((c) => c.toLowerCase()));
  for (const f of ["office.js", "tasks.js", "task-claude.js", "components.js"]) {
    const src = readFileSync(join(MOD, f), "utf8").replace(/^\s*\/\/.*$/gm, "");
    const bad = [...new Set([...src.matchAll(/\bt\.([a-z_][a-z_0-9]*)/g)].map((m) => m[1]).filter((k) => !ALLOWED.has(k)))];
    assert.deepEqual(bad, [], `${f}: a theme color outside the spec (blocked, idle, ansi2…)`);
    assert.doesNotMatch(src, /\.loop\b/, `${f}: a loop draws the whole page again 30 times a second (#891)`);
    assert.doesNotMatch(src, /\bt\[\s*[A-Za-z_"'`]/, `${f}: no color picked by a name made at run time`);
    const hex = [...src.matchAll(/["'`](#[0-9a-f]{3,8})["'`]/gi)].map((m) => m[1].toLowerCase());
    if (f === "components.js") assert.ok(hex.length === 12 && hex.every((h) => hues.has(h)), "components.js: the channels' six, light and dark");
    else assert.deepEqual(hex, [], `${f}: no color of its own`);
  }
  assert.equal(M.office.CHAN_HUES, M.components.CHAN_HUES, "one palette");
  assert.equal(M.components.chanHue("herdr"), [..."herdr"].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 0) % 6, "1.117's hash, the one the phone copies");
  // the five meanings as marks
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) }), mark = (tone) => { H.colors = {}; H.strings = []; H.spinCount = 0; H.lastId = "m"; M.components.statusMark(t, tone); return { c: H.colors.m ?? {}, s: H.strings.join(""), spin: H.spinCount }; };
  assert.equal(mark("you").c.bg, "#accent"); assert.equal(mark("done").c.bg, "#done"); assert.equal(mark("doing").spin, 1);
  assert.equal(mark("stuck").s, "!", "卡住: a still red !"); assert.equal(mark("wait").c.border_color, "#muted", "在等: a grey ring");
});
test("kit mod 1.119 (#295 §2 在等 / 卡住): whereOf says a reasonable wait as 在等：<plain words> (CI 跑完, #N … 做完, 12:52, an event: the task's latest line, never its key); 卡住 only past the ETA or flagged by the patrol; 在做 only while a cell is at it", (M) => {
  const { whereOf, actsOf, actStepsOf, waitOf, waitText } = M.machines, MIN = 60000, now = Date.now();
  const card = (list, extra = {}) => { const acts = actsOf(list); return { state: "doing", acts, steps: actStepsOf(acts, extra.stuck ?? null, false, now), ...extra }; };
  const ci = (eta) => ({ k: 2, text: "等 CI", wait: { kind: "ci", key: "abc1234", since: now - 5 * MIN, eta }, now: { state: "waiting", wait: "ci:abc1234" } });
  const done1 = { k: 1, text: "推上去", done: true };
  let w = whereOf(card([done1, ci(now + 15 * MIN)], { stuck: "行動 #2 等 CI abc1234（t2，5 分鐘）" }), { now });
  assert.deepEqual(w, { tone: "wait", text: "在等：CI 跑完", since: now - 5 * MIN, due: now + 15 * MIN }, "kit's stuck sentence for a wait within its ETA: 在等, grey, with the time bar's two ends");
  w = whereOf(card([done1, ci(now - 20 * MIN)]), { now });
  assert.deepEqual([w.tone, w.text], ["stuck", "卡住：等 CI 跑完，超過預計 20 分鐘"], "past its ETA: 卡住");
  assert.deepEqual(whereOf(card([done1, ci(now + 15 * MIN)]), { flag: "14 小時沒有動靜", now }), { tone: "stuck", text: "卡住：14 小時沒有動靜" }, "flagged by the patrol");
  const ev = { k: 2, text: "等子 agent", wait: { kind: "on", key: "subagent-a1b2" }, now: { state: "waiting", wait: "on:subagent-a1b2" } };
  w = whereOf(card([done1, ev], { last: { kind: "fyi", text: "子 agent 在跑第二輪" } }), { now });
  assert.equal(w.text, "在等：子 agent 在跑第二輪", "an event: the task's latest line");
  w = whereOf(card([done1, ev], { last: { kind: "wait", text: "on:kit-1117" } }), { now });
  assert.equal(w.text, "在等：等子 agent", "the latest line is kit's own key: the act's words instead"); assert.doesNotMatch(JSON.stringify(w), /on:|subagent-|kit-1117/);
  assert.equal(waitText(waitOf({ kind: "on", key: "kit-1117" }), now).text, "等事件", "an act's own line neither");
  w = whereOf(card([done1, ci(now + 15 * MIN), { k: 3, text: "上線", after: [2], now: { state: "waiting", wait: "after:#2" } }], { stuck: "行動 #3 等 #2（t2）" }), { now });
  assert.equal(w.text, "在等：#2 等 CI 做完", "after another act: that act's words");
  // #253: waiting on another act says which; kit's own notice never stands for what it waits on
  const evNote = { kind: "notice", text: "事件：ask t9 answered（回覆在卡上）— 沒有行動在等" };
  const other = (key) => ({ k: 9, text: "放鑰匙", wait: { kind: "act", key }, now: { state: "waiting" } });
  assert.equal(whereOf(card([done1, other("945#20")], { last: evNote }), { now }).text, "在等：#945 行動 20 做完");
  assert.equal(whereOf(card([done1, other("#20")], { last: evNote }), { now }).text, "在等：行動 20 做完");
  assert.equal(whereOf(card([done1, ev], { last: evNote }), { now }).text, `在等：${ev.text}`, "an event: the act's own words, not the notice");
  assert.equal(whereOf(card([{ k: 1, text: "開會", wait: { kind: "time", key: "12:52" }, now: { state: "waiting" } }]), { now }).text, "在等：12:52");
  assert.equal(whereOf(card([{ k: 1, text: "寫測試", now: { state: "idle" } }]), { now }).text, "接著：#1 寫測試", "nobody started it: 接著, grey");
  const live = card([{ k: 1, text: "改字", now: { state: "doing" } }]); live.steps[0].live = true;
  assert.deepEqual(whereOf(live, { now }), { tone: "doing", text: "在做：#1 改字" });
  const quiet = card([{ k: 1, text: "改字", agent: "t2", now: { state: "doing" } }]); quiet.steps[0] = { ...quiet.steps[0], tone: "wait", what: "已接" };
  assert.deepEqual(whereOf(quiet, { now }), { tone: "wait", text: "已接：#1 改字" }, "taken, its cell not at it: grey, not 在做");
  assert.deepEqual(whereOf(card([done1]), { ask: "驗收：字大小", now }), { tone: "you", text: "等你：驗收：字大小" });
  assert.equal(whereOf({ state: "done", acts: [] }), null);
  // drawn: 在等 grey with its time bar; 卡住 red
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) }), S = M.common.sizes(13);
  H.ids = []; H.strings = []; M.components.whereLine(t, S, "wl", { tone: "wait", text: "在等：CI 跑完", since: now - 5 * MIN, due: now + 15 * MIN }, now);
  assert.ok(H.ids.includes("wl-eta"), "an ETA: the thin bar"); assert.deepEqual(H.strings, ["在等：CI 跑完"]);
  H.ids = []; M.components.whereLine(t, S, "wl", { tone: "wait", text: "在等：#2 做完" }, now); assert.ok(!H.ids.includes("wl-eta"), "no ETA: no bar");
  H.colors = {}; M.components.whereLine(t, S, "wl", { tone: "stuck", text: "卡住：x" }, now); assert.equal(H.colors.wl?.bg, undefined);
});
test("kit mod 1.119 (#295 誰在做): a cell is 正在做 on a task only while it is at one of that task's acts; at another task: 「t2 正在做 #9 標題 ›」 (a click opens #9) and 「這張 N 小時沒動」 here", async (M) => {
  fresh(); fakeKit({ api: "1.61" });
  const now = Date.now(), MIN = 60000;
  const at = (k, text, who, mins) => ({ k, text, agent: who, now: { state: "doing", who, since: now - 60 * MIN, last: { at: now - mins * MIN, who, text: "推了" } } });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.61", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([
      { id: 9, title: "改字大小", channel: "herdr", state: "doing", agents: [], tabs: ["t2"], since: now, at: now, acts: [at(1, "改", "t2", 2)] },
      { id: 8, title: "舊的", channel: "herdr", state: "doing", agents: [], tabs: ["t2"], since: now, at: now, last: { at: now - 3 * 60 * MIN, kind: "fyi", text: "x" }, acts: [at(1, "寫", "t2", 200)] }]) }] };
  H.agents = [{ address: "t2", status: "working" }];
  const rows = M.machines.taskRows(H.store["kit.machines.v1"].rows), x8 = rows.find((x) => x.id === 8), x9 = rows.find((x) => x.id === 9);
  assert.equal(M.machines.movingTask(rows, "t2", H.agents, now)?.id, 9, "the task t2 is at now");
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) }), opened = [];
  const card = (x) => { H.strings = []; H.clicks = {}; M.tasks.cardView(t, 13, x, { data: { meets: [], thread: [], acts: x.acts.map((a) => ({ ...a, move: M.machines.moveOf(a, () => ({ on: true }), now) })) } }, {}, () => {}, now, { onTask: (y) => opened.push(y.id) }); return H.strings.join("\n"); };
  let out = card(x8);
  assert.match(out, /接的 · 手上 1 個\n正在做 #9 改字大小 ›\n[^]*這張 3 小時沒動\n/); assert.doesNotMatch(out, /· 正在做/);
  H.clicks["kit-task-busy-here#8-t2"]({}, cx); assert.deepEqual(opened, [9], "a click opens #9");
  out = card(x9); assert.match(out, /^接的 · 正在做 · 手上 1 個$/m, "#9: 正在做 here"); assert.doesNotMatch(out, /正在做 #/);
  // 任務's rows: only #9 turns
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office", page: "tasks" }); await settle(); H.spinCount = 0; out = render(w);
  assert.match(out, /#9\n[^]*?改字大小\n[^]*在做：#1 改\n/); assert.match(out, /#8\n[^]*?舊的\n3 小時沒動靜：#1 寫\n/, "#8: grey, how long quiet");
  await w.close(cx); H.agents = null;
});
test("kit mod 1.278 (#1264): everyone on a task once: who took it and who has acts left a row each, the rest a press away; a row opens its acts; 站長 and CI have no cell; reviewed with nothing sent isn't red", async (M) => {
  fresh(); const now = Date.now(), t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const act = (k, agent, done = false) => ({ k, text: `第 ${k} 件`, agent, done, after: [] }), many = Array.from({ length: 189 }, (_, i) => i + 100);
  const members = M.tasks.membersIn([...Array.from({ length: 33 }, (_, i) => ({ tab: `srv/t${i + 40}`, agent: `r${i}`, title: `老師 ${i}`, done: many })),
    { tab: "srv/jay", agent: null, title: null, label: "站長" }, { tab: "t3", agent: "lib", title: "校對", open: [7], done: [] }, { tab: "t2", agent: "dev", title: "後端", label: "#a › 後端", took: true, open: [5, 6], done: many }]);
  assert.equal(members.length, 36, "all of them, not the first 30");
  H.agents = [{ address: "t2", status: "idle" }];
  const shas = { sent: null, reviewed: "abc1234def", live: null, each: [], ok: false, same: false };
  const card = (d = {}, o = {}) => { H.strings = []; H.clicks = {}; H.colors = {}; H.ids = []; H.tips = {}; M.tasks.cardView(t, 14, { key: "h#9", id: 9, tabs: ["t2"], agents: ["dev"] },
    { data: { goal: "g", meets: [], thread: [], acts: [act(5, "dev"), act(6, "dev"), act(7, "lib")], members, ...d } }, {}, () => {}, now, { plain: true, w: 700, cells: [{ address: "t2", name: "後端" }], onCell: (a) => H.runs.push(["cell", a]), ...o }); return H.strings.join("\n"); };
  let out = card({ shas });
  const rows = () => H.ids.filter((i) => i.startsWith("kit-task-member-")).map((i) => i.slice("kit-task-member-h#9-".length));
  assert.deepEqual(rows(), ["t2", "t3"]); assert.match(out, /後端\n接的 · 手上 2 個 · 做完 189 個\n/, "every one done counted"); assert.match(out, /另外 34 位參與過 ›/); assert.match(out, /成員 36\n/);
  assert.match(out, /審查看過了，沒記下送審的是哪一個/); assert.doesNotMatch(out, /要重看/);
  assert.match(card({ shas: { ...shas, sent: "ffff999" } }), /審查 OK 的不是最新送審的，要重看/, "another one sent: as before");
  H.clicks["kit-task-rest-h#9"]({}, cx); out = card(); assert.equal(rows().length, 36);
  assert.match(out, /\n站長\n參與\n/); assert.ok(!H.ids.includes("kit-task-cell-srv/jay"), "站長: no cell to go to"); H.clicks["kit-task-rest-h#9"]({}, cx);
  H.clicks["kit-task-member-h#9-t2"]({}, cx); out = card(); assert.match(out, /\n#5 第 5 件\n#6 第 6 件\n做完 #100、[^\n]*#149，還有 139 個\n/); H.clicks["kit-task-member-h#9-t2"]({}, cx);
  H.runs = []; card(); H.clicks["kit-task-cell-t2"]({}, cx); assert.deepEqual(H.runs, [["cell", "t2"]]);
  H.agents = null; H.runs = [];
});
test("kit mod 1.119 (#283): two pages, 等你 (home) and 任務; an older 首頁, 找我的 (page or tab) is 等你", (M) => {
  assert.deepEqual(M.tasks.PAGES, { home: "等你", tasks: "任務", channel: "頻道", role: "角色" });
  assert.deepEqual(["mine", "home", "tasks"].map(M.tasks.kindOf), ["home", "home", "tasks"]);
  fresh(); H.store["kit.office.page"] = "mine"; assert.equal(M.tasks.pageNow(), "home");
});
test("kit mod 1.119 (#295 從任務打開說明頁): a page opened from a task in 辦公室 opens beside it (pane.split right of the 辦公室 pane) with 「‹ 回到 任務 #N 標題」; agent-page draws it, a press closes the page and gives the task back", async (M) => {
  fresh();
  const P = "/home/u/.config/herdr-app/mods/agent-page/.pages/a1/20261208-1950-設計稿.html", pages = M.machines.pagesOf([{ path: P, title: "設計稿", machine: null }]);
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  H.strings = []; H.clicks = {};
  M.tasks.cardView(t, 13, { key: "here#9", id: 9, title: "kit Rust 第 1 步，一個很長很長很長的標題要截掉", tabs: [], agents: [] }, { data: { meets: [], thread: [], acts: [], pages } }, null, null, Date.now(),
    { plain: true, talk: false, from: { id: 9, title: "kit Rust 第 1 步，一個很長很長很長的標題要截掉" } });
  // as Herdr has it: 辦公室 is a tab's kit pane, its props say no pane (kit mod 1.123, #386); a page is open beside it already
  const was = [H.spaces, H.panes];
  H.spaces = [{ id: "s1", name: "a", active: true, tabs: [{ id: "tb1", name: "任務", active: true }, { id: "tb2", name: "2" }] }];
  H.panes = [{ pane: "pZ", terminal: null, mod: "agent-page", tab: "tb2" }, { pane: "pK", terminal: null, mod: "kit", tab: "tb1" }, { pane: "pOld", terminal: null, mod: "agent-page", tab: "tb1" }];
  H.runs = []; H.clicks["kit-task-page-here#9-0"]({}, cx);
  assert.deepEqual(H.runs, [["pane.close", { pane: "pOld" }], ["pane.split", { direction: "right", pane: "pK", mod: "agent-page", share: 0.5, props: { dir: "a1", page: "20261208-1950-設計稿.html", beside: "pK", back: `回到 任務 #9 ${"kit Rust 第 1 步，一個很長很長很長的標題要截掉".slice(0, 23)}…` } }]]);
  assert.equal(H.store["agent-page/a1/tab"], "20261208-1950-設計稿.html", "that page's tab");
  // from another list in 辦公室 (等你): beside it too; from a window (no 辦公室 asked for): a tab of its own, its line back to this one
  H.runs = []; M.tasks.openPageTab(pages[0], null, {}); assert.equal(H.runs.at(-1)[1].props.back, "回到 辦公室");
  H.runs = []; M.tasks.openPageTab(pages[0], null);
  assert.deepEqual(H.runs, [["tab.new", { name: "設計稿", mod: "agent-page", props: { dir: "a1", page: "20261208-1950-設計稿.html", backTab: "tb1", back: "回到 任務" } }]]);
  [H.spaces, H.panes] = was;
  const src = readFileSync(join(MOD, "office.js"), "utf8"); assert.doesNotMatch(src, /props\(\)\?\.pane/, "never the pane Herdr doesn't tell a tab's mod");
});
test("kit mod 1.215 (#733): a root install to sign: the title is root · the machine：its 用途, then what runs, the review and how to stop it; the signed words whole under 看簽的全文; anything off shows as it is", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  const { askText, askFull, rootRun } = M.tasks, sha = "19b2".repeat(16);
  const raw = ({ use = "讓模擬器用 <b>自己_的_帳號</b> 跑（約 5 分鐘）", host = "Studio-1", file = "x.sh", tail = "" } = {}) => `要你簽：在 Studio-1 用 root 跑 x.sh（用途，agent 寫的：${use}）｜root-mac-run v2｜機器:${host}｜檔:/Users/j/${file}｜sha256:${sha}｜大小:15317｜行數:201｜審查:x-t9.txt sha256:92fb846ff0e59de3（紀錄在 jay 帳號寫得動，只是提醒）｜停用：sudo launchctl bootout system/dev.qt.rootd${tail}`;
  const q = (what, o = {}) => ({ id: "root-mac-x", sign: true, what, ...o });
  const what = raw(), title = "root · Studio-1：讓模擬器用 <b>自己_的_帳號</b> 跑（約 5 分鐘）";
  assert.equal(askText(q(what)), title);
  assert.deepEqual(rootRun(q(what)), { host: "Studio-1", file: "x.sh", use: "讓模擬器用 <b>自己_的_帳號</b> 跑（約 5 分鐘）", lines: 201, review: "x-t9.txt（紀錄在 jay 帳號寫得動，只是提醒）", stop: "sudo launchctl bootout system/dev.qt.rootd" });
  for (const o of [{ host: "Studio-2" }, { file: "y.sh" }, { tail: "｜多一段" }, { use: "甲｜乙" }, { use: "甲\n乙" }, { use: "甲\u202e乙" }, { use: "甲\u2066乙" }, { use: "甲\u200b乙" }]) {
    const p = q(raw(o));
    assert.equal(rootRun(p), null, JSON.stringify(o)); assert.equal(askText(p), raw(o).slice("要你簽：".length), "as it is");
  }
  for (const o of [{ id: "allow-x" }, { id: "x-root-mac-1" }, { id: undefined }, { sign: false }]) assert.equal(rootRun(q(what, o)), null, `only a question to sign named root-mac-: ${JSON.stringify(o)}`);
  for (const w of [what.replace("｜行數:201", ""), what.replace("x.sh（用途", "z.sh（用途"), raw({ use: "" })]) assert.equal(askText(q(w)), w.slice("要你簽：".length), "a part short, another file, no 用途: as it is");
  H.store["kit.sign.here"] = { ok: false, at: Date.now() };
  H.store["kit.machines.v1"] = guideRows(M, [gq("root-mac-x", 5, { sign: true, what })]);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  // 12/23: three questions of one cell fold into one row, never the one to sign
  assert.equal(M.common.toSign(q(what)), true); assert.deepEqual(M.office.lotsOf([1, 2, 3].map((n) => ({ id: `a${n}`, asker: "t8" })).concat({ ...q(what), asker: "t8" })).flatMap(([, l]) => l.map((p) => p.id)), ["a1", "a2", "a3"]);
  const w = view(M, { role: "office" }); await settle();
  let out = render(w);
  for (const s of [title, "用管理員權限跑 x.sh（201 行）。標題那句用途是 agent 寫的", "x-t9.txt（紀錄在 jay 帳號寫得動，只是提醒）", "sudo launchctl bootout system/dev.qt.rootd", "看簽的全文"]) assert.ok(out.includes(s), s);
  assert.ok(!out.includes(sha), "the sha a press away");
  H.clicks["kit-root-full-root-mac-x"]({}, cx); out = render(w);
  assert.ok(out.includes(askFull({ what })), "every signed word, unchanged"); assert.match(out, /收起/);
  H.clicks["kit-root-full-root-mac-x"]({}, cx); assert.ok(!render(w).includes(sha));
  await w.close(cx);
});

test("kit mod 1.215 (#733): a logo is drawn after its file is read, never in the draw that asks (a dozen at once took most of a draw's 50 ms: 「This view could not be rendered」)", async (M) => {
  fresh(); let looked = 0;   // the drawing is what reads color after botStatus named the file
  const b = { animal: "fox", get color() { looked++; return "teal"; } };
  M.bots.botFile(b); const named = looked;   // up to the first await
  await settle(); assert.ok(looked > named, "drawn, but later");
  const one = { animal: "fox", get color() { throw new Error("drawn at once"); } };
  assert.ok(named <= 2, `only the file's name was made at once (color read ${named} times)`); await assert.doesNotReject(M.bots.botFile(one));
});

test("kit mod 1.119 (#295 要簽章的題): a question only a fingerprint answers (kit's sign, or real-/key-/secret-/dbw-/del-/money-/sec-) says where to press, finger by finger (no 送到手機 until kit has a command for it); again (notice.kit-ask, a new id) on its machine", async (M) => {
  fresh(); fakeKit({ api: "1.46" });
  assert.deepEqual(["real-1", "key-a", "secret-x", "dbw-1", "del-2", "money-3", "sec-4", "accept-1", "keyword"].map((id) => M.common.signed({ id })), [true, true, true, true, true, true, true, false, false]);
  assert.equal(M.common.signed({ id: "x", sign: true }), true);
  H.store["kit.sign.here"] = { ok: false, at: Date.now() };   // this Mac has no key (the Macs now: signing is on the phone)
  H.store["kit.machines.v1"] = guideRows(M, [gq("real-buy", 5, { sign: true, task: 7 }), gq("key-rotate", 50, { sign: true })]);
  H.layout = { id: "root", children: [NAV_BLOCK] };
  const w = view(M, { role: "office" }); await settle();
  let out = render(w);
  assert.equal(out.match(/要簽章：手機 Herdr App › 等你 › 這題 › 放行 › 指紋\n手機應該已經跳通知，點通知直接到這題/g)?.length, 1, "once on top of 要你簽, not in each question (kit mod 1.126)");
  assert.ok(!H.clicks["kit-graph-answer-real-buy-0"] && !H.clicks["kit-graph-answer-key-rotate-0"], "no answer buttons that can't sign here");
  assert.ok(!H.clicks["kit-office-phone-real-buy"], "no 送到手機: the mod does not write kit's notice (waits for a kit command)");
  // 帶我走 the same
  const g = view(M, { role: "guide", overlay: "o1" }); await settle(); out = render(g);
  assert.match(out, /要簽章：手機 Herdr App › 等你 › 這題 › 放行 › 指紋/);
  await g.close(cx); await w.close(cx);
});

test("kit mod 1.120 (#295 §4 頻道頁, as Slack's): the talk on the left opened at the newest, the box under it; this channel's tasks on the right (卡住 → 等你 → 在做 → 在等, 做完 N 個 › folded); a task opens in their place under ‹ 回到 #頻道 and back leaves both sides where they were; #N in a line is a link; kit's notices muted; narrow: the talk, 任務 N › switches", async (M) => {
  fresh(); fakeKit({ api: "1.65" });
  const { chanGroupOf, CHAN_GROUPS, chanSideW, CHAN_NARROW } = M.office;
  // the groups: a question or the patrol first, else the row's own mark; 排隊, 等審查, 新的: 在等
  assert.deepEqual(CHAN_GROUPS.map(([, l]) => l), ["卡住", "等你", "在做", "在等"]);
  const y = (o) => ({ state: "doing", asks: 0, agents: [], tabs: [], meets: [], key: "k", ...o });
  assert.equal(chanGroupOf(y({ asks: 1 }), { tone: "doing" }), "you"); assert.equal(chanGroupOf(y({}), null, new Set(["k"])), "stuck");
  assert.deepEqual(["stuck", "you", "doing", "wait", "idle"].map((tone) => chanGroupOf(y({}), { tone })), ["stuck", "you", "doing", "wait", "wait"]);
  assert.equal(chanGroupOf(y({ state: "review" }), { tone: "idle" }), "wait");
  assert.equal(chanSideW(1500), 570); assert.equal(chanSideW(800), 340, "at least 340"); assert.equal(CHAN_NARROW, 700);
  const now = Date.now(), MIN = 60000, sec = (ms) => Math.floor(ms / 1000), base = H.answer, doneAsked = [];
  const talk = [
    { id: 1, from: "t7", at: sec(now - 30 * MIN), text: "#2 先看一下", reply_to: null },
    { id: 2, from: "boss", at: sec(now - 20 * MIN), text: "#3 開工了", reply_to: null, kind: "notice" },
    { id: 3, from: null, at: sec(now - MIN), text: "最新的一句", reply_to: null }];
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "channel" && a[1] === "show") return { code: 0, stdout: JSON.stringify(talk), stderr: "" };
    if (a[0] === "task" && a[1] === "list") { doneAsked.push([on, a]); return { code: 0, stdout: JSON.stringify({ tasks: [
      { id: 7, title: "舊的做完了", channel: "herdr", state: "done", agents: [], tabs: [], since: now - 3 * 60 * MIN, at: now - 2 * 60 * MIN, private: false },
      { id: 6, title: "更早做完", channel: "herdr", state: "done", agents: [], tabs: [], since: now - 9 * 60 * MIN, at: now - 8 * 60 * MIN, private: false },
      { id: 9, title: "別的頻道", channel: "qt-app", state: "done", agents: [], tabs: [], since: now, at: now, private: false }] }), stderr: "" }; }
    if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ id: Number(a[2]), title: "x", state: Number(a[2]) === 7 ? "done" : "doing", acts: [], meets: [], thread: [] }), stderr: "" };
    return base(argv, on); };
  const card = (x) => ({ title: "", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false, for_you: "opened", ...x });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.65", hasStatus: true,
    pending: [{ id: "up", question: "要上嗎", choices: ["好"], task: 2 }],
    tasks: M.machines.tasksOf([card({ id: 1, title: "在等的" }), card({ id: 2, title: "等你的", asks: [{ id: "up" }] }), card({ id: 3, title: "卡住的" }), card({ id: 4, title: "別頻道的", channel: "qt-app" })]),
    office: { boss: "boss", tab: "t3" }, stuck: [{ id: 3, why: "idle", since: now - 90 * MIN, text: "x" }],
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["t7"], configured: true, lead: "t7" }]) }] };
  H.spaces = [{ id: "s1", name: "mac", tabs: [{ id: "tab7", name: "設計格", named: true }] }];
  H.agents = [{ address: "t7", tab: "tab7", space_name: "mac", status: "idle", title: "ci" }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  localStorage.setItem("kit.office.seen", JSON.stringify({ herdr: 1 }));   // lines not seen yet: it still opens at the newest
  H.scrolledTo = []; H.scroll = { y: 0, content: 400, view: 500 }; H.textColors = {};
  H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : k === "is_dark" ? true : `#${String(k)}`) });
  const w = view(M, { role: "office", page: "channel" }); await settle();
  assert.deepEqual(doneAsked, [[null, ["task", "list", "--state", "done", "--since", "7d", "--json"]]], "the done ones read once, on the channels' machine");
  w.part.width = 1500; H.widths = {};
  let out = render(w);
  // 1. the talk on the left, the box under it; the tasks on the right, a third-ish wide, by where they stand
  assert.ok(H.ids.indexOf("kit-office-chan-talk") < H.ids.indexOf("kit-office-composer") && H.ids.indexOf("kit-office-composer") < H.ids.indexOf("kit-office-chan-side"), "talk, its box, then the tasks");
  assert.equal(H.widths["kit-office-chan-side"], 570);
  assert.match(out, /\n任務\n跟你有關\n3\n全部\n3\n卡住\n1\n[^]*#3\n[^]*?卡住的\n[^]*\n等你\n1\n[^]*#2\n[^]*?等你的\n[^]*\n在等\n1\n[^]*#1\n[^]*?在等的\n/, "this channel's counts; 卡住 → 等你 → 在等");
  assert.doesNotMatch(out, /別頻道的|別的頻道/, "only this channel's");
  assert.match(out, /做完 2 個 ›/); assert.doesNotMatch(out, /舊的做完了/, "the done ones folded");
  H.clicks["kit-office-chan-done"]({}, cx); out = render(w);
  assert.match(out, /做完 2 個 ‹\n[^]*#7\n[^]*?舊的做完了\n[^]*#6\n[^]*?更早做完/, "opened: newest first");
  await tick(); assert.equal(H.scrolledTo.at(-1), w.part.talkLast, "opened at the newest line, not at 以下是新訊息");
  assert.match(out, /以下是新訊息/, "still a line above what is new");
  // 3. #2 in a line: a link to it; kit's notice muted and small, people's lines in the text color
  assert.equal(H.textColors["kit-office-notes-2"], "#dim", "a notice: dim and small (one grey line)"); assert.equal(H.textColors["kit-office-talk-1-who"], "#foreground", "a person's line: the text color");
  assert.equal(H.textColors["kit-office-talk-1-task-2"], "#muted", "the task it names: a small muted link");
  // 4. names: Herdr's (its address only as a tooltip)
  assert.match(out, /\n設計格\n\d+ 分鐘前\n/); assert.equal(H.tips["kit-office-talk-1-who"], "t7"); assert.match(out, /負責 設計格/);
  // 2. a task opens in place of the list under ‹ 回到 #herdr; the talk stays as it was (not scrolled, not filtered)
  const scrolled = H.scrolledTo.length, handle = w.part.sideScroll;
  H.clicks["kit-office-talk-1-task-2"]({}, cx); await settle(); out = render(w);
  assert.equal(w.part.taskOpen, "here#2");
  assert.ok(H.ids.includes("kit-office-chan-talk") && !H.ids.includes("kit-office-chan-tasks") && H.ids.includes("kit-office-card-col"), "the task on the right, the talk still on the left");
  assert.match(out, /‹ 回到 #herdr\n#2\n/); assert.match(out, /最新的一句/); assert.match(w.part.sayPh, /^在 #herdr 問一句/, "the box still says in the channel");
  await tick(); assert.equal(H.scrolledTo.length, scrolled, "the talk not moved");
  H.clicks["kit-office-chan-back"]({}, cx); out = render(w); await tick();
  assert.equal(w.part.taskOpen, null); assert.ok(H.ids.includes("kit-office-chan-tasks")); assert.equal(H.scrolledTo.length, scrolled, "back: the talk where it was");
  assert.equal(w.part.sideScroll, handle, "the list keeps its own scroll place (one handle)");
  H.clicks["kit-task-here#1"]({}, cx); await settle(); assert.equal(w.part.taskOpen, "here#1", "a row opens it too");
  w.part.closeCard(cx);
  // a done one opened from 做完 stays open (it isn't 這張已經收了)
  render(w); H.clicks["kit-task-here#7"]({}, cx); await settle(); await tick(); skew += 4000; await tick(); skew = 0;
  assert.equal(w.part.taskOpen, "here#7");
  w.part.closeCard(cx);
  // 1.292 (#1264): ‹ 回到 #7 from a cell opens it again, though it is on no list of open tasks
  H.store["kit.office.open"] = { host: null, id: 7, at: Date.now() + 1 }; await tick(); assert.equal(w.part.taskOpen, "here#7", "a done one asked for again");
  w.part.closeCard(cx);
  // 6. narrow: the talk only, 任務 N › switches to the tasks (‹ 回到 #herdr back); the box at the bottom
  w.part.width = 600; out = render(w);
  assert.ok(H.ids.includes("kit-office-chan-talk") && !H.ids.includes("kit-office-chan-side")); assert.match(out, /任務 3 ›/);
  H.clicks["kit-office-ch-tasks"]({}, cx); out = render(w);
  assert.ok(!H.ids.includes("kit-office-chan-talk") && H.ids.includes("kit-office-chan-tasks") && H.ids.includes("kit-office-composer")); assert.doesNotMatch(out, /任務 3 ›/);
  assert.match(out, /‹ 回到 #herdr/);
  H.clicks["kit-task-here#3"]({}, cx); await settle(); render(w); assert.ok(H.ids.includes("kit-office-card-col") && !H.ids.includes("kit-office-chan-talk"), "a task: full width");
  H.clicks["kit-office-chan-back"]({}, cx); render(w); assert.ok(H.ids.includes("kit-office-chan-tasks"), "back: the tasks, where you were");
  H.clicks["kit-office-chan-talk-back"]({}, cx); render(w); assert.ok(H.ids.includes("kit-office-chan-talk") && !H.ids.includes("kit-office-chan-side"), "back: the talk");
  H.scroll = null; H.scrolledTo = null; H.textColors = null; H.widths = null; H.theme = null; localStorage.removeItem("kit.office.seen");
  await w.close(cx);
});
test("kit mod 1.122 (#376): a draw Herdr stops past its time (no finally runs) leaves no lists behind: the left column lights the agent focused now, not the one then", async (M) => {
  fresh(); fakeKit({ api: "1.31" });
  const { runInNewContext } = await import("node:vm");
  H.spaces = [{ id: "s1", name: "mac", active: true, tabs: [{ id: "tb1", active: true }, { id: "tb2" }] }];
  const ags = (on) => [{ address: "t1", tab: "tb1", space_name: "mac", status: "working", focused: on === "t1" }, { address: "t2", tab: "tb2", space_name: "mac", status: "done", focused: on === "t2" }];
  const nav = view(M, { role: "office-nav" }); await settle();
  // lit: the row's own background is the theme's selected (a face's status dot is drawn under the row before it)
  H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : k === "selected" ? "#5e1ec7" : "#334455") });
  const lit = () => { H.colors = {}; render(nav); return ["t1", "t2"].filter((a) => H.colors[`kit-office-nav-loose-${a}`]?.bg === "#5e1ec7"); };
  H.agents = ags("t1");
  assert.deepEqual(lit(), ["t1"]);
  // a draw that ran out of time after reading Herdr's lists: node's vm timeout, like QuickJS's interrupt, skips finally
  Object.defineProperty(H, "terminals", { configurable: true, get() { for (;;); } });
  try { assert.throws(() => runInNewContext("draw()", { draw: () => render(nav) }, { timeout: 50 }), { code: "ERR_SCRIPT_EXECUTION_TIMEOUT" }); }
  finally { Object.defineProperty(H, "terminals", { configurable: true, writable: true, enumerable: true, value: null }); }
  // another role clicked: Herdr says t2 is focused now; the next draw comes later
  H.agents = ags("t2"); skew += 1000;
  assert.deepEqual(lit(), ["t2"], "lit where the focus is now");
  H.theme = null;
  await nav.close(cx);
});

test("kit mod 1.127, 1.128 (#385), 1.130: the left column by channels: each one's cells, then 沒在頻道的格: the cells under no channel, flat", async (M) => {
  fresh(); fakeKit({ api: "1.69" }); const now = Date.now();
  H.answer = tabKit(H.answer, (on) => (on ? [{ tab: "t5", agent: "reviewer", live: true }, { tab: "reviewer-qt-app", agent: "reviewer", live: true }] : [{ tab: "t1", agent: "boss", live: true }, { tab: "t2", agent: "boss", live: true }, { tab: "t3", agent: null, live: true }]));
  H.spaces = [{ id: "s1", name: "mac", active: true, tabs: ["boss", "herdr app", "root 以外"].map((name, i) => ({ id: `tb${i + 1}`, name, named: true, active: i === 1 })).concat([{ id: "tb4", name: "Claude Code" }]) },
    { id: "s2", name: "主機", machine: "srv", tabs: [{ id: "tb5", name: "reviewer", named: true }, { id: "tb6", name: "reviewer-qt-app", named: true }] }];
  H.agents = [["t1", "tb1", "mac", "boss"], ["t2", "tb2", "mac", "x"], ["t3", "tb3", "mac", "x"], ["t4", "tb4", "mac", "02:00 [#qt-app #294] 等的時間到了"], ["srv/t5", "tb5", "主機", "x"], ["srv/t6", "tb6", "主機", "x"]]
    .map(([address, tab, space_name, title]) => ({ address, tab, space_name, title, status: "done", focused: address === "t2" }));
  const ch = (name, agents) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.69", hasStatus: true, pending: [], tasks: M.machines.tasksOf([{ id: 1, title: "x", state: "doing", channel: "herdr", tabs: ["t2"], agents: [], at: now,
      acts: [{ k: 1, text: "驗派工", agent: "srv/root-herdr", after: [], done: false, at: now }, { k: 2, text: "t2 的", agent: "srv/t2", after: [], done: false, at: now }] }]),
      channels: M.machines.channelsOf([ch("herdr", ["box/t2", "srv/t5", "gone", "srv/root-herdr"]), ch("qt-app", ["t4", "srv/t5", "srv/t6"]), ch("empty", [])]), office: { boss: "boss", tab: "t1" } },
    { key: "m:srv", machine: "srv", state: "ok", api: "1.69", hasStatus: true, pending: [], tasks: [] }] };
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => { render(nav); return H.ids.filter((x) => /^kit-office-nav-(ch|in|fold|loose|role|agent)-/.test(x)).map((x) => x.replace("kit-office-nav-", "")); };
  assert.deepEqual(rows(), ["fold-ch", "ch-herdr", "in-herdr-t2", "in-herdr-srv/t5", "in-herdr-srv/root-herdr", "ch-qt-app", "in-qt-app-t4", "in-qt-app-srv/t6",
    "fold-loose", "loose-t1", "loose-t3"],
    "this computer's own machine/tab is its tab; a cell in two channels (srv/t5) once, under the first (#570 行動 115); one not here and a channel with nobody: no row; then only the cells under no channel, no 角色 groups");
  const out = render(nav);
  assert.doesNotMatch(out, /02:00|主機|\nmac\n|角色/, "no name: its address, not a line handed to it; not by machine; no 角色 section");
  assert.match(out, /\nsrv\/root-herdr\nserver-root\n/, "#385: a root cell on root's own core (Herdr here never lists it): a row as any cell's, its role and its address");
  // #1118: root's cell by its own machine's address (root/t3), and this computer has a t3 of its own: still root's row
  { const c = H.store["kit.machines.v1"].rows[0].channels.find((x) => x.name === "herdr"), was = c.agents;
    c.agents = [...was.slice(0, 3), "root/t3"];
    const got = rows(); assert.ok(got.includes("in-herdr-root/t3") && got.includes("loose-t3") && !got.includes("in-herdr-t3"), got.join(" "));
    assert.match(render(nav), /\nroot\/t3\nserver-root\n/);
    c.agents = was; rows(); }
  // #385: a click opens its page: not seen from here, what was handed to it by name (not another cell's)
  H.runs = []; H.clicks["kit-office-nav-in-herdr-srv/root-herdr"]({}, cx);
  assert.deepEqual([H.runs.filter((x) => x[0] === "pane.focus"), H.store["kit.office.view"]?.role], [[], { v: "role", a: "srv/root-herdr" }]);
  const wr = view(M, { role: "office", page: "role" }); await settle(); const ro = render(wr);
  assert.match(ro, /這格在 root 自己的 core 上跑/); assert.match(ro, /#1 派給它、還沒做完的：1 驗派工(?!；2)/, "its own, not another cell's"); assert.doesNotMatch(ro, /現在不在/);
  await wr.close?.(cx);
  // #1124: root/t3: its screen on the page, read through home as separate words (nothing typed), again after 3 s and only while
  // shown; what was handed to it on 任務; no box (this computer can't send there)
  { const act = H.store["kit.machines.v1"].rows[0].tasks[0].acts[0], who = act.agent; act.agent = "root/t3";
    H.store["kit.office.view"] = { ...H.store["kit.office.view"], role: { v: "role", a: "root/t3" } };
    let text = `● 裝好了\n${"─".repeat(200)}\n❯\n\n\n`; const reads = () => H.calls.filter((c) => c.argv[1] === "exec");
    H.calls = []; H.hcAnswer = (args) => (args[0] === "exec" ? { code: 0, stdout: JSON.stringify({ text }), stderr: "" } : undefined);
    const w = view(M, { role: "office", page: "role" }); await settle(); let o = render(w);
    assert.deepEqual(reads()[0].argv, ["hc", "exec", "--on", "home", "--", "hc", "read", "root/t3", "--json", "--lines", "200"]);
    assert.match(o, /● 裝好了\n─{40}\n❯(?!\n\n)/, "as drawn: a long rule cut, no empty end"); assert.doesNotMatch(o, /驗派工|hc attach|送出/);
    H.store["kit.agents.data.v1"] = { agents: [{ name: "server-root", title: "主機管理" }] }; assert.match(render(w), /主機管理\n(.*\n)*root\/t3/, "named as in the left column"); delete H.store["kit.agents.data.v1"];
    w.part.rootTick(cx); await settle(); assert.equal(reads().length, 1, "not again within 3 s");
    w.part.rootShot.at = 0; H.hcAnswer = () => ({ code: 1, stdout: "", stderr: "home 沒連上" }); w.part.rootTick(cx); await settle(); o = render(w);
    assert.match(o, /● 裝好了/); assert.match(o, /這次沒讀到，上面是剛才的畫面：home 沒連上/, "a failed read keeps the last screen and says so");
    w.part.rootShot.at = 0; H.hcAnswer = () => ({ code: 4, stdout: "", stderr: JSON.stringify({ error: { kind: "machine_unknown", message: 'unknown machine "home"' } }) }); w.part.rootTick(cx); await settle(); o = render(w);
    assert.match(o, /這台沒有接 home，看不到 root 的畫面/); assert.doesNotMatch(o, /machine_unknown/, "why in words, not hc's JSON");
    w.part.rootShot.at = 0; H.hcAnswer = () => ({ code: 4, stdout: "", stderr: JSON.stringify({ error: { message: 'unknown machine "root"' } }) }); w.part.rootTick(cx); await settle(); o = render(w);
    assert.match(o, /unknown machine "root"/); assert.doesNotMatch(o, /沒有接 home/, "home reached, root not: not blamed on home");
    H.clicks["kit-office-root-tasks"]({}, cx); o = render(w); assert.match(o, /#1 派給它、還沒做完的：1 驗派工/); assert.doesNotMatch(o, /● 裝好了/);
    const n = reads().length; w.part.rootShot.at = 0; w.part.rootTick(cx); await settle(); assert.equal(reads().length, n, "任務 shown: its screen isn't read");
    // typing to it: a tab that runs root-open, offered only where that program is and says this computer may ask; that tab, once there, is shown
    w.part.rootTasks = false; w.part.rootShot.at = 0; H.hcAnswer = () => ({ code: 0, stdout: JSON.stringify({ text }), stderr: "" }); w.part.rootTick(cx); await settle(); o = render(w); assert.match(o, /只看，不能在這裡打字/); assert.doesNotMatch(o, /到手機開通打字/, "no such program here: no button");
    const base = H.answer, asked = [], PROG = "/Users/amy/.local/bin/root-open"; H.answer = (argv, on) => { if (argv[0] !== PROG) return base(argv, on); asked.push(argv.slice(1)); return { code: 0, stdout: JSON.stringify({ ok: true, cells: ["root/t3"] }), stderr: "" }; };
    skew += 600001; w.part.rootTick(cx); await settle(); o = render(w);
    assert.deepEqual(asked, [["--can", "--json"]]); assert.match(o, /到手機開通打字/);
    // a card open beside it: still there; the whole box is pressed, as the others' box
    { const p = w.part, was = [p.taskOpen, p.taskOpenTask, p.width]; p.taskOpenTask = M.machines.taskRows(H.store["kit.machines.v1"].rows)[0]; p.taskOpen = p.taskOpenTask.key ?? `here#${p.taskOpenTask.id}`;
      for (const n of [1400, 600]) { p.width = n; const v = render(w); assert.match(v, new RegExp(`#${p.taskOpenTask.id}`)); assert.match(v, /要對它打字，點這裡，再到手機按一次指紋\n到手機開通打字/, `a card open, ${n} wide`); }
      [p.taskOpen, p.taskOpenTask, p.width] = was; render(w); }
    H.runs = []; H.clicks["kit-office-root-type"]({}, cx); await settle();
    const made = H.runs.find((x) => x[0] === "tab.new"); assert.deepEqual([made?.[1].argv, made?.[1].space], [[PROG, "root/t3"], "s1"]);
    const ARGV = ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", PROG, "root/t3"], terms = H.terminals, label = (x) => { H.terminals = [{ address: "t99", state: "live", argv: [...ARGV], labels: { "kit.root": "root/t3", ...x } }]; skew += 1000; };
    H.store["kit.root.on"] = { stale: false, list: [{ cell: "t3", connected: true, until: null }] };
    label({ "kit.root.state": "open" }); o = render(w); assert.match(o, /可以打字，按「停止打字」才停\n到那個分頁\n停止打字/); assert.doesNotMatch(o, /到手機開通打字/);
    H.runs = []; H.clicks["kit-office-root-go"]({}, cx); await settle(); assert.deepEqual(H.runs, [["pane.focus", { terminal: "t99" }]]);
    { const c = H.store["kit.machines.v1"].rows[0].channels.find((x) => x.name === "herdr"), wasA = c.agents; c.agents = ["root/t3"];
      render(nav); H.runs = []; H.clicks["kit-office-nav-in-herdr-root/t3"]({}, cx); assert.deepEqual(H.runs, [["pane.focus", { terminal: "t99" }]], "its row in the left column goes to that tab too");
      H.focused = { terminal: "t99" }; H.runs = []; H.store["kit.office.view"].role = null; H.clicks["kit-office-nav-in-herdr-root/t3"]({}, cx); H.focused = null;
      assert.deepEqual([H.runs.filter((x) => x[0] === "pane.focus"), H.store["kit.office.view"].role], [[], { v: "role", a: "root/t3" }], "on that tab already: its page, with 任務");
      H.terminals[0].argv = ["/bin/zsh", "-c", "read x", "root/t3"]; skew += 1000; H.runs = []; render(nav); H.clicks["kit-office-nav-in-herdr-root/t3"]({}, cx); assert.deepEqual(H.runs.filter((x) => x[0] === "pane.focus"), [], "another program with that label: not it"); c.agents = wasA; }
    // its header: how it stands, 停止打字 ends the program
    const panesWas = H.panes, till = Date.now() + 3600000, at = new Date(till), hour = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
    H.panes = [{ pane: "p99", terminal: "t99", tab: "tb1", cwd: "/Users/amy", status: null, program: { name: "kit" } }];
    label({ "kit.root.state": "wait", "kit.root.pair": "4821" }); const hd = view(M, { role: "header", pane: "p99", terminal: "t99" }); await settle();
    assert.match(render(hd), /root\/t3\n(.*\n)*到手機按一次指紋，號碼 4821\n(.*\n)*取消/);
    label({ "kit.root.state": "open", "kit.root.until": String(Math.floor(till / 1000)) }); assert.match(render(hd), new RegExp(`可以打字，最長到 ${hour}\\n(.*\\n)*停止打字`));
    // jay 12/24 「只是他不是要在infra頻道」: Herdr sees root's Claude in that tab and lists it as an agent here. Still root's cell: one row,
    // under its channel, lit and with that status; none of this mod's own typing (繼續, /reload-plugins, /compact) goes there
    { const c = H.store["kit.machines.v1"].rows[0].channels.find((x) => x.name === "herdr"), was = [c.agents, H.agents, H.panes, H.focused, H.store["kit.office.view"], H.terminals]; c.agents = ["root/t3"];
      H.terminals = [{ address: "t98", state: "live", argv: [...ARGV], labels: { "kit.root": "root/t3", "kit.root.state": "open" }, foreground: { argv: ["ssh"] } }];
      const claude = { address: "t98", app: "claude-code", status: "idle", focused: true, pane: "p98", tab: "tb1", tab_name: "主機管理", program: { key: "claude", name: "Claude Code", agent: true } };
      H.agents = [...(was[1] ?? []), claude]; H.panes = [{ pane: "p98", terminal: "t98", tab: "tb1", cwd: "/Users/amy", status: "idle", focused: true, program: claude.program }]; H.focused = { terminal: "t98", pane: "p98" };
      H.store["kit.office.view"] = { ...was[4], role: null, page: null }; skew += 1000;
      const v = render(nav); assert.equal(H.clicks["kit-office-nav-loose-t98"], undefined); assert.doesNotMatch(v, /t98/, "not a second row"); assert.match(v, /可以打字\n停止/);
      // jay 12/24 「這個要秀地址啊」: its address at its line's end as any cell's, 可以打字 and 停止 on the line under
      assert.match(v, /可以打字\n停止\nroot\/t3\n/);
      // its tab stopped while home still lets it in (12/25: root's core started again): the row says so, not 可以打字; 停止 stays
      { const l = H.terminals[0].labels, on = H.store["kit.root.on"]; H.store["kit.root.on"] = { stale: false, list: [{ cell: "t3", from: "studio", until: null }] };
        H.terminals = [{ ...H.terminals[0], labels: { ...l, "kit.root.state": "closed" } }]; skew += 1000; let r = render(nav); assert.match(r, /打字權已開，未連線\n停止/); assert.doesNotMatch(r, /可以打字/);
        H.terminals = [{ ...H.terminals[0], labels: { ...l, "kit.root.state": "back" } }]; skew += 1000; r = render(nav); assert.match(r, /斷線了，正在自己接回來\n停止/);
        H.terminals = [{ ...H.terminals[0], labels: l }]; H.store["kit.root.on"] = on; skew += 1000; assert.match(render(nav), /可以打字\n停止/); }
      // a right click on its row (jay 12/24 「可以按右鍵 然後出現選項關掉嗎」): 關掉分頁 ends that tab only, home isn't asked; no tab, no menu
      { const id = "kit-office-nav-in-herdr-root/t3", close = "kit-office-root-close-root/t3"; delete H.clicks[close]; render(nav); assert.equal(H.clicks[close], undefined, "not before a right click");
        H.rights[id]({}, cx); assert.match(render(nav), /關掉分頁\n關分頁不會停止打字權/); H.calls = []; H.runs = []; H.clicks[close]({}, cx); await settle();
        assert.deepEqual([H.runs, H.calls.filter((x) => x.argv.includes("open-close"))], [[["terminal.kill", { terminal: "t98", confirmed: true }]], []]); assert.doesNotMatch(render(nav), /關掉分頁/, "pressed: folded");
        const terms = H.terminals; H.terminals = []; skew += 1000; H.rights = {}; render(nav); assert.equal(H.rights[id], undefined, "no tab: nothing to close"); H.terminals = terms; skew += 1000; render(nav); }
      const hh = view(M, { role: "header", pane: "p98", terminal: "t98" }); await settle(); const h = render(hh);
      assert.match(h, /root\/t3\n(.*\n)*可以打字，按「停止打字」才停\n(.*\n)*停止打字/, "its header says so though Claude is what it shows"); assert.doesNotMatch(h, /Kit|context|Claude Code/);
      const mine = M.common, hdr = M.header; H.store["reload/t98"] = { at: Date.now(), text: "/reload-plugins" };
      assert.deepEqual([mine.agents().some((x) => x.address === "t98"), mine.allAgents().some((x) => x.address === "t98")], [false, true]);
      H.calls = []; hdr.reloadTick(Date.now()); await settle(); assert.deepEqual(H.calls.filter((x) => ["send", "keys"].includes(x.argv[1])), [], "nothing typed to root");
      // the same tab, open on another computer (the Air lists 「studio/t24」): that one's home folder is another
      const far = "studio/t24", FAR = [...ARGV.slice(0, -2), "/Users/you/.local/bin/root-open", "root/t3"]; H.terminals = [{ ...H.terminals[0], address: far, argv: FAR }]; H.agents = [...(was[1] ?? []), { ...claude, address: far, status: "working" }];
      H.panes = [{ ...H.panes[0], terminal: far }]; H.focused = { terminal: far, pane: "p98" }; H.store[`reload/${far}`] = { at: Date.now(), text: "/reload-plugins" }; skew += 1000;
      const f = render(nav); assert.equal(H.clicks[`kit-office-nav-loose-${far}`], undefined); assert.doesNotMatch(f, /studio\/t24/, "not a second row there either");
      const fh = view(M, { role: "header", pane: "p98", terminal: far }); await settle(); assert.match(render(fh), /root\/t3\n(.*\n)*可以打字，按「停止打字」才停\n(.*\n)*停止打字/); await fh.close?.(cx);
      H.calls = []; hdr.reloadTick(Date.now()); await settle(); assert.deepEqual(H.calls.filter((x) => ["send", "keys"].includes(x.argv[1])), [], "nothing typed to root from there"); delete H.store[`reload/${far}`];
      // a program of that name elsewhere is an agent as any
      H.terminals = [{ ...H.terminals[0], address: "studio/t25", argv: [...FAR.slice(0, -2), "/tmp/root-open", "root/t3"] }]; H.agents = [{ ...claude, address: "studio/t25" }]; skew += 1000; assert.equal(mine.agents().length, 1);
      delete H.store["reload/t98"]; await hh.close?.(cx); [c.agents, H.agents, H.panes, H.focused, H.store["kit.office.view"], H.terminals] = was; skew += 1000; render(hd); }
    // 停止打字: home drops it first, the tab goes only once home said so; one still waiting is only ended here
    const GATE = ["hc", "exec", "--on", "home", "--timeout", "10", "--", "/usr/local/bin/herdr-root-key-send"], said = (j) => ({ code: j.ok ? 0 : 1, stdout: JSON.stringify(j), stderr: "" }), gates = () => H.calls.filter((c) => c.argv[7] === GATE[7]).map((c) => c.argv);
    const kills = () => H.runs.filter((x) => x[0] === "terminal.kill").map((x) => x[1]), KILL = { terminal: "t99", confirmed: true };
    H.calls = []; H.runs = []; H.notes = []; const turns = async () => { for (let i = 0; i < 9; i++) await new Promise((r) => setImmediate(r)); };   // (settle waits for the one that isn't answered)
    let busy; H.hcAnswer = () => new Promise((r) => { busy = r; }); H.clicks["kit-root-off-p99"]({}, cx); await turns(); assert.match(render(hd), /停止中…/); assert.doesNotMatch(JSON.stringify(H.store), /"closing"/, "not kept: a reload in the middle would leave it for good"); busy(said({ ok: false, why: "home 忙" })); await settle();
    assert.deepEqual([H.notes.at(-1).title, H.notes.at(-1).body], ["未確認已停止，請重試", "home 忙"]);
    assert.deepEqual([gates(), kills()], [[[...GATE, "open-close", "t3"]], []], "not closed there: its tab stays"); assert.match(render(hd), /打字權與連線狀態未知\n(.*\n)*停止打字/);
    H.hcAnswer = () => said({ ok: true }); H.clicks["kit-root-off-p99"]({}, cx); await settle(); assert.deepEqual(kills(), [KILL]);
    label({ "kit.root.state": "wait" }); render(hd); H.calls = []; H.runs = []; H.clicks["kit-root-off-p99"]({}, cx); await settle(); assert.deepEqual([gates(), kills()], [[], [KILL]]);
    // A typing grant alone cannot establish a connection. Opening a tab needs an explicit click on its button.
    { const c = H.store["kit.machines.v1"].rows[0].channels.find((x) => x.name === "herdr"), wasA = c.agents, id = "kit-office-nav-in-herdr-root/t3"; c.agents = ["root/t3"]; H.terminals = [];
      let list = [{ cell: "t3", from: "studio", state: "open" }, { cell: "t9", state: "wait" }]; H.hcAnswer = (args) => (args.at(-1) === "open-list" ? (list ? said({ ok: true, list }) : { code: 255, stdout: "", stderr: "連不上" }) : said({ ok: true }));
      const look = async (ms = 30001) => { skew += ms; nav.part.rootLook(cx); await settle(); return render(nav); };
      H.calls = []; let v = await look(600001); assert.deepEqual(gates(), [[...GATE, "open-list"]]); assert.match(v, /打字權已開，連線未知\n停止/);
      H.terminals = [{ address: "t98", state: "finished", argv: [...ARGV], labels: { "kit.root": "root/t3", "kit.root.state": "open" } }];
      skew += 1000; assert.match(render(nav), /打字權已開，未連線\n停止/);
      assert.match(render(w), /打字權已開，未連線/);
      H.terminals = []; skew += 1000; render(nav);
      { let held = 0; H.clicks[`${id}-held`]({}, { ...cx, stop_propagation: () => held++ }); assert.equal(held, 1, "a press on 停止中… (off) stays there: the row opens details"); }
      await look(1000); assert.equal(gates().length, 1, "not again within 30 s");
      o = render(w); assert.match(o, /studio 打字權已開，連線未知\n開分頁打字\n停止打字/);
      delete H.clicks["kit-office-root-type"]; render(w); assert.equal(H.clicks["kit-office-root-type"], undefined, "open already: only its buttons are pressed, not the box round 停止打字");
      render(nav); H.runs = []; H.clicks[id]({}, cx); await settle();
      assert.equal(H.runs.some((x) => x[0] === "tab.new" && x[1].argv?.includes(PROG)), false);
      H.runs = []; render(w); H.clicks["kit-office-root-open"]({}, cx); H.clicks["kit-office-root-open"]({}, cx); await settle(); assert.deepEqual(H.runs.filter((x) => x[0] === "tab.new").map((x) => x[1].argv), [[PROG, "root/t3"]], "one tab, pressed twice too");
      list = null; v = await look(); assert.match(v, /打字權與連線狀態未知\n停止/, "not read: not taken for closed, 停止 stays"); assert.match(render(w), /打字權與連線狀態未知/);
      list = [{ cell: "t3", from: "studio", state: "open", until: 1700000000 }]; assert.doesNotMatch(await look(), /可以打字|打字權已開/, "past its time: not open");
      label({ "kit.root.state": "open" });
      for (const out of [await look(), render(w), render(hd)]) {
        assert.match(out, /打字權與連線狀態未知/);
        assert.doesNotMatch(out, /可以打字/);
        assert.match(out, /停止/);
      }
      list = [{ cell: "t3", from: "studio", state: "open", until: Math.floor(till / 1000) }];
      await look();
      for (const out of [render(hd), render(w)]) assert.ok(out.includes(`最長到 ${hour}`), out);
      // The old list can arrive after an unconfirmed stop. Only a new read can confirm the grant.
      { const answer = H.hcAnswer; let late;
        H.hcAnswer = (args) => args.at(-1) === "open-list" ? new Promise((r) => { late = r; }) : said({ ok: false, why: "home 忙" });
        skew += 30001; nav.part.rootLook(cx); await turns(); render(w); H.runs = [];
        H.clicks["kit-office-root-off"]({}, cx); await turns(); late(said({ ok: true, list })); await settle();
        assert.deepEqual(kills(), []);
        H.hcAnswer = answer;
        const checkUnknown = () => {
          for (const out of [render(nav), render(w), render(hd)]) {
            assert.match(out, /打字權與連線狀態未知/); assert.doesNotMatch(out, /可以打字/); assert.match(out, /停止/);
          }
        };
        checkUnknown();
        const valid = list;
        for (const entry of [{ until: 1700000000 }, { connected: false }]) {
          list = [{ cell: "t3", state: "open", ...entry }]; await look(); checkUnknown();
          list = []; await look(); checkUnknown();
        }
        list = valid; await look();
        for (const out of [render(nav), render(w), render(hd)]) assert.match(out, /可以打字/);
      }
      list = [{ cell: "t3", state: "open", connected: false }]; await look();
      for (const out of [render(nav), render(w), render(hd)]) {
        assert.doesNotMatch(out, /可以打字/); assert.match(out, /停止/);
      }
      H.terminals = []; skew += 1000;
      for (const out of [render(nav), render(w)]) assert.match(out, /打字權已開，未連線/);
      // a computer that can't type there says which one can, 停止 stays; one that can says it plainly
      { list = [{ cell: "t3", from: "Mac Studio", state: "open" }]; const can = H.answer; assert.match(await look(), /(?<!Mac Studio )打字權已開，連線未知\n停止/);
        H.answer = (argv, on) => (argv[0] === PROG ? { code: 127, stdout: "", stderr: "no such file" } : can(argv, on)); await look(600001);
        assert.match(await look(), /Mac Studio 打字權已開，連線未知\n停止/); H.answer = can; await look(600001); assert.doesNotMatch(await look(), /Mac Studio 打字權已開/); }
      // the Air (jay 12/24 「air也要可以輸入啊」): no such program there; the computer its typing-from names has it: asked in one fixed
      // call, then the tab opens in that computer's space, that program and cell as two words
      { const can = H.answer, sp = H.spaces, was = H.hcAnswer, files = H.files, there = [], FAR = "/Users/you/.local/bin/root-open", FROM = "/Users/amy/.config/herdr-root/typing-from"; list = []; await look(); let yes = true;
        const again = async () => { there.length = 0; skew += 600001; w.part.rootTick(cx); await settle(); return render(w); };
        H.answer = (argv, on) => (argv[0] === PROG ? { code: 127, stdout: "", stderr: "no such file" } : can(argv, on));
        H.hcAnswer = (args) => { if (args[0] !== "exec" || args.at(-1).startsWith("open-") || args.includes("read")) return args.includes("read") ? { code: 0, stdout: JSON.stringify({ text }), stderr: "" } : was(args); there.push(args);
          return yes ? { code: 0, stdout: JSON.stringify({ ok: true, cells: ["root/t3"] }), stderr: "" } : { code: 1, stdout: "", stderr: "not allowed" }; };
        H.spaces = [...sp.filter((x) => !x.machine), { id: "s8", machine: "box", tabs: [] }, { id: "s9", machine: "studio", tabs: [] }];
        const tab = (address, prog = FAR, cell = "root/t3", state = "open") => ({ address, state: "live", argv: ["/bin/zsh", "-lic", "x", "/bin/zsh", prog, cell], labels: { "kit.root": "root/t3", "kit.root.state": state } });
        const click = async (...tabs) => { H.terminals = tabs; skew += 1000; render(nav); H.runs = []; H.notes = []; H.clicks[id]({}, cx); await settle(); return H.runs.filter((x) => x[0] === "pane.focus").map((x) => x[1].terminal); };
        H.files = {}; assert.doesNotMatch(await again(), /開通打字/); assert.deepEqual(there, [], "no typing-from: no other computer asked"); assert.deepEqual(await click(tab("studio/t24")), [], "nor typed to");
        for (const bad of ["studio root-open", "studio sh -c /x/root-open", "stu dio /x/root-open", "studio /x/root-open --y", ""]) { H.files = { [FROM]: bad }; H.terminals = []; await again(); assert.deepEqual(there, [], bad); }
        // after a no: asked again as the page opens and every 30 s on it, not 10 minutes later
        H.files = {}; H.terminals = []; await again(); H.files = { [FROM]: `studio ${FAR}\n` };
        skew += 1000; w.part.rootTick(cx); await settle(); assert.deepEqual(there, [], "on the page still: not within 30 s");
        w.part.rootShot = null; w.part.rootTick(cx); await settle(); assert.equal(there.length, 1, "opened again: asked at once"); assert.match(render(w), /到手機開通打字/);
        w.part.rootShot = null; skew += 30001; w.part.rootTick(cx); await settle(); assert.equal(there.length, 1, "a yes is kept 10 minutes");
        H.files = {}; await again(); H.files = { [FROM]: `studio ${FAR}\n` }; skew += 30001; w.part.rootTick(cx); await settle(); assert.equal(there.length, 1, "30 s later on the page"); assert.match(render(w), /到手機開通打字/);
        H.files = { [FROM]: `studio ${FAR}\n` }; yes = false; assert.match(await again(), /叫不到 studio，現在不能在這裡打字/); assert.doesNotMatch(render(w), /開通打字/, "refused there: no button");
        yes = true; assert.match(await again(), /到手機開通打字/); assert.deepEqual(there, [["exec", "--on", "studio", "--timeout", "10", "--", FAR, "--can", "--json"]]);
        H.runs = []; skew += 6000; H.clicks["kit-office-root-open"]({}, cx); await settle(); assert.deepEqual(H.runs.filter((x) => x[0] === "tab.new").map((x) => [x[1].space, x[1].argv]), [["s9", [FAR, "root/t3"]]]);
        const full = H.spaces; H.spaces = sp.filter((x) => !x.machine); H.runs = []; H.notes = []; skew += 6000; H.clicks["kit-office-root-open"]({}, cx); await settle(); assert.deepEqual(H.runs.filter((x) => x[0] === "tab.new"), [], "no space there: not opened here"); assert.match(JSON.stringify(H.notes), /studio 的 space/); H.spaces = full;
        // its tab already there is shown; one that only looks like it (another computer, a longer path, another cell) never is
        assert.deepEqual(await click(tab("studio/t24")), ["studio/t24"]); assert.match(render(w), /到那個分頁\n停止打字/);
        for (const bad of [tab("box/t24"), tab("studio2/t24"), tab("studio/t24", `/tmp${FAR}`), tab("studio/t24", FAR, "root/t9"), tab("studio/t24", FAR, "x root/t3")]) { assert.deepEqual(await click(bad), [], JSON.stringify(bad)); assert.doesNotMatch(render(w), /到那個分頁/); }
        // two: the one open while home says so, else neither
        assert.deepEqual(await click(tab("studio/t24"), tab("studio/t25")), []); assert.match(JSON.stringify(H.notes), /有兩個打字的分頁/); assert.match(render(w), /有兩個打字的分頁/); assert.doesNotMatch(render(w), /到手機開通打字|到那個分頁/);
        assert.deepEqual(await click(tab("studio/t24", FAR, "root/t3", "closed"), tab("studio/t25")), [], "home doesn't say it is open");
        list = [{ cell: "t3", from: "Mac Studio", state: "open" }]; await look(); assert.deepEqual(await click(tab("studio/t24", FAR, "root/t3", "closed"), tab("studio/t25")), ["studio/t25"]);
        assert.deepEqual(await click(tab("studio/t24"), tab("studio/t25")), [], "both say open: neither, though home says one is");
        H.terminals = []; H.spaces = sp; H.files = files; H.answer = can; H.hcAnswer = was; await look(600001); }
      // a list asked for before 停止 doesn't bring it back
      list = [{ cell: "t3", from: "studio", state: "open" }]; await look(); let late; const now = H.hcAnswer; H.hcAnswer = (args) => (args.at(-1) === "open-list" ? new Promise((r) => { late = r; }) : now(args));
      skew += 30001; nav.part.rootLook(cx); await turns(); H.runs = []; H.clicks[`${id}-off`]({}, cx); await turns(); late(said({ ok: true, list })); await settle();
      assert.doesNotMatch(render(nav), /可以打字/); assert.deepEqual(kills(), [], "no tab: nothing to end"); H.hcAnswer = now;
      list = null; v = await look(); assert.match(v, /看不到有沒有開著\nroot\/t3\n/, "nothing seen open before: said, no 停止"); assert.match(render(w), /看不到有沒有開著。要對它打字，點這裡/); list = []; assert.doesNotMatch(await look(), /看不到|可以打字/); c.agents = wasA; }
    label({ "kit.root.state": "back" }); assert.match(render(hd), /斷線了，正在自己接回來\n(.*\n)*停止打字/); H.hcAnswer = () => said({ ok: true }); H.calls = []; H.runs = []; H.clicks["kit-root-off-p99"]({}, cx); await settle(); assert.deepEqual([gates(), kills()], [[[...GATE, "open-close", "t3"]], [KILL]], "still let in: 停止打字 goes to home too");
    label({ "kit.root.state": "closed" }); assert.match(render(hd), /停了，現在打不進去\n(.*\n)*關掉分頁/);
    // stopped from elsewhere, its tab still here: it can be closed, home isn't asked (jay 12/24 「要怎麼關掉」)
    H.calls = []; H.runs = []; H.clicks["kit-root-off-p99"]({}, cx); await settle(); assert.deepEqual([gates(), kills()], [[], [KILL]]);
    // 停止打字 takes the tab on another computer too, and no other one there
    { label({ "kit.root.state": "open" }); const was = H.terminals, x = was[0], far = { ...x, address: "studio/t24", argv: [...x.argv.slice(0, -2), "/Users/you/.local/bin/root-open", "root/t3"] };
      H.terminals = [...was, far, { ...far, address: "studio/t25", argv: ["zsh", "root/t3"] }, { ...far, address: "studio/t26", argv: [...far.argv.slice(0, -1), "root/t9"] }]; skew += 1000; render(hd);
      H.runs = []; H.clicks["kit-root-off-p99"]({}, cx); await settle(); assert.deepEqual(kills().map((x) => x.terminal), ["t99", "studio/t24"]); H.terminals = was; skew += 1000; }
    label({ "kit.root.state": "open", "kit.root.until": "1700000000" }); assert.match(render(hd), /停了，現在打不進去/, "past its time: closed, though its label still says open");
    label({ "kit.root": "t3; x" }); assert.doesNotMatch(render(hd), /打不進去|到手機按/, "not a root cell's address: nothing");
    await hd.close?.(cx); H.panes = panesWas; H.terminals = terms; H.answer = base;
    await w.close?.(cx); H.hcAnswer = null; act.agent = who; }
  H.store["kit.office.view"] = null;
  assert.match(out, /沒在頻道的格\n.\nt1\nboss\n.\nt3\nroot 以外$/, "named as under a channel: its role, else its tab's name; its address after it");
  assert.match(out.split("沒在頻道的格\n")[0], /⌄\nherdr\n.\nt2\nboss\n.\nsrv\/t5\nreviewer\n/, "#385 (1.163: a channel with cells has its ⌄, not #): under a channel a cell is its role, not its tab's name (herdr app)");
  assert.match(out.split("沒在頻道的格\n")[0], /\nsrv\/t6\nreviewer\n/, "#385: a cell kit opened under a name (kit open --tab reviewer-qt-app): its kit tab by its name, its role");
  // kit mod 1.134: a cell's face is its role's logo (the Agents panel's), not its program's icon; a role with no agent here: the program's
  H.store["kit.agents.data.v1"] = { agents: [{ name: "boss", bot: { animal: "fox", color: "amber" } }] };
  // #426: until its logo is written, its program's icon (boss's Claude), not a turning placeholder
  H.agents[0].program = { key: "claude", icon: "icons/claude.svg", tint: false }; H.images = [];
  render(nav); assert.ok(H.images.includes("icons/claude.svg"), "t1 (boss): Claude's icon while the logo is written");
  // #426: two logos ready in the same ms: the second still a new value (Herdr redraws only on a change)
  const now0 = Date.now, tickAfter = async (b) => { M.bots.botStatus(b, true); for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); return H.store["kit.bots.tick"]; };
  Date.now = () => 1797184000000;
  try { assert.notEqual(await tickAfter({ animal: "bear", color: "sky" }), await tickAfter({ animal: "bear", color: "teal" })); } finally { Date.now = now0; }
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); H.images = []; render(nav);
  assert.deepEqual([...new Set(H.images)], [`data/kit/bots/v${M.bots.BOT_VERSION}/fox-amber.icon.svg`], "boss (t1, t2): its bot, small (the .icon one); reviewer, no agent here: no logo");
  delete H.images;
  H.clicks["kit-office-nav-fold-ch"]({}, cx);
  assert.deepEqual(rows(), ["fold-ch", "fold-loose", "loose-t1", "loose-t3"], "頻道 folded: the loose cells stay"); H.clicks["kit-office-nav-fold-ch"]({}, cx);
  H.clicks["kit-office-nav-fold-loose"]({}, cx); assert.deepEqual(rows().slice(-2), ["in-qt-app-srv/t6", "fold-loose"], "folded: its title only"); H.clicks["kit-office-nav-fold-loose"]({}, cx);
  H.runs = []; render(nav); H.clicks["kit-office-nav-in-herdr-srv/t5"]({}, cx);
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "srv/t5" }]]);
  H.runs = []; render(nav); H.clicks["kit-office-nav-loose-t3"]({}, cx);
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "t3" }]], "a loose cell: its terminal");
  H.agents = H.agents.filter((a) => !["t1", "t3"].includes(a.address)); skew += 1000;
  assert.ok(!rows().includes("fold-loose"), "every cell under a channel: no section, not even its title");
  // kit mod 1.130 (#273): a draw asks Herdr each list once (it asked agents 3 times, panes and spaces twice)
  skew += 1000; H.counts = {}; render(nav);
  assert.deepEqual(["agents", "panes", "spaces"].map((k) => H.counts[k] ?? 0).map((n) => n <= 1), [true, true, true], JSON.stringify(H.counts)); H.counts = null;
  await nav.close?.(cx);
});

// ---------- kit mod 1.131 (#273 行動 9): a minute of 站長's window, every call into Herdr counted per copy ----------
// 6 agents here and 4 on win-build, a header on each; 辦公室首頁 and its left column. Each copy's timers run on time;
// every copy draws again after a shared write that changed something (Herdr redraws every mod then) and once a second
// besides (agents' live data). Calls are what Herdr's mod_costs counts: each synchronous call into its module, charged
// to the copy that made it. -> { copy name: { calls, renders } per second, keys: what the copy read most }
async function costSim(M, { seconds = 60, log = false } = {}) {
  fresh(); fakeKit({ api: "1.69" });
  const now = Date.now(), base = H.answer;
  const card = (id, ch, tabs) => ({ id, title: `卡 ${id}`, channel: ch, state: "doing", agents: ["dev"], tabs, since: now - 3600000, at: now - 60000, private: false, acts: [{ k: 1, text: "查" }] });
  const status = { kit: "0.32.40", api: "1.69", office: { boss: "boss", tab: "t1" }, tasks: [card(1, "herdr", ["t2"]), card(2, "qt-app", ["t3"]), card(3, "herdr", ["t4"])],
    pending: [{ id: "q1", text: "要你同意：x", task: 1, by: "t2", at: now - 600000, choices: ["好", "不要"] }], channels: [{ name: "herdr", members: ["t2", "win-build/t8"] }, { name: "qt-app", members: ["t3"] }] };
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "status") return { code: 0, stdout: `${JSON.stringify(on ? { ...status, tasks: [], pending: [], channels: [] } : status)}\n`, stderr: "" };
    return base(argv, on);
  };
  H.machines = [{ name: "win-build", state: "connected" }];
  const local = [1, 2, 3, 4, 5, 6].map((n) => ({ pane: `p${n}`, terminal: `t${n}`, tab: `tab${n}`, cwd: `/Users/amy/src/r${n}`, status: n % 3 ? "idle" : "working", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code", title: `t${n}` }));
  const far = [7, 8, 9, 10].map((n) => ({ pane: `p${n}`, terminal: `win-build/t${n}`, tab: `wtab${n}`, cwd: `C:/src/r${n}`, status: "idle", program: { agent: true, name: "Claude Code", key: "claude" }, app: "claude-code", title: `t${n}` }));
  H.panes = [...local, ...far, { pane: "pk", mod: "kit", tab: "tk", terminal: null }];
  H.spaces = [{ id: "s1", name: "main", active: true, tabs: [{ id: "tk", name: "等你", active: true }, ...local.map((p, i) => ({ id: p.tab, name: p.terminal, active: i < 2 }))] },
    { id: "s2", name: "win", machine: "win-build", active: true, tabs: far.map((p, i) => ({ id: p.tab, name: p.terminal, active: i < 2 })) }];
  local[0].focused = true;   // (kit mod 1.132: 站長's own pane, t1, has the focus: its header is the one measured at 16.5)
  H.focused = { space: "s1", tab: "tab1", pane: "p1", terminal: "t1", shown: "t1", agent: "t1", cwd: local[0].cwd };
  H.agents = [...local, ...far].map((p) => ag(p.terminal, p.status, { pane: p.pane, focused: Boolean(p.focused) }));
  H.terminals = H.agents.map((a) => ({ address: a.address, status: a.status, status_ms: now - 60000, turn: 3 }));
  H.layout = { id: "root", children: [NAV_BLOCK, { id: "b", content: { tab: 0 } }] };
  M.common.writeShared("kit.machines.v1", { done: true, at: now, seq: 1, pendAt: now, pendHereAt: now, rows: [
    { key: "here", here: true, machine: null, state: "ok", api: "1.69", hasStatus: true, pending: M.machines.pendingOf(status.pending), tasks: M.machines.tasksOf(status.tasks), office: { boss: "boss", tab: "t1" }, channels: M.machines.channelsOf(status.channels), stuck: [] },
    { key: "m:win-build", machine: "win-build", state: "ok", api: "1.69", hasStatus: true, pending: [], tasks: [] }] });
  // the copies, in the order Herdr makes them (a header of win-build first: the one 站長 measured at 38 calls a second)
  const copies = [];
  const make = (name, props) => { const before = timers.length; H.props = props; const c = { name, props, counter: {}, keys: {}, renders: 0, phase: {} }; c.v = view(M, props); c.timers = timers.slice(before).map((f) => ({ f, due: Date.now() + f.ms })); copies.push(c); return c; };
  for (const p of [far[0], ...local, ...far.slice(1)]) make(`header ${p.terminal}`, { role: "header", pane: p.pane, terminal: p.terminal });
  make("office home", { role: "office", page: "home" }); make("office-nav", { role: "office-nav" });
  make("agents-toggle", { role: "agents-toggle" });   // (kit mod 1.132: the Agents button, measured at 22.3)
  await settle();
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const phase = (c, k, n0) => { c.phase[k] = (c.phase[k] ?? 0) + sum(c.counter) - n0; };
  const as = async (c, ms, f) => { const n0 = sum(c.counter); H.props = c.props; H.all = c.counter; H.allKeys = c.keys; try { f(); await settle(); } finally { H.all = null; H.allKeys = null; phase(c, `every ${ms}`, n0); } };
  const draw = (c) => { const n0 = sum(c.counter); c.renders++; H.props = c.props; H.all = c.counter; H.allKeys = c.keys; try { render(c.v); } finally { H.all = null; H.allKeys = null; phase(c, "draw", n0); } };
  // warm up (kit api, kit list, the contexts, the first status), then count
  const run = async (ms, counting) => {
    const end = Date.now() + ms;
    let sinceDraw = 0;
    while (Date.now() < end) {
      skew += 100; sinceDraw += 100;
      const before = JSON.stringify(H.store);
      for (const c of copies) for (const t of c.timers) if (Date.now() >= t.due) { t.due += t.f.ms; await as(c, t.f.ms, () => t.f(cx)); }
      const changed = JSON.stringify(H.store) !== before;
      if (changed || sinceDraw >= 1000) { if (sinceDraw >= 1000) sinceDraw = 0; H.sameFrame = true; try { for (const c of copies) draw(c); } finally { H.sameFrame = false; } }
    }
  };
  await run(20000);
  for (const c of copies) { c.counter = {}; c.keys = {}; c.renders = 0; c.phase = {}; }
  const writes = {}; H.allKeys = null;
  await run(seconds * 1000);
  const out = {};
  for (const c of copies) out[c.name] = { calls: Math.round(sum(c.counter) / seconds * 10) / 10, renders: Math.round(c.renders / seconds * 10) / 10, by: c.counter, phase: c.phase,
    keys: Object.entries(c.keys).sort((a, b) => b[1] - a[1]) };
  out.lead = M.header.lead.pane;
  if (log) console.log(JSON.stringify(out, null, 1));
  H.answer = base;
  for (const c of copies) await c.v.close?.(cx);
  return out;
}
test("kit mod 1.155 (#575): a sub-channel (kit's parent) right under its parent, folded until opened; a cell or role in both under the parent only; 任務 #nook lists its sub-channels' cards", async (M) => {
  fresh(); fakeKit({ api: "1.69" }); const now = Date.now();
  for (const k of ["kit.office.sub.classroom", "kit.office.sub.library"]) localStorage.removeItem(k);
  H.answer = tabKit(H.answer, (on) => (on ? [] : [{ tab: "t1", agent: "nook-app", live: true }, { tab: "t2", agent: "math-teacher", live: true }, { tab: "t3", agent: "natasha", live: true }]));
  H.agents = ["t1", "t2", "t3"].map((address) => ({ address, title: "x", status: "done" }));
  const ch = (name, agents, parent) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null, ...(parent ? { parent } : {}) });
  const task = (id, channel, asks = 0) => ({ id, title: `卡${id}`, state: "doing", channel, tabs: [], agents: [], at: now, since: now, asks, acts: [] });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.69", hasStatus: true, pending: [], office: { boss: "boss", tab: "t9" },
      tasks: M.machines.tasksOf([task(1, "classroom", 1), task(2, "library"), task(3, "nook"), task(4, "loner")]),
      channels: M.machines.channelsOf([ch("nook", ["t1", "t3"]), ch("classroom", ["t2", "t3"], "nook"), ch("library", [], "nook"), ch("loner", ["t1"], "nope"), ch("attic", [], "nook")]) }] };
  M.common.setShared("kit.agents.data.v1", { agents: [{ name: "lang-teacher", channels: ["classroom"] }, { name: "natasha", channels: ["nook", "classroom"] }] });
  // 任務 (first: a nav click below makes the next office window follow it) with #nook picked: #classroom's and #library's cards too, not #loner's
  M.office.setShowAll(true); M.common.setShared("kit.office.view", { tasks: { v: "tasks", ch: "nook" } });
  const w = view(M, { role: "office", page: "tasks" }); await settle(); const out = render(w);
  assert.ok(["卡1", "卡2", "卡3"].every((x) => out.includes(x)) && !out.includes("卡4"), out.slice(0, 600));
  await w.close(cx); M.office.setShowAll(false); localStorage.removeItem("kit.office.cards");
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => { render(nav); return H.ids.filter((x) => /^kit-office-nav-(ch|in|tpl|loose|fold)-/.test(x)).map((x) => x.replace("kit-office-nav-", "")); };
  assert.deepEqual(rows(), ["fold-ch", "ch-loner", "in-loner-t1", "ch-nook", "in-nook-t3", "ch-attic", "ch-classroom", "ch-library"],
    "under #nook, folded (#attic: no cell, no card, still there); a parent kit does not list (nope): flat; t1 (#loner and #nook, no role file) once, the first down; t2 (only in #classroom, folded) not under 沒在頻道的格");
  H.clicks["kit-office-nav-chev-classroom"]({}, cx);
  assert.equal(localStorage.getItem("kit.office.sub.classroom"), "open", "its › opens it (1.163)");
  assert.deepEqual(rows(), ["fold-ch", "ch-loner", "in-loner-t1", "ch-nook", "in-nook-t3", "ch-attic", "ch-classroom", "in-classroom-t2", "tpl-classroom-lang-teacher", "ch-library"],
    "open: its own cells and roles; natasha (t3, in #nook too) under #nook only");
  H.clicks["kit-office-nav-chev-classroom"]({}, cx); assert.ok(!rows().includes("in-classroom-t2"), "its ⌄ folds it");
  H.clicks["kit-office-nav-ch-classroom"]({}, cx); assert.equal(H.store["kit.office.view"]?.channel?.ch, "classroom", "its name shows its page");
  assert.ok(!rows().includes("in-classroom-t2"), "and folds nothing");
  assert.ok(!H.ids.includes("kit-office-nav-chev-library") && !H.ids.includes("kit-office-nav-chev-attic"), "nothing under it: no ›");
  M.common.setShared("kit.agents.data.v1", null);
  assert.deepEqual([...M.office.subParents([{ name: "a", parent: "b" }, { name: "b", parent: "c" }, { name: "c" }, { name: "d", parent: "d" }])], [["b", "c"]], "one level: a parent that has a parent, or itself: flat");
  for (const k of ["kit.office.sub.classroom", "kit.office.sub.library"]) localStorage.removeItem(k);
});
test("kit mod 1.163 (#588): a parent channel's › / ⌄ only folds its cells and sub-channels; its name only opens its page", async (M) => {
  fresh(); fakeKit({ api: "1.69" }); const now = Date.now();
  for (const k of ["kit.office.fold.nook", "kit.office.sub.classroom"]) localStorage.removeItem(k);
  H.answer = tabKit(H.answer, (on) => (on ? [] : [{ tab: "t1", agent: "nook-app", live: true }, { tab: "t2", agent: "math-teacher", live: true }]));
  H.agents = ["t1", "t2"].map((address) => ({ address, title: "x", status: "done" }));
  const ch = (name, agents, parent) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null, ...(parent ? { parent } : {}) });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.69", hasStatus: true, pending: [], office: { boss: "boss", tab: "t9" }, tasks: M.machines.tasksOf([]),
      channels: M.machines.channelsOf([ch("nook", ["t1"]), ch("classroom", ["t2"], "nook")]) }] };
  M.common.setShared("kit.office.view", { home: { v: "home" } });
  // the Kit tab in front: a click while its page shows (chOn) is what folds
  H.spaces = [{ id: "s1", active: true, tabs: [{ id: "tab1", name: "等你", active: true }] }]; H.panes = [{ pane: "p1", mod: "kit", tab: "tab1" }];
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => { render(nav); return H.ids.filter((x) => /^kit-office-nav-(ch|in|loose)-/.test(x)).map((x) => x.replace("kit-office-nav-", "")); };
  assert.deepEqual(rows(), ["ch-nook", "in-nook-t1", "ch-classroom"], "open until folded");
  H.clicks["kit-office-nav-ch-nook"]({}, cx); H.clicks["kit-office-nav-ch-nook"]({}, cx);
  assert.equal(H.store["kit.office.view"]?.channel?.ch, "nook"); assert.deepEqual(rows(), ["ch-nook", "in-nook-t1", "ch-classroom"], "its name, even twice on its page: its page, nothing folded");
  M.common.setShared("kit.office.view", { home: { v: "home" } });
  H.clicks["kit-office-nav-chev-nook"]({}, cx);
  assert.equal(localStorage.getItem("kit.office.fold.nook"), "shut");
  assert.deepEqual(rows(), ["ch-nook"], "its ›: folds its cells and #classroom; t2 not put under 沒在頻道的格");
  assert.ok(!H.store["kit.office.view"]?.channel, "and does not open its page");
  H.clicks["kit-office-nav-chev-nook"]({}, cx); assert.deepEqual(rows(), ["ch-nook", "in-nook-t1", "ch-classroom"], "again: open");
  await nav.close?.(cx); localStorage.removeItem("kit.office.fold.nook");
});

test("kit mod 1.185 (#733): a channel lists its cells at work; 3 or more quiet ones (done, idle) fold into 「N 格閒著」, opened per channel", async (M) => {
  fresh(); fakeKit({ api: "1.69" }); const now = Date.now();
  for (const k of ["kit.office.idle.nook", "kit.office.fold.nook"]) localStorage.removeItem(k);
  // q1–q6: addresses no other test has seen at work (the mod remembers that for 5 minutes)
  const st = { q1: "working", q2: "done", q3: "idle", q4: "done", q5: "done", q6: null };
  H.agents = Object.entries(st).map(([address, status]) => ({ address, title: "x", ...(status ? { status } : {}) }));
  const ch = (name, agents) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.69", hasStatus: true, office: { boss: "boss", tab: "t9" }, tasks: M.machines.tasksOf([]),
      pending: M.machines.pendingOf([{ kind: "ask", name: "q1", what: "要不要", tab: "q5", choices: ["好"] }]),
      channels: M.machines.channelsOf([ch("nook", [...Object.keys(st), "root/t3"])]) }] };
  M.common.setShared("kit.office.view", { home: { v: "home" } });
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => { render(nav); return H.ids.filter((x) => /^kit-office-nav-(in|idle)-/.test(x)).map((x) => x.replace("kit-office-nav-", "")); };
  assert.deepEqual(rows(), ["in-nook-q1", "in-nook-q5", "in-nook-q6", "in-nook-root/t3", "idle-nook"], "root's cell with the listed ones (#1118); q1 at work, q5 asked something, q6 no status (a shell left): listed; q2–q4 quiet, one row");
  assert.match(render(nav), /\n\+\n3 格閒著$/, "its row last: a ring with +, N 格閒著");
  H.clicks["kit-office-nav-idle-nook"]({}, cx);
  assert.equal(localStorage.getItem("kit.office.idle.nook"), "open", "kept per channel");
  assert.deepEqual(rows(), ["in-nook-q1", "in-nook-q2", "in-nook-q3", "in-nook-q4", "in-nook-q5", "in-nook-q6", "in-nook-root/t3", "idle-nook"], "open: all in order, then 收起");
  assert.match(render(nav), /\n−\n收起$/);
  H.clicks["kit-office-nav-idle-nook"]({}, cx); assert.equal(rows().length, 5, "收起 folds them again");
  // one that was at work a moment ago stays listed (not the list jumping as it finishes)
  H.agents = H.agents.map((a) => (a.address === "q2" ? { ...a, status: "working" } : a)); rows();
  H.agents = H.agents.map((a) => (a.address === "q2" ? { ...a, status: "done" } : a));
  assert.ok(rows().includes("in-nook-q2") && !rows().includes("idle-nook"), "q2 just finished: listed; 2 quiet left: no fold row");
  await nav.close?.(cx); localStorage.removeItem("kit.office.idle.nook");
});

test("kit mod 1.186 (#733): the office's left column by keyboard: ↑↓ walks every row from the one shown, Enter does its click, Esc lets go", async (M) => {
  fresh(); fakeKit({ api: "1.69" }); const now = Date.now();
  for (const k of ["kit.office.idle.kb", "kit.office.fold.kb"]) localStorage.removeItem(k);
  // k1–k4: never seen at work; quiet from the start, so one 「3 格閒著」 row under k1
  const st = { k1: "working", k2: "done", k3: "idle", k4: "done" };
  H.agents = Object.entries(st).map(([address, status]) => ({ address, title: "x", status }));
  const ch = (name, agents) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.69", hasStatus: true,
    office: { boss: "boss", tab: "t9" }, tasks: M.machines.tasksOf([]), pending: [], channels: M.machines.channelsOf([ch("kb", Object.keys(st))]) }] };
  M.common.setShared("kit.office.view", { home: { v: "home" } });
  const nav = view(M, { role: "office-nav" }); await settle();
  // kit mod 1.196 (#733): 等你 and 任務 have the phone's line icons, not 「等」「任」 (the name's first letter) beside the name
  H.svgs = []; const drawn = render(nav), icons = H.svgs.filter((p) => p.startsWith("mods/kit/icons/")); H.svgs = null;
  assert.deepEqual(icons, ["mods/kit/icons/bell.svg", "mods/kit/icons/cards.svg"]);
  assert.ok(icons.every((p) => existsSync(join(here, "../../herdr-app", p))), "the icons are in the mod");
  assert.doesNotMatch(drawn, /(^|\n)(等|任)\n/, "no letter faces");
  // kit mod 1.197 (#733): the sidebar folded to its rail (44 wide): no 辦公室 title (it was cut to 「辦公」), each row its
  // icon alone with the name in a tooltip, the cells not indented out of the rail; wide again: as before
  H.handlers.on_size_change["kit-office-nav"]({ width: 44, height: 600 }, cx); H.tips = {};
  const railed = render(nav);
  assert.doesNotMatch(railed, /辦公室|等你|任務|格閒著/, "no title, no names on the rail");
  assert.equal(H.tips["kit-office-nav-home"], "等你"); assert.equal(H.tips["kit-office-nav-tasks"], "任務");
  assert.equal(H.tips["kit-office-nav-ch-kb"], "kb", "a channel's name in its tooltip");
  H.handlers.on_size_change["kit-office-nav"]({ width: 268, height: 600 }, cx);
  assert.match(render(nav), /^辦公室\n/, "wide: the title and the names back");
  const key = (k, mods = {}) => H.keyDowns["kit-office-nav"]({ key: k, keystroke: k, modifiers: mods }, cx);
  H.theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const ring = () => { H.colors = {}; render(nav); return Object.keys(H.colors).filter((id) => H.colors[id].border_color === "#accent" && /^kit-office-nav-/.test(id)); };
  render(nav); H.focus = "box"; key("down");
  assert.deepEqual(ring(), [], "the keyboard elsewhere (a terminal, a box): the column takes no key");
  H.focus = "on"; key("down");
  assert.deepEqual(ring(), ["kit-office-nav-home"], "the first ↓: the row shown (等你) gets the ring");
  key("down"); assert.deepEqual(ring(), ["kit-office-nav-tasks"]);
  key("down", { platform: true }); assert.deepEqual(ring(), ["kit-office-nav-tasks"], "⌘↓: not the column's");
  H.scrolledTo = []; for (let i = 0; i < 9 && ring()[0] !== "kit-office-nav-idle-kb"; i++) key("down");
  assert.deepEqual(ring(), ["kit-office-nav-idle-kb"], "↓ reaches 「N 格閒著」"); assert.ok(H.scrolledTo.length && H.scrolledTo.every(Number.isInteger), "each move scrolls its row into view");
  key("enter"); assert.equal(localStorage.getItem("kit.office.idle.kb"), "open", "Enter: its click (opened)");
  render(nav); key("space"); assert.equal(localStorage.getItem("kit.office.idle.kb"), "", "Space too (收起)");
  key("down"); key("down"); key("down"); assert.equal(ring().length, 1, "the last row: ↓ stays");
  key("escape"); assert.deepEqual(ring(), [], "Esc: no ring");
  render(nav); H.clicks["kit-office-nav-ch-kb"]({}, cx); key("down");
  assert.deepEqual(ring(), ["kit-office-nav-ch-kb"], "a row clicked: ↓ starts there");
  key("up"); assert.deepEqual(ring(), ["kit-office-nav-fold-ch"], "↑: the 頻道 head");
  await nav.close?.(cx); localStorage.removeItem("kit.office.idle.kb");
});

test("kit mod 1.165 (#601): a right click on a Claude cell (kit api 1.72) opens its account and model under it; a click runs kit tab claude; a cell kit doesn't list: nothing", async (M) => {
  fresh(); fakeKit({ api: "1.72" }); const now = Date.now();
  H.answer = tabKit(H.answer, (on) => (on ? [] : [{ tab: "t1", agent: "a1", live: true }, { tab: "t2", agent: "a2", live: true }]));
  H.agents = ["t1", "t2"].map((address) => ({ address, title: "x", status: "done" }));
  const claude = M.machines.claudeOf({ claude_accounts: [{ slot: 1, has: true, days: 3 }, { slot: 2, has: true, days: 90 }, { slot: 3, has: false, days: null }], claude_current: 1,
    claude_tabs: { t1: { account: "auto", model: "default" }, "bad id!": { account: "1", model: "opus" }, t8: { account: "7", model: "opus" } } });
  assert.deepEqual(Object.keys(claude.tabs), ["t1"], "a bad tab id or account left out");
  assert.equal(M.machines.claudeOf({ kit: "0.32", api: "1.71" }), null, "an older kit: none");
  const ch = (name, agents) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.72", hasStatus: true, pending: [],
    office: { boss: "boss", tab: "t9" }, tasks: [], channels: M.machines.channelsOf([ch("zeta", ["t1", "t2"])]), claude,
    relaunch: M.machines.relaunchOf([{ address: "t1", what: "模型", by: "patrol", why: "它的子 agent 還在做事" }]) }] };
  const nav = view(M, { role: "office-nav" }); await settle();
  H.rights = {}; render(nav);
  assert.ok(H.rights["kit-office-nav-in-zeta-t1"] && !H.rights["kit-office-nav-in-zeta-t2"], "t1 (a Claude kit lists) takes a right click, t2 not");
  assert.ok(!H.ids.includes("kit-office-claude-t1"), "shut until right-clicked");
  H.rights["kit-office-nav-in-zeta-t1"]({}, cx);
  const text = render(nav);
  assert.ok(text.includes("自動 · 1") && text.includes("2 舊") && text.includes("Sonnet") && text.includes("預設"), "自動 says the office's current one, a slot kept over 80 days 舊");
  assert.ok(text.includes("還沒重開：它的子 agent 還在做事"), "#766: a change still waiting says what it waits for");
  assert.ok(H.clicks["kit-office-claude-account-1"] && H.clicks["kit-office-claude-model-opus"] && H.clicks["kit-office-claude-model-haiku"], "the others take a click");
  assert.ok(!H.clicks["kit-office-claude-account-3"] && !H.clicks["kit-office-claude-account-auto"] && !H.clicks["kit-office-claude-model-default"], "a slot not stored, and the ones in use: no click");
  H.calls = []; H.clicks["kit-office-claude-model-sonnet"]({}, cx); await settle();
  assert.deepEqual(kitCalls("tab").map((c) => c.argv.slice(1)).filter((a) => a[1] === "claude"), [["tab", "claude", "t1", "--model", "sonnet"]]);
  assert.ok(render(nav).includes("換成 Sonnet：這格閒著時重開，接回同一段對話"), "said what it changed to: a model, the same conversation");
  H.rights["kit-office-nav-in-zeta-t1"]({}, cx); render(nav);
  assert.ok(!H.ids.includes("kit-office-claude-t1"), "a right click again folds it");
  await nav.close?.(cx);
});


test("kit mod 1.309 (#1504): the menu of a cell picks Claude or GPT and GPT's model (kit tab use); one kit will not move says why; a cell a GPT is in has the menu too; an older kit: as before", async (M) => {
  fresh(); fakeKit({ api: "1.77" }); const now = Date.now(); let ok = false;
  const base = tabKit(H.answer, (on) => (on ? [] : ["t1", "t2"].map((tab, i) => ({ tab, agent: `a${i + 1}`, live: true }))));
  H.answer = (argv, ...x) => (argv.includes("use") ? (argv.includes("--check") ? (ok ? { code: 0, stdout: "可以換成 Codex\n", stderr: "" } : { code: 1, stdout: "", stderr: "kit: 它的 MCP「m」在沙箱外面跑，不換\n" })
    : { code: 0, stdout: "t1 記住了，停下來就換成 Codex（現在：等它停下來）\n", stderr: "" }) : base(argv, ...x));
  H.agents = ["t1", "t2"].map((address) => ({ address, title: "x", status: "done" }));
  const claude = M.machines.claudeOf({ claude_accounts: [{ slot: 1, has: true, days: 3 }], claude_current: 1, claude_tabs: { t1: { account: "auto", model: "default" } } });
  const j = { gpt_models: [{ id: "gpt-a", name: "GPT-A One" }, { id: "gpt-b", name: "GPT-B Two" }, { id: "--x", name: "no" }],
    swap_tabs: { t2: { gpt: true, model: "gpt-b", want: "codex", want_model: "gpt-b" }, "bad id!": { gpt: true } } };
  const swap = M.machines.swapOf(j);
  assert.deepEqual(swap, { models: [{ id: "gpt-a", name: "GPT-A One" }, { id: "gpt-b", name: "GPT-B Two" }], tabs: { t2: { gpt: true, model: "gpt-b", want: "codex", wantModel: "gpt-b" } } }, "a bad id left out");
  assert.equal(M.machines.swapOf({ claude_tabs: {} }), null, "an older kit: none");
  const ch = { name: "zeta", agents: ["t1", "t2"], repos: [], configured: true, tasks: {}, lead: null };
  const put = (sw) => { H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.77", hasStatus: true, pending: [],
    office: { boss: "boss", tab: "t9" }, tasks: [], channels: M.machines.channelsOf([ch]), claude, swap: sw, relaunch: [] }] }; };
  put(swap);
  let nav = view(M, { role: "office-nav" }); await settle(); render(nav);
  H.calls = []; H.rights["kit-office-nav-in-zeta-t1"]({}, cx); await settle();
  let text = render(nav);
  assert.deepEqual(kitCalls("tab").map((c) => c.argv.slice(1)).filter((x) => x[1] === "use"), [["tab", "use", "t1", "codex", "--check"]], "opened: asked, nothing moved");
  assert.ok(text.includes("不能換 GPT：它的 MCP「m」在沙箱外面跑，不換") && text.includes("Sonnet") && H.clicks["kit-office-claude-llm-codex"], "why; pressed all the same kit is asked again");
  H.rights["kit-office-nav-in-zeta-t1"]({}, cx); ok = true; H.rights["kit-office-nav-in-zeta-t1"]({}, cx); await settle(); render(nav);
  assert.equal(H.tips["kit-office-claude-llm-codex"], "馬上換成 GPT，照交接接著做");
  // (1.320, #1559) pressed before kit said whether it can: taken, and shown as picked at once
  H.rights["kit-office-nav-in-zeta-t1"]({}, cx); render(nav); H.clicks = {};
  H.rights["kit-office-nav-in-zeta-t1"]({}, cx); render(nav);
  H.calls = []; H.clicks["kit-office-claude-llm-codex"]({}, cx); text = render(nav);
  assert.ok(text.includes("正在送出切換要求") && !text.includes("Sonnet") && text.includes("A One"), "GPT shown as picked before kit answers");
  assert.ok(text.indexOf("正在送出切換要求") < text.indexOf("A One"), "said right under the choice, above the models");
  // (1.321) kit still at it: what is in the way, from its status
  put({ ...swap, tabs: { ...swap.tabs, t1: { gpt: false, want: "codex", waitS: 0, wait: "它在等人回答一個問題" } } });
  assert.ok(render(nav).includes("換成 GPT，它在等人回答一個問題"), "why it is not done yet, before kit answers"); put(swap); render(nav);
  assert.ok(H.clicks["kit-office-claude-llm-claude"], "Claude can be pressed while kit is at it: taken back");
  await settle(); H.clicks = {}; text = render(nav);
  assert.ok(!text.includes("Sonnet") && !H.clicks["kit-office-claude-llm-codex"], "still shown as picked while the status trails");
  assert.deepEqual(kitCalls("tab").map((c) => c.argv.slice(1)).filter((x) => x[1] === "use" && !x.includes("--check")), [["tab", "use", "t1", "codex"]]);
  assert.ok(render(nav).includes("記住了，停下來就換成 Codex"), "kit's own words");
  H.rights["kit-office-nav-in-zeta-t2"]({}, cx); await settle(); H.clicks = {}; text = render(nav);
  assert.ok(text.includes("A One") && text.includes("B Two") && !text.includes("Sonnet") && !text.includes("帳號"), "a GPT in the cell: its models, no Claude rows");
  assert.ok(text.includes("你按 Claude，或 GPT 額度快滿時，才換回 Claude。選 Claude 或換模型會停下手上那一步，寫好交接就馬上換；有問題等你回答時，答完才換"), "picked by hand: when it goes back");
  assert.ok(!H.clicks["kit-office-claude-gpt-gpt-b"] && H.clicks["kit-office-claude-llm-claude"], "the one in use takes no click; Claude does");
  H.calls = []; H.clicks["kit-office-claude-gpt-gpt-a"]({}, cx); await settle();
  assert.deepEqual(kitCalls("tab").map((c) => c.argv.slice(1)).filter((x) => x[1] === "use"), [["tab", "use", "t2", "codex", "--model", "gpt-a"]]);
  H.afters.splice(0).forEach((f) => f(cx));
  assert.ok(render(nav).includes("記住了"), "the host still shows GPT-B after five seconds");
  put({ ...swap, tabs: { t2: { ...swap.tabs.t2, wantModel: "gpt-a" } } });
  assert.ok(render(nav).includes("正在換成 GPT-A One。"), "the model pick reached the menu");
  H.calls = []; H.clicks["kit-office-claude-llm-claude"]({}, cx); await settle();
  assert.deepEqual(kitCalls("tab").map((c) => c.argv.slice(1)).filter((x) => x[1] === "use"), [["tab", "use", "t2", "claude"], ["tab", "use", "t2", "codex", "--check"]], "back on Claude: asked at once if GPT can be picked again");
  await nav.close?.(cx);
  for (const [t2, says] of [[{ gpt: true, want: "claude", waitS: 120, wait: "" }, "正在換回 Claude。"],
    [{ gpt: false, want: "codex", waitS: 121, wait: "等它答完這一輪" }, "選了 2 分鐘，還沒換成 GPT。等它答完這一輪"],
    [{ gpt: true, model: "gpt-b", want: "codex", wantModel: "gpt-a" }, "正在換成 GPT-A One。"], [{ gpt: true, model: "gpt-b", want: null, wantModel: "" }, "GPT 先接手，Claude 有額度可能會自己換回"]]) {
    put({ ...swap, tabs: { t2 } }); nav = view(M, { role: "office-nav" }); await settle(); render(nav);
    H.rights["kit-office-nav-in-zeta-t2"]({}, cx); await settle(); assert.ok(render(nav).includes(says), says);
    await nav.close?.(cx);
  }
  put(null); nav = view(M, { role: "office-nav" }); await settle(); render(nav); H.calls = [];
  H.rights["kit-office-nav-in-zeta-t1"]({}, cx); await settle(); text = render(nav);
  assert.ok(text.includes("Sonnet") && !text.includes("GPT") && !kitCalls("tab").some((c) => c.argv.includes("use")), "an older kit: Claude's rows alone");
  await nav.close?.(cx);
});

test("kit mod 1.310 (#1504): root's cell picks Claude or GPT too, on the machine whose kit says it, in root's own words; no account or Claude model there", async (M) => {
  fresh(); fakeKit({ api: "1.77" }); const now = Date.now(), end = new Date(2027, 0, 2, 9, 5).getTime() / 1000;
  const base = H.answer, used = () => H.calls.map((c) => `${c.on ?? "here"} ${(c.argv ?? []).join(" ")}`).filter((x) => x.includes("root/t3") && x.includes(" use "));
  H.answer = (argv, ...x) => (argv.join(" ").includes("tab use") || argv.includes("use") ? { code: 0, stdout: argv.join(" ").includes("--check") ? "可以換成 Codex\n" : "root/t3 選了 gpt-a：等它閒下來就換\n", stderr: "" } : base(argv, ...x));
  H.agents = [{ address: "t1", title: "x", status: "done" }];
  const models = [{ id: "gpt-a", name: "GPT-A One" }, { id: "gpt-b", name: "GPT-B Two" }];
  const of = (x) => M.machines.swapOf({ gpt_models: models, swap_tabs: { "root/t3": { gpt: false, model: null, want: null, want_model: "", root: true, why: "", until: 0, ...x }, "a/b": { gpt: true } } });
  assert.deepEqual(of({ until: end }).tabs, { "root/t3": { gpt: false, model: null, want: null, wantModel: "", root: true, why: "", until: end * 1000 } }, "root/ alone may be in a name");
  const ch = { name: "zeta", agents: ["t1", "root/t3"], repos: [], configured: true, tasks: {}, lead: null };
  const row = (key, machine, x) => ({ key, machine, here: !machine, state: "ok", api: "1.77", hasStatus: true, pending: [], tasks: [], channels: [], relaunch: [], ...x });
  const show = async (x) => {
    H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [row("here", null, { office: { boss: "boss", tab: "t9" }, channels: M.machines.channelsOf([ch]) }), row("home", "home", { swap: of(x) })] };
    const nav = view(M, { role: "office-nav" }); await settle(); render(nav); H.calls = []; H.clicks = {};
    H.rights["kit-office-nav-in-zeta-root/t3"]({}, cx); await settle(); return [nav, render(nav)];
  };
  let [nav, text] = await show({ why: "24 小時到了" });
  assert.ok(text.includes("上次：24 小時到了。選 GPT 後由主機那邊換過去，還沒換會寫在等什麼。GPT 權限較少，會一直用到你選回 Claude。") && !text.includes("Sonnet") && !text.includes("帳號"), text.slice(-400));
  assert.equal(H.tips["kit-office-claude-llm-codex"], "換成 GPT", "root's: no promise of at once");
  H.calls = []; H.clicks["kit-office-claude-llm-codex"]({}, cx); await settle();
  assert.ok(used().length === 1 && used()[0].startsWith("home ") && /tab use root\/t3 codex$/.test(used()[0]), used().join(" | "));
  assert.ok(render(nav).includes("root/t3 選了 gpt-a：等它閒下來就換"), "kit's own words");
  H.afters.splice(0).forEach((f) => f(cx));
  assert.ok(render(nav).includes("root/t3 選了 gpt-a"), "a slow status must not restore the old prompt");
  H.store["kit.machines.v1"].rows[1].swap = of({ want: "codex", wait_s: 121, wait: "在裝東西" });
  assert.ok(render(nav).includes("選了 2 分鐘，還沒換成 GPT。在裝東西") && used().length === 1, "the receipt clears without another switch");
  H.store["kit.machines.v1"].rows[1].swap = of({ gpt: true, want: "codex" });
  render(nav); H.clicks["kit-office-claude-llm-claude"]({}, cx); await settle();
  H.afters.splice(0).forEach((f) => f(cx));
  assert.ok(!render(nav).includes("按 Claude 就換回"), "old timers and slow status must not clear the new receipt");
  H.store["kit.machines.v1"].rows[1].swap = of({ gpt: false });
  assert.ok(render(nav).includes("選 GPT 後"), "a fast switch may skip the intermediate state");
  H.store["kit.machines.v1"].rows[1].swap = of({ gpt: true, want: "codex" });
  assert.ok(render(nav).includes("按 Claude 就換回"), "a receipt never returns after another pick");
  H.clicks["kit-office-claude-llm-claude"]({}, cx); await settle();
  H.afters.splice(0).forEach((f) => f(cx));
  H.afters.splice(0).forEach((f) => f(cx));
  assert.ok(render(nav).includes("按 Claude 就換回"), "a missing update cannot leave the receipt forever");
  await nav.close?.(cx);
  const back = { gpt: true, model: "gpt-a", want: "claude", why: "小卡選的" };
  for (const [x, says] of [
    [back, "正在換回 Claude。"], [{ ...back, wait_s: 0, wait: "等 Claude 有額度" }, "換回 Claude，等 Claude 有額度"],
    [{ ...back, wait_s: 120, wait: "" }, "正在換回 Claude。"], [{ ...back, wait_s: 121 }, "選了 2 分鐘，還沒換回 Claude。"],
    [{ ...back, wait_s: "121", wait: "不可信" }, "正在換回 Claude。"],
    [{ want: "codex", want_model: "gpt-a", why: "小卡選的", wait_s: 8, wait: "底下還有程式在跑" }, "換成 GPT，底下還有程式在跑"],
    [{ want: "codex", want_model: "gpt-a" }, "正在換成 GPT。"],
    [{ gpt: true, model: "gpt-a", want: "codex", want_model: "gpt-b", until: end }, "正在換成 GPT-B Two。"],
    [{ gpt: true, model: "gpt-a", want: "codex", want_model: "gpt-a", until: end }, "GPT 最久用到 1/2 09:05。按 Claude 就換回。"],
    [{ gpt: true, model: "gpt-a", until: end }, "GPT 最久用到 1/2 09:05。GPT 先接手，Claude 有額度就換回"],
    [{ gpt: true, model: "gpt-a" }, "GPT 先接手，Claude 有額度就換回"]]) {
    [nav, text] = await show(x); assert.ok(text.includes(says) && !/小卡選的|不可信/.test(text), `${says} not in ${text.slice(-300)}`); await nav.close?.(cx);
  }
});

test("kit mod 1.208 (#927, kit api 1.76): each member of a card its own Claude model and account, an act its own over it; a click runs kit task set there; kit's refusal and claude_cant said; an older kit: only what is set", async (M) => {
  const { wantOf, wantsOf, memberWant } = M.taskClaude;
  assert.deepEqual([wantOf({ model: "gpt", account: "9" }), wantOf(null), wantOf({ model: "haiku", account: 2 })], [null, null, { model: "haiku", account: "2", by: null }]);
  assert.deepEqual(memberWant(wantsOf([{ who: "dev", model: "opus", account: "3" }, { who: "t1", model: "sonnet", account: null, by: "qa" }, { who: "t2" }]), { tab: "t1", agent: "dev" }),
    { model: "sonnet", account: "3", by: "qa" }, "its tab's part, then its agent's");
  const acc = [{ slot: 1, has: true, days: 1, seven_d: { pct: 62, resets: 1 } }, { slot: 2, has: true, days: 1, seven_d: { pct: 8, resets: 1 } }, { slot: 3, has: false, days: null }];
  const claude = M.machines.claudeOf({ claude_accounts: acc, claude_current: 1, claude_tabs: { t1: { account: "auto", model: "default", on: { model: "opus", account: "1" } }, t3: { account: "auto", model: "haiku", on: null } } });
  assert.deepEqual(claude.tabs, { t1: { account: "auto", model: "default", on: { model: "opus", account: "1" } }, t3: { account: "auto", model: "haiku" } });
  const acts = [{ k: 1, text: "畫", agent: "dev", done: false }, { k: 2, text: "審", agent: "dev", done: false, claude: { model: "haiku", account: "3", by: null }, claude_cant: "這台沒有第 3 份帳號" }, { k: 3, text: "舊", agent: "cx", done: false }];
  const card = { id: 6, title: "一張", state: "doing", goal: "g", acts, members: [{ tab: "t1", agent: "dev", took: true, open: [1, 2] }, { tab: "t2", agent: "cx", open: [3] }], meets: [], thread: [] };
  const show = async (api, extra, setAnswer = { id: 6 }) => {
    fresh(); fakeKit({ api }); const before = H.answer, now = Date.now();
    H.answer = (argv) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
      if (a[0] === "task" && a[1] === "show") return { code: 0, stdout: JSON.stringify({ ...card, ...extra }), stderr: "" };
      if (a[0] === "task" && a[1] === "set") return { code: setAnswer.error ? 1 : 0, stdout: JSON.stringify(setAnswer), stderr: "" };
      return before(argv); };
    H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api, hasStatus: true, pending: [], relaunch: extra.relaunch ?? [],
      tasks: M.machines.tasksOf([{ id: 6, title: "一張", state: "doing", agents: ["dev"], tabs: ["t1"], at: now / 1000 }]), channels: [], claude }] };
    const v = view(M, { role: "office" }); await settle();
    const x = M.machines.taskRows(H.store["kit.machines.v1"].rows).find((y) => y.id === 6);
    M.agents.CARDS_READ.clear(); H.store["kit.office.page"] = "tasks"; render(v); v.part.openTask(x, cx); await settle();
    return v;
  };
  let v = await show("1.76", {}), out = render(v);
  assert.match(out, /Opus · 第 1 份/, "not set: what the cell uses now"); assert.match(out, /Haiku · 第 3 份/, "the act's own"); assert.match(out, /指定的用不了：這台沒有第 3 份帳號/);
  assert.ok(H.ids.includes("kit-task-claude-here#6-m:t1") && !H.ids.includes("kit-task-claude-here#6-m:t2"), "a cell that isn't Claude: no chip");
  assert.ok(H.clicks["kit-task-owner-here#6-1"] && !H.clicks["kit-task-owner-here#6-3"], "an act's owner opens its choices, a Claude cell's only");
  H.clicks["kit-task-claude-here#6-m:t1"]({}, cx); out = render(v);
  assert.match(out, /照這格的/); assert.match(out, /62%/); assert.match(out, /沒有指定，用這格自己的設定/);
  assert.ok(!H.clicks["kit-task-claude-account-3"] && !H.clicks["kit-task-claude-model-own"], "a slot not there, and the one in use: no click");
  H.calls = []; H.clicks["kit-task-claude-model-sonnet"]({}, cx); await settle();
  const sets = () => kitCalls("task").map((c) => c.argv.slice(1)).filter((a) => a[1] === "set");
  assert.deepEqual(sets(), [["task", "set", "6", "claude", "t1", "--model", "sonnet", "--json"]]);
  render(v); H.clicks["kit-task-owner-here#6-2"]({}, cx); render(v); H.calls = []; H.clicks["kit-task-claude-account-own"]({}, cx); await settle();
  assert.deepEqual(sets(), [["task", "set", "6", "claude", "#2", "--account", "auto", "--json"]], "back to its person's");
  await v.close?.(cx);
  v = await show("1.76", { claude: [{ who: "dev", model: "sonnet", account: null, by: "boss" }], relaunch: [{ address: "t1", tool: "claude", what: "任務指定用 sonnet（任務 #6 行動 #1）" }] }, { error: { code: "not_allowed", message: "只有站長能設" } });
  render(v); H.clicks["kit-task-claude-here#6-m:t1"]({}, cx); assert.match(render(v), /boss 設的。等這格停下來就換，現在是 Opus · 第 1 份/);
  H.calls = []; H.clicks["kit-task-claude-model-own"]({}, cx); await settle();
  assert.deepEqual(sets().map((a) => [a[4], a[6]]), [["t1", "default"]], "stops at the first refusal"); assert.match(render(v), /沒換成：只有站長能設/);
  await v.close?.(cx);
  v = await show("1.75", { claude: [{ who: "t1", model: "sonnet", account: "2" }] }); out = render(v);
  assert.match(out, /Sonnet · 第 2 份/); assert.ok(!H.clicks["kit-task-claude-here#6-m:t1"] && !H.clicks["kit-task-owner-here#6-1"], "an older kit: shown, not set");
  await v.close?.(cx);
});


test("kit mod 1.191 (#809): the cells the usage limit stopped and not at work again, on every machine, with why; a click goes there; none: nothing", async (M) => {
  fresh(); const now = Date.now(), base = { claude_current: 1, claude_accounts: [{ slot: 1, has: true, days: 0 }], claude_tabs: {} };
  const claude = (left) => M.machines.claudeOf({ ...base, ...(left ? { claude_left: left } : {}) });
  assert.deepEqual(claude([{ tab: "t1", why: "還沒換帳號：\u0007等巡邏" }, { tab: "bad id!", why: "x" }, { tab: "t3" }, null]).left, [{ tab: "t1", why: "還沒換帳號： 等巡邏" }], "a bad one left out, a control character out");
  assert.deepEqual(claude([{ tab: "t1", why: "還沒換帳號", cut: false }, { tab: "t2", why: "還沒換帳號", cut: true }]).left.map((x) => x.tab), ["t2"], "#932: one still at work left out");
  assert.deepEqual(claude(null).left, [], "an older kit: none");
  const put = (here, home) => { H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.74", hasStatus: true, pending: [], tasks: [], claude: claude(here) },
    { key: "home", machine: "home", here: false, state: "ok", api: "1.74", hasStatus: true, pending: [], tasks: [], claude: claude(home) }] }; };
  H.agents = [{ address: "home/t2", title: "x", status: "done" }];
  put([{ tab: "t1", why: "還沒換帳號：排了，還沒輪到" }], [{ tab: "t2", why: "換了，叫了 1 次，等它接著做" }]);
  fakeKit({ api: "1.74", agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [] } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const out = render(v);
  for (const w of ["額度用完，還沒接著做", "2 格", "排了，還沒輪到", "叫了 1 次，等它接著做"]) assert.ok(out.includes(w), w);
  assert.ok(H.clicks["ag-left-home/t2"] && !H.clicks["ag-left-t1"], "one in Herdr's list takes a click, one that is not doesn't");
  put([], []); H.clicks = {}; assert.ok(!render(view(M, { role: "agents" })).includes("額度用完"), "all at work: nothing");
});

test("kit mod 1.300 (#1362): GPT usage and model pairs belong to this machine even with remote cards, or with no Claude accounts", async (M) => {
  fresh(); fakeKit({ api: "1.76", agents: { kit: "0.3.0", tools: ["codex"], available: {}, agents: [] } });
  const now = Date.now(), local = { logged_in: true, cells: 4, opus: "GPT-6.3 Astra high", sonnet: "GPT-6.2 Sol medium",
    windows: [{ minutes: 10080, pct: 83, resets_at: now + 3600000 }, { minutes: 300, pct: 100, resets_at: now - 60000 }] };
  const row = (codex_account) => ({ state: "ok", hasStatus: true, ...M.machines.readStatus({ kit: "0.33", api: "1.76", tasks: [], codex_account }) });
  const put = (a) => { H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { ...row(a), key: "here", machine: null, here: true, tasksOn: "srv" }, { ...row({ ...local, cells: 17 }), key: "srv", machine: "srv" }] }; };
  put(local);
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const out = render(v);
  assert.match(out, /GPT 帳號/); assert.match(out, /4 格/); assert.match(out, /83%/); assert.doesNotMatch(out, /17 格|100%|撞到/);
  assert.match(out, /Opus → GPT-6.3 Astra high/); assert.match(out, /Sonnet → GPT-6.2 Sol medium/);
  put({ ...local, windows: [{ minutes: 300, pct: 100, resets_at: now + 60000 }] }); assert.match(render(v), /撞到5 小時上限/);
  put({ ...local, logged_in: false }); const off = render(v);
  assert.match(off, /還沒登入/); assert.doesNotMatch(off, /83%/);
  put(undefined); assert.doesNotMatch(render(v), /GPT 帳號/);
});

test("kit mod 1.169 (#601): Claude 帳號 in Agents (kit api 1.74): each account's 5 小時 / 每週, the one in use, a limit, its cells; the context card names the cell's account and shows its numbers", async (M) => {
  fresh(); const now = Date.now(), s = Math.floor(now / 1000);
  const raw = { claude_current: 1, claude_accounts: [
    { slot: 1, has: true, days: 0, name: null, five_h: null, seven_d: { pct: 2, resets: s + 86400 * 3 }, limited: false, seen: s - 600 },
    { slot: 2, has: true, days: 0, name: "two@\u0007example.com", five_h: null, seven_d: { pct: 100, resets: s + 3600 }, limited: true, seen: s - 600 },
    { slot: 3, has: true, days: 0, name: "three@example.com", five_h: { pct: 76.4, resets: s + 1800 }, seven_d: { pct: 99, resets: s + 86400 }, limited: false, seen: s - 600 }],
    claude_tabs: { t1: { account: "auto", model: "default" }, t2: { account: "3", model: "opus" }, t3: { account: "auto", model: "opus" } } };
  const claude = M.machines.claudeOf(raw);
  assert.deepEqual([claude.accounts[1].name, claude.accounts[2].five_h, claude.accounts[0].five_h, claude.accounts[1].limited, claude.accounts[0].seen],
    ["two@example.com", { pct: 76, resets: (s + 1800) * 1000 }, null, true, (s - 600) * 1000], "a control character out, pct whole, seconds to ms");
  assert.deepEqual([...M.context.accountCells(claude)], [[1, 2], [3, 1]], "auto cells count for the office's current");
  assert.deepEqual(M.context.usageLines(M.context.accountUsage(claude.accounts[2]), now).map((x) => x.pct), [76, 99], "as kit usage's windows");
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.74", hasStatus: true, pending: [], tasks: [], claude }] };
  fakeKit({ api: "1.74", agents: { kit: "0.3.0", tools: ["claude"], available: {}, agents: [] } });
  const v = view(M, { role: "agents" }); await settle(); await tick();
  const out = render(v);
  assert.match(out, /Claude 帳號/); assert.match(out, /· 在用第 1 份/); assert.match(out, /第 1 份/); assert.match(out, /在用/);
  assert.match(out, /two@example\.com/); assert.match(out, /撞到每週上限，/); assert.match(out, /76%/); assert.match(out, /99%/); assert.match(out, /—/);
  assert.match(out, /2 格/); assert.match(out, /0 格/); assert.match(out, /10 分鐘前讀的/);
  H.clicks["ag-acc"]({}, cx); assert.ok(!render(v).includes("two@example.com") && localStorage.getItem("kit.agents.acc.fold") === "1", "folds, kept");
  localStorage.removeItem("kit.agents.acc.fold");
  const rows = H.store["kit.machines.v1"].rows;
  H.store["kit.machines.v1"] = { ...H.store["kit.machines.v1"], rows: [{ ...rows[0], claude: M.machines.claudeOf({ ...raw, claude_accounts: raw.claude_accounts.map(({ slot, has, days }) => ({ slot, has, days })) }) }] };
  assert.ok(!render(view(M, { role: "agents" })).includes("Claude 帳號"), "an older kit (1.72, no usage): no section");
  const no2 = raw.claude_accounts.map((a) => (a.slot === 2 ? { ...a, seven_d: null, refused: true } : a));
  H.store["kit.machines.v1"] = { ...H.store["kit.machines.v1"], rows: [{ ...rows[0], claude: M.machines.claudeOf({ ...raw, claude_accounts: no2 }) }] };
  const bad = render(view(M, { role: "agents" }));
  assert.ok(!out.includes("Anthropic 不收")); assert.match(bad, /Anthropic 不收這個帳號：看訂閱或付款/); assert.ok(!bad.includes("撞到"), "refused is no limit");
  H.store["kit.machines.v1"] = { ...H.store["kit.machines.v1"], rows };
  // the context card of t2 (account 3) and t1 (auto: the office's current, 1)
  fakeKit({ api: "1.74" });
  const plain = H.answer;
  H.answer = (argv, on) => {
    const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] !== "context") return plain(argv, on);
    const d = { tool: "claude", used: 1000, window: 400000, pct: 1, source: "statusline", model: "m" };
    return { code: 0, stdout: JSON.stringify(a.includes("--detail") ? { ...d, categories: [], groups: [], commands: [] } : d), stderr: "" };
  };
  const card = (term) => view(M, { role: "context", target: { key: `|/x|${term}`, pane: "p1", term, machine: null, cwd: "/x", tool: "claude", title: "Claude Code" } });
  const c2 = card("t2"); await settle(); await tick();
  const o2 = render(c2);
  assert.match(o2, /· 第 3 份/); assert.match(o2, /three@example\.com/); assert.match(o2, /這格指定用它/); assert.match(o2, /5 小時：用了 76%/); assert.match(o2, /每週：用了 99%/);
  const c1 = card("t1"); await settle(); await tick();
  const o1 = render(c1);
  assert.match(o1, /· 第 1 份/); assert.match(o1, /跟著辦公室在用的那份（自動）/); assert.match(o1, /每週：用了 2%/); assert.ok(!o1.includes("5 小時："), "a window not read: no line");
  const c9 = card("t9"); await settle(); await tick();
  assert.ok(!render(c9).includes("· 第 "), "a cell kit doesn't list: as before");
  // 1.213 (#961): seen from another computer: a far pane's terminal is box/t2; Agents shows the cards' machine's accounts
  const own = M.machines.claudeOf({ ...raw, claude_current: 2, claude_tabs: {} });
  H.store["kit.machines.v1"] = { ...H.store["kit.machines.v1"], rows: [{ ...rows[0], claude: own, tasksOn: "box" }, { ...rows[0], key: "m:box", here: false, machine: "box" }] };
  const far = view(M, { role: "context", target: { key: "box|/x|box/t2", pane: "p1", term: "box/t2", machine: "box", cwd: "/x", tool: "claude", title: "Claude Code" } }); await settle(); await tick();
  assert.match(render(far), /· 第 3 份/); assert.match(render(far), /每週：用了 99%/);
  assert.match(render(view(M, { role: "agents" })), /· 在用第 1 份/, "box's, not this computer's (2)");
  H.store["kit.machines.v1"] = { ...H.store["kit.machines.v1"], rows: [{ ...rows[0], claude: own, tasksOn: "box" }, { key: "m:box", machine: "box", state: "down" }] };
  assert.match(render(view(M, { role: "agents" })), /· 在用第 2 份/, "box not read: this computer's");
});
test("kit mod 1.162 (#599): the left column in kit's order (kit api 1.71: channels as listed, members by each one's order); a drop runs kit channel order; an older kit: by name, nothing dragged", async (M) => {
  fresh(); fakeKit({ api: "1.71" }); const now = Date.now();
  H.answer = tabKit(H.answer, (on) => (on ? [] : [{ tab: "t1", agent: "a1", live: true }, { tab: "t2", agent: "a2", live: true }, { tab: "t3", agent: "a3", live: true }]));
  H.agents = ["t1", "t2", "t3"].map((address) => ({ address, title: "x", status: "done" }));
  const ch = (name, agents, order) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null, ...(order ? { order } : {}) });
  const rowsOf = (api) => [{ key: "here", machine: null, here: true, state: "ok", api, hasStatus: true, pending: [], office: { boss: "boss", tab: "t9" }, tasks: [],
    channels: M.machines.channelsOf([ch("zeta", ["t1", "t2"], ["a2"]), ch("alpha", ["t3"])]) }];
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: rowsOf("1.71") };
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => { H.ids = []; H.drags = []; H.dropKeys = []; H.dropOn = []; render(nav); return H.ids.filter((x) => /^kit-office-nav-(ch|in|end)-/.test(x)).map((x) => x.replace("kit-office-nav-", "")); };
  assert.deepEqual(rows(), ["ch-zeta", "in-zeta-t2", "in-zeta-t1", "end-kit-order-mem-zeta", "ch-alpha", "in-alpha-t3", "end-kit-order-top"],
    "#zeta first as kit lists it, a2 (t2) first by its order, t1 after; an end slot under a list of two or more");
  const drag = (it) => H.drags.map((d) => d[1]).find((p) => String(p).includes(`"it":"${it}"`));
  assert.ok(drag("alpha") && drag("a1"), "channels and members draggable");
  assert.ok(H.drags.find((d) => d[1] === drag("a1"))[3].split("\n").includes("kit-order-top"), "a member refuses the channels' list");
  const top = H.dropOn.filter((d) => d.key === "kit-order-top");
  H.calls = []; top[0].fn({ payload: drag("alpha"), label: "#alpha", source: "herdr" }, cx); top.at(-1).fn({ payload: drag("zeta"), label: "#zeta", source: "herdr" }, cx);
  H.dropOn.find((d) => d.key === "kit-order-mem-zeta").fn({ payload: drag("a1"), label: "a1", source: "herdr" }, cx);
  H.dropOn.find((d) => d.key === "kit-order-mem-zeta").fn({ payload: drag("alpha"), label: "#alpha", source: "herdr" }, cx);   // another list's: nothing
  await settle();
  // (each drop on the list as drawn then, zeta alpha; #1045: a1 is not in kit's order yet, so all of #zeta's rows are sent)
  assert.deepEqual(kitCalls("channel").map((c) => c.argv.slice(1)), [["channel", "order", "alpha", "--before", "zeta"], ["channel", "order", "zeta"],
    ["channel", "order", "zeta", "--member", "a2"], ["channel", "order", "zeta", "--member", "a1", "--before", "a2"]]);
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: rowsOf("1.69") };
  rows(); skew += 61000;   // #1045: a list just dropped is drawn so until kit's order changes, a minute at most
  assert.deepEqual(rows(), ["ch-alpha", "in-alpha-t3", "ch-zeta", "in-zeta-t2", "in-zeta-t1"], "an older kit: by name, no end slots");
  assert.ok(!H.drags.some((d) => String(d[1]).startsWith("kit-office-order:")), "nothing dragged");
  // 1.218: a card on a channel kit doesn't list (an old name): drawn, never named to kit, which would refuse the whole drop
  H.store["kit.machines.v1"].rows = [{ ...rowsOf("1.71")[0], tasks: M.machines.tasksOf([{ id: 5, title: "x", channel: "old", state: "doing", agents: [], tabs: [], since: now, at: now, private: false }]) }];
  assert.ok(rows().includes("ch-old"), "the card's channel drawn");
  H.calls = []; H.dropOn.filter((d) => d.key === "kit-order-top")[0].fn({ payload: drag("alpha"), label: "#alpha", source: "herdr" }, cx); await settle();
  assert.deepEqual(kitCalls("channel").map((c) => c.argv.slice(1)), [["channel", "order", "alpha", "--before", "zeta"]], "one move, the channel kit doesn't know left out");
  await nav.close?.(cx);
});

test("kit mod 1.219 (#1064): Herdr opened again: the left column folded and scrolled as it was, the box's unsent words back", async (M) => {
  M.common.TABS.clear(); fresh(); fakeKit({ api: "1.71" }); const now = Date.now();
  H.agents = [{ address: "t1", title: "x", status: "done" }];
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.71", hasStatus: true, pending: [], office: null, tasks: [],
    channels: M.machines.channelsOf([{ name: "zeta", agents: ["t1"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  for (const k of ["kit.nav.fold", "kit.nav.y", "kit.office.say"]) localStorage.removeItem(k);
  const set = [], scroll = globalThis.__stubs.ScrollHandle.new;
  globalThis.__stubs.ScrollHandle.new = () => ({ ...scroll(), set_offset: (o) => set.push(o) });
  const every = (ms) => timers.filter((f) => f.ms === ms).forEach((f) => f(cx));
  try {
    let nav = view(M, { role: "office-nav" }), w = view(M, { role: "office" }); await settle();
    render(nav); H.clicks["kit-office-nav-fold-ch"]({}, cx);
    H.scroll = { y: 120, content: 900, view: 400 }; every(500);
    render(w); w.part.say.set_value("打到一半"); every(400);
    // quit, opened again: the rows come a moment later
    timers.length = 0; H.scroll = { y: 0, content: 400, view: 400 };
    nav = view(M, { role: "office-nav" }); w = view(M, { role: "office" }); await settle();
    assert.ok(render(nav).includes("▸"), "still folded");
    assert.equal(w.part.say.value(), "打到一半");
    every(500); assert.deepEqual(set, [], "not enough rows yet");
    H.scroll.content = 900; every(500); every(500);
    assert.deepEqual(set, [{ y: 120 }], "back once");
    H.clicks["kit-office-nav-fold-ch"]({}, cx); assert.equal(localStorage.getItem("kit.nav.fold"), JSON.stringify({ ch: false, loose: false }));
  } finally { globalThis.__stubs.ScrollHandle.new = scroll; H.scroll = null; for (const k of ["kit.nav.fold", "kit.nav.y", "kit.office.say"]) localStorage.removeItem(k); }
});

test("kit mod 1.217 (#1045): two cells of one role are dragged apart, a row takes the place of the one it's dropped on, N 格閒著 folded or not, and shows there before kit answers", async (M) => {
  // the list as dropped, and what kit is told
  assert.deepEqual(M.office.dropped(["a", "b", "c"], "a", "b"), ["b", "a", "c"], "down onto the next: after it");
  assert.deepEqual(M.office.dropped(["a", "b", "c"], "c", "a"), ["c", "a", "b"], "up: before it");
  assert.deepEqual(M.office.dropped(["a", "b", "c"], "a", ""), ["b", "c", "a"], "the slot under them: last");
  assert.equal(M.office.dropped(["a", "b"], "a", "a"), null); assert.equal(M.office.dropped(["a", "b"], "b", ""), null);
  assert.deepEqual(M.office.orderSteps(["b", "a", "c"], "a", "x", ["c", "b", "a"]), [["channel", "order", "x", "--member", "a", "--before", "c"]], "kit lists them all: one move");
  M.common.ROLES_READ.clear(); M.common.TABS.clear(); fresh(); fakeKit({ api: "1.71" }); const now = Date.now();
  H.answer = tabKit(H.answer, (on) => (on ? [] : [{ tab: "t1", agent: "ci", live: true }, { tab: "t2", agent: "gpu", live: true }, { tab: "t3", agent: "ci", live: true }, { tab: "t4", agent: "rev", live: true }, { tab: "t5", agent: "air", live: true }]));
  H.agents = ["t1", "t2", "t3", "t4", "t5"].map((address) => ({ address, title: "x", status: address === "t1" || address === "t3" ? "working" : "done" }));
  // kit's own channel order (rs chan.rs order_cmd): the listed, then agents= not listed; the one moved before the other
  const agents = ["t4", "t2"], put = (order) => { H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.71", hasStatus: true, pending: [], office: { boss: "boss", tab: "t9" }, tasks: [],
    channels: M.machines.channelsOf([{ name: "infra", agents, repos: [], configured: true, tasks: {}, lead: null, ...(order ? { order } : {}) }]) }] }; };
  const kitOrder = (v, argv) => { const [it, b] = [argv[argv.indexOf("--member") + 1], argv.includes("--before") ? argv.at(-1) : null];
    const l = [...v, ...agents.filter((a) => !v.includes(a))].filter((x) => x !== it); if (b && !l.includes(b)) l.push(b); l.splice(b ? l.indexOf(b) : l.length, 0, it); return l; };
  put(null); M.common.setShared("kit.agents.data.v1", { agents: ["ci", "gpu", "rev", "air"].map((name) => ({ name, channels: ["infra"] })) });
  localStorage.setItem("kit.office.idle.infra", "open");
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => { H.ids = []; H.drags = []; H.dropKeys = []; H.dropOn = []; render(nav); return H.ids.filter((x) => /^kit-office-nav-in-/.test(x)).map((x) => x.replace("kit-office-nav-in-infra-", "")); };
  assert.deepEqual(rows(), ["t4", "t2", "t1", "t3", "t5"], "kit's member list, then by address");
  // the drops of a list: one a row in order, then the end slot; dropped, sent, kit's order applied and read again
  let order = [];
  const drop = async (it, at) => {
    const pay = H.drags.map((d) => d[1]).find((p) => String(p).includes(`"it":"${it}"`)); assert.ok(pay, `${it} can be dragged`);
    H.calls = []; H.dropOn.filter((d) => d.key === "kit-order-mem-infra")[at].fn({ payload: pay, label: it, source: "herdr" }, cx);
    const shown = rows(); await settle();
    const sent = kitCalls("channel").filter((c) => c.argv[2] === "order").map((c) => c.argv.slice(1)); for (const a of sent) order = kitOrder(order, a);
    rows(); put(order); const after = rows();
    assert.deepEqual(after, shown, "kit's order, read again, is the one shown at the drop");
    return [shown, sent.length];
  };
  assert.deepEqual(await drop("t1", 3), [["t4", "t2", "t3", "t1", "t5"], 5], "one CI onto the other: after it; all five told, none was listed");
  assert.deepEqual(await drop("rev", 1), [["t2", "t4", "t3", "t1", "t5"], 1], "down onto the next row, its address in agents= too: one move, and it stays");
  assert.deepEqual(await drop("rev", 5), [["t2", "t3", "t1", "t5", "t4"], 1], "the slot under them: last");
  localStorage.removeItem("kit.office.idle.infra"); skew += 600000;
  assert.deepEqual(rows(), ["t3", "t1"], "the quiet three folded");
  assert.deepEqual(await drop("t1", 0), [["t1", "t3"], 1], "still dragged");
  assert.deepEqual(order.filter((x) => ["gpu", "t1", "t3", "air", "rev"].includes(x)), ["gpu", "t1", "t3", "air", "rev"], "the folded ones where they were");
  await nav.close?.(cx); M.common.setShared("kit.agents.data.v1", null); M.common.TABS.clear(); M.common.ROLES_READ.clear();
});

test("kit mod 1.160 (#570 行動 115, jay: researcher under #classroom and #library read as two): each cell and role once in the left column", async (M) => {
  // kit tab list is read again only after 10 minutes for the same tabs (t1-t3: the tests before used them too)
  M.common.ROLES_READ.clear(); M.common.TABS.clear(); fresh(); fakeKit({ api: "1.69" }); const now = Date.now();
  for (const k of ["kit.office.sub.kids"]) localStorage.setItem(k, "open");
  H.answer = tabKit(H.answer, (on) => (on ? [] : [{ tab: "t1", agent: "researcher", live: true }, { tab: "t2", agent: "reviewer", live: true }, { tab: "t3", agent: "reviewer", live: true }]));
  H.agents = ["t1", "t2", "t3"].map((address) => ({ address, title: "x", status: "done" }));
  const ch = (name, agents, parent) => ({ name, agents, repos: [], configured: true, tasks: {}, lead: null, ...(parent ? { parent } : {}) });
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.69", hasStatus: true, pending: [], office: { boss: "boss", tab: "t9" }, tasks: [],
      channels: M.machines.channelsOf([ch("alpha", ["t1", "t3"]), ch("beta", ["t1", "t2"]), ch("infra", []), ch("home", []), ch("kids", [], "home")]) }] };
  // researcher (open, in both siblings, its file says beta first); reviewer (two cells, its file says infra first, neither in it);
  // scout (not open, two siblings); tutor (not open, parent and child, the child first)
  M.common.setShared("kit.agents.data.v1", { agents: [{ name: "researcher", channels: ["beta", "alpha"] }, { name: "reviewer", channels: ["infra", "alpha", "beta"] },
    { name: "scout", channels: ["beta", "alpha"] }, { name: "tutor", channels: ["kids", "home"] }] });
  const nav = view(M, { role: "office-nav" }); await settle();
  render(nav); const rows = H.ids.filter((x) => /^kit-office-nav-(in|tpl)-/.test(x)).map((x) => x.replace("kit-office-nav-", ""));
  assert.deepEqual(rows, ["in-alpha-t3", "in-beta-t1", "in-beta-t2", "tpl-beta-scout", "tpl-kids-tutor"],
    "an open cell under its role's first channel it's in (t1 beta), else the first it's in (t3 alpha, t2 beta: not #infra they aren't in); a role not open under its first channel only");
  await nav.close?.(cx); localStorage.removeItem("kit.office.sub.kids"); M.common.setShared("kit.agents.data.v1", null);
});

test("kit mod 1.246 (#1184): a cell whose role this computer's list lacks: the list read again at once, not again for 10 minutes; still lacking, the tab's name, not the code, and the reason on hover; once there, its title under its channel", async (M) => {
  fresh(); H.props = {};
  const role = (name, title, channels) => ({ name, title, channels, path: `/k/${name}.md` });
  const old = { kit: "0.3.0", tools: ["claude"], available: {}, agents: [role("ci", "測試", ["herdr"])] };
  fakeKit({ agents: old });
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.76", title: "", text: "", busy: false, started: Date.now(), at: Date.now() } };
  M.common.setShared("kit.agents.data.v1", { ...old, at: Date.now() }); H.store["kit.agents.load"] = null;
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.76", hasStatus: true, pending: [], office: null, tasks: [],
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["t99"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  H.agents = [{ address: "srv/t4", tab: "b4", title: "exam plan", status: "working" }]; H.terminals = [{ address: "srv/t4", cwd: "/p", labels: { "kit.role": "new-role" } }];
  H.panes = [{ id: "p4", terminal: "srv/t4", tab: "b4" }]; H.spaces = [{ id: "srv/s1", name: "主機", machine: "srv", tabs: [{ id: "b4", name: "音樂老師", named: true }] }];
  M.common.TABS.set("srv", [{ tab: "t4", agent: "new-role", live: true }]);
  view(M, { role: "agents-toggle" }); await settle();
  const n0 = kitCalls("agents").length;
  await tick(); await settle();
  assert.equal(kitCalls("agents").length, n0 + 1, "read again at once, the list a moment old");
  for (let i = 0; i < 3; i++) { await tick(); await settle(); }
  assert.equal(kitCalls("agents").length, n0 + 1, "still not there: not on every tick");
  const nav = view(M, { role: "office-nav" }); await settle();
  let out = render(nav);
  assert.match(out, /沒在頻道的格/); assert.match(out, /音樂老師/); assert.doesNotMatch(out, /new-role/, "never the code");
  assert.match(H.tips["kit-office-nav-loose-srv/t4"] ?? "", /這台的角色檔還沒更新：沒有「new-role」/);
  const { roleNames } = M.names ?? {}, one = (defs) => roleNames({ "srv/t4": "音樂老師" }, () => "new-role", defs).shown["srv/t4"];
  assert.deepEqual([one(old.agents), one(null), one([{ name: "new-role" }])], ["音樂老師", "new-role", "new-role"], "the other pages' names as well; the list not read yet, or no title: the role");
  // ten minutes on, its file is here: asked again, then its title under its channel, no reason
  fakeKit({ agents: { ...old, agents: [...old.agents, role("new-role", "老師", ["herdr"])] } });
  const real = Date.now; Date.now = () => real() + 601000;
  try { await tick(); await settle(); } finally { Date.now = real; }
  assert.equal(kitCalls("agents").length, n0 + 2, "again after ten minutes");
  out = render(nav);
  assert.ok(H.clicks["kit-office-nav-in-herdr-srv/t4"], "under its channel"); assert.match(out, /srv\/t4\n老師\n/);
  assert.doesNotMatch(out, /沒在頻道的格/); assert.equal(H.tips["kit-office-nav-in-herdr-srv/t4"], undefined);
  M.common.TABS.delete("srv");
});
test("kit mod 1.280 (#1280): a role only the channels' machine has yet: asked there, the cell under its channel with its title and its own logo; the machine not answering, as before; the file here since, this computer's", async (M) => {
  fresh(); H.props = {};
  const role = (name, title, channels) => ({ name, title, channels, path: `/k/${name}.md` });
  const here = { kit: "0.3.0", tools: ["claude"], available: {}, agents: [role("ci", "測試", ["herdr"])] };
  let there = null;
  fakeKit({ agents: here });
  const local = H.answer;
  H.answer = (argv) => (argv.includes("agents") && argv[0] === "sh" ? (there ? { code: 0, stdout: JSON.stringify(there), stderr: "" } : { code: 1, stdout: "", stderr: "not allowed" }) : local(argv));   // (sh: another machine's)
  H.store["kit.api.v1"] = { "": { ok: true, kind: "ok", api: "1.76", title: "", text: "", busy: false, started: Date.now(), at: Date.now() } };
  M.common.setShared("kit.agents.data.v1", { ...here, at: Date.now() }); H.store["kit.agents.load"] = null;
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "srv", machine: "srv", here: false, state: "ok", api: "1.76", hasStatus: true, pending: [], office: null, tasks: [],
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["t99"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  H.agents = [{ address: "srv/t4", tab: "b4", title: "exam plan", status: "working" }];
  H.terminals = [{ address: "srv/t4", cwd: "/p", labels: { "kit.role": "away-role", "herdr.icon": "data/kit/bots/v2/bear-mint.icon.svg" } }];
  H.panes = [{ id: "p4", terminal: "srv/t4", tab: "b4" }]; H.spaces = [{ id: "srv/s1", name: "主機", machine: "srv", tabs: [{ id: "b4", name: "分頁名", named: true }] }];
  M.common.TABS.set("srv", [{ tab: "t4", agent: "away-role", live: true }]);
  view(M, { role: "agents-toggle" }); await settle(); await tick(); await settle();
  const nav = view(M, { role: "office-nav" }); await settle();
  assert.match(render(nav), /沒在頻道的格/, "that machine doesn't answer: as before");
  there = { ...here, agents: [role("away-role", "老師", ["herdr"]), role("other", "別的", ["herdr"])] };
  const real = Date.now, at = (min, f) => { Date.now = () => real() + min * 60000; const m = H.store["kit.machines.v1"]; H.store["kit.machines.v1"] = { ...m, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now() }; return f().finally(() => { Date.now = real; }); };
  await at(11, async () => { await tick(); await settle(); });
  let out = render(nav);
  assert.ok(H.clicks["kit-office-nav-in-herdr-srv/t4"], "under its channel"); assert.match(out, /srv\/t4\n老師\n/); assert.doesNotMatch(out, /沒在頻道的格|別的/);
  assert.deepEqual(M.common.shared("kit.agents.data.v1").away, [{ name: "away-role", title: "老師", channels: ["herdr"], bot: { animal: "bear", color: "mint" } }]);
  // here at last: this computer's own, nothing kept from there
  fakeKit({ agents: { ...here, agents: [...here.agents, role("away-role", "新老師", ["herdr"])] } });
  await at(22, async () => { await tick(); await settle(); });
  assert.match(render(nav), /srv\/t4\n新老師\n/); assert.equal(M.common.shared("kit.agents.data.v1").away, undefined);
  M.common.TABS.delete("srv");
});
test("kit mod 1.247 (#1159): a channel's cells of different roles with one title are one row, the busiest's status on it, opened to each; two cells of one role stay two", async (M) => {
  fresh(); H.props = {};
  const role = (name, title) => ({ name, title, channels: ["nook"], path: `/k/${name}.md` });
  M.common.setShared("kit.agents.data.v1", { at: Date.now(), agents: [role("nat-chat", "Nat"), role("nat", "Nat"), role("ci", "CI")] });
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), pendAt: Date.now(), pendHereAt: Date.now(), rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.76", hasStatus: true, pending: [], office: null, tasks: [],
    channels: M.machines.channelsOf([{ name: "nook", agents: ["t99"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  const c = (address, name, status) => ({ address, tab: `b-${address}`, name, status });
  const cs = [c("t1", "Nat（對話）", "working"), c("t5", "Nat", "idle"), c("t6", "CI", "idle"), c("t7", "CI", "idle")];
  H.agents = cs.map((x) => ({ address: x.address, tab: x.tab, program: "claude", status: x.status })); H.terminals = cs.map((x) => ({ address: x.address, cwd: "/p", labels: {} }));
  H.panes = cs.map((x) => ({ id: `p-${x.address}`, terminal: x.address, tab: x.tab })); H.spaces = [{ id: "s1", name: "x", tabs: cs.map((x) => ({ id: x.tab, name: x.name, named: true })) }];
  const roles = { t1: "nat-chat", t5: "nat", t6: "ci", t7: "ci" };
  M.common.TABS.set("", cs.map((x) => ({ tab: x.address, agent: roles[x.address], live: true })));
  const nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => [...new Set(H.ids.filter((x) => /^kit-office-nav-(in|same|tpl)-/.test(x)).map((x) => x.replace("kit-office-nav-", "")))];
  let out = render(nav);
  assert.deepEqual(rows(), ["same-nook-nat", "in-nook-t6", "in-nook-t7"], "one Nat, in the place of the shorter role's cell; two CI");
  assert.match(out, /2 格 ›\nNat\n/); assert.doesNotMatch(out, /對話/);
  H.clicks["kit-office-nav-same-nook-nat"]({}, cx); out = render(nav);
  assert.deepEqual(rows(), ["same-nook-nat", "in-nook-t5", "in-nook-t1", "in-nook-t6", "in-nook-t7"], "pressed: each under it");
  assert.match(out, /2 格 ⌄/); assert.match(out, /t1\nNat（對話）/);
  H.runs = []; H.clicks["kit-office-nav-in-nook-t1"]({}, cx); assert.deepEqual(H.runs, [["pane.focus", { terminal: "t1" }]]);
  H.clicks["kit-office-nav-same-nook-nat"]({}, cx); render(nav); assert.equal(rows().length, 3, "folded again");
  // one of the two not open: still one row, not a 沒開 of the same name beside it
  const all = H.agents; H.agents = all.filter((a) => a.address !== "t1").map((a) => (a.address === "t5" ? { ...a, status: "working" } : a)); M.common.TABS.set("", M.common.TABS.get("").filter((x) => x.tab !== "t1")); out = render(nav);
  assert.deepEqual(rows(), ["same-nook-nat", "in-nook-t6", "in-nook-t7"]); assert.match(out, /1 格 ›\nNat\n/); assert.doesNotMatch(out, /沒開/);
  H.agents = all;
  const shown = M.names.roleNames({ t1: "x", t5: "y", t6: "z", t7: "w" }, (a) => roles[a], M.common.shared("kit.agents.data.v1").agents).shown;
  assert.deepEqual(shown, { t1: "Nat", t5: "Nat", t6: "CI（t6）", t7: "CI（t7）" }, "elsewhere too: one name; two of one role by address");
  M.common.TABS.delete(""); H.store["kit.agents.data.v1"] = null;
});
test("kit mod 1.216 (#1036): the left column as the phone's list: a cell named by its role's title, kit's member list then by address; a role this computer can't read from the cell's kit.role label, none 沒開 while one is unknown", async (M) => {
  M.common.ROLES_READ.clear(); M.common.TABS.clear(); fresh(); fakeKit({ api: "1.71" }); const now = Date.now();
  // win: kit tab list refused there (it may only be watched and sent words)
  H.answer = tabKit(H.answer, (on) => (on === "win" ? null : on ? [{ tab: "t1h", agent: "reviewer", live: true }] : [{ tab: "t12", agent: "arch", live: true }, { tab: "t3", agent: "scout", live: true }, { tab: "t8", agent: "design", live: true }]));
  const plain = H.answer; H.answer = (argv, on) => (on === "win" && argv.join(" ").includes("tab list") ? { code: 1, stdout: "", stderr: "denied" } : plain(argv, on));
  H.agents = ["t12", "t3", "win/t18", "srv/t1h", "t8"].map((address) => ({ address, title: "old notice", status: "working" }));
  H.terminals = H.agents.map((a) => ({ address: a.address, cwd: "/p", labels: {} }));
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [
    { key: "here", machine: null, here: true, state: "ok", api: "1.71", hasStatus: true, pending: [], office: { boss: "boss", tab: "t9" }, tasks: [],
      channels: M.machines.channelsOf([{ name: "alpha", agents: ["win/t18", "srv/t1h", "t8"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  M.common.setShared("kit.agents.data.v1", { agents: [{ name: "design", title: "設計", channels: ["alpha"] }, { name: "winner", title: "Windows 版", channels: ["alpha"] }, { name: "scout", title: "情報員", channels: ["alpha"] },
    { name: "arch", channels: ["alpha"] }, { name: "reviewer", title: "審查", channels: ["alpha"] }, { name: "absent", title: "沒來的", channels: ["alpha"] }] });
  let nav = view(M, { role: "office-nav" }); await settle();
  const rows = () => H.ids.filter((x) => /^kit-office-nav-(in|tpl)-/.test(x)).map((x) => x.replace("kit-office-nav-", ""));
  let out = render(nav);
  assert.deepEqual(rows(), ["in-alpha-win/t18", "in-alpha-srv/t1h", "in-alpha-t8", "in-alpha-t3", "in-alpha-t12"], "kit's member list, then t3 before t12; win/t18's role unknown: no 沒開 row (it may be it)");
  assert.match(out, /設計/); assert.match(out, /\narch(\n|$)/, "no title: its code name"); assert.doesNotMatch(out, /\ndesign\n|沒開/);
  await nav.close?.(cx);
  H.terminals.find((x) => x.address === "win/t18").labels = { "kit.role": "winner" };
  nav = view(M, { role: "office-nav" }); await settle(); out = render(nav);
  assert.deepEqual(rows().slice(-2), ["in-alpha-t12", "tpl-alpha-absent"], "its label says winner: that row is it, only the one with no cell is 沒開");
  assert.match(out, /Windows 版/); assert.doesNotMatch(out, /old notice/);
  await nav.close?.(cx); M.common.setShared("kit.agents.data.v1", null); M.common.TABS.clear(); M.common.ROLES_READ.clear();
});

test("kit mod 1.220 (#1064): Herdr opened again: until each machine's kit is read, the left column names its cells by the roles last read; none opened again, none 沒開 by them", async (M) => {
  M.common.ROLES_READ.clear(); M.common.TABS.clear(); localStorage.removeItem("kit.nav.roles"); fresh(); fakeKit({ api: "1.71" }); const now = Date.now();
  const plain = tabKit(H.answer, (on) => [on ? { tab: "t4c", agent: "ci", live: true } : { tab: "t8", agent: "design", live: true }]);
  let quiet = false;   // just opened, no machine's kit has answered yet
  H.answer = (argv, on) => ((quiet || on === "win") && argv.join(" ").includes("tab list") ? { code: 1, stdout: "", stderr: "not yet" } : plain(argv, on));
  H.agents = ["t8", "srv/t4c", "win/t18"].map((address) => ({ address, title: `title of ${address}`, status: "working" }));
  const terms = H.agents.map((a) => ({ address: a.address, cwd: "/p", labels: a.address === "win/t18" ? { "kit.role": "winner" } : {} }));
  H.terminals = terms;
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.71", hasStatus: true, pending: [], office: null, tasks: [],
    channels: M.machines.channelsOf([{ name: "alpha", agents: ["t8"], repos: [], configured: true, tasks: {}, lead: null }]) }] };
  M.common.setShared("kit.agents.data.v1", { agents: [["design", "設計"], ["ci", "測試員"], ["winner", "Windows 版"]].map(([name, title]) => ({ name, title, channels: ["alpha"] })) });
  const rows = () => H.ids.filter((x) => /^kit-office-nav-(in|tpl|loose)-/.test(x)).map((x) => x.replace("kit-office-nav-", ""));
  let nav = view(M, { role: "office-nav" }); await settle(); let out = render(nav);
  const all = ["in-alpha-t8", "in-alpha-srv/t4c", "in-alpha-win/t18"];
  assert.deepEqual(rows(), all); await nav.close?.(cx);
  // quit, opened again: no kit has answered, win is not connected yet (its terminals not listed)
  quiet = true; M.common.ROLES_READ.clear(); M.common.TABS.clear(); H.terminals = terms.filter((x) => x.address !== "win/t18"); H.calls = [];
  nav = view(M, { role: "office-nav" }); await settle(); out = render(nav);
  assert.deepEqual(rows(), all, "the same rows under the same channel");
  for (const x of ["設計", "測試員", "Windows 版"]) assert.ok(out.includes(x), x);
  assert.doesNotMatch(out, /title of/);
  await nav.close?.(cx); localStorage.removeItem("kit.nav.roles"); M.common.setShared("kit.agents.data.v1", null); M.common.ROLES_READ.clear();
});

test("kit mod 1.131 (#273 行動 9): a minute of a window with 10 agents (4 on another machine), 辦公室首頁 and its column: calls into Herdr per second, per copy", async (M) => {
  const r = await costSim(M, { log: Boolean(process.env.KIT_COSTS) });
  const line = (k) => `${k}: ${r[k].calls}/s (${r[k].renders} draws/s)`;
  console.log(`      ${Object.keys(r).filter((k) => k !== "lead").map(line).join("\n      ")}\n      lead: ${r.lead}`);
  // before 1.131 (the same minute): the lead 40.8, a header here 17.6, one on win-build 16.5, 首頁 34.3, the column 10.4
  assert.equal(r.lead, "p7", "the first header made leads (win-build/t7: the one measured)");
  assert.ok(r["header win-build/t7"].calls <= 28, "the lead header: every header's 1.5 s work");
  for (const k of ["t1", "t6", "win-build/t8", "win-build/t10"]) assert.ok(r[`header ${k}`].calls <= 13, `header ${k}: its draws`);
  assert.ok(r["office home"].calls <= 24, "首頁"); assert.ok(r["office-nav"].calls <= 12, "the column (its draws: unchanged by 1.131)");
  // 首頁's 400 ms tick: shared keys only after a draw, or 2 s after it last looked
  fresh(); fakeKit({ api: "1.69" });
  const t0 = timers.length, w = view(M, { role: "office", page: "home" }), mine = timers.slice(t0).filter((f) => f.ms === 400);
  const tick400 = async () => { for (const f of mine) f(cx); await settle(); };
  await settle(); render(w); await tick400();
  H.allKeys = {}; await tick400(); const idle = Object.keys(H.allKeys).filter((k) => k.startsWith("shared:")); H.allKeys = null;
  assert.deepEqual(idle, [], "no draw since: no shared key read");
  render(w); H.allKeys = {}; await tick400(); const after = Object.keys(H.allKeys).filter((k) => k.startsWith("shared:")); H.allKeys = null;
  assert.ok(after.includes("shared:kit.office.open"), "drawn: looked again");
  skew += 2000; H.allKeys = {}; await tick400(); const later = Object.keys(H.allKeys).filter((k) => k.startsWith("shared:")); H.allKeys = null;
  assert.ok(!later.includes("shared:kit.office.open"), "2 s, no Kit tab shown: not looked again (1.189, #766: a page nobody sees)");
  const was = [H.panes, H.spaces];
  H.panes = [{ pane: "pk", mod: "kit", tab: "tk" }]; H.spaces = [{ id: "s1", active: true, tabs: [{ id: "tk", name: "等你", active: true }] }];
  skew += 2000; H.allKeys = {}; await tick400(); const shown = Object.keys(H.allKeys).filter((k) => k.startsWith("shared:")); H.allKeys = null;
  assert.ok(shown.includes("shared:kit.office.open"), "2 s, the Kit tab shown: looked again without a draw");
  [H.panes, H.spaces] = was;
  await w.close?.(cx);
});

// ---------- kit mod 1.132 (#273 行動 10): the Agents button (22.3 calls a second measured) and the focused pane's header (16.5) ----------
test("kit mod 1.132 (#273 行動 10): kit's own keys kept for every copy, one frame's lists for every copy drawn in it: the Agents button and the focused pane's header ask Herdr less", async (M) => {
  const r = await costSim(M);
  const total = Math.round(Object.entries(r).filter(([k]) => k !== "lead").reduce((a, [, v]) => a + v.calls, 0) * 10) / 10;
  console.log(`      agents-toggle: ${r["agents-toggle"].calls}/s, header t1 (focused): ${r["header t1"].calls}/s, the lead: ${r["header win-build/t7"].calls}/s, all 13 copies: ${total}/s`);
  // before 1.132 (the same minute): the Agents button 16.6, the focused pane's header 14.2, the lead 25.8, all 13 copies 182.8
  assert.ok(r["agents-toggle"].calls <= 8, "the Agents button");
  // 3.5, not 3: the simulated minute lands at 3.0–3.1 run to run (CI 86b9674: 3.1, the run before: under 3); 14.2 before 1.132
  assert.ok(r["header t1"].calls <= 3.5, "the focused pane's header: Herdr's menu pick and its compact key a draw (theme and panes: the frame's)");
  assert.ok(r["header win-build/t7"].calls <= 14, "the lead"); assert.ok(total <= 45, "every copy");

  // the keys only kit writes: read once, a write seen by every copy without asking; another writer's after OWN_MS
  fresh();
  const raw = { "kit.who.v1": { a: 1 }, "kit.place.ask": [], "compact/t1": null };
  H.store = raw; H.all = {};
  assert.deepEqual(M.common.shared("kit.who.v1"), { a: 1 }); M.common.shared("kit.who.v1");
  assert.equal(H.all.shared, 1, "read once");
  M.common.setShared("kit.who.v1", { a: 2 });
  assert.deepEqual(M.common.shared("kit.who.v1"), { a: 2 }, "a write seen at once"); assert.equal(H.all.shared, 1, "without asking Herdr");
  raw["kit.who.v1"] = { a: 3 };   // another mod (or an older copy of this one) wrote it
  assert.deepEqual(M.common.shared("kit.who.v1"), { a: 2 });
  skew += 5000;
  assert.deepEqual(M.common.shared("kit.who.v1"), { a: 3 }, "read again after OWN_MS"); assert.equal(H.all.shared, 2);
  for (const k of ["kit.place.ask", "kit.place.ask", "compact/t1", "compact/t1", "layout"]) M.common.shared(k);
  assert.equal(H.all.shared, 7, "keys other mods write (gerrit's and trend's kit.place.ask, the agents mod's compact/…) and Herdr's: asked each time");
  H.all = null;

  // one frame: what Herdr's lists and theme said, for every copy drawn in it; each copy asked Herdr itself once (Herdr
  // draws it again when a list it read changes)
  fresh();
  H.panes = [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: "/x", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" },
    { pane: "p2", terminal: "t2", tab: "tab1", cwd: "/y", status: "idle", program: { agent: true, name: "Claude Code" }, app: "claude-code" }];
  const a = view(M, { role: "header", pane: "p1", terminal: "t1" }), b = view(M, { role: "header", pane: "p2", terminal: "t2" });
  await settle();
  const frame = (...vs) => { H.sameFrame = true; try { return vs.map((v) => render(v)); } finally { H.sameFrame = false; } };
  H.all = {}; M.common.endFrame(); frame(a, b);
  assert.deepEqual([H.all.panes, H.all.theme], [2, 2], "each copy's first draw: it asks itself");
  await settle(); H.all = {}; frame(a, b);
  assert.deepEqual([H.all.panes, H.all.theme], [1, 1], "the next frame: the first copy asks, the other draws from its answer");
  await settle();
  H.panes = H.panes.map((p) => (p.pane === "p1" ? { ...p, program: { agent: true, name: "Codex" } } : p));
  H.all = {}; const [outB, outA] = frame(b, a);
  assert.equal(H.all.panes, 1); assert.match(outA, /Codex/, "a frame over (the mod's next promise job): Herdr's lists asked again");
  assert.doesNotMatch(outB, /Codex/);
  H.all = {}; render(a); render(a); assert.equal(H.all.panes, 2, "a copy drawn again: another frame");
  H.all = null;
  await a.close?.(cx); await b.close?.(cx);
});

test("kit mod 1.144 (#481): a role cell kit opened that runs with no pane gets a tab of its own (terminal.keep) and a notice, once; one with a pane, a shell, a gone one: left alone", async (M) => {
  fresh(); localStorage.removeItem("kit.keptRoleCells");
  H.agents = [{ address: "home/t1d", status: "idle" }];
  H.terminals = [{ address: "home/t1d" }, { address: "home/t21" }, { address: "home/t30" }];
  M.common.TABS.set("home", [{ tab: "t1d", agent: "qt-backend", live: true }, { tab: "t21", agent: "orderline", live: true },
    { tab: "t30", agent: "", live: true }, { tab: "t40", agent: "boss", live: true }]);
  assert.deepEqual(await M.office.keepRoleCells(), ["orderline（home/t21）"]);
  assert.deepEqual(H.runs.filter(([n]) => n === "terminal.keep"), [["terminal.keep", { terminal: "home/t21" }]]);
  assert.match(H.notes.at(-1).body, /orderline（home\/t21）/);
  H.runs = [];
  assert.deepEqual(await M.office.keepRoleCells(), [], "parked again by you: stays parked");
  assert.deepEqual(H.runs, []);
  M.common.TABS.delete("home"); localStorage.removeItem("kit.keptRoleCells");
});
test("kit mod 1.244 (#962): a box with a max_h scrolls with overflow_y_scroll (under overflow_y_scrollbar it never did: 帶我走's 通過 was cut off)", async () => {
  for (const f of readdirSync(MOD).filter((x) => x.endsWith(".js"))) for (const l of readFileSync(join(MOD, f), "utf8").split("\n"))
    assert.doesNotMatch(l, /max_h\(.*\)\.overflow_y_scrollbar/, f);
});
test("kit mod 1.243 (#962): 全體通知 under every page's head while it holds, 先停 first, kit's own words for who; 解除 ends it; not read: the last one stays, until its time", async (M) => {
  fresh(); fakeKit({ api: "1.76" });
  const N = M.notice, now = Date.now(), base = H.answer, ran = [], day = new Date(now); day.setHours(12, 0, 0, 0);
  let list = [{ id: 1, text: "新功能：全體通知", from: "boss 發的，t6", until: now + 3600000, stop: false, except: [], seen: ["t1", "t2"], not_seen: ["t3"] },
    { id: 2, text: "先讓路給 #961", from: "從桌面發的，沒有簽章", until: now + 7200000, stop: true, except: [961, 945], seen: ["t1", "t2", "t3"], not_seen: [] }], fail = null;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] !== "office" || a[1] !== "all") return base(argv, on);
    ran.push(a); if (fail) return { code: 1, stdout: "", stderr: fail };
    if (a[2] === "--end") list = list.filter((x) => String(x.id) !== a[3]);
    return { code: 0, stdout: JSON.stringify({ now: list }), stderr: "" }; };
  try {
    assert.equal(N.untilText(day.getTime() + 3600000, day.getTime()), "到 13:00");
    assert.match(N.untilText(day.getTime() + 86400000, day.getTime()), /^到 \d+\/\d+ 12:00$/, "another day: its date");
    assert.deepEqual(N.noticesOf({ now: [{ id: "1", text: "x", until: 1 }, { id: 3, text: " ", until: 1 }, null] }), [], "nothing odd is drawn");
    await N.readNotices();
    for (const page of ["home", "tasks"]) { const w = view(M, { role: "office", page }); await settle(); const out = render(w);
      assert.match(out, /其他先停：先讓路給 #961\n從桌面發的，沒有簽章 · 到 [\d/ :]+ · 除了 #961、#945 · 3 格都看到了\n解除\n新功能：全體通知\nboss 發的，t6 · 到 [\d/ :]+ · 2 格看到了，1 格還沒\n解除/, page);
      if (page === "tasks") { await w.close(cx); continue; }
      fail = "kit: 那台沒回"; H.clicks["kit-office-notice-end-2"]({}, cx); assert.match(render(w), /解除中…/); await settle(); await tick();
      assert.match(render(w), /先讓路給 #961[^]*\n解除\n/, "it failed: still there, to press again"); fail = null;
      H.clicks["kit-office-notice-end-2"]({}, cx); await settle(); await tick();
      assert.doesNotMatch(render(w), /先讓路/); assert.deepEqual(ran.filter((a) => a[2] === "--end").at(-1), ["office", "all", "--end", "2", "--json"]);
      fail = "kit: 沒有還有效的全體通知 #1"; H.clicks["kit-office-notice-end-1"]({}, cx); await settle(); await tick();
      assert.doesNotMatch(render(w), /新功能/, "ended elsewhere meanwhile: gone, nothing in red"); fail = null;
      list = [{ id: 1, text: "新功能：全體通知", from: "boss 發的，t6", until: now + 3600000, seen: ["t1", "t2"], not_seen: ["t3"] }, { id: 2, text: "先讓路給 #961", from: "從桌面發的，沒有簽章", until: now + 7200000, stop: true, except: [961, 945], seen: ["t1", "t2", "t3"], not_seen: [] }];
      await N.readNotices(); await w.close(cx); }
    // a page already open draws what was read since, and what another page's 解除 took away: within its 2 s tick, once
    // kit mod 1.244: a page this narrow (a 700 px window at 150%) has 解除 under the words; a wider one beside them, as before
    { const w = view(M, { role: "office", page: "home" }); await settle(); render(w); const drew = (width) => { H.handlers.on_size_change["kit-office-root"]({ width, height: 400 }, cx); H.ids = []; render(w); const v = H.ids; H.ids = null; return v.filter((x) => /^kit-office-notice-(tall|wide)-/.test(x)); };
      assert.deepEqual(drew(180), ["kit-office-notice-tall-2", "kit-office-notice-tall-1"]); assert.deepEqual(drew(900), ["kit-office-notice-wide-2", "kit-office-notice-wide-1"]);
      H.shrinks = []; render(w); const low = H.shrinks; H.shrinks = null; assert.ok(low.includes("kit-office-top") && low.includes("kit-office-notices"), "1.245: a low window shrinks the strip"); await w.close(cx); }
    { const w = view(M, { role: "office", page: "home" }); await settle(); render(w);
      const beat = timers.filter((f) => f.ms === 2000).at(-1); let drawn = 0; const c2 = { ...cx, notify() { drawn++; } };
      beat.call(w, c2); drawn = 0; beat.call(w, c2); assert.equal(drawn, 0, "the same notices: not drawn again");
      list = [{ ...list[0], id: 5 }, ...list]; await new Promise((r) => setTimeout(r, 2)); await N.readNotices(); beat.call(w, c2); assert.equal(drawn, 1, "a new one"); beat.call(w, c2); assert.equal(drawn, 1);
      // a read under way when 解除 is pressed answers after it, with that one still in it: it stays gone
      { const was = JSON.stringify({ now: list }), quick = H.answer; let late; const held = new Promise((r) => { late = r; });
        H.answer = (argv, on) => (argv.join(" ").endsWith("office all --json") ? held.then(() => ({ code: 0, stdout: was, stderr: "" })) : quick(argv, on));
        const slow = N.readNotices(); H.answer = quick; render(w); H.clicks["kit-office-notice-end-5"]({}, cx); await settle(); await tick(); late(); await slow;
        assert.ok(!N.noticesNow(now).some((x) => x.id === 5), "a read asked before 解除 doesn't bring it back"); }
      await new Promise((r) => setTimeout(r, 2)); await N.readNotices(); await w.close(cx); }
    fail = "kit: x"; await N.readNotices(); assert.equal(N.noticesNow(now).length, 2, "not read: the last one stays"); assert.equal(N.noticesNow(now + 3700000).length, 1, "past its time: gone, read or not");
  } finally { H.answer = base; H.store[N.ALL] = null; }
});
test("kit mod 1.242 (#733): a tab named by its role's own name gets the role's title, as the left column has it; a name you gave, a tab of two cells, a role without a title: left alone", (M) => {
  fresh();
  M.common.TABS.set("home", [{ tab: "t1", agent: "eda", live: true }, { tab: "t2", agent: "eda", live: true }, { tab: "t3", agent: "plain", live: true }, { tab: "t4", agent: "judge", live: true }]);
  H.store["kit.agents.data.v1"] = { agents: [{ name: "eda", title: "晶片範例說明員" }, { name: "judge", title: "審查" }, { name: "plain" }] };
  H.panes = [["t1", "a"], ["t2", "b"], ["t3", "c"], ["t4", "d"], ["t1", "e"], ["t4", "e"]].map(([t, tab], i) => ({ pane: `p${i}`, terminal: `home/${t}`, tab }));
  H.spaces = [{ id: "s", name: "s", tabs: [["a", "eda"], ["b", "我的晶片"], ["c", "plain"], ["d", "eda"], ["e", "eda"]].map(([id, name]) => ({ id, name })) }];
  M.office.nameTabs();
  assert.deepEqual(H.runs.filter(([n]) => n === "tab.rename"), [["tab.rename", { id: "a", name: "晶片範例說明員" }]]);
  M.common.TABS.delete("home");
});
test("kit mod 1.200 (#766): a role cell just opened in a tab here, its Claude not yet an agent to Herdr, is not taken for a background one: no terminal.keep, no notice", async (M) => {
  fresh(); localStorage.removeItem("kit.keptRoleCells");
  H.agents = [];
  H.terminals = [{ address: "t2" }, { address: "home/t21" }];
  H.panes = [{ pane: "p1", terminal: "t2", tab: "tb1", title: "sh" }];
  M.common.TABS.set("", [{ tab: "t2", agent: "hello", live: true }]);
  M.common.TABS.set("home", [{ tab: "t21", agent: "orderline", live: true }]);
  assert.deepEqual(await M.office.keepRoleCells(), ["orderline（home/t21）"], "the one with no pane here still is");
  assert.deepEqual(H.runs.filter(([n]) => n === "terminal.keep"), [["terminal.keep", { terminal: "home/t21" }]]);
  M.common.TABS.delete(""); M.common.TABS.delete("home"); localStorage.removeItem("kit.keptRoleCells");
});

// ---------- run ----------
const M = await loadMod();
globalThis.__kitMod = M;
let fail = 0;
// KIT_TEST=<regex>: only the tests whose name matches (and no real kit)
const only = process.env.KIT_TEST ? new RegExp(process.env.KIT_TEST) : null;
if (only) tests.splice(0, tests.length, ...tests.filter(([name]) => only.test(name)));
test("kit mod 1.177 (#656): 任務 › 定期 lists every recurring rule kit gives (kit task list --every --json) by channel: the card and its members, kit's words, who it wakes, next or stopped; a click opens the card; an older kit: why", async (M) => {
  fresh(); fakeKit({ api: "1.74" });
  const now = Date.now(), at7 = new Date(now + 86400000); at7.setHours(7, 0, 0, 0);
  const asked = [], base = H.answer;
  let old = false, more = [];
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    if (a[0] === "task" && a[1] === "list") { asked.push(a); return old ? { code: 2, stdout: JSON.stringify({ error: { code: "usage", message: "用法：kit task list" } }), stderr: "" } : { code: 0, stdout: JSON.stringify({ tasks: [
      { id: 655, title: "每日選片", channel: "library", state: "doing", agents: ["librarian", "curator"], tabs: ["t3f", "t9"], since: now, at: now, private: false,
        every: [{ r: 1, text: "選今天的片", spec: "07:00", words: "每天 07:00", agent: "t9", fresh: true, next: at7.getTime(), stopped: null },
          { r: 2, text: "舊的", spec: "7d", words: "每週", agent: "t3f", fresh: false, next: null, stopped: "不用了" }] },
      { id: 12, title: "沒規則的", channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false }, ...more] }), stderr: "" }; }
    return base(argv, on); };
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", machine: null, here: true, state: "ok", api: "1.74", hasStatus: true, pending: [],
    tasks: [], channels: M.machines.channelsOf([{ name: "library", agents: ["t3f"], configured: true, lead: "t3f" }]) }] };
  H.spaces = [{ id: "s1", name: "mac", tabs: [{ id: "tab9", name: "選片格", named: true }] }];
  H.agents = [{ address: "t9", tab: "tab9", space_name: "mac", status: "idle", title: "curator" }];
  H.layout = { id: "root", children: [NAV_BLOCK] };
  H.store["kit.office.view"] = { tasks: { v: "tasks", f: "every" } };
  const w = view(M, { role: "office", page: "tasks" }); await settle(); await tick();
  assert.deepEqual(asked, [["task", "list", "--every", "--json"]], "read once, only while 定期 is picked");
  let out = render(w);
  // kit mod 1.205 (#876): rows as on 等你 (itemRow): the channel's head, the card a task row (its cells), then a rule: ↻, the
  // face of the cell it wakes, 「叫醒 <its Herdr name>」 and when, kit's words, what it does
  assert.match(out, /#library\n1\n選\n#655\n#library\n·\nt3f、選片格\n剛剛\n每日選片\n↻\n選\n叫醒 選片格（先清脈絡）\n下次 明天 07:00\n每天 07:00\n選今天的片\n/, "the channel, the card and its cells, who it wakes by its Herdr name, when, kit's words, what it does");
  assert.doesNotMatch(out, /每週 叫醒 t3f|舊的/, "a stopped one is not listed");
  assert.match(out, /另有 1 條停了（在各自的卡上）/, "how many stopped");
  assert.doesNotMatch(out, /沒規則的/, "only cards with a rule");
  H.clicks["kit-office-every-here#655-1"]({}, cx); await settle();
  assert.equal(w.part.taskOpen, "here#655", "a rule opens its card");
  await tick(); assert.equal(asked.length, 1, "a minute apart");
  await w.close(cx);
  // kit mod 1.258 (#693): every running rule of a card (its first 20, stopped ones among them, left most out); on:<name>, kit's
  // own name for an event, is not said
  const many = M.machines.rulesOf([...Array.from({ length: 30 }, (_, i) => ({ r: i + 1, text: "舊的", words: "每天", stopped: "x" })),
    ...Array.from({ length: 33 }, (_, i) => ({ r: i + 31, text: "新的", words: "每次 on:ask-ai", agent: "t9", stopped: null }))]);
  assert.deepEqual([many.length, many.filter((e) => e.stopped == null).length, many.at(-1).words], [63, 33, "有事件時"]);
  // and of every card, past the 30 the other lists keep
  M.office.EVERY.clear(); more = Array.from({ length: 40 }, (_, i) => ({ id: 700 + i, title: `第 ${i} 張`, channel: "herdr", state: "doing", agents: [], tabs: [], since: now, at: now, private: false,
    every: [{ r: 1, text: "看一下", words: "每天", agent: "t9", next: at7.getTime(), stopped: null }] }));
  const w3 = view(M, { role: "office", page: "tasks" }); await settle(); await tick();
  out = render(w3); assert.match(out, /#herdr\n40\n/); assert.match(out, /第 39 張/);
  await w3.close(cx);
  // an older kit refuses --every: why, no rows
  M.office.EVERY.clear(); old = true;
  const w2 = view(M, { role: "office", page: "tasks" }); await settle(); await tick();
  out = render(w2);
  assert.match(out, /讀不到定期規則（kit task list --every）/);
  await w2.close(cx); H.answer = base; H.store["kit.office.view"] = null;
});
test("kit mod 1.204 (#876): a cell whose role kit's tab list hasn't given yet, its tab named as a role: that role's face, as its question's on 等你", async (M) => {
  const TH = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  H.store["kit.agents.data.v1"] = { agents: [{ name: "nook-app", bot: { animal: "panda", color: null } }] };
  M.bots.botStatus({ animal: "panda", color: null }, true); for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  const D = { ags: [{ address: "far/t9", program: { key: "claude", icon: "icons/claude.svg", tint: false } }], names: { "far/t9": "nook-app" } };
  H.images = []; M.office.askerFace(TH, M.common.sizes(), "far/t9", D);
  assert.deepEqual(H.images, [`data/kit/bots/v${M.bots.BOT_VERSION}/panda.icon.svg`], "its tab's name is a role: the role's animal, not Claude's icon");
  H.images = []; M.office.askerFace(TH, M.common.sizes(), "far/t9", { ...D, names: { "far/t9": "scratch" } });
  assert.deepEqual(H.images, ["icons/claude.svg"], "a name no role has: its program's icon, as before");
  delete H.images; H.store["kit.agents.data.v1"] = null;
});
test("kit mod 1.221 (#733): a cell with a role goes by the role's title everywhere, as in the left column; Herdr's names still find it; the lead's own line isn't 沒送到 the lead", async (M) => {
  const now = Date.now(), sec = (ms) => Math.floor(ms / 1000), day = new Date(now).setHours(0, 0, 0, 0), at = sec(Math.max(day, now - 60000));
  const to = { to: "designer", tab: "t41" };
  const talk = [{ id: 1, from: "designer", tab: "t41", at, text: "設計稿好了", reply_to: null, delivered: { ...to, state: "failed" } },
    { id: 2, from: "judge", tab: "t42", at, text: "看過了", reply_to: null, delivered: { ...to, state: "failed" } },
    { id: 3, from: "gone", at, text: "先走了", reply_to: null }];
  const base = H.answer;
  H.answer = (argv, on) => { const a = argv[0] === "sh" ? argv.slice(4) : argv.slice(1);
    return a[0] === "channel" && a[1] === "show" ? { code: 0, stdout: JSON.stringify(talk), stderr: "" } : base(argv, on); };
  H.store["kit.agents.data.v1"] = { agents: [{ name: "designer", title: "設計" }, { name: "judge", title: "審查" }, { name: "gone", title: "前任" }] };
  const kept = H.terminals, was = { spaces: H.spaces, agents: H.agents };
  // t9 is in a tab nobody named: Herdr calls it by its conversation's title
  H.spaces = [{ id: "s1", name: "Mac", machine: null, tabs: [{ id: "a", name: "designer", named: true }, { id: "b", name: "9", named: false }] }];
  H.agents = [{ address: "t41", tab: "a", space_name: "Mac", status: "working", title: "x" }, { address: "t42", tab: "b", space_name: "Mac", status: "working", title: "用量巡邏換份", program: { name: "Claude Code", key: "claude-code" } }];
  H.terminals = [{ address: "t41", state: "live", labels: { "kit.role": "designer" } }, { address: "t42", state: "live", labels: { "kit.role": "judge" } }];
  H.panes = [{ terminal: "t42", tab: "b", title: "用量巡邏換份", program: { agent: true, name: "Claude Code", key: "claude-code" } }];
  H.store["kit.machines.v1"] = { done: true, at: now, pendAt: now, pendHereAt: now, rows: [{ key: "here", here: true, state: "ok", api: "1.80", hasStatus: true, pending: [],
    tasks: M.machines.tasksOf([{ id: 7, title: "改名字", channel: "herdr", state: "doing", agents: ["judge"], tabs: ["t42"], since: now, at: now, private: false }]),
    channels: M.machines.channelsOf([{ name: "herdr", agents: ["designer", "t42"], configured: true, lead: "designer" }]) }] };
  H.layout = { id: "root", children: [NAV_BLOCK] }; H.store["kit.office.view"] = { channel: { v: "channel", ch: "herdr" } };
  const nav = view(M, { role: "office-nav" }); await settle(); await tick(); render(nav);   // reads the roles
  const w = view(M, { role: "office", page: "channel" }); await settle(); await tick();
  const out = render(w);
  assert.match(out, /負責 設計\n/, "the lead, matched by its tab's name (designer), shown by its title");
  assert.match(out, /設計、審查 正在做…/); assert.match(out, /成員 2\n/);
  assert.match(out, /\n前任\n/, "no cell now: its role's title all the same");
  assert.doesNotMatch(out, /designer|judge|用量巡邏換份/, "neither the role's code nor a conversation's title");
  assert.equal(out.match(/沒送到 設計/g)?.length, 1, "the other cell's line says so, the lead's own doesn't");
  assert.equal(M.names.nameOf("t42"), "審查"); assert.equal(M.names.nameOf("judge"), "審查"); assert.equal(M.names.nameOf("nobody"), "nobody");
  assert.deepEqual(M.names.roleNames({ t1: "judge", t2: "9" }, () => null, [{ name: "judge", title: "審查" }]).shown, { t1: "審查", t2: "9" }, "no machine's roles read yet: a tab named as a role is that role");
  const two = M.names.roleNames({ t1: "judge", "box/t2": "9", t3: "9" }, (x) => (x === "box/t2" ? "judge" : null), [{ name: "judge", title: "審查" }]).shown;
  assert.deepEqual(two, { t1: "審查（t1）", "box/t2": "審查（box/t2）", t3: "9" }, "two cells of one role: each with its address");
  // kit mod 1.222 (t18): 誰在做: a role with no cell by its title; one whose face says it isn't said again
  const t = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const card = (x, data) => { H.strings = []; M.tasks.cardView(t, 14, { key: "h#9", id: 9, tabs: [], agents: [], ...x }, { data: { stuck: "x", meets: [], thread: [], acts: [], ...data } }, {}, () => {}, now); return H.strings.join("\n"); };
  assert.match(card({ agents: ["gone"] }), /前任\n接的\n還沒有格子接\n成員/); assert.doesNotMatch(card({ agents: ["gone"] }), /gone/);
  H.agents = H.agents.map((a) => ({ ...a, status: "done" }));
  assert.match(card({ agents: ["judge"], tabs: ["t42"], last: { at: now - 120000 } }, { members: [{ name: "審查", short: "審查", tab: "t42", agent: "judge", took: false, todo: [], done: [] }] }), /\n審\n審查\n接的\n格子 ›\n2 分鐘前更新\n成員/, "once");
  await w.close(cx); await nav.close(cx);
  H.terminals = kept; Object.assign(H, was); H.panes = []; H.answer = base; H.store["kit.agents.data.v1"] = null; H.store["kit.office.view"] = null;
});
// #1278: talk with Natasha beside the work
const TALK = { linked: true, mic: "on", phase: "idle", turns: [{ id: 1, who: "me", text: "想點一下就叫他做事" }, { id: 2, who: "her", text: "整理好了", cut: true }] };
const DRAFT = { id: "d1", rev: 2, title: "點成員就能交代", goal: "不離開任務頁", bounds: "root 格不出現", check: "兩邊各送一句", to: { address: "cell-a", name: "設計" } };
test("#1278: Natasha shows only with a backend: no button, no key, no place in the layout without one; with one, before Agents and her column hidden", async (M) => {
  const kept = H.layout, grid = M.layout.placed(userLayout(), false);
  H.store["kit.natasha.fake"] = null; H.layout = grid; H.runs = [];
  assert.equal(render(view(M, { role: "natasha-toggle" })).includes("Natasha"), false); M.natasha.pressNatasha(); assert.deepEqual(H.runs, []);
  const tree = M.layout.natashaTree(grid), bar = JSON.stringify(tree);
  assert.ok(bar.indexOf("kit-natasha-toggle") < bar.indexOf("kit-agents-toggle")); assert.equal(M.common.find(tree, "kit-natasha-panel").hidden, true);
  assert.equal(M.layout.natashaTree(tree), null, "once"); assert.equal(M.layout.layoutNeeds(tree), null);
  assert.equal(M.common.find(M.layout.placed(tree, false), "kit-natasha-panel"), null, "placed again: kit's own blocks start over");
  H.store["kit.natasha.fake"] = TALK; H.layout = tree; H.runs = [];
  assert.match(render(view(M, { role: "natasha-toggle" })), /Natasha/);
  M.natasha.pressNatasha(); assert.deepEqual(H.runs, [["layout.toggle", { id: "kit-natasha-panel" }], ["natasha.open", {}]]);
  M.common.find(tree, "kit-natasha-panel").hidden = false; H.runs = [];
  M.natasha.pressNatasha(); assert.deepEqual(H.runs.map((r) => r[0]), ["natasha.close", "layout.toggle"], "put away: the microphone first");
  H.layout = kept; H.store["kit.natasha.fake"] = null;
});
test("#1278: a narrow window puts Kit and Agents away before Natasha opens, and she takes 320", async (M) => {
  const kept = H.layout, tree = M.layout.natashaTree(M.layout.placed(userLayout(), false)), was = globalThis.window.viewport_size;
  H.store["kit.natasha.fake"] = TALK; H.layout = tree; H.runs = []; M.common.find(tree, "kit-panel").hidden = false;
  globalThis.window.viewport_size = () => ({ width: 1024, height: 700 }); M.common.find(tree, "sidebar") ?? tree.children.unshift({ id: "sidebar", size: { px: 268 } });
  M.natasha.pressNatasha();
  assert.deepEqual(H.runs.slice(0, 2), [["layout.toggle", { id: "kit-panel" }], ["layout.toggle", { id: "kit-natasha-panel" }]]);
  assert.deepEqual(H.runs.find((r) => r[0] === "layout.resize")?.[1], { id: "kit-natasha-panel", px: 320 });
  globalThis.window.viewport_size = () => ({ width: 2200, height: 900 }); H.runs = []; M.natasha.pressNatasha();
  assert.deepEqual(H.runs.map((r) => r[1].id ?? r[0]), ["kit-natasha-panel", "natasha.open"], "wide: nothing else moves");
  globalThis.window.viewport_size = was; H.layout = kept; H.store["kit.natasha.fake"] = null;
});
test("#1278: from a cell's header she opens on that cell; pressed again there she is put away; not on root's, not without a backend", async (M) => {
  const kept = H.layout, terms = H.terminals; fresh(); fakeKit();
  H.spaces = [{ id: "s1", tabs: [{ id: "tab1278" }] }];
  const pane = (o = {}) => { H.panes = [{ pane: "p1278", terminal: "t1278", tab: "tab1278", cwd: "/work/site", status: "idle", focused: false, program: { agent: true, name: "Claude Code" }, ...o }]; };
  const tree = M.layout.natashaTree(M.layout.placed(userLayout(), false)), col = M.common.find(tree, "kit-natasha-panel"); H.layout = tree; pane();
  const v = view(M, { role: "header", pane: "p1278", terminal: "t1278" }); await settle();
  const ids = () => { H.ids = []; H.clicks = {}; render(v); return H.ids.filter((x) => String(x).startsWith("kit-head-t-")); };
  H.store["kit.natasha.fake"] = null; assert.deepEqual(ids(), [], "no backend: no button");
  H.store["kit.natasha.fake"] = TALK; v.part.hovered = true; assert.deepEqual(ids(), ["kit-head-t-p1278-off"]);
  H.runs = []; H.clicks["kit-head-t-p1278-off"]({}, cx); assert.deepEqual(H.runs.map((r) => r[0]), ["pane.focus", "layout.toggle", "natasha.open"]);
  col.hidden = false; assert.deepEqual(ids(), ["kit-head-t-p1278-off"], "open on another cell: this one can be taken");
  H.runs = []; H.clicks["kit-head-t-p1278-off"]({}, cx); assert.deepEqual(H.runs, [["pane.focus", { pane: "p1278" }]], "she stays open and sees this one");
  pane({ focused: true }); assert.deepEqual(ids(), ["kit-head-t-p1278-on"]);
  H.runs = []; H.clicks["kit-head-t-p1278-on"]({}, cx); assert.deepEqual(H.runs.map((r) => r[0]), ["natasha.close", "layout.toggle"]);
  H.terminals = [{ address: "t1278", state: "live", argv: [M.common.rootProgram(), "root/t26"], labels: {} }]; assert.deepEqual(ids(), [], "a tab that types to root's cell");
  await v.close(cx); H.terminals = terms; H.layout = kept; H.panes = []; H.spaces = []; H.store["kit.natasha.fake"] = null;
});
test("#1278: the App has her only later: her button and column are put in then, and again after 更新版面 built the layout without her", async (M) => {
  const kept = H.layout, sp = H.spaces, name = H.store.layout, queue = [], c = { ...cx, timer: { ...cx.timer, after: (ms, f) => queue.push(f) } };
  const next = () => { const q = queue.splice(0); for (const f of q) f(c); };
  H.spaces = [{ id: "s1", tabs: [] }]; H.store.layout = "jay"; H.layout = M.layout.placed(userLayout(), false); H.store["kit.natasha.fake"] = null;
  M.office.oneScreen(c); for (let i = 0; i < 4; i++) next();
  const sets = () => H.runs.filter((r) => r[0] === "layout.set" && M.common.find(r[1].layout, "kit-natasha-panel"));
  assert.equal(sets().length, 0); assert.equal(queue.length, 1, "still looking");
  H.store["kit.natasha.fake"] = TALK; H.runs = []; next(); assert.equal(sets().length, 1);
  H.layout = sets()[0][1].layout; H.runs = []; next(); next(); assert.equal(H.runs.length, 0, "there: left alone");
  H.layout = M.layout.placed(userLayout(), false); next(); assert.equal(sets().length, 1, "更新版面: put in again");
  // no backend (her program gone, the layout from another computer): seconds are a restart; a minute, and hers go, nothing else
  const hers = H.layout = sets()[0][1].layout, left = () => H.runs.filter((r) => r[0] === "layout.set").map((r) => JSON.stringify(r[1].layout));
  H.store["kit.natasha.fake"] = null; H.runs = []; next(); skew += 30000; next(); assert.deepEqual(left(), [], "starting again: her column stays");
  H.runs = []; H.clicks = {}; assert.match(render(view(M, { role: "natasha" })), /還沒設定 Natasha/); H.clicks["kit-natasha-close"]({}, cx); assert.deepEqual(H.runs.map((r) => r[0]), ["natasha.close", "layout.toggle"], "her empty column can be put away");
  H.runs = []; skew += 31000; next(); assert.deepEqual(left(), [JSON.stringify(M.layout.placed(userLayout(), false))]); H.layout = JSON.parse(left()[0]); H.runs = []; next(); assert.deepEqual(left(), [], "once");
  // an App that can't have her: as the mod loads
  queue.length = 0; H.layout = hers; delete H.store["kit.natasha.fake"]; H.runs = []; M.office.oneScreen(c); assert.equal(left().length, 1); assert.doesNotMatch(left()[0], /natasha/); assert.equal(queue.length, 0);
  H.layout = kept; H.spaces = sp; H.store.layout = name; H.store["kit.natasha.fake"] = null;
});
test("#1278: 要做 sends the draft and the version drawn; one with a field missing can't be pressed; a changed one is shown again", async (M) => {
  H.store["kit.natasha.fake"] = { ...TALK, draft: DRAFT }; H.runs = []; H.clicks = {};
  const v = view(M, { role: "natasha" }); let out = render(v);
  for (const w of [DRAFT.title, DRAFT.goal, DRAFT.bounds, DRAFT.check, "設計", "要做", "先不要"]) assert.ok(out.includes(w), w);
  H.runs = []; H.clicks["kit-natasha-do"]({}, cx); assert.deepEqual(H.runs, [], "the draft came under the pointer just now: read it first");
  skew += 1000; H.clicks["kit-natasha-do"]({}, cx); H.clicks["kit-natasha-no"]({}, cx);
  assert.deepEqual(H.runs.filter((r) => r[0] !== "natasha.seeing"), [["natasha.do", { draft: "d1", rev: 2 }], ["natasha.decline", { draft: "d1", rev: 2 }]]);
  H.clicks = {}; H.store["kit.natasha.fake"] = { ...TALK, draft: { ...DRAFT, check: " ", to: null } }; out = render(v);
  assert.equal(H.clicks["kit-natasha-do"], undefined); assert.match(out, /還差驗收方式、派給/);
  const long = "長".repeat(9000); assert.equal(M.natasha.stateOf({ draft: { ...DRAFT, goal: long } }).draft.goal, long, "never cut short");
  H.clicks = {}; H.store["kit.natasha.fake"] = { ...TALK, draft: DRAFT, result: { draft: "d1", state: "changed" } }; out = render(v);
  assert.match(out, /還沒開/); assert.ok(H.clicks["kit-natasha-do"], "changed: read it, press again");
  // not opened, or not known: what 再試一次／再查一次 sends is on the screen whole, the version of now
  for (const [state, said, again] of [["failed", /沒開成/, "再試一次"], ["unsure", /還不確定/, "再查一次"]]) {
    const now = { ...DRAFT, rev: 3, title: "換過的標題", goal: "換過的目標" }, st = (draft) => { H.clicks = {}; H.store["kit.natasha.fake"] = { ...TALK, draft, result: { draft: "d1", state } }; return render(v); };
    out = st(now); for (const w of [now.title, now.goal, now.bounds, now.check, again]) assert.ok(out.includes(w), `${state}: ${w}`);
    assert.match(out, said); assert.equal(Boolean(H.clicks["kit-natasha-no"]), state === "failed", "it may be open already: 先不要 isn't offered");
    H.runs = []; H.clicks["kit-natasha-do"]({}, cx); assert.deepEqual(H.runs, [], `${state}: another version, read first`);
    skew += 1000; H.clicks["kit-natasha-do"]({}, cx); assert.deepEqual(H.runs, [["natasha.do", { draft: "d1", rev: 3 }]]);
    st({ ...now, check: "" }); assert.equal(H.clicks["kit-natasha-do"], undefined, `${state}: a field missing`);
    render(v); st({ ...now, rev: 4 });
  }
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
const ALONG = [{ id: "doc", kind: "doc", title: "談好的", text: "# 第三欄\n\\phantom{藏的} %% 註", size: 1234, on: true }, { id: "s1", kind: "card", title: "報表太寬", no: 12, on: true }, { id: "i1", kind: "image", title: "手寫板", image: 71, on: true }];
test("kit mod 1.295 (#1303): what goes along is on the draft; what he takes off stays off in its next version; a document is read whole; no picture goes from here", async (M) => {
  const v = view(M, { role: "natasha" }), show = (o = {}, more = {}) => { H.store["kit.natasha.fake"] = { ...TALK, draft: { ...DRAFT, attach: ALONG, ...o }, ...more }; return render(v); };
  const goes = () => { skew += 1000; H.runs = []; H.clicks["kit-natasha-do"]({}, cx); return H.runs.find((r) => r[0] === "natasha.do")?.[1]; };
  let out = show(); for (const w of ["附上什麼", "談好的", "1,234 字，按一下看全文", "報表太寬", "正在看的任務", "手寫板", "電腦上看不到圖"]) assert.ok(out.includes(w), w);
  assert.equal(H.clicks["kit-natasha-a-i1-pick"], undefined, "not seen here, so not ticked here"); assert.deepEqual(goes(), { draft: "d1", rev: 2, keep: ["doc", "s1"] });
  H.clicks["kit-natasha-a-doc-pick"]({}, cx); out = show({ rev: 3, attach: [{ ...ALONG[0], text: "改過", size: 2 }, ALONG[1]] }); assert.match(out, /不附/);
  assert.deepEqual(goes(), { draft: "d1", rev: 3, keep: ["s1"] }); H.clicks["kit-natasha-a-doc-pick"]({}, cx); render(v); assert.deepEqual(goes().keep, ["doc", "s1"], "put back");
  show(); H.clicks["kit-natasha-a-doc"]({}, cx); out = render(v); assert.ok(out.includes(ALONG[0].text), "its own letters, none of it set"); assert.equal(H.clicks["kit-natasha-do"], undefined);
  H.clicks["kit-natasha-unread"]({}, cx); render(v); assert.ok(H.clicks["kit-natasha-do"]);
  H.clicks["kit-natasha-a-doc"]({}, cx); show({ attach: [] }); assert.ok(H.clicks["kit-natasha-do"], "it is gone from the draft: the talk again"); assert.deepEqual(goes(), { draft: "d1", rev: 2 }, "nothing along: as before");
  // many: what goes is never folded away
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, kind: "card", title: `第${i}樣`, no: 100 + i, on: i === 0 || i === 8 }));
  out = show({ attach: many }); assert.match(out, /還有 4 樣沒附/); assert.ok(out.includes("第8樣") && !out.includes("第5樣")); assert.deepEqual(goes().keep, ["n0", "n8"]);
  H.clicks["kit-natasha-more"]({}, cx); out = render(v); assert.ok(out.includes("第5樣")); assert.doesNotMatch(out, /樣沒附/);
  // the site says it can't be pressed: why, in its words
  out = show({ can_press: false, why: "太長，請她說短一點" }); assert.match(out, /太長，請她說短一點/); assert.equal(H.clicks["kit-natasha-do"], undefined); assert.ok(H.clicks["kit-natasha-no"]);
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.295 (#1303): words for the cell beside: all of them on the card, 傳給 and its name to press; once, and never again when they may have arrived", async (M) => {
  const v = view(M, { role: "natasha" }), SAY = { id: "d1", rev: 1, way: "tell", title: "", goal: "", bounds: "", check: "", say: "先看第三欄，\n別動別的", to: { address: "cell-a", name: "報表工程" }, attach: [], can_press: true, why: "" };
  const show = (result, o = {}) => { H.store["kit.natasha.fake"] = { ...TALK, draft: { ...SAY, ...o }, ...(result ? { result: { draft: "d1", ...result } } : {}) }; const out = render(v); skew += 1000; return out; };
  const can = () => ["do", "no"].filter((k) => H.clicks[`kit-natasha-${k}`]);
  let out = show(); assert.ok(out.includes(SAY.say) && out.includes("傳給 報表工程")); assert.doesNotMatch(out, /目標|驗收方式|還差/); assert.deepEqual(can(), ["do", "no"]);
  H.runs = []; H.clicks["kit-natasha-do"]({}, cx); assert.deepEqual(H.runs, [["natasha.do", { draft: "d1", rev: 1, keep: [] }]]);
  out = show(null, { say: "", to: null }); assert.match(out, /還差要傳的話、傳給誰/); assert.deepEqual(can(), ["no"]);
  out = show({ state: "opening" }); assert.match(out, /傳過去中/); assert.deepEqual(can(), []);
  out = show({ state: "sent", at: new Date(2026, 11, 28, 9, 5).getTime() }); assert.match(out, /已傳給 報表工程/); assert.match(out, /09:05/); assert.deepEqual(can(), []);
  out = show({ state: "unsure" }); assert.match(out, /不確定有沒有傳到/); assert.ok(out.includes(SAY.say)); assert.deepEqual(can(), [], "it may be there: neither again nor 先不要");
  out = show({ state: "failed", why: "那一格已經換了 agent", final: true }); assert.match(out, /那一格已經換了 agent/); assert.deepEqual(can(), ["no"]);
  out = show({ state: "failed", why: "那一格正在問問題" }); assert.match(out, /再傳一次/); assert.deepEqual(can(), ["do", "no"]);
  assert.match(show({ state: "declined" }), /沒有傳任何字/);
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.295 (#1303): a cell's word back is under its own name, not hers; the task it is of can be opened", async (M) => {
  const v = view(M, { role: "natasha" });
  H.store["kit.natasha.fake"] = { ...TALK, turns: [...TALK.turns, { id: 3, who: "kit", from: "報表工程", state: "done", task: 1290, text: "欄位都看得到了" }, { id: 4, who: "kit", from: "", state: "x", text: "收到" }] };
  const out = render(v); for (const w of ["報表工程", "做完了", "欄位都看得到了", "打開 #1290 ›", "那一格", "回你"]) assert.ok(out.includes(w), w);
  H.overlays = []; H.clicks["kit-natasha-t-3-open"]({}, cx); assert.equal(H.overlays.length, 1); assert.equal(H.clicks["kit-natasha-t-4-open"], undefined);
  assert.deepEqual(M.natasha.stateOf({ turns: [{ who: "kit" }, { who: "her" }] }).turns.map((x) => [x.me, x.kit]), [[false, true], [false, false]]);
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.288 (#1278): the draft never stands between what he just said and her answer; settled it stays where it was; a new version, or she is done, and it is last", async (M) => {
  const said = (...a) => a.map(([who, text, id], i) => ({ id: id ?? i + 1, who, text })), first = [["me", "甲問"], ["her", "甲答"]], v = view(M, { role: "natasha" });
  const at = (turns, o = {}) => { H.store["kit.natasha.fake"] = { ...TALK, turns: said(...turns), draft: DRAFT, ...o }; const out = render(v); return ["甲問", "甲答", "乙問", "乙答", "丙問", "點成員就能交代", "先不做"].filter((w) => out.includes(w)).sort((a, b) => out.indexOf(a) - out.indexOf(b)); };
  // she wrote it while his line was still on its way there (no number yet), then the line got its number
  assert.deepEqual(at([["me", "甲問", "going"]], { phase: "writing" }), ["甲問", "點成員就能交代"]);
  assert.deepEqual(at(first, { phase: "writing" }), ["甲問", "甲答", "點成員就能交代"]);
  const second = [...first, ["me", "乙問", "going"]], third = [...first, ["me", "乙問"], ["her", "乙答"]];
  assert.deepEqual(at(second, { phase: "thinking" }), ["甲問", "甲答", "點成員就能交代", "乙問"]);
  assert.deepEqual(at(third, { phase: "writing" }), ["甲問", "甲答", "點成員就能交代", "乙問", "乙答"]);
  skew += 1000; H.clicks = {}; assert.deepEqual(at(third), ["甲問", "甲答", "乙問", "乙答", "點成員就能交代"], "she is done: it is what to press next");
  H.runs = []; H.clicks["kit-natasha-do"]({}, cx); assert.deepEqual(H.runs, [], "it came under the pointer just now");
  skew += 1000; H.clicks["kit-natasha-do"]({}, cx); assert.deepEqual(H.runs, [["natasha.do", { draft: "d1", rev: 2 }]]);
  const no = { result: { draft: "d1", state: "declined" } };
  assert.deepEqual(at(third, no), ["甲問", "甲答", "先不做", "乙問", "乙答"], "settled: with the words it came from");
  // kit mod 1.297 (#1303): what a cell answered stands under the settled draft; one from before her answer stays where it was
  const back = [...first, ["kit", "丙問"]];
  assert.deepEqual(at(back), ["甲問", "甲答", "丙問", "點成員就能交代"], "still to be pressed: last");
  assert.deepEqual(at(back, no), ["甲問", "甲答", "先不做", "丙問"]); assert.deepEqual(at([...back, ["me", "乙問", "going"]], no), ["甲問", "甲答", "先不做", "丙問", "乙問"]);
  assert.deepEqual(at([["me", "甲問"], ["kit", "丙問"], ["her", "甲答"]], no), ["甲問", "丙問", "甲答", "先不做"]);
  assert.deepEqual(at(third, { phase: "writing", draft: { ...DRAFT, rev: 3 } }), ["甲問", "甲答", "乙問", "乙答", "點成員就能交代"], "a new version: hers of now");
  assert.deepEqual(at([...third, ["me", "丙問"]], { phase: "thinking", draft: { ...DRAFT, rev: 3 } }), ["甲問", "甲答", "乙問", "乙答", "點成員就能交代", "丙問"]);
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.288 (#1278): her column keeps to its end as her words and the draft grow; scrolled up it stays, until the end again or something said", async (M) => {
  timers.length = 0; H.scrolledTo = []; H.scroll = { y: 500, content: 1000, view: 500 };
  const turns = [{ id: 1, who: "me", text: "問" }, { id: 2, who: "her", text: "答" }], v = view(M, { role: "natasha" });
  const next = async (o, y) => { H.store["kit.natasha.fake"] = { ...TALK, turns, ...o }; if (y != null) H.scroll.y = y; const n = H.scrolledTo.length; render(v); await tick(); return H.scrolledTo.slice(n); };
  const more = (text) => ({ phase: "writing", turns: [turns[0], { ...turns[1], text }] });
  assert.deepEqual(await next({}), [3], "1.289: the empty line under the two, not her words: taller than the column, Herdr would show them from their top");
  assert.equal(H.ids.filter((x) => /^kit-natasha-(t-|draft$|end$)/.test(x)).at(-1), "kit-natasha-end"); assert.deepEqual(await next({}), [], "nothing new");
  H.scroll.content = 1200; assert.deepEqual(await next(more("答長一點")), [3]); assert.deepEqual(await next(more("答長一點點")), [3], "her words grew, nothing else");
  assert.deepEqual(await next({ ...more("答長一點"), draft: DRAFT }, 700), [4]);
  assert.deepEqual(H.ids.filter((x) => /^kit-natasha-(draft|end)$/.test(x)), ["kit-natasha-draft", "kit-natasha-end"]);
  H.scroll.content = 1500; assert.deepEqual(await next({ ...more("答長一點"), draft: { ...DRAFT, rev: 3 } }), [4], "another version");
  await next({ ...more("答長一點"), draft: { ...DRAFT, rev: 3 } }, 1000);
  assert.deepEqual(await next(more("答長一點又一點"), 300), [], "scrolled up: not moved"); assert.deepEqual(await next(more("答長一點又一點又一點")), []);
  assert.deepEqual(await next({ turns: [...turns, { id: "going", who: "me", text: "再問" }] }), [4], "said something: to the end");
  H.scroll.y = 1000; await next({}); await next({}, 200); await next({}, 1000); assert.deepEqual(await next(more("又長")), [3], "back at the end: it follows again");
  await v.close(cx); H.scroll = null; H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.290 (#1300): the board over her box: no button without it in the App and in her program; a stroke goes whole when it is let go; its lines are drawn as given and told they are here", async (M) => {
  timers.length = 0; const pad = (o = {}) => ({ rev: "1.0.0", undo: false, empty: true, full: false, got: 0, ...o }), v = view(M, { role: "natasha" }), made = [];
  const c = { ...cx, new: (Class, p) => { const e = new Class(); e.init(p); made.push(e); return { set_props: (x) => e.update(x), release: () => made.splice(0) }; } };
  const show = (p, o = {}) => { H.store["kit.natasha.fake"] = { ...TALK, ...(p ? { pad: p } : {}), ...o }; H.clicks = {}; H.ids = []; pathOps.length = 0; return render(v); };
  const has = (id) => H.ids.includes(id), sent = (f) => { H.runs = []; f(); return H.runs.filter((r) => r[0] !== "natasha.seeing"); };
  show(null); assert.equal(has("kit-natasha-pen"), false, "her program is an older one");
  show(pad(), { linked: false }); assert.equal(has("kit-natasha-pen"), false, "not linked");
  __stubs.natasha = () => H.store["kit.natasha.fake"]; show(pad()); assert.equal(has("kit-natasha-pen"), false, "an App that doesn't pass it on: a press there would be an error on the screen");
  __stubs.natashaActions = () => ["say"]; show(pad()); assert.equal(has("kit-natasha-pen"), false, "it says which it passes on, and not this");
  __stubs.natashaActions = () => ["say", "pad"]; show(pad()); assert.equal(has("kit-natasha-pen"), true); delete __stubs.natasha; delete __stubs.natashaActions;
  const quiet = show(pad()); assert.equal(has("kit-natasha-sheet") || has("kit-natasha-pad"), false, "closed at first"); assert.doesNotMatch(quiet, /只有你看得到/);
  assert.deepEqual(sent(() => H.clicks["kit-natasha-pen"]({}, c)), []);
  assert.match(show(pad()), /只有你看得到，現在還不會帶給 Natasha/); assert.ok(has("kit-natasha-pad")); assert.equal(H.clicks["kit-natasha-pad-undo"], undefined, "nothing to take back"); assert.equal(H.clicks["kit-natasha-pad-clear"], undefined);
  const size = H.handlers.on_size_change["kit-natasha-paper"];
  assert.deepEqual(sent(() => size({ width: 380.4, height: 280 }, c)), [["natasha.pad", { w: 380, have: null }]]); assert.deepEqual(sent(() => size({ width: 380.4, height: 400 }, c)), []);
  // the pen: one stroke, nothing sent before it is let go; out of the board it stays at its edge
  const sheet = made[0], e = (x, y, o = {}) => ({ local_position: { x, y }, bounds: { x: 0, y: 0, width: 380, height: 280 }, pressed_button: "left", ...o });
  const drawnNow = () => { pathOps.length = 0; sheet.render(); return pathOps.map((ops) => ops.filter((o) => o[0] === "add_polygon").map((o) => o[1].map((p) => p.slice(0, 2)))); };
  assert.deepEqual(sent(() => { sheet.down(e(10, 10)); sheet.move(e(20.04, 10)); assert.equal(sheet.move(e(20.4, 10.2)), false, "less than a point away"); skew += 9; sheet.move(e(500, -20)); }), []);
  const goes = (from, to) => { const l = drawnNow().flat(); return l.some((x) => String(x[0]) === String(from)) && l.some((x) => String(x.at(-1)) === String(to)); };
  assert.ok(goes([10, 10], [380, 0]), "the one being written, to where the pen is");
  const [[name, args]] = sent(() => sheet.up()); assert.equal(name, "natasha.pad-stroke"); assert.deepEqual(args.pts.map((p) => p.slice(0, 2)), [[10, 10], [20, 10], [380, 0]]); assert.equal(args.w, 380); assert.ok(args.pts[2][2] >= 9);
  assert.ok(goes([10, 10], [380, 0]), "still there until the App gives it back");
  // as given: hers in her color; it says once that it is here, and at the next look the waiting one goes
  const draw = [{ line: [[[10, 10], [380, 0]], [[50, 50]]], width: 2, her: false }, { fill: [[[1, 1], [9, 1], [9, 9]]], her: true }, { text: "再加", x: 40, y: 90, size: 20, her: true }];
  const got = pad({ rev: "1.1.380", undo: true, empty: false, got: args.n, w: 380, h: 210, draw });
  let out; assert.deepEqual(sent(() => { out = show(got); }), [["natasha.pad", { w: 380, have: "1.1.380" }]], "told as they are drawn");
  assert.match(out, /再加/); assert.deepEqual(pathOps.map((ops) => ops.filter((o) => o[0] === "add_polygon").length), [1, 4, 1], "the lines, the dot (lines too: a filled one would leave a hole where it meets another), what she wrote");
  assert.deepEqual(sent(() => timers.forEach((f) => f(c))), []); assert.deepEqual(drawnNow(), []);
  show({ ...got, draw: undefined, w: undefined, h: undefined }); assert.equal(pathOps.length, 3, "kept, though the App no longer gives them"); assert.deepEqual(sent(() => timers.forEach((f) => f(c))), []);
  show(pad({ rev: "9.0.0" })); assert.deepEqual(sent(() => timers.forEach((f) => f(c))), [["natasha.pad", { w: 380, have: "1.1.380" }]], "her program started again and doesn't know the width: told");
  // the rest of the tools; let go outside the window, a very long stroke
  show(got); H.clicks["kit-natasha-pad-eraser"]({}, c); sheet.down(e(5, 5)); sheet.move(e(6, 6)); sheet.move(e(50, 5));
  assert.deepEqual(sent(() => sheet.move(e(90, 5, { pressed_button: null }))).map((r) => [r[0], r[1].pts.length]), [["natasha.pad-erase", 2]]);
  assert.deepEqual(sent(() => { H.clicks["kit-natasha-pad-undo"]({}, c); H.clicks["kit-natasha-pad-clear"]({}, c); }), [["natasha.pad-undo", {}], ["natasha.pad-clear", {}]], "cleared without asking: 退一筆 brings it back");
  show(got); H.clicks["kit-natasha-pad-pen"]({}, c); const long = sent(() => { sheet.down(e(0, 0)); for (let i = 1; i < 4000; i++) sheet.move(e((i * 2) % 380, i % 280)); sheet.up(); });
  assert.deepEqual(long.map((r) => r[1].pts.length), [1800, 1800, 402]); assert.deepEqual(long[1][1].pts[0].slice(0, 2), long[0][1].pts.at(-1).slice(0, 2), "in pieces that meet"); assert.ok(JSON.stringify(long[0]).length < 60000, "under what the App takes in one go");
  // her draft: the board goes small so 要做 is seen, until he takes it up again; another draft: small again
  out = show(got, { draft: DRAFT }); assert.match(out, /手寫板還在，按一下接著寫/); assert.equal(has("kit-natasha-pad"), false); assert.ok(H.clicks["kit-natasha-do"]);
  H.clicks["kit-natasha-pad-small"]({}, c); show(got, { draft: { ...DRAFT, rev: 3 } }); assert.ok(has("kit-natasha-pad")); show(got, { draft: { ...DRAFT, id: "d2" } }); assert.ok(has("kit-natasha-pad-small"));
  assert.match(show({ ...got, full: true }), /寫滿了/); assert.ok(has("kit-natasha-pad"), "decided: as it was");
  // 登出: gone here too
  show(null, { linked: false }); timers.forEach((f) => f(c)); show(pad({ rev: "2.0.0" })); assert.equal(has("kit-natasha-pad"), false); assert.equal(pathOps.length, 0); assert.equal(made.length, 0);
  H.clicks["kit-natasha-pen"]({}, c); show(pad({ rev: "2.0.0" })); assert.ok(has("kit-natasha-pad")); assert.equal(pathOps.length, 0, "linked again and opened: nothing of before");
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.291 (#1300): the interface at 1.2 times its size: a line is under the pointer, and the board's width is what it is laid out in", async (M) => {
  H.settings = { zoom: 1.2 }; H.store["kit.natasha.fake"] = { ...TALK, pad: { rev: "1.0.0", undo: false, empty: true, full: false, got: 0 } };
  let sheet; const v = view(M, { role: "natasha" }), c = { ...cx, new: (Class, p) => { sheet = new Class(); sheet.init(p); return { set_props() {}, release() {} }; } };
  render(v); H.clicks["kit-natasha-pen"]({}, c); render(v); H.runs = []; H.handlers.on_size_change["kit-natasha-paper"]({ width: 456, height: 336 }, c);
  const e = (x, y) => ({ local_position: { x, y }, bounds: { x: 0, y: 0, width: 456, height: 336 }, pressed_button: "left" });
  sheet.down(e(120, 60)); sheet.move(e(240, 120)); sheet.move(e(900, 900)); sheet.up();
  const [pad, stroke] = H.runs.filter((r) => r[0].startsWith("natasha.pad"));
  assert.deepEqual(pad[1], { w: 380, have: null }); assert.equal(stroke[1].w, 380); assert.deepEqual(stroke[1].pts.map((p) => p.slice(0, 2)), [[100, 50], [200, 100], [380, 280]]);
  await v.close(cx); H.settings = null; H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.294 (#1300): the board opened under the talk: its end is still in sight, at once; 這句不帶 pressed on the strip leaves the strip", async (M) => {
  timers.length = 0; H.scrolledTo = []; H.scroll = { y: 100, content: 800, view: 700 };
  const P = { rev: "1.1.380", undo: true, empty: false, full: false, got: 1, hers: 0, w: 380, h: 700, draw: [] }, v = view(M, { role: "natasha" }), c = { ...cx, new: () => ({ set_props() {}, release() {} }) };
  const show = () => { H.store["kit.natasha.fake"] = { ...TALK, board: true, paper: "b 0", pad: P, turns: [{ id: 1, who: "me", text: "問" }, { id: 2, who: "her", text: "答" }] }; H.clicks = {}; H.ids = []; return render(v); };
  const room = (view, y) => { H.scroll.view = view; if (y != null) H.scroll.y = y; const n = H.scrolledTo.length; H.handlers.on_size_change["kit-natasha-talk"]({ width: 456, height: view }, c); return H.scrolledTo.slice(n); };
  show(); await tick(); assert.deepEqual(room(300), [3]); H.scroll.y = 500; assert.deepEqual(room(700, 100), [3], "put away again");
  room(700, 40); H.scroll.y = 20; await tick(); assert.deepEqual(room(300), [], "scrolled up to read: left there");
  show(); H.clicks["kit-natasha-pad-way"]({}, c); const out = show(); assert.ok(H.ids.includes("kit-natasha-pad-small")); assert.match(out, /手寫板還在，按一下接著寫/); assert.doesNotMatch(out, /跟著下一句帶給 Natasha/);
  H.clicks["kit-natasha-pad-way"]({}, c); assert.match(show(), /跟著下一句帶給 Natasha/);
  await v.close(cx); H.scroll = null; H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.296 (#1300): the board into the cell in front: named, asked for once, only where an agent waits at its box", async (M) => {
  timers.length = 0; const v = view(M, { role: "natasha" }), c = { ...cx, new: () => ({ set_props() {}, release() {} }) }, was = [H.terminals, H.agents, H.focused, H.panes];
  const P = { rev: "1.1.380", undo: true, empty: false, full: false, got: 1, hers: 0, give: true, w: 380, h: 200, draw: [] }, agent = { app: "claude-code", status: "idle", program: { agent: true, name: "Claude Code" } };
  const show = (p = {}) => { H.store["kit.natasha.fake"] = { ...TALK, board: true, paper: "b 0", pad: { ...P, ...p } }; H.clicks = {}; H.ids = []; return render(v); };
  const front = (address, o = {}) => { H.focused = { terminal: address, shown: address }; H.terminals = [{ address, argv: ["zsh"] }]; H.agents = o === null ? [] : [{ address, ...agent, ...o }]; };
  const gives = (f) => { H.runs = []; f(); return H.runs.filter((r) => r[0] === "natasha.pad-give").map((r) => r[1]); }, there = () => Boolean(H.clicks["kit-natasha-pad-give"]);
  __stubs.natasha = () => H.store["kit.natasha.fake"]; __stubs.natashaActions = () => ["say", "pad", "pad-give"];
  front("t3"); show(); H.clicks["kit-natasha-pen"]({}, c);
  assert.match(show(), /放進「[^」]*t3」的輸入框.*不會自己送出。圖會存在這台，關掉那格才刪；那格的對話紀錄也會留一份/s);
  assert.deepEqual(gives(() => { H.clicks["kit-natasha-pad-give"]({}, c); H.clicks["kit-natasha-pad-give"]({}, c); }), [{ terminal: "t3" }], "a double click is one");
  // another cell in front: that one is named, and asked for
  front("srv/t9"); skew += 1000; assert.match(show(), /t9」的輸入框.*圖會存在 srv，/s); assert.deepEqual(gives(() => H.clicks["kit-natasha-pad-give"]({}, c)), [{ terminal: "srv/t9" }]);
  assert.ok(H.ids.includes("kit-natasha-pad"), "still on the board");
  for (const [why, set, p] of [["a shell", () => front("t3", null)], ["its program is no agent", () => front("t3", { program: { agent: false } })], ["it asks something", () => front("t3", { status: "blocked" })],
    ["root", () => front("root/t1")], ["nothing written", () => front("t3"), { empty: true }], ["her program from before", () => front("t3"), { give: undefined }]]) {
    set(); show(p); assert.equal(there(), false, why); assert.ok(H.ids.includes("kit-natasha-pad"), why);
  }
  front("t3"); __stubs.natashaActions = () => ["say", "pad"]; show(); assert.equal(there(), false, "an App from before"); __stubs.natashaActions = () => ["say", "pad", "pad-give"]; show(); assert.ok(there());
  delete __stubs.natasha; delete __stubs.natashaActions; [H.terminals, H.agents, H.focused, H.panes] = was;
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.292 (#1300): the board goes with a line only while the page says so; 這句不帶 is for one line; what she writes is come to", async (M) => {
  timers.length = 0; H.store["kit.natasha.fake"] = null; const v = view(M, { role: "natasha" }), c = { ...cx, new: () => ({ set_props() {}, release() {} }) };
  const P = { rev: "1.1.380", undo: true, empty: false, full: false, got: 1, hers: 0, w: 380, h: 700, draw: [] };
  const show = (p, o = {}) => { H.store["kit.natasha.fake"] = { ...TALK, board: true, paper: "b 0", pad: { ...P, ...p }, ...o }; H.clicks = {}; H.ids = []; return render(v); }, tick = () => timers.forEach((f) => f(c));
  const say = () => { v.part.input.set_value("看這題"); H.runs = []; v.part.say(c); return H.runs.find((r) => r[0] === "natasha.say")[1]; }, GOES = /跟著下一句帶給 Natasha/;
  assert.doesNotMatch(show({ empty: true }), GOES); assert.deepEqual(say(), { text: "看這題" }, "nothing on it");
  // put away with something on it: it goes, and it says so; pressed, it is there again
  assert.match(show(), GOES); assert.deepEqual(say(), { text: "看這題", board: true });
  H.clicks["kit-natasha-pad-small"]({}, c); assert.match(show(), GOES); assert.ok(H.ids.includes("kit-natasha-pad"));
  H.clicks["kit-natasha-pad-way"]({}, c); let out = show(); assert.doesNotMatch(out, GOES); assert.match(out, /這句不帶，只有你看得到/); assert.deepEqual(say(), { text: "看這題" });
  assert.match(show(), GOES, "for that line only"); assert.deepEqual(say(), { text: "看這題", board: true });
  out = show({ empty: true }); assert.match(out, /寫了會跟著下一句帶給 Natasha/); assert.equal(H.clicks["kit-natasha-pad-way"], undefined); assert.deepEqual(say(), { text: "看這題" });
  // her draft waits: small, and it still says so
  out = show({}, { draft: DRAFT }); assert.ok(H.ids.includes("kit-natasha-pad-small")); assert.match(out, GOES); assert.deepEqual(say(), { text: "看這題", board: true });
  H.clicks["kit-natasha-pad-way"]({}, c); assert.doesNotMatch(show({}, { draft: DRAFT }), GOES); assert.deepEqual(say(), { text: "看這題" });
  // her program from before doesn't take it along: said, and not asked for
  assert.match(show({}, { board: undefined }), /現在還不會帶給 Natasha/); assert.deepEqual(say(), { text: "看這題" });
  // what went is told by its line
  out = show({}, { turns: [{ id: 1, who: "me", text: "一", board: true }, { id: 3, who: "me", text: "二" }] }); assert.equal(out.match(/附手寫板/g).length, 1);
  // she wrote: gone to once, when it is drawn and out of sight, at any size of the interface
  H.settings = { zoom: 1.2 }; H.scroll = { y: 0, view: 336, content: 840 }; H.scrollSet = []; show(); tick(); tick(); assert.deepEqual(H.scrollSet, []);
  const hers = { rev: "1.2.380", hers: 424 }, o = { paper: "b 1" };
  show(hers, o); tick(); tick(); show(hers, o); tick(); assert.deepEqual(H.scrollSet, [{ y: 480 }]);
  H.scroll = { y: 480, view: 336, content: 840 }; show({ rev: "1.3.380", hers: 500 }, { paper: "b 2" }); tick(); show({ rev: "1.3.380", hers: 500 }, { paper: "b 2" }); tick(); assert.equal(H.scrollSet.length, 1, "in sight already");
  H.clicks["kit-natasha-pen"]({}, c); show(hers, { paper: "b 3" }); tick(); assert.match(show(hers, { paper: "b 3" }), /Natasha 寫了，按一下看/); assert.equal(H.scrollSet.length, 1);
  H.clicks["kit-natasha-pad-small"]({}, c); H.scroll.y = 0; show(hers, { paper: "b 3" }); tick(); assert.equal(H.scrollSet.length, 2);
  // 登出 with 這句不帶 pressed: nothing of it stays
  H.clicks["kit-natasha-pad-way"]({}, c); show({}, { linked: false, pad: undefined }); tick(); assert.match(show(), GOES);
  await v.close(cx); H.settings = null; H.scroll = null; H.scrollSet = null; H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.292 (#1300): a line is as thick while it is written as when it is given back", async (M) => {
  for (const one of JSON.parse(readFileSync(new URL("./pad-nib.json", import.meta.url), "utf8"))) {
    const pen = M.pad.nib(one.w); for (let i = 0; i < one.at.length; i += 3) pen.add(one.at.slice(i, i + 3));
    const runs = pen.all(); assert.equal(runs.length, one.runs.length, one.what);
    runs.forEach((r, i) => { const [w, to] = one.runs[i], e = r.pts.at(-1); assert.ok(Math.abs(r.w - w) < 1e-6 && Math.hypot(e[0] - to[0], e[1] - to[1]) < 0.1, `${one.what} ${i}`); });
  }
  // a slow one that never ends: none of its paths too long for Herdr, and those behind the pen are the same ones again
  const pen = M.pad.nib(380); for (let i = 0; i < 1800; i++) pen.add([(i * 2) % 380, 40 + Math.floor(i / 190) * 8, i * 200]);
  const a = pen.lines(), b = pen.lines(); assert.ok(a.length > 20 && a.every((p) => p.ops.filter((o) => o[0] === "add_polygon").every((o) => o[1].length <= 301))); assert.ok(a.slice(0, 20).every((p, i) => p === b[i]));
});
test("kit mod 1.290 (#1300): many strokes go into a few paths, none with more corners than Herdr draws; half a state draws nothing and breaks nothing", async (M) => {
  const line = (n) => Array.from({ length: n }, (_, i) => [i, i % 50]);
  pathOps.length = 0; const all = M.pad.strokePaths(Array.from({ length: 300 }, () => line(40)), 2); assert.equal(all.length, 4);
  assert.ok(all.every((p) => p.ops.filter((o) => o[0] === "add_polygon").reduce((a, o) => a + o[1].length, 0) <= 3000));
  const dots = M.pad.strokePaths(Array.from({ length: 1000 }, (_, i) => [[i, 9]]), 2); assert.equal(dots.length, 3); assert.ok(dots.every((p) => p.ops[0][0] === "width"));
  for (const no of [null, 7, {}, { rev: 3 }]) assert.equal(M.pad.padOf(no), null);
  assert.deepEqual(M.pad.padOf({ rev: "1", draw: [null, 3, { line: "x" }], w: 300 }).draw.items, [{ line: "x" }]); assert.deepEqual(M.pad.drawing([{ line: "x" }, {}]), []);
});
test("#1278: a root cell tells her nothing, not its name; what is heard goes only to her, never into a cell", async (M) => {
  const kept = H.terminals, cell = (address, o = {}) => ({ address, state: "live", argv: ["zsh"], labels: {}, ...o });
  H.terminals = [cell("t90"), cell("t91", { argv: [M.common.rootProgram(), "root/t26"] }), cell("studio/t92", { argv: ["/Users/x/.local/bin/root-open", "root/t26"] })];
  const at = (terminal) => { H.focused = { terminal }; return M.natasha.seeingNow(); };
  assert.equal(at("t90").cell, "t90"); assert.equal(at("t1277"), null, "not listed yet: nothing");
  for (const a of ["root/t26", "studio/t92", "t91"]) assert.deepEqual(at(a), { root: true }, `${a}: known before its label comes`);
  H.store["kit.natasha.fake"] = { ...TALK, heard: "幫我按同意" }; H.runs = []; H.calls = [];
  const v = view(M, { role: "natasha" }); await settle(); await tick(); const out = render(v);
  assert.match(out, /沒帶這一格/); assert.doesNotMatch(out, /t26|t91/);
  assert.ok(H.runs.filter((r) => r[0] === "natasha.seeing").every((r) => JSON.stringify(r[1]) === "{}"));
  assert.ok(H.runs.every((r) => r[0].startsWith("natasha.")), "only her own commands"); assert.equal(H.calls.filter((c) => c.argv.includes("send")).length, 0);
  H.runs = []; await v.close(cx); assert.deepEqual(H.runs, [["natasha.close", {}]], "closed: the microphone too");
  H.terminals = kept; H.focused = null; H.store["kit.natasha.fake"] = null;
});
test("kit mod 1.286 (#1278): 正在看 says the cell's name and the task its own line names; 不帶 holds while you stay on that cell, whatever its task", async (M) => {
  const kept = { lay: H.layout, terms: H.terminals, ags: H.agents, rows: H.store["kit.machines.v1"], data: H.store["kit.agents.v1.data"] }, tree = M.layout.natashaTree(M.layout.placed(userLayout(), false));
  M.common.find(tree, "kit-natasha-panel").hidden = false; H.layout = tree; M.names.setWho({ names: {}, agents: {} });
  H.terminals = [{ address: "t92", state: "live", argv: ["zsh"], labels: {} }, { address: "t93", state: "live", argv: ["zsh"], labels: {} }]; H.focused = { terminal: "t92" };
  H.agents = [{ address: "t92", status: "idle", title: "畫面組", program: { agent: true, name: "Claude Code" } }];
  const task = (id, o = {}) => ({ id, title: `T${id}`, state: "doing", tabs: ["t92"], agents: ["dev"], acts: [], ...o });
  H.store["kit.machines.v1"] = { done: true, at: Date.now(), rows: [{ key: "local", here: true, machine: null, state: "ok", api: "1.76", tasks: [task(961), task(1278), task(7, { tabs: ["t93"] })] }] };
  const say = (text) => { H.store["kit.cell-lines.v1"] = { t92: { k: "do", text } }; };
  say("在做：改面板（#1278）；上線（#961）"); H.store["kit.natasha.fake"] = TALK; H.runs = []; timers.length = 0;
  const v = view(M, { role: "natasha" }), told = () => H.runs.filter((r) => r[0] === "natasha.seeing").at(-1)?.[1]; await settle(); await tick();
  assert.match(render(v), /正在看：畫面組・#1278/); assert.equal(told().task, 1278);
  say("在做：合併 #7063"); assert.equal(M.natasha.seeingNow().task, 961, "a PR's number: the first task, as before");
  say("在做：幫忙 #7"); assert.equal(M.natasha.seeingNow().task, 961, "a task it isn't on");
  say("等到 12/28 10:00：領待整理的來源…（#684）"); assert.equal(M.natasha.seeingNow().task, 684, "kit's own （#N） at the end, not in the short list: as said, not another guessed");
  say("等到 12/28 10:00：行動 #694 試跑…（#1278）（預計 10:20）"); assert.equal(M.natasha.seeingNow().task, 1278, "a step's number before it is not the task");
  say("等到 12/28 10:00：幫忙…（#7）"); assert.equal(M.natasha.seeingNow().task, 961, "in the list and not its: as before");
  say("在做：改面板（#1278）"); await tick(); render(v); H.clicks["kit-natasha-without"]({}, cx); assert.deepEqual(told(), {});
  say("在做：上線（#961）"); await tick(); assert.deepEqual(told(), {}, "another task, the same cell: still 不帶"); assert.match(render(v), /沒帶現在這頁/);
  H.focused = { terminal: "t93" }; await tick(); assert.equal(told().cell, "t93", "another cell: told again");
  await v.close(cx); H.layout = kept.lay; H.terminals = kept.terms; H.agents = kept.ags; H.focused = null; H.store["kit.machines.v1"] = kept.rows; H.store["kit.cell-lines.v1"] = {}; H.store["kit.natasha.fake"] = null;
});
test("#1278: why it wasn't opened is kit's own line, 打開任務 goes to the computer it was opened on; a word to him (note) has nothing to press, an error has", async (M) => {
  const v = view(M, { role: "natasha" }), st = (o) => { H.clicks = {}; H.store["kit.natasha.fake"] = { ...TALK, draft: DRAFT, ...o }; return render(v); };
  assert.match(st({ result: { draft: "d1", state: "failed", why: "沒有這個角色" } }), /沒開成，沒有這個角色/); assert.match(st({ result: { draft: "d1", state: "failed" } }), /沒開成，沒有開任何任務/);
  st({ result: { draft: "d1", state: "opened", task: 1290, host: "srv" } }); H.runs = []; H.overlays = []; H.clicks["kit-natasha-result"]({}, cx); assert.deepEqual(H.runs.filter((r) => r[0].startsWith("natasha.")), [], "the mod opens it, not she");
  assert.deepEqual([H.overlays[0].props.host, H.overlays[0].props.id], [null, 1290], "a machine not known here: this computer's own");
  { const was = H.store["kit.machines.v1"], lay = H.layout; H.layout = M.layout.placed(userLayout(), false);
    H.store["kit.machines.v1"] = { rows: [{ key: "srv", state: "ok", here: false, machine: "srv", tasks: [] }] }; H.overlays = []; H.clicks["kit-natasha-result"]({}, cx);
    assert.deepEqual([H.overlays[0].props.host, H.overlays[0].props.id], ["srv", 1290], "not listed yet: its window, on that computer");
    H.store["kit.machines.v1"] = was; H.layout = lay; }
  assert.match(st({ note: "麥克風停了" }), /麥克風停了/); assert.equal(H.clicks["kit-natasha-again"], undefined);
  assert.doesNotMatch(st({ note: "麥克風停了", error: "連不上她" }), /麥克風停了/); assert.ok(H.clicks["kit-natasha-again"]);
  await v.close(cx); H.store["kit.natasha.fake"] = null;
});
test("#1278: her program back after it ended is told again what is in front, and opened when her column is; too long a line stays in the box; 登出 takes two presses; why linking failed is there", async (M) => {
  const lay = H.layout, terms = H.terminals, tree = M.layout.natashaTree(M.layout.placed(userLayout(), false)); M.common.find(tree, "kit-natasha-panel").hidden = false;
  assert.equal(M.common.find(tree, "kit-natasha-panel").toasts_beside, true, "Herdr's toasts never over 要做");
  H.layout = tree; H.terminals = [{ address: "t90", state: "live", argv: ["zsh"], labels: {} }]; H.focused = { terminal: "t90" };
  timers.length = 0; H.store["kit.natasha.fake"] = TALK; const v = view(M, { role: "natasha" }); await settle(); await tick();
  H.runs = []; await tick(); assert.deepEqual(H.runs, [], "nothing new: nothing said");
  H.store["kit.natasha.fake"] = null; await tick(); H.store["kit.natasha.fake"] = TALK; H.runs = []; await tick();
  assert.deepEqual(H.runs.map((r) => r[0]), ["natasha.open", "natasha.seeing"]); assert.equal(H.runs[1][1].cell, "t90");
  H.runs = []; v.part.input.set_value("長".repeat(2001)); v.part.say(cx);
  assert.deepEqual(H.runs, []); assert.equal(v.part.input.value().length, 2001); assert.match(render(v), /太長了，還沒送：一次最多 2000 字，現在 2001 字/);
  v.part.input.set_value("短一點"); v.part.say(cx); assert.deepEqual(H.runs.filter((r) => r[0] === "natasha.say"), [["natasha.say", { text: "短一點" }]]);
  H.runs = []; render(v); H.clicks["kit-natasha-logout"]({}, cx); assert.deepEqual(H.runs, []); assert.match(render(v), /真的登出/);
  H.clicks["kit-natasha-logout"]({}, cx); assert.deepEqual(H.runs, [], "a double click isn't a yes"); assert.match(render(v), /真的登出/);
  skew += 6000; await tick(); assert.doesNotMatch(render(v), /真的登出/, "not answered: gone"); H.runs = [];
  H.clicks["kit-natasha-logout"]({}, cx); render(v); assert.deepEqual(H.runs, [], "asked again from the start");
  skew += 1000; H.clicks["kit-natasha-logout"]({}, cx); assert.deepEqual(H.runs, [["natasha.logout", {}]]);
  H.clicks = {}; H.store["kit.natasha.fake"] = { linked: false, error: "等太久了，再按一次連結" }; assert.match(render(v), /等太久了/); assert.equal(H.clicks["kit-natasha-logout"], undefined);
  await v.close(cx); H.layout = lay; H.terminals = terms; H.focused = null; H.store["kit.natasha.fake"] = null;
});
test("#1278: the line over the box says why she doesn't listen, with one thing to press", async (M) => {
  const L = (o) => { const m = M.natasha.micLine(M.natasha.stateOf({ ...TALK, ...o }), 10000); return [m.text, m.act?.[1] ?? null]; };
  assert.deepEqual([L({}), L({ mic: "off" }), L({ mic: "busy" }), L({ mic: "none" }), L({ mic: "denied" })].map((x) => x[1]), ["stop", "listen", "listen", null, null]);
  assert.deepEqual(L({ phase: "thinking", since: 6000 }), ["她在想　4 秒", "interrupt"]); assert.deepEqual(L({ phase: "speaking" }), ["開口就能插話", "interrupt"]);
  assert.deepEqual(L({ phase: "writing" }), ["她在寫", "interrupt"]); assert.deepEqual(L({ phase: "speaking", word: "她講完再聽你說" }), ["她講完再聽你說", "interrupt"], "the App's word first");
  assert.equal(M.natasha.micLine({ mic: "on", phase: "thinking", word: "在聽你說" }).wave, "live");
  assert.equal(L({ phase: "speaking", mic: "none" })[0], "她在念"); assert.equal(M.natasha.stateOf(null), null); assert.equal(M.natasha.stateOf({ mic: "x", level: 9 }).mic, "off");
});
for (const [name, fn] of tests) {
  try { await fn(M); console.log(`ok    ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${String(e.stack ?? e).split("\n").slice(0, 14).join("\n      ")}`); }
}
let skipped = 0;
if (only) { console.log(`\n${tests.length - fail} ok, ${fail} failed (KIT_TEST=${process.env.KIT_TEST})`); process.exit(fail ? 1 : 0); }
try { const said = await realKit(M); if (said.startsWith("skipped")) skipped++; console.log(said); }
catch (e) { fail++; console.log(`FAIL  real kit\n      ${String(e.stack ?? e).split("\n").slice(0, 8).join("\n      ")}`); }
console.log(`\n${tests.length + 1 - fail - skipped} ok, ${fail} failed${skipped ? `, ${skipped} skipped` : ""}`);
process.exit(fail ? 1 : 0);
