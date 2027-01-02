// 自動重開接回 (kit 1.13): after a kit change that a tool reads only when a conversation starts (context.js RELOAD
// "relaunch": Claude Code's MCP and rules, Codex's plugins and MCP, omp's rules and a plugin's hooks), an open agent is
// closed once it waits and the same conversation opened again, so it reads the change and keeps what was said.
// Asked once per change (role "relaunch-ask": a window with 好 / 以後都直接做 / 這次不要; Herdr's notifications have
// no buttons). 以後都直接做 is kept in Herdr's shared state (RELAUNCH_AUTO: saved by Herdr, kept across restarts).
// How (tried 2026-11-21 on Claude Code 2.1.330, Codex 0.169, omp 18.18.6): the tool's own quit command (hc send), wait
// for the shell (hc get), read the resume line the tool printed (hc read) and check its id against the one found before
// (Claude: sessions/<pid>.json; omp: its open session file; Codex: its /status), then type that line in the shell.
// Never while it works, waits for you, or someone types in it; never a second try by itself (a try that goes wrong
// may open a new, empty conversation): it says what happened and the line to type. The decisions are context.js's
// (relaunchStep, parseResume, …); this file only asks Herdr and types. Other machines: the same hc commands with the
// machine/t7 address, the probe through exec on that machine. A tab kit open started (kit 0.17: kit tab list has it)
// is resumed through kit open (context.js tabResume), so it keeps its own copy.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { terminals as hostTerminals, focused, exec, hc, notify, openOverlay, closeOverlay, props, window } from "herdr";
import { RELAUNCH, RELAUNCH_AUTO, RELAUNCH_ASK, BUILD, cardsOn, fs, btn, isWindows, apiAtLeast, tabList, kit, once, forget, theme, shared, agents, setShared } from "./common.js";
// kit mod 1.115: read once per tick (the header's, common.js held)
const terminals = () => once("terminals", hostTerminals);
import { toolInFront } from "./names.js";
import { TOOL_NAME, QUIT_TEXT, probeOf, relaunchWhy, parseResume, resumeTold, statusId, statusPage, resumeTyped, resumeByHand as plainByHand, tabResume, shellBack, shellStays, helpersWork,
  resumeFailed, updateMenu, questionOn, feedbackMenu, backgroundMenu, relaunchStep, compactKey, compactLive, reloadKey, screenWaits, screenLimited, RELAUNCH_QUEUED } from "./context.js";

