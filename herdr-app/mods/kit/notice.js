// kit mod 1.243 (#962): 全體通知, a line said to every agent (kit office all): under the head of every page of 辦公室 while
// it holds, with who sent it (kit's own words: never 站長說), until when, how many have seen it, and 解除.
//   ALL { at, list: [{ id, text, from, until, stop, except, seen, unseen }] }   shared: every page draws the same read
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { kit, kitJson, shared, setShared, btn } from "./common.js";

export const ALL = "kit.office.all";
const EVERY = 30000, NONE_EVERY = 600000;   // a kit without it (an error, nothing read before): asked again in 10 minutes
const mark = { at: 0, busy: false, none: false }, ending = new Map();   // ending: id -> { at } under way, { why } it failed (module: every copy)

export function noticesOf(d) {
  return (Array.isArray(d?.now) ? d.now : []).filter((x) => Number.isInteger(x?.id) && x.id > 0 && typeof x.text === "string" && x.text.trim() && Number.isFinite(x.until))
    .map((x) => ({ id: x.id, text: x.text.slice(0, 400), from: typeof x.from === "string" ? x.from.slice(0, 80) : "", until: x.until, stop: x.stop === true,
      except: (Array.isArray(x.except) ? x.except : []).filter(Number.isInteger).slice(0, 20), seen: Array.isArray(x.seen) ? x.seen.length : 0, unseen: Array.isArray(x.not_seen) ? x.not_seen.length : 0 }))
    .sort((a, b) => Number(b.stop) - Number(a.stop) || b.id - a.id).slice(0, 3);
}
// what still holds: by its own time, so one past it goes even when kit can't be read
export const noticesNow = (now = Date.now()) => (shared(ALL)?.list ?? []).filter((x) => x.until > now);
// what a page draws, in a word: another one (read, ended, past its time) and the page draws again
export const noticeKey = (now = Date.now()) => `${shared(ALL)?.at ?? 0}:${noticesNow(now).length}`;
// 到 13:00; another day has its date (one of 24 hours sent in the evening)
export function untilText(at, now = Date.now()) {
  const d = new Date(at), t = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now).toDateString() ? `到 ${t}` : `到 ${d.getMonth() + 1}/${d.getDate()} ${t}`;
}
export const noticeMeta = (x, now = Date.now()) => [x.from, untilText(x.until, now), x.except.length ? `除了 ${x.except.map((n) => `#${n}`).join("、")}` : null,
  x.unseen ? `${x.seen} 格看到了，${x.unseen} 格還沒` : `${x.seen} 格都看到了`].filter(Boolean).join(" · ");

export async function readNotices(now = Date.now()) {
  if (mark.busy) return;   // one at a time, however slow kit is
  mark.busy = true; mark.at = now;
  try {
    const { data } = kitJson(await kit(["office", "all", "--json"], 10000), "kit office all");
    mark.none = !data;
    if (!data) return;   // not read: the last one stays, until its time
    const list = noticesOf(data);
    for (const id of ending.keys()) if (!list.some((x) => x.id === id)) ending.delete(id);
    if (JSON.stringify(list) !== JSON.stringify(shared(ALL)?.list ?? [])) setShared(ALL, { at: Date.now(), list });
  } finally { mark.busy = false; }
}
export function noticeTick(cx, now = Date.now()) {
  if (mark.busy || (mark.at <= now && now - mark.at < (mark.none && !shared(ALL) ? NONE_EVERY : EVERY))) return;
  cx.spawn(() => readNotices(now));
}
function endNotice(id, cx) {
  if (ending.get(id)?.at) return;
  ending.set(id, { at: Date.now() }); cx.notify();
  cx.spawn((cx) => endNow(id, cx));
}
async function endNow(id, cx) {
  const r = await kit(["office", "all", "--end", String(id), "--json"], 30000).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
  const { error } = r.code === 0 ? {} : kitJson(r, "kit office all --end"), why = error?.message ?? "";
  // it ran out, or was ended elsewhere, meanwhile: the same as ended
  if (r.code === 0 || /沒有還有效的全體通知/.test(why)) { setShared(ALL, { at: Date.now(), list: (shared(ALL)?.list ?? []).filter((x) => x.id !== id) }); ending.delete(id); }
  else ending.set(id, { why: why.replace(/^kit: /, "") || "沒解除，再按一次" });
  cx.notify();
  await readNotices(); cx.notify();
}
export function noticeStrip(t, S, now = Date.now()) {
  const list = noticesNow(now);
  if (!list.length) return null;
  return v_flex().id("kit-office-notices").flex_none().children(list.map((x) => {
    const e = ending.get(x.id), tone = x.stop ? t.accent : t.muted;
    return h_flex().id(`kit-office-notice-${x.id}`).flex_none().px(14).py(8).gap(12).items_center().bg(t.hover).border_b(1).border_color(t.border)
      .child(div().size(S.icon).flex_none().child(svg("mods/kit/icons/megaphone.svg").size(16).text_color(tone)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().w_full().text_size(S.body).text_color(t.foreground).child(x.stop ? `其他先停：${x.text}` : x.text))
        .child(div().w_full().text_size(S.meta).text_color(t.muted).child(noticeMeta(x, now)))
        .when(Boolean(e?.why), (el) => el.child(div().w_full().text_size(S.meta).text_color(t.ansi1).child(e?.why ?? ""))))
      .child(btn(t, S.small, `kit-office-notice-end-${x.id}`, e?.at ? "解除中…" : "解除", { small: true, kind: "outline", off: Boolean(e?.at), on: (cx) => endNotice(x.id, cx) }));
  }));
}
