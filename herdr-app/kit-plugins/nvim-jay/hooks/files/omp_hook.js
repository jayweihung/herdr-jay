// nvim-jay's omp hook module: written by nvim-jay (herdr-jay mods/nvim-jay/nvim.js); edits here are overwritten.
// Load it from ~/.omp/agent/hooks/pre/nvim-jay.js, a file with one line:  export { default } from "<this file's path>";
// It runs nvim-jay's Lua hooks (next to this file) for omp, with the input Claude Code would give them:
//   - before each bash call: snap_hook.lua (a copy of the files the command names, so nvim-jay can mark its change)
//   - session_stop (the main agent is about to stop): reply_hook.lua; its { decision: "block", reason } keeps the agent
//     going once (a message from another agent not answered with hc send); it also writes what the agent said last
//   - a sub-agent's session_start / agent_end: reply_hook.lua as SubagentStart / SubagentStop (the sub-agents list)
// Never blocks a tool and never throws: nvim missing, slow (5 s; the reply 10 s) or failing just means nothing happens.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url)); // ~/.config/nvim-jay, or the kit plugin's hooks/files
// where nvim-jay's launcher looks for nvim (unix.js); Windows: nvim on PATH
const NVIM = process.platform === "win32" ? "nvim"
  : [join(homedir(), ".local", "bin", "nvim"), "/opt/homebrew/bin/nvim", "/usr/local/bin/nvim", "/usr/bin/nvim"].find((p) => existsSync(p)) || "nvim";

// nvim -l <hook> with input as JSON on stdin; what it printed ("" on any failure or after ms)
function lua(file, input, ms) {
  return new Promise((done) => {
    let out = "", over = false;
    try {
      const p = spawn(NVIM, ["--clean", "-l", join(DIR, file)], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
      const timer = setTimeout(() => { over = true; try { p.kill("SIGKILL"); } catch {} done(""); }, ms);
      p.stdout.on("data", (d) => { out += d; });
      p.on("error", () => { clearTimeout(timer); done(""); });
      p.on("close", () => { clearTimeout(timer); if (!over) done(out); });
      p.stdin.on("error", () => {});
      p.stdin.end(JSON.stringify(input));
    } catch { done(""); }
  });
}
// an omp message's text (its last_assistant_message is the message, not a string)
const text = (m) => (typeof m === "string" ? m : Array.isArray(m?.content)
  ? m.content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n") : "");

export default function nvimJay(pi) {
  pi.on("tool_call", async (event) => {
    try {
      if (event?.toolName !== "bash" || typeof event.input?.command !== "string" || !event.toolCallId) return;
      await lua("snap_hook.lua", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: String(event.toolCallId),
        tool_input: { command: event.input.command } }, 5000);
    } catch {}
  });
  pi.on("session_stop", async (event, ctx) => {
    try {
      if (ctx?.agent?.kind === "sub") return; // a sub-agent's stop: its own said/subs are not the pane's
      const out = await lua("reply_hook.lua", { source: "omp", hook_event_name: "Stop", session_id: String(event?.session_id ?? ""),
        transcript_path: String(event?.session_file ?? ""), stop_hook_active: event?.stop_hook_active === true,
        last_assistant_message: text(event?.last_assistant_message) }, 10000);
      const r = JSON.parse(out || "null");
      if (r?.decision === "block" && typeof r.reason === "string") return { decision: "block", reason: r.reason };
    } catch {}
  });
  // the hook is bound again in every sub-agent's session: ctx.agent.kind says which one this is
  const sub = (ev, ctx) => {
    try {
      if (ctx?.agent?.kind !== "sub") return;
      const file = String(ctx.sessionManager?.getSessionFile?.() ?? "");
      lua("reply_hook.lua", { source: "omp", hook_event_name: ev, agent_id: String(ctx.agent.id ?? ""), agent_type: String(ctx.agent.name ?? ""),
        transcript_path: file, agent_transcript_path: file }, 10000);
    } catch {}
  };
  pi.on("session_start", async (_e, ctx) => { sub("SubagentStart", ctx); });
  pi.on("agent_end", async (_e, ctx) => { sub("SubagentStop", ctx); });
}
