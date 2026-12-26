#!/usr/bin/env node
"use strict";
// 0xray upskill: Day-0 onboarding and Day-N upgrades.
// Copies pinned data only. Never runs lifecycle scripts from skills, suits or packages.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const DEFAULT_ROOT = path.resolve(__dirname, "..", "..");
const LOCK = ".xray/upskill-lock.json";
const PINS = "scripts/node/upskill-pins.json";
const DISCIPLINE = "0xray-exo-merkle-discipline";
const HOST_SKILL_DIRS = [
  ".agents/skills",
  ".opencode/skills",
  ".grok/plugins/0xray/skills",
  ".hermes/plugins/xray-hermes/skills",
  ".openclaw/skills",
  ".claude/skills",
];
const ONBOARDING = [
  "critic-getting-started",
  "feed-scout-getting-started",
  "fleet-setup-getting-started",
  "forge-getting-started",
  "getting-started",
  "herald-getting-started",
];
const SERVER_SECRETS = ["DYNAMO_RECEIPT_KEY", "VORTEX_SIGNING_KEY", "MCP_WRITE_API_KEY"];
const LIFECYCLE = ["preinstall", "install", "postinstall", "preuninstall", "uninstall", "postuninstall", "prepublish", "preprepare", "prepare", "postprepare"];

const sha = (data) => crypto.createHash("sha256").update(data).digest("hex");
const jsonBytes = (v) => Buffer.from(JSON.stringify(v, null, 2) + "\n");

function lstat(p) {
  try { return fs.lstatSync(p); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}

function safeRel(rel) {
  if (typeof rel !== "string" || !rel || rel.includes("\0") || rel.includes("\\") ||
      path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    throw new Error("unsafe path: " + String(rel));
  }
  if (rel.split("/").some((p) => p === "" || p === "." || p === "..")) {
    throw new Error("unsafe path traversal: " + rel);
  }
  return rel;
}

function inside(root, p) {
  const r = path.relative(root, p);
  return r === "" || (!r.startsWith(".." + path.sep) && r !== ".." && !path.isAbsolute(r));
}

function checked(root, rel, kind = "file") {
  safeRel(rel);
  const parts = rel.split("/");
  let cur = root;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    const st = lstat(cur);
    if (!st) continue;
    const shown = parts.slice(0, i + 1).join("/");
    if (st.isSymbolicLink()) {
      let resolved = "";
      try { resolved = fs.realpathSync(cur); } catch { /* dangling */ }
      const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : root;
      throw new Error((resolved && inside(realRoot, resolved) ? "refusing symlink: " : "refusing escaping or dangling symlink: ") + shown);
    }
    if (i < parts.length - 1 || kind === "dir") {
      if (!st.isDirectory()) throw new Error("expected a directory: " + shown);
    } else {
      if (!st.isFile()) throw new Error("expected a regular file: " + shown);
      if (st.nlink > 1) throw new Error("refusing hard link: " + shown);
    }
  }
  return cur;
}

