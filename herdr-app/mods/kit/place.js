// Put an agent in a space, from the Agents panel (agents.js): its card dragged onto a space (Herdr's drag API, a newer
// Herdr only: on_drag / nextDrop), or 放到 space… and a space picked (every Herdr). On the space's machine, which needs
// kit 0.17.0 there (api 1.22; an older kit is told to update, nothing opened):
//   tab.new { space, folder, argv: kit open <tool> --agent <agent> --tab-env HC_TERMINAL_ID }   a new tab in the space's
//                                                                     own folder, with its own copy of what the agent has
//                                                                     (kit tab: gone when the tab closes, tabTick)
// After that the tab's copy is changed with 加到這個分頁 / 拿掉 in its Kit list. One of each agent per space: a tab kit
// tab list --json has for that agent, still running, in that space, is shown instead of opening another, and a newer
// Herdr shows it while dragging (on_drag's refuse: those spaces dim, the chip says so, the pointer says no, and the drop
// does nothing there).
// The drag API is looked up at run time (import * as host): an older Herdr has no nextDrop and no on_drag, and then
// only the button is there.
// A copy's unfinished work is cancelled when it closes (never settles: no finally). The Agents window is closed
// whenever people like, so it hands a place to the tab-bar button (the longest-lived copy) through shared state
// (PLACE_ASK) and runs it itself only when no button took it; whichever copy runs it holds the lock in owner.mine, and
// its close gives the lock back and says the tab wasn't opened (placeClosed).
import * as host from "herdr";
import { run, notify, terminals as hostTerminals, spaces as hostSpaces, machines } from "herdr";
import { AGENTS_DATA, AGENTS_MSG, PLACE_ASK, kit, isWindows, busyNow, takeBusy, giveBusy, markChanged, apiAtLeast, apiState, askApi, tabList, TABS, once, shared, setShared, layout, agents } from "./common.js";
// kit mod 1.115: read once per tick (the header's, common.js held)
const terminals = () => once("terminals", hostTerminals), spaces = () => once("spaces", hostSpaces);
import { pickBot, botFile } from "./bots.js";

// a shared list read once (each shared() read copies the whole value out of Herdr)
const arrOf = (v) => (Array.isArray(v) ? v : []);

export const PLACE_TTL = 180000;
export const ASK_WAIT = 1500;    // a window's place no button took by then: the window runs it itself
export const ASK_OLD = 10000;    // an ask older than this is dropped, never run (its window is long gone)
export const CLOSED_TEXT = "視窗關了，分頁沒開：再放一次";
const TAB_API = 22;   // kit 0.17.0: kit open --tab, kit tab
const TOOLS = ["claude", "codex", "omp"];
const NAME = /^[a-z0-9][a-z0-9-]*$/;   // kit's names

// this Herdr can drag: drops come through nextDrop (and elements have on_drag), and the layout has somewhere to drop:
// a space in Herdr's own Agents or Spaces list (its agents and spaces mods). A layout with neither (jay's: kit's
// 辦公室 column in their place; kit mod 1.199, #766) gets the 放到 space… button: a dragged card had nowhere to land there
export const canDrag = () => typeof host.nextDrop === "function" && hasDropList(layout());
const DROP_MODS = new Set(["agents", "spaces"]), DROP_SEEN = new WeakMap();
function hasDropList(n) {
  if (!n || typeof n !== "object") return false;
  if (DROP_SEEN.has(n)) return DROP_SEEN.get(n);
  const v = DROP_MODS.has(n.content?.mod) || (n.children ?? []).some(hasDropList);
  DROP_SEEN.set(n, v);
  return v;
}
// what an agent card carries when dragged (at most 8 KiB: a few names)
export const dragPayload = (a, tool = "claude") => JSON.stringify({ agent: a.name, source: a.source ?? "", tool });
// the chip's text over a space where that agent already runs
export const refusedLabel = (agent) => `${agent} 已經在這個 space 開著了`;
// an agent card, draggable when this Herdr can (a chip with its name follows the pointer); as it is otherwise. The spaces
// where it already runs are refused (ids one per line; an older Herdr ignores the extra arguments). live: liveNow(),
// read once for every card.
export function draggable(el, a, tool, live = liveNow()) {
  if (!canDrag() || typeof el.on_drag !== "function") return el;
  const open = openSpaces(a.name, live);
  return open.length
    ? el.on_drag(dragPayload(a, tool), a.name, open.join("\n"), refusedLabel(a.name))
    : el.on_drag(dragPayload(a, tool), a.name);
}
// a drop's payload -> { agent, tool }, null when it isn't one of these
export function readPayload(p) {
  let j = null;
  try { j = JSON.parse(String(p ?? "")); } catch { return null; }
  if (!j || typeof j !== "object" || typeof j.agent !== "string" || !NAME.test(j.agent)) return null;
  return { agent: j.agent, tool: TOOLS.includes(j.tool) ? j.tool : "claude" };
}

