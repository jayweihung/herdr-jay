// The 關係 tab's 任務 view (agents.js): the task cards (kit task, kit 0.23.0 / api 1.28) of every machine, from the
// same kit status --json the 各機器 load reads (machines.js taskRows), grouped by channel, one line each. A click opens
// one in place: its talk (kit task show <id> --json on its machine) and a box to say a line on it (kit task say).
// This computer's kit api 1.31 (its office): a box at the top hands a line to the supervisor (kit office say, a new
// task), the supervisor named above it, and what its patrol finds stuck (machines.js officeRow) below it.
import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { kit, kitJson, btn, waiting, stop } from "./common.js";
import { agoText, lineOf, actsOf } from "./machines.js";

export const STATES = { new: "新的", doing: "在做", review: "等人看", verify: "在驗證", done: "做完" };
const SHOW_TTL = 20000, SAY_TTL = 30000;
// what a line of the talk says, by its kind (the rest, reply / fyi / notice and newer ones: its text)
const SAYS = { new: (x) => `開了這張：${x.text}`, set: (x) => `把${x.extra ?? ""}改成：${x.text}`, take: () => "接下了", off: () => "放下了",
  done: (x) => `做完了${x.text ? `，下次：${x.text}` : ""}`, act: (x) => `記下行動：${x.text}`, actdone: (x) => `行動做完：${x.text}` };
export const lineText = (x) => (SAYS[x.kind] ?? ((y) => y.text))(x);
// who said it: its agent, else its tab, else you
export const whoOf = (x) => x.agent ?? x.tab ?? "你";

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

// kit task show <id> --json on its machine -> { goal, verify, acts, thread } or { error }
export async function showTask(task) {
  const j = kitJson(await kit(["task", "show", String(task.id), "--json"], SHOW_TTL, task.host), "kit task show");
  if (j.error) return { error: j.error.message };
  const d = j.data;
  return { goal: typeof d.goal === "string" ? d.goal : null, verify: typeof d.verify === "string" ? d.verify : null, acts: actsOf(d.acts),
    thread: Array.isArray(d.thread) ? d.thread.slice(-200).map(lineOf).filter(Boolean) : [] };
}
// kit task say <id> "<text>" --json on its machine -> { ok, kept, text } (kept: kit wrote it on the card; text: the
// 任務 message, like 傳話's)
export async function sayTask(task, text) {
  const j = kitJson(await kit(["task", "say", String(task.id), "--json", "--", text], SAY_TTL, task.host), "kit task say");
  if (j.error) return { ok: false, kept: false, text: `沒送出：${j.error.message}` };
  const to = Array.isArray(j.data.to) ? j.data.to.filter((x) => typeof x === "string") : [];
  return { ok: j.data.sent !== false, kept: true, text: `記在任務 #${task.id} 了${to.length ? `（送給 ${to.join("、")}）` : ""}` };
}

// kit office say "<text>" --json on this computer -> { ok, kept, text } (kept: a task was made), like sayTask's
export async function sayOffice(text) {
  const j = kitJson(await kit(["office", "say", "--json", "--", text], SAY_TTL), "kit office say");
  if (j.error) return { ok: false, kept: false, text: `沒送出：${j.error.message}` };
  const d = j.data, id = Number.isInteger(d.id) ? d.id : "?", boss = typeof d.boss === "string" ? d.boss : "", tab = typeof d.tab === "string" ? d.tab : null;
  return tab ? { ok: d.sent !== false, kept: true, text: `開了任務 #${id}，交給主管 ${boss}（${tab}）` }
    : { ok: false, kept: true, text: `開了任務 #${id}，還沒有主管格（office.conf 設 boss=）` };
}
const WHY = { idle: "很久沒動靜", ask: "等你同意超過 1 小時", act: "行動該開始了" };

