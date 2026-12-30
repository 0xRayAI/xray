// Per-seat receipt binding. Each seat receipt binds (fleet:seat, itemHash, artifactHash, builderCodeHash).
// No global root lives in a seat receipt; bundle_root is derived only for the final manifest.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function canonicalJson(value) {
  const norm = (v) => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      const o = {};
      for (const k of Object.keys(v).sort()) o[k] = norm(v[k]);
      return o;
    }
    return v;
  };
  return JSON.stringify(norm(value));
}

/** SHA-256 over the sorted list of lib/* and bin/* files (path + content). Independent of repo commits. */
export function builderCodeHash(kitDir = KIT_DIR) {
  const files = [];
  for (const sub of ["lib", "bin"]) {
    const dir = path.join(kitDir, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isFile()) files.push(`${sub}/${name}`);
    }
  }
  files.sort();
  const h = crypto.createHash("sha256");
  for (const rel of files) {
    h.update(rel + "\0");
    h.update(fs.readFileSync(path.join(kitDir, rel)));
    h.update("\0");
  }
  return h.digest("hex");
}

export function computeSeatHashes(seat, root) {
  const item = { id: seat.id, fleetId: seat.fleetId, slug: seat.slug, imageRel: seat.imageRel, reportRel: seat.reportRel };
  const itemHash = sha256(canonicalJson(item));
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(path.join(root, seat.imageRel)));
  h.update("\0");
  h.update(fs.readFileSync(path.join(root, seat.reportRel)));
  return { itemHash, artifactHash: h.digest("hex") };
}

export function receiptPath(root, fleet, slug) {
  return path.join(root, fleet.dropDir, "receipts", `${slug}.json`);
}

const FORBIDDEN_RECEIPT_FIELDS = ["root", "manifest_root", "bundle_root"];

/** Returns { status: "valid"|"missing"|"expired"|"rejected", reason? } for a stored seat receipt. */
export function checkSeatReceipt(seat, root, fleet, codeHash) {
  const p = receiptPath(root, fleet, seat.slug);
  if (!fs.existsSync(p)) return { status: "missing" };
  let rec;
  try {
    rec = JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return { status: "rejected", reason: `receipt unreadable: ${path.relative(root, p)}` };
  }
  for (const f of FORBIDDEN_RECEIPT_FIELDS) {
    if (rec && Object.prototype.hasOwnProperty.call(rec, f)) {
      return { status: "rejected", reason: `seat receipt ${seat.id} carries global "${f}" field (per-seat receipts must not)` };
    }
  }
  if (rec.id !== seat.id) return { status: "rejected", reason: `seat receipt ${path.relative(root, p)} id "${rec.id}" != "${seat.id}"` };
  const { itemHash, artifactHash } = computeSeatHashes(seat, root);
  if (rec.itemHash !== itemHash) return { status: "expired", reason: `item changed for ${seat.id}` };
  if (rec.artifactHash !== artifactHash) return { status: "expired", reason: `portrait or report bytes changed for ${seat.id}` };
  if (rec.builderCodeHash !== codeHash) return { status: "expired", reason: `builder code changed since ${seat.id} was verified` };
  return { status: "valid" };
}

export function writeSeatReceipt(seat, root, fleet, codeHash, now = new Date()) {
  const { itemHash, artifactHash } = computeSeatHashes(seat, root);
  const rec = { id: seat.id, itemHash, artifactHash, builderCodeHash: codeHash, verifiedAt: now.toISOString() };
  const p = receiptPath(root, fleet, seat.slug);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(rec, null, 2) + "\n");
  return { path: path.relative(root, p), ...rec };
}

/** bundle_root: SHA-256 of canonical sorted seat + lane + media hashes. Final manifest only. */
export function bundleRoot({ seats, lanes, media }) {
  const rows = [
    ...seats.map((s) => `seat ${s.id} ${s.itemHash} ${s.artifactHash}`),
    ...lanes.map((l) => `lane ${l.path} ${l.sha256}`),
    ...media.map((m) => `media ${m.path} ${m.sha256}`),
  ].sort();
  return sha256(rows.join("\n") + "\n");
}
