import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { canonicalizeSeatId, dedupeCommitMetrics, assertPublicSafe, assertMediaCaps } from "../lib/owners.mjs";
import { builderCodeHash, canonicalJson, bundleRoot } from "../lib/receipts.mjs";
import { scanCommitRange, scanStagingTree } from "../lib/secret-scan.mjs";
import { probes } from "../probes/run-probes.mjs";
import { runFromTrustedBase } from "../lib/trusted-base.mjs";
import { KIT_DIR } from "../lib/receipts.mjs";

const CLI = path.join(KIT_DIR, "bin", "amalgamate.mjs");
const fleets = [{ id: "fleet-a", order: 0 }, { id: "fleet-b", order: 1 }];

test("canonicalizeSeatId builds fleet:seat ids and sorts by fleet order then slug", () => {
  const { seats } = canonicalizeSeatId([{ fleetId: "fleet-b", slug: "zed" }, { fleetId: "fleet-a", slug: "beta" }, { fleetId: "fleet-a", slug: "alpha" }], fleets);
  assert.deepEqual(seats.map((s) => s.id), ["fleet-a:alpha", "fleet-a:beta", "fleet-b:zed"]);
});

test("canonicalizeSeatId keep-both-badged keeps cross-fleet same slug", () => {
  const { seats } = canonicalizeSeatId([{ fleetId: "fleet-a", slug: "alpha" }, { fleetId: "fleet-b", slug: "alpha" }], fleets, "keep-both-badged");
  assert.equal(seats.length, 2);
});

test("canonicalizeSeatId prefer-last keeps highest-order fleet", () => {
  const { seats, dropped } = canonicalizeSeatId([{ fleetId: "fleet-a", slug: "alpha" }, { fleetId: "fleet-b", slug: "alpha" }], fleets, "prefer-last");
  assert.deepEqual(seats.map((s) => s.id), ["fleet-b:alpha"]);
  assert.equal(dropped[0].id, "fleet-a:alpha");
});

test("canonicalizeSeatId rejects duplicate fleet:seat, bad slug, unknown fleet", () => {
  assert.throws(() => canonicalizeSeatId([{ fleetId: "fleet-a", slug: "a" }, { fleetId: "fleet-a", slug: "a" }], fleets), /duplicate fleet:seat/);
  assert.throws(() => canonicalizeSeatId([{ fleetId: "fleet-a", slug: "../x" }], fleets), /invalid seat slug/);
  assert.throws(() => canonicalizeSeatId([{ fleetId: "fleet-a", slug: "Bad" }], fleets), /invalid seat slug/);
  assert.throws(() => canonicalizeSeatId([{ fleetId: "fleet-z", slug: "a" }], fleets), /unknown fleet/);
  assert.throws(() => canonicalizeSeatId([], fleets, "nope"), /unknown dedupeMode/);
});

test("dedupeCommitMetrics counts forked history once", () => {
  const r = dedupeCommitMetrics({ repos: [
    { full_name: "org/a", commit_count: 3, unique_commit_shas: ["aaa", "bbb", "ccc"] },
    { full_name: "org/a-fork", commit_count: 2, unique_commit_shas: ["bbb", "ccc"] },
  ] });
  assert.equal(r.raw_commit_total, 5);
  assert.equal(r.unique_commit_shas, 3);
  assert.equal(r.deduped_commit_total, 3);
  const raw = dedupeCommitMetrics([{ commit_count: 4 }, { commit_count: 1 }]);
  assert.equal(raw.deduped_commit_total, 5);
  assert.equal(raw.method, "raw_sum");
});

test("assertPublicSafe flags forbidden names, denylist and secrets", () => {
  const cfg = { privacyDenylist: ["repos-index.json", "private-*.md"] };
  assert.ok(assertPublicSafe("a/.env", null, cfg).length);
  assert.ok(assertPublicSafe("a/.env.local", null, cfg).length);
  assert.ok(assertPublicSafe("a/server.pem", null, cfg).length);
  assert.ok(assertPublicSafe("a/id_ed25519.pub", null, cfg).length);
  assert.ok(assertPublicSafe("drops/x/repos-index.json", "{}", cfg).some((f) => /denylist/.test(f.reason)));
  assert.ok(assertPublicSafe("drops/x/private-notes.md", "hi", cfg).some((f) => /denylist/.test(f.reason)));
  const tok = "ghs_" + crypto.randomBytes(18).toString("hex");
  assert.ok(assertPublicSafe("n.md", tok, cfg).some((f) => /GitHub token/.test(f.reason)));
  assert.ok(assertPublicSafe("n.md", "-----BEGIN RSA PRIVATE KEY-----", cfg).some((f) => /PEM/.test(f.reason)));
  assert.ok(assertPublicSafe("n.md", "AWS_SECRET_KEY = " + crypto.randomBytes(12).toString("hex"), cfg).some((f) => /assignment/.test(f.reason)));
  assert.equal(assertPublicSafe("n.md", "API_TOKEN=<from vault>", cfg).length, 0);
  assert.equal(assertPublicSafe("n.md", "API_TOKEN: ${API_TOKEN}", cfg).length, 0);
});