// list: taskRows (null: no machine's kit has task cards); open: the opened one's key; shown: { key, loading, data, error };
// input: the say box's InputState; onToggle(task, cx), onSay(task, cx); office: officeRow (null: no office, nothing
// shown), officeInput: its box's InputState, onOffice(cx)
export function tasksView(t, z, list, { loading = false, open = null, shown = null, input = null, onToggle, onSay, office = null, officeInput = null, onOffice, now = Date.now() } = {}) {
  const box = v_flex().px(10).py(4).gap(2);
  if (office) {
    box.child(div().text_size(z - 2).text_color(t.muted).child(office.tab ? `主管：${office.boss ?? "?"}（${office.tab}）` : "還沒有主管"));
    if (officeInput) box.child(h_flex().pb(4).gap(6).items_center()
      .child(Input.new(officeInput).flex_1().h(28).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground))
      .child(btn(t, z, "kit-office-say", "交給主管", { small: true, kind: "primary", on: (cx) => onOffice?.(cx) })));
    if (office.stuck.length) {
      box.child(div().pt(2).text_size(z - 2).font_semibold().text_color(t.muted).child("卡住的"));
      for (const s of office.stuck) {
        const task = (list ?? []).find((x) => x.key === `here#${s.id}`);   // this computer's card, as the list has it
        box.child(h_flex().id(`kit-stuck-${s.id}`).px(6).py(2).gap(6).items_center().rounded(6).text_size(z - 1.5)
          .when(Boolean(task), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => onToggle?.(task, cx)))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`#${s.id} ${task?.title ?? s.text}`))
          .child(div().flex_none().text_color(t.blocked).child(WHY[s.why] ?? s.why))
          .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(s.since ? agoText(s.since, now) : "")));
      }
    }
  }
  if (!list) return box.child(loading ? waiting(t, z - 1, "讀取中…") : div().text_size(z - 1.5).text_color(t.dim).child("這台的 kit 還沒有任務卡（要 0.23.0）"));
  if (!list.length) return box.child(div().text_size(z - 1.5).text_color(t.dim).child("現在沒有還沒做完的任務（agent 用 kit task new 開一張）"));
  const color = { new: t.muted, doing: t.working, review: t.blocked, verify: t.accent, done: t.done };
  const label = (text, bg) => div().flex_none().px(5).rounded(4).text_size(z - 2.5).text_color(t.background).bg(bg).child(text);
  const many = new Set(list.map((x) => x.where)).size > 1;   // say the machine only when there is more than one
  for (const [channel, tasks] of groupTasks(list)) {
    box.child(div().pt(6).pb(2).text_size(z - 2).font_semibold().text_color(t.muted).child(channel === "還沒分" ? channel : `#${channel}`));
    for (const x of tasks) {
      const who = x.agents.length ? x.agents.join("、") : x.tabs.length ? x.tabs.join("、") : "沒人接";
      const isOpen = open === x.key;
      box.child(h_flex().id(`kit-task-${x.key}`).px(6).py(3).gap(6).items_center().rounded(6).cursor_pointer()
        .bg(isOpen ? t.raised : t.surface).hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => onToggle?.(x, cx))
        .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(`#${x.id}`))
        .child(div().flex_1().min_w(0).truncate().text_size(z - 1).text_color(x.private ? t.dim : t.foreground).child(x.title || "（沒有標題）"))
        .child(label(STATES[x.state] ?? x.state, color[x.state] ?? t.muted))
        .when(x.asks > 0, (el) => el.child(label(`等你同意 ${x.asks} 件`, t.ansi1)))
        .when(Boolean(x.acts?.some((a) => !a.done)), (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.muted)
          .child(`行動 ${x.acts.filter((a) => a.done).length}/${x.acts.length}`)))
        .child(div().flex_none().text_size(z - 2).text_color(t.muted).child(`${who}${many ? ` · ${x.where}` : ""}`))
        .child(div().flex_none().text_size(z - 2).text_color(t.dim).child(agoText(x.last?.at ?? x.at ?? x.since ?? now, now))));
      if (isOpen) box.child(cardView(t, z, x, shown?.key === x.key ? shown : { loading: true }, input, onSay, now));
    }
  }
  return box;
}

function cardView(t, z, x, shown, input, onSay, now) {
  const v = v_flex().ml(14).mb(6).px(8).py(6).gap(3).rounded(6).border_1().border_color(t.border);
  if (shown.loading) v.child(waiting(t, z - 1, "讀取中…"));
  else if (shown.error) v.child(div().text_size(z - 1.5).text_color(t.ansi1).child(shown.error));
  else {
    const d = shown.data;
    if (d.goal) v.child(div().text_size(z - 1.5).text_color(t.muted).child(`目標：${d.goal}`));
    if (d.verify) v.child(div().text_size(z - 1.5).text_color(t.muted).child(`怎麼驗證：${d.verify}`));
    const acts = d.acts;
    if (acts.length) v.child(div().pt(2).text_size(z - 2).font_semibold().text_color(t.muted).child("行動"));
    for (const a of acts) {
      const wait = a.done ? [] : a.after.filter((n) => !acts.find((b) => b.k === n)?.done);
      v.child(h_flex().gap(6).items_start().text_size(z - 1.5)
        .child(div().flex_1().min_w(0).text_color(a.done ? t.dim : t.foreground).child(`#${a.k} ${a.text}`))
        .when(Boolean(a.agent), (el) => el.child(div().flex_none().text_color(t.muted).child(a.agent)))
        .when(wait.length > 0, (el) => el.child(div().flex_none().text_color(t.muted).child(`等 ${wait.map((n) => `#${n}`).join("、")}`)))
        .when(a.done, (el) => el.child(div().flex_none().text_color(t.dim).child("做完"))));
    }
    if (!d.thread.length) v.child(div().text_size(z - 1.5).text_color(t.dim).child("還沒有人說話"));
    for (const l of d.thread)
      v.child(h_flex().gap(6).items_start().text_size(z - 1.5)
        .child(div().flex_none().font_semibold().text_color(whoOf(l) === "你" ? t.accent : t.foreground).child(whoOf(l)))
        .child(div().flex_1().min_w(0).text_color(["reply", "fyi", "notice"].includes(l.kind) || !SAYS[l.kind] ? t.foreground : t.muted).child(lineText(l)))
        .child(div().flex_none().text_size(z - 2.5).text_color(t.dim).child(l.at ? agoText(l.at, now) : "")));
  }
  if (input) v.child(h_flex().pt(4).gap(6).items_center()
    .child(Input.new(input).flex_1().h(28).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(z - 1).text_color(t.foreground))
    .child(btn(t, z, `kit-task-say-${x.key}`, "說", { small: true, kind: "primary", on: (cx) => onSay?.(x, cx) })));
  return v;
}
