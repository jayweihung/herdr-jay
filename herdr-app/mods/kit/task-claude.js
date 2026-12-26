// Which Claude model and account each one on a task card uses (#927, kit api 1.76: kit task set N claude): a chip on every
// member's row (「Opus · 第 1 份」), a click opens the choices under it; an act shows one only when it has its own (a click on
// its owner's name sets one). kit decides and enforces: an act's own, else its member's on this card, else the cell's own;
// it changes over once the cell stops. cardView (tasks.js) draws them with the controller the office gives (office.js claudeUse).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { mono, stop } from "./common.js";

const NAMES = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" };
const slotOf = (v) => (/^[123]$/.test(String(v ?? "")) ? String(v) : null);
// kit's { model, account, by } -> { model, account, by } (each null: the cell's own); nothing set: null
export function wantOf(x) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const model = Object.hasOwn(NAMES, x.model) ? x.model : null, account = slotOf(x.account);
  return model || account ? { model, account, by: typeof x.by === "string" && x.by.trim() ? x.by.trim().slice(0, 64) : null } : null;
}
// a card's claude list -> [{ who, model, account, by }]
export const wantsOf = (l) => (Array.isArray(l) ? l : []).slice(0, 60).map((x) => { const w = typeof x?.who === "string" && x.who ? wantOf(x) : null; return w && { who: x.who.slice(0, 64), ...w }; }).filter(Boolean);
// a member's on this card: its tab's part first, then its agent's (kit's order)
const keysOf = (m) => [...new Set([m.tab, m.agent].filter(Boolean))];
export function memberWant(wants, m) {
  const l = keysOf(m).map((k) => (wants ?? []).find((w) => w.who === k)).filter(Boolean);
  return l.length ? { model: l.find((w) => w.model)?.model ?? null, account: l.find((w) => w.account)?.account ?? null, by: l[0].by } : null;
}
// what a cell uses when the card says nothing (seat: office.js claudeTabs' entry; its own setting, else what it runs now)
const ownOf = (seat) => ({ model: seat?.model && seat.model !== "default" ? seat.model : seat?.on?.model ?? null,
  account: slotOf(seat?.account) ?? seat?.on?.account ?? slotOf(seat?.current) });
const over = (a, b) => ({ model: a?.model ?? b?.model ?? null, account: a?.account ?? b?.account ?? null });
export const useText = (u) => [u?.model ? NAMES[u.model] : null, u?.account ? `第 ${u.account} 份` : null].filter(Boolean).join(" · ") || "預設";

