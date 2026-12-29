// #1124 (jay 12/24 「以前就是這樣啊」): typing to root's cell from this computer, as to any other cell. The panel gives no
// right to: it opens a tab that runs `~/.local/bin/root-open root/t13`, a plain terminal; home's gate lets that one connection in
// once the owner's phone has signed it, and cuts it when the time is up. That program says how it stands in its own
// terminal's labels, which are only shown here:
//   kit.root = root/t13   kit.root.state = wait | open | back (the line dropped, it is getting it back: still let in) | closed   kit.root.until = epoch seconds   kit.root.pair = 4 digits
import { exec, hc, run, window, spaces, readTextFile, terminals as hostTerminals, notify } from "herdr";
import { isWindows, once, clean, shared, setShared, isRootTab, isRootTabAny, homeDir, rootProgram as program } from "./common.js";
import { openTab, agentIcon } from "./place.js";

const CELL = /^root\/t[0-9a-z]+$/, CAN_EVERY = 600000;
export const CAN_SOON = 30000;
// a label alone is not it, any program here can set one: the terminal has to have been opened to run just that, for that cell
const isTab = (x, cell, is = isRootTab) => (x.state ?? "live") === "live" && is(x) && x.argv.at(-1) === cell;
const terminals = () => once("terminals", hostTerminals) ?? [];
// how the tab in this terminal (another computer's too, as its header shows) stands -> { cell, state, until, pair }, null: not one
export function rootState(terminal) {
  const x = terminals().find((x) => x.address === terminal), l = x?.labels, cell = l?.["kit.root"];
  if (!x || !isTab(x, cell, isRootTabAny)) return null;
  const sec = Number(l["kit.root.until"]), until = Number.isFinite(sec) && sec > 0 ? sec * 1000 : null, pair = l["kit.root.pair"], said = l["kit.root.state"];
  // past its time it is closed, whatever a program that died there last said
  const state = said === "open" && until && until <= Date.now() ? "closed" : ["wait", "open", "back", "closed"].includes(said) ? said : "wait";
  const on = shared(ON), grant = on?.list?.find((entry) => entry.cell === nameIn(cell));
  // Before the first list a tab can speak for itself. Afterwards an open tab must agree with home.
  const uncertain = (state === "open" || state === "back") && (unread(on, cell) || expired(grant)
    || (state === "open" && (grant?.connected === false || (Array.isArray(on?.list) && !grant))));
  const deadline = grant?.until && (!until || grant.until < until) ? grant.until : until;
  return { cell, state, uncertain, until: deadline, pair: /^\d{4}$/.test(pair ?? "") ? pair : null };
}
// a tab to TYPE in: this computer's, or one on the computer named in ~/.config/herdr-root/typing-from (jay 12/24 「air也要可以輸入啊」):
// one line, `<that machine> <the program's full path there>`, put there by hand; no such file: nothing more here. The machine, the
// path and the cell all have to be those: any computer could show a tab that says it is root's, and what is typed for root would
// go to it (security). Two of them: the one that is open while home says one is, else none (rootTwo says so)
const tabsTo = (cell) => terminals().filter((x) => x.labels?.["kit.root"] === cell && isTab(x, cell, (x) => isRootTab(x)
  || Boolean(can.from) && x.address?.startsWith(`${can.from.machine}/t`) && x.argv?.at(-2) === can.from.program));
export function rootTab(cell) {
  const all = tabsTo(cell), open = () => ((shared(ON)?.list ?? []).some((x) => x.cell === nameIn(cell)) ? all.filter((x) => ["open", "back"].includes(rootState(x.address)?.state)) : []);
  const one = all.length > 1 ? open() : all;
  return one.length === 1 ? one[0].address : null;
}
export const rootTwo = (cell) => !rootTab(cell) && tabsTo(cell).length > 1;
export const TWO = "有兩個打字的分頁，先關掉一個";
// the tab its row in the left column follows (lit, its status): this computer's, else another's
export const rootTabAny = (cell) => rootTab(cell) ?? terminals().find((x) => x.labels?.["kit.root"] === cell && isTab(x, cell, isRootTabAny))?.address ?? null;
// ends the program, so its tab goes, on whichever computer it is; what home let in stays as it was
export const closeRootTabs = (cell) => { for (const x of terminals()) if (isTab(x, cell, isRootTabAny)) run("terminal.kill", { terminal: x.address, confirmed: true }); };
const two = (n) => String(n).padStart(2, "0");
export const hourOf = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const UNKNOWN = "打字權與連線狀態未知";
export const rootWords = (r) => (r.uncertain ? UNKNOWN : r.state === "open" ? r.until ? `可以打字，最長到 ${hourOf(r.until)}` : "可以打字，按「停止打字」才停" : r.state === "back" ? "斷線了，正在自己接回來" : r.state === "closed" ? "停了，現在打不進去" : `到手機按一次指紋${r.pair ? `，號碼 ${r.pair}` : ""}`);

