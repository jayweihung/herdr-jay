// The board over Natasha's box (#1300): draws the lines the App gives and sends what the pen did, nothing else. Which
// strokes there are, what an eraser takes, what goes back: her program's, in its memory only. The stroke under the pointer
// is drawn here until it is there.
// What the App gives, in the state's `pad`: { rev, undo, empty, full, got, w, h, draw }; draw (with w and h) only until it
// was told that rev is drawn here. What is sent: pad { w, have }, pad-stroke and pad-erase { w, n, pts: [[x, y, ms]] },
// pad-undo, pad-clear.
import * as host from "herdr";
import { View, div, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, stop } from "./common.js";

const num = (x) => (Number.isFinite(x) ? x : 0);
export const penWidth = (w) => Math.min(4, Math.max(2, w * 0.005));
// where the pointer is and how large a thing came out are in the window's px; what is drawn and laid out is before zoom
const zoomed = () => Number(host.settings()?.zoom) || 1;
const RUBBER = 24;   // across, as her program erases
const POINTS = 1800, RUBBED = 450;   // in one go: her program takes a little more

// checked as the rest of the state is: null when there is no board
export function padOf(j) {
  if (!j || typeof j !== "object" || typeof j.rev !== "string") return null;
  return { rev: j.rev, undo: j.undo === true, empty: j.empty !== false, full: j.full === true, got: num(j.got),
    draw: Array.isArray(j.draw) && j.w > 0 ? { w: j.w, h: num(j.h), items: j.draw.filter((x) => x && typeof x === "object") } : null };
}
// an App from before the board would say an error for each press: it says which ones it passes on
export const padHere = () => typeof host.natasha !== "function" || (typeof host.natashaActions === "function" && Boolean(host.natashaActions()?.includes?.("pad")));

// ---------- lines into Herdr's paths ----------
const MOST = 3000;   // Herdr draws nothing of a path with too many corners: so many points in one
const isDot = (pts) => pts.every(([x, y]) => Math.abs(x - pts[0][0]) < 0.5 && Math.abs(y - pts[0][1]) < 0.5);
// a round dot, of lines: where two filled ones of one path meet, Herdr leaves a hole
const dot = ([x, y], w) => [0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 4, dx = 0.462 * w * Math.cos(a), dy = 0.462 * w * Math.sin(a); return [[x - dx, y - dy], [x + dx, y + dy]]; });
const pack = (lines, width) => {
  const out = []; let b = null, n = 0;
  for (const pts of lines) {
    if (!b || n + pts.length > MOST) { if (b) out.push(b.build()); b = PathBuilder.stroke(width); n = 0; }
    b.add_polygon(pts, false); n += pts.length;
  }
  return b ? [...out, b.build()] : out;
};
// [[x, y], …] each, all of one width → paths; one that goes nowhere is a dot: a tap, and the ends of a stroke (flat in Herdr)
export const strokePaths = (lines, width) => [...pack(lines.filter((l) => !isDot(l)), width), ...pack(lines.filter(isDot).flatMap((l) => dot(l[0], width)), width * 0.765)];
// the App's lines, k times their size, kept to be drawn again: [{ path, her }] and her words [{ text, x, y, size, her }]
export function drawing(items, k = 1) {
  const at = (all) => (k === 1 ? all : all.map((pts) => pts.map(([x, y]) => [x * k, y * k])));
  return items.flatMap((x) => {
    const her = x.her === true;
    if (Array.isArray(x.line)) return strokePaths(at(x.line), Math.max(0.5, x.width * k)).map((path) => ({ path, her }));
    if (Array.isArray(x.fill)) { const b = PathBuilder.fill(); for (const pts of at(x.fill)) b.add_polygon(pts, true); return [{ path: b.build(), her }]; }
    return typeof x.text === "string" ? [{ text: x.text, x: num(x.x) * k, y: num(x.y) * k, size: num(x.size) * k, her }] : [];
  });
}
const put = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).size_full();
export const drawn = (t, all) => all.map((x) => (x.path ? put(x.path, x.her ? t.accent : t.foreground)
  : div().absolute().left(x.x).top(x.y - x.size).whitespace_nowrap().text_size(x.size).line_height(1.3).text_color(x.her ? t.accent : t.foreground).child(x.text)));

