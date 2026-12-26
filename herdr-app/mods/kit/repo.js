// Roles "repo", "repo-toggle" and "editor" of the kit mod (see main.js).
//   repo (default)  the repository (倉庫): the sources' rules / skills / MCP on this computer, to read, edit, add
//                   (kit new, kit collect) and send (kit push, after a --dry-run you confirm). The sources are the same
//                   on every machine: what is sent reaches the others with kit sync.
//   repo-toggle     the tab-bar button that shows or hides the panel (reads the panel's data, never loads)
//   editor          one file of the repository in its own big window (放大)
//   The fourth tab, 各機器 (every machine's kit, what it lacks, the approved commits), is machines.js.
// Everything goes through the kit command (common.js: kit from PATH, after kit api said it is new enough), and only
// its JSON is read (kit list --json, kit push --json, kit collect --look); its words for people are shown as they are. Where
// the panel sits in the layout, and 放進上排 / 更新版面: layout.js. The shared state keys are in common.js.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, TextareaState, Textarea } from "gpui-base";
import { exec, run, window, readTextFile, writeTextFile, closeOverlay, openOverlay, appHome, notify, props as blockProps } from "herdr";
import { DATA, LOAD, EDITORS, NODES, MSG, KIT_TAB, fs, mono, stop, slash, shortDir, clean, spin, waiting, find, textBlock, copyOnRight, btn, loadChanges, versionLabel, changesOpen, changesBox, busyNow, dropStaleBusy, takeBusy, giveBusy, markChanged, kit, kitJson, apiState, apiKnown, apiAtLeast, checkApi, apiCard, messageBox, problemCard, versionCard, squeeze, newEditor, liveEditors, BUILD, PUSH_CHECK, checkProblems, checkLine, localGet, localSet, kitAction, loadNewest, loadingNow, isWindows, lockFrom, urlId, groupRows, collectedFrom, reloadAfter, OUTDATED, OUTDATED_TTL, outdatedFrom, outdatedOf, outdatedDone, outdatedLater, outdatedRemind, ALLOW_ASK, devFile, asksFrom, allowAdd, askDrop, partsLine, readShared, sendWord, theme, layout, shared, setShared } from "./common.js";
export { lockFrom, urlId, groupRows };
import { layoutNeeds, moveIntoBar } from "./layout.js";
import { machinesTab, loadMachines, machinesDue, machinesLoading, agoText } from "./machines.js";
import { versionText } from "./versions.js";

const LONG = 600000, SHORT = 120000; // how long kit sync / push, and the other actions, may take
const DIFF_COMMITS = 20, DIFF_LINES = 150;   // 看改了什麼: commits listed, lines of one file's diff drawn
const STALE = 60000, LOAD_TTL = 90000;
// 收進來（N 個） under way: { url, id, source, allow, todo: [{ name, path }], total, ok: [names], bad: [lines], build }.
// Shared, so it outlives the build that ran it: a reload of the mod (someone saving a file in it) or a restart ends that
// build's task mid-run, and the panel goes on with what is left (the one in flight then goes last: its kit may still
// be finishing). 39 skills take minutes; twice an edit had stopped a run, silently, a few in.
const COLLECT = "kit.collecting";
const SIGN_HINT = "kit.signHint";   // after 收進來 sent a source this computer signs for: { source, cmd, at }, until closed
// the command to sign SOURCE (kit api 1.8 remembers the approvals repo and key), when this computer signs for it
// (kit list --json's sign names it); else null
export function signHint(d, source) {
  const s = d?.sign;
  if (!s || !Array.isArray(s.approved) || !s.approved.some((a) => a?.name === source)) return null;
  const dir = (d.sources ?? []).find((x) => x.name === source)?.dir;
  if (!dir) return null;
  return `kit approve ${/^[A-Za-z0-9_./~-]+$/.test(dir) ? dir : `'${dir.replace(/'/g, "'\\''")}'`} --push`;
}
const PUSH_KIND = { pr: "團隊 · 送出要審", direct: "自己的 · 直接推" };
// whether 送出 would go, asked by itself (kit push --dry-run: kit check, about a minute on a big source) once the
// changed files are other ones than last asked (a collect, a new file), so a change that can't be sent is said at
// once, not first when you press 送出. Its answer stays until the files change; one copy asks (busy, for CHECK_TTL).
const CHECK_TTL = 300000;
// 送出 under way, in steps (kit says nothing while it runs, and a big source takes minutes): { name, step, of, text, started }
const secsText = (secs) => (secs >= 60 ? `${Math.floor(secs / 60)} 分 ${secs % 60} 秒` : `${secs} 秒`);
export function stageText(st, now = Date.now()) {
  if (!st) return "";
  const secs = Math.max(0, Math.round((now - (st.started ?? now)) / 1000));
  return `${st.of > 1 ? `${st.step}/${st.of} ` : ""}${st.text} · 已 ${secsText(secs)}`;
}
// kit mod 1.105 (#252 jay: 自動吧): kit 0.32.33 (kit api 1.62) sends clean changes by itself (kit push --auto, from Claude's
// Stop hook) and says how far each push is (kit push --status). Then 現在送 is kit push alone (no dry run, no 確定送出), and
// a push under way, ours or --auto's, shows kit's own step and seconds, read every 2 s from the timer. An older kit: the
// old 送出 → 確定送出, as it was.
const PUSH_STATUS = "kit.pushStatus.v1";   // { at, asking, list: kit push --status's pushes }
const PUSH_NOW = "kit.pushNow.v1";         // source -> { at, build, done: { ok, text, at } | null }: a 現在送 started here
// asked every 2 s only while a push is known to go (a 現在送 from here, or kit's last answer has one not done); else every
// 30 s, enough to notice an --auto push starting (a kit every 2 s on a busy Mac just for unsent changes is too much)
const PUSH_EVERY = 2000, PUSH_IDLE = 30000, PUSH_SHOWN = 10000, PUSH_OLD = 3600000;
const pushAuto = () => apiAtLeast(null, 62);
// a push's end in plain words: kit push --status's result, or kit push --json's answer (pushJson)
export function pushDoneText(r, text = "") {
  if (r?.error) return { ok: false, text: `沒送出：${r.error}` };
  if (r?.sent) return { ok: true, text: r.pr_url ? `送出了，開了 PR：${r.pr_url}（合併、kit sync 之後才回到這裡）` : "送出了" };
  return { ok: true, text: text && text !== "送出了" ? text : "沒有要送的，已經都送出去了" };
}
// one source's push line -> { kind: run | stalled | done, text, step, of, ok } or null. st: its kit push --status entry
// (dry runs, the 送不出去 check's, aren't shown; one an hour quiet is old); mine: a 現在送 from here (PUSH_NOW). A done
// one shows PUSH_SHOWN, then goes
export function pushView(st, mine, now = Date.now()) {
  if (mine?.done && now - mine.done.at < PUSH_SHOWN) return { kind: "done", ok: mine.done.ok, text: mine.done.text };
  const going = mine && !mine.done && mine.build === BUILD && now - mine.at < LONG;
  // an entry from before this press (the file is written again once kit starts) doesn't count
  if (!st || st.dry_run || now - (st.beat ?? 0) > PUSH_OLD || (going && (st.started ?? 0) < mine.at - 5000)) st = null;
  if (st && !st.done) {
    if (st.stalled) return { kind: "stalled", text: `好像卡住了（${secsText(Math.max(0, Math.round((now - (st.beat ?? now)) / 1000)))}沒動靜）` };
    return { kind: "run", step: st.step, of: st.of, text: stageText({ step: st.step, of: st.of, text: st.text, started: st.started }, now) };
  }
  if (going) return { kind: "run", step: 0, of: 0, text: stageText({ of: 1, text: "開始送出", started: mine.at }, now) };
  if (st?.done && now - (st.beat ?? 0) < PUSH_SHOWN) return { kind: "done", ...pushDoneText(st.result, st.text) };
  return null;
}
// the sources whose push (not a dry run) ended since the last read: the list is read again
// how long until kit push --status is asked again: PUSH_EVERY while a push goes (mine: PUSH_NOW), else PUSH_IDLE
export function pushEvery(list, mine, now = Date.now()) {
  const going = Object.values(mine ?? {}).some((m) => !m.done && m.build === BUILD && now - m.at < LONG)
    || (list ?? []).some((e) => !e.dry_run && !e.done && now - (e.beat ?? 0) <= PUSH_OLD);
  return going ? PUSH_EVERY : PUSH_IDLE;
}
export function pushFinished(prev, next, now = Date.now()) {
  return (next ?? []).filter((e) => !e.dry_run && e.done && now - (e.beat ?? 0) < 60000
    && !(prev ?? []).some((p) => p.source === e.source && p.done && p.started === e.started)).map((e) => e.source);
}
export function checkDue(x, c, now = Date.now()) {
  if (!x) return false;
  if (c?.busy && now - (c.started ?? 0) < CHECK_TTL) return false;
  return !c || c.sig !== x.sig || c.busy === true;
}
// a source's answer that still fits its changed files, and says it can't go (null: none, or it can)
export function checkBad(d, name) {
  const x = (d?.dirty ?? []).find((y) => y.name === name), c = (shared(PUSH_CHECK) ?? {})[name];
  return x && c && !c.busy && c.sig === x.sig && c.ok === false ? c : null;
}

