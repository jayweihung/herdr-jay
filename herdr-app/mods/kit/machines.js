// The 各機器 tab of the repository panel (repo.js): which kit every machine and account this Herdr knows has, what it
// lacks next to the newest one, and whether the sources (and kit itself) are at the approved commits (kit approve).
//
// Rows: this computer; every machine that has a space or that Herdr is connected to (spaces(), machines(),
// hc machine ls), each asked the way the mod always runs kit there (common.js kit()), all at once, each with a
// timeout; and the accounts that report themselves (root): <appHome>/kit-machines.json lists their report files,
// read (never run) on their machine. Only machines this Herdr knows are asked or read: nothing is written in here.
//   kit status --json        kit's version, api, its own commit and each source's, the approved ones (newer kit)
//   kit api, kit --version   an older kit without kit status: only its version and api
// Nothing loads until the tab is opened; then the answer is kept (shared state MACHINES) until ⟳ or 10 minutes.
// What a row lacks comes from FEATURES (keyed by kit api, which is compared but not shown). 複製升級指令 only copies
// the command: nothing here ever changes a machine.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, hc, appHome, readTextFile, notify } from "herdr";
import { mono, clean, spin, textBlock, copyOnRight, btn, kit, kitJson, isWindows, readShared, writeShared, answeredNow, askKey, apiAtLeast, once, heldShared as shared, heldSetShared as setShared, cardsOn, noteCards, cardsIn, agents } from "./common.js";
import { relaunchFromKit, noteHold } from "./relaunch.js";
import { nameOf } from "./names.js";
import { readMods, modsCard, notTold } from "./loaded.js";
import { wantOf } from "./task-claude.js";

export const MACHINES = "kit.machines.v1";   // { seq, started, done, at, rows, mods, settingsError }
export const SETTINGS_FILE = "kit-machines.json";
export const REPORT_MAX = 65536;             // a report file bigger than this is not read
const ASK_TTL = 20000, OLD_TTL = 15000;      // kit status; kit api / --version of an older kit
const HC_TTL = 30000;                        // hc machine ls (exec's own limit)
// A load older than LOAD_TTL never finished (Herdr quit meanwhile): longer than the slowest one, hc machine ls, then
// a machine's kit status by sh and then kit.cmd (common.js kit()), then an older kit's api / --version the same way,
// plus room (a report file, read there by cat and then type, 2 × 30 s, is quicker). Look again after 10 minutes.
export const LOAD_TTL = HC_TTL + 2 * ASK_TTL + 2 * OLD_TTL + 30000, STALE = 600000;

// What each kit api (major.minor) added that people see in Herdr, by the short name they know from the screen.
// A row whose api is older than the newest row's lacks the ones in between. New kit features: add a line here.
export const FEATURES = [
  { api: "1.0", name: "Kit 面板", kit: "0.3.0" },
  { api: "1.1", name: "agent-files 清單", kit: "0.4.0" },
  { api: "1.2", name: "按輪分段", kit: "0.4.1" },
  { api: "1.3", name: "貼上 MCP 設定", kit: "0.5.0" },
  { api: "1.3", name: "各機器的核准和來源", kit: "0.5.0" },
  { api: "1.14", name: "版本和舊版", kit: "0.9.0" },
  { api: "1.22", name: "把 agent 放到 space", kit: "0.17.0" },
];
// what the copy button puts on the clipboard (kit's own steps: kit self-update, then kit sync)
export const UPGRADE = { sh: "kit self-update && kit sync", cmd: "kit self-update; if ($?) { kit sync }" };

// ---------- plain values (tests/kit/run.js runs these as they are) ----------
// "1.2" -> [1, 2]; "1" -> [1, 0]; anything else -> null
export function apiOf(s) {
  const m = String(s ?? "").trim().match(/^(\d+)(?:\.(\d+))?$/);
  return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
}
export const apiCmp = (a, b) => (a[0] - b[0]) || (a[1] - b[1]);
// kit versions "0.4.1" vs "0.4.0": < 0, 0, > 0 (missing parts are 0; "dev" is older than any number)
export function verCmp(a, b) {
  const p = (v) => String(v ?? "").split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : -1));
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; }
  return 0;
}
// when, for people: 剛剛, 12 分鐘前, 5 小時前, 3 天前
export function agoText(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "剛剛";
  if (s < 3600) return `${Math.round(s / 60)} 分鐘前`;
  if (s < 172800) return `${Math.round(s / 3600)} 小時前`;
  return `${Math.round(s / 86400)} 天前`;
}

const str = (v, max) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const sha = (v) => (typeof v === "string" && /^[0-9a-f]{7,64}$/i.test(v) ? v.toLowerCase() : null);
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
const ms = (v) => (Number.isFinite(v) && v > 0 ? v : null);
// kit status --json (or a report file, the same JSON) -> only the fields this tab uses, each checked; null: not it
export function readStatus(j) {
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const version = str(j.kit, 40), api = str(j.api, 20);
  if (!version || !apiOf(api)) return null;
  const repo = (x) => (x && typeof x === "object" && str(x.name, 100) ? { name: x.name, commit: sha(x.commit), approved: sha(x.approved) } : null);
  const a = j.approvals && typeof j.approvals === "object" && !Array.isArray(j.approvals) ? j.approvals : null;
  return {
    kit: version, api, user: str(j.user, 64), at: Number.isFinite(j.at) && j.at > 0 ? j.at * 1000 : null,
    self: repo(j.self),
    approvals: a ? { serial: count(a.serial), used: count(a.used), valid: a.valid === true } : null,
    sources: Array.isArray(j.sources) ? j.sources.slice(0, 50).map(repo).filter(Boolean) : [],
    pending: pendingOf(j.pending), tasks: tasksOf(j.tasks, 200), office: officeOf(j.office), channels: channelsOf(j.channels),
    relaunch: relaunchOf(j.relaunch), compact: compactsOf(j.compact), answered: answeredOf(j.answered), claude: claudeOf(j), ...(j.gpt_models ? { swap: swapOf(j) } : {}), codex: codexOf(j.codex_account), cells: cellsOf(j.cells),
  };
}
// kit api 1.75 (#839): what each cell waits for, one a cell: [{ cell, kind: you | todo | wait, text, eta }]; an older kit: null
export function cellsOf(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 500).filter((x) => x && str(x.cell, 128) && ["you", "todo", "wait"].includes(x.kind) && typeof x.text === "string")
    .map((x) => ({ cell: x.cell, kind: x.kind, text: x.text.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300), eta: ms(x.eta) }));
}
const windowOf = (w) => (w && Number.isFinite(w.pct) ? { pct: Math.max(0, Math.min(100, Math.round(w.pct))), resets: ms(w.resets) ? w.resets * 1000 : null } : null);
// Codex uses kit usage's window lengths and millisecond timestamps, including plans with only a weekly window.
function codexOf(a) {
  if (typeof a?.logged_in !== "boolean") return null;
  const windows = Array.isArray(a.windows) ? a.windows.slice(0, 10) : [];
  const win = (minutes) => {
    const w = windows.find((x) => x?.minutes === minutes);
    return Number.isFinite(w?.pct) && (!ms(w.resets_at) || w.resets_at > Date.now()) ?
      { pct: Math.max(0, Math.min(100, w.pct)), resets: ms(w.resets_at) } : null;
  };
  return { has: a.logged_in, cells: count(a.cells), five_h: win(300), seven_d: win(10080), opus: str(a.opus, 64), sonnet: str(a.sonnet, 64) };
}
// kit api 1.72 (#601): its Claude accounts (slots 1-3: stored, days kept; never a token) and each Claude tab's account
// (auto: the office's current one) and model; null: an older kit
export function claudeOf(j) {
  const tabs = j?.claude_tabs;   // talked (#1272): when you last typed to that cell yourself (ms); never, or an older kit: not there
  if (!Array.isArray(j?.claude_accounts) || !tabs || typeof tabs !== "object" || Array.isArray(tabs)) return null;
  const accounts = j.claude_accounts.slice(0, 3).filter((a) => a && [1, 2, 3].includes(a.slot))
    .map((a) => ({ slot: a.slot, has: a.has === true, days: Number.isInteger(a.days) && a.days >= 0 ? a.days : null,
      // kit api 1.74: what it calls the account (its mail; only in this machine's status), its 5 小時 / 每週 ({ pct, resets
      // ms } or null), stopped at a limit, when it was read (ms); refused: Anthropic takes the account no more (12/26)
      name: typeof a.name === "string" ? a.name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) || null : null,
      five_h: windowOf(a.five_h), seven_d: windowOf(a.seven_d), limited: a.limited === true,
      ...(a.refused === true ? { refused: true } : {}), seen: ms(a.seen) ? a.seen * 1000 : null }));
  const kept = Object.entries(tabs).slice(0, 300).filter(([id, x]) => /^[A-Za-z0-9_.-]{1,64}$/.test(id) && x && /^(auto|[123])$/.test(x.account) && ["opus", "sonnet", "haiku", "default"].includes(x.model));
  // kit api 1.76 (#927): what the cell really runs now (a task's setting may differ from its own); not known: left out
  const onOf = (o) => (o && typeof o === "object" ? { on: { model: ["opus", "sonnet", "haiku"].includes(o.model) ? o.model : null, account: /^[123]$/.test(String(o.account ?? "")) ? String(o.account) : null } } : {});
  // #809: the cells the usage limit stopped that are not at work again, and kit's words why; an older kit: none. #932: one
  // kit says is not stopped (cut false: at work, moved when it is done) is no trouble, left out
  const left = (Array.isArray(j.claude_left) ? j.claude_left : []).slice(0, 100).filter((x) => typeof x?.tab === "string" && typeof x.why === "string" && x.cut !== false && /^[A-Za-z0-9_.-]{1,64}$/.test(x.tab))
    .map((x) => ({ tab: x.tab, why: x.why.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) }));
  return { accounts, current: [1, 2, 3].includes(j.claude_current) ? j.claude_current : null, left, tabs: Object.fromEntries(kept.map(([id, x]) => [id, { account: x.account, model: x.model, ...onOf(x.on), ...(ms(x.talked) ? { talked: x.talked } : {}) }])) };
}
// #1504: the GPTs kit can give a cell (id, name) and the cells one is in or was picked for: gpt: one is in it now, model: which,
// want: "codex" | "claude" picked by hand or null, wantModel: "" the pair of its Claude's. null: an older kit
export function swapOf(j) {
  const tabs = j?.swap_tabs, model = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
  if (!Array.isArray(j?.gpt_models) || !tabs || typeof tabs !== "object" || Array.isArray(tabs)) return null;
  const models = j.gpt_models.slice(0, 6).filter((m) => m && model.test(m.id) && str(m.name, 40)).map((m) => ({ id: m.id, name: m.name }));
  const kept = Object.entries(tabs).slice(0, 300).filter(([id, x]) => /^(root\/)?[A-Za-z0-9_.-]{1,64}$/.test(id) && x && typeof x.gpt === "boolean");
  return { models, tabs: Object.fromEntries(kept.map(([id, x]) => [id, { gpt: x.gpt, model: model.test(x.model) ? x.model : null,
    want: ["codex", "claude"].includes(x.want) ? x.want : null, wantModel: model.test(x.want_model) ? x.want_model : "",
    ...(Number.isSafeInteger(x.wait_s) && x.wait_s >= 0 ? { waitS: x.wait_s, wait: str(x.wait, 300)?.trim() ?? "" } : {}),
    ...(x.root === true ? { root: true, why: str(x.why, 300) ?? "", until: ms(x.until) ? x.until * 1000 : null } : {}) }])) };   // root's cell: moved by root's own program, in its words
}
// kit status's answered (kit pending's newest 20 answers of the last day, newest first): [{ id, question, answer, at,
// from }] (kit mod 1.114: 找我的's 已處理, the questions you answered still to be found)
export function answeredOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).filter((x) => x && str(x.id, 200) && typeof x.question === "string" && typeof x.answer === "string" && ms(x.at))
    .map((x) => ({ id: x.id, question: x.question.slice(0, 300), answer: x.answer.slice(0, 200), at: x.at, from: str(x.from, 20) }));
}
// kit api 1.53 (kit compact): where each agent's 自動壓縮 is, the last 30 minutes: [{ address, state, at (ms) }]
export function compactsOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 200).filter((x) => x && str(x.address, 128) && ["queued", "sent", "done"].includes(x.state) && Number.isFinite(x.at) && x.at > 0)
    .map((x) => ({ address: x.address, state: x.state, at: x.at * 1000 }));
}
// the chip's words for a compact: 排了自動壓縮 → 壓縮中 → 剛壓縮 N 分鐘前; "" without one
export const compactChipText = (e, now = Date.now()) => (!e ? "" : e.state === "queued" ? "排了自動壓縮" : e.state === "sent" ? "壓縮中…"
  : e.state === "done" && now - e.at < 1800000 ? `剛壓縮 ${agoText(e.at, now)}`.replace("剛壓縮 剛剛", "剛壓縮好") : "");
