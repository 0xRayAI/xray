// Single-owner decision module. Each exported function is the ONLY place its rule is decided,
// so a decision-owner scan can verify there is exactly one owner per rule.
import path from "node:path";

export const SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/;
export const DEDUPE_MODES = ["keep-both-badged", "prefer-last"];

export class RuleError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * Owner: fleet:seat canonicalization + seat dedupe.
 * entries: [{ fleetId, slug }] in discovery order. fleets: [{ id, order }].
 * Returns { seats: [{ id, fleetId, slug, ...entry }], dropped: [...] }.
 * Throws RuleError on invalid ids, duplicate (fleet, slug), or unbadged cross-fleet slug collision.
 */
export function canonicalizeSeatId(entries, fleets, dedupeMode = "keep-both-badged") {
  if (!DEDUPE_MODES.includes(dedupeMode)) {
    throw new RuleError("bad-dedupe-mode", `unknown dedupeMode "${dedupeMode}" (allowed: ${DEDUPE_MODES.join(", ")})`);
  }
  const allowed = new Set(fleets.map((f) => f.id));
  const orderOf = new Map(fleets.map((f) => [f.id, Number.isFinite(f.order) ? f.order : 0]));
  const seen = new Map();
  const bySlug = new Map();
  const out = [];
  for (const e of entries) {
    const fleetId = String(e.fleetId ?? "");
    const slug = String(e.slug ?? "");
    if (!SLUG_RE.test(fleetId) || !allowed.has(fleetId)) {
      throw new RuleError("bad-fleet-id", `invalid or unknown fleet id "${fleetId}" for seat "${slug}"`);
    }
    if (!SLUG_RE.test(slug)) {
      throw new RuleError("bad-seat-slug", `invalid seat slug "${slug}" in fleet "${fleetId}" (allowed: [a-z0-9][a-z0-9._-]*)`);
    }
    const id = `${fleetId}:${slug}`;
    if (seen.has(id)) {
      throw new RuleError("duplicate-seat", `duplicate fleet:seat "${id}"`);
    }
    seen.set(id, true);
    const seat = { ...e, id, fleetId, slug };
    out.push(seat);
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(seat);
  }
  const dropped = [];
  for (const [slug, group] of bySlug) {
    if (group.length < 2) continue;
    if (dedupeMode === "keep-both-badged") continue; // distinct fleet:seat ids, each tile badged
    // prefer-last: keep the seat from the highest-order fleet
    const sorted = [...group].sort((a, b) => (orderOf.get(a.fleetId) - orderOf.get(b.fleetId)));
    const keep = sorted[sorted.length - 1];
    for (const s of sorted) if (s !== keep) dropped.push({ id: s.id, reason: `prefer-last kept ${keep.id} for slug "${slug}"` });
  }
  const droppedIds = new Set(dropped.map((d) => d.id));
  const seats = out.filter((s) => !droppedIds.has(s.id));
  seats.sort((a, b) => (orderOf.get(a.fleetId) - orderOf.get(b.fleetId)) || a.slug.localeCompare(b.slug) || a.id.localeCompare(b.id));
  return { seats, dropped };
}

/**
 * Owner: commit-metric dedupe. repoIndex: { repos: [{ full_name, commit_count?, unique_commit_shas?: [sha] }] } or an array.
 * When any repo lists unique_commit_shas, the union of SHAs is the deduplicated total (forked history counted once).
 */
export function dedupeCommitMetrics(repoIndex) {
  const repos = Array.isArray(repoIndex) ? repoIndex : Array.isArray(repoIndex?.repos) ? repoIndex.repos : [];
  let raw = 0;
  const shas = new Set();
  let withShas = 0;
  for (const r of repos) {
    const n = Number(r?.commit_count ?? 0);
    if (Number.isFinite(n)) raw += n;
    if (Array.isArray(r?.unique_commit_shas)) {
      withShas++;
      for (const s of r.unique_commit_shas) if (typeof s === "string") shas.add(s.toLowerCase());
    }
  }
  return {
    repos: repos.length,
    raw_commit_total: raw,
    unique_commit_shas: withShas ? shas.size : null,
    deduped_commit_total: withShas ? shas.size : raw,
    method: withShas ? "unique_commit_shas" : "raw_sum",
  };
}

