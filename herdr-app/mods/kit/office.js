// 辦公室 (kit api 1.31): this computer's supervisor, from anywhere in Herdr. Keys (keys.json) reach every shown kit copy;
// the one that is the Agents button acts (main.js; one copy, so one dialog or one switch):
//   kit.office          ⌘K  a small dialog (role "office-say"): one line, Enter hands it to the supervisor (kit office say)
//   kit.office-window   ⌘⇧O 格子 <-> 辦公室, as the tab-bar switch (role "office-toggle") does
// 辦公室 is a layout of its own ("office"), in the same window, made again from the grid layout shown at each switch
// (tasks.js officeTree): its terminals' block becomes the office's middle (role "office"), the sidebar's spaces and agents
// lists its left column (role "office-nav": 首頁, 任務, 頻道, 角色), the panels beside it are hidden. The top bar stays
// the grid's (Mac or Windows, jay's or anyone's); 格子 goes back to the layout it came from.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, props, shared, setShared, nextCommand, openOverlay, closeOverlay, agents, panes, spaces, layout, run } from "herdr";
import { AGENTS_MSG, NOTE, NODES, KIT_TAB, fs, btn, waiting, stop, find, apiState, apiAtLeast, checkApi, apiCard } from "./common.js";
import { sayOffice, cardView, askText, groupTasks, lineText, STATES, WHY, OFFICE, OPEN, VIEW, NAV, officeTree, toOffice, toGrid, switchOffice } from "./tasks.js";
import { machinesData, pendingRows, taskRows, officeRow, agoText } from "./machines.js";
import { answerable, answerBox } from "./graph.js";
import { sidebarNames } from "./names.js";
import { notesByAddr } from "./events.js";
import { Agents, whoOf as askerOf } from "./agents.js";

// the open dialog's overlay id (module code is shared by copies), so ⌘K shows or hides it
const open = { say: null };
// from (a pane's header's 開成任務): { name, address } of the pane it came from, said with the sentence
export function openSay(from = null) {
  if (open.say) { closeOverlay(open.say); if (!from) return; }
  openOverlay({ mod: "kit", props: { role: "office-say", ...(from ? { from } : {}) }, kind: "dialog", width: 480, modal: false });
}
export function officeKeys(cx) {
  cx.spawn(async (cx) => {
    for (;;) {
      let c;
      try { c = await nextCommand(); } catch { return; }   // this copy closed
      try {
        if (c === "office") openSay();
        if (c === "office-window") switchOffice();
      } catch { /* one that failed must not end the keys for good */ }
      cx.notify();
    }
  });
}

// the tab-bar switch 格子｜辦公室, in both layouts at the same place; 辦公室 says how many things wait for you on every
// machine (the 等你同意 lines of 關係: pending, read by the Agents button's timer)
export class OfficeToggle {
  init() {}
  render() {
    const t = theme(), n = pendingRows(machinesData()?.rows).length, inOffice = shared("layout") === OFFICE;
    const seg = (id, on, label, go) => h_flex().id(id).h(22).px(8).gap(5).flex_none().items_center().rounded(5)
      .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).on_mouse_down("left", stop)
      .when(!on, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => go()))
      .child(label);
    return h_flex().size_full().pr(6).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().h(26).p(2).gap(2).flex_none().items_center().rounded(6).border_1().border_color(t.border).text_size(12)
        .child(seg("toggle-kit-grid", !inOffice, "格子", () => toGrid()))
        .child(seg("toggle-kit-office", inOffice, "辦公室", () => toOffice())
          .when(n > 0, (el) => el.child(div().px(5).rounded(8).text_size(11).font_semibold().bg(t.ansi1).text_color(t.background).child(String(n))))));
  }
}

