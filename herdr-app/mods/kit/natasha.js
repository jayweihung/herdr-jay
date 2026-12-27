// Roles "natasha" and "natasha-toggle" of the kit mod (see main.js): talk with Natasha beside what you are looking at, by
// voice or typing; when it is settled she writes a draft, and only pressing 要做 opens a task (#1278).
// This file draws and sends presses, nothing else: Herdr's App holds the key, the microphone and the talk (common's chat
// and voice), kit reads the card and opens the task. What the App gives is natasha() (stateOf below); what is pressed goes
// to its commands natasha.<action>. An App without them, or with no backend set: null, and nothing of this shows.
import * as host from "herdr";
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { NODES, CELL_LINES, theme, fs, sizes, btn, stop, find, layout, shared, slash, rootTyping, cardHost } from "./common.js";
import { avatar } from "./components.js";
import { Board, padOf, padHere } from "./pad.js";
import { paneTask, refreshWho, shownPage, OPEN, openTask, toOffice } from "./tasks.js";
import { whoName } from "./names.js";
import { machinesData, movingTask, saidTask, taskRows } from "./machines.js";
import * as files from "fs/promises";

export const FAKE = "kit.natasha.fake";   // a preview's or a test's state, for an App that has none of its own yet
const FACE = "data/kit/natasha.png";
const MIC = ["none", "denied", "busy", "off", "on"], PHASE = ["idle", "thinking", "writing", "speaking"];
const RESULT = ["opening", "opened", "declined", "unsure", "changed", "failed"];
const SETTLED = ["opening", "opened", "declined"];   // nothing left to press on the draft: one line in its place. The rest: all of it stays to be read
const BUSY = ["thinking", "writing"];
const lastMine = (s) => s?.turns.findLast((x) => x.me) ?? null;
const kept = (x) => /^\d+$/.test(x.id);   // a line just said has a word for its number until it is kept there: then its text says which it is
const str = (x, n) => (typeof x === "string" ? x.slice(0, n) : "");

// the App's state, checked: a field that is missing or of another kind is its quiet value, so half a state still draws
export function stateOf(j) {
  if (!j || typeof j !== "object") return null;
  const d = j.draft && typeof j.draft === "object" && j.draft.id != null ? j.draft : null, r = j.result;
  return {
    linked: j.linked === true, mic: MIC.includes(j.mic) ? j.mic : "off", phase: PHASE.includes(j.phase) ? j.phase : "idle",
    level: Math.min(1, Math.max(0, Number(j.level) || 0)), since: Number(j.since) || 0, heard: str(j.heard, 2000), word: str(j.word, 80), note: str(j.note, 200), error: str(j.error, 200),
    turns: (Array.isArray(j.turns) ? j.turns : []).slice(-200).filter((x) => x && typeof x === "object").map((x, i) => ({
      id: String(x.id ?? i), me: x.who === "me", text: str(x.text, 20000), cut: x.cut === true, board: x.board === true, error: str(x.error, 200) })),
    // never cut short: what is pressed is what is read (#1278, the security scope's 16)
    draft: d && { id: d.id, rev: d.rev ?? null, title: str(d.title), goal: str(d.goal), bounds: str(d.bounds), check: str(d.check),
      to: d.to && typeof d.to === "object" ? { address: str(d.to.address, 200), name: str(d.to.name, 200) } : null },
    // carry: her program takes the board along with a line; paper: another word when she wrote on it
    pad: padOf(j.pad), carry: j.board === true, paper: str(j.paper, 200),
    result: r && RESULT.includes(r.state) ? { draft: r.draft, state: r.state, host: str(r.host, 200) || null, why: str(r.why, 300).trim(), task: Number.isInteger(r.task) && r.task > 0 ? r.task : null } : null,
  };
}
const raw = () => { try { return (typeof host.natasha === "function" ? host.natasha() : shared(FAKE)) ?? null; } catch { return null; } };
const state = () => stateOf(raw());
export const mayNatasha = () => typeof host.natasha === "function" || shared(FAKE) !== undefined;   // an App that can have her (now or later)
export const hasNatasha = () => raw() != null;   // (every pane header asks at each draw: the talk isn't gone through for it)
const send = (action, args = {}) => { try { host.run(`natasha.${action}`, args); return true; } catch { return false; } };
const SAY_MAX = 2000;   // what she takes in one go (common's chat); longer stays in the box
// 打開任務: AT, the machine kit opened it on. Listed here already: 任務 with it open; opened a moment ago, not listed yet: its window
function showTask(at, id) {
  const rows = machinesData()?.rows ?? [], h = cardHost(rows.some((r) => !r.here && r.machine === at) ? at : null);
  if (!((taskRows(rows) ?? []).some((x) => x.host === h && x.id === id) && toOffice({ host: h, id }))) openTask(h, id);
}