// The repository: kit list --json on this computer. kit says what kit push would send: per source (changed: its
// files, agents/… being agents) and per item (changed). An item's place in its source (rel) is only shown.
async function loadRepo() {
  const { data: d, error } = kitJson(await kit(["list", "--json"], 60000), "kit list --json"), at = Date.now();
  if (error) return { key: "repo", error: error.message, code: error.code, at };
  const sources = (d.sources ?? []).map((s) => ({ ...s, changed: Array.isArray(s.changed) ? s.changed : [] }));
  // what kit collect took from whom (third_party.lock), for the 收來的 groups
  const locks = await collectedFrom(sources);
  const items = (d.items ?? []).filter((i) => i.kind !== "agent").map((i) => {
    // Windows paths come with \; compared as /. Only for showing where the file is: nothing depends on it
    const s = sources.find((x) => x.name === i.source), dir = s?.dir ? slash(s.dir) + "/" : "", p = slash(i.path);
    const from = i.kind === "skill" || i.kind === "plugin" ? locks[i.source]?.[i.name] ?? "" : "";
    return { ...i, rel: dir && p.startsWith(dir) ? p.slice(dir.length) : "", changed: i.changed === true, src: i.source, from };
  });
  const dirty = sources.map((s) => ({ name: s.name, push: s.push ?? null,
    items: s.changed.filter((f) => !f.startsWith("agents/")).length, agents: s.changed.filter((f) => f.startsWith("agents/")).length,
    sig: [...s.changed].sort().join("\n") }))
    .filter((x) => x.items + x.agents > 0);
  return { ...d, key: "repo", at, items, sources, dirty };
}
// 有改動 30 分鐘還沒送出: a reminder from any pane header's timer (header.js), so the panel needn't be open. kit is
// asked at most every 5 minutes, this computer only (the panel's own load counts). Herdr's toast carries one click, no
// buttons: it opens this panel (送出 is the yellow strip's) and the reminder comes again 2 hours later while unsent.
// shortcut: first seen / remind-again are shared state, which an app restart may clear (the 30 minutes start over); keep them in kit if that matters
export const UNSENT = "kit.unsent.v1";   // { at: last look, src: { source: { since, until } } }
const UNSENT_EVERY = 300000, UNSENT_AFTER = 1800000, UNSENT_AGAIN = 7200000;
// -> { state, tell: the sources to remind of now }; a source no longer dirty (sent) is forgotten
export function unsentStep(old, dirty, now = Date.now()) {
  const src = {}, tell = [];
  for (const x of dirty ?? []) {
    const s = { since: old?.src?.[x.name]?.since ?? now, until: old?.src?.[x.name]?.until ?? 0 };
    if (now - s.since >= UNSENT_AFTER && now >= s.until) { tell.push(x.name); s.until = now + UNSENT_AGAIN; }
    src[x.name] = s;
  }
  return { state: { ...(old ?? {}), src }, tell };
}
function unsentTell(d) {
  if (!d || d.error) return;
  const { state, tell } = unsentStep(shared(UNSENT), d.dirty);
  setShared(UNSENT, state);
  for (const name of tell) notify({ title: `${name} 有改動 30 分鐘還沒送出：其他機器拿不到`, body: `點這裡打開 Kit 面板，按黃色那條的「${sendWord()}」（沒送的話 2 小時後再提醒）`,
    level: "warning", timeout: 20000, action: { name: "layout.show", args: { id: NODES.repo } } });
}
export function unsentTick(cx, now = Date.now()) {
  if (now - (shared(UNSENT)?.at ?? 0) < UNSENT_EVERY || busyNow() || loadingNow(LOAD, LOAD_TTL)) return;
  const a = apiKnown(null);
  if (!a) return checkApi(null, cx);
  if (!a.ok) return;
  setShared(UNSENT, { ...(shared(UNSENT) ?? {}), at: now });
  const d = readShared(DATA);
  if (d && !d.error && d.at > 0 && now - d.at < UNSENT_EVERY) return unsentTell(d);
  cx.spawn(async () => unsentTell(await loadNewest(LOAD, DATA, loadRepo)));
}
// a skill kit collect --look found: why it can't be collected (null: it can), as the card says it
export function collectBlock(x, lk) {
  if (!x?.license) return "沒有 LICENSE";
  if (!x.valid) return "名字不行";
  if (x.exists === "own") return "已經有同名的";
  if (lk && !lk.allowed && !lk.can_allow) return "不在允許清單";
  return null;
}
// kit push --to <source> [--dry-run] --json -> { ok, files (what it sends, as one string to compare), sent, push,
// text (kit's own words, stderr), code (kit's error code, when it failed) }
async function pushJson(name, dry, ttl) {
  const r = await kit(["push", "--to", name, ...(dry ? ["--dry-run"] : []), "--json"], ttl);
  const { data, error } = kitJson(r, "kit push --json"), said = clean(r.err ?? "");
  if (error) return { ok: false, files: "", sent: false, code: error.code, why: error.message, text: said || error.message };
  const files = Array.isArray(data.files) ? data.files : [];
  return { ok: files.length > 0, files: JSON.stringify(files), sent: data.sent === true, push: data.push, prUrl: data.pr_url ?? null,
    text: said || (files.length ? files.join("\n") : "沒有要送的") };
}
// 貼上設定 (kit new mcp --config): the kinds of server, kit's error codes in plain words, and what comes after
const TYPE_NAME = { stdio: "在這台跑的程式（stdio）", http: "網址（http）", sse: "網址（sse）" };
function pasteError(e) {
  const plain = {
    several_servers: "貼上的設定裡有好幾個 server：點一個（只會建那一個）。",
    not_found: "上面寫的名字不在貼上的設定裡：點設定裡有的一個，或把名字清掉。",
    bad_config: "kit 看不懂貼上的設定（或裡面有 kit 不收的東西）：",
    no_name: "設定裡沒有 server 的名字：在上面寫一個名字（小寫英文、數字和 -）。",
    bad_name: "名字只能用小寫英文、數字和 -。",
    exists: "已經有同名的 mcp 了：換一個名字。",
    not_init: "這台還沒設定 kit。",
    no_source: "沒有可以放的來源。",
  }[e.code];
  if (!plain) return e.message;
  return e.code === "bad_config" ? `${plain}${e.message}` : `${plain}\n（kit：${e.message}）`;
}
// after 建立: the file is only in this computer's source until it is sent; then each place that wants it adds it
function pasteNext(x) {
  return ["接下來：",
    `1. 檢查上面的檔案，在黃色那條按「${sendWord()}」：送進來源（${x.source}），其他電腦 kit sync 後才有。`,
    "2. 要用它的地方按「加進來」（整個帳號，或在某個資料夾的 Kit 清單按「加到這個資料夾」）。",
    ...((x.packages ?? []).some((p) => p.version && !p.bad) ? [`3. 每台電腦在 MCP 清單按「裝套件」（kit install-deps mcp ${x.name}）：裝好之後不用每次啟動時下載。`] : []),
    ...((x.vars ?? []).length ? [`${(x.packages ?? []).some((p) => p.version && !p.bad) ? 4 : 3}. 每台電腦設好環境變數 ${x.vars.join("、")}（值不會進來源）。`] : [])];
}
// The paste goes to kit in a file, never as an argument (kit.cmd on Windows mangles quotes in arguments): one file in
// this app's own folder, written just before kit runs and blanked as soon as kit has read it (it may hold a token until
// kit has replaced it with ${VAR}). A task is cancelled when its copy closes (Herdr quits, another layout, the window
// closed): then its finally never runs, so close() blanks it too, and the next start blanks one left over.
export const PASTE_LABELS = ["看設定", "建立"];   // the actions (the lock's label) that use the paste file
export function pastePath() {
  const sep = isWindows() ? "\\" : "/";
  return `${String(appHome()).replace(/[\\/]+$/, "")}${sep}kit-tmp${sep}mcp-paste.txt`;
}
// Blank the paste file: what is in it now, read again (what was written may not read back the same, e.g. a lone
// surrogate comes back as U+FFFD), replaced by "". -> null: blank, or not there; else why it couldn't be
export async function blankPaste(file) {
  let why = "";
  for (let i = 0; i < 3; i++) {
    try {
      const now = await readTextFile(file);
      if (!now) return null;
      await writeTextFile(file, "", now);
      return null;
    } catch (e) { why = String(e?.message ?? e); }
  }
  return why || "不知道為什麼";
}
// Mac / Linux: kit-tmp only its owner can open (0700) and the file only its owner can read (0600), before anything is
// written in it (writeTextFile keeps a file's permissions when it replaces it). Windows: appHome is in the user's
// profile (AppData\Roaming), which only that user (and the administrators) can open already: nothing to do.
async function privatePaste(file) {
  if (isWindows()) return;
  const dir = file.slice(0, file.lastIndexOf("/"));
  const r = await exec("sh", ["-c", 'umask 077 && mkdir -p "$1" && chmod 700 "$1" && touch "$2" && chmod 600 "$2"', "sh", dir, file], { timeout: 10000 });
  if (r.code !== 0) throw new Error(`${dir} 沒辦法設成只有自己能讀，貼上的設定沒寫進去（${clean(r.stderr || `結束碼 ${r.code}`)}）`);
}
// kit's name for one of the paste's servers (kit's mcp.awk norm: lowercase, every run of other characters one -, no -
// at either end: MCP_DOCKER -> mcp-docker), which kit takes for that server; the name as it is when nothing is left
export function serverName(s) {
  const n = String(s).replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return n || String(s);
}
// open a file in this computer's own program for it (explorer: no cmd.exe parsing of & or ^ in the path)
function openOutside(path) {
  const w = window()?.platform;
  if (w === "windows") return exec("explorer.exe", [String(path).replace(/\//g, "\\")]);
  if (w === "macos") return exec("open", ["-t", path]);
  return exec("xdg-open", [path]);
}

export class Repo {
  constructor(role) { this.role = role; }

  init(_p, cx) {
    this.filter = "";
    this.kind = localGet("kit.kind") || "skill";
    this.edit = null;    // { item, orig, dirty, err } while a file is open; this.code is its editor
    this.code = null;
    this.making = null;  // { source } while adding a new one
    this.plan = null;    // 送出: [{ name, push, ok, text }] what kit push --dry-run said, waiting for 確定送出
    this.stage = null;   // 送出 under way: which step (stageText)
    this.mine = null;    // the id of the action this copy started in kit.busy
    this.moveErr = null; // why 放進上排 / 更新版面 didn't work (layout.js)
    dropStaleBusy();

    if (this.role === "editor") {
      const p = blockProps() ?? {};
      this.where = `editor:${p.item?.path ?? ""}`;
      if (p.item) cx.spawn(async (cx) => { await this.openItem(p.item, cx, p.value, p.orig); cx.notify(); });
      cx.timer.every(30000, () => this.mark());
      return;
    }
    this.where = "repo";
    if (this.role === "repo-toggle") return;   // it only shows what the panel loaded (and kit api's answer)
    loadChanges(cx);
    // a paste left in its file by a task that never finished (Herdr quit while kit read it): blank it, unless a paste
    // is under way in another copy
    if (!PASTE_LABELS.includes(this.busy)) cx.spawn(async (cx) => { await this.blankPasteFile(pastePath()); cx.notify(); });
    this.input = InputState.new({ placeholder: "找：名字、說明、來源" });
    this.input.on("change", (_e, cx) => { localSet("kit.filter", this.input.value()); this.filter = this.input.value().trim().toLowerCase(); cx.notify(); });
    const typed = localGet("kit.filter") || "";   // what was typed here before a reload or restart
    if (typed) { this.input.set_value(typed); this.filter = typed.trim().toLowerCase(); }
    this.newName = InputState.new({ placeholder: "名字：小寫英文、數字和 -" });
    this.newName.on("submit", (_e, cx) => (this.kind === "mcp" && this.making?.mode === "paste" ? this.lookPaste(cx) : this.make(cx)));
    this.newName.on("change", (_e, cx) => cx.notify());   // the path it will make follows the name
    this.newUrl = InputState.new({ placeholder: "網址，例如 https://git.example.org/作者/repo" });
    this.newUrl.on("submit", (_e, cx) => this.look(cx));
    this.newUrl.on("change", (_e, cx) => { if (this.making?.look || this.making?.urlErr) { this.making.look = null; this.making.urlErr = null; cx.notify(); } });
    // kit outdated's last answer, kept on this computer (asked again once a day)
    if (!shared(OUTDATED)) { try { const o = JSON.parse(localGet("kit.outdated") || "null"); if (o?.skills) setShared(OUTDATED, o); } catch {} }
    // first whether kit is new enough (kit api); then load when there is nothing, it is a minute old, or someone
    // marked it out of date (at: 0)
    const due = () => !this.loading && (!this.data || this.data.at === 0 || Date.now() - (this.data.at ?? 0) > STALE);
    const tick = (cx) => {
      // a tab another part asked for (辦公室's 到 Kit 簽 and CI rows: 各機器), taken once
      const want = shared(KIT_TAB);
      if (want) { setShared(KIT_TAB, null); if (want !== this.kind) { this.kind = want; localSet("kit.kind", want); this.making = null; cx.notify(); } }
      // 各機器: only while its tab is the one shown (and the panel isn't hidden), then kept 10 minutes
      if (this.kind === "machines" && !find(layout(), NODES.repo)?.hidden && machinesDue()) loadMachines(cx);
      const a = apiKnown(null);
      if (!a) return checkApi(null, cx);
      if (a.ok && due() && !this.busy) this.refresh(cx);
      if (a.ok && shared(COLLECT) && !this.busy) this.resumeCollect(cx);
      if (a.ok && !this.busy && !shared(COLLECT) && !this.loading) this.checkPush(cx);
      if (a.ok && !this.busy && !shared(COLLECT) && this.outdatedDue()) this.checkOutdated(cx);
      // kit api 1.62: how far each push is, every 2 s; the lines worked out here, not while drawing
      const had = Object.keys(this.lines ?? {}).length;
      if (a.ok && pushAuto()) { this.pollPush(cx); this.pushLines(); }
      if (this.stage || had || Object.keys(this.lines ?? {}).length) cx.notify();   // its seconds
      // 等你放行: what the commit hook blocked (read every few seconds; a change shows at once)
      readTextFile(devFile("ask.txt")).catch(() => "").then((s) => { if ((s ?? "") !== (shared(ALLOW_ASK) ?? "")) { setShared(ALLOW_ASK, s ?? ""); cx.notify(); } });
    };
    tick(cx);
    cx.timer.every(2000, tick);
  }

  async close(_cx) {
    // a paste kit was given whose task is cancelled with this copy (no finally): blank it, then the lock
    if (this.pasteFile) {
      // at quit only exec is sure to run: on Mac / Linux empty it that way first; then (and on Windows) blank it as usual
      if (!isWindows()) await exec("sh", ["-c", ': > "$1"', "sh", this.pasteFile], { timeout: 5000 }).catch(() => {});
      await this.blankPasteFile(this.pasteFile);
    }
    this.endBusy();
    if (this.role === "editor" && this.edit) {
      const ed = { ...(shared(EDITORS) ?? {}) };
      delete ed[this.edit.item.path];
      setShared(EDITORS, ed);
    }
    this.code?.release();
    this.code = null;
    this.paste?.release();
    this.paste = null;
  }

  get data() { return readShared(DATA) ?? null; }
  get busy() { return busyNow(); }
  get loading() { return loadingNow(LOAD, LOAD_TTL); }
  get msg() { return shared(MSG(this.where)) ?? null; }
  setMsg(m) { setShared(MSG(this.where), m); }

  // the repository's data, newest load wins (a slower older load can't put back what an action changed)
  refresh(cx) {
    if (apiState(null)?.ok === false) return checkApi(null, cx, true);   // ⟳ while kit can't be used: ask kit api again
    cx.spawn(async (cx) => { await loadNewest(LOAD, DATA, loadRepo); cx.notify(); });
  }
  // after a change on this computer: the repository and every agent header here are out of date
  changed() { markChanged(null); }

  // one action at a time across every copy of every part; only the copy that took the lock gives it back
  startBusy(label, ttl) { const mine = takeBusy(label, ttl); if (mine) this.mine = mine; return Boolean(mine); }   // a refused one keeps the held lock
  endBusy() { giveBusy(this.mine); this.mine = null; }

  // kit sync: one at a time, the result (kit's own words) shown above the list
  act(label, args, cx, ttl = SHORT) { kitAction(this, cx, { label, args, ttl, msg: MSG(this.where) }); }

  // kit push --dry-run by itself for a source whose changed files are new (checkDue); kit check failing is told at
  // once: the strip, the header, a badge on the thing, and a notification the first time
  checkPush(cx) {
    const d = this.data, all = shared(PUSH_CHECK) ?? {};
    const keep = Object.fromEntries(Object.entries(all).filter(([k]) => (d?.dirty ?? []).some((x) => x.name === k)));
    if (Object.keys(keep).length !== Object.keys(all).length) setShared(PUSH_CHECK, keep);
    // not while it is being sent (kit's one progress file per source: a dry run would write over the push's)
    const x = (d?.dirty ?? []).find((y) => checkDue(y, keep[y.name]) && !["run", "stalled"].includes(this.lines?.[y.name]?.kind));
    if (!x) return;
    const before = keep[x.name], started = Date.now();
    setShared(PUSH_CHECK, { ...keep, [x.name]: { ...(before ?? {}), sig: x.sig, busy: true, started } });
    cx.spawn(async (cx) => {
      let j = null;
      try { j = await pushJson(x.name, true, SHORT); } catch {}
      const checked = this.keepCheck(x, j, true);
      if (checked && !j.ok && !(before?.ok === false && before.text === j.text))
        notify({ title: "Kit：有改動送不出去", body: `${checkLine(x.name, (shared(PUSH_CHECK) ?? {})[x.name]?.bad)}。到 Kit 面板改好（或移掉）再送出。`, level: "error", timeout: 20000 });
      cx.notify();
    });
  }

  // a dry run's answer kept for the source (送出's step 1 too: what you fixed outside the files, like the private words,
  // shows at once); kit busy or a failure that isn't kit check: no answer (forced: kept as none, asked with the next
  // change). -> whether kit check answered
  keepCheck(x, j, forced = false) {
    const checked = Boolean(j && (j.ok || j.code === "check_failed"));
    if (!checked && !forced) return false;
    const bad = checked && !j.ok ? checkProblems(j.text) : [];
    setShared(PUSH_CHECK, { ...(shared(PUSH_CHECK) ?? {}), [x.name]: { sig: x.sig, ok: checked ? j.ok : null, text: checked ? j.text : "", bad, at: Date.now(), busy: false } });
    return checked;
  }

  // 送出, step 1: what kit push would send from each changed source (--dry-run), shown for 確定送出; a source with
  // nothing to send (no files, no error: already sent, e.g. kit add pushed it) gets no box, just a line saying so
  planPush(cx) {
    const dirty = this.data?.dirty ?? [];
    if (!dirty.length || !this.startBusy("檢查", SHORT * dirty.length)) return;
    this.setMsg(null);
    this.stage = { name: null, step: 1, of: 3, text: "列出要送的檔案、跑 kit check（大的倉約 1 分鐘；接著你按「確定送出」）", started: Date.now() };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const plan = [], none = [];
        for (const x of dirty) {
          const j = await pushJson(x.name, true, SHORT);
          if (!j.ok && !j.code && j.files === "[]") none.push(x.name);
          else plan.push({ name: x.name, push: j.push ?? x.push, ok: j.ok, files: j.files, text: j.text });
          this.keepCheck(x, j);
        }
        this.plan = plan.length ? plan : null;
        if (none.length) {
          this.setMsg({ ok: true, plain: true, text: `${none.join("、")}：沒有要送的，已經都送出去了。`, at: Date.now() });
          this.changed();   // what showed it as changed is old: read the repository again
        }
      } finally { this.stage = null; this.endBusy(); cx.notify(); }
    });
  }
  // 送出, step 2: kit push for one source
  push(p, cx) {
    if (!this.startBusy("送出", LONG)) return;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // the files must still be the ones you were shown (two dry runs' lists, compared as kit gave them)
        this.stage = { name: p.name, step: 2, of: 3, text: "再確認一次要送的檔案（約 1 分鐘）", started: Date.now() };
        cx.notify();
        const again = await pushJson(p.name, true, SHORT);
        if (!again.ok || again.files !== p.files) {
          const np = { ...p, ok: again.ok, files: again.files, text: again.text };
          this.plan = (this.plan ?? []).map((x) => (x.name === p.name ? np : x));
          this.setMsg({ ok: false, label: `送出 ${p.name}`, text: "要送的檔案跟剛才列的不一樣了（剛剛有存檔或改過），什麼都沒送。請再看一次下面的清單。", at: Date.now() });
          return;
        }
        this.stage = { ...this.stage, step: 3, text: `kit check、commit、推到 ${p.push === "pr" ? "送出的分支、開 PR" : "每個遠端"}（約 1～2 分鐘）` };
        cx.notify();
        const r = await pushJson(p.name, false, LONG);
        let text = r.text || (r.sent ? "已推上去" : "失敗");
        if (r.sent && r.push === "pr") text += `\n\n${r.prUrl ? `PR：${r.prUrl}\n` : ""}改的檔案現在在送出的分支上：PR 合併、kit sync 之後才會回到這裡。`;
        this.setMsg({ ok: !r.code, label: `送出 ${p.name}`, text, at: Date.now() });
        this.plan = (this.plan ?? []).filter((x) => x.name !== p.name);
        if (!this.plan.length) this.plan = null;
      } finally { this.stage = null; this.endBusy(); this.changed(); cx.notify(); }
    });
  }

  // kit push --status (kit api 1.62), one copy asking (pushEvery: 2 s while a push goes, else 30 s) while there is
  // something to show: changes not sent yet (an --auto push may start any time), a 現在送 from here, a push going or just done
  pollPush(cx) {
    const now = Date.now(), ps = shared(PUSH_STATUS);
    if ((ps?.asking && now - ps.asking < 15000) || now - (ps?.at ?? 0) < pushEvery(ps?.list, shared(PUSH_NOW), now) - 300) return;
    if (find(layout(), NODES.repo)?.hidden && !Object.keys(shared(PUSH_NOW) ?? {}).length) return;   // nobody looks (a 現在送 going: still)
    if (!(this.data?.dirty ?? []).length && !Object.keys(shared(PUSH_NOW) ?? {}).length && !(ps?.list ?? []).some((e) => pushView(e, null, now))) return;
    setShared(PUSH_STATUS, { ...(ps ?? {}), asking: now });
    cx.spawn(async (cx) => {
      let j = {};
      try { j = kitJson(await kit(["push", "--status", "--json"], 15000), "kit push --status --json"); } catch {}
      const was = shared(PUSH_STATUS)?.list ?? [], list = Array.isArray(j.data?.pushes) ? j.data.pushes.filter((e) => e && typeof e.source === "string") : was;
      setShared(PUSH_STATUS, { at: Date.now(), asking: 0, list });
      if (j.data && pushFinished(was, list).length) this.changed();   // sent by itself (--auto): the list is read again
      this.pushLines();
      cx.notify();
    });
  }
  // each source's push line (pushView), for render to read; a 現在送 done and shown is forgotten
  pushLines(now = Date.now()) {
    const list = shared(PUSH_STATUS)?.list ?? [], mine = shared(PUSH_NOW) ?? {}, out = {};
    const keep = Object.fromEntries(Object.entries(mine).filter(([, m]) => (m.done ? now - m.done.at < PUSH_SHOWN : m.build === BUILD && now - m.at < LONG)));
    if (Object.keys(keep).length !== Object.keys(mine).length) setShared(PUSH_NOW, keep);
    for (const name of new Set([...(this.data?.dirty ?? []).map((x) => x.name), ...list.map((e) => e.source), ...Object.keys(keep)])) {
      const v = pushView(list.find((e) => e.source === name), keep[name], now);
      if (v) out[name] = v;
    }
    this.lines = out;
  }
  // 現在送 (kit api 1.62): kit push for that source, at once, nothing to confirm; no kit.busy (kit waits for its own lock),
  // one per source (PUSH_NOW: its button greys, a double click sends once; again: 再試一次 on one stuck). Its steps show
  // from kit push --status; its end here for 10 s. -> a promise of pushJson's answer, or null when one already goes
  sendNow(name, cx, again = false) {
    const all = shared(PUSH_NOW) ?? {}, cur = all[name];
    if (!again && cur && !cur.done && cur.build === BUILD && Date.now() - cur.at < LONG) return null;
    setShared(PUSH_NOW, { ...all, [name]: { at: Date.now(), build: BUILD, done: null } });
    this.pushLines();
    cx.notify();
    const go = (async () => {
      const r = await pushJson(name, false, LONG).catch((e) => ({ ok: false, sent: false, code: "error", why: String(e?.message ?? e), text: String(e?.message ?? e) }));
      const done = { ...pushDoneText(r.code ? { error: r.why || r.text } : { sent: r.sent, pr_url: r.prUrl }), at: Date.now() };
      setShared(PUSH_NOW, { ...(shared(PUSH_NOW) ?? {}), [name]: { ...((shared(PUSH_NOW) ?? {})[name] ?? { at: Date.now(), build: BUILD }), done } });
      const x = (this.data?.dirty ?? []).find((y) => y.name === name);
      if (x && r.code === "check_failed") this.keepCheck(x, r);   // what kit check said, red in the strip
      this.changed();
      return r;
    })();
    cx.spawn(async (cx) => { await go; this.pushLines(); cx.notify(); });
    return go;
  }

  render(_cx) {
    if (this.role === "repo-toggle") return this.renderToggle();
    const t = theme(), z = fs(), msg = this.msg;
    const root = v_flex().id("kit-root").size_full().bg(t.surface).text_size(z).text_color(t.foreground);
    if (this.role === "editor") {
      if (msg) root.child(this.message(t, z, msg));
      return root.child(this.edit ? this.editor(t, z) : this.openErr ? div().p(14).text_color(t.muted).child("打不開這個檔案（看上面的原因）。關掉這個視窗，再試一次。")
        : div().p(14).child(waiting(t, z, "讀取中…")));
    }
    root.child(this.repoHeader(t, z));
    // the layout: no Kit button yet (放進上排), or an older kit's pieces still in it (更新版面)
    const needs = this.role === "repo" ? layoutNeeds(layout()) : null;
    if (needs) root.child(this.moveBanner(t, z, needs));
    // kit can't be used (none, too old, newer than this mod, no answer): what to do, in place of everything else
    const api = apiState(null);
    if (api?.kind && !api.ok) return root.child(apiCard(t, z, api, null, this.where));
    if (msg) root.child(this.message(t, z, msg));
    const sh = shared(SIGN_HINT);
    if (sh?.cmd) root.child(this.signCard(t, z, sh));
    if (this.role === "repo") for (const g of asksFrom(shared(ALLOW_ASK))) root.child(this.allowCard(t, z, g));
    const d = this.data;
    if (!d) return root.child(div().p(14).child(waiting(t, z, "讀取中…")));
    if (d.error) return root.child(problemCard(t, z, this.where, d.error, d.code));
    if (d.kit_version_wanted) root.child(versionCard(t, z, this.where, d));
    if (this.plan) root.child(this.planCard(t, z));
    return root.child(this.edit ? this.editor(t, z) : this.repo(t, z, d));
  }

  // 收進來 sent a source that machines using signed versions (root) follow: the command to sign it, to copy (never run:
  // signing is done by hand, in a terminal, where kit approve shows what changed and asks)
  signCard(t, z, sh) {
    return v_flex().flex_none().mx(10).mt(8).p(8).gap(5).rounded(6).bg(t.raised).border_1().border_color(t.working)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).font_semibold().child(`要給用簽過版本的機器（例如 root）用：請簽 ${sh.source}`))
        .child(btn(t, z, "sign-copy", "複製指令", { small: true, kind: "primary", on: (cx) => {
          cx.write_to_clipboard(sh.cmd);
          notify({ title: "已複製簽章指令", body: `${sh.cmd}\n（只複製，沒有執行。在終端機貼上：會先列出改了什麼再問你）`, level: "success", timeout: 4000 });
        } }))
        .child(div().id("sign-close").flex_none().px(4).cursor_pointer().text_color(t.muted).hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", stop).on_click((_e, cx) => { setShared(SIGN_HINT, null); cx.notify(); }).child("✕")))
      .child(copyOnRight(div().p(6).rounded(6).bg(t.background).font_family(mono()).text_size(z - 2).child(sh.cmd), sh.cmd))
      .child(div().text_size(z - 2).text_color(t.muted).child("在終端機貼上：kit 會列出改了什麼、問你，簽好就推上去。那台 kit sync 後就會用到（root 要站長同意）。在 Claude 裡用 ! 跑沒辦法問你，要自己加 --yes。"));
  }

  // 等你放行: a commit (kit push, yours or an agent's) the hook blocked for what some files are. You look (點檔名 opens
  // it), then 放行並送出 (this very content only: changed later, it is asked again) or 不要
  allowCard(t, z, g) {
    const n = g.files.length, busy = Boolean(this.busy);
    return v_flex().flex_none().mx(10).mt(8).p(8).gap(5).rounded(6).bg(t.raised).border_1().border_color(t.ansi1)
      .child(div().font_semibold().child(`等你放行：${g.name} 送出被擋，${n} 個檔案`))
      // buttons above the list: a long list (a collected skill's data files) pushed them out of the panel, which this card can't scroll
      .child(h_flex().gap(6)
        .child(btn(t, z, `allow-yes-${g.name}`, "放行並送出", { small: true, kind: "primary", off: busy, on: (cx) => this.allowFiles(g, true, cx) }))
        .child(btn(t, z, `allow-no-${g.name}`, "不要", { small: true, off: busy, on: (cx) => this.allowFiles(g, false, cx) })))
      .child(div().text_size(z - 2).text_color(t.muted).child("點檔名打開看。放行的是現在這份內容：之後檔案改了會再擋一次。只有你在這裡按才算，agent 不能自己放行。"))
      .children(g.files.map((f, i) => v_flex().gap(1)
        .child(div().id(`allow-file-${g.name}-${i}`).font_family(mono()).text_size(z - 2).cursor_pointer().text_color(t.accent).hover((s) => s.underline())
          .on_mouse_down("left", stop).on_click(() => openOutside(`${g.repo}/${f.path}`)).child(f.path))
        .child(div().text_size(z - 2.5).text_color(t.muted).child(f.why.join("；")))));
  }
  // kit mod 1.105 (#252): one press approves and sends; with kit api 1.62 the send is 現在送's (its live steps, no
  // kit.busy held for minutes). The approval is as it was: only this press writes allow.txt
  allowFiles(g, yes, cx) {
    if (!this.startBusy(yes ? "放行" : "不放行", LONG)) return;
    cx.notify();
    cx.spawn(async (cx) => {
      let send = null;
      try {
        // writeTextFile writes only over what was read (null: a new file)
        if (yes) { const cur = await readTextFile(devFile("allow.txt")).catch(() => null); await writeTextFile(devFile("allow.txt"), allowAdd(cur, g.files), cur); }
        const was = await readTextFile(devFile("ask.txt")).catch(() => null), ask = askDrop(was, g.repo);
        if (was != null) await writeTextFile(devFile("ask.txt"), ask, was);
        setShared(ALLOW_ASK, ask);
        await kit(["pending", "done", `allow-${g.name}`], SHORT).catch(() => null);
        const src = (this.data?.sources ?? []).find((s) => slash(s.dir ?? "").replace(/\/+$/, "") === g.repo.replace(/\/+$/, ""));
        if (!yes) { this.setMsg({ ok: true, plain: true, label: "不放行", text: `沒放行，${g.name} 的改動還在這台，沒有送出`, at: Date.now() }); return; }
        if (!src) { this.setMsg({ ok: true, plain: true, label: "放行", text: `已放行 ${g.files.length} 個檔案。${g.name} 不是 kit 的來源，請再 commit／push 一次`, at: Date.now() }); return; }
        if (pushAuto()) { send = src.name; this.setMsg({ ok: true, plain: true, label: "放行", text: `已放行 ${g.files.length} 個檔案，正在送出 ${src.name}（進度在黃色那條）`, at: Date.now() }); }
        else {
          const r = await pushJson(src.name, false, LONG).catch((e) => ({ sent: false, text: String(e?.message ?? e) }));
          this.setMsg({ ok: r.sent, plain: r.sent, label: "送出", text: r.sent ? `已放行，${src.name} 已推上去` : `已放行，但 ${src.name} 沒推上去：\n${r.text}`, at: Date.now() });
          this.changed();
        }
      } finally { this.endBusy(); try { cx.notify(); } catch {} }
      // the lock given back, the send goes on in the same press (an --auto push of it already going: its progress shows)
      const r = send ? await this.sendNow(send, cx) : null;
      if (r) { this.setMsg({ ok: r.sent, plain: r.sent, label: "送出", text: r.sent ? `已放行，${send} 已推上去` : `已放行，但 ${send} 沒推上去：\n${r.text}`, at: Date.now() }); try { cx.notify(); } catch {} }
    });
  }

  // ---------- the repository ----------
  repoHeader(t, z) {
    const d = this.data, busy = this.busy, inBar = Boolean(find(layout(), NODES.repoToggle));
    const dirty = d?.dirty ?? [], nItems = dirty.reduce((a, x) => a + x.items, 0), nAgents = dirty.reduce((a, x) => a + x.agents, 0);
    const what = [nItems ? `規則／技能／MCP ${nItems} 個檔案` : "", nAgents ? `agent ${nAgents} 個` : ""].filter(Boolean).join("、");
    const stuck = dirty.some((x) => checkBad(d, x.name));
    const sub = what ? `改過${what}，${stuck ? "有問題送不出去" : "還沒送出"}` : d && !d.error ? `${(d.items ?? []).length} 樣` : "規則、技能、MCP 都在這裡";
    const head = h_flex().px(10).py(8).gap(6).items_center()
      .child(div().size(32).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center().font_semibold().text_size(z - 1).child("Kit"))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).items_center().min_w(0).child(div().truncate().font_semibold().child("倉庫")).child(versionLabel(t, z, "kit-version")))
        .child(h_flex().gap(5).items_center().min_w(0).when(this.loading, (el) => el.child(spin(z - 3, t.muted)))
          .child(div().truncate().text_size(z - 1.5).text_color(stuck ? t.ansi1 : what ? t.working : t.muted).child(this.loading ? `${sub} · 讀取中…` : sub))))
      .child(btn(t, z, "sync", busy === "同步" ? "同步中…" : "同步", { small: true, off: Boolean(busy), on: (cx) => this.act("同步", ["sync"], cx, LONG) }))
      .child(btn(t, z, "reload", this.loading ? spin(z - 2, t.dim) : "⟳", { small: true, off: this.loading, on: (cx) => { setShared(PUSH_CHECK, {}); this.refresh(cx); } }))
      .when(inBar, (el) => el.child(btn(t, z, "hide", "✕", { small: true, on: () => run("layout.hide", { id: NODES.repo }) })));
    const v = v_flex().flex_none().border_b(1).border_color(t.border).child(head).when(changesOpen(), (el) => el.child(changesBox(t, z, "kit-changes")));
    // each source and what 送出 does with it
    const srcs = d?.sources ?? [];
    if (srcs.length) v.child(h_flex().px(10).pb(8).gap(4).flex_wrap().items_center().text_size(z - 2)
      .children(srcs.map((s) => h_flex().gap(4).px(6).py(1).rounded(5).bg(t.raised).items_center()
        .child(copyOnRight(div().text_color(t.foreground).child(s.name), s.name))
        .when(Boolean(PUSH_KIND[s.push]), (el) => el.child(div().text_color(s.push === "pr" ? t.accent : t.dim).child(PUSH_KIND[s.push]))))));
    return v;
  }

  // 送出: what each source would send, and 確定送出 per source
  planCard(t, z) {
    const busy = Boolean(this.busy);
    const card = v_flex().flex_none().mx(10).mt(8).p(10).gap(8).rounded(8).bg(t.raised).border_1().border_color(t.accent)
      .child(h_flex().items_center().child(div().flex_1().font_semibold().child("送出前看一下"))
        .child(btn(t, z, "plan-cancel", "取消", { small: true, on: (cx) => { this.plan = null; cx.notify(); } })));
    for (const p of this.plan) card.child(v_flex().gap(4)
      .child(h_flex().gap(6).items_center()
        .child(copyOnRight(div().flex_1().font_semibold().child(p.name), p.name))
        .when(Boolean(PUSH_KIND[p.push]), (el) => el.child(div().text_size(z - 2).text_color(t.muted).child(PUSH_KIND[p.push])))
        .when(p.ok, (el) => el.child(btn(t, z, `push-${p.name}`, this.busy === "送出" ? "送出中…" : "確定送出", { small: true, kind: "primary", off: busy, on: (cx) => this.push(p, cx) }))))
      .when(this.stage?.name === p.name, (el) => el.child(this.working(t, z, stageText(this.stage), this.stage.step - 1, this.stage.of)))
      .child(div().p(6).rounded(6).bg(t.background).font_family(mono()).text_size(z - 2).text_color(p.ok ? t.foreground : t.ansi1).child(textBlock(`plan-${p.name}`, squeeze(p.text) || "（kit 沒說什麼）"))));
    return card;
  }

  // tabs per kind, + 新增, a search, the list; a row opens the file in the editor
  repo(t, z, d) {
    const items = d.items ?? [], f = this.filter;
    const tabs = [["rule", "規則"], ["skill", "技能"], ["mcp", "MCP"], ["plugin", "外掛"], ["machines", "各機器"]];
    const kind = tabs.some(([k]) => k === this.kind) ? this.kind : "skill";
    const box = v_flex().flex_1().min_h(0);
    box.child(h_flex().flex_none().px(10).pt(8).gap(4).items_center().flex_wrap().children(tabs.map(([k, label]) => {
      const on = k === kind, n = items.filter((i) => i.kind === k).length, ch = items.filter((i) => i.kind === k && i.changed).length;
      return h_flex().id(`tab-${k}`).h(28).px(10).gap(5).items_center().rounded(6).cursor_pointer()
        .bg(on ? t.selected : t.surface).text_color(on ? t.foreground : t.muted).font_semibold()
        .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          this.kind = k; localSet("kit.kind", k); this.making = null;
          if (k === "machines" && machinesDue()) loadMachines(cx);
          cx.notify();
        })
        .child(label).when(k !== "machines", (el) => el.child(div().text_size(z - 2).text_color(t.dim).child(String(n))))
        .when(ch > 0, (el) => el.child(div().size(6).rounded(3).bg(t.working)));
    }))
      .when(kind === "machines", (el) => el.child(btn(t, z, "machines-reload", machinesLoading() ? spin(z - 2, t.dim) : "⟳", { small: true,
        off: machinesLoading(), on: (cx) => loadMachines(cx) }).ml_auto()))
      .when(kind !== "machines", (el) => el.child(btn(t, z, "new", "＋ 新增", { small: true, on: (cx) => {
        this.making = this.making ? null : { source: (d.sources ?? [])[0]?.name ?? null, mode: "write", look: null, pick: 0 };
        if (this.making) this.newName.focus();
        cx.notify();
      } }).ml_auto())));
    // the yellow bar lives on the item tabs: here, one line that takes you there (the 30-minute reminder opens this panel as it is)
    if (kind === "machines") return box.child((d.dirty ?? []).length && !this.plan
      ? h_flex().flex_none().mx(10).mt(8).px(10).py(6).gap(8).items_center().rounded(8).bg(t.raised).border_1().border_color(t.working)
        .child(div().flex_1().text_size(z - 1).text_color(t.foreground).child("有改動還沒送出"))
        .child(btn(t, z, "unsent-go", "去送出", { small: true, kind: "primary", on: (cx) => { this.kind = "rule"; localSet("kit.kind", "rule"); cx.notify(); } }))
      : div()).child(machinesTab(t, z));
    box.child(div().flex_none().px(10).pt(8).child(Input.new(this.input).h(30).px(8).rounded(6).border_1().border_color(t.border)
      .bg(t.background).text_size(z - 1).text_color(t.foreground)));
    const hit = (...xs) => !f || xs.some((x) => String(x ?? "").toLowerCase().includes(f));
    const rows = items.filter((i) => i.kind === kind && hit(i.name, i.description, i.description_zh, i.source, i.from))
      .sort((a, b) => (b.changed - a.changed) || (b.new - a.new) || a.name.localeCompare(b.name));
    const body = v_flex().id(`kit-repo-body-${kind}`).flex_1().min_h(0).overflow_y_scrollbar().px(10).py(8).gap(2);   // named: a message appearing above must not reset the scroll
    if (!this.plan && ((d.dirty ?? []).length || Object.keys(this.lines ?? {}).length)) body.child(this.unsent(t, z, d));
    // 收進來（N 個） going on with no card to show it in (the panel was reloaded mid-run, or another copy runs it)
    if (shared(COLLECT) && (kind === "skill" || kind === "plugin") && !this.making?.look) body.child(div().flex_none().p(8).mb(4).rounded(6).bg(t.background).border_1().border_color(t.accent).child(this.collectProgress(t, z)));
    if (this.making) body.child(this.maker(t, z, d, kind));   // in the scroll area: a long one (a skill looked at) can be scrolled
    // your own first; then what kit collect took, one group per URL it came from (closed until clicked; open while
    // searching), a URL with one skill as a plain row that says where it came from
    const groups = groupRows(rows), theirs = groups.slice(1);
    const section = (text) => div().flex_none().px(8).pt(8).pb(2).text_size(z - 2).font_semibold().text_color(t.dim).child(text);
    if (theirs.length && groups[0].rows.length) body.child(section("自己寫的"));
    for (const i of groups[0].rows) body.child(this.repoRow(t, z, i));
    if (theirs.length) body.child(this.theirsHead(t, z));
    for (const g of theirs) {
      if (g.rows.length === 1) { body.child(this.repoRow(t, z, g.rows[0], true)); continue; }
      const open = Boolean(f) || this.openGroups().includes(g.from);
      body.child(this.groupHead(t, z, g, open));
      if (open) for (const i of g.rows) body.child(div().pl(14).child(this.repoRow(t, z, i)));
    }
    if (!rows.length) body.child(div().p(8).text_color(t.muted).child(f ? "找不到符合的。" : kind === "plugin" ? "還沒有外掛，按「＋ 新增」從網址收一個。" : "這一類還沒有東西，按「＋ 新增」寫一個。"));
    return box.child(body);
  }

  // changes not sent yet: one yellow strip above the list, per source what changed, and the one button that sends
  unsent(t, z, d) {
    if (pushAuto()) return this.unsentAuto(t, z, d);
    const busy = this.busy, items = d.items ?? [];
    const bads = (d.dirty ?? []).map((x) => checkBad(d, x.name)).filter(Boolean), checking = (d.dirty ?? []).some((x) => (shared(PUSH_CHECK) ?? {})[x.name]?.busy);
    const lines = (d.dirty ?? []).flatMap((x) => {
      const names = items.filter((i) => i.changed && i.src === x.name).map((i) => i.name);
      const what = [names.length ? names.slice(0, 3).join("、") + (names.length > 3 ? ` 等 ${names.length} 樣` : "") : "", x.agents ? `agent ${x.agents} 個` : ""].filter(Boolean).join("、");
      const c = checkBad(d, x.name);
      return [div().text_size(z - 1).text_color(t.foreground).child(textBlock(`unsent-${x.name}`, `${x.name}：${what || "改過的檔案"}（${x.items + x.agents} 個檔案）`)),
        ...(c ? [div().p(6).rounded(6).bg(t.background).font_family(mono()).text_size(z - 2).text_color(t.ansi1).child(textBlock(`unsent-bad-${x.name}`, squeeze(c.text)))] : [])];
    });
    const color = bads.length ? t.ansi1 : t.working;
    return v_flex().flex_none().mb(8).p(10).gap(6).rounded(8).bg(t.raised).border_1().border_color(color)
      .child(h_flex().gap(8).items_center()
        .child(h_flex().flex_1().gap(5).items_center().font_semibold().text_color(color)
          .child(bads.length ? "有改動送不出去：kit check 擋下了" : "有改動還沒送出")
          .when(checking && !bads.length, (el) => el.child(spin(z - 3, t.muted)).child(div().font_normal().text_size(z - 2).text_color(t.muted).child("檢查能不能送…"))))
        .child(btn(t, z, "push", busy === "檢查" ? "檢查中…" : "送出", { small: true, kind: "primary", off: Boolean(busy), on: (cx) => this.planPush(cx) })))
      .when(Boolean(this.stage && !this.stage.name), (el) => el.child(this.working(t, z, stageText(this.stage), this.stage.step - 1, this.stage.of)))
      .children(lines)
      .child(div().text_size(z - 1.5).text_color(t.dim).child(bads.length ? "改好（或把那樣移掉）再送；改過的檔案一變就會再檢查一次（改的是別的地方，例如不該公開的字清單：按 ⟳ 或「送出」）。" : "按了會先列出要上傳的檔案，再按「確定送出」才真的送。"));
  }

  // kit api 1.62 (kit mod 1.105, #252): per source 「N 個改動，沒問題的會自動送出」 and 現在送, its push line under it (kit's
  // step and seconds, 好像卡住了 + 再試一次, 送出了 / why not for 10 s); a source sent meanwhile keeps its line a moment
  unsentAuto(t, z, d) {
    const items = d.items ?? [], dirty = d.dirty ?? [], lines = this.lines ?? {};
    const bads = dirty.filter((x) => checkBad(d, x.name)), checking = dirty.some((x) => (shared(PUSH_CHECK) ?? {})[x.name]?.busy);
    // #377 (jay 12/14 pressed 現在送 under 等你放行 and got only 「commit 失敗」): files the hook holds go only by 放行並送出
    const asks = asksFrom(shared(ALLOW_ASK)), dirOf = (n) => slash((d.sources ?? []).find((s) => s.name === n)?.dir ?? "").replace(/\/+$/, "");
    const heldOf = (n) => asks.find((g) => dirOf(n) && slash(g.repo).replace(/\/+$/, "") === dirOf(n));
    const color = bads.length ? t.ansi1 : t.working;
    const box = v_flex().flex_none().mb(8).p(10).gap(6).rounded(8).bg(t.raised).border_1().border_color(dirty.length ? color : t.border);
    if (dirty.length) box.child(h_flex().gap(5).items_center().font_semibold().text_color(color)
      .child(bads.length ? "有改動送不出去：kit check 擋下了" : "有改動還沒送出")
      .when(checking && !bads.length, (el) => el.child(spin(z - 3, t.muted)).child(div().font_normal().text_size(z - 2).text_color(t.muted).child("檢查能不能送…"))));
    for (const x of dirty) {
      const c = checkBad(d, x.name), ln = lines[x.name], going = ln?.kind === "run", held = heldOf(x.name);
      const names = items.filter((i) => i.changed && i.src === x.name).map((i) => i.name);
      const what = [names.length ? names.slice(0, 3).join("、") + (names.length > 3 ? ` 等 ${names.length} 樣` : "") : "", x.agents ? `agent ${x.agents} 個` : ""].filter(Boolean).join("、");
      box.child(v_flex().gap(3)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(z - 1).text_color(t.foreground).child(textBlock(`unsent-${x.name}`, `${x.name}：${x.items + x.agents} 個改動，${held ? `送出被擋，${held.files.length} 個檔案等你放行（按上面的「放行並送出」）` : c ? "kit check 擋下了，改好才會送出" : "沒問題的會自動送出"}`)))
          .when(!held, (el) => el.child(btn(t, z, `push-now-${x.name}`, going ? "送出中…" : "現在送", { small: true, kind: "primary", off: going || ln?.kind === "stalled", on: (cx) => this.sendNow(x.name, cx) }))))
        .when(Boolean(what), (el) => el.child(div().text_size(z - 2).text_color(t.muted).child(textBlock(`unsent-what-${x.name}`, what))))
        .when(Boolean(c), (el) => el.child(div().p(6).rounded(6).bg(t.background).font_family(mono()).text_size(z - 2).text_color(t.ansi1).child(textBlock(`unsent-bad-${x.name}`, squeeze(c.text)))))
        .when(Boolean(ln), (el) => el.child(this.pushLine(t, z, x.name, ln, false))));
    }
    for (const [name, ln] of Object.entries(lines)) if (!dirty.some((x) => x.name === name)) box.child(this.pushLine(t, z, name, ln, true));
    if (dirty.length) box.child(div().text_size(z - 1.5).text_color(t.dim).child(bads.length ? "改好（或把那樣移掉）就會再檢查一次（改的是別的地方，例如不該公開的字清單：按 ⟳ 或「現在送」）。"
      : "agent 停下來時，10 分鐘沒再改的改動會自動送出（kit check 過了才送）；要馬上送按「現在送」。"));
    return box;
  }
  pushLine(t, z, name, ln, named) {
    const who = named ? `${name}：` : "";
    if (ln.kind === "run") return this.working(t, z, `${who}${ln.text}`, ln.of > 0 ? ln.step - 1 : null, ln.of > 0 ? ln.of : null);
    if (ln.kind === "stalled") return h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(z - 1.5).text_color(t.ansi1).child(`${who}${ln.text}`))
      .child(btn(t, z, `push-retry-${name}`, "再試一次", { small: true, on: (cx) => this.sendNow(name, cx, true) }));
    return div().text_size(z - 1.5).text_color(ln.ok ? t.done : t.ansi1).child(textBlock(`push-done-${name}`, `${who}${ln.text}`));
  }

  // + 新增: write a new one from scratch (a name, which source; kit new makes the file and the editor opens it),
  // or, for skills, collect someone else's from a URL (kit collect --look shows what it would take, then kit collect),
  // or, for MCP, paste someone's setup (kit new mcp --config --look shows the yaml it would write, then kit new mcp).
  // Every step says where the file goes and what comes next.
  maker(t, z, d, kind) {
    const srcs = d.sources ?? [], m = this.making, cur = m.source, src = srcs.find((x) => x.name === cur);
    const what = { rule: "規則", skill: "技能", mcp: "MCP", plugin: "外掛" }[kind];
    const mode = kind === "plugin" ? "collect" : kind === "skill" ? (m.mode === "collect" ? "collect" : "write") : kind === "mcp" ? (m.mode === "paste" ? "paste" : "write") : "write";
    const note = (text, color) => div().text_size(z - 1.5).text_color(color ?? t.muted).child(text);
    const chip = (id, label, on, click) => div().id(id).px(8).py(3).rounded(5).text_size(z - 1.5).cursor_pointer()
      .bg(on ? t.selected : t.surface).text_color(on ? t.foreground : t.muted).border_1().border_color(on ? t.accent : t.border).hover((s) => (on ? s : s.bg(t.hover)))
      .on_mouse_down("left", stop).on_click((_e, cx) => click(cx)).child(label);
    const box = v_flex().flex_none().mb(8).p(10).gap(8).rounded(8).bg(t.raised)
      .child(div().font_semibold().child(`新增${what}`));
    if (kind === "skill") box.child(h_flex().gap(4)
      .child(chip("mode-write", "自己從頭寫", mode === "write", (cx) => { m.mode = "write"; this.newName.focus(); cx.notify(); }))
      .child(chip("mode-collect", "從網址收別人的", mode === "collect", (cx) => { m.mode = "collect"; this.newUrl.focus(); cx.notify(); })));
    if (kind === "mcp") box.child(h_flex().gap(4)
      .child(chip("mode-write", "自己從頭寫", mode === "write", (cx) => { m.mode = "write"; this.newName.focus(); cx.notify(); }))
      .child(chip("mode-paste", "貼上設定", mode === "paste", (cx) => { m.mode = "paste"; this.pasteCode(); cx.notify(); })));
    if (mode === "collect") box.child(v_flex().gap(3).child(note("網址（公司內請用自己 Git 伺服器的網址）", t.dim))
      .child(Input.new(this.newUrl).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(z - 1).text_color(t.foreground))
      .child(note(kind === "plugin" ? "kit 會下載這個 repo，認出外掛（有 .claude-plugin/plugin.json），只收 Claude、Codex、omp 會讀的部分（技能、hook、MCP、指令），連同原作者的 LICENSE 收進你的倉。外掛的 hook 會在 agent 開始、送出訊息時自動跑程式，收之前請看清楚。"
        : "kit 會下載這個 repo，找出裡面的技能（有 SKILL.md 的資料夾），連同原作者的 LICENSE 收進你的倉。", t.dim)));
    else if (mode === "paste") {
      if (!apiAtLeast(null, 3)) box.child(note("貼上設定要 kit 0.5.0 以上：在終端機打  kit self-update，好了再按上面的 ⟳。", t.ansi1));
      box.child(v_flex().gap(3)
        .child(note("把別人給的 MCP 設定整段貼在這裡：README 上的 JSON（mcpServers）、claude mcp add …、codex mcp add …，或 Codex config.toml 的 [mcp_servers.名字]。", t.dim))
        .child(Textarea.new(this.pasteCode()).w_full().px(8).py(6).rounded(6).border_1().border_color(t.accent).bg(t.background)
          .font_family(mono()).text_size(z - 2).text_color(t.foreground))
        .child(note("token、密碼不會寫進倉裡：kit 換成 ${變數名}，每台電腦自己設環境變數。貼上的內容只交給這台的 kit 讀，讀完就清掉。", t.dim))
        .child(note("名字（可以不寫：用設定裡的名字）", t.dim))
        .child(Input.new(this.newName).h(30).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground)));
    } else {
      const hint = { skill: "之後在 Claude 打 /名字、Codex 打 $名字、omp 打 /skill:名字 叫它", rule: "只是用來認它的名字；規則的內容每次都會給 agent", mcp: "MCP server 的名字" }[kind];
      box.child(v_flex().gap(3).child(note("名字（小寫英文、數字和 -）", t.dim))
        .child(Input.new(this.newName).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(z - 1).text_color(t.foreground))
        .child(note(hint, t.dim)));
    }
    if (srcs.length) box.child(v_flex().gap(4)
      .child(note("放在哪個倉", t.dim))
      .child(h_flex().gap(4).flex_wrap().children(srcs.map((x) => chip(`to-${x.name}`, PUSH_KIND[x.push] ? `${x.name}（${PUSH_KIND[x.push]}）` : x.name,
        x.name === cur, (cx) => { m.source = x.name; m.look = null; m.pasted = null; cx.notify(); })))));
    if (mode === "paste") return this.pasteSteps(t, z, box, m, note, chip);
    if (mode === "write") {
      const name = this.newName.value().trim() || "名字";
      const rel = { rule: `rules/${name}.md`, skill: `skills/${name}/SKILL.md`, mcp: `mcp/${name}.yaml` }[kind];
      if (src?.dir) box.child(note(`會建立 ${shortDir(src.dir)}/${rel}，然後在這裡打開讓你寫。`, t.foreground));
      box.child(note(`寫完存檔 → 清單上面黃色那條按「${sendWord()}」送上去 → 要用它就在 agent 視窗上的 Kit 清單按「加到這個資料夾」（在家目錄開的 agent 是「加到整個帳號」）。`));
      return box.child(h_flex().gap(6)
        .child(btn(t, z, "make", "建立並打開", { small: true, kind: "primary", off: Boolean(this.busy), on: (cx) => this.make(cx) }))
        .child(btn(t, z, "make-cancel", "取消", { small: true, on: (cx) => { this.making = null; cx.notify(); } })));
    }
    const lk = m.look;
    box.child(h_flex().gap(6)
      .child(btn(t, z, "look", this.busy === "下載" ? "下載中…" : lk ? "重新下載" : "下載看看", { small: true, kind: lk ? undefined : "primary", off: Boolean(this.busy), on: (cx) => this.look(cx) }))
      .child(btn(t, z, "make-cancel", "取消", { small: true, on: (cx) => { this.making = null; cx.notify(); } })));
    if (m.urlErr) box.child(note(m.urlErr, t.ansi1));
    if (!lk && this.busy === "下載") return box.child(this.working(t, z, "下載中：大的 repo 可能要一兩分鐘…"));
    if (!lk) return box.child(note("先下載看看：kit 只會列出找到什麼，還不會放進你的倉。", t.dim));
    const sk = lk.skills ?? [], i = Math.min(m.pick ?? 0, Math.max(sk.length - 1, 0)), x = sk[i], multi = sk.length > 1;
    const card = v_flex().gap(5).p(8).rounded(6).bg(t.background);
    // several: tick the ones to collect (at first every one that can be), a click also shows that one below
    if (multi) {
      m.sel ??= sk.map((y, j) => (collectBlock(y, lk) ? -1 : j)).filter((j) => j >= 0);
      const all = sk.map((y, j) => (collectBlock(y, lk) ? -1 : j)).filter((j) => j >= 0);
      card.child(h_flex().gap(6).items_center().flex_wrap()
          .child(div().flex_1().min_w(0).text_size(z - 1.5).text_color(t.foreground).child(`這個 repo 有 ${sk.length} 個技能，勾了 ${m.sel.length} 個（點一下勾／不勾，下面看它的說明）：`))
          .child(btn(t, z, "pick-all", "全選", { small: true, off: Boolean(this.busy) || m.sel.length === all.length, on: (cx) => { m.sel = all; cx.notify(); } }))
          .child(btn(t, z, "pick-none", "全不選", { small: true, off: Boolean(this.busy) || !m.sel.length, on: (cx) => { m.sel = []; cx.notify(); } })))
        .child(h_flex().gap(4).flex_wrap().children(sk.map((y, j) => {
          const no = collectBlock(y, lk), on = m.sel.includes(j);
          return chip(`pick-${j}`, `${no ? "✕" : on ? "✓" : "○"} ${y.name}`, on, (cx) => {
            m.pick = j;
            if (!no && !this.busy) m.sel = on ? m.sel.filter((k) => k !== j) : [...m.sel, j].sort((a, b) => a - b);
            cx.notify();
          });
        })));
    }
    if (!x) return box.child(card.child(note("找不到技能。", t.ansi1)));
    // every line first, then the head with its button: an element can be added to a parent only once
    const scripts = String(x.scripts ?? "").split(" ").filter(Boolean), desc = String(x.description ?? "");
    const lines = [];
    let block = null, label = "收進來", allow = false;
    if (desc) lines.push(div().text_size(z - 1.5).text_color(t.muted).child(textBlock(`look-desc-${x.name}`, desc.length > 180 ? desc.slice(0, 180).trimEnd() + " …" : desc)));
    lines.push(note(x.license ? `授權：${x.license}${x.license === "unknown" ? "（認不出種類，收進來後請自己看 LICENSE）" : x.license === "GPL" ? "（改了再發布要公開原始碼）" : ""}` : "沒有 LICENSE：不知道能不能用，kit 不收。",
      x.license ? t.foreground : t.ansi1));
    if (!x.license) block = "沒有 LICENSE";
    if (scripts.length) lines.push(note(`⚠ 有 ${scripts.length} 個會執行的程式（${scripts.slice(0, 3).join("、")}${scripts.length > 3 ? " …" : ""}），送出前請看過。`, t.working));
    if (x.skipped) lines.push(note(`${x.skipped} 個圖片、捷徑之類的非文字檔不會收。`, t.dim));
    if (!x.valid) { block = "名字不行"; lines.push(note(`名字 ${x.name} 不能用（只能小寫英文、數字和 -）：請用指令 kit collect … --name 換名字。`, t.ansi1)); }
    if (x.exists === "own") { block = "已經有同名的"; lines.push(note(`${lk.source} 已經有你自己的 ${x.name}，不會蓋掉它。要收請用指令 kit collect … --name 換名字。`, t.ansi1)); }
    if (x.exists === "collected") lines.push(note(`之前收過 ${x.name}：會整份換成這次下載的版本。`, t.working));
    const destDir = slash(x.dest).replace(/\/(SKILL\.md|\.claude-plugin\/plugin\.json)$/, "");
    lines.push(copyOnRight(note(`會放到 ${shortDir(destDir + "/")}`, t.foreground), destDir));
    if (!lk.allowed && lk.can_allow) { allow = true; label = "加進清單並收進來";
      lines.push(note(`${lk.id} 還不在 ${lk.source} 的允許清單（kit.yaml 的 collect_sources）。按下去會一起加進清單，之後這個作者的東西就能收。`, t.working)); }
    else if (!lk.allowed) { block = block ?? "不在允許清單";
      lines.push(note(`${lk.id} 不在 ${lk.source} 的允許清單。這是團隊的倉，要請維護者把它加進 kit.yaml 的 collect_sources 才能收。`, t.ansi1)); }
    if (!multi && !block) lines.push(...this.afterNotes(t, z, lk));
    const act = block ? div().flex_none().text_size(z - 2).text_color(t.ansi1).child(`不能收：${block}`)
      : multi ? div().flex_none().text_size(z - 2).text_color(m.sel.includes(i) ? t.foreground : t.dim).child(m.sel.includes(i) ? "✓ 勾了" : "沒勾")
      : btn(t, z, "collect", this.busy === "收" ? "收進來中…" : label, { small: true, kind: "primary", off: Boolean(this.busy), on: (cx) => this.collect(x, allow, cx) });
    card.child(h_flex().gap(6).items_center()
        .child(copyOnRight(div().font_semibold().child(x.name), x.name))
        .child(copyOnRight(div().flex_1().text_size(z - 2).text_color(t.dim).child(x.path === "." ? "（在 repo 最外層）" : `（在 ${x.path}/）`), x.path))
        .child(act))
      .children(lines);
    if (!multi) {
      if (this.busy === "收") card.child(this.working(t, z, "收進來中：下載、複製檔案…"));
      return box.child(card);
    }
    // several: what the ticked ones have between them, and one button for all of them
    const picked = m.sel.map((j) => sk[j]).filter(Boolean);
    const count = (f) => picked.filter(f).length;
    const all = v_flex().gap(5).p(8).rounded(6).bg(t.background).border_1().border_color(t.accent)
      .child(div().font_semibold().child(`勾了 ${picked.length} 個`));
    const run_ = count((y) => String(y.scripts ?? "").trim()), gpl = count((y) => y.license === "GPL"), unk = count((y) => y.license === "unknown"), again = count((y) => y.exists === "collected");
    if (run_) all.child(note(`⚠ 其中 ${run_} 個有會執行的程式，送出前請看過（點它看是哪些）。`, t.working));
    if (gpl) all.child(note(`其中 ${gpl} 個是 GPL 類授權：改了再發布要公開原始碼。`, t.foreground));
    if (unk) all.child(note(`其中 ${unk} 個認不出授權種類：收進來後請自己看它的 LICENSE。`, t.foreground));
    if (again) all.child(note(`其中 ${again} 個之前收過：會整份換成這次下載的版本。`, t.working));
    if (allow) all.child(note(`${lk.id} 會一起加進 ${lk.source} 的允許清單。`, t.working));
    all.child(note("會一個一個收（每個都重新下載一次，大的 repo 要等一下）；不能收的會跳過，最後列出來。收好一個就出現在技能清單「收來的」底下（照網址分一組），不用等全部收完。"));
    all.children(this.afterNotes(t, z, lk));
    all.child(h_flex().gap(6).items_center()
      .child(btn(t, z, "collect-many", this.busy === "收" ? "收進來中…" : `${allow ? "加進清單並收進來" : "收進來"}（${picked.length} 個）`,
        { small: true, kind: "primary", off: Boolean(this.busy) || !picked.length, on: (cx) => this.collectMany(picked, allow, cx) })));
    if (shared(COLLECT)) all.child(this.collectProgress(t, z));
    return box.child(card).child(all);
  }

  // ---------- 貼上設定 (MCP): kit new mcp [name] --config <file> [--to source] [--look] ----------
  // the box the setup is pasted in (made the first time it is shown)
  pasteCode() {
    if (!this.paste) this.paste = TextareaState.new({ placeholder: "例如 {\"mcpServers\": {\"github\": {\"command\": \"npx\", …}}}，或 claude mcp add …", rows: 7 });
    return this.paste;
  }
  // The paste to kit in its file (pastePath(), private first), blanked when kit is done with it, whatever happened;
  // this.pasteFile says it is in use, so close() blanks it when this task is cancelled
  async withPasteFile(text, fn) {
    const file = pastePath();
    await privatePaste(file);
    const before = await readTextFile(file).catch(() => null);
    this.pasteFile = file;
    try {
      await writeTextFile(file, text, before);
      return await fn(file);
    } finally { await this.blankPasteFile(file); }
  }
  // blank the paste file; when that fails, say so (a toast, and this panel's message): it may still hold a token (and
  // it stays in use: close() tries again)
  async blankPasteFile(file) {
    const why = await blankPaste(file);
    if (why == null) { if (this.pasteFile === file) this.pasteFile = null; return true; }
    const text = `貼上的設定沒能從 ${file} 清掉（${clean(why)}）：裡面可能有 token，請自己刪掉這個檔案。`;
    notify({ title: "貼上的設定還在暫存檔裡", body: text, level: "error", timeout: 20000 });
    this.setMsg({ ok: false, plain: true, label: "貼上設定", text, at: Date.now() });
    return false;
  }
  pasteArgs(name, file, look) {
    const to = this.making?.source;
    return ["new", "mcp", ...(name ? [name] : []), "--config", file, ...(to ? ["--to", to] : []), ...(look ? ["--look"] : [])];
  }
  // 看看會變成什麼: --look (kit writes nothing; it says the yaml, the variables, the packages). server: a name picked
  // from the paste's servers (several_servers / not_found; shown as written there, sent as kit's name: serverName),
  // which becomes the name
  lookPaste(cx, server = null) {
    const m = this.making;
    if (!m) return;
    if (server) this.newName.set_value(server);
    const text = this.pasteCode().value();
    if (!text.trim()) { m.pasted = { err: "先把設定貼在上面的框裡。" }; cx.notify(); return; }
    if (!this.startBusy("看設定", SHORT)) return;
    m.pasted = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const name = this.newName.value().trim();
        const r = await this.withPasteFile(text, (f) => kit(this.pasteArgs(name, f, true), SHORT));
        const { data, error } = kitJson(r, "kit new mcp --look");
        m.pasted = error ? { err: pasteError(error), servers: error.servers ?? [] } : { data, text, name };
      } catch (e) {
        m.pasted = { err: `沒辦法把設定交給 kit：${e?.message ?? e}` };
      } finally { this.endBusy(); cx.notify(); }
    });
  }
  // 建立: the same without --look (only what was just looked at: the paste and the name unchanged), then open the file
  createPaste(cx) {
    const m = this.making, p = m?.pasted, x = p?.data;
    if (!x) return;
    const name = this.newName.value().trim(), text = this.pasteCode().value();
    if (text !== p.text || name !== p.name) { m.pasted = { err: "貼上的內容或名字改過了：再按一次「看看會變成什麼」。" }; cx.notify(); return; }
    if (!this.startBusy("建立", SHORT + LOAD_TTL)) return;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await this.withPasteFile(text, (f) => kit(this.pasteArgs(name, f, false), SHORT));
        if (r.code !== 0) { m.pasted = { ...p, err: clean(r.err || r.out) || `建立失敗（${r.code}）` }; return; }
        this.making = null;
        this.newName.set_value("");
        this.paste?.set_value("");
        this.setMsg({ ok: true, plain: true, label: "建立", text: [`已建立 mcp:${x.name}（在 ${x.source}）。`, ...pasteNext(x)].join("\n"), at: Date.now() });
        const d = await loadNewest(LOAD, DATA, loadRepo);
        const it = (d.items ?? []).find((i) => i.kind === "mcp" && i.name === x.name);
        if (it) await this.openItem(it, cx);
      } catch (e) {
        m.pasted = { ...p, err: `沒辦法把設定交給 kit：${e?.message ?? e}` };
      } finally { this.endBusy(); cx.notify(); }
    });
  }
  // what kit said it would write, and the button that writes it
  pasteSteps(t, z, box, m, note, chip) {
    const p = m.pasted, busy = this.busy;
    box.child(h_flex().gap(6)
      .child(btn(t, z, "paste-look", busy === "看設定" ? "讀取中…" : p?.data ? "再看一次" : "看看會變成什麼", { small: true, kind: p?.data ? undefined : "primary",
        off: Boolean(busy), on: (cx) => this.lookPaste(cx) }))
      .child(btn(t, z, "make-cancel", "取消", { small: true, on: (cx) => { this.making = null; cx.notify(); } })));
    if (p?.err) box.child(v_flex().gap(4).p(8).rounded(6).bg(t.background)
      .child(div().text_size(z - 1.5).text_color(t.ansi1).child(textBlock("paste-err", p.err)))
      .when((p.servers ?? []).length > 0, (el) => el.child(h_flex().gap(4).flex_wrap()
        .children(p.servers.map((s) => chip(`paste-server-${s}`, s, false, (cx) => this.lookPaste(cx, serverName(s))))))));
    const x = p?.data;
    if (!x) return box.child(note("先按「看看會變成什麼」：kit 只列出會寫成什麼，還不會放進你的倉。", t.dim));
    const card = v_flex().gap(5).p(8).rounded(6).bg(t.background);
    card.child(h_flex().gap(6).items_center()
      .child(copyOnRight(div().font_semibold().child(x.name), x.name))
      .child(div().text_size(z - 2).text_color(t.muted).child(TYPE_NAME[x.type] ?? x.type))
      .child(copyOnRight(div().flex_1().min_w(0).truncate().text_size(z - 2).text_color(t.dim).child(`→ ${shortDir(x.path)}`), x.path))
      .child(x.exists ? div().flex_none().text_size(z - 2).text_color(t.ansi1).child("已經有同名的")
        : btn(t, z, "paste-make", busy === "建立" ? "建立中…" : "建立", { small: true, kind: "primary", off: Boolean(busy), on: (cx) => this.createPaste(cx) })));
    if (x.exists) card.child(note(`${x.source} 已經有 mcp:${x.name}（就是上面這個檔案），不會蓋掉它：在上面寫另一個名字，再看一次。`, t.ansi1));
    card.child(div().p(6).rounded(6).bg(t.raised).font_family(mono()).text_size(z - 2).child(textBlock(`paste-yaml-${x.name}`, String(x.yaml ?? "").trimEnd())));
    for (const s of x.secrets ?? []) card.child(note(`${s.where} 像是密碼或 token：檔案裡寫成 \${${s.var}}，值沒有寫進去。`, t.foreground));
    if ((x.vars ?? []).length) card.child(note(`每台電腦要先設定環境變數（只有名字，值各自設）：${x.vars.join("、")}`, t.working));
    for (const pk of x.packages ?? []) card.child(note(pk.version
      ? `套件 ${pk.package} 固定在 ${pk.version} 版${pk.bad ? `；kit 不幫它裝（${pk.bad}），每次啟動時下載` : ""}`
      : `套件 ${pk.package} 查不到最新版本，沒有固定版本${pk.bad ? `；kit 不幫它裝（${pk.bad}）` : ""}`, pk.bad || !pk.version ? t.working : t.foreground));
    if ((x.requires ?? []).length) card.child(note(`它要的程式：${x.requires.join("、")}（這台沒有的話，MCP 清單上會說，按「安裝」）`, t.muted));
    for (const w of x.warnings ?? []) card.child(note(`⚠ ${w}`, t.working));
    card.child(note(pasteNext(x).join("\n"), t.muted));
    return box.child(card);
  }

  // 下載看看: kit collect --look (only looks; nothing is written)
  look(cx) {
    const m = this.making, url = this.newUrl.value().trim();
    if (!m) return;
    if (!url) { m.urlErr = "先在上面貼上網址（灰字只是例子）"; this.newUrl.focus(); cx.notify(); return; }
    if (!this.startBusy("下載", SHORT)) return;
    m.look = null; m.pick = 0; m.sel = null; m.progress = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await kit(["collect", url, "--look", ...(m.source ? ["--to", m.source] : [])], SHORT);
        const { data, error } = kitJson(r, "kit collect --look");
        if (error) { this.setMsg({ ok: false, label: "下載看看", text: clean(r.err ?? "") || error.message, at: Date.now() }); return; }
        m.look = data;
        this.setMsg(null);
      } finally { this.endBusy(); cx.notify(); }
    });
  }

  // what happens after 收進來, under its button: your own source is sent right away (unless it has other changes); a team
  // source goes through 送出 (a PR). Never added anywhere: that is the agent's Kit list
  afterNotes(t, z, lk) {
    const note = (s, c = t.muted) => div().text_size(z - 1.5).text_color(c).child(s);
    if (lk.push !== "direct") return [note(`收進來後：用 git diff 看收了哪些檔案 → 清單上面黃色那條按「${sendWord()}」開 PR → 合併、kit sync 後，在 agent 視窗上的 Kit 清單加到要用的地方。`)];
    const other = (this.data?.dirty ?? []).some((y) => y.name === lk.source);
    // collecting only puts it in the source; using it is a separate step, in an agent's Kit list (jay, 2026-11-22)
    return [
      note(other ? `${lk.source} 還有別的改動沒送：收好不會自動送出，請按清單上面黃色那條的「${sendWord()}」一起送。`
        : `收好就直接送出（${lk.source} 是你自己的倉，剛才「下載看看」已經看過要收什麼）。`, other ? t.working : t.muted),
      note("只是收進來，還沒有 agent 會用：要用，到 agent 視窗上的 Kit 清單加到要用的地方。"),
    ];
  }

  // 收進來 (one): the same as several
  collect(x, allow, cx) { this.collectMany([x], allow, cx); }

  // 收進來（N 個）: kit collect for each ticked one, one after another (kit writes the lock each time), the same URL and
  // --allow as one; what wasn't collected is listed with kit's reason; then the list, its group open
  collectMany(picked, allow, cx) {
    const m = this.making, lk = m?.look;
    if (!lk || !picked.length) return;
    if (!this.startBusy("收", LONG + SHORT * picked.length)) return;
    // your own source (push: direct): sent right after (you looked at it in 下載看看) unless it has other changes not
    // sent yet (those go through 送出, where you see them), and added to the whole account if 加到整個帳號 is ticked
    const own = lk.push === "direct", other = (this.data?.dirty ?? []).some((y) => y.name === lk.source);
    setShared(COLLECT, { url: lk.url, ref: lk.ref || null, id: lk.id, source: lk.source, allow: Boolean(allow), todo: picked.map((x) => ({ name: x.name, path: x.path })), kind: picked[0]?.kind === "plugin" ? "plugin" : "skill",
      total: picked.length, ok: [], bad: [], build: BUILD, push: lk.push ?? null, send: own && !other, other: own && other });
    setShared(SIGN_HINT, null);
    // its group open from the start: each one collected shows in the list right away, not only when all are done
    // (a long run that showed nothing new for minutes read as failed)
    const g = urlId(lk.url);
    localSet("kit.groups", JSON.stringify([...this.openGroups().filter((x) => x !== g), g]));
    cx.notify();
    this.runCollect(cx);
  }

  // 更新 (was 收新版): kit collect <name> again for each collected skill whose author has a newer one (kit outdated), one source at
  // a time (the first that has some); then as after 收進來 (your own source is sent right after when nothing else waits)
  // only: one row (只更新這個, under 看改了什麼) instead of all of the first source's
  collectNew(cx, only = null) {
    const o = shared(OUTDATED), rows = only ? [only] : (this.data?.items ?? []).filter((i) => (i.kind === "skill" || i.kind === "plugin") && i.from && outdatedOf(o, i) === "new");
    if (!rows.length) return;
    const source = rows[0].src, picked = rows.filter((i) => i.src === source), s = (this.data?.sources ?? []).find((x) => x.name === source);
    if (!this.startBusy("收", LONG + SHORT * picked.length)) return;
    const own = s?.push === "direct", other = (this.data?.dirty ?? []).some((y) => y.name === source);
    setShared(COLLECT, { url: null, id: "原作者的新版", source, allow: false, byName: true, todo: picked.map((i) => ({ name: i.name, path: "" })),
      total: picked.length, ok: [], bad: [], build: BUILD, push: s?.push ?? null, send: own && !other, other: own && other });
    setShared(SIGN_HINT, null);
    cx.notify();
    this.runCollect(cx);
  }

  // 收來的 still the authors' newest? kit outdated --json (kit api 1.8), when something was collected: once a day by
  // itself, ⟳ asks now. A failed ask waits a day too (the line says it failed; ⟳ tries again)
  outdatedDue() {
    if (this.outBusy || !apiAtLeast(null, 8) || !(this.data?.items ?? []).some((i) => i.from)) return false;
    return Date.now() - (shared(OUTDATED)?.at ?? 0) > OUTDATED_TTL;
  }
  checkOutdated(cx) {
    if (this.outBusy) return;
    this.outBusy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { data, error } = kitJson(await kit(["outdated", "--json"], SHORT), "kit outdated --json");
        const o = error ? { skills: {}, ...(shared(OUTDATED) ?? {}), at: Date.now(), err: error.message } : outdatedFrom(data, Date.now(), shared(OUTDATED)?.later);
        setShared(OUTDATED, o);
        localSet("kit.outdated", JSON.stringify(o));
      } catch {} finally { this.outBusy = false; try { cx.notify(); } catch {} }
    });
  }
  // 收來的's head: what kit outdated said (原作者有 N 個新版、M 個連不到原作者, when), ⟳, and 更新（N）
  theirsHead(t, z) {
    const o = shared(OUTDATED), api = apiAtLeast(null, 8), mine = (this.data?.items ?? []).filter((i) => (i.kind === "skill" || i.kind === "plugin") && i.from);
    const nNew = mine.filter((i) => outdatedOf(o, i) === "new").length, nGone = mine.filter((i) => i.kind === this.kind && outdatedOf(o, i) === "unreachable").length; // (this tab's: the list below shows no other)
    const nLater = mine.filter((i) => outdatedOf(o, i) === "later").length;
    // 更新 takes one source at a time (collectNew): its count is what this press does
    const firstSrc = mine.find((i) => outdatedOf(o, i) === "new")?.src, nNow = mine.filter((i) => i.src === firstSrc && outdatedOf(o, i) === "new").length;
    // the counts only, so they fit beside the buttons; when it was asked is in the hover
    const said = !api ? "" : this.outBusy ? "查原作者有沒有新版…" : o?.err ? `沒查成功：${o.err}`
      : !o?.at ? "" : [nNew ? `原作者有 ${nNew} 個新版` : "", nLater ? `${nLater} 個先不收` : "", nGone ? `${nGone} 個連不到原作者` : ""].filter(Boolean).join("、") || "都是原作者最新的";
    const when = o?.at && !this.outBusy ? `${agoText(o.at)}查的` : "";
    const keep = (o2, cx) => { setShared(OUTDATED, o2); localSet("kit.outdated", JSON.stringify(o2)); cx.notify(); };
    return h_flex().flex_none().px(8).pt(8).pb(2).gap(6).items_center()
      .child(div().flex_none().text_size(z - 2).font_semibold().text_color(t.dim).child("收來的（照網址分）"))
      .child(div().id("outdated-said").flex_1().min_w(0).truncate().text_size(z - 2.5).text_color(o?.err || nGone ? t.ansi1 : nNew ? t.accent : t.dim).tooltip([said, when].filter(Boolean).join("，")).child(said))
      .when(api, (el) => el.child(btn(t, z, "outdated-check", this.outBusy ? "查…" : "⟳", { tiny: true, off: Boolean(this.outBusy), on: (cx) => this.checkOutdated(cx) })))
      .when(nNew > 0, (el) => el.child(btn(t, z, "outdated-later", "先不收", { tiny: true, on: (cx) => keep(outdatedLater(o), cx) })))
      .when(nLater > 0 && nNew === 0, (el) => el.child(btn(t, z, "outdated-remind", "再提醒", { tiny: true, on: (cx) => keep(outdatedRemind(o), cx) })))
      .when(nNew > 0, (el) => el.child(btn(t, z, "outdated-collect", `更新（${nNow}）`, { tiny: true, kind: "primary", off: Boolean(this.busy || shared(COLLECT)), on: (cx) => this.collectNew(cx) }).tooltip(`重新收原作者的新版，換掉 ${firstSrc} 裡的 ${nNow} 個${nNew > nNow ? `（其他來源的 ${nNew - nNow} 個下一次再按）` : ""}`)));
  }

  // a run another build started (or that stopped without ending): go on with what is left, in whichever copy takes the lock
  resumeCollect(cx) {
    let j = shared(COLLECT);
    if (!j || typeof j !== "object" || !Array.isArray(j.todo)) { setShared(COLLECT, null); return; }
    if (!this.startBusy("收", LONG + SHORT * Math.max(1, j.todo.length))) return;
    if (j.build !== BUILD && j.todo.length > 1) j = { ...j, todo: [...j.todo.slice(1), j.todo[0]] };
    setShared(COLLECT, { ...j, build: BUILD });
    cx.notify();
    this.runCollect(cx);
  }

  // one kit collect after another off the shared list, which is written after each; then (all tried, some collected)
  // what comes after (afterCollect: send, add); the message once all that is done
  runCollect(cx) {
    cx.spawn(async (cx) => {
      let j = shared(COLLECT), after = [];
      try {
        while (j?.todo?.length) {
          const x = j.todo[0];
          const r = await kit(j.byName ? ["collect", x.name, "--to", j.source] : ["collect", j.url, "--to", j.source, "--path", x.path, ...(j.ref ? ["--ref", j.ref] : []), ...(j.allow ? ["--allow"] : [])], LONG)
            .catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
          const ok = r.code === 0;
          j = { ...j, todo: j.todo.slice(1), ok: ok ? [...j.ok, x.name] : j.ok,
            bad: ok ? j.bad : [...j.bad, `${x.name}：${clean(r.err || r.out).trim().split("\n").filter(Boolean).pop() ?? "失敗"}`] };
          setShared(COLLECT, j);
          if (ok) loadNewest(LOAD, DATA, loadRepo).then(() => cx.notify(), () => {});   // not waited for: the next one starts now
          cx.notify();
        }
        if (j && !j.todo?.length && j.ok.length) after = await this.afterCollect(j, cx);
      } finally {
        if (j && !j.todo?.length) {
          const { ok, bad } = j;
          const text = [ok.length ? `收了 ${ok.length} 個（${j.id}）：${ok.join("、")}` : "", bad.length ? `${bad.length} 個沒收：\n${bad.join("\n")}` : "",
            ...after].filter(Boolean).join("\n\n");
          this.setMsg({ ok: ok.length > 0, label: "收進來", text: text || "什麼都沒收", at: Date.now() });
          setShared(COLLECT, null);
          if (ok.length && shared(OUTDATED)) { const o = outdatedDone(shared(OUTDATED), j.source, ok); setShared(OUTDATED, o); localSet("kit.outdated", JSON.stringify(o)); }
          if (ok.length && this.making?.look) { this.making = null; this.newUrl?.set_value(""); }
        }
        this.endBusy();
        try { cx.notify(); } catch {}
      }
      if (j && !j.todo?.length && j.ok.length) { await loadNewest(LOAD, DATA, loadRepo); cx.notify(); }
    });
  }

  // after 收進來: send your own source (kit push: it was looked at in 下載看看), add what was collected to the whole account
  // (kit add skill a b c, kit api 1.8; an older kit one at a time); a source this computer signs for: the sign card.
  // -> the message's lines
  async afterCollect(j, cx) {
    const lines = [], step = (what) => { setShared(COLLECT, { ...shared(COLLECT), after: what }); cx.notify(); };
    let sent = false;
    if (j.send) {
      step(`送出 ${j.source}（kit check、commit、推上去）`);
      const r = await pushJson(j.source, false, LONG).catch((e) => ({ sent: false, text: String(e?.message ?? e) }));
      sent = r.sent;
      lines.push(sent ? `${j.source} 已推上去` : `送出 ${j.source} 沒成功（收的檔案還在）：\n${r.text}\n改好再按清單上面黃色那條的「${sendWord()}」。`);
    } else if (j.other) lines.push(`沒有自動送出：${j.source} 還有別的改動沒送。按清單上面黃色那條的「${sendWord()}」一起送。`);
    else lines.push(`下一步：用 git diff 看收了哪些檔案 → 清單上面黃色那條按「${sendWord()}」送上去（團隊的倉會開 PR，合併、kit sync 後才回到這裡）。`);
    lines.push("還沒有 agent 會用：要用，到 agent 視窗上的 Kit 清單加到要用的地方。");
    if (sent) {
      const d = await loadNewest(LOAD, DATA, loadRepo).catch(() => null), cmd = signHint(d ?? this.data, j.source);
      if (cmd) setShared(SIGN_HINT, { source: j.source, cmd, at: Date.now() });
    }
    this.changed();
    return lines;
  }

  // how far 收進來（N 個） is: a bar that fills, and the names
  collectProgress(t, z) {
    const j = shared(COLLECT), done = j.total - j.todo.length, next = j.todo[0]?.name;
    if (!next && j.after) return this.working(t, z, `收完了 ${done}/${j.total}，${j.after}…`, done, j.total);
    const more = j.ok.length ? `（已收好 ${j.ok.length} 個，在下面清單${j.bad.length ? `；${j.bad.length} 個沒收` : ""}）` : j.bad.length ? `（${j.bad.length} 個沒收）` : "";
    return this.working(t, z, next ? `收進來中 ${done}/${j.total}：${next}${more}` : `收完了 ${done}/${j.total}${more}`, done, j.total);
  }

  make(cx) {
    const name = this.newName.value().trim(), kind = this.kind, to = this.making?.source;
    if (!name) return;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) { this.setMsg({ ok: false, label: "新增", text: "名字只能用小寫英文、數字和 -", at: Date.now() }); cx.notify(); return; }
    if (!this.startBusy("新增", SHORT + LOAD_TTL)) return;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await kit(["new", kind, name, ...(to ? ["--to", to] : [])], SHORT);
        if (r.code !== 0) { this.setMsg({ ok: false, label: "新增", text: clean(r.err || r.out), at: Date.now() }); return; }
        this.making = null;
        this.newName.set_value("");
        this.setMsg(null);
        const d = await loadNewest(LOAD, DATA, loadRepo);
        const it = (d.items ?? []).find((i) => i.kind === kind && i.name === name);
        if (it) await this.openItem(it, cx);
      } finally { this.endBusy(); cx.notify(); }
    });
  }

  // the 收來的 groups that are open (kept on this computer)
  openGroups() { try { const v = JSON.parse(localGet("kit.groups") || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
  // a group's head: ▸ author/repo, how many, a dot when one changed; a click opens or closes it
  groupHead(t, z, g, open) {
    const ch = g.rows.some((i) => i.changed), o = shared(OUTDATED);
    const nNew = g.rows.filter((i) => outdatedOf(o, i) === "new").length, gone = g.rows.some((i) => outdatedOf(o, i) === "unreachable");
    const badge = (text, color) => div().flex_none().px(5).rounded(4).text_size(z - 2.5).text_color(t.background).bg(color).child(text);
    const mark = (text, color) => div().flex_none().text_size(z - 2.5).text_color(color).child(text);   // a quiet word, no pill
    return h_flex().id(`group-${g.from}`).gap(6).items_center().px(8).py(6).rounded(6).cursor_pointer()
      .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        const now = this.openGroups().filter((x) => x !== g.from);
        localSet("kit.groups", JSON.stringify(open ? now : [...now, g.from]));
        cx.notify();
      })
      .child(div().flex_none().w(10).text_color(t.dim).child(open ? "▾" : "▸"))
      .child(copyOnRight(div().min_w(0).truncate().font_semibold().child(g.from), g.from))
      .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(`${g.rows.length} 個`))
      .when(ch, (el) => el.child(div().size(6).rounded(3).bg(t.working)))
      .when(nNew > 0, (el) => el.child(mark(nNew === g.rows.length ? "原作者有新版" : `${nNew} 個原作者有新版`, t.muted)))
      .when(gone, (el) => el.child(badge("連不到", t.ansi1)))
      .child(div().flex_1());
  }

  // a row: name, marks (改過 / 新 / 團隊必備), what it is and where from (from: the URL it was collected from, for one
  // outside a group); click to open it
  repoRow(t, z, i, from = false) {
    const badge = (text, color) => div().flex_none().px(5).rounded(4).text_size(z - 2.5).text_color(t.background).bg(color).child(text);
    const mark = (text, color) => div().flex_none().text_size(z - 2.5).text_color(color).child(text);
    const ver = apiAtLeast(null, 14) ? versionText(i) : null;   // kit api 1.14: "11/21 版", "原作者 11/10 版"
    // 看改了什麼 (kit api 1.16, kit outdated --diff): on a collected one whose author has a newer one
    const st = i.from ? outdatedOf(shared(OUTDATED), i) : null, canDiff = (st === "new" || st === "later") && apiAtLeast(null, 16);
    const dv = canDiff ? this.diffs?.[`${i.src}|${i.name}`] : null;
    const row = h_flex().id(`repo-${i.kind}-${i.name}`).gap(8).items_center().px(8).py(6).rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
      .on_click((_e, cx) => cx.spawn(async (cx) => { await this.openItem(i, cx); cx.notify(); }))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(5).items_center().min_w(0)
          .child(copyOnRight(div().min_w(0).truncate().font_semibold().child(i.name), i.name))
          .when(Boolean(i.changed), (el) => el.child(badge("改過", t.working)))
          .when(Boolean(checkBad(this.data, i.src)?.bad?.some((b) => b.kind === i.kind && b.name === i.name)), (el) => el.child(badge("送不出去", t.ansi1)))
          .when(Boolean(i.new), (el) => el.child(badge("新", t.done)))
          .when(Boolean(i.from) && outdatedOf(shared(OUTDATED), i) === "new", (el) => el.child(mark("原作者有新版", t.muted)))
          .when(Boolean(i.from) && outdatedOf(shared(OUTDATED), i) === "later", (el) => el.child(mark("原作者有新版・先不收", t.dim)))
          .when(Boolean(i.from) && outdatedOf(shared(OUTDATED), i) === "unreachable", (el) => el.child(badge("連不到", t.ansi1)))
          .when(i.status === "required", (el) => el.child(badge("團隊必備", t.accent)))
          .when(Boolean(ver), (el) => el.child(div().id(`repo-ver-${i.kind}-${i.name}`).flex_none().text_size(z - 2.5).text_color(t.muted).tooltip(ver.tip || ver.text).child(ver.text))))
        .child(copyOnRight(div().min_w(0).truncate().text_size(z - 1.5).text_color(t.muted).child([from && i.from ? `收自 ${i.from}` : "", i.description_zh || i.description, i.src].filter(Boolean).join(" · ") || "（還沒寫說明）"),
          i.description_zh || i.description || i.path))
        .when(Boolean(partsLine(i.parts)), (el) => el.child(div().text_size(z - 1.5).text_color(t.dim).child(partsLine(i.parts)))))
      .when(canDiff, (el) => el.child(btn(t, z, `diff-${i.src}-${i.name}`, dv?.open ? "收起來" : "看改了什麼", { tiny: true, on: (cx) => this.toggleDiff(i, cx) })))
      .child(div().flex_none().text_color(t.dim).child("›"));
    return dv?.open ? v_flex().child(row).child(this.diffBox(t, z, i, dv)) : row;
  }

  // ---------- 看改了什麼: kit outdated --diff (what the author changed in that folder since it was collected) ----------
  // kept per row while the panel lives (this.diffs["source|name"]: { open, busy, data, err, file: { name, busy, text, cut, err } });
  // kit fetches and works it out, this only draws it
  toggleDiff(i, cx) {
    const k = `${i.src}|${i.name}`, dv = (this.diffs ??= {})[k];
    if (dv?.open) dv.open = false;
    else { this.diffs[k] = { ...(dv ?? {}), open: true }; if (!dv?.data && !dv?.busy) this.loadDiff(i, cx); }
    cx.notify();
  }
  loadDiff(i, cx, file = null) {
    const dv = this.diffs?.[`${i.src}|${i.name}`];
    if (!dv) return;
    if (file) dv.file = { name: file, busy: true }; else { dv.busy = true; dv.err = null; }
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await kit(["outdated", "--diff", i.name, "--to", i.src, ...(file ? ["--file", file] : []), "--json"], SHORT).catch((e) => ({ code: 1, out: "", err: String(e?.message ?? e) }));
      const { data, error } = kitJson(r, "kit outdated --diff");
      if (file) { if (dv.file?.name === file) dv.file = { name: file, busy: false, text: String(data?.diff ?? ""), cut: data?.diff_cut === true, err: error?.message ?? null }; }
      else { dv.busy = false; dv.data = error ? null : data; dv.err = error?.message ?? null; }
      try { cx.notify(); } catch {}
    });
  }
  diffBox(t, z, i, dv) {
    const k = `${i.src}|${i.name}`, d = dv.data;
    const box = v_flex().id(`diffbox-${k}`).mx(8).mb(6).p(8).gap(6).rounded(6).bg(t.raised).text_size(z - 1.5).on_mouse_down("left", stop);
    if (dv.busy) return box.child(waiting(t, z - 1.5, "向原作者拿改了什麼…"));
    if (dv.err || !d) return box.child(div().text_color(t.ansi1).child(textBlock(`diff-err-${k}`, `看不到改了什麼：${dv.err ?? "kit 沒有回答"}`)))
      .child(h_flex().child(btn(t, z, `diff-again-${k}`, "再試一次", { tiny: true, on: (cx) => this.loadDiff(i, cx) })));
    const commits = d.commits ?? [], files = d.files ?? [];
    box.child(div().child(`你的是 ${d.commit_date || "?"} 的版本，原作者現在是 ${d.now_date || "?"}`));
    if (!commits.length && !files.length) box.child(div().text_color(t.muted).child(d.license ? "這個資料夾沒有改，只改了原作者的授權檔" : "這個資料夾沒有改"));
    else if (d.license) box.child(div().text_color(t.blocked).child("原作者的授權檔也改了，更新前請看一下授權有沒有變"));
    if (commits.length) {
      box.child(div().font_semibold().child(`原作者改了 ${commits.length}${commits.length >= 100 ? " 次以上" : " 次"}（新的在上面）`));
      box.child(v_flex().gap(1).children(commits.slice(0, DIFF_COMMITS).map((c) => h_flex().gap(8).min_w(0)
        .child(div().flex_none().text_color(t.muted).child(String(c.date ?? "")))
        .child(copyOnRight(div().min_w(0).truncate().child(String(c.subject ?? "")), String(c.subject ?? ""))))));
      if (commits.length > DIFF_COMMITS) box.child(div().text_color(t.dim).child(`還有 ${commits.length - DIFF_COMMITS} 次沒列出來`));
    }
    if (files.length) {
      const words = { A: "新增", M: "改了", D: "刪了" };
      box.child(div().font_semibold().child(`改了哪些檔（${files.length} 個，點一個看差異）`));
      for (const f of files) {
        const on = dv.file?.name === f.path;
        box.child(h_flex().id(`diff-file-${k}-${f.path}`).gap(8).min_w(0).px(4).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { if (on) { dv.file = null; cx.notify(); } else this.loadDiff(i, cx, f.path); })
          .child(div().flex_none().text_color(t.dim).child(on ? "▾" : "▸"))
          .child(div().flex_none().text_color(t.muted).child(words[f.status] ?? f.status))
          .child(div().flex_1().min_w(0).truncate().font_family(mono()).child(f.path))
          .when(f.added != null, (el) => el.child(div().flex_none().text_color(t.done).child(`+${f.added}`)))
          .when(f.removed != null, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`−${f.removed}`))));
        if (on) box.child(this.diffText(t, z, k, dv.file));
      }
    }
    return box.child(h_flex().gap(6).pt(2)
      .child(btn(t, z, `diff-take-${k}`, "只更新這個", { tiny: true, kind: "primary", off: Boolean(this.busy || shared(COLLECT)), on: (cx) => this.collectNew(cx, i) })
        .tooltip(`重新收原作者的新版，換掉 ${i.src} 裡的 ${i.name}（別的不動）`))
      .child(btn(t, z, `diff-close-${k}`, "收起來", { tiny: true, on: (cx) => this.toggleDiff(i, cx) })));
  }
  // one file's diff: the first DIFF_LINES lines, + green, - red, @@ dim (each line is one element: more would pass Herdr's
  // 50 ms render budget)
  diffText(t, z, k, f) {
    const box = v_flex().ml(14).p(6).rounded(4).bg(t.background).font_family(mono()).text_size(z - 2.5);
    if (f.busy) return box.child(waiting(t, z - 2.5, "讀取中…"));
    if (f.err) return box.child(div().text_color(t.ansi1).child(textBlock(`diff-ferr-${k}-${f.name}`, f.err)));
    const lines = f.text.replace(/\n$/, "").split("\n").filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l));
    if (!lines.length || (lines.length === 1 && !lines[0])) return box.child(div().text_color(t.muted).child("沒有文字的差異（可能是二進位檔）"));
    box.children(lines.slice(0, DIFF_LINES).map((l) => div().whitespace_nowrap().overflow_x_hidden()
      .text_color(l.startsWith("+") ? t.done : l.startsWith("-") ? t.ansi1 : l.startsWith("@@") ? t.dim : t.foreground).child(l || " ")));
    if (lines.length > DIFF_LINES || f.cut) box.child(div().pt(4).text_color(t.dim).child(`只顯示前 ${Math.min(lines.length, DIFF_LINES)} 行${f.cut ? "（這個檔改得很多）" : `，共 ${lines.length} 行`}`));
    return box;
  }

  // ---------- one file in the editor (in the panel, or its own window) ----------
  async openItem(i, cx, value, orig) {
    const text = orig ?? await readTextFile(i.path).catch(() => null);
    if (text === null) { this.openErr = true; this.setMsg({ ok: false, label: "打開", text: `讀不到 ${shortDir(i.path)}`, at: Date.now() }); return; }
    this.openErr = false;
    this.code?.release();
    this.code = newEditor(value ?? text, i.kind === "mcp" ? "yaml" : i.kind === "plugin" ? "json" : "md");
    this.edit = { item: i, orig: text, dirty: value != null && value !== text, err: null, saved: false };
    this.mark();
    this.code.on("change", (_e, cx) => {
      const dirty = this.code.value() !== this.edit?.orig;
      if (this.edit && dirty !== this.edit.dirty) { this.edit.dirty = dirty; this.mark(); cx.notify(); }
    });
  }
  // a big window says which file it holds and whether it has unsaved edits (so 放大 never replaces those)
  mark() {
    if (this.role !== "editor" || !this.edit) return;
    setShared(EDITORS, { ...(shared(EDITORS) ?? {}), [this.edit.item.path]: { dirty: this.edit.dirty, at: Date.now() } });
  }

  // the open file moves to a big window (what you typed goes along, saved or not); the panel goes back to its list
  enlarge(cx) {
    const e = this.edit;
    if (!e) return;
    if (liveEditors()[e.item.path]?.dirty) {
      this.setMsg({ ok: false, label: "放大", text: "這個檔案已經開在大視窗裡，還沒存檔。先去那裡存檔或關掉。", at: Date.now() });
      cx.notify();
      return;
    }
    openOverlay({ mod: "kit", kind: "window", key: `kit-editor:${e.item.path}`, width: 0.7, height: 0.85,
      props: { role: "editor", item: e.item, orig: e.orig, value: this.code.value() } });
    this.closeItem(cx);
  }

  closeItem(cx) {
    this.code?.release();
    this.code = null;
    this.edit = null;
    cx.notify();
  }

  saveItem(cx) {
    const e = this.edit;
    if (!e?.dirty) return;
    const text = this.code.value();
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(e.item.path, text, e.orig);
        e.orig = text; e.dirty = false; e.err = null; e.saved = true;
        this.mark();
        if (!e.item.plain) this.changed();   // a file of a source: the repository's list (改過 / 送出) is out of date
      } catch {
        e.err = "這個檔案在別的地方被改過了。先複製你改的，按「重新讀取」，再貼回去。";
      }
      cx.notify();
    });
  }

  // its name and place, 存檔 / 放大 / 重新讀取 / 用編輯器開, then the editor
  editor(t, z) {
    const e = this.edit, i = e.item, big = this.role === "editor";
    const leave = big
      ? btn(t, z, "back", e.dirty ? "✕ 不存，關掉" : "✕ 關掉", { small: true, on: () => closeOverlay(blockProps()?.overlay) })
      : btn(t, z, "back", e.dirty ? "← 不存，回去" : "← 回去", { small: true, on: (cx) => this.closeItem(cx) });
    const unsent = e.saved || i.changed;
    // a plain file (an agent's memory / instruction file, opened from its context popup): nothing to send
    const saidAfter = i.plain ? (e.saved ? "存好了。正在跑的 agent 要開新的對話（/clear）或重開才會讀到。" : "")
      : unsent ? "存好了，還沒送出（倉庫清單上面黃色那條）" : "";
    return v_flex().flex_1().min_h(0)
      .child(h_flex().flex_none().px(10).py(8).gap(6).items_center().border_b(1).border_color(t.border)
        .child(leave)
        .child(v_flex().flex_1().min_w(0)
          .child(copyOnRight(div().truncate().font_semibold().child(i.name), i.name))
          .child(copyOnRight(div().truncate().text_size(z - 2).text_color(t.muted).child(`${i.src ?? i.source} · ${i.rel || shortDir(i.path)}`), i.path)))
        .when(!big, (el) => el.child(btn(t, z, "bigger", "⤢ 放大", { small: true, on: (cx) => this.enlarge(cx) })))
        .child(btn(t, z, "save", e.dirty ? "存檔" : "已存", { small: true, kind: "primary", off: !e.dirty, on: (cx) => this.saveItem(cx) })))
      .when(Boolean(e.err), (el) => el.child(div().flex_none().mx(10).mt(8).p(8).rounded(6).bg(t.raised).text_size(z - 1).text_color(t.blocked).child(textBlock(`edit-err-${i.path}`, e.err))))
      .child(Editor.new(this.code).flex_1().min_h(0))
      .child(h_flex().flex_none().px(10).py(6).gap(6).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().text_size(z - 2).text_color(t.dim).child(e.dirty ? "還沒存檔" : saidAfter))
        .child(btn(t, z, "reload-file", "重新讀取", { small: true, on: (cx) => cx.spawn(async (cx) => { await this.openItem(i, cx); cx.notify(); }) }))
        .child(btn(t, z, "outside", "用編輯器開", { small: true, on: () => { openOutside(i.path).catch(() => {}); } })));
  }

  // ---------- shared pieces ----------
  // needs: "missing" (放進上排) or "old" (更新版面), from layoutNeeds
  moveBanner(t, z, needs) {
    const say = needs === "old"
      ? "這個版面還少「格子｜辦公室」切換，或還有舊版 kit 的東西（kit-agents、kit-pane，或不是 kit 的 pane 標題列）。按下面的按鈕換成現在的：Agents、Kit 按鈕和「格子｜辦公室」切換在上排，每個 agent 視窗上是 Kit 按鈕。"
      : "這個面板還在版面最外面。按下面的按鈕，會放進上排（Agents、Kit 按鈕開關面板，「格子｜辦公室」切換整塊中間），每個 agent 視窗上也會有 Kit 按鈕。";
    return v_flex().flex_none().px(12).py(10).gap(6).bg(t.raised).border_b(1).border_color(t.border)
      .child(div().text_size(z - 1).text_color(this.moveErr ? t.blocked : t.muted).child(this.moveErr ?? say))
      .child(h_flex().child(btn(t, z, "move", needs === "old" ? "更新版面" : "放進上排", { kind: "primary", on: (cx) => cx.spawn(async (cx) => moveIntoBar(this, cx)) })));
  }

  message(t, z, msg) { return messageBox(t, z, this.where, msg, () => this.setMsg(null), squeeze); }

  // working on it: a bar with a piece sliding through it (Herdr animates it; no timer) and what is going on
  // under way: a bar that fills as it goes when how far is known (done / total), else a spinner and the words.
  // No bar that slides back and forth: it flickered, and in a narrow panel it was out of view half the time.
  working(t, z, text, done = null, total = null) {
    if (!(total > 0)) return div().text_size(z - 1.5).child(waiting(t, z - 1.5, text));
    const pct = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
    return v_flex().gap(4)
      .child(div().h(4).w_full().rounded(2).overflow_hidden().bg(t.surface)
        .child(div().h(4).w(`${pct}%`).rounded(2).bg(t.accent)))
      .child(div().text_size(z - 1.5).text_color(t.muted).child(text));
  }

  // The tab-bar button: "kit" plus how many new things there are; click shows / hides the panel.
  renderToggle() {
    const t = theme(), node = find(layout(), NODES.repo), on = node && !node.hidden;
    const d = this.data;
    const news = (d?.items ?? []).filter((i) => i.new).length;
    const badge = d?.error || apiState(null)?.ok === false ? div().text_color(t.ansi1).child("!")
      : news ? div().px(5).rounded(8).text_size(11).font_semibold().bg(t.done).text_color(t.background).child(String(news)) : null;
    return h_flex().size_full().pr(6).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("toggle-kit").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => run("layout.toggle", { id: NODES.repo }))
        .child("Kit")
        .when(Boolean(badge), (el) => el.child(badge)));
  }
}
