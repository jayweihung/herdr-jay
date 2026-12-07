// Writes the kit plugin's copy of nvim-jay's hooks after SNAP_HOOK, REPLY_HOOK or OMP_HOOK in nvim.js changed:
// node tests/nvim-jay/hook-files.js. They go to herdr-app/kit-plugins/nvim-jay/hooks/files (the plugin runs them before
// ~/.config/nvim-jay, so a machine without Herdr gets them with kit sync), and plugin.json's version becomes nvim-jay's
// (CHANGES.md) and a sum of hooks/: Claude Code keeps a plugin per version, so the same version would keep the old
// hooks. run.js checks both. Then agentkit-library takes the plugin again (docs/nvim-jay.md §7).
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "herdr-app");
export const plugin = join(root, "kit-plugins", "nvim-jay");
const { SNAP_HOOK, REPLY_HOOK, OMP_HOOK } = await import(pathToFileURL(join(root, "mods", "nvim-jay", "nvim.js")));
// file name in hooks/files → its text (what nvim.js writes to ~/.config/nvim-jay)
export const files = { "snap_hook.lua": SNAP_HOOK, "reply_hook.lua": REPLY_HOOK, "omp_hook.js": OMP_HOOK };
// "<CHANGES.md's top version>-<sum of every file under hooks/>"
export function version() {
  const top = readFileSync(join(root, "mods", "nvim-jay", "CHANGES.md"), "utf8").match(/^## ([0-9.]+)/m)[1];
  const h = createHash("sha256");
  const walk = (rel) => {
    for (const n of readdirSync(join(plugin, rel)).sort()) {
      const p = `${rel}/${n}`;
      if (statSync(join(plugin, p)).isDirectory()) walk(p);
      else h.update(p + "\0" + readFileSync(join(plugin, p)) + "\0");
    }
  };
  walk("hooks");
  return `${top}-${h.digest("hex").slice(0, 8)}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(plugin, "hooks", "files");
  mkdirSync(dir, { recursive: true });
  for (const [n, text] of Object.entries(files)) writeFileSync(join(dir, n), text, { mode: 0o644 });
  const pj = join(plugin, ".claude-plugin", "plugin.json");
  const meta = JSON.parse(readFileSync(pj, "utf8"));
  const out = { name: meta.name, version: "", ...meta, version: version() }; // version right after the name
  writeFileSync(pj, JSON.stringify(out, null, 2) + "\n");
  console.log(`${Object.keys(files).join(", ")} → ${dir}; version ${out.version}`);
}
