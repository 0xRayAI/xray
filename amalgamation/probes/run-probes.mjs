// Runnable break-it probes. Each probe: clean fixture PASSES, deliberate break FAILS CLOSED for the stated reason,
// and leaves no combined output.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { KIT_DIR } from "../lib/receipts.mjs";

const CLI = path.join(KIT_DIR, "bin", "amalgamate.mjs");

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `amalg-probe-${name}-`));
}

function run(args, env = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, EXO_BASE: "", ...env } });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* non-JSON output */ }
  return { code: r.status, out: r.stdout + r.stderr, json };
}

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function makeImage(p, w = 300, h = 300, color = null) {
  const c = color ?? [crypto.randomInt(40, 220), crypto.randomInt(40, 220), crypto.randomInt(40, 220)];
  fs.mkdirSync(path.dirname(p), { recursive: true });
  execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.new('RGB',(int(sys.argv[2]),int(sys.argv[3])),tuple(int(x) for x in sys.argv[4:7])).save(sys.argv[1])", p, String(w), String(h), ...c.map(String)]);
}

function addSeat(root, fleet, slug, dropDir = `drops/${fleet}`) {
  makeImage(path.join(root, dropDir, "images", `${slug}.png`));
  const rp = path.join(root, dropDir, "members", `${slug}.md`);
  fs.mkdirSync(path.dirname(rp), { recursive: true });
  fs.writeFileSync(rp, `# ${slug}\n\nReport for ${fleet}:${slug}.\n`);
}

function writeConfig(root, fleets, extra = {}) {
  const cfg = {
    title: "Probe fixture", subtitle: "kit self-test",
    fleets: fleets.map((f, i) => (typeof f === "string" ? { id: f, label: f, dropDir: `drops/${f}`, order: i } : { order: i, ...f })),
    lanes: [], mediaDirs: [], dedupeMode: "keep-both-badged", privacyDenylist: ["repos-index.json", "repos-index.md"],
    ...extra,
  };
  const p = path.join(root, "amalgamation.json");
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2));
  return p;
}

function outputs(dir) {
  return ["amalgamation-collage.jpg", "amalgamation-collage.png", "amalgamation-manifest.json"].filter((f) => fs.existsSync(path.join(dir, f)));
}

function reasons(r) {
  return (r.json?.errors ?? []).map((e) => `${e.path}: ${e.reason}`).join(" | ");
}

