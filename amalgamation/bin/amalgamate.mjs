#!/usr/bin/env node
// amalgamate — cross-fleet merge & synthesis kit. Commands: validate | build | probe
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { canonicalizeSeatId, dedupeCommitMetrics, assertMediaCaps, RuleError, DEFAULT_MEDIA_CAPS, DEDUPE_MODES } from "../lib/owners.mjs";
import { scanCommitRange, scanStagingTree } from "../lib/secret-scan.mjs";
import { builderCodeHash, checkSeatReceipt, writeSeatReceipt, bundleRoot, sha256, KIT_DIR } from "../lib/receipts.mjs";
import { runFromTrustedBase } from "../lib/trusted-base.mjs";

const STITCH = path.join(KIT_DIR, "lib", "stitch.py");

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

function loadConfig(p) {
  const cfg = JSON.parse(fs.readFileSync(p, "utf8"));
  if (!Array.isArray(cfg.fleets) || cfg.fleets.length === 0) throw new Error("config: fleets[] is required");
  cfg.fleets = cfg.fleets.map((f, i) => ({ order: i, ...f, dropDir: f.dropDir ?? `drops/${f.id}` }));
  cfg.lanes = cfg.lanes ?? [];
  cfg.mediaDirs = cfg.mediaDirs ?? [];
  cfg.privacyDenylist = cfg.privacyDenylist ?? [];
  cfg.dedupeMode = cfg.dedupeMode ?? "keep-both-badged";
  cfg.mediaCaps = { ...DEFAULT_MEDIA_CAPS, ...(cfg.mediaCaps ?? {}) };
  return cfg;
}

const IMG_EXT_ANY = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff"];

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() || e.isSymbolicLink()).map((e) => e.name).sort();
}

/** Discover seats: <dropDir>/images/<slug>.<ext> paired with <dropDir>/members/<slug>.md (overridable per fleet). */
function discover(root, cfg, errors) {
  const entries = [];
  const missing = [];
  const present = [];
  for (const fleet of cfg.fleets) {
    const drop = path.join(root, fleet.dropDir);
    if (!fs.existsSync(drop)) { missing.push(fleet.id); continue; }
    const imgDir = path.join(drop, fleet.imagesDir ?? "images");
    const memDir = path.join(drop, fleet.membersDir ?? "members");
    let count = 0;
    const imgs = listFiles(imgDir);
    const bySlug = new Map();
    for (const name of imgs) {
      const ext = path.extname(name).toLowerCase();
      if (!IMG_EXT_ANY.includes(ext)) continue;
      const slug = name.slice(0, -ext.length);
      if (bySlug.has(slug)) errors.push({ path: path.relative(root, path.join(imgDir, name)), reason: `duplicate image for seat "${fleet.id}:${slug}"` });
      bySlug.set(slug, name);
    }
    for (const name of listFiles(memDir)) {
      if (!name.endsWith(".md")) continue;
      const slug = name.slice(0, -3);
      if (!bySlug.has(slug)) errors.push({ path: path.relative(root, path.join(memDir, name)), reason: `report without portrait for seat "${fleet.id}:${slug}"` });
    }
    for (const [slug, name] of bySlug) {
      const imageRel = path.relative(root, path.join(imgDir, name));
      const reportAbs = path.join(memDir, `${slug}.md`);
      const reportRel = path.relative(root, reportAbs);
      if (!fs.existsSync(reportAbs)) errors.push({ path: imageRel, reason: `portrait without report: expected ${reportRel}` });
      entries.push({ fleetId: fleet.id, slug, imageRel, reportRel, hasReport: fs.existsSync(reportAbs) });
      count++;
    }
    if (count === 0) missing.push(fleet.id); else present.push(fleet.id);
  }
  return { entries, missing, present };
}