function parseJson(data, label) {
  let value;
  try {
    value = JSON.parse(data.toString("utf8"), (k, v) => {
      if (k === "__proto__" || k === "constructor" || k === "prototype") throw new Error("unsafe JSON key " + k);
      return v;
    });
  } catch (e) {
    throw new Error("invalid JSON in " + label + ": " + e.message);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("expected a JSON object in " + label);
  return value;
}

function readJson(root, rel, fallback = null) {
  const p = checked(root, rel);
  if (!lstat(p)) return fallback;
  return parseJson(fs.readFileSync(p), rel);
}

function isProtected(rel) {
  const parts = rel.toLowerCase().split("/");
  const base = parts[parts.length - 1];
  if (base === "station.md" || base === "notes.md") return true;
  if (base.endsWith(".key") || base.endsWith(".pem") || base === ".env" || base.startsWith(".env.")) return true;
  if (parts.includes("seat-keys") || parts.includes("secrets")) return true;
  if (/^witness-.*\.json$/.test(base)) return true;
  if (rel === ".xray/state" || rel.startsWith(".xray/state/")) return true;
  if (rel === ".xray/backups" || rel.startsWith(".xray/backups/")) return true;
  return false;
}

function isSeed(rel) {
  return [
    "house/ATTENTION_STATE.md", "house/WAVEBOARD.md", "house/fleet/TRACKS.md",
    "house/fleet/activity.jsonl", "house/fleet/prompts.jsonl",
    "house/watchers/issue-sweep-last.txt", "house/watchers/merge-queue.md",
    "house/watchers/waveboard-static.md",
  ].includes(rel);
}

function walk(root, rel) {
  const base = checked(root, rel, "dir");
  if (!lstat(base)) throw new Error("missing source directory: " + rel);
  const out = [];
  const visit = (dir) => {
    for (const name of fs.readdirSync(path.join(root, dir)).sort()) {
      const child = dir + "/" + name;
      safeRel(child);
      const st = fs.lstatSync(path.join(root, child));
      if (st.isSymbolicLink()) {
        checked(root, child);
        throw new Error("refusing symlink: " + child);
      }
      if (st.isDirectory()) {
        if (name === "__pycache__" || name === "node_modules") continue;
        visit(child);
      } else if (st.isFile()) {
        out.push(child);
      } else {
        throw new Error("refusing special file: " + child);
      }
    }
  };
  visit(rel);
  return out;
}

function collect(source) {
  const components = {};
  const add = (id, kind, version, src, dest) => {
    safeRel(src); safeRel(dest);
    if (!components[id]) components[id] = { kind, version, files: {} };
    if (isProtected(dest)) throw new Error("template attempts to install protected state: " + dest);
    const p = checked(source, src);
    if (!lstat(p)) throw new Error("missing source file: " + src);
    const data = fs.readFileSync(p);
    const mode = fs.statSync(p).mode & 0o111 ? 0o755 : 0o644;
    components[id].files[dest] = { src, data, mode, sha256: sha(data) };
  };
  const tree = (id, kind, version, src, dest) => {
    for (const f of walk(source, src)) add(id, kind, version, f, dest + "/" + f.slice(src.length + 1));
  };

  const suit = readJson(source, "grok-bot/templates/house/exo/suit.json");
  if (!suit || suit.schema !== "0xray-suit-v5") throw new Error("missing Suit v5 template");
  tree("suit", "suit", String(suit.suit_version), "grok-bot/templates/house", "house");
  add("suit", "suit", String(suit.suit_version), "grok-bot/templates/house/exo/ci.yml", ".github/workflows/exo-suit.yml");
  for (const f of ["exit-gate.mjs", "packet-body.mjs"]) {
    add("suit", "suit", String(suit.suit_version), "house/live/tools/" + f, "house/live/tools/" + f);
  }

  const mirror = (id, kind, version, srcDir, name) => {
    for (const host of HOST_SKILL_DIRS) tree(id, kind, version, srcDir, host + "/" + name);
  };
  for (const name of ["station", "survive-compact", "seat-label"]) {
    mirror("skill:" + name, "skill", "5", "grok-bot/skills/" + name, name);
  }
  for (const name of ONBOARDING) {
    mirror("skill:" + name, "skill", "5", "teleport/onboarding/" + name, name);
  }

  const d1 = "grok-bot/skills/" + DISCIPLINE;
  mirror("discipline:" + DISCIPLINE, "discipline", "1.0.0", d1, DISCIPLINE);
  tree("discipline:" + DISCIPLINE, "discipline", "1.0.0", d1, "house/exo/disciplines/" + DISCIPLINE);
  // Track C ships first-class Discipline manifests. Include them when this package has them.
  const extra = checked(source, "disciplines", "dir");
  if (lstat(extra)) {
    for (const name of fs.readdirSync(extra).sort()) {
      safeRel(name);
      const st = fs.lstatSync(path.join(extra, name));
      if (st.isSymbolicLink()) throw new Error("refusing symlink: disciplines/" + name);
      if (!st.isDirectory()) continue;
      const manifest = readJson(source, "disciplines/" + name + "/discipline.json");
      if (!manifest) continue;
      const id = "discipline:" + name;
      const version = String(manifest.version || "1.0.0");
      if (components[id]) components[id].version = version;
      tree(id, "discipline", version, "disciplines/" + name, "disciplines/" + name);
    }
  }
  add("config-defaults", "config", "5", "xray/features.json", ".xray/features.json");
  return components;
}

function pinData(components) {
  const out = { schema: "0xray-upskill-pins-v1", components: {} };
  for (const [id, c] of Object.entries(components).sort(([a], [b]) => a.localeCompare(b))) {
    const files = {};
    for (const [dest, f] of Object.entries(c.files).sort(([a], [b]) => a.localeCompare(b))) {
      files[dest] = { sha256: f.sha256, mode: f.mode };
    }
    out.components[id] = { kind: c.kind, version: c.version, sha256: sha(JSON.stringify({ version: c.version, files })), files };
  }
  out.sha256 = sha(JSON.stringify(out.components));
  return out;
}

function writePins(source = DEFAULT_ROOT) {
  const pins = pinData(collect(source));
  fs.writeFileSync(path.join(source, PINS), jsonBytes(pins));
  return pins;
}

function verifyPins(source, components, expected) {
  const actual = pinData(components);
  const pinned = readJson(source, PINS);
  if (!pinned || pinned.schema !== "0xray-upskill-pins-v1") throw new Error("missing or invalid upskill pin manifest " + PINS);
  if (JSON.stringify(pinned) !== JSON.stringify(actual)) {
    const changed = [];
    const ids = new Set([...Object.keys(pinned.components || {}), ...Object.keys(actual.components)]);
    for (const id of ids) {
      if (JSON.stringify((pinned.components || {})[id]) !== JSON.stringify(actual.components[id])) changed.push(id);
    }
    throw new Error("template or Discipline digest mismatch: " + (changed.join(", ") || PINS));
  }
  if (expected && expected.toLowerCase() !== actual.sha256) throw new Error("upskill digest does not match --pin");
  return actual;
}

function atomicWrite(root, rel, data, mode = 0o644) {
  const p = checked(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  checked(root, rel);
  const tmp = path.join(path.dirname(p), ".upskill-" + crypto.randomBytes(8).toString("hex") + ".tmp");
  let fd;
  try {
    fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), mode);
    fs.writeFileSync(fd, data);
    fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, p);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (lstat(tmp)) fs.unlinkSync(tmp);
  }
}