export const FIELDS = [["goal", "目標"], ["bounds", "邊界"], ["check", "驗收方式"]];
// a field nobody has talked about yet: 要做 waits for all of them, and for who does it
export const missing = (d) => [...(d.title.trim() ? [] : ["標題"]), ...FIELDS.filter(([k]) => !d[k].trim()).map(([, l]) => l), ...(d.to?.address ? [] : ["派給"])];

// what she is told you look at: the task open on 辦公室's page, else the cell in front with the task it does. Only the
// address and the number go; kit reads the card. A root cell: nothing, not its title either.
export function seeingNow() {
  if (shownPage()) {
    const o = shared(OPEN);
    return o?.id ? { task: o.id, host: o.host ?? null, cell: null, label: `#${o.id}` } : null;
  }
  const f = host.focused?.(), cell = f?.shown ?? f?.terminal ?? null;
  if (!cell) return null;
  if (cell.startsWith("root/") || cell.includes("/root/") || rootTyping(cell)) return { root: true };   // (by what the tab was opened to run: its label comes a moment later)
  if (!(host.terminals?.() ?? []).some((x) => x.address === cell)) return null;   // not listed yet: it can't be said it isn't root's
  const at = cell.lastIndexOf("/"), machine = at > 0 ? cell.slice(0, at) : null;
  let pt = null;   // the task its own line names, else the one it works on now, else the one it took
  try { const rows = machinesData()?.rows, ts = taskRows(rows) ?? [], y = saidTask(ts, cell, shared(CELL_LINES)?.[cell]?.text) ?? movingTask(ts, cell, host.agents?.() ?? []); pt = y ? { host: y.host ?? null, task: y } : paneTask(rows, machine, cell); } catch {}
  return { cell, host: pt?.host ?? null, task: pt?.task?.id ?? null, label: `${whoName(null, cell).name}${pt?.task ? `・#${pt.task.id}` : ""}` };
}

// which thing it is, for 不帶: a cell stays that cell when its task or its name changes
const lookKey = (n) => (n ? n.cell ?? `${n.host ?? ""}#${n.task ?? "root"}` : null);

// the line over the box: what she does now, and the one thing to press there. The App's word for it (whose turn it is, what
// she looks up) where it has one. → { text, wave, act: [label, action, args] }
export function micLine(s, now = Date.now()) {
  const wave = (quiet) => (s.word === "在聽你說" ? "live" : quiet);
  if (s.phase === "thinking") {
    const sec = s.since ? Math.floor((now - s.since) / 1000) : 0;
    return { text: s.word || (sec >= 3 ? `她在想　${sec} 秒` : "她在想"), wave: wave("flat"), act: ["停下", "interrupt"] };
  }
  if (s.phase === "writing") return { text: s.word || "她在寫", wave: wave("flat"), act: ["停下", "interrupt"] };
  if (s.phase === "speaking") return { text: s.word || (s.mic === "on" ? "開口就能插話" : "她在念"), wave: wave("on"), act: ["停下", "interrupt"] };
  if (s.mic === "none") return { text: "電腦版先用打字，要用說的可以用手機" };
  if (s.mic === "denied") return { text: "沒有給 Herdr 用麥克風的權限" };
  if (s.mic === "busy") return { text: "別的 App 正在用麥克風", act: ["照樣開始聽", "listen", { force: true }] };
  if (s.mic === "off") return { text: "沒在聽", act: ["開始聽", "listen"] };
  return { text: s.word && s.word !== "換你說" ? s.word : s.draft && !s.result ? "開口就能改" : "換你說", wave: "live", act: ["結束", "stop"] };
}

// the draft's answer: [bold, small, what to press]; SETTLED in the draft's place, else a line in it and the word on 要做
export function resultWords(r, to) {
  const n = r.task ? `#${r.task} ` : "";
  return { opening: ["開任務中…", null], opened: [`${n}開好了`, to ? `派給 ${to}` : null, "打開任務 ›"],
    declined: ["先不做", "沒有開任務。這段對話留著，下次可以接著談"],
    unsure: ["還不確定有沒有開成", "kit 沒回應。再按會先查，同一張草稿只會開一張", "再查一次"],
    changed: ["草稿剛剛更新了", "還沒開。看一下新的這一版再按"], failed: ["沒開成", r.why || "沒有開任何任務", "再試一次"] }[r.state];
}

const BARS = [2, 3, 5, 8, 12, 9, 14, 10, 13, 7, 9, 5, 7, 3, 2];
function wave(t, kind, level) {
  const k = kind === "flat" ? 0 : kind === "on" ? 0.8 : 0.35 + level * 0.65;
  return h_flex().flex_none().h(16).gap(2).items_center()
    .children(BARS.map((h) => div().w(2).h(Math.max(2, Math.round(h * k))).rounded(1).bg(kind === "flat" ? t.dim : t.accent)));
}
const link = (t, S, id, label, click, color = t.muted) => div().id(id).flex_none().cursor_pointer().text_size(S.small).text_color(color)
  .hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => { click(cx); cx.notify(); }).child(label);