const FORBIDDEN_NAMES = [
  [/^\.env(\..*)?$/i, ".env file"],
  [/\.key$/i, "*.key file"],
  [/\.pem$/i, "*.pem file"],
  [/\.p12$/i, "*.p12 file"],
  [/\.pfx$/i, "*.pfx file"],
  [/^id_rsa/i, "id_rsa* file"],
  [/^id_ed25519/i, "id_ed25519* file"],
];

const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/, "PEM private key header"],
  [/\bgh[pous]_[A-Za-z0-9]{20,}/, "GitHub token"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/, "GitHub fine-grained token"],
  [/\bsk-[A-Za-z0-9_-]{20,}/, "sk- API key"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, "chat platform token"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"],
];

const ASSIGN_RE = /\b([A-Za-z0-9_]*(?:_KEY|_SECRET|_TOKEN))\b["']?\s*[:=]\s*["']?([^\s"',}]+)/gi;
const PLACEHOLDER_RE = /^(?:\$|<|\{|\*+|x{3,}|\.{3}|your[-_]|example|placeholder|changeme|redacted|dummy|fake-placeholder|none$|null$|true$|false$)/i;
const HEX64_RE = /(?<![A-Za-z0-9])[a-f0-9]{64}(?![A-Za-z0-9])/gi;
const HASH_LABEL_RE = /(?:sha-?256|hash|digest|checksum|parity)\s*[:= `"'(]{1,4}$/i;
const SECRET_CONTEXT_RE = /(?:private[_-]?key|secret|seat[_-]?key|seed|mnemonic|token|api[_-]?key)/i;
const HASH_FIELD_RE = /(hash|sha256|sha512|root|digest|checksum|etag)$/i;

function globToRe(glob) {
  const esc = glob.replace(/[.+^$${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${esc}$`);
}

function jsonHashRanges(content) {
  // ranges of 64-hex values that sit under a hash-like JSON key
  const ranges = [];
  const re = /"([^"]+)"\s*:\s*"([a-f0-9]{64})"/g;
  let m;
  while ((m = re.exec(content))) {
    if (HASH_FIELD_RE.test(m[1])) {
      const start = m.index + m[0].lastIndexOf(m[2]);
      ranges.push([start, start + 64]);
    }
  }
  // arrays under a hash-like key, e.g. "leafHashes": ["..", ".."]
  const arr = /"([^"]+)"\s*:\s*\[([^\]]*)\]/g;
  while ((m = arr.exec(content))) {
    if (!HASH_FIELD_RE.test(m[1]) && !/(hashes|roots|digests)$/i.test(m[1])) continue;
    const base = m.index + m[0].indexOf(m[2]);
    let h;
    const hr = /[a-f0-9]{64}/g;
    while ((h = hr.exec(m[2]))) ranges.push([base + h.index, base + h.index + 64]);
  }
  return ranges;
}

/**
 * Owner: public-safety (forbidden files, privacy denylist, secrets).
 * relPath: path relative to the scanned root (or repo path). content: string or null (null = filename check only).
 * Returns array of findings [{ path, reason }]. Empty array = safe.
 */