test("assertPublicSafe flags bare 64-hex but not hash fields", () => {
  const hex = crypto.randomBytes(32).toString("hex");
  assert.ok(assertPublicSafe("seat.md", "key " + hex, {}).some((f) => /64-hex/.test(f.reason)));
  for (const k of ["sha256", "itemHash", "artifactHash", "builderCodeHash", "bundle_root"]) {
    assert.equal(assertPublicSafe("r.json", JSON.stringify({ [k]: hex }), {}).length, 0, k);
  }
  assert.equal(assertPublicSafe("r.json", JSON.stringify({ leafHashes: [hex, hex] }), {}).length, 0);
  assert.ok(assertPublicSafe("r.json", JSON.stringify({ seatKey: hex }), {}).some((f) => /64-hex/.test(f.reason)));
});

test("assertMediaCaps enforces dims, pixels, jpg bytes and extensions", () => {
  assert.equal(assertMediaCaps({ path: "a.png", kind: "image", width: 512, height: 512 }, {}).length, 0);
  assert.ok(assertMediaCaps({ path: "a.png", kind: "image", width: 100, height: 512 }, {}).some((f) => /too small/.test(f.reason)));
  assert.ok(assertMediaCaps({ path: "a.png", kind: "image", width: 6000, height: 6000 }, {}).some((f) => /too large/.test(f.reason)));
  assert.ok(assertMediaCaps({ path: "a.gif", kind: "image", width: 512, height: 512 }, {}).some((f) => /extension/.test(f.reason)));
  assert.ok(assertMediaCaps({ path: "v.avi", kind: "video", bytes: 10 }, {}).some((f) => /extension/.test(f.reason)));
  assert.ok(assertMediaCaps({ path: "c.jpg", kind: "collage", bytes: 4_800_001 }, {}).length);
  assert.equal(assertMediaCaps({ path: "c.jpg", kind: "collage", bytes: 4_800_000 }, {}).length, 0);
});

test("builderCodeHash is deterministic and canonicalJson sorts keys", () => {
  assert.equal(builderCodeHash(), builderCodeHash());
  assert.match(builderCodeHash(), /^[a-f0-9]{64}$/);
  assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] }), '{"a":[{"c":3,"d":2}],"b":1}');
  const a = bundleRoot({ seats: [{ id: "x:a", itemHash: "1", artifactHash: "2" }], lanes: [], media: [] });
  const b = bundleRoot({ seats: [{ id: "x:a", itemHash: "1", artifactHash: "2" }], lanes: [], media: [] });
  assert.equal(a, b);
});

test("commit-range scan catches a secret deleted later in the branch", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "amalg-test-range-"));
  try {
    const g = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@example.invalid"); g("config", "user.name", "t");
    fs.writeFileSync(path.join(repo, "a.md"), "base\n"); g("add", "."); g("commit", "-qm", "base");
    const base = g("rev-parse", "HEAD").trim();
    fs.writeFileSync(path.join(repo, "b.md"), "AKIA" + crypto.randomBytes(8).toString("hex").toUpperCase().replace(/[^0-9A-Z]/g, "A").slice(0, 16) + "\n");
    g("add", "."); g("commit", "-qm", "add");
    fs.rmSync(path.join(repo, "b.md")); g("add", "-A"); g("commit", "-qm", "del");
    const r = scanCommitRange(repo, base + "..HEAD", {});
    assert.equal(r.commits, 2);
    assert.ok(r.findings.some((f) => f.path === "b.md" && /AWS/.test(f.reason)));
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test("commit-range scan rejects malformed ranges and option-like refs", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "amalg-test-badrange-"));
  try {
    for (const bad of ["HEAD", "--output=o..HEAD", "a..-b", "-a..b", "a...b", "a ..b", "..HEAD", "a.."]) {
      assert.throws(() => scanCommitRange(d, bad, {}), /bad range/, bad);
    }
    assert.deepEqual(fs.readdirSync(d), []);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("trusted base rejects an option-like base ref", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "amalg-test-badbase-"));
  try {
    assert.throws(() => runFromTrustedBase(`--output=${path.join(d, "o")}`, ["validate"]), /bad trusted base ref/);
    assert.throws(() => runFromTrustedBase("", ["validate"]), /bad trusted base ref/);
    assert.deepEqual(fs.readdirSync(d), []);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("trusted base runs the gate from EXO_BASE snapshot", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "amalg-test-trusted-"));
  try {
    const g = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@example.invalid"); g("config", "user.name", "t");
    fs.cpSync(KIT_DIR, path.join(repo, "amalgamation"), { recursive: true });
    g("add", "."); g("commit", "-qm", "kit");
    const r = spawnSync(process.execPath, [CLI, "probe"], { cwd: repo, encoding: "utf8", env: { ...process.env, EXO_BASE: "HEAD" } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`"ok":true,"command":"probe","passed":${probes.length},`));
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

function withFixture(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "amalg-test-regression-"));
  try {
    const root = path.join(base, "root");
    const out = path.join(base, "output");
    const drop = path.join(root, "drops/fleet-a");
    fs.mkdirSync(path.join(drop, "images"), { recursive: true });
    fs.mkdirSync(path.join(drop, "members"), { recursive: true });
    const image = (p, w = 512, h = 512) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.new('RGB',(int(sys.argv[2]),int(sys.argv[3])),(80,120,160)).save(sys.argv[1])", p, String(w), String(h)]);
    };
    image(path.join(drop, "images/alpha.png"));
    fs.writeFileSync(path.join(drop, "members/alpha.md"), "# alpha\n");
    const config = path.join(base, "amalgamation.json");
    fs.writeFileSync(config, JSON.stringify({ fleets: [{ id: "fleet-a" }], mediaDirs: ["media/doodle", "media/video"] }));
    const run = (command) => {
      const args = [CLI, command, "--config", config, "--root", root];
      if (command === "build") args.push("--out", out);
      const r = spawnSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, EXO_BASE: "" } });
      return { status: r.status, text: r.stdout + r.stderr, json: JSON.parse(r.stdout) };
    };
    fn({ root, out, drop, image, config, run });
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