// ⌘K: 丟一句話給主管…, Enter sends, Esc closes; kit's answer below it, gone with the dialog 1.5 s after it went
export class OfficeSay {
  init(_p, cx) {
    this.overlay = props()?.overlay ?? null;
    open.say = this.overlay;
    this.input = InputState.new({ placeholder: "丟一句話給主管…" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());   // (as Herdr's prompt: the dialog may not take the keyboard at once)
    this.msg = null;
    const f = props()?.from;
    this.from = f && typeof f.address === "string" ? { address: f.address, name: typeof f.name === "string" ? f.name : f.address } : null;
    checkApi(null, cx);
  }
  async close() { if (open.say === this.overlay) open.say = null; }
  // shortcut: the source goes in the sentence (kit office say has no --tab), so the supervisor reads which pane; a kit option would put it in the card's tab field

  send(cx) {
    const text = this.input.value().trim();
    if (!text || this.sending) return;
    this.sending = true; this.msg = null;
    cx.spawn(async (cx) => {
      const r = await sayOffice(this.from ? `${text}（來源：${this.from.name} ${this.from.address}）` : text).catch((e) => ({ ok: false, kept: false, text: `沒送出：${e?.message ?? e}` }));
      this.sending = false; this.msg = r;
      if (r.kept) this.input.set_value("");   // not kept: the text stays to send again
      if (r.ok) cx.timer.after(1500, () => closeOverlay(this.overlay));
      cx.notify();
    });
    cx.notify();
  }

  render() {
    const t = theme(), z = fs(), a = apiState(null);
    const root = v_flex().id("kit-office-say").w_full().p(14).gap(8).bg(t.popover).text_size(z).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(this.overlay); cx.stop_propagation(); } })
      .child(h_flex().items_center().child(div().flex_1().font_semibold().child("交給主管")).child(div().text_size(z - 2).text_color(t.dim).child("Esc")))
      .when(Boolean(this.from), (el) => el.child(div().truncate().text_size(z - 2).text_color(t.muted).child(`從 ${this.from.name}（${this.from.address}）開成任務`)));
    if (!a?.kind) return root.child(waiting(t, z - 1, "讀取中…"));
    if (!a.ok) return root.child(apiCard(t, z, a, null, "office"));
    if (!apiAtLeast(null, 31)) return root.child(div().text_size(z - 1).text_color(t.muted).child("這台 kit 要 0.26.0 才能交給主管"));
    return root
      .child(h_flex().gap(6).items_center()
        .child(Input.new(this.input).flex_1().h(30).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground))
        .child(btn(t, z, "kit-office-send", this.sending ? "送出中…" : "交給主管", { small: true, kind: "primary", off: Boolean(this.sending), on: (cx) => this.send(cx) })))
      .when(Boolean(this.msg), (el) => el.child(div().text_size(z - 1).text_color(this.msg.ok ? t.foreground : t.ansi1).child(this.msg.text)));
  }
}

// ---------- 辦公室 itself (the office plan's 畫面 1-1, 2-2, 4-1): the left column (role "office-nav") picks what the middle
// (role "office") shows: 首頁, 任務 (a channel's chip on), a channel, a role (an agent); any row opens its task card on the
// right, Esc closes it. The data is kit's (kit status on every machine, read by the Agents button's timer: machines.js);
// these only draw it and send what you press.
const KINDS = ["home", "tasks", "channel", "role"];
export const viewOf = () => { const v = shared(VIEW); return v && typeof v === "object" && KINDS.includes(v.v) ? v : { v: "home" }; };
const goView = (v) => setShared(VIEW, v);
const NONE = "還沒分";
// the task list's groups (畫面 2-2), in this order: 卡住 (the supervisor's patrol found it), 還在討論 (a meeting open),
// 等審查, 在驗證, 新的沒人接, else 已派出
const GROUPS = [["meet", "還在討論"], ["doing", "已派出"], ["review", "等審查"], ["verify", "在驗證"], ["stuck", "卡住"], ["new", "新的沒人接"]];
export function stateOf(x, stuckKeys = new Set()) {
  if (stuckKeys.has(x.key)) return "stuck";
  if (x.meets?.some((m) => m.open)) return "meet";
  if (x.state === "review" || x.state === "verify") return x.state;
  return x.state === "new" && !x.agents.length && !x.tabs.length ? "new" : "doing";
}
const SHOWN = { working: "在跑", blocked: "等你", done: "做完", idle: "閒著" };
const tabAddr = (x, tab) => (x.host ? `${x.host}/${tab}` : tab);
const sameHost = (a, b) => (a ?? null) === (b ?? null);
const chOf = (x) => x.channel ?? NONE;

