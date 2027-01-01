// Each agent's name as Herdr's Agents list (the built-in agents mod, grouped by space) shows it, so an agent in
// 辦公室 (office.js) and on task cards (tasks.js) reads the same as its row there: a tab someone named, else the agent's own title (its terminal title,
// when it tells something), never an automatic tab number unless two in one space would read the same.
// Kept in step with defaults/mods/agents/main.js (title, leadPanes, the `detail` rule); tests/kit/run.js checks it.

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

// tab id -> the pane that speaks for it: its first agent, else its focused terminal, else its first terminal
function leadPanes(all) {
  const leads = new Map();
  for (const p of all ?? []) {
    if (!p?.terminal) continue;
    const cur = leads.get(p.tab);
    if (!cur || (!cur.program?.agent && (p.program?.agent || (!cur.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name, live = clean(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}

// Claude in front of a terminal (its argv, or the version it names itself, 2.1.x)
const claudeInFront = (t) => { const fg = t?.foreground ?? {}, a0 = fg.argv?.[0];
  return a0 ? /^claude(\.exe)?$/i.test(String(a0).split(/[\\/]/).pop()) : /^(claude|\d+\.\d+\.\d+)$/i.test(String(fg.name ?? "")); };
// Codex in front of a terminal: itself, or node running its codex / codex.js
const codexInFront = (t) => { const [a0, a1] = (t?.foreground?.argv ?? [t?.foreground?.name]).map((a) => String(a ?? "").split(/[\\/]/).pop());
  return /^codex(\.exe)?$/i.test(a0) || (/^node(\.exe)?$/i.test(a0) && /^codex(\.js)?$/i.test(a1 ?? "")); };
// the program in front of a terminal, started there itself (not through a kit open that waits for it): "claude", "codex" or null
export const toolInFront = (t) => (claudeInFront(t) ? "claude" : codexInFront(t) ? "codex" : null);
const APPS = { claude: "claude-code", codex: "codex" };
// a role cell moved to GPT or back (#1504): kit open waits in front, whichever program is under it
const kitInFront = (t) => { const [a0, a1] = t?.foreground?.argv ?? []; return a1 === "open" && /^kit(-rs)?(\.exe)?$/i.test(String(a0).split(/[\\/]/).pop()); };
// this computer's terminals, and another machine's role cells (#1434), with Claude or Codex in front that Herdr doesn't list as
// agents (no status: a resumed big conversation stays silent, #86; a conversation moved to Claude's background list), shaped as
// agents() rows with silent: true, so 角色 still lists them. Only to show: hc send still asks Herdr's own agent check
export function silentAgents(list, terms, panes, spaces) {
  const have = new Set((list ?? []).map((a) => a.address)), prog = (tool) => (list ?? []).find((a) => tool && a.app === APPS[tool])?.program ?? null;
  const tabs = new Map((spaces ?? []).flatMap((s) => (s.tabs ?? []).map((tab) => [tab.id, { tab, space: s }])));
  return (terms ?? []).filter((t) => t?.address && (!String(t.address).includes("/") || t.labels?.["kit.role"]) && !have.has(t.address) && (t.state ?? "live") === "live" && !t.status && (toolInFront(t) || (t.labels?.["kit.role"] && kitInFront(t))))
    .map((t) => {
      const p = (panes ?? []).find((x) => x.terminal === t.address), at = p ? tabs.get(p.tab) : null;
      const tool = toolInFront(t);
      return { address: t.address, app: APPS[tool] ?? null, program: prog(tool), status: null, silent: true, title: t.title ?? null,
        pane: p?.pane ?? null, tab: p?.tab ?? null, tab_name: at?.tab.name ?? null, space: at?.space.id ?? null, space_name: at?.space.name ?? null };
    });
}

// #1064 (jay 12/24: home's ci cell went from the column while kit restarted its Claude on new rules): a role cell kit
// opened (its terminal's kit.role label) with a shell in front, an agent in this window up to BACK_WITHIN ago: its last
// row, restarting: true. shortcut: one you quit yourself says so too until then
const SEEN = new Map(), BACK_WITHIN = 120000;   // address -> { row, at }
export function restartingCells(list, terms, now = Date.now()) {
  for (const a of list ?? []) SEEN.set(a.address, { row: a, at: now });
  for (const [k, x] of SEEN) if (now - x.at > BACK_WITHIN) SEEN.delete(k);
  const have = new Set((list ?? []).map((a) => a.address));
  return (terms ?? []).filter((x) => SEEN.has(x?.address) && !have.has(x.address) && (x.state ?? "live") === "live" && x.labels?.["kit.role"])
    .map((x) => ({ ...SEEN.get(x.address).row, status: null, focused: false, restarting: true }));
}

// list: agents(); panes: panes(); spaces: spaces() -> address -> name
export function sidebarNames(list, panes, spaces) {
  list = list ?? [];
  const tabCounts = new Map();
  for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
  const leads = leadPanes(panes);
  const tabs = new Map((spaces ?? []).flatMap((s) => s.tabs ?? []).map((tab) => [tab.id, tab]));
  const label = new Map(list.map((a) => {
    const tab = tabs.get(a.tab), many = tabCounts.get(a.tab) > 1;
    return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
  }));
  const detail = new Map(list.map((a) => [a.address, /^\d+$/.test(label.get(a.address)) ? null : label.get(a.address)]));
  const seen = {};
  for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
  for (const a of list) if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label.get(a.address));
  return Object.fromEntries(list.map((a) => {
    const l = label.get(a.address);
    return [a.address, detail.get(a.address) ?? (/^\d+$/.test(l) ? a.program?.name || l : l)];
  }));
}

// the list's time: "<1m", "5m", "3h", "2d"
export function shortSpan(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Herdr's own title says the program after the name (boss（Claude Code））; the face already does: the office shows the name
const PROGRAM = /\s*[（(](Claude Code|Codex|omp|OMP|Gemini( CLI)?|Cursor)[)）]\s*$/;
export const shortNames = (names) => Object.fromEntries(Object.entries(names).map(([k, n]) => [k, String(n).replace(PROGRAM, "") || n]));

// kit mod 1.110 (#264 站長: 頻道寫 kit 的名字，不知道是誰；左欄同一格叫別的名字): who said, asked or works on something, by the
// name Herdr shows for its terminal now (角色's), its address grey beside it; kit's agent name (dev, boss) only when
// no terminal matches. The table is made on the timers (tasks.js refreshWho), drawing only reads it: a tab renamed reads
// anew at the next tick
const CELL_RE = /^([\w.-]+\/)?t\w{1,12}$/;
let WHO = { names: {}, agents: {} };
// kit mod 1.221 (#733; the phone since #839, jay 12/20: names don't change by themselves): a cell with a role goes by the
// role's title everywhere, as in the left column (its tab's name read nook-backend here, Nook 後端 there; a tab nobody named
// read as its conversation's title, a new one every time). names (Herdr's) stay what a kit name is matched by.
// #1184: a role this computer's list (kit agents, read) doesn't have: a new one, its sources here not updated yet
export const strange = (role, defs) => Boolean(role && defs && !defs.some((d) => d?.name === role));
// #1280: the roles as shown: this computer's, then the ones it lacks as the channels' machine has them (away: agents.js
// awayRoles). What is opened, edited or said to be 沒開 here goes by .agents alone
export const roleDefs = (d) => (d?.away?.length ? [...(d.agents ?? []), ...d.away] : d?.agents);
// roleAt(address, Herdr's name) -> its role or null (not read yet: a tab named as a role is that role, as askerFace has it); defs: kit agents -> { shown: address -> name, titles: role -> title }
export function roleNames(names, roleAt, defs) {
  const titles = Object.fromEntries((defs ?? []).filter((d) => d?.name && d.title).map((d) => [d.name, d.title]));
  const shown = Object.entries(names).map(([a, n]) => { const r = roleAt(a, n) ?? n; return [a, titles[r] ?? (strange(r, defs) ? n : r), r]; }), count = new Map();
  for (const [, n, r] of shown) count.set(`${n}\n${r}`, (count.get(`${n}\n${r}`) ?? 0) + 1);
  // two cells of one role: told apart by address, as the left column's grey one; two roles of one title are one to you (#1159)
  return { titles, shown: Object.fromEntries(shown.map(([a, n, r]) => [a, count.get(`${n}\n${r}`) > 1 ? `${n}（${a}）` : n])) };
}
let ROLE_AT = () => null;   // office.js's roleOf (it reads kit tab list), for the timers' table (tasks.js refreshWho)
export const setRoleAt = (f) => { ROLE_AT = f; };
export const roleAt = (address, name) => ROLE_AT(address, name);
export const setWho = (w) => { WHO = w; };
// names: address -> Herdr's name; pairs: [kit agent, address] seen together (a card one agent took in one tab, a
// channel's lead and its tab): an agent goes to the address it was seen with most
export function whoTable(names, pairs) {
  const n = new Map();
  for (const [a, addr] of pairs) if (a && addr) { const m = n.get(a) ?? new Map(); m.set(addr, (m.get(addr) ?? 0) + 1); n.set(a, m); }
  return { names: { ...names }, agents: Object.fromEntries([...n].map(([a, m]) => [a, [...m].sort((x, y) => y[1] - x[1])[0][0]])) };
}
// agent (kit's name, or a tab when that is all kit wrote), tab (its terminal: t3, home/t2), host (the machine it was
// said on, null: this one) -> { name, cell }: cell, the address, when Herdr's name is shown; none known: 你
export function whoName(agent, tab = null, host = null) {
  if (!tab && CELL_RE.test(agent ?? "")) { tab = agent; agent = null; }
  const addr = tab ? (host && !tab.includes("/") ? `${host}/${tab}` : tab) : agent ? WHO.agents[agent] ?? null : null;
  const n = addr ? WHO.shown?.[addr] ?? WHO.names[addr] : null;
  if (n) return { name: n, cell: tab ?? addr };
  return { name: (agent && WHO.titles?.[agent]) ?? agent ?? tab ?? "你", cell: agent && tab ? tab : null };
}
// Herdr's own name for what whoName finds (a channel's member matched to its cell), else as given
export const tabNameOf = (s, host = null) => {
  const addr = CELL_RE.test(s ?? "") ? (host && !s.includes("/") ? `${host}/${s}` : s) : WHO.agents[s];
  return WHO.names[addr] ?? s;
};
export const nameOf = (s, host = null) => (s ? whoName(s, null, host).name : s);
