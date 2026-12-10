// The 關係 tab's 任務 view (agents.js): the task cards (kit task, kit 0.23.0 / api 1.28) of every machine, from the
// same kit status --json the 各機器 load reads (machines.js taskRows), grouped by channel, one line each. A click opens
// one in place: its talk (kit task show <id> --json on its machine) and a box to say a line on it (kit task say).
// This computer's kit api 1.31 (its office): a box at the top hands a line to the supervisor (kit office say, a new
// task), the supervisor named above it, and what its patrol finds stuck (machines.js officeRow) below it.
// kit api 1.31, a pane's header (header.js): the task its terminal took (paneTask), a click opens the card in a window
// (role "task"); 開成任務 (role "newtask"): kit task new on its machine, then hc asks that tab to kit task take it.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { props, theme, hc, shared, setShared, openOverlay, closeOverlay, run, layout, layouts, panes, spaces, exec, window, agents, terminals, appHome } from "herdr";
import * as files from "fs/promises";
import { kit, kitJson, btn, waiting, stop, fs, sizes, find, mono, tint, spin, answeredNow, apiAtLeast, frame, clean, late, markEl } from "./common.js";
import { forYouOf, agoText, lineOf, actsOf, meetsOf, shasOf, waitText, actLine, pagesOf, pageAt, apiOf, apiCmp, machinesData, taskRows, refreshPending, talkOf, splitText, actStepsOf, stepText, flowOf, nextOf, moveOf, cellOfAct } from "./machines.js";
import { answerable, answerBox, answerRow } from "./graph.js";
import { sidebarNames, silentClaudes, shortNames, whoTable, setWho, whoName, nameOf } from "./names.js";

export const STATES = { new: "新的", doing: "在做", review: "等人看", verify: "在驗證", done: "做完" };
const SHOW_TTL = 20000, SAY_TTL = 30000;
// what a line of the talk says, by its kind (the rest, reply / fyi / notice and newer ones: its text)
const SAYS = { new: (x) => `開了這張：${x.text}`, set: (x) => `把${x.extra ?? ""}改成：${x.text}`, take: () => "接下了", off: () => "放下了",
  done: (x) => `做完了${x.text ? `，下次：${x.text}` : ""}`, act: (x) => `記下行動：${x.text}`, actdone: (x) => `行動做完：${x.text}`,
  wait: (x) => { const [k, ...v] = String(x.text ?? "").split(":"); return /^[a-z]+$/.test(k) && v.length ? waitText({ kind: k, key: v.join(":") }).text : x.text; },   // time:1796693400 -> 等到 12/8 09:30
  meet: (x) => `開會：${x.text}${x.extra ? `（${x.extra.split(",").map((a) => a.trim()).filter(Boolean).join("、")}）` : ""}`, meetend: (x) => `會議結論：${x.text}` };
// on a card these are already in its title, 格子 and 行動: the talk leaves them out (jay 12/7: 記下行動 twice, time:<epoch>)
const QUIET = new Set(["new", "take", "act", "actdone", "wait", "shot"]);   // shot (kit mod 1.114): a picture under the line it came with
export const lineText = (x) => (SAYS[x.kind] ?? ((y) => y.text))(x);
// who said it: its agent, else its tab, else you
export const whoOf = (x) => x.agent ?? x.tab ?? "你";
// kit mod 1.110: names.js's table of who is who, made again on each timer (Herdr's names now, kit's agents seen with a tab)
export function refreshWho() {
  try {
    const a0 = agents() ?? [], pn = panes(), sp = spaces(), ags = [...a0, ...silentClaudes(a0, terminals(), pn, sp)], rows = machinesData()?.rows, pairs = [];
    for (const x of taskRows(rows) ?? []) if (x.agents.length === 1 && x.tabs.length === 1) pairs.push([x.agents[0], x.host ? `${x.host}/${x.tabs[0]}` : x.tabs[0]]);
    const r = (rows ?? []).find((y) => Array.isArray(y.channels) && y.channels.length);
    for (const c of r?.channels ?? []) if (c.lead && c.leadTab) pairs.push([c.lead, r.machine && !c.leadTab.includes("/") ? `${r.machine}/${c.leadTab}` : c.leadTab]);
    setWho(whoTable(shortNames(sidebarNames(ags, pn, sp)), pairs));   // (kit mod 1.113: each of Herdr's lists once)
  } catch {}
}

// tasks (machines.js taskRows) -> [[channel label, tasks]], the channel with the newest move first, 還沒分 for none
export function groupTasks(list) {
  const groups = new Map();
  for (const x of [...list].sort((a, b) => (b.at ?? b.since ?? 0) - (a.at ?? a.since ?? 0))) {
    const k = x.channel ?? "還沒分";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  }
  return [...groups];
}

// kit task show <id> --json on its machine -> { goal, verify, why, bounds, acts, meets, thread } or { error } (why, bounds:
// kit api 1.43; an older kit: null)
export async function showTask(task) {
  const j = kitJson(await kit(["task", "show", String(task.id), "--json"], SHOW_TTL, task.host), "kit task show");
  if (j.error) return { error: j.error.message };
  // kit mod 1.104 (#250): each act in the doing as its cell is now (moveOf), from Herdr's word when read, not while drawing
  const live = cellNow(task, agents() ?? [], terminals() ?? []), at = Date.now();
  const d = j.data, acts = actsOf(d.acts).map((a) => ({ ...a, move: moveOf(a, live, at) })), stuck = typeof d.stuck === "string" && d.stuck.trim() ? d.stuck.trim().slice(0, 300) : null;
  const steps = actStepsOf(acts, stuck, d.stuck_you === true), thread = Array.isArray(d.thread) ? d.thread.slice(-200).map(lineOf).filter(Boolean) : [];
  return { title: typeof d.title === "string" ? d.title : null, state: typeof d.state === "string" ? d.state : null, private: d.private === true,
    goal: typeof d.goal === "string" ? d.goal : null, verify: typeof d.verify === "string" ? d.verify : null,
    why: typeof d.why === "string" ? d.why : null, bounds: typeof d.bounds === "string" ? d.bounds : null, acts, meets: meetsOf(d.meets),
    thread, said: saidBy(thread, acts), next: nextOf(acts),   // kit mod 1.101 (#250): each cell's last word here; 接著
    owners: [...new Set(acts.filter((a) => !a.done).map(cellOfAct).filter(Boolean))],   // kit mod 1.104 (#250): 誰在做 has them too
    // kit api 1.45: whom the owner's oldest line not answered yet went to (null: all answered, or an older kit)
    asking: d.asking && typeof d.asking === "object" && typeof d.asking.to === "string" ? { at: Number(d.asking.at) || null, to: d.asking.to.slice(0, 64) } : null,
    shas: shasOf(d.shas),
    // kit api 1.58: where the card is stuck now, a sentence (its first act not done nor moving); null: moving, done, an older kit
    stuck, stuckYou: d.stuck_you === true,   // kit api 1.61 (#240): the stuck spot is on jay
    steps, flow: flowOf(acts, steps),   // #240 / #245: the acts as a flow chart, worked out here, not while drawing
    // #180: the pages the card points to (its cells' 說明頁, design drafts), shown to every member
    pages: pagesOf(d.pages), ...forYouOf(d), shots: shotsOf(d.shots) };
}

// ---------- kit mod 1.114 (#234): a card's screenshots (kit 0.32.37: kit task show's shots, kit task shot) ----------
// [{ name, at, act (its act, null: said on the talk), by }]; a name kit wouldn't make is left out
export const shotsOf = (list) => (Array.isArray(list) ? list : []).slice(-50).filter((x) => x && typeof x.name === "string" && /^[A-Za-z0-9_][A-Za-z0-9._-]{0,119}$/.test(x.name))
  .map((x) => ({ name: x.name, at: Number.isFinite(x.at) ? x.at : null, act: Number.isInteger(x.act) ? x.act : null, by: typeof x.by === "string" ? x.by.slice(0, 64) : null }));
