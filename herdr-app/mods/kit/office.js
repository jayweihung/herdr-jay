// 辦公室 (kit api 1.31): Herdr's one screen. The sidebar's lists are the office's left column (role "office-nav": 等你, 任務,
// 頻道, 沒在頻道的格; kit mod 1.119, #283: two pages); 等你, 任務, a channel and a role show in one Kit tab among the terminals' (role "office";
// the page it shows: tasks.js PAGE, openPage; kit mod 1.111),
// the task card opens on the right. A layout from before (Herdr's lists, an older kit's 格子｜辦公室 switch) is turned
// once when the mod loads (oneScreen). Keys (keys.json) reach every shown kit copy; the Agents button's acts (main.js):
//   kit.office          ⌘K  a small dialog (role "office-say"): one line, Enter hands it to the supervisor (kit office say)
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { props, nextCommand, openOverlay, closeOverlay, terminals as hostTerminals, panes as hostPanes, spaces as hostSpaces, focused, run, hc, window, settings, notify, setBadge } from "herdr";
import { isPreview, clip, AGENTS_DATA, AGENTS_SHOW, AGENTS_MSG, tabList, TABS, ROLES_READ, NOTE, NODES, KIT_TAB, fs, sizes, mono, keyFor, btn, waiting, stop, find, apiState, apiAtLeast, checkApi, apiCard, liveEditors, copyOnRight, copyOn, textBlock, spin, kitAction, kit, kitJson, canSignHere, signed, toSign, NO_SIGN, clean, answeredNow, answeringNow, askKey, localGet, localSet, band, listRow, bar as doneBar, markEl, late, LATE, ANSWER_FAIL, once, held, heldShared as shared, heldSetShared as setShared, theme, layout, homeDir, agents, allAgents } from "./common.js";
import { placeAgent } from "./place.js";
import { rootTab, rootTabAny, rootTwo, TWO, cantWhy, rootState, rootWords, canOpen, canTick, CAN_SOON, openRoot, rootOn, rootBrief, onTick, closeRoot, closeRootTabs, rootUnread, UNREAD } from "./rootopen.js";
import { loadShots, shotRow, sayOffice, channelShow, channelSay, doneTasks, everyTasks, cardView, cardTalk, talkCount, askText, rootBits, pagesRow, openPageTab, groupTasks, lineText, faceEl, STATES, WHY, OFFICE, OPEN, VIEW, NAV, PAGES, officeTree, pageTab, shownPage, officeTab, pageNow, openPage, toOffice, openTask, focusCell, jumpTo, gridName, nameOfficePanes, tidyTabs, kindOf, statusLine } from "./tasks.js";
import { machinesData, pendingRows, taskRows, officeRow, mineAgain, agoText, refreshPending, apiOf, apiCmp, splitText, doneRows, loadMachines, whereOf, cellOfAct, tasksOf, rowLabel } from "./machines.js";
import { whenText } from "./context.js";
import { CHAN_HUES, chanHue, chanColor, chanDot, statusMark, pageHead, headTitle, headNote, filterChips, headChips, segChips, canMenu, menuChip, faceCard, cardUp, backLink, emptyState, failState, loadingState, stepDots, whereLine, taskRow as taskRowEl, itemRow, questionCard, questionHead, leadLine, labeled, avatar, msgRow, dateLine } from "./components.js";
export { CHAN_HUES, chanHue, chanColor };   // (kit mod 1.119: in components.js now)
import { SHIPPED, natashaTree, withoutNatasha } from "./layout.js";
import { pressNatasha, hasNatasha, mayNatasha, natashaTask } from "./natasha.js";
import { answerable, answerRow, selfOk, SELF } from "./graph.js";
import { sidebarNames, silentAgents, restartingCells, shortNames, whoName, nameOf, tabNameOf, roleNames, setRoleAt, strange, roleDefs } from "./names.js";
import { notesByAddr } from "./events.js";
import { noticeStrip, noticeTick, noticeKey } from "./notice.js";
import { pickBot, botIcon, botStatus, botFile } from "./bots.js";
import { Agents, whoOf as askerOf, undoAnswer, CARDS_READ, WHO } from "./agents.js";
// kit mod 1.115: Herdr's lists read once per draw (common.js held; main.js draws every part inside it)
const terminals = () => once("terminals", hostTerminals), panes = () => once("panes", hostPanes), spaces = () => once("spaces", hostSpaces);

// the open dialog's overlay id (module code is shared by copies), so ⌘K shows or hides it
const open = { say: null };
// from (a pane's header's 開成任務): { name, address } of the pane it came from, said with the sentence
export function openSay(from = null) {
  if (open.say) { closeOverlay(open.say); if (!from) return; }
  openOverlay({ mod: "kit", props: { role: "office-say", ...(from ? { from } : {}) }, kind: "dialog", width: 480, modal: false });
}
export function officeKeys(cx) {
  cx.spawn(async (cx) => {
    for (;;) {
      let c;
      try { c = await nextCommand(); } catch { return; }   // this copy closed
      try {
        if (c === "natasha") pressNatasha();   // ⌘J (#1278)
        else if (c === "office") openSay();   // (an older keys.json's kit.office-window, ⌘⇧O: nothing now)
        else if (c === "guide" || c.startsWith("guide:")) openGuide(c.slice(6) || null);   // 帶我走, from the toast (kit mod 1.106)
      } catch { /* one that failed must not end the keys for good */ }
      cx.notify();
    }
  });
}

// the one screen, when the mod loads (the Agents button's copy, main.js): an older kit's office layout left for the grid it
// came from; the shown layout turned (officeTree: the sidebar's lists to the office's column, the 格子｜辦公室 switch out;
// once: again is nothing; terminals and tabs are never closed); 首頁 opened when no tab has it (a layout with the left column). Tried each second until
// Herdr's lists are read (20 times at most); Herdr's own layouts (read-only) are left be, and so is the layout while a big
// window isn't saved (a layout change would close it).
export function oneScreen(cx, tries = 20) {
  const step = (cx) => {
    let done = false;
    try { done = oneScreenStep(); } catch { done = false; }
    if (!done && --tries > 0) cx.timer.after(1000, step); else if (mayNatasha()) cx.timer.after(3000, natashaLate);   // (never beside a step: each sets the whole layout)
  };
  step(cx);
}
// #1278: the App may say it has Natasha only after this copy placed its blocks (her key read, a link made), and 更新版面
// builds the layout without her: hers put in then. No backend for a minute (her program starting again takes seconds): hers
// taken out, or an empty column and a gap among the buttons stay in a layout that had her
let away = 0;   // since when there is none
function natashaLate(cx) {
  const has = hasNatasha(), name = shared("layout"); away = has ? 0 : away || Date.now();
  const free = name !== OFFICE && !SHIPPED.includes(name) && !Object.values(liveEditors()).some((e) => e.dirty);
  const tree = !free ? null : has ? natashaTree(layout()) : Date.now() - away > 60000 ? withoutNatasha(layout()) : null;
  if (tree) run("layout.set", { layout: tree });
  cx.timer.after(3000, natashaLate);
}
export function oneScreenStep() {
  if (!(spaces() ?? []).length) return false;   // Herdr's lists not read yet
  const name = shared("layout");
  if (name === OFFICE) { const to = gridName(); if (to) run("layout.switch", { name: to }); return !to; }
  if (Object.values(liveEditors()).some((e) => e.dirty)) return false;
  const turned = SHIPPED.includes(name) ? null : officeTree(layout());
  const put = SHIPPED.includes(name) ? null : hasNatasha() ? natashaTree : mayNatasha() ? null : withoutNatasha;   // (an App that can't have her, a layout that had)
  const tree = put?.(turned ?? layout()) ?? turned;
  if (tree) run("layout.set", { layout: tree });
  // 等你 when the office is there (its left column); done: this load asks no more, so a tab Herdr hasn't listed yet isn't
  // made twice. kit mod 1.119: a Kit tab there already named for a page that is gone (首頁, 找我的) renamed once
  // (only another computer's: this one's own is made when a page is pressed, not in front of what he looks at now)
  if (find(tree ?? layout(), NAV.id)) { if (!officeTab(true)) openPage("home"); else tidyTabs(); }
  return true;
}