// what every part of 辦公室 reads, once per render: kit's tasks and questions (every machine), this computer's office,
// Herdr's agents and their sidebar names
export function officeData(now = Date.now()) {
  const d = machinesData(), rows = d?.rows, tasks = taskRows(rows) ?? [], office = officeRow(rows);
  const ags = agents() ?? [];
  let names = {};
  try { names = sidebarNames(ags, panes(), spaces()); } catch {}
  const stuck = (office?.stuck ?? []).filter((s) => s.why !== "ask");
  // the channels' set members (kit channel, kit api 1.38): from the machine the cards live on (the one with tasks)
  const chans = (rows ?? []).find((r) => Array.isArray(r.channels) && r.channels.length)?.channels ?? [];
  return { d, tasks, chans, asks: pendingRows(rows), office, ags, names, stuck, stuckKeys: new Set(stuck.map((s) => `here#${s.id}`)),
    notes: notesByAddr(shared(NOTE)), hasTasks: Boolean(taskRows(rows)), loading: !d?.done, now };
}
// [[channel, tasks]], by name, 還沒分 last
export function channelsOf(tasks) {
  return groupTasks(tasks).sort(([a], [b]) => (a === NONE) - (b === NONE) || a.localeCompare(b));
}
const whoText = (x, D) => (x.agents.length ? x.agents.join("、") : x.tabs.length ? x.tabs.map((tb) => D.names[tabAddr(x, tb)] ?? tb).join("、") : "沒人接");
const cellsOf = (x, D) => x.tabs.map((tb) => ({ address: tabAddr(x, tb), name: D.names[tabAddr(x, tb)] ?? tb }));
const asksOf = (x, D) => D.asks.filter((p) => p.task === x.id && sameHost(p.host, x.host));
// a role's tasks: the ones its terminal took
const tasksOfRole = (a, D) => D.tasks.filter((x) => x.tabs.some((tb) => tabAddr(x, tb) === a.address));
// what a task is at, in a few words (畫面 1-1's 等 CI（a3f91c2）): its questions, an open meeting, its last line, its state
function shortState(x) {
  if (x.asks > 0) return `等你 ${x.asks} 題`;
  if (x.meets?.some((m) => m.open)) return "開會中";
  if (x.last) return lineText(x.last);
  return STATES[x.state] ?? x.state;
}

// the left column: 首頁 (how many wait for you), 任務, 頻道 (each project), 角色 (Herdr's agents by space)
export class OfficeNav {
  init() {}
  render() {
    const t = theme(), z = fs(), D = officeData(), v = viewOf();
    const head = (text) => div().px(18).pt(14).pb(4).text_size(z - 2.5).font_semibold().text_color(t.dim).child(text);
    const count = (n, hot) => div().flex_none().px(6).rounded(8).text_size(z - 2.5).font_semibold()
      .bg(hot ? t.ansi1 : t.raised).text_color(hot ? t.background : t.muted).child(String(n));
    const item = (id, label, to, on, n = 0, hot = false, dot = null) => h_flex().id(id).mx(8).px(10).h(z * 2.2).gap(8).items_center().rounded(6).cursor_pointer()
      .bg(on ? t.selected : t.chrome).hover((s) => s.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
      .on_click(() => goView(to))
      .when(Boolean(dot), (el) => el.child(div().size(7).flex_none().rounded(4).bg(dot)))
      .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(label))
      .when(n > 0, (el) => el.child(count(n, hot)));
    const root = v_flex().id("kit-office-nav").size_full().pb(10).bg(t.chrome).text_size(z).text_color(t.foreground).overflow_y_scrollbar()
      .child(head("辦公室"))
      .child(item("kit-office-nav-home", "首頁", { v: "home" }, v.v === "home", D.asks.length, true))
      .child(item("kit-office-nav-tasks", "任務", { v: "tasks", ch: null }, v.v === "tasks", D.tasks.length));
    const chs = channelsOf(D.tasks);
    if (chs.length) root.child(head("頻道"));
    for (const [ch, list] of chs)
      root.child(item(`kit-office-nav-ch-${ch}`, ch === NONE ? NONE : `# ${ch}`, { v: "channel", ch }, v.v === "channel" && v.ch === ch, list.length, list.some((x) => x.asks > 0)));
    if (D.ags.length) root.child(head("角色"));
    const color = { working: t.working, blocked: t.blocked, done: t.done, idle: t.idle };
    let space = null;
    for (const a of D.ags) {
      if (a.space_name !== space) { space = a.space_name; root.child(div().px(18).pt(6).text_size(z - 3).text_color(t.dim).child(space ?? "")); }
      root.child(item(`kit-office-nav-role-${a.address}`, D.names[a.address] ?? a.title ?? a.address, { v: "role", a: a.address }, v.v === "role" && v.a === a.address,
        tasksOfRole(a, D).length, false, color[a.status] ?? t.idle));
    }
    return root;
  }
}

