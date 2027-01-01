// kit mod 1.119 (#295 整套畫面重審: 「每種東西只有一種長相」): the 辦公室's pieces, one look each, used by every page (等你,
// 任務, a channel, a role), 帶我走 and the task card. Only these choose colors; a page passes a meaning, never a color
// (tests/kit: the color scan reads office.js, tasks.js and this file).
// The five meanings (the spec's §2): 等你 the accent (orange): this one wants you; 出錯／卡住 red; 在做 yellow, turning;
// 在等 a grey hollow ring beside 「在等：<plain words>」, a thin time bar only with an ETA;
// 做完 green. A channel has its own color, only in front of its name. The rest is greyscale: the text, muted, dim, lines
// and the theme's surfaces.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import * as base from "gpui-base";
import { stop, mono, spin, sizes, chip, skeleton, btn, markEl, copyOnRight, textBlock } from "./common.js";
import { agoText } from "./machines.js";

// ---------- colors ----------
export const toneColor = (t, tone) => ({ you: t.accent, bad: t.ansi1, stuck: t.ansi1, doing: t.working, done: t.done }[tone] ?? t.muted);
// a channel's color (kit mod 1.117, the one source: the phone copies these two sets and this hash, CHANGES.md 1.117): its
// name without a leading #, h*31 + code point, mod 6; six cool hues apart from the state colors, light and dark
export const CHAN_HUES = { light: ["#3a64a6", "#6f4aab", "#23807d", "#a63e73", "#4453b8", "#2876a8"], dark: ["#4c7cc4", "#8a63c8", "#2f9e9b", "#c4558f", "#5b6bd6", "#3894c9"] };
export const chanHue = (name) => [...String(name ?? "").replace(/^#/, "")].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 0) % 6;
// light or dark, by the page's own background (kit mod 1.248: theme() says no is_dark, so a light Herdr got the dark hues)
const isLight = (t) => { const m = /^#(..)(..)(..)/.exec(String(t.background ?? "")), [r, g, b] = m ? m.slice(1).map((x) => parseInt(x, 16)) : [0, 0, 0]; return r * 0.3 + g * 0.6 + b * 0.1 > 140; };
export const chanColor = (t, name) => CHAN_HUES[isLight(t) ? "light" : "dark"][chanHue(name)];
export const chanDot = (t, id, name) => div().id(id).size(8).flex_none().rounded(4).bg(chanColor(t, name));
// a state's mark: you an accent dot, bad a red dot, stuck a red 「!」 (still), doing a yellow spinner, wait a grey ring,
// done a green dot; idle (nobody started) a grey dot. Only the spinner moves: a loop on the ring drew the whole page again
// 30 times a second, and with many cells at work some row always waits (#891)
export function statusMark(t, tone, size = 8) {
  if (tone === "doing") return spin(size + 2, t.working);
  if (tone === "stuck") return div().w(size).flex_none().flex().justify_center().font_bold().text_size(size + 4).text_color(t.ansi1).child("!");
  if (tone === "wait") return div().size(size).flex_none().rounded(size / 2).border_1().border_color(t.muted);
  return div().size(size).flex_none().rounded(size / 2).bg(tone === "idle" ? t.dim : toneColor(t, tone));
}

// ---------- 頁首, 篩選, 返回 ----------
// one line: the page's name (headTitle, or a back link, or ● # herdr), then on the right the page's filters, what it
// offers, 「剛剛更新」 in dim (headNote), and at most one solid button (primary). (Its parts are made by the caller in
// this order, so they read in it everywhere.)
export const headTitle = (t, S, text) => div().flex_none().max_w(360).truncate().text_size(S.body).font_semibold().child(text);
export const headNote = (t, S, text) => div().flex_none().text_size(S.meta).text_color(t.dim).child(text);
export function pageHead(t, S, id, { title = null, chips = null, right = null, note = null, primary = null } = {}) {
  return h_flex().id(id).flex_none().min_h(42).pl(14).pr(8).py(6).gap(8).items_center().flex_wrap().border_b(1).border_color(t.border)
    .child(title ?? div()).child(div().flex_1())
    .children([chips].flat().filter(Boolean))
    .when(Boolean(right), (el) => el.child(right))
    .when(Boolean(note), (el) => el.child(note))
    .when(Boolean(primary), (el) => el.child(primary));
}
// one row of pills, the picked one filled: [{ id, label, n, on, dot, click }] (false / null: left out)
export function filterChips(t, S, id, list) {
  return h_flex().id(id).flex_none().flex_wrap().gap(6).items_center().children(list.filter(Boolean).map((c) => chip(t, S, c.id, c.label, c)));
}
// the same, in a page's head beside segChips and menuChip: words on the page, a plate under the pointer and the picked one;
// a list, so that each goes to the next line on its own in a narrow page (pageHead's chips)
export const headChips = (t, S, list) => list.filter(Boolean).map((c) => ghost(t, S, c.id, c, (cx) => c.click(cx)));
const ghost = (t, S, id, { label, n = null, on = false, dot = null }, click = null) => h_flex().id(id).flex_none().h(30).px(10).gap(6).items_center().rounded(8).cursor_pointer()
  .text_size(S.small).font_medium().text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected)).hover((st) => st.bg(on ? t.selected : t.hover).text_color(t.foreground))
  .when(Boolean(click), (el) => el.on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
  .when(Boolean(dot), (el) => el.child(div().size(8).flex_none().rounded(4).bg(dot)))
  .child(label).when(n != null, (el) => el.child(div().font_family(mono()).text_size(S.meta).font_normal().text_color(t.dim).child(String(n))));
// ---------- gpui-kit's own parts (kit mod 1.248, #1188 站長: 「看 herdr 有沒有善用到，我感覺我的很普普」) ----------
// what floats (a menu, a card over a face) is a raised surface with a shadow; what changes place slides there, moved by
// Herdr itself (no timer of ours). A Herdr without them (before 0.1.19): the same thing still, as before
const part = (name) => (typeof base[name]?.new === "function" ? base[name] : null);
export const canMenu = () => Boolean(part("Popover"));
const slide = (el, props, ms = 200) => (typeof el.transition === "function" ? props.reduce((e, p) => e.transition(p, { duration: ms, easing: "ease-out" }), el) : el);
const lift = (el, how = "shadow_sm") => (typeof el[how] === "function" ? el[how]() : el);
const floating = (t, el) => lift(el.rounded(10).border_1().border_color(t.border).bg(t.popover), "shadow_lg");
// about how wide words are drawn: a Chinese character is as wide as its size, a letter or digit 0.6 of it (the segments'
// widths are ours, so the picked one's plate knows where to slide without asking Herdr after each layout)
const wordsW = (s, z) => [...String(s ?? "")].reduce((w, c) => w + (c.codePointAt(0) > 0x2e7f ? z : z * 0.62), 0);
// #731: one choice of a few (全部｜題目｜回你, 跟你有關｜全部): segments in one quiet track, the picked one a raised plate that
// slides to the next pick; the same { id, label, n, on, click } as filterChips (dot: a small one after it, something changed there)
// fit: how wide the page leaves it; wider than that, its counts go (a page 180 wide cut 全部 off, kit mod 1.251)
export function segChips(t, S, id, list, fit = 0) {
  const all = list.filter(Boolean), on = all.findIndex((c) => c.on);
  const wide = (l) => l.map((c) => Math.ceil(wordsW(c.label, S.small) + (c.n != null ? 6 + wordsW(c.n, S.meta) : 0)) + (c.dot ? 12 : 0) + 24);
  const l = fit > 0 && wide(all).reduce((a, w) => a + w, 6) > fit ? all.map((c) => ({ ...c, n: null })) : all, ws = wide(l);
  const at = ws.slice(0, Math.max(0, on)).reduce((a, w) => a + w, 3);
  return h_flex().id(id).relative().flex_none().h(30).p(3).items_center().rounded(8).bg(t.raised)
    .when(on >= 0, (el) => el.child(slide(lift(div().id(`${id}-plate`).absolute().top(3).left(at).w(ws[on]).h(24).rounded(6).bg(isLight(t) ? t.popover : t.selected)), ["left", "width"])))
    .children(l.map((c, i) => h_flex().id(c.id).flex_none().w(ws[i]).h(24).gap(6).items_center().justify_center().rounded(6).cursor_pointer()
      .text_size(S.small).font_medium().text_color(c.on ? t.foreground : t.muted)
      .hover((st) => st.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => c.click(cx))
      .child(c.label).when(c.n != null, (el) => el.child(div().font_family(mono()).text_size(S.meta).font_normal().text_color(c.on ? t.muted : t.dim).child(String(c.n)))).when(Boolean(c.dot), (el) => el.child(div().size(6).flex_none().rounded(3).bg(c.dot)))));
}
// a pill that opens a menu under it (頻道 ▾): items as filterChips' ({ id, label, n, on, dot, click }); a press outside or
// Esc closes it (Herdr's Popover); ↑↓ and Enter with keys (a focus handle), at: the item they are on. change(open, cx);
// maxH: as tall as the page leaves it, the rest scrolls; scroll: a ScrollHandle, so ↑↓ bring the item they are on into view. No Popover in this Herdr: canMenu() is false, use filterChips
export function menuChip(t, S, id, { label, on = false, dot = null, open = false, items = [], change, keys = null, at = -1, move = null, maxH = 360, scroll = null }) {
  const l = items.filter(Boolean);
  const key = (e, cx) => {
    const i = e.key === "down" ? Math.min(l.length - 1, at + 1) : e.key === "up" ? Math.max(0, at - 1) : null;
    if (i != null) { cx.stop_propagation(); try { scroll?.scroll_to_item(i); } catch {} move?.(i, cx); } else if (e.key === "enter" && l[at]) { cx.stop_propagation(); l[at].click(cx); }
  };
  const menu = () => floating(t, v_flex().id(`${id}-menu`).w(216).max_h(maxH).p(4).overflow_y_scroll())
    .when(Boolean(scroll), (el) => el.track_scroll(scroll)).when(Boolean(keys), (el) => el.track_focus(keys).on_key_down(key))
    .children(l.map((c, i) => h_flex().id(c.id).flex_none().h(30).px(8).gap(8).items_center().rounded(6).cursor_pointer().text_size(S.small)
      .text_color(t.foreground).when(c.on, (el) => el.font_semibold()).when(i === at, (el) => el.bg(t.hover)).hover((st) => st.bg(t.hover))
      .on_mouse_down("left", stop).on_click((_e, cx) => c.click(cx))
      .child(h_flex().w(8).flex_none().justify_center().child(c.dot ? div().size(8).rounded(4).bg(c.dot) : div()))
      .child(div().flex_1().min_w(0).truncate().child(c.label))
      .child(div().w(12).flex_none().text_color(t.accent).child(c.on ? "✓" : ""))
      .when(c.n != null, (el) => el.child(div().min_w(20).flex_none().flex().justify_end().font_family(mono()).text_size(S.meta).font_normal().text_color(t.dim).child(String(c.n))))));
  const face = ghost(t, S, id, { label, on: on || open, dot }).child(div().text_size(S.meta).text_color(t.dim).child("▾"));
  const pop = part("Popover").new(`${id}-pop`).trigger(face).open(open).on_open_change((o, cx) => change(o, cx));
  return (keys ? pop.track_focus(keys) : pop).when(open, (el) => el.content(div().pt(4).child(menu())));
}
// a face that says who it is when the pointer rests on it: card() is the floating card's inside, made only for the face
// the pointer is on (want: it is this one; over: tell the page it came), so a list of faces costs what it did. A click goes
// where the row's name goes: nothing here is reached by the pointer resting alone. up: it opens over the face, not under
// it: near the window's foot Herdr moved it up onto the face, and the face could not be pressed (kit mod 1.251)
export const CARD_H = 280;   // about the tallest cellCard
export const cardUp = (zoom = 1) => { try { const y = window.mouse_position().y, h = window.viewport_size().height; return h - y < CARD_H * zoom && y > h - y; } catch { return false; } };
export function faceCard(t, id, face, { want = false, up = false, over, card, go = null }) {
  const HC = part("HoverCard"), el = div().id(`${id}-face`).flex_none()
    .when(Boolean(go), (e) => e.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => go(cx))).child(face);
  if (!HC || typeof el.on_hover !== "function") return el;
  return HC.new(id).open_delay(350).close_delay(200).anchor(up ? "bottom_left" : "top_left").trigger(el.on_hover((h, cx) => { if (h) over(cx); }))
    .content(want ? (up ? div().pb(6) : div().pt(6)).child(floating(t, v_flex().id(`${id}-card`).w(288).p(12).gap(8)).child(card())) : div());
}
// done of all: a thin bar that slides on, then n/m in one column (tabular); red: stuck at a step
export function progress(t, S, id, done, all, { red = null, w = 64, countWidth = 36 } = {}) {
  return h_flex().id(id).flex_none().gap(8).items_center()
    .child(div().w(w).h(4).flex_none().rounded(2).overflow_hidden().bg(t.selected)
      .child(slide(div().id(`${id}-bar`).h_full().rounded(2).bg(red ? t.ansi1 : done >= all ? t.done : t.muted).w(all ? Math.round((done / all) * w) : 0), ["width"], 280)))
    .child(div().min_w(countWidth).flex_none().flex().justify_end().font_family(mono()).text_size(S.meta).text_color(red ? t.ansi1 : t.muted).child(`${done}/${all}`));
}
// 「‹ <the page before>」 at the top left; a click goes back there (where it was scrolled: the page keeps its place)
export const backLink = (t, S, id, label, click, tip = null) => h_flex().id(id).flex_none().min_w(0).max_w(480).cursor_pointer().text_size(S.body).font_semibold()
  .text_color(t.muted).hover((s) => s.text_color(t.foreground)).when(Boolean(tip), (el) => el.tooltip(tip))
  .on_mouse_down("left", stop).on_click((_e, cx) => click(cx)).child(div().min_w(0).truncate().child(`‹ ${label}`));

// ---------- 讀取中, 空的, 連不上 ----------
export const loadingState = (t, n = 6) => skeleton(t, n);
// link: { id, text, click }: one muted line under it to press (沒有要你做的了 ✓ → how the tasks are ›)
export const emptyState = (t, S, id, text, link = null) => v_flex().id(id).flex_none().px(14).py(24).gap(8).items_center()
  .child(div().text_size(S.body).text_color(t.muted).child(text))
  .when(Boolean(link), (el) => el.child(div().id(link.id).text_size(S.small).text_color(t.muted).cursor_pointer().hover((st) => st.text_color(t.foreground))
    .on_mouse_down("left", stop).on_click((_e, cx) => link.click(cx)).child(link.text)));
export const failState = (t, S, id, why, again, againId = `${id}-again`) => v_flex().id(id).px(14).py(16).gap(8)
  .child(h_flex().gap(8).items_center().text_size(S.body).text_color(t.ansi1).child(markEl(t, "bad")).child(div().flex_1().min_w(0).child(why)))
  .child(h_flex().child(btn(t, S.small, againId, "重試", { small: true, kind: "outline", on: again })));

// ---------- 流程點 ----------
// a card's acts as small dots on one line (#240's steps): done green, at work turning, waiting a grey ring, on you
// the accent; red: the step it is stuck at (a ring round it); then 第 N 步卡住 · done/all 做完
export function stepDots(t, S, id, steps, red = null) {
  const done = steps.filter((s) => s.tone === "done").length;
  // kit mod 1.203 (#876): past 12 steps the dots ran across the row (49 of 50); a thin bar, done of all, and the count
  if (steps.length > 12) return h_flex().flex_none().gap(8).items_center().child(progress(t, S, id, done, steps.length, { red, w: 96 }))
    .when(Boolean(red), (el) => el.child(div().flex_none().text_size(S.meta).text_color(t.ansi1).child(`第 ${red} 步卡住`)));
  return h_flex().id(id).flex_none().gap(3).items_center()
    .children(steps.map((s) => {
      if (s.k === red) return div().size(10).flex_none().rounded(5).bg(t.ansi1).border_2().border_color(t.border);
      if (s.live || s.tone === "ci") return spin(8, t.working);
      if (["wait", "idle", "stale"].includes(s.tone)) return statusMark(t, "wait", 8);
      return statusMark(t, s.tone === "doing" ? "idle" : s.tone, 8);
    }))
    .child(div().pl(4).flex_none().text_size(S.meta).text_color(red ? t.ansi1 : t.muted).child(`${red ? `第 ${red} 步卡住 · ` : ""}${done}/${steps.length} 做完`));
}
// where a card stands (machines.js whereOf: { tone, text, since, due }) as one line: its mark and its words (卡住 red, the
// rest muted); 在等 with an ETA: a thin bar under it, waited so far of the time it should take
// bare: its words only (a row whose mark says it already)
export function whereLine(t, S, id, w, now = Date.now(), bare = false) {
  if (!w) return null;
  const line = h_flex().id(id).min_w(0).gap(6).items_center().when(!bare, (el) => el.child(statusMark(t, w.tone)))
    .child(div().min_w(0).truncate().text_size(S.small).text_color(w.tone === "stuck" ? t.ansi1 : w.tone === "you" && !bare ? t.foreground : t.muted).child(w.text));
  if (w.tone !== "wait" || !(w.since && w.due > w.since)) return line;
  const pct = Math.max(0, Math.min(100, Math.round(((now - w.since) / (w.due - w.since)) * 100)));
  return v_flex().min_w(0).gap(3).child(line)
    .child(div().id(`${id}-eta`).ml(bare ? 0 : 14).h(2).max_w(160).rounded(1).bg(t.border).child(div().h_full().rounded(1).bg(t.muted).w(`${pct}%`)));
}

// ---------- 一列 (kit mod 1.203, #876, jay 12/22 「上面跟下面的排列根本不一致」「你可以整體看嗎」「任務也是 整體看」) ----------
// every row on 等你 and 任務 (a question, a task, a 回你, a red CI, a cell's questions folded) in one shape, as an
// inbox: its state's dot (8 wide, on the first line), who (28; blank when nobody, so the words always start on one line),
// then lead (#N ● #頻道 · 誰, leadLine, the time on its right), the main words, a dim line, and what it needs under them.
// click: the row opens it; press: a mouse down (a question: the keyboard goes there, its buttons keep their click)
export function itemRow(t, S, id, { mark = null, face = null, lead = null, main = null, sub = null, body = [], on = false, click = null, press = null, fresh = false }) {
  // kit mod 1.248 (#1188): no line between rows; each a rounded one, lit under the pointer, its words where they were
  return h_flex().id(id).flex_none().items_start().gap(12).mx(6).my(1).pl(6).pr(10).py(10).rounded(8)
    .when(fresh, (el) => el.relative().child(div().absolute().left(0).top(12).bottom(12).w(3).rounded(2).bg(t.accent)))   // #731 剛來的
    .when(on, (el) => el.bg(t.selected))
    .when(Boolean(click), (el) => el.cursor_pointer().hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
    .when(Boolean(press), (el) => el.hover((st) => st.bg(on ? t.selected : t.hover)).on_mouse_down("left", press))
    .child(h_flex().w(8).h(S.small + 6).flex_none().items_center().justify_center().child(mark ?? div()))
    .child(face ?? div().size(S.avatar).flex_none())
    .child(v_flex().flex_1().min_w(0).gap(4)
      .when(Boolean(lead), (el) => el.child(lead))
      .when(Boolean(main), (el) => el.child(main))
      .when(Boolean(sub), (el) => el.child(typeof sub === "string" ? div().min_w(0).truncate().text_size(S.small).text_color(t.dim).child(sub) : sub))
      .children(body.filter(Boolean)));
}
// a task in a list: its state's dot, who has it, #N ● #頻道 · 誰 · 多久前, then its title with where it stands in plain
// words (whereLine) and how far (progress) at the line's end, in columns; narrow, or a question's card name (sub): that on
// a line of its own under it. who: { text, live (at it now), tip, go (a click goes to that cell) }
export function taskRow(t, S, id, { num, title, ch = null, at = null, now = Date.now(), steps = [], more = 0, red = null, where = null, who = null, face = null, on = false, click = null, dim = false, narrow = false }) {
  const when = at ? (now - at < 2 * 60000 ? "剛剛" : agoText(at, now)) : null, done = steps.filter((s) => s.tone === "done").length + more;   // more: done ones left out of the steps
  // Reserve space for 9999/9999 across wide rows. Longer counts can still grow.
  const countWidth = narrow ? 36 : 6 * S.meta;
  const far = () => steps.length ? progress(t, S, `${id}-steps`, done, steps.length + more, { red, countWidth })
    : div().id(`${id}-steps`).w(64 + 8 + countWidth).flex_none();
  const alone = where?.tone === "you" && where.text === "等你" && !red;   // its group's name says it already
  const under = Boolean(where) && !alone && (narrow || where.tone === "you"), side = Boolean(where) && !alone && !under;
  const says = () => h_flex().min_w(0).gap(8).items_center().when(Boolean(red), (el) => el.child(div().flex_none().text_size(S.small).text_color(t.ansi1).child(`第 ${red} 步卡住`)))
    .child(div().min_w(0).child(whereLine(t, S, `${id}-where`, where, now, true)));
  return itemRow(t, S, id, { mark: statusMark(t, where?.tone ?? "idle"), face, on, click,
    lead: leadLine(t, S, `${id}-lead`, { task: num, ch, who: who?.text ?? null, whoLive: who?.live, whoTip: who?.tip, whoGo: who?.go, whoId: who?.id, right: when }),
    main: h_flex().min_w(0).gap(16).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(S.name).font_medium().text_color(dim ? t.dim : t.foreground).child(title || "（沒有標題）"))
      .when(side, (el) => el.child(div().max_w(300).min_w(0).child(says())))
      .when(!narrow, (el) => el.child(far())),
    sub: under || (narrow && steps.length) ? h_flex().min_w(0).gap(8).items_center()
      .when(narrow && steps.length > 0, (el) => el.child(far()))
      .when(under, (el) => el.child(div().flex_1().min_w(0).child(says()))) : null });
}

// ---------- 題目 ----------
// its words and the dim line under them, made first (questionHead) so the card reads in order; text, meta: strings or
// elements; big: 帶我走's
// metaEl: a function that makes the dim line as an element (帶我走's: its task is a link), called after the words
// id: makes the words selectable (kit mod 1.202, jay 12/22: drag over them and copy, as on a desktop)
// kit mod 1.202 (jay 12/22 「#任務 #channel agent name 在第一列」「題目在第二列」「標題在另一列」): lead (or leadEl) on top,
// #N #頻道 · 誰問, a size smaller but bright; the question; then meta (or metaEl), dim: the card's title, what it wants,
// where, how long
// kit mod 1.203 (#876): who asked is on the card's left (itemRow), so the words carry no mark and no indent
export function questionHead(t, S, { id = null, text, lead = null, leadEl = null, meta = null, metaEl = null, big = false, blocking = false, go = null }) {
  const top = leadEl ? leadEl() : lead ? copyOnRight(div().truncate().text_size(S.small).font_semibold().text_color(t.foreground).child(lead), lead) : null;
  return v_flex().min_w(0).gap(4)
    .when(blocking, (el) => el.child(h_flex().gap(6).items_center().text_size(S.small).text_color(t.ansi1).child(statusMark(t, "stuck")).child("擋住上線：先做這件")))
    .when(Boolean(top), (el) => el.child(div().min_w(0).child(top)))
    .child(copyOnRight(div().min_w(0).text_size(big ? S.title : S.body).font_semibold().line_height(1.4).child(
      // go (kit mod 1.307, #253): the words open its card, as #N above them does; without one they can be selected
      go ? div().id(`${id}-words`).cursor_pointer().hover((st) => st.underline()).tooltip("打開這個任務").on_mouse_down("left", stop).on_click((_e, cx) => go(cx)).child(text)
      : id && typeof text === "string" ? textBlock(`${id}-words`, text, true) : text), text))   // 1.172: right-click copies it (jay 12/18)
    .when(Boolean(metaEl || meta), (el) => el.child(div().min_w(0)   // made here, in the order it is drawn
      .child(metaEl ? metaEl() : copyOnRight(div().truncate().text_size(S.small).text_color(t.dim).child(meta), meta))));
}
// kit mod 1.202 (jay 12/22 「#任務 #channel agent name 在第一列」「沒有顏色嗎」): a question's first line: #N in the accent
// (go: a click opens its card), #頻道 in its channel's colour after its dot, who asked; strings: right-click copies the line
// kit mod 1.203 (#876): the first line of every row (itemRow); right: the time (mono, dim) or an element, at the line's
// end; who as a link (whoGo: a click goes to that cell; whoLive: at it now) on a task's row. Too narrow for all of it: the
// name shortens (…) down to a few letters, then the time goes to the next line's right end
export function leadLine(t, S, id, { task = null, ch = null, who = null, go = null, right = null, whoGo = null, whoTip = null, whoLive = true, whoId = null }) {
  const words = [[task != null ? `#${task}` : null, ch ? `#${ch}` : null].filter(Boolean).join(" "), who].filter(Boolean).join(" · ");
  return copyOnRight(h_flex().id(id).min_w(0).gap(6).items_center().flex_wrap().text_size(S.small).font_semibold(), words)
    .when(task != null, (el) => el.child(div().id(`${id}-task`).flex_none().font_family(mono()).text_color(t.accent)
      .when(Boolean(go), (e2) => e2.cursor_pointer().hover((st) => st.underline()).tooltip("打開這個任務").on_mouse_down("left", stop).on_click((_e, cx) => go(cx)))
      .child(`#${task}`)))
    .when(Boolean(ch), (el) => el.child(h_flex().flex_none().gap(4).items_center().child(chanDot(t, `${id}-dot`, ch)).child(div().text_color(chanColor(t, ch)).child(`#${ch}`))))
    .when(Boolean(who), (el) => el.child(h_flex().flex_1().min_w(S.small * 3).gap(6).when(task != null || Boolean(ch), (e2) => e2.child(div().flex_none().text_color(t.dim).child("·")))
      .child(div().id(whoId ?? `${id}-who`).min_w(0).truncate().text_color(whoLive === false ? t.muted : t.foreground)
        .when(Boolean(whoGo), (e2) => e2.cursor_pointer().hover((st) => st.underline()).tooltip(whoTip ?? "").on_mouse_down("left", stop).on_click((_e, cx) => whoGo(cx)))
        .child(who))))
    .when(right != null, (el) => el.child(div().flex_none().ml_auto().font_normal().text_size(S.meta).text_color(t.dim).child(typeof right === "function" ? right() : right)));
}
// one kind of question card everywhere (等你, 帶我走, a role, the task card): the question bold; one dim line 「#283 卡名 ·
// 誰問 · 4 天前」; what it needs (steps, a page, 按了之後); the answers in a row (the recommended one solid, the rest
// outlined, 你自己決定 as words) with 自己打… folded at the end (typed). big: 帶我走's; picked: the keyboard is on it
// fresh (#731): just came (剛來的): a 3px accent bar down its left edge
export function questionCard(t, S, id, { head, body = [], buttons = null, typed = null, hint = null, big = false, picked = false, blocking = false, face = null, press = null, fresh = false }) {
  const all = [...body.filter(Boolean),
    buttons || typed ? h_flex().pt(4).gap(8).items_center().flex_wrap().on_mouse_down("left", stop).when(Boolean(buttons), (e2) => e2.child(buttons)).when(Boolean(typed), (e2) => e2.child(typed)) : null,
    hint ? div().text_size(S.small).text_color(t.muted).child(hint) : null];
  // kit mod 1.203 (#876): a question in a list is a row like every other (itemRow): its dot, who asked, the rest after them
  if (!big) return itemRow(t, S, id, { mark: statusMark(t, blocking ? "stuck" : "you"), face, main: head, body: all, on: picked, press, fresh });
  return v_flex().id(id).flex_none().p(16).gap(6).rounded(8).bg(t.background).border_1().border_color(blocking ? t.ansi1 : t.border)
    .when(picked, (el) => el.bg(t.selected)).when(Boolean(press), (el) => el.on_mouse_down("left", press))
    .child(head).children(all.filter(Boolean));
}
// kit mod 1.203 (#876): a label in its own narrow column (按了之後, 怎麼驗的), the words after it, so long ones wrap under
// themselves and not under the label
export const labeled = (t, S, id, label, words) => h_flex().id(id).gap(12).items_start().text_size(S.small).line_height(1.5)
  .child(div().w(56).flex_none().text_color(t.dim).child(label))
  .child(div().flex_1().min_w(0).text_color(t.muted).child(typeof words === "function" ? words() : words));   // a function: made after its label (in drawing order)

// ---------- 訊息, 日期線 ----------
// a face: an agent's program icon (program: as agents() gives it) on a rounded square, else the name's first letter
export function avatar(t, size, { program = null, name = "" } = {}) {
  const S = sizes(), g = Math.round(size * 0.55);
  if (program?.icon && size < S.avatar) return program.tint ? svg(program.icon).size(size).flex_none().text_color(t.foreground) : image(program.icon).w(size).h(size).flex_none();
  const inner = program?.icon ? (program.tint ? svg(program.icon).size(g).flex_none().text_color(t.foreground) : image(program.icon).w(g).h(g).flex_none())
    : div().text_size(size >= S.avatar ? S.body : S.small - 2).font_semibold().text_color(t.muted).child([...String(name ?? "").trim()][0] ?? "?");
  return div().size(size).flex_none().rounded(size >= S.avatar ? 8 : 4).bg(t.raised).flex().items_center().justify_center().child(inner);
}
// one message-like row (a line of talk, a channel's line), as a chat app draws one: the face, the name bold and when (dim)
// on one line, the text under it; right after one by the same name (same): the text only. click: what a press opens; on:
// the open one; right: something at the end of the name's line; cell: the terminal's address, a tooltip on the name (kit mod
// 1.120, #295 名字: only Herdr's name is written); when: the time as words, else agoText
export function msgRow(t, id, { name, face = null, at = null, now = Date.now(), body, sub = null, subColor = null, same = false, on = false, click = null, right = null, bodyColor = null, px = null, cell = null, when = null }) {
  const S = sizes();
  return h_flex().id(id).px(px ?? S.pad).pt(same ? 0 : 8).pb(4).gap(8).items_start().rounded(px === 0 ? 0 : 8)
    .when(on, (el) => el.bg(t.selected))
    .when(Boolean(click), (el) => el.cursor_pointer().hover((s) => s.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
    .child(same ? div().w(S.avatar).flex_none() : avatar(t, S.avatar, { name, ...(face ?? {}) }))
    .child(v_flex().flex_1().min_w(0)
      .when(!same, (el) => el.child(h_flex().gap(8).items_center()
        .child(div().when(Boolean(cell), (n) => n.id(`${id}-who`).tooltip(cell)).flex_none().max_w(240).truncate().text_size(S.body).font_bold().text_color(t.foreground).child(String(name ?? "")))
        .child(div().flex_none().text_size(S.small).text_color(t.dim).child(when ?? (at ? agoText(at, now) : "")))
        .child(div().flex_1())
        .when(Boolean(right), (r) => r.child(right))))
      .child(typeof body === "string" ? div().text_size(S.body).line_height(1.45).text_color(bodyColor ?? t.foreground).child(body) : body)
      .when(Boolean(sub), (el) => el.child(div().text_size(S.small).text_color(subColor ?? t.muted).child(sub))));
}
// a line across with words in the middle: a day's (今天, 昨天, 12/8), or strong: 以下是新訊息
export const dateLine = (t, S, words, strong = false) => h_flex().px(S.pad).pt(10).pb(2).gap(8).items_center()
  .child(div().flex_1().h(1).bg(strong ? t.muted : t.border)).child(div().flex_none().text_size(S.small).text_color(strong ? t.foreground : t.muted).child(words))
  .child(div().flex_1().h(1).bg(strong ? t.muted : t.border));