// The agent's logo as its tab's own icon in Herdr's lists (a newer Herdr: tab.new {icon}; an older one says it doesn't
// know icon, and the tab opens without it): the one its file names, else the one its name picks, as in the Kit list
export async function agentIcon(agent) {
  const a = (shared(AGENTS_DATA)?.agents ?? []).find((x) => x?.name === agent);
  return botFile(a?.bot ?? pickBot(agent));
}
// kit 0.17 (api 1.22): the tool through kit open, in a tab of its own (HC_TERMINAL_ID, Herdr's id of the new terminal,
// names its copy); agent: what the tab starts with. win: kit.cmd (a Windows machine), through cmd as kit run's (agents.js).
// Codex in Herdr runs with --no-daemon (herdr-core's guide; Herdr's own programs.json starts it so): without it a Codex
// may hand its commands to its shared background server, outside Herdr's terminal (Herdr then doesn't see them run).
export function openArgv(tool, agent = null, win = false) {
  const a = ["open", tool, ...(agent ? ["--agent", agent] : []), "--tab-env", "HC_TERMINAL_ID", ...(tool === "codex" ? ["--", "--no-daemon"] : [])];
  return win ? ["cmd.exe", "/d", "/c", "kit.cmd", ...a] : ["kit", ...a];
}
export function openTab(args, icon) {
  if (icon) {
    try { return run("tab.new", { ...args, icon }); }
    catch (e) { if (!/\bicon\b/.test(String(e?.message ?? e))) throw e; }
  }
  return run("tab.new", args);
}

// the running agents and every terminal's folder, read once for several tabHere. An agent that never sent Herdr a
// status report shows as its shell in agents() or not at all: a terminal whose program in front is claude / codex /
// omp counts too, so a place doesn't open a second one beside it.
const AGENT_PROGRAM = /^(claude|codex|omp|pi)(\.exe|\.cmd)?$/i;
export const runsAgent = (t) => AGENT_PROGRAM.test(String(t?.foreground?.argv?.[0] ?? "").split(/[\\/]/).pop());
// a space's or a tab's id as this window has it: another machine's has that machine before it (home/sp…), the label its
// terminal carries there has not. Without it a silent agent on another machine matched no space, and its role's row on the
// MacBook opened a second cell beside it (#1434, 12/30)
const idHere = (t, label) => { const id = t.labels?.[label] ?? null, i = String(t.address).lastIndexOf("/"); return id && i > 0 && !id.includes("/") ? `${t.address.slice(0, i)}/${id}` : id; };
export function liveNow() {
  const known = agents() ?? [], terms = terminals() ?? [], seen = new Set(known.map((a) => a?.address));
  const quiet = terms.filter((t) => t?.address && !seen.has(t.address) && runsAgent(t))
    .map((t) => ({ address: t.address, space: idHere(t, "herdr.space"), tab: idHere(t, "herdr.tab") }));
  return { agents: [...known, ...quiet], cwds: new Map(terms.map((t) => [t?.address, t?.cwd])) };
}
// kit 0.17: that agent's tab in this space, from kit tab list there (tabs: its tabs; live: its tool still runs) mapped to
// the Herdr terminals of the space (a tab's id is its terminal's on that machine) -> { tab, address }, else null
export function tabHere(space, agent, tabs, live = liveNow()) {
  const ids = new Set((tabs ?? []).filter((x) => x?.agent === agent && x.live).map((x) => String(x.tab)));
  const a = ids.size ? live.agents.find((x) => x?.space === space?.id && ids.has(String(x.address).split("/").pop())) : null;
  return a ? { tab: a.tab, address: a.address } : null;
}
// the ids of the spaces where that agent already runs (by the last kit tab list read there, TABS)
export function openSpaces(agent, live = liveNow()) {
  return (spaces() ?? []).filter((s) => s?.id && apiAtLeast(s.machine ?? null, TAB_API) && tabHere(s, agent, TABS.get(s.machine ?? ""), live)).map((s) => s.id);
}

