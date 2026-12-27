// What every part of the kit mod shares: how kit is run (and whether it is new enough: kit api), the shared state
// keys, the layout's node ids, one kit action at a time, and the small pieces of UI (copying, buttons, messages,
// editors). See main.js for the parts.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, TextView, EditorState } from "gpui-base";
import { exec, home, keys as hostKeys, notify, settings, shared as hostShared, setShared as hostSetShared, theme as hostTheme, layout as hostLayout, window, readTextFile, appHome, agents as hostAgents, terminals as hostTerminals, hc, watchFolder } from "herdr";
import { readFile } from "fs/promises";
import { toolOf, sendArgs, compactStep, changeOfArgs, syncKinds, reloadTargets, reloadLine, reloadKey, RELOAD_TEXT, ruleText, pluginHooks, removedBy, reloadPlan, KIND_NAME } from "./context.js";
import { offerRelaunch, agentName } from "./relaunch.js";

// ---------- shared state (every copy sees it; it survives a restart, so nothing in it may stay "busy" forever) ----------
// Big shared values (kit.machines, kit.events, kit.data, kit.steps) read on every render cost the App a copy each time
// (mod_costs: MB per second). Their writers also put a tiny "<key>#rev"; a reader gets the whole value only when that
// changed, else the copy it read last. Callers must not mutate what they get (spread it, as they all do).
// kit mod 1.132 (#273: the Agents button still asked Herdr 22 times a second, the focused pane's header 16): the keys only
// this mod writes (kit.*, reload/<address>, Herdr's Agents list's agents.busy and agents.waiting) are kept here as
// written or last read, for every copy (they share this module): every part of the mod imports shared and setShared
// from here, not from Herdr, so a write is seen at once, and the next read asks Herdr nothing. Read from Herdr again
// after OWN_MS anyway: another mod or an older copy of this one (a reload: one module per version) may have written
// one. Keys other mods write too (kit.place.ask: gerrit, trend; kit.office.open: another CI mod; compact/<address>: Herdr's
// agents mod) and every other key are asked each time, as before. Callers don't change what they get (they spread it).
const OWN_MS = 5000, NOT_OWN = new Set(["kit.place.ask", "kit.office.open"]), OWN = new Map();   // key -> { v, at }
const ownKey = (k) => typeof k === "string" && !NOT_OWN.has(k) && (k.startsWith("kit.") || k.startsWith("reload/") || k === "agents.busy" || k === "agents.waiting");
export function shared(k) {
  if (!ownKey(k)) return hostShared(k);
  const e = OWN.get(k), now = Date.now();
  if (e && now - e.at < OWN_MS && now >= e.at) return e.v;
  const v = hostShared(k);
  OWN.set(k, { v, at: now });
  return v;
}
export function setShared(k, v) {
  const r = hostSetShared(k, v);
  if (ownKey(k)) OWN.set(k, { v: v ?? null, at: Date.now() });
  return r;
}
// what was kept of k (none: of every key, and home): read from Herdr next time (tests that change Herdr's state by hand)
export function forgetOwn(k) { if (k == null) { OWN.clear(); HOME = null; PLATFORM = null; } else { OWN.delete(k); OWN.delete(`${k}#rev`); } }
const REV = (k) => `${k}#rev`, MEMO = new Map();
export function readShared(k) {
  const r = once(`s:${REV(k)}`, () => shared(REV(k))), m = MEMO.get(k);   // kit mod 1.118: its #rev once per tick too (held)
  if (r != null && m && m.rev === r) return m.val;
  const v = shared(k);
  if (r != null) MEMO.set(k, { rev: r, val: v });
  return v;
}
export function writeShared(k, v) {
  setShared(k, v);
  const r = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  setShared(REV(k), r); forget(`s:${REV(k)}`);
  // kit mod 1.115: what was written kept here, not read back out of Herdr (the event log, 750 KB, was copied back after
  // every write): writers, like readers, don't change an object once it is written
  MEMO.set(k, { rev: r, val: v });
}
// kit mod 1.115: while one render or tick runs, each of Herdr's lists (or a shared key) is asked once: every call copies the
// whole answer into the script (mod_costs counts each). held(fn) runs fn with that memo (only its part that runs at once:
// what an await continues reads Herdr again); once(key, get) reads through it; forget(key) after a write to it
// kit mod 1.122 (#376): Herdr stops a draw past its time (50 ms) without running finally, which kept that draw's memo for
// good: every later draw read its lists (角色 lit the agent focused then, whatever was clicked). A memo older than
// HELD_MS (longer than a draw may run, shorter than the quickest tick) is not this run's: dropped
let HELD = null, HELD_AT = 0;
const HELD_MS = 100;
const memo = () => (HELD && Date.now() - HELD_AT < HELD_MS ? HELD : (HELD = null));
export function held(fn) { if (memo()) return fn(); HELD = new Map(); HELD_AT = Date.now(); try { return fn(); } finally { HELD = null; } }
export const once = (k, get) => { const m = memo(); if (!m) return framed(k, get); if (!m.has(k)) m.set(k, framed(k, get)); return m.get(k); };
export const forget = (k) => { HELD?.delete(k); };
// kit mod 1.132 (#273): Herdr draws the shown copies one after another in one frame (after a shared write, every one of
// them: each header, 辦公室, the Agents button…), and what its lists and theme say doesn't change within it: the first
// copy's answer serves the others drawn in that frame. A frame is over at the mod's next promise job (Herdr runs them
// after the frame, and after every timer, click or await), when a copy draws again, or after FRAME_MS. Herdr draws a
// copy again when a list it read changes: each copy still asks Herdr itself once for each list (ASKED), so it hears of
// every change as before.
const FRAMED = new Set(["theme", "layout", "panes", "spaces", "agents", "terminals", "settings"]), FRAME_MS = 100;
let FRAME = null, DRAW = null;   // { at, drawn: Set of copies, memo: key -> answer }; the copy drawing now
const ASKED = new WeakMap();     // copy -> the lists it asked Herdr for itself
export function drawing(copy, fn) {
  const now = Date.now();
  if (!FRAME || FRAME.drawn.has(copy) || now - FRAME.at > FRAME_MS || now < FRAME.at) {
    const f = FRAME = { at: now, drawn: new Set(), memo: new Map() };
    Promise.resolve().then(() => { if (FRAME === f) FRAME = null; });
  }
  FRAME.drawn.add(copy); DRAW = copy;
  try { return fn(); } finally { DRAW = null; }
}
export function endFrame() { FRAME = null; }   // (tests: Herdr's lists changed by hand between two draws)
function framed(k, get) {
  const f = FRAME, c = DRAW;
  if (!f || !c || !FRAMED.has(k) || Date.now() - f.at > FRAME_MS) return get();
  let asked = ASKED.get(c);
  if (!asked) ASKED.set(c, (asked = new Set()));
  if (f.memo.has(k) && asked.has(k)) return f.memo.get(k);
  const v = get();
  f.memo.set(k, v); asked.add(k);
  return v;
}
export function theme() { return framed("theme", hostTheme); }
// #1124 (jay 12/24 「只是他不是要在infra頻道」): a tab here that types to root's cell (rootopen.js) shows root's Claude, and
// Herdr lists it as one more agent of this computer. It is root's cell, not one of ours: listed twice, and what this mod types by
// itself into an agent that waits (/reload-plugins, 繼續, /compact, a relaunch) would be typed to root. So every part asks
// agents() here, not Herdr's. Known by what the terminal was opened to run, not by a label: a label comes a moment later
// shortcut: Claude started by hand in that tab after 關 isn't listed either
export const rootProgram = () => `${slash(homeDir())}/.local/bin/root-open`;   // where its setup puts it (Macs only; not on Herdr's PATH)
const ROOT_CELL = /^root\/t[0-9a-z]+$/;
export const isRootTab = (x) => !String(x?.address ?? "/").includes("/") && x.argv?.at(-2) === rootProgram() && ROOT_CELL.test(x.argv.at(-1));
// another computer's (「studio/t24」 on the Air): that one's home folder isn't known here, so by where every setup puts it
export const isRootTabAny = (x) => isRootTab(x) || (/^[^/]+\/t[0-9a-z]+$/.test(x?.address ?? "") && /\/\.local\/bin\/root-open$/.test(x.argv?.at(-2) ?? "") && ROOT_CELL.test(x.argv.at(-1)));
const terminals = () => once("terminals", hostTerminals);
// a terminal's address: is it one. What it was opened to run never changes: the list is asked only about one not seen before
const ROOT_TABS = new Map();
export function rootTyping(address) {
  if (!address) return false;
  if (!ROOT_TABS.has(address)) for (const x of terminals() ?? []) if (x?.address) ROOT_TABS.set(x.address, isRootTabAny(x));
  return ROOT_TABS.get(address) === true;
}
export const allAgents = () => once("agents", hostAgents);
export const agents = () => once("cells", () => {
  const all = allAgents();
  return all?.some((a) => rootTyping(a.address)) ? all.filter((a) => !rootTyping(a.address)) : all;
});
export function layout() { return framed("layout", hostLayout); }
// kit mod 1.131 (#273): a shared key read once per draw or tick (held), and a write that forgets what was read of it,
// whichever file wrote it (office.js, tasks.js, agents.js and machines.js use these for shared and setShared; here: the
// answers' and kit.busy keys)
export function heldShared(k) { return once(`s:${k}`, () => shared(k)); }
export function heldSetShared(k, v) { forget(`s:${k}`); return setShared(k, v); }
export const DATA = "kit.data.v2";             // the repository's data ({ at: 0 } = out of date: the panel loads it again)
export const LOAD = "kit.load";                // { seq, at, done } the repository's load in progress; only the newest is kept
export const BUSY = "kit.busy";                // { label, at, ttl, id, build } one kit action at a time; older than its ttl or another build's = finished
export const EDITORS = "kit.editors";          // path -> { dirty, at } the files open in big windows
export const KIT_TAB = "kit.tab";            // a tab another part asks the Kit panel to show (taken once, by the panel)
export const MSG = (where) => `kit.msg.${where}`;   // kit's words after an action, per place (repo, agent:<key>, editor:<path>)
// per agent pane (key = "<machine>|<folder>|<terminal>", machine empty for this computer); the pane header asks kit
export const AGENT_CACHE = "kit.agent.v1";     // key -> { text, level, counts, news, started, at, busy }  the button's words
// key -> { machine, user, claude_mcp }: what the other readers need of kit list (only for panes that still exist).
// The whole list stays in AGENT_LISTS: shared is copied whole on every read and write, every agent's list was slow.
export const AGENT_DATA = "kit.agent.data.v2";
export const AGENT_LISTS = new Map();         // key -> what kit list said; module state (one per version), the header loads it again when missing
export const AGENT_WANT = "kit.agent.want";    // key -> when someone asked for a fresh look
export const CTX = "kit.ctx.v1";               // key -> how full the agent's context is
export const NOTE = "kit.note.v1";             // key -> the agent's progress note (kit note --pid --json; kit api 1.4)
export const LIMIT_SENT = "kit.limitSent.v1";  // key -> the limit (its until) 繼續 was typed for (kit context's limit; kit api 1.7)
export const AUTO_COMPACTED = "kit.autoCompact.v1";  // key -> when 自動壓縮 typed /compact in this conversation (gone once it is below 60 % again)
export const AGENTS_DATA = "kit.agents.data.v1";   // kit agents --json
export const AGENTS_LOAD = "kit.agents.load";      // { seq, at, done } its load in progress
export const AGENTS_MSG = "kit.agents.msg";        // kit's words after an action in the Agents panel
export const AGENTS_SHOW = "kit.agents.show";      // { name, at } an agent to show in the panel (null: the list), asked from 辦公室's left column
export const PLACE_ASK = "kit.place.ask";          // [{ id, agent, space, tool, label, at, task? }] places the Agents window (or
                                                   // another mod: the Gerrit panel, with the first message as task) handed to
                                                   // the tab-bar button (place.js), taken off as it starts them