// whether it can be asked for at all: by this computer, else by the one in typing-from (home still lets in that one only, and the
// phone signs). No such program, not reached, refused: no button. Asked every 10 minutes while root's page or the left column is
// shown; after a no, again when that page opens (soon 0) and every 30 s on it: a computer just set up kept
// its old no, with no button, for 10 minutes. Every copy shares the answer. on: the machine its tab opens on, null: this one. why: what to say when the other can't be asked
const can = { ok: false, at: 0, busy: false, cells: [], on: null, from: null, why: null };
export const cantWhy = () => can.why;
export const canOpen = (cell) => can.ok && can.cells.includes(cell);
export function canTick(cx, now = Date.now(), soon = CAN_EVERY) {
  if (isWindows() || can.busy || now - can.at < (can.ok ? CAN_EVERY : soon)) return;
  can.busy = true;
  cx.spawn(async (cx) => {
    const was = JSON.stringify([can.ok, can.from, can.why]); let data = null, on = null, why = null;
    try { data = JSON.parse((await exec(program(), ["--can", "--json"], { timeout: 20000 })).stdout); } catch {}
    const [, machine, prog] = /^([\w.-]+) (\/[\w./-]+\/root-open)\s*$/.exec(String(await readTextFile(`${homeDir()}/.config/herdr-root/typing-from`).catch(() => null) ?? "")) ?? [];
    can.from = machine ? { machine, program: prog } : null;
    if (data?.ok !== true && machine) {
      on = machine; data = null;
      try { data = JSON.parse((await hc(["exec", "--on", machine, "--timeout", "10", "--", prog, "--can", "--json"])).stdout); } catch {}
      if (data?.ok !== true) why = `叫不到 ${machine}`;
    }
    Object.assign(can, { busy: false, at: Date.now(), ok: data?.ok === true, cells: Array.isArray(data?.cells) ? data.cells : [], on, why });
    if (JSON.stringify([can.ok, can.from, can.why]) !== was) cx.notify();
  });
}
let openedAt = 0;   // (a tab says it is one a moment after it opens: pressed twice, one tab)
export async function openRoot(cell, name) {
  if (!CELL.test(cell) || !canOpen(cell) || Date.now() - openedAt < 5000) return;
  const all = (spaces() ?? []).filter((s) => (s.machine ?? null) === can.on), space = (all.find((s) => s.active) ?? all[0])?.id;
  if (can.on && !space) return notify({ title: "開不了分頁", body: `先在左邊開一個 ${can.on} 的 space，再按一次`, level: "error", timeout: 8000 });   // (without one it would open on this computer)
  openedAt = Date.now();
  try { openTab({ name, ...(space ? { space } : {}), argv: [can.on ? can.from.program : program(), cell] }, await agentIcon("server-root").catch(() => null)); }
  catch (e) { notify({ title: "開不了分頁", body: /no space/.test(String(e?.message ?? e)) ? "先在左邊開一個 space，再按一次" : String(e?.message ?? e), level: "error", timeout: 8000 }); }
}