// kit there is older than 0.17.0 (it has no kit open --agent)
const tooOld = (machine) => `${machine ? "那台" : "這台"}的 kit 太舊：要 kit 0.17.0 以上（在${machine ? "那台" : "這台"}打 kit self-update）`;
// kit api's answer there says kit is older than kit open
const knownOld = (machine) => { const a = apiState(machine); return (a?.ok || a?.kind === "old") && !apiAtLeast(machine, TAB_API); };

// the outcome, in the Agents panel's message and as a toast
function sayer(agent, where, label) {
  return (ok, text) => {
    setShared(AGENTS_MSG, { ok, label, text, at: Date.now() });
    notify({ title: ok ? `${agent} 放到 ${where} 了` : `${agent} 放不進 ${where}`, body: text, level: ok ? "success" : "error", timeout: ok ? 5000 : 10000 });
  };
}

// the one already there: its tab shown, the first message (task) sent to it
function showThere(there, agent, where, label, task, say) {
  try { run("tab.select", { id: there.tab }); } catch { /* the tab went away meanwhile: still said */ }
  const text = `${agent} 已經在 ${where} 開著了（${there.address}）：一個 space 只開一個 ${agent}，切到那一格。`;
  setShared(AGENTS_MSG, { ok: true, label, text, at: Date.now() });   // (no toast: the tab it shows says enough)
  // the first message goes to the one already there (Herdr's own hc reaches the running core)
  if (task && typeof host.hc === "function") Promise.resolve(host.hc(["send", there.address, String(task)])).then((out) => {
    if (out?.code !== 0) say(false, `切到那一格了，但問題沒送出：${String(out?.stderr || out?.stdout || `exit ${out?.code}`).trim().slice(0, 200)}`);
  }, (e) => say(false, `切到那一格了，但問題沒送出：${e?.message ?? e}`));
}
// dropped at a place among the space's tabs (space.at, 1 = first): the new tab, opened last, goes there
function moveTab(space, opened) {
  if (Number.isInteger(space.at) && space.at >= 1 && opened?.tab) {
    try { run("tab.move", { id: opened.tab, index: space.at }); } catch { /* it stays last */ }
  }
}
// the agent's running tab in this space shown, else a new tab in the space's folder through kit open
async function openInTab(agent, space, tool, task, say, label) {
  const where = space?.name || "這個 space", machine = space?.machine ?? null;
  const got = await tabList(machine);
  if (!got) { say(false, `讀不到${machine ? ` ${machine} 上` : "這台"}的 kit tab list，沒開：再試一次`); return; }
  const there = tabHere(space, agent, got.tabs);
  if (there) { showThere(there, agent, where, label, task, say); return; }
  const argv = openArgv(tool, agent, machine ? got.via === "cmd" : isWindows());
  let opened;
  // #581: named by the role's title (產業情報員) when its file has one
  try { opened = openTab({ name: (shared(AGENTS_DATA)?.agents ?? []).find((x) => x?.name === agent)?.title || agent, space: space.id, ...(space.folder || space.home ? { folder: space.folder } : {}), argv, ...(task ? { task: String(task) } : {}) }, await agentIcon(agent)); }
  catch (e) { say(false, `開不了分頁：${e?.message ?? e}`); return; }
  moveTab(space, opened);
  say(true, [`在 ${where} 開了 ${agent}（kit open）：這個分頁有自己一份 ${agent} 的規則、技能、MCP，分頁關掉就清掉。`,
    "之後在它的 Kit 清單按「加到這個分頁」或「拿掉」，只改這個分頁。"].join("\n"));
}

