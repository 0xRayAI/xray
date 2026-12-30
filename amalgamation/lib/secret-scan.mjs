// Secret + privacy scanner: git commit-range mode and local staging-tree mode.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { assertPublicSafe } from "./owners.mjs";

const TEXT_EXT = new Set([".md", ".json", ".txt", ".yml", ".yaml", ".toml", ".csv", ".mjs", ".js", ".ts", ".py", ".sh", ".html", ".xml", ""]);

function isText(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
  return true;
}

function git(repo, args, opts = {}) {
  return execFileSync("git", ["-C", repo, ...args], { maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...opts });
}

/** Scan every commit in base..head, including blobs later deleted or modified. */
export function scanCommitRange(repo, range, config = {}) {
  if (!/^[^\s.]+.*\.\.[^\s]+$/.test(range) && !range.includes("..")) throw new Error(`bad range "${range}" (expected <base>..<head>)`);
  const findings = [];
  const commits = git(repo, ["rev-list", range]).toString().trim().split("\n").filter(Boolean);
  let blobs = 0;
  for (const sha of commits) {
    const names = git(repo, ["diff-tree", "--no-commit-id", "-r", "--root", "--diff-filter=AMCRT", "--name-only", "-z", sha]).toString().split("\0").filter(Boolean);
    for (const rel of names) {
      let buf = null;
      try {
        buf = git(repo, ["show", `${sha}:${rel}`]);
      } catch {
        buf = null; // e.g. submodule; filename check still applies
      }
      blobs++;
      const content = buf && isText(buf) ? buf.toString("utf8") : null;
      for (const f of assertPublicSafe(rel, content, config)) findings.push({ ...f, commit: sha.slice(0, 12), mode: "range" });
    }
  }
  return { mode: "range", range, commits: commits.length, blobs, findings };
}

function inside(realRoot, p) {
  return p === realRoot || p.startsWith(realRoot + path.sep);
}

/**
 * Walk every file under root. Rejects symlinks (and any path) whose realpath escapes root.
 * fleet: optional { id, dropDir } — files under drops of other fleets are skipped; a drop.json "fleet" mismatch is a finding.
 */
export function scanStagingTree(root, config = {}, opts = {}) {
  const findings = [];
  const realRoot = fs.realpathSync(root);
  let files = 0;
  const fleets = config.fleets ?? [];
  const own = opts.fleet ? fleets.find((f) => f.id === opts.fleet) : null;
  if (opts.fleet && !own) findings.push({ path: ".", reason: `unknown --fleet "${opts.fleet}"` });
  const otherDropDirs = own ? fleets.filter((f) => f.id !== own.id).map((f) => path.resolve(root, f.dropDir)) : [];

  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, ent.name);
      const rel = path.relative(root, p);
      let real;
      try {
        real = fs.realpathSync(p);
      } catch {
        findings.push({ path: rel, reason: "broken symlink" });
        continue;
      }
      if (!inside(realRoot, real)) {
        findings.push({ path: rel, reason: `path escapes root (symlink or traversal): ${rel}` });
        continue;
      }
      const lst = fs.lstatSync(p);
      if (lst.isDirectory()) {
        if (otherDropDirs.includes(path.resolve(p))) continue;
        walk(p);
        continue;
      }
      if (otherDropDirs.some((d) => path.resolve(p).startsWith(d + path.sep))) continue;
      files++;
      const ext = path.extname(ent.name).toLowerCase();
      let content = null;
      if (TEXT_EXT.has(ext)) {
        const buf = fs.readFileSync(real);
        if (isText(buf)) content = buf.toString("utf8");
      }
      for (const f of assertPublicSafe(rel, content, config)) findings.push({ ...f, mode: "staging" });
      if (own && ent.name === "drop.json" && content) {
        try {
          const d = JSON.parse(content);
          const parent = path.basename(path.dirname(p));
          if (d.fleet && d.fleet !== own.id && path.resolve(path.dirname(p)) === path.resolve(root, own.dropDir)) {
            findings.push({ path: rel, reason: `drop ownership: ${rel} declares fleet "${d.fleet}" but --fleet ${own.id}` });
          }
          void parent;
        } catch {
          findings.push({ path: rel, reason: `invalid JSON: ${rel}` });
        }
      }
    }
  };
  walk(root);
  return { mode: "staging", root, files, findings };
}