test("mediaDirs images pass validate and build, while corrupt media images fail closed", () => {
  withFixture(({ drop, out, image, run }) => {
    const p = path.join(drop, "media/doodle/recap.png");
    image(p, 512, 512);
    const valid = run("validate");
    assert.equal(valid.status, 0, valid.text);
    const built = run("build");
    assert.equal(built.status, 0, built.text);
    const manifest = JSON.parse(fs.readFileSync(path.join(out, "amalgamation-manifest.json"), "utf8"));
    const media = manifest.media.find((m) => m.path === "drops/fleet-a/media/doodle/recap.png");
    assert.ok(media);
    assert.equal(media.width, 512);
    assert.equal(media.height, 512);

    fs.rmSync(out, { recursive: true, force: true });
    fs.writeFileSync(p, "not a PNG");
    for (const command of ["validate", "build"]) {
      const r = run(command);
      assert.equal(r.status, 1, r.text);
      assert.ok(r.json.errors.some((e) => e.path === "drops/fleet-a/media/doodle/recap.png" && /corrupt or unreadable image/.test(e.reason)), r.text);
      assert.equal(fs.existsSync(out), false);
    }
    image(p, 100, 100);
    const small = run("validate");
    assert.equal(small.status, 1, small.text);
    assert.ok(small.json.errors.some((e) => e.path === "drops/fleet-a/media/doodle/recap.png" && /too small/.test(e.reason)), small.text);
  });
});

test("assertPublicSafe rejects hash-label bypasses and keeps labelled content hashes", () => {
  const hex = crypto.randomBytes(32).toString("hex");
  const upper = crypto.randomBytes(32).toString("hex").toUpperCase();
  const t = String.fromCharCode(96);
  const cases = [
    "SEAT_KEY=sha256 " + hex,
    "WALLET_KEY=sha256 " + hex,
    "SIGNING_KEY=sha256 " + hex,
    "DEPLOY_KEY=parity " + hex,
    'SEAT_KEY="sha256 ' + hex + '"',
    'private_key = "sha256 ' + hex + '"',
    "We checked the hash earlier; wallet key: " + hex,
    upper,
  ];
  for (const c of cases) {
    const findings = assertPublicSafe("members/test.md", c, {});
    assert.ok(findings.some((f) => /64-hex/.test(f.reason)), c);
  }
  const fakeValue = "v" + crypto.randomBytes(12).toString("base64url");
  assert.ok(assertPublicSafe("test.log", "private_key = " + fakeValue, {}).some((f) => /secret assignment/.test(f.reason)));
  for (const c of [
    "sha256 parity: " + hex,
    "sha256 parity " + t + hex + t,
    "Packed into a zero-secret Teleport bundle, exact box-to-relay sha256 parity " + t + hex + t,
  ]) {
    assert.deepEqual(assertPublicSafe("members/sound.md", c, {}), [], c);
  }
  assert.ok(assertPublicSafe("members/test.md", "zero-secret bundle; SEAT_KEY=sha256 " + hex, {}).length);
});

test("staging scan catches a secret in a nonstandard text extension", () => {
  withFixture(({ root, drop, run }) => {
    const clean = run("validate");
    assert.equal(clean.status, 0, clean.text);
    const fake = "ghp_" + crypto.randomBytes(18).toString("hex");
    fs.writeFileSync(path.join(drop, "debug.log"), "debug " + fake);
    const r = run("validate");
    assert.equal(r.status, 1, r.text);
    assert.ok(r.json.errors.some((e) => e.path === "drops/fleet-a/debug.log" && /GitHub token/.test(e.reason)), r.text);
    assert.equal(r.text.includes(fake), false);
    const scanned = scanStagingTree(root, {});
    assert.ok(scanned.findings.some((f) => f.path === "drops/fleet-a/debug.log" && f.mode === "staging"));
  });
});

for (const p of probes) {
  test("probe: " + p.name, () => {
    const r = p.run();
    assert.ok(r.pass, r.detail);
  });
}