// kit open on the space's machine in a new tab there (the agent's tab there shown instead when it runs). Progress and
// the outcome as toasts, and in the Agents panel's message. One kit action at a time (the mod's lock, its id in
// owner.mine and the place in owner.placeRun while it runs, so owner's close can give it back: placeClosed). A kit
// there that kit api says is older than 0.17.0: said so, no lock, no tab; not known yet: kit api asked first.
// task: the agent's first message (tab.new's task), e.g. a question the Gerrit panel asks a gerrit agent it had to open.
// -> false when another action holds the lock (said so)
export function placeAgent(agent, space, tool, cx, label = "放到 space", owner = {}, task = null) {
  const where = space?.name || "這個 space", machine = space?.machine ?? null;
  const said = sayer(agent, where, label), say = (ok, text) => { if (!ok) owner.failed = true; said(ok, text); };   // failed: the left column's 開啟中 let go at once
  if (knownOld(machine)) { say(false, tooOld(machine)); return true; }
  const id = takeBusy(`放 ${agent}`, PLACE_TTL);
  if (!id) { say(false, "另一個 kit 動作還在跑，等它跑完再試一次。"); return false; }
  owner.mine = id;
  owner.placeRun = { agent, where, label };
  notify({ title: `把 ${agent} 放到 ${where}…`, body: `kit open ${tool} --agent ${agent}${machine ? `（在 ${machine}）` : ""}`, level: "info", timeout: 3000 });
  cx.spawn(async (cx) => {
    try {
      if (!apiAtLeast(machine, TAB_API)) {
        await askApi(machine);
        if (!apiAtLeast(machine, TAB_API)) { say(false, knownOld(machine) ? tooOld(machine) : apiState(machine)?.text || tooOld(machine)); return; }
      }
      await openInTab(agent, space, tool, task, say, label);
    } finally {
      giveBusy(id);
      if (owner.mine === id) owner.mine = null;
      owner.placeRun = null;
      markChanged(machine);
      cx.notify();
    }
  });
  return true;
}

// the asks still waiting (younger than ASK_OLD); a JSON copy of the space: shared state keeps plain values
const asksNow = (list = arrOf(shared(PLACE_ASK))) => list.filter((a) => a && Date.now() - (a.at ?? 0) < ASK_OLD);
const plainSpace = (s) => ({ id: s.id, name: s.name ?? "", machine: s.machine ?? null, folder: s.folder ?? "", at: s.at ?? null });
// take one ask off the list (only one copy gets it: copies run one at a time) -> the ask, or null when it is gone
function takeAsk(id) {
  const all = asksNow(), a = all.find((x) => x.id === id) ?? null;
  if (a) setShared(PLACE_ASK, all.filter((x) => x.id !== id));
  return a;
}

// Put an agent in a space from a copy of the Agents panel (owner). The Agents window (owner.handOff) hands it to the
// tab-bar button, and runs it itself only when no button took it within ASK_WAIT (a layout without the button);
// the panel in the layout and the button run it themselves. -> false when another action holds the lock (said so)
export function requestPlace(agent, space, tool, cx, label = "放到 space", owner = {}, task = null) {
  if (!owner.handOff) return placeAgent(agent, space, tool, cx, label, owner, task);
  if (busyNow()) { sayer(agent, space?.name || "這個 space", label)(false, "另一個 kit 動作還在跑，等它跑完再試一次。"); return false; }
  const ask = { id: `${Date.now()}-${Math.random()}`, agent, space: plainSpace(space), tool, label, at: Date.now(), ...(task ? { task } : {}) };
  setShared(PLACE_ASK, [...asksNow(), ask]);
  (owner.asks ??= new Set()).add(ask.id);
  cx.timer.after(ASK_WAIT, (cx) => {
    owner.asks?.delete(ask.id);
    const mine = takeAsk(ask.id);
    if (mine) placeAgent(mine.agent, mine.space, mine.tool, cx, mine.label, owner, mine.task ?? null);
  });
  return true;
}
// The tab-bar button (owner): start the places the Agents window handed over, one each time (the lock: one at a time)
export function takeAsks(owner, cx) {
  const list = arrOf(shared(PLACE_ASK)), all = asksNow(list);   // read once (kit mod 1.118: it was twice every 400 ms)
  if (all.length !== list.length) setShared(PLACE_ASK, all);   // drop old ones
  if (!all.length || busyNow()) return;
  const a = takeAsk(all[0].id);
  if (a) placeAgent(a.agent, a.space, a.tool, cx, a.label, owner, a.task ?? null);
}
// owner closes: its unfinished work is cancelled and never ends, so the lock is given back here, and the asks no button
// took are taken back; either way the tab wasn't opened, and people are told
export function placeClosed(owner) {
  const going = owner.placeRun, left = [...(owner.asks ?? [])].map(takeAsk).filter(Boolean);
  owner.asks?.clear();
  if (going) {
    giveBusy(owner.mine);
    owner.mine = null;
    owner.placeRun = null;
  }
  const what = going ?? (left[0] ? { agent: left[0].agent, where: left[0].space.name || "這個 space", label: left[0].label } : null);
  if (what) sayer(what.agent, what.where, what.label)(false, CLOSED_TEXT);
}