function checkImages(root, seats, cfg) {
  if (!seats.length) return [];
  const job = { images: seats.map((s) => ({ path: path.join(root, s.imageRel) })), minDim: cfg.mediaCaps.minDim, maxPixels: cfg.mediaCaps.maxPixels };
  let out;
  try {
    out = execFileSync("python3", [STITCH, "--check"], { input: JSON.stringify(job), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    out = e.stdout?.toString() ?? "";
    if (!out) return [{ path: "stitch.py", reason: `image check failed: ${(e.stderr ?? e.message).toString().trim().split("\n").pop()}` }];
  }
  const res = JSON.parse(out);
  const findings = [];
  res.forEach((r, i) => {
    const s = seats[i];
    if (!r.ok) findings.push({ path: s.imageRel, reason: `${r.error} (${s.id})` });
    if (s.media) {
      if (r.ok) {
        s.media.width = r.width;
        s.media.height = r.height;
      } else s.failed = true;
      return;
    }
    for (const f of assertMediaCaps({ path: s.imageRel, kind: "image", width: r.width, height: r.height }, cfg)) {
      if (r.ok) findings.push(f);
    }
    const ext = path.extname(s.imageRel).toLowerCase();
    if (!cfg.mediaCaps.allowedImageExts.map((x) => x.toLowerCase()).includes(ext)) findings.push({ path: s.imageRel, reason: `media extension "${ext}" not allowed for image` });
  });
  return findings;
}

function collectLanesAndMedia(root, cfg) {
  const lanes = [];
  const media = [];
  const laneList = cfg.lanes.map((l) => (typeof l === "string" ? { id: path.basename(l), path: l } : l));
  for (const l of laneList) {
    const candidates = [path.join(root, l.path), ...cfg.fleets.map((f) => path.join(root, f.dropDir, l.path))];
    for (const c of candidates) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) lanes.push({ id: l.id, path: path.relative(root, c), sha256: sha256(fs.readFileSync(c)) });
    }
  }
  const exts = [...cfg.mediaCaps.allowedImageExts, ...cfg.mediaCaps.allowedVideoExts].map((e) => e.toLowerCase());
  for (const fleet of cfg.fleets) {
    for (const md of cfg.mediaDirs) {
      const dir = path.join(root, fleet.dropDir, md);
      const stack = fs.existsSync(dir) ? [dir] : [];
      while (stack.length) {
        const d = stack.pop();
        for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, ent.name);
          if (ent.isDirectory()) stack.push(p);
          else if (exts.includes(path.extname(ent.name).toLowerCase())) {
            const ext = path.extname(ent.name).toLowerCase();
            media.push({ fleetId: fleet.id, path: path.relative(root, p), kind: cfg.mediaCaps.allowedVideoExts.map((e) => e.toLowerCase()).includes(ext) ? "video" : "image", bytes: fs.statSync(p).size, sha256: sha256(fs.readFileSync(p)) });
          }
        }
      }
    }
  }
  lanes.sort((a, b) => a.path.localeCompare(b.path));
  media.sort((a, b) => a.path.localeCompare(b.path));
  return { lanes, media };
}