function mergeLegacy(legacy, current) {
  const out = { ...legacy };
  for (const [k, v] of Object.entries(current)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    const prev = out[k];
    out[k] = isObj(prev) && isObj(v) ? mergeLegacy(prev, v) : v;
  }
  return out;
}
function isObj(v) { return Boolean(v) && typeof v === "object" && !Array.isArray(v); }

function migrateFeatures(root, defaults) {
  const rel = ".xray/features.json";
  const current = readJson(root, rel);
  const legacy = readJson(root, ".xray/config.json");
  let next;
  if (current) next = { ...current };
  else {
    const alternate = readJson(root, "xray/features.json") || readJson(root, "features.json");
    next = alternate ? { ...alternate } : { ...defaults };
  }
  if (legacy) {
    for (const key of ["token_management", "cache_settings", "memory_management"]) {
      if (!isObj(legacy[key])) continue;
      if (isObj(next[key])) next[key] = mergeLegacy(legacy[key], next[key]);
      else if (next[key] === undefined || next[key] === null) next[key] = legacy[key];
    }
    if (!Object.prototype.hasOwnProperty.call(next, "inference_governance") &&
        Object.prototype.hasOwnProperty.call(legacy, "inference_governance")) {
      next.inference_governance = legacy.inference_governance;
    }
  }
  if (current && Object.prototype.hasOwnProperty.call(current, "inference_governance")) {
    next.inference_governance = current.inference_governance;
  }
  if (current && JSON.stringify(current) === JSON.stringify(next)) return { features: current, change: null };
  return { features: next, change: jsonBytes(next) };
}

function cleanEnv(env = process.env) {
  const out = { ...env };
  for (const k of [...SERVER_SECRETS, "LIVE_URL", "SEAT_KEY", "SEAT_KEYS_DIR", "SEAT_KEY_FILE", "SEAT_KEYS", "EXO_BOARD_RECEIPT_FILE", "NODE_OPTIONS", "NODE_PATH", "FOUNDRY_ROOT"]) {
    delete out[k];
  }
  out.EXO_BOARD_NO_DEFAULT_KEYS = "1";
  return out;
}

function enabled(v) {
  return v === true || (isObj(v) && v.enabled === true);
}

async function witnessCheck(features, options = {}) {
  const env = options.env || process.env;
  const ig = isObj(features.inference_governance) ? features.inference_governance : {};
  const active = enabled(features.inference_governance) || enabled(features.dynamo) || enabled(features.witness) ||
    enabled(ig.dynamo) || enabled(ig.witness);
  if (!active) return { status: "disabled" };
  try {
    const configured = [ig.witness_endpoint, ig.witnessEndpoint, ig.endpoint, ig.baseUrl,
      isObj(features.witness) ? features.witness.endpoint : "",
      isObj(features.dynamo) ? features.dynamo.endpoint : "",
      env.WITNESS_ENDPOINT, env.GOVERNANCE_ENDPOINT, "https://hammer.rippel.ai"]
      .find((v) => typeof v === "string" && v.trim());
    const base = configured.trim().replace(/\/governance\/?$/, "").replace(/\/+$/, "");
    const url = new URL(base + "/.well-known/witness-keys.json");
    if (url.username || url.password || url.search || url.hash) throw new Error("Witness endpoint must not contain credentials, query or fragment");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("Witness endpoint must use HTTPS");
    const fetcher = options.fetch || globalThis.fetch;
    const response = await fetcher(url.href, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs || 5000),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const text = await response.text();
    if (text.length > 1024 * 1024) throw new Error("JWKS response too large");
    const body = JSON.parse(text);
    if (!body || !Array.isArray(body.keys) || body.keys.length === 0) throw new Error("JWKS contains no public keys");
    for (const k of body.keys) {
      if (!isObj(k) || ["d", "p", "q", "dp", "dq", "qi", "k"].some((f) => Object.prototype.hasOwnProperty.call(k, f))) {
        throw new Error("JWKS response is not a public key set");
      }
    }
    return { status: "ok", keys: body.keys.length };
  } catch (e) {
    // Do not echo endpoint URLs or response bodies; they may contain credentials.
    const msg = e && e.message ? String(e.message) : "unavailable";
    const safe = /^(HTTP \d+|JWKS |Witness endpoint |Invalid)/.test(msg) ? msg : "Witness service unavailable";
    return { status: "warn", warning: safe + "; continuing because Witness is optional and record-only" };
  }
}

