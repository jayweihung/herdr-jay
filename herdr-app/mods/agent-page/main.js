// An agent's pages in a pane beside it: the first tab, 進度, is where the agent's work stands (waiting for you, doing,
// to do, done in the last DAYS days), from .pages/<dir>/status.json; the other tabs are the HTML pages it wrote for you
// (.pages/<dir>/<time>-<topic>.html), newest first. The folder is hidden (a dot) because Herdr reloads a mod when a
// file in its folder changes, except under hidden folders: each page written would reload every copy of this mod.
// A new page opens in its tab by itself; status.json is re-read.
// Tabs can be dragged into another order (進度 stays first); the order is .pages/<dir>/order.json, written on the agent's
// machine with WRITE, which the phone app runs too, so both show the same order (docs/agent-page.md).
// Opened from the ⎙ button in an agent pane's header (the kit mod), or by the agent:
//   herdr-app do pane.split '{"direction":"right","pane":"<its pane>","mod":"agent-page","props":{"dir":"t63","beside":"<its pane>"}}'
// (docs/agent-page.md: steps and status.json for agents.)
// An agent on another machine (props.machine, props.term): it writes the same folder there, under the home of the
// user Herdr connects as (~/.config/herdr-app/mods/agent-page/pages/<term>/, or .pages/<term>/: both are read, a file
// in both from the newer, so a stale copy left in one doesn't show); every SYNC ms this copy lists it there
// (through Herdr's connection) and, when something changed, copies the changed files here through the same connection
// (cat there; not scp: a machine reached --via has a command, not a host, as its target), into .pages/<dir>/.
// Files gone there stay here.
// Only local files in this mod's folder: mod.json allows no site, so web links open in the system browser.
// Opening it again for the same dir while one is open closes the new copy (props.pane is the copy's own pane,
// shared "agent-page/<dir>" the one that's open). Either way the keyboard goes back to the agent's pane.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView, ScrollHandle } from "gpui-base";
import { appHome, exec, nextWebEvent, notify, panes, props, run, settings, setShared, shared, spaces, theme, watchFolder, web, webCall, window } from "herdr";
import * as fs from "fs/promises";