export class Natasha {
  constructor(role) { this.role = role; }

  init(_p, cx) {
    if (this.role === "natasha-toggle") return;
    this.input = InputState.new({ placeholder: "跟 Natasha 說" });
    this.input.on("submit", (_e, cx) => this.say(cx));
    this.input.on("change", (_e, cx) => { if (this.long) { this.long = 0; cx.notify(); } });
    try { this.scroll = ScrollHandle.new(); } catch { this.scroll = null; }
    this.face = false;   // her picture is put there by the App's setup, not shipped here: her first letter until then
    cx.spawn(async (cx) => { this.face = await files.exists(`${slash(host.appHome())}/${FACE}`).catch(() => false); cx.notify(); });
    this.board = new Board(send);
    this.told = null; this.without = null; this.count = -1; this.named = 0;
    cx.timer.every(500, (cx) => {
      const s = state();
      // her program came, or came back after it ended: it knows nothing of before
      if (Boolean(s) !== this.here) { this.here = Boolean(s); this.told = null; if (s && natashaOpen()) send("open"); cx.notify(); }
      this.tell();
      if (this.leaving && Date.now() - this.leaving > 5000) { this.leaving = 0; cx.notify(); }
      this.follow(s, cx);
      this.board.tick(this.pad(s), s?.paper, cx);
      if (s?.phase === "thinking") cx.notify();   // its seconds
    });
  }