// ---------- the pen ----------
// Over the lines and as large, a view of its own: a move draws the one stroke again, not her column. p: { tool, send,
// got: the last stroke that is in the lines, wipe: another number and what waits is gone }
export class Sheet extends View {
  init(p) { this.wait = []; this.last = 0; this.p = p; }
  update(p) {
    this.wait = p.wipe !== this.p.wipe ? [] : this.wait.filter((x) => x.n > p.got);
    this.p = p;
  }
  at(e) {
    const { x, y } = e.local_position, tenth = (n, most) => Math.round((Math.min(most, Math.max(0, n)) / this.k) * 10) / 10;
    return [tenth(x, e.bounds.width), tenth(y, e.bounds.height), Date.now() - this.since];
  }
  down(e) {
    if (!e.local_position || !(e.bounds?.width > 0)) return;
    this.since = Date.now(); this.k = zoomed(); this.w = e.bounds.width / this.k; this.tool = this.p.tool; this.pts = [this.at(e)];
  }
  move(e) {
    if (!this.pts) return false;
    if (e.pressed_button !== "left") { this.up(); return true; }   // let go outside the window
    const p = this.at(e), l = this.pts.at(-1), rub = this.tool === "eraser";
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) < (rub ? 4 : 1)) return false;
    this.pts.push(p);
    if (this.pts.length >= (rub ? RUBBED : POINTS)) { this.up(); this.pts = [p]; }   // a very long one goes in pieces
    return true;
  }
  up() {
    const pts = this.pts, rub = this.tool === "eraser"; this.pts = null;
    if (!pts) return;
    const n = (this.last = Math.max(Date.now(), this.last + 1));   // (one clock for every window of hers)
    if (!this.p.send(rub ? "pad-erase" : "pad-stroke", { w: this.w, n, pts })) return;
    if (rub) this.wait = []; else this.wait.push({ n, pts });
  }
  render() {
    const t = theme(), el = div().id("kit-natasha-sheet").absolute().top(0).left(0).size_full()
      .on_mouse_down("left", (e, cx) => { stop(e, cx); this.down(e); cx.notify(); });
    const lines = this.wait.map((x) => x.pts), rub = this.pts && this.tool === "eraser";
    if (this.pts && !rub) lines.push(this.pts);
    if (rub) for (const path of strokePaths([this.pts], RUBBER)) el.child(put(path, t.selected));
    if (lines.length) for (const path of strokePaths(lines, penWidth(this.w))) el.child(put(path, t.foreground));
    if (!this.pts) return el;
    return el.on_window_mouse_move((e, cx) => { if (this.move(e)) cx.notify(); })
      .on_window_mouse_up("left", (_e, cx) => { this.up(); cx.notify(); });
  }
}

// ---------- the board in her column ----------
const HIGH = 280;
export class Board {
  constructor(send) { this.send = send; this.open = false; this.tool = "pen"; this.w = 0; this.wipe = 0; this.now = null; this.asked = null; }

  props() { return { tool: this.tool, got: this.got ?? 0, wipe: this.wipe, send: this.send }; }
  tell() { this.sheet?.set_props(this.props()); }

