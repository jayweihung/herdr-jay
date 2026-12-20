// The company builds Herdr from README's versions tables and the commands in docs/windows.md and docs/macos.md:
// node tests/versions/run.js (macOS, Linux, Windows; Node 18+) fails when one of them isn't the version the newest
// patches folder is for. Nothing is written to fix: change the text it names.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const num = (v) => v.slice(1).split(".").map(Number);
const newer = (a, b) => { const [x, y] = [num(a), num(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const bad = [];
const want = {};   // repo → { tag, commit }
for (const repo of ["herdr-core", "herdr-app"]) {
  const tags = readdirSync(join(ROOT, repo, "patches")).filter((x) => /^v\d+\.\d+\.\d+$/.test(x)).sort(newer);
  const tag = tags[tags.length - 1];
  // only one patch of a series carries base-commit; a folder with README.md alone has none
  const patches = readdirSync(join(ROOT, repo, "patches", tag)).filter((x) => x.endsWith(".patch"));
  const commit = patches.map((x) => /^base-commit: ([0-9a-f]{40})\r?$/m.exec(read(join(repo, "patches", tag, x)))?.[1]).find(Boolean);
  want[repo] = { tag, commit };
}

// README: the `main` row, and the table of tried versions
const rows = read("README.md").split(/\r?\n/).filter((l) => l.startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
const main = rows.find((r) => r[0].startsWith("`main`"));
if (!main) bad.push("README.md: no `main` row in the versions table");
else [["herdr-app", main[1]], ["herdr-core", main[2]]].forEach(([repo, cell]) => {
  const { tag, commit } = want[repo], [, t, c] = /^(v[\d.]+) \(`([0-9a-f]{7,40})`\)$/.exec(cell ?? "") ?? [];
  if (t !== tag || (commit && !(c && commit.startsWith(c)))) bad.push(`README.md: the main row says ${repo} ${cell}, the patches are for ${tag} (\`${commit?.slice(0, 7)}\`)`);
});
const h = rows.findIndex((r) => r[3]?.startsWith("Built from source"));
if (h < 0) bad.push('README.md: no table of tried versions (a column "Built from source")');
else for (const r of rows.slice(h + 2)) {
  if (r.length !== 5) break;   // the next table
  if (!/^`(for-herdr-v[\d.]+-r\d+|[0-9a-f]{7,40})`$/.test(r[0])) bad.push(`README.md: a tried version names a herdr-jay tag or commit, not ${r[0]}`);
  for (const c of r.slice(3)) if (!/^(\d{4}-\d\d-\d\d|還沒)$/.test(c)) bad.push(`README.md: ${r[0]}: "Built" and "Used" hold a date or 還沒, not ${c}`);
}

// the guides' steps: what they check out, the commit they say it must be, the patches folder, the version printed after
for (const f of ["docs/windows.md", "docs/macos.md"]) {
  let repo = null;
  const seen = { "herdr-core": new Set(), "herdr-app": new Set() };
  const is = (r, kind, got, n) => {
    seen[r].add(kind);
    const ok = kind === "commit" ? !want[r].commit || want[r].commit.startsWith(got) : got === want[r].tag;
    if (!ok) bad.push(`${f}:${n}: ${r} ${kind} ${got}, should be ${kind === "commit" ? want[r].commit.slice(0, 7) : want[r].tag}`);
  };
  read(f).split(/\r?\n/).forEach((l, i) => {
    const n = i + 1;
    repo = /^(?:Set-Location|cd) (?:\S*[\\/])?(herdr-core|herdr-app)"?(?: |$)/.exec(l)?.[1] ?? repo;
    let m;
    if (repo && (m = /^git checkout (v[\d.]+)/.exec(l))) is(repo, "checkout", m[1], n);
    if (repo && (m = /must (?:be|print) `?([0-9a-f]{7})\b/.exec(l))) is(repo, "commit", m[1], n);
    for (m of l.matchAll(/(herdr-core|herdr-app)[\\/]patches[\\/](v\d+\.\d+\.\d+)/g)) is(m[1], "patches", m[2], n);
    for (m of l.matchAll(/→ `(hc|herdr-app) (\d+\.\d+\.\d+)`/g)) is(m[1] === "hc" ? "herdr-core" : "herdr-app", "version", `v${m[2]}`, n);
  });
  for (const [r, s] of Object.entries(seen)) for (const k of ["checkout", "commit", "patches", "version"]) if (!s.has(k)) bad.push(`${f}: no ${r} ${k} found (were the steps reworded? this test reads them)`);
}

if (bad.length) { console.error(bad.map((x) => `FAIL ${x}`).join("\n")); console.error(`versions: ${bad.length} wrong`); process.exit(1); }
console.log(`versions: ok (core ${want["herdr-core"].tag}, app ${want["herdr-app"].tag})`);
