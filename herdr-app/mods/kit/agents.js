// Roles "agents" and "agents-toggle" of the kit mod (see main.js): the agents kit's sources define
// (agents/<name>.md: which rules, skills and MCP it gets, which tools, its prompt). See them, change what each one
// uses, open one in a new tab.
//   agents          the panel ("kit-agents-panel" beside the work area, hidden until its button is pressed; or a window)
//   agents-toggle   the tab-bar button next to Kit's that shows or hides it
// Beside the repository panel (role "repo"), not inside it. This computer only: the sources are the same on every
// machine, kit push sends the change and kit sync brings it everywhere.
// Shared state (keys in common.js): AGENTS_DATA is kit agents --json (AGENTS_LOAD its load); AGENTS_MSG is kit's words
// after an action; the one-action-at-a-time lock (BUSY) is the whole mod's. A change here marks the repository's data out of date,
// so the panel reads it again. Everything goes through kit:
//   kit agents --json                              every agent and what it uses, what there is to add
//   kit agent <name> add|rm rule|skill|mcp <item>  change an agent (its file in the source)
//   kit new agent <name> [--to <source>]           ＋ 新增 agent: a new one, then its file opens here to write
//   kit agent <name> delete                        刪除 (kit 0.21.0, api 1.26): its file out of its source
//   kit run <name> --tool claude|codex|omp         open it (in a new tab); kit 0.17.0 (api 1.22) here: kit open <tool>
//                                                  --agent <name> --tab-env HC_TERMINAL_ID instead (the tab its own copy)
//   kit open <tool> --agent <name> --tab-env HC_TERMINAL_ID   on the space's machine, in a new tab in its folder
//                                                  (place.js; kit 0.17.0 there): its card dragged onto a space (a newer
//                                                  Herdr), or 放到 space… (only an older Herdr, which can't drag)
// Each agent has a logo (bots.js): a cute animal-robot head, `bot: <animal>` or `bot: <animal> <color>` in its file's
// frontmatter (written here, not by kit; kit keeps the line and kit push sends it), or one its name picks. In the list
// a still picture; in its page drawn live (it says hello).
// kit mod 1.135 (#427, 站長: 關係「根本沒用」, 辦公室 shows who does what, the tasks and who waits for you): one page, no
// 關係 tab. The Agents button's timers still keep the event log, what agents said, who waits (Herdr's own Agents list,
// 辦公室) and the machines' pending; 辦公室 (office.js, an Agents) still opens, reads and says on task cards here.
import { div } from "gpui-kit";
import { v_flex, h_flex, Editor, InputState, Input } from "gpui-base";
import { run, readTextFile, writeTextFile, closeOverlay, openOverlay, props, spaces, focused, terminals as hostTerminals, hc } from "herdr";
import { AGENTS_DATA, NOTE, CELL_LINES, AGENTS_SHOW, AGENTS_LOAD, AGENTS_MSG, NODES, fs, stop, isWindows, shortDir, spin, waiting, find, textBlock, copyOnRight, mono, btn, busyNow, dropStaleBusy, giveBusy, markRepoStale, kit, kitJson, localKit, apiState, apiKnown, checkApi, apiCard, messageBox, problemCard, newEditor, localGet, localSet, kitAction, loadNewest, loadingNow, DATA, loadChanges, versionLabel, changesOpen, changesBox, apiAtLeast, tabList, ROLES_READ, signAnswer, sendWord, SIGN_WAIT, readShared, writeShared, markAnswered, unmarkAnswered, askKey, takeAnswer, signedAnswer, giveAnswer, setFailed, clean, held, once, heldShared as shared, heldSetShared as setShared, theme, layout, watchCards, agents } from "./common.js";
import { ANIMALS, COLORS } from "./bot-models.js";
import { readBot, parseBot, withBot, pickBot, botIcon, botStatus, botProblem, LiveBot } from "./bots.js";
import { canDrag, draggable, dropLoop, requestPlace, takeAsks, placeClosed, liveNow, openArgv } from "./place.js";
import { LONG_WAIT } from "./graph.js";
import { accountCells, whenText, ago } from "./context.js";
import { whoName, roleAt, strange } from "./names.js";
import { forgetLog, notesByAddr } from "./events.js";
import { SAID, BG, saidTick, saidNow, asks } from "./said.js";
import { loadMachines, machinesDue, machinesData, pendingRows, pendingDue, refreshPending } from "./machines.js";
import { showTask, sayTask, refreshWho, loadShots } from "./tasks.js";
// kit mod 1.118: read once per tick or draw (common.js held)
const terminals = () => once("terminals", hostTerminals);

const PANEL = NODES.agents;
const BORN = Date.now();
const WHO_TTL = 120000;   // how long a pending's agent (found by its pid) is kept
const SHORT = 120000, STALE = 50000, ROLES_AGE = 3600000;
const KINDS = [["rule", "rules", "規則"], ["skill", "skills", "技能"], ["mcp", "mcp", "MCP"], ["plugin", "plugins", "外掛"]];
const TOOL_NAMES = { claude: "Claude", codex: "Codex", omp: "omp" };
const GIT = { new: "新的，還沒送出", changed: "改過" };

// kit agents --json, and each agent's logo from its file (bot, null: none named there)
const AGENTS_WAIT = 120000;   // a computer just started answers in over a minute (#1256: 60 s ran out)
async function askAgents() {
  const { data, error } = kitJson(await kit(["agents", "--json"], AGENTS_WAIT), "kit agents --json");
  if (error) return { error: error.message, code: error.code, at: Date.now() };
  const agents = await Promise.all((data.agents ?? []).map(async (a) => ({ ...a, bot: readBot(await readTextFile(a.path).catch(() => null)) })));
  if (apiAtLeast(null, 22)) await tabList(null).catch(() => null);   // kit 0.17: the tabs each agent runs in here, for the cards' drag (place.js)
  return { ...data, agents, at: Date.now() };
}
// not read yet on this computer (or it failed: again after a minute), or an hour old
// (failed with a good list in hand: that one kept, tried again in a minute). The one way to read it (kit mod 1.272,
// #1256: the panel's own, as Herdr opened again, put the error in its place: every cell under no channel, by its code)
const loadAgents = async () => {
  const d = await askAgents().catch((e) => ({ error: `讀不到：${e?.message ?? e}`, at: Date.now() })), old = readShared(AGENTS_DATA);
  if (!d.agents && old?.agents) return { ...old, at: Date.now() - ROLES_AGE + 60000, failed: { at: d.at, got: old.failed?.got ?? old.at, error: d.error } };
  const away = await awayRoles(d.agents, old?.away).catch(() => []);
  return away.length ? { ...d, away } : d;
};
// #1280 (jay 12/27, twice in a day: a cell of a role just made, under 沒在頻道的格 with no logo): this computer has a new role
// only once its sources are updated. The machine the channels are kept on is asked for the ones lacking: title, channels; the
// logo from the cell's own tab icon (herdr.icon: <animal>[-<color>].icon.svg). Not answered: as read before
async function awayRoles(defs, was) {
  const lacks = new Set((agents() ?? []).map((a) => roleAt(a.address)).filter((r) => strange(r, defs)));
  const host = lacks.size ? (machinesData()?.rows ?? []).find((r) => Array.isArray(r.channels) && r.channels.length)?.machine : null;
  if (!host) return [];
  const { data } = kitJson(await kit(["agents", "--json"], SHORT, host), "kit agents --json");
  if (!data) return (was ?? []).filter((x) => lacks.has(x.name));
  const logo = (role) => {
    const icon = (terminals() ?? []).find((x) => roleAt(x.address) === role && x.labels?.["herdr.icon"])?.labels["herdr.icon"];
    const m = /([a-z]+)(?:-([a-z]+))?\.icon\.svg$/.exec(String(icon ?? ""));
    return m ? parseBot([m[1], m[2]].filter(Boolean).join(" ")) : null;
  };
  return (data.agents ?? []).filter((a) => lacks.has(a?.name)).map((a) => ({ name: a.name, title: a.title, channels: a.channels, bot: logo(a.name) }));
}
// #1184 (jay 12/25: teacher-music under 沒在頻道的格): or a cell runs a role the list doesn't have: at once, then not again
// for that role for 10 minutes (its file isn't on this computer yet)
const ASKED = new Map();   // role -> when the list was read again for it
// one under way; one started before this Herdr was (it closed meanwhile) never answers: not waited for
const loadingAgents = () => (shared(AGENTS_LOAD)?.at ?? 0) >= BORN && loadingNow(AGENTS_LOAD, AGENTS_WAIT + 10000);
const rolesDue = () => {
  if (!apiState(null)?.ok || loadingAgents()) return false;
  const d = readShared(AGENTS_DATA), now = Date.now();
  const lacks = [...new Set((agents() ?? []).map((a) => roleAt(a.address)))].filter((r) => strange(r, d?.agents) && now - (ASKED.get(r) ?? 0) > 600000);
  if (lacks.length) { for (const r of lacks) ASKED.set(r, now); return true; }
  return Date.now() - (d?.at ?? 0) > (d?.agents ? ROLES_AGE : 60000);
};
// its logo: the one its file names, else the one its name picks
const botOf = (a) => a.bot ?? pickBot(a.name);

