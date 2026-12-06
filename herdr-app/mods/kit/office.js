// 辦公室 (kit api 1.31): this computer's supervisor, from anywhere in Herdr. Keys (keys.json) reach the kit copy that is
// the Agents button (main.js; one copy, so one dialog or window):
//   kit.office          ⌘K  a small dialog (role "office-say"): one line, Enter hands it to the supervisor (kit office say)
//   kit.office-window   ⌘⇧O shows or hides the 辦公室 window (role "office"): the 關係 tab's 任務 view (tasks.js) on its own
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, props, shared, nextCommand, openOverlay, closeOverlay } from "herdr";
import { AGENTS_MSG, fs, btn, waiting, apiState, apiAtLeast, checkApi, apiCard } from "./common.js";
import { sayOffice } from "./tasks.js";
import { Agents } from "./agents.js";

// the open dialog's and window's overlay ids (module code is shared by copies), so a key shows or hides them
const open = { say: null, win: null };
const toggle = (k, spec) => (open[k] ? closeOverlay(open[k]) : openOverlay(spec));
export function officeKeys(cx) {
  cx.spawn(async (cx) => {
    try {
      for (;;) {
        const c = await nextCommand();
        if (c === "office") toggle("say", { mod: "kit", props: { role: "office-say" }, kind: "dialog", width: 480, modal: false });
        if (c === "office-window") toggle("win", { mod: "kit", props: { role: "office" }, kind: "window", key: "kit-office", keep: true, width: 0.45, height: 0.8 });
        cx.notify();
      }
    } catch { /* this copy closed */ }
  });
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

// ⌘⇧O: the 任務 view in a window of its own (the Agents panel's, as Agents runs it: what the list loads, a card opened)
export class Office extends Agents {
  init(p, cx) {
    super.init(p, cx);
    this.tab = "rel"; this.view = "tasks";
    this.handOff = true;   // an agent dropped on a space while this waits too: the Agents button places it (place.js)
    this.overlay = props()?.overlay ?? null;
    open.win = this.overlay;
  }
  async close(cx) { if (open.win === this.overlay) open.win = null; await super.close(cx); }

  render() {
    const t = theme(), z = fs(), msg = shared(AGENTS_MSG);
    return v_flex().id("kit-office-root").size_full().bg(t.surface).text_size(z).text_color(t.foreground)
      .child(h_flex().flex_none().px(10).py(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().child("辦公室"))
        .when(Boolean(this.overlay), (el) => el.child(btn(t, z, "kit-office-close", "✕", { small: true, on: () => closeOverlay(this.overlay) }))))
      .when(msg?.label === "任務", (el) => el.child(this.message(t, z, msg)))
      .child(v_flex().id("kit-office-body").flex_1().min_h(0).overflow_y_scrollbar().child(this.tasksBody(t, z, Date.now())));
  }
}
