// kit for Herdr: one mod, a part per role (props.role). Everything goes through the kit command on PATH (kit.cmd on
// Windows); first `kit api` says whether that kit is one this mod can read (common.js: KIT_API). How to install and
// update: herdr-jay's docs/kit.md.
//
//   repo (default)   the repository (倉庫): rules / skills / MCP of kit's sources, to read, edit, add and send  repo.js
//                    and its 各機器 tab: every machine's kit, what it lacks, the approved commits           machines.js
//   repo-toggle      the tab-bar button that shows or hides the repository panel                            repo.js
//   editor           one file of the repository in its own big window                                       repo.js
//   agent            the popup for one agent (what it uses), opened from its pane header                    agent.js
//   space            the same popup for a space's folder (or the account), from Herdr's space menu (0035)  agent.js
//   agents           the agents kit's sources define: what each one uses, open one in a new tab             agents.js
//   agents-toggle    the tab-bar button that shows or hides the Agents panel                                agents.js
//   header           a pane's header (the layout's pane frame header): kit's button and the context chip    header.js
//   context          the popup the context chip opens: where the agent's tokens go                          header.js
//   relaunch-ask     the window that asks once per kit change whether to close and resume agents         relaunch.js
//   office-say       ⌘K's dialog: one line handed to the supervisor (kit office say)                        office.js
//   office           a page of 辦公室 in its own tab (props.page: home, tasks, channel, role); the task card on the right  office.js
//   office-nav       辦公室's left column (in place of the sidebar's lists): 首頁, 任務, 頻道, 沒在頻道的格    office.js
//   guide            帶我走: the questions waiting for you, one at a time as a big card, in a dialog            office.js
//   natasha          talk with Natasha: her column beside the work area; natasha-toggle: its tab-bar button     natasha.js
//   shot             a card's screenshot as big as a dialog (its thumbnail clicked)                         tasks.js
//   office-toggle    an older kit's 格子｜辦公室 switch: draws nothing (the layout drops it when the mod loads)  office.js
// Older names still work: panel = repo, toggle = repo-toggle, pane = agent. A copy without a role but with a pane
// (Herdr gives a pane header { pane, terminal }) is a header; without either, the repository. Any other role: a card
// that says so. Where it all sits in a layout: layout.js; what every part shares: common.js.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props } from "herdr";
import { Repo } from "./repo.js";
import { AgentPopup } from "./agent.js";
import { Agents } from "./agents.js";
import { Header } from "./header.js";
import { RelaunchAsk } from "./relaunch.js";
import { OfficeSay, Office, OfficeNav, OfficeToggle, Guide, officeKeys, oneScreen } from "./office.js";
import { fs, held, drawing, theme, loadChanges } from "./common.js";
import { TaskPart, ShotPart } from "./tasks.js";
import { loadedTick } from "./loaded.js";
import { Natasha } from "./natasha.js";

const PARTS = { repo: Repo, "repo-toggle": Repo, editor: Repo, agent: AgentPopup, space: AgentPopup, agents: Agents, "agents-toggle": Agents, header: Header, context: Header, "relaunch-ask": RelaunchAsk };
Object.assign(PARTS, { task: TaskPart, newtask: TaskPart, shot: ShotPart });   // a task card in a window; 開成任務's dialog (tasks.js, from header.js); a card's screenshot big (kit mod 1.114)
Object.assign(PARTS, { "office-say": OfficeSay, office: Office, "office-nav": OfficeNav, "office-toggle": OfficeToggle });   // ⌘K's dialog, 辦公室's pages, its left column, the old switch (office.js)
Object.assign(PARTS, { natasha: Natasha, "natasha-toggle": Natasha });   // talk with Natasha beside the work (natasha.js, #1278)
PARTS.guide = Guide;   // 帶我走: the questions for you one at a time (office.js, kit mod 1.106)
const OLD_NAMES = { panel: "repo", toggle: "repo-toggle", pane: "agent" };
const own = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
// the part a copy is: its role (or what an older name means now), "unknown" for a role this mod doesn't have
export function roleOf(p) {
  const r = p?.role;
  if (r == null || r === "") return p?.pane != null ? "header" : "repo";
  const name = own(OLD_NAMES, r) ? OLD_NAMES[r] : r;
  return own(PARTS, name) ? name : "unknown";
}

// a role this mod doesn't have (a typing mistake in a layout or an openOverlay): say which, and the ones it has
class Unknown {
  init() {}
  render() {
    const t = theme(), z = fs(), role = props()?.role;
    return v_flex().size_full().p(12).gap(6).bg(t.surface).text_size(z - 1).text_color(t.foreground)
      .child(div().font_semibold().text_color(t.ansi1).child(`kit：不認得的 role「${typeof role === "string" ? role : JSON.stringify(role)}」`))
      .child(div().text_color(t.muted).child(`認得的：${Object.keys(PARTS).join("、")}（舊的名字 ${Object.keys(OLD_NAMES).join("、")} 也可以）。請改版面或叫它的地方。`));
  }
}

export default class Kit extends View {
  init(p, cx) {
    const role = roleOf(props() ?? {});
    this.part = role === "unknown" ? new Unknown() : new PARTS[role](role);
    if (role === "agents-toggle") { officeKeys(cx); oneScreen(cx); }   // the keys (keys.json kit.<command>) reach every shown copy: one acts; the one screen, once
    // #1094: this window's version told from the top bar too, always shown: a window with no terminal has no pane header
    // (1.230: and it reads the version itself; with no Agents or Kit panel open either, nothing else had)
    if (role === "agents-toggle") { loadChanges(cx); cx.timer.every(60000, () => { loadedTick(); }); }
    return this.part.init(p, cx);
  }

  // kit mod 1.115: Herdr's lists and settings asked once per draw; 1.132: once per frame, for every copy (common.js drawing)
  render(cx) { return drawing(this, () => held(() => this.part.render(cx))); }

  async close(cx) { await this.part?.close?.(cx); }
}