export const probes = [
  {
    name: "1 mid-branch deleted secret + privacy denylist",
    run() {
      const repo = tmp("secret");
      try {
        git(repo, ["init", "-q"]);
        git(repo, ["config", "user.email", "probe@example.invalid"]);
        git(repo, ["config", "user.name", "probe"]);
        fs.writeFileSync(path.join(repo, "README.md"), "base\n");
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "base"]);
        const base = git(repo, ["rev-parse", "HEAD"]).trim();
        addSeat(repo, "fleet-a", "alpha");
        const cfg = writeConfig(repo, ["fleet-a"]);
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "clean drop"]);
        const clean = run(["validate", "--config", cfg, "--root", repo, "--range", `${base}..HEAD`]);
        if (clean.code !== 0) return { pass: false, detail: `clean fixture failed: ${reasons(clean)}` };
        // runtime-generated fake token, never stored in kit source
        const fake = "ghp_" + crypto.randomBytes(18).toString("hex");
        fs.writeFileSync(path.join(repo, "drops/fleet-a/members/notes.md"), `token ${fake}\n`);
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "oops"]);
        fs.rmSync(path.join(repo, "drops/fleet-a/members/notes.md"));
        git(repo, ["add", "-A"]); git(repo, ["commit", "-qm", "remove oops"]);
        const staging = run(["validate", "--config", cfg, "--root", repo]);
        const broken = run(["validate", "--config", cfg, "--root", repo, "--range", `${base}..HEAD`]);
        const built = run(["build", "--config", cfg, "--root", repo, "--range", `${base}..HEAD`]);
        if (staging.code !== 0) return { pass: false, detail: "staging scan unexpectedly failed (secret should only be visible in history)" };
        if (broken.code === 0 || !/secret pattern: GitHub token/.test(reasons(broken))) return { pass: false, detail: `range scan missed deleted secret: exit ${broken.code} ${reasons(broken)}` };
        if (built.code === 0 || outputs(repo).length) return { pass: false, detail: "build did not fail closed" };
        fs.writeFileSync(path.join(repo, "drops/fleet-a/repos-index.json"), "{}\n");
        const deny = run(["validate", "--config", cfg, "--root", repo]);
        if (deny.code === 0 || !/privacy denylist match: repos-index\.json/.test(reasons(deny))) return { pass: false, detail: `denylist missed repos-index.json: ${reasons(deny)}` };
        return { pass: true, detail: `clean range PASS; deleted token caught by range scan (staging alone PASS as expected); build exit ${built.code}, no output; repos-index.json blocked by denylist` };
      } finally { fs.rmSync(repo, { recursive: true, force: true }); }
    },
  },
  {
    name: "2 symlink path traversal",
    run() {
      const root = tmp("symlink");
      const outside = tmp("outside");
      try {
        addSeat(root, "fleet-a", "alpha");
        const cfg = writeConfig(root, ["fleet-a"]);
        const clean = run(["validate", "--config", cfg, "--root", root]);
        if (clean.code !== 0) return { pass: false, detail: `clean fixture failed: ${reasons(clean)}` };
        fs.writeFileSync(path.join(outside, "leak.md"), "outside\n");
        fs.symlinkSync(path.join(outside, "leak.md"), path.join(root, "drops/fleet-a/members/link.md"));
        const broken = run(["validate", "--config", cfg, "--root", root]);
        const built = run(["build", "--config", cfg, "--root", root]);
        if (broken.code === 0 || !/path escapes root/.test(reasons(broken))) return { pass: false, detail: `symlink not rejected: exit ${broken.code} ${reasons(broken)}` };
        if (built.code === 0 || outputs(root).length) return { pass: false, detail: "build did not fail closed" };
        return { pass: true, detail: `clean PASS; escaping symlink rejected (${reasons(broken)}); build exit ${built.code}, no output` };
      } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
    },
  },
  {
    name: "3 corrupt/truncated image + oversized image",
    run() {
      const root = tmp("image");
      try {
        addSeat(root, "fleet-a", "alpha");
        addSeat(root, "fleet-a", "beta");
        const cfg = writeConfig(root, ["fleet-a"]);
        const clean = run(["build", "--config", cfg, "--root", root]);
        if (clean.code !== 0 || outputs(root).length !== 3) return { pass: false, detail: `clean build failed: ${reasons(clean)}` };
        for (const f of outputs(root)) fs.rmSync(path.join(root, f));
        const img = path.join(root, "drops/fleet-a/images/beta.png");
        const full = fs.readFileSync(img);
        fs.writeFileSync(img, full.subarray(0, Math.floor(full.length / 3)));
        const broken = run(["validate", "--config", cfg, "--root", root]);
        const built = run(["build", "--config", cfg, "--root", root]);
        if (broken.code === 0 || !/images\/beta\.png: corrupt or unreadable image/.test(reasons(broken))) return { pass: false, detail: `truncated image not rejected: ${reasons(broken)}` };
        if (built.code === 0 || outputs(root).length) return { pass: false, detail: "build did not fail closed on truncated image" };
        fs.writeFileSync(img, full);
        makeImage(img, 5200, 5200);
        const big = run(["validate", "--config", cfg, "--root", root]);
        if (big.code === 0 || !/images\/beta\.png: image too large/.test(reasons(big))) return { pass: false, detail: `oversized image not rejected: ${reasons(big)}` };
        makeImage(img, 100, 100);
        const small = run(["validate", "--config", cfg, "--root", root]);
        if (small.code === 0 || !/images\/beta\.png: image too small/.test(reasons(small))) return { pass: false, detail: `undersized image not rejected: ${reasons(small)}` };
        return { pass: true, detail: `clean build PASS; truncated, >25MP and <256px images rejected naming beta.png; no output left` };
      } finally { fs.rmSync(root, { recursive: true, force: true }); }
    },
  },
  {
    name: "4 unbadged seat collision / duplicate fleet:seat",
    run() {
      const root = tmp("collide");
      try {
        addSeat(root, "fleet-a", "alpha");
        addSeat(root, "fleet-b", "alpha");
        const cfg = writeConfig(root, ["fleet-a", "fleet-b"]);
        const badged = run(["build", "--config", cfg, "--root", root]);
        const ids = badged.json ? null : null;
        void ids;
        if (badged.code !== 0 || badged.json?.seats !== 2) return { pass: false, detail: `badged cross-fleet seats failed: ${reasons(badged)}` };
        const manifest = JSON.parse(fs.readFileSync(path.join(root, "amalgamation-manifest.json"), "utf8"));
        const got = manifest.seats.map((s) => s.id).sort().join(",");
        if (got !== "fleet-a:alpha,fleet-b:alpha") return { pass: false, detail: `badged ids wrong: ${got}` };
        for (const f of outputs(root)) fs.rmSync(path.join(root, f));
        const unbadged = run(["validate", "--config", cfg, "--root", root, "--dedupe", "prefer-last"]);
        // prefer-last resolves by priority; an unbadged collision is a duplicate within one fleet or a drop claiming a foreign fleet.
        const dupRoot = tmp("dup");
        try {
          addSeat(dupRoot, "fleet-a", "alpha");
          const dcfg = writeConfig(dupRoot, ["fleet-a"]);
          fs.copyFileSync(path.join(dupRoot, "drops/fleet-a/images/alpha.png"), path.join(dupRoot, "drops/fleet-a/images/alpha.jpg"));
          const dup = run(["validate", "--config", dcfg, "--root", dupRoot]);
          if (dup.code === 0 || !/duplicate (seat|image)/.test(reasons(dup))) return { pass: false, detail: `duplicate fleet:seat not rejected: ${reasons(dup)}` };
        } finally { fs.rmSync(dupRoot, { recursive: true, force: true }); }
        if (unbadged.code !== 0 || unbadged.json?.seats !== 1) return { pass: false, detail: `prefer-last did not keep one seat: ${reasons(unbadged)}` };
        return { pass: true, detail: `badged fleet-a:alpha + fleet-b:alpha build PASS (2 seats); duplicate fleet-a:alpha rejected; prefer-last kept 1 seat` };
      } finally { fs.rmSync(root, { recursive: true, force: true }); }
    },
  },
  {
    name: "5 isolated per-seat receipt expiry + global root rejected",
    run() {
      const root = tmp("receipt");
      try {
        addSeat(root, "fleet-a", "alpha");
        addSeat(root, "fleet-b", "beta");
        const cfg = writeConfig(root, ["fleet-a", "fleet-b"]);
        const built = run(["build", "--config", cfg, "--root", root]);
        if (built.code !== 0) return { pass: false, detail: `clean build failed: ${reasons(built)}` };
        const rp = path.join(root, "drops/fleet-a/receipts/alpha.json");
        const rec = JSON.parse(fs.readFileSync(rp, "utf8"));
        if ("root" in rec || "manifest_root" in rec) return { pass: false, detail: "seat receipt carries a global root" };
        fs.appendFileSync(path.join(root, "drops/fleet-a/members/alpha.md"), "\nEdited after verification.\n");
        const v = run(["validate", "--config", cfg, "--root", root]);
        const st = Object.fromEntries((v.json?.receipts ?? []).map((r) => [r.id, r.status]));
        if (st["fleet-a:alpha"] !== "expired" || st["fleet-b:beta"] !== "valid") return { pass: false, detail: `expiry not isolated: ${JSON.stringify(st)}` };
        fs.writeFileSync(rp, JSON.stringify({ ...rec, root: "0".repeat(64) }, null, 2));
        const bad = run(["validate", "--config", cfg, "--root", root]);
        if (bad.code === 0 || !/carries global "root" field/.test(reasons(bad))) return { pass: false, detail: `receipt with root not rejected: ${reasons(bad)}` };
        return { pass: true, detail: "mutating fleet-a:alpha expired only its receipt; fleet-b:beta stayed valid; receipt carrying root rejected" };
      } finally { fs.rmSync(root, { recursive: true, force: true }); }
    },
  },
  {
    name: "6 secret added only in a merge resolution (evil merge)",
    run() {
      const repo = tmp("merge");
      try {
        git(repo, ["init", "-q", "-b", "main"]);
        git(repo, ["config", "user.email", "probe@example.invalid"]);
        git(repo, ["config", "user.name", "probe"]);
        fs.writeFileSync(path.join(repo, "README.md"), "base\n");
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "base"]);
        const base = git(repo, ["rev-parse", "HEAD"]).trim();
        addSeat(repo, "fleet-a", "alpha");
        const cfg = writeConfig(repo, ["fleet-a"]);
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "clean drop"]);
        git(repo, ["checkout", "-q", "-b", "side", base]);
        fs.writeFileSync(path.join(repo, "side.md"), "side\n");
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "side"]);
        git(repo, ["checkout", "-q", "main"]);
        git(repo, ["merge", "-q", "--no-ff", "--no-commit", "side"]);
        const clean = run(["validate", "--config", cfg, "--root", repo, "--range", `${base}..HEAD`]);
        git(repo, ["merge", "--abort"]);
        if (clean.code !== 0) return { pass: false, detail: `clean fixture failed: ${reasons(clean)}` };
        git(repo, ["merge", "-q", "--no-ff", "--no-commit", "side"]);
        // runtime-generated fake token, never stored in kit source; lives only in the merge commit's tree
        const fake = "ghp_" + crypto.randomBytes(18).toString("hex");
        fs.writeFileSync(path.join(repo, "drops/fleet-a/members/merge-notes.md"), `token ${fake}\n`);
        git(repo, ["add", "."]); git(repo, ["commit", "-qm", "merge side"]);
        fs.rmSync(path.join(repo, "drops/fleet-a/members/merge-notes.md"));
        git(repo, ["add", "-A"]); git(repo, ["commit", "-qm", "remove"]);
        const broken = run(["validate", "--config", cfg, "--root", repo, "--range", `${base}..HEAD`]);
        const built = run(["build", "--config", cfg, "--root", repo, "--range", `${base}..HEAD`]);
        if (broken.code === 0 || !/merge-notes\.md: secret pattern: GitHub token/.test(reasons(broken))) return { pass: false, detail: `range scan missed token added in merge commit: exit ${broken.code} ${reasons(broken)}` };
        if (built.code === 0 || outputs(repo).length) return { pass: false, detail: "build did not fail closed" };
        return { pass: true, detail: `clean merge range PASS; token added only in the merge resolution caught by range scan; build exit ${built.code}, no output` };
      } finally { fs.rmSync(repo, { recursive: true, force: true }); }
    },
  },
];

export function runProbes() {
  const results = probes.map((p) => {
    let r;
    try { r = p.run(); } catch (e) { r = { pass: false, detail: `probe crashed: ${e.message}` }; }
    console.log(`${r.pass ? "PASS" : "FAIL"}  ${p.name} — ${r.detail}`);
    return { name: p.name, ...r };
  });
  const passed = results.filter((r) => r.pass).length;
  console.log(JSON.stringify({ ok: passed === results.length, command: "probe", passed, total: results.length }));
  return passed === results.length ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(runProbes());
}