  // The talk keeps to its end: a line more, her words growing, the draft another or another size. Scrolled up, it stays where
  // you read, until you are at the end again or say something. (y smaller than half a second ago is you: what is added below
  // never moves it.)
  follow(s, cx) {
    const h = this.scroll, n = s ? s.turns.length + (s.draft ? 1 : 0) + (s.heard ? 1 : 0) : 0, me = `${s?.turns.filter((x) => x.me).length} ${lastMine(s)?.text}`, r = s?.result; let high = "";
    try {
      const y = h.offset().y, view = h.viewport_size().height, all = h.content_size().height, end = y + view >= all - 24;
      high = `${Math.round(view)} ${Math.round(all)}`;   // the board opened under the talk: less of it is seen, its end is kept in sight
      if (end) this.reading = false; else if (y < (this.y ?? 0) - 2) this.reading = true;
      this.y = y;
    } catch {}
    if (me !== this.mine) { this.mine = me; this.reading = false; }
    const sig = JSON.stringify([n, s?.turns.at(-1)?.text.length, s?.heard.length, s?.draft?.id, s?.draft?.rev, r?.state, s && BUSY.includes(s.phase), high]);
    if (sig === this.count) return;
    this.count = sig;
    if (!this.reading) try { h?.scroll_to_item(n + 1); } catch {}   // the line under it all (talk): words taller than the column would be shown from its top
    cx.notify();
  }

  // the board he writes on (pad.js); null: this App or her program has none, or not linked
  pad(s) { return s?.linked && s.pad && padHere() ? s.pad : null; }

  // what you look at, told when it changes; 不帶 holds until you look at something else
  tell() {
    if (natashaOpen() && Date.now() - this.named > 2000) { this.named = Date.now(); refreshWho(); }   // the cells' names, as the left column has them (each column its own table)
    const n = seeingNow(), key = lookKey(n);
    if (this.without && this.without !== key) this.without = null;
    this.now = n;
    const out = !n || n.root || this.without ? {} : { cell: n.cell, host: n.host, task: n.task }, sig = JSON.stringify(out);
    if (sig !== this.told && send("seeing", out)) this.told = sig;
  }

  say(cx) {
    const text = this.input.value().trim();
    if (!text) return this.input.focus();
    if ([...text].length > SAY_MAX) { this.long = [...text].length; return cx.notify(); }
    this.tell();   // what is in front now, not half a second ago
    const s = state(), b = this.board;
    if (send("say", b.goes(this.pad(s), s?.carry) ? { text, board: true } : { text })) { this.input.set_value(""); b.off = false; }   // not taken: the words stay
    cx.notify();
  }

  shut(cx) {
    send("close");
    if (find(layout(), NODES.natasha)) host.run("layout.toggle", { id: NODES.natasha });
    cx?.notify();
  }

  render() {
    const s = state(), t = theme(), z = fs(), S = sizes(z);
    if (this.role === "natasha-toggle") return this.toggle(t, s);
    const root = v_flex().id("kit-natasha").size_full().bg(t.surface).text_size(S.body).text_color(t.foreground);
    if (!s) return root.child(h_flex().p(S.pad).gap(12).items_center().child(div().flex_1().min_w(0).text_size(S.small).text_color(t.muted).child("這台還沒設定 Natasha"))
      .child(link(t, S, "kit-natasha-close", "收起", (cx) => this.shut(cx))));
    root.child(this.head(t, S, s));
    if (!s.linked) return root.child(this.linkCard(t, z, S, s));
    return root.child(this.talk(t, z, S, s)).child(this.foot(t, S, s));
  }

