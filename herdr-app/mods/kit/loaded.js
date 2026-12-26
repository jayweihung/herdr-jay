// Which version of a mod each computer's window really runs (#1094): the files on disk can be new while the window still
// shows the old mod, and nobody saw it. Each load tells this computer's kit once, then says every 10 minutes that the
// window is open; kit keeps every computer's (kit mods list --json) and the 各機器 tab draws them.
//   kit mods loaded kit --ver 1.226 --app 0.1.21     kit mods open kit
// An older kit has no `kit mods`: nothing is shown and it is asked again 10 minutes later. A preview window tells nothing
// (common.js kit(): an action there is refused).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, updates } from "herdr";
import { kit, kitJson, myVersion, copyOnRight, mono } from "./common.js";

export const SEEN_EVERY = 600000;
// module state: new at each load of the mod, shared by every window and copy
let told = false, at = 0, busy = false, why = null;   // why: this window's last telling wasn't taken
export const notTold = () => why;
const appVersion = () => { try { return updates().app.version ?? null; } catch { return null; } };
export async function loadedTick(now = Date.now(), ver = myVersion()) {
  if (!ver) why = "讀不到自己的版本";
  if (busy || !ver || (at && now - at < SEEN_EVERY)) return;
  busy = true; at = now;
  try {
    const app = appVersion();
    // until kit took it, the version is told again (a kit updated meanwhile has `kit mods` now)
    const r = await kit(told ? ["mods", "open", "kit"] : ["mods", "loaded", "kit", "--ver", ver, ...(app ? ["--app", app] : [])], 30000);
    told ||= r.code === 0;
    why = r.code === 0 ? null : word(String(r.err ?? "").trim().split("\n")[0], 160) ?? `kit 結束碼 ${r.code}`;
  } catch (e) { why = word(String(e?.message ?? e), 160) ?? "叫不到 kit"; } finally { busy = false; }
}

// kit mods list --json -> [{ machine, mod, ver, app, seen, open, state }]; null: a kit without it
//   state: new, behind, unknown (no commit is that version: counted as old, never as fine), stale (what CI tested couldn't be
//   read) or none (that computer never told; no mod); a word this mod doesn't know: as stale
const word = (v, n = 40) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
export function modsOf(list) {
  if (!Array.isArray(list)) return null;
  return list.map((x) => ({ machine: word(x?.machine, 64), mod: word(x?.mod), ver: word(x?.ver), app: word(x?.app),
    seen: Number.isFinite(x?.seen) ? x.seen : null, open: x?.open === true, state: word(x?.state) })).filter((x) => x.machine);
}
export async function readMods() { return modsOf(kitJson(await kit(["mods", "list", "--json"], 20000), "kit mods list").data?.mods); }

// what a computer's cell says: { text, kind: "ok" | "old" | "off" | "unknown" | "none" }
export function modCell(x) {
  if (!x) return { text: "—", kind: "none" };
  if (x.state === "none" || (!x.ver && x.seen == null)) return { text: "沒回報", kind: "none" };
  const ver = x.ver ?? "版本不明";
  if (!x.open) return { text: ver, kind: "off" };
  return x.state === "new" ? { text: ver, kind: "ok" } : x.state === "behind" ? { text: `${ver} 舊的`, kind: "old" }
    : x.state === "unknown" ? { text: `${ver} 不認得`, kind: "old" } : { text: `${ver} 比不出來`, kind: "unknown" };
}
// one row a computer, one column a mod (this one first): { mods, rows: [{ machine, by, app, open, seen, none }], old: [machine] }
export function modTable(list) {
  const mods = [...new Set(list.map((x) => x.mod).filter(Boolean))].sort((a, b) => (b === "kit") - (a === "kit") || a.localeCompare(b));
  const rows = [...new Set(list.map((x) => x.machine))].sort((a, b) => a.localeCompare(b)).map((machine) => {
    const of = list.filter((x) => x.machine === machine), last = of.reduce((a, b) => ((b.seen ?? 0) > (a.seen ?? 0) ? b : a));
    return { machine, by: Object.fromEntries(of.filter((x) => x.mod).map((x) => [x.mod, x])), app: last.app ?? of.find((x) => x.app)?.app ?? null, open: of.some((x) => x.open), seen: last.seen, none: !of.some((x) => x.mod) };
  });
  return { mods, rows, old: rows.filter((r) => Object.values(r.by).some((x) => modCell(x).kind === "old")).map((r) => r.machine) };
}
// a mod's name on the screen: Kit's own, or what that mod calls itself (it writes mod.title.<name>)
const titleOf = (mod) => (mod === "kit" ? "Kit" : word(shared(`mod.title.${mod}`), 24) ?? mod);

// two lines a computer (its name, the window; then each mod): columns left the name no room in a panel this narrow
// failed: why this very window wasn't taken (notTold), said here: else its computer is only missing from the list
export function modsCard(t, z, list, agoText, failed = null) {
  if (!list || (!list.length && !failed)) return null;
  const v = v_flex().mt(10).pt(6).gap(3).border_t(1).border_color(t.border);
  const { mods, rows, old } = modTable(list), open = list.filter((x) => x.open);
  v.child(h_flex().gap(8).items_center().child(div().font_semibold().text_size(z - 1).child("每台視窗現在用的面板版本"))
    .child(div().id("mods-say").flex_1().min_w(0).truncate().text_size(z - 2).text_color(old.length ? t.working : t.muted)
      .child(old.length ? `${old.join("、")} 還是舊的` : failed ? "" : !open.length ? "現在沒有開著的視窗" : open.some((x) => modCell(x).kind !== "ok") ? "有的比不出來" : "開著的都是最新")));
  if (failed) v.child(div().id("mods-failed").px(4).text_size(z - 2).text_color(t.working).child(`這個視窗沒回報成，10 分鐘後再試：${failed}`));
  if (!list.length) return v;
  for (const r of rows) {
    const fg = r.open ? t.foreground : t.dim;
    const part = (name, text, color) => h_flex().flex_none().gap(4).items_center().child(div().text_color(t.dim).child(name)).child(div().font_family(mono()).text_color(color).child(text));
    v.child(v_flex().id(`mods-${r.machine}`).gap(2).px(4).py(3).rounded(6).hover((s) => s.bg(t.hover)).text_size(z - 1).text_color(fg)
      .child(h_flex().gap(6).items_center()
        .child(copyOnRight(div().flex_1().min_w(0).truncate().child(r.machine), r.machine))
        .child(div().flex_none().text_size(z - 2).text_color(r.open ? t.muted : t.dim).child(r.open ? "開著" : r.seen == null ? "" : `沒開（${agoText(r.seen)}）`)))
      .child(h_flex().gap(10).items_center().flex_wrap().text_size(z - 2)
        .children((r.none ? mods.slice(0, 1) : mods.filter((m) => r.by[m])).map((m) => {
          const c = modCell(r.none ? { state: "none" } : r.by[m]);
          return part(titleOf(m), c.text, c.kind === "old" ? t.working : c.kind === "ok" ? fg : c.kind === "unknown" ? t.muted : t.dim);
        }))
        .when(Boolean(r.app), (el) => el.child(part("Herdr", r.app, fg)))));
  }
  return v;
}