// run there with the agent's process id and tool: "ok", then "kitrun" (kit run started it: its temporary files go when
// it ends), Claude's "session <sessions/<pid>.json>" and "transcript" (its conversation file is there and not empty),
// omp's "file <the session file it has open>"; under kit open the tab's pid is kit's and the tool is its child (kit mod 1.148)
export const PROBE = String.raw`echo ok; pid=$1; tool=$2
c=$AGENTKIT_CONFIG; [ -n "$c" ] || c=$HOME/.config/agentkit
pp=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
[ -n "$pp" ] && [ -f "$c/run/$pp" ] && echo kitrun
case $tool in
claude) d=$CLAUDE_CONFIG_DIR; [ -n "$d" ] || d=$HOME/.claude; f=$d/sessions/$pid.json
  [ -r "$f" ] || for k in $(pgrep -P "$pid" 2>/dev/null); do [ -r "$d/sessions/$k.json" ] && f=$d/sessions/$k.json && break; done
  [ -r "$f" ] || exit 0
  printf 'session '; tr -d '\n' < "$f"; echo
  id=$(sed -n 's/.*"sessionId" *: *"\([^"]*\)".*/\1/p' "$f")
  [ -n "$id" ] && [ -n "$(find "$d/projects" -maxdepth 2 -name "$id.jsonl" -size +0 2>/dev/null | head -1)" ] && echo transcript ;;
omp) lsof -p "$(echo "$pid" $(pgrep -P "$pid" 2>/dev/null) | tr ' ' ,)" -Fn 2>/dev/null | sed -n 's/^n//p' | grep '/\.omp/agent/sessions/.*\.jsonl$' | head -1 | sed 's/^/file /' ;;
esac
exit 0`;
// (1.320, #1559) kit is at this cell itself (another program put in it, a restart): relaunch/<tab>.lock with its pid alive, or
// made just now. It stops what the cell is at first, which looks as if it waited; both at once: the resume line typed here
// started the old program again, and kit's own line for the new one went into that one's input box
const KIT_AT = String.raw`c=$AGENTKIT_CONFIG; [ -n "$c" ] || c=$HOME/.config/agentkit
l=$c/relaunch/$1.lock; [ -d "$l" ] || exit 0
p=$(cat "$l/pid" 2>/dev/null)
if [ -n "$p" ]; then kill -0 "$p" 2>/dev/null && echo kit; else find "$l" -maxdepth 0 -mmin -5 | sed 's/.*/kit/'; fi
exit 0`;
async function kitAt(addr) {
  const on = machineOf(addr);
  if (!on && isWindows()) return false;
  try { return String((await exec("sh", ["-c", KIT_AT, "sh", String(addr).split("/").pop()], { on, timeout: 15000 })).stdout ?? "").trim() === "kit"; } catch { return false; }
}
const machineOf = (addr) => (String(addr).includes("/") ? String(addr).split("/")[0] : null);
const statusOf = (a) => (a.status === "done" && (shared("agents.busy") ?? {})[a.address] ? "working" : a.status);
// how the notices and the window name an agent: its tab, then its address (t7, box/t7)
// a tab nobody named is called by its number ("2"): the agent's own title says more
export const agentName = (a) => `${(/^\d+$/.test(a.tab_name ?? "") ? "" : a.tab_name) || a.title || a.program?.name || "agent"}（${a.address}）`;
async function getJson(addr) {
  const r = await hc(["get", addr, "--json"]).catch(() => null);
  try { return r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { return null; }
}
const screen = (addr) => hc(["read", addr, "--lines", "60"]).then((r) => (r?.code === 0 ? String(r.stdout ?? "") : ""), () => "");
const send = (addr, text) => hc(["send", addr, text]).then((r) => r?.code === 0, () => false);
// the resume line into its shell (checked in front first): hc refuses text to a terminal with no agent unless forced
// (herdr-core 95dcb07, 11/29), so without --force every 自動重開 failed with 接回指令沒打進去 since then
const typeLine = (addr, text) => hc(["send", "--force", addr, text]).then((r) => r?.code === 0, () => false);
// words to its entry's program: one that sends no status is no agent to hc either, so forced as the resume line is
const say = (e, addr, text) => (e.silent ? typeLine : send)(addr, text);
const NAME = { ...TOOL_NAME, claude: "Claude" };
const keys = (addr, ...k) => hc(["keys", addr, ...k]).then((r) => r?.code === 0, () => false);
// its quit command, typed key by key: hc send gives a Claude its text as a message (its inbox), never as a command (12/20:
// t56k got /exit as words again and again, and never closed)
const typeQuit = (addr, tool) => (tool === "claude" ? keys(addr, ...QUIT_TEXT.claude, "enter") : send(addr, QUIT_TEXT[tool]));
// kit tab list there has this terminal: kit open started it (true), it did not (false), not known (null: kit tab list
// unread). Asked whatever kit api is known (#477: home's api not known yet here gave false, and home/t29, a kit cell in
// ~/agents/t29, was resumed by a bare claude --resume in its shell's home folder and stopped at the trust prompt)
async function kitTab(addr) {
  const l = await tabList(machineOf(addr)).catch(() => null);
  return l ? l.tabs.some((x) => x.tab === String(addr).split("/").pop()) : null;
}
// the line to type by hand (its entry e: its tool, id, and whether kit open started the tab)
const byHand = (e) => (e.tab ? tabResume(e.tool, plainByHand(e.tool, e.id)) : plainByHand(e.tool, e.id));

// what is known about an agent before it is closed -> { g, p, why } (why: words, it is not closed)
export async function relaunchFacts(addr, tool, g = null) {
  g ??= await getJson(addr);
  if (!g) return { why: "讀不到這一格（hc get）" };
  const pid = g.foreground?.pid;
  if (!pid || shellBack(g)) return { g, why: "它已經關掉了" };
  // the tab's own program is kit open (the Agents panel's): no shell under it, so a /exit of ours closes the whole tab (t819
  // 12/20). kit's patrol leaves it a note first and kit open starts it again: kit's to do, never this mod's
  if (/(^|[\\/])kit(-rs)?(\.\w+)?$/i.test(String(g.argv?.[0] ?? "")) && g.argv[1] === "open") return { g, why: "這格由 kit 自己重開" };
  const machine = machineOf(addr);
  if (!machine && isWindows()) return { g, why: relaunchWhy({ tool, windows: true }) };   // the probe needs sh
  let out = "";
  try { out = String((await exec("sh", ["-c", PROBE, "sh", String(pid), tool], { on: machine, timeout: 15000 })).stdout ?? ""); } catch {}
  if (!out.startsWith("ok")) return { g, why: "讀不到它的程式資訊（那台不是 Mac 或 Linux？）" };
  const p = probeOf(tool, out);
  return { g, p, why: relaunchWhy({ tool, windows: !machine && isWindows(), shellStays: shellStays(g), ...p }) };
}

// ---------- the entries (shared RELAUNCH: address -> context.js relaunchStep's entry) ----------
// kit mod 1.113: an entry's lock (while hc reads or types there) is kept here (every copy shares the module), not
// written: the header's tick locked and freed each entry waiting on you (failed, 等你選) every 1.5 s, two writes, each
// drawing every mod in the window again. The rest of an entry is written when it changes
export const LOCKS = new Map();
// kit mod 1.131 (#273): kept here between rounds, so a round reads the silent look's time and the supervisor's queue only
// when there may be something (a test starts each one fresh: forgetKept)
const KEPT = { silentAt: null, bossEmpty: false };
export function forgetKept() { KEPT.silentAt = null; KEPT.bossEmpty = false; patrolled.clear(); }
// kit mod 1.130 (#273): read once per tick (held), not once per entry and twice per put (5 reads a second over a round)
const entries = () => once(`s:${RELAUNCH}`, () => shared(RELAUNCH)) ?? {};
const all = () => { const a = { ...entries() }; for (const [k, l] of LOCKS) if (a[k]) a[k] = { ...a[k], lock: l }; return a; };
const bare = (e) => JSON.stringify({ ...e, lock: 0 });
function put(addr, e) {
  const was = entries()[addr];
  if (e) LOCKS.set(addr, e.lock ?? 0); else LOCKS.delete(addr);
  if (e && was && bare(e) === bare(was)) return;
  const next = { ...entries() };
  if (e) next[addr] = e; else delete next[addr];
  setShared(RELAUNCH, next); forget(`s:${RELAUNCH}`);
}
// one per agent: a second change while one waits adds its kinds
function queue(x) {
  const e = all()[x.address];
  if (e?.state === "failed" && e.stop) return;   // it waits on your pick (#94): never closed and resumed again until you do
  if (e && e.state !== "done" && e.state !== "failed") {
    if (e.state === "queued") put(x.address, { ...e, what: [...new Set([...e.what.split("、"), ...x.what.split("、")])].join("、"), ...(x.now ? { now: true } : {}) });
    return;
  }
  put(x.address, { state: "queued", at: Date.now(), tool: x.tool, name: x.name, what: x.what, ...(x.silent ? { silent: true } : {}), ...(x.now ? { now: true } : {}) });
}
// After a kit change (common.js reloadAfter): the agents it needs closed and opened again (list: [{ address, tool, name,
// what }]). Each is looked at first (relaunchFacts: one kit run started, one the phone drives … is only told);
// the rest are asked about once, or queued at once after 以後都直接做. -> address -> "queued" | "asked" | why not
// kit api 1.49's "hold" in each machine's kit status --json (office.conf hold=, a trading machine in market hours): the
// machine (null: this computer) -> its hold while inside it. kit lists no relaunch then; a change here offers none either (t1h)
const holds = new Map();
export const noteHold = (machine, hold) => holds.set(machine ?? null, typeof hold === "string" && hold ? hold.slice(0, 40) : null);
// kit status's relaunch rows with "by": "patrol" (kit's patrol closes and resumes those itself): machine (null: this
// computer) -> their addresses, as relaunchFromKit last read them. Never queued here too: two closing one cell
const patrolled = new Map();
const byPatrol = (addr) => [...patrolled.values()].some((s) => s.has(addr));
// kit mod 1.212 (#961): the cards are on another machine: its window restarts the cells of every machine but this one.
// Both windows see them: each closed t6 and typed a resume line, one of them into the Claude the other had just started
const theirs = (machine) => Boolean(machine && cardsOn());
export async function offerRelaunch(list) {
  const out = {}, go = [];
  for (const x of list) {
    if (byPatrol(x.address)) { out[x.address] = "patrol"; continue; }
    if (theirs(machineOf(x.address))) { out[x.address] = `由 ${cardsOn().on} 的 Herdr 重開`; continue; }
    const h = holds.get(machineOf(x.address));
    if (h) { out[x.address] = `那台在 hold=${h} 的時段裡（例如盤中），先不重開`; continue; }
    const f = await relaunchFacts(x.address, x.tool);
    if (f.why) out[x.address] = f.why; else go.push(x);
  }
  if (!go.length) return out;
  // kit api 1.49: relaunch=auto is kit's default (jay 12/7: 這種就自動換吧), kit status lists them and they're done without asking
  if (shared(RELAUNCH_AUTO) === true || apiAtLeast(null, 49)) { for (const x of go) { queue(x); out[x.address] = "queued"; } return out; }
  const rows = [...(shared(RELAUNCH_ASK)?.rows ?? []).filter((r) => !go.some((x) => x.address === r.address)), ...go];
  setShared(RELAUNCH_ASK, { at: Date.now(), rows });
  openOverlay({ mod: "kit", props: { role: "relaunch-ask" }, kind: "window", key: "kit-relaunch-ask", width: 460, height: 230 });
  for (const x of go) out[x.address] = "asked";
  return out;
}

// kit api 1.49: the agents kit status --json lists in "relaunch" (a kit sync anywhere changed what they read only when
// started) queued here as 以後都直接做 does. Not again after a try that failed (never a second try by itself), nor while one
// is under way; a done one listed again (2 minutes on: an older read) is a newer change. machine: their computer (null here)
export async function relaunchFromKit(rows, machine) {
  const list = Array.isArray(rows) ? rows : [];
  const at = (r) => (machine && !String(r.address).includes("/") ? `${machine}/${r.address}` : String(r.address));
  const mine = new Set(list.filter((r) => r?.address && r.by === "patrol").map(at));
  patrolled.set(machine ?? null, mine);
  // queued here before kit listed it (a change made here, offerRelaunch ran first): kit's patrol does it, not both
  for (const a of mine) if (all()[a]?.state === "queued") put(a, null);
  if (theirs(machine)) return;
  for (const r of list) {
    if (!r?.address || !r.tool || r.by === "patrol") continue;
    const address = at(r);
    const e = all()[address];
    if (e && !(e.state === "done" && Date.now() - e.at > 120000) && e.state !== "queued") continue;
    if (keptBg(address)) continue;
    if (!(await relaunchFacts(address, r.tool)).why) {
      const a = agents().find((x) => x.address === address);
      queue({ address, tool: r.tool, name: a ? agentName(a) : address, what: r.what || "設定", now: r.now === true });   // now: kit tab relaunch --now (kit api 1.74)
    }
  }
}

// #86: a Claude (or Codex, #1536) that stopped telling Herdr its status (OSC 7501) shows as its shell (hc: agent zsh, no status): the Kit
// panel hides it and sends to it go odd; closing it and resuming the same conversation fixes it. A live terminal here with
// claude, or a codex typed there by hand, in front and no status for 10 minutes running is queued (silent: its screen says when it waits), once per
// silence (seen again only after a status showed). Looked at once a minute (any copy); this computer only (another
// machine's Herdr looks after its own). A cell kit open waits in (GPT in a role's cell) is kit's to open again, never closed
// from here: its Claude would be back in it. shared SILENT: { at, seen: address -> { since, queued? } }
const SILENT = "kit.relaunch.silent", SILENT_EVERY = 60000, SILENT_FOR = 600000;
// it speaks again (a status between two looks): a later silence counts from its start
const unsee = (addr) => { const s = shared(SILENT); if (s?.seen?.[addr]) { const seen = { ...s.seen }; delete seen[addr]; setShared(SILENT, { ...s, seen }); } };
function silentTick(now, list) {
  if (KEPT.silentAt != null && now >= KEPT.silentAt && now - KEPT.silentAt < SILENT_EVERY) return;
  const s = shared(SILENT);
  KEPT.silentAt = s?.at ?? null;
  if (now - (s?.at ?? 0) < SILENT_EVERY) return;
  const seen = {};
  let terms = [];
  try { terms = isWindows() ? [] : terminals() ?? []; } catch {}
  for (const t of terms) {
    const addr = t?.address;
    const tool = toolInFront(t);
    if (!addr || String(addr).includes("/") || (t.state ?? "live") !== "live" || t.status || !tool) continue;
    const a = list.find((x) => x.address === addr);
    if (a?.status) continue;
    const was = s?.seen?.[addr] ?? { since: now };
    seen[addr] = was;
    if (was.queued || now - was.since < SILENT_FOR || all()[addr]) continue;
    queue({ address: addr, tool, name: a ? agentName(a) : `${t.title || TOOL_NAME[tool]}（${addr}）`, what: "狀態回報", silent: true });
    seen[addr] = { ...was, queued: true };
  }
  setShared(SILENT, { at: now, seen }); KEPT.silentAt = now;
}

// ---------- the steps (relaunchStep says which; any header's tick walks them, one copy at a time per agent) ----------
// not done, nothing touched: say why, forget it
function skip(e, why) {
  notify({ title: "沒有重開接回", level: "warning", timeout: 8000, body: `${e.name}：${why}。沒動它；${e.silent ? "要它再回報狀態" : `要讀到新的${e.what}`}，自己關掉再接回${e.id ? `（${byHand(e)}）` : ""}` });
  return null;
}
// closed, not back: the shell is there, the line to type is said (the header: 接不回, a click types it again)
// a toast goes by unseen (12/7: five tabs stayed at their shell): the supervisor is handed it too, to get that tab back.
// Gathered for 30 s (shared, any copy) and said once: five tabs failing together are one card, not five (relaunchTick)
const BOSS_Q = "kit.relaunch.boss", BOSS_WAIT = 30000;
// an item: { who, why, line } (line: the whole sentence for one tab alone, its resume line in it)
// the same tab for the same reason within 30 min: not handed over again (#94: one card a minute for t1cy's menu)
const BOSS_SENT = "kit.relaunch.boss.sent", BOSS_AGAIN = 1800000;
const tellBoss = (item) => {
  const now = Date.now(), k = `${item.who}\t${item.why}`, s = shared(BOSS_SENT) ?? {};
  if (now - (s[k] ?? 0) < BOSS_AGAIN) return;
  setShared(BOSS_SENT, { ...Object.fromEntries(Object.entries(s).filter(([, at]) => now - at < BOSS_AGAIN)), [k]: now });
  const q = shared(BOSS_Q); KEPT.bossEmpty = false; setShared(BOSS_Q, { at: q?.at ?? now, items: [...(q?.items ?? []), item] });
};
function bossFlush(now) {
  if (KEPT.bossEmpty) return;
  const q = shared(BOSS_Q);
  if (!q?.items?.length) { KEPT.bossEmpty = true; return; }
  if (now - (q.at ?? 0) < BOSS_WAIT) return;
  setShared(BOSS_Q, null); KEPT.bossEmpty = true;
  const it = q.items.map((x) => (typeof x === "string" ? { who: x, why: "", line: x } : x));   // (a string: queued by 1.62)
  const text = bossText(it);
  // kit office say refuses past 300 bytes; the herdr channel, else its own pick; failing: a toast, never nothing
  const say = (ch) => kit(["office", "say", ...ch, "--", text]).then((r) => { if (r?.code) throw new Error("say"); });
  say(["--channel", "herdr"]).catch(() => say([])).catch(() => notify({ title: "沒交給主管", level: "error", timeout: 0, body: text }));
}
// one tab: its whole line; several: names and why only (the resume line is in each header's 接不回), at most 300 bytes,
// those cut off counted (等 N 格)
export function bossText(it) {
  if (it.length === 1) return clip(it[0].line, 300);
  // info: not a failure (a silent Claude being closed and resumed, #86)
  // ask: it waits on an answer or a pick in its tab (a question, a menu), never a retry (#149)
  const bad = it.filter((x) => !x.info && !x.ask).length, asks = it.some((x) => x.ask);
  const head = bad === it.length ? `自動重開有 ${it.length} 格接不回：` : `自動重開 ${it.length} 格：`;
  const tail = (bad === it.length ? "。到各格按標題列「接不回」重試" : bad ? "。接不回的到各格按標題列「接不回」重試" : "")
    + (asks ? `${bad ? "；" : "。"}停在問題或選單上的，到那一格回答` : "");
  let body = "";
  for (let i = 0; i < it.length; i++) {
    const part = `${i ? "、" : ""}${it[i].who}${it[i].why ? ` ${it[i].why}` : ""}`, rest = it.length - i - 1;
    if (bytes(head + body + part + (rest ? `…等 ${rest} 格` : "") + tail) > 300) return clip(`${head}${body}…等 ${it.length - i} 格${tail}`, 300);
    body += part;
  }
  return head + body + tail;
}
const bytes = (s) => { let b = 0; for (const ch of s) { const c = ch.codePointAt(0); b += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; } return b; };
// at most N bytes of UTF-8, … at the end when cut (the 自動重開 line is in each tab's header anyway)
function clip(s, n) {
  let b = 0, o = "";
  for (const ch of s) {
    const c = ch.codePointAt(0), w = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    if (b + w > n - 3) return `${o}…`;
    b += w; o += ch;
  }
  return s;
}
const who = (e, addr) => (String(e.name).includes(addr) ? e.name : `${e.name}（${addr}）`);
// stop: it waits on you (a menu only you answer): said as 等你選, never 重試 (t56k, #94)
function failed(addr, e, why, cmd, stop = null) {
  tellBoss({ who: who(e, addr), why, ...(stop ? { ask: true } : {}), line: stop ? `等 jay 選：${who(e, addr)}${why}` : `接回失敗：${who(e, addr)}${why}。${cmd ? "到那一格按標題列「接不回」重試" : "請到那一格自己接回"}` });   // (not the whole resume line: t56k, #91)
  notify({ title: stop ? "等你選" : "接不回", level: stop ? "warning" : "error", action: { name: "pane.focus", args: { terminal: addr } },
    body: stop ? `${e.name}：${why}。點這則跳到那一格` : `${e.name}：${why}。對話紀錄在磁碟上；${cmd ? "標題列「接不回」按一下重試（右鍵複製接回指令）" : "在那一格自己接回"}` });
  return { state: "failed", at: Date.now(), tool: e.tool, name: e.name, what: e.what, id: e.id ?? null, why, cmd: cmd ?? null, ...(stop ? { stop } : {}) };
}
// closing, it asks whether to send Anthropic a feedback report: not answered for you; 接不回 with why (stop: the header's 等你選)
// its background work (a schedule, a background shell) would end with it: Esc keeps it, this relaunch skipped, the tab told
// to restart itself when it can (#155: an /exit then Enter would have killed a tab's scheduled check)
// (1.257) and not again for 30 min: kit still lists it, queued again at once it was sent /exit and told four times in a minute
const KEPT_BG = "kit.relaunch.kept", KEPT_FOR = 1800000;
const keptBg = (addr) => Date.now() - (shared(KEPT_BG)?.[addr] ?? 0) < KEPT_FOR;
const hold30 = (addr) => { const now = Date.now(); setShared(KEPT_BG, { ...Object.fromEntries(Object.entries(shared(KEPT_BG) ?? {}).filter(([, at]) => now - at < KEPT_FOR)), [addr]: now }); };
async function kept(addr, e) {
  hold30(addr);
  await keys(addr, "esc");
  await send(addr, `[kit 自動重開] 你還有背景工作（排程、背景 shell）在跑，這次沒有關你。要讀到新的${e.what}，自己找空檔重開；排程先改成卡上的 --wait time:，重開才不會丟`);
  return skip(e, "它還有背景工作在跑：按了 Esc 留下，已告訴那格自己找時間重開");
}
const stopped = (addr, e) => failed(addr, e, "停在 Claude 的問題回報選單：送不送你決定，選完它就關掉", byHand(e), "feedback");
// it came back and asks something before its prompt: said once (never answered for you); done once the question is gone
// Claude's "Do you trust the files in this folder?": trusting a folder is jay's (never an agent's), and a home folder's
// trust Claude does not keep, so a tab opened in ~ asks again each time it comes back (#82: home/t1h, every relaunch)
const TRUST_Q = /trust the files|trust this folder|信任/i;
function asking(addr, e, q) {
  if (e.state === "asking") return { ...e, lock: 0 };
  const trust = TRUST_Q.test(q ?? "");
  tellBoss({ who: who(e, addr), why: "停在問題上", ask: true, line: trust
    ? `接回了但停在「信任這個資料夾」：${who(e, addr)}要站長本人到那一格選 Yes（放寬信任，agent 不能代答）；它開在家目錄的話 Claude 不會記住，每次重開都會再問，長久解是改開在自己的專案資料夾`
    : `接回了但停在問題上：${who(e, addr)}在問：${q || "（看那一格）"}，沒人回答它不會動` });
  notify({ title: "接回了，在問你", level: "warning", action: { name: "pane.focus", args: { terminal: addr } },
    body: trust ? `${e.name} 接回了，在問要不要信任這個資料夾。這要你本人到那一格選；開在家目錄的格每次重開都會再問` : `${e.name} 接回了，但它在問你：${q || "（看那一格）"}。請到那一格回答` });
  return { ...e, state: "asking", question: q, lock: 0 };
}
const STEPS = {
  timeout: (_a, e) => skip(e, "等了 30 分鐘它還沒停下來"),
  clear: () => null,
  async begin(addr, e) {
    const g = await getJson(addr);
    if (g && helpersWork(g) && !e.now) return { ...e, helpers: true, lock: 0 };   // a helper of it still works: later (the header says so), unless asked for now
    if (e.helpers) e = { ...e, helpers: false };
    const f = await relaunchFacts(addr, e.tool, g);
    if (f.p?.busy && !e.limited) return { ...e, lock: 0 };
    if (f.why) return skip(e, f.why);
    if (await kitAt(addr)) return { ...e, lock: 0 };   // later, if it is still there to restart then
    setShared(reloadKey(addr), null);   // what waited to be typed in: the resumed conversation reads it all anyway
    const first = e.tool === "codex" ? "/status" : QUIT_TEXT[e.tool];
    let up = false;
    if (e.limited && e.tool === "claude") {
      const s = await screen(addr);
      // (1.176) Claude's limit menu "1. Stop and wait for limit to reset / 2. Switch to extra usage": Enter only with the cursor
      // on 1 (2 spends money); the next tick finds its empty prompt
      if (/❯ *1\. *Stop and wait for limit to reset/.test(s.split("\n").slice(-12).join("\n"))) { await keys(addr, "enter"); return { ...e, lock: 0 }; }
      // (1.175) its /exit menu up already (an /exit before): not typed again, the enter step answers it
      up = backgroundMenu(s);
      // (1.176) the status says nothing at its limit: anything else than its empty prompt (a menu on another choice, words in
      // its box) is not typed into (an Enter after /exit would pick that choice); held, given up after the 30 minutes
      if (!up && !screenWaits(s, e.tool)) return { ...e, lock: 0 };
    }
    if (!up && !(await (e.tool === "codex" ? say(e, addr, first) : typeQuit(addr, e.tool)))) return skip(e, `${first} 沒送出去`);
    if (e.silent) tellBoss({ who: who(e, addr), why: `${NAME[e.tool]} 沒回報狀態，自動重開接回`, line: `${who(e, addr)}：${NAME[e.tool]} 沒回報狀態 10 分鐘以上，自動重開接回同一個對話`, info: true });
    return { ...e, state: e.tool === "codex" ? "status" : "quitting", id: f.p.id, tab: await kitTab(addr), sent: Date.now(), build: BUILD, lock: 0 };
  },
  async read(addr, e) {   // Codex: its id from /status, then /quit
    // (#1511) Codex 0.180: /status is a page of tabs over its input box, the id on the last one: on to the next tab each round,
    // the page closed before /quit is typed
    const s = await screen(addr), page = statusPage(s), id = e.talk ?? statusId(s);
    if (!id) { if (page) await keys(addr, "right"); return { ...e, lock: 0 }; }
    if (page) { await keys(addr, "esc"); return { ...e, talk: id, lock: 0 }; }
    if (!(await say(e, addr, QUIT_TEXT.codex))) return skip({ ...e, id }, "/quit 沒送出去");
    return { ...e, state: "quitting", id, sent: Date.now(), lock: 0 };
  },
  async enter(addr, e) {   // Claude's menu after /exit; its feedback question: left to you (#94); its background work: kept (#155)
    if (e.byKit) return null;   // what stands there now is what kit opened, not the one told to quit: no key into it
    const s = await screen(addr);
    // (1.175) at its usage limit its background work is stuck as it is: its first choice, Exit and stop tasks (only that one)
    if (backgroundMenu(s) && e.limited && /❯ *1\. *Exit and stop tasks/.test(s)) { await keys(addr, "enter"); return { ...e, menu: true, bgStopped: true, lock: 0 }; }
    if (backgroundMenu(s)) return kept(addr, e);
    if (feedbackMenu(s)) return stopped(addr, e);
    // it got a message between the check and /exit and asks (a permission, trust): an Enter here is jay's Yes (t10v, #492)
    if (questionOn(s) != null) return failed(addr, e, "打了 /exit 後停在權限、信任或問題提示上：要你選，沒有按 Enter", byHand(e), "question");
    await keys(addr, "enter"); return { ...e, menu: true, lock: 0 };
  },
  async type(addr, e) {
    if (await kitAt(addr)) return { ...e, byKit: true, lock: 0 };   // kit opens what comes next; when it let go and nothing is there, the line is typed then
    const text = await screen(addr);
    // once more right before typing: its shell in front and no agent saying its status (the agent still runs: never typed into it, #91)
    const g = await getJson(addr);
    if (!g || shellBack(g) !== true || g.status) return skip(e, "看起來還沒關掉（它還在跑，或讀不到那一格），沒有打接回指令");
    if (e.tab === null) return failed(addr, e, "讀不到那台的 kit tab list，不知道它是不是 kit 開的格，沒有打接回指令（打錯會開在別的資料夾）", plainByHand(e.tool, e.id));
    const r = parseResume(e.tool, text), by = byHand(e);
    if (!r) return failed(addr, e, "畫面上找不到它印的接回指令", by);
    if (r.id !== e.id) return failed(addr, e, "畫面上的接回指令不是原本那個對話，沒有打", by);
    const cmd = resumeTyped(e.tool, e.tab ? tabResume(e.tool, r.cmd) : r.cmd, g);   // its shell's way (#151)
    if (!resumeTold(e.tool, text) && !(await typeLine(addr, cmd))) return failed(addr, e, "接回指令沒打進去", cmd);
    return { ...e, state: "starting", cmd, sent: Date.now(), lock: 0 };
  },
  async menu(addr, e) {   // Codex: its update menu, as it opens
    if (updateMenu(await screen(addr))) { await keys(addr, "esc"); return { ...e, esc: true, lock: 0 }; }
    return { ...e, esc: Date.now() - e.sent > 8000, lock: 0 };
  },
  async look(addr, e) {   // not waiting yet: a question in front of its prompt?
    const text = await screen(addr), q = questionOn(text);
    if (q != null) return asking(addr, e, q);
    // its status may never come (a resumed Claude stays silent, #86): its own program in front, its empty prompt for 10 s: back (#91)
    return Date.now() - (e.sent ?? 0) >= 10000 && screenWaits(text, e.tool) ? STEPS.check(addr, e) : { ...e, lock: 0 };
  },
  async check(addr, e) {
    const text = await screen(addr), q = questionOn(text);
    if (resumeFailed(text)) return failed(addr, e, "它說找不到這個對話", e.cmd);
    if (q != null) return asking(addr, e, q);
    if (e.silent) unsee(addr);
    notify({ title: "已接回", level: "success", timeout: 5000, body: `${e.name} 已接回同一個對話，${e.silent ? "又會回報狀態了" : `新的${e.what}已經可以用`}${e.bgStopped ? "；它停在額度上時的背景工作（背景 shell、子 agent）關的時候停掉了，要的話叫它重跑" : ""}` });
    return { state: "done", at: Date.now(), tool: e.tool, name: e.name, what: e.what };
  },
  async fail(addr, e) {
    if (e.byKit && e.state === "quitting") return null;
    if (e.state === "status") { if (statusPage(await screen(addr))) await keys(addr, "esc"); return skip(e, "找不到 Codex 的對話 id"); }
    if (e.state === "quitting") { const s = await screen(addr); if (backgroundMenu(s)) return kept(addr, e); if (feedbackMenu(s)) return stopped(addr, e); }
    // (1.304, #1434) nor again for 30 min: whatever kept it open is there still, and kit lists it until it is restarted (t12
    // 12/30: /exit every 35 s for 18 minutes)
    if (e.state === "quitting") hold30(addr);
    if (e.state === "quitting") return skip(e, `打了 ${QUIT_TEXT[e.tool]}，30 秒還沒關掉，不再動它（看一下那一格）`);
    if (e.state === "asking") return failed(addr, e, "回答它的問題後它關掉了", e.cmd);
    if (e.silent && Date.now() - (e.sent ?? 0) > 60000) return failed(addr, e, "接回後 60 秒還是沒回報狀態", e.cmd);
    return failed(addr, e, "接回的程式沒有起來", e.cmd);
  },
};
async function act(addr, e, step) {
  const lock = Date.now() + 120000;   // while hc types (it waits for a draft up to a minute) and reads
  put(addr, { ...e, lock });
  let next;
  try { next = await STEPS[step](addr, e); } catch (err) { next = e.state === "queued" ? skip(e, `出錯了（${err?.message ?? err}）`) : failed(addr, e, `出錯了（${err?.message ?? err}）`, e.cmd ?? byHand(e)); }
  if (all()[addr]?.lock === lock) put(addr, next);
}
// every relaunch's next step; from every header's tick (1.5 s)
export function relaunchTick(now = Date.now()) {
  bossFlush(now);
  let list = [];
  try { list = agents() ?? []; } catch {}
  silentTick(now, list);
  for (const [addr, e] of Object.entries(all())) {
    if (!e || (e.lock ?? 0) > now) continue;
    const a = list.find((x) => x.address === addr), status = a ? statusOf(a) : null;
    // one half done when Herdr (or this mod) started again: never carried on by itself
    if (["status", "quitting", "starting"].includes(e.state) && e.build !== BUILD) {
      if (e.state === "status") { put(addr, skip(e, "Herdr 重開了")); continue; }
      // its screen first: stopped on the feedback menu it is 等你選, not 重試 (#94); its resume line typed and its own
      // program at its prompt or saying its status (not its shell): back while this mod reloaded, 已接回, not 接不回
      // (#707: 8 at once when the kit mod updated mid-relaunch, all of them back); quit to its shell, its resume line not
      // typed yet: carried on (STEPS.type checks its shell and the id on its screen again before typing, t56k #707)
      const lock = now + 30000; put(addr, { ...e, lock });
      Promise.all([screen(addr), getJson(addr)]).then(async ([s, g]) => {
        if (all()[addr]?.lock !== lock) return;
        if (feedbackMenu(s)) return put(addr, stopped(addr, e));
        if (e.state === "quitting" && g && shellBack(g) === true && !g.status) return put(addr, { ...e, build: BUILD, lock: 0 });
        if (e.state === "starting" && g && shellBack(g) === false && (status || screenWaits(s, e.tool))) { const r = await STEPS.check(addr, e); if (all()[addr]?.lock === lock) put(addr, r); return; }
        // (#1512) not its shell in front, no status yet: still opening. Watched on as if just typed, its own time limit says 接不回
        if (e.state === "starting" && shellBack(g) !== true) return put(addr, { ...e, build: BUILD, sent: Date.now(), lock: 0 });
        put(addr, failed(addr, e, "Herdr 重開了，做到一半停下來", e.cmd ?? byHand(e)));
      });
      continue;
    }
    if (e.state === "queued" || e.state === "done") {
      // now (kit tab relaunch --now): asked for at once, not held for your being in that pane
      const typing = !e.now && Boolean(a?.focused || focused()?.terminal === addr) && window()?.active !== false, busy = compactLive(shared(compactKey(addr)));
      if (e.silent && e.state === "queued" && status) { put(addr, null); unsee(addr); continue; }   // it speaks again: nothing to do
      // silent: no status to wait for; its screen says whether it waits (not read while you type there, nor past the 30 min)
      if (e.silent && e.state === "queued" && !typing && now - (e.at ?? 0) <= RELAUNCH_QUEUED) {
        const lock = now + 30000;
        put(addr, { ...e, lock });
        screen(addr).then((text) => {
          if (all()[addr]?.lock !== lock) return;
          const step = relaunchStep(e, { status: screenWaits(text, e.tool) ? "idle" : null, busy, typing }, now);
          if (step) act(addr, { ...e, lock: 0 }, step); else put(addr, { ...e, lock: now + 5000 });
        });
        continue;
      }
      // (1.173, #601) stopped at its usage limit (core's error; Herdr shows it blocked): its screen says so -> restarted as if it waited (kit switched its account)
      // (past the 30 minutes: relaunchStep below says timeout, as for any other)
      if (e.state === "queued" && status === "blocked" && !typing && !busy && now - (e.at ?? 0) <= RELAUNCH_QUEUED) {
        const lock = now + 30000;
        put(addr, { ...e, lock });
        screen(addr).then((text) => {
          if (all()[addr]?.lock !== lock) return;
          const lim = screenLimited(text), step = relaunchStep(e, { status: lim ? "idle" : status, busy, typing }, now);
          // (1.175) its sub-agents run on the same used-up account: they never finish, nor does the turn Claude says is busy
          if (step) act(addr, { ...e, lock: 0, ...(lim ? { now: true, limited: true } : {}) }, step); else put(addr, { ...e, lock: now + 5000 });
        });
        continue;
      }
      const step = relaunchStep(e, { status, busy, typing }, now);
      if (step) act(addr, e, step);
      continue;
    }
    // the rest look at the terminal first (is its shell in front?)
    const lock = now + 30000;
    put(addr, { ...e, lock });
    getJson(addr).then((g) => {
      if (all()[addr]?.lock !== lock) return;
      const step = relaunchStep(e, { status, shell: g ? shellBack(g) : null }, now);
      if (step) act(addr, { ...e, lock: 0 }, step); else put(addr, { ...e, lock: 0 });
    });
  }
}
// 現在重開 (#492 actions 144, 145): kit tab relaunch TAB --now on its machine (kit keeps the asking, kit status says it
// back as now), and marked here at once: not held for your being in that pane nor for its subagents at work. A prompt,
// words in its box, work of its own still hold it. -> words, or null when asked
export async function relaunchNow(addr) {
  if (all()[addr]?.state !== "queued") return "它沒有在等重開";
  const m = machineOf(addr);
  if (!apiAtLeast(m, 74)) return "那台的 kit 太舊（要 kit api 1.74），先 kit self-update";
  const r = await kit(["tab", "relaunch", String(addr).split("/").pop(), "--now"], 30000, m).catch((x) => ({ code: 1, err: String(x?.message ?? x) }));
  if (r?.code !== 0) return String(r?.err || r?.out || "").trim().split("\n")[0] || "kit tab relaunch 沒成功";
  const e = all()[addr];
  if (e?.state === "queued") put(addr, { ...e, now: true });
  return null;
}
// 接不回's click: type the line again in that pane (only while its shell is in front) -> words, or null when typed
export async function relaunchRetry(addr) {
  const e = all()[addr];
  if (e?.state !== "failed" || !e.cmd) return "沒有接回指令可以打";
  const g = await getJson(addr);
  if (!g || !shellBack(g)) return "那一格現在不是 shell，沒有打";
  if (!(await typeLine(addr, e.cmd))) return "沒打進去";
  put(addr, { ...e, state: "starting", sent: Date.now(), build: BUILD, lock: 0 });
  return null;
}

// ---------- role "relaunch-ask": the one question per kit change ----------
export class RelaunchAsk {
  constructor(role) { this.role = role; }
  init() {}
  close() {}
  answer(how) {
    const rows = shared(RELAUNCH_ASK)?.rows ?? [];
    setShared(RELAUNCH_ASK, null);
    if (how === "always") setShared(RELAUNCH_AUTO, true);
    if (how !== "no") for (const x of rows) queue(x);
    closeOverlay(props()?.overlay);
  }
  render() {
    const t = theme(), z = fs(), rows = shared(RELAUNCH_ASK)?.rows ?? [];
    const box = v_flex().size_full().p(14).gap(8).bg(t.surface).text_size(z - 1).text_color(t.foreground);
    if (!rows.length) return box.child(div().text_color(t.muted).child("沒有要重開的 agent"))
      .child(h_flex().child(btn(t, z, "rl-close", "關掉", { small: true, on: () => closeOverlay(props()?.overlay) })));
    return box
      .child(div().font_semibold().child("kit 的改動要重開才讀得到"))
      .children(rows.map((x) => div().whitespace_normal().child(`${x.name}（${TOOL_NAME[x.tool] ?? x.tool}）要重開才讀得到新的${x.what}：等它這一輪做完，自動關掉再接回同一個對話`)))
      .child(div().whitespace_normal().text_size(z - 2).text_color(t.muted)
        .child("接回後，這次對話裡給過的「這次都允許」要再給一次；它還有背景工作時會等做完。在做事、等你回答或你正在那格打字時先等"))
      .child(h_flex().gap(6).pt(4)
        .child(btn(t, z, "rl-yes", "好", { small: true, kind: "primary", on: () => this.answer("yes") }))
        .child(btn(t, z, "rl-always", "以後都直接做", { small: true, on: () => this.answer("always") }))
        .child(btn(t, z, "rl-no", "這次不要", { small: true, on: () => this.answer("no") })));
  }
}