function compareVersions(a, b) {
  const pa = String(a).split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function coreInventory(source) {
  const pkg = readJson(source, "package.json");
  if (!pkg || pkg.name !== "0xray") throw new Error("source is not the 0xray core package");
  const files = new Map();
  const addFile = (rel) => {
    const p = checked(source, rel);
    if (!lstat(p)) return;
    if (rel.endsWith(".map")) return;
    files.set(rel, p);
  };
  addFile("package.json");
  for (const entry of pkg.files || []) {
    if (typeof entry !== "string" || entry.startsWith("!")) continue;
    const rel = safeRel(entry.replace(/\/$/, ""));
    if (/[*?]/.test(rel)) throw new Error("unsupported core package pattern: " + rel);
    const p = path.join(source, rel);
    const st = lstat(p);
    if (!st) continue;
    if (st.isSymbolicLink()) throw new Error("refusing symlink in core package: " + rel);
    if (st.isDirectory()) {
      for (const f of walk(source, rel)) addFile(f);
    } else addFile(rel);
  }
  return files;
}

function locateDependency(name, from) {
  let dir = from;
  for (;;) {
    if (path.basename(dir) !== "node_modules") {
      const p = path.join(dir, "node_modules", name);
      if (fs.existsSync(path.join(p, "package.json"))) return fs.realpathSync(p);
    }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// Copy the runtime dependencies already installed beside the running core.
// This keeps Day-0 offline and never runs npm lifecycle scripts.
function coreDependencies(source) {
  const placed = new Map();
  const missing = new Set();
  const version = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).version;
  const visit = (dir, dest) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    for (const name of Object.keys(pkg.dependencies || {}).sort()) {
      safeRel(name);
      const found = locateDependency(name, dir);
      if (!found) { missing.add(name); continue; }
      let target = "node_modules/" + name;
      if (placed.has(target)) {
        const existing = placed.get(target);
        if (existing === found || version(existing) === version(found)) continue;
        target = dest ? dest + "/node_modules/" + name : target;
        if (placed.has(target)) continue;
      }
      placed.set(target, found);
      visit(found, target);
    }
  };
  visit(source, "");
  return { placed, missing: [...missing] };
}

function copyDependency(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    const dst = path.join(to, name);
    if (name === "node_modules" || name === ".git") continue;
    const st = fs.lstatSync(src);
    if (st.isSymbolicLink()) {
      // npm bin links are regenerated by npm; do not carry links into the project.
      continue;
    }
    if (st.isDirectory()) copyDependency(src, dst);
    else if (st.isFile()) fs.copyFileSync(src, dst);
  }
}

function scanManaged(root) {
  const dirs = ["house", "disciplines", ".xray", ...HOST_SKILL_DIRS];
  for (const dir of dirs) {
    const base = path.join(root, dir);
    // Check every ancestor, including the managed directory itself.
    const parts = dir.split("/");
    let cur = root;
    for (const part of parts) {
      cur = path.join(cur, part);
      const st = lstat(cur);
      if (st && st.isSymbolicLink()) {
        checked(root, path.relative(root, cur).split(path.sep).join("/"), "dir");
      }
    }
    if (!lstat(base)) continue;
    const visit = (d) => {
      for (const name of fs.readdirSync(d)) {
        const p = path.join(d, name);
        const rel = path.relative(root, p).split(path.sep).join("/");
        if (rel === ".xray/backups") continue;
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) {
          checked(root, rel);
        } else if (st.isDirectory()) visit(p);
      }
    };
    if (fs.lstatSync(base).isDirectory()) visit(base);
  }
}

function createBackup(root, changes) {
  const parentRel = ".xray/backups";
  const parent = checked(root, parentRel, "dir");
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const id = "upskill-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomBytes(4).toString("hex");
  const tmp = fs.mkdtempSync(path.join(parent, ".pending-"));
  const final = path.join(parent, id);
  try {
    fs.chmodSync(tmp, 0o700);
    const entries = [];
    for (const c of changes) {
      const p = checked(root, c.dest);
      const st = lstat(p);
      if (st) {
        const data = fs.readFileSync(p);
        atomicWrite(tmp, "files/" + c.dest, data, 0o600);
        entries.push({ path: c.dest, existed: true, sha256: sha(data), mode: st.mode & 0o777 });
      } else entries.push({ path: c.dest, existed: false });
    }
    atomicWrite(tmp, ".gitignore", Buffer.from("*\n"), 0o600);
    atomicWrite(tmp, "backup.json", jsonBytes({ schema: "0xray-upskill-backup-v1", createdAt: new Date().toISOString(), entries }), 0o600);
    fs.renameSync(tmp, final);
    return final;
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

function restoreBackup(root, backup) {
  const data = JSON.parse(fs.readFileSync(path.join(backup, "backup.json"), "utf8"));
  for (const e of data.entries.slice().reverse()) {
    if (e.existed) atomicWrite(root, e.path, fs.readFileSync(path.join(backup, "files", e.path)), e.mode);
    else {
      const p = checked(root, e.path);
      if (lstat(p)) fs.unlinkSync(p);
    }
  }
}

function runNode(script, args, cwd, env) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, output: ((r.stdout || "") + (r.stderr || "") + (r.error ? r.error.message : "")).trim() };
}