// one chip: set (words on a surface), not set (dim: what the cell uses anyway), bad (kit can't: red)
function chip(t, S, id, text, { set, bad, open, tip, click }) {
  return h_flex().id(id).flex_none().h(24).px(8).items_center().rounded(6).text_size(S.meta).text_color(bad ? t.ansi1 : set ? t.foreground : t.dim)
    .when(set || open, (el) => el.bg(open ? t.selected : t.raised)).when(Boolean(tip), (el) => el.tooltip(tip))
    .when(Boolean(click), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(bad ? t.ansi1 : t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
    .child(text);
}
// use (null: a small window, an older kit: only what is set shows): { seat(m) -> the cell's entry, open: the box's key,
// toggle(key, cx), set(key, whos, part, v, cx), busy: { key, part, v }, said: { key, text, bad }, queued(m) }
export function memberChip(t, S, x, m, wants, use) {
  const want = memberWant(wants, m), seat = use?.seat(m) ?? null, key = `m:${m.tab ?? m.agent ?? m.name}`;
  if (!want && !seat) return null;   // not a Claude cell, or not known
  return chip(t, S, `kit-task-claude-${x.key}-${key}`, useText(over(want, ownOf(seat))), { set: Boolean(want), open: use?.open === key,
    tip: want ? "這張卡指定的" : "照這格自己的設定", click: use && keysOf(m).length ? (cx) => use.toggle(key, cx) : null });
}
export function actChip(t, S, x, a, m, wants, use) {
  if (!a.claude) return null;
  const base = over(m && memberWant(wants, m), ownOf(m && use?.seat(m)));
  return chip(t, S, `kit-task-claude-${x.key}-a:${a.k}`, useText(over(a.claude, base)), { set: true, bad: Boolean(a.cant), open: use?.open === `a:${a.k}`,
    tip: a.cant ?? "這個行動指定的", click: use && !a.done ? (cx) => use.toggle(`a:${a.k}`, cx) : null });
}
// the choices, open under a member's row (a: null) or an act's
export function claudeBox(t, S, x, m, a, wants, use) {
  const key = a ? `a:${a.k}` : `m:${m?.tab ?? m?.agent ?? m?.name}`;
  if (!use || use.open !== key) return null;
  const seat = m ? use.seat(m) : null, mine = a ? a.claude : memberWant(wants, m), base = over(a && m ? memberWant(wants, m) : null, ownOf(seat));
  const whos = (part) => (a ? [`#${a.k}`] : keysOf(m).filter((k, i) => i === 0 || (wants ?? []).some((w) => w.who === k && w[part])));
  const own = a ? "照這個人的" : "照這格的";
  const seg = (part, items) => h_flex().flex_none().gap(2).p(2).rounded(6).bg(t.chrome).children(items.map(({ v, label, pct, full, off, tip }) => {
    const on = (mine?.[part] ?? null) === v, busy = use.busy?.key === key && use.busy.part === part && use.busy.v === v;
    return h_flex().id(`kit-task-claude-${part}-${v ?? "own"}`).h(24).px(8).gap(6).items_center().rounded(4).text_size(S.meta)
      .text_color(on ? t.foreground : off ? t.dim : t.muted).when(on, (el) => el.bg(t.raised).border_1().border_color(t.border)).when(busy, (el) => el.opacity(0.5))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .when(!on && !off && !use.busy, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
        .on_click((_e, cx) => use.set(key, whos(part), part, v, cx)))
      .child(label).when(pct != null, (el) => el.child(div().font_family(mono()).text_color(full ? t.ansi1 : t.dim).child(`${pct}%`)));
  }));
  const accounts = seat?.accounts ?? [1, 2, 3].map((slot) => ({ slot, has: true }));
  const line = (k, s) => h_flex().gap(8).items_center().child(div().w(32).flex_none().text_size(S.meta).text_color(t.muted).child(k)).child(s);
  const [text, c] = noteOf(t, mine, a, seat, over(mine, base), use, key, m);
  return v_flex().id(`kit-task-claude-box-${x.key}`).mt(4).mb(8).p(12).gap(8).rounded(8).bg(t.raised).border_1().border_color(t.border)
    .child(line("模型", seg("model", [{ v: null, label: own }, ...Object.entries(NAMES).map(([v, label]) => ({ v, label }))])))
    .child(line("帳號", seg("account", [{ v: null, label: own }, ...accounts.map((y) => ({ v: String(y.slot), label: `第 ${y.slot} 份`, pct: y.seven_d?.pct ?? null, full: y.limited || y.seven_d?.pct >= 100, off: !y.has,
      tip: !y.has ? "那台沒有這份帳號" : y.refused ? "Anthropic 不收這個帳號：看訂閱或付款" : y.limited ? "這份的額度用完了" : y.seven_d ? "這週用掉的額度" : null }))]))
      .when(accounts.some((y) => y.seven_d), (el) => el.child(div().text_size(S.meta).text_color(t.dim).child("％ 是這週用掉的"))))
    .child(div().text_size(S.meta).text_color(c).child(text));
}
// the one line under the choices: what was just done or refused, why kit can't, where the change is, else what it means
function noteOf(t, mine, a, seat, want, use, key, m) {
  if (use.said?.key === key) return [use.said.text, use.said.bad ? t.ansi1 : t.muted];
  if (a?.cant) return [`換不了：${a.cant}`, t.ansi1];
  if (!mine) return [a ? "沒有另外指定，跟這個人在這張卡用的一樣" : "沒有指定，用這格自己的設定", t.muted];
  const by = mine.by ? `${mine.by} 設的。` : "", on = seat?.on, off = on && ((want.model && on.model && want.model !== on.model) || (want.account && on.account && want.account !== on.account));
  if (off) return [`${by}${use.queued(m) ? "等這格停下來就換" : "輪到這張卡時換"}，現在是 ${useText(on)}`, use.queued(m) ? t.working : t.muted];
  return [`${by}${off === false ? "這格現在用的就是這個" : "輪到這張卡時換"}，做完換回自己的，對話接著同一段`, t.muted];
}