// kit api 1.49 (office.conf relaunch=auto): the agents kit restarts once they stop, to read what changed: [{ address, tool, what }]; by kit's patrol: why it waits now
export function relaunchOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 100).filter((x) => x && typeof x === "object" && str(x.address, 128)).map((x) => ({ address: x.address, tool: str(x.tool, 64), what: str(x.what, 200), ...(x.by === "patrol" ? { by: "patrol", ...(str(x.why, 200) ? { why: str(x.why, 200) } : {}) } : {}) }));
}
// kit status's channels (kit api 1.38, as kit channel list --json): [{ name, repos, agents }]; older or bad: null
const openOf = (n) => (n && typeof n === "object" ? Object.entries(n).reduce((s, [k, x]) => s + (k !== "done" && Number.isInteger(x) && x > 0 ? x : 0), 0) : 0);
export function channelsOf(list) {
  if (!Array.isArray(list)) return null;
  const names = (v) => (Array.isArray(v) ? v.slice(0, 100).map((x) => str(x, 128)).filter(Boolean) : []);
  return list.slice(0, 100).filter((c) => c && typeof c === "object" && str(c.name, 64)).map((c) => ({ name: c.name, repos: names(c.repos), agents: names(c.agents), configured: c.configured === true, lead: str(c.lead, 128),
    leadTab: str(c.lead_tab, 128), parent: str(c.parent, 64), order: names(c.order), open: openOf(c.tasks) }));   // open: its tasks not done, more than status lists (kit mod 1.259); kit api 1.46: the lead's tab, as kit matched it; #575: parent, a sub-channel's; #599 (kit api 1.71): its members' order
}
// kit channel show <ch> --json (kit api 1.44): its messages (an array, or { messages }) -> [{ id, from, at (ms), text,
// replyTo, answered }], each checked, oldest first; anything else: null
export function talkOf(d) {
  const list = Array.isArray(d) ? d : Array.isArray(d?.messages) ? d.messages : null;
  if (!list) return null;
  const when = (v) => (Number.isFinite(v) && v > 0 ? (v < 1e12 ? v * 1000 : v) : null);
  const id = (v) => (Number.isInteger(v) || (typeof v === "string" && v.length <= 64) ? v : null);
  return list.slice(-200).filter((m) => m && typeof m === "object" && id(m.id) != null && typeof m.text === "string")
    .map((m) => ({ id: m.id, from: str(m.from, 128) ?? null, at: when(m.at), text: m.text.slice(0, 2000), replyTo: id(m.reply_to), answered: m.answered === true,
      // kit api 1.46: for, the tab an agent relayed it for (from null and for null: the owner); delivered: where it went
      for: str(m.for, 128) ?? null, delivered: deliveredOf(m.delivered),
      // kit mod 1.98, worked out here, not while drawing: kit's 開工 line (startOf), the cards it names (#205), long (4+ lines)
      start: startOf(m.text), cards: [...new Set([...m.text.matchAll(/#(\d+)\b/g)].map((x) => Number(x[1])))], long: m.text.length > 160 || m.text.split("\n").length > 4,
      // kit mod 1.110: the tab it was said from (a newer kit; from is then its agent), the card it is posted on ([#ch #N] …),
      // a notice (kit's own: a kind notice / system, its 開工 line, a 分工 answer): one grey line in the channel
      tab: str(m.tab, 128) ?? null, card: Number(/^\[#[^\] ]+ #(\d+)\]/.exec(m.text)?.[1]) || null,
      notice: ["notice", "system"].includes(m.kind) || Boolean(startOf(m.text)) || (m.reply_to != null && /^分工[：:]/.test(m.text)) }));
}
// kit's own 開工 line on a channel ([#ch #N] 開工：title。分工：… or 。請回自己接哪塊：…) -> { n, title, split }; else null
const START = /^\[#[^\] ]+ #(\d+)\] 開工：([\s\S]*?)。((?:分工|請回)[\s\S]*)$/;
export function startOf(text) {
  const m = START.exec(String(text ?? ""));
  return m ? { n: Number(m[1]), title: m[2].replace(/\s+/g, " ").trim(), split: m[3].replace(/^分工：/, "").trim() } : null;
}
const DELIVERED = new Set(["sent", "queued", "failed", "answered"]);
function deliveredOf(d) {
  if (!d || typeof d !== "object" || !DELIVERED.has(d.state)) return null;
  return { to: str(d.to, 128), tab: str(d.tab, 128), state: d.state };
}
// kit status's office (kit api 1.31): the supervisor's agent and its tab there (tab null: no supervisor's tab); older: null
export function officeOf(o) {
  return o && typeof o === "object" && !Array.isArray(o) ? { boss: str(o.boss, 64), tab: str(o.tab, 64) } : null;
}
// kit office patrol --json's stuck (kit api 1.31): [{ id, why: idle | ask | act, since, text }], each checked
export function stuckOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).filter((x) => x && typeof x === "object" && Number.isInteger(x.id) && x.id > 0)
    .map((x) => ({ id: x.id, why: str(x.why, 20) ?? "?", since: ms(x.since), text: typeof x.text === "string" ? x.text.slice(0, 300) : "" }));
}
// kit office mine --json (kit api 1.60, #171 找我的): { counts, channels, items }, each checked; null: not one. The questions
// (ask, turn) are kit status's pending already, with their buttons: only reply, ci, stuck are kept from its items
const MINE_KINDS = new Set(["reply", "ci", "stuck"]);
const n0 = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
export function mineOf(j) {
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const c = j.counts ?? {}, card = (v) => (Number.isInteger(v) && v > 0 ? v : null);
  return {
    counts: { stuck: { n: n0(c.stuck?.n), oldest: ms(c.stuck?.oldest), card: card(c.stuck?.card) }, red: { n: n0(c.red?.n), step: str(c.red?.step, 120) }, reply: { n: n0(c.reply?.n) } },
    channels: (Array.isArray(j.channels) ? j.channels : []).slice(0, 40).filter((x) => /^[\w.-]{1,64}$/.test(String(x?.channel ?? "")))
      .map((x) => ({ channel: x.channel, waits: n0(x.waits), stuck: n0(x.stuck) })),
    items: (Array.isArray(j.items) ? j.items : []).slice(0, 80).filter((i) => MINE_KINDS.has(i?.kind) && str(i.id, 200) && typeof i.text === "string" && i.text.trim())
      .slice(0, 60).map((i) => ({ id: i.id, kind: i.kind, card: card(i.card), title: str(i.title, 300), text: i.text.replace(/\s+/g, " ").trim().slice(0, 600),
        who: str(i.who, 64), at: ms(i.at), repo: str(i.repo, 100), n: n0(i.n),
        // kit mod 1.117: its card's channel (kit's, for a card kit status didn't list), CI's step that went red
        channel: /^[\w.-]{1,64}$/.test(String(i.channel ?? "")) ? i.channel : null, step: str(i.step, 300) })) };
}
// this computer's office, when its kit has one (kit api 1.31): { boss, tab, stuck, mine }; else null
export function officeRow(rows) {
  const r = (rows ?? []).find((x) => x.here && x.state === "ok");
  return r && apiCmp(apiOf(r.api) ?? [0, 0], [1, 31]) >= 0 ? { boss: r.office?.boss ?? null, tab: r.office?.tab ?? null, stuck: r.stuck ?? [], mine: r.mine ?? null } : null;
}
// kit status's pending (kit api 1.6): what waits for a person, each checked; none (an older kit): []
//   { kind: "sign", name, what, commits, head, since, machine }   new commits of a source waiting for kit approve
//   { kind: "owner", id, what, since, machine, dir, pid, up }      an agent or service waiting for the owner's OK (up, kit
//                                                                  api 1.8: its process and the ones above it, for its terminal;
//                                                                  choices, kit api 1.27: the answers it offers;
//                                                                  task, kit api 1.29: the task card it is for;
//                                                                  sign, kit api 1.34: answered only with a fingerprint)
//                                                                  say, in, blocking, kit api 1.55: the words to type and where;
//                                                                  擋住上線 (kept first, before the 100 are cut)
// since: Unix ms. Another kind: said by its what.
export function pendingOf(list) {
  if (!Array.isArray(list)) return [];
  const all = list.filter((p) => p && typeof p === "object");
  return [...all.filter((p) => p.blocking === true), ...all.filter((p) => p.blocking !== true)].slice(0, 100).map((p) => ({   // (20 cut real ones: 27 open, jay's 要你做 at 23rd and 26th never showed, #152 12/9)
    kind: str(p.kind, 20) ?? "?", what: typeof p.what === "string" ? str(p.what.slice(0, 2000), 2000) : null, name: str(p.name, 100), commits: count(p.commits),
    since: Number.isFinite(p.since) && p.since > 0 ? p.since : null, machine: str(p.machine, 64), id: str(p.id, 100),
    dir: str(p.dir, 500), pid: Number.isInteger(p.pid) && p.pid > 0 ? p.pid : null,
    up: Array.isArray(p.up) ? p.up.filter((x) => Number.isInteger(x) && x > 1).slice(0, 12) : [],
    head: str(p.head, 64), task: Number.isInteger(p.task) && p.task > 0 ? p.task : null, taskTitle: str(p.task_title, 300), taskChannel: str(p.task_channel, 64),   // its card's, for one older than the tasks listed (#390)
    choices: Array.isArray(p.choices) ? p.choices.slice(0, 20).map((c) => str(c, 80)).filter(Boolean).slice(0, 6) : [],
    sign: p.sign === true, fyi: p.fyi === true,   // kit api 1.46: 看就好 (a notice, nothing to press)
    say: str(p.say, 300), in: str(p.in, 100), blocking: p.blocking === true, pages: pagesOf(p.pages),
    steps: stepsOf(p.steps), check: str(p.check, 200), check_result: checkOf(p.check_result),   // #198
    tab: /^([\w.-]{1,64}\/)?[\w.-]{1,64}$/.test(p.tab ?? "") ? p.tab : null,   // the cell that asked, as its kit says it: t1, or srv/t1 on another machine (kit mod 1.276, #1272)
    asker: str(p.agent, 64) ?? str(p.tab, 64),   // #564: the agent or cell that asked (home/natasha): 3 or more from one are one row on 等你
    then: str(p.then, 300),   // kit 0.32.34 (kit mod 1.106, #256): what happens once answered (帶我走 says 按了之後：…); older: none
    how: str(p.how, 600),   // kit mod 1.180 (#703): a 驗收's 身分／在哪／跑了 (kit pending add --how); older kit or other questions: none
    shots: shotsOf(p.shots).slice(-6),   // kit mod 1.225 (#1097): the pictures to judge it by; an older kit: none
  })).filter((p) => p.what || p.name);
}
// [{ name, at, act (its act, null: said on the talk), by }]; a name kit wouldn't make is left out
export const shotsOf = (list) => (Array.isArray(list) ? list : []).slice(-50).filter((x) => x && typeof x.name === "string" && /^[A-Za-z0-9_][A-Za-z0-9._-]{0,119}$/.test(x.name))
  .map((x) => ({ name: x.name, at: Number.isFinite(x.at) ? x.at : null, act: Number.isInteger(x.act) ? x.act : null, by: typeof x.by === "string" ? x.by.slice(0, 64) : null }));
// the pages a question or a card points to (kit e410398, #180: kit pending add --page, a card's pages, or 說明頁 <name> in
// its words): [{ path, url, title, machine }], machine null = the kit's own machine; at most 6, an .html file, no "..". A path
// outside an agent-page folder can't be shown there: left out.
export function pagesOf(list) {
  if (!Array.isArray(list)) return [];
  const page = (x) => x.path && /\/agent-page\/\.?pages\/[^/]+\/[^/]+\.html?$/i.test(x.path) && !x.path.split("/").includes("..");
  // kit 3ad669c: --page given a web address: { path: null, url } (http or https only), opened in the browser
  return list.filter((x) => x && typeof x === "object").map((x) => ({ path: str(x.path, 500), url: /^https?:\/\/\S+$/.test(x.url ?? "") ? str(x.url, 500) : null, title: str(x.title, 120), machine: str(x.machine, 64) }))
    .map((x) => (page(x) ? { ...x, url: null } : { ...x, path: null })).filter((x) => x.path || x.url).slice(0, 6);
}
// #198 a 要你做 question as steps (kit pending add --step): [{ text, copy, note, open }], at most 8; copy: the words a
// 複製指令 button puts on the clipboard (a long command never laid out), note: one grey line saying what it does, open: a
// page (as pagesOf). check: what kit checks when you say 做好了 (or patrol does); check_result: { state: running | ok |
// partial | fail, at, why } (partial, #433: part of it done, why the progress: 2/3 已到…)
export function stepsOf(list) {
  return (Array.isArray(list) ? list : []).filter((x) => x && typeof x === "object" && str(x.text, 300)).slice(0, 8)
    .map((x) => ({ text: str(x.text, 300), copy: str(x.copy, 4000), note: str(x.note, 200), open: x.open && typeof x.open === "object" ? pagesOf([x.open])[0] ?? null : null }));
}
export function checkOf(c) {
  return c && typeof c === "object" && ["running", "ok", "partial", "fail"].includes(c.state) ? { state: c.state, at: ms(c.at), why: str(c.why, 300) } : null;
}
// where agent-page shows a page: its folder here (the cell's; another machine's under <machine>_<term>, as the ⎙ button
// names it), the file, and machine/term for a page agent-page copies from there. host: the machine whose kit said it.
export function pageAt(pg, host = null) {
  const parts = pg.path.split("/"), term = parts.at(-2), file = parts.at(-1), machine = pg.machine ?? host ?? null;
  const dir = String(machine ? `${machine}/${term}` : term).replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "") || "default";
  return { dir, file, machine, term };
}
// one line of a task card's talk (kit task show's thread, kit status's last), each field checked; null: not one
export function lineOf(x) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  return { at: ms(x.at), kind: str(x.kind, 20) ?? "?", agent: str(x.agent, 64), tab: str(x.tab, 64),
    text: typeof x.text === "string" ? x.text.slice(0, 600) : "", extra: str(x.extra, 100),
    // kit api 1.45: a line the owner said, answered yet (an agent said one on the card after it); null: not the owner's, or an older kit
    answered: typeof x.answered === "boolean" ? x.answered : null };
}
// a task card's acts (kit api 1.30): [{ k, text, agent, after: [k], done, at, wait }], each checked; none (an older kit, a
// private card): []; wait (kit api 1.40): waitOf. A long card (#945 has 734): every act not done, and the newest done ones
// up to 50 in all (kit mod 1.260, #693: the first 50 by number left the ones still to do out); actsMore: how many done it left
const isAct = (a) => a && typeof a === "object" && Number.isInteger(a.k) && a.k > 0;
const ACTS_KEEP = 50;
export function actsOf(list) {
  if (!Array.isArray(list)) return [];
  const all = list.filter(isAct), done = all.filter((a) => a.done === true).length;
  let drop = done - Math.max(0, ACTS_KEEP - (all.length - done));
  return all.filter((a) => a.done !== true || drop-- <= 0).map((a) => ({
    k: a.k, text: typeof a.text === "string" ? a.text.slice(0, 300) : "", agent: str(a.agent, 64),
    after: Array.isArray(a.after) ? a.after.filter((n) => Number.isInteger(n) && n > 0).slice(0, 20) : [], done: a.done === true, at: ms(a.at), wait: waitOf(a.wait), now: nowOf(a.now),
    proof: typeof a.proof === "string" && a.proof.trim() ? a.proof.trim().slice(0, 300) : null,
    // kit api 1.76 (#927): its own Claude model and account, why its cell can't be on it
    ...(wantOf(a.claude) ? { claude: wantOf(a.claude) } : {}), ...(typeof a.claude_cant === "string" && a.claude_cant.trim() ? { cant: a.claude_cant.trim().slice(0, 200) } : {}) }));
}
// said: kit's own acts_more (its list leaves done ones out too); an older kit: none
export const actsMore = (list, acts, said) => (Array.isArray(list) ? list.filter(isAct).length : 0) - acts.length + (Number.isInteger(said) && said > 0 ? said : 0);
// kit mod 1.99 (#245 jay: 版面多一點流程圖): acts as columns left to right by after: 0 with no after (among the same
// acts; one on an act outside them, e.g. a done one, counts as met), else 1 + the highest of what it waits on; a column
// in k order. -> [[k, ...], ...]
export function levelsOf(acts) {
  const by = new Map(acts.map((a) => [a.k, a])), lv = new Map(), cols = [];
  const of = (a, seen) => {
    if (lv.has(a.k)) return lv.get(a.k);
    if (seen.has(a.k)) return 0;   // a loop kit should not write: cut there
    seen.add(a.k);
    const ups = a.after.map((n) => by.get(n)).filter(Boolean), l = ups.length ? 1 + Math.max(...ups.map((b) => of(b, seen))) : 0;
    lv.set(a.k, l);
    return l;
  };
  for (const a of [...acts].sort((p, q) => p.k - q.k)) (cols[of(a, new Set())] ??= []).push(a.k);
  return cols.filter(Boolean);
}
// kit mod 1.263 (#733): what an act waits on in its own card: its after, and a wait on an act of this card not met yet
// (act:829#33 on #829; 45 of 74 cards had one, only 3 an after, so their charts showed no order at all)
const upsOf = (a, id) => { const x = a.wait?.kind === "act" && !a.wait.met ? /^(\d*)#(\d+)$/.exec(a.wait.key) : null, n = x && (!x[1] || Number(x[1]) === Number(id)) ? Number(x[2]) : null;
  return n && n !== a.k && !a.after.includes(n) ? [...a.after, n] : a.after; };
// three or more that wait on none of the same set, none of it waiting on them: not a column of the chart but a grid of
// their own. Both: what needs a look first, else by number (the done ones of a grid the newest first)
const LOOSE_MIN = 3, TONE_FIRST = ["you", "bad", "ci", "doing"];
export const toneRank = (tone) => { const i = TONE_FIRST.indexOf(tone); return i < 0 ? TONE_FIRST.length : i; };
// the flow chart's nodes (cardView), worked out with the steps, not while drawing: the done acts and the rest each as
// { cols: levelsOf's columns, loose: [...] } of { ...step, label (first 24 characters: the node cuts what it has no room for), text, agent, after (the ones in its own set), proof }
export function flowOf(acts, steps, id = null) {
  const st = new Map((steps ?? []).map((s) => [s.k, s]));
  const part = (given) => {
    const ids = new Set(given.map((a) => a.k)), list = given.map((a) => ({ ...a, after: upsOf(a, id).filter((n) => ids.has(n)) })), by = new Map(list.map((a) => [a.k, a]));
    const linked = new Set(list.flatMap((a) => (a.after.length ? [a.k, ...a.after] : [])));
    const node = (k) => { const a = by.get(k), cs = [...a.text];
      return { ...(st.get(k) ?? { k, tone: a.done ? "done" : "wait", what: "" }), label: cs.length > 24 ? `${cs.slice(0, 24).join("")}…` : a.text,
        text: a.text, agent: a.agent, after: a.after, proof: a.proof }; };
    const free = list.filter((a) => !linked.has(a.k)), grid = free.length >= LOOSE_MIN, look = (p, q) => toneRank(p.tone) - toneRank(q.tone);
    return { cols: levelsOf(grid ? list.filter((a) => linked.has(a.k)) : list).map((c) => c.map(node).sort((p, q) => look(p, q) || p.k - q.k)),
      loose: grid ? free.map((a) => node(a.k)).sort((p, q) => look(p, q) || (p.tone === "done" ? q.k - p.k : p.k - q.k)) : [] };
  };
  return { done: part((acts ?? []).filter((a) => a.done)), todo: part((acts ?? []).filter((a) => !a.done)) };
}
// an act's now (kit api 1.58): { state: done|waiting|doing|idle, who, since, wait ("ci:abc" or "after:#1"), next, last: { at,
// who, text } }, each checked; none or a state kit doesn't say yet (an older kit): null, the card draws as before
const NOW_STATES = new Set(["done", "waiting", "doing", "idle"]);
export function nowOf(x) {
  if (!x || typeof x !== "object" || Array.isArray(x) || !NOW_STATES.has(x.state)) return null;
  const l = x.last && typeof x.last === "object" && !Array.isArray(x.last) && typeof x.last.text === "string" && x.last.text.trim() ? x.last : null;
  return { state: x.state, who: str(x.who, 64), since: ms(x.since), wait: str(x.wait, 200), next: ms(x.next),
    last: l ? { at: ms(l.at), who: str(l.who, 64), text: l.text.replace(/\s+/g, " ").trim().slice(0, 200) } : null };
}
// an act's wait (kit api 1.40, kit task act --wait kind:key): { kind, key, since, eta, met: { at, result, note }, progress:
// { at, result, note } }, each checked (met, progress, eta: null when none); none or not one (an older kit): null
export function waitOf(w) {
  if (!w || typeof w !== "object" || Array.isArray(w)) return null;
  const kind = str(w.kind, 20), key = str(w.key, 200);
  if (!kind || !/^[a-z]+$/.test(kind) || !key) return null;
  const end = (x) => (x && typeof x === "object" && !Array.isArray(x) && ms(x.at) ? { at: x.at, result: str(x.result, 40) ?? "", note: str(x.note, 300) } : null);
  return { kind, key, since: ms(w.since), eta: ms(w.eta), met: end(w.met), progress: end(w.progress) };
}
const WAIT_KINDS = { ci: "CI", pr: "PR", review: "審查", ask: "你回答", time: "時間", on: "事件", scratch: "試跑", deploy: "上線" };
// kit mod 1.254 (#253): a wait on another act (act:945#20): its card and number in words, never kit's own key
const actKey = (key) => { const x = /^(\d*)#(\d+)$/.exec(key); return x ? `${x[1] ? ` #${x[1]} ` : ""}行動 ${x[2]} ` : "別項"; };
// when a wait is overdue (as kit's wdue): its eta; once CI says running or queued (kit 467f872, #188: a queue isn't late),
// the eta window again from then, if later; no eta: null
export function waitDue(w) {
  if (!w?.eta) return null;
  const p = w.progress;
  return ["running", "queued"].includes(p?.result) && w.since ? Math.max(w.eta, p.at + w.eta - w.since) : w.eta;
}
// a wait (waitOf) for people -> { text, over, met }: 等 CI 34be41c · 排第 2，約 03:40（3 分鐘前）, … · 到了：ok（note),
// … · 超過預計 12 分 (over: not met, past waitDue)
// a time wait's key: kit gives HH:MM, or unix seconds (an older kit): 15:30, or 12/8 15:30 on another day
function timeKey(k, now) {
  if (!/^\d{9,11}$/.test(String(k))) return k;
  const d = new Date(Number(k) * 1000), n = new Date(now), p = (x) => String(x).padStart(2, "0");
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  return d.toDateString() === n.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
export function waitText(w, now = Date.now()) {
  const label = WAIT_KINDS[w.kind] ?? "別的事", key = !WAIT_KINDS[w.kind] ? "" : w.kind === "time" ? timeKey(w.key, now) : /^[0-9a-f]{12,}$/i.test(w.key) ? w.key.slice(0, 7) : w.key;
  // an ask: the question's own words (jay #171: 等你回答 1796724420-70870 was its id), 一題 when it's gone from the list
  const ask = w.kind === "ask" ? (() => { try { return pendingRows(machinesData()?.rows).find((p) => p.id === w.key)?.what ?? null; } catch { return null; } })() : null;
  // kit mod 1.119 (#295): an event's key (on:subagent-…, on:kit-1117) is kit's own name for it, never shown
  const parts = [w.kind === "ask" ? `等你回答${ask ? `：${ask.length > 40 ? `${ask.slice(0, 39)}…` : ask}` : "一題"}` : w.kind === "on" ? "等事件" : w.kind === "act" ? `等${actKey(w.key)}做完` : `等${/^[A-Za-z]/.test(label) ? " " : ""}${label}${key ? ` ${key}` : ""}`];
  if (w.met) return { text: [...parts, `到了：${w.met.result}${w.met.note ? `（${w.met.note}）` : ""}`].join(" · "), over: false, met: true };
  if (w.progress) parts.push(`${w.progress.note ?? w.progress.result}（${agoText(w.progress.at, now)}）`);
  const due = waitDue(w), over = due != null && now >= due;
  if (over) parts.push(`超過預計 ${Math.max(1, Math.floor((now - due) / 60000))} 分`);
  return { text: parts.join(" · "), over, met: false };
}
// an act's now (nowOf) in words for its card -> { text, tone: idle|waiting|doing } or null (done, or an older kit): who ·
// 還沒動 · 5 小時前派的 / 在等 · 14:30 叫醒 / 等 #1 先做完 / 在做 · 12 分鐘前回報 (the wait itself is waitText's line)
export function nowText(n, now = Date.now()) {
  if (!n || n.state === "done") return null;
  const who = n.who ? `${nameOf(n.who)} · ` : "", hm = (t) => { const d = new Date(t), p = (x) => String(x).padStart(2, "0"); return `${p(d.getHours())}:${p(d.getMinutes())}`; };
  if (n.state === "idle") return { text: `${who}還沒動${n.since ? ` · ${agoText(n.since, now)}派的` : ""}`, tone: "idle" };
  const q = quietOf(n, now);
  if (q) return { text: `${who}${q} 小時沒動靜`, tone: "stale" };
  if (n.state === "doing") return { text: `${who}在做${(n.last?.at ?? n.since) ? ` · ${agoText(n.last?.at ?? n.since, now)}${n.last ? "回報" : "開始"}` : ""}`, tone: "doing" };
  const after = /^after:(.+)$/.exec(n.wait ?? "");
  return { text: `${who}${after ? `等 ${after[1].replace(/,/g, "、")} 先做完` : "在等"}${n.next ? ` · ${hm(n.next)} 叫醒` : ""}`, tone: "waiting" };
}
// kit mod 1.101 (#250 jay: 正在做，然後呢？): an act kit says is in the doing, its last move (its last word, else when
// it started) more than 2 hours ago: how many hours it has been quiet; else 0
const QUIET = 2 * 3600000;
export function quietOf(n, now = Date.now()) {
  const at = n?.state === "doing" ? n.last?.at ?? n.since : null;
  return at && now - at > QUIET ? Math.floor((now - at) / 3600000) : 0;
}
// kit mod 1.104 (#250 jay: 正在做也沒有正在做的感覺; the phone's 0.0.189): an act kit says is in the doing, as its cell is
// now, worked out when the card is read (tasks.js showTask): moving (Herdr says the cell works and it reported on this act
// in the last 10 minutes), else (the cell works on something else; msg: its status line), quiet (taken, its last report
// at). live(cell) -> { on, msg }, null when Herdr doesn't list it (unknown: quiet, never made up). Not doing, or quiet for
// hours (1.101's N 小時沒動靜): null
const CELL = /^([\w.-]+\/)?t\w{1,12}$/;
export const isCell = (a) => CELL.test(a ?? "");
export const cellOfAct = (a) => [a?.now?.who, a?.agent].find((x) => CELL.test(x ?? "")) ?? null;
export function moveOf(a, live, now = Date.now()) {
  if (a?.done || a?.now?.state !== "doing" || quietOf(a.now, now)) return null;
  const c = cellOfAct(a), s = c ? live?.(c) ?? null : null, at = a.now.last?.at ?? a.now.since;
  if (s?.on && at && now - at < 10 * 60000) return { k: "moving", c };
  if (s?.on) return { k: "else", c, msg: s.msg ?? "" };
  return { k: "quiet", c: c ?? a.now.who ?? a.agent, at };
}
// an act's line on its card (#171 盤點 #10): nowText with its wait folded in (t16q · 等時間 20:00, not 在等 · 20:00 叫醒 and 等時間
// 20:00 on two lines), and said: the last word only when someone said it (kit records a wait set as its key, time:1796731247)
export function actLine(a, now = Date.now()) {
  const st = nowText(a?.now, now), mv = st?.tone === "doing" ? a.move : null;
  // kit mod 1.104 (#250): not moving is grey: 已接 and its last report, or what its cell is busy with instead
  if (mv?.k === "else") return { text: `${nameOf(mv.c)} 正在忙別的${mv.msg ? `：${mv.msg.length > 50 ? `${mv.msg.slice(0, 49)}…` : mv.msg}` : ""}`, tone: "stale", said: null };
  if (mv?.k === "quiet") return { text: `${nameOf(mv.c) ?? ""} 已接${mv.at ? `，上次 ${agoText(mv.at, now)}回報` : ""}`.trim(), tone: "stale", said: null };
  if (!st) return null;
  const said = a.now.last && !/^[a-z]+:\S+$/.test(a.now.last.text) ? a.now.last : null;
  if (st.tone !== "waiting" || !a.wait || /^after:/.test(a.now.wait ?? "")) return { ...st, said };
  const w = waitText(a.wait, now);
  return { text: `${a.now.who ? `${nameOf(a.now.who)} · ` : ""}${w.text}`, tone: w.over ? "over" : w.met ? "met" : "waiting", said };
}
// #240 (jay's 1209-1630 design: progress as pictures): a card's acts as dots, worked out when read (tasksOf, showTask), so
// drawing only reads them -> [{ k, tone, since, queued, what, ask }] in k order. tone: done | you (the act kit's stuck
// sentence names, when stuck_you) | bad (its wait came back failed) | ci (its CI runs or queues; since: from when) | doing |
// idle | wait (what: what it waits on, "" when kit doesn't say: an older kit); ask: you's question id (its wait's key)
const WAIT_SHORT = { ci: "等 CI", pr: "等 PR", review: "等審查", ask: "等回覆", on: "等事件", scratch: "等試跑", deploy: "等上線" };
export function actStepsOf(acts, stuck = null, stuckYou = false, now = Date.now()) {
  acts = acts ?? [];
  const named = stuckYou ? Number(/^行動 #(\d+)/.exec(stuck ?? "")?.[1]) || null : null;
  const you = named ?? (stuckYou ? acts.find((a) => !a.done && a.wait?.kind === "ask" && !a.wait.met)?.k ?? null : null);
  return [...acts].sort((a, b) => a.k - b.k).map((a) => {
    const w = a.wait, n = a.now, after = /^after:(.+)$/.exec(n?.wait ?? ""), run = w?.kind === "ci" && !w.met && ["running", "queued"].includes(w.progress?.result);
    const tone = a.done ? "done" : a.k === you ? "you" : w?.met && /^(fail|failed|error)$/.test(w.met.result) ? "bad" : run ? "ci"
      : quietOf(n, now) ? "stale" : n?.state === "doing" ? (a.move && a.move.k !== "moving" ? "wait" : "doing") : n?.state === "idle" ? "idle" : "wait";
    // kit mod 1.104 (#250): live: its cell really at it now (the node turns); taken but not moving: grey 已接 / 忙別的
    const what = tone !== "wait" ? "" : a.move ? (a.move.k === "else" ? "忙別的" : "已接") : after ? `等 ${after[1].replace(/,/g, "、")}` : w ? (w.kind === "time" ? `等 ${timeKey(w.key, now)}` : WAIT_SHORT[w.kind] ?? (w.kind === "act" ? `等${actKey(w.key).trimEnd()}` : "等別的事")) : n ? "在等" : "";
    return { k: a.k, tone, live: tone === "doing" && a.move?.k === "moving", move: tone === "wait" && a.move ? a.move.k : null, quiet: tone === "stale" ? quietOf(n, now) : 0, since: run ? w.since ?? w.progress.at : null, queued: run && w.progress.result === "queued", what, ask: tone === "you" && w?.kind === "ask" ? w.key : null };
  });
}
// a step's few words under its dot: 做完, 跑 12 分 (CI), 等你, 沒過, 在做, 還沒動, what it waits on
export function stepText(s, now = Date.now()) {
  if (s.tone === "stale") return `${s.quiet} 小時沒動靜`;
  if (s.tone === "ci") return `${s.queued ? "排隊" : "跑"} ${s.since ? Math.max(0, Math.floor((now - s.since) / 60000)) : 0} 分`;
  return { done: "做完", you: "等你", bad: "沒過", doing: "在做", idle: "還沒動" }[s.tone] ?? s.what;
}
// a card row's pill (#240): { text, tone: you | bad | run | wait | done }; text null: its state's words (tasks.js STATES).
// Only you (stuck_you) is drawn solid
export function pillOf(x) {
  const steps = x.steps ?? [];
  if (x.stuckYou) return { text: "等你", tone: "you" };
  if (x.state === "done") return { text: "✓ 做完", tone: "done" };
  if (steps.some((s) => s.tone === "bad")) return { text: "沒過", tone: "bad" };
  if (steps.some((s) => s.tone === "ci")) return { text: "● 等 CI", tone: "run" };
  if (steps.some((s) => s.tone === "doing")) return { text: "在做", tone: "run" };
  // kit mod 1.105 (#253): taken but its cell not at it now (1.104's dots): grey 已接 / 忙別的
  const m = steps.find((s) => s.move);
  if (m) return { text: m.what, tone: "wait", move: true };
  const w = steps.find((s) => s.tone === "idle" || s.tone === "stale" || (s.tone === "wait" && s.what));   // an older kit (no now, no wait): its state's words
  return w ? { text: w.tone === "idle" ? "還沒動" : w.tone === "stale" ? stepText(w) : w.what || "在等", tone: "wait" } : { text: null, tone: x.state === "doing" ? "run" : "wait" };
}
// kit mod 1.101 (#250 然後呢): the card's next move in one line: the first act not done whose after are done and that
// isn't waiting (now doing or idle; an older kit: no wait, or met) -> 接著：#k who words; all left wait: 在等：what the
// first one with a wait waits for; all done: 都做完了，等收卡; no acts: null
export function nextOf(acts, now = Date.now()) {
  acts = [...(acts ?? [])].sort((a, b) => a.k - b.k);
  const left = acts.filter((a) => !a.done), open = (a) => a.after.filter((n) => acts.some((b) => b.k === n && !b.done));
  if (!left.length) return acts.length ? { text: "都做完了，等收尾", wait: false } : null;
  const go = left.find((a) => !open(a).length && (a.now ? ["doing", "idle"].includes(a.now.state) : !a.wait || a.wait.met));
  if (go) { const who = go.now?.who ?? go.agent, cs = [...go.text];
    return { text: `接著：#${go.k}${who ? ` ${nameOf(who)}` : ""} ${cs.length > 30 ? `${cs.slice(0, 30).join("")}…` : go.text}`, wait: false }; }
  const w = left.find((a) => a.wait && !a.wait.met) ?? left[0];
  const what = w.wait && !w.wait.met ? waitText(w.wait, now).text.split(" · ")[0].replace(/^等\s*/, "") : open(w).length ? `#${open(w).join("、#")} 先做完` : `#${w.k}`;
  return { text: `在等：${what}`, wait: true };
}
// kit mod 1.119 (#295 §2: 在等 is not 卡住): where a card stands, in plain words -> { tone, text, since, due } or null (done,
// no acts). you: on you (kit's stuck_you, or a question waits: ask its words); stuck: kit's patrol flagged it (flag: its
// words) or the act it waits on is past its ETA; doing: an act's cell is at it now; wait: 在等：<what> (CI 跑完, #3 <its
// words> 做完, 12:52; an event or a wait kit doesn't name: the task's latest line, never the wait's own key), since and due
// for the time bar; idle: 接著 the act nobody started. Worked out from what kit said, the mod only draws it
const cutW = (s, n) => { const cs = [...String(s ?? "").replace(/\s+/g, " ").trim()]; return cs.length > n ? `${cs.slice(0, n - 1).join("")}…` : cs.join(""); };
export function waitWords(a, acts, last = null, now = Date.now()) {
  const named = /^after:(.+)$/.exec(a?.now?.wait ?? "")?.[1]?.split(/[,、]/).map((x) => Number(x.replace(/\D/g, ""))) ?? a?.after ?? [];
  const before = named.map((n) => acts.find((b) => b.k === n && !b.done)).find(Boolean);
  if (before) return `#${before.k} ${cutW(before.text, 24)} 做完`;
  const w = a?.wait && !a.wait.met ? a.wait : null;
  if (w?.kind === "time") return timeKey(w.key, now);
  const plain = w ? { ci: "CI 跑完", pr: "PR 合併", review: "審查", ask: "你回答", scratch: "試跑", deploy: "上線", act: `${actKey(w.key).trim()}做完`.replace(/(\d)做完$/, "$1 做完") }[w.kind] : null;
  if (plain) return plain;
  // kit's own notice (事件：… 沒有行動在等) is no word of what the act waits for (#253)
  const said = last?.text && last.kind !== "notice" && !/^[a-z]+:\S+$/.test(String(last.text).trim()) ? last.text : null;
  return cutW(said ?? a?.text ?? "", 40);
}
export function whereOf(x, { acts = x?.acts ?? [], steps = x?.steps ?? [], flag = null, ask = null, last = x?.last ?? null, now = Date.now() } = {}) {
  if (!x || x.state === "done") return null;
  if (x.stuckYou || ask) return { tone: "you", text: ask ? `等你：${cutW(ask, 60)}` : "等你" };
  const open = acts.filter((a) => !a.done);
  if (!open.length) return flag ? { tone: "stuck", text: `卡住：${flag}` } : acts.length ? { tone: "idle", text: "都做完了，等收尾" } : null;
  const k = Number(/^行動 #(\d+)/.exec(x.stuck ?? "")?.[1]) || null;
  const a = open.find((b) => b.k === k) ?? open.find((b) => b.wait && !b.wait.met) ?? open[0];
  const words = waitWords(a, acts, last, now), due = a.wait && !a.wait.met ? waitDue(a.wait) : null, over = due != null && now >= due;
  if (flag || over) return { tone: "stuck", text: `卡住：${over ? `等${/^[A-Za-z0-9#]/.test(words) ? " " : ""}${words}，超過預計 ${Math.max(1, Math.floor((now - due) / 60000))} 分鐘` : flag}` };
  const live = steps.find((s) => s.live), doing = live && acts.find((b) => b.k === live.k);
  if (doing) return { tone: "doing", text: `在做：#${doing.k} ${cutW(doing.text, 30)}` };
  // kit says it is being done, its cell not at it now (1.104's 已接 / 忙別的, 1.101's N 小時沒動靜): grey, never 在做
  if (a.now?.state === "doing") { const st = steps.find((s) => s.k === a.k);
    return { tone: "wait", text: `${st?.tone === "stale" ? `${st.quiet} 小時沒動靜` : st?.what === "忙別的" ? "負責的人在忙別的" : "已接"}：#${a.k} ${cutW(a.text, 30)}` }; }
  const waits = (a.wait && !a.wait.met) || a.now?.state === "waiting" || a.after.some((n) => acts.some((b) => b.k === n && !b.done));
  if (waits) return { tone: "wait", text: `在等：${words}`, since: a.wait?.since ?? null, due };
  return { tone: "idle", text: `接著：#${a.k} ${cutW(a.text, 30)}` };
}
// kit mod 1.119 (#295 誰在做): the task a cell is at now: one of its open acts is that cell's and moving (moveOf: Herdr says
// it works and it reported there in the last 10 minutes); none: null
export function movingTask(tasks, addr, ags, now = Date.now()) {
  const at = (y, c) => (c.includes("/") || !y.host ? c : `${y.host}/${c}`);
  for (const y of tasks ?? []) {
    const live = (c) => { const g = ags.find((z) => z.address === at(y, c)); return g ? { on: g.status === "working" } : null; };
    if ((y.acts ?? []).some((a) => !a.done && cellOfAct(a) && at(y, cellOfAct(a)) === addr && moveOf(a, live, now)?.k === "moving")) return y;
  }
  return null;
}
// kit mod 1.286 (#1278): the task a cell's own line names (common.js CELL_LINES, 「在做：…（#1278）」), when that cell is on it: a cell
// on many tasks is on what it says, not on the first of the list. A PR's number is no task of its; none: null.
// 1.287: the list is kit's short one (its newest, and yours). The line's last word 「（#N）」 is how kit writes the task: one not
// in the list is taken as said, not another guessed in its place (kit reads it by its number, and leaves out one it can't)
const TAIL = /（#(\d+)）(?:（預計[^）]*）)?\s*$/;
export function saidTask(tasks, addr, text) {
  const all = tasks ?? [], at = (y, c) => (c.includes("/") || !y.host ? c : `${y.host}/${c}`);
  for (const [, n] of (text ?? "").matchAll(/#(\d+)/g)) {
    const y = all.find((y) => y.id === Number(n) && [...(y.tabs ?? []), ...(y.acts ?? []).map(cellOfAct)].some((c) => c && at(y, c) === addr)); if (y) return y;
  }
  const id = Number(TAIL.exec(text ?? "")?.[1]);
  return id && all.length && !all.some((y) => y.id === id) ? { id, host: all.some((y) => !y.host) ? null : all[0].host } : null;
}
// a task card's meetings (kit api 1.32): [{ m, topic, with: [agent], open, at, replies }], each checked; none (an older
// kit, a private card): []
export function meetsOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).filter((x) => x && typeof x === "object" && Number.isInteger(x.m) && x.m > 0).map((x) => ({
    m: x.m, topic: typeof x.topic === "string" ? x.topic.slice(0, 300) : "", with: Array.isArray(x.with) ? x.with.map((a) => str(a, 64)).filter(Boolean).slice(0, 12) : [],
    open: x.open === true, at: ms(x.at), replies: Number.isInteger(x.replies) && x.replies > 0 ? x.replies : 0,
    // kit api 1.46: the step (1 先問清楚 … 4 寫成任務卡), each one asked (handed in its way or not), the ways and the one
    // the supervisor recommends, the conclusion
    step: Number.isInteger(x.step) && x.step >= 1 && x.step <= 4 ? x.step : null,
    members: Array.isArray(x.members) ? x.members.filter((y) => y && str(y.agent, 64)).slice(0, 12)
      .map((y) => ({ agent: y.agent, replied: y.replied === true, at: ms(y.at), text: str(y.text, 300) })) : null,
    options: Array.isArray(x.options) ? x.options.filter((y) => y && Number.isInteger(y.n) && str(y.text, 300)).slice(0, 9)
      .map((y) => ({ n: y.n, text: y.text.slice(0, 300), recommended: y.recommended === true })) : [],
    conclusion: str(x.conclusion, 600) }));
}
// a card's open 分工 meeting (kit api 1.51: taking or opening a card in a channel of two or more asks its members who
// does what) in a few words: 分工中, and who hasn't answered (by name with kit api 1.46's members, else how many); null
// without one
export function splitText(x) {
  const m = x?.meets?.find((y) => y.open && y.topic === "分工");
  if (!m) return null;
  const left = m.members ? m.members.filter((y) => !y.replied).map((y) => y.agent) : null, n = left ? left.length : Math.max(0, m.with.length - m.replies);
  return n ? `分工中 · 等 ${left ? left.join("、") : `${n} 個`}回` : "分工中";
}
// a task card's 3 shas (kit api 1.46): sent for review, reviewed OK, installed; ok: reviewed is the one sent, same: and
// installed too. None sent nor reviewed: null
export function shasOf(x) {
  const h = (v) => (typeof v === "string" && /^[0-9a-f]{4,64}$/i.test(v) ? v : null);   // whole: kit compares, the card shows 7
  if (!x || typeof x !== "object" || (!h(x.sent) && !h(x.reviewed))) return null;
  // kit 0.32.1 (api 1.47): live is each machine's [{ machine (null: an old single one), kind, sha, tree, from, how, same }];
  // same null: kinds that can't be compared (a commit and a file). sent / reviewed say their kind and how too.
  // file: a script's sha256, its first 8; reported: said by who installed it, not read by kit
  const each = Array.isArray(x.live) ? x.live.filter((y) => y && typeof y === "object").slice(0, 12)
    .map((y) => ({ machine: str(y.machine, 64), sha: h(y.sha), same: typeof y.same === "boolean" ? y.same : null, file: y.kind === "file",
      reported: y.how === "reported" })) : null;
  return { sent: h(x.sent), reviewed: h(x.reviewed), live: each ? null : h(x.live), each, ok: x.ok === true, same: x.same === true,
    sentFile: x.sent_kind === "file", reviewedFile: x.reviewed_kind === "file", sentReported: x.sent_how === "reported", reviewedReported: x.reviewed_how === "reported" };
}
// kit status's tasks (kit api 1.28): the task cards not done yet, newest first, each checked; an older kit: null
//   { id, title, channel, state, agents, tabs, since, at, last, private, asks }   since, at: Unix ms; private: title
//   「（私人）」, no last; asks (kit api 1.29, not required): how many of its questions wait for you; acts (kit api 1.30):
//   actsOf, private: []; meets (kit api 1.32): meetsOf, private: []
// kit api 1.65 (#259, 站長: 「這卡我是？」): the card's tie to you, kit's word and its sentence; an older kit: nulls
const FOR_YOU = ["ask", "accept", "opened", "none"];
export const forYouOf = (x) => (FOR_YOU.includes(x?.for_you) ? { forYou: x.for_you, forYouWhy: str(x.for_you_why, 60) } : { forYou: null, forYouWhy: null });
// kit mod 1.198 (#766): a done act in the list (shared, every page reads it whole) without what only an open card shows
// (its wait, where its cell stood, its proof: the card's own kit task show has them): 30 cards' done acts were ~60% of it
const leanDone = (a) => (a.done ? { k: a.k, text: a.text, agent: a.agent, after: a.after, done: true, at: a.at, wait: null, now: null, proof: null } : a);
export function tasksOf(list, max = 30) {
  if (!Array.isArray(list)) return null;
  const names = (v) => (Array.isArray(v) ? v.map((x) => str(x, 64)).filter(Boolean).slice(0, 8) : []);
  return list.slice(0, max).filter((x) => x && typeof x === "object" && Number.isInteger(x.id) && x.id > 0).map((x) => {
    const own = x.private === true, acts = own ? [] : actsOf(x.acts), more = own ? 0 : actsMore(x.acts, acts, x.acts_more);
    // kit api 1.58 / 1.61 (#240): where it is stuck, and whether that is on you; steps, doneActs, pill: for drawing
    const stuck = !own && typeof x.stuck === "string" && x.stuck.trim() ? x.stuck.trim().slice(0, 300) : null, stuckYou = x.stuck_you === true;
    const y = { id: x.id, title: own ? "（私人）" : str(x.title, 300) ?? "", channel: str(x.channel, 64), state: str(x.state, 20) ?? "new",
      agents: names(x.agents), tabs: names(x.tabs), since: ms(x.since), at: ms(x.at), last: own ? null : lineOf(x.last), private: own,
      asks: Array.isArray(x.asks) ? x.asks.length : 0, acts: acts.map(leanDone), actsMore: more, meets: own ? [] : meetsOf(x.meets),
      stuck, stuckYou, steps: actStepsOf(acts, stuck, stuckYou), doneActs: acts.filter((a) => a.done).length + more, every: rulesOf(x.every), ...forYouOf(x) };
    return { ...y, pill: pillOf(y) };
  });
}
// kit mod 1.177 (#656): a card's recurring rules as kit gives them (kit task list --every --json): words (the spec in words),
// agent (the cell each round wakes), next (ms; null: on an event or stopped), stopped (why; null: running). Every one of them
// (kit mod 1.258: the first 20 of a card, stopped ones among them, left 73 of 193 running rules out)
const ruleWords = (e) => { const w = str(e.words, 64) ?? str(e.spec, 64) ?? ""; return /^(每次 )?on:/.test(w) ? "有事件時" : w; };   // on:<name> is kit's own name for an event
export function rulesOf(v) {
  return (Array.isArray(v) ? v : []).filter((e) => e && Number.isInteger(e.r)).map((e) => ({ r: e.r, text: str(e.text, 300) ?? "",
    words: ruleWords(e), agent: str(e.agent, 64), fresh: e.fresh === true, next: ms(e.next), stopped: typeof e.stopped === "string" ? e.stopped.slice(0, 300) : null }));
}
// the task cards of every machine whose kit has them (not a report file's: its task commands are another account's
// kit), each with where it was read and the Herdr machine to run kit task there on (host: null is this computer);
// null: no machine's kit has task cards (all older than kit 0.23.0)
export function taskRows(rows) {
  const has = (rows ?? []).filter((r) => r.state === "ok" && !r.reported && Array.isArray(r.tasks));
  if (!has.length) return null;
  const ags = agents() ?? [], now = Date.now();
  return has.flatMap((r) => r.tasks.map((x) => withMoves({ ...x, key: `${r.key}#${x.id}`, where: rowLabel(r), host: r.here ? null : r.machine ?? null }, ags, now)));
}
// kit mod 1.105 (#253): a list row's steps and pill as 1.104's dots: an act in the doing is 在做 only while its cell really
// works on it now (Herdr's word at this read, moveOf), else 已接 / 忙別的; a card with none in the doing as it was
function withMoves(x, ags, now) {
  if (!(x.acts ?? []).some((a) => !a.done && a.now?.state === "doing")) return x;
  const live = (c) => { const g = ags.find((y) => y.address === (c.includes("/") || !x.host ? c : `${x.host}/${c}`)); return g ? { on: g.status === "working" } : null; };
  const steps = actStepsOf(x.acts.map((a) => ({ ...a, move: moveOf(a, live, now) })), x.stuck, x.stuckYou, now);
  return { ...x, steps, pill: pillOf({ ...x, steps }) };
}
// what waits for a person on every machine and account the 各機器 load asked (rows), each with where it was read and
// the Herdr machine it is on (host: null is this computer), for finding the agent that waits (its pid); answer: its kit
// takes kit pending answer (api 1.27; not a report file's, that is another account's kit). One just answered here (kit
// mod 1.100, common.js ANSWERED) is left out before kit's next read says so
// cell: who asked, addressed from here; talked: when you last typed to it, which only its own machine's kit knows (#1272)
export function pendingRows(rows) {
  const gone = answeredNow(), ok = (rows ?? []).filter((r) => r.state === "ok" && !r.reported), at = (r, tab) => (r.here || !r.machine ? tab : `${r.machine}/${tab}`);
  const talked = new Map(ok.flatMap((r) => Object.entries(r.claude?.tabs ?? {}).filter(([, x]) => x.talked).map(([id, x]) => [at(r, id), x.talked])));
  // machine/tab with a machine not listed here is this computer, as another machine's kit calls it
  const cellOf = (r, tab) => { if (!tab || r.reported) return null; const [host, id] = tab.split("/"); return !id ? at(r, tab) : rows.some((x) => x.machine === host) ? tab : id; };
  return (rows ?? []).filter((r) => r.state === "ok")
    .flatMap((r) => (r.pending ?? []).map((p) => ({ ...p, cell: cellOf(r, p.tab), talked: talked.get(cellOf(r, p.tab)) ?? null, where: rowLabel(r), host: r.here ? null : r.machine ?? null, here: Boolean(r.here),
      answer: !r.reported && apiCmp(apiOf(r.api) ?? [0, 0], [1, 27]) >= 0,
      // kit api 1.46: an answer says where it came from (--from) and can be taken back for a few seconds (kit pending undo)
      from: !r.reported && apiCmp(apiOf(r.api) ?? [0, 0], [1, 46]) >= 0 })))
    .filter((p) => !gone.has(askKey(p)));
}
// kit mod 1.114: what was answered on every machine (answeredOf), newest first, with its host as pendingRows'
export const doneRows = (rows) => (rows ?? []).filter((r) => r.state === "ok")
  .flatMap((r) => (r.answered ?? []).map((a) => ({ ...a, where: rowLabel(r), host: r.here ? null : r.machine ?? null }))).sort((a, b) => b.at - a.at);
// a report file's text -> { status } or { why }
export function readReport(text, file) {
  if (text == null) return { why: `還沒有回報檔 ${file}` };
  if (text.length > REPORT_MAX) return { why: `回報檔太大（超過 64 KB），不讀：${file}` };
  let j;
  try { j = JSON.parse(text); } catch { return { why: `回報檔不是 JSON：${file}` }; }
  const s = readStatus(j);
  return s ? { status: s } : { why: `回報檔不是 kit status --json 的內容：${file}` };
}
// <appHome>/kit-machines.json -> { reported: [{ label, machine, file }], error }; none: no rows, no error
export function readSettings(text) {
  if (text == null || !String(text).trim()) return { reported: [], error: null };
  let j;
  try { j = JSON.parse(text); } catch { return { reported: [], error: `${SETTINGS_FILE} 不是 JSON` }; }
  const list = j && typeof j === "object" && Array.isArray(j.reported) ? j.reported : null;
  if (!list) return { reported: [], error: `${SETTINGS_FILE} 要有 "reported": [ … ]` };
  const reported = [];
  for (const x of list.slice(0, 20)) {
    const label = str(x?.label, 60), file = str(x?.file, 500);
    const machine = x?.machine == null ? null : str(x.machine, 200);
    if (label && file && (x?.machine == null || machine)) reported.push({ label, machine, file });
  }
  return { reported, error: reported.length < list.length ? `${SETTINGS_FILE} 有 ${list.length - reported.length} 筆缺 label 或 file，沒用` : null };
}

// The approvals to trust: a report file is the account's own word (anyone who can write that file could put any serial
// in it), so the rows asked directly come first and the reported ones count only when no asked row has valid approvals
// (Windows: kit there never has approvals of its own). -> the rows with valid approvals, and whether they are reported
function trusted(rows) {
  const ok = rows.filter((r) => r.state === "ok" && r.approvals?.valid);
  const asked = ok.filter((r) => !r.reported);
  return asked.length ? { rows: asked, reported: false } : { rows: ok, reported: ok.length > 0 };
}
// the newest kit and api among the rows that answered, and the newest valid approval serial (serialReported: it is
// only a report file's, see trusted)
export function newest(rows) {
  let kit = null, api = null, serial = null;
  for (const r of rows) {
    if (r.state !== "ok") continue;
    if (r.kit && (!kit || verCmp(r.kit, kit) > 0)) kit = r.kit;
    const a = apiOf(r.api);
    if (a && (!api || apiCmp(a, api) > 0)) api = a;
  }
  const t = trusted(rows);
  for (const r of t.rows) if (r.approvals.serial != null && (serial == null || r.approvals.serial > serial)) serial = r.approvals.serial;
  return { kit, api, serial, serialReported: serial != null && t.reported };
}
// what a row lacks next to the newest: [{ name, kit }], and the kit version that has them all
export function missing(row, top) {
  const mine = apiOf(row.api) ?? [0, 0];
  if (!top.api || apiCmp(mine, top.api) >= 0) return { lacks: [], kit: null };
  const lacks = FEATURES.filter((f) => apiCmp(apiOf(f.api), mine) > 0 && apiCmp(apiOf(f.api), top.api) <= 0).map(({ name, kit }) => ({ name, kit }));
  // the newest kit's api is not in this table (newer than it, or a gap in it): its new things unnamed
  if (!FEATURES.some((f) => apiCmp(apiOf(f.api), top.api) === 0)) lacks.push({ name: `kit ${top.kit ?? "新版"} 的新功能`, kit: top.kit });
  const kit = lacks.reduce((v, f) => (f.kit && (!v || verCmp(f.kit, v) > 0) ? f.kit : v), null) ?? top.kit;
  return { lacks, kit };
}
// every repo the row reported whose approved commit it knows: all at it -> true, any not -> false, none known -> null
export function atApproved(row) {
  const known = [row.self, ...(row.sources ?? [])].filter((x) => x?.approved);
  return known.length ? known.every((x) => x.commit === x.approved) : null;
}
// the approved commits to compare this computer's sources with: this computer's own approvals, else the row with the
// newest valid serial among the trusted ones (asked rows; reported ones only when there is no asked one)
// -> { row, of(name) } or null
export function approvedRef(rows) {
  const t = trusted(rows);
  const here = t.rows.find((r) => r.here);
  const row = here ?? [...t.rows].sort((a, b) => (b.approvals.serial ?? -1) - (a.approvals.serial ?? -1))[0];
  if (!row) return null;
  const of = (name) => [row.self, ...(row.sources ?? [])].find((x) => x?.name === name)?.approved ?? null;
  return { row, of };
}
// the command to copy for this row: kit.cmd (Windows) -> PowerShell; sh -> Mac / Linux
export const upgradeFor = (via) => UPGRADE[via === "cmd" ? "cmd" : "sh"];
export const rowLabel = (r) => (r.here ? "這台電腦" : r.reported ? r.label : r.machine);

// ---------- loading (only once the tab is shown; every row asked at once) ----------
export function machinesData() { return readShared(MACHINES) ?? null; }
export function machinesLoading() { const d = machinesData(); return Boolean(d && !d.done && Date.now() - (d.started ?? 0) < LOAD_TTL); }
// due: never loaded, a load that never finished (Herdr quit meanwhile), or 10 minutes old
export function machinesDue() { const d = machinesData(); return !machinesLoading() && (!d?.rows || !d.done || Date.now() - (d.at ?? 0) > STALE); }

// machine name -> why it can't be asked now (null: ask it): spaces, Herdr's connections, hc machine ls
async function knownMachines() {
  const known = new Map();
  for (const s of spaces() ?? []) if (s?.machine) known.set(s.machine, null);
  for (const m of machines() ?? []) if (m?.name) known.set(m.name, m.layout === "unavailable" ? "Herdr 現在連不到那台" : known.get(m.name) ?? null);
  try {
    const r = await hc(["machine", "ls", "--json"]);
    for (const m of JSON.parse(String(r?.stdout ?? "")).machines ?? []) {
      if (!m?.name || typeof m.name !== "string") continue;
      const down = m.state && m.state !== "connected" ? `沒連上（${m.state}）` : null;
      known.set(m.name, down ?? known.get(m.name) ?? null);
    }
  } catch {}   // an hc without machine ls: the spaces' machines are enough
  return known;
}
// 找我的 (kit office mine, about 1 s): read at most every 15 s (kit status every 5 s here), at once after a 清掉 (mineAgain)
const MINE_TTL = 15000;
let mineLast = { at: 0, data: null };
export const mineAgain = () => { mineLast = { ...mineLast, at: 0 }; };
async function mineNow() {
  if (Date.now() - mineLast.at < MINE_TTL) return mineLast.data;
  const j = kitJson(await kit(["office", "mine", "--json"], ASK_TTL), "kit office mine");
  mineLast = { at: Date.now(), data: j.error ? mineLast.data : mineOf(j.data) };
  return mineLast.data;
}
// one machine (null: this computer), the way the mod always runs kit there
// the last patrol read here: when, for which kit status hash, its stuck list
const PATROL_EVERY = 30000;
let patrolLast = { at: 0, hash: null, stuck: null };
export const patrolAged = (ms = PATROL_EVERY) => { patrolLast = { ...patrolLast, at: patrolLast.at - ms }; };   // (tests: time passing)
const noLite = new Map();   // machine → when its kit refused --lite from another one (asked again after LITE_AGAIN: it may be updated by then)
const LITE_AGAIN = 3600000;
const statusSeen = new Map();   // machine ("": this one) → { hash, data }: kit status's last full answer
// kit status --json there (null: this computer) -> { r, j }: kit's run, and its JSON (kitJson's)
async function statusOf(machine, since = apiAtLeast(machine, 67)) {
  // kit api 1.67: --since-hash, the last answer's hash: unchanged, kit says {"same": true} and the last one is used (285 KB not read and parsed every 5 s)
  const key = machine ?? "", seen = since ? statusSeen.get(key) : null;
  // --lite (api 1.67 too, kit mod 1.260 #693): a done act without its proof, times and long words, which no list draws (2.4 MB → 0.7);
  // another machine's kit may let only the plain form in (peer.rs, before #693 act 179): refused, asked so for an hour (kit mod 1.261)
  const lite = since && !(Date.now() - (noLite.get(key) ?? -Infinity) < LITE_AGAIN);
  const ask = (l) => kit(["status", "--json", ...(since ? [...(l ? ["--lite"] : []), "--since-hash", seen?.hash ?? ""] : [])], ASK_TTL, machine);
  let r = await ask(lite);
  if (r.missing || r.timedOut) return { r, j: {} };
  let j = kitJson(r, "kit status --json");
  if (j.error && lite && machine) {
    const r2 = await ask(false), j2 = r2.missing || r2.timedOut ? {} : kitJson(r2, "kit status --json");
    if (j2.data) { noLite.set(key, Date.now()); r = r2; j = j2; }
  }
  if (j.data?.same === true) j = seen && j.data.hash === seen.hash ? { data: seen.data } : (statusSeen.delete(key), kitJson(await kit(["status", "--json"], ASK_TTL, machine), "kit status --json"));
  else if (typeof j.data?.hash === "string") statusSeen.set(key, { hash: j.data.hash, data: j.data });
  return { r, j };
}
// (#961) the cards on another machine (common.js cardsOn): what kit status there says of them, its cells turned around, and
// its patrol's stuck list (asked as often as this computer's) -> { s, stuck } or { why }
let farLast = { on: null, data: null, s: null, readAt: null, at: 0, stuck: null };
async function farCards(c) {
  if (farLast.on !== c.on) farLast = { on: c.on, data: null, s: null, readAt: null, at: 0, stuck: null };
  const { r, j } = await statusOf(c.on, true), fresh = j.data !== farLast.data, s = !j.data ? null : fresh ? readStatus(cardsIn(j.data, c)) : farLast.s;
  if (!s) return { why: clean(r.missing || r.timedOut ? r.err : j.error?.message ?? "kit status 的輸出讀不懂") };
  if (fresh || Date.now() - farLast.at >= PATROL_EVERY) {
    const p = kitJson(await kit(["office", "patrol", "--json"], ASK_TTL, c.on), "kit office patrol");
    farLast = { ...farLast, at: Date.now(), stuck: p.error ? farLast.stuck : stuckOf(p.data?.stuck) };
  }
  farLast = { ...farLast, data: j.data, s, readAt: Date.now() };
  return { s, stuck: farLast.stuck };
}
// this computer's row with the cards of c.on in it; not read this time: the row's own from before stay, stale says so
// (nothing from before: mark just the cards missing, keeping local accounts and questions). A question's pid there is no program here
const CARD_PARTS = { pending: [], answered: [], tasks: null, office: null, stuck: null, mine: null, channels: null, cells: null };
function withCards(row, c, f) {
  if (f.s) {
    const s = f.s;
    return { ...row, tasks: s.tasks, office: s.office, channels: s.channels, cells: s.cells, stuck: f.stuck, tasksOn: c.on, stale: null,
      pending: [...row.pending, ...s.pending.filter((p) => p.kind !== "sign").map((p) => ({ ...p, pid: null, up: [] }))],
      answered: [...row.answered, ...s.answered].sort((a, b) => b.at - a.at) };
  }
  const was = (machinesData()?.rows ?? []).find((x) => x.here && x.tasksOn === c.on);
  if (!was || was.stale?.missing) return { ...row, ...CARD_PARTS, pending: row.pending, answered: row.answered, tasksOn: c.on,
    stale: { on: c.on, why: `任務卡在 ${c.on}：${f.why}`, missing: true, since: null } };
  return { ...row, ...Object.fromEntries(Object.keys(CARD_PARTS).map((k) => [k, was[k] ?? CARD_PARTS[k]])), tasksOn: c.on,
    stale: { on: c.on, why: f.why, since: farLast.readAt ?? was.stale?.since ?? was.asked ?? null } };
}
// the cards' machine's own row without them (they are in this computer's): only its sources to approve are its own
const bare = (row) => ({ ...row, ...CARD_PARTS, pending: (row.pending ?? []).filter((p) => p.kind === "sign") });
export async function askKit(machine) {
  // kit mod 1.113: this computer's patrol and 找我的 asked with kit status, not after it, once its kit is known to have them
  const early = !machine && apiAtLeast(null, 31), patrol = () => kit(["office", "patrol", "--json"], ASK_TTL);
  // (1.171, #633) the patrol takes about 2 s of a core: run every 5 s it kept a third of the Mac's CPU busy. Asked at most
  // every PATROL_EVERY, or at once when kit status changed (a card, a question, a cell): its last stuck list is kept meanwhile
  const due = early && Date.now() - patrolLast.at >= PATROL_EVERY;
  const ahead = early ? [due ? patrol() : null, apiAtLeast(null, 60) ? mineNow() : null] : null;
  // (#961) the cards on another machine, as last time: asked beside kit status here, not after it
  const cards = machine ? null : cardsOn(), farAhead = cards ? farCards(cards) : null;
  const { r, j } = await statusOf(machine);
  if (r.missing || r.timedOut) return { state: "down", why: clean(r.err) };
  const s = j.data ? readStatus(j.data) : null;
  if (s && !machine && noteCards(str(j.data.tasks_on, 64), str(j.data.tasks_as, 64))) { mineAgain(); if (ahead) ahead[1] = null; }   // 找我的 read before it was known: again
  // this computer's kit api 1.31: what its office's patrol finds stuck (a read: kit office patrol without --nudge)
  let stuck = null;
  if (s && !machine && apiCmp(apiOf(s.api), [1, 31]) >= 0) {
    const h = typeof j.data?.hash === "string" ? j.data.hash : null, again = ahead?.[0] ?? (!early || !h || h !== patrolLast.hash ? patrol() : null);
    if (again) patrolLast = { at: Date.now(), hash: h, stuck: stuckOf(kitJson(await again, "kit office patrol").data?.stuck) };
    stuck = patrolLast.stuck;
  }
  const mine = s && !machine && apiCmp(apiOf(s.api), [1, 60]) >= 0 ? await (ahead?.[1] ?? mineNow()) : null;
  if (s) noteHold(machine, j.data.hold);   // (offerRelaunch: none inside office.conf hold=)
  if (s) relaunchFromKit(j.data.relaunch, machine).catch(() => {});   // kit api 1.49 (relaunch=auto); none listed: no patrol rows either
  if (s) {
    const row = { state: "ok", ...s, stuck, mine, at: null, reportedAt: s.at, hasStatus: true, via: r.via }, c = cardsOn();
    if (!c) return row;
    if (machine) return machine === c.on ? bare(row) : row;
    return withCards(row, c, await (c.on === cards?.on && c.as === cards.as ? farAhead : farCards(c)));
  }
  // an older kit, without kit status: its version and api only
  const [a, v] = await Promise.all([kit(["api"], OLD_TTL, machine), kit(["--version"], OLD_TTL, machine)]);
  if (a.missing || a.timedOut) return { state: "down", why: clean(a.err) };
  const api = a.code === 0 ? apiOf(a.out) : null, version = v.code === 0 ? String(v.out).trim().match(/^kit\s+(\S+)/)?.[1] ?? null : null;
  if (!api && !version) return { state: "error", why: clean(a.err || v.err || "kit 沒說它的版本") };
  return { state: "ok", kit: version, api: api ? api.join(".") : "0.0", user: null, self: null, approvals: null, sources: null, hasStatus: false, via: r.via ?? a.via };
}
const sepOf = (p) => (String(p).includes("\\") ? "\\" : "/");
// a report file, read (never run) on its machine
async function askReport(row) {
  const text = await readTextFile(row.file, { on: row.machine ?? null }).catch((e) => { throw new Error(`讀不到 ${row.file}（${clean(e?.message ?? e)}）`); });
  const r = readReport(text, row.file);
  return r.status ? { state: "ok", ...r.status, reportedAt: r.status.at, hasStatus: true } : { state: "error", why: r.why };
}

// what waits for a person changes by the minute (an agent's kit pending add / done), the rest of a row by the day:
// between the 10-minute loads, pending (and the task cards) alone is asked again (kit status there, 0.1–0.3 s; a report file read again)
// and only it is replaced: this computer's every PEND_HERE, every row that answered every PEND_EVERY. The agent's own
// line (kit note) is read every 15 s, so its card's color keeps up with its words. One at a time across every copy.
export const PEND_HERE = 5000, PEND_EVERY = 15000;
const SLACK = 500;   // the 5-second timer that asks may run a little early
// pendBusy: when the read under way began (0: none). One that never ended (out of memory, #693 12/26: the list stood still for
// 13 minutes) holds the next ones up for LOAD_TTL at most
let pendBusy = 0, pendAgain = null;
const pendRuns = () => pendBusy > 0 && Date.now() - pendBusy < LOAD_TTL;
// kit mod 1.113: when pending was last asked, kept here for the MACHINES value it was asked on (writing the 500 KB value
// only to note the time made every mod draw again and every reader copy it, every 5 s); a newer value carries its own
let pendMark = { d: null, at: 0, hereAt: 0 }, pendSig = { d: null, sigs: {} };
const pendTimes = (d) => (pendMark.d === d ? pendMark : { d, at: d.pendAt ?? 0, hereAt: d.pendHereAt ?? 0 });
// -> "all", "here" (this computer only) or null (not yet)
export function pendingDue() {
  const d = machinesData();
  if (!(d?.rows && d.done) || pendRuns() || machinesLoading()) return null;
  const m = pendTimes(d), now = Date.now(), all = Math.max(m.at, d.at ?? 0);
  if (now - all >= PEND_EVERY - SLACK) return "all";
  return now - Math.max(m.hereAt, all) >= PEND_HERE - SLACK ? "here" : null;
}
const PEND_KEYS = { pending: [], answered: [], tasks: null, office: null, stuck: null, mine: null, channels: null, relaunch: [], compact: [], claude: null, swap: null, codex: null, cells: null };   // claude: #601, a cell's account and model as soon as changed
const pendPart = (s) => ({ ...Object.fromEntries(Object.entries(PEND_KEYS).map(([k, none]) => [k, s[k] ?? none])),
  tasksOn: s.tasksOn ?? null, stale: s.stale ?? null });   // (#961: the cards' machine not read now)
// asked while a read runs (an answer, a line said): once more when it ends, not dropped
export function refreshPending(cx, which = "all") {
  const d = machinesData();
  if (!d?.rows) return;
  if (pendRuns()) { pendAgain = pendAgain === "all" || which === "all" ? "all" : "here"; return; }
  const at = Date.now(), was = pendTimes(d);
  pendBusy = at;
  pendMark = { d, at: which === "all" ? at : was.at, hereAt: at };
  const seq = d.seq;
  cx.spawn(async (cx) => {
    try {
      const got = {};
      await Promise.all(d.rows.filter((r) => r.state === "ok" && r.hasStatus && (which === "all" || r.here)).map(async (row) => {
        try {
          const s = row.reported ? await askReport(row) : await askKit(row.machine);
          if (s.state === "ok" && s.hasStatus) got[row.key] = pendPart(s);
        } catch {}
      }));
      const now = machinesData();
      if (now?.seq !== seq || !Object.keys(got).length) return;   // a full load started meanwhile: it has newer
      // kit mod 1.113: the same as shown (quiet times): nothing written, nothing drawn again. What this wrote last is kept
      // as text for the value it became (one JSON.stringify of the new read, not two)
      const rows = now.rows ?? [], sigs = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, JSON.stringify(v)]));
      const was = (r) => (pendSig.d === now && r.key in pendSig.sigs ? pendSig.sigs[r.key] : JSON.stringify(pendPart(r)));
      if (rows.every((r) => !(r.key in got) || was(r) === sigs[r.key])) { if (now !== pendMark.d) pendMark = { ...pendMark, d: now }; return; }
      writeShared(MACHINES, { ...now, pendAt: pendMark.at, pendHereAt: pendMark.hereAt, rows: rows.map((r) => (r.key in got ? { ...r, ...got[r.key] } : r)) });
      pendSig = { d: machinesData(), sigs: { ...(pendSig.d === now ? pendSig.sigs : {}), ...sigs } };
      cx.notify();
    } finally {
      if (pendBusy !== at) return;   // given up on, and a newer one runs
      pendBusy = 0;
      const again = pendAgain; pendAgain = null;
      if (again) refreshPending(cx, again);
    }
  });
}

export function loadMachines(cx) {
  const seq = (machinesData()?.seq ?? 0) + 1, started = Date.now();
  writeShared(MACHINES, { ...(machinesData() ?? {}), seq, started, done: false });
  const mine = () => machinesData()?.seq === seq;
  const put = (f) => { if (mine()) writeShared(MACHINES, f(machinesData())); };
  cx.spawn(async (cx) => {
    const known = await knownMachines();
    const home = appHome(), settings = readSettings(await readTextFile(`${home}${sepOf(home)}${SETTINGS_FILE}`).catch(() => null));
    const before = new Map((machinesData()?.rows ?? []).filter((r) => r.state === "ok" && r.hasStatus).map((r) => [r.key, r]));
    const rows = [{ key: "here", machine: null, here: true, state: "loading" },
      ...[...known].sort(([a], [b]) => a.localeCompare(b)).map(([m, why]) => ({ key: `m:${m}`, machine: m, state: why ? "down" : "loading", why })),
      ...settings.reported.map((x, i) => {
        const why = x.machine && !known.has(x.machine) ? `這個 Herdr 不認得 ${x.machine}，不讀` : x.machine ? known.get(x.machine) : null;
        return { key: `r:${i}`, ...x, reported: true, state: why ? "down" : "loading", why };
      })].map((r) => {
        // read before: shown as it was while read again (else every reload, a busy machine's tasks and asks went to 0)
        const was = before.get(r.key);
        return r.state === "loading" && was ? { ...was, ...r, state: "ok", again: true } : r;
      });
    put((d) => ({ ...d, rows, settingsError: settings.error, at: Date.now() }));
    cx.notify();
    const mods = readMods().then((m) => { put((d) => ({ ...d, mods: m })); cx.notify(); }, () => {});   // #1094
    await Promise.all(rows.filter((r) => r.state === "loading" || r.again).map(async (row) => {
      let got;
      try { got = row.reported ? await askReport(row) : await askKit(row.machine); }
      catch (e) { got = { state: "error", why: String(e?.message ?? e) }; }
      // not read this time (kit too slow on a busy machine): what was read stays, saying since when and why
      const keep = row.again && !(got.state === "ok" && got.hasStatus);
      // A previous local status doesn't mean we ever read the remote cards (#1362).
      const stale = row.stale?.missing ? row.stale : { why: got.why ?? "讀不到", since: row.asked ?? null };
      put((d) => ({ ...d, rows: (d.rows ?? []).map((r) => (r.key !== row.key ? (row.here && got.tasksOn && r.machine === got.tasksOn && !r.reported && r.state === "ok" ? bare(r) : r) : keep ? { ...r, again: false, stale }
        : { ...r, ...got, asked: Date.now(), again: false, tasksOn: got.tasksOn ?? null, stale: got.stale ?? null })) }));
      cx.notify();
    }));
    await mods;
    put((d) => ({ ...d, done: true, at: Date.now() }));
    cx.notify();
  });
}

// ---------- the tab ----------
export function machinesTab(t, z) {
  const d = machinesData(), rows = d?.rows ?? [], top = newest(rows), loading = machinesLoading();
  const box = v_flex().id("kit-machines-body").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(8).gap(2);
  if (!d?.rows) return box.child(h_flex().gap(6).items_center().text_color(t.muted).child(spin(z - 1, t.muted)).child("讀取中…"));
  const head = [top.kit ? `kit ${top.kit}` : null, top.serial != null ? `核准簽到第 ${top.serial} 號${top.serialReported ? "（自報）" : ""}` : null].filter(Boolean).join(" · ");
  box.child(h_flex().gap(6).items_center().pb(6).font_semibold()
    .child(`最新：${head || "—"}`).when(loading, (el) => el.child(spin(z - 2, t.muted))));
  for (const r of rows) box.child(machineRow(t, z, r, top, rows));
  if (d.settingsError) box.child(div().pt(4).text_size(z - 2).text_color(t.ansi1).child(textBlock("machines-settings", d.settingsError)));
  const mods = modsCard(t, z, d.mods, agoText, notTold());
  if (mods) box.child(mods);
  box.child(sourcesCard(t, z, rows));
  return box;
}

// two lines a computer, no columns: the panel is about 360 wide, and columns left its name no room
function machineRow(t, z, r, top, rows) {
  const dim = t.dim, down = r.state === "down", bad = r.state === "error", wait = r.state === "loading";
  const gap = r.state === "ok" ? missing(r, top) : { lacks: [], kit: null };
  const color = down ? dim : bad ? t.ansi1 : gap.lacks.length ? t.working : t.done;
  const dot = wait ? spin(z - 4, t.muted) : div().size(8).flex_none().rounded(4).bg(color);
  const fg = down ? dim : t.foreground;
  const ap = r.approvals, at = atApproved(r);
  const approval = !r.hasStatus || !ap ? null : !ap.valid ? "核准簽章不對" : ap.serial == null ? null : `核准 #${ap.serial}${at === true ? " ✓" : at === false ? " ⚠" : ""}`;
  const apColor = ap && !ap.valid ? t.ansi1 : at === false ? t.working : t.muted;
  const when = r.reported ? (r.reportedAt ? `${agoText(r.reportedAt)}（自己回報）` : "—") : r.asked ? `${agoText(r.asked)}${r.stale ? "（這次沒讀到）" : ""}` : "—";   // kit mod 1.50: kept from before
  const old = r.reported && r.reportedAt && Date.now() - r.reportedAt > 172800000;
  const feat = () => gap.lacks.length ? div().text_color(t.working).child(`沒有：${gap.lacks.map((f) => f.name).join("、")}`)
      : div().text_color(t.done).child("齊全");
  const v = v_flex().px(4).py(4).gap(3).rounded(6).hover((s) => s.bg(t.hover))
    .child(h_flex().gap(6).items_center().text_size(z - 1).text_color(fg)
      .child(h_flex().flex_1().min_w(0).gap(6).items_center()
        .child(dot)
        .child(copyOnRight(div().min_w(0).truncate().font_semibold().child(rowLabel(r)), rowLabel(r)))
        .when(Boolean(r.user), (el) => el.child(div().flex_none().text_color(t.muted).child(r.user))))
      .child(div().flex_none().text_size(z - 2).text_color(old ? t.working : t.muted).child(when)));
  if (r.state === "ok") v.child(h_flex().pl(14).gap(10).items_center().flex_wrap().text_size(z - 2).text_color(t.muted)
    .child(div().flex_none().font_family(mono()).child(`kit ${r.kit ?? "—"}`)).child(feat())
    .when(Boolean(approval), (el) => el.child(div().flex_none().text_color(apColor).child(approval))));
  if (down || bad) v.child(div().pl(14).text_size(z - 2).text_color(bad ? t.ansi1 : dim).child(textBlock(`why-${r.key}`, r.why || (down ? "連不到" : "出錯了"))));
  else if (gap.lacks.length) {
    // the same machine's normal row says whether it runs kit.cmd (Windows) or sh
    const via = r.here || (r.reported && !r.machine) ? (isWindows() ? "cmd" : "sh")
      : r.via ?? rows.find((x) => !x.reported && x.machine === r.machine)?.via ?? "sh";
    const cmd = upgradeFor(via);
    v.child(h_flex().pl(14).gap(8).items_center().flex_wrap()
      .child(div().text_size(z - 2).text_color(t.working).child(`升到 kit ${gap.kit} 就有`))
      .child(btn(t, z, `upgrade-${r.key}`, "複製升級指令", { tiny: true, on: (cx) => copyCommand(cx, cmd) })));
  }
  return v;
}
// only copies: an upgrade on a server is its owner's call
function copyCommand(cx, text) {
  cx.write_to_clipboard(text);
  notify({ title: "已複製升級指令", body: `${text}\n（只複製，沒有執行。伺服器上請先問過那台的主人）`, level: "success", timeout: 3000 });
}

// this computer's kit and sources, each with its commit and whether it is the approved one
function sourcesCard(t, z, rows) {
  const here = rows.find((r) => r.here), ref = approvedRef(rows);
  const v = v_flex().mt(10).pt(6).gap(3).border_t(1).border_color(t.border)
    .child(div().font_semibold().text_size(z - 1).child("來源（這台電腦）"));
  if (here?.state === "loading") return v.child(h_flex().gap(6).items_center().text_color(t.muted).text_size(z - 2).child(spin(z - 3, t.muted)).child("讀取中…"));
  if (here?.state !== "ok" || !here.hasStatus) return v.child(div().text_size(z - 2).text_color(t.dim)
    .child("—　這台的 kit 還沒有 kit status，看不到 commit 和核准（kit 更新後就有）"));
  const list = [here.self, ...(here.sources ?? [])].filter(Boolean);
  if (!list.length) return v.child(div().text_size(z - 2).text_color(t.dim).child("—"));
  if (ref) v.child(div().text_size(z - 2).text_color(t.dim).child(ref.row.here ? `核准紀錄：第 ${ref.row.approvals.serial} 號（這台的）`
    : `核准紀錄：第 ${ref.row.approvals.serial} 號（${rowLabel(ref.row)}${ref.row.user ? ` ${ref.row.user}` : ""} 回報的）${ref.row.reported ? "（自報）" : ""}`));
  for (const s of list) {
    const ok = ref?.of(s.name) ?? null;
    const [mark, color] = !s.commit ? ["不是 git，沒有 commit", t.dim] : !ref ? ["—　沒有核准紀錄", t.dim] : !ok ? ["—　核准紀錄裡沒有它", t.dim]
      : ok === s.commit ? ["✓ 跟核准的一樣", t.done] : [`⚠ 跟核准的不一樣（核准的是 ${ok.slice(0, 7)}）`, t.working];
    v.child(h_flex().gap(8).items_center().px(4).text_size(z - 1)
      .child(copyOnRight(div().w(140).flex_none().truncate().child(s.name), s.name))
      .child(copyOnRight(div().w(64).flex_none().font_family(mono()).text_size(z - 2).child(s.commit ? s.commit.slice(0, 7) : "—"), s.commit ?? ""))
      .child(div().flex_1().min_w(0).text_size(z - 2).text_color(color).child(mark)));
  }
  return v;
}