export const PUSH_CHECK = "kit.pushCheck.v1"; // source -> { sig, ok, text, bad, at } kit push --dry-run, asked by itself after a
                                                   // change (a collect, a new file): whether 送出 would go (repo.js)
export const OUTDATED = "kit.outdated.v1";   // { at, err?, skills: { "source|name": { state, now, url, path, ref } } } kit outdated
                                                   // --json (kit api 1.8): what was collected, still the author's newest? (repo.js)
export const ALLOW_ASK = "kit.allowAsk.v1"; // the text of ~/.config/agentkit-dev/ask.txt: files a commit hook blocked for what they are,
                                                   // waiting for the owner's 放行 (repo.js)
export const API = "kit.api.v1";               // machine ("" = this computer) -> what kit api said (see checkApi)
export const CELL_LINES = "kit.cell-lines.v1"; // address -> { k, text } what its header says it waits for or does (agents.js cellLines)
export const RELAUNCH = "kit.relaunch.v1";     // address -> one 自動重開接回 and its step (relaunch.js; context.js relaunchStep)
export const RELAUNCH_ASK = "kit.relaunch.ask"; // { at, rows } the agents the open 要重開 window asks about
export const RELAUNCH_AUTO = "kit.relaunch.auto"; // true: 以後都直接做 (no window, queued at once); the Kit popup turns it off

// ---------- the layout's nodes (the panels are found and shown / hidden by these ids) ----------
export const NODES = {
  repoToggle: "kit-toggle",           // the tab-bar button of the repository (role repo-toggle)
  repo: "kit-panel",                  // the column beside the work area that holds the repository (role repo)
  repoBlock: "kit",                   // the block in it
  agentsToggle: "kit-agents-toggle",  // the tab-bar button of Agents (role agents-toggle)
  agents: "kit-agents-panel",         // the column that holds Agents (role agents), hidden until its button is pressed
  agentsBlock: "kit-agents",          // the block in it
  natashaToggle: "kit-natasha-toggle",   // the tab-bar button of Natasha (role natasha-toggle), only with a backend set (#1278)
  natasha: "kit-natasha-panel",       // the column that holds her (role natasha), hidden until pressed
  officeToggle: "kit-office-toggle",  // an older kit's 格子｜辦公室 switch in the tab bar: taken out (tasks.js officeTree)
  tabsRow: "kit-tabs-row",            // a row put around a tab bar that stood in a column, so the buttons fit beside it
};

// ---------- small things ----------
// what kit check stopped a push for (its "kit check: <path>:<line>: <why>" lines), per thing: [{ kind, name, why }]
// (kind skill / rule / mcp / agent / file), each thing once, in kit's order
export function checkProblems(text) {
  const out = [];
  for (const l of String(text ?? "").split("\n")) {
    const m = /^\s*(?:kit\s*)?check[:：]\s*([^:\s][^:]*?)(?::\d+)?:\s*(.+)$/.exec(l);
    if (!m) continue;
    const path = m[1].replace(/\\/g, "/"), why = m[2].trim();
    const k = /^(skills|rules|mcp|agents)\/([^/]+)/.exec(path);
    const kind = k ? { skills: "skill", rules: "rule", mcp: "mcp", agents: "agent" }[k[1]] : "file";
    const name = k ? k[2].replace(/\.(md|ya?ml|json)$/, "") : path;
    if (!out.some((x) => x.kind === kind && x.name === name)) out.push({ kind, name, why });
  }
  return out;
}
// the line the Kit panel's notification (repo.js) gives a source that can't be sent: "agentkit-library 有改動送不出去（canvas-design：有不該公開的字）"
export function checkLine(source, bad) {
  const b = bad ?? [], first = b.slice(0, 2).map((x) => `${x.name}：${x.why}`).join("；");
  return `${source} 有改動送不出去${first ? `（${first}${b.length > 2 ? ` 等 ${b.length} 樣` : ""}）` : ""}`;
}
export const fs = () => Number(once("settings", settings).ui_font_size) || 13;   // (once: a list draws it per row; kit mod 1.115)
// 辦公室's sizes, all from here (kit mod 1.46's spec, from the UI size z = 13): meta 12 for times, numbers and ids, small 13
// for Chinese labels and buttons, name 14 for a list row's name (kit mod 1.112), body 15 for what is read (jay finds
// smaller hard to read), title 17, num 22; rows 32, table lines 36, all on a 4px grid
export const sizes = (z = fs()) => ({ meta: z - 1, small: z, name: z + 1, body: z + 2, title: z + 4, num: z + 9, row: 32, line: 36, avatar: 28, face: 20, icon: 16, pad: 16 });

// ---------- kit mod 1.112 (#265 站長: the office looked plain next to the CI panel): that panel's look ----------
// Layers are a grey band and real lines, not the text color at a few %: Herdr's theme names (border, chrome, selected,
// hover, raised), so light and dark themes both read. S: sizes()
// a section's head: its name and count, what it is about (muted) after them; toggle: ▸ / ▾ in front, a click folds it
// kit mod 1.250 (#1188): room over it and brighter words set it off, no band and no line (the rows lost theirs in 1.248)
// its words start where a row's dot does (#876)
export function band(t, S, id, label, { n = null, note = null, color = null, open = true, toggle = null } = {}) {
  return h_flex().id(id).flex_none().mx(6).px(8).pt(16).pb(6).gap(8).items_center()
    .text_size(S.body).font_semibold().text_color(color ?? t.foreground)
    .when(Boolean(toggle), (el) => el.pt(6).mt(10).rounded(8).cursor_pointer().hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click(toggle).child(div().w(10).flex_none().child(open ? "▾" : "▸")))
    .child(div().flex_none().child(label))
    .when(n != null, (el) => el.child(div().flex_none().font_family(mono()).text_size(S.meta).font_normal().text_color(color ?? t.muted).child(String(n))))
    .child(note == null ? div().flex_1() : typeof note === "function" ? h_flex().flex_1().min_w(0).font_normal().child(note()) : typeof note === "string" ? div().flex_1().min_w(0).truncate().font_normal().text_color(t.muted).child(note) : h_flex().flex_1().min_w(0).justify_end().font_normal().child(note));
}
// a list row: a 14 wide column for its mark (✓ ○ ● a spinner), its name, grey words on the right (n/m · who · when);
// sub: a second line under the name; on: the open one (selected); click: the row opens it
export function listRow(t, S, id, { mark = null, name, right = null, sub = null, on = false, click = null }) {
  const grey = (x) => (typeof x === "string" ? div().flex_none().text_size(S.meta).text_color(t.muted).child(x) : x);
  return v_flex().id(id).flex_none().mx(6).px(8).py(5).gap(2).rounded(8)
    .when(on, (el) => el.bg(t.selected))
    .when(Boolean(click), (el) => el.cursor_pointer().hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
    .child(h_flex().min_w(0).gap(8).items_center()
      .child(h_flex().w(14).flex_none().justify_center().child(mark ?? ""))
      .child(typeof name === "string" ? div().flex_1().min_w(0).truncate().text_size(S.name).child(name) : name)
      .when(right != null, (el) => el.child(grey(right))))
    .when(sub != null, (el) => el.child(typeof sub === "string" ? div().pl(22).min_w(0).truncate().text_size(S.small).text_color(t.muted).child(sub) : div().pl(22).min_w(0).child(sub)));
}
// a filter or a count to press: a pill (rounded 13); on: picked (selected); dot: a 7px dot in front (its color)
export function chip(t, S, id, label, { on = false, dot = null, mark = null, n = null, click }) {
  return h_flex().id(id).flex_none().h(26).px(12).gap(6).items_center().rounded(13).border_1().cursor_pointer()
    .bg(on ? t.selected : t.background).border_color(on ? t.selected : t.border).text_size(S.small).font_semibold().text_color(on ? t.foreground : t.muted)
    .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx))
    .when(Boolean(dot), (el) => el.child(div().size(7).flex_none().rounded(4).bg(dot))).when(Boolean(mark), (el) => el.child(mark))
    .child(label).when(n != null, (el) => el.child(div().font_family(mono()).text_size(S.meta).font_normal().child(String(n))));
}
// one of two or three views (segments): each as wide, the one shown selected
export function segTabs(t, S, id, tabs) {
  return h_flex().id(id).flex_none().px(10).py(6).gap(6).border_b(1).border_color(t.border).text_size(S.small)
    .children(tabs.map(([tid, label, on, click]) => h_flex().id(tid).flex_1().h(30).justify_center().items_center().rounded(6).cursor_pointer().font_semibold()
      .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).hover((st) => st.bg(t.hover))
      .on_mouse_down("left", stop).on_click((_e, cx) => click(cx)).child(label)));
}
// a block: its title (as band's) over its body; the room over it sets it off, no box round it (kit mod 1.250, #1188)
export function frame(t, S, id, title, body) {
  return v_flex().id(id).flex_none()
    .child(div().id(`${id}-hd`).px(8).pt(10).pb(6).text_size(S.body).font_semibold().text_color(t.foreground).child(title))
    .child(body);
}
// a text cut to n wide letters (a Latin one 0.55), … after it
export function clip(s, n) {
  let w = 0;
  for (let i = 0; i < s.length; i++) { w += /[\u2e80-\uffff]/.test(s[i]) ? 1 : 0.55; if (w > n) return `${s.slice(0, i).trimEnd()}…`; }
  return s;
}
// done of all as a bar: a 4 tall track (as a row's, components.js progress), filled in its color
export const bar = (t, done, all, color = t.done) => div().flex_1().h(4).rounded(2).overflow_hidden().bg(t.selected)
  .child(div().h_full().rounded(2).bg(color).w(`${all ? Math.round((done / all) * 100) : 0}%`));