// Herdr draws only pictures under its own folder (image()): each is fetched once (this computer's card: kit gives its
// path, read here; another machine's: kit gives it in base64) and written there; one written before is not fetched
// again. "<host>|<task>|<name>" -> { state: loading | ready | failed, file (under Herdr's folder), p, why }
export const SHOT_DIR = "data/kit/shots";
export const SHOTS = new Map();
const shotKey = (x, name) => `${x.host ?? ""}|${x.id}|${name}`;
const B64 = new Map([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].map((c, i) => [c, i]));
export function fromBase64(text) {
  const s = String(text).replace(/\s+/g, "");
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(s);   // Herdr's QuickJS has it (native: a 5 MB picture doesn't stall)
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let n = 0, bits = 0, acc = 0;
  for (const c of s) { const v = B64.get(c); if (v === undefined) continue; acc = ((acc << 6) | v) & 0xffff; bits += 6; if (bits >= 8) { bits -= 8; out[n++] = (acc >> bits) & 255; } }
  return out.subarray(0, n);
}
function shotOf(x, name) {
  const key = shotKey(x, name);
  if (SHOTS.has(key)) return SHOTS.get(key);
  const file = `${SHOT_DIR}/${String(x.host ?? "here").replace(/[^A-Za-z0-9._-]/g, "_")}-${x.id}-${name}`, path = `${String(appHome()).replace(/[\\/]+$/, "")}/${file}`;
  const e = { state: "loading", file };
  e.p = (async () => {
    if (await files.exists(path)) return;
    const r = await kit(["task", "shot", String(x.id), name, x.host ? "--base64" : "--path"], 60000, x.host ?? null);
    if (r.code !== 0) throw new Error(clean(r.err || r.out) || `kit task shot 失敗（${r.code}）`);
    const bytes = x.host ? fromBase64(r.out) : await files.readFile(String(r.out).trim());
    await files.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    await files.writeFile(path, bytes);
  })().then(() => { e.state = "ready"; }, (err) => { e.state = "failed"; e.why = clean(String(err?.message ?? err)); });
  SHOTS.set(key, e);
  return e;
}
// the card's pictures not fetched yet, fetched (a card without any asks kit nothing) -> true once one came
export function loadShots(x, shots) {
  const todo = (shots ?? []).map((s) => shotOf(x, s.name)).filter((e) => e.state === "loading").map((e) => e.p);
  return todo.length ? Promise.all(todo).then(() => true) : Promise.resolve(false);
}
// small pictures in a row (120×80, the whole picture inside): one on its way a grey box, one that failed says so; a
// click opens it big (role "shot", a dialog: Esc or a click closes it)
export function shotRow(t, S, x, shots, id) {
  return h_flex().id(id).pt(4).gap(6).flex_wrap().children(shots.map((s) => {
    const e = SHOTS.get(shotKey(x, s.name)), box = div().id(`${id}-${s.name}`).w(120).h(80).flex_none().rounded(6).overflow_hidden().border_1().border_color(t.border);
    if (e?.state === "ready") return box.bg(t.background).cursor_pointer().hover((st) => st.border_color(t.muted)).tooltip("點一下放大")
      .on_mouse_down("left", stop).on_click(() => openShot(e.file, `#${x.id} · ${s.name}${s.by ? ` · ${s.by}` : ""}`)).child(image(e.file).size_full());
    if (e?.state === "failed") return box.bg(t.raised).flex().items_center().justify_center().text_size(S.meta).text_color(t.muted).tooltip(e.why ?? "").child("✕ 讀不到圖");
    return box.bg(t.raised);
  }));
}
export const openShot = (file, title) => openOverlay({ kind: "dialog", mod: "kit", props: { role: "shot", file, title }, width: 0.8, height: 0.85 });
// role "shot": one picture as big as the dialog (the whole of it), its name on top; Esc, × or a click on it closes
export class ShotPart {
  init() { const p = props() ?? {}; this.overlay = p.overlay ?? null; this.file = typeof p.file === "string" && p.file.startsWith(`${SHOT_DIR}/`) && !p.file.includes("..") ? p.file : null; this.title = String(p.title ?? ""); }
  render() {
    const t = theme(), S = sizes(), shut = (_e, cx) => { closeOverlay(this.overlay); cx?.stop_propagation?.(); };
    return v_flex().id("kit-shot").size_full().bg(t.popover).text_color(t.foreground).on_key_down((e, cx) => { if (e.key === "escape") shut(e, cx); })
      .child(h_flex().h(40).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(S.small).text_color(t.muted).child(this.title))
        .child(div().flex_none().text_size(S.meta).text_color(t.dim).child("Esc 關"))
        .child(h_flex().id("kit-shot-close").size(28).flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_size(S.title).text_color(t.muted)
          .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop).on_click(shut).child("×")))
      .child(div().id("kit-shot-img").flex_1().min_h(0).p(12).cursor_pointer().on_click(shut)
        .child(this.file ? image(this.file).size_full() : div().text_color(t.muted).child("沒有這張圖")));
  }
}
// kit mod 1.107 (#259): 跟你的關係：<kit's sentence>, first on a card and its row; the accent when it waits on you
export function relLine(t, size, x, id) {
  if (!x?.forYouWhy) return null;
  return div().id(id).min_w(0).truncate().text_size(size).text_color(t.muted).child(`跟你的關係：${x.forYouWhy}`);
}
// kit mod 1.101 (#250): who said what last on the card, by tab and by agent -> { [who]: text }: the thread's lines (in
// words), and an act's now.last when newer (not a wait's key as kit records it, time:1796731247)
export function saidBy(thread, acts) {
  const out = {}, at = {}, put = (who, when, text) => { if (who && text && !((at[who] ?? -1) > (when ?? 0))) { out[who] = text; at[who] = when ?? 0; } };
  for (const l of thread ?? []) { const w = lineText(l).replace(/\s+/g, " ").trim(); put(l.tab, l.at, w); put(l.agent, l.at, w); }
  for (const a of acts ?? []) { const l = a.now?.last; if (l && !/^[a-z]+:\S+$/.test(l.text)) put(l.who, l.at, l.text); }
  return out;
}
// #180 (jay 21:5x: 有一個按鈕讓我看設計稿): a page a question or card points to, in an agent-page tab of its own on its
// tab; one already open for that folder takes it (the new copy closes itself) and shows that tab
export function openPageTab(pg, host = null) {
  if (pg.url) {   // a web address: the system's browser (as the trend mod opens links)
    const p = window()?.platform;
    (p === "windows" ? exec("C:\\Windows\\System32\\rundll32.exe", ["url.dll,FileProtocolHandler", pg.url]) : exec(p === "macos" ? "/usr/bin/open" : "xdg-open", [pg.url])).catch?.(() => {});
    return;
  }
  const { dir, file, machine, term } = pageAt(pg, host);
  setShared(`agent-page/${dir}/tab`, file);
  run("tab.new", { name: (pg.title ?? file.replace(/\.html?$/i, "")).slice(0, 30), mod: "agent-page", props: { dir, ...(machine ? { machine, term } : {}) } });
}
// a 看說明頁 button per page (its title, cut), quiet outlines that wrap
export function pagesRow(t, z, id, pages, host = null) {
  const label = (pg) => { const s = pg.title ?? (pg.url ? pg.url.replace(/^https?:\/\//, "") : pg.path.split("/").pop()).replace(/\.html?$/i, "").replace(/^\d{8}-\d{4}-/, ""); return `看說明頁：${s.length > 24 ? `${s.slice(0, 23)}…` : s}`; };
  // kit mod 1.115: pressed in a window (帶我走, a card's window): it goes, else it covers the page (Herdr draws no web page under one)
  const open = (pg) => { openPageTab(pg, host); const o = props()?.overlay; if (o) closeOverlay(o); };
  return h_flex().gap(6).flex_wrap().items_center().children(pages.map((pg, i) => btn(t, z, `${id}-${i}`, label(pg), { small: true, kind: "outline", on: () => open(pg) })));
}
// a meeting as kit api 1.46 says it (畫面 3-1, 3-2 on the card): the topic and its state, the 4 steps (done ones muted, the
// one now on a faint accent), one line each asked (a filled dot: handed in its way, a ring: not yet), then the ways with
// the supervisor's pick marked. Only to look at: picking one is a question in 等你. Closed: the conclusion, the rest folded
const STEPS = ["先問清楚", "各自提做法", "選做法", "寫成任務卡"], openMeets = new Set();
function meetBox(t, S, x, m) {
  const key = `${x.key}-${m.m}`, all = m.open || openMeets.has(key);
  const box = v_flex().id(`kit-task-meet-${key}`).px(12).py(8).gap(6).rounded(8).bg(tint(t.foreground, m.open ? 0.06 : 0.03))
    .child(h_flex().gap(8).items_start()
      .child(div().flex_none().pt(2).font_family(mono()).text_size(S.meta).text_color(t.dim).child(`#${m.m}`))
      .child(div().flex_1().min_w(0).text_color(m.open ? t.foreground : t.muted).child(m.topic || "（沒有題目）"))
      .child(h_flex().flex_none().gap(6).items_center().text_size(S.small).text_color(t.muted)
        .child(div().size(8).rounded(4).bg(m.open ? t.working : t.done)).child(m.open ? "進行中" : "已結論")));
  if (!m.open && m.conclusion) box.child(h_flex().id(`kit-task-meet-fold-${key}`).gap(8).items_start().cursor_pointer().on_mouse_down("left", stop)
    .on_click((_e, cx) => { openMeets.has(key) ? openMeets.delete(key) : openMeets.add(key); cx.notify(); })
    .child(div().flex_1().min_w(0).child(`結論：${m.conclusion}`))
    .child(div().flex_none().text_size(S.small).text_color(t.dim).child(all ? "收起" : "看經過")));
  if (!all) return box;
  if (m.step) box.child(h_flex().gap(4).children(STEPS.map((s, i) => div().flex_1().min_w(0).truncate().px(6).py(2).rounded(4).text_size(S.meta)
    .bg(i + 1 === m.step ? tint(t.foreground, 0.12) : tint(t.foreground, 0.04)).text_color(i + 1 === m.step ? t.foreground : i + 1 < m.step ? t.muted : t.dim)
    .child(`${i + 1} ${s}`))));
  const shown = m.members.slice(0, 6);
  for (const p of shown) box.child(h_flex().gap(8).items_start().text_size(S.small)
    .child(div().flex_none().pt(5).child(p.replied ? div().size(8).rounded(4).bg(t.done) : div().size(8).rounded(4).border_1().border_color(t.dim)))
    .child(div().flex_none().w(96).truncate().child(nameOf(p.agent, x.host ?? null)))
    .child(div().flex_none().text_color(p.replied ? t.done : t.dim).child(p.replied ? "交了" : "還沒交"))   // words, not only the dot's color
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(p.replied ? p.text ?? "" : ""))
    .when(Boolean(p.at), (el) => el.child(div().flex_none().font_family(mono()).text_size(S.meta).text_color(t.dim).child(clock(p.at)))));
  if (m.members.length > shown.length) box.child(div().text_size(S.small).text_color(t.dim).child(`還有 ${m.members.length - shown.length} 人`));
  for (const o of m.options) box.child(h_flex().gap(8).items_center().text_size(S.small)
    .child(div().flex_none().w(16).font_family(mono()).text_size(S.meta).text_color(t.dim).child(String(o.n)))
    .child(div().flex_1().min_w(0).truncate().when(o.recommended, (el) => el.font_semibold()).child(o.text))
    .when(o.recommended, (el) => el.child(div().flex_none().px(6).rounded(4).border_1().border_color(t.border).text_size(S.meta).text_color(t.muted).child("主管建議"))));
  return box;
}
const clock = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
// 放行 (畫面 6-1): the 3 shas side by side and one line: the reviewed one is the one sent (and installed), or what differs.
// Only kit's ok / same say same or not (kit compares, whole shas and trees); the card shows 7 (a script's file sha256: 8)
// and a click copies the whole one. Installed not the reviewed is the worst (t1h): red and bold, said first; the
// reviewed not the newest sent: amber. shortcut: kit api 1.46's live is one sha compared by commit (a false red where
// Windows CI tested a patch) until kit 0.32.1 gives each machine's, read and compared by tree
let copied = null;   // { sha, at }: 已複製 a moment on that cell
function shasBox(t, S, h, key) {
  // same false: differs; null: can't compare (a commit and a file), said apart, not red
  const off = (h.each ?? []).filter((y) => y.same === false), on = (h.each ?? []).filter((y) => y.same === true), odd = (h.each ?? []).filter((y) => y.same == null);
  const first = on[0] ?? off[0] ?? odd[0], one = h.each?.length === 1 && !h.each[0].machine;   // an old single live: as before
  const who = (y) => `${y.machine ?? "裝的"}：${y.sha?.slice(0, y.file ? 8 : 7) ?? "沒裝"}${y.reported ? "（回報）" : ""}`;
  const live = h.each ? first?.sha ?? null : h.live, liveBad = h.each ? off.length > 0 : Boolean(h.live) && h.ok && !h.same;   // kit's same: all 3 alike, so only past ok
  const cell = (id, label, v, mark, bad = false, n = 7) => v_flex().id(`kit-task-sha-${key}-${id}`).flex_1().min_w(0).px(8).py(6).rounded(6)
    .bg(bad ? tint(t.ansi1, 0.14) : tint(t.foreground, 0.05))
    .when(Boolean(v), (el) => el.cursor_pointer().hover((s) => s.bg(tint(t.foreground, 0.09))).on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.write_to_clipboard(v); copied = { sha: v, at: Date.now() }; cx.notify(); }))
    .child(div().text_size(S.meta).text_color(bad ? t.ansi1 : t.dim).child(label))
    .child(h_flex().gap(6).font_family(mono()).text_size(S.meta)
      .child(div().text_color(v ? (bad ? t.ansi1 : t.foreground) : t.dim).child(copied?.sha === v && v && Date.now() - copied.at < 2000 ? "已複製" : v?.slice(0, n) ?? "—"))
      .when(Boolean(mark), (el) => el.child(div().text_color(t.done).child("✓"))));
  const [text, c] = liveBad ? [(h.each && !one ? off.map(who).join("、") + " " : "") + "裝的跟審查看過的不一樣", t.ansi1]
    : !h.reviewed ? ["送審了，還沒審查", t.muted] : !h.ok ? ["審查 OK 的不是最新送審的，要重看", t.ansi1]
    : odd.length && !on.length ? [`${odd.map(who).join("、")} 種類不同，沒辦法比`, t.muted]
    : h.each?.length ? [one ? "裝的就是審查看過的" : `${on.length} 台裝的都是審查看過的${odd.length ? `（${odd.map(who).join("、")} 種類不同沒比）` : ""}`, t.done] : live && h.same ? ["裝的就是審查看過的", t.done] : ["審查看過的就是送審的那個，還沒裝", t.done];
  return v_flex().flex_1().min_w(0).gap(4)
    .child(h_flex().gap(4).child(cell("sent", `送審${h.sentReported ? " · 回報的" : ""}`, h.sent, false, false, h.sentFile ? 8 : 7))
      .child(cell("reviewed", `審查 OK${h.reviewedReported ? " · 回報的" : ""}`, h.reviewed, h.ok, false, h.reviewedFile ? 8 : 7))
      .child(cell("live", `實際裝的${first?.file ? "（檔案 sha256）" : ""}${h.each?.length && !one ? ` · ${h.each.length} 台` : ""}${h.each?.some((y) => y.reported) ? " · 有回報的" : ""}`, live, h.each ? on.length > 0 && !off.length : h.same, liveBad, first?.file ? 8 : 7)))
    .child(h_flex().gap(8).items_center().text_size(S.small).text_color(c === t.ansi1 ? t.foreground : t.muted)
      .when(c === t.ansi1, (el) => el.font_semibold()).child(div().size(8).rounded(4).bg(c)).child(text));
}