// role "office-toggle": the 格子｜辦公室 switch an older layout may still name; nothing now (officeTree takes it out)
export class OfficeToggle {
  init() {}
  render() { return div(); }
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
    const f = props()?.from;
    this.from = f && typeof f.address === "string" ? { address: f.address, name: typeof f.name === "string" ? f.name : f.address } : null;
    checkApi(null, cx);
  }
  async close() { if (open.say === this.overlay) open.say = null; }
  // shortcut: the source goes in the sentence (kit office say has no --tab), so the supervisor reads which pane; a kit option would put it in the card's tab field

  send(cx) {
    const text = this.input.value().trim();
    if (!text || this.sending) return;
    this.sending = true; this.msg = null;
    cx.spawn(async (cx) => {
      const r = await sayOffice(this.from ? `${text}（來源：${this.from.name} ${this.from.address}）` : text).catch((e) => ({ ok: false, kept: false, text: `沒送出：${e?.message ?? e}` }));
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
      .child(h_flex().items_center().child(div().flex_1().font_semibold().child("交給主管")).child(div().text_size(z - 2).text_color(t.dim).child("Esc")))
      .when(Boolean(this.from), (el) => el.child(div().truncate().text_size(z - 2).text_color(t.muted).child(`從 ${this.from.name}（${this.from.address}）開成任務`)));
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

// ---------- 辦公室 itself (the office plan's 畫面 1-1, 2-2, 4-1): the left column (role "office-nav") shows a page in its
// tab (role "office", props.page): 首頁, 任務 (a channel's chip on), a channel, a role (an agent); a role's row in the left
// column goes to its terminal. Any row opens its task card on the right, Esc closes it. The data is kit's (kit status on
// every machine, read by the Agents button's timer: machines.js); these only draw it and send what you press.
const KINDS = Object.keys(PAGES);
// what a page's tab shows ({ v: kind, ch | a }): kept per kind, so each tab keeps its own
export const viewOf = (kind = "home") => { const v = shared(VIEW)?.[kind]; return v && typeof v === "object" && v.v === kind ? v : { v: kind }; };
export function goView(v) {
  v = { ...v, v: kindOf(v.v) };   // kit mod 1.119: 找我的 is 等你 (home)
  const all = shared(VIEW);
  // kit mod 1.108 (#253): 首頁 pressed (each time a new one): its tab drops a card open there, the overview again;
  // kit mod 1.111: 卡片 too (FORGET)
  const was = all && typeof all === "object" && !("v" in all) ? all : {};
  setShared(VIEW, { ...was, [v.v]: FORGET.has(v.v) ? { ...v, at: Math.max(Date.now(), (was[v.v]?.at ?? 0) + 1) } : v });   // two presses in one ms: still two
  openPage(v.v);
}
const NONE = "還沒分";
// kit mod 1.108 (#253) 首頁, 1.111 卡片: a card opened there isn't kept (another page, the tab left, 10 minutes untouched,
// the page pressed again: the overview or the list again); the other pages keep theirs
const FORGET = new Set(["home", "tasks"]);
const IDLE = 10 * 60000;   // kit mod 1.108: 首頁 back to the overview after this long untouched
// kit mod 1.109 (#253): your last answer on each card ("<host>|<task>" -> its words), whichever copy you pressed it in:
// a card kit closes after it says 你驗收通過 when that was 通過
const lastOn = new Map();
const SAID = 4000, NEXT = 20000;   // 按了之後 shows 4 s; 還有 N 件等你 › 帶我走 stays till 20 s
const SNACK = 6000;   // kit mod 1.114: 已答：…　撤銷 at the bottom, 6 s (Material's snackbar, Gmail's undo)
// kit mod 1.116 (jay 12/10: 等你答 and 輪到你 side by side, "what's the difference?"): one 等你, each question saying what
// it wants of him (askKind); "you" is an old saved filter, read as "q"
// kit mod 1.119 (#283): 卡住 and CI moved to 任務 (people are on them), 等你 keeps what only you can do and who replied
const MINE_F = [[null, "全部"], ["q", "題目"], ["reply", "回你"]];   // 等你's filter
// what a question wants of him, on its row: a signature, something to do (steps, words to type, 做好了), or a pick
// kit mod 1.203 (#876): who asked, as an inbox shows the one who wrote: its role's logo (the left column's and the Agents
// panel's), else its program's icon, else the name's first letter; 28 on a raised square
// (role: kit's agent of another machine's cell, which isn't found here by its address: machines.js asker)
export function askerFace(t, S, who, D, role0 = null) {
  if (!who && !role0) return null;
  const tabNames = D.tabNames ?? D.names, a = who ? D.ags.find((g) => g.address === who) : null, role = a?.as ?? (who ? roleOf(who, tabNames[who]) : null) ?? role0;
  // kit mod 1.204 (#876): kit's tab list not read yet (Herdr just started, a machine slow to answer): a tab named as a role
  // (the Agents panel names it so) is that role, so a task row's face is the same animal as its questions' on 等你
  const defs = roleDefs(shared(AGENTS_DATA)) ?? [], def = defs.find((x) => x?.name === role) ?? (who && tabNames[who] ? defs.find((x) => x?.name === tabNames[who]) : null), bot = def && (def.bot ?? pickBot(def.name));
  if (bot && botStatus(bot, true) === "ready") return div().size(S.avatar).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center().child(botIcon(t, bot, S.face, true));
  return avatar(t, S.avatar, { program: a?.program, name: (who && D.names[who]) ?? who ?? role0 });
}
// kit mod 1.203 (#876): the right end of a row's first line: what it is (要簽章 in the accent, 卡住／CI 沒過 red: words, not
// only a dot's colour) and how long ago, mono
export const rowRight = (t, S, kind, at, now, tone = null, more = null) => h_flex().flex_none().gap(8).items_center().font_normal()
  .when(Boolean(kind), (el) => el.child(div().flex_none().text_size(S.meta).text_color(tone ?? t.muted).child(kind)))
  .when(Boolean(at), (el) => el.child(div().flex_none().text_size(S.meta).text_color(t.dim).child(agoText(at, now))))
  .when(Boolean(more), (el) => el.child(more()));
export const askKind = (p) => (p.sign ? "要簽章" : p.steps?.length || p.say || p.in || !(p.choices?.length) ? "要你做" : "選一個");
// the task list's groups (畫面 2-2), in this order (kit mod 1.102): 等你 (kit's stuck_you, or a question), 卡住 (the
// supervisor's patrol found it), 還在討論 (a meeting open), 在做, 等審查, 在驗證, 新的沒人接
const GROUPS = [["you", "等你"], ["stuck", "卡住"], ["meet", "還在討論"], ["doing", "在做"], ["review", "等審查"], ["verify", "在驗證"], ["new", "新的沒人接"]];
const groupOf = (x, stuckKeys) => (x.asks > 0 || x.stuckYou ? "you" : stateOf(x, stuckKeys));
export function stateOf(x, stuckKeys = new Set()) {
  if (stuckKeys.has(x.key)) return "stuck";
  if (x.meets?.some((m) => m.open)) return "meet";
  if (x.state === "review" || x.state === "verify") return x.state;
  return x.state === "new" && !x.agents.length && !x.tabs.length ? "new" : "doing";
}
const ROW_WIDE = 760;   // a task row's where and how far beside its title from here on; narrower, under it
const SHOWN = { working: "在跑", blocked: "等你", done: "做完", idle: "閒著" };
const tabAddr = (x, tab) => (x.host ? `${x.host}/${tab}` : tab);
const sameHost = (a, b) => (a ?? null) === (b ?? null);
const chOf = (x) => x.channel ?? NONE;
// #575: kit's parent of each sub-channel (one level): its parent a channel kit lists that has no parent itself; else none
// (drawn flat, as an older kit's)
export function subParents(chans) {
  const by = new Map((chans ?? []).map((c) => [c.name, c]));
  return new Map((chans ?? []).filter((c) => c.parent && c.parent !== c.name && by.has(c.parent) && !by.get(c.parent).parent).map((c) => [c.name, c.parent]));
}
const chName = (ch) => (ch === NONE ? NONE : `# ${ch}`);
// kit mod 1.117 (站長: 「這標題是卡還是行動？沒有編號」「沒有頻道」「一般會看到哪個頻道、哪張卡」): what a question (its task) or
// a kit office mine item (its card, this computer's) is about: { id, host, x: the card in D.tasks (null: done, or kit
// status didn't list it), ch: its channel (the question's or kit office mine's for one not listed, else 頻道不明), title:
// its name (the question's for one not listed) }; no card: null
const NOCARD = "沒有任務", UNKNOWN = "頻道不明";
const cardOf = (D, id, host = null, ch = null, title = null) => {
  if (!id) return null;
  const x = D.tasks.find((y) => y.id === id && sameHost(y.host, host)) ?? null;
  return { id, host: host ?? null, x, ch: x ? chOf(x) : ch ?? UNKNOWN, title: x?.title ?? title };
};
const cut = (s, n = 60) => { const cs = [...String(s ?? "")]; return cs.length > n ? `${cs.slice(0, n - 1).join("")}…` : cs.join(""); };
// kit mod 1.117 (站長: 「給人看的」): a kit office mine line in plain words, not the patrol's own sentence -> { head, detail,
// by (who has that step), k (the step it is stuck at, when known: the stuck sentence's #N, else the card's act with
// those words) }. The patrol writes "<why>：<the act's words>"
export function mineWords(i, x, names = {}, now = Date.now()) {
  const who = i.who ? (names[i.who] ?? i.who).replace(/,/g, "、") : null, long = i.at ? agoText(i.at, now).replace(/前$/, "") : null;
  if (i.kind === "reply") return { head: `${who ?? "agent"} 回你了`, detail: cut(i.text, 80) };
  if (i.kind === "ci") return { head: `${i.repo ?? ""} CI 沒過`.trim(), detail: cut(i.step ?? i.text, 80) };
  const m = /^([^：]{1,40})：([\s\S]*)$/.exec(i.text), why = m ? m[1] : i.text, what = m ? m[2].trim() : "";
  const sent = Number(/^行動 #(\d+) 派了還沒動$/.exec(why)?.[1]) || null;
  const k = sent ?? (what ? (x?.acts ?? []).filter((a) => !a.done).find((a) => a.text && a.text.slice(0, 30) === what.slice(0, 30))?.k ?? null : null);
  const by = who ? `負責：${who}` : null, detail = cut(what);
  if (sent) return { k, head: `第 ${sent} 步交給 ${who ?? "人"}${long ? `，${long}沒動` : "，還沒動"}`, detail };
  if (why === "等的行動都做完了還沒開始") return { k, by, detail, head: k ? `第 ${k} 步前面都做完了，還沒人開始` : "前面都做完了，下一步還沒人開始" };
  if (why === "很久沒有動靜") return { k, by, detail, head: long ? `${long}沒有動靜` : "很久沒有動靜" };
  if (why === "會議等回覆") return { k, detail, head: who ? `開會在等 ${who} 回覆` : "開會在等回覆" };
  if (why === "站長問的話還沒回") return { k, by, detail, head: "你問的話還沒人回" };
  return { k, by, detail, head: why };
}
// kit mod 1.117 (GitHub's notifications by repo): 找我的 by channel, then by card -> [{ ch, n, blocking, cards: [{ c
// (cardOf, null: 沒有卡), asks (guideOrder), items (卡住, 回你, CI) }] }]; a group holding a question 擋住上線 first, then by
// its oldest; 沒有卡 last (unless it blocks)
export function mineGroups(D, asks, items) {
  const chs = new Map(), order = (a, b) => Number(b.blocking) - Number(a.blocking) || a.oldest - b.oldest, kinds = ["stuck", "reply", "ci"];
  const put = (c, k, v, at, blocking) => {
    const ch = c ? c.ch : NOCARD, ck = c ? `${c.host ?? ""}|${c.id}` : "";
    if (!chs.has(ch)) chs.set(ch, { ch, cards: new Map(), blocking: false, oldest: Infinity, n: 0 });
    const g = chs.get(ch);
    if (!g.cards.has(ck)) g.cards.set(ck, { c, asks: [], items: [], blocking: false, oldest: Infinity });
    const cd = g.cards.get(ck);
    cd[k].push(v); g.n++;
    for (const o of [g, cd]) { o.blocking ||= blocking; o.oldest = Math.min(o.oldest, at ?? D.now); }
  };
  for (const p of asks) put(cardOf(D, p.task, p.host, p.taskChannel, p.taskTitle), "asks", p, p.since, Boolean(p.blocking));
  for (const i of items) put(cardOf(D, i.card, null, i.channel), "items", i, i.at, false);
  return [...chs.values()].sort((a, b) => Number(b.blocking) - Number(a.blocking) || Number(a.ch === NOCARD) - Number(b.ch === NOCARD) || a.oldest - b.oldest)
    .map((g) => ({ ...g, cards: [...g.cards.values()].sort(order).map((cd) => ({ ...cd, asks: guideOrder(cd.asks, D.now),
      items: cd.items.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || (a.at ?? D.now) - (b.at ?? D.now)) })) }));
}

// kit office report's commits (kit api 1.49): [{ repo, task, all }], counts; a bad one dropped
// kit office metrics --json (kit api 1.52): the office's six measures for a day, each checked; kit counts, the mod only
// draws. pct null: no data that day. unmeasured: machines it couldn't reach
const pctOf = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null);
export function metricsOf(d) {
  if (!d || !Array.isArray(d.metrics)) return null;
  const list = d.metrics.slice(0, 12).filter((m) => m && typeof m.label === "string" && m.label.trim()).map((m) => ({
    name: String(m.name ?? ""), label: m.label.slice(0, 60), pct: pctOf(m.pct), target: pctOf(m.target),
    yes: Number.isInteger(m.yes) ? m.yes : null, all: Number.isInteger(m.all) ? m.all : null, ok: m.ok === true ? true : m.ok === false ? false : null,
    miss: (Array.isArray(m.miss) ? m.miss : []).filter((x) => x && typeof x.who === "string" && Number.isInteger(x.n)).slice(0, 3).map((x) => ({ who: x.who.slice(0, 40), n: x.n })),
    trend: (Array.isArray(m.trend) ? m.trend : []).filter((x) => x && typeof x.date === "string").slice(-7).map((x) => ({ date: x.date, pct: pctOf(x.pct) })) }));
  return list.length ? { date: typeof d.date === "string" ? d.date : null, list,
    unmeasured: (Array.isArray(d.unmeasured) ? d.unmeasured : []).filter((x) => typeof x === "string").slice(0, 12) } : null;
}
// kit office metrics --json's goals (kit api 1.59): the office's goal numbers (office.conf goal.<key>=), last read by the
// patrol; ok null: not measured. kit compares and opens the cards, the mod only draws
export function goalsOf(d) {
  return (Array.isArray(d?.goals) ? d.goals : []).slice(0, 12).filter((g) => g && typeof g.label === "string" && g.label.trim() && Number.isFinite(g.max))
    .map((g) => ({ key: String(g.key ?? "").slice(0, 60), label: g.label.slice(0, 60), value: Number.isFinite(g.value) ? g.value : null, max: g.max,
      ok: g.ok === true ? true : g.ok === false ? false : null, owner: typeof g.owner === "string" ? g.owner.slice(0, 40) : "",
      card: Number.isInteger(g.card) ? g.card : null, at: Number.isFinite(g.at) ? g.at : null }));
}
const commitsOf = (list) => (Array.isArray(list) ? list.slice(0, 50) : []).filter((c) => c && typeof c.repo === "string" && Number.isInteger(c.task) && Number.isInteger(c.all) && c.all >= c.task && c.task >= 0)
  .map((c) => ({ repo: c.repo.slice(0, 100), task: c.task, all: c.all }));

// kit mod 1.107 (#259): the card lists show the cards that are yours (kit api 1.65's for_you not none) unless 全部 is
// picked; kept on this screen (localStorage), read once
const CARDS = "kit.office.cards";
let cardsAll = null;
export const showAll = () => (cardsAll ??= localGet(CARDS) === "all");
export function setShowAll(on) { cardsAll = on; localSet(CARDS, on ? "all" : "mine"); }
// what every part of 辦公室 reads, once per render: kit's tasks and questions (every machine), this computer's office,
// Herdr's agents and their sidebar names
export function officeData(now = Date.now()) {
  const d = machinesData(), rows = d?.rows, tasks = taskRows(rows) ?? [], office = officeRow(rows);
  // kit mod 1.113: each of Herdr's lists asked once (each call copies it into the script)
  let ags = agents() ?? [];
  const pn = panes(), sp = spaces();
  // each under its own space (角色 groups by space as it goes): after the last of that space, else at the end
  try { const ts = terminals(), silent = silentAgents(ags, ts, pn, sp);
    for (const s of [...silent, ...restartingCells([...ags, ...silent], ts, now)]) { const i = ags.findLastIndex((a) => a.space_name === s.space_name); ags = i < 0 ? [...ags, s] : [...ags.slice(0, i + 1), s, ...ags.slice(i + 1)]; } } catch {}
  let tabNames = {}, names = {};   // Herdr's (what a kit name is matched by), and as shown: a role's title (names.js roleNames)
  try { names = tabNames = shortNames(sidebarNames(ags, pn, sp)); names = roleNames(tabNames, roleOf, roleDefs(shared(AGENTS_DATA))).shown; } catch {}
  const stuck = (office?.stuck ?? []).filter((s) => s.why !== "ask");
  const all = pendingRows(rows);   // kit api 1.46's 看就好 (fyi) are notices: not counted, not answered
  // cards: what the lists show; related: how many are yours (null: no kit says, all shown, no toggle). A card from an
  // older kit (forYou null) is shown either way
  const rel = tasks.some((x) => x.forYou) ? tasks.filter((x) => x.forYou !== "none") : null;
  return { d, tasks, cards: rel && !showAll() ? rel : tasks, related: rel ? rel.length : null, ...chanSource(rows), asks: all.filter((p) => !p.fyi), fyi: all.filter((p) => p.fyi), office, mine: office?.mine ?? null, ags, names, tabNames, stuck, stuckKeys: new Set([...stuck.map((s) => `here#${s.id}`), ...(office?.mine?.items ?? []).filter((i) => i.kind === "stuck" && i.card).map((i) => `here#${i.card}`)]),
    notes: notesByAddr(shared(NOTE)), hasTasks: Boolean(taskRows(rows)), loading: !d?.done, now,
    // kit mod 1.114 (ui-feel): 載入中, 出錯 and 真的空 apart: no machine read yet is loading, or (all asked) an error, its why
    phase: (rows ?? []).some((r) => r.state === "ok") ? "ok" : d?.done ? "error" : "loading", why: (rows ?? []).find((r) => r.why)?.why ?? null,
    get who() { return (this.whoRead ??= [shared(WHO)])[0]; },   // kit mod 1.113: who asked (agents.js whoOf), read once when needed
    // kit api 1.49: agents kit restarts by itself once they stop (relaunch=auto), each machine's, addressed from here
    claude: claudeTabs(rows), llm: llmTabs(rows),
    relaunch: (rows ?? []).filter((r) => r.state === "ok").flatMap((r) => (r.relaunch ?? []).map((x) => ({ ...x, addr: r.here || !r.machine || x.address.includes("/") ? x.address : `${r.machine}/${x.address}` }))),
    // machines not read this time (kit too slow there): what was read before is shown, and said so
    missingCards: rows?.find((r) => r.here && r.stale?.missing)?.stale.why,
    stale: (rows ?? []).filter((r) => r.state === "ok" && r.stale && !r.stale.missing).map((r) => ({ where: r.stale.on ?? (r.here ? "這台" : null) ?? r.machine ?? r.label ?? "?", since: r.stale.since })), manyHosts: new Set(tasks.map((x) => x.where)).size > 1 };
}
// kit api 1.72 (#601): each Claude cell's account and model, addressed from here, with its machine's accounts
export function claudeTabs(rows) {
  const m = new Map();
  for (const r of rows ?? []) if (r.state === "ok" && r.claude) for (const [id, x] of Object.entries(r.claude.tabs))
    m.set(r.here || !r.machine ? id : `${r.machine}/${id}`, { ...x, id, machine: r.here ? null : r.machine ?? null, accounts: r.claude.accounts, current: r.claude.current });
  return m;
}
// #1504: every cell whose LLM can be picked: claudeTabs' and the ones a GPT is in now, each with swap: { models, gpt, model,
// want, wantModel } (null: an older kit, no GPT to pick)
export function llmTabs(rows) {
  const m = claudeTabs(rows);
  for (const [k, c] of m) m.set(k, { ...c, swap: null });
  for (const r of rows ?? []) if (r.state === "ok" && r.swap) {
    const key = (id) => (r.here || !r.machine || id.startsWith("root/") ? id : `${r.machine}/${id}`), none = { gpt: false, model: null, want: null, wantModel: "" };
    for (const id of new Set([...Object.keys(r.claude?.tabs ?? {}), ...Object.keys(r.swap.tabs)]))
      m.set(key(id), { account: "auto", model: "default", id, machine: r.here ? null : r.machine ?? null, accounts: r.claude?.accounts ?? [], current: r.claude?.current ?? null,
        ...m.get(key(id)), swap: { models: r.swap.models, ...none, ...r.swap.tabs[id] } });
  }
  return m;
}
// the channels (kit channel, kit api 1.38: members; 1.44: lead and talk) from the machine whose kit has them: chans,
// host (that machine, null: this one), talk (its kit has kit channel say / show)
export function chanSource(rows) {
  const r = (rows ?? []).find((x) => Array.isArray(x.channels) && x.channels.length);
  return { chans: r?.channels ?? [], chanHost: r?.machine ?? null, talk: Boolean(r) && apiCmp(apiOf(r.api) ?? [0, 0], [1, 44]) >= 0,
    talkWho: Boolean(r) && apiCmp(apiOf(r.api) ?? [0, 0], [1, 46]) >= 0,   // kit api 1.46: every line says who (for) and where it went
    canOrder: Boolean(r) && apiCmp(apiOf(r.api) ?? [0, 0], [1, 71]) >= 0 };   // kit api 1.71 (#599): channels in kit channel order's order, kit channel order
}
export { shortNames };
// a channel's lead as an address: kit may name it by the agent's name (herdr-design), the office by its address (t56k)
const leadAddr = (lead, ags, names) => (!lead || ags.some((g) => g.address === lead) ? lead : ags.find((g) => names[g.address] === lead)?.address ?? lead);
// a tab on the channels' machine as an address here (that machine's tabs are machine/tab)
const chanAddr = (D, tab) => (tab && D.chanHost && !tab.includes("/") ? `${D.chanHost}/${tab}` : tab);
const leadOf = (D, ch) => {
  if (!D.talk) return null;
  const c = D.chans.find((x) => x.name === ch);
  return c?.leadTab ? chanAddr(D, c.leadTab) : leadAddr(c?.lead ?? null, D.ags, D.tabNames);   // kit api 1.46 matched it; older: by name
};
// a channel's member as kit names it (a tab, this computer's own machine/tab, an agent's name) -> its terminal here, or null
const memberAddr = (D, m) => {
  const live = (x) => D.ags.some((g) => g.address === x), [host, tab] = m.includes("/") ? m.split("/") : [null, m];
  if (live(chanAddr(D, m))) return chanAddr(D, m);
  if (ROOT_CELL.test(m)) return null;   // #1118: root/t13 is on root's core, never this computer's own t13
  // kit mod 1.127: box/t2 on box itself is t2 here (a machine Herdr shows terminals of is another one)
  if (host && live(tab) && !D.ags.some((g) => g.address.startsWith(`${host}/`)) && !(D.d?.rows ?? []).some((r) => r.machine === host)) return tab;
  return D.ags.find((g) => D.tabNames[g.address] === tabNameOf(m, D.chanHost))?.address ?? null;
};
// who is in a channel: address (agent:<name>: no terminal now) -> name; configured: kit's list, else who its tasks have
export function chanMembers(D, ch) {
  const list = D.tasks.filter((x) => chOf(x) === ch), who = new Map(), set = D.chans?.find((c) => c.name === ch && c.configured);
  if (set) for (const a of set.agents) { const at = memberAddr(D, a); who.set(at ?? `agent:${a}`, D.names[at] ?? nameOf(a, D.chanHost)); }   // kit mod 1.120: Herdr's name
  else {
    for (const x of list) for (const c of cellsOf(x, D)) who.set(c.address, c.name);
    for (const x of list) for (const a of x.agents) if (![...who.values()].includes(nameOf(a, x.host ?? null))) who.set(`agent:${a}`, nameOf(a, x.host ?? null));
  }
  who.configured = Boolean(set);
  return who;
}
// kit mod 1.259 (#693): how many tasks not done there are (chs: in these channels; null: all). kit status lists only some of
// them (its newest 30 and the ones that are yours), its channels count every one
export const openIn = (D, chs = null) => Math.max(D.tasks.filter((x) => !chs || chs.has(chOf(x))).length, (D.chans ?? []).reduce((n, c) => n + (!chs || chs.has(c.name) ? c.open ?? 0 : 0), 0));
// [[channel, tasks]], by name, 還沒分 last
export function channelsOf(tasks) {
  return groupTasks(tasks).sort(([a], [b]) => (a === NONE) - (b === NONE) || a.localeCompare(b));
}
// 誰 (#198 行動 5, jay 01:2x #158): who took it; nobody: the agents its acts not done went to; none of them: "—" (its state
// already says 沒人接: not twice, and no face for nobody)
// kit mod 1.110: by Herdr's names (its tabs', else kit's agents matched to a tab), kit's agent names only when none matches
const whoText = (x, D) => (x.tabs.some((tb) => D.names[tabAddr(x, tb)]) ? x.tabs.map((tb) => D.names[tabAddr(x, tb)] ?? tb).join("、")
  : x.agents.length ? x.agents.map((a) => nameOf(a, x.host ?? null)).join("、") : x.tabs.length ? x.tabs.join("、")
  : [...new Set((x.acts ?? []).filter((a) => !a.done && a.agent).map((a) => nameOf(a.agent, x.host ?? null)))].join("、") || "—");
const cellsOf = (x, D) => x.tabs.map((tb) => ({ address: tabAddr(x, tb), name: D.names[tabAddr(x, tb)] ?? tb }));
const asksOf = (x, D) => guideOrder(D.asks.filter((p) => p.task === x.id && sameHost(p.host, x.host)), D.now);
// a role's tasks: the ones its terminal took
const tasksOfRole = (a, D) => D.tasks.filter((x) => x.tabs.some((tb) => tabAddr(x, tb) === a.address));
// a task's face: its terminal's program (an agent's icon), else its name's letter
const faceOf = (x, D) => { const a = D.ags.find((g) => x.tabs.some((tb) => tabAddr(x, tb) === g.address)); return a ? { program: a.program } : null; };
// who is at work (kit mod 1.48). Only a turn that runs spins (Herdr's working; an agent watching in the background is
// not one). kit mod 1.117: always, the window in front or not: a native spin runs without the script and stops by itself
// when not shown (a still dot drawn while Herdr wasn't the key window stayed still after it was)
const agentOfTask = (x, D) => D.ags.find((g) => x.tabs.some((tb) => tabAddr(x, tb) === g.address)) ?? null;
// kit mod 1.119 (#295 誰在做): a task is being done now only while a cell is at one of its acts (machines.js withMoves' live
// step: Herdr says it works and it reported there in the last 10 minutes), not because the cell works on something else
const isLive = (x) => (x.steps ?? []).some((s) => s.live);
// kit mod 1.119: what the patrol says a task is stuck at (kit office mine's 卡住 line in plain words, else the patrol's
// why) -> { text, k (the step, when known) } or null
const flagOf = (x, D) => {
  const i = !x.host ? (D.mine?.items ?? []).find((y) => y.kind === "stuck" && y.card === x.id) : null;
  if (i) { const w = mineWords(i, x, D.names, D.now); return { text: w.head, k: w.k ?? null }; }
  const st = D.stuck.find((y) => x.key === `here#${y.id}`);
  return st ? { text: WHY[st.why] ?? st.why, k: null } : null;
};
// where a task stands as its row says it (machines.js whereOf; done: 做完) and the patrol's flag on it
const taskWhere = (x, D) => {
  const fl = x.state !== "done" && groupOf(x, D.stuckKeys) === "stuck" ? flagOf(x, D) : null, ask = asksOf(x, D)[0];
  return { fl, where: x.state === "done" ? { tone: "done", text: STATES.done } : whereOf(x, { flag: fl ? fl.text : null, ask: ask ? askWords(ask) : null, now: D.now }) };
};
// kit mod 1.120 (#295 §4): a channel's tasks by where they stand, in this order (done ones apart: 做完 N 個 ›); a
// question or the patrol's 卡住 first, else the row's own mark (排隊, 等審查, 新的: 在等)
export const CHAN_GROUPS = [["stuck", "卡住"], ["you", "等你"], ["doing", "在做"], ["wait", "在等"]];
export function chanGroupOf(x, where, stuckKeys = new Set()) {
  const g = groupOf(x, stuckKeys);
  if (g === "you" || g === "stuck") return g;
  return ["you", "stuck", "doing"].includes(where?.tone) ? where.tone : "wait";
}
export const CHAN_NARROW = 700;   // below it a channel is one column: its talk, or (任務 N ›) its tasks
export const chanSideW = (width) => Math.max(340, Math.round((width || 1200) * 0.38));
// kit mod 1.120: the tasks done in the last 7 days on the channels' machine (host -> { at, busy, byCh: channel -> { n,
// list } }), read on the channel page's tick, not while drawing
export const DONE = new Map();
// kit mod 1.177 (#656): the cards with recurring rules on the cards' machine (host -> { at, busy, list, error }), read on
// 任務's tick while 定期 is picked, a minute apart
export const EVERY = new Map();
export function liveMark(t, status, size = 10) {
  if (status === "working") return spin(size, t.working);
  if (status === "blocked") return dotEl(t.accent, 8);
  return status ? markEl(t, "idle") : null;   // there, not at work: kit mod 1.114's grey dot (was a ring)
}
const JUST = 2 * 60000;   // 「剛剛」: a line within two minutes
// 動態 (kit mod 1.48): every task's last line, newest first; one a card, so a card that keeps talking (CI's notices)
// takes one place. shortcut: only each card's last line (kit status's last); more needs kit office feed
export const feedOf = (D) => D.cards.filter((x) => x.last?.at).sort((a, b) => b.last.at - a.last.at).slice(0, 12);
// what a task is at, in a few words (畫面 1-1's 等 CI（a3f91c2）): its questions, an open meeting, its last line, its state
function shortState(x) {
  if (x.asks > 0) return `等你 ${x.asks} 題`;
  if (splitText(x)) return splitText(x);
  if (x.meets?.some((m) => m.open)) return "開會中";
  if (x.last) return lineText(x.last);
  return STATES[x.state] ?? x.state;
}
// kit mod 1.112's look (the CI panel's): lines, bands and the lit row are Herdr's theme names (border, chrome, selected,
// hover, raised), a state is a mark and its words (never the color alone). kit mod 1.117: status colors only, 等你 the
// accent, 卡住 or an error red, at work yellow (t.working), done green; waiting a grey ring; the rest greyscale
const dotEl = (c, n = 8) => div().size(n).flex_none().rounded(n / 2).bg(c);
const DAY = 86400000;
// a task's state in the table: [words, color]; one asking you first, 等你 amber, 卡住 red
function stateLook(t, x, D) {
  if (x.state === "done") return [STATES.done, t.done];   // kit mod 1.108 (#253): a card kit closed said 在做
  if (x.asks > 0 || x.stuckYou) return [x.asks > 0 ? `等你 ${x.asks} 題` : "等你", t.accent];   // stuckYou: kit api 1.61 (#240)
  const k = stateOf(x, D.stuckKeys);
  if (k === "meet") return [splitText(x) ? "分工中" : "開會中", t.working];
  if (k === "new") return ["沒人接", t.muted];
  if (k === "doing" && x.pill?.move) return [x.pill.text, t.muted];   // kit mod 1.105 (#253): taken, its cell not at it now
  // kit mod 1.119 (#295 §2): yellow only while someone is at it (isLive); 等審查, 在驗證 and the rest wait: grey
  return [(GROUPS.find(([g]) => g === k) ?? [])[1] ?? STATES[x.state] ?? x.state, k === "stuck" ? t.ansi1 : isLive(x) ? t.working : t.muted];
}
// the tab shown now: its space's selected one
const shownTab = () => (spaces() ?? []).find((s) => s.active)?.tabs?.find((tb) => tb.active)?.id ?? null;
const folded = {};   // the left column's folded sections (this screen only; kept: OfficeNav)
// #733: when each cell was last seen doing something (not done or idle), so one that just finished stays listed a while
const busyAt = new Map(), QUIET_AFTER = 5 * 60000;

// which of the Agents panel's agents a cell was opened from (kit open --agent; kit tab list, read below), or null. Its
// kit tab is its terminal (the Agents panel opens --tab-env HC_TERMINAL_ID); one opened under a name (kit open --tab
// reviewer-qt-app, #385) is named that in Herdr: name, a live kit tab of that name there
const splitAddr = (x) => (x.includes("/") ? x.split("/") : ["", x]);
// shortcut: a root cell told apart by its address, the machine root (root/t13, #1118) or the root- name kit gave it before
// (home/root-herdr); when kit's channel list says which core a member is on, use that
const ROOT_CELL = /^(?:root\/t[0-9a-z]+|[^/:]+\/root-[a-z0-9-]+)$/;
// #1124: what root's cell shows, read (never typed) through the one machine that knows root's core: only an address of root's
// own, as separate words, no shell. Its lines as drawn: the empty ones at the end dropped, a long rule cut (it would wrap)
// shortcut: that machine by name; when kit says which machine reaches a cell, use that
const ROOT_SEEN = /^root\/t[0-9a-z]+$/, ROOT_VIA = "home", ROOT_EVERY = 3000, ROOT_CHUNK = 40;
const rootErr = (raw) => {
  let m = String(raw).trim(); try { m = JSON.parse(m).error.message ?? m; } catch {}   // (hc says why as JSON)
  return /unknown machine "?home\b/i.test(m) ? "這台沒有接 home，看不到 root 的畫面" : clean(String(m)).slice(0, 200);
};
async function rootScreen(address) {
  if (!ROOT_SEEN.test(address)) return { err: `${address} 不是 root 的格` };
  try {
    const r = await hc(["exec", "--on", ROOT_VIA, "--", "hc", "read", address, "--json", "--lines", "200"]);
    if (r?.code !== 0) return { err: rootErr(r?.stderr || r?.stdout || `exit ${r?.code}`) };
    const text = JSON.parse(r.stdout).text;
    return typeof text === "string" ? { lines: text.trimEnd().split("\n").map((l) => l.trimEnd().replace(/([─━═╌-])\1{39,}/g, (m) => m.slice(0, 40))) } : { err: "回來的不是畫面" };
  } catch (e) { return { err: rootErr(e?.message ?? e) }; }
}
const openRootTab = (a) => openRoot(a, titleOf("server-root") ?? a);
// an agent's name for people (its file's title:), else the agent's own; null: none
const titleOf = (role) => (role ? (roleDefs(shared(AGENTS_DATA)) ?? []).find((d) => d?.name === role)?.title || role : null);
const roleOf = (address, name = null) => {
  const [m, tab] = splitAddr(address), tabs = TABS.get(m) ?? tabsWas[m];
  return tabs?.find((x) => x.tab === tab)?.agent || (name && tabs?.find((x) => x.tab === name && x.live)?.agent) || LABELED.get(address) || null;
};
// #1036: the role a cell says itself (its terminal's kit.role label, set by kit open): for a machine whose kit tab list
// this computer may not run (one it may only watch and send words to). Read with the roles, below
const LABELED = new Map(), ROLE_NAME = /^[\w.-]{1,64}$/;   // address -> role
// 1.220 (#1064): what both said when last read, kept: Herdr opened again names its cells by it until each machine is read
// (10-60 s; they stood under their titles, outside their channels). Only for names: keepRoleCells and 沒開 go by TABS
const NAV_ROLES = "kit.nav.roles";
let tabsWas = {};   // machine -> [{ tab, agent, live }]
function rolesBack() {
  try {
    const was = JSON.parse(localGet(NAV_ROLES) || "{}");
    if (was?.tabs && typeof was.tabs === "object") tabsWas = Object.fromEntries(Object.entries(was.tabs).filter(([, l]) => Array.isArray(l)));
    for (const [a, l] of Array.isArray(was?.labels) ? was.labels : []) if (typeof a === "string" && ROLE_NAME.test(l) && !LABELED.has(a)) LABELED.set(a, l);
  } catch { /* not ours: read again as before */ }
}
function rolesKeep() {
  for (const [m, tabs] of TABS) tabsWas[m] = tabs.filter((x) => x.agent).map((x) => ({ tab: x.tab, agent: x.agent, live: Boolean(x.live) }));
  const now = JSON.stringify({ tabs: tabsWas, labels: [...LABELED] });
  if (now !== localGet(NAV_ROLES)) localSet(NAV_ROLES, now);
}
// neither read: a role of its channel may be this very cell, so none there is said to be 沒開 (a click opened a second one)
setRoleAt(roleOf);
const roleUnread = (address) => !TABS.has(splitAddr(address)[0]) && !LABELED.has(address);
// an address in a list: this machine's cells first, then by machine; a machine's in the order they were opened (t9, t12, t1h)
const addrCmp = (a, b) => { const [m, x] = splitAddr(a), [n, y] = splitAddr(b); return m.localeCompare(n) || x.length - y.length || (x < y ? -1 : x > y ? 1 : 0); };
// kit tab list on each machine with cells, again when its cells changed, else every 10 minutes -> whether any was read
async function readRoles() {
  const by = new Map();
  // every terminal Herdr knows, not only those with a pane: a machine whose cells all run without one is read too (#481)
  const terms = terminals() ?? [], was = JSON.stringify([...LABELED]);
  const seen = new Set(terms.map((x) => splitAddr(x.address)[0]));   // a machine not connected yet: its labels as last read
  for (const a of [...LABELED.keys()]) if (seen.has(splitAddr(a)[0])) LABELED.delete(a);
  for (const x of terms) { const l = x.labels?.["kit.role"]; if (typeof l === "string" && ROLE_NAME.test(l)) LABELED.set(x.address, l); }
  for (const a of [...(agents() ?? []), ...terms]) { const [m, tab] = splitAddr(a.address); by.set(m, [...new Set([...(by.get(m) ?? []), tab])]); }
  const due = [...by].filter(([m, tabs]) => { const r = ROLES_READ.get(m), key = tabs.sort().join(); if (r?.key === key && Date.now() - r.at < (r.wait ?? 600000)) return false; ROLES_READ.set(m, { key, at: Date.now(), last: r?.wait }); return true; });
  // no answer (kit mod 1.273, #1256): asked again in a minute, then 2, 4 … 10 (a machine this one may not ask never answers)
  const read = (await Promise.all(due.map(async ([m]) => {
    const got = await tabList(m || null).catch(() => null), r = ROLES_READ.get(m);
    if (r) { if (!got) { r.at = Date.now(); r.wait = Math.min((r.last ?? 30000) * 2, 600000); } delete r.last; }
    return got;
  }))).some(Boolean);
  rolesKeep();
  return read || JSON.stringify([...LABELED]) !== was;
}

// #733: a tab named by its role's own name (eda: hc and the rules open them so) while the left column says its title: the tab
// bar and Herdr's 「eda finished」 said another name for the same cell. It gets the title, as one the Agents panel opens has
// (#581). Only a tab of one cell, named exactly as that cell's role: a name you gave it stays
export function nameTabs() {
  const cells = new Map();   // tab -> its terminals
  for (const p of panes() ?? []) if (p.tab && p.terminal) cells.set(p.tab, [...(cells.get(p.tab) ?? []), p.terminal]);
  for (const s of spaces() ?? []) for (const tb of s.tabs ?? []) {
    const at = cells.get(tb.id), title = at?.length === 1 && tb.name && roleOf(at[0]) === tb.name ? titleOf(tb.name) : null;
    if (title && title !== tb.name) try { run("tab.rename", { id: tb.id, name: title }); } catch { /* the tab went away */ }
  }
}

// #481: a role cell kit opened (kit tab list: agent, live) that runs with no pane in this window (started in the
// background, hc run --bg; its tab closed on another computer) is not in the left column at all, so its channel lost it
// and nobody knew who home/t21 was. It gets a tab of its own in its machine's space (Herdr's terminal.keep), its role's
// logo, and a notice. Once per terminal on this computer (KEPT): one you park again (terminal.park) stays parked.
const KEPT = "kit.keptRoleCells";
export async function keepRoleCells() {
  // shown: an agent Herdr lists, or any terminal with a pane here (kit mod 1.200: a tab just opened by 放到 space… or
  // the left column, its Claude not yet seen as an agent, was taken for a background one and got this notice)
  const shown = new Set([...(agents() ?? []).map((a) => a.address), ...(panes() ?? []).map((p) => p.terminal).filter(Boolean)]);
  const alive = new Set((terminals() ?? []).map((x) => x.address));
  let kept; try { kept = new Set(JSON.parse(localGet(KEPT) ?? "[]")); } catch { kept = new Set(); }
  const got = [];
  for (const [m, tabs] of TABS) for (const x of tabs ?? []) {
    const addr = m ? `${m}/${x.tab}` : x.tab;
    if (!x.agent || !x.live || shown.has(addr) || !alive.has(addr) || kept.has(addr)) continue;
    kept.add(addr); localSet(KEPT, JSON.stringify([...kept].slice(-200)));   // before the awaits: another copy's tick skips it
    try { run("terminal.keep", { terminal: addr }); } catch { continue; }
    const def = (roleDefs(shared(AGENTS_DATA)) ?? []).find((y) => y?.name === x.agent), icon = await botFile(def?.bot ?? pickBot(x.agent));
    if (icon) try { run("terminal.icon", { terminal: addr, icon }); } catch { /* an older Herdr: the program's icon */ }
    got.push(`${x.agent}（${addr}）`);
  }
  if (got.length) notify({ title: "背景的角色格放進視窗了", body: `${got.join("、")} 在背景跑、左欄看不到，已開成那台 space 的分頁`, level: "info", timeout: 6000 });
  return got;
}

// an agent's page in the Agents panel (its rules, skills, what it does; 放到 space there), the panel opened (kit mod 1.153, #570)
function openAgentDef(name) {
  localSet("kit.agents.open", name); setShared(AGENTS_SHOW, { name, at: Date.now() });
  const n = find(layout(), NODES.agents);
  if (!n || n.hidden) run("layout.toggle", { id: NODES.agents });
}

// a role with no cell open, clicked in the left column: opened as a tab in the shown space, as the Agents panel's
// 放到 space does (its name, its logo, kit open --agent; #570 行動 96, jay 12/18 「就直接工作了」). From the machine's home
// folder: kit open moves a fresh cell into ~/agents/<its tab>, made and trusted by kit (#296, #425), so it never stops at
// Claude's trust prompt (a folder made by hand there is not trusted: home/t2m 12/18). A role whose file says machine:
// (#570 決定 #4, kit api: agents --json machine) opens in that machine's space when Herdr knows it as another machine
// (machines.js's rows), else on this computer (the name is this one's). OPENING: the role -> placeAgent's owner and when it was clicked:
// its row says 開啟中 while kit open runs and for a minute after, until its cell shows up, so a second click opens nothing
const OPENING = new Map(), OPEN_HOLD = 60000;
export const openingRole = (name) => { const o = OPENING.get(name); return Boolean(o && !o.failed && (o.placeRun || Date.now() - o.at < OPEN_HOLD)); };   // failed (said why): clickable again
function openRole(def, cx) {
  const name = def.name;
  if (openingRole(name)) return;
  const f = focused(), all = spaces() ?? [], m = def.machine || null, want = m && (machinesData()?.rows ?? []).some((r) => r.machine === m) ? m : null;
  const pool = m ? all.filter((s) => (s.machine ?? null) === want) : all;
  const sp = pool.find((s) => s.id === f?.space) ?? pool.find((s) => s.active) ?? pool[0];
  if (!sp) { notify({ title: `${name} 沒開`, body: m ? `${name} 開在 ${m}，這裡沒有 ${m} 的 space：先加那台的 space 再點` : "沒有開著的 space：先開一個再點", level: "error", timeout: 6000 }); return; }
  const owner = { at: Date.now() };
  const space = { id: sp.id, name: sp.name ?? "", machine: sp.machine ?? null, folder: sp.machine ? "" : homeDir(), home: true, at: null };
  if (placeAgent(name, space, "claude", cx, "左欄開啟", owner) === false) return;   // another kit action holds the lock: said so
  OPENING.set(name, owner);
  cx.notify();
}

// #599: the left column's channels and members dragged into an order kept by kit (kit channel order on the channels'
// machine, kit api 1.71), every computer and the phone the same. A row dropped on another takes its place (#1045, as the
// phone's 排順序: dragged down it lands after it, up before it; before 1.217 always before, so onto the next row nothing
// moved); on the 12-high slot under a list, last. Only within its own list: top channels among themselves, a parent's
// sub-channels under it, a channel's members in it (the other lists' drop_keys refused). The column draws kit's order; a list
// just dropped is drawn as dropped until kit's is read again (MOVED: on a computer whose cards are elsewhere that takes
// seconds). A Herdr without on_drag_drop / drop_key: no dragging
const ORDER = "kit-office-order:", MOVED = new Map(), MOVED_HOLD = 60000;   // MOVED: list -> { keys, sent: when kit had it all, was: kit's order as first drawn after that }
const canDrop = (el) => ["on_drag", "on_drag_drop", "drop_key", "drag_over", "active"].every((k) => typeof el?.[k] === "function");
// a member's place in its channel's order, by the first of its names listed; none: after. Its first name is the one dragged:
// its role (kept when the cell is opened again), its address when two cells of the channel have that role (#1045: two CI, one
// name). Not the earliest of its names: kit adds the channel's agents= addresses to the order by itself
const rankIn = (order, keys) => { const k = keys.find((x) => order.includes(x)); return k == null ? Infinity : order.indexOf(k); };
const byRank = (a, b) => (a === b ? 0 : a - b);
// the list as dropped, or null: nothing moved
export function dropped(keys, it, on) {
  const from = keys.indexOf(it), to = on ? keys.indexOf(on) : keys.length - 1;
  if (from < 0 || to < 0 || from === to) return null;
  const l = keys.filter((k) => k !== it); l.splice(to, 0, it); return l;
}
// the kit channel order commands for it: the one moved, when kit's order has every row shown; else each row (the last to the
// end, then each before the next), or the ones kit doesn't list would jump. ch: a channel's members (null: channels)
export function orderSteps(keys, it, ch, known) {
  const cmd = (i) => ["channel", "order", ...(ch ? [ch, "--member"] : []), keys[i], ...(i + 1 < keys.length ? ["--before", keys[i + 1]] : [])];
  return keys.every((k) => known.includes(k)) ? [cmd(keys.indexOf(it))] : keys.map((_, i) => cmd(i)).reverse();
}
let sending = Promise.resolve();   // one drop's commands after another's
// list: { keys: the rows' names as shown, known: kit's order, ch }
function orderDrop(d, group, on, list, host, cx) {
  const s = String(d?.payload ?? "");
  if (!s.startsWith(ORDER)) return;
  let p = null;
  try { p = JSON.parse(s.slice(ORDER.length)); } catch { return; }
  const keys = p?.group === group && list ? dropped(list.keys, p.it, on) : null;
  if (!keys) return;
  const m = { keys, was: null, sent: 0 };
  MOVED.set(group, m); cx.notify();
  const run = async () => {
    for (const args of orderSteps(keys, p.it, list.ch, list.known)) {
      const r = await kit(args, 30000, host).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
      if (r.code === 0) continue;
      if (MOVED.get(group) === m) MOVED.delete(group);
      return notify({ title: "沒排成", body: clean([r.err, r.out].filter(Boolean).join("\n")) || `kit ${args.join(" ")} 失敗`, level: "error", timeout: 6000 });
    }
    m.sent = Date.now();
  };
  cx.spawn(async (cx) => { await (sending = sending.then(run, run)); refreshPending(cx); cx.notify(); });
}
// a list's names as just dropped (known: kit's order now), or null: kit's order read since, or none came in a minute
const movedNow = (group, known) => {
  const m = MOVED.get(group);
  if (m?.sent && ((m.was ??= known.join(",")) !== known.join(",") || Date.now() - m.sent > MOVED_HOLD)) MOVED.delete(group);
  return MOVED.get(group)?.keys ?? null;
};

// the left column, as a chat app's: the office's name, 等你 and 任務, then 頻道 with each one's cells under it (kit mod
// 1.127, #385), and 沒在頻道的格: the cells under no channel, flat (kit mod 1.130: 角色 grouped them all again, the
// channels' twice); each section folds. The page shown is lit; one waiting for you is bold with its count in a red badge.
// the left column this narrow or less is the sidebar's rail: icons only
const RAIL = 100;
const BUSY = ["idle", "done", undefined, null, "working", "blocked"];   // a cell's status, the least busy first
const roleDef = (role) => (roleDefs(shared(AGENTS_DATA)) ?? []).find((d) => d?.name === role);
const NAV_FOLD = "kit.nav.fold", NAV_Y = "kit.nav.y";
export class OfficeNav {
  init(_p, cx) {
    rolesBack();
    this.roles(cx); cx.timer.every(30000, (cx) => this.roles(cx));
    this.rootLook(cx); cx.timer.every(5000, (cx) => this.rootLook(cx));
    this.keys = cx.focus_handle?.() ?? null;   // #733: the column by keyboard once a row of it is clicked
    try { this.scroll = ScrollHandle.new(); } catch { this.scroll = null; }
    // 1.219 (#1064): Herdr opened again: the sections folded and the place scrolled to as they were left
    try { const was = JSON.parse(localGet(NAV_FOLD) || "{}"); for (const k of ["ch", "loose"]) folded[k] = was?.[k] === true; } catch {}
    this.y = Number(localGet(NAV_Y)) || 0; this.back = this.scroll?.set_offset ? this.y : 0; this.backBy = Date.now() + 30000;
    if (this.scroll) cx.timer.every(500, (cx) => this.keepPlace(cx));
  }
  // back to the kept place once the rows are there (the cells come a moment after the start), at the latest after 30 s;
  // scrolled by hand first: left there. Then each new place is kept
  keepPlace(cx) {
    const view = this.scroll.viewport_size().height, y = this.scroll.offset().y;
    if (!view) return;
    if (this.back > 0 && y === 0) {
      if (this.scroll.content_size().height - view < this.back && Date.now() < this.backBy) return;
      this.scroll.set_offset({ y: this.back }); this.back = 0; cx.notify();
      return;
    }
    this.back = 0;
    if (y !== this.y) { this.y = y; localSet(NAV_Y, String(y)); }
  }
  // #733 (t1h 12/20): ↑↓ walks every row of the column (等你, 任務, the section heads, channels, cells, roles, N 格閒著),
  // from the one clicked or shown; Enter or Space does what a click does; Esc lets it go. Cmd, Ctrl, Alt: not ours
  navKey(e, cx) {
    const m = e.modifiers ?? {}, list = this.keyRows ?? [];
    if (!this.keys?.is_focused?.() || m.control || m.alt || m.platform || m.function || !list.length) return;
    const done = () => { cx.stop_propagation(); cx.notify(); };
    let i = list.findIndex((r) => r.id === (this.kbd ?? this.kbdFrom ?? this.kbdOn));
    if (e.key === "down" || e.key === "up") {
      const d = e.key === "down" ? 1 : -1;
      i = this.kbd == null && i >= 0 ? i : i < 0 ? (d > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, i + d));
      this.kbd = list[i].id; this.scroll?.scroll_to_item(list[i].at);
      return done();
    }
    if ((e.key === "enter" || e.key === "space") && this.kbd != null && i >= 0) { list[i].go(cx); return done(); }
    if (e.key === "escape" && this.kbd != null) { this.kbdFrom = this.kbd; this.kbd = null; return done(); }
  }
  rootLook(cx) { onTick(cx); canTick(cx); }   // #1124: may root's cell be typed to, and from here
  roles(cx) { cx.spawn(async (cx) => { const read = await readRoles(); if (!(await isPreview())) nameTabs(); if ((await keepRoleCells()).length || read) cx.notify(); }); }
  // #601: a Claude cell's account (自動: the office's current one; a slot not stored can't be picked) and model, each a
  // row of segments; a click runs kit tab claude on its machine (kit restarts it once idle, the same conversation)
  // #1504: which LLM the cell uses, Claude or GPT (kit tab use): GPT's models in place of Claude's rows; one kit will not move: why
  claudeMenu(t, S, addr, c, wait) {
    const busy = this.claudeBusy;
    const tight = (key) => key === "account" || key === "model";   // four to a row: in a narrow column the last one wraps, not cut off
    const seg = (key, items) => h_flex().when(tight(key), (el) => el.min_w(0).flex_wrap()).when(!tight(key), (el) => el.flex_none()).gap(2).p(2).rounded(6).bg(t.chrome).children(items.map(([v, label, on, off, tip]) =>
      div().id(`kit-office-claude-${key}-${v}`).h(22).px(tight(key) ? 4 : 8).flex_none().flex().items_center().rounded(4).text_size(S.meta)
        .when(on, (el) => el.bg(t.raised).border_1().border_color(t.border).text_color(t.foreground))
        .when(!on, (el) => el.text_color(off ? t.dim : t.muted))
        .when(busy?.addr === addr && busy.key === key && busy.v === v, (el) => el.opacity(0.5))
        .when(Boolean(tip), (el) => el.tooltip(tip))
        .when(!on && !off && (!busy || key === "llm" && busy.key === "llm" && busy.addr === addr), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
          .on_click((_e, cx) => (key === "llm" || key === "gpt" ? this.llmSet(addr, c, key, v, cx) : this.claudeSet(addr, c, key, v, label, cx))))
        .child(label)));
    const acc = [["auto", c.current ? `自動 · ${c.current}` : "自動", c.account === "auto", false, "跟著全辦公室在用的那份"],
      ...c.accounts.map((x) => [String(x.slot), x.has && x.days > 80 ? `${x.slot} 舊` : String(x.slot), c.account === String(x.slot), !x.has,
        x.has ? `第 ${x.slot} 份，存了 ${x.days ?? "?"} 天` : `第 ${x.slot} 份沒登入`])];
    const mod = [["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"], ["default", "預設"]].map(([v, l]) => [v, l, c.model === v, false, null]);
    const w = c.swap, can = this.llmCan?.addr === addr ? this.llmCan : null, no = can?.ok === false ? can.why : null;
    const told = Boolean(w && (w.want ? w.want === "codex" : w.gpt));   // show the requested choice while the host switches
    // (1.320, #1559) from the press on: sent, then kit's answer until its status says the same
    const sent = busy?.addr === addr && busy.key === "llm" ? busy.v : this.claudeSaid?.addr === addr ? this.claudeSaid.to : null;
    const gpt = sent ? sent === "codex" : told;
    const llm = w && [["claude", "Claude", !gpt, false, null], ["codex", "GPT", gpt, false, gpt ? null : no ?? (w.root ? "換成 GPT" : "馬上換成 GPT，照交接接著做")]];   // (can be pressed whatever the look said, or before it did: kit asks the same itself, and its no may be over by now)
    const run = w?.wantModel || w?.model, gpts = (w?.models ?? []).map((m) => [m.id, m.name.replace(/^GPT-/, ""), run === m.id, false, m.name]);
    // Retire the receipt once this menu actually shows the pick, even if the switch already finished.
    const pick = this.claudeSaid?.addr === addr && this.claudeSaid.pick;
    if (pick && w && (pick.key === "gpt" ? told && run === pick.v : told === (pick.v === "codex"))) this.claudeSaid = null;
    const said = this.claudeSaid?.addr === addr ? this.claudeSaid : null;
    const nameOf = (id) => w.models.find((m) => m.id === id)?.name ?? id, late = w?.gpt && w.wantModel && w.model && w.wantModel !== w.model;
    // Only wait belongs to this pick. The host's why may still describe the previous one.
    const target = gpt ? (!w.gpt ? "換成 GPT" : late ? `換成 ${nameOf(w.wantModel)}` : null) : w?.gpt ? "換回 Claude" : null;
    const progress = !target ? null : w.waitS > 120 ? `選了 ${Math.floor(w.waitS / 60)} 分鐘，還沒${target}。${w.wait}`
      : w.wait ? `${target}，${w.wait}` : `正在${target}。`;
    const over = "會停下手上那一步，寫好交接就馬上換", ask = "有問題等你回答時，答完才換";
    const hint = gpt ? `${w.want ? "你按 Claude，或 GPT 額度快滿時，才換回 Claude" : "GPT 先接手，Claude 有額度可能會自己換回"}。選 Claude 或換模型${over}；${ask}`
      : no ? `不能換 GPT：${no}` : w ? `選 GPT ${over}；${ask}。換 Claude 帳號或模型要等這格閒著時重開` : "閒著時重開，接回同一段對話";
    const day = (at) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${clockText(at)}`; };
    const rootHint = !w?.root ? null : gpt ? `${w.until ? `GPT 最久用到 ${day(w.until)}。` : ""}${w.want ? "按 Claude 就換回。" : "GPT 先接手，Claude 有額度就換回"}`
      : no ? `不能換 GPT：${no}` : `${w.why ? `上次：${w.why}。` : ""}選 GPT 後由主機那邊換過去，還沒換會寫在等什麼。GPT 權限較少，會一直用到你選回 Claude。`;
    const line = (k, s) => h_flex().gap(6).items_center().child(div().w(28).flex_none().text_size(S.meta).text_color(t.muted).child(k)).child(s);
    // (1.321, #1559: kit keeps at it for up to 90 s before it answers; what is in the way meanwhile is in its status)
    const words = div().id(`kit-office-claude-words-${addr}`).text_size(S.meta).text_color(said?.bad ? t.ansi1 : t.dim).child((said?.sent && w?.want === said.sent && w.wait ? progress : said?.text) ?? progress ?? rootHint ?? hint);
    return v_flex().id(`kit-office-claude-${addr}`).ml(32).mr(8).mt(2).mb(6).p(8).gap(6).rounded(8).bg(t.raised).border_1().border_color(t.border)
      .when(Boolean(llm), (el) => el.child(line("用", seg("llm", llm))).child(words))   // what came of it right under it: the last row's menu is cut off at the column's end
      .when(!gpt && !w?.root, (el) => el.child(line("帳號", seg("account", acc))).child(line("模型", seg("model", mod))))
      .when(gpt, (el) => el.child(line("模型", seg("gpt", gpts))))
      .when(!llm, (el) => el.child(words))
      .when(Boolean(wait), (el) => el.child(div().text_size(S.meta).text_color(t.muted).child(`還沒重開：${wait}`)));   // #766: kit's own reason, as in 停下來就重開
  }
  // #1124 (jay 12/24 「可以按右鍵 然後出現選項關掉嗎」): the tab that types to root's cell, closed from its row. It stays let in
  rootMenu(t, S, addr, open) {
    return v_flex().id(`kit-office-root-${addr}`).ml(32).mr(8).mt(2).mb(6).p(4).gap(2).rounded(8).bg(t.raised).border_1().border_color(t.border)
      .child(h_flex().id(`kit-office-root-close-${addr}`).h(S.row).px(8).items_center().rounded(4).cursor_pointer().text_size(S.body).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.claudeOpen = null; closeRootTabs(addr); cx.notify(); }).child("關掉分頁"))
      .when(Boolean(open), (el) => el.child(div().px(8).pb(4).text_size(S.meta).text_color(t.dim).child("關分頁不會停止打字權")));
  }
  // may this cell move to GPT (its role, its tools, the sandbox: kit's to say), asked when its menu opens
  llmLook(addr, c, cx) {
    this.llmCan = null;
    if (!c?.swap || c.swap.gpt) return;
    const mine = this.llmCan = { addr, ok: null, why: null };
    cx.spawn(async (cx) => {
      const r = await kit(["tab", "use", c.id, "codex", "--check"], 60000, c.machine).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
      mine.ok = r.code === 0;
      if (!mine.ok) mine.why = clean(r.err || r.out).replace(/^kit[:：]\s*/, "").slice(0, 160) || "kit 沒說原因";
      if (this.llmCan === mine) cx.notify();
    });
  }
  llmSet(addr, c, key, v, cx) {
    const mine = this.claudeBusy = { addr, key, v }; this.claudeSaid = { addr, text: "正在送出切換要求…", sent: key === "gpt" ? "codex" : v }; cx.notify();
    cx.spawn(async (cx) => {
      const r = await kit(["tab", "use", c.id, ...(key === "gpt" ? ["codex", "--model", v] : [v])], 200000, c.machine).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
      if (this.claudeBusy !== mine) return;   // the other was pressed meanwhile: that one's answer counts
      this.claudeBusy = null;
      const said = clean(r.code === 0 ? r.out : r.err || r.out).replace(/^kit[:：]\s*/, "").slice(0, 200);
      this.claudeSaid = r.code === 0 ? { addr, text: said || "已送出切換要求", to: key === "gpt" ? "codex" : v } : { addr, bad: true, text: `沒換成：${said || "kit 沒說原因"}` };
      // Status can trail the command. Give the receipt five seconds, at most thirty if no update arrives.
      const receipt = this.claudeSaid;
      if (r.code === 0) cx.timer.after(5000, (cx) => {
        if (this.claudeSaid !== receipt) return;
        receipt.pick = { key, v };
        cx.timer.after(25000, (cx) => { if (this.claudeSaid === receipt) { this.claudeSaid = null; cx.notify(); } });
        cx.notify();
      });
      if (r.code === 0 && v === "claude") this.llmLook(addr, { ...c, swap: { ...c.swap, gpt: false } }, cx);   // back on Claude: may it go to GPT again
      if (r.code === 0) refreshPending(cx, c.machine ? "all" : "here");
      cx.notify();
    });
  }
  claudeSet(addr, c, key, v, label, cx) {
    this.claudeBusy = { addr, key, v }; this.claudeSaid = null; cx.notify();
    cx.spawn(async (cx) => {
      const r = await kit(["tab", "claude", c.id, `--${key}`, v], 30000, c.machine).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
      this.claudeBusy = null;
      this.claudeSaid = r.code === 0 ? { addr, text: `換成 ${label}：這格閒著時重開，接回同一段對話` }
        : { addr, bad: true, text: `沒換成：${clean(r.err || r.out) || "kit 沒說原因"}` };
      if (r.code === 0) refreshPending(cx, c.machine ? "all" : "here");
      cx.notify();
    });
  }
  render() {
    const t = theme(), S = sizes(), D = officeData(), page = shownPage();
    const glyph = (g) => div().size(S.icon).flex_none().flex().items_center().justify_center().text_size(S.body).text_color(t.muted).child(g);
    // 1.163 (#588): a channel's fold mark, its own click target inside the row: folds only, never opens the channel's page
    const chev = (id, shut, flip) => div().id(id).size(S.icon).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .text_size(S.body).text_color(t.muted).hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); flip(); cx.notify(); }).child(shut ? "›" : "⌄");
    // #733: every row in keyRows (its root child index: at, for scroll_to_item); a click moves the keyboard here first, so a
    // cell clicked still hands it on to its terminal. The keyboard's row: a 1px accent ring (px 7 keeps its text in place)
    const keyRows = [], kb = this.keys?.is_focused?.() ? this.kbd : null;
    this.keyRows = keyRows; this.kbdOn = null;
    let nKids = 0; const add = (el) => { nKids++; root.child(el); return root; };
    // #733 (1.197): the sidebar folded to its rail (44 wide): each row its icon alone, centred, its name in a tooltip, no
    // indent and no 辦公室 title (they were cut to 「辦公」 and pushed the faces out); a dot on the icon where you're wanted
    const rail = this.width > 0 && this.width < RAIL;
    // sub: a second line under the name (#1124: root's 可以打字 and 停止, so its address has the first line's end as every cell's)
    const row = (id, label, face, on, go, n = 0, hot = false, tail = null, sub = null, tip = null) => { keyRows.push({ id, go, at: nKids }); if (on) this.kbdOn = id;
      if (rail) return h_flex().id(id).mx(4).h(S.row).flex_none().items_center().justify_center().rounded(6).cursor_pointer().tooltip(tip ? `${label}\n${tip}` : String(label))
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .when(kb === id, (el) => el.border_1().border_color(t.accent))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.claudeOpen = null; this.keys?.focus?.(); this.kbdFrom = id; this.kbd = null; go(cx); })
        .child(div().relative().flex_none().child(face).when(hot, (el) => el.child(div().absolute().top(-2).right(-2).child(dotEl(t.accent, 6)))));
      const line = (el) => el.h(S.row).gap(8).items_center().child(face)
      .child(div().flex_1().min_w(0).truncate().text_size(S.body).text_color(on || hot ? t.foreground : t.muted).when(hot, (el) => el.font_bold()).child(label))
      .when(Boolean(tail), (el) => el.child(tail))
      .when(hot, (el) => el.child(dotEl(t.accent, 8)));   // #171: no numbers on the left (首頁's tiles have them), a dot where you're wanted
      const box = (sub ? v_flex() : h_flex()).id(id).mx(8).px(8).flex_none().rounded(6).cursor_pointer().when(Boolean(tip), (el) => el.tooltip(tip))
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .when(kb === id, (el) => el.px(7).border_1().border_color(t.accent))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.claudeOpen = null; this.keys?.focus?.(); this.kbdFrom = id; this.kbd = null; go(cx); });
      return sub ? box.child(line(h_flex().w_full().flex_none())).child(sub) : line(box); };
    const fold = (key, label) => { const id = `kit-office-nav-fold-${key}`, flip = (cx) => { folded[key] = !folded[key]; localSet(NAV_FOLD, JSON.stringify({ ch: folded.ch, loose: folded.loose })); cx.notify(); };
      keyRows.push({ id, go: flip, at: nKids });
      if (rail) return h_flex().id(id).mx(4).mt(12).h(28).flex_none().items_center().justify_center().rounded(6).cursor_pointer().tooltip(label)
        .hover((s) => s.bg(t.hover)).when(kb === id, (el) => el.border_1().border_color(t.accent))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.keys?.focus?.(); this.kbdFrom = id; this.kbd = null; flip(cx); })
        .child(glyph(folded[key] ? "▸" : "▾"));
      return h_flex().id(id).mx(8).mt(12).px(8).h(28).flex_none().gap(8).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).when(kb === id, (el) => el.px(7).border_1().border_color(t.accent))
      .on_mouse_down("left", stop).on_click((_e, cx) => { this.keys?.focus?.(); this.kbdFrom = id; this.kbd = null; flip(cx); })
      .child(glyph(folded[key] ? "▸" : "▾")).child(div().text_size(S.small).font_semibold().text_color(t.muted).child(label)); };
    const root = v_flex().id("kit-office-nav").size_full().pb(12).bg(t.chrome).text_color(t.foreground).overflow_y_scrollbar()
      .when(Boolean(this.keys), (el) => el.track_focus(this.keys)).when(Boolean(this.scroll), (el) => el.track_scroll(this.scroll))
      .on_key_down((e, cx) => this.navKey(e, cx))
      .on_size_change((size, cx) => { const w = Math.round(size.width / (Number(settings()?.zoom) || 1)); if (w !== this.width) { this.width = w; cx.notify(); } });
    add(rail ? div().h(8).flex_none() : h_flex().h(40).px(16).flex_none().items_center().child(div().text_size(S.title).font_bold().child("辦公室")));
    // kit mod 1.119 (#283): two pages, 等你 first (a dot while something waits for you), then 任務
    // #733 (1.196): a line icon each, the phone's bell and cards (lucide), not the name's first letter 「等」「任」 beside the name
    const icon = (n, on) => div().size(S.icon).flex_none().flex().items_center().justify_center()
      .child(svg(`mods/kit/icons/${n}.svg`).size(16).text_color(on ? t.foreground : t.muted));
    add(row("kit-office-nav-home", "等你", icon("bell", page === "home"), page === "home", () => goView({ ...viewOf("home"), v: "home" }), 0, D.asks.length > 0));
    add(row("kit-office-nav-tasks", "任務", icon("cards", page === "tasks"), page === "tasks", () => goView({ ...viewOf("tasks"), v: "tasks" })));
    const color = { working: t.working, blocked: t.accent, done: t.done, idle: t.muted }, roleOn = page === "role" ? viewOf("role").a : null;
    const tailOf = (text) => div().flex_none().max_w(130).truncate().font_family(mono()).text_size(S.meta).text_color(t.muted).child(text);
    // a cell: a round face with its status dot (a chat app's presence), its name, its address after it, grey and mono: the
    // name truncates first. The same cell under two channels is two rows (id) going to the one terminal
    // a cell is named by its role as the Agents panel writes it (#385, #1036: its title, as the row of one not open and the
    // phone's list), its tab's name only without one; not D.names' title, which has the address after it when two share it
    const lit = (a) => (roleOn ? roleOn === a.address : page == null && Boolean(a.focused));
    const faceOf = (bot, status, blank) => div().relative().size(S.icon).flex_none().child(bot && botStatus(bot, true) === "ready" ? botIcon(t, bot, S.icon, true) : avatar(t, S.icon, blank))
      .child(status === "working" ? div().absolute().right(-3).bottom(-3).child(spin(9, t.working))
        : div().absolute().right(-2).bottom(-2).size(8).rounded(4).border_1().border_color(t.chrome).bg(color[status] ?? t.muted));
    // as: another name than its role's title (sameRow's cells)
    const cell = (id, a, tail = null, as = null) => {
      // Herdr has no name for it and shows the program's title, a line handed to it ([#qt-app #294] …): its address
      const role = a.as ?? roleOf(a.address, D.tabNames[a.address]);
      const defs = roleDefs(shared(AGENTS_DATA)), def = (defs ?? []).find((x) => x?.name === role), lost = strange(role, defs), bot = def && (def.bot ?? pickBot(def.name));
      const name = as || def?.title || (lost ? null : role) || (D.names[a.address] ?? a.title), label = !name || /\[#\S+ #\d+\]/.test(name) ? a.address : name;
      // its role's logo, as the Agents panel and a tab opened from it show it (one opened by kit run or put back has only
      // its program's icon); no role, the Agents list not read yet, or its logo not written yet: the program's icon
      // (Claude's, Codex's, the shell's), never a turning placeholder (#426)
      const face = faceOf(bot, a.status, { program: a.program, name: label }), on = lit(a);
      // #601: a Claude cell (kit api 1.72) takes a right click: its account and model under it
      const cl = D.llm.get(a.address);
      // #1124: root's cell that can be typed to says so here for as long as it can, with 停止; a click goes to its tab or details
      const root = a.as && ROOT_SEEN.test(a.address), open = root ? rootOn(a.address) : null, unread = root && rootUnread(a.address), brief = open ? rootBrief(a.address, open) : unread ? UNREAD : "";
      const tab = root && !rail && rootTabAny(a.address);   // a right click: that tab can be closed from here
      const go = (cx) => { const at = root ? rootTab(a.address) : a.as ? null : a.address;
        if (at && !(root && focused()?.terminal === at)) return focusCell(at);
        if (root && rootTwo(a.address)) return void notify({ title: TWO, level: "error", timeout: 8000 });
        goView({ v: "role", a: a.address }); };
      const says = open || unread ? h_flex().w_full().flex_none().pl(S.icon + 8).pb(6).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(S.meta).text_color(unread ? t.muted : t.foreground).child(brief))
        .when(Boolean(open), (x) => x.child(div().id(`${id}-held`).flex_none().on_mouse_down("left", stop).on_click(stop)   // 停止中… is off, so takes no press: not the row's, which would open a tab
          .child(btn(t, S.small, `${id}-off`, open.closing ? "停止中…" : "停止", { small: true, kind: "outline", off: open.closing, on: (cx) => { cx.spawn((cx) => closeRoot(a.address, cx)); } })))) : null;
      const el = row(id, rail && (open || unread) ? `${label}（${brief}）` : label, face, on, go, 0, a.status === "blocked", a.restarting ? tailOf("重開中") : tail ?? (label === a.address ? null : tailOf(a.address)), says, lost ? `這台的角色檔還沒更新：沒有「${role}」，不知道它的名字和頻道` : null)
        .when(Boolean(cl || tab), (x) => x.on_mouse_down("right", (e, cx) => { stop(e, cx); this.claudeOpen = this.claudeOpen === a.address ? null : a.address; this.claudeSaid = null; if (cl && this.claudeOpen) this.llmLook(a.address, cl, cx); cx.notify(); }));
      return !(cl || tab) || this.claudeOpen !== a.address ? el : v_flex().w_full().flex_none().child(el)
        .when(Boolean(tab), (x) => x.child(this.rootMenu(t, S, a.address, open))).when(Boolean(cl), (x) => x.child(this.claudeMenu(t, S, a.address, cl, D.relaunch?.find((r) => r.addr === a.address)?.why)));
    };
    const under = (el) => (rail ? el : div().w_full().flex_none().pl(16).child(el));
    const template = (ch, def) => {
      const bot = def.bot ?? pickBot(def.name), face = div().size(S.icon).flex_none().opacity(0.45)
        .child(botStatus(bot, true) === "ready" ? botIcon(t, bot, S.icon, true) : avatar(t, S.icon, { name: def.name }));
      // a click opens it (#570 行動 96); its page in the Agents panel on a right click
      return row(`kit-office-nav-tpl-${ch}-${def.name}`, def.title || def.name, face, false, (cx) => openRole(def, cx), 0, false, tailOf(openingRole(def.name) ? "開啟中" : "沒開"))
        .on_mouse_down("right", (_e, cx) => { stop(_e, cx); openAgentDef(def.name); });
    };
    const tasksOf = new Map(channelsOf(D.tasks)), chOn = page === "channel" ? viewOf("channel").ch : null, at = new Map();   // at: address -> its channels
    // #575: a sub-channel (kit's parent, one level) right under its parent, indented, folded until opened; a parent not a
    // channel kit knows, or itself a sub-channel: the channel drawn flat, as an older kit's
    const parentOf = subParents(D.chans);
    const chs = [...new Set([...tasksOf.keys(), ...(D.chans ?? []).filter((c) => c.configured && (c.agents.length || parentOf.has(c.name))).map((c) => c.name)])];   // #575: a sub-channel with no cell yet (only its roles): still under its parent
    for (const c of [...chs]) if (parentOf.has(c) && !chs.includes(parentOf.get(c))) chs.push(parentOf.get(c));
    // #599: kit api 1.71 lists them in kit channel order's order (the rest after, by name): drawn so; an older kit: by name
    const pos = (c) => { const i = (D.chans ?? []).findIndex((x) => x.name === c); return i < 0 ? Infinity : i; };
    chs.sort((a, b) => (a === NONE) - (b === NONE) || (D.canOrder ? byRank(pos(a), pos(b)) : 0) || a.localeCompare(b));
    const chKnown = (D.chans ?? []).map((c) => c.name), chMoved = (group, l) => { const m = movedNow(group, chKnown); return m ? l.sort((a, b) => byRank(rankIn(m, [a]), rankIn(m, [b]))) : l; };
    const byAddr = new Map(D.ags.map((a) => [a.address, a]));
    if (chs.length) add(fold("ch", "頻道"));
    // #570 行動 115 (jay 12/18: researcher listed under #classroom and #library read as two of them): each cell and role
    // once. A role with no cell open: under its file's first channels: entry the column shows. Fixed by the files and the
    // channel order, not by which cards are open now
    const order = chs.filter((c) => !parentOf.has(c)).flatMap((c) => [c, ...chs.filter((x) => parentOf.get(x) === c)]);
    const roleHome = new Map((roleDefs(shared(AGENTS_DATA)) ?? []).map((d) => [d?.name, (d?.channels ?? []).find((c) => c !== NONE && order.includes(c))]));
    const roleOfA = (a) => a.as ?? roleOf(a.address, D.tabNames[a.address]), anyRole = new Set(D.ags.map(roleOfA));
    // a cell: its role's channel when it's in that one, else the first it's in (reviewer t2j sits in #nook, not #infra), else
    // (in none) its role's
    const cellHome = new Map(), inChs = new Map();
    for (const ch of order) if (ch !== NONE) for (const x of chanMembers(D, ch).keys()) inChs.set(x, [...(inChs.get(x) ?? []), ch]);
    for (const [x, cs] of inChs) { const a = byAddr.get(x), own = a && roleHome.get(roleOfA(a)); cellHome.set(x, own && cs.includes(own) ? own : cs[0]); }
    for (const a of D.ags) { const own = roleHome.get(roleOfA(a)); if (!cellHome.has(a.address) && own) cellHome.set(a.address, own); }
    // #733 (jay 12/20: the column ran past the window, the cells at work below it): a channel lists the cells doing
    // something; the quiet ones (done or idle, nothing waiting on them, not just finished, not the one shown) fold into
    // one 「N 格閒著」 row, opened per channel (kept). Any other state (no status, at a prompt, out of quota) stays listed
    const now = Date.now(), askers = new Set(D.asks.map((p) => p.asker).filter(Boolean));
    const doers = new Set((D.tasks ?? []).flatMap((x) => (x.acts ?? []).filter((a) => !a.done && a.now?.state === "doing" && a.agent).map((a) => a.agent)));
    for (const a of D.ags) if (a.status !== "done" && a.status !== "idle") busyAt.set(a.address, now);
    const named = (a) => [a.address, kitName(a.address), roleOfA(a)].filter(Boolean);
    const quiet = (a) => (a.status === "done" || a.status === "idle") && now - (busyAt.get(a.address) ?? 0) > QUIET_AFTER
      && !(roleOn ? roleOn === a.address : page == null && a.focused) && this.claudeOpen !== a.address
      && !named(a).some((n) => askers.has(n) || doers.has(n));
    // items: [{ el, quiet }]; key: the channel's (loose: 沒在頻道的格). 1 or 2 quiet ones are listed (a row for them saves nothing)
    const idleFold = (key, items) => {
      const n = items.filter((x) => x.quiet).length, open = localGet(`kit.office.idle.${key}`) === "open";
      if (n < 3) return { items, fold: null };
      const face = () => div().size(S.icon).flex_none().flex().items_center().justify_center().rounded(S.icon / 2).border_1().border_color(t.border)
        .text_size(S.meta).text_color(t.muted).child(open ? "−" : "+");
      const fold = () => row(`kit-office-nav-idle-${key}`, open ? "收起" : `${n} 格閒著`, face(), false, (cx) => { localSet(`kit.office.idle.${key}`, open ? "" : "open"); cx.notify(); });
      return { items: open ? items : items.filter((x) => !x.quiet), fold };
    };
    // #1159 (jay: one Natasha): a channel's cells of different roles with one title (natasha, natasha-chat) are one row, the
    // busiest one's status on it; pressed, each under it by its tab's name. Two cells of one role (CI on two machines) stay two.
    // Its place, and what a drag moves: the role with the shortest name (natasha), wherever its cell is
    const sameRow = (ch, items) => {
      const by = new Map(), out = [];
      for (const x of items) if (x.role) by.set(x.name, [...(by.get(x.name) ?? []), x]);
      for (const x of items) {
        const l = (x.role && by.get(x.name)) || [];
        if (new Set(l.map((y) => y.role)).size < 2) { out.push(x); continue; }
        l.sort((p, q) => p.role.length - q.role.length || (p.role < q.role ? -1 : p.role > q.role ? 1 : 0));
        if (l[0] !== x) continue;
        const key = `kit.office.same.${ch}.${x.role}`, open = localGet(key) === "open", as = l.map((y) => y.a).filter(Boolean);
        const top = [...as].sort((p, q) => BUSY.indexOf(q.status) - BUSY.indexOf(p.status))[0], def = roleDef(x.role);
        out.push({ ...x, quiet: l.every((y) => y.quiet), el: () => row(`kit-office-nav-same-${ch}-${x.role}`, x.name, faceOf(def && (def.bot ?? pickBot(def.name)), top?.status, { program: top?.program, name: x.name }),
          !open && as.some(lit), (cx) => { localSet(key, open ? "" : "open"); cx.notify(); }, 0, top?.status === "blocked", tailOf(`${as.length ? `${as.length} 格` : "沒開"} ${open ? "⌄" : "›"}`)),
          more: open ? () => l.map((y) => (y.a ? y.el(D.tabNames[y.a.address]) : y.el())) : null });
      }
      return out;
    };
    // #599: each list a drop_key (top: the top channels; sub-<p>: p's sub-channels; mem-<ch>: ch's members); a row dragged
    // refuses every other list's
    const keys = ["kit-order-top", ...order.filter((c) => parentOf.has(c)).map((c) => `kit-order-sub-${parentOf.get(c)}`), ...order.filter((c) => c !== NONE).map((c) => `kit-order-mem-${c}`)];
    const dnd = D.canOrder && canDrop(div());
    const lists = new Map();   // each list's names as drawn (orderDrop)
    const dropOn = (el, group, before) => el.drop_key(group).drag_over((s) => s.border_1().border_color(t.accent)).on_drag_drop((d, cx) => orderDrop(d, group, before, lists.get(group), D.chanHost, cx));
    const movable = (el, group, it, label, ch = null) => (!dnd || !canDrop(el) ? el
      : dropOn(el.on_drag(`${ORDER}${JSON.stringify({ group, it, ch })}`, label, [...new Set(keys)].filter((k) => k !== group).join("\n"), ch ? `只能在 #${ch} 裡排` : "只能在同一層排").active((s) => s.opacity(0.4)), group, it));
    const endSlot = (group) => dropOn(div().id(`kit-office-nav-end-${group}`).h(12).mx(8).flex_none(), group, "");
    // a cell's name in kit's lists: its tab (machine/tab on another machine than the channels')
    const kitName = (x) => (D.chanHost && x.startsWith(`${D.chanHost}/`) ? x.slice(D.chanHost.length + 1) : x);
    // one channel's row and its cells; upper: what its parent listed (a cell or role in both, natasha: under the parent only)
    const drawCh = (ch, upper, hide = false) => {
      const sub = Boolean(upper), put = (el) => add(sub ? under(under(el)) : under(el));
      const list = tasksOf.get(ch) ?? [], live = ch === NONE ? [] : [...chanMembers(D, ch).keys()].filter((x) => byAddr.has(x));
      const mine = [...new Set([...live, ...D.ags.map((a) => a.address)])].filter((x) => byAddr.has(x) && cellHome.get(x) === ch);
      // #570: the channel's agents (their file's channels:) with no cell open anywhere, grey: a click opens one (1.156).
      // A root role (server-root) runs on root's own core, never one jay opens here: not listed
      // shortcut: a root role told by its name (server-root), as ROOT_CELL; when agent files say which account runs them, use that
      const unread = mine.some((x) => !roleOfA(byAddr.get(x)) && roleUnread(x));
      const defs = (shared(AGENTS_DATA)?.agents ?? []).filter((d) => ch !== NONE && !unread && roleHome.get(d?.name) === ch && !anyRole.has(d.name) && !/(^|-)root(-|$)/.test(d.name)
        && !d.on_demand);   // 1.164 (#613): a role something opens when it needs it (the Gerrit panel its gerrit): not listed while none is open
      const rootsOf = ch === NONE ? [] : [...chanMembers(D, ch).keys()].filter((y) => ROOT_CELL.test(y.slice(6)) && cellHome.get(y) === ch);
      const seen = { addrs: new Set([...mine, ...rootsOf.map((y) => y.slice(6))]), roles: new Set([...mine.map((x) => roleOfA(byAddr.get(x))), ...defs.map((d) => d.name)]) };
      for (const x of [...live, ...mine]) at.set(x, [...(at.get(x) ?? []), ch]);
      if (folded.ch || hide) return seen;
      const hot = list.some((x) => x.asks > 0);
      const busy = list.some(isLive);   // kit mod 1.119: someone is at one of its tasks now (not only working on something)
      // #766 (jay 12/20: #library turned and none of its cells did; 「滑鼠移到轉圈上才顯示是誰」): the turning mark tells, on
      // hover, who is at which card: the cell may be listed under its own channel (nook-backend under #nook)
      const who = busy ? list.flatMap((x) => (x.steps ?? []).filter((s) => s.live).map((s) => {
        const c = cellOfAct((x.acts ?? []).find((a) => a.k === s.k)), y = c && (c.includes("/") ? c : tabAddr(x, c)), a = y && byAddr.get(y);
        const n = y && D.names[y];
        return `${n && y && !n.endsWith(`（${y}）`) ? `${n}（${y}）` : n || y || "有一格"} 在做 #${x.id} ${(x.title ?? "").slice(0, 30)}`;
      })) : [];
      const mark = busy ? div().id(`kit-office-nav-live-${ch}`).flex_none().child(liveMark(t, "working", 10)).tooltip([...new Set(who)].join("\n")) : null;
      // 1.163 (#588, jay 12/18 11:32 「主channel可以是這種 > 符號嗎 這樣我就不用點進去主頁」「只是單純收攏」): a channel with
      // cells, roles or sub-channels under it has a › / ⌄ that only folds them; its name only opens its page (1.161 folded on a
      // second click of the name). A sub-channel starts folded, a parent open; one with nothing under it keeps its #
      const key = sub ? `kit.office.sub.${ch}` : `kit.office.fold.${ch}`;
      const shut = sub ? localGet(key) !== "open" : ch !== NONE && localGet(key) === "shut";
      const kids = ch !== NONE && (mine.length + defs.length + rootsOf.length > 0 || [...parentOf.values()].includes(ch));
      const face = !kids ? glyph(ch === NONE ? "·" : "#") : chev(`kit-office-nav-chev-${ch}`, shut, () => localSet(key, sub ? (shut ? "open" : "") : (shut ? "" : "shut")));
      const go = (cx) => { cx?.notify(); goView({ v: "channel", ch }); };
      if (sub) add(under(movable(row(`kit-office-nav-ch-${ch}`, ch, face, chOn === ch, go, list.length, hot, mark),
        `kit-order-sub-${parentOf.get(ch)}`, ch, `#${ch}`)));
      else add(((el) => (ch === NONE ? el : movable(el, "kit-order-top", ch, `#${ch}`)))(row(`kit-office-nav-ch-${ch}`, ch === NONE ? NONE : ch, face, chOn === ch, go,
        list.length, hot, mark)));
      if (shut) return { ...seen, shut };
      // #599: cells and roles not open in kit's order for the channel (a cell by its role or its tab), the rest after. #1036:
      // the phone's list in the same order (app.js items): kit's order, its member list, by address, then the roles not open
      const mo = (D.chans ?? []).find((c) => c.name === ch)?.order ?? [];
      const roles = mine.filter((x) => !upper?.addrs.has(x)).map((x) => roleOfA(byAddr.get(x)));
      const namesOf = (x) => { const r = roleOfA(byAddr.get(x)), k = kitName(x); return !r ? [k] : roles.filter((y) => y === r).length > 1 ? [k, r] : [r, k]; };
      const all = sameRow(ch, [...mine.filter((x) => !upper?.addrs.has(x)).map((x) => ({ role: roleOfA(byAddr.get(x)), a: byAddr.get(x), keys: namesOf(x), name: titleOf(roleOfA(byAddr.get(x))) ?? kitName(x), at: live.indexOf(x), addr: kitName(x), quiet: quiet(byAddr.get(x)), el: (as) => cell(`kit-office-nav-in-${ch}-${x}`, byAddr.get(x), null, as) })),
        ...defs.filter((d) => !upper?.roles.has(d.name)).map((d) => ({ role: d.name, keys: [d.name], name: d.title || d.name, quiet: true, el: () => template(ch, d) }))]);
      const late = (x) => (x.addr == null ? Infinity : x.at < 0 ? 1e6 : x.at);
      const mg = `kit-order-mem-${ch}`, by = movedNow(mg, mo) ?? mo;
      all.sort((a, b) => byRank(rankIn(by, a.keys), rankIn(by, b.keys)) || byRank(late(a), late(b)) || (a.addr != null ? addrCmp(a.addr, b.addr) : 0));
      // #1045: the rows shown are dragged with N 格閒著 folded too (before 1.217 none was); the hidden ones keep their places
      const { items, fold: idle } = idleFold(ch, all);
      const many = dnd && ch !== NONE && all.length > 1;
      lists.set(mg, { keys: all.map((x) => x.keys[0]), known: mo, ch });
      for (const it of items) { put(many ? movable(it.el(), mg, it.keys[0], it.name, ch) : it.el()); for (const el of it.more?.() ?? []) put(under(el)); }
      // #385: a root cell runs on root's own core (root/t13): Herdr here doesn't list it (home's own does: then it is a cell as any); shown
      // as any cell of its role; a click opens its page (its actions), not a tab here
      for (const y of rootsOf) if (!upper?.addrs.has(y.slice(6))) {
        // #1124: a tab that types to it, here or on another computer: lit while it is in front, and the status Herdr reads off it
        const a = y.slice(6), tab = rootTabAny(a), seen = tab && (allAgents() ?? []).find((x) => x.address === tab);
        put(cell(`kit-office-nav-in-${ch}-${a}`, { address: a, as: "server-root", status: seen?.status ?? "idle", focused: Boolean(tab) && focused()?.terminal === tab }));
      }
      if (idle) put(idle());
      if (many) put(endSlot(mg));
      return seen;
    };
    const tops = chMoved("kit-order-top", chs.filter((c) => !parentOf.has(c)));
    // only the channels kit lists: kit refuses to order one it doesn't know (an old name still on a card), and so the whole drop
    const listed = (l) => ({ keys: l.filter((c) => chKnown.includes(c)), known: chKnown });
    lists.set("kit-order-top", listed(tops));
    for (const ch of tops) {
      const seen = drawCh(ch, null), subs = chMoved(`kit-order-sub-${ch}`, chs.filter((c) => parentOf.get(c) === ch));
      lists.set(`kit-order-sub-${ch}`, listed(subs));
      for (const s of subs) drawCh(s, seen, seen.shut);   // a folded parent: its subs' cells still placed (not 沒在頻道的格), not drawn
      if (dnd && subs.length > 1 && !seen.shut && !folded.ch) add(under(endSlot(`kit-order-sub-${ch}`)));
    }
    if (dnd && tops.filter((c) => c !== NONE).length > 1 && !folded.ch) add(endSlot("kit-order-top"));
    // kit mod 1.130: the cells under no channel, flat (named as under a channel); none: no section
    const loose = D.ags.filter((a) => !at.has(a.address)).sort((a, b) => addrCmp(kitName(a.address), kitName(b.address)));
    if (!loose.length) return root;
    add(fold("loose", "沒在頻道的格"));
    if (!folded.loose) {
      const { items, fold: idle } = idleFold("loose", loose.map((a) => ({ quiet: quiet(a), el: () => cell(`kit-office-nav-loose-${a.address}`, a) })));
      for (const it of items) add(it.el());
      if (idle) add(idle());
    }
    return root;
  }
}

// what the box at the bottom says, per page (Enter: 首頁 / 任務 / a channel hand it to the supervisor, a role is sent it)
const DRAFT = "kit.office.say";   // the box's words not sent yet
const SAY = { home: "跟主管說，會開成一個任務…", tasks: "跟主管說，會開成一個任務…", channel: "在這個頻道說一句…", role: "跟它說一句…（直接送到那格）" };
// 等你's also names the key of the dialog (kit.office), when keys.json has one
const sayPh = (kind) => { const k = kind === "home" ? keyFor("kit.office") : null; return k ? `${SAY[kind]}（${k} 在哪都能叫出來）` : SAY[kind]; };

// a title cut to about n wide characters (CJK one, the rest about half), … at the end; a short one as it is (kit mod 1.98)
// kit mod 1.99 (#245 jay: 左右視窗不是分配的很好，右邊太窄): a card open on a channel page is the main area, about two
// thirds; its talk the third on the right (at least 320). Below NARROW one column: the card, or (「對話 N 則」) its talk.
// width: the panel's (0: not known yet)
export const NARROW = 900;
export const cardSplit = (width) => (width && width < NARROW ? { stacked: true, talk: 0 } : { stacked: false, talk: Math.max(320, Math.round((width || 1200) / 3)) });
// kit mod 1.264 (#733): how many of them fill two lines of a card's title in a column w wide, one a line kept for a word
// that goes to the next line whole (64 at most, 1.274; 1.265: no 16 at least, a 700 window at 150% holds 6): the … is cut in here, a box over two lines shows none
export const titleChars = (w, S, id) => Math.max(4, Math.min(64, 2 * Math.floor((w - 72 - (String(id).length + 1) * S.meta * 0.62) / S.title) - 2));
// kit mod 1.110 (#264 站長: 頻道真的很難用，多看外面軟體): the channel's talk laid out as a chat app's -> items, oldest
// first (the newest at the bottom):
//   day { at }: a day's line before its first item; new: 以下是新訊息, before the first line after seen (the id of the
//   last one you saw; null, or not among them: none)
//   notes { list: [{ m, replies }] }: kit's own lines (talkOf's notice) nobody answered: a run of them one grey line
//   thread { m, replies }: a line on a card ([#ch #N] …) someone said or answered: one row
//   msg { m, replies, same }: a line, its answers under it; same: by the one who said the one above, within 5 minutes
const GROUP = 5 * 60000;
const dayKey = (at) => { const d = new Date(at); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const senderOf = (m) => `${m.from ?? ""}|${m.tab ?? ""}|${m.for ?? ""}`;
export function talkItems(msgs, { seen = null } = {}) {
  const ids = new Set(msgs.map((m) => m.id)), kids = new Map(), at = new Map(msgs.map((m, i) => [m.id, i]));
  for (const m of msgs) if (m.replyTo != null && ids.has(m.replyTo) && m.replyTo !== m.id) kids.set(m.replyTo, [...(kids.get(m.replyTo) ?? []), m]);
  const tops = msgs.filter((m) => m.replyTo == null || !ids.has(m.replyTo) || m.replyTo === m.id);
  const si = seen == null ? -1 : msgs.findIndex((m) => m.id === seen), out = [];
  let day = null, line = si < 0 || si === msgs.length - 1, prev = null;
  for (const q of tops) {
    const replies = kids.get(q.id) ?? [], said = replies.some((r) => !r.notice);
    if (q.at != null && dayKey(q.at) !== day) { day = dayKey(q.at); out.push({ k: "day", at: q.at }); prev = null; }
    if (!line && at.get(q.id) > si) { line = true; out.push({ k: "new" }); prev = null; }
    if (q.notice && !said) {
      if (prev?.k === "notes") prev.list.push({ m: q, replies });
      else out.push(prev = { k: "notes", list: [{ m: q, replies }] });
      continue;
    }
    const k = q.card != null ? "thread" : "msg";
    const same = k === "msg" && prev?.k === "msg" && !prev.replies.length && senderOf(prev.m) === senderOf(q) && q.at != null && prev.m.at != null && q.at - prev.m.at < GROUP;
    out.push(prev = { k, m: q, replies, same });
  }
  return out;
}
// a day's line: 今天, 昨天, else 12/8 (another year: 2025/12/8)
export function dayText(at, now = Date.now()) {
  if (dayKey(at) === dayKey(now)) return "今天";
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (dayKey(at) === dayKey(y.getTime())) return "昨天";
  const d = new Date(at);
  return `${d.getFullYear() === new Date(now).getFullYear() ? "" : `${d.getFullYear()}/`}${d.getMonth() + 1}/${d.getDate()}`;
}
// a line's time: 剛剛, N 分鐘前 within the hour, else its clock (23:41); its day is on the day's line
export function talkTime(at, now = Date.now()) {
  if (at == null) return "";
  return now - at < 3600000 ? agoText(at, now) : clockText(at);
}
export const clockText = (at) => { const d = new Date(at), p = (x) => String(x).padStart(2, "0"); return `${p(d.getHours())}:${p(d.getMinutes())}`; };
// kit mod 1.130 (#295 行動 10): a line's replies folded under it in the phone's words (herdr-mobile web/kit.js): ↳ N 則回覆 ·
// who (the first 3, each once) · 最後 HH:MM
export function repliesLine(replies, nameOf) {
  const last = replies.at(-1)?.at;
  return `↳ ${replies.length} 則回覆 · ${[...new Set(replies.map(nameOf))].slice(0, 3).join("、")}${last != null ? ` · 最後 ${clockText(last)}` : ""}`;
}
// the last line you saw on each channel ({ channel: id }), this screen's (localStorage): where 以下是新訊息 goes
const SEEN = "kit.office.seen";
const seenAll = () => { try { const o = JSON.parse(localGet(SEEN) ?? "{}"); return o && typeof o === "object" ? o : {}; } catch { return {}; } };
const seenOf = (ch) => seenAll()[ch] ?? null;
function seenSet(ch, id) { const o = seenAll(); if (o[ch] === id) return; o[ch] = id; localSet(SEEN, JSON.stringify(o)); }
// a page in its tab: what the left column picked; the task open on the right (the one open last time, or the one a pane
// header's chip asked for), 主管早報 there on 首頁 when none is
// kit mod 1.113: each channel's talk last read (channel -> list), for every copy: a channel opened again shows at once
export const TALKS = new Map();
export class Office extends Agents {
  init(p, cx) {
    this.office = true;   // Agents' 2 s tick only checks kit api: no event log (the Agents button keeps it), no kit agents --json (agents.js)
    super.init(p, cx);
    this.tab = "rel"; this.view = "tasks";
    this.handOff = true;   // an agent dropped on a space while this waits too: the Agents button places it (place.js)
    this.ownPage = KINDS.includes(props()?.page) ? props().page : "home";
    this.kind = pageNow(this.ownPage);   // kit mod 1.111: the one Kit tab shows PAGE (tasks.js openPage)
    this.menuKeys = cx.focus_handle?.() ?? null;   // 頻道 ▾'s menu: ↑↓ Enter
    try { this.menuScroll = ScrollHandle.new(); } catch { this.menuScroll = null; }
    this.keys = cx.focus_handle?.() ?? null;   // Esc closes the card: the keyboard is here once a row is clicked
    this.hasNav = Boolean(find(layout(), NAV.id));
    this.find = InputState.new({ placeholder: "找任務：#編號、字、角色…" });
    this.find.on("change", (_e, cx) => cx.notify());
    this.say = InputState.new({ placeholder: sayPh(this.kind) });
    this.say.on("submit", (_e, cx) => this.compose(cx));
    this.sayPh = sayPh(this.kind);
    this.draft = localGet(DRAFT) || ""; if (this.draft) this.say.set_value(this.draft);   // 1.219 (#1064): typed, not sent, when Herdr quit
    this.talk = null;   // the channel's talk: { ch, list, error, at, loading }
    try { this.talkScroll = ScrollHandle.new(); } catch { this.talkScroll = null; }   // kit mod 1.110: the talk's place, kept at its newest line
    const o = shared(OPEN);
    // 1.219 (#1064): the card open when Herdr quit or the mod loaded again is shown, on 首頁 and 卡片 too (1.108 left it out:
    // a card closed long ago stayed there; cardGone takes one away now). One asked for just now (a pane header's chip,
    // 回到 #N) opens at the next tick. Not the keyboard: you may be at a terminal
    const asked = o?.at && Date.now() - o.at < 10000;
    this.openAt = asked ? null : o?.at ?? null;
    this.opening = true; this.showOpen(cx); this.opening = false;
    this.touchedAt = Date.now(); this.named = 0; this.minute = Math.floor(Date.now() / 60000); this.bornAt = Date.now();
    this.tick(cx);
    cx.timer.every(400, (cx) => this.tick(cx));
    nameOfficePanes(); this.liveNow(); this.readReport(cx); cx.timer.every(60000, (cx) => this.readReport(cx));
    // a window not shown (Windows: minimised) skips it: no redraw while nobody looks (win-build's ask; kit mod 1.117:
    // visible, not active: a window behind another is still seen)
    // kit mod 1.113: drawn again only when 現在 / 動態 changed or the minute turned (「N 分鐘前」); every 2 s for each copy,
    // hidden ones too, made the whole window draw again about twice a second
    cx.timer.every(2000, (cx) => {
      if (once("window", window)?.visible === false) return;
      if (++this.named % 5 === 1) nameOfficePanes();   // a new page's pane: within 10 s
      this.wantedCard(cx);
      if (!this.off) { noticeTick(cx); const k = noticeKey(); if (k !== this.noticed) { this.noticed = k; cx.notify(); } }
      const minute = Math.floor(Date.now() / 60000), was = this.liveKey;
      if (this.kind === "tasks" && this.briefOpen) this.liveNow();   // 動態 in 主管早報 (kit mod 1.119: on 任務)
      if (this.liveKey !== was || minute !== this.minute) { this.minute = minute; cx.notify(); }
    });
  }
  // kit mod 1.131 (#273 行動 9: 首頁 asked Herdr about 20 times a second): Herdr draws this page again after any shared
  // write and when a list it drew from changes, so what those change (the page or view picked, a card asked for, the
  // box's words, the questions' boxes) is looked at only after a draw, and every 2 s anyway (a page in a tab not shown
  // isn't drawn); what time alone moves (a card's 3 s, 10 minutes untouched, an answer's steps, the snackbar, the
  // talk's scrolling) and the tab left while a card is open every tick as before. Each shared key once a tick (held)
  tick(cx) {
    const now = Date.now(), seen = this.drawn !== false, look = seen || now - (this.looked ?? 0) >= 2000 || now < (this.looked ?? 0);
    if (look) { this.drawn = false; this.looked = now; }
    held(() => {
      // #766: with the Kit tab not shown (you at a terminal) a copy not drawn still did all of it, every 400 ms: about 4
      // host calls and 170 KB a second for a page nobody sees. Now only whether a card open there goes (you left it); the
      // tab shown again draws it, and the next tick does the rest
      if (seen) this.off = false; else if (look) this.off = shownPage() === null;
      if (this.off) { if (FORGET.has(this.kind)) this.forgetAgain(cx); return; }
      this.tickHeld(cx, look);
    });
  }
  tickHeld(cx, look) {
    // kit mod 1.111: the left column picked another page for the one Kit tab (1.113: drawn by the render that saw it, follow)
    if (look) this.follow();
    const m = this.moved, n = look ? shared(OPEN) : null;   // (read before a closed card clears it: a card asked for with the page wins)
    if (m) {
      this.moved = null;
      if (m.open) { this.taskOpen = null; this.openTask(m.open, cx); }   // a page's kept card: read again, OPEN, the box
      else if (m.closed) { setShared(OPEN, null); try { this.keys?.focus(); } catch {} }
      if (this.kind === "tasks") this.readReport(cx);
      cx.notify();
    }
    // a card asked for just now (a pane header's chip, tasks.js toOffice; 回到 #N): shown at once
    if (n?.at && n.at !== this.openAt) { this.openAt = n.at; this.showOpen(cx, n); cx.notify(); }
    this.cardGone(cx, look);
    this.afterStep(cx);
    if (FORGET.has(this.kind)) this.forgetAgain(cx);   // (every tick: a card open only; another tab picked doesn't draw a page not shown)
    if (look && this.kind === "home") this.typeBoxes(cx);
    if (look) this.sayBox(cx);
    this.askShots(cx);
    const draft = this.say.value(); if (draft !== this.draft) localSet(DRAFT, this.draft = draft);
    if (this.kind === "channel") { if (look) { this.loadTalk(cx); this.loadDone(cx); } this.talkEnd(cx); this.stickyDay(cx); }
    if (this.kind === "role") this.rootTick(cx);
    if (this.kind === "tasks" && look && viewOf("tasks").f === "every") this.loadEvery(cx);
    this.lateDraw(cx, look);
  }
  // kit mod 1.114: drawn again when a loading page's first second is over (its skeleton), a card's read is a second
  // old (its spinner), or the snackbar comes or goes; nothing otherwise
  lateDraw(cx, look = true) {
    const now = Date.now(), s = this.taskShown, sk = look || this.snackWas ? this.snackKey(now) : "";   // (kit mod 1.131: none shown, one comes with a write: a draw)
    if (this.waitUntil && now >= this.waitUntil) { this.waitUntil = 0; cx.notify(); }
    if (s?.loading && s.since && !s.lateDrawn && late(s.since, now)) { s.lateDrawn = true; cx.notify(); }
    if (sk !== this.snackWas) { this.snackWas = sk; cx.notify(); }
  }
  // kit mod 1.113 (#273 站長: 按下去、切過去畫面都頓很久): another page (the left column's PAGE) or another view of it (a
  // channel, 首頁 / 卡片 pressed again) is taken by the first render or tick that sees it, so the press shows at once, not at
  // the next tick (up to 400 ms on, then more draws). Only this copy's fields here (a render can't write shared state or
  // make a box): the tick after it does the rest (moved: the card to open again, or that one was closed)
  follow() {
    const k = pageNow(this.ownPage);
    if (k !== this.kind) {
      const kept = (this.kept ??= {}), had = Boolean(this.taskOpen);
      if (this.taskOpen && this.taskOpenTask && !FORGET.has(this.kind)) kept[this.kind] = this.taskOpenTask.key; else delete kept[this.kind];
      this.taskOpen = null; this.sayTo = null;
      this.kind = k; this.viewKey = null; this.viewAt = Date.now(); this.pageShown = false;
      this.after = null; this.afterNow = null; this.membersOpen = false; this.pick = null; this.sendFail = null;
      const x = kept[k] && (taskRows(machinesData()?.rows) ?? []).find((y) => y.key === kept[k]);
      if (x) { this.taskOpen = x.key; this.taskOpenTask = x; if (CARDS_READ.has(x.key)) this.taskShown = { key: x.key, data: CARDS_READ.get(x.key) }; }
      this.moved = { open: x ?? null, closed: had };
    }
    const vk = JSON.stringify(viewOf(this.kind));
    if (vk !== this.viewKey) {
      if (this.viewKey != null) {
        this.viewAt = Date.now(); this.membersOpen = false;
        if (FORGET.has(this.kind) && this.taskOpen) { this.taskOpen = null; this.sayTo = null; this.moved = { open: null, closed: true }; }
      }
      this.viewKey = vk;
      const v = viewOf("channel");   // a channel read before: its talk at once, read again at the tick
      if (this.kind === "channel" && v.ch && this.talk?.ch !== v.ch && TALKS.has(v.ch)) this.talk = { ch: v.ch, list: TALKS.get(v.ch), error: null, at: 0, loading: false };
    }
  }
  // the box's words name the card open, or the channel and who answers: a new box when they change (an InputState can't
  // be made while it draws; the old one is left, not released, as the last frame may still hold it)
  sayBox(cx) {
    const ph = this.placeholder();
    if (ph === this.sayPh) return;
    this.sayPh = ph;
    try { const b = InputState.new({ placeholder: ph, value: this.say.value() }); b.on("submit", (_e, cx) => this.compose(cx)); this.say = b; cx.notify(); } catch {}
  }
  placeholder() {
    const v = viewOf(this.kind);
    // kit mod 1.103 (#251 jay typed in the wrong box and opened a stray card): a card open, the bar says on that card
    if (this.onCard()) return `在 #${this.taskOpenTask.id} 上說一句…`;
    if (this.kind !== "channel" || !v.ch || v.ch === NONE) return sayPh(this.kind);
    const C = chanSource(machinesData()?.rows), lead = C.talk ? C.chans.find((c) => c.name === v.ch)?.lead : null;
    if (!C.talk) return `在 #${v.ch} 說一句（交給主管，開成這個頻道的任務）…`;
    let names = {};
    try { names = shortNames(sidebarNames(agents() ?? [], panes(), spaces())); } catch {}
    const who = leadAddr(lead, agents() ?? [], names), shown = roleNames(names, roleOf, roleDefs(shared(AGENTS_DATA))).shown;
    return lead ? `在 #${v.ch} 問一句，${shown[who] ?? nameOf(who)} 會回…` : `在 #${v.ch} 問一句…`;
  }
  // the channel's talk (kit api 1.44): read when its page shows a channel, again every 15 s, at once after you say one
  loadTalk(cx, force = false) {
    const v = viewOf("channel"), C = chanSource(machinesData()?.rows), was = this.talk;
    if (!v.ch || v.ch === NONE || !C.talk) return;
    if (!force && was?.ch === v.ch && (was.loading || Date.now() - was.at < 15000)) return;
    this.talk = { ch: v.ch, list: was?.ch === v.ch ? was.list : TALKS.get(v.ch) ?? null, error: was?.ch === v.ch ? was.error : null, at: Date.now(), loading: true };
    cx.spawn(async (cx) => {
      const r = await channelShow(C.chanHost, v.ch).catch((e) => ({ error: String(e?.message ?? e) }));
      if (this.talk?.ch !== v.ch) return;
      const same = r.list && this.talk.list && JSON.stringify(r.list) === JSON.stringify(this.talk.list);
      this.talk = { ch: v.ch, list: same ? this.talk.list : r.list ?? this.talk.list, error: r.error ?? null, at: Date.now(), loading: false };
      if (r.list) TALKS.set(v.ch, r.list);
      if (!same || r.error) cx.notify();   // kit mod 1.113: the same talk read again (every 15 s): not drawn again
    });
  }
  // the supervisor's morning report (kit office report, kit api 1.46: kept in kit), read here a minute apart, not while drawing
  readReport(cx) {
    const here = (machinesData()?.rows ?? []).find((r) => r.here);
    // kit mod 1.113: only while this copy shows the page with 主管早報 (1.119: 任務); turned to it: read if a minute old
    if (this.kind !== "tasks" || Date.now() - (this.reportAt ?? 0) < 55000) return;
    if (this.reportBusy || once("window", window)?.visible === false || apiCmp(apiOf(here?.api) ?? [0, 0], [1, 46]) < 0) return;
    this.reportAt = Date.now();
    this.reportBusy = true;
    cx.spawn(async (cx) => {
      try {
        const j = kitJson(await kit(["office", "report", "--json"], 30000), "kit office report");
        if (!j.error) {
          const text = typeof j.data?.text === "string" && j.data.text.trim() ? j.data.text.slice(0, 4000) : null, commits = commitsOf(j.data?.commits);
          // kit api 1.51: yesterday's 分工 meetings, how many someone answered; null with none
          const sp = j.data?.split, split = sp && Number.isInteger(sp.all) && sp.all > 0 && Number.isInteger(sp.talked) ? { talked: Math.min(Math.max(0, sp.talked), sp.all), all: sp.all } : null;
          this.report = text || commits.length || split ? { text, at: Number(j.data.at) || null, agent: j.data.agent ?? null, commits, split } : null;
        }
        // kit api 1.52: the six measures (their own read: office report only sums them up in a line)
        if (apiCmp(apiOf(here?.api) ?? [0, 0], [1, 52]) >= 0) {
          const m = kitJson(await kit(["office", "metrics", "--json"], 30000), "kit office metrics");
          if (!m.error) { this.metrics = metricsOf(m.data); this.goals = apiCmp(apiOf(here?.api) ?? [0, 0], [1, 59]) >= 0 ? goalsOf(m.data) : []; }
        }
      } finally { this.reportBusy = false; cx.notify(); }
    });
  }
  liveNow() { const D = officeData(); this.feedRows = feedOf(D); this.liveKey = JSON.stringify(this.feedRows.map((x) => [x.key, x.last?.at])); }
  // a card you asked for that kit hasn't listed yet (交給主管 made it): opened once it shows, given up after 30 s
  wantedCard(cx) {
    const w = this.wanted;
    if (!w) return;
    const x = (taskRows(machinesData()?.rows) ?? []).find((y) => !y.host && y.id === w.id);
    if (x) { this.wanted = null; this.openTask(x, cx); } else if (Date.now() > w.until) this.wanted = null;
  }
  // a click on who: that agent's terminal, here or on its machine; one not in the list says where it is and why not
  goCell(address, name, where, cx) {
    if ((agents() ?? []).some((a) => a.address === address)) { run("pane.focus", { terminal: address }); return; }
    setShared(AGENTS_MSG, { ok: false, label: "任務", text: `${name} 現在不在清單上（${where ?? "這台"}沒連上，或格子關了）`, at: Date.now() });
    cx.notify();
  }
  // kit mod 1.108 (#253): the open card read again every 5 s (Agents' timer) said done, or its machine's list has it no
  // more: 這張已經收了 on it, and the page underneath after 3 s
  cardGone(cx, look = true) {
    const k = this.taskOpen;
    if (!k || (this.taskOpenTask?.key === k && this.taskOpenTask.state === "done")) { this.gone = null; return; }   // kit mod 1.120: opened from 做完
    if (this.gone?.key === k) { if (Date.now() - this.gone.at >= 3000) { this.gone = null; this.closeCard(cx); } return; }
    const s = this.taskShown;
    if (s?.key === k && s.data?.state === "done") { this.gone = { key: k, at: Date.now() }; cx.notify(); return; }
    if (!look) return;   // kit mod 1.131: the machines' list changes with a shared write, which draws again
    const rk = k.slice(0, k.lastIndexOf("#")), r = (machinesData()?.rows ?? []).find((y) => y.key === rk);
    const listed = r?.state === "ok" && !r.reported && Array.isArray(r.tasks) ? r.tasks.find((y) => `${rk}#${y.id}` === k) ?? null : undefined;
    if (listed?.state === "done" || listed === null) { this.gone = { key: k, at: Date.now() }; cx.notify(); }
  }
  // kit mod 1.108 (#253): 首頁 is the overview (1.111: 卡片 the list): a card opened there goes when you leave its tab, or
  // after 10 minutes untouched
  forgetAgain(cx) {
    if (!this.taskOpen) { this.pageShown = false; return; }   // kit mod 1.113: Herdr's tabs looked at only while a card is open
    const tab = pageTab(this.kind), shown = Boolean(tab) && shownTab() === tab, left = this.pageShown && !shown;
    this.pageShown = shown;
    if (this.taskOpen && (left || Date.now() - (this.touchedAt ?? 0) > IDLE)) this.closeCard(cx);
  }
  showOpen(cx, o = shared(OPEN)) {
    const same = (y) => (y.host ?? null) === (o.host ?? null) && y.id === o.id;
    // 1.292 (#1264): a done one is on no list but 做完 N 個: ‹ 回到 #N opens it again from there
    const x = o && ((taskRows(machinesData()?.rows) ?? []).find(same) ?? [...DONE.values()].flatMap((d) => [...d.byCh.values()].flatMap((c) => c.list)).find(same));
    if (x) this.openTask(x, cx);
  }
  // the box talks on the open card (kit mod 1.103); on a channel's page it can talk in the channel instead (kit mod 1.105,
  // #253: 對 #N / 對頻道 on the box; kit mod 1.120: the channel first each time one opens)
  canTalkChannel() { const v = viewOf(this.kind); return this.kind === "channel" && Boolean(v.ch) && v.ch !== NONE && Boolean(this.taskOpen && this.taskOpenTask); }
  // kit mod 1.120: the box sits under the channel's talk, so there it says in the channel unless 對 #N is picked
  onCard() { return Boolean(this.taskOpen && this.taskOpenTask) && (!this.canTalkChannel() || this.sayTo === "card"); }
  sayToward(to, cx) { if (this.sayTo === to) return; this.sayTo = to; this.sayBox(cx); cx.notify(); }
  toggleTask(x, cx) {
    this.sayTo = null; this.touchedAt = Date.now();
    super.toggleTask(x, cx);
    this.viewAt = Date.now();   // another card: kit's words from before go (message)
    setShared(OPEN, this.taskOpen ? { host: x.host, id: x.id, ...(this.openAt ? { at: this.openAt } : {}) } : null);
    this.sayBox(cx);
    if (!this.opening) try { this.keys?.focus(); } catch {}
  }
  openTask(x, cx) { if (this.taskOpen !== x.key) this.toggleTask(x, cx); }
  // kit mod 1.109 (#253 站長 answered 通過 on an open card, then nothing told him what came of it or what was next): an
  // answer pressed here (a card, 找我的, 首頁's 最久的題目) is remembered with where; afterStep follows it
  answer(p, text, cx) {
    if (p.task != null) lastOn.set(`${p.host ?? ""}|${p.task}`, text);
    this.after = { key: askKey(p), p, card: this.taskOpen ?? null, home: FORGET.has(this.kind) && Boolean(this.taskOpen), view: JSON.stringify(viewOf(this.kind)), pressAt: Date.now(), at: null };
    this.afterNow = null;
    super.answer(p, text, cx);
    this.afterStep(cx);   // kit mod 1.113: 答好了 at the press (the answer leaves the lists at once, agents.js answering)
  }
  // on the timer, not while drawing: once kit took it (common.js ANSWERED), afterNow says 答好了 (and kit's 按了之後) for
  // 4 s, with the next step: 還有 N 件等你 › 帶我走 (opened on the next one; stays till 20 s), or 沒有要你做的了 ✓ (and a
  // card opened on 首頁 goes back to the overview at 4 s). Not taken: dropped (kit's red words say why); another page
  // or card: dropped
  afterStep(cx) {
    const a = this.after, now = Date.now();
    if (!a || a.over) return;
    if (JSON.stringify(viewOf(this.kind)) !== a.view || (this.taskOpen && this.taskOpen !== a.card)) { this.after = null; this.afterNow = null; cx.notify(); return; }
    const got = answeredNow(now).get(a.key);
    // not taken (yet): kit still at it, wait; kit said no (1.113: it was out of the lists from the press), the block goes
    if (!got) { if (answeringNow(a.p) == null) { this.after = null; this.afterNow = null; cx.notify(); } return; }
    if (!a.at) { a.at = now; a.text = got.text; }
    const asks = guideOrder(pendingRows(machinesData()?.rows).filter((p) => !p.fyi)), said = now - a.at < SAID;
    const next = said || (asks.length && now - a.at < NEXT) ? { said, text: a.text, then: a.p.then ?? null, left: asks.length, next: asks[0] ? askKey(asks[0]) : null, card: a.card } : null;
    if (!next) { a.over = true; if (a.home && !asks.length && this.taskOpen === a.card) this.closeCard(cx); }
    if (JSON.stringify(next) !== JSON.stringify(this.afterNow)) { this.afterNow = next; cx.notify(); }
  }
  // the block afterStep made: on the card it was pressed on (its body's top), or 首頁 / 找我的 once no card is open
  afterBox(t, S, card = null) {
    const a = this.afterNow;
    if (!a || (card != null && a.card !== card)) return null;   // a page draws its list only with no card open
    // kit mod 1.114: 已答 is the snackbar's at the bottom (with 撤銷); here what comes of it and what is next. None left:
    // 都答完了, and a way back to 首頁 (Superhuman's inbox zero, not a dead end)
    return v_flex().id("kit-office-after").flex_none().px(14).py(8).gap(6).border_b(1).border_color(t.border).text_size(S.small)
      .when(a.said && Boolean(a.then), (el) => el.child(div().text_color(t.muted).child(`按了之後：${a.then}`)))
      .child(a.left ? h_flex().child(btn(t, S.small, "kit-office-after-guide", `還有 ${a.left} 件等你 › 帶我走`, { small: true, kind: "primary", on: () => openGuide(a.next) }))
        : h_flex().id("kit-office-after-none").gap(10).items_center().child(markEl(t, "ok")).child(div().text_color(t.done).font_semibold().child("都答完了"))
          .when(this.kind !== "home" || Boolean(this.taskOpen), (el) => el.child(btn(t, S.small, "kit-office-after-home", "回等你", { small: true, kind: "outline", on: (cx) => { this.closeCard(cx); goView({ v: "home" }); } }))));
  }
  closeCard(cx) { if (this.taskOpen) { this.taskOpen = null; this.sayTo = null; setShared(OPEN, null); this.sayBox(cx); try { this.keys?.focus(); } catch {} cx.notify(); } }

  // the box at the bottom: 首頁 / 任務 hand the line to the supervisor; a channel asks it there (kit channel say, its lead
  // answers; an older kit: to the supervisor as a task of that channel); a role's page sends it to that terminal; given
  // back when it didn't go
  // a card open (kit mod 1.103): said on that card, as its box did (sayTask: the line on its talk at once)
  compose(cx) {
    const text = this.say.value().trim(), v = viewOf(this.kind);
    if (this.onCard()) return this.sayTask(this.taskOpenTask, cx, this.say);
    if (!text) return this.say.focus();   // kit mod 1.271 (#253): nothing written yet: to the box, not nowhere (the phone does too)
    if (this.sending) return;
    this.say.set_value(""); this.sending = true; this.sendFail = null;
    cx.spawn(async (cx) => {
      let r;
      if (this.kind === "role" && v.a) {
        let s;
        try { s = await hc(["send", "--json", v.a, text]); } catch (e) { s = { code: 1, stderr: String(e?.message ?? e) }; }
        r = s?.code === 0 ? { ok: true, kept: true, text: `送給 ${v.a} 了` } : { ok: false, kept: false, text: `沒送出：${String(s?.stderr || s?.stdout || s?.code).trim()}` };
      } else {
        const ch = this.kind === "channel" && v.ch && v.ch !== NONE ? v.ch : null, C = chanSource(machinesData()?.rows);
        r = await (ch && C.talk ? channelSay(C.chanHost, ch, text) : sayOffice(text, ch)).catch((e) => ({ ok: false, kept: false, text: `沒送出：${e?.message ?? e}` }));
        if (ch && C.talk && r.kept) { this.talkStick = true; this.loadTalk(cx, true); }   // kit mod 1.110: to the bottom, where it shows
        // asked in a channel: the talk shows it with whom it waits for, so no second line above (only a failure says so)
        if (ch && C.talk && r.ok) r.quiet = true;
      }
      this.sending = false;
      this.sendFail = r.kept ? null : { why: r.text, at: Date.now() };   // kit mod 1.114: on the box in red, 重試
      if (!r.quiet) setShared(AGENTS_MSG, { ok: r.ok, part: r.kept, label: "任務", text: r.text, at: Date.now() });
      if (!r.kept) { if (!this.say.value()) this.say.set_value(text); } else refreshPending(cx);
      if (Number.isInteger(r.id) && this.kind !== "role") this.wanted = { id: r.id, until: Date.now() + 30000 };   // its card opens on the right once listed
      cx.notify();
    });
    cx.notify();
  }

  render() {
    this.drawn = true;   // kit mod 1.131: the next tick looks again (tick)
    this.follow();   // kit mod 1.113: a page or view picked just now, drawn now
    const t = theme(), z = fs(), S = sizes(z), D = officeData(), v = viewOf(this.kind), msg = shared(AGENTS_MSG);
    this.talkDrawn = null;   // talkBox sets it when the talk is on screen (talkEnd scrolls only then)
    const x = this.taskOpen ? D.tasks.find((y) => y.key === this.taskOpen) ?? this.taskOpenTask : null;
    const page = () => v.v === "tasks" ? this.tasksPage(t, S, D, v) : v.v === "channel" ? this.channelPage(t, S, D, v) : v.v === "role" ? this.rolePage(t, S, D, v) : this.homePage(t, S, D, v);
    // kit mod 1.103 (#251): a card open on any page is the main area (1.99's channel layout), its talk the third beside it
    const split = x ? cardSplit(this.width) : null;
    const root = v_flex().id("kit-office-root").size_full().bg(t.surface).text_size(S.body).text_color(t.foreground)
      .on_size_change((size, cx) => { const zm = Number(settings()?.zoom) || 1, w = Math.round(size.width / zm); this.height = Math.round(size.height / zm); if (w !== this.width) { this.width = w; cx.notify(); } })
      .when(Boolean(this.keys), (el) => el.track_focus(this.keys))
      .on_mouse_move((_e, cx) => { this.touchedAt = Date.now(); if (this.kind === "channel") this.stickySoon(cx); })   // kit mod 1.108: 首頁's card stays while you are here (1.131: the scrollbar dragged, stickyDay)
      .on_key_down((e, cx) => { this.touchedAt = Date.now(); if (this.askKey(e, cx)) return; if (e.key === "escape" && this.membersOpen) { this.membersOpen = false; cx.notify(); cx.stop_propagation(); return; } if (e.key === "escape" && this.taskOpen) { this.closeCard(cx); cx.stop_propagation(); } });
    // kit mod 1.109: an answer pressed here is said where it was pressed (afterBox), not again at the top
    const mine = (msg?.label === "回答" && msg.ok !== false && this.after && msg.at >= this.after.pressAt && msg.at - this.after.pressAt < 130000) || this.onItem(msg);
    const head = (el) => el.child(this.topBar(t, S, D, v)).when(v.v === "channel" && Boolean(this.membersOpen), (e2) => e2.child(this.memberList(t, S, D, v.ch))).when(["任務", "回答", "收回", "知道了"].includes(msg?.label) && !mine, (e2) => e2.child(this.message(t, z, msg)));
    // kit mod 1.110: a channel's talk is its own scroll area, a row each child, held by talkScroll (kept at the newest)
    const chat = v.v === "channel" && D.talk && Boolean(v.ch) && v.ch !== NONE && Boolean(this.talkScroll);
    const scroll = (id, inner) => (chat ? this.talkArea(t, S, inner.id(id).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.talkScroll)) : v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar().child(inner));
    const bar = (el) => el.when(chat && this.talkNew > 0, (e2) => e2.child(this.newBar(t, S)));
    // #1124: root's cell: its screen the whole page (畫面), or what was handed to it (任務)
    if (!split && this.rootSeen(v)) return head(root).child(this.rootTasks ? scroll("kit-office-body", page()) : this.rootView(t, S)).child(this.rootFoot(t, S));
    if (chat) return this.chanLayout(t, z, S, D, v, x, head(root), (el) => bar(el.child(scroll("kit-office-body", page()))));
    if (!split) return root.child(h_flex().flex_1().min_h(0).items_start()
      .child(bar(head(v_flex().flex_1().h_full().min_w(0)).child(scroll("kit-office-body", page()))).child(this.composer(t, S, v))));
    // a card open (kit mod 1.99 a channel page, 1.103 every page): the page's head across, the card the main area, its
    // talk on the right (a channel: what the channel said about it; else the card's own 討論串); narrow: one of them,
    // switched on a line under the head. The one box (the bar, said on the card) sits under the card's 討論串
    const ch = v.v === "channel", talkOn = split.stacked && this.talkSide === x.key;
    const n = ch ? (this.talk?.ch === v.ch ? this.talk.list ?? [] : []).filter((m) => m.cards?.includes(x.id)).length : talkCount(this.taskShown?.key === x.key ? this.taskShown : null);
    const talk = ch ? page() : cardTalk(t, z, x, this.taskShown?.key === x.key ? this.taskShown : { loading: true }, D.now);
    const card = () => v_flex().h_full().flex_1().min_w(0).child(this.cardColumn(t, z, S, D, x, (this.width || 1200) - split.talk, ch)).when(ch && !split.stacked, (el) => el.child(this.composer(t, S, v)));
    return head(root)
      // kit mod 1.112: card or talk as two segments (not two buttons)
      .when(split.stacked, (el) => el.child(h_flex().id("kit-office-split-tabs").flex_none().items_center().border_b(1).border_color(t.border)
        .child(h_flex().flex_1().min_w(0).px(10).py(6).child(segChips(t, S, "kit-office-split-seg", [
          { id: "kit-office-show-card", label: `任務 #${x.id}`, on: !talkOn, click: (cx) => { this.talkSide = null; cx.notify(); } },
          { id: "kit-office-show-talk", label: ch ? "對話" : "討論串", n, on: talkOn, click: (cx) => { this.talkSide = x.key; cx.notify(); } }])))
        // kit mod 1.105 (#253): the card's × is on the card's side; on the talk's side too
        .when(talkOn, (e2) => e2.child(h_flex().id("kit-office-talk-close").size(28).mr(8).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
          .text_size(S.title).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("關掉任務（Esc）")
          .on_mouse_down("left", stop).on_click((_e, cx) => this.closeCard(cx)).child("×")))))
      .child(h_flex().flex_1().min_h(0).items_start()
        .when(!talkOn, (el) => el.child(card()))
        .when(!split.stacked || talkOn, (el) => el.child(v_flex().id("kit-office-talk-side").h_full().min_w(0)
          .when(split.stacked, (e2) => e2.flex_1()).when(!split.stacked, (e2) => e2.w(split.talk).flex_none().border_l(1).border_color(t.border))
          .child(scroll("kit-office-body", talk)).when(ch, bar).when(!ch && !split.stacked, (e2) => e2.child(this.composer(t, S, v))))))
      .when(split.stacked, (el) => el.child(this.composer(t, S, v)))
      .when(Boolean(this.rootSeen(v)), (el) => el.child(this.rootFoot(t, S)));   // root's: a card open beside it took 開通打字 away
  }
  // kit mod 1.120 (#295 §4, as Slack's): a channel's talk on the left (opened at the newest, the box under it), its tasks on
  // the right by where they stand; a task opens in their place under 「‹ 回到 #頻道」. Both sides keep their place: the talk
  // is the same element whatever is open on the right, the list keeps its own ScrollHandle. Narrow (< CHAN_NARROW): one
  // column, the talk or (任務 N ›) the tasks, the box at the bottom
  chanLayout(t, z, S, D, v, x, root, talk) {
    const narrow = this.width > 0 && this.width < CHAN_NARROW, right = narrow && (Boolean(x) || this.chanTasks === v.ch);
    this.sideScroll ??= (() => { try { return ScrollHandle.new(); } catch { return null; } })();
    const side = () => v_flex().id("kit-office-chan-side").h_full().min_w(0)
      .when(narrow, (el) => el.flex_1()).when(!narrow, (el) => el.w(chanSideW(this.width)).flex_none().border_l(1).border_color(t.border))
      .child(x ? this.chanTask(t, z, S, D, v, x) : this.chanTaskList(t, S, D, v, narrow));
    return root.child(h_flex().flex_1().min_h(0).items_start()
      .when(!right, (el) => el.child(talk(v_flex().id("kit-office-chan-talk").flex_1().h_full().min_w(0)).when(!narrow, (e2) => e2.child(this.composer(t, S, v)))))
      .when(!narrow || right, (el) => el.child(side())))
      .when(narrow, (el) => el.child(this.composer(t, S, v)));
  }
  // the right column: 任務 and 跟你有關｜全部 (this channel's counts), its tasks by where they stand (CHAN_GROUPS), the
  // ones done in the last 7 days folded into 做完 N 個 ›
  chanTaskList(t, S, D, v, narrow) {
    const all = D.tasks.filter((x) => chOf(x) === v.ch), list = D.cards.filter((x) => chOf(x) === v.ch), done = this.doneOf(D, v.ch);
    const head = h_flex().id("kit-office-chan-side-head").flex_none().min_h(42).px(14).py(6).gap(8).items_center().flex_wrap().border_b(1).border_color(t.border)
      .when(narrow, (el) => el.child(backLink(t, S, "kit-office-chan-talk-back", `回到 #${v.ch}`, (cx) => { this.chanTasks = null; cx.notify(); })))
      .when(!narrow, (el) => el.child(headTitle(t, S, "任務"))).child(div().flex_1())
      .when(D.related != null, (el) => el.child(segChips(t, S, "kit-office-rel-chips", this.relChips(t, S, D, { mine: all.filter((x) => x.forYou !== "none").length, all: openIn(D, new Set([v.ch])) }))));
    const body = v_flex().id("kit-office-chan-tasks").flex_1().min_h(0).overflow_y_scrollbar().pb(16)
      .when(Boolean(this.sideScroll), (el) => el.track_scroll(this.sideScroll));
    if (this.notReady(t, S, D, body)) return v_flex().size_full().child(head).child(body);
    if (!list.length && !done.n) body.child(this.quiet(t, S, list.length < all.length ? "沒有跟你有關的任務（按上面的「全部」看全部）" : "這個頻道還沒有任務"));
    const rows = list.map((x) => { const w = taskWhere(x, D); return { x, w, g: chanGroupOf(x, w.where, D.stuckKeys) }; });
    for (const [k, label] of CHAN_GROUPS) {
      const g = rows.filter((r) => r.g === k);
      if (!g.length) continue;
      body.child(band(t, S, `kit-office-chan-group-${k}`, label, { n: g.length, color: k === "stuck" ? t.ansi1 : k === "you" ? t.accent : null }));
      for (const r of g) body.child(this.taskRow(t, S, D, r.x, r.w, true));
    }
    this.moreLine(t, S, D, new Set([v.ch]), list.length, body);
    if (done.n) {
      const open = this.doneOpen === v.ch;
      body.child(h_flex().id("kit-office-chan-done").flex_none().px(14).py(8).gap(6).items_center().cursor_pointer().tooltip("7 天內做完的")
        .text_size(S.small).font_semibold().text_color(t.muted).hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.doneOpen = open ? null : v.ch; cx.notify(); })
        .child(statusMark(t, "done")).child(`做完 ${done.n} 個 ${open ? "‹" : "›"}`));
      if (open) for (const x of done.list) body.child(this.taskRow(t, S, D, x, undefined, true));
    }
    return v_flex().size_full().child(head).child(body);
  }
  // #1278: talk with Natasha about the task open here (only where natashaTask() says she is there to be opened)
  talkAbout(S, id) { return btn(theme(), S.small, id, "跟 Natasha 談", { small: true, kind: "outline", on: () => natashaTask()?.() }); }
  // a task open in the right column: 「‹ 回到 #頻道」 over it (back: the list where it was), the task with its own 討論串
  chanTask(t, z, S, D, v, x) {
    return v_flex().size_full()
      .child(h_flex().id("kit-office-chan-back-bar").flex_none().min_h(42).px(14).gap(8).items_center().justify_between().border_b(1).border_color(t.border)
        .child(backLink(t, S, "kit-office-chan-back", `回到 #${v.ch}`, (cx) => this.closeCard(cx), "回到頻道（Esc）"))
        .children(natashaTask() ? [this.talkAbout(S, "kit-office-chan-natasha")] : []))
      .child(this.cardColumn(t, z, S, D, x, this.width > 0 && this.width < CHAN_NARROW ? this.width : chanSideW(this.width), true));
  }
  doneOf(D, ch) { return DONE.get(D.chanHost ?? "")?.byCh.get(ch) ?? { n: 0, list: [] }; }
  // the channels' machine's tasks done in the last 7 days (kit task list --state done), a minute apart, on the tick
  loadDone(cx) {
    const rows = machinesData()?.rows, C = chanSource(rows), r = (rows ?? []).find((y) => Array.isArray(y.channels) && y.channels.length);
    if (!r || !C.talk) return;
    const k = C.chanHost ?? "", was = DONE.get(k);
    if (was && (was.busy || Date.now() - was.at < 60000)) return;
    DONE.set(k, { at: Date.now(), busy: true, byCh: was?.byCh ?? new Map() });
    const host = r.here ? null : r.machine ?? null;
    cx.spawn(async (cx) => {
      const got = await doneTasks(C.chanHost).catch((e) => ({ error: String(e?.message ?? e) }));
      const byCh = new Map();
      for (const y of got.list ?? []) if (y && typeof y.channel === "string" && Number.isInteger(y.id)) byCh.set(y.channel, [...(byCh.get(y.channel) ?? []), y]);
      for (const [ch, l] of byCh) byCh.set(ch, { n: l.length, list: (tasksOf(l.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))) ?? []).map((y) => ({ ...y, state: "done", key: `${r.key}#${y.id}`, where: rowLabel(r), host })) });
      DONE.set(k, { at: Date.now(), busy: false, byCh: got.error ? was?.byCh ?? new Map() : byCh });
      if (!got.error) cx.notify();
    });
  }
  // kit mod 1.177 (#656): the cards with recurring rules (kit task list --every), on the cards' machine (as loadDone's)
  loadEvery(cx) {
    const rows = machinesData()?.rows, C = chanSource(rows), r = (rows ?? []).find((y) => Array.isArray(y.channels) && y.channels.length) ?? (rows ?? []).find((y) => y.here);
    if (!r) return;
    const host = r.here ? null : r.machine ?? null, k = C.chanHost ?? "", was = EVERY.get(k);
    if (was && (was.busy || Date.now() - was.at < 60000)) return;
    EVERY.set(k, { ...was, at: Date.now(), busy: true });
    cx.spawn(async (cx) => {
      const got = await everyTasks(C.chanHost).catch((e) => ({ error: String(e?.message ?? e) }));
      const list = got.error ? was?.list ?? null : (tasksOf(got.list, Infinity) ?? []).filter((y) => y.every.length).map((y) => ({ ...y, key: `${r.key}#${y.id}`, where: rowLabel(r), host }));
      EVERY.set(k, { at: Date.now(), busy: false, list, error: got.error ?? null });
      cx.notify();
    });
  }

  // the page's head (kit mod 1.119, #295 §3 頁首: components.js pageHead): one line, its name (or ‹ the page, a card open
  // on 等你 / 任務), its filters as one row of pills (the first 「跟你有關｜全部」 where it lists tasks), 「N 分鐘前更新」 in
  // dim, at most one solid button (帶我走 on 等你); a machine not read this time as a line under it
  topBar(t, S, D, v) {
    const a = v.v === "role" ? D.ags.find((y) => y.address === v.a) : null, list = v.v === "channel" ? D.cards.filter((x) => chOf(x) === v.ch) : [];
    const read = Math.max(D.d?.at ?? 0, D.d?.pendAt ?? 0), note = read ? (D.now - read < JUST ? "剛剛更新" : `${agoText(read, D.now)}更新`) : null;
    const back = FORGET.has(v.v) && Boolean(this.taskOpen) ? backLink(t, S, "kit-office-back-home", PAGES[v.v], (cx) => this.closeCard(cx), `回到${PAGES[v.v]}（Esc）`) : null;
    let title = back, chips = null, primary = null, right = null, under = null;
    const head = (text) => { title ??= headTitle(t, S, text); };
    const side = () => (right ??= h_flex().flex_none().gap(8).items_center());
    if (v.v === "home") {
      head(read ? `等你 ${D.asks.length}` : "等你");   // (#733) no number before anything was read: 0 looked like nothing waits
      const f = this.homeFilter(v), n = { q: D.asks.length, reply: (D.mine?.items ?? []).filter((i) => i.kind === "reply" && !this.cleared?.has(i.id)).length };
      if (!back) chips = segChips(t, S, "kit-mine-filters", MINE_F.map(([k, label]) => ({ id: `kit-mine-f-${k ?? "all"}`, label, n: k ? n[k] || null : null, on: f === k, click: () => goView({ v: "home", f: k }) })));
      // kit mod 1.106 (#256): one at a time, the most urgent first
      // kit mod 1.307 (#253): it stays there after an answer (on the next one): its own line under the head pushed the questions down, and up again 20 s later under the pointer
      if (!back && D.asks.length) primary = () => btn(t, S.small, "kit-office-guide", `帶我走（${D.asks.length}）`, { small: true, kind: "primary", on: () => openGuide(this.afterNow?.next ?? null) });
    } else if (v.v === "tasks") {
      head("任務");
      const c = D.mine?.counts, sN = c ? c.stuck.n : D.stuck.length, red = c ? c.red.n : 0, pick = (k, ch) => () => goView({ ...v, v: "tasks", ...k, ...(ch !== undefined ? { ch } : {}) });
      // #731: 跟你有關｜全部 one segmented choice; the channels behind one 頻道 ▾ (a row of them overflowed and cut 卡住 off),
      // their pills on a line under the head while it is open; a pick closes it
      // kit mod 1.248 (#1188): in a menu under it, over the page (a Herdr without menus: that line, as before)
      // kit mod 1.258 (#693): 定期 lists everyone's rules: neither side is lit there, a click goes back to the cards
      const rel = this.relChips(t, S, D).map((c) => (v.f === "every" ? { ...c, on: false, click: (cx) => { c.click(cx); pick({ f: null })(); } } : c)), chs = channelsOf(D.cards);
      const chan = { label: v.ch == null ? "頻道" : v.ch === NONE ? NONE : `#${v.ch}`, on: v.ch != null, dot: v.ch == null || v.ch === NONE ? null : chanColor(t, v.ch) };
      const list2 = () => [{ id: "kit-office-chip-all", label: "全部頻道", on: v.ch == null, click: (cx) => { this.chanOpen = false; pick({}, null)(cx); } },
        ...chs.map(([ch, l]) => ({ id: `kit-office-chip-${ch}`, label: ch === NONE ? NONE : `#${ch}`, n: D.cards === D.tasks ? openIn(D, new Set([ch])) : l.length, on: v.ch === ch, dot: ch === NONE ? null : chanColor(t, ch),
          click: (cx) => { this.chanOpen = false; pick({}, v.ch === ch ? null : ch)(cx); } }))];
      if (!back) chips = [rel.length > 0 && segChips(t, S, "kit-office-rel-seg", rel, this.width ? this.width - 22 : 0),
        chs.length > 0 && canMenu() && menuChip(t, S, "kit-office-chan-pick", { ...chan, open: Boolean(this.chanOpen), items: list2(), maxH: Math.max(120, Math.min(420, (this.height || 480) - 60)),
          keys: this.menuKeys, scroll: this.menuScroll, at: this.menuAt ?? -1, move: (i, cx) => { this.menuAt = i; cx.notify(); }, change: (o, cx) => { this.chanOpen = o; this.menuAt = -1; cx.notify(); } }),
        ...headChips(t, S, [
          // kit mod 1.178: 定期 by 全部, not after every channel, where a narrow window cut it off
          { id: "kit-office-chip-every", label: "定期", on: v.f === "every", click: pick({ f: v.f === "every" ? null : "every" }) },
          chs.length && !canMenu() ? { id: "kit-office-chan-pick", ...chan, label: `${chan.label} ${this.chanOpen ? "▴" : "▾"}`, on: v.ch != null || Boolean(this.chanOpen), click: (cx) => { this.chanOpen = !this.chanOpen; cx?.notify?.(); } } : null,
          sN ? { id: "kit-office-chip-stuck", label: "卡住", n: sN, on: v.f === "stuck", dot: t.ansi1, click: pick({ f: v.f === "stuck" ? null : "stuck" }) } : null,
          c ? { id: "kit-office-chip-ci", label: red ? "CI 紅" : "CI 全綠", n: red || null, on: v.f === "ci", dot: red ? t.ansi1 : t.done, click: pick({ f: v.f === "ci" ? null : "ci" }) } : null])];
      if (!back && this.chanOpen && chs.length && !canMenu()) under = filterChips(t, S, "kit-office-chan-chips", list2());
      side().child(Input.new(this.find).w(this.width ? Math.min(180, Math.max(80, this.width - 22)) : 180).h(28).px(10).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(S.small).text_color(t.foreground));
    } else if (v.v === "channel") {
      title ??= h_flex().flex_none().gap(6).items_center().when(Boolean(v.ch) && v.ch !== NONE, (el) => el.child(chanDot(t, "kit-office-ch-dot", v.ch)))
        .child(div().max_w(320).truncate().text_size(S.body).font_semibold().child(chName(v.ch ?? NONE)));
      // kit mod 1.120: with the talk, 跟你有關｜全部 head the tasks on the right; narrow, 任務 N › switches to them
      const chat = D.talk && Boolean(v.ch) && v.ch !== NONE;
      chips = D.related != null && !chat ? segChips(t, S, "kit-office-rel-chips", this.relChips(t, S, D)) : null;
      const lead = leadOf(D, v.ch);
      side();
      if (lead) right.child(h_flex().id("kit-office-lead").flex_none().gap(8).items_center()
        .child(avatar(t, S.face, { program: D.ags.find((g) => g.address === lead)?.program, name: D.names[lead] ?? lead }))
        .child(div().text_size(S.small).text_color(t.muted).child(`負責 ${D.names[lead] ?? nameOf(lead)}`)));
      // kit mod 1.110 (#264): 成員 N opens its members under the head (1.120: the tasks are the right column)
      right.children(headChips(t, S, [{ id: "kit-office-members-btn", label: `成員 ${chanMembers(D, v.ch).size}`, on: Boolean(this.membersOpen), click: (cx) => { this.membersOpen = !this.membersOpen; cx.notify(); } }]));
      if (chat && this.width > 0 && this.width < CHAN_NARROW && !this.taskOpen && this.chanTasks !== v.ch)
        right.children(headChips(t, S, [{ id: "kit-office-ch-tasks", label: `任務 ${D.cards === D.tasks ? openIn(D, new Set([v.ch])) : list.length} ›`, click: (cx) => { this.chanTasks = v.ch; cx.notify(); } }]));
    } else {
      const seen = this.rootSeen(v);
      head((seen ? titleOf("server-root") : null) ?? D.names[v.a] ?? v.a ?? "角色");
      if (seen) side().child(div().flex_none().font_family(mono()).text_size(S.meta).text_color(t.muted).child(seen));
      if (seen) { const go = (on) => (cx) => { this.rootTasks = on; if (this.rootShot) { this.rootShot.pin = true; this.rootShot.end = true; } cx.notify(); };
        chips = segChips(t, S, "kit-office-root-seg", [{ id: "kit-office-root-show", label: "畫面", on: !this.rootTasks, click: go(false) }, { id: "kit-office-root-tasks", label: "任務", on: Boolean(this.rootTasks), click: go(true),
          n: D.tasks.filter((x) => x.acts?.some((c) => !c.done && c.agent === v.a)).length || null }]); }
      if (a) side().child(div().flex_none().text_size(S.small).text_color(t.muted).child(`${a.restarting ? "重開中" : a.silent ? "在跑，沒回報狀態" : SHOWN[a.status] ?? a.status} · ${a.address}`))
        .child(btn(t, S.small, "kit-office-role-open", "打開那格", { small: true, kind: "outline", on: () => focusCell(a.address) }));
    }
    if (back && natashaTask()) side().child(this.talkAbout(S, "kit-office-natasha"));
    if (!this.hasNav)   // a layout with no left column: 等你 / 任務 here
      side().child(btn(t, S.small, "kit-office-go-home", "等你", { small: true, kind: "outline", on: () => goView({ v: "home" }) }))
        .child(btn(t, S.small, "kit-office-go-tasks", "任務", { small: true, kind: "outline", on: () => goView({ v: "tasks", ch: null }) }));
    // 剛剛更新 gives way first in a head too narrow for one line (it says nothing is wrong); older than that, it stays
    const noteEl = note && !(note === "剛剛更新" && this.width > 0 && this.width < (v.v === "tasks" ? 1080 : 480)) && (v.v === "home" || v.v === "tasks") ? headNote(t, S, note) : null;
    const bar = pageHead(t, S, "kit-office-head", { title, chips: back ? null : chips, right, note: noteEl, primary: primary?.() ?? null });
    const since = D.stale?.length ? Math.min(...D.stale.map((x) => x.since ?? Infinity)) : null;
    const notices = noticeStrip(t, S, D.now, this.width);   // #962
    return v_flex().id("kit-office-top").when(!notices, (el) => el.flex_none()).when(Boolean(notices), (el) => el.min_h(0)).child(bar)   // 1.245: a low window shrinks the strip
      .when(Boolean(notices), (el) => el.child(notices))
      .when(Boolean(under), (el) => el.child(div().id("kit-office-under-head").flex_none().px(14).py(8).border_b(1).border_color(t.border).child(under)))
      .when(Boolean(D.missingCards || D.stale?.length), (el) => el.child(h_flex().id("kit-office-stale").flex_none().px(14).py(6).gap(8).items_center().border_b(1).border_color(t.border)
        .text_size(S.small).text_color(t.muted).child(statusMark(t, "wait"))
        .child(div().min_w(0).truncate().child(D.missingCards || `${[...new Set(D.stale.map((x) => x.where))].join("、")} 這次沒讀到（那台回得太慢），顯示${Number.isFinite(since) ? ` ${agoText(since, D.now)}` : "上次"}讀到的`))));
  }
  // kit mod 1.107 (#259), 1.119 (#295: the first pills of every task list): 跟你有關 N｜全部 M; null: kit says nothing
  // n: the counts (a channel's own); else every task's
  relChips(t, S, D, n = { mine: D.related, all: openIn(D) }) {
    if (D.related == null) return [];
    const all = showAll(), pick = (to) => (cx) => { setShowAll(to); cx?.notify?.(); };
    return [{ id: "kit-office-rel-mine", label: "跟你有關", n: n.mine, on: !all, click: pick(false) }, { id: "kit-office-rel-all", label: "全部", n: n.all, on: all, click: pick(true) }];
  }
  homeFilter(v) { const f = v.f === "you" ? "q" : v.f; return MINE_F.some(([k]) => k === f) ? f : null; }
  // the box at the bottom, as a chat app's composer
  composer(t, S, v) {
    const card = this.onCard(), two = this.canTalkChannel();
    const tag = two ? null : card ? `#${this.taskOpenTask.id}` : v.v === "channel" && v.ch ? chName(v.ch) : v.v === "role" && v.a ? v.a : null;
    // kit mod 1.105 (#253): a channel's page with a card open: which one the box talks to (kit mod 1.120: the channel first)
    const pick = (to) => (cx) => this.sayToward(to, cx), fail = this.sendFail;
    // kit mod 1.114: 已答's snackbar over it; a line that didn't go: the box red, why and 重試 (the words stay in it)
    return v_flex().flex_none().px(S.pad).pt(8).pb(8).gap(6)
      .when(Boolean(this.snackOf()), (el) => el.child(this.snack(t, S)))
      .when(Boolean(fail), (el) => el.child(h_flex().id("kit-office-send-failed").gap(8).items_center().text_size(S.small).text_color(t.ansi1)
        .child(markEl(t, "bad")).child(div().flex_1().min_w(0).truncate().child(fail.why))
        .child(btn(t, S.small, "kit-office-send-retry", "重試", { small: true, kind: "outline", on: (cx) => this.compose(cx) }))))
      .child(h_flex().id("kit-office-composer").w_full().h(44).px(12).gap(8).items_center().rounded(8).border_1().border_color(fail ? t.ansi1 : t.border).bg(t.background)
        .when(two, (el) => el.child(segChips(t, S, "kit-office-say-seg", [{ id: "kit-office-say-chan", label: "對頻道", on: !card, click: pick(null) },
          { id: "kit-office-say-card", label: `對 #${this.taskOpenTask?.id}`, on: card, click: pick("card") }])))
        .when(Boolean(tag), (el) => el.child(div().flex_none().text_size(S.small).font_semibold().text_color(t.muted).child(tag)))
        .child(Input.new(this.say).flex_1().text_size(S.body).text_color(t.foreground))
        .child(btn(t, S.small, "kit-office-send-line", this.sending && !card ? "送出中…" : card ? "說" : "送出", { small: true, kind: "primary", off: Boolean(this.sending) && !card, on: (cx) => this.compose(cx) })));
  }

  // kit mod 1.114 (ui-feel; Gmail's, Material's snackbar): the answer just given, one line at the bottom for 6 s: 已答：…
  // and 撤銷 while kit still takes it back (kit pending undo); the newest only
  snackOf(now = Date.now()) {
    let a = null, k = null;
    for (const [key, v] of answeredNow(now)) if (now - v.at < SNACK && (!a || v.at >= a.at)) { a = v; k = key; }
    return a ? { a, k, back: a.until && now < a.until ? { id: a.p.id, host: a.p.host ?? null, until: a.until, text: a.text } : null } : null;
  }
  snackKey(now = Date.now()) { const n = this.snackOf(now); return n ? `${n.k}|${n.a.at}|${Boolean(n.back)}` : ""; }
  snack(t, S) {
    const n = this.snackOf();
    if (!n) return null;
    const going = n.back && answeringNow(n.back) != null;
    const then = this.afterNow?.left && !this.taskOpen ? n.a.p.then : null;   // on 等你: 按了之後 here (on a card, and with none left: afterBox)
    return h_flex().id("kit-office-snack").flex_none().h(40).px(14).gap(10).items_center().rounded(8).bg(t.raised).border_1().border_color(t.border).text_size(S.small)
      .child(markEl(t, "ok")).child(div().flex_1().min_w(0).truncate().child(`已答：${n.a.text}　${askText(n.a.p)}${then ? `　按了之後：${then}` : ""}`))
      .when(Boolean(n.back), (el) => el.child(btn(t, S.small, `kit-office-undo-${n.k}`, going ? "送出中…" : "撤銷", { small: true, kind: "outline", off: going, on: (cx) => undoAnswer(this, n.back, cx) })));
  }
  // kit's words already shown on what they are about (kit mod 1.114): an answer kit didn't take (on its question, 重試),
  // a line that didn't go (on the box): not again at the top
  onItem(msg) {
    if (msg?.ok !== false) return false;
    if (msg.label === "回答") return Object.values(shared(ANSWER_FAIL) ?? {}).some((f) => Math.abs((f.at ?? 0) - (msg.at ?? 0)) < 3000);
    return msg.label === "任務" && Boolean(this.sendFail) && Math.abs(this.sendFail.at - (msg.at ?? 0)) < 3000;
  }
  // kit mod 1.114 (ui-feel, NN/g): a page still loading shows nothing its first second, then a grey skeleton; not read
  // anywhere: why, and 再讀一次 (never 「沒有…」 while it loads) -> the box, or null when it is read
  waitPage(t, S, D, box, since = D.d?.started ?? this.bornAt) {
    if (D.phase === "ok") return null;
    if (D.phase === "error") return box.child(failState(t, S, "kit-office-load-error", `讀不到 kit：${D.why ?? "每一台都沒回"}`, (cx) => loadMachines(cx), "kit-office-load-again"));
    return this.waitFor(t, box, since);
  }
  waitFor(t, box, since, n = 6) {
    if (!late(since)) { this.waitUntil = (since ?? Date.now()) + LATE; return box; }
    return box.child(loadingState(t, n));
  }
  // a section's head (kit mod 1.112: the CI panel's grey band): its name, its count on the right, what it is in grey
  section(t, S, label, n, right = null, color = null) {
    return band(t, S, `kit-office-sec-${label}`, label, { n, note: right, color });
  }
  quiet(t, S, text) { return div().px(14).py(10).text_size(S.small).text_color(t.muted).child(text); }

  // a task in a list (kit mod 1.119, #295 §3 卡列: components.js taskRow): #id and its title, ● #channel · 多久前 on the
  // right; under it its steps as dots, where it stands in plain words (machines.js whereOf: 等你, 卡住 red only past its ETA
  // or flagged by the patrol, 在做 only while its cell is at it, else 在等：…) and who has it (a click goes there)
  taskRow(t, S, D, x, w = taskWhere(x, D), narrow = this.width > 0 && this.width < ROW_WIDE) {
    const { fl } = w, asks = x.state === "done" ? [] : asksOf(x, D), title = x.title || "（沒有標題）";
    // kit mod 1.124 (#390: he looked for a question and saw only its card's name): a task that asks you is named by its question, its own name under it
    const where = asks.length ? { tone: "you", text: `等你${asks.length > 1 ? ` ${asks.length} 題` : ""} · ${title}` } : w.where;
    const at = x.last?.at ?? x.at ?? x.since, who = whoText(x, D);
    // 誰: who has it; a click goes to that agent, not the card (the text color only while it is at this task: isLive)
    const a = agentOfTask(x, D), addr = a?.address ?? (x.tabs[0] ? tabAddr(x, x.tabs[0]) : null);
    const go = addr ? (cx) => this.goCell(addr, who, x.where, cx) : null, fid = `kit-task-hc-${x.key}`, face0 = askerFace(t, S, addr, D, a?.as ?? null);
    const face = a && face0 ? faceCard(t, fid, face0, { want: this.faceOn === fid, up: this.faceUp === true, over: (cx) => { const up = cardUp(Number(settings()?.zoom) || 1); if (this.faceOn !== fid || this.faceUp !== up) { this.faceOn = fid; this.faceUp = up; cx.notify(); } }, go, card: () => this.cellCard(t, S, D, a, go) }) : face0;
    return taskRowEl(t, S, `kit-task-${x.key}`, { narrow, face, num: x.id, title: (asks.length && askWords(asks[0])) || x.title, ch: x.channel, at, now: D.now, steps: x.steps ?? [], more: x.actsMore ?? 0, red: fl?.k ?? null, where,
      who: who === "—" ? null : { id: `kit-task-who-${x.key}`, text: who, live: isLive(x), tip: `跳到 ${who}`, go },
      on: this.taskOpen === x.key, dim: x.private, click: (cx) => this.openTask(x, cx) });
  }
  // the card over a face (kit mod 1.248, #1188), from what the page has already: its name, its state and address, what it says
  // it is doing (Herdr's status line), the cards it has, 去那格 (the row's name goes there too)
  cellCard(t, S, D, a, go) {
    const has = D.tasks.filter((x) => x.state !== "done" && x.tabs.some((tb) => tabAddr(x, tb) === a.address)), doing = statusLine(terminals() ?? [], a.address);
    const line = (label, words) => labeled(t, S, `kit-office-hc-${label}`, label, () => v_flex().gap(2).children(words.map((w) => div().min_w(0).truncate().text_color(t.foreground).child(w))));
    return v_flex().gap(8)
      .child(h_flex().gap(10).items_center().child(askerFace(t, S, a.address, D, a.as ?? null) ?? div())
        .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(S.name).font_semibold().text_color(t.foreground).child(D.names[a.address] ?? a.address))
          .child(h_flex().gap(6).items_center().text_size(S.meta).text_color(t.muted).child(SHOWN[a.status] ?? a.status ?? "").child(div().font_family(mono()).text_color(t.dim).child(a.address)))))
      .when(Boolean(doing), (el) => el.child(line("在做", [cut(doing, 60)])))
      .child(line("手上", has.length ? [...has.slice(0, 3).map((x) => `#${x.id} ${cut(x.title || "（沒有標題）", 28)}`), ...(has.length > 3 ? [`另外 ${has.length - 3} 張`] : [])] : ["沒有卡"]))
      .when(Boolean(go), (el) => el.child(h_flex().child(btn(t, S.small, "kit-office-hc-go", "去那格", { small: true, kind: "outline", on: go }))));
  }
  // kit mod 1.124 (#390): what needs your fingerprint, on top of 等你 and of 任務 whatever channel is picked there; some: the
  // first three, the rest on 等你 (任務 is for the tasks)
  signBox(t, S, D, box, some = false) {
    const l = guideOrder(D.asks.filter((p) => toSign(p) && (some || !opening(p))), D.now), list = l;
    if (!l.length) return;
    // #731: on 任務 one line (ten of them pushed the tasks off the page): how many, the newest with its channel and card,
    // 到等你簽 › (where they are, with where to press)
    if (some) {
      const p = l[0], c = cardOf(D, p.task, p.host, p.taskChannel, p.taskTitle);
      const of = [c && ![NONE, UNKNOWN].includes(c.ch) ? `#${c.ch}` : null, c ? `#${c.id}${c.title ? ` ${cut(c.title, 24)}` : ""}` : null].filter(Boolean).join(" · ");
      box.child(itemRow(t, S, "kit-office-sign-line", { mark: statusMark(t, "you"), click: () => goView({ v: "home" }),
        lead: h_flex().min_w(0).gap(6).items_center().text_size(S.small).font_semibold().child(div().flex_1().min_w(0).truncate().child(`要你簽 ${l.length} 題`))
          .child(div().flex_none().font_normal().text_color(t.accent).child("到等你簽 ›")),
        sub: `最新：${cut(askWords(p), 60)}${of ? `（${of}）` : ""}` }));
      return;
    }
    box.child(band(t, S, "kit-office-sign", "要你簽", { n: l.length, color: t.accent }));
    // kit mod 1.126: where to press, once for all of them (each said it: two questions filled the page)
    if (!canSignHere()) box.child(div().pl(72).pr(16).pb(8).child(this.signPath(t, S, "all")));   // 1.203: starts where the rows' words do
    for (const p of list) { this.keyAsks.push(p); box.child(this.askRow(t, S, D, p, "ch")); }
  }
  // #564: one row for a cell that asked 3 or more: who, N 題, the newest; a click opens them (newest first) under it
  lotBox(t, S, D, box, who, l) {
    const k = `lot:${who}`, open = this.lotOpen === k, nw = l.reduce((a, b) => ((b.since ?? 0) > (a.since ?? 0) ? b : a)), name = String(D.names[nw.asker] ?? nameOf(nw.asker)).replace(/^[\w.-]+\//, "").replace(/^[a-z]/, (c) => c.toUpperCase());
    // kit mod 1.203 (#876): a row like the questions': who asked (its face, its name first), N 題 and when on the right
    box.child(itemRow(t, S, `kit-office-lot-${who}`, { mark: statusMark(t, "you"), face: askerFace(t, S, D.ags.some((g) => g.address === nw.asker) ? nw.asker : null, D, D.tabNames[nw.asker] ?? nw.asker), on: open,
      lead: leadLine(t, S, `kit-office-lot-${who}-lead`, { who: D.names[nw.asker] ?? nameOf(nw.asker), right: () => rowRight(t, S, `${l.length} 題`, nw.since, D.now) }),
      main: div().min_w(0).truncate().text_size(S.name).font_medium().child(`${name} 問的 ${l.length} 題 ${open ? "▾" : "›"}`),
      sub: open ? null : `最新：${cut(askText(nw), 60)}`, click: (cx) => { this.lotOpen = open ? null : k; cx.notify(); } }));
    if (open) for (const p of [...l].sort((a, b) => (b.since ?? 0) - (a.since ?? 0))) { this.keyAsks.push(p); box.child(this.askRow(t, S, D, p, "ch")); }
  }
  table(t, S, D, list, box) {
    for (const x of list) box.child(this.taskRow(t, S, D, x));
    return box;
  }
  // a question waiting for you (畫面 1-1's 等你): a dot (amber within 3 days, grey older), the question, when; its task,
  // who asks and which machine under it (a click opens the task); its buttons. One you can't answer here (a signature,
  // 放行, another account's) says where, with one button to go there.
  // 等你 by keyboard (kit mod 1.49): with the keyboard on the office itself (a row clicked; not in a box, so an IME's digits
  // pick its words there), ↑↓ walks the questions, a digit picks an answer and Enter sends it (two keys: no answer
  // by one stray key), Esc lets it go
  askChoices(p) { return answerable(p) && !(signed(p) && !canSignHere()) ? [...p.choices, ...(selfOk(p) ? [SELF] : [])] : []; }
  askKey(e, cx) {
    const m = e.modifiers ?? {};
    // a card open (kit mod 1.103: the list is hidden behind it): no keys to its questions
    if (viewOf(this.kind).v !== "home" || this.taskOpen || !this.keys?.is_focused?.() || m.control || m.alt || m.platform || m.function || e.is_held) return false;
    const list = this.keyAsks ?? [], k = (p) => `${p.host ?? ""}|${p.id ?? p.name}`;
    let i = list.findIndex((p) => k(p) === this.pick?.key);
    const done = () => { cx.stop_propagation(); cx.notify(); return true; };
    if (e.key === "down" || e.key === "up") {
      if (!list.length) return false;
      i = i < 0 ? 0 : Math.min(list.length - 1, Math.max(0, i + (e.key === "down" ? 1 : -1)));
      this.pick = { key: k(list[i]), armed: null };
      return done();
    }
    if (i < 0) return false;
    const p = list[i], cs = this.askChoices(p);
    if (/^[1-9]$/.test(e.key) && Number(e.key) <= cs.length) { this.pick = { key: k(p), armed: cs[Number(e.key) - 1] }; return done(); }
    if (e.key === "enter" && this.pick.armed) { const text = this.pick.armed; this.pick = { key: null, armed: null }; this.answer(p, text, cx); return done(); }
    if (e.key === "escape" && this.pick.armed) { this.pick.armed = null; return done(); }
    return false;
  }
  // 等你 by typing (kit mod 1.52): every question that takes an answer has a box under it; Enter or 送出 sends the words
  // as the answer (kit pending answer takes any text). An InputState can't be made while it draws: made here, per tick,
  // for the questions drawn (keyAsks). shortcut: a gone question's box is dropped, not released (the last frame may
  // still hold it); a few per day, fine until questions come by the hundred
  typeBoxes(cx) {
    const want = new Map((this.keyAsks ?? []).filter((p) => this.askChoices(p).length).map((p) => [`${p.host ?? ""}|${p.id ?? p.name}`, p]));
    const had = this.typed ??= new Map();
    for (const k of [...had.keys()]) if (!want.has(k)) had.delete(k);
    for (const [k, p] of want) {
      if (had.has(k)) { had.get(k).p = p; continue; }
      try {
        const box = { state: InputState.new({ placeholder: "或打你自己的回答，Enter 送出" }), p, text: "" };
        box.state.on("change", (_e, cx) => { box.text = box.state.value(); cx.notify(); });
        box.state.on("submit", (_e, cx) => this.sendTyped(k, cx));
        had.set(k, box);
      } catch { return; }
      cx.notify();
    }
  }
  sendTyped(k, cx) {
    const box = this.typed?.get(k), text = box?.state.value().trim();
    if (!text) return;
    box.state.set_value(""); box.text = "";
    this.answer(box.p, text, cx);
    cx.notify();
  }
  // kit mod 1.102: folded behind a small 自己打… (every question had an open box); a click opens it
  typeRow(t, S, hk) {
    const box = this.typed?.get(hk);
    if (!box) return null;
    if (!box.open) return div().id(`kit-office-type-open-${hk}`).text_size(S.small).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { box.open = true; cx.notify(); box.state.focus(); }).child("自己打…");   // the cursor in it (kit mod 1.271, #253)
    // kit mod 1.201 (jay 12/22 「電腦版不能打字啊」): it sits in the answers' wrapping row, where nothing gave it a width and
    // the box shrank to a sliver; it takes the rest of the line, at least 280, else a line of its own
    return h_flex().id(`kit-office-type-${hk}`).flex_1().min_w(280).gap(8).items_center()
      .child(Input.new(box.state).flex_1().h(30).px(10).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(S.small).text_color(t.foreground))
      .when(Boolean(box.text.trim()), (el) => el.child(btn(t, S.small, `kit-office-type-send-${hk}`, "送出", { small: true, kind: "primary", on: (cx) => this.sendTyped(hk, cx) })));
  }
  // a question (kit mod 1.119, #295 §3 題目: components.js questionCard, one kind on 等你, 帶我走, a role and the task card):
  // bold, one dim line (card: its task #N 標題 first, where no task head is above it; 選一個／要你做／要簽章, who asked, the
  // machine, how long), what it needs, its answers (the recommended one solid), 自己打… folded; picked: the keyboard's
  askRow(t, S, D, p, card = false, fresh = false) {
    const who = askerOf(p, D.who), key = p.id ?? p.name;
    const hk = `${p.host ?? ""}|${key}`, picked = this.pick?.key === hk, cs = picked ? this.askChoices(p) : [], armed = picked ? this.pick.armed : null;
    const hint = !picked ? null : armed ? `按 Enter 送出「${armed === SELF ? "你自己決定" : armed}」· Esc 取消`
      : cs.length ? `按 1–${cs.length} 選答案（${cs.map((c, n) => `${n + 1} ${c === SELF ? "你自己決定" : c}`).join("、")}）· ↑↓ 換題` : "這題不能用鍵盤回答 · ↑↓ 換題";
    const c = card ? cardOf(D, p.task, p.host, p.taskChannel, p.taskTitle) : null;
    const h12 = (x) => String(x ?? "").replace(/^[^：:]{1,24}[：:]/, "").slice(0, 12), same = c?.title && h12(c.title) === h12(p.what ?? p.name);   // #564: Natasha 問：… is the question
    const lch = c && ![NONE, UNKNOWN].includes(c.ch) ? c.ch : null, lwho = who ? D.names[who] ?? who : p.asker ? nameOf(p.asker, p.host ?? null) : null;   // jay 12/22 「完全沒agent 名」: another machine's cell isn't found by its pid; kit's agent (its role), else its tab (machines.js asker)
    // kit mod 1.203 (#876): what it wants and how long on the first line's right, as an inbox's time; the card's title and the machine under the words
    const right = () => rowRight(t, S, askKind(p), p.since, D.now, p.sign ? t.accent : null);
    const leadEl = () => leadLine(t, S, `kit-office-lead-${p.kind}-${key}`, { task: c?.id ?? null, ch: lch, who: lwho, right, go: c?.x ? (cx) => this.openTask(c.x, cx) : null });
    const meta = [c?.title && !same ? cut(c.title, 60) : null, p.where].filter(Boolean).join(" · ");
    const face = askerFace(t, S, who, D, who ? null : p.asker), head = questionHead(t, S, { id: `kit-office-q-${p.kind}-${key}`, text: askWords(p), leadEl, meta, blocking: Boolean(p.blocking), go: c?.x ? (cx) => this.openTask(c.x, cx) : null }), { body, buttons } = this.askBits(t, S, p, key, who, card !== "ch", armed);
    return questionCard(t, S, `kit-office-ask-${p.kind}-${key}`, { head, body, buttons, typed: p.steps?.length ? null : this.typeRow(t, S, hk), hint,
      picked, blocking: Boolean(p.blocking), face, fresh,
      // a click on the card (not its buttons, which keep their click) puts the keyboard here, on this question
      press: (_e, cx) => { this.pick = { key: hk, armed: null }; try { this.keys?.focus(); } catch {} cx.notify(); } });
  }
  // what goes under a question's words, 等你's and 帶我走's alike (kit mod 1.106): #198 its steps and kit's check (running,
  // ok: one green line, the steps folded; fail: red, why, 再檢查一次), the words to type, its pages, 按了之後 (kit 0.32.34's
  // then) -> { body: [elements], buttons }. away(): a button that goes elsewhere (帶我走 closes). kit mod 1.119 (#295 要簽章的題):
  // one to sign that this computer can't: where to press it, finger by finger, and 送到手機 (the notice again)
  askBits(t, S, p, key, who, path = true, armed = null) {   // path false: 要你簽 said where to sign on top (signBox)
    const steps = p.steps?.length ? p.steps : null, ck = p.check_result, done = ck?.state === "ok", body = [];
    const again = (p.choices ?? []).find((c) => c === "做好了") ?? p.choices?.[0] ?? null;
    const go = (label, id, on) => btn(t, S.small, id, label, { small: true, kind: "outline", on: (cx) => { on(cx); this.away?.(); } });
    const phone = signed(p) && !canSignHere();
    // kit mod 1.225 (#1097 站長 「像這種任務都沒附圖我哪知道成果」): its pictures first, big; fetched by the timer (askShots)
    if (p.task && p.shots?.length) { (this.shotWant ??= new Map()).set(askKey(p), p); body.push(shotRow(t, S, { host: p.host ?? null, id: p.task }, p.shots, `kit-office-shots-${key}`, true)); }
    if (phone && path) body.push(this.signPath(t, S, key));
    body.push(...rootBits(t, S, p, key));
    if (steps && !done) body.push(this.stepsBox(t, S, p, key, 0));
    if (ck) body.push(this.checkLine(t, S, p, key, again, 0));
    // kit api 1.55: the words to type, and where (a permission only you can give); #171 行動 16: a 複製 beside it
    if (p.say && !steps) body.push(h_flex().gap(8).items_start()
      .child(div().flex_1().min_w(0).text_size(S.small).text_color(t.foreground).child(textBlock(`kit-office-say-${key}`, `${p.in ? `到 ${p.in} ` : ""}打：${p.say}`)))
      .child(btn(t, S.small, `kit-office-say-copy-${key}`, "複製", { small: true, kind: "outline", on: (cx) => copyOn(p.say)({}, cx) })));
    // #180: the page it points to (a design draft, a 說明頁), one press away
    if (p.pages?.length > 0) body.push(div().pt(2).on_mouse_down("left", stop).child(pagesRow(t, S.small, `kit-office-page-${key}`, p.pages, p.host ?? null, {})));
    if (p.then) body.push(labeled(t, S, `kit-office-then-${key}`, "按了之後", () => textBlock(`kit-office-then-text-${key}`, p.then)));   // 1.203: label | words
    // kit mod 1.180 (#703): how a 驗收 was checked, so what was not tried shows before 通過
    if (p.how) body.push(labeled(t, S, `kit-office-how-${key}`, "怎麼驗的", () => textBlock(`kit-office-how-text-${key}`, p.how)));
    const buttons = ck || phone ? null   // (送到手機 waits for a kit command: the mod does not write kit's notice itself)
      : answerable(p) ? answerRow(t, S.small, p, (q, text, cx) => this.answer(q, text, cx), { roomy: true, armed }).flex_wrap()
      : p.kind === "sign" ? go("到 Kit 簽", `kit-office-sign-${p.name}`, () => this.kitPanel("machines"))
      : /^allow-/.test(p.id ?? "") ? go("到 Kit 放行", `kit-office-allow-${p.id}`, () => this.kitPanel(null))
      : who ? go("打開那格", `kit-office-cell-${key}`, () => focusCell(who)) : null;
    return { body, buttons };
  }
  // the pictures of the questions drawn since the last tick, fetched (each once, loadShots); drawn again when they came
  askShots(cx) {
    const want = this.shotWant; if (!want?.size) return;
    this.shotWant = null;
    for (const [k, p] of want) {
      const id = `${k}|${p.shots.map((s) => s.name).join()}`;
      if ((this.shotAsked ??= new Set()).has(id)) continue;
      this.shotAsked.add(id);
      cx.spawn(async (cx) => { if (await loadShots({ host: p.host ?? null, id: p.task }, p.shots)) cx.notify(); });
    }
  }
  // 要簽章 (#295 §3): where to press, in the order the fingers go, and that the phone was told already
  signPath(t, S, key) {
    return v_flex().id(`kit-office-sign-path-${key}`).gap(2)
      .child(div().text_size(S.small).text_color(t.foreground).child(NO_SIGN))
      .child(div().text_size(S.small).text_color(t.muted).child("手機應該已經跳通知，點通知直接到這題"));
  }
  // #198 the steps of a 要你做: a number each, its words; a long command is a 複製指令 button and one grey line, a page an
  // 打開 button (pagesRow)
  stepsBox(t, S, p, key, pl = 16) {   // (STEP_OPENED: the steps whose 打開 was pressed, "<key>-<i>")
    const box = v_flex().id(`kit-office-steps-${key}`).pl(pl).pt(4).gap(8).on_mouse_down("left", stop);
    p.steps.forEach((s, i) => box.child(h_flex().gap(10).items_start()
      .child(div().size(20).flex_none().rounded(10).border_1().border_color(t.border).flex().items_center().justify_center()
        .font_family(mono()).text_size(S.meta).text_color(t.muted).child(String(i + 1)))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(S.body).line_height(1.45).child(typeof s.text === "string" ? textBlock(`kit-office-step-text-${key}-${i}`, s.text) : s.text))
        .when(Boolean(s.copy), (el) => el.child(h_flex().gap(8).items_center()
          .child(btn(t, S.small, `kit-office-step-copy-${key}-${i}`, "複製指令", { small: true, kind: "outline", on: (cx) => copyOn(s.copy)({}, cx) }))
          .when(Boolean(s.note), (r) => r.child(div().min_w(0).truncate().text_size(S.small).text_color(t.muted).child(s.note)))))
        // kit mod 1.115: a web address is this step's own button, 打開 (the browser, outside Herdr: the dialog stays); kit's
        // check finds it done by itself. A page (a path) is 看說明頁 as everywhere (pressed in a window, the window goes)
        .when(Boolean(s.open?.url), (el) => el.child(h_flex().gap(8).items_center()
          .child(btn(t, S.small, `kit-office-step-open-${key}-${i}`, "打開", { small: true, kind: "primary", on: (cx) => { openPageTab(s.open, p.host ?? null, {}); STEP_OPENED.add(`${key}-${i}`); recheck(p); cx.notify(); } }))
          .child(div().text_size(S.small).text_color(t.muted).child("在瀏覽器開"))))
        .when(Boolean(s.open?.url) && Boolean(p.check) && STEP_OPENED.has(`${key}-${i}`), (el) => el.child(div().text_size(S.small).text_color(t.muted).child("做好了 kit 會自己發現")))
        .when(Boolean(s.open) && !s.open?.url, (el) => el.child(pagesRow(t, S.small, `kit-office-step-open-${key}-${i}`, [s.open], p.host ?? null, {}))))));
    return box;
  }
  // kit's check after 做好了: 檢查中…（what it checks）; ✓ the check (when), green; ✗ why, red, and 再檢查一次 (做好了 again)
  checkLine(t, S, p, key, again, pl = 16) {
    const ck = p.check_result, at = ck.at ? new Date(ck.at) : null, hm = at ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` : null;
    const line = h_flex().id(`kit-office-check-${key}`).pl(pl).pt(4).gap(8).items_center().text_size(S.small);
    if (ck.state === "running") return line.child(spin(10, t.working)).child(div().text_color(t.muted).child(`檢查中…${p.check ? `（${p.check}）` : ""}`));
    if (ck.state === "ok") return line.child(div().text_color(t.done).child(`✓ ${p.check ?? "檢查過了"}${hm ? `（${hm}）` : ""}`));
    // #433: part of it done (pressed on 2 of 3 machines): the progress in grey, not a red failure
    const part = ck.state === "partial";
    return line.child(div().flex_1().min_w(0).text_color(part ? t.muted : t.ansi1).child(`${part ? "◐" : "✗"} ${ck.why ?? "檢查沒過"}`))
      // kit mod 1.121 (#379): pressed, it says 送出中… (greyed) till kit's check comes back
      .when(Boolean(again), (el) => el.child(btn(t, S.small, `kit-office-check-again-${key}`, answeringNow(p) != null ? "送出中…" : "再檢查一次", { small: true, kind: "outline", off: answeringNow(p) != null, on: (cx) => this.answer(p, again, cx) })));
  }
  // what you just answered stays 10 s, saying so (else the row was gone at once and a press looked like nothing)
  // kit's words after 回答 or 任務 (kit mod 1.47): one quiet line under the title, a dot and the words in the body's
  // font, not a framed mono box over the first question; a good one goes by itself after 8 s, a failure after 10 s (kit
  // mod 1.98: one stayed at the top for hours), or once you open another page, channel or card; × closes it at once.
  // kit's hints for a terminal (（打 kit pending 看有哪些）) are left out: jay doesn't type kit
  message(t, z, msg) {
    const S = sizes(z), ok = msg.ok !== false, part = !ok && msg.part;   // part (kit mod 1.271, #253): written down, only not told: no 沒做成, not red
    if (Date.now() - (msg.at ?? 0) > (ok ? 8000 : 10000) || (this.viewAt && (msg.at ?? 0) < this.viewAt)) return div();
    const text = String(msg.text ?? "").replace(/[（(][^（）()]*打 kit[^（）()]*[）)]/g, "").split("\n").map((l) => l.trim()).filter(Boolean).join(" · ");
    return h_flex().id("kit-office-msg").flex_none().px(14).py(6).gap(8).items_center().border_b(1).border_color(t.border).text_size(S.small)
      .child(markEl(t, ok ? "ok" : part ? "part" : "bad"))
      .child(div().flex_1().min_w(0).text_color(ok || part ? t.foreground : t.ansi1).when(ok, (el) => el.truncate()).child(ok || part ? text : `沒做成：${text}`))
      .child(div().id("kit-office-msg-close").flex_none().px(4).cursor_pointer().text_color(t.muted).hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", stop).on_click((_e, cx) => { setShared(AGENTS_MSG, null); cx.notify(); }).child("×"));
  }
  // kit mod 1.114 (ui-feel; GitHub's Done, Superhuman's): what you answered isn't lost: 已處理, folded at the end of 找我的,
  // kit's answers of the last day (kit status's answered) and the ones just given here kit doesn't list yet; 撤銷 on one
  // kit still takes back (kit api 1.46's undo time)
  doneBox(t, S, D, box) {
    const got = doneRows(D.d?.rows), here = [...answeredNow(D.now)].map(([k, a]) => ({ k, id: a.p.id, host: a.p.host ?? null, question: a.p.what ?? a.p.name ?? "", answer: a.text, at: a.at, until: a.until }));
    const list = [...here.filter((a) => !got.some((b) => b.id === a.id && b.host === a.host)), ...got].sort((a, b) => b.at - a.at).slice(0, 20);
    if (!list.length) return false;
    const open = folded.done === false;
    box.child(band(t, S, "kit-office-done", "已處理", { n: list.length, note: "一天內答過的", open, toggle: (_e, cx) => { folded.done = open; cx.notify(); } }));
    if (open) for (const a of list) {
      const back = a.until && D.now < a.until ? { id: a.id, host: a.host, until: a.until, text: a.answer } : null;
      box.child(listRow(t, S, `kit-office-done-${a.host ?? ""}|${a.id}`, { mark: markEl(t, "ok"), name: div().flex_1().min_w(0).truncate().text_size(S.body).text_color(t.muted).child(askText({ id: a.id, sign: true, what: a.question })),
        sub: [`答：${a.answer}`, a.from === "phone" ? "手機" : null, a.where, agoText(a.at, D.now)].filter(Boolean).join(" · "),
        right: back ? btn(t, S.small, `kit-office-done-undo-${a.host ?? ""}|${a.id}`, answeringNow(back) != null ? "送出中…" : "撤銷", { small: true, kind: "outline", off: answeringNow(back) != null, on: (cx) => undoAnswer(this, back, cx) }) : null }));
    }
    return true;
  }
  // 看就好 (kit api 1.46's fyi): notices, nothing to press; 知道了 takes one off (kit pending done)
  fyiBox(t, S, D, box) {
    if (!D.fyi?.length) return;
    box.child(this.section(t, S, "看就好", D.fyi.length, "不用按，知道就好"));
    for (const p of D.fyi) box.child(listRow(t, S, `kit-office-fyi-${p.host ?? ""}-${p.id}`, { mark: dotEl(t.muted), name: String(p.what ?? "").replace(/^[^：:]{1,8}[：:]\s*/, ""),
      right: h_flex().flex_none().gap(8).items_center()
        .child(div().text_size(S.meta).text_color(t.muted).child([p.where, p.since ? agoText(p.since, D.now) : null].filter(Boolean).join(" · ")))
        .child(btn(t, S.small, `kit-office-fyi-ok-${p.host ?? ""}-${p.id}`, "知道了", { small: true, kind: "outline", on: (cx) =>
          kitAction(this, cx, { label: "知道了", args: ["pending", "done", p.id], msg: AGENTS_MSG, machine: p.host ?? null, after: (cx) => refreshPending(cx) }) })) }));
  }
  // 停下來就重開 (kit api 1.49, relaunch=auto): nothing to press; who, and what it will read once restarted
  relaunchBox(t, S, D, box) {
    if (!D.relaunch?.length) return;
    box.child(this.section(t, S, "停下來就重開", D.relaunch.length, "等它做完這一輪，kit 自動重開、接回同一段對話"));
    for (const x of D.relaunch) box.child(listRow(t, S, `kit-office-relaunch-${x.addr}`, { mark: dotEl(t.muted), click: () => focusCell(x.addr), right: x.by === "patrol" ? "巡邏會重開" : x.tool ?? "",
      name: h_flex().flex_1().min_w(0).gap(10).items_center().child(div().flex_none().text_size(S.name).font_medium().child(D.names[x.addr] ?? x.addr))
        .child(div().flex_1().min_w(0).truncate().text_size(S.small).text_color(t.muted).child(`${x.what ? `重開後讀到新的${x.what}` : "重開後讀到新的設定"}${x.why ? ` · ${x.why}` : ""}`)) }));
  }
  // the morning report's commits (kit api 1.49): yesterday's commits that name a task card, all and each repo's;
  // under 90% (the aim on its card) in the blocked colour
  // 辦公室指標: a measure a row, yesterday's % against its target (short of it in 等你's amber), the last 7 days as bars,
  // who fell short most; no data says so; machines kit couldn't reach under them
  metricsBox(t, S, box, head) {
    const M = this.metrics, md = M.date?.match(/^\d{4}-(\d\d)-(\d\d)$/);
    box.child(head(`辦公室指標${md ? ` · ${Number(md[1])}/${Number(md[2])}` : ""}`));
    for (const m of M.list) {
      const short = m.pct != null && m.ok === false, c = m.pct == null ? t.muted : short ? t.ansi1 : t.foreground;
      const bars = h_flex().flex_none().h(14).gap(2).items_end().children(m.trend.map((x, i) => div().id(`kit-metric-${m.name}-${i}`).w(5)
        .h(x.pct == null ? 1 : Math.max(2, Math.round((x.pct / 100) * 14))).rounded(1)
        .bg(x.pct == null ? t.border : m.target != null && x.pct < m.target ? t.ansi1 : t.muted).tooltip(`${x.date.slice(5).replace("-", "/")} ${x.pct == null ? "沒有資料" : `${x.pct}%`}`)));
      box.child(v_flex().id(`kit-metric-${m.name}`).px(14).py(4).gap(2)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(S.body).child(m.label))
          .child(div().flex_none().text_size(S.body).font_semibold().text_color(c).child(m.pct == null ? "沒有資料" : `${m.pct}%`))
          .when(m.target != null && m.pct != null, (el) => el.child(div().flex_none().w(34).text_size(S.meta).text_color(t.muted).child(`/ ${m.target}`))))
        .child(h_flex().gap(8).items_center().child(bars)
          .child(div().flex_1().min_w(0).truncate().text_size(S.small).text_color(t.muted)
            .child(short && m.miss.length ? `沒到：${m.miss.map((x) => `${x.who} ${x.n}`).join("、")}` : m.all ? `${m.yes ?? "?"}/${m.all}` : ""))));
    }
    if (M.unmeasured.length) box.child(div().px(14).text_size(S.small).text_color(t.muted).child(`沒量到：${M.unmeasured.join("、")}（連不到）`));
  }
  // 目標數字 (kit api 1.59): a goal a row, its number / its max, short of it in the blocked colour with who carries it and
  // its card; not measured said so. On top: these are what jay set, the measures below are how the office works
  goalsBox(t, S, box, head, now) {
    const at = this.goals.find((g) => g.at)?.at;
    box.child(head(`目標數字${at ? ` · ${agoText(at, now)}` : ""}`));
    for (const g of this.goals) {
      const c = g.ok == null ? t.muted : g.ok ? t.foreground : t.ansi1;
      box.child(h_flex().id(`kit-goal-${g.key}`).px(14).py(2).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(S.body).child(g.label))
        .child(div().flex_none().text_size(S.body).font_semibold().text_color(c).child(g.value == null ? "沒量到" : String(g.value)))
        .child(div().flex_none().text_size(S.small).text_color(t.muted).child(`/ ${g.max}${g.ok === false ? ` · ${g.owner}${g.card ? ` #${g.card}` : ""}` : ""}`)));
    }
  }
  commitsBox(t, S, box, head) {
    const cs = this.report.commits, task = cs.reduce((n, c) => n + c.task, 0), all = cs.reduce((n, c) => n + c.all, 0);
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 100), low = (a, b) => pct(a, b) < 90;
    box.child(head("程式改動有寫是哪張卡"))
      .child(div().px(14).text_size(S.body).text_color(low(task, all) ? t.ansi1 : t.foreground).child(`昨天 ${task}/${all}（${pct(task, all)}%）`));
    for (const c of cs) box.child(h_flex().id(`kit-office-commits-${c.repo}`).px(14).gap(8).items_center().text_size(S.small)
      .child(div().flex_1().min_w(0).truncate().font_family(mono()).text_color(t.muted).child(c.repo))
      .child(div().flex_none().font_family(mono()).text_color(low(c.task, c.all) ? t.ansi1 : t.muted).child(`${c.task}/${c.all}`)));
  }
  // kit mod 1.203 (#876, jay 「整體看」): one kind of section head on the page (band), a channel's its dot and its colour
  chanHead(t, S, g) {
    const named = ![NOCARD, UNKNOWN, NONE].includes(g.ch);
    return band(t, S, `kit-mine-ch-${g.ch}`, named ? h_flex().gap(6).items_center().child(chanDot(t, `kit-mine-ch-dot-${g.ch}`, g.ch)).child(`#${g.ch}`) : g.ch,
      { n: g.n, color: named ? chanColor(t, g.ch) : null, note: g.blocking ? () => div().text_color(t.ansi1).child("擋住上線") : null });
  }
  kitPanel(tab) {
    if (tab) setShared(KIT_TAB, tab);
    const n = find(layout(), NODES.repo);
    if (!n || n.hidden) run("layout.toggle", { id: NODES.repo });
  }
  notReady(t, S, D, box) {
    if (this.waitPage(t, S, D, box)) return box;   // kit mod 1.114: loading (a skeleton after a second) or not read
    if (!D.hasTasks && D.missingCards) return box;
    if (!D.hasTasks) return box.child(this.quiet(t, S, "這台的 kit 太舊，還沒有任務（更新 kit 就有）"));
    return null;
  }

  // 等你 (kit mod 1.119, #283 站長「照這個做」: 首頁 and 找我的 in one, the page that opens first): everything only you can
  // do and who replied, by channel, then by task (mineGroups): its questions (questionCard), then its 回你 lines; 看就好,
  // the agents kit restarts, 已處理 at the end. 卡住 and CI are on 任務 (people are on them). Nothing: 沒有要你做的了 ✓ and
  // how the tasks are, a click to 任務. 帶我走 is the head's one solid button
  homePage(t, S, D, v = viewOf("home")) {
    const box = v_flex().pb(16), f = this.homeFilter(v), show = (k) => f == null || f === k;
    if (this.waitPage(t, S, D, box)) return box;
    const after = this.afterNow?.left ? null : this.afterBox(t, S);   // some left: the head's 帶我走 says so (1.307)
    if (after) box.child(after);
    this.keyAsks = [];   // the ones drawn, in order: ↑↓ walks them (askKey)
    const items = (D.mine?.items ?? []).filter((i) => i.kind === "reply" && show("reply") && !this.cleared?.has(i.id));
    // #1272: 剛剛談到的, #564: 剛來的, 要你簽, one row a cell that asked 3 or more, then the rest by channel
    const talk = show("q") ? talkOf(D.asks, D.now) : [], news = show("q") ? freshOf(D.asks, D.now) : [], fresh = [...talk, ...news], lots = show("q") ? lotsOf(D.asks.filter((p) => !fresh.includes(p))) : [], inLots = new Set(lots.flatMap(([, l]) => l));
    for (const [k, title, l] of [["talk", "剛剛談到的", talk], ["fresh", "剛來的", news]]) if (l.length) {
      box.child(band(t, S, `kit-office-${k}`, title, { n: l.length, color: t.accent })); for (const p of l) { this.keyAsks.push(p); box.child(this.askRow(t, S, D, p, "ch", true)); } }
    const signs = show("q") && D.asks.some((p) => toSign(p) && !opening(p));
    if (signs) this.signBox(t, S, D, box);
    for (const [who, l] of lots) this.lotBox(t, S, D, box, who, l);
    const groups = mineGroups(D, show("q") ? D.asks.filter((p) => !toSign(p) && !fresh.includes(p) && !inLots.has(p)) : [], items);
    for (const g of groups) {
      box.child(this.chanHead(t, S, g));
      for (const cd of g.cards) {
        // kit mod 1.203 (#876, jay 12/22 「上面跟下面的排列根本不一致」): every row on 等你 is the same row (itemRow), #N
        // #頻道 · 誰 on its first line and its card's title under its words, so no card heads
        for (const p of cd.asks) { this.keyAsks.push(p); box.child(this.askRow(t, S, D, p, true)); }
        for (const i of cd.items) box.child(this.mineRow(t, S, D, i));
      }
    }
    if (show("q")) { this.fyiBox(t, S, D, box); this.relaunchBox(t, S, D, box); }
    if (!groups.length && !signs && !(show("q") && D.fyi.length)) {
      const c = D.mine?.counts, sN = c ? c.stuck.n : D.stuck.length, red = c?.red.n ?? 0;
      const sum = [`${D.cards === D.tasks ? openIn(D) : D.cards.length} 個任務`, sN ? `${sN} 個卡住` : null, c ? (red ? `CI 紅 ${red}` : "CI 全綠") : null].filter(Boolean).join(" · ");
      box.child(emptyState(t, S, "kit-office-empty", f == null ? "沒有要你做的了 ✓" : "這類沒有", { id: "kit-office-empty-tasks", text: `${sum} ›`, click: () => goView({ v: "tasks" }) }));
    }
    if (show("q")) this.doneBox(t, S, D, box);
    return box;
  }
  // a line of kit office mine (回你 on 等你, CI 紅 on 任務), kit mod 1.203 (#876): a row like the questions' (itemRow): its
  // mark (回你 green, CI red), who (its face; #N #頻道 · 誰 first), what it says, its card's title or the details dim under
  // it; 卡住／CI 沒過 also in words on the right (not only a red dot). A click opens its task (this computer's), a CI 紅 with
  // no task the Kit panel's 各機器; 回你 has 去那格 (the cell that replied, 1.101's jumpTo: ‹ 回到 #N comes back here); ✕ 清掉
  // takes it off (kit keeps it, every phone and copy)
  mineRow(t, S, D, i) {
    const c = cardOf(D, i.card, null, i.channel), x = c?.x ?? null, w = mineWords(i, x, D.names, D.now), reply = i.kind === "reply";
    const go = x ? (cx) => this.openTask(x, cx) : i.kind === "ci" ? () => this.kitPanel("machines") : null;
    const ch = c && ![NONE, UNKNOWN, NOCARD].includes(c.ch) ? c.ch : null, whoName = i.who ? String(D.names[i.who] ?? i.who).replace(/,/g, "、") : null;
    const sub = [...(reply ? [c?.title] : [w.detail, w.by]), i.n > 1 ? `另 ${i.n - 1} 件` : ""].filter(Boolean).join(" · ");
    const more = () => h_flex().flex_none().gap(6).items_center()
      .when(reply && Boolean(i.who), (el) => el.child(btn(t, S.small, `kit-mine-go-${i.id}`, "去那格", { small: true, kind: "outline",
        on: () => { if (!(x && jumpTo(i.who, x, pageTab(this.kind)))) focusCell(i.who); } })))
      .child(h_flex().id(`kit-mine-clear-${i.id}`).size(24).flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("清掉").on_mouse_down("left", stop).on_click((_e, cx) => this.clearMine(i, cx)).child("✕"));
    const kind = reply ? null : i.kind === "ci" ? "CI 沒過" : "卡住";
    return itemRow(t, S, `kit-mine-${i.id}`, { mark: statusMark(t, reply ? "done" : i.kind === "ci" ? "bad" : "stuck"), face: i.who && !String(i.who).includes(",") ? askerFace(t, S, i.who, D) : null, click: go,
      lead: leadLine(t, S, `kit-mine-${i.id}-lead`, { task: c?.id ?? null, ch, who: whoName, right: () => rowRight(t, S, kind, i.at, D.now, kind ? t.ansi1 : null, more) }),
      main: div().min_w(0).truncate().text_size(S.name).font_medium().text_color(reply ? t.foreground : t.ansi1).child(reply ? `回你：${cut(i.text, 80)}` : w.head),
      sub: sub || null });
  }
  clearMine(i, cx) {
    (this.cleared ??= new Set()).add(i.id); cx.notify();
    cx.spawn(async (cx) => {
      const r = await kit(["office", "mine", "--clear", i.id], 20000).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
      if (r.code !== 0) { this.cleared.delete(i.id); setShared(AGENTS_MSG, { ok: false, label: "任務", text: `沒清掉：${clean(r.err || r.out || "kit 失敗")}`, at: Date.now() }); }
      else { mineAgain(); refreshPending(cx, "here"); }
      cx.notify();
    });
  }
  // tasks by state (畫面 2-2): GROUPS' order, a table each; the found ones only
  groupsBox(t, S, D, list, box) {
    if (!list.length) return box.child(this.quiet(t, S, D.cards !== D.tasks ? "沒有跟你有關的任務（按上面的「全部」看全部）" : "沒有符合的任務"));
    for (const [k, label] of GROUPS) {
      const g = list.filter((x) => groupOf(x, D.stuckKeys) === k);
      if (!g.length) continue;
      box.child(band(t, S, `kit-office-group-${k}`, label, { n: g.length, color: k === "stuck" ? t.ansi1 : k === "you" ? t.accent : null }));
      this.table(t, S, D, g, box, { channel: true });
    }
    return box;
  }
  // 任務 (kit mod 1.119, #283): the head's pills pick (跟你有關｜全部, a channel, 卡住, CI) and its box finds (#編號, words,
  // who); 主管早報 one line on top (a click opens it); CI 紅 first (red lines, what failed), then the tasks by state
  tasksPage(t, S, D, v) {
    const box = v_flex().pb(16);
    if (this.notReady(t, S, D, box)) return box;
    this.keyAsks = [];
    if (v.f == null && !this.find.value().trim()) this.signBox(t, S, D, box, true);
    if (D.phase === "ok") box.child(this.briefLine(t, S, D));
    const ci = (D.mine?.items ?? []).filter((i) => i.kind === "ci" && !this.cleared?.has(i.id));
    if (ci.length && (v.f == null || v.f === "ci")) {
      box.child(band(t, S, "kit-office-ci", "CI 沒過", { n: ci.length, color: t.ansi1 }));
      for (const i of ci) box.child(this.mineRow(t, S, D, i));
    }
    if (v.f === "ci") return ci.length ? box : box.child(emptyState(t, S, "kit-office-ci-none", "CI 全綠 ✓"));
    if (v.f === "every") return this.everyBox(t, S, D, box);
    const q = this.find.value().trim().toLowerCase().replace(/^#(?=\d)/, "");
    const hit = (x) => !q || String(x.id) === q || [x.title, x.channel, whoText(x, D), ...x.agents, ...x.tabs.map((tb) => D.tabNames[tabAddr(x, tb)])].some((s) => String(s ?? "").toLowerCase().includes(q));
    // #575: a parent picked: its sub-channels' cards too, from the same list (what you could see already, nothing more)
    const up = subParents(D.chans), inCh = v.ch == null ? null : new Set([v.ch, ...[...up].filter(([, p]) => p === v.ch).map(([c]) => c)]), l = D.cards.filter((x) => !inCh || inCh.has(chOf(x)));
    this.groupsBox(t, S, D, l.filter((x) => (v.f !== "stuck" || groupOf(x, D.stuckKeys) === "stuck") && hit(x)), box);
    if (v.f == null) this.moreLine(t, S, D, inCh, l.length, box);
    return box;
  }
  // kit mod 1.259 (#693): under 全部: how many older tasks kit didn't list (nor does the box above find them)
  moreLine(t, S, D, chs, shown, box) {
    const left = D.cards === D.tasks ? openIn(D, chs) - shown : 0;
    if (left > 0) box.child(div().id("kit-office-more").px(14).py(8).text_size(S.small).text_color(t.muted).child(`還有 ${left} 個比較舊的任務沒列出來`));
  }
  // kit mod 1.177 (#656) 任務 › 定期: every recurring rule on a card not done, by channel: the card (a click opens it), then
  // 「<kit's words> 叫醒 <cell> · 下次 <time>」 (停了：why) and its words, then the card's members (group work: who else is on it)
  everyBox(t, S, D, box) {
    const ev = EVERY.get(D.chanHost ?? "");
    if (!ev?.list) return box.child(ev?.error ? emptyState(t, S, "kit-office-every-old", `讀不到定期規則（kit task list --every）：${cut(ev.error, 80)}；舊的 kit 要 self-update`) : loadingState(t, 3));
    const name = (x, a) => D.names[tabAddr(x, a)] ?? a;
    // kit mod 1.179: the running ones only (stopped ones were most of the list; they stay on their card), how many stopped at the end
    const live = ev.list.map((x) => ({ ...x, every: x.every.filter((e) => e.stopped == null) })).filter((x) => x.every.length);
    const stopped = ev.list.reduce((n, x) => n + x.every.filter((e) => e.stopped != null).length, 0);
    if (!live.length) box.child(emptyState(t, S, "kit-office-every-none", "沒有在跑的定期規則（卡上記一條：kit task act N 「…」 --every 07:00 --agent <格>）"));
    // kit mod 1.205 (#876, jay 12/22 「任務怎麼跟等你顏色還有排列長得不太依樣」): the rows of 等你 and the other filters here
    // (itemRow): the channel's head in its colour, the card as a task row, then a row a rule: ↻ in the dot's column, the face
    // of the cell it wakes, 「叫醒 <cell>」 with 下次 on the right, kit's words, what it does dim
    for (const [ch, l] of channelsOf(live)) {
      box.child(this.chanHead(t, S, { ch, n: l.reduce((n, x) => n + x.every.length, 0) }));
      for (const x of l) {
        box.child(this.taskRow(t, S, D, x));
        for (const e of x.every) {
          const id = `kit-office-every-${x.key}-${e.r}`, addr = e.agent ? tabAddr(x, e.agent) : null;
          box.child(itemRow(t, S, id, { mark: div().text_size(S.small).text_color(t.muted).child("↻"), face: askerFace(t, S, addr, D), click: (cx) => this.openTask(x, cx),
            lead: leadLine(t, S, `${id}-lead`, { who: `叫醒 ${e.agent ? name(x, e.agent) : "—"}${e.fresh ? "（先清脈絡）" : ""}`, right: e.next ? `下次 ${whenText(e.next, D.now)}` : null }),
            main: div().min_w(0).truncate().text_size(S.name).font_medium().text_color(t.foreground).child(e.words),
            sub: cut(e.text, 120) }));   // cut: a few hundred characters on one line drew nothing (kit mod 1.179)
        }
      }
    }
    if (stopped) box.child(div().id("kit-office-every-stopped").px(14).py(8).text_size(S.small).text_color(t.muted).child(`另有 ${stopped} 條停了（在各自的卡上）`));
    return box;
  }
  // 主管早報 on 任務 (#283): one line (the report's first line, else what the patrol found), a click opens all of it
  briefLine(t, S, D) {
    const sN = D.mine?.counts ? D.mine.counts.stuck.n : D.stuck.length;
    const first = this.report?.text?.split("\n").find((l) => l.trim()) ?? (sN ? `巡邏發現 ${sN} 個卡住` : D.office ? "沒找到卡住的" : "這台還沒有主管巡邏");
    const box = v_flex().id("kit-office-brief-box").flex_none()
      .child(h_flex().id("kit-office-brief-line").mx(6).my(1).px(8).py(8).gap(8).items_center().rounded(8).cursor_pointer().hover((st) => st.bg(t.hover))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.briefOpen = !this.briefOpen; cx.notify(); })
        .child(div().flex_none().text_size(S.small).font_semibold().text_color(t.muted).child("主管早報"))
        .child(div().flex_1().min_w(0).truncate().text_size(S.small).text_color(t.foreground).child(first))
        .child(div().flex_none().text_size(S.small).text_color(t.muted).child(this.briefOpen ? "收起" : "›")));
    return this.briefOpen ? box.child(this.brief(t, S, D, true)) : box;
  }
  // kit mod 1.110: 成員 N pressed: every member under the head (face, name, at work), a click goes to it; Esc or 成員 closes
  memberList(t, S, D, ch) {
    const who = chanMembers(D, ch);
    return h_flex().id("kit-office-member-list").flex_none().px(14).py(8).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(S.small).text_color(t.muted).child(who.configured ? "加入這個頻道的" : "在這個頻道的任務上的"))
      .child(who.size ? this.faceStack(t, S, D, who, Infinity) : div().text_size(S.small).text_color(t.muted).child("還沒有人接這個頻道的任務"));
  }
  // a channel's members: its own list (kit channel join) when it has one, else the roles on its tasks; address -> name
  // a channel's grey line: how many are in it and how many of them are at work now, its tasks
  channelNote(D, ch, list) {
    const who = chanMembers(D, ch), run = [...who.keys()].filter((k) => D.ags.find((g) => g.address === k)?.status === "working").length;
    return `成員 ${who.size}${run ? ` · ${run} 在跑` : ""} · 任務 ${list.length}`;
  }
  // its members in the head, by name (faces alone look alike: most are the same program): face, name, its state at the
  // corner (spinning while its turn runs); the ones at work first; a click goes to that agent (no terminal: its role's page)
  faceStack(t, S, D, who, MAX = 5) {
    const box = h_flex().id("kit-office-members").flex_none().gap(4).items_center().flex_wrap();
    const rank = ([k]) => ({ working: 0, blocked: 1 })[D.ags.find((g) => g.address === k)?.status] ?? 2;
    const all = [...who].sort((a, b) => rank(a) - rank(b));
    for (const [addr, name] of all.slice(0, MAX)) {
      const a = D.ags.find((g) => g.address === addr), mark = a ? liveMark(t, a.status, 8) : null;
      box.child(h_flex().id(`kit-office-member-face-${addr}`).flex_none().h(28).pl(4).pr(8).gap(6).items_center().rounded(6).cursor_pointer()
        .bg(t.raised).hover((s) => s.bg(t.hover)).tooltip(`${name} · ${a ? SHOWN[a.status] ?? a.status : "不在線上"}`)
        .on_mouse_down("left", stop).on_click((_e, cx) => (a ? this.goCell(addr, name, null, cx) : goView({ v: "role", a: addr.replace(/^agent:/, "") })))
        .child(div().relative().size(S.icon).flex_none().child(avatar(t, S.icon, { program: a?.program, name }))
          .when(Boolean(mark), (el) => el.child(div().absolute().right(-3).bottom(-3).child(mark))))
        .child(div().max_w(120).truncate().text_size(S.small).text_color(a?.status === "working" ? t.foreground : t.muted).child(name)));
    }
    if (all.length > MAX) box.child(div().pl(4).font_family(mono()).text_size(S.meta).text_color(t.muted).child(`+${all.length - MAX}`));
    return box;
  }
  // a channel (one project): its talk; an older kit (no talk): who is in it, its tasks by state, its latest lines as messages
  channelPage(t, S, D, v) {
    const box = v_flex().pb(16).gap(4), list = D.cards.filter((x) => chOf(x) === v.ch), who = chanMembers(D, v.ch);
    // kit mod 1.110 (#264): the talk only, as a chat app's (its members and tasks are buttons in the head)
    if (D.talk && v.ch !== NONE) return this.talkBox(t, S, D, v, box);
    box.child(this.section(t, S, "成員", who.size, who.configured ? "加入這個頻道的角色" : "在這個頻道的任務上的角色"));
    const people = h_flex().px(14).py(8).gap(8).flex_wrap();
    for (const [addr, name] of who)
      people.child(addr.startsWith("agent:") ? h_flex().h(26).px(12).items_center().rounded(13).bg(t.raised).text_size(S.small).text_color(t.muted).child(name)
        : btn(t, S.small, `kit-office-member-${addr}`, name, { small: true, kind: "outline", on: () => goView({ v: "role", a: addr }) }));
    if (!who.size) box.child(this.quiet(t, S, "還沒有人接這個頻道的任務"));
    else box.child(people);
    box.child(this.section(t, S, "任務", list.length));
    this.groupsBox(t, S, D, list, box);
    const said = list.filter((x) => x.last).sort((a, b) => (b.last.at ?? 0) - (a.last.at ?? 0)).slice(0, 12);
    box.child(this.section(t, S, "最近的話", said.length, "每件任務最新的一句；點一下看全部"));
    const by = (x) => whoName(x.last.agent, x.last.tab, x.host ?? null).name;
    said.forEach((x, i) => box.child(msgRow(t, `kit-office-said-${x.key}`, { name: by(x), face: x.last.tab ? faceOf({ ...x, tabs: [x.last.tab] }, D) : null, at: x.last.at, now: D.now,
      same: i > 0 && by(said[i - 1]) === by(x), click: (cx) => this.openTask(x, cx), body: lineText(x.last), sub: `#${x.id} ${x.title || ""}` })));
    return box;
  }
  // the channel's talk (kit api 1.44), as a chat app's (kit mod 1.110, #264): oldest first, the newest at the bottom; a
  // day's line (今天／昨天／12/8) and 以下是新訊息 (after the last line you saw here); kit's own lines one grey line each
  // run (a click opens them); a line on a card one row 「#N 標題 · N 則回覆」 (a click opens the card); a question with
  // its answers under it (indented); lines by one within 5 minutes one group (the name and face once). One not answered
  // yet says whom it waits for; one that became a task (開成任務 #N) opens that card. Each row is a child of the scroll
  // area; talkLast is the index of the empty line under them all, for scroll_to_item: a row taller than the area would be
  // shown from its top
  talkBox(t, S, D, v, box) {
    const tk = this.talk?.ch === v.ch ? this.talk : null, lead = leadOf(D, v.ch), leadName = lead ? D.names[lead] ?? nameOf(lead) : null;
    const msgs = tk?.list ?? [];
    let n = 0;
    // kit mod 1.131 (#295 行動 11): each row's height kept (Herdr says it after layout, in window px), for the day line held
    // at the top while you scroll (stickyDay)
    if (this.rowsCh !== v.ch) { this.rowsCh = v.ch; this.rowH = []; this.stuckDay = null; }
    const zoom = Number(once("settings", settings)?.zoom) || 1, hs = this.rowH, days = [];
    const add = (e) => { const i = n; box.child(v_flex().id(`kit-office-talk-row-${i}`).flex_none().on_size_change((size) => { hs[i] = size.height / zoom; }).child(e)); n++; };
    this.talkLast = null; this.talkDays = days;
    if (!tk || (tk.loading && !tk.list)) return this.waitFor(t, box, tk?.at ?? this.bornAt, 4);   // kit mod 1.114: a skeleton after a second
    if (!lead) add(this.quiet(t, S, "這個頻道還沒有負責的人（請主管指定一格）"));
    if (tk.error) add(div().px(S.pad).text_size(S.small).text_color(t.ansi1).child(`讀不到對話：${tk.error}`));
    if (!msgs.length && !tk.error) return box.child(this.quiet(t, S, `還沒有人在這個頻道問過；在下面問一句${leadName ? `，${leadName} 會回` : ""}`));
    // who said it, by Herdr's name (names.js whoName; kit api 1.46 says from and for: dev（代 t9））. An older kit: no
    // sender is you, or a line relayed for an agent, its text starting with its address (home/t2：…)
    const nm = (a) => whoName(a, null, D.chanHost), YOU = { name: "你", cell: null };
    const who = (m) => (D.talkWho ? (m.for ? { name: `${m.from || m.tab ? whoName(m.from, m.tab, D.chanHost).name : "你"}（代 ${nm(m.for).name}）`, cell: null } : m.from || m.tab ? whoName(m.from, m.tab, D.chanHost) : YOU)
      : m.from ? whoName(m.from, m.tab, D.chanHost) : ((a) => (a ? nm(a) : YOU))(/^([\w.-]+\/[\w.-]+|t[0-9a-z]{1,4})[：:]/.exec(m.text ?? "")?.[1]));
    // where your question went (kit api 1.46): sent, queued (it is busy), failed (and to whom kit sent it then), answered
    const went = (m) => {
      const d = m.delivered;
      if (!d || d.state === "answered" || m.answered) return null;
      if (d.tab && d.tab === m.tab) return null;   // kit mod 1.221 (#733): the lead's own line goes to no one
      const to = d.tab ? nm(d.tab).name : d.to ? nm(d.to).name : "?";   // kit mod 1.120 (#295 名字): Herdr's name, no address
      return d.state === "failed" ? [`沒送到 ${to}`, t.ansi1] : d.state === "queued" ? [`已送到 ${to} · 對方在忙，排隊中`, t.working]
        : [`已送到 ${to}${D.ags.find((g) => g.address === chanAddr(D, d.tab))?.status === "working" ? " · 在跑，等它回" : " · 等它回"}`, t.muted];
    };
    const face = (m) => { const g = D.ags.find((y) => y.address === chanAddr(D, m.tab ?? m.from)); return g ? { program: g.program } : null; };
    const leadBusy = D.ags.find((g) => g.address === lead)?.status === "working";
    const open = (this.openTalk ??= new Set()), flip = (id) => (open.has(id) ? open.delete(id) : open.add(id));
    const fold = (id, words) => div().id(id).flex_none().text_size(S.small).text_color(t.muted).cursor_pointer().hover((st) => st.text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => { flip(id); cx.notify(); }).child(words(open.has(id)));
    // a long line 4 lines and 展開 (kit mod 1.98)
    const body = (m) => {
      const mid = `kit-office-more-${m.id}`;
      if (!m.long) return m.text;
      return v_flex().min_w(0).items_start()
        .child(div().text_size(S.body).line_height(1.45).when(!open.has(mid), (el) => el.max_h(Math.ceil(S.body * 1.45 * 4)).overflow_hidden()).child(m.text))
        .child(fold(mid, (o) => (o ? "收起" : "展開")));
    };
    const done = this.doneOf(D, v.ch).list;
    const taskOf = (id) => (id ? D.tasks.find((x) => x.id === id && sameHost(x.host, D.chanHost)) ?? done.find((x) => x.id === id) ?? null : null);
    // kit mod 1.120 (#295 §3 訊息): the tasks a line names (#N), one small line each over its text: a click opens it on the right
    const tags = (m) => m.cards.map(taskOf).filter(Boolean).slice(0, 3).map((y) => h_flex().id(`kit-office-talk-${m.id}-task-${y.id}`).min_w(0).gap(6).items_center().cursor_pointer()
      .text_color(t.muted).hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => this.openTask(y, cx))
      .child(div().flex_none().font_family(mono()).text_size(S.meta).child(`#${y.id}`)).child(div().min_w(0).truncate().text_size(S.small).child(`${y.title || "（沒有標題）"} ›`)));
    const row = (m, same) => {
      const task = taskOf(Number(/開成任務 #(\d+)/.exec(m.text)?.[1])), w = who(m), tg = tags(m), b = body(m);
      // not answered yet: whether the lead is at it now (its turn runs) or not yet
      const g = m.replyTo == null ? went(m) : null;
      const wait = g ? g[0] : m.replyTo == null && !m.answered && leadName && !m.delivered && !(w.cell && chanAddr(D, w.cell) === lead) ? (leadBusy ? `${leadName} 在跑，等它回` : `等 ${leadName} 回`) : null;
      return msgRow(t, `kit-office-talk-${m.id}`, { name: w.name, cell: w.cell, when: talkTime(m.at, D.now), face: face(m), at: m.at, now: D.now, same,
        body: tg.length ? v_flex().min_w(0).gap(2).children(tg).child(typeof b === "string" ? div().text_size(S.body).line_height(1.45).child(b) : b) : b,
        sub: wait, subColor: g ? g[1] : wait ? (leadBusy ? t.working : t.muted) : null,
        click: task ? (cx) => this.openTask(task, cx) : null });
    };
    const answers = (rs) => rs.forEach((r, j) => add(div().pl(44).child(row(r, j > 0 && who(rs[j - 1]).name === who(r).name))));
    const pad = S.pad + S.avatar + 8;   // under the messages' text, past their faces
    const noteText = (m) => (m.start ? `#${m.start.n} 開工：${m.start.title}` : m.text.split("\n")[0]);
    // kit mod 1.120: the whole channel whatever task is open on the right (1.98 showed only its lines), so it keeps its place
    const items = this.talkModel(v.ch, msgs);
    for (const it of items) {
      if (it.k === "day") { days.push({ i: n, words: dayText(it.at, D.now) }); add(dateLine(t, S, days.at(-1).words)); }   // kit mod 1.119: components.js
      else if (it.k === "new") add(dateLine(t, S, "以下是新訊息", true));
      else if (it.k === "notes") {
        // kit's own lines: one grey line (the time, what; a run: N 則通知), a click opens each in full
        const first = it.list[0].m, id = `kit-office-notes-${first.id}`, on = open.has(id), k = it.list.length;
        add(h_flex().id(id).pl(pad).pr(S.pad).py(2).gap(8).items_center().cursor_pointer().rounded(6).hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stop).on_click((_e, cx) => { flip(id); cx.notify(); })
          .child(div().flex_none().text_size(S.small).text_color(t.dim).child(talkTime(first.at, D.now)))
          .child(div().flex_1().min_w(0).truncate().text_size(S.small).text_color(t.muted).child(k === 1 ? noteText(first) : `${k} 則通知：${it.list.map((e) => noteText(e.m)).join("、")}`))
          .child(div().flex_none().text_size(S.small).text_color(t.dim).child(on ? "‹" : "›")));
        if (on) for (const e of it.list) {
          const m = e.m, task = taskOf(m.card), words = [m.start ? `#${m.start.n} 開工：${m.start.title}${m.start.split ? `\n分工：${m.start.split}` : ""}` : m.text, ...e.replies.map((r) => r.text)].join("\n");
          add(div().id(`kit-office-note-${m.id}`).pl(pad).pr(S.pad).py(2).text_size(S.small).line_height(1.45).text_color(t.muted)
            .when(Boolean(task), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => this.openTask(task, cx)))
            .child(`${talkTime(m.at, D.now)}　${words}`));
        }
      } else if (it.k === "thread") {
        // a line on a card: one row, #N 標題 · N 則回覆, the newest line under it in grey; a click opens the card
        const q = it.m, task = taskOf(q.card), id = `kit-office-thread-${q.id}`, k = it.replies.length, latest = it.replies.at(-1) ?? q;
        const title = task?.title ?? q.start?.title ?? q.text.replace(/^\[[^\]]*\]\s*/, "").split("\n")[0];
        add(h_flex().id(id).px(S.pad).py(6).gap(8).items_start().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stop).on_click((_e, cx) => { if (task) this.openTask(task, cx); else { flip(id); cx.notify(); } })
          .child(avatar(t, S.avatar, { name: who(q).name, ...(face(q) ?? {}) }))
          .child(v_flex().flex_1().min_w(0)
            .child(h_flex().gap(8).items_center()
              .child(div().flex_none().font_family(mono()).text_size(S.small).text_color(t.muted).child(`#${q.card}`))
              .child(div().flex_1().min_w(0).truncate().text_size(S.body).font_semibold().child(title))
              .child(div().flex_none().text_size(S.small).text_color(t.muted).child(k ? `${k} 則回覆` : "看任務"))
              .child(div().flex_none().text_size(S.small).text_color(t.dim).child(talkTime(latest.at, D.now))))
            .child(div().truncate().text_size(S.small).text_color(t.muted).child(`${who(latest).name}：${latest.text.replace(/^\[[^\]]*\]\s*/, "").split("\n")[0]}`))));
        if (!task && open.has(id)) { add(div().pl(44).child(row(q, false))); answers(it.replies); }
      } else {
        // kit mod 1.130 (#295 行動 10): its replies folded under it, as on the phone; a click shows them
        add(row(it.m, it.same));
        const rid = `kit-office-replies-${it.m.id}`;
        if (it.replies.length && !open.has(rid)) add(div().id(rid).pl(pad).pr(S.pad).py(2).flex_none().truncate().text_size(S.small).text_color(t.muted).cursor_pointer()
          .hover((st) => st.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => { flip(rid); cx.notify(); })
          .child(repliesLine(it.replies, (r) => who(r).name)));
        else answers(it.replies);
      }
    }
    const typing = this.typing(t, S, D, v.ch);
    if (typing) add(typing);
    this.talkLast = n; this.talkDrawn = v.ch;
    return box.child(div().id("kit-office-talk-end").flex_none().h(1));
  }
  // talkItems for this channel, worked out again only when the talk or 以下是新訊息's place changes
  talkModel(ch, list) {
    if (this.anchorCh !== ch) { this.anchorCh = ch; this.talkAnchor = seenOf(ch); }
    const m = this.talkMemo;
    if (m?.list === list && m.seen === this.talkAnchor) return m.items;
    this.talkMemo = { list, seen: this.talkAnchor, items: talkItems(list, { seen: this.talkAnchor }) };
    return this.talkMemo.items;
  }
  // kit mod 1.110 (#264): the talk keeps to its newest line: opened, at the bottom; a new line while you are at the bottom
  // (or one you just said), scrolled to; reading higher up, ↓ N 則新訊息 counts them instead. The last line you saw at the
  // bottom is kept per channel (this screen's), for 以下是新訊息 the next time
  talkEnd(cx) {
    const h = this.talkScroll, tk = this.talk, list = tk?.list, ch = tk?.ch;
    if (!h || !list?.length || this.talkDrawn !== ch || this.talkLast == null) return;
    const last = list.at(-1).id;
    let end = true;
    try { const o = h.offset(), c = h.content_size(), v = h.viewport_size(); end = o.y + v.height >= c.height - 24; } catch {}
    // kit mod 1.120 (#295 §4 站長: 開在最舊): opened at the newest line, always; 以下是新訊息 stays a line above what is new
    if (this.talkPin !== ch || (last !== this.talkSeen && (this.talkWasEnd || this.talkStick))) { this.talkPin = ch; this.talkStick = false; this.toNewest(cx); return; }
    this.talkWasEnd = end;
    if (end) { if (last !== this.talkSeen || this.talkNew) { this.talkSeen = last; this.talkNew = 0; seenSet(ch, last); cx.notify(); } return; }
    const i = list.findIndex((m) => m.id === this.talkSeen), k = i < 0 ? 0 : list.length - 1 - i;
    if (k !== this.talkNew) { this.talkNew = k; cx.notify(); }
  }
  // kit mod 1.131 (#295 行動 11, as the phone's): once the talk's first day line has scrolled past the top, the day you are
  // reading in stays there over the talk. Where each day line is comes from the rows' heights (talkBox, after layout) and
  // the 4 px between rows; looked at on the 400 ms tick (the scrollbar dragged), and just after a wheel or a pointer move
  // over the talk (stickySoon). Herdr isn't asked anything; drawn again only when the day shown changes
  stickyDay(cx) {
    const h = this.talkScroll, days = this.talkDays, hs = this.rowH ?? [];
    let day = null;
    if (h && days?.length && this.talkDrawn != null && this.talkDrawn === this.talk?.ch) {
      let y = 0;
      try { y = h.offset().y; } catch {}
      for (let i = 0, j = 0, top = 0; j < days.length; i++) {
        if (i === days[j].i) { if (top >= y) break; day = days[j].words; j++; }
        top += (hs[i] ?? 0) + 4;
      }
    }
    if (day !== this.stuckDay) { this.stuckDay = day; cx.notify(); }
  }
  stickySoon(cx) {
    if (this.stickyWait || !this.talkDays?.length) return;
    this.stickyWait = true;
    try { cx.timer.after(50, (cx2) => { this.stickyWait = false; this.stickyDay(cx2); }); } catch { this.stickyWait = false; }
  }
  // the talk's scroll area, and the day held over its top (stickyDay)
  talkArea(t, S, el) {
    const day = this.stuckDay;
    return v_flex().id("kit-office-talk-area").relative().flex_1().min_h(0).on_scroll_wheel((_e, cx) => this.stickySoon(cx)).child(el)
      .when(Boolean(day), (a) => a.child(div().absolute().top(0).left(0).right(10).bg(t.surface).child(dateLine(t, S, day))));
  }
  toNewest(cx) {
    const tk = this.talk, last = tk?.list?.at(-1)?.id;
    try { if (this.talkLast != null) this.talkScroll?.scroll_to_item(this.talkLast); } catch {}
    if (last != null) { this.talkSeen = last; seenSet(tk.ch, last); }
    this.talkNew = 0; this.talkWasEnd = true; cx.notify();
  }
  // ↓ N 則新訊息: under the talk, over the box, while you read higher up and new lines came
  newBar(t, S) {
    return h_flex().id("kit-office-talk-new-bar").flex_none().justify_center().py(4)
      .child(btn(t, S.small, "kit-office-talk-new", `↓ ${this.talkNew} 則新訊息`, { small: true, kind: "primary", on: (cx) => this.toNewest(cx) }));
  }
  // under the talk, as a chat app's 正在輸入: the members whose turn runs now (kit mod 1.48); gone when they stop
  typing(t, S, D, ch) {
    const run = [...chanMembers(D, ch)].filter(([k]) => D.ags.find((g) => g.address === k)?.status === "working").map(([, n]) => n);
    if (!run.length) return null;
    return h_flex().id("kit-office-typing").px(S.pad).pt(6).gap(8).items_center().text_size(S.small).text_color(t.muted)
      .child(liveMark(t, "working", 10)).child(div().min_w(0).truncate().child(`${run.slice(0, 3).join("、")}${run.length > 3 ? ` 等 ${run.length} 個` : ""} 正在做…`));
  }
  // #1124 (jay 12/24 「我要看到啊」: a click on root's cell opened a page of words that told him to type a command elsewhere):
  // its screen, read again every 3 s while this page is shown on it; kept in this copy only (no shared state, no file).
  // Opened at the bottom and kept there; scrolled up, it stays where you read
  rootSeen(v = viewOf(this.kind)) { return this.kind === "role" && ROOT_SEEN.test(v.a ?? "") ? v.a : null; }
  rootTick(cx) {
    const a = this.rootSeen(), now = Date.now();
    if (!a) { this.rootShot = null; return; }
    const opened = this.rootShot?.a !== a;
    if (opened) this.rootShot = { a, lines: null, err: null, at: 0, end: true };
    canTick(cx, now, opened ? 0 : CAN_SOON);
    const s = this.rootShot, h = this.talkScroll;
    if (this.rootTasks || once("window", window)?.visible === false) return;
    if (s.drawn && h) {
      if (s.pin) { s.pin = false; try { h.scroll_to_item(Math.ceil((s.lines?.length ?? 0) / ROOT_CHUNK)); } catch {} }
      else try { const o = h.offset(), c = h.content_size(), w = h.viewport_size(); s.end = o.y + w.height >= c.height - 24; } catch {}
    }
    if (s.busy || now - s.at < ROOT_EVERY) return;
    s.busy = true;
    cx.spawn(async (cx) => {
      const r = await rootScreen(a), was = s.lines?.join("\n"), bad = s.err;
      s.busy = false; s.at = Date.now(); s.err = r.err ?? null;
      if (r.lines) s.lines = r.lines;
      if (this.rootShot !== s || (s.lines?.join("\n") === was && s.err === bad)) return;
      s.pin = s.end; cx.notify();
    });
  }
  rootView(t, S) {
    const s = this.rootShot, L = s?.lines;
    if (s) s.drawn = Boolean(L);
    const box = v_flex().id("kit-office-root-screen").flex_1().min_h(0).overflow_y_scrollbar().px(14).py(10).font_family(mono()).text_size(S.small).line_height(1.45);
    if (!L) return box.child(this.quiet(t, S, s?.err ? `讀不到它的畫面，會自己再試：${s.err}` : "正在讀它的畫面…"));
    if (this.talkScroll) box.track_scroll(this.talkScroll);
    for (let i = 0; i < L.length; i += ROOT_CHUNK) box.child(div().flex_none().whitespace_normal().child(L.slice(i, i + ROOT_CHUNK).join("\n")));
    return box.child(div().flex_none().h(1));
  }
  // under it, where the others have the box: a tab of its own to type in, let in from the phone (rootopen.js); a computer
  // that can't ask for that only looks
  rootFoot(t, S) {
    const s = this.rootShot, a = s?.a, at = a && rootTab(a), can = a && canOpen(a), on = a && rootOn(a), unread = a && rootUnread(a), stale = s?.err && s.lines, two = a && rootTwo(a);
    const words = stale ? `這次沒讀到，上面是剛才的畫面：${s.err}` : on ? rootBrief(a, on, true) : at ? `打字的分頁：${rootWords(rootState(at))}`
      : two ? `${TWO}（左欄那列按右鍵）` : can ? `${unread ? `${UNREAD}。` : ""}要對它打字，點這裡，再到手機按一次指紋` : `${cantWhy() ? `${cantWhy()}，現在` : "只看，"}不能在這裡打字。要交代它做事，在頻道說或開一張卡`;
    const b = (id, label, go, off) => btn(t, S.small, `kit-office-root-${id}`, label, { small: true, kind: "outline", off, on: (cx) => { cx.spawn(async (cx) => go(cx)); } });
    // it can be typed to, no tab yet: looks as the box the others have, there to be clicked (jay 12/24 「要跟其他人依樣畫面 也可以打字啊」)
    if (can && !at && !two) return h_flex().id("kit-office-root-foot").flex_none().px(S.pad).py(8).child(h_flex().id("kit-office-root-type").w_full().h(44).px(12).gap(8).items_center().rounded(8).border_1().border_color(t.border).bg(t.background)
      // (open already: its buttons only, a press on 停止中… would go through to the box and open one more)
      .when(!on, (el) => el.cursor_pointer().hover((st) => st.border_color(t.muted)).on_mouse_down("left", stop).on_click((_e, cx) => { cx.spawn(() => openRootTab(a)); }))
      .child(div().flex_1().min_w(0).truncate().text_size(S.body).text_color(t.muted).child(words))
      .child(btn(t, S.small, "kit-office-root-open", on ? "開分頁打字" : "到手機開通打字", { small: true, kind: "primary", on: (cx) => { cx.spawn(() => openRootTab(a)); } }))
      .when(Boolean(on), (el) => el.child(b("off", on.closing ? "停止中…" : "停止打字", (cx) => closeRoot(a, cx), on.closing))));
    return h_flex().id("kit-office-root-foot").flex_none().px(14).py(8).min_h(44).gap(12).items_center().border_t(1).border_color(t.border).text_size(S.small).text_color(t.muted)
      .child(statusMark(t, stale || unread ? "wait" : "done")).child(div().flex_1().min_w(0).truncate().child(words))
      .when(Boolean(at), (el) => el.child(b("go", "到那個分頁", () => focusCell(at))))
      .when(Boolean(on), (el) => el.child(b("off", on.closing ? "停止中…" : "停止打字", (cx) => closeRoot(a, cx), on.closing)));
  }
  // a role (one agent): what it is doing (its kit note), what it asks you, its tasks and their acts
  rolePage(t, S, D, v) {
    const box = v_flex().pb(16).gap(4), a = D.ags.find((y) => y.address === v.a) ?? (ROOT_CELL.test(v.a ?? "") ? { address: v.a, root: true } : null);
    if (!a) return box.child(this.quiet(t, S, `${v.a ?? "這個角色"} 現在不在（格子關了，或那台連不上）`));
    // what it is doing, on a faint block
    if (D.notes[a.address]) box.child(v_flex().id("kit-office-role-note").mx(14).my(10).px(12).py(10).gap(4).flex_none().rounded(8).bg(t.raised)
      .child(div().text_size(S.small).text_color(t.muted).child("在做什麼"))
      .child(div().text_size(S.body).line_height(1.45).child(D.notes[a.address])));
    // #385: a root cell: on root's own core, its screen not seen from here; what was handed to it by name
    // (its screen is the page's other half, rootView; 1.230)
    const me = (c) => !c.done && (a.root ? c.agent === a.address : !c.agent || c.agent === a.address.split("/").pop());
    if (a.root && !ROOT_SEEN.test(a.address)) box.child(this.quiet(t, S, "這格在 root 自己的 core 上跑，這台看不到它的畫面；下面是派給它的任務和行動"));
    const mine = a.root ? D.tasks.filter((x) => x.acts?.some(me)) : tasksOfRole(a, D);
    const asks = D.asks.filter((p) => askerOf(p, D.who) === a.address || mine.some((x) => p.task === x.id && sameHost(p.host, x.host)));
    box.child(this.section(t, S, "等你", asks.length));
    if (!asks.length) box.child(this.quiet(t, S, "它沒有在等你"));
    for (const p of asks) box.child(this.askRow(t, S, D, p, true));
    box.child(this.section(t, S, "任務", mine.length, "它接下的"));
    if (!mine.length) return box.child(this.quiet(t, S, "手上沒有任務（它接了任務，就會在這裡）"));
    this.groupsBox(t, S, D, mine, box);
    for (const x of mine.filter((y) => y.acts?.some(me)))
      box.child(div().px(14).pt(8).text_size(S.small).text_color(t.muted).child(`#${x.id} ${a.root ? "派給它、還沒做完的" : "還沒做完的行動"}：${x.acts.filter((c) => (a.root ? me(c) : !c.done)).map((c) => `${c.k} ${c.text}`).join("；")}`));
    return box;
  }

  // #927: the Claude model and account a card's member or one act uses (task-claude.js draws the choices): kit task set N
  // claude, on the card's machine. null: that kit is older than api 1.76
  claudeUse(D, x) {
    const row = (D.d?.rows ?? []).find((r) => (x.host ? r.machine === x.host : r.here));
    if (!row || apiCmp(apiOf(row.api) ?? [0, 0], [1, 76]) < 0) return null;
    const st = this.useOpen?.card === x.key ? this.useOpen : null;
    // a member's cell from here: its tab on the card's machine, or machine/tab (this computer's own: the tab alone)
    const addr = (m) => { if (!m?.tab) return null; const a = m.tab.includes("/") ? m.tab : tabAddr(x, m.tab), [host, tab] = a.split("/");
      return D.claude.has(a) ? a : tab && !(D.d?.rows ?? []).some((r) => r.machine === host) && D.claude.has(tab) ? tab : null; };
    return { open: st?.key ?? null, busy: st?.busy ?? null, said: st?.said ?? null, seat: (m) => D.claude.get(addr(m)) ?? null,
      queued: (m) => D.relaunch.some((r) => r.addr === addr(m) && new RegExp(`任務 #${x.id}(?!\\d)`).test(r.what ?? "")),
      toggle: (key, cx) => { this.useOpen = st?.key === key ? null : { card: x.key, key }; cx.notify(); },
      set: (key, whos, part, v, cx) => {
        const mine = this.useOpen = { card: x.key, key, busy: { key, part, v } }; cx.notify();
        cx.spawn(async (cx) => {
          let bad = null;
          for (const who of whos) {
            const r = await kit(["task", "set", String(x.id), "claude", who, `--${part}`, v ?? (part === "model" ? "default" : "auto"), "--json"], 30000, x.host ?? null).catch((e) => ({ code: 1, err: String(e?.message ?? e) }));
            const j = kitJson(r, "kit task set"); if (j.error) { bad = j.error.message; break; }
          }
          mine.busy = null;
          if (bad) mine.said = { key, bad: true, text: `沒換成：${bad}` };
          if (this.taskOpen === x.key) this.loadTask(x, cx);
          if (!bad) refreshPending(cx, x.host ? "all" : "here");
          cx.notify();
        });
      } };
  }

  // the task card on the right (畫面 4-1), as a chat app's thread panel: its head (#id, the title on up to two lines, its
  // state as a dot and words, its channel, who, which machine; ×), its fields one a row, its talk as messages; × or Esc closes it
  // the main area (kit mod 1.99 a channel page, 1.103 every page), not a 440 column on the right. talk: its 討論串
  // inside (a channel page, whose right column is the channel's talk); else cardTalk beside it. w: how wide it is
  cardColumn(t, z, S, D, x, w, talk = true) {
    const shown = this.taskShown?.key === x.key ? this.taskShown : { loading: true };
    // kit mod 1.108 (#253): the state as the 5 s read says (the list's row may be minutes old, or gone once it is done)
    const [words, color] = stateLook(t, shown.data?.state ? { ...x, state: shown.data.state } : x, D), over = (shown.data?.state ?? x.state) === "done", overAt = over ? shown.data?.verified?.at ?? null : null, gone = this.gone?.key === x.key;
    // the title on two lines at most (…; the whole one on hover, a click opens it); the acts done as a thin bar, the cells
    // at work now as 誰在做's faces with the yellow ring (kit mod 1.98)
    const title = x.title || "（沒有標題）", cut = clip(title, titleChars(w, S, x.id)), wide = this.titleOpen === x.key;
    const acts = shown.data?.acts ?? x.acts ?? [], more = (shown.data ?? x).actsMore ?? 0, done = acts.filter((a) => a.done).length + more, all = acts.length + more;
    // kit mod 1.104 (#250): the cells of its acts not done too (showTask's owners), not only the ones that took it
    const mine = [...cellsOf(x, D), ...(shown.data?.owners ?? []).map((o) => ({ address: o.includes("/") ? o : tabAddr(x, o), name: D.names[o.includes("/") ? o : tabAddr(x, o)] ?? o }))];
    // kit mod 1.119 (#295 誰在做): only the cells at one of this task's acts now (showTask's moves), not every one that works
    const at = new Set(acts.filter((a) => !a.done && a.move?.k === "moving" && cellOfAct(a)).map((a) => (cellOfAct(a).includes("/") ? cellOfAct(a) : tabAddr(x, cellOfAct(a)))));
    const live = mine.filter((c, i) => mine.findIndex((y) => y.address === c.address) === i && at.has(c.address));
    const back = pageTab(this.kind);   // kit mod 1.101 (#250): a cell shown from here comes back to this page, the card open
    // kit mod 1.119 (#295 §2): where it stands, 在等：… in grey unless past its ETA or flagged by the patrol (卡住, red)
    const sd = shown.data, flag = sd && groupOf(x, D.stuckKeys) === "stuck" ? flagOf(x, D) : null;
    const where = sd ? whereOf({ ...x, ...sd, stuckYou: sd.stuckYou }, { acts: sd.acts, steps: sd.steps, flag: flag?.text ?? null, last: sd.thread?.at(-1) ?? x.last, now: D.now }) : null;

    return v_flex().id("kit-office-card-col").flex_1().min_h(0).min_w(0).bg(t.surface)
      .child(h_flex().flex_none().min_h(56).px(14).py(10).gap(8).items_start().border_b(1).border_color(t.border)
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(h_flex().gap(8).items_start()
            .child(copyOnRight(div().flex_none().pt(3).font_family(mono()).text_size(S.meta).text_color(t.muted).child(`#${x.id}`), `#${x.id}`))
            .child(div().id("kit-office-card-title").flex_1().min_w(0).text_size(S.title).font_semibold().line_height(1.3)
              .when(cut !== title, (el) => el.tooltip(title).cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => { this.titleOpen = wide ? null : x.key; cx.notify(); }))
              .when(!wide, (el) => el.max_h(Math.ceil(S.title * 1.3 * 2)).overflow_hidden()).child(wide ? title : cut)))
          .child(h_flex().gap(6).items_center().text_size(S.small).text_color(t.muted)
            .child(dotEl(color)).child(div().flex_none().child(words))
            .child(div().min_w(0).truncate().child(`· ${[overAt ? agoText(overAt, D.now) : null, x.channel ? `#${x.channel}` : NONE, whoText(x, D), x.where].filter((w) => w && w !== "—").join(" · ")}`)))
          // kit mod 1.114 (ui-feel, as GitHub's merge box): where it is stuck, else what comes next, one line in the fixed head
          .when(Boolean(where), (el) => el.child(div().id("kit-office-card-where-box").min_w(0).tooltip(where.text).child(whereLine(t, S, "kit-office-card-where", { ...where, since: null }, D.now))))
          // kit mod 1.109 (#253): your last answer on it was 通過 (an acceptance), so that is why it closed
          .when(gone, (el) => el.child(div().id("kit-office-card-gone").text_size(S.small).font_semibold().text_color(t.done)
            .child(`${lastOn.get(`${x.host ?? ""}|${x.id}`) === "通過" ? "你驗收通過，這張收了" : "這張已經收了"}，馬上回到${PAGES[this.kind]}`)))
          .when(acts.length > 0 && !over, (el) => el.child(h_flex().id("kit-office-card-progress").gap(8).items_center()
            .child(doneBar(t, done, all))   // kit mod 1.112: 6 tall on a track in the line color
            .child(div().flex_none().font_family(mono()).text_size(S.meta).text_color(t.muted).child(`${done}/${all} 做完`))
            .children(live.map((c) => div().id(`kit-office-card-live-${c.address}`).flex_none().tooltip(`${c.name} 正在做`).cursor_pointer().on_mouse_down("left", stop).on_click(() => jumpTo(c.address, x, back)).child(faceEl(t, S, c.name, true)))))))
        .child(h_flex().id("kit-office-card-close").size(28).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
          .text_size(S.title).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("關掉（Esc）")
          .on_mouse_down("left", stop).on_click((_e, cx) => this.closeCard(cx)).child("×")))
      .child(div().id("kit-office-card").flex_1().min_h(0).overflow_y_scrollbar()
        .child(this.afterBox(t, S, x.key) ?? div())
        .child(cardView(t, z, x, shown, null, null, D.now,   // no box of its own: the bar at the bottom says on it (kit mod 1.103)
          { asks: asksOf(x, D).filter(answerable), onAnswer: (p, text, cx) => this.answer(p, text, cx), cells: cellsOf(x, D), onCell: (addr) => { if (!jumpTo(addr, x, back)) focusCell(addr); }, plain: true, back, talk, w,
            onShots: (p) => (this.shotWant ??= new Map()).set(askKey(p), p),   // fetched by the timer, as 等你's (askShots)
            // kit mod 1.119 (#295): a page opens beside this pane with ‹ 回到 任務 #N; 正在做 #M opens that one here
            from: { id: x.id, title: x.title ?? "" }, onTask: (y, cx) => this.openTask(y, cx), flag: flag?.text ?? null, use: this.claudeUse(D, x), face: (a, role, name) => askerFace(t, S, a, D, role ?? name) })));
  }

  // 主管早報 (畫面 1-1's right): kit keeps no report the supervisor wrote yet, so this says what the counts above don't:
  // what the patrol found, the meetings going on, the supervisor's own note (the box at the bottom hands it a line)
  brief(t, S, D, inline = false) {
    const o = D.office, meets = D.cards.filter((x) => x.meets?.some((m) => m.open));
    // kit mod 1.112: each part under a grey band (the CI panel's), its lines 14 in from the edge
    const head = (label) => band(t, S, `kit-office-brief-${label}`, label);
    const line = (id, text, c, click = null) => h_flex().id(id).px(14).gap(8).items_start().py(2)
      .when(Boolean(click), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => click(cx)))
      .child(div().pt(6).flex_none().child(dotEl(c))).child(div().flex_1().min_w(0).text_size(S.body).line_height(1.45).child(text));
    // kit mod 1.119: opened under 任務's 主管早報 line (inline), else a column of its own
    const box = (inline ? v_flex().id("kit-office-brief").pb(12).gap(4) : v_flex().id("kit-office-brief").w(320).flex_none().h_full().overflow_y_scrollbar().pb(12).gap(4).border_l(1).border_color(t.border))
      .child(h_flex().h(inline ? 32 : 42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border).child(div().flex_1().text_size(S.body).font_semibold().child(inline ? "" : "主管早報"))
        .child(div().text_size(S.small).text_color(t.muted).child(o?.boss ? `主管 ${o.boss}${o.tab ? ` · ${o.tab}` : "（沒開格）"}` : "還沒有主管")));
    // the supervisor's own words this morning (kit office report), above what the patrol found
    if (this.goals?.length) this.goalsBox(t, S, box, head, D.now);
    if (this.report?.text) box.child(head("早報")).child(div().px(14).text_size(S.body).line_height(1.5).child(this.report.text))
      .child(div().px(14).text_size(S.small).text_color(t.muted).child([this.report.agent, this.report.at ? agoText(this.report.at < 1e12 ? this.report.at * 1000 : this.report.at, D.now) : null].filter(Boolean).join(" · ")));
    if (this.metrics) this.metricsBox(t, S, box, head);   // commit 有寫 Task and 接卡後有講分工 are two of them
    else if (this.report?.commits.length) this.commitsBox(t, S, box, head);
    if (this.report?.split && !this.metrics) { const { talked, all } = this.report.split;
      box.child(head("開工先講分工")).child(div().px(14).text_size(S.body).text_color(t.foreground).child(`昨天 ${all} 個任務問了分工，${talked} 個有人回`)); }
    box.child(head("巡邏發現"));
    // kit office mine's 卡住 (one a card, #171) when there is one: patrol's list names a card once per reason (#185 three times)
    const st = D.mine ? D.mine.items.filter((i) => i.kind === "stuck").map((i) => ({ key: i.id, id: i.card, text: i.card ? `#${i.card} ${i.text}` : i.text }))
      : D.stuck.map((s) => ({ key: `${s.id}-${s.why}`, id: s.id, text: `#${s.id} ${D.tasks.find((x) => x.key === `here#${s.id}`)?.title ?? s.text}：${WHY[s.why] ?? s.why}` }));
    if (!st.length) box.child(div().px(14).text_size(S.small).text_color(t.muted).child(D.office ? "沒找到卡住的" : "這台還沒有主管巡邏"));
    for (const s of st.slice(0, 6)) {
      const task = s.id ? D.tasks.find((x) => x.key === `here#${s.id}`) : null;
      box.child(line(`kit-office-brief-stuck-${s.key}`, s.text, t.ansi1, task ? (cx) => this.openTask(task, cx) : null));
    }
    if (st.length > 6) box.child(div().id("kit-office-brief-stuck-more").px(14).text_size(S.small).text_color(t.muted).cursor_pointer().on_mouse_down("left", stop)
      .on_click(() => goView({ v: "tasks", f: "stuck" })).child(`還有 ${st.length - 6} 個 › 卡住`));
    if (meets.length) {
      box.child(head("開會中"));
      for (const x of meets) box.child(line(`kit-office-brief-meet-${x.key}`, `#${x.id} ${x.meets.find((m) => m.open).topic || x.title}`, t.working, (cx) => this.openTask(x, cx)));
    }
    if (o?.tab && D.notes[o.tab]) box.child(head("主管在做")).child(div().px(14).text_size(S.body).line_height(1.45).text_color(t.muted).child(D.notes[o.tab]));
    // 動態 (kit mod 1.48): the newest line of each task, who, which card, when; a click opens the card
    const feed = this.feedRows ?? feedOf(D);
    if (feed.length) box.child(head("動態"));
    for (const x of feed) {
      const l = x.last, just = D.now - l.at < JUST, who = whoName(l.agent, l.tab, x.host ?? null).name;
      box.child(v_flex().id(`kit-office-feed-${x.key}`).px(14).py(6).gap(2).border_b(1).border_color(t.border).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click((_e, cx) => this.openTask(x, cx))
        .child(h_flex().gap(6).items_center().text_size(S.small)
          .child(div().flex_none().font_medium().text_color(t.foreground).child(who))
          .child(div().flex_none().font_family(mono()).text_size(S.meta).text_color(t.muted).child(`#${x.id}`))
          .child(div().flex_1())
          .child(div().flex_none().text_size(S.meta).text_color(just ? t.foreground : t.muted).child(just ? "剛剛" : agoText(l.at, D.now))))
        .child(div().text_size(S.small).line_height(1.4).text_color(just ? t.foreground : t.muted).child(lineText(l))));
    }
    return box.child(div().flex_1()).child(div().px(14).pt(8).text_size(S.small).text_color(t.muted).child("只整理，不能替你按同意"));
  }
}

// ---------- 帶我走 (kit mod 1.106, #256 站長: agents ended on a bare 「還在等你：1. … 2. …」, he didn't know what each was,
// where to press, what happened after): one question at a time as a big card in a dialog (role "guide"): its words, its
// card and where it came from, the steps / copy / page buttons 找我的 has, 按了之後 (kit 0.32.34's then), the answer
// buttons (answerPending, each question's own 送出中…; a --sign one asks the fingerprint as before). Answered: gone from
// the list at once (common.js ANSWERED), so the next one shows by itself; 都做完了 and it closes itself 2 s later.
// Order: the ones to sign first, the newest on top (kit mod 1.124, #390: he looks for the one just asked), then 擋住上線
// (blocking), then the oldest. Opened from 找我的's 帶我走（N）, 首頁's 等你答 / 輪到你, and the toast.
const STEP_OPENED = new Set();   // kit mod 1.115: a step's web address opened here (its 做好了 kit 會自己發現)
// kit mod 1.138 (#433): after 打開, kit checks it every 5 s for 5 minutes (kit pending recheck), not at its next patrol;
// one at a time a question. An older kit says no: its patrol still finds it
const RECHECKING = new Set();
function recheck(p) {
  if (!p.check || RECHECKING.has(askKey(p))) return;
  RECHECKING.add(askKey(p));
  kit(["pending", "recheck", p.id, "--for", "300"], 330000, p.host ?? null).catch(() => {}).finally(() => RECHECKING.delete(askKey(p)));
}
export const GUIDE_AT = "kit.guide.at";   // { key, at }: the question 帶我走 showed last: opened again, it goes on there (kit mod 1.115)
export const GUIDE = "kit.guide.go";   // { key, f, at }: the question to show (askKey; null: the first), f: the list 看清單 opens
const guided = { id: null, live: 0 };   // the open dialog's overlay id (module code is shared by copies): one at a time; live: its last step (one closed without close() doesn't block the next)
export const askWords = (p) => (p.kind === "sign" ? `等你簽：${p.what ?? p.name}` : askText(p));
// #1272: 剛剛談到的 first (talkOf), then 剛來的 (freshOf, #564), then 要你簽 (toSign, the newest first), 擋住上線, the oldest
export const guideOrder = (asks, now = Date.now()) => { const f = [...talkOf(asks, now), ...freshOf(asks, now)]; return [...f, ...asks.filter((p) => !f.includes(p)).sort((a, b) => Number(toSign(b)) - Number(toSign(a))
  || Number(Boolean(b.blocking)) - Number(Boolean(a.blocking)) || (toSign(a) ? -1 : 1) * ((a.since ?? now) - (b.since ?? now)))]; };
// #564 剛來的: once more than a screen's 5 wait, the ones asked in the last 2 hours (not to sign: those are on top already), the newest 3
export const freshOf = (asks, now = Date.now()) => (asks.length <= 5 ? [] : asks.filter((p) => !toSign(p) && !talkOf(asks, now).includes(p) && p.since && now - p.since < 2 * 3600000).sort((a, b) => b.since - a.since).slice(0, 3));
// #1272 (jay 12/27: the question he had just talked about, asked in the morning, was 25th): the questions of the cell you
// last sent a message to (machines.js pendingRows' talked, within 2 hours), however old, the newest 5; the ones to sign stay in 要你簽
// #1124: over them, a root tab waiting for its fingerprint (you pressed Enter there a moment ago and stand before it): what is
// typed there goes nowhere until then. On 等你 it is here, not in 要你簽 too
const opening = (p) => toSign(p) && /^root-open-/.test(String(p.id ?? ""));
export const talkOf = (asks, now = Date.now()) => {
  const wait = asks.filter(opening).sort((a, b) => b.since - a.since);
  const l = asks.filter((p) => p.talked && now - p.talked < 2 * 3600000), at = Math.max(0, ...l.map((p) => p.talked)), c = l.find((p) => p.talked === at);
  return [...wait, ...(c ? l.filter((p) => !toSign(p) && p.cell === c.cell).sort((a, b) => b.since - a.since).slice(0, 5) : [])];
};
// #564: a cell that asked 3 or more (Natasha's 12), not to sign: [[who, [asks]]]; they are one row on 等你, a click opens them
export const lotsOf = (asks) => { const m = new Map(); for (const p of asks) if (!toSign(p) && !p.blocking && p.asker) {   // one holding up a release stays in sight (t1h)
    const k = `${p.host ?? ""}|${p.asker}`; m.set(k, [...(m.get(k) ?? []), p]); } return [...m].filter(([, l]) => l.length >= 3); };
// g: { cur, prev, seen } kept by the dialog. -> { p: the question shown (null: none left), n, total }. The one shown
// stays while it waits; gone (answered here or anywhere): the one after it in the order before; n counts the gone ones
// as done, so 第 2 題／共 5 題 goes on after an answer and a question that comes meanwhile adds to the total
export function guideStep(g, asks, now = Date.now()) {
  const list = guideOrder(asks, now), keys = list.map(askKey);
  for (const k of keys) if (!g.seen.includes(k)) g.seen.push(k);
  let i = keys.indexOf(g.cur);
  if (i < 0 && g.cur != null) { const k = g.prev.slice(g.prev.indexOf(g.cur) + 1).find((x) => keys.includes(x)); i = k ? keys.indexOf(k) : 0; }
  i = Math.max(0, i);
  g.cur = keys[i] ?? null; g.prev = keys;
  const done = g.seen.filter((k) => !keys.includes(k)).length;
  return { p: list[i] ?? null, n: done + i + 1, total: done + list.length, left: list.length };
}
// 跳過，下一題: the next in the order, after the last the first again; 上一題 (kit mod 1.111): the one before, before the
// first the last
export function guideSkip(g, by = 1) { const i = g.prev.indexOf(g.cur), n = g.prev.length; g.cur = n ? g.prev[(((i + by) % n) + n) % n] : null; }
export function openGuide(key = null, f = null) {
  setShared(GUIDE, { key, f, at: Date.now() });
  if (guided.id && Date.now() - guided.live < 3000) return;   // open: it jumps there (its step reads GUIDE)
  guided.live = Date.now();
  // kit mod 1.111 (#253: a big empty space under the card): no height, the dialog as tall as what it shows
  guided.id = openOverlay({ kind: "dialog", mod: "kit", props: { role: "guide" }, width: 560 });
}
export class Guide extends Office {
  init(_p, cx) {
    this.overlay = props()?.overlay ?? null; guided.id = this.overlay;
    this.g = { cur: shared(GUIDE_AT)?.key ?? null, prev: [], seen: [] }; this.goAt = 0; this.leftAt = shared(GUIDE_AT)?.at ?? 0; this.savedCur = this.g.cur; this.now = null; this.f = null; this.bornAt = Date.now();
    this.step(cx);
    cx.timer.every(400, (cx) => this.step(cx));
  }
  async close() { if (guided.id === this.overlay) guided.id = null; }
  // read on the timer (and after a press), not while drawing: the question shown, its place, a jump a toast asked for
  step(cx) {
    const D = officeData(), go = shared(GUIDE);
    if (guided.id === this.overlay) guided.live = Date.now();
    this.askShots(cx);
    if (go?.at && go.at !== this.goAt) { this.goAt = go.at; this.f = go.f ?? null; if (go.key) this.g.cur = go.key; }
    if (!D.d?.at) { if (!this.lateShown && late(this.bornAt)) { this.lateShown = true; cx.notify(); } return; }   // kit mod 1.114: its spinner after a second
    // #1272: opened after you talked to a cell, later than what it showed last: its question first, not on where you were
    if (this.leftAt != null) { const p = go?.key ? null : talkOf(D.asks, D.now)[0]; if (p && (opening(p) ? p.since : p.talked) > this.leftAt) this.g.cur = askKey(p); this.leftAt = null; this.savedCur = null; }
    this.now = guideStep(this.g, D.asks, D.now);
    if (this.g.cur !== this.savedCur) { this.savedCur = this.g.cur; setShared(GUIDE_AT, { key: this.g.cur, at: Date.now() }); }
    // kit mod 1.113: drawn again only when what it shows changed (or the minute turned: 「N 分鐘前」), not every 400 ms
    // kit mod 1.114: or the snackbar came or went; 都答完了 stays (its 回首頁), no closing by itself
    const k = JSON.stringify([this.now, Math.floor(D.now / 60000), this.snackKey()]);
    if (k !== this.shownKey) { this.shownKey = k; cx.notify(); }
  }
  shut() { if (this.overlay) closeOverlay(this.overlay); }
  away() { this.shut(); }   // 到 Kit 簽, 打開那格: you go there, the dialog goes
  skip(cx, by = 1) { guideSkip(this.g, by); this.step(cx); }
  answer(p, text, cx) { super.answer(p, text, cx); this.step(cx); }   // kit mod 1.113: the next question at the press
  // its card (kit mod 1.111): opened in 辦公室 (首頁, the card on it), else in its window; you go there, the dialog goes
  toCard(task) { if (!toOffice(task)) openTask(task.host ?? null, task.id); this.shut(); }
  list() { goView({ v: "home", ...(this.f && this.f !== "stuck" && this.f !== "ci" ? { f: this.f } : {}) }); this.shut(); }
  render() {
    const t = theme(), z = fs(), S = sizes(z), D = officeData(), s = this.now, msg = shared(AGENTS_MSG);
    const root = v_flex().id("kit-guide").w_full().min_h(0).p(20).gap(12).bg(t.popover).text_size(S.body).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.shut(); cx.stop_propagation(); } });
    const link = (id, label, on) => div().id(id).flex_none().text_size(S.small).text_color(t.muted).cursor_pointer().hover((x) => x.text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => on(cx)).child(label);
    root.child(h_flex().gap(12).items_center()
      .child(div().flex_none().text_size(S.small).text_color(t.muted).child(s?.p ? `第 ${s.n} 題／共 ${s.total} 題` : "帶我走"))
      .child(s?.p ? doneBar(t, s.n - 1, s.total, t.accent) : div().flex_1())   // kit mod 1.112: how far, as the CI panel's bar
      .child(link("kit-guide-list", "看清單", () => this.list())));
    if (!s) return late(this.bornAt) ? root.child(waiting(t, S.body, "讀取等你的題目…")) : root;
    const sn = Boolean(this.snackOf());
    // kit mod 1.114 (ui-feel; Superhuman's inbox zero): all answered says so, with the way back to 首頁
    if (!s.p) return root.child(v_flex().id("kit-guide-done").py(24).items_center().justify_center().gap(10)
      .child(div().text_size(S.num).font_semibold().text_color(t.done).child("都答完了"))
      .child(div().text_size(S.small).text_color(t.muted).child("沒有要你做的了"))
      .child(btn(t, S.small, "kit-guide-home", "回等你", { small: true, kind: "primary", on: () => { goView({ v: "home" }); this.shut(); } })))
      .when(sn, (el) => el.child(this.snack(t, S)));
    const p = s.p, key = p.id ?? p.name, who = askerOf(p, D.who);
    const task = p.task ? D.tasks.find((x) => x.id === p.task && sameHost(x.host, p.host)) : null;
    const ch = p.taskChannel ?? (task ? cardOf(D, task.id, task.host).ch : null), lch = ch && ![NONE, UNKNOWN].includes(ch) ? ch : null, lwho = who ? D.names[who] ?? who : p.asker ? nameOf(p.asker, p.host ?? null) : null;   // jay 12/22 「完全沒agent 名」: another machine's cell isn't found by its pid; kit's agent (its role), else its tab (machines.js asker)
    const from = [p.here ? null : p.where, p.since ? agoText(p.since, D.now) : null].filter(Boolean).join(" · ");
    // kit mod 1.119 (#295 §5 帶我走: the same question card, big); 1.202: #N (a link to its card) #頻道 · 誰問 on top, its title,
    // where and how long under the question
    const leadEl = task || lch || lwho ? () => leadLine(t, S, "kit-guide-lead", { task: task?.id ?? null, ch: lch, who: lwho, go: task ? () => this.toCard(task) : null }) : null;
    const meta = [task ? task.title || "（沒有標題）" : null, from].filter(Boolean).join(" · ");
    const head = questionHead(t, S, { id: `kit-guide-q-${key}`, text: askWords(p), leadEl, meta: meta || null, big: true, blocking: Boolean(p.blocking) }), { body, buttons } = this.askBits(t, S, p, key, who);
    // kit mod 1.244: only the question scrolls (overflow_y_scrollbar under a max_h did not, and its pictures pushed 通過／要改 out of
    // reach); what you press stays under it. 1.245: a dialog stops at 85 % of the window, and min_h(0) here and on root makes the
    // question give way first, at any height and zoom.
    // Its id has the question: Herdr keeps a scroll place by id, and the next one would open where the last was scrolled to
    root.child(v_flex().id(`kit-guide-body-${key}`).min_h(0).max_h(440).overflow_y_scroll()
      .child(questionCard(t, S, `kit-guide-card-${key}`, { head, body, big: true, blocking: Boolean(p.blocking) })));
    if (["回答", "收回"].includes(msg?.label) && msg.ok === false && !this.onItem(msg)) root.child(this.message(t, z, msg));
    return root.when(Boolean(buttons) || s.left > 1, (el) => el.child(h_flex().id("kit-guide-foot").flex_none().gap(8).items_center()
      .child(h_flex().flex_1().min_w(0).when(Boolean(buttons), (e2) => e2.child(buttons)))
      .when(s.left > 1, (e2) => e2.child(btn(t, S.small, "kit-guide-prev", "上一題", { small: true, kind: "outline", on: (cx) => this.skip(cx, -1) }))
        .child(btn(t, S.small, "kit-guide-skip", "跳過，下一題", { small: true, kind: "outline", on: (cx) => this.skip(cx) })))))
      .when(sn, (el) => el.child(this.snack(t, S)));
  }
}

