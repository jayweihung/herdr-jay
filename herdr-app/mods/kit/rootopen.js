// #1124 (jay 12/24 「以前就是這樣啊」): typing to root's cell from this computer, as to any other cell. The panel gives no
// right to: it opens a tab that runs `~/.local/bin/root-open root/t13`, a plain terminal; home's gate lets that one connection in
// once the owner's phone has signed it, and cuts it when the time is up. That program says how it stands in its own
// terminal's labels, which are only shown here:
//   kit.root = root/t13   kit.root.state = wait | open | closed   kit.root.until = epoch seconds   kit.root.pair = 4 digits
import { exec, terminals as hostTerminals, notify } from "herdr";
import { homeDir, isWindows, once, slash } from "./common.js";
import { openTab, agentIcon } from "./place.js";

const CELL = /^root\/t[0-9a-z]+$/, CAN_EVERY = 600000;
// its program, where its setup puts it (on Macs only; not on Herdr's PATH)
const program = () => `${slash(homeDir())}/.local/bin/root-open`;
// a label alone is not it, any program here can set one: the terminal has to have been opened to run just that, for that cell
const isTab = (x, cell) => (x.state ?? "live") === "live" && !x.address.includes("/") && CELL.test(cell ?? "") && x.argv?.at(-1) === cell && x.argv.at(-2) === program();
const terminals = () => once("terminals", hostTerminals) ?? [];
// how the tab in this terminal stands -> { cell, state, until, pair }, null: not one
export function rootState(terminal) {
  const x = terminals().find((x) => x.address === terminal), l = x?.labels, cell = l?.["kit.root"];
  if (!x || !isTab(x, cell)) return null;
  const sec = Number(l["kit.root.until"]), until = Number.isFinite(sec) && sec > 0 ? sec * 1000 : null, pair = l["kit.root.pair"], said = l["kit.root.state"];
  // past its time it is closed, whatever a program that died there last said
  const state = said === "open" && until && until < Date.now() ? "closed" : ["wait", "open", "closed"].includes(said) ? said : "wait";
  return { cell, state, until, pair: /^\d{4}$/.test(pair ?? "") ? pair : null };
}
// this computer's tab for that root cell -> its terminal's address, or null
export const rootTab = (cell) => terminals().find((x) => x.labels?.["kit.root"] === cell && isTab(x, cell))?.address ?? null;
const two = (n) => String(n).padStart(2, "0");
export const hourOf = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const rootWords = (r) => (r.state === "open" ? `可以打字${r.until ? `，最長到 ${hourOf(r.until)}` : ""}` : r.state === "closed" ? "關了，現在打不進去" : `到手機按一次指紋${r.pair ? `，號碼 ${r.pair}` : ""}`);

// whether this computer can ask for it at all (no such program, or a computer home doesn't know: no button). Asked every 10 minutes
// while root's page is shown; every copy shares the answer
const can = { ok: false, at: 0, busy: false, cells: [] };
export const canOpen = (cell) => can.ok && can.cells.includes(cell);
export function canTick(cx, now = Date.now()) {
  if (isWindows() || can.busy || now - can.at < CAN_EVERY) return;
  can.busy = true;
  cx.spawn(async (cx) => {
    const was = can.ok; let data = null;
    try { data = JSON.parse((await exec(program(), ["--can", "--json"], { timeout: 20000 })).stdout); } catch {}
    Object.assign(can, { busy: false, at: Date.now(), ok: data?.ok === true, cells: Array.isArray(data?.cells) ? data.cells : [] });
    if (can.ok !== was) cx.notify();
  });
}
export async function openRoot(cell, name, space) {
  if (!CELL.test(cell)) return;
  try { openTab({ name, ...(space ? { space } : {}), argv: [program(), cell] }, await agentIcon("server-root").catch(() => null)); }
  catch (e) { notify({ title: "開不了分頁", body: /no space/.test(String(e?.message ?? e)) ? "先在左邊開一個 space，再按一次" : String(e?.message ?? e), level: "error", timeout: 8000 }); }
}