// 等站長同意's agent: kit pending add keeps the agent's pid; the terminal on that machine whose program (Herdr's
// foreground pid, else its own) is that pid. hc get on that machine's agents, the same folder first; each answer kept
// WHO_TTL in shared WHO ("host|pid" -> { address, at }; none found too: asked again then)
export const WHO = "kit.who.v1";
export const AGENTS_SIG = "kit.agents.sig";   // every agent's status and focus, set when it changes (every mod re-renders)
let whoBusy = false;
export const whoOf = (p, known = shared(WHO)) => (p?.pid || p?.up?.length ? (known ?? {})[`${p.host ?? ""}|${p.pid ?? p.up[0]}`]?.address || null : null);
function whoTick(cx) {
  if (whoBusy) return;
  const known = shared(WHO) ?? {};
  const want = pendingRows(machinesData()?.rows).filter((p) => p.kind === "owner" && (p.pid || p.up?.length))
    .filter((p) => { const w = known[`${p.host ?? ""}|${p.pid ?? p.up[0]}`]; return !w || Date.now() - w.at > WHO_TTL; });
  if (!want.length) return;
  whoBusy = true;
  cx.spawn(async (cx) => {
    try {
      const ags = agents(), terms = new Map((terminals() ?? []).map((r) => [r?.address, r]));
      const got = {};
      for (const p of want) {
        const k = `${p.host ?? ""}|${p.pid ?? p.up[0]}`;
        const on = ags.filter((x) => (String(x.address).includes("/") ? String(x.address).split("/")[0] : null) === (p.host ?? null));
        const cwd = (x) => String(terms.get(x.address)?.foreground?.cwd || terms.get(x.address)?.cwd || "");
        on.sort((x, y) => (cwd(y) === p.dir) - (cwd(x) === p.dir));
        let found = "";
        for (const x of on) {
          const r = await hc(["get", x.address, "--json"]).catch(() => null);
          let j = {};
          try { j = JSON.parse(r?.stdout ?? "{}"); } catch {}
          // its process, or (kit api 1.8) the terminal's own process above it: an agent run with sudo (root's service) too
          const tp = Number(j.foreground?.pid), sp = Number(j.pid);
          if ((p.pid && (tp === p.pid || sp === p.pid)) || (p.up ?? []).some((u) => u === tp || u === sp)) { found = x.address; break; }
        }
        got[k] = { address: found, at: Date.now() };
      }
      setShared(WHO, { ...(shared(WHO) ?? {}), ...got });
    } finally { whoBusy = false; cx.notify(); }
  });
}
// For Herdr's own Agents list (app patch 0010): shared "agents.waiting" (address -> { since, hot, why }): an agent waiting
// for the owner's OK (kit pending add, its agent found above), one done that asks you, and one waiting for you
// LONG_WAIT or more (hot: red). why: what it waits for, in one line (the pending's text, the line that asks; agent-page
// shows it under 等你).
// Written only when it changes.
// An agent done whose last words ask you something (said: the reply hook's lines; bg: its own work still running,
// then it isn't asking yet) waits for you too, orange first.
const oneLine = (t) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
export function waitingNow(pending, terms, now = Date.now(), said = {}, bg = {}) {
  const out = {};
  for (const r of terms ?? []) {
    const st = typeof r?.status === "object" ? r.status?.state ?? r.status?.status : r?.status;
    const since = Number(r?.status_ms) || 0;
    if (st === "blocked" && since && now - since >= LONG_WAIT) out[r.address] = { since, hot: true, why: "在等你允許或回答它（畫面上的提問）" };
    if (st === "done" && !(bg?.[r.address]?.at >= since && (bg[r.address].jobs ?? []).length)) {
      const msg = String((r?.report ?? (typeof r?.status === "object" ? r.status : null))?.msg ?? "");
      const line = saidNow(said, r.address, since) || msg;
      if (asks(line)) out[r.address] = { since, hot: Boolean(since) && now - since >= LONG_WAIT, why: oneLine(line) };
    }
    // looked at (Herdr: idle) without an answer: the reply hook's line, written at its last stop
    const e = said?.[r.address];
    if (st === "idle" && e?.text && asks(e.text)) out[r.address] = { since: e.at || since, hot: Boolean(e.at || since) && now - (e.at || since) >= LONG_WAIT, why: oneLine(e.text) };
  }
  for (const p of pending ?? []) {
    if (p.kind !== "owner" || !p.who) continue;
    const since = p.since ?? 0, hot = Boolean(since) && now - since >= LONG_WAIT;
    out[p.who] = { since, hot: hot || Boolean(out[p.who]?.hot), why: oneLine(p.what) || out[p.who]?.why || "" };
  }
  return out;
}
function publishWaiting() {
  const known = shared(WHO);   // once, not once a question (kit mod 1.113: 21 copies of it every 5 s)
  const pending = pendingRows(machinesData()?.rows).map((p) => ({ ...p, who: whoOf(p, known) }));
  const next = waitingNow(pending, terminals(), Date.now(), shared(SAID) ?? {}, shared(BG) ?? {});
  const was = shared("agents.waiting") ?? {};
  const key = (m) => JSON.stringify(Object.keys(m).sort().map((k) => [k, Boolean(m[k].hot), m[k].why ?? ""]));
  if (key(next) !== key(was)) setShared("agents.waiting", next);
  const lines = cellLines(agents(), machinesData()?.rows, next, notesByAddr(shared(NOTE)));
  if (JSON.stringify(lines) !== JSON.stringify(shared(CELL_LINES) ?? {})) setShared(CELL_LINES, lines);
}
// (#839 站長:「我怎麼知道你在等什麼」) address -> { k, text }: one line for each agent's header. At work: do (its note), with
// you: true when a question of its waits too. Stopped: you, wait or todo (kit status's cells), else none. No kit with
// cells (api 1.75) read: only you and do. waiting: waitingNow's; notes: address -> its note's first line
export function cellLines(list, rows, waiting = {}, notes = {}) {
  const ok = (rows ?? []).filter((r) => r?.state === "ok" && !r.reported), remote = ok.map((r) => r.machine).filter(Boolean);
  const own = ok.find((r) => r.here), cells = own?.cells ?? null, at = {}, out = {};
  // kit writes this computer's cells with its own machine name (mac/t6), Herdr without one
  for (const c of cells ?? []) { const i = c.cell.indexOf("/"); at[i > 0 && !remote.includes(c.cell.slice(0, i)) ? c.cell.slice(i + 1) : c.cell] = c; }
  for (const a of list ?? []) {
    const c = at[a.address], w = waiting[a.address], you = c?.kind === "you" ? c.text.replace(/^等你回答：/, "") : w ? w.why : null;
    if (a.status === "working") out[a.address] = { k: "do", text: `在做：${notes[a.address] ?? (c?.kind === "todo" ? c.text.replace(/^還沒做：/, "") : "（沒寫進度）")}`, ...(you ? { you: true } : {}) };
    else if (you) out[a.address] = { k: "you", text: `等你：${you}` };
    else if (c) out[a.address] = { k: c.kind, text: c.kind === "todo" ? `停著，${c.text}` : `${c.text}${c.eta ? `（預計 ${hhmm(c.eta)}）` : ""}` };
    else if (cells) out[a.address] = { k: "none", text: "沒在等，也沒有要做的事" };
  }
  return out;
}
const hhmm = (at) => { const d = new Date(at), two = (n) => String(n).padStart(2, "0"); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

// the owner's answer (等你同意's buttons here, in 辦公室 and on a pane's header): kit records it and sends it to the agent
// that asked, on the machine it waits on; kit's words in AGENTS_MSG. kit mod 1.103 (#251): no kit.busy (a kit sync
// running doesn't grey or hold the answers), one answer in flight per question (common.js takeAnswer: its buttons grey,
// the pressed one says 送出中…, a double click sends once). Once kit took it the question goes from every list
// (markAnswered, kit mod 1.100), before the read after it; not taken: it stays, its buttons back, kit's words in red.
// One kit checks (#198, kit 64fb953) stays where it is either way (not passed: kit says why and the row shows ✗)
const gotIt = (p, text, until = null) => { if (!p.check) markAnswered(p, text, until); };
// kit mod 1.113 (站長: 按下去畫面頓很久): a plain answer leaves the lists at the press, not once kit is done (0.2 s here,
// seconds on another machine); kit didn't take it: back in the lists, kit's words in red. A fingerprint's or a kit
// check's waits for kit as before
const early = (p) => !p.check && !p.sign;
// start: the message shown at once (請按指紋…), else the last one cleared
function answering(p, text, ttl, cx, work, start = null) {
  const mine = takeAnswer(p, text, ttl, Boolean(p.sign));
  if (!mine) return;
  if (early(p)) markAnswered(p, text);
  setFailed(p, null);   // kit mod 1.114: pressed again, its red line goes
  setShared(AGENTS_MSG, start); cx.notify();
  cx.spawn(async (cx) => {
    let ok = false;
    try { ok = (await work(mine, cx)) !== false; }
    catch (e) { setShared(AGENTS_MSG, { ok: false, label: "回答", text: `沒送出：${e?.message ?? e}`, at: Date.now() }); }
    // kit mod 1.114: not taken: kit's words on that question (red, with 重試), not only at the top
    finally { if (!ok && early(p)) unmarkAnswered(askKey(p)); if (!ok) setFailed(p, { text, why: shared(AGENTS_MSG)?.text ?? "" }); giveAnswer(p, mine); refreshPending(cx); cx.notify(); }
  });
}
export function answerPending(_owner, p, text, cx) {
  if (p.sign)   // kit api 1.35: a fingerprint here first (signAnswer), nothing sent without it
    return answering(p, text, 2 * 60000 + SIGN_WAIT, cx, async (mine, cx) => {
      // kit mod 1.121 (#379): pressed, the button says 請按指紋…; signed, 送出中… while kit there takes it
      const r = await signAnswer(p, text, p.host ?? null, () => { signedAnswer(p, mine); setShared(AGENTS_MSG, { ok: true, plain: true, label: "回答", text: "按過指紋，送出中…", at: Date.now() }); cx.notify(); });
      if (r.ok) gotIt(p, text);
      setShared(AGENTS_MSG, { ...r, plain: true, label: "回答", at: Date.now() });
    }, { ok: true, plain: true, label: "回答", text: "請按指紋…", at: Date.now() });
  if (p.from) return answerFrom(p, text, cx);
  answering(p, text, 120000, cx, async () => {
    const r = await kit(["pending", "answer", p.id, "--json", "--", text], 120000, p.host ?? null);
    if (r.code === 0) gotIt(p, text);
    setShared(AGENTS_MSG, r.code === 0 ? { ok: true, plain: true, label: "回答", text: [`已回答：${text}`, clean(r.err ?? "")].filter(Boolean).join("\n"), at: Date.now() }
      : { ok: false, label: "回答", text: clean([r.out, r.err].filter(Boolean).join("\n")) || `失敗（${r.code}）`, at: Date.now() });
    return r.code === 0;
  });
}
// kit api 1.46: said as the desktop's answer, and taken back (收回) until kit's undo time: ANSWERED keeps that time
function answerFrom(p, text, cx) {
  answering(p, text, 120000, cx, async () => {
    const j = kitJson(await kit(["pending", "answer", p.id, "--from", "desktop", "--json", "--", text], 120000, p.host ?? null), "kit pending answer");
    const until = Number.isFinite(j.data?.undo) && j.data.undo > Date.now() ? j.data.undo : null;
    if (!j.error) gotIt(p, text, until);   // 收回 kept with the answer (ANSWERED), not the message: a second answer doesn't take it
    // not_found: kit's words tell you to type kit pending; jay only needs to know the question is gone
    setShared(AGENTS_MSG, j.error ? { ok: false, label: "回答", text: j.error.code === "not_found" ? "那一題已經不在了（可能已經答過或收掉）" : j.error.message, at: Date.now() }
      : { ok: true, plain: true, label: "回答", text: `已回答：${text}`, at: Date.now() });
    return !j.error || j.error.code === "not_found";   // not there any more: not put back either
  });
}
// 收回 (kit pending undo, kit api 1.46): the answer back, the question waiting again
// kit mod 1.105 (#253): no kit.busy (a kit sync running doesn't hold it), the question's own marker as 1.103's answers
export function undoAnswer(_owner, u, cx) {
  const mine = takeAnswer(u, "收回", 60000);
  if (!mine) return;
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      const j = kitJson(await kit(["pending", "undo", u.id, "--from", "desktop", "--json"], 60000, u.host), "kit pending undo");
      if (!j.error) unmarkAnswered(askKey(u));   // waiting again: back in the lists
      setShared(AGENTS_MSG, j.error ? { ok: false, label: "收回", text: j.error.message, at: Date.now() }
        : { ok: true, plain: true, label: "收回", text: `收回了「${u.text}」，這題又在等你`, at: Date.now() });
    } finally { giveAnswer(u, mine); refreshPending(cx); cx.notify(); }
  });
}