// kit task say <id> "<text>" --json on its machine -> { ok, kept, text } (kept: kit wrote it on the card; text: the
// 任務 message, like 傳話's). kit mod 1.100 (#247): the line is on the card's talk from the call on (call it in the
// click, not in a spawn), greyed until the card's next read has it; not kept: taken off again (the box gets it back)
const saying = new Map(), SAY_SHOW = 60000;   // "<host>#<id>" -> [{ text, at, sent }] (module code: every copy here)
const sayKey = (task) => `${task.host ?? ""}#${task.id}`;
export function sayTask(task, text) {
  const k = sayKey(task), line = { text, at: Date.now(), sent: false };
  saying.set(k, [...(saying.get(k) ?? []).filter((l) => line.at - l.at < SAY_SHOW), line]);
  const drop = () => saying.set(k, (saying.get(k) ?? []).filter((l) => l !== line));
  return sayKit(task, text).then((r) => { if (r.kept) line.sent = true; else drop(); return r; }, (e) => { drop(); throw e; });
}
async function sayKit(task, text) {
  const j = kitJson(await kit(["task", "say", String(task.id), "--json", "--", text], SAY_TTL, task.host), "kit task say");
  if (j.error) return { ok: false, kept: false, text: `沒送出：${j.error.message}` };
  const to = Array.isArray(j.data.to) ? j.data.to.filter((x) => typeof x === "string") : [];
  const asked = typeof j.data.asked === "string" && j.data.asked ? j.data.asked : null;   // kit api 1.45: whom it waits for
  if (asked) return j.data.sent === false ? { ok: false, kept: true, text: `記在任務 #${task.id} 了，但沒送到 ${asked}` }
    : { ok: true, kept: true, text: `記在任務 #${task.id} 了，送給 ${asked} 了，等 ${asked} 回` };
  return { ok: j.data.sent !== false, kept: true, text: `記在任務 #${task.id} 了${to.length ? `（送給 ${to.join("、")}）` : ""}` };
}

// kit api 1.65 (#259): a card you open from here is marked yours (你開的); an older kit doesn't know the flag
const owner = (host) => (apiAtLeast(host, 65) ? ["--by-owner"] : []);
// kit office say "<text>" --json on this computer -> { ok, kept, text } (kept: a task was made), like sayTask's; channel:
// the task goes in that channel (--channel)
export async function sayOffice(text, channel = null) {
  const j = kitJson(await kit(["office", "say", "--json", ...(channel ? ["--channel", channel] : []), ...owner(null), "--", text], SAY_TTL), "kit office say");
  if (j.error) return { ok: false, kept: false, text: `沒送出：${j.error.message}` };
  const d = j.data, id = Number.isInteger(d.id) ? d.id : "?", boss = typeof d.boss === "string" ? d.boss : "", tab = typeof d.tab === "string" ? d.tab : null;
  const made = Number.isInteger(d.id) ? d.id : null;   // the card made: 辦公室 opens it on the right (kit mod 1.48)
  return tab ? { ok: d.sent !== false, kept: true, id: made, text: `開了任務 #${id}，交給主管 ${boss}（${tab}）` }
    : { ok: false, kept: true, id: made, text: `開了任務 #${id}，還沒有主管格（office.conf 設 boss=）` };
}
// a channel's talk (kit api 1.44), on the machine whose kit has the channels: kit channel show -> { list } or { error };
// kit channel say -> { ok, kept, text } (its lead is told), as sayTask's
export async function channelShow(host, ch) {
  const r = await kit(["channel", "show", ch, "--json", "--limit", "50"], 10000, host);
  let raw = null;
  try { raw = JSON.parse(String(r?.out ?? "").trim() || "null"); } catch {}
  if (r?.code === 0 && Array.isArray(raw)) return { list: talkOf(raw) };   // (kitJson takes objects only)
  const j = kitJson(r, "kit channel show");
  if (j.error) return { error: j.error.message };
  const list = talkOf(j.data);
  return list ? { list } : { error: "kit channel show 的格式看不懂" };
}
export async function channelSay(host, ch, text) {
  const j = kitJson(await kit(["channel", "say", ch, "--json", "--", text], SAY_TTL, host), "kit channel say");
  if (j.error) return { ok: false, kept: false, text: `沒送出：${j.error.message}` };
  const lead = typeof j.data.lead === "string" ? j.data.lead : null;
  return { ok: j.data.sent !== false, kept: true, text: `問了 #${ch}${lead ? `，${lead} 會回` : ""}` };
}
// kit office patrol's why (README kit office): words for each; one kit adds later shows as kit wrote it
export const WHY = { idle: "很久沒動靜", act: "行動該開始了", meet: "會議等回覆", overdue: "等的過了預計時間", user: "你問的話還沒回", ask: "等你回答" };

// list: taskRows (null: no machine's kit has task cards); open: the opened one's key; shown: { key, loading, data, error };
// input: the say box's InputState; onToggle(task, cx), onSay(task, cx); office: officeRow (null: no office, nothing
// shown), officeInput: its box's InputState, onOffice(cx); asks: pendingRows (the 辦公室 window), each task's questions
// with their answer buttons under its row, onAnswer(pending, text, cx); inline: the open one's card under its row
export function tasksView(t, z, list, { loading = false, open = null, shown = null, input = null, onToggle, onSay, office = null, officeInput = null, onOffice, asks = null, onAnswer, inline = true, now = Date.now() } = {}) {
  const box = v_flex().px(10).py(4).gap(2);
  if (office) {
    const waits = (list ?? []).reduce((n, x) => n + (x.asks ?? 0), 0);   // the asks on the cards below, answered there
    box.child(h_flex().gap(6).items_center().text_size(z - 2)
      .child(div().flex_1().min_w(0).text_color(t.muted).child(office.tab ? `主管：${office.boss ?? "?"}（${office.tab}）` : "還沒有主管"))
      .when(waits > 0, (el) => el.child(div().flex_none().text_color(t.dim).child(`等你 ${waits} 件`))));
    if (officeInput) box.child(h_flex().pb(4).gap(6).items_center()
      .child(Input.new(officeInput).flex_1().h(28).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground))
      .child(btn(t, z, "kit-office-say", "交給主管", { small: true, kind: "primary", on: (cx) => onOffice?.(cx) })));
    const stuck = office.stuck.filter((s) => s.why !== "ask");   // an ask is on its card with its buttons (kit 0.27.1's patrol leaves it too)
    if (stuck.length) {
      box.child(div().pt(2).text_size(z - 2).font_semibold().text_color(t.muted).child("卡住的"));
      for (const s of stuck) {
        const task = (list ?? []).find((x) => x.key === `here#${s.id}`);   // this computer's card, as the list has it
        box.child(h_flex().id(`kit-stuck-${s.id}`).px(6).py(2).gap(6).items_center().rounded(6).text_size(z - 1.5)
          .when(Boolean(task), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => onToggle?.(task, cx)))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`#${s.id} ${task?.title ?? s.text}`))
          .child(div().flex_none().text_color(t.ansi1).child(WHY[s.why] ?? s.why))
          .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(s.since ? agoText(s.since, now) : "")));
      }
    }
  }
  if (!list) return box.child(loading ? waiting(t, z - 1, "讀取中…") : div().text_size(z - 1.5).text_color(t.dim).child("這台的 kit 還沒有任務卡（要 0.23.0）"));
  if (!list.length) return box.child(div().text_size(z - 1.5).text_color(t.dim).child("現在沒有還沒做完的任務（agent 用 kit task new 開一張）"));
  const label = (text, bg) => div().flex_none().px(5).rounded(4).text_size(z - 2.5).text_color(t.background).bg(bg).child(text);
  const many = new Set(list.map((x) => x.where)).size > 1;   // say the machine only when there is more than one
  const qs = new Map();   // "<host>#<task>" -> its questions you can answer here
  for (const p of asks ?? []) if (p.task && answerable(p)) { const k = `${p.host ?? ""}#${p.task}`; qs.set(k, [...(qs.get(k) ?? []), p]); }
  for (const [channel, tasks] of groupTasks(list)) {
    box.child(div().pt(6).pb(2).text_size(z - 2).font_semibold().text_color(t.muted).child(channel === "還沒分" ? channel : `#${channel}`));
    for (const x of tasks) {
      const who = x.agents.length ? x.agents.join("、") : x.tabs.length ? x.tabs.join("、") : "沒人接";
      const isOpen = open === x.key;
      const n = x.acts?.length ?? 0;
      box.child(h_flex().id(`kit-task-${x.key}`).px(6).py(3).gap(6).items_center().rounded(6).cursor_pointer()
        .bg(isOpen ? t.raised : t.surface).hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => onToggle?.(x, cx))
        // #240: how many acts are done, a bar at the very left (green: done), the numbers beside it
        .child(h_flex().w(52).flex_none().gap(4).items_center().when(n > 0, (el) => el
          .child(div().w(24).h(4).flex_none().rounded(2).bg(tint(t.foreground, 0.10)).child(div().h_full().rounded(2).w(`${Math.round(((x.doneActs ?? 0) / n) * 100)}%`).bg(t.done)))
          .child(div().font_family(mono()).text_size(z - 2.5).text_color(t.muted).child(`${x.doneActs ?? 0}/${n}`))))
        .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(`#${x.id}`))
        .child(v_flex().flex_1().min_w(0).when(Boolean(x.forYouWhy), (el) => el.child(relLine(t, z - 2.5, x, `kit-task-rel-row-${x.key}`)))
          .child(div().min_w(0).truncate().text_size(z - 1).text_color(x.private ? t.dim : t.foreground).child(x.title || "（沒有標題）")))
        .when(x.asks > 0 && !x.stuckYou, (el) => el.child(label(`等你同意 ${x.asks} 件`, t.accent)))
        .when(Boolean(x.meets?.some((m) => m.open)), (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.muted).child(splitText(x) ?? "開會中")))
        .child(div().flex_none().text_size(z - 2).text_color(t.muted).child(`${who}${many ? ` · ${x.where}` : ""}`))
        .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(agoText(x.last?.at ?? x.at ?? x.since ?? now, now)))
        .child(pillEl(t, z, x)));
      for (const p of x.asks > 0 ? qs.get(`${x.host ?? ""}#${x.id}`) ?? [] : [])
        box.child(h_flex().ml(14).mb(2).px(8).py(4).rounded(6).border_1().border_color(t.accent).text_size(z - 1.5)
          .child(answerBox(t, z, p, askText(p), onAnswer)));
      if (isOpen && inline) box.child(cardView(t, z, x, shown?.key === x.key ? shown : { loading: true }, input, onSay, now));
    }
  }
  return box;
}

