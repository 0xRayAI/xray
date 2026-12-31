// Secret + privacy scanner: git commit-range mode and local staging-tree mode.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { assertPublicSafe } from "./owners.mjs";

function isText(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
  return true;
}

function git(repo, args, opts = {}) {
  return execFileSync("git", ["-C", repo, ...args], { maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...opts });
}

/** A git ref the kit will pass to git: no leading "-" or ".", no whitespace, no "..". */
export function isSafeRef(ref) {
  return typeof ref === "string" && /^[^\s.-][^\s]*$/.test(ref) && !ref.includes("..");
}

/**
 * Scan every commit in base..head, including blobs later deleted or modified.
 * Merge commits are diffed against each parent (-m), so a blob added only in a merge resolution is scanned.
 */
export function scanCommitRange(repo, range, config = {}) {
  const parts = typeof range === "string" ? range.split("..") : [];
  if (parts.length !== 2 || !parts.every(isSafeRef)) throw new Error(`bad range "${range}" (expected <base>..<head>, refs may not start with "-")`);
  const findings = [];
  const commits = git(repo, ["rev-list", range, "--"]).toString().trim().split("\n").filter(Boolean);
  let blobs = 0;
  for (const sha of commits) {
    const names = [...new Set(git(repo, ["diff-tree", "-m", "--no-commit-id", "-r", "--root", "--diff-filter=AMCRT", "--name-only", "-z", sha]).toString().split("\0").filter(Boolean))];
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
      let content = null;
      if (!fs.statSync(real).isFile()) {
        findings.push({ path: rel, reason: "not a regular file", mode: "staging" });
      } else {
        const buf = fs.readFileSync(real);
        if (isText(buf)) content = buf.toString("utf8");
      }
      for (const f of assertPublicSafe(rel, content, config)) findings.push({ ...f, mode: "staging" });
      if (own && ent.name === "drop.json" && content) {
        try {
          const d = JSON.parse(content);
          if (d.fleet && d.fleet !== own.id && path.resolve(path.dirname(p)) === path.resolve(root, own.dropDir)) {
            findings.push({ path: rel, reason: `drop ownership: ${rel} declares fleet "${d.fleet}" but --fleet ${own.id}` });
          }
        } catch {
          findings.push({ path: rel, reason: `invalid JSON: ${rel}` });
        }
      }
    }
  };
  walk(root);
  return { mode: "staging", root, files, findings };
}
