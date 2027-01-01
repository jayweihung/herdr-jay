// The task cards (kit task, kit 0.23.0 / api 1.28) of every machine, from the same kit status --json the 各機器 load
// reads (machines.js taskRows), for 辦公室 (office.js): a card's talk (kit task show <id> --json on its machine) and a
// line said on it (kit task say); a line to the supervisor (kit office say, kit api 1.31: a new task). kit mod 1.135
// (#427): the Agents panel's 關係 tab, whose 任務 view listed them too, is gone.
// kit api 1.31, a pane's header (header.js): the task its terminal took (paneTask), a click opens the card in a window
// (role "task"); 開成任務 (role "newtask"): kit task new on its machine, then hc asks that tab to kit task take it.
import { div, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { props, hc, openOverlay, closeOverlay, run, layouts, panes as hostPanes, spaces as hostSpaces, exec, window, terminals as hostTerminals, appHome } from "herdr";
import * as files from "fs/promises";
import { AGENTS_DATA, kit, kitJson, btn, waiting, stop, fs, sizes, find, mono, tint, spin, answeredNow, apiAtLeast, frame, clean, late, markEl, clip, once, heldShared as shared, heldSetShared as setShared, theme, layout, watchCards, cardsOn, cardHost, agents } from "./common.js";
import { forYouOf, agoText, lineOf, actsOf, actsMore, meetsOf, shasOf, waitText, actLine, pagesOf, pageAt, apiOf, apiCmp, machinesData, taskRows, refreshPending, talkOf, actStepsOf, stepText, flowOf, nextOf, moveOf, cellOfAct, isCell, whereOf, movingTask, shotsOf, toneRank } from "./machines.js";
import { avatar, labeled, msgRow, stepDots, whereLine } from "./components.js";
export { avatar, msgRow, stepDots };   // (kit mod 1.119: they live in components.js now)
import { answerable, answerBox, answerRow } from "./graph.js";
import { wantsOf, memberChip, actChip, claudeBox } from "./task-claude.js";
import { sidebarNames, silentClaudes, shortNames, whoTable, setWho, whoName, nameOf, roleNames, roleAt, roleDefs } from "./names.js";
// kit mod 1.130 (#273): Herdr's lists once per draw or tick (common.js held), as office.js and header.js read them: 辦公室's
// left column asked panes and spaces twice a draw (shownPage), the Agents button's tick each list again (refreshWho)
const terminals = () => once("terminals", hostTerminals), panes = () => once("panes", hostPanes), spaces = () => once("spaces", hostSpaces);

export const STATES = { new: "新的", doing: "在做", review: "等人看", verify: "在驗證", done: "做完" };
const SHOW_TTL = 20000, SAY_TTL = 30000;
// what a line of the talk says, by its kind (the rest, reply / fyi / notice and newer ones: its text)
const FIELD = { state: "狀態", channel: "頻道", title: "標題", goal: "目標", verify: "怎麼證明", why: "為什麼", bounds: "邊界", level: "等級" };   // the phone's words
const SAYS = { new: (x) => `開了這張：${x.text}`, set: (x) => (x.extra === "private" ? "設成私人" : `把${FIELD[x.extra] ?? x.extra ?? ""}改成：${x.extra === "state" ? STATES[x.text] ?? x.text : x.text}`),
  page: (x) => `附了一頁：${String(x.text ?? "").split(/[\\/]/).pop()}`, give: (x) => `行動 #${String(x.extra ?? "").replace("|", " 交給 ")}`, retext: (x) => `行動 #${x.extra ?? ""} 改寫成：${x.text}`, take: () => "接下了", off: () => "放下了",
  done: (x) => `做完了${x.text ? `，下次：${x.text}` : ""}`, act: (x) => `記下行動：${x.text}`, actdone: (x) => `行動做完：${x.text}`,
  wait: (x) => { const [k, ...v] = String(x.text ?? "").split(":"); return /^[a-z]+$/.test(k) && v.length ? waitText({ kind: k, key: v.join(":") }).text : x.text; },   // time:1796693400 -> 等到 12/8 09:30
  meet: (x) => `開會：${x.text}${x.extra ? `（${x.extra.split(",").map((a) => a.trim()).filter(Boolean).join("、")}）` : ""}`, meetend: (x) => `會議結論：${x.text}` };
// on a card these are already in its title, 格子 and 行動: the talk leaves them out (jay 12/7: 記下行動 twice, time:<epoch>)
const QUIET = new Set(["new", "take", "act", "actdone", "wait", "shot", "splitdue", "everyrun"]);   // shot (kit mod 1.114): a picture under the line it came with
// kit mod 1.271 (#253): and what kit notes for itself, a word and a sha (把sent改成：b56a73…, dozens on a long task)
const quiet = (l) => QUIET.has(l.kind) || (l.kind === "set" && /^(sent|reviewed|unreviewed|byowner|event|goalcard|claude.*)$/.test(l.extra ?? ""));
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
    const names = shortNames(sidebarNames(ags, pn, sp)), w = { ...whoTable(names, pairs), ...roleNames(names, roleAt, roleDefs(shared(AGENTS_DATA))) };   // (kit mod 1.113: each of Herdr's lists once)
    setWho(w);
    return JSON.stringify(w);   // for a view that draws again only when a name changed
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
    goal: typeof d.goal === "string" ? d.goal : null, verify: typeof d.verify === "string" ? d.verify : null, actsMore: actsMore(d.acts, acts, d.acts_more),
    why: typeof d.why === "string" ? d.why : null, bounds: typeof d.bounds === "string" ? d.bounds : null, acts, meets: meetsOf(d.meets),
    proof: typeof d.proof === "string" && d.proof.trim() ? d.proof.trim().slice(0, 600) : null,   // #731: 驗證結果 (kit task done --proof)
    claude: wantsOf(d.claude),   // #927 (kit api 1.76): the model and account each member uses on this card
    members: membersIn(d.members, task.host ?? null), verified: verifiedIn(d.verified),   // #731: kit's own (kit f42bbe6b); older kit: null
    thread, said: saidBy(thread, acts), next: nextOf(acts),   // kit mod 1.101 (#250): each cell's last word here; 接著
    owners: [...new Set(acts.filter((a) => !a.done).map(cellOfAct).filter(Boolean))],   // kit mod 1.104 (#250): 誰在做 has them too
    // kit api 1.45: whom the owner's oldest line not answered yet went to (null: all answered, or an older kit)
    asking: d.asking && typeof d.asking === "object" && typeof d.asking.to === "string" ? { at: Number(d.asking.at) || null, to: d.asking.to.slice(0, 64) } : null,
    shas: shasOf(d.shas),
    // kit api 1.58: where the card is stuck now, a sentence (its first act not done nor moving); null: moving, done, an older kit
    stuck, stuckYou: d.stuck_you === true,   // kit api 1.61 (#240): the stuck spot is on jay
    steps, flow: flowOf(acts, steps, task.id),   // #240 / #245: the acts as a flow chart, worked out here, not while drawing
    // #180: the pages the card points to (its cells' 說明頁, design drafts), shown to every member
    pages: pagesOf(d.pages), ...forYouOf(d), shots: shotsOf(d.shots) };
}