// 有一件要你做 and the Dock's number (kit mod 1.106, #256), from any pane header's timer, one copy a turn (ASKS.at):
// the number of questions waiting for you on the Dock (set only when it changes); a toast once per new question, whose
// click opens 帶我走 on it. kit 0.32.34 writes Herdr core's notice.kit-ask on its machine when a question is added (the
// phone pushes from the same doc): read every 30 s, a new id there is the toast. A machine whose doc never had one (an
// older kit) falls back to the questions' ids: one not seen before. A machine's first read only records (no toast for
// what already waited); several new in one turn: one toast 「有 N 件要你做」.
export const ASKS = "kit.asks.v1";   // { at, hosts, seen, told, badge, docs: { host: last id }, docAt, asking }
export const ASK_DOC = "notice.kit-ask";
const ASK_EVERY = 3000, DOC_EVERY = 30000, KEEP = 500;   // the doc every 30 s: the Mac is often busy
const short80 = (x) => { const s = String(x ?? "").replace(/\s+/g, " ").trim(); return s.length > 80 ? `${s.slice(0, 79)}…` : s; };
const upTo = (l) => l.slice(-KEEP);
// -> { state, tell: [{ key, body }] } from the questions (and the rows' hosts) now, without kit's doc
export function asksStep(old, rows, asks) {
  const hosts = (rows ?? []).filter((r) => r.state === "ok").map((r) => (r.here ? "" : r.machine ?? "")), had = new Set(old?.hosts ?? []);
  const viaDoc = new Set(Object.entries(old?.docs ?? {}).filter(([, id]) => id).map(([h]) => h)), seen = new Set(old?.seen ?? []), told = new Set(old?.told ?? []);
  const tell = asks.filter((p) => had.has(p.host ?? "") && !viaDoc.has(p.host ?? "") && !seen.has(askKey(p)) && !told.has(askKey(p)))
    .map((p) => ({ key: askKey(p), body: askWords(p) }));
  return { state: { ...(old ?? {}), hosts: [...new Set([...had, ...hosts])], seen: upTo([...new Set([...seen, ...asks.map(askKey)])]), told: upTo([...told, ...tell.map((x) => x.key)]) }, tell };
}
// -> { state, tell } from kit's docs read now ({ host: value; undefined: not read }): a new id on a machine read before
export function docStep(old, got) {
  const docs = { ...(old?.docs ?? {}) }, told = new Set(old?.told ?? []), tell = [];
  for (const [h, v] of Object.entries(got)) {
    if (v === undefined) continue;
    const id = v && typeof v.id === "string" ? v.id : null, key = v && typeof v.ask === "string" ? `${h}|${v.ask}` : null;
    if (h in docs && id && id !== docs[h] && !(key && told.has(key))) tell.push({ key, body: v.body ?? v.title ?? "" });
    docs[h] = id ?? (h in docs ? docs[h] : null);
  }
  return { state: { ...(old ?? {}), docs, told: upTo([...told, ...tell.map((x) => x.key).filter(Boolean)]) }, tell };
}
function tellAsks(tell) {
  if (!tell.length) return;
  const one = tell.length === 1;
  // shortcut: the question rides in the command's name (Herdr hands mods only the name); a Herdr that refuses it opens 帶我走 on the first
  notify({ title: one ? "有一件要你做" : `有 ${tell.length} 件要你做`, body: short80(one ? tell[0].body : `最急的：${tell[0].body}`), level: "warning", timeout: 20000,
    action: { name: one && tell[0].key ? `kit.guide:${tell[0].key}` : "kit.guide" } });
}
// kit mod 1.113: when the last turn ran, here (every header copy shares the module); ASKS is written only when what it
// keeps changed (written every 3 s, it made every mod draw again)
export const asksMark = { at: 0 };
const sameAsks = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });
export function asksTick(cx, now = Date.now()) {
  const old = shared(ASKS) ?? {}, d = machinesData(), last = Math.max(old.at ?? 0, asksMark.at > now ? 0 : asksMark.at);
  if (now - last < ASK_EVERY - 300 || !d?.at) return;   // not read yet: no 0 on the Dock, no backlog as new
  asksMark.at = now;
  const asks = pendingRows(d.rows).filter((p) => !p.fyi), { state, tell } = asksStep(old, d.rows, asks);
  const badge = asks.length ? String(asks.length) : "";
  if (badge !== old.badge) setBadge(badge || null);
  if (!sameAsks({ ...state, badge }, old)) setShared(ASKS, { ...state, at: now, badge });
  tellAsks(tell);
  if (now - (old.docAt ?? 0) < DOC_EVERY || (old.asking && now - old.asking < 15000)) return;
  const hosts = state.hosts;
  setShared(ASKS, { ...shared(ASKS), docAt: now, asking: now });
  cx.spawn(async () => {
    const got = {};
    await Promise.all(hosts.map(async (h) => {
      try { const r = await hc(["doc", "get", ASK_DOC, "--json", ...(h ? ["--on", h] : [])]); got[h] = r.code === 0 ? JSON.parse(r.stdout).value ?? null : undefined; } catch { got[h] = undefined; }
    }));
    const r = docStep(shared(ASKS), got);
    setShared(ASKS, { ...r.state, asking: 0 });
    tellAsks(r.tell);
  });
}
