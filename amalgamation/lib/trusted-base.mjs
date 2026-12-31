// Trusted-base gate loader: run validate/build/probe from amalgamation/ as it exists at a trusted commit.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { isSafeRef } from "./secret-scan.mjs";

export function runFromTrustedBase(base, argv, cwd = process.cwd()) {
  if (!isSafeRef(base)) throw new Error(`bad trusted base ref "${base}" (refs may not be empty or start with "-")`);
  const repo = execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"]).toString().trim();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "amalgamation-trusted-"));
  try {
    const tar = execFileSync("git", ["-C", repo, "archive", "--format=tar", base, "amalgamation"], { maxBuffer: 256 * 1024 * 1024 });
    execFileSync("tar", ["-x", "-C", tmp], { input: tar });
    const entry = path.join(tmp, "amalgamation", "bin", "amalgamate.mjs");
    if (!fs.existsSync(entry)) throw new Error(`trusted base ${base} has no amalgamation/bin/amalgamate.mjs`);
    const env = { ...process.env, AMALGAMATION_TRUSTED_SNAPSHOT: "1", AMALGAMATION_TRUSTED_BASE: base };
    delete env.EXO_BASE;
    const r = spawnSync(process.execPath, [entry, ...argv, "--repo", repo], { cwd, env, stdio: "inherit" });
    return r.status ?? 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