  toggle(t, s) {
    if (!s) return div();
    const node = find(layout(), NODES.natasha), on = Boolean(node && !node.hidden);
    return h_flex().size_full().pr(6).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("toggle-kit-natasha").h(26).px(8).flex_none().items_center().rounded(6).text_size(12)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => pressNatasha()).child("Natasha"));
  }

  head(t, S, s) {
    const n = this.now ?? null, small = (x) => div().text_size(S.meta).text_color(t.muted).child(x);
    const seen = !s.linked || !n ? null : n.root ? small("沒帶這一格")
      : this.without ? h_flex().gap(8).child(small("沒帶現在這頁")).child(link(t, S, "kit-natasha-with", "帶上", () => { this.without = null; this.tell(); }))
      : h_flex().gap(8).items_center().min_w(0).child(div().min_w(0).truncate().text_size(S.meta).text_color(t.muted).child(`正在看：${n.label}`))
        .child(link(t, S, "kit-natasha-without", "不帶", () => { this.without = lookKey(n); this.tell(); }));
    const face = !this.face ? avatar(t, 36, { name: "N" }) : image(FACE).size(36).flex_none().rounded(18);
    return h_flex().flex_none().px(S.pad).py(12).gap(12).items_center().child(face)
      .child(v_flex().flex_1().min_w(0).child(div().text_size(S.body).font_semibold().child("Natasha")).children([seen].filter(Boolean)))
      .children(s.linked ? [link(t, S, "kit-natasha-logout", this.leaving ? "真的登出？" : "登出", () => this.leave(), this.leaving ? t.ansi1 : t.dim)] : [])
      .child(link(t, S, "kit-natasha-close", "收起", (cx) => { this.leaving = 0; this.shut(cx); }));
  }

  // seldom wanted, and beside 收起: a double click isn't a yes, and a question nobody answered goes away (the timer)
  leave() {
    if (!this.leaving) { this.leaving = Date.now(); return; }
    if (Date.now() - this.leaving < 700) return;
    this.leaving = 0; send("logout");
  }

  linkCard(t, z, S, s) {
    return v_flex().px(S.pad).py(12).gap(12).items_start()
      .child(div().font_semibold().child("第一次用，先連結 Natasha"))
      .child(div().text_color(t.muted).line_height(1.5).child("連結後她看得到你正在看的那張任務，看不到格子裡的內容。"))
      .child(btn(t, z, "kit-natasha-link", "連結", { kind: "primary", on: () => send("link") }))
      .children([s.error, s.note].filter(Boolean).slice(0, 1).map((x) => div().text_size(S.small).text_color(s.error ? t.ansi1 : t.muted).line_height(1.5).child(x)));
  }

  talk(t, z, S, s) {
    const box = v_flex().id("kit-natasha-talk").flex_1().min_h(0).overflow_y_scroll().px(S.pad).gap(16).when(Boolean(this.scroll), (el) => el.track_scroll(this.scroll))
      .on_size_change((_size, cx) => this.follow(state(), cx));   // at once, not at the next half second
    box.child(div().flex_1());   // a short talk stands at the bottom, by the box
    const mine = (id, text, soft, board) => v_flex().id(id).flex_none().items_end().gap(4).child(div().max_w("85%").px(12).py(8).rounded(12).bg(t.raised)
      .line_height(1.5).text_color(soft ? t.muted : t.foreground).child(text))
      .when(Boolean(board), (el) => el.child(div().text_size(S.meta).text_color(t.dim).child("附手寫板")));
    // The draft is the last thing there, with its buttons, but never between what you just said and her answer to it: one from
    // before stays above what you said while she answers, and one that is settled stays there. A new version is at the end.
    const d = s.draft, key = d && JSON.stringify([d.id, d.rev]);
    if (this.seat?.key !== key) this.seat = { key, after: lastMine(s) };
    if (this.seat.after && !kept(this.seat.after)) this.seat.after = s.turns.findLast((x) => x.me && kept(x) && x.text === this.seat.after.text) ?? this.seat.after;
    const done = d && s.result?.draft === d.id && SETTLED.includes(s.result.state);
    const from = s.turns.findIndex((x) => x.id === this.seat.after?.id), up = d && (done || BUSY.includes(s.phase)) ? s.turns.find((x, i) => i > from && x.me)?.id ?? null : null;
    const put = () => box.child(this.draft(t, z, S, s, up));
    for (const x of s.turns) { if (up != null && x.id === up) put(); box.child(x.me ? mine(`kit-natasha-t-${x.id}`, x.text, false, x.board) : v_flex().id(`kit-natasha-t-${x.id}`).flex_none().gap(4)
      .child(div().line_height(1.5).child(x.text))
      .when(x.cut, (el) => el.child(div().text_size(S.meta).text_color(t.dim).child("你讓她停在這裡")))
      .when(Boolean(x.error), (el) => el.child(div().text_size(S.small).text_color(t.ansi1).child(x.error)))); }
    if (s.heard) box.child(mine("kit-natasha-heard", s.heard, true));
    if (d && up == null) put();
    return box.child(div().id("kit-natasha-end").flex_none().h(1));   // what follow() scrolls to
  }

  draft(t, z, S, s, up) {
    const d = s.draft, r = s.result && s.result.draft === d.id ? s.result : null, card = v_flex().id("kit-natasha-draft").flex_none().p(S.pad).gap(12).rounded(12).bg(t.raised);
    // what goes is the version on the screen; one that came under the pointer just now is read first (the scope's 16)
    const key = JSON.stringify([d.id, d.rev, up]); if (this.drew?.key !== key) this.drew = { key, at: Date.now() };
    const pick = (action) => () => (Date.now() - this.drew.at < 700 ? null : send(action, { draft: d.id, rev: d.rev }));
    if (r && SETTLED.includes(r.state)) {
      const [bold, small, label] = resultWords(r, d.to?.name);
      return card.child(h_flex().gap(12).items_center()
        .child(v_flex().flex_1().min_w(0).gap(2).child(div().font_semibold().child(bold)).children(small ? [div().text_size(S.small).text_color(t.muted).line_height(1.5).child(small)] : []))
        .when(Boolean(label) && r.task != null, (el) => el.child(div().id("kit-natasha-result").flex_none().cursor_pointer().text_color(t.accent)
          .on_mouse_down("left", stop).on_click(() => showTask(r.host, r.task)).child(label))));
    }
    const row = (label, text) => h_flex().gap(12).items_start().line_height(1.5).child(div().w(64).flex_none().text_size(S.small).text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(text.trim() ? t.foreground : t.working).child(text.trim() || "還沒談到"));
    const no = missing(d), [said, more, again] = r ? resultWords(r) : [];
    card.child(div().font_semibold().line_height(1.4).text_color(d.title.trim() ? t.foreground : t.working).child(d.title.trim() || "標題還沒談到"));
    for (const [k, label] of FIELDS) card.child(row(label, d[k]));
    card.child(row("派給", d.to?.name || d.to?.address || ""));
    if (r) card.child(div().text_size(S.small).text_color(t.working).line_height(1.5).child(`${said}，${more}`));
    if (no.length) card.child(div().text_size(S.small).text_color(t.muted).line_height(1.5).child(`還差${no.join("、")}，談到了才能按「${again ?? "要做"}」`));
    return card.child(h_flex().pt(4).gap(8).items_center()
      .children(no.length ? [] : [btn(t, z, "kit-natasha-do", again ?? "要做", { kind: "primary", on: pick("do") })])
      .children(r?.state === "unsure" ? [] : [btn(t, z, "kit-natasha-no", "先不要", { kind: "outline", on: pick("decline") })]));   // (it may be open already: 先不要 would say it isn't)
  }

  foot(t, S, s) {
    const m = micLine(s), p = this.pad(s), b = this.board;
    b.take(p);
    // her draft came, or another one: the board is put small until he takes it up again, so 要做 is there to be seen
    const d = s.draft && !(s.result?.draft === s.draft.id && SETTLED.includes(s.result.state)) ? String(s.draft.id) : null;
    const on = p && b.open, small = on && d !== null && this.wrote !== d;
    const away = p && !p.empty && (small || (!on && s.carry));
    return v_flex().flex_none().px(S.pad).pt(8).pb(S.pad).gap(8)
      .when(this.long > 0, (el) => el.child(div().id("kit-natasha-long").text_size(S.small).text_color(t.ansi1).child(`太長了，還沒送：一次最多 ${SAY_MAX} 字，現在 ${this.long} 字`)))
      .when(Boolean(s.error), (el) => el.child(h_flex().gap(8).items_center().text_size(S.small).child(div().flex_1().min_w(0).text_color(t.ansi1).child(s.error)).child(link(t, S, "kit-natasha-again", "再試一次", () => send("retry")))))
      .when(Boolean(s.note) && !s.error, (el) => el.child(div().text_size(S.small).text_color(t.muted).line_height(1.5).child(s.note)))
      .child(h_flex().h(20).gap(12).items_center().text_size(S.small).children(m.wave ? [wave(t, m.wave, s.level)] : [])
        .child(div().flex_1().min_w(0).truncate().child(m.text))
        .children(m.act ? [link(t, S, `kit-natasha-${m.act[1]}`, m.act[0], () => send(m.act[1], m.act[2]))] : []))
      .children(on && !small ? [b.view(t, S, p, s.carry)] : away ? [b.small(t, S, p, s.carry, (cx) => { this.wrote = d; if (!b.open) b.press(cx); })] : [])
      .child(h_flex().gap(8).items_center()
        .child(Input.new(this.input).flex_1().min_w(0).h(40).px(12).rounded(8).border_1().border_color(t.border).bg(t.background).text_size(S.body).text_color(t.foreground))
        .children(!p ? [] : [div().id("kit-natasha-pen").size(40).flex_none().flex().items_center().justify_center().rounded(8).cursor_pointer()
          .bg(on && !small ? t.selected : t.surface).text_color(on && !small ? t.foreground : t.muted).hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { if (small) this.wrote = d; else { b.press(cx); if (b.open) this.wrote = d; } cx.notify(); })
          .child(svg("mods/kit/icons/pen.svg").size(20))]));
  }

  async close() { if (this.role === "natasha") send("close"); }   // a mod loaded again or the window closed: the microphone too
}