// Once let in it may stay so with no tab here (jay 12/24 「都可以一直開通」): whether it is, as home's record says, asked again
// every 30 s while the left column is there, and 停止打字: home drops the record, then the line. The two calls the phone makes, as
// separate words, no shell; neither can let anyone in; one at a time, 10 s at most. Not read (home gone, refused, an older
// one): never taken for closed (t9): said so where this computer may ask to type (rootUnread), and what was last seen open
// keeps its 停止打字. A home never read is asked again every 10 minutes.
// { list, stale, unconfirmed }, written only when it changed: Herdr then draws every part that shows it. closing (the cell 停止打字 was pressed for) is
// this module's only: kept there, a reload in the middle would leave 停止中… for good
const ON = "kit.root.on", GATE = ["exec", "--on", "home", "--timeout", "10", "--", "/usr/local/bin/herdr-root-key-send"], SEEN_EVERY = 30000;
const ask = { at: 0, busy: false, read: false, round: 0 };
let closing = null;
const put = (v) => { const was = shared(ON), next = { ...was, ...v }; if (JSON.stringify(was ?? null) !== JSON.stringify(next)) setShared(ON, next); };
async function gate(...args) {
  const r = await hc([...GATE, ...args]); let j = null;
  try { j = JSON.parse(r?.stdout); } catch {}
  if (j?.ok !== true) throw new Error(clean(String(j?.why || r?.stderr || "home 沒說原因")).slice(0, 200));
  return j;
}
const nameIn = (cell) => cell.split("/").pop();
const expired = (grant) => grant?.until != null && grant.until <= Date.now();
// may this root cell be typed to now -> { from, until, stale, closing }, null: no. A tab here that says so counts before home is asked
export function rootOn(cell) {
  const s = shared(ON), x = (s?.list ?? []).find((x) => x.cell === nameIn(cell)), at = rootTab(cell), mine = at && rootState(at);
  if (x && !expired(x)) return { from: x.from, until: x.until, connected: x.connected, stale: unread(s, cell), closing: closing === cell };
  return ["open", "back"].includes(mine?.state) ? { from: null, until: mine.until, stale: unread(s, cell), closing: closing === cell } : null;
}
// A grant can outlive the tab. Only an open connection can be described as ready.
export function rootBrief(cell, on, detail = false) {
  const at = rootTab(cell) ?? (canOpen(cell) ? null : rootTabAny(cell)), tab = at && rootState(at), state = tab?.state;
  if (rootUnread(cell) || tab?.uncertain) return UNKNOWN;
  if (state === "back") return "斷線了，正在自己接回來";
  const from = on.from && (detail || (!canOpen(cell) && !rootTab(cell))) ? `${on.from} ` : "";
  if (state === "open") return from + (detail ? rootWords(tab) : "可以打字");
  const ended = on.connected === false || state === "closed" || (!at && terminals().some((x) => x.state === "finished" && isRootTabAny(x)
    && x.labels?.["kit.root"] === cell && x.argv.at(-1) === cell));
  return from + (ended ? "打字權已開，未連線" : "打字權已開，連線未知");
}
// home couldn't be read, on a computer that may ask to type there: not known whether it is open
const unread = (s, cell) => s?.stale === true || Boolean(s?.unconfirmed?.includes(cell));
export const rootUnread = (cell) => unread(shared(ON), cell) && (canOpen(cell) || Boolean(rootOn(cell)));
export const UNREAD = "看不到有沒有開著";
export function onTick(cx, now = Date.now()) {
  if (ask.busy || now - ask.at < (ask.read ? SEEN_EVERY : CAN_EVERY) || once("window", window)?.visible === false) return;
  Object.assign(ask, { busy: true, at: now });
  const round = ask.round;
  cx.spawn(async () => {
    try {
      const { list } = await gate("open-list");
      ask.read = true;
      if (round !== ask.round) return;
      if (!Array.isArray(list)) throw new Error("open-list");
      const grants = list.filter((x) => x?.state === "open" && /^t[0-9a-z]+$/.test(x.cell ?? ""))
        .map((x) => ({ cell: x.cell, connected: x.connected, from: String(x.from ?? "").replace(/[^\w. -]/g, "").trim().slice(0, 40), until: Number(x.until) > 0 ? Number(x.until) * 1000 : null }));
      put({ stale: false, list: grants, unconfirmed: [] });
    } catch { if (round === ask.round) put({ stale: true }); }
    finally { ask.busy = false; }
  });
}
export async function closeRoot(cell, cx) {
  if (!CELL.test(cell) || closing) return;
  closing = cell; cx.notify();
  try {
    await gate("open-close", nameIn(cell));
    ask.round++;   // (a list asked for before this still has it)
    const s = shared(ON);
    put({ list: (s?.list ?? []).filter((x) => x.cell !== nameIn(cell)), unconfirmed: (s?.unconfirmed ?? []).filter((c) => c !== cell) });
    closeRootTabs(cell);   // another computer's too: it stayed there with nothing left to press (jay 12/24 「要怎麼關掉」)
  } catch (e) {
    ask.round++;   // a read started before the stop cannot settle its outcome
    put({ unconfirmed: [...new Set([...(shared(ON)?.unconfirmed ?? []), cell])] });
    notify({ title: "未確認已停止，請重試", body: String(e?.message ?? e), level: "error", timeout: 8000 });
  }
  closing = null; cx.notify();
}