// ---------- kit mod 1.114 (#234): a card's screenshots (kit 0.32.37: kit task show's shots, kit task shot) ----------
export { shotsOf };   // (machines.js: a question has them too)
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
    const far = Boolean(x.host || cardsOn());   // (#961: this computer's card kept on another machine: its path is there)
    const r = await kit(["task", "shot", String(x.id), name, far ? "--base64" : "--path"], 60000, x.host ?? null);
    if (r.code !== 0) throw new Error(clean(r.err || r.out) || `kit task shot 失敗（${r.code}）`);
    const bytes = far ? fromBase64(r.out) : await files.readFile(String(r.out).trim());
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
// a picture as big as its box lets it be, the whole of it: size_full() let the picture's own shape stretch it past the box, and it was cut
const whole = (file) => image(file).max_w_full().max_h_full();
// small pictures in a row (120×80, the whole picture inside): one on its way a grey box, one that failed says so; a
// click opens it big (role "shot", a dialog: Esc or a click closes it). big (kit mod 1.225, #1097: a question's own): one
// takes the whole width, several share it, two or more in a row
export function shotRow(t, S, x, shots, id, big = false) {
  return h_flex().id(id).pt(4).gap(6).flex_wrap().children(shots.map((s) => {
    const e = SHOTS.get(shotKey(x, s.name)), box = (big ? shots.length > 1 ? div().id(`${id}-${s.name}`).flex_1().min_w(200).h(200) : div().id(`${id}-${s.name}`).w_full().h(260) : div().id(`${id}-${s.name}`).w(120).h(80).flex_none()).rounded(6).overflow_hidden().border_1().border_color(t.border);
    if (e?.state === "ready") return box.bg(t.background).cursor_pointer().hover((st) => st.border_color(t.muted)).tooltip("點一下放大")
      .on_mouse_down("left", stop).on_click(() => openShot(e.file, `#${x.id} · ${s.name}${s.by ? ` · ${s.by}` : ""}`)).flex().items_center().justify_center().child(whole(e.file));
    if (e?.state === "failed") return box.bg(t.raised).flex().items_center().justify_center().text_size(S.meta).text_color(t.muted).tooltip(e.why ?? "").cursor_pointer().hover((st) => st.border_color(t.muted)).child(big ? "✕ 讀不到圖，按一下再試" : "✕ 讀不到圖")
      .on_mouse_down("left", stop).on_click((_e, cx) => { SHOTS.delete(shotKey(x, s.name)); const got = loadShots(x, [s]); cx.spawn(async (cx) => { await got; cx.notify(); }); cx.notify(); });   // kit mod 1.271 (#253): one failed read isn't for good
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
      .child(div().id("kit-shot-img").flex_1().min_h(0).p(12).flex().items_center().justify_center().cursor_pointer().on_click(shut)
        .child(this.file ? whole(this.file) : div().text_color(t.muted).child("沒有這張圖")));
  }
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
// kit mod 1.119 (#295 從任務打開說明頁): from { id, title } (its open task) or {} (another list in 辦公室): beside 辦公室,
// with 「‹ 回到 …」 on top (agent-page's back); its press closes the page and 辦公室 is as it was, where it was scrolled
// kit mod 1.123 (#386): 辦公室's pane is looked up (hereOffice): Herdr tells a mod its own pane only from pane.split, and
// 辦公室 is a tab, so props().pane was never there and every page opened in a tab with no way back. Such a tab (from a window,
// a pane's header) has the line too: back to the tab it was opened from
const hereTab = () => (spaces() ?? []).find((s) => s.active)?.tabs?.find((tb) => tb.active) ?? null;
export function hereOffice() {
  const tab = hereTab()?.id;
  return (tab && (panes() ?? []).find((p) => p.tab === tab && p.mod === "kit" && !p.terminal)?.pane) || null;
}
export function openPageTab(pg, host = null, from = null) {
  if (pg.url) {   // a web address: the system's browser (as the trend mod opens links)
    const p = window()?.platform;
    (p === "windows" ? exec("C:\\Windows\\System32\\rundll32.exe", ["url.dll,FileProtocolHandler", pg.url]) : exec(p === "macos" ? "/usr/bin/open" : "xdg-open", [pg.url])).catch?.(() => {});
    return;
  }
  const { dir, file, machine, term } = pageAt(pg, host);
  setShared(`agent-page/${dir}/tab`, file);
  const where = { dir, ...(machine ? { machine, term } : {}), page: file };
  const tab = hereTab(), office = from ? hereOffice() : null;
  if (office) {
    // one page beside 辦公室 at a time: the one open there goes first
    for (const p of panes() ?? []) if (p.tab === tab.id && p.mod === "agent-page") run("pane.close", { pane: p.pane });
    const title = from.title ? ` ${from.title.length > 24 ? `${from.title.slice(0, 23)}…` : from.title}` : "";
    return run("pane.split", { direction: "right", pane: office, mod: "agent-page", share: 0.5,
      props: { ...where, beside: office, back: from.id ? `回到 任務 #${from.id}${title}` : "回到 辦公室" } });
  }
  run("tab.new", { name: (pg.title ?? file.replace(/\.html?$/i, "")).slice(0, 30), mod: "agent-page",
    props: { ...where, ...(tab ? { backTab: tab.id, back: `回到 ${tab.name || "原本的分頁"}` } : {}) } });
}
// a 看說明頁 button per page (its title, cut), quiet outlines that wrap
export function pagesRow(t, z, id, pages, host = null, from = null) {
  const label = (pg) => { const s = (pg.title ?? (pg.url ? pg.url.replace(/^https?:\/\//, "") : pg.path.split("/").pop())).replace(/\.html?$/i, "").replace(/^\d{4}-?\d{2}-?\d{2}-\d{4}-/, ""); return `看說明頁：${s.length > 24 ? `${s.slice(0, 23)}…` : s}`; };
  // kit mod 1.115: pressed in a window (帶我走, a card's window): it goes, else it covers the page (Herdr draws no web page under one)
  const open = (pg) => { openPageTab(pg, host, from); const o = props()?.overlay; if (o) closeOverlay(o); };
  return h_flex().gap(6).flex_wrap().items_center().children(pages.map((pg, i) => btn(t, z, `${id}-${i}`, label(pg), { small: true, kind: "outline", on: () => open(pg) })));
}
// a meeting as kit api 1.46 says it (畫面 3-1, 3-2 on the card): the topic and its state, the 4 steps (done ones muted, the
// one now on a faint accent), one line each asked (a filled dot: handed in its way, a ring: not yet), then the ways with
// the supervisor's pick marked. Only to look at: picking one is a question in 等你. Closed: the conclusion, the rest folded
const STEPS = ["先問清楚", "各自提做法", "選做法", "寫成任務"], openMeets = new Set();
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
    : !h.reviewed ? ["送審了，還沒審查", t.muted] : !h.sent ? ["審查看過了，沒記下送審的是哪一個", t.muted] : !h.ok ? ["審查 OK 的不是最新送審的，要重看", t.ansi1]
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
  return { ok: j.data.sent !== false, kept: true, text: `記在任務 #${task.id} 了${j.data.sent === false ? "，但沒送到" : ""}${to.length ? `（送給 ${to.join("、")}）` : ""}` };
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
  return tab ? { ok: d.sent !== false, kept: true, id: made, text: d.sent === false ? `開了任務 #${id}，但沒送到主管 ${boss}（${tab}）` : `開了任務 #${id}，交給主管 ${boss}（${tab}）` }
    : { ok: false, kept: true, id: made, text: `開了任務 #${id}，但還沒有主管格來接（office.conf 設 boss=）` };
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
// kit mod 1.120 (#295 §4): the tasks done in the last 7 days on a machine, for a channel's 做完 N 個 (kit's raw list; the
// office groups it by channel off the drawing)
export async function doneTasks(host) {
  const j = kitJson(await kit(["task", "list", "--state", "done", "--since", "7d", "--json"], 15000, host), "kit task list");
  return j.error ? { error: j.error.message } : { list: Array.isArray(j.data?.tasks) ? j.data.tasks : [] };
}
// kit mod 1.177 (#656): the cards with a recurring rule (kit task list --every --json, kit 0.32.x of #656); an older kit
// refuses --every: { error }
export async function everyTasks(host) {
  const j = kitJson(await kit(["task", "list", "--every", "--json"], 15000, host), "kit task list --every");
  return j.error ? { error: j.error.message } : { list: Array.isArray(j.data?.tasks) ? j.data.tasks : [] };
}
export async function channelSay(host, ch, text) {
  const j = kitJson(await kit(["channel", "say", ch, "--json", "--", text], SAY_TTL, host), "kit channel say");
  if (j.error) return { ok: false, kept: false, text: `沒送出：${j.error.message}` };
  const lead = typeof j.data.lead === "string" ? j.data.lead : null;
  return { ok: j.data.sent !== false, kept: true, text: j.data.sent === false ? `記在 #${ch} 了，但沒送到${lead ? ` ${lead}` : ""}` : `問了 #${ch}${lead ? `，${lead} 會回` : ""}` };
}
// kit office patrol's why (README kit office): words for each; one kit adds later shows as kit wrote it
export const WHY = { idle: "很久沒動靜", act: "行動該開始了", meet: "會議等回覆", overdue: "等的過了預計時間", user: "你問的話還沒回", ask: "等你回答" };

// one task's card (the office plan's 畫面 4-1): 目標, 為什麼 and 邊界 (when written), 怎麼證明, 行動 (✓ done, 等 who), its questions with their answer
// buttons (asks: pendingRows of this task, onAnswer), 會議, 格子 (cells: [{ name, address }], onCell opens one), 決定
// (the meetings' conclusions), then the talk (畫面 5-1) folded to its last lines (看全部 unfolds it), and the say box.
// 辦公室 opens it on the right, role "task" in a window.
const FOLD = 6;
const unfolded = new Set();   // the task keys whose whole talk is shown (module code: shared by every copy)
// plain: no frame of its own (辦公室's right column is one)
const openDone = new Set();   // cards whose done acts are unfolded (this screen only)
// talk false (辦公室 with its talk beside the card, kit mod 1.103): no 討論串 here (cardTalk draws it there)
// from: the 辦公室 pane (a page opens beside the card, openPageTab); onTask(y, cx): open another task (誰在做's 正在做 #M);
// use (#927): who sets a member's or an act's Claude model and account (task-claude.js); null: only what is set shows
// flag: what kit's patrol says it is stuck at (卡住, else 在等: machines.js whereOf)
export function cardView(t, z, x, shown, input, onSay, now, { asks = [], onAnswer = null, cells = null, onCell = null, plain = false, back = null, talk = true, from = null, onTask = null, w = 0, onShots = null, flag = null, use = null, face = null } = {}) {
  const S = sizes(z);
  const v = plain ? v_flex().px(6).pb(12).gap(6) : v_flex().px(4).pb(8).gap(4);
  // kit mod 1.112 (#265, plain: 辦公室): three blocks as the CI panel's, 現在 (what it waits on, who, its goal…), 行動 k/n
  // (a row an act), 討論串 N; elsewhere one column as before (cur and the acts' list are v itself)
  // kit mod 1.274 (#1264 站長: 任務的頁面再精緻點): what is asked of you and what it is for first, its acts once (no 現在 title, the
  // same acts not drawn as a grid over their list), then who and the rest (more)
  const cur = plain ? v_flex().id(`kit-task-now-${x.key}`).px(8).pt(12).pb(4).gap(8) : v, facts = [];   // facts: what 資料 shows, a row each
  // a labelled row: the label in a narrow column, what it says beside it
  // missing: kit has nothing for it (#731: 還沒寫 in dim, so what is missing shows)
  // quiet (kit mod 1.308, #1264): under 目標 the rest is quieter, and on 辦公室's page a long one is two lines until a click (as an act's words)
  const quietText = (label, v) => { const k = `spec:${x.key}:${label}`, short = plain && w ? clip(v, Math.max(24, 2 * Math.floor((w - S.small * 4 - 48) / S.body) - 1)) : v, all = unfolded.has(k);
    return div().id(`kit-task-spec-${x.key}-${label}`).flex_1().min_w(0).text_color(t.muted)
      .when(short !== v, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip(all ? "收起" : "看全文").on_mouse_down("left", stop)
        .on_click((_e, cx) => { if (!unfolded.delete(k)) unfolded.add(k); cx.notify(); })).child(all ? v : short); };
  const field = (label, body, missing = false, quiet = false) => h_flex().gap(8).items_start().text_size(S.body).line_height(1.45)
    .child(div().flex_none().w(plain ? S.small * 4 + 12 : 64).text_size(S.small).text_color(t.muted).child(label))
    .child(quiet ? quietText(label, body) : typeof body === "string" ? div().flex_1().min_w(0).text_color(missing ? t.dim : t.foreground).child(body) : body);
  const openRow = (k, words) => div().id(`kit-task-fold-${k}`).text_size(S.small).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
    .on_mouse_down("left", stop).on_click((_e, cx) => { if (!unfolded.delete(k)) unfolded.add(k); cx.notify(); }).child(words);
  // a question to you (kit mod 1.274): the only box on the page. Its pictures over its buttons (#1097: not 通過 without having seen
  // them); one the fingerprint signs says so by its buttons (graph.js answerRow), as on 等你
  const askBox = (id, p, words) => { const own = p?.task && p.shots?.length ? p : null; if (own) onShots?.(own);
    return v_flex().id(id).p(plain ? 12 : 0).mb(plain ? 4 : 0).gap(plain ? 8 : 4).rounded(8).when(plain, (el) => el.bg(t.raised))
      .child(div().text_size(S.body).font_semibold().line_height(1.45).text_color(t.foreground).child(words))
      .children(own ? [shotRow(t, S, { host: p.host ?? null, id: p.task }, p.shots, `kit-task-ask-shots-${x.key}-${p.id}`, true)] : [])
      .children(p ? rootBits(t, S, p, p.id) : [])
      .when(Boolean(p), (el) => el.child(answerRow(t, z, p, onAnswer, { roomy: plain }).flex_wrap())); };
  const verifiedEl = (vf) => v_flex().flex_1().min_w(0).gap(2)
    .children(vf.head || vf.by ? [h_flex().min_w(0).gap(8).items_baseline().child(div().min_w(0).text_color(t.foreground).child(vf.head ?? "驗過了"))
      .when(Boolean(vf.by), (el) => el.child(div().flex_none().text_size(S.small).text_color(t.muted).child(nameOf(vf.by, x.host ?? null))))] : [])
    .children(vf.how.map(([k, w]) => h_flex().min_w(0).gap(8).items_start().text_size(S.small).text_color(t.muted)
      .child(div().w(S.small * 3 + 4).flex_none().child(k)).child(div().flex_1().min_w(0).child(w))));
  // not read yet, or kit didn't answer (a busy machine): what the list already has (acts, meetings, asks), a grey line
  // why the rest waits, never a lone red line in an empty card; the 5 s read fills it in
  const none = (text) => div().flex_1().min_w(0).text_color(t.dim).child(text);
  const d = shown.data ?? { acts: x.acts ?? [], actsMore: x.actsMore, meets: x.meets ?? [], thread: [], part: true, stuck: x.stuck ?? null, stuckYou: x.stuckYou === true, steps: x.steps };
  const steps = d.steps ?? actStepsOf(d.acts, d.stuck, d.stuckYou, now), flow = d.flow ?? flowOf(d.acts, steps, x.id);
  // #240 輪到你: the question the stuck act waits on (else the card's first) answered on the band, not again under 等你
  const youStep = d.stuckYou ? steps.find((s) => s.tone === "you") : null;
  // its question just answered here (kit mod 1.100): the band goes now, not after the card's next read
  const youOn = d.stuckYou && !(youStep?.ask && answeredNow(now).has(`${x.host ?? ""}|${youStep.ask}`));
  const bandAsk = youOn && onAnswer ? asks.find((p) => youStep?.ask && p.id === youStep.ask) ?? asks[0] ?? null : null;
  // (kit mod 1.119, #295: no 跟你的關係 line: the lists' grouping says it)
  if (shown.loading) { if (late(shown.since, now)) cur.child(waiting(t, S.small, "讀取中…")); }   // kit mod 1.114: nothing the first second
  else if (shown.error) cur.child(div().text_size(S.small).text_color(t.muted).child(`${shown.error}：先顯示清單上的，等一下自己再讀`));
  let actsEl = null, actsN = "", whoEl = null, whoN = 0, whoAt = null, talkEl = null, talkN = 0;
  {
    // kit mod 1.101 (#250 jay: 正在做，然後呢？): the card's next move on top (kit's own 在等 line below says the same wait)
    // kit mod 1.114 (plain: 辦公室): it is the card's fixed head's one line (office.js cardColumn), not here again
    if (!plain && !d.part && d.next && d.state !== "done" && !(d.next.wait && (d.stuck || youOn))) cur.child(div().id(`kit-task-next-${x.key}`).truncate().text_size(S.small).text_color(t.muted).child(d.next.text));
    // jay 12/8 #93: 有目標有行動但是沒有狀態、不知道卡在哪: kit's one sentence first, the 等你 color, no frame
    // jay 12/9 #240 「不知道誰在處理、要去哪動作」: 要你處理 (the 等你 color, its buttons below) only when kit says it is on
    // you (stuck_you, api 1.61), else 在等 in grey and 不用你處理; then who has the card
    // jay 12/9 #240 design (1209-1630): on you, an orange band on top with the question's buttons on it
    // kit mod 1.112: not a solid orange block, the CI panel's to-do line: 輪到你 in its color, the buttons under it
    if (youOn) cur.child(askBox(`kit-task-you-${x.key}`, bandAsk, `等你：${bandAsk ? askText(bandAsk) : d.stuck ?? "要你處理"}`));
    // kit mod 1.119 (#295): 在等：<plain words> in grey, 卡住 (red) only past its ETA or flagged by the patrol
    else if (!plain && !d.part && d.stuck) cur.children([whereLine(t, S, `kit-task-where-${x.key}`, whereOf({ ...x, ...d, stuckYou: false, asks: 0 }, { acts: d.acts, steps, flag, last: d.thread?.at(-1) ?? x.last, now }), now)].filter(Boolean));   // whereOf has nothing to say: no line (child(null) breaks the page)
    // its other questions (kit mod 1.274: here, not under the members a page down): the first three, the rest a press away
    const rest = onAnswer ? asks.filter((p) => p !== bandAsk) : [], allAsks = unfolded.has(`asks:${x.key}`);
    for (const p of allAsks ? rest : rest.slice(0, 3)) cur.child(askBox(`kit-task-ask-${x.key}-${p.id}`, p, askText(p)));
    if (rest.length > 3) cur.child(openRow(`asks:${x.key}`, allAsks ? "收起" : `還有 ${rest.length - 3} 題要你答 ›`));
    // #731 (jay 12/20: 任務 目標 行動 狀態 驗證結果 邊界條件，寫清楚點): the same four always, what is missing shows; 為什麼 only when
    // written. kit mod 1.274 (#1264): the ones not written in one line, not a row each; 驗證結果 in lines (身分, 在哪, 跑了)
    if (!d.part) {
      const said = [["目標", d.goal], ["邊界條件", d.bounds], ["驗收方式", d.verify]], lack = said.filter(([, v]) => !v).map(([k]) => k);
      for (const [k, v] of said) if (v) cur.child(k === "目標" ? field(k, v) : field(k, v, false, true));
      if (lack.length) cur.child(field("還沒寫", lack.join("、"), d.state === "done"));   // still open: in the text color, so it is noticed
      const vf = verifiedParts(d.verified) ?? (d.proof ? { head: d.proof, by: null, how: [] } : null);   // kit's verified; none written in it, or an older kit: the card's proof
      cur.child(field("驗證結果", vf ? verifiedEl(vf) : d.state === "done" ? "收卡時沒寫" : "還沒驗", !vf));
      if (d.why) cur.child(field("為什麼", d.why, false, true));
    }
    // the ones to do first; the done ones folded into one line once there are more than three (a card with 37 done and
    // 13 to go showed the 37 first: kit mod 1.48)
    const acts = d.acts, list = v_flex().flex_1().min_w(0).gap(plain ? 0 : 2), done = acts.filter((a) => a.done), more = d.actsMore ?? 0, doneN = done.length + more, fold = doneN > 3 && !openDone.has(x.key);
    // kit mod 1.274 (#1264): what needs a look first (on you, failed, running), as the chart; the first eight; two lines each, a click shows the whole
    const rank = new Map(steps.map((s) => [s.k, toneRank(s.tone)])), todo = acts.filter((b) => !b.done).sort((p, q) => (rank.get(p.k) ?? 9) - (rank.get(q.k) ?? 9) || p.k - q.k);
    const allTodo = unfolded.has(`todo:${x.key}`) || todo.length <= 10, tight = plain && w > 0 && w < 560;
    // Size for the longest number on this card, including folded rows so opening them moves no text.
    const chars = acts.reduce((n, a) => Math.max(n, String(a.k).length + 1), 0);
    const numWidth = Math.ceil(chars * S.meta * 0.6) + 4, lim = w ? Math.max(12, 2 * Math.floor((w - (tight ? 72 : 220) - numWidth - 8) / S.name) - 1) : 60;
    // plain: a 14 wide mark column, no line between them (kit mod 1.250)
    const rowLook = (el) => (plain ? el.px(8).py(6).rounded(8).text_size(S.name) : el.rounded(4));
    const moreRow = () => div().px(plain ? 28 : 20).py(plain ? 6 : 0).child(openRow(`todo:${x.key}`, `還有 ${todo.length - undone.length} 個還沒做 ›`));
    const foldRow = () => rowLook(h_flex().id(`kit-task-done-${x.key}`).gap(6).items_center().cursor_pointer().hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", stop).on_click((_e, cx) => { if (openDone.has(x.key)) openDone.delete(x.key); else openDone.add(x.key); cx.notify(); })
      .child(div().w(14).flex_none().flex().justify_center().text_color(t.done).child("✓")).child(div().text_color(t.muted).child(fold ? `▸ 做完 ${doneN} 個` : `▾ 做完 ${doneN} 個`));
    // kit's now.last is its owner's last line on the card, the same under each of its acts: quoted once, under the first
    const quoted = new Set();
    const undone = allTodo ? todo : todo.filter((a, i) => i < 8 || picked.get(x.key) === a.k);
    for (const a of [...undone, ...(fold ? [] : done)]) {
      if (a === done[0] && !allTodo) list.child(moreRow());
      const wait = a.done ? [] : a.after.filter((n) => acts.some((b) => b.k === n && !b.done)), st = a.done ? null : actLine(a, now);
      if (st?.said) { const q = `${st.said.at}|${st.said.text}`; if (quoted.has(q)) st.said = null; else quoted.add(q); }
      const mb = memberOf(d.members, a.agent), canUse = Boolean(use && mb && !a.done && use.seat(mb));
      const lit = picked.get(x.key) === a.k;   // its node clicked in the chart: lit, with its proof
      const ak = `act:${x.key}#${a.k}`, short = clip(a.text, lim), whole = lit || unfolded.has(ak) ? a.text : short;
      // #731: who owns it, on the right of every act; a narrow page has no room beside the words: under them (kit mod 1.274)
      const who = a.agent ? () => div().id(`kit-task-owner-${x.key}-${a.k}`).flex_none().max_w(160).truncate().text_size(tight ? S.meta : S.small).text_color(t.muted)
        .tooltip(canUse ? `${a.agent}，按一下選這個行動用哪個 model 和帳號` : a.agent)
        .when(canUse, (e2) => e2.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => use.toggle(`a:${a.k}`, cx)))
        .child(mb?.short ?? a.agent) : null;
      // its name once: kit's line starts with it too
      const own = who && plain && st && a.now?.who === a.agent ? `${nameOf(a.agent, x.host ?? null)} · ` : null, line = st && own && st.text.startsWith(own) ? st.text.slice(own.length) : st?.text;
      // The number and the words open the same act. Its status and continuation lines start under the words.
      const foldable = (el) => short === a.text ? el : el.cursor_pointer().tooltip(whole === a.text ? "收起" : "看全文").on_mouse_down("left", stop)
        .on_click((_e, cx) => { if (!unfolded.delete(ak)) unfolded.add(ak); cx.notify(); });
      list.child(rowLook(h_flex().gap(8).items_start()).when(lit, (el) => el.bg(t.selected))
        // kit mod 1.104 (#250): its cell really at it now: the turning yellow mark (1.48's at work), else ✓ / ○
        .child(a.move?.k === "moving" ? div().w(14).flex_none().flex().justify_center().pt(3).child(spin(12, t.working))
          : div().w(14).flex_none().flex().justify_center().pt(a.done ? 0 : 5).child(markEl(t, a.done ? "ok" : "idle")))   // kit mod 1.114: one set of marks
        .child(foldable(div().id(`kit-task-num-${x.key}-${a.k}`).flex_none().min_w(numWidth).whitespace_nowrap().text_right()
          .font_family(mono()).text_size(S.meta).text_color(t.muted).pt(1)).child(`#${a.k}`))
        .child(v_flex().flex_1().min_w(0).child(foldable(div().id(`kit-task-act-${x.key}-${a.k}`).text_color(a.done ? t.muted : t.foreground)).child(whole))
          .when(lit && Boolean(a.proof), (el) => el.child(div().text_size(S.meta).text_color(t.done).child(`證明：${a.proof}`)))
          // kit mod 1.114 (#234): the screenshots handed in with it (kit task act N K done --shot)
          .when((d.shots ?? []).some((p) => p.act === a.k), (el) => el.child(shotRow(t, S, x, d.shots.filter((p) => p.act === a.k), `kit-task-shots-${x.key}-${a.k}`)))
          // kit api 1.58: one line, who and 在做／等什麼／還沒動 since when; the last thing its owner said under it
          .when(Boolean(st), (el) => el.child(h_flex().min_w(0).gap(6).items_center().children(tight && who ? [who()] : [])
            .child(div().min_w(0).text_size(S.meta).text_color({ over: t.ansi1, doing: t.working, met: t.done }[st.tone] ?? t.muted).child(line)))
            .when(Boolean(st.said), (e2) => e2.child(div().text_size(S.meta).text_color(t.muted).truncate()
              .child(`「${st.said.text}」${st.said.who && st.said.who !== a.now.who ? ` — ${nameOf(st.said.who, x.host ?? null)}` : ""}`))))
          .when(tight && !st && Boolean(who), (el) => el.child(who()))
          // an older kit (no now): the wait on its own line, as before
          .when(!st && Boolean(a.wait) && !a.done, (el) => { const w = waitText(a.wait, now);
            return el.child(div().text_size(S.meta).text_color(w.over ? t.ansi1 : w.met ? t.done : t.muted).child(w.text)); })
          // #927: why its cell can't be on the model or account said for it; the choices, once opened
          .when(Boolean(a.cant) && !a.done, (el) => el.child(div().text_size(S.meta).text_color(t.ansi1).child(`指定的用不了：${a.cant}`)))
          .children([claudeBox(t, S, x, mb, a, d.claude, use)].filter(Boolean)))
        .children([actChip(t, S, x, a, mb, d.claude, use)].filter(Boolean))
        // an older kit (no now): who and what it comes after on the right, as before
        .children(who && !tight ? [who()] : [])
        .when(!st && wait.length > 0, (el) => el.child(div().flex_none().text_color(t.muted).child(`等 ${wait.join("、")}`))));
    }
    if (more > 0 && !fold) list.child(div().id(`kit-task-acts-more-${x.key}`).px(plain ? 8 : 0).py(plain ? 6 : 0).text_size(S.small).text_color(t.muted).child(`還有 ${more} 個更早做完的沒列出來`));
    if (!allTodo && (fold || !done.length)) list.child(moreRow());
    if (doneN > 3) list.child(foldRow());
    actsN = plain ? (todo.length ? (d.state === "done" ? `收的時候還有 ${todo.length} 個沒做` : `還有 ${todo.length} 個`) : "都做完了") : `${doneN}/${acts.length + more}`;
    const chart = flowEl(t, S, x, flow, now, d.members, d.actsMore);
    if (acts.length && plain) actsEl = v_flex().when(Boolean(chart), (el) => el.child(div().px(8).child(chart))).child(list);
    else if (acts.length) { if (chart) v.child(chart); v.child(field(`行動 ${actsN}`, list)); }
    // kit mod 1.278 (#1264): who is on it, once: a row each (was 誰在做, 成員 and 格子, the same people three times)
    const people = peopleOf(x, d, cells);
    whoN = people.length; whoAt = d.state === "done" ? null : lastMove(x, d, now);   // done: not 「這張 54 分鐘沒動」 (#1264)
    whoEl = membersBlock(t, S, x, people, d, { onCell, now, back, onTask, use, face, tight: !plain || tight });
    if (!plain) v.child(field("成員", v_flex().flex_1().min_w(0).gap(2).children(whoAt ? [div().text_size(S.small).text_color(t.muted).child(whoAt)] : []).child(whoEl)));
    // a meeting (kit mod 1.46): its own faint block, the open one first in look: #m and its topic, 進行中 / 已結論 as a dot
    // and words, a cell per one asked (filled: answered), n/m, whom it asked
    if (d.meets.length) {
      const ms = v_flex().flex_1().min_w(0).gap(8);
      for (const m of d.meets) {
        const n = m.with.length, got = Math.min(m.replies, n);
        if (m.members) { ms.child(meetBox(t, S, x, m)); continue; }   // kit api 1.46: steps, who handed in what, the ways
        ms.child(v_flex().id(`kit-task-meet-${x.key}-${m.m}`).px(12).py(8).gap(6).rounded(8).bg(m.open ? t.raised : t.background)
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
      facts.push(field("會議", ms));
    }
    if (d.part) return finish();
    if (d.pages?.length) facts.push(field("說明頁", pagesRow(t, z, `kit-task-page-${x.key}`, d.pages, x.host ?? null, from)));
    if (d.shas) facts.push(field("放行", shasBox(t, S, d.shas, x.key)));
    // kit mod 1.111 (#253): a conclusion kit wrote twice (the meeting's end and its notice) shown once
    const decided = [...new Set(d.thread.filter((l) => l.kind === "meetend").map((l) => String(l.text ?? "").trim()).filter(Boolean))];
    if (decided.length) facts.push(field("決定", v_flex().flex_1().min_w(0).gap(2).children(decided.map((l) => div().text_color(t.foreground).child(l)))));
    if (!plain) v.children(facts.splice(0));
    if (talk && !plain) talkInto(t, z, x, d, now, v);
    if (talk && plain) { const tv = v_flex().px(8).gap(8); talkInto(t, z, x, d, now, tv, true); talkEl = tv; talkN = talkCount({ data: d }); }
  }
  return finish();
  // plain: the blocks in order (现在 always; 行動 when it has acts; 討論串 when it is drawn here)
  function finish() {
    if (plain) {
      v.child(cur);
      if (actsEl) v.child(frame(t, S, `kit-task-acts-${x.key}`, `行動 ${actsN}`, actsEl));
      if (whoEl) v.child(frame(t, S, `kit-task-who-${x.key}`, h_flex().gap(8).items_baseline().child(whoN ? `成員 ${whoN}` : "成員").children(whoAt ? [div().text_size(S.small).font_normal().text_color(t.muted).child(whoAt)] : []), whoEl));
      if (facts.length) v.child(frame(t, S, `kit-task-more-${x.key}`, "資料", v_flex().px(8).pb(4).gap(8).children(facts)));
      if (talkEl) v.child(frame(t, S, `kit-task-talk-${x.key}`, `討論串 ${talkN}`, talkEl));
    } else v.children(facts.splice(0));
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
  const said = d.thread.filter((l) => !quiet(l)), all = unfolded.has(x.key), lines = all ? said : said.slice(-FOLD);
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
  for (const l of d.thread) if (l.kind !== "shot") { if (!quiet(l)) last = l; } else if (last && !/^\d+\|/.test(l.extra ?? "")) pics.set(last, [...(pics.get(last) ?? []), { name: l.text, act: null }]);
  let prev = null;
  const line = (l, i) => {
    const color = ["reply", "fyi", "notice"].includes(l.kind) || !SAYS[l.kind] ? t.foreground : t.muted;
    v.child(msgRow(t, `kit-task-line-${x.key}-${i}`, { name: who(l).name, cell: who(l).cell, at: l.at, now, px: 0, same: prev != null && whoOf(prev) === whoOf(l),
      on: whoOf(l) !== "你" && l.at != null && now - l.at < 60000,
      body: pics.has(l) ? v_flex().min_w(0).child(div().text_size(S.body).line_height(1.45).text_color(color).child(lineText(l))).child(shotRow(t, S, x, pics.get(l), `kit-task-shots-${x.key}-line-${i}`)) : lineText(l),
      bodyColor: color, sub: l.answered === false ? `● 問了 ${l.extra ?? d.asking?.to ?? "接的人"} · 還沒回` : null, subColor: t.muted }));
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
export const talkCount = (shown) => (shown?.data?.thread ?? []).filter((l) => !quiet(l)).length;
// #240: the four meanings' colors (jay's design): orange needs you (Herdr's blocked), yellow runs, grey waits, green
// done; red only a failure
const toneColor = (t, tone) => ({ you: t.accent, ci: t.working, run: t.working, doing: t.working, bad: t.ansi1, done: t.done }[tone] ?? t.dim);
// kit mod 1.99 (#245 jay: 版面多一點流程圖): the acts as a flow chart (flowOf), left to right by what each waits on, a
// column per level, → between columns; the done ones one green node 「✓ N 個做完」 first (a click shows them as their
// own columns, and in the list below); a node: #k, a few words, whose, its state in the 1.97 colors (kit mod 1.250: a quiet
// plate, only its mark and state line in color; the one on you alone has a line round it). Hover: the whole
// text; a click lights its row below (its proof there)
const picked = new Map();   // card key -> the act whose node was clicked (this screen only)
// kit mod 1.274 (#1264): only an order is drawn (two columns or more): acts nothing waits on are the list under it, said how
// many; the first COL_MAX of a column (#1124: 13 wait on one). null: nothing to draw
const FLOW_W = 176, ARROW_W = 24, COL_MAX = 4, LINE_H = 28;
function flowEl(t, S, x, flow, now, members = null, more = 0) {
  if (flow.todo.cols.length < 2) return null;
  const NH = 36 + Math.ceil((S.small + S.meta) * 1.5), open = openDone.has(x.key), nDone = flow.done.cols.flat().length + flow.done.loose.length + more;
  const node = (s) => {
    const c = toneColor(t, s.tone), you = s.tone === "you", mark = { done: "✓", you: "!", bad: "✕" }[s.tone], text = stepText(s, now);
    return v_flex().id(`kit-task-node-${x.key}-${s.k}`).w(FLOW_W).max_w_full().h(NH).flex_none().px(10).py(6).gap(2).rounded(8).overflow_hidden().cursor_pointer()
      .bg(picked.get(x.key) === s.k ? t.selected : t.raised).hover((st) => st.bg(t.hover)).when(you, (el) => el.border_1().border_color(c))
      .tooltip([`#${s.k} ${s.text}`, s.proof ? `證明：${s.proof}` : text, s.after.length ? `等 ${s.after.map((n) => `#${n}`).join("、")}` : null].filter(Boolean).join("\n"))
      .on_mouse_down("left", stop).on_click((_e, cx) => { if (picked.get(x.key) === s.k) picked.delete(x.key); else picked.set(x.key, s.k); cx.notify(); })
      .child(h_flex().h(24).gap(4).items_center()
        .when(Boolean(mark), (el) => el.child(div().flex_none().font_bold().text_color(c).child(mark)))
        // CI running turns (kit mod 1.117: always, as office.js liveMark)
        // kit mod 1.104 (#250): 在做 turns too, only while its cell really works on it (s.live)
        .when(s.tone === "ci" || s.live === true, (el) => el.child(spin(14, c)))
        // the number keeps its width; whose shortens (「#17」 beside the turning mark stood on end)
        .child(div().flex_none().whitespace_nowrap().font_family(mono()).text_size(S.meta).text_color(t.muted).child(`#${s.k}`))
        .when(Boolean(s.agent), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(S.meta).text_color(t.muted).child(memberOf(members, s.agent)?.short ?? s.agent))))
      .child(div().truncate().text_size(S.small).text_color(s.tone === "done" ? t.muted : t.foreground).child(s.label))
      .when(Boolean(text), (el) => el.child(div().id(`kit-task-node-${x.key}-${s.k}-st`).truncate().text_size(S.meta).text_color(["wait", "idle", "done"].includes(s.tone) ? t.muted : c).child(text)));
  };
  const levels = [...(open ? flow.done.cols : []), ...flow.todo.cols];
  const rest = (n, words) => div().h(LINE_H).flex_none().flex().items_center().px(4).text_size(S.small).text_color(t.muted).child(`還有 ${n} 項${words}`);
  const tall = Math.max(0, ...levels.map((c) => Math.min(c.length, COL_MAX) * (NH + 6) + (c.length > COL_MAX ? LINE_H + 6 : 0))),
    row = h_flex().w(levels.length * (FLOW_W + ARROW_W) - ARROW_W).items_start();
  const head = nDone ? [h_flex().id(`kit-task-flow-done-${x.key}`).h(LINE_H).flex_none().px(4).items_center().rounded(8).cursor_pointer().text_size(S.small).text_color(t.muted).hover((st) => st.bg(t.hover))
    .on_mouse_down("left", stop).on_click((_e, cx) => { if (openDone.has(x.key)) openDone.delete(x.key); else openDone.add(x.key); cx.notify(); })
    .child(`✓ ${nDone} 個做完 ${open ? "‹" : "›"}`)] : [];
  const v = v_flex().w_full().min_w(0).pb(8).children(head);
  levels.forEach((c, i) => row.when(i > 0, (el) => el.child(div().w(ARROW_W).h(NH).flex_none().flex().items_center().justify_center().text_color(t.dim).child("→")))
    .child(v_flex().w(FLOW_W).flex_none().gap(6).children(c.slice(0, COL_MAX).map((s) => node(s))).children(c.length > COL_MAX ? [rest(c.length - COL_MAX, "")] : [])));
  const loose = flow.todo.loose.length;
  return v.child(div().id(`kit-task-flow-${x.key}`).w_full().h(tall + 8).flex_none().overflow_x_scrollbar().child(row))
    .children(loose ? [rest(loose, "不分先後，在下面的清單")] : []);
}
// a card's tab as Herdr's agents() names it: "t2" on the card's machine, or "home/t2" as kit wrote it
const cellAddr = (x, tab) => (tab.includes("/") || !x.host ? tab : `${x.host}/${tab}`);
// a cell's own status line (what Herdr says it is doing), on one line; none: ""
export const statusLine = (terms, addr) => { const r = terms.find((y) => y?.address === addr), rep = r?.report ?? (r?.status && typeof r.status === "object" ? r.status : null);
  return String(rep?.msg ?? "").replace(/\s+/g, " ").trim(); };
// kit mod 1.104 (#250): Herdr's word on a card's cell now, for moveOf -> (cell) => { on, msg } or null (not in its list)
const cellNow = (x, ags, terms) => (c) => { const a = cellAddr(x, c), g = ags.find((y) => y.address === a);
  return g ? { on: g.status === "working", msg: g.status === "working" ? statusLine(terms, a) : "" } : null; };
// kit mod 1.278 (#1264): everyone on a card once -> [{ m (its member), tab, a (its cell's address, null: none known), name, took }]:
// kit's members (an older kit: who took it and the acts' owners), then the card's cells and its open acts' ones not among
// them; who took it first, then who has the most left to do
function peopleOf(x, d, cells) {
  const host = x.host ?? null, names = new Map((cells ?? []).map((c) => [c.address, c.name])), tabs = x.tabs ?? [];
  const l = (d.members ?? membersOf(x, d.acts)).map((m) => { const tab = isCell(m.tab) ? m.tab : isCell(m.name) ? m.name : null;   // 站長 and CI are members too, with no cell
    return { m, tab, a: tab ? cellAddr(x, tab) : null, name: m.short ?? (tab ? names.get(cellAddr(x, tab)) : null) ?? nameOf(m.name, host), took: m.took }; });
  // an older kit (and the list's row, before the card is read) says the role that took it and its cell apart: one of each is one agent
  const took = l.filter((p) => p.took), at = tabs.length === 1 ? cellAddr(x, tabs[0]) : null, dup = l.findIndex((p) => p.a === at);
  if (at && took.length === 1 && !took[0].a) {
    const [cell] = dup < 0 ? [] : l.splice(dup, 1), one = took[0];
    one.tab = tabs[0]; one.a = at;
    if (cell) one.m = { ...one.m, todo: [...one.m.todo, ...cell.m.todo], done: [...one.m.done, ...cell.m.done], doneN: doneOf(one.m) + doneOf(cell.m) };
  }
  for (const tab of [...tabs, ...(d.owners ?? [])]) {
    const a = cellAddr(x, tab), p = l.find((y) => y.a === a), took = tabs.includes(tab);
    if (p) p.took ||= took;
    else l.push({ m: { name: tab, tab, took, todo: [], done: [] }, tab, a, name: names.get(a) ?? nameOf(tab, host), took });
  }
  return l.map((p, i) => [p, i]).sort(([p, i], [q, j]) => Number(q.took) - Number(p.took) || q.m.todo.length - p.m.todo.length || i - j).map(([p]) => p);
}
const doneOf = (m) => m.doneN ?? m.done.length;
// a cell is at one of the card's open acts now, as kit has it (Herdr's word that it works is asked beside)
const atWork = (x, d, a) => (d.acts ?? []).some((b) => !b.done && cellOfAct(b) && cellAddr(x, cellOfAct(b)) === a && b.move?.k === "moving");
// when the card last moved: 2 分鐘前更新, or 這張 3 小時沒動 while nobody is at it
function lastMove(x, d, now) {
  const at = x.last?.at;
  if (!at) return null;
  const on = (agents() ?? []).some((g) => g.status === "working" && atWork(x, d, g.address));
  return !on && now - at > 10 * 60000 ? `這張 ${agoText(at, now).replace(/前$/, "")}沒動` : `${agoText(at, now)}更新`;
}
// 成員: a row a person: its face (a press shows its cell), its name, what it is at, its model and account, 格子 ›; a press on the
// row shows its acts. Who has nothing left to do here is folded into one line once there are more than three (#643: 33 of 35).
// kit mod 1.119 (#295): 正在做 only while its current work is this task (Herdr says it works and one of this card's open acts
// is its and moving: machines.js moveOf), a turning mark on its face and a line of what it does (Herdr's status line, else
// its last word here); at another task: 「正在做 #M 標題 ›」 (a press opens that one, onTask). A cell not in Herdr's list: its
// address copied
function membersBlock(t, S, x, people, d, { onCell, now, back, onTask, use, face, tight }) {
  const ags = agents() ?? [], acts = d.acts ?? [], said = d.said, here = (a) => atWork(x, d, a);
  const rest = people.filter((p) => !p.took && !p.m.todo.length && !(p.a && here(p.a))), fk = `who:${x.key}`, few = rest.length <= 3, all = few || unfolded.has(fk);
  const terms = once("terminals", hostTerminals) ?? [];
  let others = null;   // the other tasks, read once and only when a cell here works on something else
  const cut = (s) => (s.length > 24 ? `${s.slice(0, 23)}…` : s), quietWords = (el) => el.text_size(S.small).text_color(t.muted);
  const press = (el, on) => el.cursor_pointer().on_mouse_down("left", stop).on_click(on);
  const row = (p) => {
    const { m, a, tab, name } = p, g = a ? ags.find((y) => y.address === a) : null, working = g?.status === "working", on = working && here(a), id = tab ?? m.tab ?? m.name;
    const there = working && !on ? movingTask(others ??= (taskRows(machinesData()?.rows) ?? []).filter((y) => y.key !== x.key), a, ags, now) : null;
    const k = `who:${x.key}|${id}`, n = m.todo.length, dn = doneOf(m), can = n + dn > 0, open = can && unfolded.has(k), doing = on ? statusLine(terms, a) || said?.[tab] || said?.[a] || "" : "";
    const go = (cx) => { if (!jumpTo(a, x, back)) { if (onCell && g) onCell(a, cx); else cx.write_to_clipboard(a); } }, tip = g ? `切到 ${name}（${a}）` : `${name}（${a}）不在這台的清單上：點一下複製位址`;
    const pic = div().relative().flex_none().child(face?.(a, m.agent ?? null, name) ?? avatar(t, S.avatar, { name })).when(on, (el) => el.child(div().absolute().right(-3).bottom(-3).child(spin(12, t.working))));
    const words = [p.took ? "接的" : null, on ? "正在做" : working && !there ? "在忙" : null, n ? `手上 ${n} 個` : null, dn ? `做完 ${dn} 個` : null].filter(Boolean).join(" · ");
    const title = div().min_w(0).truncate().text_size(S.name).text_color(t.foreground).when(!tight, (el) => el.w(200).flex_none()).child(name);
    const state = h_flex().min_w(0).gap(6).items_center().children(words || !there ? [quietWords(div().flex_none().max_w_full().truncate()).when(on, (el) => el.text_color(t.foreground)).child(words || "參與")] : [])
      .children(there ? [quietWords(div().id(`kit-task-busy-${x.key}-${id}`).min_w(0).truncate()).when(Boolean(onTask), (el) => press(el.hover((s) => s.text_color(t.foreground)), (_e, cx) => onTask(there, cx)))
        .child(`正在做 #${there.id} ${cut(there.title ?? "")} ›`)] : []);
    return [h_flex().id(`kit-task-member-${x.key}-${id}`).px(8).py(4).gap(10).items_center().min_w(0).rounded(8).when(open, (el) => el.bg(t.selected))
      .when(Boolean(m.name && m.name !== name) || Boolean(a), (el) => el.tooltip([m.name !== name ? m.name : null, a].filter(Boolean).join("\n")))
      .when(can, (el) => press(el.hover((s) => s.bg(t.hover)), (_e, cx) => { if (!unfolded.delete(k)) unfolded.add(k); cx.notify(); }))
      .child(a ? press(div().id(`kit-task-who-${x.key}-${id}`).flex_none().tooltip(tip), (_e, cx) => go(cx)).child(pic) : pic)
      .child(tight ? v_flex().flex_1().min_w(0).child(title).child(state) : h_flex().flex_1().min_w(0).gap(8).items_center().child(title).child(state))
      .children([memberChip(t, S, x, m, d.claude, use)].filter(Boolean))
      .children(a ? [quietWords(div().id(`kit-task-cell-${a}`).flex_none().px(6).py(4).rounded(6).tooltip(tip)).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().on_mouse_down("left", stop)
        .on_click((_e, cx) => (onCell && g ? onCell(a, cx) : go(cx))).child("格子 ›")] : []),
    doing ? press(quietWords(div().id(`kit-task-doing-${x.key}-${id}`).ml(S.avatar + 18).mr(8).min_w(0).truncate().tooltip(tip)).hover((s) => s.text_color(t.foreground)), (_e, cx) => go(cx)).child(doing) : null,
    open ? v_flex().ml(S.avatar + 18).mr(8).pb(8).gap(4).children(acts.filter((b) => m.todo.includes(b.k)).map((b) => div().text_size(S.small).line_height(1.45).text_color(t.foreground).child(`#${b.k} ${clip(b.text, 80)}`)))
      .children(dn ? [quietWords(div().line_height(1.45)).child(`做完 ${m.done.map((b) => `#${b}`).join("、")}${dn > m.done.length ? `，還有 ${dn - m.done.length} 個` : ""}`)] : []) : null,
    claudeBox(t, S, x, m, null, d.claude, use)].filter(Boolean);
  };
  const line = (words) => quietWords(div().px(8)).child(words);
  return v_flex().flex_1().min_w(0).gap(2).children(people.filter((p) => all || !rest.includes(p)).flatMap(row))
    .children(few ? [] : [press(quietWords(div().id(`kit-task-rest-${x.key}`).px(8).py(6).rounded(8)).hover((s) => s.bg(t.hover)), (_e, cx) => { if (!unfolded.delete(fk)) unfolded.add(fk); cx.notify(); }).child(all ? "收起" : `另外 ${rest.length} 位參與過 ›`)])
    .children(people.some((p) => p.a) ? [] : [line("還沒有格子接")]);
}
// #731: a card's members -> [{ name, took, todo: [k], done: [k] }]: kit's (kit task show's members: { tab, agent, took,
// open, done }); an older kit: who took it, then each act's owner as kit wrote it (not Herdr's pane titles: a far tab
// would be named after a pane here)
const ks = (l) => (Array.isArray(l) ? l.filter((k) => Number.isInteger(k) && k > 0).slice(0, 50) : []);
// jay 12/20 03:00 (#731: 「這些請用 agents panel agent 的名字，不然很難懂」): a member is named as the Agents panel names it:
// name kit's label (「#herdr › Herdr 設計」, kit 2d8aab86), short its title or role (a face, an act's owner); the address
// (tab) only in the tooltip
const s64 = (x) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 64) : null);
// kit mod 1.224 (#733: #961 listed 審查 five times): two cells of one role, on this card or in the office, are told apart by
// address, as on the other pages (names.js roleNames)
export function membersIn(l, host = null) {
  if (!Array.isArray(l)) return null;
  const ms = l.slice(0, 60).map((m) => { const tab = s64(m?.tab), agent = s64(m?.agent), role = s64(m?.title) ?? agent ?? s64(m?.label) ?? tab;
    return { name: s64(m?.label) ?? role, short: role, role, tab, agent, took: m?.took === true, todo: ks(m?.open), done: ks(m?.done), doneN: Array.isArray(m?.done) ? m.done.length : 0 }; }).filter((m) => m.name);
  return ms.map((m) => { const at = m.tab && m.tab !== m.role ? `（${host && !m.tab.includes("/") ? `${host}/` : ""}${m.tab}）` : null;
    return at && (ms.some((o) => o !== m && o.role === m.role) || whoName(null, m.tab, host).name.endsWith(at)) ? { ...m, name: m.name + at, short: m.role + at } : m; });
}
// a cell address or a role (an act's agent, a card's tab) -> the member it is (kit's members), or null. A role two of them
// have: the first, by the role's name alone (which of them isn't known)
export const memberOf = (ms, who) => { if (!who) return null; const l = (ms ?? []).filter((m) => m.tab === who), r = l.length ? l : (ms ?? []).filter((m) => m.agent === who);
  return r.length > 1 ? { ...r[0], short: r[0].role ?? r[0].short } : r[0] ?? null; };
// kit's verified { state: done|answered|asking|none, by, how, result, at } -> its words, null: none
export function verifiedIn(v) {
  if (!v || typeof v !== "object" || !["done", "answered", "asking"].includes(v.state)) return null;
  const s = (x, n) => (typeof x === "string" && x.trim() ? x.trim().slice(0, n) : null);
  return { state: v.state, by: s(v.by, 64), how: s(v.how, 600), result: s(v.result, 600), at: Number(v.at) || null };
}
// -> { head: 通過 / 驗收題還沒答, by, how: [[label, words]] }, null: nothing written in it. The how kit asks for (身分：…；在哪：…；
// 跑了：…, #703) a line each; one written another way whole, but not kit's own 「站長驗收通過：accept-9（#9 的驗收題）」 under
// 站長驗收通過: it says nothing more (kit mod 1.292, #1264)
export function verifiedParts(v) {
  if (!v) return null;
  const m = /^\s*身分[：:]([^]*?)[；;]\s*在哪[：:]([^]*?)[；;]\s*跑了[：:]([^]*)$/.exec(v.how ?? ""), head = v.state === "asking" ? "驗收題還沒答" : v.result;
  const how = m ? [["身分", m[1]], ["在哪", m[2]], ["跑了", m[3]]].map(([k, w]) => [k, w.trim()]).filter(([, w]) => w)
    : v.how && !(head && v.how.startsWith(head) && /^(：[^\s：（]+（#\d+ 的驗收題）)?$/.test(v.how.slice(head.length))) ? [["怎麼驗", v.how]] : [];
  return head || v.by || how.length ? { head: head ?? null, by: v.state === "asking" ? null : v.by, how } : null;
}
export function membersOf(x, acts) {
  const m = new Map();
  const add = (who, f) => { const name = typeof who === "string" && who.trim() ? who.trim() : null; if (!name) return; f(m.get(name) ?? m.set(name, { name, took: false, todo: [], done: [] }).get(name)); };
  for (const a of x.agents ?? []) add(a, (e) => { e.took = true; });
  for (const a of acts ?? []) add(a.agent ?? cellOfAct(a), (e) => (a.done ? e.done : e.todo).push(a.k));
  return [...m.values()];
}
// a cell's face (誰在做): its name on a round chip, a yellow ring while Herdr says it works now
// (#731: the Agents panel's name whole, up to 160 wide: 8 letters cut 「herdr-kit-architecture」 to nothing)
export const faceEl = (t, S, name, on) => div().h(24).min_w(24).max_w(160).px(8).flex_none().rounded(12).flex().items_center().justify_center().bg(t.raised)
  .text_size(S.meta).font_semibold().text_color(on ? t.foreground : t.muted).when(on, (el) => el.border_2().border_color(t.working)).child(div().min_w(0).truncate().child(name));
// a question's text without kit's 要你同意： in front
const noId = (p) => { const s = String(p.what ?? p.name ?? ""), id = p.id ? `${p.id}：` : null; return id && s.startsWith(id) ? s.slice(id.length) : s; };   // 「key-x：要你簽：…」: its id is not for him
export const askFull = (p) => noId(p).replace(/^要你(簽章同意|簽章|簽|同意)(（(#\d+|簽章)）)?[：:]\s*/, "");
// kit mod 1.215 (#733): kit pending add --root's question is what the fingerprint signs, nine parts (kit's rootd.rs compose):
// path, sha256, sizes. Its title is root · the machine：the 用途 (an agent's words: never alone, t1h), who reviewed it and how to
// stop it under it, the rest under 看簽的全文. Only exactly those parts, the machine and the file the same in both places, on a
// question to sign named root-mac-… (t9: not any question's words), no
// control or format character (a right-to-left mark could turn the words around); anything else shows as it is
const ROOT_RUN = /^在 ([^\s｜]+) 用 root 跑 ([^（）｜]+)（用途，agent 寫的：([^｜\n]+)）｜root-mac-run v2｜機器:([^｜\n]+)｜檔:([^｜\n]+)｜sha256:[0-9a-f]{64}｜大小:\d+｜行數:(\d+)｜審查:([^｜\n]+?)(?: sha256:[0-9a-f]+)?(（[^｜\n]*）)?｜停用：(sudo launchctl bootout system\/dev\.qt\.rootd)$/;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export const rootRun = (p) => { if (!p.sign || !/^root-mac-/.test(String(p.id ?? ""))) return null; const s = askFull(p), m = s.match(ROOT_RUN); return m && !HIDDEN.test(s) && m[1] === m[4] && m[5].split("/").pop() === m[2] ? { host: m[1], file: m[2], use: m[3], lines: +m[6], review: m[7] + (m[8] ?? ""), stop: m[9] } : null; };
export const askText = (p) => { const r = rootRun(p); return r ? `root · ${r.host}：${r.use}` : askFull(p); };
const fullOpen = new Set();   // the questions whose 看簽的全文 is open (this screen only)
// what that question will do, and the signed words whole, a press away (plain words: markdown would drop a _ or a <…>): [] for any other question
export function rootBits(t, S, p, key) {
  const r = rootRun(p);
  if (!r) return [];
  const open = fullOpen.has(key);
  return [labeled(t, S, `kit-root-does-${key}`, "會做的", `用管理員權限跑 ${r.file}（${r.lines} 行）。標題那句用途是 agent 寫的`),
    labeled(t, S, `kit-root-review-${key}`, "審查", r.review), labeled(t, S, `kit-root-stop-${key}`, "停用", r.stop),
    div().id(`kit-root-full-${key}`).text_size(S.small).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { if (!fullOpen.delete(key)) fullOpen.add(key); cx.notify(); }).child(open ? "收起" : "看簽的全文"),
    open ? div().px(12).py(8).rounded(6).bg(t.raised).font_family(mono()).text_size(S.meta).line_height(1.6).text_color(t.muted).child(askFull(p)) : null].filter(Boolean);
}

// ---------- a pane's task (header.js) and the roles "task" and "newtask" (main.js) ----------
const MADE = "kit.task.made";   // { "<machine>|<terminal>": id }: what 開成任務 just made, on that header until its tab takes it
const madeKey = (host, term) => `${host ?? ""}|${String(term ?? "").split("/").pop()}`;
// the task a pane's terminal works on, from the kit status the 各機器 load keeps (machines.js; no kit call): that
// machine's row, kit api 1.31 or newer -> { host, task } (task null: none); null: an older kit, or not read yet
export function paneTask(rows, machine, term) {
  const host = cardHost(machine);   // (#961) a cell on the cards' machine: its cards are in this computer's row
  const r = (rows ?? []).find((x) => x.state === "ok" && !x.reported && (host ? x.machine === host : x.here));
  if (!r || apiCmp(apiOf(r.api) ?? [0, 0], [1, 31]) < 0 || !Array.isArray(r.tasks)) return null;
  const id = String(term ?? "").split("/").pop(), made = (shared(MADE) ?? {})[madeKey(machine, term)];
  return { host, task: r.tasks.find((x) => x.tabs.includes(machine && !host ? `${machine}/${id}` : id)) ?? r.tasks.find((x) => x.id === made) ?? null };
}
export const openTask = (host, id, msg = null) =>
  openOverlay({ kind: "window", key: "kit-task", mod: "kit", props: { role: "task", host: cardHost(host), id, ...(msg ? { msg } : {}) }, width: 420, height: 0.7 });
// ---------- 辦公室 (office.js): Herdr's one screen ----------
// The sidebar's lists are the office's left column (role "office-nav"); the terminals' block stays, and 首頁, 任務, a
// channel and a role are mod tabs in it (role "office", props.page), one tab per kind, found again by its name.
export const OFFICE = "office";          // the layout an older kit switched to (格子｜辦公室): left unused
const BACK = "kit.office.back";          // the grid layout that older kit's office was entered from
export const OPEN = "kit.office.open";   // { host, id, at? }: the task open in 辦公室 (at: a pane header's chip just asked for it)
// what each page's tab shows: { home: { v: "home" }, tasks: { v: "tasks", ch }, channel: { v: "channel", ch }, role: { v: "role", a } }
export const VIEW = "kit.office.view";
export const NAV = { id: "kit-office-nav", type: "block", content: { mod: "kit", props: { role: "office-nav" } }, size: { weight: 1 } };
// kit mod 1.119 (#283 站長「照這個做」: only two pages): 等你 (首頁 and 找我的 in one, home: it opens first) and 任務 (卡住,
// CI, 早報 there); a channel and a role are views the left column opens. An older tab named for a page that is gone is
// renamed once (卡片 → 任務 in 1.117; 首頁, 找我的 → 等你 now), a second one closed
export const PAGES = { home: "等你", tasks: "任務", channel: "頻道", role: "角色" };
const OLD_NAMES = { home: ["首頁", "找我的"], tasks: ["卡片"] };
const OLD_KINDS = { mine: "home" };   // a page kept by an older kit mod (PAGE, a tab's props.page)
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
const pageName = (name) => Object.keys(PAGES).find((k) => PAGES[k] === name || (OLD_NAMES[k] ?? []).includes(name)) ?? null;
export const kindOf = (k) => OLD_KINDS[k] ?? k;
// the page the Kit tab shows: PAGE, else the page its own name says (a tab made by an older kit mod), else fallback
export const pageNow = (fallback = "home") => { const p = kindOf(shared(PAGE)); return typeof p === "string" && Object.hasOwn(PAGES, p) ? p : kindOf(fallback); };
// the Kit tabs (a tab with a kit mod pane, named as a page), the shown one first; an older kit mod made one per page.
// Kit mod 1.297 (#253): this computer's own; another computer's is in this window too (its spaces are), and is that
// computer's to name and close: turned from here, both went by one name, and one that takes no layout from this one said
// "Layout not saved" at every start. any: another computer's too (this one with no space of its own: always)
function officeTabs(any = false) {
  const ours = new Set((panes() ?? []).filter((p) => p.mod === "kit" && !p.terminal).map((p) => p.tab));
  const all = spaces() ?? [], own = all.filter((s) => !s.machine);
  const tabs = (any || !own.length ? all : own).flatMap((s) => (s.tabs ?? []).map((tb) => ({ ...tb, shown: Boolean(s.active && tb.active) }))).filter((tb) => ours.has(tb.id) && pageName(tb.name));
  return tabs.sort((a, b) => Number(b.shown) - Number(a.shown));
}
export const officeTab = (any = false) => officeTabs(any)[0]?.id ?? null;
// the tab showing that page now: the Kit tab while it shows it; null: not shown there (or no Kit tab yet)
export function pageTab(kind) {
  const tb = officeTabs()[0];
  return tb && pageNow(pageName(tb.name)) === kind ? tb.id : null;
}
// the page the Kit tab shows while it is the tab shown; null: another tab is (kit mod 1.113: one look, not one a page)
export function shownPage() {
  const tb = officeTabs(true)[0];
  return tb?.shown ? pageNow(pageName(tb.name)) : null;
}
// Herdr's bar over a mod's pane shows the pane's name, which is the mod's ("kit") until renamed: an office page's pane
// (kit, no terminal, in a tab named for a page) is named 辦公室 once; one the user renamed is left as it is
const named = new Set();
export function nameOfficePanes() {
  const tabs = new Map((spaces() ?? []).filter((s) => !s.machine).flatMap((s) => (s.tabs ?? []).map((tb) => [tb.id, tb.name])));
  const pages = new Set([...Object.values(PAGES), ...Object.values(OLD_NAMES).flat()]);
  for (const p of panes() ?? []) {
    if (p.mod !== "kit" || p.terminal || named.has(p.pane) || (p.name != null && p.name !== "kit") || !pages.has(tabs.get(p.tab))) continue;
    named.add(p.pane); run("pane.rename", { pane: p.pane, name: "辦公室" });
  }
}
// a page shown: the one Kit tab selected and renamed to it (the other Kit tabs an older kit mod made, mod panes only,
// closed), or made once (in this computer's first space; 首頁 moved to the front)
export function openPage(kind) {
  kind = kindOf(kind);
  setShared(PAGE, kind);
  if (tidyTabs(kind, true)) return;
  const all = spaces(), space = (all ?? []).find((s) => !s.machine)?.id;
  // kit mod 1.256 (#253): Herdr just installed has no space: one is made first (run in order; the tab goes to the one shown)
  if (all && !all.length) run("space.new", {});
  run("tab.new", { name: PAGES[kind], ...(space ? { space } : {}), mod: "kit", props: { role: "office", page: kind } });
  if (kind === "home") run("tab.move", { index: 1 });   // the new tab is the selected one: moved first
}
// the one Kit tab named for its page (kind: the one it shows now; an older name, 首頁 or 找我的, renamed once), the other
// Kit tabs an older kit mod made (mod panes only) closed; select: that one selected first -> that tab, or null when there is none (kit mod 1.119: also
// when the mod loads, oneScreen)
export function tidyTabs(kind = null, select = false) {
  const [tb, ...more] = officeTabs();
  if (!tb) return null;
  const want = PAGES[kindOf(kind ?? pageNow(pageName(tb.name)))];
  if (want && tb.name !== want) run("tab.rename", { id: tb.id, name: want });
  if (select) run("tab.select", { id: tb.id });
  const kitOnly = (id) => (panes() ?? []).filter((p) => p.tab === id).every((p) => p.mod === "kit" && !p.terminal);
  for (const x of more) if (kitOnly(x.id)) { try { run("tab.close", { id: x.id }); } catch { /* gone meanwhile */ } }
  return tb;
}
// a pane header's task chip (kit mod 1.119: and 帶我走, a toast): 任務 with that task's card open; false: a layout with no terminals' block (no tabs to show it in)
const hasTabs = (n) => n?.content?.tab != null || (n?.children ?? []).some(hasTabs);
export function toOffice(task) {
  if (!task || !hasTabs(layout())) return false;
  setShared(OPEN, { host: task.host ?? null, id: task.id, at: Date.now() });
  openPage("tasks");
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
// 回到 #N: its page's tab again, that page, the card asked for there again (等你 and 任務 drop a card once left);
// that tab gone: 任務 with the card, else the card's window
export function backToCard() {
  const b = shared(JUMP);
  if (!b) return;
  setShared(JUMP, null);
  if (!(b.tab && (spaces() ?? []).some((s) => (s.tabs ?? []).some((tb) => tb.id === b.tab)))) { if (!toOffice({ host: b.host, id: b.id })) openTask(b.host, b.id); return; }
  setShared(OPEN, { host: b.host ?? null, id: b.id, at: Date.now() });
  if (b.page && Object.hasOwn(PAGES, kindOf(b.page))) setShared(PAGE, kindOf(b.page));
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
  close() { this.watch?.stop(); }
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
    // 1.174 (#633): a card of this computer is read when its file changes; the 5 s tick only every 60 s then (a change missed)
    // (a change while a read is under way: read once more after it)
    this.watch = this.host ? null : watchCards(cx, (ids, cx) => { if (!ids || ids.includes(this.id)) { if (this.reading) this.again = true; else this.load(cx); } });
    cx.timer.every(5000, (cx) => { if (!this.reading && (!this.watch?.live(this.id) || Date.now() - (this.loadedAt ?? 0) >= 60000)) this.load(cx); });
    // (#891: drawn again only when a name changed or the minute turned)
    let seen = "";
    cx.timer.every(2000, (cx) => { const now = `${refreshWho()}|${Math.floor(Date.now() / 60000)}`; if (now !== seen) { seen = now; cx.notify(); } });
  }
  // as the list has it (title, state), else enough to ask its machine
  task() {
    const key = `${this.host ?? "here"}#${this.id}`;
    return (taskRows(machinesData()?.rows) ?? []).find((x) => x.host === this.host && x.id === this.id) ?? { id: this.id, host: this.host, key, title: "", state: null };
  }
  load(cx) {
    this.shown ??= { loading: true };
    const seq = (this.seq = (this.seq ?? 0) + 1);
    this.reading = true; this.loadedAt = Date.now();
    cx.spawn(async (cx) => {
      const got = await showTask(this.task()).catch((e) => ({ error: String(e?.message ?? e) }));
      if (seq !== this.seq) return;   // a newer read (the one after you said a line) wins
      this.reading = false;
      if (this.again) { this.again = false; this.load(cx); }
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
      const r = await newTask(cardHost(this.host), text).catch((e) => ({ error: String(e?.message ?? e) }));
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
      .child(btn(t, z, "kit-task-close", "關掉", { small: true, kind: "outline", on: close })))
      .when(Boolean(note), (el) => el.child(note))
      .child(div().id("kit-task-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(cardView(t, z, x, this.shown ?? { loading: true }, this.input, (_x, cx) => this.say(cx), Date.now(), { onTask: (y) => openTask(y.host ?? null, y.id) })));
  }
}