async function upskill(options = {}) {
  const source = fs.realpathSync(options.source || DEFAULT_ROOT);
  const requested = options.dir || process.cwd();
  if (typeof requested !== "string" || requested.includes("\0") || requested.split(/[\\/]/).includes("..")) {
    throw new Error("unsafe target path: " + String(requested));
  }
  const absolute = path.resolve(requested);
  const rootStat = lstat(absolute);
  if (rootStat && rootStat.isSymbolicLink()) throw new Error("refusing symlink target: " + absolute);
  if (rootStat && !rootStat.isDirectory()) throw new Error("target is not a directory: " + absolute);
  const root = absolute;
  const installedCore = path.join(root, "node_modules", "0xray");
  const runningInstalledCore = fs.existsSync(installedCore) && !fs.lstatSync(installedCore).isSymbolicLink() &&
    fs.realpathSync(installedCore) === source;
  if (root === source || inside(source, root)) throw new Error("refusing to install 0xray into its own package directory");
  if (inside(root, source) && !runningInstalledCore) throw new Error("source package is inside the target; run upskill from the installed core");

  const seat = options.seat || "";
  if (seat && !/^[a-z0-9_-]+$/.test(seat)) throw new Error("invalid seat name");
  if (options.init && options.upgrade) throw new Error("choose either --init or --upgrade");

  const components = collect(source);
  const pins = verifyPins(source, components, options.pin);
  const pkg = readJson(source, "package.json");
  const warnings = [];

  if (rootStat) scanManaged(root);
  const previous = rootStat ? readJson(root, LOCK) : null;
  if (previous) {
    if (previous.schema !== "0xray-upskill-lock-v1" || !isObj(previous.files) || !isObj(previous.components)) {
      throw new Error("invalid " + LOCK);
    }
    for (const rel of Object.keys(previous.files)) safeRel(rel);
  }
  const hasExisting = Boolean(previous) || (rootStat && [
    "house/HOUSE.md", ".xray/foundry-inventory.json", ".xray/features.json", ".xray/config.json",
  ].some((f) => lstat(path.join(root, f))));
  if (options.init && hasExisting) throw new Error("target already has a suit; run 0xray upskill --upgrade");
  const mode = options.upgrade || hasExisting ? "upgrade" : "init";
  if (previous && previous.core && compareVersions(pkg.version, previous.core.version) < 0 && !options.allowDowngrade) {
    throw new Error("refusing to downgrade 0xray from " + previous.core.version + " to " + pkg.version);
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "0xray-upskill-"));
  let backup = null;
  let coreState = null;
  let lockFd;
  const guard = path.join(root, ".xray", "upskill.guard");
  let createdRoot = false;
  let applied = false;
  try {
    const desired = new Map();
    for (const [id, c] of Object.entries(components)) {
      if (c.kind === "config") continue;
      for (const [dest, f] of Object.entries(c.files)) {
        if (desired.has(dest)) throw new Error("duplicate install destination: " + dest);
        desired.set(dest, { ...f, component: id, kind: c.kind });
      }
    }

    // Migrate legacy onboarding copies already present in the target.
    for (const name of ONBOARDING) {
      const rel = "teleport/onboarding/" + name + "/SKILL.md";
      if (rootStat && lstat(checked(root, rel))) {
        const f = components["skill:" + name].files[".agents/skills/" + name + "/SKILL.md"];
        desired.set(rel, { ...f, component: "skill:" + name, kind: "skill" });
      }
    }

    for (const [dest, f] of desired) {
      if (!dest.endsWith(".json")) continue;
      let data;
      try { data = JSON.parse(f.data.toString("utf8")); } catch { continue; }
      if (!isObj(data)) continue;
      const hooks = [];
      for (const obj of [data, isObj(data.scripts) ? data.scripts : {}, isObj(data.hooks) ? data.hooks : {}]) {
        for (const h of [...LIFECYCLE, "postInstall", "preInstall", "post_install", "pre_install"]) {
          if (Object.prototype.hasOwnProperty.call(obj, h)) hooks.push(h);
        }
      }
      if (hooks.length) warnings.push("ignored lifecycle hooks in " + dest + ": " + [...new Set(hooks)].join(", "));
    }

    // Mint Foundry metadata in an isolated staging directory; never overlay the user's project directly.
    const stage = path.join(temp, "foundry");
    fs.mkdirSync(stage);
    if (rootStat) {
      for (const f of ["foundry.json", ".xray/foundry.json"]) {
        const p = checked(root, f);
        if (lstat(p)) atomicWrite(stage, f, fs.readFileSync(p));
      }
    }
    const mint = require(path.join(source, "scripts", "foundry", "mint-suit.cjs"));
    mint.mintConsumerSuit(source, stage);
    const staged = [];
    const scanStage = (d) => {
      for (const name of fs.readdirSync(d).sort()) {
        const p = path.join(d, name);
        const rel = path.relative(stage, p).split(path.sep).join("/");
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) throw new Error("refusing symlink produced by Foundry: " + rel);
        if (st.isDirectory()) scanStage(p);
        else if (st.isFile()) staged.push(rel);
      }
    };
    scanStage(stage);
    // Register the installed skills and Discipline so Foundry recognizes these mirrors.
    const inventoryRel = ".xray/foundry-inventory.json";
    const existingInventory = rootStat ? readJson(root, inventoryRel) : null;
    const inventory = existingInventory || readJson(stage, inventoryRel);
    if (inventory) {
      const names = Object.keys(components)
        .filter((id) => id.startsWith("skill:") || id.startsWith("discipline:"))
        .map((id) => id.slice(id.indexOf(":") + 1));
      const tree = isObj(inventory.tree) ? inventory.tree : {};
      const currentSkills = Array.isArray(tree.skills) ? tree.skills : [];
      const merged = [...new Set([...currentSkills, ...names])];
      if (!existingInventory || merged.length !== currentSkills.length) {
        const next = mint.attachInventoryDna({ ...inventory, tree: { ...tree, skills: merged } });
        atomicWrite(stage, inventoryRel, jsonBytes(next));
      } else {
        atomicWrite(stage, inventoryRel, fs.readFileSync(path.join(root, inventoryRel)));
      }
    }

    for (const rel of staged) {
      if (rel === "foundry.json" || rel === ".xray/foundry.json") continue;
      if (desired.has(rel)) continue;
      const data = fs.readFileSync(path.join(stage, rel));
      desired.set(rel, { data, mode: 0o644, sha256: sha(data), component: "foundry", kind: "foundry" });
    }

    const changes = [];
    const diff = [];
    const lockFiles = {};
    const prevFiles = previous ? previous.files : {};

    for (const [dest, f] of [...desired].sort(([a], [b]) => a.localeCompare(b))) {
      const p = checked(root, dest);
      const st = lstat(p);
      const current = st ? sha(fs.readFileSync(p)) : null;
      let action;
      if (isProtected(dest)) {
        diff.push({ path: dest, kind: f.kind, action: "preserve" });
        continue;
      }
      if (current === f.sha256) action = "unchanged";
      else if (current === null) action = "add";
      else if (isSeed(dest)) action = "preserve";
      else if (f.component === "foundry" && dest === ".xray/foundry-inventory.json") action = "update";
      else if (previous && prevFiles[dest] && current === prevFiles[dest]) action = "update";
      else if (!previous && mode === "upgrade" && f.component !== "foundry") action = "update";
      else if (options.overwriteLocal) action = "update";
      else action = "conflict";

      if (action === "add" || action === "update") changes.push({ dest, data: f.data, mode: f.mode });
      if (action !== "unchanged") diff.push({ path: dest, kind: f.kind, action });
      if (action === "conflict") {
        // Keep the old baseline so a later run still recognizes the local edit.
        if (prevFiles[dest]) lockFiles[dest] = prevFiles[dest];
        warnings.push("preserved locally modified file: " + dest + " (use --overwrite-local to replace it after backup)");
      } else if (action === "preserve") {
        if (prevFiles[dest]) lockFiles[dest] = prevFiles[dest];
      } else if (f.component !== "foundry" || dest !== ".xray/foundry-inventory.json") {
        lockFiles[dest] = f.sha256;
      }
    }
    for (const [dest, old] of Object.entries(prevFiles)) {
      if (desired.has(dest)) continue;
      const p = checked(root, dest);
      if (!lstat(p)) continue;
      if (isProtected(dest) || isSeed(dest)) {
        diff.push({ path: dest, kind: "state", action: "preserve" });
      } else if (sha(fs.readFileSync(p)) === old || options.overwriteLocal) {
        changes.push({ dest, remove: true });
        diff.push({ path: dest, kind: "obsolete", action: "remove" });
      } else {
        lockFiles[dest] = old;
        diff.push({ path: dest, kind: "obsolete", action: "conflict" });
        warnings.push("preserved locally modified obsolete file: " + dest);
      }
    }

    const defaults = JSON.parse(components["config-defaults"].files[".xray/features.json"].data.toString("utf8"));
    const migration = migrateFeatures(root, defaults);
    if (migration.change) {
      changes.push({ dest: ".xray/features.json", data: migration.change, mode: 0o644 });
      diff.push({ path: ".xray/features.json", kind: "config", action: lstat(path.join(root, ".xray/features.json")) ? "migrate" : "add" });
    }

    // Pin the core dependency without running npm or lifecycle scripts.
    const targetPkg = readJson(root, "package.json");
    const nextPkg = targetPkg ? { ...targetPkg } : { name: "0xray-project", version: "0.0.0", private: true };
    const depField = isObj(nextPkg.devDependencies) && Object.prototype.hasOwnProperty.call(nextPkg.devDependencies, "0xray")
      ? "devDependencies" : "dependencies";
    if (nextPkg[depField] !== undefined && !isObj(nextPkg[depField])) throw new Error("package.json " + depField + " must be an object");
    nextPkg[depField] = { ...(nextPkg[depField] || {}), "0xray": pkg.version };
    if (!targetPkg || JSON.stringify(targetPkg) !== JSON.stringify(nextPkg)) {
      changes.push({ dest: "package.json", data: jsonBytes(nextPkg), mode: 0o644 });
      diff.push({ path: "package.json", kind: "core", action: targetPkg ? "update" : "add" });
    }

    // Core is copied from the running, trusted package. No registry or lifecycle execution.
    let coreFiles = null;
    let coreChanged = false;
    let dependencies = null;
    checked(root, "node_modules", "dir");
    const coreStat = lstat(installedCore);
    if (coreStat && (coreStat.isSymbolicLink() || !coreStat.isDirectory())) {
      throw new Error("refusing symlink or non-directory core installation: node_modules/0xray");
    }
    if (!runningInstalledCore) {
      coreFiles = coreInventory(source);
      dependencies = coreDependencies(source);
      for (const name of dependencies.missing) {
        warnings.push("core dependency " + name + " is not installed beside this package; run npm install --ignore-scripts in the target");
      }
      if (!coreStat) coreChanged = true;
      else {
        const existing = walk(root, "node_modules/0xray").map((f) => f.slice("node_modules/0xray/".length));
        if (existing.length !== coreFiles.size) coreChanged = true;
        else {
          for (const [rel, p] of coreFiles) {
            const dst = path.join(installedCore, rel);
            if (!fs.existsSync(dst) || !fs.readFileSync(dst).equals(fs.readFileSync(p))) { coreChanged = true; break; }
          }
        }
        for (const [rel, from] of dependencies.placed) {
          const p = path.join(installedCore, rel, "package.json");
          if (!fs.existsSync(p)) { coreChanged = true; break; }
          try {
            if (JSON.parse(fs.readFileSync(p, "utf8")).version !== JSON.parse(fs.readFileSync(path.join(from, "package.json"), "utf8")).version) {
              coreChanged = true; break;
            }
          } catch { coreChanged = true; break; }
        }
      }
    }
    if (coreChanged) diff.push({ path: "node_modules/0xray", kind: "core", action: coreStat ? "update" : "add" });

    const lockComponents = {};
    for (const [id, c] of Object.entries(pins.components)) {
      lockComponents[id] = { kind: c.kind, version: c.version, sha256: c.sha256 };
    }
    const lock = {
      schema: "0xray-upskill-lock-v1",
      core: { name: "0xray", version: pkg.version },
      suit_version: "5",
      seat: seat || (previous && previous.seat) || "",
      sha256: pins.sha256,
      components: lockComponents,
      files: Object.fromEntries(Object.entries(lockFiles).sort(([a], [b]) => a.localeCompare(b))),
    };
    const lockData = jsonBytes(lock);
    const lockPath = checked(root, LOCK);
    if (!lstat(lockPath) || !fs.readFileSync(lockPath).equals(lockData)) {
      changes.push({ dest: LOCK, data: lockData, mode: 0o644 });
    }
    for (const c of changes) {
      if (isProtected(c.dest)) throw new Error("refusing to change protected state: " + c.dest);
      checked(root, c.dest);
    }

    const result = {
      ok: true, mode, dir: root, dryRun: Boolean(options.dryRun),
      from: previous && previous.core ? previous.core.version : null,
      to: pkg.version, sha256: pins.sha256, diff, backup: null, warnings,
      witness: { status: "skipped" }, gates: {},
    };
    if (options.dryRun) return result;

    if (!rootStat) {
      fs.mkdirSync(root, { recursive: true });
      createdRoot = true;
    }
    checked(root, ".xray", "dir");
    fs.mkdirSync(path.join(root, ".xray"), { recursive: true });
    try {
      lockFd = fs.openSync(guard, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600);
    } catch (e) {
      throw new Error("cannot lock target for upskill: " + e.message);
    }

    if (changes.length || coreChanged) {
      backup = createBackup(root, changes);
      result.backup = path.relative(root, backup).split(path.sep).join("/");
    }

    applied = true;
    if (coreChanged) {
      const modules = checked(root, "node_modules", "dir");
      fs.mkdirSync(modules, { recursive: true });
      const suffix = crypto.randomBytes(6).toString("hex");
      const staging = path.join(modules, ".0xray-upskill-" + suffix);
      const old = path.join(modules, ".0xray-previous-" + suffix);
      coreState = { staging, old, movedOld: false, installed: false };
      fs.mkdirSync(staging);
      for (const [rel, p] of coreFiles) {
        const dst = path.join(staging, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(p, dst, fs.constants.COPYFILE_EXCL);
        fs.chmodSync(dst, fs.statSync(p).mode & 0o111 ? 0o755 : 0o644);
      }
      for (const [rel, from] of dependencies.placed) copyDependency(from, path.join(staging, rel));
      if (lstat(installedCore)) {
        fs.renameSync(installedCore, old);
        coreState.movedOld = true;
      }
      fs.renameSync(staging, installedCore);
      coreState.installed = true;
    }
    for (const c of changes) {
      if (c.remove) {
        const p = checked(root, c.dest);
        if (lstat(p)) fs.unlinkSync(p);
      } else atomicWrite(root, c.dest, c.data, c.mode);
    }

    const env = cleanEnv(options.env || process.env);
    const house = path.join(source, "grok-bot", "templates", "house");
    const checker = path.join(house, "kits", "tree-walker-kit", "tools", "merkle-tree-check.mjs");
    const merkleArgs = fs.existsSync(path.join(root, "docs", "merkle"))
      ? ["--strict", "--repo", root]
      : ["--strict", "--repo", root, "--tree", path.join(root, "house", "exo", "merkle", "tree.json"), "--walks", path.join(root, "house", "exo", "merkle", "walks")];
    const foundry = runNode(path.join(source, "scripts", "foundry", "inspect.mjs"), ["--skip-live"], root, env);
    let foundryOk = false;
    try { foundryOk = foundry.ok && JSON.parse(foundry.output).ok === true; } catch { foundryOk = false; }
    const merkle = runNode(checker, merkleArgs, root, env);
    const suit = runNode(path.join(house, "exo", "suit-gate.mjs"), ["check", "--root", root, "--ci"], root, env);
    result.gates = {
      "foundry inspect --skip-live": foundryOk ? "PASS" : "FAIL",
      "check:merkle --strict": merkle.ok ? "PASS" : "FAIL",
      "suit-v5": suit.ok ? "PASS" : "FAIL",
    };
    if (!foundryOk || !merkle.ok || !suit.ok) {
      const details = [];
      if (!foundryOk) details.push("foundry inspect --skip-live:\n" + foundry.output.slice(-3000));
      if (!merkle.ok) details.push("check:merkle --strict:\n" + merkle.output.slice(-3000));
      if (!suit.ok) details.push("suit-v5:\n" + suit.output.slice(-3000));
      throw new Error("upskill verification failed\n" + details.join("\n"));
    }

    result.witness = await witnessCheck(migration.features, { env: options.env || process.env, fetch: options.fetch });
    if (result.witness.status === "warn") warnings.push(result.witness.warning);

    if (coreState && coreState.movedOld) fs.rmSync(coreState.old, { recursive: true, force: true });
    return result;
  } catch (e) {
    if (applied) {
      try {
        if (backup) restoreBackup(root, backup);
        if (coreState) {
          if (coreState.installed) fs.rmSync(installedCore, { recursive: true, force: true });
          if (coreState.movedOld) fs.renameSync(coreState.old, installedCore);
          fs.rmSync(coreState.staging, { recursive: true, force: true });
        }
      } catch (restoreError) {
        throw new Error(e.message + "\nrollback failed: " + restoreError.message + (backup ? "\nbackup: " + backup : ""));
      }
    }
    throw e;
  } finally {
    if (lockFd !== undefined) {
      fs.closeSync(lockFd);
      try { fs.unlinkSync(guard); } catch { /* already removed */ }
    }
    fs.rmSync(temp, { recursive: true, force: true });
    if (createdRoot && applied && !fs.existsSync(path.join(root, LOCK))) {
      // A failed first install leaves only its backup; keep that backup for inspection.
    }
  }
}

