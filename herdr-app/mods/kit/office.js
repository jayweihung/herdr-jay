// 辦公室 (kit api 1.31): this computer's supervisor, from anywhere in Herdr. Keys (keys.json) reach every shown kit copy;
// the one that is the Agents button acts (main.js; one copy, so one dialog or one switch):
//   kit.office          ⌘K  a small dialog (role "office-say"): one line, Enter hands it to the supervisor (kit office say)
//   kit.office-window   ⌘⇧O 格子 <-> 辦公室, as the tab-bar switch (role "office-toggle") does
// 辦公室 is a layout of its own ("office"), in the same window: the grid layout shown when you switch, with the block that
// shows the terminals (its `tab` block) given to the office view (role "office"): the 關係 tab's 任務 view (tasks.js), each
// task's questions answered on its row, the task picked open on the right. Made again at each switch, so its sidebar and
// top bar are the grid's (Mac or Windows, jay's or anyone's); 格子 goes back to the layout it came from.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, props, shared, setShared, nextCommand, openOverlay, closeOverlay } from "herdr";
import { AGENTS_MSG, fs, btn, waiting, stop, apiState, apiAtLeast, checkApi, apiCard } from "./common.js";
import { sayOffice, cardView, OFFICE, OPEN, toOffice, toGrid, switchOffice } from "./tasks.js";
import { machinesData, pendingRows, taskRows } from "./machines.js";
import { Agents } from "./agents.js";

// the open dialog's overlay id (module code is shared by copies), so ⌘K shows or hides it
const open = { say: null };
export function officeKeys(cx) {
  cx.spawn(async (cx) => {
    for (;;) {
      let c;
      try { c = await nextCommand(); } catch { return; }   // this copy closed
      try {
        if (c === "office") open.say ? closeOverlay(open.say) : openOverlay({ mod: "kit", props: { role: "office-say" }, kind: "dialog", width: 480, modal: false });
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
    checkApi(null, cx);
  }
  async close() { if (open.say === this.overlay) open.say = null; }

  send(cx) {
    const text = this.input.value().trim();
    if (!text || this.sending) return;
    this.sending = true; this.msg = null;
    cx.spawn(async (cx) => {
      const r = await sayOffice(text).catch((e) => ({ ok: false, kept: false, text: `沒送出：${e?.message ?? e}` }));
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
      .child(h_flex().items_center().child(div().flex_1().font_semibold().child("交給主管")).child(div().text_size(z - 2).text_color(t.dim).child("Esc")));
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

// 辦公室's main area (the office layout's, toOffice): the 任務 list on the left, its rows answering their questions; the
// task picked open on the right (the one open last time, or the one the switch came with)
export class Office extends Agents {
  init(p, cx) {
    super.init(p, cx);
    this.tab = "rel"; this.view = "tasks";
    this.handOff = true;   // an agent dropped on a space while this waits too: the Agents button places it (place.js)
    const o = shared(OPEN), x = o && (taskRows(machinesData()?.rows) ?? []).find((y) => y.host === o.host && y.id === o.id);
    if (x) super.toggleTask(x, cx);
  }
  toggleTask(x, cx) {
    super.toggleTask(x, cx);
    setShared(OPEN, this.taskOpen ? { host: x.host, id: x.id } : null);
  }

  render() {
    const t = theme(), z = fs(), msg = shared(AGENTS_MSG), now = Date.now();
    const x = this.taskOpen ? (taskRows(machinesData()?.rows) ?? []).find((y) => y.key === this.taskOpen) ?? this.taskOpenTask : null;
    return v_flex().id("kit-office-root").size_full().bg(t.surface).text_size(z).text_color(t.foreground)
      .child(h_flex().flex_none().px(10).py(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().child("辦公室")))
      .when(["任務", "回答"].includes(msg?.label), (el) => el.child(this.message(t, z, msg)))
      .child(h_flex().flex_1().min_h(0).items_start()
        .child(v_flex().id("kit-office-body").flex_1().h_full().min_w(0).overflow_y_scrollbar().child(this.tasksBody(t, z, now, true)))
        .when(Boolean(x), (el) => el.child(v_flex().flex_1().h_full().min_w(0).border_l(1).border_color(t.border)
          .child(h_flex().flex_none().px(10).py(6).gap(6).items_center()
            .child(div().flex_none().text_color(t.dim).child(`#${x.id}`))
            .child(div().flex_1().min_w(0).truncate().font_semibold().child(x.title || "（沒有標題）"))
            .child(btn(t, z, "kit-office-card-close", "關掉", { tiny: true, on: (cx) => this.toggleTask(x, cx) })))
          .child(div().id("kit-office-card").flex_1().min_h(0).overflow_y_scrollbar()
            .child(cardView(t, z, x, this.taskShown?.key === x.key ? this.taskShown : { loading: true }, this.taskInput(), (y, cx) => this.sayTask(y, cx), now))))));
  }
}