  // the state's board, at each draw and twice a second: the lines are kept as they come, and told they are here
  take(p) {
    if (!p) { this.now = null; this.asked = null; return; }
    if (!p.draw || this.now?.rev === p.rev) return;
    this.now = { rev: p.rev, w: p.draw.w, h: p.draw.h, items: p.draw.items, all: drawing(p.draw.items) };
    if (this.open && this.w > 0) this.ask(p);   // told at once: every look at the state goes through all of them until then
  }
  tick(p) {
    this.take(p);
    if (!p) { this.open = false; if (this.sheet) { this.sheet.release(); this.sheet = null; } return; }   // 登出, or her program ended
    if (p.got !== this.got) { this.got = p.got; this.tell(); }
    if (this.open && this.w > 0) this.ask(p);
  }
  // how wide it is and which lines are drawn here; again while the ones of now don't come
  ask(p) {
    const args = { w: this.w, have: this.now?.rev ?? null }, sig = JSON.stringify(args);
    if ((sig !== this.asked || (p && !p.draw && this.now?.rev !== p.rev)) && this.send("pad", args)) this.asked = sig;
  }
  press(cx, on = !this.open) {
    this.open = on;
    if (on && !this.sheet) this.sheet = cx.new(Sheet, this.props());
  }

  pick(tool) { this.tool = tool; this.tell(); }
  back(action) { this.send(action); this.wipe++; this.tell(); }

  view(t, S, p) {
    const tool = (id, icon, { on = false, off = false, click }) => div().id(`kit-natasha-pad-${id}`).size(44).flex_none().flex().items_center().justify_center()
      .border_b(2).border_color(on ? t.accent : t.background).text_color(on ? t.accent : off ? t.dim : t.muted)
      .on_mouse_down("left", stop)
      .when(!off, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click((_e, cx) => { click(); cx.notify(); }))
      .child(svg(`mods/kit/icons/${icon}.svg`).size(20));
    const h = Math.max(HIGH, this.now?.h ?? 0);
    return v_flex().flex_none().rounded(8).border_1().border_color(t.border).bg(t.background).overflow_hidden()
      .child(h_flex().h(44).flex_none().items_center().border_b(1).border_color(t.border)
        .child(tool("pen", "pen", { on: this.tool === "pen", click: () => this.pick("pen") }))
        .child(tool("eraser", "eraser", { on: this.tool === "eraser", click: () => this.pick("eraser") }))
        .child(div().flex_1())
        .child(tool("undo", "undo", { off: !p.undo, click: () => this.back("pad-undo") }))
        .child(tool("clear", "trash", { off: p.empty, click: () => this.back("pad-clear") })))
      .child(div().id("kit-natasha-pad").h(HIGH).flex_none().overflow_y_scroll()
        .child(div().id("kit-natasha-paper").relative().w_full().h(h).flex_none().overflow_hidden()
          .on_size_change((size, cx) => { const w = Math.round(size.width / zoomed()); if (w > 0 && w !== this.w) { this.w = w; this.ask(null); cx.notify(); } })
          .children(drawn(t, this.now?.all ?? []))
          .when(Boolean(this.sheet), (el) => el.child(this.sheet))))
      .child(div().px(12).py(6).text_size(S.meta).text_color(p.full ? t.ansi1 : t.dim)
        .child(p.full ? "寫滿了，那一筆沒寫上去，先清掉一些" : "只有你看得到，現在還不會帶給 Natasha"));
  }

  // while her draft waits: a line over the box, so 要做 keeps its place
  small(t, S, click) {
    const n = this.now, k = n ? Math.min(72 / n.w, 44 / Math.max(1, n.h - 140)) : 1;   // (h leaves room to go on writing)
    if (n && this.mini?.rev !== n.rev) this.mini = { rev: n.rev, all: drawing(n.items, k) };
    return h_flex().id("kit-natasha-pad-small").flex_none().p(6).gap(12).items_center().rounded(8).border_1().border_color(t.border).cursor_pointer()
      .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => { click(); cx.notify(); })
      .child(div().relative().w(72).h(44).flex_none().overflow_hidden().rounded(4).bg(t.background).children(drawn(t, this.mini?.all ?? [])))
      .child(div().text_size(S.small).text_color(t.muted).child("手寫板還在，按一下接著寫"));
  }
}