export function validate(opts) {
  const root = path.resolve(opts.root ?? ".");
  const cfg = loadConfig(opts.config);
  if (opts.dedupe) cfg.dedupeMode = opts.dedupe;
  const errors = [];
  const notes = [];
  const scans = [];
  if (opts.range) {
    const repo = opts.repo ?? root;
    const s = scanCommitRange(repo, opts.range, cfg);
    scans.push({ mode: "range", range: opts.range, commits: s.commits, blobs: s.blobs });
    errors.push(...s.findings);
  }
  const st = scanStagingTree(root, cfg, { fleet: opts.fleet });
  scans.push({ mode: "staging", files: st.files });
  errors.push(...st.findings);

  const disc = discover(root, cfg, errors);
  let seats = [];
  let dropped = [];
  try {
    ({ seats, dropped } = canonicalizeSeatId(disc.entries, cfg.fleets, cfg.dedupeMode));
  } catch (e) {
    if (e instanceof RuleError) errors.push({ path: "seats", reason: `${e.code}: ${e.message}` });
    else throw e;
  }
  errors.push(...checkImages(root, seats.filter((s) => s.hasReport), cfg));
  const { lanes, media } = collectLanesAndMedia(root, cfg);
  const mediaChecks = new Map(media.filter((m) => m.kind === "image").map((m) => [m, { imageRel: m.path, id: m.fleetId + ":media", media: m }]));
  errors.push(...checkImages(root, [...mediaChecks.values()], cfg));
  for (const m of media) {
    const meta = { path: m.path, kind: m.kind, bytes: m.bytes };
    if (m.kind === "image") Object.assign(meta, { width: m.width, height: m.height });
    for (const f of assertMediaCaps(meta, cfg)) {
      // checkImages already reported the specific error for an invalid media image.
      if (mediaChecks.get(m)?.failed && f.reason === "image dimensions unreadable") continue;
      errors.push(f);
    }
  }

  const codeHash = builderCodeHash();
  const receipts = [];
  const fleetById = new Map(cfg.fleets.map((f) => [f.id, f]));
  for (const s of seats) {
    if (!s.hasReport) continue;
    const r = checkSeatReceipt(s, root, fleetById.get(s.fleetId), codeHash);
    receipts.push({ id: s.id, ...r });
    if (r.status === "rejected") errors.push({ path: `${fleetById.get(s.fleetId).dropDir}/receipts/${s.slug}.json`, reason: r.reason });
    if (r.status === "expired") notes.push(`receipt expired: ${s.id} (${r.reason})`);
  }
  return { ok: errors.length === 0, root, cfg, lanes, media, seats, dropped, missing_fleets: disc.missing, present_fleets: disc.present, errors, notes, scans, receipts, builderCodeHash: codeHash };
}

function printValidation(v) {
  console.log(JSON.stringify({
    ok: v.ok, command: "validate", seats: v.seats.length, seat_ids: v.seats.map((s) => s.id),
    missing_fleets: v.missing_fleets, dropped: v.dropped, scans: v.scans, receipts: v.receipts,
    builderCodeHash: v.builderCodeHash, notes: v.notes, errors: v.errors,
  }, null, 2));
}

