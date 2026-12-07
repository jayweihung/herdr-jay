// nvim-jay's hooks for omp (it loads a plugin's hooks/pre/*.js as hook modules): nvim-jay's omp_hook.js (it runs the
// snap and reply hooks next to it with nvim, never blocks a tool), the plugin's own copy (../files, from herdr-jay's
// nvim.js) or else the one nvim-jay writes on this machine, ~/.config/nvim-jay/omp_hook.js. Neither there: nothing.
// Only files that are yours run (omp may run as root: a file another account can write must not run as root): the
// module and the Lua hooks it runs, each with links followed to the real file, under your home, it and its folder
// owned by you and not group- or world-writable (Windows: no link or junction from it up to your home). Otherwise:
// nothing; a copy that is there but not yours is not swapped for the other one.
import { lstatSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const win = process.platform === "win32";
const there = (p) => { try { lstatSync(p); return true; } catch { return false; } };
// a file of yours (see above); throws when it isn't there
function yours(file, home) {
  const real = realpathSync(file);
  if (!real.startsWith(realpathSync(home) + sep)) return false;
  if (win) { // junctions too; up to your home, or the top when the path doesn't go through it
    for (let p = file; relative(home, p) !== "" && dirname(p) !== p; p = dirname(p)) if (lstatSync(p).isSymbolicLink()) return false;
    return true;
  }
  const uid = process.getuid();
  return [real, dirname(real)].every((p) => { const s = statSync(p); return s.uid === uid && (s.mode & 0o022) === 0; });
}

export default async function nvimJay(pi) {
  try {
    const home = homedir();
    let file = join(dirname(fileURLToPath(import.meta.url)), "..", "files", "omp_hook.js");
    if (!there(file)) file = join(home, ".config", "nvim-jay", "omp_hook.js");
    if (!there(file) || !yours(file, home)) return;
    // the Lua hooks it runs: next to its real file (an omp_hook.js before nvim-jay 1.9: in ~/.config/nvim-jay)
    for (const dir of new Set([dirname(file), dirname(realpathSync(file))])) {
      for (const lua of ["snap_hook.lua", "reply_hook.lua"]) if (there(join(dir, lua)) && !yours(join(dir, lua), home)) return;
    }
    (await import(pathToFileURL(realpathSync(file)).href)).default(pi);
  } catch {}
}