// a theme color at that opacity (qt-app's look: lines, fills and the lit row are its text color at 6–16%, never a new
// color; 6% is the faintest a Windows screen still shows); a color that isn't #rrggbb[aa] (a name) is given back as it is
export function tint(c, a) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(c ?? ""));
  return m ? `#${m[1]}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0")}` : c;
}
// kit mod 1.132: the platform once for good (it doesn't change; window() is null while Herdr checks a mod, and now and
// then in its first moments). kit mod 1.223: until it is there the home folder says it (a drive letter or \\server), not
// kept: taken as not Windows, it ran ~/.local/bin/kit there and the pages said 找不到 kit (t18 12/24)
let PLATFORM = null;
export const isWindows = () => ((PLATFORM ??= window()?.platform ?? null) ? PLATFORM === "windows" : /^([A-Za-z]:|\\\\)/.test(homeDir() ?? ""));
// kit mod 1.192 (#822): the key keys.json gives a command, as this system writes it (⌘K, Ctrl+Shift+M); null: none bound
const MAC = { cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" };
export function keyFor(action) {
  const k = once("keys", hostKeys)?.find((b) => b.action === action)?.keys;
  if (!k) return null;
  const parts = k.split("-").map((p) => (p.length === 1 ? p.toUpperCase() : p));
  return window()?.platform === "macos" ? parts.map((p) => MAC[p] ?? p).join("") : parts.map((p) => p[0].toUpperCase() + p.slice(1)).join("+");
}
export const mono = () => once("settings", settings).font_family || (isWindows() ? "Consolas" : "Menlo");
export const stop = (_e, cx) => cx.stop_propagation();
export const slash = (p) => String(p ?? "").replace(/\\/g, "/");
// a folder with ~ for this computer's home (other machines' paths stay as they are)
// kit mod 1.130 (#273): home() once per tick or draw too (a header round asked it twice for every space)
// kit mod 1.132: once for good (Herdr's home doesn't change while it runs)
let HOME = null;
export const homeDir = () => (HOME ??= home());
// (1.174, #633 action 8) this computer's cards (kit keeps one file a card, <id>.tsv, under notes/tasks, on office.conf's tasks=
// machine only): a change there calls on(ids, cx) at once (ids: the card numbers changed; null: the whole folder), so a card
// shown is read again then, not on the next 5 s tick. -> { live(id): this card's file was seen changing here (a card kit reads
// from another machine never is: its timer keeps 5 s), stop() }. No watch (no such folder, refused): live() false
export function watchCards(cx, on) {
  const dir = `${slash(homeDir())}/.config/agentkit/notes/tasks`, seen = new Set();
  let w = null, live = true;
  cx.spawn(async (cx) => {
    while (live) {
      try { w = watchFolder(dir); } catch { live = false; break; }
      let got;
      try { got = await w; } catch { live = false; break; }
      if (!live) break;
      if (!got?.length) continue;
      const paths = got.map(slash), all = paths.some((x) => x === dir || x === `${dir}/`);
      const ids = paths.map((x) => /\/(\d+)\.tsv$/.exec(x)?.[1]).filter(Boolean).map(Number);
      for (const i of ids) seen.add(i);
      on(all ? null : ids, cx);
    }
  });
  return { live: (id) => live && seen.has(id), stop: () => { live = false; w?.cancel(); } };
}
export const shortDir = (d) => { const h = slash(homeDir()), p = slash(d); return p && h && (p + "/").startsWith(h + "/") ? "~" + p.slice(h.length) : p; };
// kit's own messages, without the "kit: " / "kit：" in front of each line
export const clean = (s) => String(s).split("\n").map((l) => l.replace(/^kit[:：]\s?/, "")).join("\n").trim();
// something under way: a turning ring (Herdr turns it natively, no timer), alone or before "讀取中…" or a button's "送出中…"
export const spin = (size, color) => svg("mods/workspace-chrome/spinner.svg").size(size).flex_none().text_color(color).spin(900);
export const withSpin = (label, size, color) => (typeof label === "string" && /中…$/.test(label) ? h_flex().gap(5).items_center().child(spin(size, color)).child(label) : label);
export const waiting = (t, z, text, color = t.muted) => h_flex().gap(6).items_center().text_color(color).child(spin(z - 1, color)).child(text);
// kit mod 1.114 (ui-feel, NN/g): what loads shows nothing its first second (no flash), then a page a grey skeleton in
// its shape (rows: a mark, a title, grey words on the right), a block a small spinner. since: when it started loading
export const LATE = 1000;
export const late = (since, now = Date.now()) => since == null || now - since >= LATE;
export const skeleton = (t, n = 6) => v_flex().id("kit-skeleton").children(Array.from({ length: n }, (_v, i) => h_flex().h(36).px(14).gap(10).items_center()
  .child(div().size(10).flex_none().rounded(5).bg(t.raised)).child(div().h(10).w(`${[55, 40, 65, 48, 60, 35][i % 6]}%`).rounded(5).bg(t.raised)).child(div().flex_1()).child(div().h(8).w(60).flex_none().rounded(4).bg(t.raised))));
// kit mod 1.114 (ui-feel: one set of state marks everywhere, as GitHub's checks): run turns (a still dot while the window
// is behind), ok a green ✓, bad a red ✕, idle a grey dot
export function markEl(t, kind, size = 11) {
  if (kind === "run") return spin(size, t.working);   // kit mod 1.117: always (a native spin stops by itself when not shown)
  if (kind === "ok" || kind === "bad") return div().flex_none().font_bold().text_color(kind === "ok" ? t.done : t.ansi1).child(kind === "ok" ? "✓" : "✕");
  return div().size(8).flex_none().rounded(4).bg(t.dim);
}
export function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}
export function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}
// a long run of file lines (indented, as kit lists them) shows its first few and how many more: the reason stays in view
export const squeeze = (text) => {
  const out = [], lines = String(text).split("\n");
  for (let i = 0; i < lines.length;) {
    let j = i; while (j < lines.length && /^  \S/.test(lines[j])) j++;
    if (j - i > 8) { out.push(...lines.slice(i, i + 5), `  …還有 ${j - i - 5} 個檔案`); i = j; }
    else if (j > i) { out.push(...lines.slice(i, j)); i = j; }
    else out.push(lines[i++]);
  }
  return out.join("\n");
};