// the button, a pane header's, a task's and the key kit.natasha: open her column (and listen), or put it away. In a narrow
// window the other panels beside the work area are put away first, so the terminal keeps its place; 收起 leaves them so.
const natashaOpen = () => { const n = find(layout(), NODES.natasha); return Boolean(n && !n.hidden); };
// from a pane's header: that pane is what she sees; pressed again there, she is put away. null: no such button
export function natashaPane(pane, focused) {
  if (!hasNatasha() || !find(layout(), NODES.natasha)) return null;
  const on = natashaOpen() && focused;
  return { on, click: () => { if (!focused) host.run("pane.focus", { pane }); if (on || !natashaOpen()) pressNatasha(); } };
}
// from a task's page: null while she is open already (she sees the page by herself), or without her
export const natashaTask = () => (hasNatasha() && find(layout(), NODES.natasha) && !natashaOpen() ? pressNatasha : null);
const KEEP = 470, LEAST = 320;
export function pressNatasha() {
  const tree = layout(), node = find(tree, NODES.natasha);
  if (!node || !state()) return;
  if (!node.hidden) { send("close"); host.run("layout.toggle", { id: NODES.natasha }); return; }
  let wide = Infinity;
  try { wide = window.viewport_size().width / (Number(host.settings().zoom) || 1); } catch {}   // (Herdr's global window; the layout's px are before zoom)
  const px = (n) => (n && !n.hidden ? n.size?.px ?? 0 : 0);
  const others = [NODES.repo, NODES.agents].filter((id) => px(find(tree, id)));
  const used = px(find(tree, "sidebar")) + others.reduce((a, id) => a + px(find(tree, id)), 0);
  if (wide - used - LEAST < KEEP) for (const id of others) host.run("layout.toggle", { id });
  host.run("layout.toggle", { id: NODES.natasha });
  const left = px(find(tree, "sidebar")) + (node.size?.px ?? 400);
  if (wide - left < KEEP) host.run("layout.resize", { id: NODES.natasha, px: LEAST });
  send("open");
}