// 辦公室's middle (the office layout's, toOffice): what the left column picked; the task open on the right (the one open
// last time, or the one the switch came with), 主管早報 there on 首頁 when none is
export class Office extends Agents {
  init(p, cx) {
    super.init(p, cx);
    this.tab = "rel"; this.view = "tasks";
    this.handOff = true;   // an agent dropped on a space while this waits too: the Agents button places it (place.js)
    this.keys = cx.focus_handle?.() ?? null;   // Esc closes the card: the keyboard is here once a row is clicked
    // an office layout made by an older kit mod (Herdr's sidebar lists still in it): turned now, not at the next switch
    const now = layout();
    this.hasNav = Boolean(find(now, NAV.id));
    if (!this.hasNav && shared("layout") === OFFICE) { const tree = officeTree(now); if (tree && find(tree, NAV.id)) run("layout.set", { layout: tree }); }
    this.find = InputState.new({ placeholder: "找任務：#編號、字、角色…" });
    this.find.on("change", (_e, cx) => cx.notify());
    const o = shared(OPEN), x = o && (taskRows(machinesData()?.rows) ?? []).find((y) => y.host === o.host && y.id === o.id);
    if (x) super.toggleTask(x, cx);
  }
  toggleTask(x, cx) {
    super.toggleTask(x, cx);
    setShared(OPEN, this.taskOpen ? { host: x.host, id: x.id } : null);
    try { this.keys?.focus(); } catch {}
  }
  openTask(x, cx) { if (this.taskOpen !== x.key) this.toggleTask(x, cx); }
  closeCard(cx) { if (this.taskOpen) { this.taskOpen = null; setShared(OPEN, null); cx.notify(); } }

  render() {
    const t = theme(), z = fs(), D = officeData(), v = viewOf(), msg = shared(AGENTS_MSG);
    const x = this.taskOpen ? D.tasks.find((y) => y.key === this.taskOpen) ?? this.taskOpenTask : null;
    const page = v.v === "tasks" ? this.tasksPage(t, z, D, v) : v.v === "channel" ? this.channelPage(t, z, D, v) : v.v === "role" ? this.rolePage(t, z, D, v) : this.homePage(t, z, D);
    const right = x ? this.cardColumn(t, z, D, x) : v.v === "home" ? this.brief(t, z, D) : null;
    return v_flex().id("kit-office-root").size_full().bg(t.surface).text_size(z).text_color(t.foreground)
      .when(Boolean(this.keys), (el) => el.track_focus(this.keys))
      .on_key_down((e, cx) => { if (e.key === "escape" && this.taskOpen) { this.closeCard(cx); cx.stop_propagation(); } })
      .child(this.topBar(t, z, D, v))
      .when(["任務", "回答"].includes(msg?.label), (el) => el.child(this.message(t, z, msg)))
      .child(h_flex().flex_1().min_h(0).items_start()
        .child(v_flex().id("kit-office-body").flex_1().h_full().min_w(0).overflow_y_scrollbar().child(page))
        .when(Boolean(right), (el) => el.child(right)));
  }