// ---------- numbers ----------
// 130,000
export const num = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
// 13.5k, 139k, 1.25M: the context window's lists
export const kfmt = (n) => {
  const v = Number(n) || 0;
  if (v >= 1000000) return `${(v / 1000000).toFixed(2).replace(/\.?0+$/, "")}M`;
  return v >= 1000 ? `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : String(Math.round(v));
};
// 14k, 1M, 1.5M: the context chip on a pane header (one fixed width, so as short as it gets)
export const kShort = (n) => {
  const v = Number(n) || 0;
  return v >= 1000000 ? `${+(v / 1000000).toFixed(v % 1000000 ? 1 : 0)}M` : `${Math.round(v / 1000)}k`;
};

// ---------- this copy's own settings (localStorage: each copy, each window has its own) ----------
export function localGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
export function localSet(key, value) { try { localStorage.setItem(key, value); } catch {} }
// kit mod 1.115 (站長: 終端機上方那條「很礙眼」): the pane header shows the folder, its pages, the Kit badge and the context;
// the task it took, 開成任務, the question it asks you and 等你選 only with this on (the Kit popup's switch; shared, so
// every header draws again at the press)
export const MORE = "kit.header.more";
export const headerMore = (read = shared) => read(MORE) === true;

// ---------- kit's own version and 改動紀錄: CHANGES.md beside main.js, newest first ("## 1.2（2026-11-18）", then "- " lines) ----------
// [{ v, date, items }]; the version is the first one's
export function parseChanges(text) {
  const out = [];
  for (const l of String(text ?? "").split(/\r?\n/)) {
    const h = l.match(/^##\s+([^\s（(]+)\s*(?:[（(]([^）)]*)[）)])?/);
    if (h) out.push({ v: h[1], date: h[2] ?? "", items: [] });
    else if (out.length && /^\s*-\s+/.test(l)) out[out.length - 1].items.push(l.replace(/^\s*-\s+/, ""));
  }
  return out;
}
let changes = [], changesRead = null;
// read once per load of the mod (every part shares it), in init: render has 50 ms
export function loadChanges(cx) {
  // Herdr's readFile throws at the call for a path outside its read roots (herdr-app check's copy): caught here too
  changesRead ??= (async () => { try { changes = parseChanges(await readFile(`${slash(appHome()).replace(/\/+$/, "")}/mods/kit/CHANGES.md`, "utf8")); } catch {} })();
  cx.spawn(async (cx) => { await changesRead; cx.notify(); });
}
export const myVersion = () => changes[0]?.v ?? null;   // null: not read yet
const CHANGES_OPEN = "kit.changes";   // "1": 改動紀錄 open; kit.changes.<version>: that version's list ("1" / "0"; the newest open by default)
// v1.2 beside a panel's title; a click opens or closes 改動紀錄 (changesBox)
export const versionLabel = (t, z, id) => (changes.length
  ? div().id(id).flex_none().text_size(z - 2).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); localSet(CHANGES_OPEN, localGet(CHANGES_OPEN) === "1" ? "0" : "1"); cx.notify(); })
    .child(`v${changes[0].v}`)
  : div());
export const changesOpen = () => changes.length > 0 && localGet(CHANGES_OPEN) === "1";
export function changesBox(t, z, id) {
  return v_flex().flex_none().mx(10).mb(8).p(8).gap(4).rounded(6).bg(t.raised).text_size(z - 1.5)
    .child(div().font_semibold().child("改動紀錄"))
    .children(changes.map((c, i) => {
      const key = `${CHANGES_OPEN}.${c.v}`, open = (localGet(key) ?? (i === 0 ? "1" : "0")) === "1";
      return v_flex().gap(2)
        .child(h_flex().id(`${id}-${i}`).gap(6).items_center().cursor_pointer().hover((s) => s.opacity(0.85)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); localSet(key, open ? "0" : "1"); cx.notify(); })
          .child(div().w(10).text_color(t.muted).child(open ? "▾" : "▸"))
          .child(div().font_semibold().child(`v${c.v}`))
          .child(div().text_color(t.muted).child(c.date)))
        .when(open, (el) => el.children(c.items.map((s) => div().pl(16).whitespace_normal().text_color(t.foreground).child(`• ${s}`))));
    }));
}

// Copying (the same in every part, and the same as the gerrit mod's): blocks of text (kit's messages, errors,
// descriptions, prompts) are selectable — drag over them, then Cmd/Ctrl+C; a right-click on a single value (a name,
// a path, a command) copies it and says 已複製. Left clicks are untouched.
// Leading spaces and tabs kept visible (text wraps, so they'd collapse): each becomes a no-break space (U+00A0).
const keepIndent = (l) => String(l ?? "").replace(/^[ \t]+/, (m) => m.replace(/\t/g, "    ").replace(/ /g, " "));
// Plain text as a selectable TextView: every line kept (a Markdown hard break: an HTML <br> inside a <p> is lost; an
// empty line is a no-break space), nothing in it read as markup (every ASCII punctuation mark escaped). Its press is
// stopped, so selecting text in a window never drags the window.
export const mdLines = (text) => String(text ?? "").replace(/\r/g, "").split("\n")
  .map((l) => keepIndent(l.replace(/[\\`*_{}[\]<>()#+\-.!|~$&:"'@^=?%,;\/]/g, "\\$&")) || " ").join("\\\n");
// bold: each line in **…** (kit mod 1.202: the TextView doesn't take its container's weight, nor its colour: the theme's foreground)
export const textBlock = (id, text, bold = false) => div().on_mouse_down("left", stop).child(TextView.markdown(id, bold
  ? String(text ?? "").replace(/\r/g, "").split("\n").map((l) => (l.trim() ? `**${mdLines(l)}**` : " ")).join("\\\n") : mdLines(text)).selectable(true));
// on_mouse_down("right", copyOn(value))
export const copyOn = (value) => (_e, cx) => {
  const text = String(value ?? "");
  if (!text) return;
  cx.stop_propagation();
  cx.write_to_clipboard(text);
  notify({ title: "已複製", body: text.length > 120 ? `${text.slice(0, 120)}…` : text, level: "success", timeout: 1500 });
};
export const copyOnRight = (el, value) => el.on_mouse_down("right", copyOn(value));

// A button. small: the panels' small one; tiny: the pane popups' (context window) smaller one.
// kind "outline": no fill, a hairline edge (a choice that isn't the recommended one); "suggest": the recommended one, a
// faint fill and bold, solid only under the pointer (a solid one on every question outshouted the questions); "text":
// the words only (你自己決定). roomy: 辦公室's size (28 tall, z text)
// kit mod 1.100 (#247 jay: 按了感覺會卡一下): the button just pressed says 送出中… (greyed, pressed again does nothing)
// while the kit action it started holds kit.busy, from the same frame on; any button, so every kitAction gets it
let pressed = null;   // { id, at } the last button pressed in this copy
export function btn(t, z, id, label, { kind, on, off, small, tiny, roomy } = {}) {
  if (pressed?.id === id && busyNow() && (heldShared(BUSY)?.at ?? -1) >= pressed.at) { label = "送出中…"; off = true; }
  // a press that took no lock (a page button, an answer: kit mod 1.103) is forgotten: a kit sync started later doesn't
  // make it say 送出中…
  const click = (_e, cx) => { cx.stop_propagation(); const was = heldShared(BUSY)?.id; pressed = { id, at: Date.now() }; on?.(cx); if (!busyNow() || heldShared(BUSY)?.id === was) pressed = null; };
  if (kind === "suggest" && !off)
    return div().id(id).h(roomy ? 28 : small ? 26 : tiny ? 22 : 30).px(tiny ? 8 : 12).flex().flex_none().items_center().justify_center().rounded(roomy ? 8 : 6)
      .text_size(tiny ? z - 2 : small ? z - 1 : z).font_semibold().bg(tint(t.foreground, 0.12)).text_color(t.foreground).cursor_pointer()
      .hover((st) => st.bg(t.solid).text_color(t.solid_foreground)).on_mouse_down("left", stop).on_click(click)
      .child(label);
  if (kind === "text" && !off)
    return div().id(id).h(roomy ? 28 : 22).px(8).flex().flex_none().items_center().rounded(roomy ? 8 : 6).text_size(roomy ? z : z - 2).text_color(t.muted)
      .cursor_pointer().hover((st) => st.bg(tint(t.foreground, 0.06)).text_color(t.foreground)).on_mouse_down("left", stop).on_click(click)
      .child(label);
  const line = kind === "outline" && !off;
  const bg = off ? t.raised : kind === "primary" ? t.solid : kind === "danger" ? t.ansi1 : line ? tint(t.foreground, 0) : t.raised;
  const fg = off ? t.dim : kind === "primary" ? t.solid_foreground : kind === "danger" ? t.background : t.foreground;
  const [h, px, ts, r] = tiny ? [22, 8, z - 2, 6] : small ? [26, 10, z - 1, 6] : roomy ? [28, 12, z, 8] : [30, 12, z, 6];
  return div().id(id).h(h).px(px).flex().flex_none().items_center().justify_center().rounded(r)
    .text_size(ts).when(!line, (el) => el.font_semibold()).bg(bg).text_color(fg)
    .when(line, (el) => el.border_1().border_color(tint(t.foreground, 0.16)))
    .when(!off, (el) => el.cursor_pointer().hover((st) => (line ? st.bg(tint(t.foreground, 0.08)) : st.opacity(0.85))).on_mouse_down("left", stop).on_click(click))
    .child(withSpin(label, tiny ? z - 3 : small ? z - 2 : roomy ? z - 1 : z - 1, fg));
}

// A file in an editor: Markdown (or YAML), wrapped, the theme's colors
export function newEditor(value, language = "md") {
  const th = theme();
  return EditorState.new({ language, value, soft_wrap: true, font_family: settings().font_family, font_size: 12,
    syntax: { keyword: th.ansi5, string: th.ansi2, comment: th.dim, function: th.ansi4, type: th.ansi3, number: th.ansi1, constant: th.ansi6 } });
}
// big windows that said within 2 minutes that they are open
export function liveEditors() {
  const all = shared(EDITORS) ?? {}, now = Date.now(), out = {};
  for (const [k, v] of Object.entries(all)) if (v && now - (v.at ?? 0) < 120000) out[k] = v;
  return out;
}

// ---------- one kit action at a time (every part, every copy) ----------
// This build of the mod (every copy of every part runs in it). A reload (an edit to the mod) or a restart ends every task
// of the build before it, so a lock that build took is let go at once: collecting 39 skills takes one for 88 minutes,
// and an edit mid-run had left every button grey that long.
export const BUILD = `${Date.now()}-${Math.random()}`;
const live = (b) => Boolean(b) && typeof b === "object" && b.build === BUILD && Date.now() - (b.at ?? 0) < (b.ttl ?? 0);
export function busyNow() { const b = heldShared(BUSY); return live(b) ? b.label : null; }
// an action whose window closed (or the app quit, or the mod was reloaded) before it ended must not keep every button grey
export function dropStaleBusy() {
  const b = heldShared(BUSY);
  if (b && !live(b)) heldSetShared(BUSY, null);
}
// take the lock: its id, or null when another action holds it; only the copy that took it gives it back
export function takeBusy(label, ttl) {
  if (busyNow()) return null;
  const id = `${Date.now()}-${Math.random()}`;
  heldSetShared(BUSY, { label, at: Date.now(), ttl, id, build: BUILD });
  return id;
}
export function giveBusy(id) { if (id && heldShared(BUSY)?.id === id) heldSetShared(BUSY, null); }

// A kit action (add / rm / sync / install …): takes the lock (owner.mine holds its id, so the owner's close can give it
// back), clears the message, runs kit there (machine null: this computer), puts kit's words in the shared key msg,
// then what it did to the agents already open (reloadAfter), gives the lock back, then after(cx) (what changed is out
// of date). okText: one plain sentence instead of kit's own lines when it worked (kit's warnings, stderr, still shown
// under it). did: filled by reloadAfter (see there). false: another action holds the lock. after(cx, ok): ok when kit did it
export function kitAction(owner, cx, { label, args, msg, ttl = 120000, machine = null, okText = null, after = null, did = null }) {
  // a press while it runs (a double click) gets no lock and must not drop the one held: it was left set to its ttl
  const mine = takeBusy(label, ttl);
  if (!mine) return false;
  owner.mine = mine;
  setShared(msg, null);
  cx.notify();
  cx.spawn(async (cx) => {
    let ok = false;
    try {
      // sync: what changed; rm of a plugin: whether it had hooks (reloadAfter)
      const before = args[0] === "sync" || (args[0] === "rm" && changeOfArgs(args)?.kinds[0] === "plugin") ? await listNow(machine) : null;
      const r = await kit(args, ttl, machine);
      ok = r.code === 0;
      const text = clean([r.out, r.err].filter(Boolean).join("\n"));
      if (r.code === 0 && okText) setShared(msg, { ok: true, plain: true, label, text: [okText, clean(r.err ?? "")].filter(Boolean).join("\n"), at: Date.now() });
      else setShared(msg, { ok: r.code === 0, label, text: text || (r.code === 0 ? "完成" : `失敗（${r.code}）`), at: Date.now() });
      const line = r.code === 0 ? await reloadAfter(args, machine, before, did).catch(() => "") : "";
      if (line) { const m = shared(msg); setShared(msg, { ...m, text: `${m?.text ?? ""}\n${line}` }); }
    } finally {
      giveBusy(mine);
      if (owner.mine === mine) owner.mine = null;
      (after ?? (() => markChanged(machine)))(cx, ok);
      cx.notify();
    }
  });
  return true;
}

// kit mod 1.100 (#247): a question answered here goes from every list at once (machines.js pendingRows), not after the
// next kit pending read (1.6–1.8 s); 辦公室 says 已回 for it a moment. Taken back (收回): there again.
// shortcut: hidden for ANSWER_HIDE whatever kit's reads say, so one re-asked with the same id in that time waits that long
export const ANSWERED = "kit.answered";   // "<host>|<id>" -> { at, text, p, until } (until: kit's undo time, 收回 till then)
export const ANSWER_HIDE = 30000;
const answeredLive = (v, now) => now - (v?.at ?? 0) < ANSWER_HIDE || now < (v?.until ?? 0);
export const askKey = (p) => `${p.host ?? ""}|${p.id}`;
export function markAnswered(p, text, until = null) {
  const now = Date.now(), all = {};
  for (const [k, v] of Object.entries(heldShared(ANSWERED) ?? {})) if (answeredLive(v, now)) all[k] = v;
  all[askKey(p)] = { at: now, text: /decide-yourself/.test(text) ? "你自己決定" : text, p, until };
  heldSetShared(ANSWERED, all);
}
export function unmarkAnswered(key) { const all = { ...(heldShared(ANSWERED) ?? {}) }; if (key in all) { delete all[key]; heldSetShared(ANSWERED, all); } }
export function answeredNow(now = Date.now()) {
  const all = heldShared(ANSWERED) ?? {}, out = new Map();
  for (const [k, v] of Object.entries(all)) if (answeredLive(v, now)) out.set(k, v);
  return out;
}
// kit mod 1.103 (#251 jay: 回答要等 kit sync 跑完): an answer takes no kit.busy (kit keeps each question in its own file);
// one answer in flight per question instead, every copy: "<host>|<id>" -> { text, at, ttl, id, build }
export const ANSWERING = "kit.answering";
const answering = (v) => Boolean(v) && v.build === BUILD && Date.now() - (v.at ?? 0) < (v.ttl ?? 0);
export function answeringNow(p) { const v = (heldShared(ANSWERING) ?? {})[askKey(p)]; return answering(v) ? v.text : null; }
export function takeAnswer(p, text, ttl, sign = false) {
  if (answeringNow(p) != null) return null;
  const id = `${Date.now()}-${Math.random()}`, all = {};
  for (const [k, v] of Object.entries(heldShared(ANSWERING) ?? {})) if (answering(v)) all[k] = v;
  all[askKey(p)] = { text, at: Date.now(), ttl, id, build: BUILD, ...(sign ? { sign: true } : {}) };
  heldSetShared(ANSWERING, all);
  return id;
}
// kit mod 1.121 (#379 站長: 按下去不知道有沒有在處理): what the pressed answer says while on its way, every copy: a --sign
// one 請按指紋… until it is signed (signedAnswer), then 送出中…
export const answeringWord = (p) => ((heldShared(ANSWERING) ?? {})[askKey(p)]?.sign ? "請按指紋…" : "送出中…");
export function signedAnswer(p, id) { const all = { ...(heldShared(ANSWERING) ?? {}) }, k = askKey(p); if (all[k]?.id === id && all[k].sign) { all[k] = { ...all[k], sign: false }; heldSetShared(ANSWERING, all); } }
// kit mod 1.114 (ui-feel: a failure marked on that item, with 重試): an answer kit didn't take, per question, every copy:
// "<host>|<id>" -> { text, why, at }; gone once answered or pressed again, or after a minute
export const ANSWER_FAIL = "kit.answer.fail";
const FAIL_KEEP = 60000;
export function failedAnswer(p, now = Date.now()) { const v = (heldShared(ANSWER_FAIL) ?? {})[askKey(p)]; return v && now - v.at < FAIL_KEEP ? v : null; }
export function setFailed(p, f) {
  const all = {}, now = Date.now();
  for (const [k, v] of Object.entries(heldShared(ANSWER_FAIL) ?? {})) if (now - v.at < FAIL_KEEP && k !== askKey(p)) all[k] = v;
  if (f) all[askKey(p)] = { ...f, at: now };
  if (f || Object.keys(all).length !== Object.keys(heldShared(ANSWER_FAIL) ?? {}).length) heldSetShared(ANSWER_FAIL, all);
}
export function giveAnswer(p, id) { const all = { ...(heldShared(ANSWERING) ?? {}) }, k = askKey(p); if (all[k]?.id === id) { delete all[k]; heldSetShared(ANSWERING, all); } }

// ---------- a --sign ask's answer (kit api 1.35): signed here with a fingerprint ----------
// kit on the ask's machine builds the message (kit pending sign-message, with this Mac's time and name), herdr-sign signs
// it here (Touch ID; it is in ~/.local/bin, not on Herdr's PATH), and kit there takes the answer with that signature and
// the same --at / --host. Nothing is answered unless it was signed. -> { ok, text }
// kit mod 1.119 (#295 要簽章的題): where to press, in the order the fingers go; signed: kit's --sign, or a question whose name
// says only jay's own fingerprint answers it (real-, key-, secret-, dbw-, del-, money-, sec-: decide-yourself)
export const SIGN_PATH = "手機 Herdr App › 等你 › 這題 › 放行 › 指紋";
export const NO_SIGN = `要簽章：${SIGN_PATH}`;
export const SIGNED = /^(real|key|secret|dbw|del|money|sec)-/;
export const signed = (p) => Boolean(p?.sign) || SIGNED.test(String(p?.id ?? ""));
// what 要你簽 holds: every question kit says is to sign (kit mod 1.215, #1018: not a list of names, which a new kind is missing
// from: a root script's question, root-mac-…, was folded under 「誰 問的 3 題」 and jay couldn't find it), but Natasha's (#564, jay
// 18:22: a question just asked lost under 要你簽 21, 12 of them hers). The phone's kit.js toSign the same
export const toSign = (p) => Boolean(p?.sign) && !/^natasha-/.test(String(p?.id ?? ""));
// 這台能不能簽：有 herdr-sign 也有鑰匙（Mac 現在都沒有，簽在手機 App；站長 12/9「要指紋，到底要去哪按」）。
// 沒鑰匙就跟 Windows 一樣不放按不動的按鈕，直接寫去哪按。結果記在 shared，每 10 分鐘重查（之後才 init 的也會出按鈕），
// 第一次查完之前先當不能簽
const SIGN_PROBE = 'PATH="$HOME/.local/bin:$PATH"; command -v herdr-sign >/dev/null 2>&1 && [ -f "$HOME/.config/herdr-app/sign/key.blob" ]';
const SIGN_HERE = "kit.sign.here", SIGN_RECHECK = 600000;
export function canSignHere() {
  if (isWindows()) return false;
  const c = shared(SIGN_HERE), now = Date.now();
  if (!c || now - c.at > SIGN_RECHECK) {
    setShared(SIGN_HERE, { ok: Boolean(c?.ok), at: now });   // 查的時候不重複查
    exec("sh", ["-c", SIGN_PROBE]).then((r) => setShared(SIGN_HERE, { ok: r.code === 0, at: now }), () => setShared(SIGN_HERE, { ok: false, at: now }));
  }
  return Boolean(c?.ok);
}
const SIGN_SH = 'PATH="$HOME/.local/bin:$PATH"; command -v herdr-sign >/dev/null 2>&1 || exit 127; [ -f "$HOME/.config/herdr-app/sign/key.blob" ] || exit 126;'
  + ' [ "$1" = host ] && exec hostname -s; printf %s "$2" | herdr-sign sign';
export const SIGN_WAIT = 120000;   // how long the fingerprint may take
export async function signAnswer(p, text, machine = null, onSigned = null) {   // onSigned: once the fingerprint was pressed
  if (isWindows()) return { ok: false, text: NO_SIGN };
  const sh = (...a) => exec("sh", ["-c", SIGN_SH, "sh", ...a], { timeout: SIGN_WAIT }).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
  const h = await sh("host"), host = String(h.stdout ?? "").trim();
  if (h.code === 127) return { ok: false, text: NO_SIGN };
  if (h.code === 126) return { ok: false, text: "這台還沒有簽章的鑰匙（要先跑 herdr-sign init），沒送出" };
  if (h.code !== 0 || !host) return { ok: false, text: `讀不到這台的名字，沒送出${h.stderr ? `（${clean(h.stderr)}）` : ""}` };
  const at = String(Math.floor(Date.now() / 1000)), tail = ["--at", at, "--host", host, "--json", "--", text];
  const m = kitJson(await kit(["pending", "sign-message", p.id, ...tail], 60000, machine), "kit pending sign-message");
  if (m.error || typeof m.data.message !== "string") return { ok: false, text: m.error?.message ?? "kit pending sign-message 的輸出讀不懂（那台 kit 要 0.28.1）" };
  const s = await sh("sign", m.data.message), sig = String(s.stdout ?? "").trim();
  if (s.code !== 0 || !sig) return { ok: false, text: `沒簽成（指紋取消或失敗），回答沒送出${s.stderr ? `：${clean(s.stderr)}` : ""}` };
  onSigned?.();
  const r = await kit(["pending", "answer", p.id, "--sig", sig, ...(p.from ? ["--from", "desktop"] : []), ...tail], 60000, machine);
  return r.code === 0 ? { ok: true, text: `已回答（按過指紋）：${text}` } : { ok: false, text: kitJson(r, "kit pending answer").error?.message ?? `失敗（${r.code}）` };
}

// ---------- after a kit change: the agents already open pick it up (what each tool needs: context.js) ----------
// kit list --json there now (null when it can't be read)
const listNow = (machine) => kit(["list", "--json"], 60000, machine).then((r) => kitJson(r, "kit list --json").data ?? null, () => null);
// args: what kit ran there (add / rm; sync with before, kit list --json from before it); machine: where (null: this
// computer). Each open agent there that reads it gets /reload-plugins now if it waits, else queued (its header sends it
// once it waits). did (an object, optional): address -> { done, relaunch } of each agent it reached (reloadLine's row
// words), so the agent popup's 同步 does not do it twice. -> the line to show ("" when no open agent is affected)
export async function reloadAfter(args, machine, before = null, did = null) {
  let change = changeOfArgs(args);
  const after = !change && args?.[0] === "sync" && before ? await listNow(machine) : null;
  // what was taken off (kit rm; what the sync took off): a message, never a relaunch (context.js reloadPlan); the rest
  // (adds: kinds added or changed) as before. A rule added is a message too (below), not a kind to reload.
  let gone = change?.verb === "rm" ? change.names.map((name) => ({ kind: change.kinds[0], name })) : [];
  const keep = (d) => d && { ...d, items: (d.items ?? []).filter((i) => !gone.some((g) => g.kind === i.kind && g.name === i.name)) };
  if (after) { gone = removedBy(before, after); change = { kinds: syncKinds(keep(before), keep(after)), dir: null }; }
  if (!change) return "";
  const adds = change.verb ? (change.verb === "add" && change.kinds[0] !== "rule" ? change.kinds : []) : change.kinds;
  if (!adds.length && !gone.length && change.verb !== "add") return "";
  const terms = new Map((terminals() ?? []).map((x) => [x.address, x])), busy = shared("agents.busy") ?? {};
  // agents run as another account (root): its header's kit list said here.user. Its kit is not the one changed, and a
  // rule's path is this account's: nothing is sent to it
  const users = new Map(Object.entries(shared(AGENT_DATA) ?? {}).filter(([, d]) => d?.user)
    .map(([k, d]) => [`${d.machine ?? ""}|${k.split("|").pop().split("/").pop()}`, d.user]));
  const list = (agents() ?? []).map((a) => {
    const machine = String(a.address).includes("/") ? String(a.address).split("/")[0] : null;
    return { address: a.address, name: agentName(a), tool: toolOf(a.app, a.program?.key), cwd: terms.get(a.address)?.foreground?.cwd ?? terms.get(a.address)?.cwd ?? a.cwd, machine,
      user: users.get(`${machine ?? ""}|${String(a.address).split("/").pop()}`) ?? null, status: a.status === "done" && busy[a.address] ? "working" : a.status };
  });
  // a rule added: told as a message (where each rule is: kit list there now), so no one has to close anything
  let ruleAdd = null;
  if (change.verb === "add" && change.kinds[0] === "rule") {
    const now = await listNow(machine);
    const path = (n) => (now?.items ?? []).find((i) => i.kind === "rule" && i.name === n)?.path ?? null;
    ruleAdd = ruleText("add", change.names.map((n) => ({ name: n, path: path(n) })), change.dir);
  }
  // a plugin with hooks (kit list's parts): omp loads those only when it starts (add: kit list now; sync: what differs);
  // one taken off with hooks keeps running them until the tool lets it go (from the list before it)
  const addHooks = adds.includes("plugin") && list.some((x) => x.tool === "omp")
    ? pluginHooks(keep(before), keep(after) ?? (change.verb === "add" ? await listNow(machine) : null), change.verb ? change.names : null) : false;
  const goneHooks = gone.some((g) => g.kind === "plugin") && pluginHooks(before, null, gone.filter((g) => g.kind === "plugin").map((g) => g.name));
  // how Claude gets kit's MCP there (kit list's claude_mcp, api 1.15): the list after a sync, else what its agents' lists said
  const cm = (after ?? before)?.claude_mcp ?? Object.values(shared(AGENT_DATA) ?? {}).find((d) => (d?.machine ?? null) === (machine ?? null) && !d?.user && d?.claude_mcp)?.claude_mcp ?? null;
  const later = [];   // the agents to close and open again (relaunch.js)
  const rows = await Promise.all(reloadTargets(list, machine, change.dir).map(async (x) => {
    const plan = reloadPlan(x.tool, { adds, addHooks, gone, goneHooks, dir: change.dir, cm });
    if (plan.relaunch) later.push({ address: x.address, tool: x.tool, name: x.name, what: plan.what.map((k) => KIND_NAME[k] ?? k).join("、") });
    const row = { name: x.address, tool: x.tool, done: null };
    if (ruleAdd && x.tool !== "codex") row.rule = await reloadOne(x.address, x.status, ruleAdd);   // Codex reads AGENTS.md every turn
    for (const t of plan.texts) row[t.kind === "rule" ? "rule" : "told"] = await reloadOne(x.address, x.status, t.text);
    if (plan.send) row.done = await reloadOne(x.address, x.status);
    return row;
  }));
  const how = later.length ? await offerRelaunch(later) : {};
  if (did) for (const r of rows) did[r.name] = { done: r.done, relaunch: how[r.name] ?? null };
  return reloadLine(rows.map((r) => ({ ...r, relaunch: how[r.name] ?? null })));
}
// One entry per agent (shared reload/<address> = { state: "queued", at, text, texts, next?, sent? }): its texts in
// order, each once (a /reload-plugins and a rule's message can wait together). The first is typed in now if the agent
// waits (idle, done: sendArgs, as the compact); the rest one at a time from reloadTick, each once it waits again and
// TAKE_MS after the one before, so it has taken that one first (omp's /reload-plugins reconnects its MCP meanwhile).
// A half-typed draft in its input box: hc send itself holds the text until you send or clear it (at most draft_wait,
// 60 s, after your last key); hc get says nothing about the input box, so past that it may land on the draft.
export const TAKE_MS = 2000;
// kit mod 1.131 (#273): the agents with one queued (written here; header.js reloadTick looks at every agent's key every
// 4th round and keeps what it found), so the rounds between and each header's draw read only theirs
export const RELOADS = { known: false, set: new Set() };
export async function reloadOne(addr, status, text = RELOAD_TEXT) {
  const key = reloadKey(addr), e = shared(key), live = e && compactStep(e, null, null) === null;
  const texts = live ? (e.texts ?? [e.text]) : [], all = texts.includes(text) ? texts : [...texts, text];
  RELOADS.set.add(addr);
  setShared(key, { ...(live ? e : {}), state: "queued", at: live ? e.at : Date.now(), text: all[0], texts: all });
  if (!sendArgs(addr, status, all[0]) || (live && e.next > Date.now())) return "queued";
  const r = await sendHead(addr);
  return !r.ok ? "failed" : r.rest.length ? "queued" : "sent";
}
// type in the first queued text; the rest stay queued (marked before hc types, so no other tick sends it too)
// -> { ok, head, rest, sent }
async function sendHead(addr) {
  const key = reloadKey(addr), e = shared(key), [head, ...rest] = e.texts ?? [e.text], sent = [...(e.sent ?? []), head];
  const mark = Date.now() + 60000;   // while hc types (a mod reload meanwhile: a minute later the rest go on)
  setShared(key, rest.length ? { ...e, at: Date.now(), next: mark, text: rest[0], texts: rest, sent } : null);
  const ok = (await hc(["send", addr, head]).catch(() => null))?.code === 0, now = shared(key), mine = now?.next === mark;
  if (!ok) { if (mine) setShared(key, null); return { ok, head, rest, sent: e.sent ?? [] }; }
  if (mine) setShared(key, { ...now, next: Date.now() + TAKE_MS });
  return { ok, head, rest, sent };
}
// a queued reload's next step (compactStep), from reloadTick: its next text typed in once it waits, or given up after
// 30 minutes. -> a promise
export async function reloadNext(addr, e, step, name) {
  const words = (xs) => xs.map((x) => (x === RELOAD_TEXT ? "重新載入" : /^kit 剛從\S*拿掉(技能|MCP|外掛) /.test(x) ? "拿掉的訊息" : "規則")).join("、");
  if (step === "send") {
    const r = await sendHead(addr);
    if (!r.ok) notify({ title: "沒有全部送出", body: `${name}：要的話自己打 ${[r.head, ...r.rest].join(" ／ ")}`, level: "warning" });
    else if (!r.rest.length) notify({ title: "已送出", body: `${name}：${words(r.sent)}`, level: "info", timeout: 3000 });
    return;
  }
  setShared(reloadKey(addr), null);
  if (step === "timeout") notify({ title: "排隊的重新載入取消了", level: "warning", timeout: 6000,
    body: `${name}：等了 30 分鐘它還沒停下來，沒有送出（要的話自己打 ${(e.texts ?? [e.text]).join(" ／ ")}）` });
}

// Load into shared state (load: the in-progress key, data: where the answer goes), the newest load wins: a slower,
// older one can't put back what an action changed meanwhile. -> what was loaded
export async function loadNewest(load, data, fn) {
  const seq = (shared(load)?.seq ?? 0) + 1;
  setShared(load, { seq, at: Date.now(), done: false });
  let d;
  try { d = await fn(); } catch (e) { d = { error: `讀不到：${e?.message ?? e}`, at: Date.now() }; }
  if ((shared(load)?.seq ?? 0) === seq) { writeShared(data, d); setShared(load, { seq, at: Date.now(), done: true }); }
  return d;
}
// a load of loadNewest under way (younger than ttl: one that never finished, the app quit, doesn't count)
export function loadingNow(load, ttl = 90000) { const l = shared(load); return Boolean(l && !l.done && Date.now() - (l.at ?? 0) < ttl); }

// after a change on a machine (null: this computer): the repository (this computer's) and every agent header there
// are out of date
export function markRepoStale() { const d = readShared(DATA); if (d) writeShared(DATA, { ...d, at: 0 }); }
export function markChanged(machine) {
  changedOn(machine);
  if (!machine) markRepoStale();
  const m = machine ?? "", now = Date.now(), want = { ...(shared(AGENT_WANT) ?? {}) };
  for (const k of Object.keys(shared(AGENT_CACHE) ?? {})) if (k.split("|")[0] === m) want[k] = now;
  setShared(AGENT_WANT, want);
}

// ---------- running kit ----------
// This computer: kit from PATH (kit.cmd on Windows). Herdr started from the Dock / Finder loads the login shell's
// PATH, so ~/.local/bin (where kit installs itself) is on it; a Linux desktop launcher doesn't add it, and a Windows
// PATH may not have caught up yet: then kit's own install folder (~/.local/bin/kit; Windows
// %LOCALAPPDATA%\Programs\agentkit\kit.cmd, taken as <home>\AppData\Local: a mod sees no environment variables).
// Another machine (a space's machine): kit from PATH or ~/.local/bin (Mac/Linux, through sh), else kit.cmd (Windows).
// Only a kit that could not be started counts as "no kit" here; what a kit that ran says (any exit code) is kit's.
export const localKit = () => (isWindows() ? "kit.cmd" : "kit");
const localWays = () => (isWindows()
  ? [["kit.cmd"], [`${slash(homeDir()).replace(/\//g, "\\")}\\AppData\\Local\\Programs\\agentkit\\kit.cmd`]]
  : [["kit"], [`${slash(homeDir())}/.local/bin/kit`]]);
const REMOTE_SH = ["sh", "-c", 'command -v kit >/dev/null 2>&1 && exec kit "$@"; exec "$HOME/.local/bin/kit" "$@"', "kit"];
const SH_NOT_FOUND = 127, CMD_NOT_FOUND = 9009;   // sh found no kit; cmd found no kit.cmd (Windows)
// exec's own words when it stopped a program that ran too long (here, or on another machine)
const TIMED_OUT = /took longer than/;
// -> { code, out, err, via, missing, timedOut } (via: "cmd" when it was kit.cmd (Windows), else "sh"; missing: no kit
// to run there, or the machine can't be reached; timedOut: kit started but didn't answer within timeout)
// Identical read-only asks under way (same machine, args and timeout) share one run: popups opened again, ⟳, a header
// per window and a busy machine stacked them up (kit list / used for one agent 3-4 times at once). A run started before
// a change there (markChanged, or any other kit command finished) isn't shared after it: the change generation moved.
// Module state: one per version, shared by every copy. Actions (add, rm, sync, push, collect …) are never shared.
const READS = new Set(["list", "used", "status", "statusline", "agents", "api", "context", "usage", "outdated", "--version"]);
const isRead = (args) => READS.has(args[0]) || (["tab", "task", "channel"].includes(args[0]) && (args[1] === "list" || args[1] === "show"))   // kit tab rm / keep change
  || (args[0] === "task" && args[1] === "shot")   // kit mod 1.114 (#234): a card's screenshot
  || (args[0] === "office" && args[1] === "patrol" && !args.includes("--nudge"))
  || (args[0] === "office" && ["report", "mine", "all"].includes(args[1]) && args.slice(2).every((a) => a === "--json"))   // reading the morning report, 找我的, the notices to everyone
  || (args[0] === "push" && args[1] === "--status")   // kit api 1.62: how far a push is (the panel asks every 2 s)
  || (args[0] === "mods" && args[1] === "list")   // #1094: every computer's mod versions
  || (args[0] === "recommend" && args[1] === "list");   // #615: what the tool scout found
const UNDER_WAY = new Map(), CHANGES = new Map();   // key -> its run; machine -> change generation
const changedOn = (machine) => CHANGES.set(machine ?? "", (CHANGES.get(machine ?? "") ?? 0) + 1);
export const changesOn = (machine) => CHANGES.get(machine ?? "") ?? 0;   // goes up after each kit change there (not a read)
// A preview window (Herdr run on another app home to look at a change before it goes live) has a file kit-preview in its
// home that says "preview": there every kit action is refused, reads still go. A preview once popped up in front of the
// owner, who pressed an answer in it taking it for his own window (12/7).
export const isPreview = () => readTextFile(`${String(appHome()).replace(/[\\/]+$/, "")}/kit-preview`).then((x) => String(x ?? "").trim() === "preview", () => false);
const PREVIEW_NO = { code: 1, out: "", err: "這是預覽視窗：kit 的動作不會做（只讀資料）" };
// ---------- the cards on another machine (#961) ----------
// office.conf tasks=<M> on this computer (kit status's tasks_on; tasks_as: what M calls this computer): kit here sends the
// cards' commands there (CARD_CMDS), and M's kit names the cells from where it is: t3 is M's own, <as>/t3 this computer's.
// Turned around here, and only here, so every page reads and writes them as if the cards were on this computer: what comes
// in (cardsIn) has t3 for a cell here and M/t3 for M's, what goes out (cardsOut) the other way. No tasks_on: null, nothing
// is turned. Shared (it survives a restart: a card opened before the first kit status is right too); askKit writes it
const CARDS_ON = "kit.cards.on", CARD_CMDS = new Set(["task", "pending", "channel", "office", "recommend"]);
export const cardsOn = () => shared(CARDS_ON) ?? null;   // { on, as } or null
export function noteCards(on, as) {   // -> true: it changed
  const now = cardsOn(), other = Boolean(on ? now?.on !== on || now.as !== as : now);
  if (other) setShared(CARDS_ON, on ? { on, as } : null);
  return other;
}
// a card's machine as the pages know it: the cards' own machine is this computer to them (null)
export const cardHost = (host) => (host && host === cardsOn()?.on ? null : host ?? null);
const CELL = /^(?:([A-Za-z0-9_][\w.-]*)\/)?(t\d[0-9a-z]{0,15})$/;   // a whole word that is a cell's address, never a part of a text
const cellIn = (s, c) => { const m = CELL.exec(s); return !m ? s : m[1] == null ? `${c.on}/${s}` : m[1] === c.as ? m[2] : s; };
const cellOut = (s, c) => { const m = CELL.exec(s); return !m ? s : m[1] == null ? (c.as ? `${c.as}/${s}` : s) : m[1] === c.on ? m[2] : s; };
// a page of a card ({ path, machine }; machine none: the kit's own machine) is read where it is: M's from M, this computer's here
const pageIn = (o, c) => (typeof o.path === "string" && o.path.includes("/agent-page/") ? { ...o, machine: o.machine == null ? c.on : o.machine === c.as ? null : o.machine } : o);
export function cardsIn(v, c = cardsOn()) {
  if (!c) return v;
  const walk = (x) => (typeof x === "string" ? cellIn(x, c) : Array.isArray(x) ? x.map(walk)
    : x && typeof x === "object" ? pageIn(Object.fromEntries(Object.entries(x).map(([k, y]) => [cellIn(k, c), walk(y)])), c) : x);
  return walk(v);
}
export function cardsOut(args, c = cardsOn()) {
  if (!c) return args;
  const dd = args.indexOf("--"), end = dd < 0 ? args.length : dd;   // after --: the owner's words, as typed
  return args.map((a, i) => (i < 2 || i >= end ? a : a.split(",").map((x) => cellOut(x, c)).join(",")));
}
const outIn = (r, c) => {
  if (!/^\s*[[{]/.test(r.out)) return r;
  try { return { ...r, out: JSON.stringify(cardsIn(JSON.parse(r.out), c)) }; } catch { return r; }
};
export function kit(args, timeout = 60000, machine = null) {
  // (office patrol is this computer's own upkeep then, not sent on)
  const c = !machine && CARD_CMDS.has(args[0]) && args[1] !== "patrol" ? cardsOn() : null;
  if (!c) return askOrDo(args, timeout, machine);
  const p = askOrDo(cardsOut(args, c), timeout, null).then((r) => outIn(r, c));
  return isRead(args) ? p : p.finally(() => changedOn(c.on));
}
function askOrDo(args, timeout, machine) {
  if (!isRead(args)) return isPreview().then((p) => (p ? PREVIEW_NO : runKit(args, timeout, machine))).finally(() => changedOn(machine));
  const key = JSON.stringify([machine ?? "", CHANGES.get(machine ?? "") ?? 0, timeout, args]);
  // one that never ended (the script engine out of memory ends a read without a word, #693): not waited for past what two ways can take
  const was = UNDER_WAY.get(key);
  if (was && Date.now() - was.at < 2 * timeout + 20000) return was.run;
  const now = { at: Date.now(), run: null }; UNDER_WAY.set(key, now);
  return now.run = runKit(args, timeout, machine).finally(() => { if (UNDER_WAY.get(key) === now) UNDER_WAY.delete(key); });
}
async function runKit(args, timeout, machine) {
  const ways = machine ? [REMOTE_SH, ["kit.cmd"]] : localWays();
  let last = "";
  for (const argv of ways) {
    let r;
    try { r = await exec(argv[0], [...argv.slice(1), ...args], { timeout, on: machine }); }
    catch (e) {
      const why = String(e?.message ?? e);
      if (TIMED_OUT.test(why)) return { code: -1, out: "", err: `kit 沒在 ${Math.round(timeout / 1000)} 秒內回應${machine ? `（${machine}）` : ""}`, timedOut: true };
      last = why;
      continue;   // couldn't start it that way: the next way
    }
    if (machine && ((argv === REMOTE_SH && r.code === SH_NOT_FOUND) || (argv[0] === "kit.cmd" && r.code === CMD_NOT_FOUND))) { last = String(r.stderr ?? ""); continue; }
    return { code: r.code, out: String(r.stdout ?? ""), err: String(r.stderr ?? ""), via: /kit\.cmd$/i.test(argv[0]) ? "cmd" : "sh" };
  }
  return { code: -1, out: "", missing: true,
    err: machine ? `連不到 ${machine}，或那台沒裝 kit${last ? `（${clean(last)}）` : ""}` : `找不到 kit：這台電腦的 PATH 上沒有 ${localKit()}，kit 的安裝資料夾裡也沒有${last ? `（${clean(last)}）` : ""}` };
}

// ---------- kit's JSON (kit list / agents / push --json, kit collect --look) ----------
// Every one of these prints only JSON on stdout, its words for people on stderr (shown as they are). It fails with a
// non-zero exit and one line {"error": {"code", "message"}}; a code this mod doesn't know (a newer kit's) is "error".
// The list is kit's README, "給程式讀的介面".
export const KIT_ERRORS = ["usage", "not_init", "busy", "no_source", "not_git", "check_failed", "no_git_identity", "author_not_allowed",
  "bad_push_mode", "no_origin", "no_remote", "not_on_branch", "out_of_sync", "host_not_allowed", "push_failed", "not_maintainer",
  "not_allowed", "download_failed", "no_skill",
  // kit 0.5.0 (api 1.3): kit new mcp --config (a pasted MCP setup); no_agent and the four after it were kit place's
  // (gone in kit 0.18.0)
  "bad_config", "several_servers", "not_found", "no_name", "bad_name", "exists", "no_agent", "no_parent", "other_agent", "not_empty", "bad_dir",
  // kit 0.17.0 (api 1.22): kit tab show (no such tab), kit add --tab (the folder or the account has it already)
  "no_tab", "below",
  "error"];
// kit's answer (from kit()) -> { data } or { error: { code, message } }; what: the command, for a message of our own
export function kitJson(r, what) {
  let j = null, full = false, bad = "";
  // the script engine's 256 MB used up: "out of memory", or null when even the error doesn't fit. Not kit's doing (#693, 12/26)
  try { j = JSON.parse(String(r?.out ?? "").trim() || "null"); } catch (e) { j = null; bad = clean(String(e?.message ?? "")).slice(0, 120); full = e == null || /out of memory|allocation failed/i.test(bad); }
  if (full) return { error: { code: "error", message: `Herdr 面板的記憶體用完了，讀不下 ${what}：重開 Herdr 就好（不是 kit 的問題）` } };
  if (r?.code === 0 && j && typeof j === "object" && !Array.isArray(j) && !j.error) return { data: j };
  const e = j && typeof j === "object" ? j.error : null;
  if (e && typeof e === "object") {
    const code = KIT_ERRORS.includes(e.code) ? e.code : "error";
    // several_servers / not_found (kit new mcp --config): the servers in the paste, to pick one
    const servers = Array.isArray(e.servers) ? e.servers.filter((x) => typeof x === "string") : null;
    return { error: { code, message: String(e.message || clean(r.err ?? "") || `${what} 失敗（${code}）`), ...(servers ? { servers } : {}) } };
  }
  if (r?.missing || r?.timedOut) return { error: { code: r.timedOut ? "timeout" : "missing", message: String(r.err ?? "") } };
  return { error: { code: "error", message: r?.code === 0 ? `${what} 的輸出讀不懂（${bad ? `${bad}；` : ""}kit 太舊？請打 kit self-update）`
    : clean(r?.err || r?.out || "") || `${what} 失敗（${r?.code}）` } };
}

// kit 0.17 (api 1.22): the tabs kit open started there (kit tab list --json: { tab, tool, agent, dir, made, live, items };
// a tab's id is its Herdr terminal's on that machine) -> { tabs, via } (via: runKit's, "cmd" for kit.cmd), null when it
// can't be read. The last answer per machine stays in TABS (the Agents cards' drag reads it: no kit call per render).
export const TABS = new Map();   // machine ("" this computer) -> tabs
// when the left column last read each machine's tabs (office.js readRoles); cleared when a role is renamed (#476)
export const ROLES_READ = new Map();   // machine ("" here) -> { key, at }
export async function tabList(machine = null) {
  const r = await kit(["tab", "list", "--json"], 30000, machine), { data } = kitJson(r, "kit tab list --json");
  if (!data) return null;
  const tabs = (Array.isArray(data.tabs) ? data.tabs : []).filter((x) => x && typeof x.tab === "string");
  TABS.set(machine ?? "", tabs);
  return { tabs, via: r.via ?? null };
}

// ---------- is kit new enough: kit api ----------
// kit api prints the version of what this mod reads from kit (kit list --json, kit agents --json, kit context ...)
// as major.minor: a new major breaks this mod, a new minor only adds. This mod reads major KIT_API.major, and needs at
// least minor KIT_API.minor. A plain "1" (kit 0.2.x) is 1.0. Asked when Herdr starts (the first copy that needs it;
// the others reuse the answer), again every few minutes, and at once from a ⟳.
export const KIT_API = { major: 1, minor: 0 };
const API_OK_TTL = 300000, API_BAD_TTL = 30000;
// the first ask waits longer (a company computer's virus scanner may hold kit's first start a long time); a busy
// mark older than API_BUSY is an ask that never came back
const API_FIRST = 40000, API_AGAIN = 15000, API_BUSY = 45000;
const BOOT = Date.now();   // this source version's start (module code runs once per version, shared by copies)
const WANT = `${KIT_API.major}.${KIT_API.minor}`;
// what kit api's answer means: { ok, kind: "ok" | "missing" | "timeout" | "old" | "newer", api, title, text }
export function readApi(r, machine = null) {
  const there = machine ? `${machine} 上的 kit` : "這台電腦的 kit";
  if (r?.timedOut) return { ok: false, kind: "timeout", api: null, title: "kit 沒回應",
    text: `${r.err || "kit 沒回應"}。\n可能是第一次開、防毒軟體在檢查它，或那台很忙：等一下再按 ⟳。` };
  if (!r || r.missing) return { ok: false, kind: "missing", api: null, title: machine ? `${machine} 沒有 kit` : "找不到 kit",
    text: machine ? `${r?.err || `連不到 ${machine}，或那台沒裝 kit`}\n在 ${machine} 照 kit 的說明裝好 kit，再按 ⟳。`
      : `${r?.err || "找不到 kit"}\n照 kit 的說明裝好 kit（Windows 要找得到 kit.cmd），再按 ⟳。裝好後還是找不到：重開 Herdr，讓它重新讀 PATH。` };
  const m = r.code === 0 ? String(r.out ?? "").trim().match(/^(\d+)(?:\.(\d+))?$/) : null;
  const major = m ? Number(m[1]) : null, minor = m ? Number(m[2] ?? 0) : null, api = m ? `${major}.${minor}` : null;
  if (major === KIT_API.major && minor >= KIT_API.minor) return { ok: true, kind: "ok", api, title: "", text: "" };
  // (1.170) a kit that ran and failed (a dropped connection, kit being replaced by self-update) is not an old kit: an old
  // one says it has no api command, or prints nothing on stderr
  const err = clean(String(r.err ?? "")).trim();
  if (!m && r.code !== 0 && err && !/沒有這個指令|unknown (sub)?command|not a kit command/i.test(err)) return { ok: false, kind: "error", api: null, title: "kit 不能用",
    text: `${there}回了錯誤（結束碼 ${r.code}）：${err.slice(0, 200)}\n多半是那台剛好在更新 kit、或連線斷了一下：半分鐘後會自己再問。一直這樣就${machine ? `在 ${machine} 的終端機` : "在終端機"}打  kit api  看看。` };
  if (major != null && major > KIT_API.major) return { ok: false, kind: "newer", api, title: "Herdr 的 kit mod 太舊",
    text: `${there}比這個 Herdr kit mod 新（kit api 是 ${api}，這個 mod 只認得 ${KIT_API.major}.x）。\n請更新 herdr-jay 的 kit mod：照 herdr-jay 的 docs/kit.md 重新複製（或連結）herdr-app/mods/kit，再重開 Herdr。` };
  return { ok: false, kind: "old", api, title: "kit 太舊",
    text: `${there}太舊：${api ? `kit api 是 ${api}，這個 mod 要 ${WANT} 以上` : "沒有 kit api"}（要 kit 0.3.0 以上）。\n${machine ? `在 ${machine} 的終端機` : "在終端機"}打  kit self-update，好了再按 ⟳。` };
}
// what a plugin has inside (kit list --json "parts", kit api 1.11): 裡面有：6 個 skill（a、b…）、hook; "" without it
export function partsLine(p) {
  if (!p) return "";
  const many = (what, names) => (names?.length ? `${names.length} 個 ${what}（${names.join("、")}）` : "");
  const bits = [many("技能", p.skills), many("指令", p.commands), many("agent", p.agents), many("MCP", p.mcp), p.hooks ? "hook" : ""].filter(Boolean);
  return bits.length ? `裡面有：${bits.join("、")}` : "";
}
export function apiState(machine = null) { return (once(`s:${API}`, () => shared(API)) ?? {})[machine ?? ""] ?? null; }   // (once: kit mod 1.115)
// the repository's send button as it is called on this computer: kit api 1.62 sends at once (現在送, kit mod 1.105), an
// older kit lists first (送出 → 確定送出); for the help texts that name it
export const sendWord = () => (apiAtLeast(null, 62) ? "現在送" : "送出");
// kit api there is known to be at least 1.<minor> (kit 0.5.0 is 1.3: kit new mcp --config); false when it is
// older, or not known yet
export function apiAtLeast(machine, minor) {
  const m = String(apiState(machine)?.api ?? "").match(/^(\d+)\.(\d+)$/);
  return Boolean(m && Number(m[1]) === KIT_API.major && Number(m[2]) >= minor);
}
// kit api's answer, when there is a recent one (from this start of Herdr): ok or not; null = not known yet
export function apiKnown(machine = null) {
  const a = apiState(machine);
  if (!a || a.busy || !a.kind || (a.at ?? 0) < BOOT) return null;
  return Date.now() - a.at < (a.ok ? API_OK_TTL : API_BAD_TTL) ? a : null;
}
// ask kit api on that machine unless there is a recent answer (force: ask anyway); one ask at a time per machine
export function checkApi(machine, cx, force = false) {
  const m = machine ?? "", a = apiState(machine);
  if (a?.busy && Date.now() - (a.started ?? 0) < API_BUSY) return;
  if (!force && apiKnown(machine)) return;
  const started = Date.now(), first = !a?.kind || (a.at ?? 0) < BOOT;
  forget(`s:${API}`); setShared(API, { ...(shared(API) ?? {}), [m]: { ...(a ?? {}), busy: true, started } });
  cx.spawn(async (cx) => { await askApi(machine, first, started); cx.notify(); });
}
// kit api asked there now and kept as checkApi keeps it (for work that needs the answer before it goes on)
export async function askApi(machine, first = true, started = Date.now()) {
  let r;
  try { r = await kit(["api"], first ? API_FIRST : API_AGAIN, machine); } catch (e) { r = { code: -1, out: "", err: String(e?.message ?? e), missing: true }; }
  forget(`s:${API}`); setShared(API, { ...(shared(API) ?? {}), [machine ?? ""]: { ...readApi(r, machine), busy: false, started, at: Date.now() } });
}
// the card shown in place of a part's content while kit isn't usable there
export function apiCard(t, z, a, machine, id) {
  return v_flex().p(14).gap(8)
    .child(div().font_semibold().text_color(t.ansi1).child(a.title || "kit 不能用"))
    .child(div().text_size(z - 1).child(textBlock(`api-${id}`, a.text)))
    .child(h_flex().child(btn(t, z, `api-again-${id}`, apiState(machine)?.busy ? "檢查中…" : "⟳ 再檢查一次", { small: true, kind: "primary",
      off: Boolean(apiState(machine)?.busy), on: (cx) => checkApi(machine, cx, true) })));
}

// ---------- shared cards ----------
// kit's words after an action (msg: { ok, label, text, plain }): kit's own lines in mono, or one plain sentence
export function messageBox(t, z, id, msg, onClose, shape = (s) => s) {
  const ok = msg.ok || msg.part;   // part (office.js message): written down, only not told
  return h_flex().flex_none().mx(10).mt(8).p(8).gap(8).items_start().rounded(6).bg(t.raised)
    .border_1().border_color(ok ? t.border : t.ansi1)
    .child(msg.plain
      ? div().flex_1().min_w(0).text_size(z - 1).text_color(t.foreground).child(textBlock(`msg-text-${id}`, msg.text))
      : div().flex_1().min_w(0).text_size(z - 1).font_family(mono()).text_color(ok ? t.foreground : t.ansi1)
        .child(textBlock(`msg-text-${id}`, `${msg.label}：${ok ? "" : "失敗\n"}${shape(msg.text)}`)))
    .child(div().id(`msg-close-${id}`).flex_none().px(4).cursor_pointer().text_color(t.muted).hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => { onClose(); cx.notify(); }).child("✕"));
}
// kit said something went wrong (a load's error: its words, and kit's error code): what to do
export function problemCard(t, z, id, text, code = null) {
  const notInit = code === "not_init";
  return v_flex().p(14).gap(8)
    .child(div().font_semibold().text_color(t.ansi1).child("kit 出錯了"))
    .child(div().font_family(mono()).text_size(z - 1).child(textBlock(`problem-${id}`, text)))
    .child(div().text_size(z - 1).text_color(t.muted).child(notInit
      ? "第一次用要先在終端機打  kit init <團隊來源的網址>，好了再按上面的 ⟳。"
      : "修好後按上面的 ⟳ 重新讀取。"));
}
// the team wants a newer kit than this one (kit list's kit_version_wanted)
export function versionCard(t, z, id, d) {
  return div().flex_none().mx(10).mt(8).p(8).rounded(6).bg(t.raised).text_size(z - 1).text_color(t.blocked)
    .child(textBlock(`want-${id}`, `團隊要 kit ${d.kit_version_wanted} 以上，你的是 ${d.kit}。請在終端機打  kit self-update`));
}

// ---------- what kit collect took, and from whom (the repository's Skills list, an agent's 還沒用的) ----------
// whether what kit collect took is still its author's newest: kit outdated --json (kit api 1.8; it asks each author's
// git) once a day, kept on this computer. state: latest, new (the author has a newer one), unreachable (the author's
// repo can't be reached: gone, renamed, made private, or no network), skipped (no longer in collect_sources).
// later: { "source|name": the author's commit } you looked at and said 先不收: that one is "later" (no reminder) until
// the author has a newer one again
export const OUTDATED_TTL = 24 * 3600000;
export function outdatedFrom(data, at = Date.now(), later = {}) {
  const skills = {};
  for (const s of data?.skills ?? []) if (s?.source && s?.name) skills[`${s.source}|${s.name}`] = { state: s.state ?? "", now: s.now ?? "", url: s.url ?? "", path: s.path ?? "", ref: s.ref ?? "" };
  return { at, skills, later: later ?? {} };
}
const stateOf = (o, k) => { const v = o?.skills?.[k]; return v?.state === "new" && v.now && o?.later?.[k] === v.now ? "later" : v?.state ?? null; };
export const outdatedOf = (o, i) => stateOf(o, `${i?.src ?? i?.source}|${i?.name}`);
// 先不收: every one that has a newer version now is "later"; 再提醒: none is
export function outdatedLater(o) {
  const later = { ...(o?.later ?? {}) };
  for (const [k, v] of Object.entries(o?.skills ?? {})) if (v.state === "new" && v.now) later[k] = v.now;
  return { ...o, later };
}
export const outdatedRemind = (o) => ({ ...o, later: {} });
// the ones just collected again are the newest now
export function outdatedDone(o, source, names) {
  if (!o?.skills) return o;
  const skills = { ...o.skills };
  for (const n of names) { const k = `${source}|${n}`; if (skills[k]) skills[k] = { ...skills[k], state: "latest" }; }
  return { ...o, skills };
}
// a line about them (null: nothing to tell); nothing calls it since kit mod 1.135 (#427)
export function outdatedLine(o) {
  const all = Object.entries(o?.skills ?? {}), names = (st) => all.filter(([k]) => stateOf(o, k) === st).map(([k]) => k.slice(k.indexOf("|") + 1));
  const few = (xs) => xs.slice(0, 3).join("、") + (xs.length > 3 ? ` 等 ${xs.length} 個` : "");
  const nw = names("new"), gone = names("unreachable");
  const parts = [nw.length ? `原作者有新版：${few(nw)}` : "", gone.length ? `連不到原作者：${few(gone)}` : ""].filter(Boolean);
  return parts.length ? { kind: "kit", what: `Kit：收來的技能，${parts.join("；")}。到 Kit 面板「技能」看`, where: "這台", since: o.at ?? null, panel: "skill" } : null;
}

// 等你放行: the commit hook (agentkit-check) blocks a file for what it is (its mode, its type, a binary) unless the owner
// let that very content through: allow.txt ("<blob> <path>"). What it blocked waits in ask.txt ("<repo> TAB <blob> TAB
// <path> TAB <why>"), and as kit pending allow-<repo name>. Only the owner's click here writes allow.txt (agents are kept
// off that folder). -> [{ repo, name, files: [{ path, blob, why: [..] }] }]
export const devFile = (n) => `${slash(homeDir())}/.config/agentkit-dev/${n}`;
export function asksFrom(text) {
  const by = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const [repo, blob, path, why] = line.split("\t");
    if (!repo || !/^[0-9a-f]{40}$/.test(blob ?? "") || !path) continue;
    const g = by.get(repo) ?? { repo, name: repo.replace(/\/+$/, "").split("/").pop(), files: [] };
    const f = g.files.find((x) => x.path === path && x.blob === blob);
    if (f) { if (why && !f.why.includes(why)) f.why.push(why); } else g.files.push({ path, blob, why: why ? [why] : [] });
    by.set(repo, g);
  }
  return [...by.values()];
}
// allow.txt with these files added; ask.txt without that repo
export const allowAdd = (text, files) => {
  const have = String(text ?? "").split(/\r?\n/).filter(Boolean), add = files.map((f) => `${f.blob} ${f.path}`).filter((l) => !have.includes(l));
  return [...have, ...add].join("\n") + "\n";
};
export const askDrop = (text, repo) => String(text ?? "").split(/\r?\n/).filter((l) => l && l.split("\t")[0] !== repo).map((l) => l + "\n").join("");

// third_party.lock (kit collect: "name TAB url TAB path TAB ref TAB commit TAB license TAB date", # comments) ->
// { name: "author/repo" } (the URL without scheme, user, host, .git: who it was collected from)
export function lockFrom(text) {
  const out = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const [name, url] = line.split("\t");
    if (!name || name.startsWith("#") || !url) continue;
    out[name] = urlId(url);
  }
  return out;
}
// a git URL -> "author/repo" (kit's url_id without the host): https://github.com/a/r.git, git@host:a/r -> a/r
export const urlId = (url) => String(url ?? "").trim().replace(/^[a-z+]+:\/\//, "").replace(/^[^@/]*@/, "").replace(/^([^/:]+):/, "$1/")
  .replace(/\/+$/, "").replace(/\.git$/, "").split("/").slice(1).join("/") || String(url ?? "");
// each source's third_party.lock (on the machine kit runs on: null is this computer) -> { source: { name: "author/repo" } }
export async function collectedFrom(sources, machine = null) {
  const out = {};
  for (const s of sources ?? []) {
    if (!s?.dir) continue;
    const p = `${String(s.dir).replace(/\\/g, "/").replace(/\/+$/, "")}/third_party.lock`;
    out[s.name] = lockFrom(await (machine ? readTextFile(p, { on: machine }) : readTextFile(p)).catch(() => null));
  }
  return out;
}
// the list of one kind: your own first, then what was collected, by whom it was collected from
//   -> [{ from: "", rows }, { from: "author/repo", rows }, ...]  (groups by name; rows as sorted)
export function groupRows(rows) {
  const own = rows.filter((i) => !i.from), by = new Map();
  for (const i of rows) if (i.from) by.set(i.from, [...(by.get(i.from) ?? []), i]);
  return [{ from: "", rows: own }, ...[...by.keys()].sort((a, b) => a.localeCompare(b)).map((from) => ({ from, rows: by.get(from) }))];
}