export function assertPublicSafe(relPath, content, config = {}) {
  const findings = [];
  const base = path.posix.basename(String(relPath).split(path.sep).join("/"));
  for (const [re, why] of FORBIDDEN_NAMES) {
    if (re.test(base)) findings.push({ path: relPath, reason: `forbidden file: ${why}` });
  }
  for (const pat of config.privacyDenylist ?? []) {
    const re = globToRe(String(pat));
    if (re.test(base) || re.test(String(relPath))) findings.push({ path: relPath, reason: `privacy denylist match: ${pat}` });
  }
  if (typeof content !== "string") return findings;
  for (const [re, why] of SECRET_PATTERNS) {
    if (re.test(content)) findings.push({ path: relPath, reason: `secret pattern: ${why}` });
  }
  let m;
  ASSIGN_RE.lastIndex = 0;
  while ((m = ASSIGN_RE.exec(content))) {
    const val = m[2];
    if (val.length >= 8 && !PLACEHOLDER_RE.test(val)) {
      findings.push({ path: relPath, reason: `secret assignment: ${m[1]}` });
      break;
    }
  }
  const ext = path.posix.extname(base).toLowerCase();
  if (ext === ".md" || ext === ".json" || ext === ".txt" || ext === "") {
    const ranges = ext === ".json" ? jsonHashRanges(content) : [];
    HEX64_RE.lastIndex = 0;
    while ((m = HEX64_RE.exec(content))) {
      const s = m.index;
      if (ranges.some(([a, b]) => s >= a && s + 64 <= b)) continue;
      // markdown/text: only an immediately preceding hash label exempts a 64-hex value
      if (ext !== ".json") {
        const ls = content.lastIndexOf(String.fromCharCode(10), s) + 1;
        const prefix = content.slice(ls, s);
        // The descriptive adjective "zero-secret" (as in "zero-secret Teleport bundle") does not label a secret.
        const context = prefix.replace(/(?<![A-Za-z0-9_-])zero-secret(?=[ \t]+(?!(?:sha-?256|hash|digest|checksum|parity)\b)[A-Za-z])/gi, "");
        if (HASH_LABEL_RE.test(prefix) && !SECRET_CONTEXT_RE.test(context)) continue;
      }
      findings.push({ path: relPath, reason: "bare 64-hex key" });
      break;
    }
  }
  return findings;
}

export const DEFAULT_MEDIA_CAPS = {
  jpgMaxBytes: 4800000,
  minDim: 256,
  maxPixels: 25000000,
  allowedImageExts: [".png", ".jpg", ".jpeg", ".webp"],
  allowedVideoExts: [".mp4", ".mov", ".webm"],
};

/**
 * Owner: media caps. meta: { path, kind: "image"|"video"|"collage", ext, width?, height?, bytes? }.
 * Returns array of findings.
 */
export function assertMediaCaps(meta, config = {}) {
  const caps = { ...DEFAULT_MEDIA_CAPS, ...(config.mediaCaps ?? {}) };
  const findings = [];
  const ext = String(meta.ext ?? path.extname(meta.path ?? "")).toLowerCase();
  const allowed = meta.kind === "video" ? caps.allowedVideoExts : caps.allowedImageExts;
  if (meta.kind !== "collage" && !allowed.map((e) => e.toLowerCase()).includes(ext)) {
    findings.push({ path: meta.path, reason: `media extension "${ext}" not allowed for ${meta.kind}` });
  }
  if (meta.kind !== "video" && meta.kind !== "collage") {
    const w = Number(meta.width), h = Number(meta.height);
    if (!Number.isFinite(w) || !Number.isFinite(h)) {
      findings.push({ path: meta.path, reason: "image dimensions unreadable" });
    } else {
      if (Math.min(w, h) < caps.minDim) findings.push({ path: meta.path, reason: `image too small: min(w,h)=${Math.min(w, h)} < ${caps.minDim}` });
      if (w * h > caps.maxPixels) findings.push({ path: meta.path, reason: `image too large: ${w}x${h} exceeds ${caps.maxPixels} pixels` });
    }
  }
  if (meta.kind === "collage" && Number(meta.bytes) > caps.jpgMaxBytes) {
    findings.push({ path: meta.path, reason: `collage JPEG ${meta.bytes} bytes exceeds ${caps.jpgMaxBytes}` });
  }
  if (meta.kind === "video" && caps.videoMaxBytes && Number(meta.bytes) > caps.videoMaxBytes) {
    findings.push({ path: meta.path, reason: `video ${meta.bytes} bytes exceeds ${caps.videoMaxBytes}` });
  }
  return findings;
}