// one task's card (the office plan's 畫面 4-1): 目標, 為什麼 and 邊界 (when written), 怎麼證明, 行動 (✓ done, 等 who), its questions with their answer
// buttons (asks: pendingRows of this task, onAnswer), 會議, 格子 (cells: [{ name, address }], onCell opens one), 決定
// (the meetings' conclusions), then the talk (畫面 5-1) folded to its last lines (看全部 unfolds it), and the say box.
// The 任務 view opens it in place, 辦公室 on the right, role "task" in a window.
const FOLD = 6;
const unfolded = new Set();   // the task keys whose whole talk is shown (module code: shared by every copy)
// plain: no frame of its own (辦公室's right column is one)
const openDone = new Set();   // cards whose done acts are unfolded (this screen only)
// talk false (辦公室 with its talk beside the card, kit mod 1.103): no 討論串 here (cardTalk draws it there)
export function cardView(t, z, x, shown, input, onSay, now, { asks = [], onAnswer = null, cells = null, onCell = null, plain = false, back = null, talk = true } = {}) {
  const S = sizes(z);
  const v = plain ? v_flex().px(14).py(12).gap(10) : v_flex().ml(12).mb(8).px(8).py(8).gap(4).rounded(8).border_1().border_color(t.border);
  // kit mod 1.112 (#265, plain: 辦公室): three blocks as the CI panel's, 現在 (what it waits on, who, its goal…), 行動 k/n
  // (a row an act), 討論串 N; elsewhere one column as before (cur and the acts' list are v itself)
  const cur = plain ? v_flex().px(14).py(12).gap(8) : v;
  // a labelled row: the label in a narrow column, what it says beside it
  const field = (label, body) => h_flex().gap(8).items_start().text_size(S.body).line_height(1.45)
    .child(div().flex_none().w(plain ? 88 : 64).text_size(S.small).text_color(t.muted).child(label))
    .child(typeof body === "string" ? div().flex_1().min_w(0).text_color(t.foreground).child(body) : body);
  // not read yet, or kit didn't answer (a busy machine): what the list already has (acts, meetings, asks), a grey line
  // why the rest waits, never a lone red line in an empty card; the 5 s read fills it in
  const none = (text) => div().flex_1().min_w(0).text_color(t.dim).child(text);
  const d = shown.data ?? { acts: x.acts ?? [], meets: x.meets ?? [], thread: [], part: true, stuck: x.stuck ?? null, stuckYou: x.stuckYou === true, steps: x.steps };
  const steps = d.steps ?? actStepsOf(d.acts, d.stuck, d.stuckYou, now), flow = d.flow ?? flowOf(d.acts, steps);
  // #240 輪到你: the question the stuck act waits on (else the card's first) answered on the band, not again under 等你
  const youStep = d.stuckYou ? steps.find((s) => s.tone === "you") : null;
  // its question just answered here (kit mod 1.100): the band goes now, not after the card's next read
  const youOn = d.stuckYou && !(youStep?.ask && answeredNow(now).has(`${x.host ?? ""}|${youStep.ask}`));
  const bandAsk = youOn && onAnswer ? asks.find((p) => youStep?.ask && p.id === youStep.ask) ?? asks[0] ?? null : null;
  const rel = relLine(t, S.small, shown.data?.forYouWhy ? shown.data : x, `kit-task-rel-${x.key}`);
  if (rel) cur.child(rel);
  if (shown.loading) { if (late(shown.since, now)) cur.child(waiting(t, S.small, "讀取中…")); }   // kit mod 1.114: nothing the first second
  else if (shown.error) cur.child(div().text_size(S.small).text_color(t.muted).child(`${shown.error}：先顯示清單上的，等一下自己再讀`));
  let actsEl = null, actsN = "", talkEl = null, talkN = 0;
  {
    // kit mod 1.101 (#250 jay: 正在做，然後呢？): the card's next move on top (kit's own 在等 line below says the same wait)
    // kit mod 1.114 (plain: 辦公室): it is the card's fixed head's one line (office.js cardColumn), not here again
    if (!plain && !d.part && d.next && d.state !== "done" && !(d.next.wait && (d.stuck || youOn))) cur.child(div().id(`kit-task-next-${x.key}`).truncate().text_size(S.small).text_color(t.muted).child(d.next.text));
    // jay 12/8 #93: 有目標有行動但是沒有狀態、不知道卡在哪: kit's one sentence first, the 等你 color, no frame
    // jay 12/9 #240 「不知道誰在處理、要去哪動作」: 要你處理 (the 等你 color, its buttons below) only when kit says it is on
    // you (stuck_you, api 1.61), else 在等 in grey and 不用你處理; then who has the card
    // jay 12/9 #240 design (1209-1630): on you, an orange band on top with the question's buttons on it
    // kit mod 1.112: not a solid orange block, the CI panel's to-do line: 輪到你 in its color, the buttons under it
    if (youOn) cur.child(v_flex().id(`kit-task-you-${x.key}`).pb(8).gap(6).border_b(1).border_color(t.border)
      .child(div().text_size(S.body).font_semibold().line_height(1.45).text_color(t.foreground).child(`等你：${bandAsk ? askText(bandAsk) : d.stuck ?? "要你處理"}`))
      .when(Boolean(bandAsk), (el) => el.child(answerRow(t, z, bandAsk, onAnswer, { roomy: plain }).flex_wrap())));
    else if (!plain && !d.part && d.stuck) cur.child(h_flex().gap(8).items_start().text_size(S.body).line_height(1.45)
      .child(div().flex_none().w(plain ? 88 : 64).text_size(S.small).font_bold().text_color(t.muted).child("在等"))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(`${d.stuck} · 不用你處理`)));
    if (steps.length) cur.child(flowEl(t, S, x, flow, now));
    if ((x.tabs ?? []).length || x.agents?.length || d.owners?.length) cur.child(field("誰在做", whoRow(t, S, x, cells, now, d.said, back, d.owners)));
    if (!d.part) {
      if (d.goal) cur.child(field("目標", d.goal));   // not written yet: left out (jay 12/7 太擠)
      if (d.why) cur.child(field("為什麼", d.why));
      if (d.bounds) cur.child(field("邊界", d.bounds));
      if (d.verify) cur.child(field("怎麼證明", d.verify));
    }
    // the ones to do first; the done ones folded into one line once there are more than three (a card with 37 done and
    // 13 to go showed the 37 first: kit mod 1.48)
    const acts = d.acts, list = v_flex().flex_1().min_w(0).gap(plain ? 0 : 2), done = acts.filter((a) => a.done), fold = done.length > 3 && !openDone.has(x.key);
    // plain: the CI panel's job rows (a 14 wide mark column, a line under each)
    const rowLook = (el) => (plain ? el.px(14).py(5).border_b(1).border_color(t.border).text_size(S.name) : el.rounded(4));
    const foldRow = () => rowLook(h_flex().id(`kit-task-done-${x.key}`).gap(6).items_center().cursor_pointer().hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", stop).on_click((_e, cx) => { if (openDone.has(x.key)) openDone.delete(x.key); else openDone.add(x.key); cx.notify(); })
      .child(div().w(14).flex_none().flex().justify_center().text_color(t.done).child("✓")).child(div().text_color(t.muted).child(fold ? `▸ 做完 ${done.length} 個` : `▾ 做完 ${done.length} 個`));
    // kit's now.last is its owner's last line on the card, the same under each of its acts: quoted once, under the first
    const quoted = new Set();
    for (const a of [...acts.filter((b) => !b.done), ...(fold ? [] : done)]) {
      const wait = a.done ? [] : a.after.filter((n) => !acts.find((b) => b.k === n)?.done), st = a.done ? null : actLine(a, now);
      if (st?.said) { const q = `${st.said.at}|${st.said.text}`; if (quoted.has(q)) st.said = null; else quoted.add(q); }
      const lit = picked.get(x.key) === a.k;   // its node clicked in the chart: lit, with its proof
      list.child(rowLook(h_flex().gap(6).items_start()).when(lit, (el) => el.bg(t.selected))
        // kit mod 1.104 (#250): its cell really at it now: the turning yellow mark (1.48's at work), else ✓ / ○
        .child(a.move?.k === "moving" ? div().w(14).flex_none().flex().justify_center().pt(3).child(spin(12, t.working))
          : div().w(14).flex_none().flex().justify_center().pt(a.done ? 0 : 5).child(markEl(t, a.done ? "ok" : "idle")))   // kit mod 1.114: one set of marks
        .child(v_flex().flex_1().min_w(0).child(div().text_color(a.done ? t.muted : t.foreground).child(`#${a.k} ${a.text}`))
          .when(lit && Boolean(a.proof), (el) => el.child(div().text_size(S.meta).text_color(t.done).child(`證明：${a.proof}`)))
          // kit mod 1.114 (#234): the screenshots handed in with it (kit task act N K done --shot)
          .when((d.shots ?? []).some((p) => p.act === a.k), (el) => el.child(shotRow(t, S, x, d.shots.filter((p) => p.act === a.k), `kit-task-shots-${x.key}-${a.k}`)))
          // kit api 1.58: one line, who and 在做／等什麼／還沒動 since when; the last thing its owner said under it
          .when(Boolean(st), (el) => el.child(div().text_size(S.meta).text_color({ over: t.ansi1, doing: t.working, met: t.done }[st.tone] ?? t.muted).child(st.text))
            .when(Boolean(st.said), (e2) => e2.child(div().text_size(S.meta).text_color(t.muted).truncate()
              .child(`「${st.said.text}」${st.said.who && st.said.who !== a.now.who ? ` — ${nameOf(st.said.who, x.host ?? null)}` : ""}`))))
          // an older kit (no now): the wait on its own line, as before
          .when(!st && Boolean(a.wait) && !a.done, (el) => { const w = waitText(a.wait, now);
            return el.child(div().text_size(S.meta).text_color(w.over ? t.ansi1 : w.met ? t.done : t.muted).child(w.text)); }))
        // an older kit (no now): who and what it comes after on the right, as before
        .when(!st && Boolean(a.agent), (el) => el.child(div().flex_none().text_color(t.muted).child(a.agent)))
        .when(!st && wait.length > 0, (el) => el.child(div().flex_none().text_color(t.muted).child(`等 ${wait.join("、")}`))));
    }
    if (done.length > 3) list.child(foldRow());
    actsN = `${done.length}/${acts.length}`;
    if (acts.length && plain) actsEl = list;
    else if (acts.length) v.child(field(`行動 ${actsN}`, list));
    const rest = asks.filter((p) => p !== bandAsk);
    if (rest.length && onAnswer) {
      const qs = v_flex().flex_1().min_w(0).gap(3);
      for (const p of rest) qs.child(h_flex().gap(8).items_start().child(div().pt(7).flex_none().child(div().size(8).rounded(4).bg(t.accent))).child(answerBox(t, z, p, askText(p), onAnswer, { roomy: plain })));
      cur.child(field("等你", qs));
    }
    // a meeting (kit mod 1.46): its own faint block, the open one first in look: #m and its topic, 進行中 / 已結論 as a dot
    // and words, a cell per one asked (filled: answered), n/m, whom it asked
    if (d.meets.length) {
      const ms = v_flex().flex_1().min_w(0).gap(8);
      for (const m of d.meets) {
        const n = m.with.length, got = Math.min(m.replies, n);
        if (m.members) { ms.child(meetBox(t, S, x, m)); continue; }   // kit api 1.46: steps, who handed in what, the ways
        ms.child(v_flex().id(`kit-task-meet-${x.key}-${m.m}`).px(12).py(8).gap(6).rounded(8).bg(m.open ? t.raised : t.background).border_1().border_color(t.border)
          .child(h_flex().gap(8).items_start()
            .child(div().flex_none().pt(2).font_family(mono()).text_size(S.meta).text_color(t.dim).child(`#${m.m}`))
            .child(div().flex_1().min_w(0).text_color(m.open ? t.foreground : t.muted).child(m.topic || "（沒有題目）"))
            .child(h_flex().flex_none().gap(6).items_center().text_size(S.small).text_color(t.muted)
              .child(div().size(8).rounded(4).bg(m.open ? t.working : t.done)).child(m.open ? "進行中" : "已結論")))
          .when(n > 0, (el) => el.child(h_flex().gap(8).items_center()
            .child(h_flex().gap(2).flex_none().children(m.with.map((_, i) => div().w(16).h(4).rounded(1).bg(i < got ? t.working : t.border))))
            .child(div().flex_none().font_family(mono()).text_size(S.meta).text_color(t.muted).child(`${got}/${n}`))
            .child(div().min_w(0).truncate().text_size(S.small).text_color(t.dim).child(`問 ${m.with.map((a) => nameOf(a, x.host ?? null)).join("、")}`)))));
      }
      cur.child(field("會議", ms));
    }
    if (cells) {
      const cs = h_flex().flex_1().min_w(0).gap(4).flex_wrap().items_center();
      for (const c of cells) cs.child(onCell ? btn(t, z, `kit-task-cell-${c.address}`, c.name, plain ? { small: true, kind: "outline", on: (cx) => onCell(c.address, cx) } : { tiny: true, on: (cx) => onCell(c.address, cx) }) : div().child(c.name));
      cur.child(field("格子", cells.length ? cs : none("還沒有格子接")));
    }
    if (d.part) return finish();
    if (d.pages?.length) cur.child(field("說明頁", pagesRow(t, z, `kit-task-page-${x.key}`, d.pages, x.host ?? null)));
    if (d.shas) cur.child(field("放行", shasBox(t, S, d.shas, x.key)));
    // kit mod 1.111 (#253): a conclusion kit wrote twice (the meeting's end and its notice) shown once
    const decided = [...new Set(d.thread.filter((l) => l.kind === "meetend").map((l) => String(l.text ?? "").trim()).filter(Boolean))];
    if (decided.length) cur.child(field("決定", v_flex().flex_1().min_w(0).gap(2).children(decided.map((l) => div().text_color(t.foreground).child(l)))));
    if (talk && !plain) talkInto(t, z, x, d, now, v);
    if (talk && plain) { const tv = v_flex().px(14).py(8).gap(8); talkInto(t, z, x, d, now, tv, true); talkEl = tv; talkN = talkCount({ data: d }); }
  }
  return finish();
  // plain: the blocks in order (现在 always; 行動 when it has acts; 討論串 when it is drawn here)
  function finish() {
    if (plain) {
      v.child(frame(t, S, `kit-task-now-${x.key}`, { title: "現在", color: youOn ? t.accent : t.border }, cur));
      if (actsEl) v.child(frame(t, S, `kit-task-acts-${x.key}`, { title: `行動 ${actsN}`, color: t.done }, actsEl));
      if (talkEl) v.child(frame(t, S, `kit-task-talk-${x.key}`, { title: `討論串 ${talkN}`, color: t.border }, talkEl));
    }
    return input ? sayBox() : v;
  }
  // the say box: 辦公室's (plain) the same as the page's composer, 44 tall
  function sayBox() { return v.child(h_flex().pt(4).gap(8).items_center().when(plain, (el) => el.h(44).px(12).rounded(8).border_1().border_color(tint(t.foreground, 0.16)).bg(t.background))
    .child(Input.new(input).flex_1().when(!plain, (el) => el.h(S.row).px(12).rounded(8).border_1().border_color(t.border).bg(t.background)).text_size(S.body).text_color(t.foreground))
    .child(btn(t, z, `kit-task-say-${x.key}`, "說", { ...(plain ? { roomy: true } : { small: true }), kind: "primary", on: (cx) => onSay?.(x, cx) }))); }
}
const sysOpen = new Set();   // kit mod 1.114: the runs of system lines opened (this screen only)
// the card's 討論串: the lines said, folded to the last FOLD, then yours still on the way (sayTask), greyed
// framed: in a 討論串 block (kit mod 1.112) that says its name: only 看全部 here
function talkInto(t, z, x, d, now, v, framed = false) {
  const said = d.thread.filter((l) => !QUIET.has(l.kind)), all = unfolded.has(x.key), lines = all ? said : said.slice(-FOLD);
  if (!framed || said.length > FOLD) v.child(h_flex().pt(framed ? 0 : 6).gap(6).items_center()
    .child(div().flex_1().text_size(z - 2).font_semibold().text_color(t.muted).child(framed ? "" : `討論串${said.length ? ` ${said.length}` : ""}`))
    .when(said.length > FOLD, (el) => el.child(btn(t, z, `kit-task-all-${x.key}`, all ? "收起" : `看全部（${said.length}）`,
      { small: true, kind: "outline", on: (cx) => { if (all) unfolded.delete(x.key); else unfolded.add(x.key); cx.notify(); } }))));
  // said here, not on the card yet (sayTask): under the rest, greyed
  const yours = (saying.get(sayKey(x)) ?? []).filter((l) => now - l.at < SAY_SHOW && !said.some((m) => whoOf(m) === "你" && m.text === l.text));
  if (!said.length && !yours.length) v.child(div().text_size(z - 1.5).text_color(t.muted).child("還沒有人說話"));
  // the talk as messages: a face, the name and when, the line under it; the same one again: the line only. A line of
  // yours not answered yet (kit api 1.45) says whom it went to and that it waits; the answer is the agent's line after it
  // an agent's line in the last minute stands out a moment (the answer you waited for, kit mod 1.48)
  const who = (l) => (whoOf(l) === "你" ? { name: "你", cell: null } : whoName(l.agent, l.tab, x.host ?? null));   // kit mod 1.110: Herdr's name
  // kit mod 1.114 (#234): a line said with --shot: its pictures under it (kit writes a shot line right after it; one
  // with an act's number is that act's, under the act)
  const pics = new Map(), S = sizes(z);
  let last = null;
  for (const l of d.thread) if (l.kind !== "shot") { if (!QUIET.has(l.kind)) last = l; } else if (last && !/^\d+\|/.test(l.extra ?? "")) pics.set(last, [...(pics.get(last) ?? []), { name: l.text, act: null }]);
  let prev = null;
  const line = (l, i) => {
    const color = ["reply", "fyi", "notice"].includes(l.kind) || !SAYS[l.kind] ? t.foreground : t.muted;
    v.child(msgRow(t, `kit-task-line-${x.key}-${i}`, { name: who(l).name, cell: who(l).cell, at: l.at, now, px: 0, same: prev != null && whoOf(prev) === whoOf(l),
      on: whoOf(l) !== "你" && l.at != null && now - l.at < 60000,
      body: pics.has(l) ? v_flex().min_w(0).child(div().text_size(S.body).line_height(1.45).text_color(color).child(lineText(l))).child(shotRow(t, S, x, pics.get(l), `kit-task-shots-${x.key}-line-${i}`)) : lineText(l),
      bodyColor: color, sub: l.answered === false ? `● 已送給 ${l.extra ?? d.asking?.to ?? "接的人"} · 等回覆` : null, subColor: t.muted }));
    prev = l;
  };
  // kit mod 1.114 (ui-feel, as Linear's activity): kit's own lines and the card's events in a row one line 「N 則系統紀錄 ›」,
  // a click opens them; what people and agents said stays open
  const sys = (l) => (l.kind === "notice" || (Boolean(SAYS[l.kind]) && l.kind !== "reply" && l.kind !== "fyi")) && !pics.has(l);
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (j < lines.length && sys(lines[j])) j++;
    if (j - i < 2) { line(lines[i], i); i++; continue; }
    const k = `${x.key}|${lines[i].at ?? ""}|${lines[i].kind}|${lines[i].text.slice(0, 40)}`, on = sysOpen.has(k);
    v.child(h_flex().id(`kit-task-sys-${x.key}-${i}`).pl(S.avatar + 8).py(4).gap(6).items_center().cursor_pointer().text_size(S.small).text_color(t.muted)
      .hover((st) => st.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => { if (on) sysOpen.delete(k); else sysOpen.add(k); cx.notify(); })
      .child(markEl(t, "idle")).child(`${j - i} 則系統紀錄 ${on ? "‹" : "›"}`));
    prev = null;
    if (on) for (let m = i; m < j; m++) line(lines[m], m);
    i = j;
  }
  yours.forEach((l, i) => v.child(msgRow(t, `kit-task-saying-${x.key}-${i}`, { name: "你", at: l.at, now, px: 0, same: i > 0 || (lines.length > 0 && whoOf(lines.at(-1)) === "你"),
    body: l.text, bodyColor: t.dim, sub: l.sent ? "已送出" : "送出中…", subColor: t.dim })));
}
// kit mod 1.103 (#251): the card's talk on its own, 辦公室's column beside the card (cardView with talk false)
export function cardTalk(t, z, x, shown, now) {
  const S = sizes(z), v = v_flex().px(S.pad).py(8).gap(8);
  if (!shown.data) return v.child(shown.loading ? (late(shown.since, now) ? waiting(t, S.small, "讀取中…") : div()) : div().text_size(S.small).text_color(t.muted).child(`${shown.error ?? "還沒讀到"}：等一下自己再讀`));
  talkInto(t, z, x, shown.data, now, v);
  return v;
}
export const talkCount = (shown) => (shown?.data?.thread ?? []).filter((l) => !QUIET.has(l.kind)).length;
// #240: the four meanings' colors (jay's design): orange needs you (Herdr's blocked), yellow runs, grey waits, green
// done; red only a failure
const toneColor = (t, tone) => ({ you: t.accent, ci: t.working, run: t.working, doing: t.working, bad: t.ansi1, done: t.done }[tone] ?? t.dim);
// kit mod 1.117 (站長: 「多一點圖形流程，輔助理解」): a card's acts (#240's steps) as small dots on one line, the colors
// above: done solid green, at work turning, waiting hollow; red: the step kit's patrol says it is stuck at, a ring round
// it; then 第 N 步卡住 · done/all 做完
export function stepDots(t, S, id, steps, red = null) {
  const done = steps.filter((s) => s.tone === "done").length;
  return h_flex().id(id).flex_none().gap(3).items_center()
    .children(steps.map((s) => {
      const bad = s.k === red, c = bad ? t.ansi1 : toneColor(t, s.tone), hollow = !bad && ["wait", "idle", "stale"].includes(s.tone);
      if (!bad && (s.live || s.tone === "ci")) return spin(8, c);
      return div().size(bad ? 10 : 8).flex_none().rounded(5).when(hollow, (el) => el.border_1().border_color(t.muted)).when(!hollow, (el) => el.bg(c))
        .when(bad, (el) => el.border_2().border_color(tint(t.ansi1, 0.4)));
    }))
    .child(div().pl(4).flex_none().text_size(S.meta).text_color(red ? t.ansi1 : t.muted).child(`${red ? `第 ${red} 步卡住 · ` : ""}${done}/${steps.length} 做完`));
}
// kit mod 1.99 (#245 jay: 版面多一點流程圖): the acts as a flow chart (flowOf), left to right by what each waits on, a
// column per level, → between columns; the done ones one green node 「✓ N 個做完」 first (a click shows them as their
// own columns, and in the list below); a node: #k, a few words, whose, its state in the 1.97 colors. Hover: the whole
// text; a click lights its row below (its proof there)
const picked = new Map();   // card key -> the act whose node was clicked (this screen only)
const FLOW_W = 136, ARROW_W = 24;
function flowEl(t, S, x, flow, now) {
  const NH = 36 + Math.ceil((S.small + S.meta) * 1.5), open = openDone.has(x.key), nDone = flow.done.flat().length;
  const node = (s) => {
    const c = toneColor(t, s.tone), you = s.tone === "you", mark = { done: "✓", you: "!", bad: "✕" }[s.tone], text = stepText(s, now);
    return v_flex().id(`kit-task-node-${x.key}-${s.k}`).w(FLOW_W).h(NH).flex_none().px(8).py(6).gap(2).rounded(8).overflow_hidden().cursor_pointer()
      .border_1().border_color(s.tone === "wait" || s.tone === "idle" ? t.border : c).bg(you ? c : s.tone === "done" ? tint(c, 0.12) : t.background)
      .tooltip([`#${s.k} ${s.text}`, s.proof ? `證明：${s.proof}` : text, s.after.length ? `等 ${s.after.map((n) => `#${n}`).join("、")}` : null].filter(Boolean).join("\n"))
      .on_mouse_down("left", stop).on_click((_e, cx) => { if (picked.get(x.key) === s.k) picked.delete(x.key); else picked.set(x.key, s.k); cx.notify(); })
      .child(h_flex().h(24).gap(4).items_center()
        .when(Boolean(mark), (el) => el.child(div().flex_none().font_bold().text_color(you ? t.background : c).child(mark)))
        // CI running turns (kit mod 1.117: always, as office.js liveMark)
        // kit mod 1.104 (#250): 在做 turns too, only while its cell really works on it (s.live)
        .when(s.tone === "ci" || s.live === true, (el) => el.child(spin(14, c)))
        .child(div().flex_1().min_w(0).font_family(mono()).text_size(S.meta).font_semibold().text_color(you ? t.background : t.foreground).child(`#${s.k}`))
        .when(Boolean(s.agent), (el) => el.child(faceEl(t, S, s.agent, s.tone === "doing"))))
      .child(div().truncate().text_size(S.small).text_color(you ? t.background : s.tone === "done" ? t.muted : t.foreground).child(s.label))
      .when(Boolean(text), (el) => el.child(div().truncate().text_size(S.meta).text_color(you ? t.background : s.tone === "wait" || s.tone === "idle" ? t.muted : c).child(text)));
  };
  const lead = nDone ? [[v_flex().id(`kit-task-flow-done-${x.key}`).w(FLOW_W).h(NH).flex_none().px(8).justify_center().rounded(8).cursor_pointer()
    .bg(tint(t.done, 0.12)).border_1().border_color(t.done).hover((st) => st.bg(tint(t.done, 0.2)))
    .on_mouse_down("left", stop).on_click((_e, cx) => { if (openDone.has(x.key)) openDone.delete(x.key); else openDone.add(x.key); cx.notify(); })
    .child(div().text_size(S.small).font_semibold().text_color(t.done).child(`✓ ${nDone} 個做完 ${open ? "‹" : "›"}`))]] : [];
  const cols = [...lead, ...(open ? flow.done : []).map((c) => c.map(node)), ...flow.todo.map((c) => c.map(node))];
  const tall = Math.max(1, ...cols.map((c) => c.length)), row = h_flex().w(cols.length * FLOW_W + (cols.length - 1) * ARROW_W).items_center();
  cols.forEach((c, i) => row.when(i > 0, (el) => el.child(div().w(ARROW_W).flex_none().flex().justify_center().text_color(t.dim).child("→")))
    .child(v_flex().w(FLOW_W).flex_none().gap(6).children(c)));
  return div().id(`kit-task-flow-${x.key}`).w_full().h(tall * (NH + 6) + 8).overflow_x_scrollbar().child(row);
}
// a card's tab as Herdr's agents() names it: "t2" on the card's machine, or "home/t2" as kit wrote it
const cellAddr = (x, tab) => (tab.includes("/") || !x.host ? tab : `${x.host}/${tab}`);
// a cell's own status line (what Herdr says it is doing), on one line; none: ""
const statusLine = (terms, addr) => { const r = terms.find((y) => y?.address === addr), rep = r?.report ?? (r?.status && typeof r.status === "object" ? r.status : null);
  return String(rep?.msg ?? "").replace(/\s+/g, " ").trim(); };
// kit mod 1.104 (#250): Herdr's word on a card's cell now, for moveOf -> (cell) => { on, msg } or null (not in its list)
const cellNow = (x, ags, terms) => (c) => { const a = cellAddr(x, c), g = ags.find((y) => y.address === a);
  return g ? { on: g.status === "working", msg: g.status === "working" ? statusLine(terms, a) : "" } : null; };
// 誰在做 (#240): a face per tab (its name), a yellow ring on one whose Herdr status is working now (unknown: none, never
// made up); 「X 正在做」 or the agents, and when the card last moved. kit mod 1.101 (#250 jay: 不知道在幹嘛，也不能切過去看):
// under it, a line per working cell of what it does now (Herdr's status line for it, else its last word on this card);
// a click on its face or line goes to its terminal (jumpTo); one not in Herdr's list: its address copied.
// kit mod 1.104 (#250): owners: the cells of the acts not done (showTask), a face each too (home/t2 doing #4 wasn't one)
function whoRow(t, S, x, cells, now, said = null, back = null, owners = []) {
  const ags = agents() ?? [], names = new Map((cells ?? []).map((c) => [c.address, c.name])), seen = new Set();
  const faces = [...(x.tabs ?? []), ...(owners ?? [])].filter((tb) => !seen.has(cellAddr(x, tb)) && seen.add(cellAddr(x, tb))).map((tb) => { const a = cellAddr(x, tb), g = ags.find((y) => y.address === a); return { tb, a, name: names.get(a) ?? tb, here: Boolean(g), on: g?.status === "working" }; });
  const on = faces.filter((f) => f.on), terms = on.length ? terminals() ?? [] : [];
  const words = [on.length ? `${on.map((f) => f.name).join("、")} 正在做` : (x.agents ?? []).join("、"), x.last?.at ? agoText(x.last.at, now) : null].filter(Boolean).join(" · ");
  const go = (f, id, el) => el.id(id).cursor_pointer().on_mouse_down("left", stop).tooltip(f.here ? `切到 ${f.a}` : `${f.a} 不在這台的清單上：點一下複製位址`)
    .on_click((_e, cx) => { if (!jumpTo(f.a, x, back)) cx.write_to_clipboard(f.a); });
  const doing = (f) => statusLine(terms, f.a) || said?.[f.tb] || said?.[f.a] || "";
  const lines = on.map((f) => [f, doing(f)]).filter(([, w]) => w);
  return v_flex().flex_1().min_w(0).gap(2)
    .child(h_flex().min_w(0).gap(6).items_center().flex_wrap()
      .children(faces.map((f) => go(f, `kit-task-who-${x.key}-${f.tb}`, div().flex_none().child(faceEl(t, S, f.name, f.on)))))
      .when(Boolean(words), (el) => el.child(div().min_w(0).truncate().text_size(S.small).text_color(t.muted).child(words))))
    .children(lines.map(([f, w]) => go(f, `kit-task-doing-${x.key}-${f.tb}`, div().min_w(0).truncate().rounded(4).hover((st) => st.bg(t.hover))
      .text_size(S.small).text_color(t.muted).child(`${f.name}：${w}`))));
}
// a cell's face (誰在做): its name on a round chip, a yellow ring while Herdr says it works now
export const faceEl = (t, S, name, on) => div().h(24).min_w(24).px(5).flex_none().rounded(12).flex().items_center().justify_center().bg(t.raised)
  .text_size(S.meta - 1).font_semibold().text_color(on ? t.foreground : t.muted).when(on, (el) => el.border_2().border_color(t.working)).child(name.slice(0, 8));
// a list row's pill (pillOf): 等你 solid orange, the rest a colored outline or words
export function pillEl(t, z, x) {
  const p = x.pill ?? { text: null, tone: "wait" }, c = p.tone === "wait" ? t.muted : toneColor(t, p.tone === "run" ? "ci" : p.tone);
  const text = p.tone === "you" && x.asks > 0 ? `等你 ${x.asks} 題` : p.text ?? STATES[x.state] ?? x.state;
  return div().flex_none().px(6).rounded(8).text_size(z - 2.5).when(p.tone === "you", (el) => el.border_1().border_color(t.accent).font_semibold().text_color(t.accent))
    .when(p.tone !== "you" && p.tone !== "done", (el) => el.border_1().border_color(p.tone === "wait" ? t.border : c).text_color(c))
    .when(p.tone === "done", (el) => el.text_color(c)).child(text);
}
// a face: an agent's program icon (program: as agents() gives it) on a rounded square, else the name's first letter
export function avatar(t, size, { program = null, name = "" } = {}) {
  const S = sizes(), g = Math.round(size * 0.55);
  if (program?.icon && size < S.avatar) return program.tint ? svg(program.icon).size(size).flex_none().text_color(t.foreground) : image(program.icon).w(size).h(size).flex_none();
  const inner = program?.icon ? (program.tint ? svg(program.icon).size(g).flex_none().text_color(t.foreground) : image(program.icon).w(g).h(g).flex_none())
    : div().text_size(size >= S.avatar ? S.body : S.small - 2).font_semibold().text_color(t.muted).child([...String(name ?? "").trim()][0] ?? "?");
  return div().size(size).flex_none().rounded(size >= S.avatar ? 8 : 4).bg(t.raised).flex().items_center().justify_center().child(inner);
}
// one message-like row (a task, a line of talk, a patrol finding), as a chat app draws one: the face, the name bold and
// when (grey) on one line, the text under it; right after one by the same name (same): the text only. click: what a
// press opens (the row lights up on hover); on: the open one; right: something at the end of the name's line
// cell: the terminal's address, grey before when (kit mod 1.110: the name is Herdr's); when: the time as words, else agoText
export function msgRow(t, id, { name, face = null, at = null, now = Date.now(), body, sub = null, subColor = null, same = false, on = false, click = null, right = null, bodyColor = null, px = null, cell = null, when = null }) {
  const S = sizes();
  return h_flex().id(id).px(px ?? S.pad).pt(same ? 0 : 8).pb(4).gap(8).items_start().rounded(px === 0 ? 0 : 8)
    .when(on, (el) => el.bg(t.selected))
    .when(Boolean(click), (el) => el.cursor_pointer().hover((s) => s.bg(on ? t.selected : t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
    .child(same ? div().w(S.avatar).flex_none() : avatar(t, S.avatar, { name, ...(face ?? {}) }))
    .child(v_flex().flex_1().min_w(0)
      .when(!same, (el) => el.child(h_flex().gap(8).items_center()
        .child(div().flex_none().max_w(240).truncate().text_size(S.body).font_bold().text_color(t.foreground).child(String(name ?? "")))
        .child(div().flex_none().text_size(S.small).text_color(t.dim).child([cell, when ?? (at ? agoText(at, now) : "")].filter(Boolean).join(" · ")))
        .child(div().flex_1())
        .when(Boolean(right), (r) => r.child(right))))
      .child(typeof body === "string" ? div().text_size(S.body).line_height(1.45).text_color(bodyColor ?? t.foreground).child(body) : body)
      .when(Boolean(sub), (el) => el.child(div().text_size(S.small).text_color(subColor ?? t.muted).child(sub))));
}
// a question's text without kit's 要你同意： in front
export const askText = (p) => String(p.what ?? p.name ?? "").replace(/^要你同意[：:]\s*/, "");

// ---------- a pane's task (header.js) and the roles "task" and "newtask" (main.js) ----------
const MADE = "kit.task.made";   // { "<machine>|<terminal>": id }: what 開成任務 just made, on that header until its tab takes it
const madeKey = (host, term) => `${host ?? ""}|${String(term ?? "").split("/").pop()}`;
// the task a pane's terminal works on, from the kit status the 各機器 load keeps (machines.js; no kit call): that
// machine's row, kit api 1.31 or newer -> { host, task } (task null: none); null: an older kit, or not read yet
export function paneTask(rows, machine, term) {
  const r = (rows ?? []).find((x) => x.state === "ok" && !x.reported && (machine ? x.machine === machine : x.here));
  if (!r || apiCmp(apiOf(r.api) ?? [0, 0], [1, 31]) < 0 || !Array.isArray(r.tasks)) return null;
  const id = String(term ?? "").split("/").pop(), made = (shared(MADE) ?? {})[madeKey(machine, term)];
  return { host: machine ?? null, task: r.tasks.find((x) => x.tabs.includes(id)) ?? r.tasks.find((x) => x.id === made) ?? null };
}
export const openTask = (host, id, msg = null) =>
  openOverlay({ kind: "window", key: "kit-task", mod: "kit", props: { role: "task", host, id, ...(msg ? { msg } : {}) }, width: 420, height: 0.7 });
// ---------- 辦公室 (office.js): Herdr's one screen ----------
// The sidebar's lists are the office's left column (role "office-nav"); the terminals' block stays, and 首頁, 任務, a
// channel and a role are mod tabs in it (role "office", props.page), one tab per kind, found again by its name.
export const OFFICE = "office";          // the layout an older kit switched to (格子｜辦公室): left unused
const BACK = "kit.office.back";          // the grid layout that older kit's office was entered from
export const OPEN = "kit.office.open";   // { host, id, at? }: the task open in 辦公室 (at: a pane header's chip just asked for it)
// what each page's tab shows: { home: { v: "home" }, tasks: { v: "tasks", ch }, channel: { v: "channel", ch }, role: { v: "role", a } }
export const VIEW = "kit.office.view";
export const NAV = { id: "kit-office-nav", type: "block", content: { mod: "kit", props: { role: "office-nav" } }, size: { weight: 1 } };
// #171 三分頁: 任務 is 卡片 now (its old tab is renamed when found), 找我的 is new
export const PAGES = { home: "首頁", tasks: "任務", mine: "找我的", channel: "頻道", role: "角色" };
const OLD_NAMES = { tasks: "卡片" };   // (12/10 站長：叫「任務」；1.71–1.117 叫「卡片」的分頁改名一次)
const isToggle = (c) => c.id === "kit-office-toggle" || (c.content?.mod === "kit" && c.content?.props?.role === "office-toggle");

// a layout -> the one screen: the sidebar's Herdr lists (spaces, agents) become the office's left column (the brand and
// footer around them stay), the 格子｜辦公室 switch an older kit put in the tab bar goes; the terminals' block, the panels
// and the rest stay as they are. null: nothing to change (done already, or no lists and no switch), so it runs once.
export function officeTree(root) {
  const tree = JSON.parse(JSON.stringify(root ?? {}));
  let changed = false;
  const each = (n, f) => { if (Array.isArray(n?.children)) { f(n); n.children.forEach((c) => each(c, f)); } };
  if (!find(tree, NAV.id)) each(tree, (n) => {
    const i = n.children.findIndex((c) => c.content?.mod === "spaces");
    if (i >= 0 && !changed) { n.children[i] = JSON.parse(JSON.stringify(NAV)); changed = true; }
  });
  const nav = Boolean(find(tree, NAV.id));
  each(tree, (n) => {
    const kept = n.children.filter((c) => !isToggle(c) && !(nav && ["spaces", "agents"].includes(c.content?.mod)));
    if (kept.length !== n.children.length) { n.children = kept; changed = true; }
  });
  return changed ? tree : null;
}
// kit mod 1.111 (#253 站長: every press in the left column made another tab, the bar filled with Kit tabs): one Kit tab
// for every page; the page it shows is PAGE (shared), the tab renamed to that page's name. Herdr has no command to give a
// mod pane new props, so the pane reads PAGE itself (office.js Office.tick) and the tab is only selected and renamed.
export const PAGE = "kit.office.page";
const pageName = (name) => Object.keys(PAGES).find((k) => PAGES[k] === name || OLD_NAMES[k] === name) ?? null;
// the page the Kit tab shows: PAGE, else the page its own name says (a tab made by an older kit mod), else fallback
export const pageNow = (fallback = "home") => { const p = shared(PAGE); return typeof p === "string" && Object.hasOwn(PAGES, p) ? p : fallback; };
// the Kit tabs (a tab with a kit mod pane, named as a page), the shown one first; an older kit mod made one per page
function officeTabs() {
  const ours = new Set((panes() ?? []).filter((p) => p.mod === "kit" && !p.terminal).map((p) => p.tab));
  const tabs = (spaces() ?? []).flatMap((s) => (s.tabs ?? []).map((tb) => ({ ...tb, shown: Boolean(s.active && tb.active) }))).filter((tb) => ours.has(tb.id) && pageName(tb.name));
  return tabs.sort((a, b) => Number(b.shown) - Number(a.shown));
}
export const officeTab = () => officeTabs()[0]?.id ?? null;
// the tab showing that page now: the Kit tab while it shows it; null: not shown there (or no Kit tab yet)
export function pageTab(kind) {
  const tb = officeTabs()[0];
  return tb && pageNow(pageName(tb.name)) === kind ? tb.id : null;
}
// the page the Kit tab shows while it is the tab shown; null: another tab is (kit mod 1.113: one look, not one a page)
export function shownPage() {
  const tb = officeTabs()[0];
  return tb?.shown ? pageNow(pageName(tb.name)) : null;
}
// Herdr's bar over a mod's pane shows the pane's name, which is the mod's ("kit") until renamed: an office page's pane
// (kit, no terminal, in a tab named for a page) is named 辦公室 once; one the user renamed is left as it is
const named = new Set();
export function nameOfficePanes() {
  const tabs = new Map((spaces() ?? []).flatMap((s) => (s.tabs ?? []).map((tb) => [tb.id, tb.name])));
  const pages = new Set([...Object.values(PAGES), ...Object.values(OLD_NAMES)]);
  for (const p of panes() ?? []) {
    if (p.mod !== "kit" || p.terminal || named.has(p.pane) || (p.name != null && p.name !== "kit") || !pages.has(tabs.get(p.tab))) continue;
    named.add(p.pane); run("pane.rename", { pane: p.pane, name: "辦公室" });
  }
}
// a page shown: the one Kit tab selected and renamed to it (the other Kit tabs an older kit mod made, mod panes only,
// closed), or made once (in this computer's first space; 首頁 moved to the front)
export function openPage(kind) {
  setShared(PAGE, kind);
  const [tb, ...more] = officeTabs();
  if (tb) {
    if (tb.name !== PAGES[kind]) run("tab.rename", { id: tb.id, name: PAGES[kind] });
    run("tab.select", { id: tb.id });
    const kitOnly = (id) => (panes() ?? []).filter((p) => p.tab === id).every((p) => p.mod === "kit" && !p.terminal);
    for (const x of more) if (kitOnly(x.id)) { try { run("tab.close", { id: x.id }); } catch { /* gone meanwhile */ } }
    return;
  }
  const space = (spaces() ?? []).find((s) => !s.machine)?.id;
  run("tab.new", { name: PAGES[kind], ...(space ? { space } : {}), mod: "kit", props: { role: "office", page: kind } });
  if (kind === "home") run("tab.move", { index: 1 });   // the new tab is the selected one: moved first
}
// a pane header's task chip: 首頁 with that task's card open; false: a layout with no terminals' block (no tabs to show it in)
const hasTabs = (n) => n?.content?.tab != null || (n?.children ?? []).some(hasTabs);
export function toOffice(task) {
  if (!task || !hasTabs(layout())) return false;
  setShared(OPEN, { host: task.host ?? null, id: task.id, at: Date.now() });
  openPage("home");
  return true;
}
// a terminal shown and focused (a role, a task's cell); none: the open task's first terminal
export function focusCell(terminal = null) {
  const o = shared(OPEN), x = !terminal && o && (taskRows(machinesData()?.rows) ?? []).find((y) => y.host === o.host && y.id === o.id);
  const to = terminal ?? (x?.tabs?.[0] ? (x.host ? `${x.host}/${x.tabs[0]}` : x.tabs[0]) : null);
  if (to) run("pane.focus", { terminal: to });
}
// kit mod 1.101 (#250 jay: 切過去之後還可以切回來嗎): a card's cell shown (pane.focus), the card left open as it is and
// where it was kept: { to, host, id, tab (the 辦公室 page's tab it was open in; null: a window or not known), at }; that
// terminal's pane header shows 「‹ 回到 #N」 (header.js) until it is pressed or another jump. false: not in Herdr's list
export const JUMP = "kit.task.jump";
export function jumpTo(addr, x, tab = null) {
  if (!(agents() ?? []).some((a) => a.address === addr)) return false;
  setShared(JUMP, { to: addr, host: x.host ?? null, id: x.id, tab, page: tab ? pageNow() : null, at: Date.now() });
  run("pane.focus", { terminal: addr });
  return true;
}
// 回到 #N: its page's tab again, that page, the card asked for there again (首頁 and 卡片 drop a card once left);
// that tab gone: 首頁 with the card, else the card's window
export function backToCard() {
  const b = shared(JUMP);
  if (!b) return;
  setShared(JUMP, null);
  if (!(b.tab && (spaces() ?? []).some((s) => (s.tabs ?? []).some((tb) => tb.id === b.tab)))) { if (!toOffice({ host: b.host, id: b.id })) openTask(b.host, b.id); return; }
  setShared(OPEN, { host: b.host ?? null, id: b.id, at: Date.now() });
  if (b.page && Object.hasOwn(PAGES, b.page)) setShared(PAGE, b.page);
  run("tab.select", { id: b.tab });
}
// the layout to leave an older kit's office layout for: the one it was entered from, else jay, else the first other
export function gridName() {
  const names = layouts() ?? [];
  return [shared(BACK), "jay"].find((n) => typeof n === "string" && n !== OFFICE && names.includes(n)) ?? names.find((n) => n !== OFFICE) ?? null;
}

// props: { host, term (its terminal), address (hc's), name }
export const openNewTask = (target) => openOverlay({ kind: "dialog", modal: true, mod: "kit", props: { role: "newtask", ...target }, width: 420, height: 170 });
// kit task new --json -- <text> on that machine -> { id } or { error }
export async function newTask(host, text) {
  const j = kitJson(await kit(["task", "new", "--json", ...owner(host), "--", text], SAY_TTL, host), "kit task new");
  if (j.error) return { error: j.error.message };
  return Number.isInteger(j.data.id) ? { id: j.data.id } : { error: "kit task new 沒說編號" };
}

// role "task": one card in a window (props { host, id, msg }); role "newtask": 開成任務's dialog
export class TaskPart {
  constructor(role) { this.role = role; }
  close() {}
  init(_p, cx) {
    const p = props() ?? {};
    this.host = typeof p.host === "string" ? p.host : null;
    this.msg = p.msg && typeof p.msg.text === "string" ? p.msg : null;
    this.busy = false;
    const newOne = this.role === "newtask";
    this.input = InputState.new({ placeholder: newOne ? "這格在做的事，一句話" : "在任務上說一句…" });
    this.input.on("submit", (_e, cx) => (newOne ? this.make(cx) : this.say(cx)));
    if (newOne) { try { this.input.focus(); } catch {} return; }
    this.id = Number.isInteger(p.id) ? p.id : 0;
    this.load(cx); refreshWho();
    // kit mod 1.105 (#253): read again every 5 s, as the panel's open card (agents.js loadTask); 1.110: names every 2 s
    cx.timer.every(5000, (cx) => { if (!this.reading) this.load(cx); });
    cx.timer.every(2000, (cx) => { refreshWho(); cx.notify(); });
  }
  // as the list has it (title, state), else enough to ask its machine
  task() {
    const key = `${this.host ?? "here"}#${this.id}`;
    return (taskRows(machinesData()?.rows) ?? []).find((x) => x.host === this.host && x.id === this.id) ?? { id: this.id, host: this.host, key, title: "", state: null };
  }
  load(cx) {
    this.shown ??= { loading: true };
    const seq = (this.seq = (this.seq ?? 0) + 1);
    this.reading = true;
    cx.spawn(async (cx) => {
      const got = await showTask(this.task()).catch((e) => ({ error: String(e?.message ?? e) }));
      if (seq !== this.seq) return;   // a newer read (the one after you said a line) wins
      this.reading = false;
      if (!(got.error && this.shown?.data)) this.shown = got.error ? { error: got.error } : { data: got };   // a read again that failed keeps the card
      if (got.shots?.length) cx.spawn(async (cx) => { if (await loadShots(this.task(), got.shots)) cx.notify(); });   // kit mod 1.114 (#234)
      cx.notify();
    });
  }
  say(cx) {
    const text = this.input.value().trim();
    if (!text) return;
    this.input.set_value("");
    const sent = sayTask(this.task(), text).catch((e) => ({ ok: false, kept: false, text: `沒送出：${e?.message ?? e}` }));
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await sent;
      this.msg = { ok: r.ok, text: r.text };
      if (!r.kept) { if (!this.input.value()) this.input.set_value(text); }   // given back to send again
      else { this.load(cx); refreshPending(cx); }
      cx.notify();
    });
  }
  // kit task new there, then ask that tab to take it (kit task take works only in the tab itself: no --tab)
  make(cx) {
    const text = this.input.value().trim(), p = props() ?? {};
    if (!text || this.busy) return;
    this.busy = true; this.msg = null;
    cx.spawn(async (cx) => {
      const r = await newTask(this.host, text).catch((e) => ({ error: String(e?.message ?? e) }));
      if (r.error) { this.busy = false; this.msg = { ok: false, text: `沒開成：${r.error}` }; cx.notify(); return; }
      setShared(MADE, { ...(shared(MADE) ?? {}), [madeKey(this.host, p.term)]: r.id });
      let s;
      try { s = await hc(["send", "--json", String(p.address ?? p.term), `請 kit task take ${r.id}（站長把你在做的開成任務 #${r.id}）`]); }
      catch (e) { s = { code: 1, stderr: String(e?.message ?? e) }; }
      const why = s?.code === 0 ? null : String(s?.stderr || s?.stdout || s?.code).trim();
      refreshPending(cx);
      closeOverlay(p.overlay);
      openTask(this.host, r.id, why == null ? { ok: true, text: `開了任務 #${r.id}；已請那格跑 kit task take ${r.id}` }
        : { ok: false, text: `開了任務 #${r.id}；請那格跑 kit task take ${r.id}（沒傳到那格：${why}）` });
    });
    cx.notify();
  }
  render() {
    const t = theme(), z = fs(), close = () => closeOverlay(props()?.overlay);
    const box = v_flex().size_full().p(12).gap(8).bg(t.surface).text_size(z - 1).text_color(t.foreground);
    const note = this.msg ? div().whitespace_normal().text_size(z - 1.5).text_color(this.msg.ok ? t.done : t.ansi1).child(this.msg.text) : null;
    if (this.role === "newtask") {
      const name = typeof props()?.name === "string" ? props().name : "這格";
      return box.child(div().font_semibold().child(`把 ${name} 在做的事開成任務`))
        .child(Input.new(this.input).w_full().h(30).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground))
        .when(Boolean(note), (el) => el.child(note))
        .child(h_flex().gap(6).pt(2)
          .child(btn(t, z, "kit-newtask-ok", "開成任務", { small: true, kind: "primary", off: this.busy, on: (cx) => this.make(cx) }))
          .child(btn(t, z, "kit-newtask-cancel", "取消", { small: true, on: close })));
    }
    const x = this.task(), d = this.shown?.data, state = x.state ?? d?.state;
    return box.child(h_flex().gap(6).items_center()
      .child(div().flex_none().text_color(t.dim).child(`#${this.id}`))
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(d?.title || x.title || "（沒有標題）"))
      .when(Boolean(state), (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.muted).child(STATES[state] ?? state)))
      .child(btn(t, z, "kit-task-close", "關掉", { tiny: true, on: close })))
      .when(Boolean(note), (el) => el.child(note))
      .child(div().id("kit-task-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(cardView(t, z, x, this.shown ?? { loading: true }, this.input, (_x, cx) => this.say(cx), Date.now())));
  }
}