// The drops of this mod's drags (an agent card onto a space). One waiting loop per copy that runs it (the Agents panel
// and its tab-bar button: whichever waits gets the drop); the work is started, never awaited inside the loop. A closed
// copy's wait is cancelled, which ends its loop.
export function dropLoop(owner, cx) {
  if (!canDrag() || owner.dropping) return;
  owner.dropping = true;
  cx.spawn(async (cx) => {
    try {
      for (;;) {
        const d = await host.nextDrop();
        const p = readPayload(d?.payload);
        // d.index: where among the space's tabs it was dropped (a newer Herdr; 1 = first), carried as space.at
        if (p && d?.space?.id) requestPlace(p.agent, { ...d.space, at: d.index ?? null }, p.tool, cx, "拖到 space", owner);
        cx.notify();
      }
    } catch { /* this copy closed */ } finally { owner.dropping = false; }
  });
}

// ---------- kit 0.17 (api 1.22): a tab's own copy (kit open --tab) goes with its tab ----------
// Herdr tells no mod that a terminal closed, so every pane header's tick (1.5 s) compares each machine's terminals with
// its last look (this computer always; another machine only while its layout is ready: one away has no terminals).
// One gone TAB_AGAIN or longer: kit tab rm <its id> there, once kit tab list says its tool no longer runs (looked at
// every TAB_AGAIN; a terminal that only seemed gone, back meanwhile, keeps its copy, and one whose tool still runs
// after TAB_WAIT is left to the next start's keep). Once per machine per load of the mod (Herdr started): kit tab keep <its terminals>, for the tabs closed
// while Herdr wasn't running (kit keeps those named and those whose tool runs). Module state: one per version.
const TAB_AGAIN = 5000, TAB_WAIT = 60000;
const SEEN = new Map(), GONE = new Map(), KEPT = new Set(), TAB_NEXT = new Map();   // machine ("" this computer) -> …
export function tabTick(cx, now = Date.now()) {
  let terms = [], ms = [];
  try { terms = terminals() ?? []; ms = machines?.() ?? []; } catch { return; }
  const there = [null, ...ms.filter((m) => m?.name && m.layout === "ready").map((m) => m.name)];
  for (const m of there) {
    const k = m ?? "";
    if (!apiAtLeast(m, TAB_API)) continue;   // an older kit there, or not known yet
    const ids = new Set(terms.map((x) => String(x?.address ?? "")).filter((a) => a && (a.includes("/") ? a.split("/")[0] : "") === k).map((a) => a.split("/").pop()));
    const was = SEEN.get(k), gone = GONE.get(k) ?? new Map();
    SEEN.set(k, ids); GONE.set(k, gone);
    for (const id of was ?? []) if (!ids.has(id) && !gone.has(id)) gone.set(id, now);
    for (const id of [...gone.keys()]) if (ids.has(id)) gone.delete(id);   // back: it only seemed gone
    if ((TAB_NEXT.get(k) ?? 0) > now) continue;
    if (!KEPT.has(k) && ids.size) {
      KEPT.add(k); TAB_NEXT.set(k, now + TAB_AGAIN);
      cx.spawn(async () => { await kit(["tab", "keep", ...ids], 30000, m).catch(() => null); });
    } else if ([...gone.values()].some((since) => now - since >= TAB_AGAIN)) {
      TAB_NEXT.set(k, now + TAB_AGAIN);
      cx.spawn(async () => {
        const got = await tabList(m).catch(() => null);
        if (!got) return;
        const have = new Map(got.tabs.map((x) => [x.tab, x])), rm = [];
        for (const [id, since] of gone) {
          if (now - since < TAB_AGAIN) continue;
          const x = have.get(id);
          if (!x || !x.live) { if (x) rm.push(id); gone.delete(id); } else if (Date.now() - since > TAB_WAIT) gone.delete(id);
        }
        if (rm.length) await kit(["tab", "rm", ...rm], 30000, m).catch(() => null);
      });
    }
  }
}