const CELL = "page";
const STATUS = "status.json";
const ORDER = "order.json";
// Done items shown: the last DAYS days (older ones stay in the file, counted, not listed).
const DAYS = 3;
const SYNC = 15000;
const REMOTE = ".config/herdr-app/mods/agent-page";
// On the other machine ($1 REMOTE, $2 the terminal): "<cksum> <pages or .pages>/<term>/<name>" per page, status.json and
// order.json in either folder; a name in both only from the newer one (pages/ on a tie). Nothing when neither is there.
// Links are left out, files and the folder alike: an agent in a sandbox writes there and could name a file it can't read.
const LIST = 'cd "$HOME/$1" 2>/dev/null || exit 0; for d in pages .pages; do [ -L "$d/$2" ] && continue; for f in "$d/$2"/*.html "$d/$2"/*.htm "$d/$2"/status.json "$d/$2"/order.json; do [ -f "$f" ] && [ ! -L "$f" ] || continue; n=${f##*/}; if [ "$d" = pages ]; then [ -f ".pages/$2/$n" ] && [ ".pages/$2/$n" -nt "$f" ] && continue; else [ -f "pages/$2/$n" ] && [ ! "$f" -nt "pages/$2/$n" ] && continue; fi; printf "%s %s\\n" "$(cksum < "$f" | tr " " _)" "$f"; done; done; exit 0';
// order.json written whole and atomically (a temp file in the folder, renamed): sh -c WRITE sh <folder> <json>, the
// folder absolute or under $HOME. The phone app writes it with the same command.
// A Windows PC has no sh: there its own folder (absolute) is written with fs.writeFile.
// shortcut: on Windows not atomic (the mod fs has no rename); a torn order.json reads as no order. Remote stays sh.
// The agent writes in that folder too, one in a sandbox as well, and this is in none: a link it left there is not written through.
const WRITE = 'cd && [ ! -L "$1" ] && cd "$1" && [ ! -d order.json ] && set -C && printf "%s\\n" "$2" > .order.json.$$ && mv -f .order.json.$$ order.json';
// One listed file's text, looked at again: it may have become a link since.
const READ = 'f=$HOME/$1; [ ! -L "${f%/*}" ] && [ ! -L "$f" ] || { echo "是連結，不讀" >&2; exit 1; }; cat "$f"';
// A file made elsewhere ($2) put in the folder $1 as $3: a rename, so a link there under that name is replaced, not followed.
const PUT = 'cd && [ ! -L "$1" ] && cd "$1" && [ ! -d "./$3" ] && mv -f "$2" "./$3"';
async function writeOrder(dir, json, on = null) {
  if (!on && window()?.platform === "windows") return fs.writeFile(`${dir}/order.json`, `${json}\n`);
  const r = await exec("sh", ["-c", WRITE, "sh", dir, json], { on, timeout: SYNC });
  if (r.code !== 0) throw new Error(String(r.stderr || `exit ${r.code}`).trim());
}
// The tabs after 進度: pages order.json doesn't list (new ones) first, newest first, so one just written is next to
// 進度; then the listed ones in its order, skipping names whose file is gone.
const arrange = (names, order) => {
  const listed = [...new Set(order)].filter((n) => names.includes(n));
  return [...names.filter((n) => !listed.includes(n)).sort().reverse(), ...listed];
};
const stop = (_e, cx) => cx.stop_propagation();
const size = () => Number(settings().ui_font_size) || 13;
// A dir is a folder name: a terminal id ("t63"); "/" of a remote terminal's id becomes "_". (kit's header.js has the same.)
const clean = (d) => String(d ?? "").replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "") || "default";
const isPage = (n) => /\.html?$/i.test(n) && !n.startsWith(".");
// A tab's title: the name without the time in front and without .html.
const title = (n) => n.replace(/\.html?$/i, "").replace(/^\d{4}-\d{2}-\d{2}-\d{4}-?/, "") || n;
// file:// URL of a local path (macOS /Users/..., Windows C:\Users\...).
const fileUrl = (p) => {
  const s = p.replace(/\\/g, "/");
  return "file://" + (/^[A-Za-z]:/.test(s) ? "/" : "") + encodeURI(s).replace(/#/g, "%23").replace(/\?/g, "%3F");
};
// Herdr's look for the page, in its hash (#mode=dark&bg=…&font=…): a page that reads it (docs/agent-page.md) follows Herdr's
// Appearance instead of the system's light/dark. mode from the surface's brightness, so any theme works.
const pageTheme = (t, s) => {
  const m = /^#?([0-9a-f]{6})/i.exec(String(t.surface ?? "")), n = m ? parseInt(m[1], 16) : 0;
  const light = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140;
  const p = { mode: light ? "light" : "dark", bg: t.surface, panel: t.raised, fg: t.foreground, muted: t.muted, line: t.border, accent: t.accent,
    font: s.ui_font_family, mono: s.font_family };
  return "#" + Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
};
const day = (d) => {
  const x = new Date(d);
  return isNaN(x) ? null : new Date(x.getFullYear(), x.getMonth(), x.getDate());
};
const text = (x) => (typeof x === "string" ? x : String(x?.text ?? ""));
// Text the person can select and copy (cmd+C).
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sel = (id, s) => TextView.html(id, `<span>${esc(s)}</span>`).selectable(true);
const list = (x) => (Array.isArray(x) ? x.filter((i) => text(i)) : []);
// When a file was last written, in ms (null if unknown): the 進度's time is the file's own, not the "updated" the agent
// typed (it may be a date only, or left old).
async function writtenAt(file) {
  const win = window()?.platform === "windows";
  const runs = win
    ? [["powershell", ["-NoProfile", "-Command", "& { param($p) [DateTimeOffset]::new((Get-Item -LiteralPath $p).LastWriteTimeUtc).ToUnixTimeMilliseconds() } '" + file.replace(/'/g, "''") + "'"], 1]]
    : [["stat", ["-f", "%m", file], 1000], ["stat", ["-c", "%Y", file], 1000]]; // macOS, then Linux
  for (const [cmd, args, k] of runs) {
    const r = await exec(cmd, args).catch(() => null);
    const n = Number(String(r?.stdout ?? "").trim());
    if (r?.code === 0 && n > 0) return n * k;
  }
  return null;
}
const ago = (iso, now) => {
  const m = Math.round((now - new Date(iso)) / 60000);
  if (isNaN(m)) return "";
  return m < 1 ? "剛剛" : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.round(m / 60)} 小時前` : `${Math.round(m / 1440)} 天前`;
};

// ---------- the mod's version and 改動紀錄: CHANGES.md beside main.js, newest first ("## 1.2（2026-11-18）", then "- " lines) ----------
// [{ v, date, items }], read once in init (render has 50 ms); the version is the first one's
async function readChanges(mod) {
  let s = "";
  try { s = await fs.readFile(`${appHome().replace(/\\/g, "/").replace(/\/+$/, "")}/mods/${mod}/CHANGES.md`, "utf8"); } catch {}
  const out = [];
  for (const l of s.split(/\r?\n/)) {
    const h = l.match(/^##\s+([^\s（(]+)\s*(?:[（(]([^）)]*)[）)])?/);
    if (h) out.push({ v: h[1], date: h[2] ?? "", items: [] });
    else if (out.length && /^\s*-\s+/.test(l)) out[out.length - 1].items.push(l.replace(/^\s*-\s+/, ""));
  }
  return out;
}
// localStorage <mod>.changes: "1" = 改動紀錄 open; <mod>.changes.<version>: that version's list ("1" / "0", the newest open by default)
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const changesOpen = (mod, list) => list?.length > 0 && lsGet(`${mod}.changes`) === "1";
// v1.2 in the title row; a click opens or closes 改動紀錄 (changesBox)
const versionLabel = (t, z, mod, list) => (list?.length
  ? div().id(`${mod}-version`).flex_none().text_size(z - 2).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); lsSet(`${mod}.changes`, changesOpen(mod, list) ? "0" : "1"); cx.notify(); })
    .child(`v${list[0].v}`)
  : div());
function changesBox(t, z, mod, list) {
  return v_flex().flex_none().mx(10).my(6).p(8).gap(4).rounded(6).bg(t.raised).text_size(z - 1.5).text_color(t.foreground)
    .child(div().font_semibold().child("改動紀錄"))
    .children(list.map((c, i) => {
      const key = `${mod}.changes.${c.v}`, open = (lsGet(key) ?? (i === 0 ? "1" : "0")) === "1";
      return v_flex().gap(2)
        .child(h_flex().id(`${mod}-changes-${i}`).gap(6).items_center().cursor_pointer().hover((s) => s.opacity(0.85)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); lsSet(key, open ? "0" : "1"); cx.notify(); })
          .child(div().w(10).text_color(t.muted).child(open ? "▾" : "▸"))
          .child(div().font_semibold().child(`v${c.v}`))
          .child(div().text_color(t.muted).child(c.date)))
        .when(open, (el) => el.children(c.items.map((s) => div().pl(16).whitespace_normal().child(`• ${s}`))));
    }));
}

export default class AgentPage extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.dir = clean(p.dir);
    this.me = p.pane;
    this.beside = p.beside;
    // opened from a task in Kit's 辦公室 (kit mod 1.119): 「‹ 回到 任務 #N 標題」 on top closes this pane, the task beside as it was
    this.back = typeof p.back === "string" && p.back.trim() ? p.back.trim().slice(0, 80) : null;
    // opened in a tab of its own (kit mod 1.123): the line goes back to that tab and closes this one
    this.backTab = typeof p.backTab === "string" ? p.backTab : null;
    this.page = typeof p.page === "string" && isPage(p.page) ? p.page : null;   // the page it was opened for: said when it isn't there
    this.remote = p.machine ? { machine: String(p.machine), term: clean(p.term ?? String(p.dir ?? "").split("/").pop()) } : null;
    // The agent makes the folder (a mod may not write here); the mod's own folder is watched, which on macOS and
    // Windows includes everything under it.
    this.root = `${appHome()}/mods/agent-page`;
    this.folder = `${this.root}/.pages/${this.dir}`;
    cx.spawn(async (cx) => { this.changes = await readChanges("agent-page"); cx.notify(); });
    this.names = [];
    // 1.10 (#660): the tab row scrolls sideways, which a mouse can't do: when it overflows, 全部 N 頁 ▾ lists every tab
    try { this.tabScroll = ScrollHandle.new(); } catch { this.tabScroll = null; }
    this.over = false;
    this.allOpen = false;
    // The tab last shown for this dir (shared: a reopened pane is a new copy); read() checks its page is still there.
    const kept = shared(`agent-page/${this.dir}/tab`);
    this.tab = typeof kept === "string" ? kept : "status";
    // the kit mod's ⎙ may have set it to a page not seen yet: on another machine it is here only after the first copy
    this.want = this.tab !== "status" ? this.tab : null;
    this.status = null;
    this.alive = true;
    cx.spawn(async (cx) => {
      if (!this.back && this.duplicate()) {   // opened from a task: shown where it was asked for, whatever is open elsewhere
        this.alive = false;
        run("pane.close", { pane: this.me });
        this.giveBack();
        return;
      }
      // Only when this pane is new: a copy made again for the same pane (a machine's layout coming back from its
      // core rebuilds the copies of that space) neither claims nor moves the focus, or each focus would rebuild it.
      // One opened from a task isn't the dir's own (⎙ opens and closes that one): it claims a key of its own.
      const claim = this.back ? "agent-page/back" : `agent-page/${this.dir}`;
      if (!this.me || shared(claim) !== this.me) {
        if (this.me) setShared(claim, this.me);
        this.giveBack();
      }
      if (this.remote) {
        this.sync(cx);
        cx.timer.every(SYNC, (cx) => this.sync(cx));
      }
      cx.spawn(async (cx) => {
        while (this.alive) {
          const e = await nextWebEvent();
          if (e.kind === "loading" || e.kind === "loaded") this.note = null;
          else if (e.kind === "failed") this.note = `載入失敗：${e.error ?? ""}`;
          else if (e.kind === "blocked") this.note = e.url ? `已用瀏覽器開：${e.url}` : "這個連結不能在這裡開";
          else if (e.kind === "crashed") this.note = "頁面當掉了，已重新載入";
          else continue;
          cx.notify();
        }
      });
      await this.read(null);
      if (!this.remote) this.want = null;
      cx.notify();
      while (this.alive) {
        let changed;
        try {
          changed = await watchFolder(this.root);
        } catch (e) {
          this.note = `沒辦法看著 ${this.root}：${e}`;
          cx.notify();
          return;
        }
        if (!this.alive) return;
        // By the end of the path: a linked mod's events may name the folder the link points to.
        const mine = `/agent-page/.pages/${this.dir}/`;
        const files = changed.map((s) => s.replace(/\\/g, "/")).filter((f) => f.includes(mine)).map((f) => f.split("/").pop());
        const pages = files.filter(isPage);
        await this.read(pages.length ? pages[pages.length - 1] : null);
        cx.notify();
      }
    });
  }

  async close() {
    this.alive = false;
  }

  // Another copy for this dir is still open: this one isn't needed.
  duplicate() {
    const other = shared(`agent-page/${this.dir}`);
    return Boolean(this.me && other && other !== this.me && panes().some((x) => x.pane === other && x.mod === "agent-page"));
  }

  // The other machine's folder, copied here when it changed (one sync at a time).
  sync(cx) {
    if (!this.alive || this.syncing) return;
    this.syncing = true;
    cx.spawn(async (cx) => {
      const { machine, term } = this.remote;
      try {
        const r = await exec("sh", ["-c", LIST, "sh", REMOTE, term], { on: machine, timeout: SYNC });
        if (r.code !== 0) throw new Error(String(r.stderr || `exit ${r.code}`).trim());
        const at = new Map(); // name -> its path there, under REMOTE
        const now = new Map(String(r.stdout).split("\n").filter(Boolean).map((l) => {
          const i = l.indexOf(" "), path = l.slice(i + 1), n = path.split("/").pop();
          at.set(n, path);
          return [n, l.slice(0, i)];
        }));
        // order.json is written where the agent writes status.json (that folder is there)
        this.remoteDir = (at.get(STATUS) ?? at.values().next().value ?? "pages").split("/")[0];
        const before = this.listed ?? new Map();
        const changed = [...now].filter(([n, sum]) => before.get(n) !== sum).map(([n]) => n);
        if (changed.length) {
          await this.makeFolder();
          for (const n of changed) {
            const c = await exec("sh", ["-c", READ, "sh", `${REMOTE}/${at.get(n)}`], { on: machine, timeout: 60000 });
            if (c.code !== 0) throw new Error(String(c.stderr || `cat ${n} exit ${c.code}`).trim());
            await this.save(n, String(c.stdout));
          }
          const pages = changed.filter(isPage).sort();
          await this.read(this.listed ? pages[pages.length - 1] ?? null : null);
        }
        this.want = null;
        this.listed = now;
        this.syncNote = null;
      } catch (e) {
        this.syncNote = `從 ${machine} 拿頁面失敗：${e.message ?? e}`;
      } finally {
        this.syncing = false;
        cx.notify();
      }
    });
  }

  // One copied file into this folder: written under Herdr's data/, where no agent in a sandbox writes, then moved in.
  // (A Windows PC has no sh, and no sandboxed agent: written in place.)
  async save(name, text) {
    if (window()?.platform === "windows") return fs.writeFile(`${this.folder}/${name}`, text);
    const made = `${appHome()}/data/agent-page`, file = `${made}/${this.dir}-${name}`;
    await fs.mkdir(made, { recursive: true });
    await fs.writeFile(file, text);
    const r = await exec("sh", ["-c", PUT, "sh", this.folder, file, name]);
    if (r.code !== 0) throw new Error(String(r.stderr || `write ${name}`).trim());
  }

  // fs.mkdir may refuse a linked mod's folder (it isn't under Herdr's home once the link is followed): then mkdir.
  async makeFolder() {
    try {
      await fs.mkdir(this.folder, { recursive: true });
    } catch {
      const r = window()?.platform === "windows"
        ? await exec("cmd", ["/c", "mkdir", this.folder.replace(/\//g, "\\")])
        : await exec("mkdir", ["-p", this.folder]);
      if (r.code !== 0) throw new Error(String(r.stderr || "mkdir").trim());
    }
  }

  // Why this agent waits for you, as the kit mod shares it ("agents.waiting": address -> { why }), or null.
  kitWaits() {
    const addr = this.remote ? `${this.remote.machine}/${this.remote.term}` : this.dir;
    const w = (shared("agents.waiting") ?? {})[addr];
    return w && typeof w.why === "string" && w.why.trim() ? w.why.trim() : null;
  }

  // 「‹ 回到 …」: this pane closed and the one beside it focused; in a tab of its own: that tab shown, this one closed
  goBack() {
    if (!this.backTab) { run("pane.close", { pane: this.me }); this.giveBack(); return; }
    const mine = (spaces() ?? []).find((s) => s.active)?.tabs?.find((tb) => tb.active)?.id;   // pressed: the tab shown is its own
    if ((spaces() ?? []).some((s) => (s.tabs ?? []).some((tb) => tb.id === this.backTab))) run("tab.select", { id: this.backTab });
    if (mine && mine !== this.backTab && panes().filter((x) => x.tab === mine).every((x) => x.mod === "agent-page")) run("tab.close", { id: mine });
  }

  // pane.split focuses the new pane; the person was typing to the agent.
  giveBack() {
    if (this.beside && panes().some((x) => x.pane === this.beside)) run("pane.focus", { pane: this.beside });
  }

  // Reads the folder, order.json and status.json; opens `written` (a page) if given; a tab whose page is gone goes to 進度.
  async read(written) {
    let names = [];
    try {
      names = (await fs.readdir(this.folder)).filter(isPage);
    } catch {
      names = [];
    }
    let order = [];
    try {
      order = JSON.parse(await fs.readFile(`${this.folder}/${ORDER}`, "utf8")).order;
    } catch {} // missing or broken: newest first
    this.wasRead = true;
    this.names = arrange(names, Array.isArray(order) ? order : []);
    try {
      const s = await fs.readFile(`${this.folder}/${STATUS}`, "utf8");
      this.status = JSON.parse(s);
      this.statusError = null;
      this.statusAt = await writtenAt(`${this.folder}/${STATUS}`);
    } catch (e) {
      // Missing: not written yet. Broken JSON (half written, or a mistake): keep the last good one, say so.
      this.statusError = /ENOENT|not found|no such/i.test(String(e)) ? null : `status.json 讀不了：${e.message ?? e}`;
      if (!this.statusError) this.status = null;
    }
    const before = this.tab;
    if (this.want && this.names.includes(this.want)) this.tab = this.want;
    else if (written && this.names.includes(written)) this.tab = written;
    else if (this.tab !== "status" && !this.names.includes(this.tab)) this.tab = "status";
    // The same src never loads again: a page rewritten in place needs a reload.
    if (written && written === before) webCall(CELL, "reload");
    if (this.tab !== before) this.keepTab();
  }

  // the page it was opened for isn't in the folder (another machine's: once its list came): said, not only 進度 in its place
  missing() {
    return Boolean(this.page && this.wasRead && (!this.remote || this.listed) && !this.names.includes(this.page));
  }

  keepTab() {
    setShared(`agent-page/${this.dir}/tab`, this.tab);
  }

  // A tab dropped on another takes its place (on 進度: the first page); order.json gets every page, written on the
  // agent's machine (and here, the copy this pane reads, until the next sync copies it back).
  move(name, onto, cx) {
    const before = this.names;
    if (!before.includes(name) || name === onto) return;
    const names = before.filter((n) => n !== name);
    names.splice(onto === "status" ? 0 : Math.max(0, before.indexOf(onto)), 0, name);
    this.names = names;
    cx.notify();
    const json = JSON.stringify({ order: names, updated: new Date().toISOString() });
    cx.spawn(async (cx) => {
      try {
        if (this.remote) await writeOrder(`${REMOTE}/${this.remoteDir ?? "pages"}/${this.remote.term}`, json, this.remote.machine);
        await writeOrder(this.folder, json);
      } catch (e) {
        if (this.names === names) this.names = before;
        notify({ title: "分頁順序沒存到", body: String(e?.message ?? e), level: "error" });
        cx.notify();
      }
    });
  }

  // whether the tab row is wider than its place (the handle's last layout; read after layout, in a size event)
  measure(cx) {
    let over = false;
    try { const s = this.tabScroll; over = Boolean(s) && s.content_size().width > s.viewport_size().width + 1; } catch {}
    if (over !== this.over) { this.over = over; if (!over) this.allOpen = false; cx.notify(); }
  }

  render() {
    const t = theme(), z = size();
    const tabs = h_flex().id("ap-tabs").flex_1().min_w(0).gap(2).items_center().overflow_x_scroll()
      .when(Boolean(this.tabScroll), (el) => el.track_scroll(this.tabScroll))
      .on_size_change((_s, cx) => this.measure(cx))
      .child(this.tabButton(t, "status", "進度"));
    for (const n of this.names) tabs.child(this.tabButton(t, n, title(n)));
    // a new id when the tabs or the size change: its first size event measures the row again
    tabs.child(div().id(`ap-tabs-end-${this.names.length}-${this.names.join("").length}-${z}`).w(1).h(1).flex_none().on_size_change((_s, cx) => this.measure(cx)));
    const page = this.tab !== "status";
    const unseen = shared(`agent-page/${this.dir}/unseen`) ?? [];
    const bar = h_flex().h(30).px(6).gap(4).flex_none().items_center().bg(t.chrome).border_b(1).border_color(t.border).text_size(z - 1)
      .child(tabs)
      .when(this.over, (el) => el.child(this.tool(t, "ap-all", `全部 ${this.names.length + 1} 頁 ${this.allOpen ? "▴" : "▾"}`, () => { this.allOpen = !this.allOpen; },
        this.names.some((n) => n !== this.tab && unseen.includes(n)))))
      .when(page, (el) => el.child(this.tool(t, "ap-reload", "⟳", () => webCall(CELL, "reload"))))
      .child(versionLabel(t, z, "agent-page", this.changes));
    const body = page ? web.new(CELL, { src: fileUrl(`${this.folder}/${this.tab}`) + pageTheme(t, settings()), persist: true }) : this.renderStatus(t, z);
    return v_flex().id("agent-page").size_full().bg(t.surface).text_size(z).text_color(t.foreground)
      .when(Boolean(this.back), (el) => el.child(h_flex().id("ap-back").h(30).px(10).flex_none().items_center().border_b(1).border_color(t.border)
        .cursor_pointer().text_size(z).font_semibold().text_color(t.muted).hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
        .on_click(() => this.goBack()).child(div().min_w(0).truncate().child(`‹ ${this.back}`))))
      .child(bar)
      .when(this.over && this.allOpen, (el) => el.child(this.allTabs(t, z)))
      .when(changesOpen("agent-page", this.changes), (el) => el.child(changesBox(t, z, "agent-page", this.changes)))
      .when(this.missing(), (el) => el.child(div().px(10).py(6).whitespace_normal().text_size(z - 1).text_color(t.blocked)
        .child(`找不到這一頁：${title(this.page)}。檔案不在 ${this.folder}（刪了，或那一格換過位置）。`)))
      .when(Boolean(this.note && page), (el) => el.child(div().px(8).py(4).text_size(z - 1).text_color(t.muted).child(this.note)))
      .child(div().flex_1().min_h(0).child(body));
  }

  renderStatus(t, z) {
    const s = this.status, now = Date.now();
    const box = v_flex().id("ap-status").size_full().overflow_y_scrollbar().px(14).py(12).gap(14);
    if (this.syncNote) box.child(div().whitespace_normal().text_size(z - 1).text_color(t.blocked).child(this.syncNote));
    if (this.statusError) box.child(div().text_size(z - 1).text_color(t.blocked).child(this.statusError));
    if (!s && this.kitWaits()) {
      box.child(v_flex().gap(6).p(10).rounded(8).border_1().border_color(t.blocked)
        .child(div().font_semibold().text_color(t.blocked).child("等你（1）"))
        .child(div().child(sel("ap-wait-kit", `Kit 看到：${this.kitWaits()}`))));
    }
    if (!s) {
      const where = this.remote ? `${this.remote.machine} 上的 ~/${REMOTE}/pages/${this.remote.term}/${STATUS}` : `${this.folder}/${STATUS}`;
      return box.child(div().whitespace_normal().text_color(t.muted).child(
        `還沒有進度。agent 把做完的、正在做的、還沒做的寫進 ${where}，就會顯示在這裡（docs/agent-page.md）。`));
    }
    box.child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).font_semibold().child(sel("ap-title", text(s.title) || "進度")))
      .when(Boolean(this.remote), (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.dim).child(`在 ${this.remote.machine}`)))
      .when(Boolean(this.statusAt ?? s.updated), (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.dim).child(`更新 ${ago(this.statusAt ?? s.updated, now)}`))));
    // What Kit sees this agent wait for (its Needs you: a kit pending, or its last words asking you), first, unless
    // the agent's own list already says it.
    const kit = this.kitWaits();
    const waiting = [...(kit && !list(s.waiting).some((i) => text(i).includes(kit)) ? [{ text: `Kit 看到：${kit}`, kit: true }] : []), ...list(s.waiting)];
    if (waiting.length) {
      const w = v_flex().gap(6).p(10).rounded(8).border_1().border_color(t.blocked)
        .child(div().font_semibold().text_color(t.blocked).child(`等你（${waiting.length}）`));
      waiting.forEach((i, n) => {
        w.child(v_flex().gap(2)
          .child(div().child(sel(`ap-wait-${n}`, text(i))))
          .when(Boolean(i?.cmd), (el) => el.child(div().px(6).py(3).rounded(4).bg(t.raised).text_size(z - 1)
            .font_family("Menlo").child(sel(`ap-cmd-${n}`, String(i.cmd))))));
      });
      box.child(w);
    }
    box.child(this.section(t, z, "正在做", list(s.doing), t.accent, "doing"));
    box.child(this.section(t, z, "還沒做", list(s.todo), t.muted, "todo"));
    // Done: newest day first, the last DAYS days.
    const today = day(now), from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (DAYS - 1));
    const done = list(s.done), byDay = new Map();
    let older = 0;
    for (const i of done) {
      const d = day(i?.date);
      if (!d || d < from) { older++; continue; }
      const k = `${d.getMonth() + 1}/${d.getDate()}${+d === +today ? "（今天）" : ""}`;
      if (!byDay.has(+d)) byDay.set(+d, { label: k, items: [] });
      byDay.get(+d).items.push(i);
    }
    const d = v_flex().gap(6).child(div().font_semibold().child("做完的"));
    if (!byDay.size) d.child(div().text_color(t.dim).child(`最近 ${DAYS} 天沒有`));
    for (const k of [...byDay.keys()].sort((a, b) => b - a)) {
      const g = byDay.get(k);
      d.child(div().pt(2).text_size(z - 1).text_color(t.dim).child(g.label));
      g.items.forEach((i, n) => d.child(this.item(t, z, i, t.done, "✓", `done-${k}-${n}`)));
    }
    if (older) d.child(div().text_size(z - 1).text_color(t.dim).child(`更早的還有 ${older} 項（沒列出）`));
    box.child(d);
    return box;
  }

  section(t, z, label, items, color, key) {
    const v = v_flex().gap(6).child(div().font_semibold().child(`${label}${items.length ? `（${items.length}）` : ""}`));
    if (!items.length) return v.child(div().text_color(t.dim).child("沒有"));
    items.forEach((i, n) => v.child(this.item(t, z, i, color, "•", `${key}-${n}`)));
    return v;
  }

  // One line: a mark, the text, and its project (if the agent named one).
  item(t, z, i, color, mark, key) {
    return h_flex().gap(8).items_start()
      .child(div().flex_none().w(12).text_color(color).child(mark))
      .child(div().flex_1().min_w(0).child(sel(`ap-${key}`, text(i))))
      .when(Boolean(i?.project), (el) => el.child(div().flex_none().px(5).rounded(4).bg(t.raised).text_size(z - 2).text_color(t.muted).child(String(i.project))));
  }

  // 全部 N 頁 open: every tab, wrapped under the row; one picked closes it and scrolls the row to it
  allTabs(t, z) {
    const box = h_flex().id("ap-all-tabs").flex_none().flex_wrap().gap(4).px(6).py(6).bg(t.chrome).border_b(1).border_color(t.border).text_size(z - 1);
    ["status", ...this.names].forEach((id, i) => box.child(this.tabButton(t, id, id === "status" ? "進度" : title(id), "ap-all-", () => {
      this.allOpen = false;
      try { this.tabScroll?.scroll_to_item(i); } catch {}
    })));
    return box;
  }

  tabButton(t, id, label, prefix = "ap-tab-", picked = null) {
    const on = this.tab === id;
    // a red dot: a page this computer hasn't shown yet (the kit mod's header keeps which)
    const fresh = !on && (shared(`agent-page/${this.dir}/unseen`) ?? []).includes(id);
    return div().id(`${prefix}${id}`).relative().h(22).px(8).flex_none().max_w(180).truncate().flex().items_center().rounded(5)
      .when(fresh, (el) => el.child(div().absolute().top(2).right(2).size(5).rounded(3).bg(t.blocked)))
      .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.tab = id; this.keepTab(); picked?.(); cx.notify(); })
      // drag a page's tab onto another to put it there; 進度 isn't dragged, a page dropped on it goes first
      .when(id !== "status", (el) => el.on_drag(`agent-page/${this.dir}/${id}`, label))
      .drag_over((s) => s.bg(t.hover).text_color(t.accent))
      .on_drag_drop((d, cx) => {
        const mine = `agent-page/${this.dir}/`;
        if (d.payload.startsWith(mine)) this.move(d.payload.slice(mine.length), id, cx);
      })
      .child(label);
  }

  tool(t, id, label, on, dot = false) {
    return div().id(id).relative().h(22).px(7).flex_none().flex().items_center().rounded(5).text_color(t.muted)
      .when(dot, (el) => el.child(div().absolute().top(2).right(2).size(5).rounded(3).bg(t.blocked)))
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { on(); cx.notify(); })
      .child(label);
  }
}