  // the page's name (首頁 with the date), 跟主管說… ⌘K; without the left column (a layout with no sidebar lists): 首頁 / 任務 here
  topBar(t, z, D, v) {
    const d = new Date(D.now), pad = (n) => String(n).padStart(2, "0");
    const title = v.v === "tasks" ? "任務" : v.v === "channel" ? (v.ch === NONE ? NONE : `# ${v.ch}`) : v.v === "role" ? D.names[v.a] ?? v.a : "首頁";
    const bar = h_flex().flex_none().h(z * 3).px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(z + 2).font_semibold().child(title))
      .when(v.v === "home", (el) => el.child(div().flex_none().text_size(z - 1.5).text_color(t.muted)
        .child(`${d.getMonth() + 1}/${d.getDate()} 星期${"日一二三四五六"[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`)))
      .child(div().flex_1());
    if (!this.hasNav)
      bar.child(btn(t, z, "kit-office-go-home", "首頁", { tiny: true, on: () => goView({ v: "home" }) }))
        .child(btn(t, z, "kit-office-go-tasks", "任務", { tiny: true, on: () => goView({ v: "tasks", ch: null }) }));
    return bar.child(h_flex().id("kit-office-say-open").h(28).px(10).gap(10).flex_none().items_center().rounded(6).border_1().border_color(t.border)
      .bg(t.background).cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click(() => openSay())
      .child(div().text_size(z - 1.5).text_color(t.muted).child("跟主管說…")).child(div().text_size(z - 2).text_color(t.dim).child("⌘K")));
  }

  section(t, z, label, n, note = null) {
    return h_flex().pt(14).pb(4).gap(8).items_center()
      .child(div().flex_none().font_semibold().child(`${label} ${n}`))
      .when(Boolean(note), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(z - 2).text_color(t.dim).child(note)));
  }
  quiet(t, z, text) { return div().px(8).py(2).text_size(z - 1.5).text_color(t.dim).child(text); }

  // one task, one line (畫面 1-1's 在做): #id, title, its role, what it is at; channel: its #channel in front (畫面 2-2)
  taskLine(t, z, D, x, { channel = false } = {}) {
    const on = this.taskOpen === x.key;
    return h_flex().id(`kit-task-${x.key}`).px(8).py(4).gap(8).items_center().rounded(6).cursor_pointer()
      .bg(on ? t.selected : t.surface).hover((s) => s.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop)
      .on_click((_e, cx) => this.openTask(x, cx))
      .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(channel ? `#${x.id} · ${x.channel ? `#${x.channel}` : NONE}` : `#${x.id}`))
      .child(div().flex_1().min_w(0).truncate().text_color(x.private ? t.dim : t.foreground).child(x.title || "（沒有標題）"))
      .child(div().flex_none().max_w(z * 9).truncate().text_size(z - 2).text_color(t.muted).child(whoText(x, D)))
      .child(div().flex_none().max_w(z * 16).truncate().text_size(z - 2).text_color(x.asks > 0 ? t.ansi1 : t.dim).child(shortState(x)))
      .when(Boolean(x.acts?.length), (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.dim).child(`行動 ${x.acts.filter((a) => a.done).length}/${x.acts.length}`)));
  }
  // a question waiting for you (畫面 1-1's 等你): its buttons on the row; its task and who asks under it (a click opens the
  // task). One you can't answer here (a signature, 放行, another account's) says where, with one button to go there.
  askRow(t, z, D, p) {
    const task = p.task ? D.tasks.find((x) => x.id === p.task && sameHost(x.host, p.host)) : null, who = askerOf(p);
    const sub = [task ? `#${task.id} ${task.title}` : null, who ? D.names[who] ?? who : null, p.where, p.since ? agoText(p.since, D.now) : null].filter(Boolean).join(" · ");
    const row = v_flex().id(`kit-office-ask-${p.kind}-${p.id ?? p.name}`).px(10).py(6).gap(3).rounded(6).border_1().border_color(t.blocked).text_size(z - 1);
    const go = (label, id, on) => h_flex().gap(6).items_center().child(div().flex_1().min_w(0).child(askLine(p))).child(btn(t, z, id, label, { tiny: true, on }));
    const askLine = (q) => (q.kind === "sign" ? `等你簽：${q.what ?? q.name}` : askText(q));
    if (answerable(p)) row.child(answerBox(t, z, p, askText(p), (q, text, cx) => this.answer(q, text, cx)));
    else if (p.kind === "sign") row.child(go("到 Kit 簽", `kit-office-sign-${p.name}`, () => this.kitPanel("machines")));
    else if (/^allow-/.test(p.id ?? "")) row.child(go("到 Kit 放行", `kit-office-allow-${p.id}`, () => this.kitPanel(null)));
    else if (who) row.child(go("打開那格", `kit-office-cell-${p.id ?? p.name}`, () => toGrid(who)));
    else row.child(div().child(askLine(p)));
    return row.child(h_flex().id(`kit-office-ask-sub-${p.id ?? p.name}`).text_size(z - 2).text_color(t.dim)
      .when(Boolean(task), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => this.openTask(task, cx)))
      .child(div().truncate().child(sub)));
  }
  kitPanel(tab) {
    if (tab) setShared(KIT_TAB, tab);
    const n = find(layout(), NODES.repo);
    if (!n || n.hidden) run("layout.toggle", { id: NODES.repo });
  }
  stuckRow(t, z, D, s) {
    const task = D.tasks.find((x) => x.key === `here#${s.id}`);
    return h_flex().id(`kit-stuck-${s.id}`).px(8).py(4).gap(8).items_center().rounded(6).text_size(z - 1)
      .when(Boolean(task), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => this.openTask(task, cx)))
      .child(div().flex_1().min_w(0).truncate().child(`#${s.id} ${task?.title ?? s.text}`))
      .child(div().flex_none().text_size(z - 2).text_color(t.blocked).child(`巡邏：${WHY[s.why] ?? s.why}`))
      .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(s.since ? agoText(s.since, D.now) : ""));
  }
  notReady(t, z, D, box) {
    if (D.loading && !D.d?.rows) return box.child(waiting(t, z - 1, "讀取中…"));
    if (!D.hasTasks) return box.child(this.quiet(t, z, "這台的 kit 還沒有任務卡（要 0.23.0）"));
    return null;
  }

  // 首頁 (畫面 1-1): 等你 (oldest first, its buttons on its row) → 在做 (by project, one line each) → 卡住
  homePage(t, z, D) {
    const box = v_flex().px(16).pb(16).gap(2);
    const mine = [...D.asks].sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
    box.child(this.section(t, z, "等你", mine.length, "只有你按的才算同意"));
    if (!mine.length) box.child(this.quiet(t, z, "沒有要你按的"));
    for (const p of mine) box.child(div().pb(4).child(this.askRow(t, z, D, p)));
    const doing = D.tasks.filter((x) => stateOf(x) !== "new"), fresh = D.tasks.length - doing.length;
    box.child(this.section(t, z, "在做", doing.length, "照專案分組 · 點一件看任務卡"));
    if (this.notReady(t, z, D, box)) return box;
    if (!doing.length) box.child(this.quiet(t, z, "現在沒有在做的任務"));
    for (const [ch, list] of channelsOf(doing)) {
      box.child(div().id(`kit-office-home-ch-${ch}`).px(8).pt(6).text_size(z - 2).font_semibold().text_color(t.muted).cursor_pointer()
        .on_mouse_down("left", stop).on_click(() => goView({ v: "channel", ch })).child(ch === NONE ? NONE : `# ${ch}`));
      for (const x of list) box.child(this.taskLine(t, z, D, x));
    }
    if (fresh) box.child(div().id("kit-office-home-fresh").px(8).pt(4).text_size(z - 2).text_color(t.accent).cursor_pointer()
      .on_mouse_down("left", stop).on_click(() => goView({ v: "tasks", ch: null })).child(`還有 ${fresh} 件新的沒人接 → 任務`));
    box.child(this.section(t, z, "卡住", D.stuck.length, "主管巡邏找到的"));
    if (!D.stuck.length) box.child(this.quiet(t, z, D.office ? "巡邏沒找到卡住的" : "這台還沒有主管巡邏（kit 0.26.0）"));
    for (const s of D.stuck) box.child(this.stuckRow(t, z, D, s));
    return box;
  }

  // tasks by state (畫面 2-2): 還在討論 / 已派出 / 等審查 / 在驗證 / 卡住 / 新的沒人接, each with its #channel; the found ones only
  groupsBox(t, z, D, list, box) {
    if (!list.length) return box.child(this.quiet(t, z, "沒有符合的任務"));
    for (const [k, label] of GROUPS) {
      const g = list.filter((x) => stateOf(x, D.stuckKeys) === k);
      if (!g.length) continue;
      box.child(div().px(8).pt(10).pb(2).text_size(z - 1.5).font_semibold().text_color(k === "stuck" ? t.blocked : t.muted).child(`${label} ${g.length}`));
      for (const x of g) box.child(this.taskLine(t, z, D, x, { channel: true }));
    }
    return box;
  }
  // 任務 (畫面 2-2): a search box, the channels' chips (全部 N · #ch N · 還沒分 N; one picked filters), the state groups
  tasksPage(t, z, D, v) {
    const box = v_flex().px(16).py(10).gap(2);
    box.child(Input.new(this.find).w_full().h(30).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground));
    const chips = h_flex().pt(8).pb(2).gap(6).flex_wrap().items_center();
    const chip = (id, label, ch) => {
      const on = (v.ch ?? null) === ch;
      return h_flex().id(id).h(24).px(10).flex_none().items_center().rounded(12).border_1().border_color(on ? t.accent : t.border)
        .bg(on ? t.selected : t.surface).text_size(z - 1.5).text_color(on ? t.foreground : t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click(() => goView({ v: "tasks", ch })).child(label);
    };
    chips.child(chip("kit-office-chip-all", `全部 ${D.tasks.length}`, null));
    for (const [ch, list] of channelsOf(D.tasks)) chips.child(chip(`kit-office-chip-${ch}`, `${ch === NONE ? NONE : `#${ch}`} ${list.length}`, ch));
    box.child(chips);
    if (this.notReady(t, z, D, box)) return box;
    const q = this.find.value().trim().toLowerCase().replace(/^#(?=\d)/, "");
    const hit = (x) => !q || String(x.id) === q || [x.title, x.channel, whoText(x, D)].some((s) => String(s ?? "").toLowerCase().includes(q));
    return this.groupsBox(t, z, D, D.tasks.filter((x) => (v.ch == null || chOf(x) === v.ch) && hit(x)), box);
  }
  // a channel (one project): who is in it (the roles on its tasks), its tasks by state, its latest lines
  channelPage(t, z, D, v) {
    const box = v_flex().px(16).pb(16).gap(2), list = D.tasks.filter((x) => chOf(x) === v.ch);
    const who = new Map(), set = D.chans?.find((c) => c.name === v.ch && c.configured);
    // members: the channel's own list (kit channel join) when it has one; else the roles on its tasks
    if (set) for (const a of set.agents) who.set(D.ags.some((g) => g.address === a) ? a : `agent:${a}`, D.names[a] ?? a);
    else {
      for (const x of list) for (const c of cellsOf(x, D)) who.set(c.address, c.name);
      for (const x of list) for (const a of x.agents) if (![...who.values()].includes(a)) who.set(`agent:${a}`, a);
    }
    box.child(this.section(t, z, "成員", who.size, set ? "加入這個頻道的角色（kit channel join）" : "在這個頻道的任務上的角色"));
    const people = h_flex().px(8).gap(6).flex_wrap();
    for (const [addr, name] of who)
      people.child(addr.startsWith("agent:") ? div().px(8).py(2).rounded(10).bg(t.raised).text_size(z - 1.5).child(name)
        : btn(t, z, `kit-office-member-${addr}`, name, { tiny: true, on: () => goView({ v: "role", a: addr }) }));
    if (!who.size) box.child(this.quiet(t, z, "還沒有人接這個頻道的任務"));
    else box.child(people);
    box.child(this.section(t, z, "任務", list.length));
    this.groupsBox(t, z, D, list, box);
    const said = list.filter((x) => x.last).sort((a, b) => (b.last.at ?? 0) - (a.last.at ?? 0)).slice(0, 12);
    box.child(this.section(t, z, "最近的話", said.length, "每件任務最新的一句；點一下看全部"));
    for (const x of said)
      box.child(h_flex().id(`kit-office-said-${x.key}`).px(8).py(3).gap(8).items_start().rounded(6).text_size(z - 1.5).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => this.openTask(x, cx))
        .child(div().flex_none().text_color(t.dim).child(`#${x.id}`))
        .child(div().flex_none().font_semibold().child(x.last.agent ?? (x.last.tab ? D.names[tabAddr(x, x.last.tab)] ?? x.last.tab : "你")))
        .child(div().flex_1().min_w(0).child(lineText(x.last)))
        .child(div().flex_none().text_size(z - 2.5).text_color(t.dim).child(x.last.at ? agoText(x.last.at, D.now) : "")));
    return box;
  }
  // a role (one agent): what it is doing (its kit note), what it asks you, its tasks and their acts
  rolePage(t, z, D, v) {
    const box = v_flex().px(16).pb(16).gap(2), a = D.ags.find((y) => y.address === v.a);
    if (!a) return box.child(this.quiet(t, z, `${v.a} 現在不在（格子關了，或那台連不上）`));
    box.child(h_flex().pt(12).gap(8).items_center()
      .child(div().flex_none().text_color(t.muted).child(`${SHOWN[a.status] ?? a.status} · ${a.address}${a.space_name ? ` · ${a.space_name}` : ""}`))
      .child(div().flex_1())
      .child(btn(t, z, "kit-office-role-open", "打開那格", { tiny: true, on: () => toGrid(a.address) })));
    if (D.notes[a.address]) box.child(div().px(8).pt(6).text_size(z - 1).child(`在做什麼：${D.notes[a.address]}`));
    const mine = tasksOfRole(a, D);
    const asks = D.asks.filter((p) => askerOf(p) === a.address || mine.some((x) => p.task === x.id && sameHost(p.host, x.host)));
    box.child(this.section(t, z, "等你", asks.length));
    if (!asks.length) box.child(this.quiet(t, z, "它沒有在等你"));
    for (const p of asks) box.child(div().pb(4).child(this.askRow(t, z, D, p)));
    box.child(this.section(t, z, "任務", mine.length, "它接下的"));
    if (!mine.length) return box.child(this.quiet(t, z, "手上沒有任務（kit task take 接一件，就會在這裡）"));
    this.groupsBox(t, z, D, mine, box);
    for (const x of mine.filter((y) => y.acts?.some((c) => !c.done && (!c.agent || c.agent === a.address.split("/").pop()))))
      box.child(div().px(8).pt(6).text_size(z - 2).text_color(t.dim).child(`#${x.id} 還沒做完的行動：${x.acts.filter((c) => !c.done).map((c) => `${c.k} ${c.text}`).join("；")}`));
    return box;
  }

  // the task card on the right (畫面 4-1), 關掉 or Esc closes it
  cardColumn(t, z, D, x) {
    const shown = this.taskShown?.key === x.key ? this.taskShown : { loading: true };
    const state = stateOf(x, D.stuckKeys), label = (GROUPS.find(([k]) => k === state) ?? [])[1] ?? STATES[x.state];
    return v_flex().w(z * 36).flex_none().h_full().border_l(1).border_color(t.border).bg(t.surface)
      .child(h_flex().flex_none().px(12).pt(10).gap(8).items_center()
        .child(div().flex_none().text_color(t.dim).child(`#${x.id}`))
        .child(div().flex_1().min_w(0).truncate().text_size(z + 1).font_semibold().child(x.title || "（沒有標題）"))
        .child(div().flex_none().px(6).rounded(4).text_size(z - 2.5).bg(state === "stuck" ? t.blocked : t.raised).text_color(state === "stuck" ? t.background : t.muted).child(label))
        .child(btn(t, z, "kit-office-card-close", "關掉 Esc", { tiny: true, on: (cx) => this.closeCard(cx) })))
      .child(div().px(12).pb(6).text_size(z - 2).text_color(t.muted)
        .child([x.channel ? `# ${x.channel}` : NONE, whoText(x, D), x.where].filter(Boolean).join(" · ")))
      .child(div().id("kit-office-card").flex_1().min_h(0).overflow_y_scrollbar()
        .child(cardView(t, z, x, shown, this.taskInput(), (y, cx) => this.sayTask(y, cx), D.now,
          { asks: asksOf(x, D).filter(answerable), onAnswer: (p, text, cx) => this.answer(p, text, cx), cells: cellsOf(x, D), onCell: (addr) => toGrid(addr) })));
  }

  // 主管早報 (畫面 1-1's right): kit keeps no report the supervisor wrote yet, so this sums up what kit says now: what waits
  // for you, what is being done, what the patrol found, the supervisor's own note; and the box that hands it a line
  brief(t, z, D) {
    const o = D.office, doing = D.tasks.filter((x) => stateOf(x) !== "new"), meet = D.tasks.filter((x) => x.meets?.some((m) => m.open)).length;
    const fresh = D.tasks.length - doing.length, line = (text, color = t.foreground) => div().text_size(z - 1.5).text_color(color).child(text);
    const box = v_flex().w(z * 24).flex_none().h_full().px(14).py(12).gap(6).border_l(1).border_color(t.border).bg(t.raised)
      .child(div().font_semibold().child("主管早報"))
      .child(div().text_size(z - 2).text_color(t.dim).child(`${o?.boss ? `${o.boss}${o.tab ? `（${o.tab}）` : "（沒開格）"}` : "還沒有主管"} · 只整理，不能放行`))
      .child(line(D.asks.length ? `要你按 ${D.asks.length} 題（左邊最上面）。` : "沒有要你按的。"))
      .child(line(`在做 ${doing.length} 件${meet ? `，${meet} 件在開會` : ""}${fresh ? `；${fresh} 件新的沒人接` : ""}。`));
    if (D.stuck.length) box.child(line(`巡邏發現：${D.stuck.map((s) => `#${s.id} ${WHY[s.why] ?? s.why}`).join("、")}`, t.blocked));
    if (o?.tab && D.notes[o.tab]) box.child(line(`主管在做：${D.notes[o.tab]}`, t.muted));
    return box.child(div().pt(4).text_size(z - 2.5).text_color(t.dim).child("（主管寫的早報 kit 還沒存；先照現在的紀錄整理）"))
      .child(div().flex_1())
      .child(Input.new(this.officeInput()).w_full().h(28).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground))
      .child(btn(t, z, "kit-office-say", "交給主管", { small: true, kind: "primary", on: (cx) => this.sayOffice(cx) }));
  }
}