function printResult(r) {
  console.log("0xray upskill: " + (r.mode === "init" ? "Day-0 onboarding" : "Day-N upgrade") +
    (r.dryRun ? " (dry run)" : "") + " -> 0xray@" + r.to);
  for (const d of r.diff) console.log(d.action.toUpperCase().padEnd(9) + " " + d.kind.padEnd(10) + " " + d.path);
  if (!r.diff.length) console.log("No changes.");
  console.log("Pinned SHA-256: " + r.sha256);
  if (r.backup) console.log("Backup: " + r.backup);
  for (const [k, v] of Object.entries(r.gates)) console.log(k + ": " + v);
  if (r.witness.status !== "skipped") console.log("Witness JWKS: " + r.witness.status);
  for (const w of r.warnings) console.error("WARN " + w);
}

async function main(argv) {
  const opts = {};
  try {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      const value = () => {
        const v = argv[++i];
        if (v === undefined || v === "" || v.startsWith("--")) throw new Error(a + " needs a value");
        return v;
      };
      if (a === "--init") opts.init = true;
      else if (a === "--upgrade") opts.upgrade = true;
      else if (a === "--dry-run" || a === "--diff") opts.dryRun = true;
      else if (a === "--dir") opts.dir = value();
      else if (a === "--seat") opts.seat = value();
      else if (a === "--pin") opts.pin = value();
      else if (a === "--overwrite-local") opts.overwriteLocal = true;
      else if (a === "--allow-downgrade") opts.allowDowngrade = true;
      else if (a === "--json") opts.json = true;
      else if (a === "--write-pins") {
        const p = writePins();
        console.log("Wrote " + PINS + " " + p.sha256);
        return 0;
      } else if (a === "--help" || a === "-h") {
        console.log("usage: 0xray upskill [dir] [--init|--upgrade] [--dry-run] [--seat <seat>] [--pin <sha256>] [--overwrite-local] [--allow-downgrade] [--json]");
        return 0;
      } else if (a.startsWith("-")) throw new Error("unknown option: " + a);
      else if (!opts.dir) opts.dir = a;
      else throw new Error("unexpected argument: " + a);
    }
    const r = await upskill(opts);
    if (opts.json) console.log(JSON.stringify(r, null, 2));
    else printResult(r);
    return 0;
  } catch (e) {
    console.error("0xray upskill: FAIL: " + (e && e.message ? e.message : String(e)));
    return 1;
  }
}

module.exports = { upskill, collect, pinData, writePins, safeRel, witnessCheck, HOST_SKILL_DIRS, ONBOARDING, main };
if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