// kit mod 1.113: each card's last kit task show ("<row>#<id>" -> what showTask gave), the newest 40, for every copy
export const CARDS_READ = new Map();
// what is typed for a role's new name as kit's name: lower case, spaces and _ as - (「herdr-kit Architecture」 is
// herdr-kit-architecture), no - at either end; anything else left in it is refused (kit mod 1.147)
export const roleName = (x) => String(x ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
// #615 (kit recommend list --json): the tools the tool scout found for a role, kept where the cards are; each written by
// another cell, so drawn as plain words, the address only https. -> [{ id, status, role, url, name, src, saves, license,
// updated, task, by, time }] (new first, then taken, the newest first; set aside ones left out); not a list: null
export function foundOf(j) {
  if (!Array.isArray(j?.recommend)) return null;
  const s = (x, n) => (typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n) : "");
  return j.recommend.slice(0, 200).filter((r) => r && Number.isInteger(r.id) && r.id > 0 && ["new", "take"].includes(r.status)
    && /^https:\/\/[^\s]{1,400}$/.test(r.url ?? "") && s(r.saves, 300)).map((r) => {
    const u = r.url.replace(/^https:\/\//, "").replace(/[?#].*$/, "").replace(/\/+$/, ""), gh = u.match(/^github\.com\/([^/]+)\/([^/]+)/);
    return { id: r.id, status: r.status, url: r.url, role: /^[A-Za-z0-9._-]{1,64}$/.test(r.role ?? "") ? r.role : "",
      name: gh ? gh[2].replace(/\.git$/, "") : u.split("/").pop() || u, src: gh ? `${gh[1]}/${gh[2].replace(/\.git$/, "")}` : u.split("/")[0],
      saves: s(r.saves, 300), license: s(r.license, 40), updated: s(r.updated, 40), task: /^\d{1,9}$/.test(r.task ?? "") ? r.task : "",
      by: s(r.by, 64), time: Number.isFinite(Number(r.time)) ? Number(r.time) : 0 };
  }).sort((a, b) => (a.status !== b.status ? (a.status === "new" ? -1 : 1) : b.time - a.time));
}

export class Agents {
  constructor(role) { this.role = role; }

  init(_p, cx) {
    // the Agents window (an overlay, closed whenever people like) hands its places to the tab-bar button, which
    // starts them: closing the window then doesn't cancel one (place.js)
    this.handOff = this.role === "agents" && Boolean(props()?.overlay);
    // an agent card dropped on a space (newer Herdr): the panel and its button both wait for drops, so one is waiting
    // while the panel is shown (place.js)
    dropLoop(this, cx);
    if (this.role === "agents-toggle") {   // the button only reads what the panel loaded, and runs the window's places
      // kit mod 1.118 (#273: this button was Kit's largest cost, 26 host calls a second): three timers, not five, each
      // inside held, so a tick reads Herdr's agents and terminals lists (and a shared key) once, not 2–4 times
      let sig = "";
      // kit mod 1.130 (#273: still 20 calls a second): Herdr draws this button again when what it read changes (Herdr's
      // agents list, which this tick reads) and after any shared write (a place asked: PLACE_ASK), so the tick looks only
      // after a draw, and every 2 s anyway: what you see as soon as before, Herdr asked about half as often
      this.drawn = true; this.looked = 0;
      cx.timer.every(400, (cx) => held(() => {
        const now = Date.now();
        if (!this.drawn && now - this.looked < 2000) return;
        this.drawn = false; this.looked = now;
        try { takeAsks(this, cx); } catch {}
        // an agent's status or focus changed (you looked at one, it stopped, it started): Herdr doesn't re-render mods
        // for that, so 辦公室 and Herdr's Agents list (agents.waiting: 5 s) lagged behind what you just did. Seen here
        // within 400 ms: a shared key every mod re-renders on, and the list's key at once.
        try {
          const now = (agents() ?? []).map((a) => `${a.address}:${a.status}:${a.focused ? 1 : 0}`).join("|");
          if (now === sig) return;
          sig = now; setShared(AGENTS_SIG, now); publishWaiting();
        } catch {}
      }));
      // background work of done agents for Herdr's Agents list (agents.busy), and what they said, while Herdr runs
      try { forgetLog(); } catch {}   // kit mod 1.198 (#766): the event log nobody read, cleared once
      cx.timer.every(2000, (cx) => held(() => {
        try { saidTick(agents(), terminals(), cx); } catch {}
      }));
      // who waits for the owner's OK, for Herdr's own Agents list too (agents.waiting): kit status every 10 minutes, its pending every 15 s (this computer's every 5 s)
      cx.timer.every(5000, (cx) => held(() => {
        // 1.214 (jay 12/23, a new computer: the left column's channels were not the other's): which channel a role is in comes
        // from kit agents --json, read until now only by an opened Agents panel
        try { if (rolesDue()) cx.spawn(async (cx) => { await loadNewest(AGENTS_LOAD, AGENTS_DATA, loadAgents); cx.notify(); }); } catch {}
        try { if (machinesDue()) loadMachines(cx); else { const w = pendingDue(); if (w) refreshPending(cx, w); } whoTick(cx); publishWaiting(); } catch {}
      }));
      return;
    }
    loadChanges(cx);
    this.open = localGet("kit.agents.open") || null;   // the agent shown in detail (its name), kept for a reload or restart
    this.placing = null;   // the agent whose 放到 space… list of spaces is open (its name)
    this.adding = {};      // kind -> the "加上…" list is unfolded
    this.edit = null;      // { path, orig, dirty, err } while its file is open; this.code is the editor
    this.tool = localGet("kit.agents.tool") || "claude";
    this.mine = null;      // the id of the action this window started in kit.busy (shared with Kit: one kit action at a time)
    dropStaleBusy();
    // first whether kit is new enough (kit api), then kit agents --json; again when it is older than STALE
    const stale = () => !this.data || Date.now() - (this.data.failed?.at ?? this.data.at ?? 0) > STALE;
    const tick = (cx) => {
      refreshWho();   // kit mod 1.110: who is who by Herdr's names now (a tab renamed: the next tick)
      // kit mod 1.113: a page of 辦公室 (office.js) draws none of the agents' list: the Agents button's timers keep the
      // log, what they said and who waits (each copy did it again, every 2 s, hidden ones too), and it redraws itself
      if (this.office) { if (!apiKnown(null)) checkApi(null, cx); return; }
      const a = apiKnown(null);
      if (!a) return checkApi(null, cx);
      if (a.ok && (this.first || stale()) && !this.busy && !this.loading) this.refresh(cx);
    };
    this.first = true;     // loads once when it opens, whatever is in AGENTS_DATA
    this.loadFound(cx);
    cx.timer.every(60000, (cx) => { if (!this.office) this.loadFound(cx); });   // #615: what the scout found since
    tick(cx);
    cx.timer.every(2000, tick);
    // the open task card read again every 5 s (others answer on it while it shows); not while a read is under way
    // 1.174 (#633): a card of this computer is read when its file changes; the 5 s tick only every 60 s then (a change missed)
    const open = () => (this.taskOpen && this.taskOpenTask?.key === this.taskOpen && !this.taskReading ? this.taskOpenTask : null);
    // (a change while a read is under way: read once more after it)
    this.cardWatch = watchCards(cx, (ids, cx) => {
      const x = this.taskOpen && this.taskOpenTask?.key === this.taskOpen ? this.taskOpenTask : null;
      if (!x || x.host || (ids && !ids.includes(x.id))) return;
      if (this.taskReading) this.taskAgain = true; else this.loadTask(x, cx);
    });
    cx.timer.every(5000, (cx) => { const x = open(); if (x && (x.host || !this.cardWatch.live(x.id) || Date.now() - (this.taskLoadedAt ?? 0) >= 60000)) this.loadTask(x, cx); });
  }

  async close(_cx) {
    placeClosed(this);   // a place it was running, or one no button took yet: the lock back, and people told
    giveBusy(this.mine);
    this.code?.release();
    this.code = null;
    this.live?.release();
    this.live = null;
  }

  get data() { return readShared(AGENTS_DATA) ?? null; }   // kit mod 1.115: copied out of Herdr only when it changed (its #rev), not every draw of the button
  get busy() { return busyNow(); }
  get loading() { return loadingAgents(); }

  refresh(cx) {
    if (apiState(null)?.ok === false) return checkApi(null, cx, true);   // ⟳ while kit can't be used: ask kit api again
    this.first = false;
    cx.spawn(async (cx) => { await loadNewest(AGENTS_LOAD, AGENTS_DATA, loadAgents); this.liveBot(); cx.notify(); });
    this.loadFound(cx);
  }
  // the agent page's logo, drawn live: one view, made on the first agent opened (cx: an event's), told when the agent
  // shown or its logo changes
  liveBot(cx = null) {
    const a = this.open && (this.data?.agents ?? []).find((x) => x.name === this.open);
    if (!a) return;
    const p = { ...botOf(a), size: 84 };
    if (this.live) this.live.set_props(p);
    else if (cx) this.live = cx.new(LiveBot, p);
  }
  // an agent file changed: this list and the repository's (改過 / 送出) are out of date
  changed(cx) {
    markRepoStale();
    this.refresh(cx);
  }

  // kit agent <name> add|rm ...: one at a time, kit's own words shown above
  act(label, args, cx) { kitAction(this, cx, { label, args, msg: AGENTS_MSG, ttl: SHORT, after: (cx) => this.changed(cx) }); }

  // where kit run starts: kit here is this computer's, so a space on this computer (the shown one if it is,
  // else the first), in the folder of the pane you were in when that is on this computer too
  place() {
    const f = focused(), all = spaces() ?? [];
    const local = all.filter((s) => !s.machine);
    const sp = local.find((s) => s.id === f?.space) ?? local.find((s) => s.active) ?? local[0] ?? null;
    const folder = sp && f?.space === sp.id && f?.cwd ? f.cwd : sp?.folder || null;
    return { ...(sp ? { space: sp.id } : {}), ...(folder ? { folder } : {}) };
  }

  // kit run <agent> in a new tab (kit syncs first, then starts the tool); kit 0.17 (api 1.22): kit open --agent, the tab
  // with its own copy (place.js openArgv)
  openAgent(name, cx) {
    if (this.opening) return;
    const where = this.place();
    if (!where.space) {
      setShared(AGENTS_MSG, { ok: false, label: "開啟", text: "這台電腦沒有開著的 space：先在這台開一個 space，再按開啟。", at: Date.now() });
      cx.notify();
      return;
    }
    this.opening = true;
    cx.spawn(async (cx) => {
      try {
      const argv = [localKit()];
      const tools = this.data?.tools ?? ["claude"];
      const tool = tools.includes(this.tool) ? this.tool : "claude";
      const kitArgs = [...argv, "run", name, "--tool", tool];
      // kit.cmd is a batch file: start it through cmd so the terminal can run it
      const full = apiAtLeast(null, 22) ? openArgv(tool, name, isWindows())
        : isWindows() && /\.(cmd|bat)$/i.test(argv[0]) ? ["cmd.exe", "/d", "/c", ...kitArgs] : kitArgs;
      try {
        await run("tab.new", { name: `${name}（${TOOL_NAMES[tool] ?? tool}）`, argv: full, ...where });
        setShared(AGENTS_MSG, { ok: true, label: "開啟", text: `在新分頁開了 ${name}（${TOOL_NAMES[tool] ?? tool}）`, at: Date.now() });
      } catch (e) {
        setShared(AGENTS_MSG, { ok: false, label: "開啟", text: `開不起來：${e?.message ?? e}`, at: Date.now() });
      }
      } finally { this.opening = false; cx.notify(); }
    });
  }

  // its file (frontmatter + prompt) in an editor, saved only if nobody changed it meanwhile
  async editFile(a, cx) {
    const text = await readTextFile(a.path).catch(() => null);
    if (text === null) { setShared(AGENTS_MSG, { ok: false, label: "打開", text: `讀不到 ${shortDir(a.path)}`, at: Date.now() }); return; }
    this.code?.release();
    this.code = newEditor(text, "md");
    this.edit = { path: a.path, name: a.name, orig: text, dirty: false, err: null };
    this.code.on("change", (_e, cx) => {
      const dirty = this.code.value() !== this.edit?.orig;
      if (this.edit && dirty !== this.edit.dirty) { this.edit.dirty = dirty; cx.notify(); }
    });
  }
  closeFile(cx) { this.code?.release(); this.code = null; this.edit = null; cx.notify(); }
  saveFile(cx) {
    const e = this.edit;
    if (!e?.dirty) return;
    const text = this.code.value();
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(e.path, text, e.orig);
        e.orig = text; e.dirty = false; e.err = null;
        this.changed(cx);
      } catch { e.err = "這個檔案在別的地方被改過了。先複製你改的，按「重新讀取」，再貼回去。"; }
      cx.notify();
    });
  }

  // its logo: `bot:` in its file set to b (null: taken out, its name picks again); shown at once, saved only if
  // nobody changed the file meanwhile
  setBot(a, b, cx) {
    if (this.savingBot) return;
    this.savingBot = true;
    cx.spawn(async (cx) => {
      const fail = (text) => setShared(AGENTS_MSG, { ok: false, label: "Logo", text, at: Date.now() });
      try {
        const text = await readTextFile(a.path);
        const next = text === null ? null : withBot(text, b);
        if (next === null) fail(`${shortDir(a.path)} 讀不到，或開頭沒有 --- 區塊：logo 沒改`);
        else if (next !== text) {
          await writeTextFile(a.path, next, text);
          const d = this.data;
          if (d?.agents) writeShared(AGENTS_DATA, { ...d, agents: d.agents.map((x) => (x.name === a.name ? { ...x, bot: b } : x)) });
          this.liveBot();
          this.changed(cx);
        }
      } catch (e) { fail(`logo 存不進去：${e?.message ?? e}`); }
      finally { this.savingBot = false; cx.notify(); }
    });
  }

  // The tab-bar button: "Agents", with how many agent files are changed and not sent; click shows / hides the panel
  // (no panel in this layout: the Agents window).
  renderToggle() {
    this.drawn = true;   // its 400 ms tick looks again (kit mod 1.130)
    const t = theme(), node = find(layout(), PANEL), on = Boolean(node && !node.hidden);
    const d = this.data, changed = (d?.agents ?? []).filter((a) => a.git === "new" || a.git === "changed").length;
    const bad = Boolean(d?.error) || apiState(null)?.ok === false;   // kit can't be used, or its list failed: open it to see why
    return h_flex().size_full().pr(6).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("toggle-kit-agents").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => { if (node) run("layout.toggle", { id: PANEL }); else openOverlay({ mod: "kit", props: { role: "agents" }, kind: "window", key: "kit-agents", width: 520, height: 640 }); })
        .child("Agents")
        .when(bad, (el) => el.child(div().text_color(t.ansi1).child("!")))
        .when(!bad && changed > 0, (el) => el.child(div().size(6).rounded(3).bg(t.working))));
  }

  render(_cx) {
    if (this.role === "agents-toggle") return this.renderToggle();
    const want = shared(AGENTS_SHOW);   // kit mod 1.127: an agent pressed in 辦公室's left column; not over a file being edited
    if (want?.at > (this.shownAt ?? BORN) && !this.edit) { this.shownAt = want.at; this.open = want.name; this.adding = {}; this.liveBot(); }
    const t = theme(), z = fs(), d = this.data, msg = shared(AGENTS_MSG);
    const root = v_flex().id("kit-agents-root").size_full().bg(t.surface).text_size(z).text_color(t.foreground);
    const a = this.open && (d?.agents ?? []).find((x) => x.name === this.open);
    root.child(this.header(t, z, d, a));
    if (!a && changesOpen()) root.child(changesBox(t, z, "kit-agents-changes").mt(8));
    const api = apiState(null);
    if (api?.kind && !api.ok) return root.child(apiCard(t, z, api, null, "agents"));
    if (msg) root.child(this.message(t, z, msg));
    if (!d) return root.child(div().p(14).child(waiting(t, z, "讀取中…")));
    if (d.error) return root.child(problemCard(t, z, "agents", d.error, d.code));
    if (this.edit) return root.child(this.editor(t, z));
    if (a) return root.child(this.detail(t, z, d, a));
    return root.child(this.list(t, z, d));
  }

  header(t, z, d, a) {
    const busy = this.busy, n = (d?.agents ?? []).length;
    const sub = a ? `${a.source} · ${shortDir(a.path)}` : d && !d.error ? `${n} 個 agent${d.failed ? `，這次沒讀到，先用 ${whenText(d.failed.got)} 的（${d.failed.error}）` : ""}` : "Kit 來源裡定義好的 agent";
    const overlay = props()?.overlay;
    return h_flex().flex_none().px(10).py(8).gap(8).items_center().border_b(1).border_color(t.border)
      .when(Boolean(a) && !this.edit, (el) => el.child(btn(t, z, "back", "← 回去", { small: true, on: (cx) => { this.open = null; localSet("kit.agents.open", ""); this.adding = {}; this.deleting = null; cx.notify(); } })))
      .when(!a, (el) => el.child(div().size(32).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center().font_semibold().text_size(z - 4).child("agent")))
      .child(v_flex().flex_1().min_w(0)
        .child(a ? copyOnRight(div().truncate().font_semibold().child(a.title ? `${a.title}（${a.name}）` : a.name), a.name) : h_flex().gap(6).items_center().min_w(0).child(div().truncate().font_semibold().child("Agents")).child(versionLabel(t, z, "kit-agents-version")))
        .child(a ? copyOnRight(div().truncate().text_size(z - 1.5).text_color(t.muted).child(sub), a.path) : div().truncate().text_size(z - 1.5).text_color(t.muted).child(sub)))
      .when(Boolean(busy), (el) => el.child(h_flex().flex_none().gap(5).items_center().text_size(z - 1.5).text_color(t.muted).child(spin(z - 2, t.muted)).child(`${busy}…`)))
      .child(btn(t, z, "reload", this.loading ? spin(z - 2, t.dim) : "⟳", { small: true, off: Boolean(this.loading), on: (cx) => this.refresh(cx) }))
      .when(Boolean(overlay), (el) => el.child(btn(t, z, "close", "✕", { small: true, on: () => closeOverlay(overlay) })))
      .when(!overlay && Boolean(find(layout(), PANEL)), (el) => el.child(btn(t, z, "hide", "✕", { small: true, on: () => run("layout.hide", { id: PANEL }) })));
  }

  // 辦公室 (office.js) answers its questions and opens, reads and says on its task cards through these
  answer(p, text, cx) { answerPending(this, p, text, cx); }

  // a card opens (its talk read again from its machine), one at a time; what you say goes on it
  toggleTask(x, cx) {
    if (this.taskOpen === x.key) { this.taskOpen = null; cx.notify(); return; }
    this.taskOpen = x.key; this.taskOpenTask = x;
    this.loadTask(x, cx);
  }
  loadTask(x, cx) {
    // kit mod 1.113: a card read before (here or in another copy) shows at once, read again behind it
    if (this.taskShown?.key !== x.key) this.taskShown = CARDS_READ.has(x.key) ? { key: x.key, data: CARDS_READ.get(x.key) } : { key: x.key, loading: true, since: Date.now() };
    const seq = (this.taskSeq = (this.taskSeq ?? 0) + 1);
    this.taskReading = true; this.taskLoadedAt = Date.now();
    cx.spawn(async (cx) => {
      const got = await showTask(x).catch((e) => ({ error: String(e?.message ?? e) }));
      if (seq !== this.taskSeq) return;   // a newer read (the one after you said a line) wins
      this.taskReading = false;
      if (this.taskAgain) { this.taskAgain = false; if (this.taskOpen === x.key) this.loadTask(x, cx); }
      const had = this.taskShown?.key === x.key && this.taskShown.data;
      // a read again that failed keeps what the card showed
      if (!got.error) { CARDS_READ.delete(x.key); CARDS_READ.set(x.key, got); if (CARDS_READ.size > 40) CARDS_READ.delete(CARDS_READ.keys().next().value); }
      // kit mod 1.114 (#234): its screenshots, each fetched once (a card without any asks nothing more); drawn once one came
      if (got.shots?.length) cx.spawn(async (cx) => { if (await loadShots(x, got.shots)) cx.notify(); });
      // the same card as shown (most 5-second reads): not drawn again
      if (had && !got.error && JSON.stringify(had) === JSON.stringify(got)) return;
      if (this.taskOpen === x.key && !(got.error && had)) this.taskShown = got.error ? { key: x.key, error: got.error } : { key: x.key, data: got };
      cx.notify();
    });
    cx.notify();
  }
  // box: the one typed in (辦公室's bar at the bottom while a card is open, kit mod 1.103)
  sayTask(x, cx, box) {
    const text = box.value().trim();
    if (!x) return;
    if (!text) return box.focus();   // as office.js compose
    box.set_value(""); this.sendFail = null;
    const sent = sayTask(x, text).catch((e) => ({ ok: false, kept: false, text: `沒送出：${e?.message ?? e}` }));   // on the card at once (kit mod 1.100)
    cx.spawn(async (cx) => {
      const r = await sent;
      this.sendFail = r.kept ? null : { why: r.text, at: Date.now() };   // kit mod 1.114: 辦公室's box says so in red, 重試
      setShared(AGENTS_MSG, { ok: r.ok, part: r.kept, label: "任務", text: r.text, at: Date.now() });
      if (!r.kept) { if (!box.value()) box.set_value(text); }   // given back to send again
      else { if (this.taskOpen === x.key) this.loadTask(x, cx); refreshPending(cx); }   // its card and the list's last line
      cx.notify();
    });
    cx.notify();
  }

  // #615: kit recommend list on this computer, else the cards' machine kit names (推薦清單在任務卡那台（home）); a kit
  // without it, or nothing found: no section
  loadFound(cx) {
    if (this.role !== "agents" || this.foundLoading) return;
    this.foundLoading = true;
    cx.spawn(async (cx) => {
      const read = (m) => kit(["recommend", "list", "--all", "--json"], 30000, m).then((r) => kitJson(r, "kit recommend list"));
      let m = this.found?.m ?? null, got = await read(m);
      const far = got.error?.message?.match(/任務卡那台（([A-Za-z0-9._-]{1,64})）/);
      if (far && far[1] !== m) { m = far[1]; got = await read(m); }
      this.foundLoading = false;
      const list = got.data ? foundOf(got.data) : null;
      if (got.data || !this.found) this.found = { m, list: list ?? [] };
      cx.notify();
    });
  }
  foundSet(x, w, cx) {
    this.foundBusy = x.id; cx.notify();
    cx.spawn(async (cx) => {
      const r = kitJson(await kit(["recommend", w, String(x.id), "--json"], 30000, this.found?.m ?? null), `kit recommend ${w}`);
      this.foundBusy = null;
      setShared(AGENTS_MSG, { ok: !r.error, label: "找到的工具", at: Date.now(),
        text: r.error ? `${x.name} 沒${w === "take" ? "收進來" : "拿掉"}：${r.error.message}` : w === "take" ? `${x.name} 要收進來：${x.task ? `卡 #${x.task} 開了一項` : "開了一項"}給 kit 架構格（kit collect、資安看過，再套給角色）` : `${x.name} 不要了：清單上拿掉` });
      this.loadFound(cx);
    });
  }
  // 額度用完，還沒接著做 · N 格 (#809, kit's claude_left): every machine's cells the usage limit stopped that are not at
  // work again, each with why; a click goes to the cell. None (nearly always): nothing. Not folded: something is stuck
  leftBox(t, z, body) {
    const left = (machinesData()?.rows ?? []).filter((r) => r.state === "ok").flatMap((r) => (r.claude?.left ?? [])
      .map((x) => ({ ...x, machine: r.here ? null : r.machine, address: r.here ? x.tab : `${r.machine}/${x.tab}` })));
    if (!left.length) return;
    const on = new Set((agents() ?? []).map((a) => a.address));
    body.child(h_flex().gap(6).items_center().px(8).pt(4).pb(2)
      .child(div().size(6).flex_none().rounded(3).bg(t.blocked))
      .child(div().text_size(z - 1.5).font_semibold().text_color(t.foreground).child("額度用完，還沒接著做"))
      .child(div().text_size(z - 2).text_color(t.dim).child(`${left.length} 格`)));
    for (const x of left) {
      const name = whoName(null, x.address).name, there = on.has(x.address);
      body.child(v_flex().id(`ag-left-${x.address}`).gap(2).px(8).py(6).rounded(6)
        .when(there, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", stop).on_click(() => run("pane.focus", { terminal: x.address })))
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().min_w(0).truncate().text_color(t.foreground).child(name))
          .when(name !== x.address, (el) => el.child(div().flex_none().font_family(mono()).text_size(z - 2).text_color(t.dim).child(x.address))))
        .child(div().text_size(z - 2).text_color(t.muted).child(x.why)));
    }
  }
  // ▾ Claude 帳號 3 · 在用第 N 份 (kit api 1.74, #601): this machine's accounts (the cards' machine's, when they are on another), each its 5 小時 and 每週 (a thin bar and
  // the percent: from 70 % working's color, from 90 % red; not read: —), when they reset or the limit it is stopped at,
  // and how many Claude cells use it (an auto one counts for the office's current). Switching: a right click on a cell
  accountsBox(t, z, body) {
    // (1.213) the cards on another machine (tasksOn): its accounts, the cells work there
    const ok = (machinesData()?.rows ?? []).filter((r) => r.state === "ok" && !r.reported), here = ok.find((r) => r.here);
    const c = (here?.tasksOn && ok.find((r) => r.machine === here.tasksOn && r.claude)?.claude) || here?.claude, accs = c?.accounts ?? [];
    // A Codex login belongs to the local CLI even when the cards live on another machine.
    const gpt = here?.codex, showClaude = apiAtLeast(null, 74) && accs.some((a) => a.seen);
    if (!showClaude && !gpt) return;
    const cells = accountCells(c), folded = (this.accFold ??= localGet("kit.agents.acc.fold") === "1");
    if (showClaude) body.child(h_flex().id("ag-acc").gap(6).items_center().px(8).pt(4).pb(2).cursor_pointer().on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.accFold = !folded; localSet("kit.agents.acc.fold", this.accFold ? "1" : ""); cx.notify(); })
      .child(div().text_size(z - 2).text_color(t.muted).child(folded ? "▸" : "▾"))
      .child(div().text_size(z - 1.5).font_semibold().text_color(t.muted).child("Claude 帳號"))
      .child(div().text_size(z - 2).text_color(t.dim).child(String(accs.length)))
      .when(Boolean(c.current), (el) => el.child(div().text_size(z - 2).text_color(t.dim).child(`· 在用第 ${c.current} 份`))));
    const tone = (p, base) => (p == null ? t.dim : p >= 90 ? t.blocked : p >= 70 ? t.working : base);
    const bar = (id, label, w) => h_flex().id(id).flex_1().min_w(0).gap(6).items_center().text_size(z - 2).text_color(t.muted)
      .child(div().flex_none().child(label))
      .child(div().flex_1().min_w(24).h(4).rounded(2).overflow_hidden().bg(t.border).child(div().h(4).w(`${w?.pct ?? 0}%`).bg(tone(w?.pct, t.accent))))
      .child(div().flex_none().w(36).text_right().font_family(mono()).text_color(tone(w?.pct, t.muted)).child(w ? `${w.pct}%` : "—"));
    const wins = (a) => [["5 小時", a.five_h], ["每週", a.seven_d]];
    const row = (a, on, n) => {
      const full = a.limited !== false && !a.refused && (wins(a).filter(([, w]) => w?.pct >= 100).pop() ?? (a.limited ? ["", null] : null));
      const note = a.refused ? "Anthropic 不收這個帳號：看訂閱或付款" : full ? `撞到${full[0]}上限${full[1]?.resets ? `，${whenText(full[1].resets)} 恢復` : ""}`
        : wins(a).filter(([, w]) => w?.resets > Date.now()).map(([n, w]) => `${n} ${whenText(w.resets)} 重置`).join(" · ");
      const name = div().min_w(0).truncate().font_semibold().text_color(a.has ? t.foreground : t.dim).child(a.name ?? a.label ?? `第 ${a.slot} 份`);
      body.child(h_flex().id(`ag-acc-${a.slot}`).gap(10).items_start().px(8).py(6).rounded(6).hover((s) => s.bg(t.hover))
        .child(div().size(32).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center().font_family(mono()).font_semibold()
          .text_color(t.muted).child(String(a.slot)))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(h_flex().gap(6).items_center().min_w(0)
            .when(on, (el) => el.child(div().size(6).flex_none().rounded(3).bg(t.accent)))
            .child(a.name ? copyOnRight(name, a.name) : name)
            .when(on, (el) => el.child(div().flex_none().text_size(z - 2).text_color(t.accent).child("在用"))))
          .when(Boolean(a.opus), (el) => el.child(div().text_size(z - 2).text_color(t.muted).child(`Opus → ${a.opus}`)))
          .when(Boolean(a.sonnet), (el) => el.child(div().text_size(z - 2).text_color(t.muted).child(`Sonnet → ${a.sonnet}`)))
          .child(a.has ? h_flex().gap(12).child(bar(`ag-acc-5h-${a.slot}`, "5 小時", a.five_h)).child(bar(`ag-acc-7d-${a.slot}`, "每週", a.seven_d))
            : div().text_size(z - 2).text_color(t.dim).child("還沒登入"))
          .when(a.has && Boolean(note), (el) => el.child(div().text_size(z - 2).text_color(full || a.refused ? t.blocked : t.muted).child(note))))
        .child(div().flex_none().pt(2).font_family(mono()).text_size(z - 2).text_color(t.dim).child(`${n ?? "—"} 格`)));
    };
    if (showClaude && !folded) {
      for (const a of accs) row(a, a.slot === c.current, cells.get(a.slot) ?? 0);
      const seen = Math.max(...accs.map((a) => a.seen ?? 0));
      body.child(div().px(8).pb(4).text_size(z - 2.5).text_color(t.dim).child(`${ago(Math.floor(seen / 1000))}讀的 · 在辦公室左欄的格上按右鍵換帳號`));
    }
    if (gpt) row({ ...gpt, label: gpt.has && !gpt.cells ? "GPT 帳號（本機已登入）" : "GPT 帳號（本機）", slot: "G" }, gpt.has && gpt.cells > 0, gpt.cells);
  }

  // ▾ 找到的工具 N · M 新: a row each (a 32 box with its first letter, not a role's 44 face), 收進來 / 不要 on a new one
  // role: only what was found for that role, in its detail (#615 行動 2); applying it is 加上… there once collected
  foundBox(t, z, body, role = null) {
    const list = (this.found?.list ?? []).filter((x) => !role || x.role === role), fresh = list.filter((x) => x.status === "new").length;
    if (!list.length) return;
    const shown = [...list.filter((x) => x.status === "new"), ...list.filter((x) => x.status === "take").slice(0, 5)];
    this.foundFold ??= localGet("kit.agents.found.fold") === "1";
    const folded = !role && this.foundFold;
    body.child(h_flex().id("ag-found").gap(6).items_center().px(8).pt(4).pb(2).when(!role, (el) => el.cursor_pointer()
      .on_mouse_down("left", stop).on_click((_e, cx) => { this.foundFold = !folded; localSet("kit.agents.found.fold", this.foundFold ? "1" : ""); cx.notify(); })
      .child(div().text_size(z - 2).text_color(t.muted).child(folded ? "▸" : "▾")))
      .child(div().text_size(z - 1.5).font_semibold().text_color(t.muted).child(role ? "推薦給它的工具" : "找到的工具"))
      .child(div().text_size(z - 2).text_color(t.dim).child(String(shown.length)))
      .when(fresh > 0, (el) => el.child(div().text_size(z - 2).text_color(t.accent).child(`· ${fresh} 新`))));
    if (folded) return;
    for (const x of shown) {
      const busy = this.foundBusy === x.id, meta = [x.src, x.license, x.updated && `${x.updated}`, x.by && `${x.by} 找的`].filter(Boolean).join(" · ");
      body.child(h_flex().id(`ag-found-${x.id}`).gap(10).items_start().px(8).py(6).rounded(6).hover((s) => s.bg(t.hover))
        .child(div().size(32).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center().text_color(t.muted).font_semibold()
          .child((x.name[0] ?? "?").toUpperCase()))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().gap(6).items_center().min_w(0)
            .when(x.status === "new", (el) => el.child(div().size(6).flex_none().rounded(3).bg(t.accent)))
            .child(copyOnRight(div().min_w(0).truncate().font_semibold().child(x.name), x.url)))
          .child(div().text_size(z - 1.5).text_color(t.muted).child(x.role && !role ? `幫 ${x.role}：${x.saves}` : x.saves))
          .child(copyOnRight(div().min_w(0).truncate().text_size(z - 2).text_color(t.dim).child(meta || x.url), x.url)))
        .child(x.status === "new"
          ? h_flex().flex_none().gap(4).items_center().pt(2)
            .child(btn(t, z, `ag-found-take-${x.id}`, busy ? spin(z - 2, t.dim) : "收進來", { kind: "primary", tiny: true, off: busy, on: (cx) => this.foundSet(x, "take", cx) }))
            .child(btn(t, z, `ag-found-drop-${x.id}`, "不要", { kind: "text", off: busy, on: (cx) => this.foundSet(x, "drop", cx) }))
          : div().flex_none().pt(2).text_size(z - 1.5).text_color(t.done).child(x.task ? `收進來了 · #${x.task}` : "收進來了")));
    }
    if (role && list.some((x) => x.status === "take")) body.child(div().px(8).text_size(z - 2).text_color(t.dim)
      .child("收好後出現在下面的「加上…」，按「加上」就套給這個角色"));
  }

  message(t, z, msg) { return messageBox(t, z, "agents", msg, () => setShared(AGENTS_MSG, null)); }

  badge(t, z, text, color) {
    return div().flex_none().px(5).rounded(4).text_size(z - 2.5).text_color(t.background).bg(color).child(text);
  }

  // every agent: name, git state, what it is, where from, how much it uses; click for its detail
  list(t, z, d) {
    // named: a scroll area without a name starts at the top again when a message appears above it
    const body = v_flex().id("kit-agents-list").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(8).gap(2);
    const ags = [...(d.agents ?? [])].sort((x, y) => x.name.localeCompare(y.name));
    body.child(h_flex().px(8).pb(4).child(div().flex_1())
      .child(btn(t, z, "new-agent", "＋ 新增 agent", { small: true, on: (cx) => { this.making = this.making ? null : { source: (readShared(DATA)?.sources ?? [])[0]?.name ?? null }; if (this.making) this.nameInput().focus(); cx.notify(); } })));
    if (this.making) body.child(this.maker(t, z));
    this.leftBox(t, z, body);   // #809: the cells the usage limit stopped, not at work again yet
    this.accountsBox(t, z, body);   // #601: the Claude accounts kit switches cells between, and how much each has used
    this.foundBox(t, z, body);   // #615: above the agents, what the tool scout found for them
    if (!ags.length) return body.child(div().p(8).text_color(t.muted).child("來源裡還沒有 agent：按上面的「＋ 新增 agent」寫一個。"));
    // opening an agent in a space: drag (a newer Herdr), or the button (an older one only)
    body.child(div().px(8).pb(4).text_size(z - 2).text_color(t.dim).child(canDrag()
      ? "把 agent 拖到 Agents 或 Spaces 面板的 space 上（放在哪一列就排在那裡）：在那個 space 的資料夾開一個新分頁跑它（kit open），分頁有自己一份它的規則、技能、MCP。"
      : "按「放到 space…」：在那個 space 的資料夾開一個新分頁跑它（kit open），分頁有自己一份它的規則、技能、MCP。"));
    const tool = this.curTool(), live = liveNow();
    // #570: grouped by their main channel (the first of their file's channels:), those without one last under 其他;
    // a group folds (kept across reloads). One group only: no headers
    const groups = new Map();
    for (const a of ags) { const g = a.channels?.[0] ?? ""; groups.set(g, [...(groups.get(g) ?? []), a]); }
    const order = [...groups.keys()].sort((x, y) => (x === "") - (y === "") || x.localeCompare(y));
    this.foldCh ??= new Set((() => { try { return JSON.parse(localGet("kit.agents.fold") ?? "[]"); } catch { return []; } })());
    for (const g of order) {
      const folded = this.foldCh.has(g);
      if (order.length > 1) body.child(h_flex().id(`ag-group-${g || "-"}`).gap(6).items_center().px(8).pt(8).pb(2).cursor_pointer()
        .on_mouse_down("left", stop).on_click((_e, cx) => { folded ? this.foldCh.delete(g) : this.foldCh.add(g); localSet("kit.agents.fold", JSON.stringify([...this.foldCh])); cx.notify(); })
        .child(div().text_size(z - 2).text_color(t.muted).child(folded ? "▸" : "▾"))
        .child(div().text_size(z - 1.5).font_semibold().text_color(t.muted).child(g ? `#${g}` : "其他"))
        .child(div().text_size(z - 2).text_color(t.dim).child(String(groups.get(g).length))));
      if (order.length > 1 && folded) continue;
    for (const a of groups.get(g)) {
      const counts = `規則 ${(a.rules ?? []).length} · 技能 ${(a.skills ?? []).length} · MCP ${(a.mcp ?? []).length} · 外掛 ${(a.plugins ?? []).length}`;
      body.child(draggable(h_flex().id(`ag-${a.name}`).gap(10).items_center().px(8).py(6).rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => { this.open = a.name; localSet("kit.agents.open", a.name); this.adding = {}; this.picking = false; this.deleting = null; this.liveBot(cx); setShared(AGENTS_MSG, null); cx.notify(); })
        // a row draws its logo only once the file is there: 47 rows each drawing a still (~100 paths) overran the 50 ms render (12/18)
        .child(botStatus(botOf(a)) === "ready" ? botIcon(t, botOf(a), 44) : div().size(44).flex_none())
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().gap(5).items_center().min_w(0)
            .child(copyOnRight(div().min_w(0).truncate().font_semibold().child(a.title || a.name), a.name))
            .when(Boolean(GIT[a.git]), (el) => el.child(this.badge(t, z, GIT[a.git], a.git === "new" ? t.done : t.working))))
          .child(copyOnRight(div().min_w(0).truncate().text_size(z - 1.5).text_color(t.muted).child([a.description, a.source].filter(Boolean).join(" · ") || "（還沒寫說明）"),
            a.description || a.path))
          .child(div().text_size(z - 2).text_color(t.dim).child(counts)))
        .when(!canDrag(), (el) => el.child(btn(t, z, `place-${a.name}`, "放到 space…", { small: true, on: (cx) => this.toggleSpaces(a.name, cx) })))
        .child(div().flex_none().text_color(t.dim).child("›")), a, tool, live));
    if (this.placing === a.name) body.child(this.spacePicker(t, z, a));
    }
    }
    return body;
  }

  // ＋ 新增 agent: a name and which source (as the repository's ＋ 新增); kit new agent makes the file, then it opens
  // here to write (its description, rules, skills, prompt); 送出 in the repository sends it
  nameInput() {
    if (!this.newName) {
      this.newName = InputState.new({ placeholder: "名字：小寫英文、數字和 -" });
      this.newName.on("submit", (_e, cx) => this.make(cx));
      this.newName.on("change", (_e, cx) => cx.notify());   // the path it will make follows the name
    }
    return this.newName;
  }
  maker(t, z) {
    const m = this.making, srcs = readShared(DATA)?.sources ?? [], src = srcs.find((x) => x.name === m.source) ?? null;
    const note = (text, color) => div().text_size(z - 1.5).text_color(color ?? t.muted).child(text);
    const name = this.nameInput().value().trim() || "名字";
    const box = v_flex().flex_none().mx(8).mb(8).p(10).gap(8).rounded(8).bg(t.raised)
      .child(div().font_semibold().child("新增 agent"))
      .child(v_flex().gap(3).child(note("名字（小寫英文、數字和 -）", t.dim))
        .child(Input.new(this.nameInput()).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(z - 1).text_color(t.foreground)));
    if (srcs.length > 1) box.child(v_flex().gap(4).child(note("放在哪個倉", t.dim))
      .child(h_flex().gap(4).flex_wrap().children(srcs.map((x) => div().id(`new-to-${x.name}`).px(8).py(3).rounded(5).text_size(z - 1.5).cursor_pointer()
        .bg(x.name === m.source ? t.selected : t.surface).text_color(x.name === m.source ? t.foreground : t.muted).border_1().border_color(x.name === m.source ? t.accent : t.border)
        .on_mouse_down("left", stop).on_click((_e, cx) => { m.source = x.name; cx.notify(); }).child(x.name)))));
    box.child(note(src?.dir ? `會建立 ${shortDir(src.dir)}/agents/${name}.md，然後在這裡打開讓你寫說明、規則、技能和 prompt。` : `會建立 agents/${name}.md，然後在這裡打開讓你寫。`, t.foreground))
      .child(note(`寫完存檔 → 倉庫的「${sendWord()}」送上去，別台同步後就有。`));
    return box.child(h_flex().gap(6)
      .child(btn(t, z, "make-agent", "建立並打開", { small: true, kind: "primary", off: Boolean(this.busy), on: (cx) => this.make(cx) }))
      .child(btn(t, z, "make-agent-cancel", "取消", { small: true, on: (cx) => { this.making = null; cx.notify(); } })));
  }
  make(cx) {
    const name = this.nameInput().value().trim(), to = this.making?.source;
    if (!name || !this.making) return;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) { setShared(AGENTS_MSG, { ok: false, label: "新增", text: "名字只能用小寫英文、數字和 -", at: Date.now() }); cx.notify(); return; }
    kitAction(this, cx, { label: "新增", args: ["new", "agent", name, ...(to ? ["--to", to] : [])], msg: AGENTS_MSG, ttl: SHORT, after: (cx) => {
      markRepoStale();
      if (!shared(AGENTS_MSG)?.ok) return;
      this.making = null; this.nameInput().set_value("");
      this.open = name; localSet("kit.agents.open", name); this.adding = {};
      cx.spawn(async (cx) => {
        const d = await loadNewest(AGENTS_LOAD, AGENTS_DATA, loadAgents);
        this.liveBot();
        const a = (d?.agents ?? []).find((x) => x.name === name);
        if (a) await this.editFile(a, cx);
        cx.notify();
      });
    } });
  }
  // 刪除: asked once more, then kit agent <name> delete (out of its source; 送出 sends it); back to the list when it went
  remove(a, cx) {
    kitAction(this, cx, { label: "刪除", args: ["agent", a.name, "delete"], msg: AGENTS_MSG, ttl: SHORT, after: (cx) => {
      this.deleting = null;
      if (shared(AGENTS_MSG)?.ok) { this.open = null; localSet("kit.agents.open", ""); this.adding = {}; }
      this.changed(cx);
    } });
  }

  // 改名: kit agent <name> rename <new> renames the role and moves every cell bound to it (tab.tsv, memory), so the
  // left column shows the new name on them all (#476); the roles /etc/qt-roles approves by name (kit refuses them too) have none
  renameInput() {
    if (!this.newRole) {
      this.newRole = InputState.new({ placeholder: "新名字：小寫英文、數字和 -" });
      this.newRole.on("submit", (_e, cx) => this.rename(cx));
      this.newRole.on("change", (_e, cx) => cx.notify());   // the 會叫 line under it follows the typing
    }
    return this.newRole;
  }
  rename(cx) {
    const from = this.renaming, to = roleName(this.renameInput().value());
    if (!from || !to || to === from) return;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(to)) { setShared(AGENTS_MSG, { ok: false, label: "改名", text: "名字只能用英文、數字和 -", at: Date.now() }); cx.notify(); return; }
    kitAction(this, cx, { label: "改名", args: ["agent", from, "rename", to], msg: AGENTS_MSG, ttl: SHORT, after: (cx) => {
      if (shared(AGENTS_MSG)?.ok) { this.renaming = null; this.renameInput().set_value(""); this.open = to; localSet("kit.agents.open", to); ROLES_READ.clear(); }
      this.changed(cx);
    } });
  }

  // the tool chosen for opening (one this computer's kit writes for), the same for 開啟 and a space
  curTool() { const tools = this.data?.tools ?? ["claude"]; return tools.includes(this.tool) ? this.tool : "claude"; }
  toggleSpaces(name, cx) { this.placing = this.placing === name ? null : name; cx.notify(); }

  // 放到 space…: every space (any machine); a click opens the agent in a new tab there (place.js)
  spacePicker(t, z, a) {
    const all = spaces() ?? [], busy = Boolean(this.busy), tool = this.curTool();
    const box = v_flex().gap(2).p(8).rounded(6).border_1().border_color(t.border).text_size(z - 1.5)
      .child(div().text_color(t.muted).child(`選一個 space：在它的資料夾開一個新分頁跑 ${TOOL_NAMES[tool] ?? tool}（kit open --agent ${a.name}），分頁有自己一份 ${a.name} 的規則、技能、MCP。`));
    if (!all.length) box.child(div().text_color(t.dim).child("沒有開著的 space。"));
    for (const s of all) {
      const where = s.folder || "家目錄";
      box.child(h_flex().id(`place-${a.name}-${s.id}`).gap(8).items_center().px(6).py(4).rounded(5)
        .when(!busy, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { this.placing = null; requestPlace(a.name, s, tool, cx, "放到 space", this); cx.notify(); }))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_color(busy ? t.dim : t.foreground).child(s.name || s.id))
          .child(div().truncate().text_size(z - 2).text_color(t.dim).child(`${s.machine ?? "這台電腦"} · ${s.machine ? where : shortDir(where)}`))));
    }
    return box.child(h_flex().child(btn(t, z, `place-cancel-${a.name}`, "取消", { small: true, on: (cx) => { this.placing = null; cx.notify(); } })));
  }

  // one agent: what it is, its tools, what it uses (拿掉) and could use (加上…), open it, edit its file
  detail(t, z, d, a) {
    const busy = Boolean(this.busy), avail = d.available ?? {};
    const body = v_flex().id(`kit-agents-detail-${a.name}`).flex_1().min_h(0).overflow_y_scrollbar().px(10).py(8).gap(8);
    body.child(h_flex().gap(10).items_center()
      .child(this.live ?? botIcon(t, botOf(a), 84))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(a.description ? textBlock(`kit-agents-desc-${a.name}`, a.description) : div().child("（還沒寫說明）"))
        .when(Boolean(GIT[a.git]), (el) => el.child(div().text_size(z - 1.5).text_color(a.git === "new" ? t.done : t.working)
          .child(`${GIT[a.git]}：改好按倉庫的「${sendWord()}」，或在終端機打  kit push`)))
        .child(h_flex().id("bot-pick").gap(6).items_center().cursor_pointer().text_size(z - 1.5).text_color(t.muted)
          .hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { this.picking = !this.picking; cx.notify(); })
          .child(div().w(12).child(this.picking ? "▾" : "▸")).child("換 logo…"))));
    if (this.picking) body.child(this.botPicker(t, z, a));
    // open: pick the tool, then kit run in a new tab
    const tools = d.tools ?? ["claude"], cur = tools.includes(this.tool) ? this.tool : "claude";
    body.child(h_flex().gap(4).items_center().flex_wrap()
      .children(tools.length > 1 ? tools.map((tool) => div().id(`tool-${tool}`).px(8).py(2).rounded(5).text_size(z - 1.5).cursor_pointer()
        .bg(tool === cur ? t.selected : t.raised).text_color(tool === cur ? t.foreground : t.muted)
        .border_1().border_color(tool === cur ? t.accent : t.raised).hover((s) => (tool === cur ? s : s.bg(t.hover)))
        .on_mouse_down("left", stop).on_click((_e, cx) => { this.tool = tool; localSet("kit.agents.tool", tool); cx.notify(); })
        .child(TOOL_NAMES[tool] ?? tool)) : [])
      .child(div().flex_1())
      .when(apiAtLeast(null, 70) && !["server-root", "reviewer", "security"].includes(a.name), (el) => el.child(btn(t, z, "rename", "改名", { small: true, off: busy, on: (cx) => { this.renaming = this.renaming === a.name ? null : a.name; if (this.renaming) { this.renameInput().set_value(a.name); this.renameInput().focus(); } cx.notify(); } })))
      .when(apiAtLeast(null, 26), (el) => el.child(btn(t, z, "delete", "刪除", { small: true, off: busy, on: (cx) => { this.deleting = this.deleting === a.name ? null : a.name; cx.notify(); } })))
      .child(btn(t, z, "edit", "編輯檔案", { small: true, on: (cx) => cx.spawn(async (cx) => { await this.editFile(a, cx); cx.notify(); }) }))
      .when(!canDrag(), (el) => el.child(btn(t, z, `place-${a.name}`, "放到 space…", { small: true, on: (cx) => this.toggleSpaces(a.name, cx) })))
      .child(btn(t, z, "run", "開啟", { small: true, kind: "primary", on: (cx) => this.openAgent(a.name, cx) })));
    // 改名's box under the detail's buttons, where 改名 is (kit mod 1.145: 1.142 drew it in the list, so a click showed nothing)
    const renameHint = this.renaming !== a.name ? null : ((typed, to) => (!to ? null : !/^[a-z0-9][a-z0-9-]*$/.test(to)
      ? div().text_size(z - 1.5).text_color(t.ansi1).child("名字只能用英文、數字和 -（空格會變成 -）")
      : typed.trim() === to ? null : div().text_size(z - 1.5).text_color(t.foreground).child(`會叫：${to}`)))(this.renameInput().value(), roleName(this.renameInput().value()));
    if (this.renaming === a.name) body.child(v_flex().gap(8).p(10).rounded(8).bg(t.raised).border_1().border_color(t.accent)
      .child(div().font_semibold().child(`把角色 ${a.name} 改名`))
      .child(Input.new(this.renameInput()).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(z - 1).text_color(t.foreground))
      .when(Boolean(renameHint), (el) => el.child(renameHint))   // child(null) throws: nothing typed, or typed as kit's name (kit mod 1.149)
      .child(div().text_size(z - 1.5).text_color(t.muted).child(textBlock(`kit-agents-rename-${a.name}`,
        `角色檔和記憶跟著搬，左邊所有用這個角色的格都改顯示新名字（別台同步後跟上）。按倉庫的「${sendWord()}」送出。`)))
      .child(h_flex().gap(6)
        .child(btn(t, z, "rename-yes", "改名", { small: true, kind: "primary", off: busy, on: (cx) => this.rename(cx) }))
        .child(btn(t, z, "rename-no", "取消", { small: true, on: (cx) => { this.renaming = null; cx.notify(); } }))));
    if (this.deleting === a.name) body.child(v_flex().gap(8).p(10).rounded(8).bg(t.raised).border_1().border_color(t.ansi1)
      .child(div().font_semibold().child(`刪掉 agent ${a.name}？`))
      .child(div().text_size(z - 1.5).text_color(t.muted).child(textBlock(`kit-agents-delete-${a.name}`,
        `會從 ${a.source} 拿掉它的檔案（${shortDir(a.path)}）。按倉庫的「${sendWord()}」後，別台同步時也會拿掉；送出前還拿得回來。開著的格子不受影響。`)))
      .child(h_flex().gap(6)
        .child(btn(t, z, "delete-yes", "確定刪除", { small: true, kind: "danger", off: busy, on: (cx) => this.remove(a, cx) }))
        .child(btn(t, z, "delete-no", "取消", { small: true, on: (cx) => { this.deleting = null; cx.notify(); } }))));
    if (this.placing === a.name) body.child(this.spacePicker(t, z, a));
    // tools it may use
    const only = a.tools_only ?? [], deny = a.tools_deny ?? [];
    body.child(v_flex().gap(2).p(8).rounded(6).bg(t.raised).text_size(z - 1.5)
      .child(div().font_semibold().text_size(z - 1).child("可以用的工具"))
      .child(div().text_color(t.muted).child(only.length ? textBlock(`kit-agents-only-${a.name}`, `只能用：${only.join("、")}`) : "不限（照工具本身的設定）"))
      .when(deny.length > 0, (el) => el.child(div().text_color(t.muted).child(textBlock(`kit-agents-deny-${a.name}`, `不准用：${deny.join("、")}`)))));
    this.foundBox(t, z, body, a.name);
    // what it uses, per kind
    for (const [kind, key, title] of KINDS) {
      const used = a[key] ?? [], more = (avail[kind] ?? []).filter((x) => !used.includes(x)).sort();
      body.child(div().mt(4).font_semibold().child(`${title}（${used.length}）`));
      if (!used.length) body.child(div().pl(8).text_size(z - 1.5).text_color(t.dim).child("沒有"));
      for (const name of used) body.child(h_flex().id(`use-${kind}-${name}`).gap(8).items_center().px(8).py(4).rounded(6).hover((s) => s.bg(t.hover))
        .child(copyOnRight(div().flex_1().min_w(0).truncate().child(name), name))
        .child(btn(t, z, `rm-${kind}-${name}`, "拿掉", { small: true, off: busy, on: (cx) => this.act(`拿掉 ${name}`, ["agent", a.name, "rm", kind, name], cx) })));
      if (!more.length) continue;
      const open = Boolean(this.adding[kind]);
      body.child(h_flex().id(`more-${kind}`).gap(6).items_center().pl(8).cursor_pointer().text_size(z - 1.5).text_color(t.muted)
        .hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
        .on_click((_e, cx) => { this.adding[kind] = !open; cx.notify(); })
        .child(div().w(12).child(open ? "▾" : "▸")).child(`加上…（${more.length}）`));
      if (open) for (const name of more) body.child(h_flex().id(`add-${kind}-${name}`).gap(8).items_center().px(8).py(4).rounded(6).hover((s) => s.bg(t.hover))
        .child(copyOnRight(div().flex_1().min_w(0).truncate().text_color(t.muted).child(name), name))
        .child(btn(t, z, `add-${kind}-${name}-b`, "加上", { small: true, kind: "primary", off: busy, on: (cx) => this.act(`加上 ${name}`, ["agent", a.name, "add", kind, name], cx) })));
    }
    if (a.prompt) body.child(v_flex().mt(4).gap(4)
      .child(div().font_semibold().child("Prompt"))
      .child(div().p(8).rounded(6).bg(t.raised).text_size(z - 1.5).text_color(t.muted).child(textBlock(`kit-agents-prompt-${a.name}`, a.prompt))));
    return body;
  }

  // the logo's animal (each in the colors chosen) and color (原色: the animal's own); each click saves it in the
  // file; a random one, or back to the one its name picks
  botPicker(t, z, a) {
    const cur = botOf(a), off = Boolean(this.savingBot), problem = botProblem();
    const set = (b) => (cx) => { if (!off) this.setBot(a, b, cx); };
    const animal = ANIMALS.find((x) => x.key === cur.animal), color = COLORS.find((c) => c.key === cur.color);
    const any = (list) => list[Math.floor(Math.random() * list.length)];
    const random = () => {
      let b;
      do b = { animal: any(ANIMALS).key, color: Math.random() < 0.5 ? null : any(COLORS).key };
      while (b.animal === cur.animal && b.color === cur.color);
      return b;
    };
    const ring = (on) => (on ? t.foreground : t.surface);
    return v_flex().gap(8).p(8).rounded(6).border_1().border_color(t.border).text_size(z - 1.5)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).text_color(t.muted).child(`${animal?.name ?? cur.animal} · ${color?.name ?? "原色"}`
          + (a.bot ? "（寫在檔案的 bot: 裡）" : "（照名字挑的：選一個就寫進檔案）")))
        .child(btn(t, z, "bot-random", "隨機", { small: true, off, on: set(random()) }))
        .when(Boolean(a.bot), (el) => el.child(btn(t, z, "bot-reset", "照名字", { small: true, off, on: set(null) }))))
      .child(h_flex().gap(2).flex_wrap().children(ANIMALS.map((x) => {
        const on = x.key === cur.animal;
        return v_flex().id(`bot-animal-${x.key}`).items_center().px(3).py(2).rounded(8).cursor_pointer()
          .bg(on ? t.selected : t.surface).border_1().border_color(on ? t.accent : t.surface).hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stop).on_click((_e, cx) => set({ animal: x.key, color: cur.color })(cx))
          .child(botIcon(t, { animal: x.key, color: cur.color }, 40))
          .child(div().text_size(z - 2.5).text_color(on ? t.foreground : t.muted).child(x.name));
      })))
      .child(h_flex().gap(6).flex_wrap().items_center()
        .child(div().id("bot-color-own").h(22).px(8).rounded(11).flex().items_center().cursor_pointer().bg(animal?.main ?? t.raised)
          .text_size(z - 2.5).text_color("#262a33").border_2().border_color(ring(!cur.color)).hover((s) => s.opacity(0.8))
          .on_mouse_down("left", stop).on_click((_e, cx) => set({ animal: cur.animal, color: null })(cx)).child("原色"))
        .children(COLORS.map((c) => div().id(`bot-color-${c.key}`).size(22).rounded(11).cursor_pointer().bg(c.hex)
          .border_2().border_color(ring(c.key === cur.color)).hover((s) => s.opacity(0.8))
          .on_mouse_down("left", stop).on_click((_e, cx) => set({ animal: cur.animal, color: c.key })(cx)))))
      .when(Boolean(problem), (el) => el.child(div().text_color(t.blocked).child(textBlock("kit-bots-problem", problem ?? ""))));
  }

  editor(t, z) {
    const e = this.edit;
    return v_flex().flex_1().min_h(0)
      .child(h_flex().flex_none().px(10).py(8).gap(6).items_center().border_b(1).border_color(t.border)
        .child(btn(t, z, "file-back", e.dirty ? "← 不存，回去" : "← 回去", { small: true, on: (cx) => this.closeFile(cx) }))
        .child(copyOnRight(div().flex_1().min_w(0).truncate().font_semibold().child(`${e.name}.md`), e.path))
        .child(btn(t, z, "file-save", e.dirty ? "存檔" : "已存", { small: true, kind: "primary", off: !e.dirty, on: (cx) => this.saveFile(cx) })))
      .when(Boolean(e.err), (el) => el.child(div().flex_none().mx(10).mt(8).p(8).rounded(6).bg(t.raised).text_size(z - 1).text_color(t.blocked).child(textBlock("kit-agents-edit-err", e.err))))
      .child(Editor.new(this.code).flex_1().min_h(0))
      .child(h_flex().flex_none().px(10).py(6).gap(6).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().text_size(z - 2).text_color(t.dim).child(e.dirty ? "還沒存檔" : "上面 --- 之間是設定（rules、skills、mcp、tools），下面是 prompt"))
        .child(btn(t, z, "file-reload", "重新讀取", { small: true, on: (cx) => cx.spawn(async (cx) => { const a = (this.data?.agents ?? []).find((x) => x.name === e.name); if (a) await this.editFile(a, cx); cx.notify(); }) })));
  }
}