function build(opts) {
  const v = validate(opts);
  if (!v.ok) { printValidation(v); return 1; }
  const root = v.root;
  const cfg = v.cfg;
  const out = path.resolve(opts.out ?? root);
  fs.mkdirSync(out, { recursive: true });
  const fleetById = new Map(cfg.fleets.map((f) => [f.id, f]));
  const badged = cfg.dedupeMode === "keep-both-badged";
  const seatRows = [];
  for (const s of v.seats) {
    const rec = writeSeatReceipt(s, root, fleetById.get(s.fleetId), v.builderCodeHash);
    seatRows.push({ id: s.id, fleetId: s.fleetId, slug: s.slug, image: s.imageRel, report: s.reportRel, itemHash: rec.itemHash, artifactHash: rec.artifactHash, builderCodeHash: rec.builderCodeHash, receipt: rec.path });
  }
  const { lanes, media } = v;
  let collage = null;
  if (seatRows.length) {
    const job = {
      tiles: v.seats.map((s) => ({ path: path.join(root, s.imageRel), label: s.slug, badge: badged ? (fleetById.get(s.fleetId).label ?? s.fleetId) : null })),
      title: cfg.title ?? "", subtitle: cfg.subtitle ?? "",
      outPng: path.join(out, "amalgamation-collage.png"), outJpg: path.join(out, "amalgamation-collage.jpg"),
      badges: badged, minDim: cfg.mediaCaps.minDim, maxPixels: cfg.mediaCaps.maxPixels, jpgMaxBytes: cfg.mediaCaps.jpgMaxBytes,
    };
    try {
      collage = JSON.parse(execFileSync("python3", [STITCH], { input: JSON.stringify(job), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
    } catch (e) {
      const txt = e.stdout?.toString() ?? "";
      collage = txt ? JSON.parse(txt) : { ok: false, error: (e.stderr ?? e.message).toString() };
    }
    if (!collage.ok) {
      for (const f of [job.outPng, job.outJpg]) fs.rmSync(f, { force: true });
      fs.rmSync(path.join(out, "amalgamation-manifest.json"), { force: true });
      console.log(JSON.stringify({ ok: false, command: "build", errors: [{ path: collage.path ? path.relative(root, collage.path) : "collage", reason: collage.error }] }, null, 2));
      return 1;
    }
    const capErr = assertMediaCaps({ path: "amalgamation-collage.jpg", kind: "collage", bytes: collage.jpg_bytes }, cfg);
    if (capErr.length) { console.log(JSON.stringify({ ok: false, command: "build", errors: capErr })); return 1; }
    collage.png = path.relative(out, collage.png) || collage.png;
    collage.jpg = path.relative(out, collage.jpg) || collage.jpg;
  }
  let telemetry = null;
  if (cfg.telemetry) {
    const tp = [path.join(root, cfg.telemetry), ...cfg.fleets.map((f) => path.join(root, f.dropDir, cfg.telemetry))].find((p) => fs.existsSync(p));
    if (tp) telemetry = { source: path.relative(root, tp), ...dedupeCommitMetrics(JSON.parse(fs.readFileSync(tp, "utf8"))) };
  }
  const manifest = {
    title: cfg.title ?? "",
    generatedAt: new Date().toISOString(),
    dedupeMode: cfg.dedupeMode,
    builderCodeHash: v.builderCodeHash,
    bundle_root: bundleRoot({ seats: seatRows, lanes, media }),
    fleets_present: v.present_fleets,
    missing_fleets: v.missing_fleets,
    seats: seatRows,
    dropped: v.dropped,
    lanes,
    media,
    telemetry_summary: telemetry,
    collage,
  };
  fs.writeFileSync(path.join(out, "amalgamation-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(JSON.stringify({ ok: true, command: "build", out, seats: seatRows.length, receipts: seatRows.length, missing_fleets: v.missing_fleets, bundle_root: manifest.bundle_root, collage }, null, 2));
  return 0;
}

const USAGE = `usage:
  node amalgamation/bin/amalgamate.mjs validate --config <path> --root <dir> [--range <base>..<head>] [--fleet <id>] [--exo-base <ref>]
  node amalgamation/bin/amalgamate.mjs build    --config <path> --root <dir> [--out <dir>] [--dedupe keep-both-badged|prefer-last] [--exo-base <ref>]
  node amalgamation/bin/amalgamate.mjs probe
`;

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const opts = parseArgs(argv.slice(1));
  const base = opts["exo-base"] ?? process.env.EXO_BASE;
  if (base && !process.env.AMALGAMATION_TRUSTED_SNAPSHOT && ["validate", "build", "probe"].includes(cmd)) {
    return runFromTrustedBase(String(base), argv);
  }
  try {
    if (cmd === "validate") {
      if (!opts.config) { console.error(USAGE); return 2; }
      const v = validate(opts);
      printValidation(v);
      return v.ok ? 0 : 1;
    }
    if (cmd === "build") {
      if (!opts.config) { console.error(USAGE); return 2; }
      if (opts.dedupe && !DEDUPE_MODES.includes(opts.dedupe)) { console.error(`bad --dedupe ${opts.dedupe}`); return 2; }
      return build(opts);
    }
    if (cmd === "probe") {
      const { runProbes } = await import("../probes/run-probes.mjs");
      return runProbes();
    }
    console.error(USAGE);
    return 2;
  } catch (e) {
    console.log(JSON.stringify({ ok: false, command: cmd, errors: [{ reason: e.message }] }));
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main());
}
