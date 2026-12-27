#!/usr/bin/env node
"use strict";
// Shared hotpack engine for 0xray hotpack and grok-bot hotpack.
// cut -> wear (install + wear + doctor) -> status/doctor -> explicit graduate.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { execFileSync, spawnSync } = require("child_process");

const MANIFEST = "hotpack-manifest.json";
const STATE = ".xray/state/hotpack.json";
const GRADUATED = ".xray/state/hotpack-graduated.json";
const ARTIFACTS = ".xray/state/hotpack-artifacts";
const DEFAULT_REGISTRY = "https://registry.npmjs.org/";
const PACKAGES = {
  "0xray": "node_modules/0xray",
  "@0xray/grok-bot": "node_modules/@0xray/grok-bot",
};
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

let quiet = false;
let captured = [];
const DEFER_TRUST = "XRAY_HOTPACK_DEFER_TRUST";

function sha(data, alg = "sha256") {
  return crypto.createHash(alg).update(data).digest("hex");
}

function lstat(p) {
  try { return fs.lstatSync(p); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}

function inside(root, p) {
  const rel = path.relative(root, p);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

function safeRel(rel) {
  if (typeof rel !== "string" || !rel || rel.includes("\0") || rel.includes("\\") ||
      path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) ||
      rel.split("/").some((p) => p === "" || p === "." || p === "..")) {
    throw new Error("unsafe path: " + String(rel));
  }
  return rel;
}

function checkRoot(root, create = false) {
  const abs = path.resolve(root);
  let st = lstat(abs);
  if (!st && create) {
    fs.mkdirSync(abs, { recursive: true });
    st = lstat(abs);
  }
  if (!st) throw new Error("directory not found: " + abs);
  if (st.isSymbolicLink()) throw new Error("refusing symlink directory: " + abs);
  if (!st.isDirectory()) throw new Error("expected a directory: " + abs);
  return abs;
}

function checked(root, rel, kind = "file") {
  safeRel(rel);
  const base = path.resolve(root);
  const rootSt = lstat(base);
  if (rootSt && (rootSt.isSymbolicLink() || !rootSt.isDirectory())) {
    throw new Error("refusing symlink or non-directory: " + base);
  }
  const parts = rel.split("/");
  let cur = base;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    if (!inside(base, cur)) throw new Error("path escapes directory: " + rel);
    const st = lstat(cur);
    if (!st) continue;
    if (st.isSymbolicLink()) throw new Error("refusing symlink: " + cur);
    const wantDir = i < parts.length - 1 || kind === "dir";
    if (wantDir && !st.isDirectory()) throw new Error("expected a directory: " + cur);
    if (!wantDir && kind === "file" && !st.isFile()) throw new Error("expected a regular file: " + cur);
  }
  return cur;
}

function readRegular(file, label = file) {
  const st = lstat(file);
  if (!st) throw new Error("missing " + label);
  if (st.isSymbolicLink()) throw new Error("refusing symlink: " + file);
  if (!st.isFile()) throw new Error("expected a regular file: " + file);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error("expected a regular file: " + file);
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function parseJson(data, label) {
  let value;
  try { value = JSON.parse(data.toString("utf8")); }
  catch (e) { throw new Error("invalid JSON in " + label + ": " + e.message); }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("expected a JSON object in " + label);
  }
  return value;
}

function atomicWrite(file, data) {
  const st = lstat(file);
  if (st && (st.isSymbolicLink() || !st.isFile())) throw new Error("refusing to write symlink or non-file: " + file);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, "." + path.basename(file) + "." + crypto.randomBytes(8).toString("hex") + ".tmp");
  let fd;
  try {
    fd = fs.openSync(tmp, "wx", 0o644);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(tmp, { force: true });
  }
}

function writeJson(file, value) {
  atomicWrite(file, JSON.stringify(value, null, 2) + "\n");
}

function cleanEnv() {
  const env = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"]) {
    delete env[key];
  }
  return env;
}

function run(cmd, args, cwd, forward = false, extraEnv) {
  try {
    const options = {
      cwd,
      env: extraEnv ? { ...cleanEnv(), ...extraEnv } : cleanEnv(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    };
    if (forward && quiet) {
      const step = cmd === "npm" ? "build" : path.basename(args[0]) === "wear-cursor-hooks.cjs" ? "wear" : "doctor";
      const r = spawnSync(cmd, args, options);
      if (r.error || r.status !== 0) {
        const e = r.error || new Error("Command failed: " + [cmd, ...args].join(" "));
        e.stdout = r.stdout;
        e.stderr = r.stderr;
        captured.push({ step, stdout: r.stdout || "", stderr: r.stderr || "" });
        throw e;
      }
      if (r.stdout || r.stderr) captured.push({ step, stdout: r.stdout || "", stderr: r.stderr || "" });
      return r.stdout;
    }
    const out = execFileSync(cmd, args, options);
    if (forward && out) process.stdout.write(out);
    return out;
  } catch (e) {
    const detail = [e.stdout, e.stderr].filter(Boolean).map(String).join("\n").trim();
    throw new Error(cmd + " " + (args[0] || "") + " failed" + (detail ? ": " + detail.slice(-4000) : ": " + e.message));
  }
}

function git(cwd, args) {
  return run("git", args, cwd);
}

function assertClean(root) {
  const status = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none"]);
  if (status.length > 0) {
    const records = status.split("\0");
    const files = [];
    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      if (!record) continue;
      const code = record.slice(0, 2);
      let file = record.slice(3);
      // With -z, a rename or copy is followed by a separate original-path record.
      if (code.includes("R") || code.includes("C")) {
        const original = records[++i];
        if (original) file = original + " -> " + file;
      }
      files.push(file);
    }
    const limit = 10;
    const shown = files.slice(0, limit).map((file) => {
      const bounded = file.length > 300 ? file.slice(0, 300) + "..." : file;
      return /[\x00-\x1f\x7f]/.test(bounded) ? JSON.stringify(bounded) : bounded;
    });
    const remaining = files.length - shown.length;
    throw new Error(
      "refusing to cut a hotpack from a dirty tree; commit or remove changes first:\n" +
      shown.map((file) => "  " + file).join("\n") +
      (remaining > 0 ? "\n  ... and " + remaining + " more" : ""),
    );
  }
  const flags = git(root, ["ls-files", "-v", "-z"]).split("\0").filter(Boolean);
  for (const entry of flags) {
    const flag = entry[0];
    if (flag === "S" || (flag >= "a" && flag <= "z")) {
      throw new Error("refusing to cut a hotpack: index flags hide changes in " + entry.slice(2));
    }
  }
}

function artifactPath(dir, filename) {
  if (typeof filename !== "string" || !filename ||
      filename !== path.basename(filename) ||
      filename !== path.posix.basename(filename) ||
      filename !== path.win32.basename(filename) ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]*\.tgz$/.test(filename)) {
    throw new Error("unsafe hotpack filename: " + String(filename));
  }
  const resolved = path.resolve(dir, filename);
  if (!inside(path.resolve(dir), resolved) || path.dirname(resolved) !== path.resolve(dir)) {
    throw new Error("hotpack filename escapes its directory: " + filename);
  }
  return checked(dir, filename);
}

function unsignedManifest(manifest) {
  const copy = { ...manifest };
  delete copy.manifestSha256;
  delete copy.signature;
  return copy;
}

function manifestDigest(manifest) {
  return sha(JSON.stringify(unsignedManifest(manifest)));
}

function tarString(buf) {
  const end = buf.indexOf(0);
  return buf.subarray(0, end === -1 ? buf.length : end).toString("utf8");
}

function tarNumber(buf) {
  if (buf.length && (buf[0] & 0x80)) throw new Error("unsupported tar numeric field");
  const s = tarString(buf).trim();
  if (!s) return 0;
  if (!/^[0-7]+$/.test(s)) throw new Error("invalid tar numeric field");
  const n = parseInt(s, 8);
  if (!Number.isSafeInteger(n)) throw new Error("invalid tar size");
  return n;
}

function parsePax(data) {
  const result = Object.create(null);
  let off = 0;
  while (off < data.length) {
    const space = data.indexOf(0x20, off);
    if (space < 0) throw new Error("invalid tar pax header");
    const lenText = data.subarray(off, space).toString("ascii");
    if (!/^\d+$/.test(lenText)) throw new Error("invalid tar pax length");
    const len = Number(lenText);
    if (len <= space - off + 1 || off + len > data.length) throw new Error("invalid tar pax length");
    const record = data.subarray(space + 1, off + len - 1).toString("utf8");
    const eq = record.indexOf("=");
    if (eq < 1) throw new Error("invalid tar pax record");
    result[record.slice(0, eq)] = record.slice(eq + 1);
    off += len;
  }
  return result;
}

// Read npm tarballs without extracting links or trusting archive paths.
function readArchive(data) {
  let tar;
  try {
    tar = zlib.gunzipSync(data, { maxOutputLength: 256 * 1024 * 1024 });
  } catch (e) {
    throw new Error("invalid hotpack tarball: " + e.message);
  }
  const files = new Map();
  let off = 0;
  let pax = null;
  let longName = null;
  let ended = false;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) { ended = true; break; }
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (sum !== tarNumber(h.subarray(148, 156))) throw new Error("invalid tar header checksum");
    const type = h[156] === 0 ? "0" : String.fromCharCode(h[156]);
    let size = tarNumber(h.subarray(124, 136));
    if (pax && pax.size !== undefined && type !== "x" && type !== "g" && type !== "L") {
      if (!/^\d+$/.test(pax.size)) throw new Error("invalid tar pax size");
      size = Number(pax.size);
    }
    const start = off + 512;
    if (!Number.isSafeInteger(size) || start + size > tar.length) throw new Error("truncated tar archive");
    const body = tar.subarray(start, start + size);
    off = start + Math.ceil(size / 512) * 512;

    if (type === "x") { pax = { ...(pax || {}), ...parsePax(body) }; continue; }
    if (type === "g") {
      const global = parsePax(body);
      for (const key of Object.keys(global)) {
        if (key === "path" || key === "linkpath" || key === "size") throw new Error("unsupported global tar pax header");
      }
      continue;
    }
    if (type === "L") { longName = tarString(body); continue; }
    if (type !== "0" && type !== "5") throw new Error("refusing link or special file in hotpack tarball (tar type " + type + ")");

    const prefix = tarString(h.subarray(257, 262)) === "ustar" ? tarString(h.subarray(345, 500)) : "";
    let name = tarString(h.subarray(0, 100));
    if (prefix) name = prefix + "/" + name;
    if (longName !== null) name = longName;
    if (pax) {
      if (pax.linkpath) throw new Error("refusing link in hotpack tarball");
      if (pax.path !== undefined) name = pax.path;
    }
    pax = null;
    longName = null;

    if (type === "5") name = name.replace(/\/$/, "");
    safeRel(name);
    if (type === "5" && name === "package") continue;
    if (!name.startsWith("package/")) throw new Error("unexpected path in hotpack tarball: " + name);
    const rel = safeRel(name.slice("package/".length));
    if (type === "5") continue;
    if (files.has(rel)) throw new Error("duplicate file in hotpack tarball: " + rel);
    files.set(rel, body);
  }
  if (!ended) throw new Error("truncated tar archive");
  for (const rel of files.keys()) {
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) {
      if (files.has(parts.slice(0, i).join("/"))) throw new Error("conflicting paths in hotpack tarball: " + rel);
    }
  }
  return files;
}

function archivePackage(data, expected) {
  const files = readArchive(data);
  if (!files.has("package.json")) throw new Error("hotpack tarball has no package.json");
  const pkg = parseJson(files.get("package.json"), "tarball package.json");
  if (pkg.name !== expected.name || pkg.version !== expected.version) {
    throw new Error("tarball package identity does not match manifest: expected " + expected.name + "@" + expected.version);
  }
  return files;
}

function fileHashes(files) {
  const out = {};
  for (const [rel, body] of [...files.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    out[rel] = sha(body);
  }
  return out;
}

function excludeLocal(root, paths) {
  let exclude;
  try {
    exclude = path.resolve(root, git(root, ["rev-parse", "--git-path", "info/exclude"]).trim());
  } catch {
    return;
  }
  let top;
  try { top = fs.realpathSync(git(root, ["rev-parse", "--show-toplevel"]).trim()); }
  catch { return; }
  const real = fs.realpathSync(root);
  const additions = [];
  for (const p of paths) {
    const abs = path.join(real, p);
    const rel = path.relative(top, abs).split(path.sep).join("/");
    if (!rel || rel.startsWith("../") || path.isAbsolute(rel)) continue;
    try {
      execFileSync("git", ["check-ignore", "-q", "--", abs], { cwd: root, env: cleanEnv(), stdio: "ignore" });
      continue;
    } catch (e) {
      if (e.status !== 1) continue;
    }
    additions.push("/" + rel);
  }
  if (!additions.length) return;
  const st = lstat(exclude);
  if (st && (st.isSymbolicLink() || !st.isFile())) throw new Error("refusing unsafe git exclude file");
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  const existing = st ? fs.readFileSync(exclude, "utf8") : "";
  const missing = additions.filter((a) => !existing.split("\n").includes(a));
  if (missing.length) {
    fs.appendFileSync(exclude, (existing && !existing.endsWith("\n") ? "\n" : "") + missing.join("\n") + "\n");
  }
}

function cut(opts = {}) {
  const start = checkRoot(opts.dir || process.cwd());
  const root = fs.realpathSync(git(start, ["rev-parse", "--show-toplevel"]).trim());
  assertClean(root);
  const commit = git(root, ["rev-parse", "--verify", "HEAD^{commit}"]).trim();
  let ref;
  try { ref = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).trim(); }
  catch { ref = "HEAD"; }
  if (opts.ref) {
    const requested = git(root, ["rev-parse", "--verify", "--end-of-options", opts.ref + "^{commit}"]).trim();
    if (requested !== commit) throw new Error("--ref must resolve to the checked-out HEAD commit");
    ref = opts.ref;
  }

  const rootPkg = parseJson(readRegular(checked(root, "package.json")), "package.json");
  if (rootPkg.name !== "0xray") throw new Error("cut a hotpack from the 0xray source repository");

  const defaultOut = path.join(root, ".xray", "state", "hotpacks", commit);
  const out = path.resolve(opts.out || defaultOut);
  if (out === root) throw new Error("hotpack output must not be the source repository root");

  // Resolve existing ancestors to detect an output path that enters the source through a symlink.
  let ancestor = out;
  const missing = [];
  while (!lstat(ancestor)) {
    missing.unshift(path.basename(ancestor));
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  const realOut = path.join(fs.realpathSync(ancestor), ...missing);
  if (realOut === root) throw new Error("hotpack output must not be the source repository root");
  if (inside(root, realOut)) {
    const rel = path.relative(root, realOut).split(path.sep).join("/");
    checked(root, rel, "dir");
    if (!opts.out) excludeLocal(root, [path.relative(root, defaultOut).split(path.sep).join("/") + "/"]);
    try {
      execFileSync("git", ["check-ignore", "-q", "--", path.join(realOut, MANIFEST)], { cwd: root, env: cleanEnv(), stdio: "ignore" });
    } catch {
      throw new Error("hotpack output inside the source repository must be gitignored; use --out outside the repository");
    }
  }
  checkRoot(out, true);
  const manifestFile = checked(out, MANIFEST);

  let signingKey = null;
  if (opts.signKey) {
    signingKey = crypto.createPrivateKey(readRegular(path.resolve(opts.signKey), "signing key"));
    if (signingKey.asymmetricKeyType !== "ed25519") throw new Error("--sign-key must be an Ed25519 private key");
  }

  const sources = [{ dir: root, name: "0xray" }];
  if (opts.withGrokBot) sources.push({ dir: checked(root, "grok-bot", "dir"), name: "@0xray/grok-bot" });

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-cut-"));
  try {
    if (rootPkg.scripts && typeof rootPkg.scripts.build === "string") {
      run("npm", ["run", "build"], root, true);
    }
    const packages = [];
    for (const source of sources) {
      const pkg = parseJson(readRegular(checked(source.dir, "package.json")), source.name + " package.json");
      if (pkg.name !== source.name || !VERSION.test(pkg.version || "")) {
        throw new Error("unexpected package identity in " + source.dir);
      }
      const dest = fs.mkdtempSync(path.join(temp, "pack-"));
      run("npm", ["pack", "--pack-destination", dest], source.dir, false);
      const packed = fs.readdirSync(dest);
      if (packed.length !== 1) throw new Error("npm pack did not produce exactly one tarball for " + source.name);
      const filename = packed[0];
      const data = readRegular(artifactPath(dest, filename));
      archivePackage(data, pkg);
      packages.push({ name: pkg.name, version: pkg.version, filename, sha256: sha(data), bytes: data.length });
      fs.renameSync(path.join(dest, filename), path.join(temp, filename));
    }

    assertClean(root);
    if (git(root, ["rev-parse", "--verify", "HEAD^{commit}"]).trim() !== commit) {
      throw new Error("source commit changed while cutting the hotpack");
    }

    const manifest = {
      kind: "hotpack",
      schema: 1,
      commit,
      ref,
      cutAt: new Date().toISOString(),
      packages,
    };
    manifest.manifestSha256 = manifestDigest(manifest);
    if (signingKey) {
      manifest.signature = {
        algorithm: "ed25519",
        value: crypto.sign(null, Buffer.from(manifest.manifestSha256), signingKey).toString("base64"),
      };
    }

    for (const p of packages) artifactPath(out, p.filename);
    // Remove the previous manifest first so an interrupted recut cannot pair old metadata with new artifacts.
    if (lstat(manifestFile)) fs.unlinkSync(checked(out, MANIFEST));
    for (const p of packages) {
      atomicWrite(artifactPath(out, p.filename), readRegular(path.join(temp, p.filename)));
    }
    writeJson(checked(out, MANIFEST), manifest);
    return { ok: true, out, manifestPath: manifestFile, manifest };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function verifyHotpack(input, opts = {}) {
  if (!input) throw new Error("wear needs a hotpack tarball, directory, or hotpack-manifest.json");
  const abs = path.resolve(input);
  const st = lstat(abs);
  if (!st) throw new Error("hotpack input not found: " + abs);
  if (st.isSymbolicLink()) throw new Error("refusing symlink hotpack input: " + abs);

  let dir;
  let manifestFile;
  let selected = null;
  if (st.isDirectory()) {
    dir = abs;
    manifestFile = path.join(dir, MANIFEST);
  } else if (path.basename(abs) === MANIFEST) {
    dir = path.dirname(abs);
    manifestFile = abs;
  } else {
    dir = path.dirname(abs);
    selected = path.basename(abs);
    manifestFile = path.join(dir, MANIFEST);
  }
  if (opts.manifest) {
    manifestFile = path.resolve(opts.manifest);
    dir = path.dirname(manifestFile);
  }
  checkRoot(dir);
  if (!lstat(manifestFile)) throw new Error("missing hotpack manifest: " + manifestFile);
  const manifest = parseJson(readRegular(manifestFile, "hotpack manifest"), manifestFile);
  if (manifest.kind !== "hotpack" || manifest.schema !== 1) throw new Error("invalid hotpack manifest kind or schema");
  if (typeof manifest.commit !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(manifest.commit)) {
    throw new Error("invalid hotpack manifest commit");
  }
  if (typeof manifest.ref !== "string" || !manifest.ref || typeof manifest.cutAt !== "string" || Number.isNaN(Date.parse(manifest.cutAt))) {
    throw new Error("invalid hotpack manifest metadata");
  }
  if (!Array.isArray(manifest.packages) || manifest.packages.length === 0) throw new Error("hotpack manifest has no packages");

  const names = new Set();
  const filenames = new Set();
  for (const p of manifest.packages) {
    if (!p || typeof p !== "object" || !Object.prototype.hasOwnProperty.call(PACKAGES, p.name)) {
      throw new Error("unsupported package in hotpack manifest");
    }
    if (typeof p.version !== "string" || !VERSION.test(p.version)) throw new Error("invalid package version in hotpack manifest");
    artifactPath(dir, p.filename);
    if (typeof p.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(p.sha256) || !Number.isSafeInteger(p.bytes) || p.bytes < 0) {
      throw new Error("invalid package hash or size in hotpack manifest");
    }
    if (names.has(p.name) || filenames.has(p.filename)) throw new Error("duplicate package in hotpack manifest");
    names.add(p.name);
    filenames.add(p.filename);
  }
  if (!names.has("0xray")) throw new Error("hotpack manifest must contain 0xray");
  if (manifest.manifestSha256 !== manifestDigest(manifest)) throw new Error("hotpack manifest SHA-256 mismatch");

  if (opts.publicKey) {
    if (!manifest.signature || manifest.signature.algorithm !== "ed25519" || typeof manifest.signature.value !== "string") {
      throw new Error("hotpack manifest is not signed");
    }
    const key = crypto.createPublicKey(readRegular(path.resolve(opts.publicKey), "public key"));
    if (key.asymmetricKeyType !== "ed25519" ||
        !crypto.verify(null, Buffer.from(manifest.manifestSha256), key, Buffer.from(manifest.signature.value, "base64"))) {
      throw new Error("hotpack manifest signature verification failed");
    }
  } else if (manifest.signature) {
    throw new Error("signed hotpack manifest requires --public-key");
  }

  if (selected !== null) {
    if (!filenames.has(selected)) throw new Error("tarball is not listed in hotpack manifest: " + selected);
    const expected = artifactPath(dir, selected);
    if (fs.realpathSync(abs) !== fs.realpathSync(expected)) {
      throw new Error("selected tarball is outside the manifest directory");
    }
  }

  const packages = manifest.packages.map((p) => {
    const file = artifactPath(dir, p.filename);
    const data = readRegular(file, "hotpack tarball " + p.filename);
    if (sha(data) !== p.sha256 || data.length !== p.bytes) {
      throw new Error("SHA-256 mismatch for hotpack tarball: " + p.filename);
    }
    const files = archivePackage(data, p);
    return { ...p, data, files };
  });
  return { manifest, packages, dir };
}

function preflightTarget(target) {
  checkRoot(target);
  for (const rel of ["package.json", "package-lock.json", "npm-shrinkwrap.json", STATE, GRADUATED]) checked(target, rel);
  for (const rel of [".xray", ".xray/state", "node_modules", "node_modules/@0xray", ARTIFACTS, PACKAGES["0xray"], PACKAGES["@0xray/grok-bot"]]) {
    checked(target, rel, "dir");
  }
  const pkgFile = checked(target, "package.json");
  if (lstat(pkgFile)) {
    const pkg = parseJson(readRegular(pkgFile), pkgFile);
    if (pkg.name === "0xray") throw new Error("refusing to install a hotpack into the 0xray factory checkout; choose a consumer repo or seat");
  }
}

function verifyInstalled(target, packages) {
  for (const p of packages) {
    if (!p || !Object.prototype.hasOwnProperty.call(PACKAGES, p.name)) throw new Error("invalid package in hotpack state");
    const base = checked(target, PACKAGES[p.name], "dir");
    if (!lstat(base)) throw new Error("installed package missing: " + p.name);
    const pkg = parseJson(readRegular(checked(target, PACKAGES[p.name] + "/package.json")), p.name);
    if (pkg.name !== p.name || pkg.version !== p.version) throw new Error("installed package version mismatch: " + p.name);
    if (!p.files || typeof p.files !== "object" || Array.isArray(p.files) || !Object.keys(p.files).length) {
      throw new Error("missing installed file hashes for " + p.name);
    }
    for (const [rel, hash] of Object.entries(p.files)) {
      const file = checked(target, PACKAGES[p.name] + "/" + safeRel(rel));
      if (sha(readRegular(file, "installed file " + p.name + "/" + rel)) !== hash) {
        throw new Error("installed file integrity mismatch: " + p.name + "/" + rel);
      }
    }
  }
}

function status(opts = {}) {
  const target = path.resolve(opts.dir || process.cwd());
  try {
    checkRoot(target);
    const stateFile = checked(target, STATE);
    const gradFile = checked(target, GRADUATED);
    if (lstat(stateFile)) {
      const state = parseJson(readRegular(stateFile), STATE);
      if (state.kind !== "hotpack" || !Array.isArray(state.packages) || !state.packages.length) {
        throw new Error("invalid " + STATE);
      }
      try {
        for (const p of state.packages) {
          const tarball = checked(target, p.tarball);
          const data = readRegular(tarball, "worn hotpack tarball");
          if (sha(data) !== p.sha256 || data.length !== p.bytes) throw new Error("SHA-256 mismatch for worn tarball: " + p.tarball);
        }
        const core = state.packages.find((p) => p.name === "0xray");
        if (!core || core.sha256 !== state.sha256 || core.tarball !== state.tarball) throw new Error("inconsistent " + STATE);
        verifyInstalled(target, state.packages);
      } catch (e) {
        return { ok: false, kind: "hotpack", target, commit: state.commit, sha256: state.sha256, seat: state.seat, integrity: "failed", error: e.message };
      }
      return {
        ok: true, kind: "hotpack", target, commit: state.commit, ref: state.ref,
        sha256: state.sha256, wornAt: state.wornAt, seat: state.seat, tarball: state.tarball,
        integrity: "verified",
        packages: state.packages.map(({ name, version, sha256 }) => ({ name, version, sha256 })),
      };
    }
    if (lstat(gradFile)) {
      const state = parseJson(readRegular(gradFile), GRADUATED);
      if (state.kind !== "graduated" || !Array.isArray(state.packages) || !state.packages.length) throw new Error("invalid " + GRADUATED);
      try {
        verifyInstalled(target, state.packages);
      } catch (e) {
        return { ok: false, kind: "graduated", target, integrity: "failed", error: e.message };
      }
      return {
        ok: true, kind: "graduated", target, registry: state.registry, graduatedAt: state.graduatedAt,
        integrity: "verified",
        packages: state.packages.map(({ name, version, sha256 }) => ({ name, version, sha256 })),
      };
    }
    return { ok: true, kind: "none", target, integrity: "not-applicable" };
  } catch (e) {
    return { ok: false, kind: "invalid", target, integrity: "failed", error: e.message };
  }
}

function formatStatus(s) {
  const mark = s.ok ? "hotpack" : "hotpack FAIL";
  if (s.kind === "hotpack") {
    return mark + ": wearing hotpack commit " + s.commit + " sha256 " + s.sha256 +
      (s.seat ? " (seat " + s.seat + ")" : "") + "; integrity " + s.integrity + (s.error ? ": " + s.error : "");
  }
  if (s.kind === "graduated") {
    const versions = (s.packages || []).map((p) => p.name + "@" + p.version).join(", ");
    return mark + ": graduated to npm registry release" + (versions ? " " + versions : "") +
      "; integrity " + s.integrity + (s.error ? ": " + s.error : "");
  }
  if (s.kind === "none") return "hotpack: none (no hotpack or graduation recorded)";
  return mark + ": " + (s.error || "invalid state");
}

function removePath(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function entryStat(p) {
  try { return fs.lstatSync(p, { bigint: true }); }
  catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  }
}

function entryType(st) {
  if (st.isSymbolicLink()) return "symlink";
  if (st.isDirectory()) return "dir";
  if (st.isFile()) return "file";
  return "special";
}

function ensureWritableDir(dir) {
  const st = fs.lstatSync(dir);
  if (st.isDirectory() && (st.mode & 0o700) !== 0o700) {
    fs.chmodSync(dir, (st.mode & 0o7777) | 0o700);
  }
}

function removeTree(p) {
  const st = entryStat(p);
  if (!st) return;
  if (st.isDirectory()) {
    ensureWritableDir(p);
    for (const name of fs.readdirSync(p)) removeTree(path.join(p, name));
    fs.rmdirSync(p);
  } else {
    fs.unlinkSync(p);
  }
}

function equalFiles(a, b) {
  const sa = entryStat(a);
  const sb = entryStat(b);
  if (!sa || !sb || !sa.isFile() || !sb.isFile() || sa.size !== sb.size) return false;
  const fa = fs.openSync(a, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  let fb;
  try {
    fb = fs.openSync(b, "r");
    const ba = Buffer.allocUnsafe(64 * 1024);
    const bb = Buffer.allocUnsafe(64 * 1024);
    let pos = 0;
    while (true) {
      const na = fs.readSync(fa, ba, 0, ba.length, pos);
      const nb = fs.readSync(fb, bb, 0, bb.length, pos);
      if (na !== nb) return false;
      if (na === 0) return true;
      if (!ba.subarray(0, na).equals(bb.subarray(0, nb))) return false;
      pos += na;
    }
  } finally {
    fs.closeSync(fa);
    if (fb !== undefined) fs.closeSync(fb);
  }
}

// Resolve existing ancestors without requiring the final path to exist.
function canonicalPath(p) {
  const abs = path.resolve(p);
  const missing = [];
  let cur = abs;
  while (true) {
    try {
      return path.join(fs.realpathSync(cur), ...missing.reverse());
    } catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw e;
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      missing.push(path.basename(cur));
      cur = parent;
    }
  }
}

function grokTrustFile() {
  const home = process.env.HOME || process.env.USERPROFILE;
  return path.join(home ? path.resolve(home) : os.homedir(), ".grok", "trusted_folders.toml");
}

function restoreExternal(entry) {
  const file = entry.file;
  const now = entryStat(file);
  let same = false;
  if (!entry.exists) {
    same = !now;
  } else if (now && entry.type === "file" && now.isFile()) {
    try {
      same = Number(now.mode & 0o7777n) === entry.mode && equalFiles(file, entry.dest);
    } catch {
      same = false;
    }
  } else if (now && entry.type === "symlink" && now.isSymbolicLink()) {
    same = fs.readlinkSync(file) === entry.link;
  }

  if (!same) {
    if (!entry.exists) {
      removeTree(file);
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = path.join(path.dirname(file), "." + path.basename(file) + "." + crypto.randomBytes(8).toString("hex") + ".tmp");
      try {
        if (entry.type === "symlink") {
          fs.symlinkSync(entry.link, tmp);
        } else {
          const fd = fs.openSync(tmp, "wx", 0o600);
          try {
            fs.writeFileSync(fd, fs.readFileSync(entry.dest));
            fs.fchmodSync(fd, entry.mode);
            fs.fsyncSync(fd);
          } finally {
            fs.closeSync(fd);
          }
        }
        if (now && now.isDirectory()) removeTree(file);
        fs.renameSync(tmp, file);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  }
  for (const dir of entry.missingDirs) {
    try { fs.rmdirSync(dir); }
    catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ENOTEMPTY" && e.code !== "EEXIST") throw e;
    }
  }
}

function transaction(target, fn, createdRoots = []) {
  preflightTarget(target);
  const lockRel = path.join(".xray", "state", "hotpack.lock");
  const lock = checked(target, ".xray/state/hotpack.lock");
  if (lstat(lock)) throw new Error("another hotpack operation holds " + lock);

  const createdState = [".xray", path.join(".xray", "state")].filter((rel) => !lstat(path.join(target, rel)));
  fs.mkdirSync(checked(target, ".xray/state", "dir"), { recursive: true });
  let fd;
  try { fd = fs.openSync(lock, "wx", 0o600); }
  catch (e) {
    for (const rel of [...createdState].reverse()) {
      try { fs.rmdirSync(path.join(target, rel)); } catch { /* another operation may own it */ }
    }
    if (e.code === "EEXIST") throw new Error("another hotpack operation holds " + lock);
    throw e;
  }

  let backup = null;
  let backupRel = null;
  let restored = true;
  let failed = false;
  let snapshotComplete = false;
  const snapshot = new Map();
  const external = [];
  let counter = 0;
  const previousDefer = process.env[DEFER_TRUST];

  const skipped = (rel) => rel === lockRel ||
    (backupRel !== null && (rel === backupRel || rel.startsWith(backupRel + path.sep)));

  function capture(rel) {
    if (skipped(rel)) return;
    const src = rel ? path.join(target, rel) : target;
    const st = entryStat(src);
    if (!st) throw new Error("path disappeared while taking hotpack snapshot: " + src);
    const type = entryType(st);
    const entry = {
      type,
      mode: Number(st.mode & 0o7777n),
      dev: st.dev,
      ino: st.ino,
      size: st.size,
      mtimeNs: st.mtimeNs,
      ctimeNs: st.ctimeNs,
      atime: Number(st.atimeMs) / 1000,
      mtime: Number(st.mtimeMs) / 1000,
    };
    if (type === "file") {
      entry.dest = path.join(backup, String(counter++));
      fs.copyFileSync(src, entry.dest, fs.constants.COPYFILE_FICLONE);
    } else if (type === "symlink") {
      entry.link = fs.readlinkSync(src);
    }
    snapshot.set(rel, entry);
    if (type === "dir") {
      for (const name of fs.readdirSync(src)) capture(rel ? path.join(rel, name) : name);
    }
  }

  function captureExternal(file, follow = true) {
    const abs = path.resolve(file);
    const realTarget = fs.realpathSync(target);
    const canonical = path.join(canonicalPath(path.dirname(abs)), path.basename(abs));
    const st = entryStat(abs);

    // Save the content behind an existing trust-file symlink as well as the link.
    if (follow && st && st.isSymbolicLink()) {
      let resolved;
      try { resolved = fs.realpathSync(abs); }
      catch (e) {
        if (e.code !== "ENOENT") throw e;
        resolved = path.resolve(path.dirname(abs), fs.readlinkSync(abs));
      }
      captureExternal(resolved, false);
    }

    if (inside(realTarget, canonical)) return;
    if (external.some((e) => e.canonical === canonical)) return;
    const entry = { file: abs, canonical, exists: Boolean(st), missingDirs: [] };
    if (st) {
      entry.type = entryType(st);
      entry.mode = Number(st.mode & 0o7777n);
      if (entry.type === "file") {
        entry.dest = path.join(backup, String(counter++));
        fs.copyFileSync(abs, entry.dest, fs.constants.COPYFILE_FICLONE);
      } else if (entry.type === "symlink") {
        entry.link = fs.readlinkSync(abs);
      } else {
        throw new Error("expected a regular file: " + abs);
      }
    }
    for (let dir = path.dirname(abs); !entryStat(dir); dir = path.dirname(dir)) {
      entry.missingDirs.push(dir);
      if (path.dirname(dir) === dir) break;
    }
    external.push(entry);
  }

  function restoreTree() {
    const children = new Map();
    for (const rel of snapshot.keys()) {
      if (!rel) continue;
      const parentName = path.dirname(rel);
      const parent = parentName === "." ? "" : parentName;
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(rel);
    }
    const holdsTransaction = (rel) => rel === ".xray" || rel === path.join(".xray", "state");

    function clearNew(rel) {
      if (skipped(rel)) return;
      const abs = path.join(target, rel);
      const st = entryStat(abs);
      if (!st) return;
      if (holdsTransaction(rel) && st.isDirectory()) {
        ensureWritableDir(abs);
        for (const name of fs.readdirSync(abs)) clearNew(path.join(rel, name));
        return;
      }
      removeTree(abs);
    }

    function restoreDir(rel) {
      const abs = rel ? path.join(target, rel) : target;
      const before = snapshot.get(rel);
      let st = entryStat(abs);
      if (st && !st.isDirectory()) {
        removeTree(abs);
        st = null;
      }
      if (!st) fs.mkdirSync(abs);
      ensureWritableDir(abs);

      for (const name of fs.readdirSync(abs)) {
        const child = rel ? path.join(rel, name) : name;
        if (!skipped(child) && !snapshot.has(child)) clearNew(child);
      }

      for (const child of children.get(rel) || []) {
        const entry = snapshot.get(child);
        const dest = path.join(target, child);
        const now = entryStat(dest);
        if (entry.type === "dir") {
          restoreDir(child);
          continue;
        }
        if (entry.type === "special") {
          if (now && entryType(now) === "special" && now.dev === entry.dev && now.ino === entry.ino) continue;
          throw new Error("cannot restore special file: " + dest);
        }
        if (entry.type === "symlink") {
          if (now && now.isSymbolicLink() && fs.readlinkSync(dest) === entry.link) continue;
          removeTree(dest);
          fs.symlinkSync(entry.link, dest);
          continue;
        }

        let unchanged = false;
        if (now && now.isFile()) {
          if (now.dev === entry.dev && now.ino === entry.ino && now.size === entry.size &&
              now.mtimeNs === entry.mtimeNs && now.ctimeNs === entry.ctimeNs) {
            unchanged = true;
          } else {
            try { unchanged = equalFiles(dest, entry.dest); }
            catch { unchanged = false; }
          }
        }
        if (unchanged) {
          if (Number(now.mode & 0o7777n) !== entry.mode) fs.chmodSync(dest, entry.mode);
          continue;
        }
        removeTree(dest);
        fs.copyFileSync(entry.dest, dest, fs.constants.COPYFILE_FICLONE);
        fs.chmodSync(dest, entry.mode);
        fs.utimesSync(dest, entry.atime, entry.mtime);
      }
      if (before) {
        const current = fs.lstatSync(abs);
        if ((current.mode & 0o7777) !== before.mode) fs.chmodSync(abs, before.mode);
      }
    }
    restoreDir("");
  }

  let result;
  let failure;
  try {
    try {
      backup = fs.mkdtempSync(path.join(target, ".xray", "state", ".hotpack-transaction-"));
      backupRel = path.relative(target, backup);
      capture("");
      for (const rel of createdState) snapshot.delete(rel);
      snapshotComplete = true;

      let exclude = null;
      try {
        exclude = path.resolve(target, git(target, ["rev-parse", "--git-path", "info/exclude"]).trim());
      } catch { /* not a git checkout */ }
      if (exclude) captureExternal(exclude);
      captureExternal(grokTrustFile());

      const queue = path.join(backup, "deferred-trust.jsonl");
      fs.writeFileSync(queue, "", { flag: "wx", mode: 0o600 });
      process.env[DEFER_TRUST] = queue;

      excludeLocal(target, [STATE, GRADUATED, ARTIFACTS + "/", ".xray/state/hotpack.lock", ".xray/state/.hotpack-transaction-*"]);
      result = fn();

      // Grant machine-wide trust only after installation, wear, and doctor all succeed.
      const requests = fs.readFileSync(queue, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
      for (const request of requests) {
        const trustFile = path.join(request.home, ".grok", "trusted_folders.toml");
        captureExternal(trustFile);
        commitDeferredTrust(request);
      }
    } catch (e) {
      failed = true;
      failure = e;
      try {
        const errors = [];
        if (snapshotComplete) {
          try { restoreTree(); } catch (err) { errors.push(err); }
        }
        for (const entry of [...external].reverse()) {
          try { restoreExternal(entry); } catch (err) { errors.push(err); }
        }
        if (errors.length) throw new Error(errors.map((err) => err.message || String(err)).join("; "));
      } catch (restoreError) {
        restored = false;
        failure = new Error((e && e.message ? e.message : String(e)) + "; rollback failed, backup kept at " + backup + ": " + restoreError.message);
        failure.rollbackFailed = true;
      }
    }
  } finally {
    if (previousDefer === undefined) delete process.env[DEFER_TRUST];
    else process.env[DEFER_TRUST] = previousDefer;

    if (backup && restored) removeTree(backup);
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });

    if (failed && restored) {
      for (const rel of [...createdState].reverse()) {
        const dir = path.join(target, rel);
        try { fs.rmdirSync(dir); }
        catch (e) { if (e.code !== "ENOENT") throw e; }
      }
      for (const dir of createdRoots) {
        try { fs.rmdirSync(dir); }
        catch (e) { if (e.code !== "ENOENT") throw e; }
      }
      const root = snapshot.get("");
      if (root && lstat(target)) {
        const current = fs.lstatSync(target);
        if ((current.mode & 0o7777) !== root.mode) fs.chmodSync(target, root.mode);
      }
    }
  }
  if (failed) throw failure;
  return result;
}

function commitDeferredTrust(request) {
  const modulePath = checked(path.resolve(request.packageRoot), "bridge-mcp-wiring.cjs");
  const code = [
    'const [mod, target, home] = process.argv.slice(1);',
    'require(mod).trustGrokFolder(target, { ...process.env, HOME: home, USERPROFILE: home });',
  ].join("\n");
  const env = cleanEnv();
  delete env[DEFER_TRUST];
  try {
    execFileSync(process.execPath, ["-e", code, modulePath, request.targetDir, request.home], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    const detail = [e.stdout, e.stderr].filter(Boolean).map(String).join("\n").trim();
    throw new Error("could not write Grok folder trust: " + (detail || e.message));
  }
}

function installPackages(target, specs, registry) {
  // Force npm to replace packages even when the incoming version is identical.
  for (const spec of specs) removePath(checked(target, PACKAGES[spec.name], "dir"));
  const pkgFile = checked(target, "package.json");
  if (!lstat(pkgFile)) writeJson(pkgFile, { name: "hotpack-seat", version: "0.0.0", private: true });
  const args = ["install", ...specs.map((s) => s.spec), "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund"];
  if (registry) args.push("--registry", registry);
  run("npm", args, target, false);
}

function wearInstalled(target, seat) {
  const installed = checked(target, PACKAGES["0xray"], "dir");
  const wearScript = checked(installed, "scripts/node/wear-cursor-hooks.cjs");
  if (!lstat(wearScript)) throw new Error("installed 0xray package has no wear engine");
  run(process.execPath, [wearScript, target], target, true, seat ? { XRAY_WEAR_SEAT: seat } : undefined);
}

function runDoctor(target) {
  const installed = checked(target, PACKAGES["0xray"], "dir");
  const cli = checked(installed, "dist/cli/index.js");
  if (!lstat(cli)) throw new Error("installed 0xray package has no doctor CLI");
  run(process.execPath, [cli, "doctor"], target, true);
  const s = status({ dir: target });
  if (!s.ok) throw new Error(formatStatus(s));
  return s;
}

function recorded(p, files, tarball) {
  const out = {
    name: p.name,
    version: p.version,
    sha256: p.sha256,
    bytes: p.bytes,
    files: fileHashes(files),
  };
  if (tarball) out.tarball = tarball;
  return out;
}

function wear(input, opts = {}) {
  // Verify every artifact before creating or changing the target.
  const verified = verifyHotpack(input, opts);
  const target = path.resolve(opts.dir || process.cwd());
  if (lstat(target)) preflightTarget(target);
  const seat = opts.seat || process.env.XRAY_SEAT || path.basename(target);
  if (typeof seat !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(seat)) {
    throw new Error("invalid seat name; pass --seat <name>");
  }
  if (lstat(path.join(target, STATE))) {
    const previous = parseJson(readRegular(checked(target, STATE)), STATE);
    if (Array.isArray(previous.packages)) {
      for (const p of previous.packages) {
        if (!verified.packages.some((next) => next.name === p.name)) {
          throw new Error("current hotpack includes " + p.name + "; cut the next hotpack with --with-grok-bot or graduate first");
        }
      }
    }
  }
  preflightHotpackCursor(target, verified.packages);

  const createdRoots = [];
  for (let dir = target; !lstat(dir); dir = path.dirname(dir)) {
    createdRoots.push(dir);
    if (path.dirname(dir) === dir) break;
  }
  checkRoot(target, true);

  try {
  return transaction(target, () => {
    removePath(checked(target, ARTIFACTS, "dir"));
    fs.mkdirSync(checked(target, ARTIFACTS, "dir"), { recursive: true });
    for (const p of verified.packages) {
      atomicWrite(artifactPath(path.join(target, ARTIFACTS), p.filename), p.data);
    }
    writeJson(checked(target, ARTIFACTS + "/" + MANIFEST), verified.manifest);
    installPackages(target, verified.packages.map((p) => ({
      name: p.name,
      spec: path.join(target, ARTIFACTS, p.filename),
    })));

    const packages = verified.packages.map((p) => recorded(p, p.files, ARTIFACTS + "/" + p.filename));
    verifyInstalled(target, packages);
    wearInstalled(target, seat);
    verifyInstalled(target, packages);

    const core = packages.find((p) => p.name === "0xray");
    const state = {
      kind: "hotpack",
      commit: verified.manifest.commit,
      ref: verified.manifest.ref,
      sha256: core.sha256,
      wornAt: new Date().toISOString(),
      seat,
      tarball: core.tarball,
      packages,
    };
    writeJson(checked(target, STATE), state);
    fs.rmSync(checked(target, GRADUATED), { force: true });
    return runDoctor(target);
  }, createdRoots);
  } catch (e) {
    // The transaction may fail before acquiring its lock.
    if (!e || !e.rollbackFailed) {
      for (const dir of createdRoots) {
        try { fs.rmdirSync(dir); } catch { /* keep non-empty or already removed directories */ }
      }
    }
    throw e;
  }
}

function preflightHotpackCursor(target, packages) {
  const hooksPath = path.join(target, ".cursor", "hooks.json");
  const dir = entryStat(path.join(target, ".cursor"));
  const hooks = entryStat(hooksPath);
  if (!dir || !dir.isDirectory() || !hooks || !hooks.isFile()) return;
  const core = packages.find((p) => p.name === "0xray");
  const source = core && core.files.get("scripts/node/cursor-legacy-hooks.cjs");
  if (!source) return;

  // Use the verified incoming package's shared parser. The standalone grok-bot
  // package ships only hotpack.cjs, so it cannot rely on an adjacent helper.
  const Module = require("module");
  const filename = path.join(__dirname, "cursor-legacy-hooks.cjs");
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(__dirname);
  mod._compile(source.toString("utf8"), filename);
  const legacy = mod.exports;

  let parsed;
  try {
    parsed = JSON.parse(legacy.stripJsonComments(fs.readFileSync(hooksPath, "utf8")));
  } catch {
    return; // The installed wear engine reports malformed files.
  }
  // Refuse here only what every wear path refuses. The full transaction restores
  // the target if a path-specific check fails later.
  legacy.assertNoModifiedLegacyCursorHooks(parsed, hooksPath, true);
}

function normalizeRegistry(value) {
  let u;
  try { u = new URL(value || DEFAULT_REGISTRY); }
  catch { throw new Error("invalid npm registry URL"); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if ((u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) || u.username || u.password || u.search || u.hash) {
    throw new Error("npm registry must be an HTTPS URL (HTTP is allowed only on loopback)");
  }
  return u.href.endsWith("/") ? u.href : u.href + "/";
}

function requestedVersion(value) {
  const v = value || "latest";
  if (!VERSION.test(v) && !/^[A-Za-z][A-Za-z0-9._-]*$/.test(v)) {
    throw new Error("graduate requires a published version or dist-tag: " + v);
  }
  return v;
}

function verifyRegistryIntegrity(data, integrity) {
  if (typeof integrity !== "string" || !integrity) throw new Error("registry package has no integrity metadata");
  const entries = integrity.split(/\s+/).filter(Boolean);
  for (const alg of ["sha512", "sha256"]) {
    const matching = entries.filter((e) => e.startsWith(alg + "-"));
    if (!matching.length) continue;
    const actual = crypto.createHash(alg).update(data).digest("base64");
    if (!matching.some((e) => e === alg + "-" + actual)) throw new Error("registry tarball integrity mismatch");
    return;
  }
  throw new Error("registry package has no supported integrity metadata");
}

function compareVersions(a, b) {
  function parts(v) {
    const [withoutBuild] = v.split("+");
    const dash = withoutBuild.indexOf("-");
    const core = (dash === -1 ? withoutBuild : withoutBuild.slice(0, dash)).split(".");
    const pre = dash === -1 ? null : withoutBuild.slice(dash + 1).split(".");
    return { core, pre };
  }
  function numeric(x, y) {
    const a = BigInt(x), b = BigInt(y);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) {
    const c = numeric(x.core[i], y.core[i]);
    if (c) return c;
  }
  if (!x.pre || !y.pre) return x.pre ? -1 : y.pre ? 1 : 0;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) {
      const c = numeric(p, q);
      if (c) return c;
      continue;
    }
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

function registryTarball(meta, name) {
  const value = meta.dist && meta.dist.tarball;
  let u;
  try {
    if (typeof value !== "string" || !value) throw new Error("missing");
    u = new URL(value);
  } catch {
    throw new Error("registry package has no valid tarball URL: " + name);
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if ((u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) || u.username || u.password) {
    throw new Error("registry tarball URL must be HTTPS (HTTP is allowed only on loopback): " + name);
  }
  return value;
}

function graduationCheck(previous, release, opts) {
  const c = compareVersions(release.version, previous.version);
  const comparison = c > 0 ? "newer" : c < 0 ? "older" : "same";
  const hashChanged = release.sha256 !== previous.sha256;
  const required = previous.name === "0xray"
    ? ["scripts/node/hotpack.cjs", "scripts/node/wear-cursor-hooks.cjs", "dist/cli/index.js"]
    : ["lib/hotpack.cjs", "lib/hotpack-cli.cjs"];
  const missing = required.filter((file) =>
    Object.prototype.hasOwnProperty.call(previous.files, file) && !release.files.has(file));
  if (previous.name === "0xray") {
    for (const file of ["scripts/node/wear-cursor-hooks.cjs", "dist/cli/index.js"]) {
      if (!release.files.has(file) && !missing.includes(file)) missing.push(file);
    }
  }
  const compatible = missing.length === 0;
  const versionAllowed = c > 0 || opts.allowDowngrade === true || (c === 0 && opts.allowSameVersion === true);
  // An explicit downgrade may return to a release that predates hotpack support.
  // The wear engine and doctor CLI are always required to complete graduation.
  const compatibilityAllowed = missing.every((file) =>
    !(previous.name === "0xray" && (file === "scripts/node/wear-cursor-hooks.cjs" || file === "dist/cli/index.js")) &&
    (opts.allowDowngrade === true || (c === 0 && opts.allowSameVersion === true)));
  const diagnostics = [];
  if (c <= 0) {
    diagnostics.push(
      previous.name + ": graduating to " + release.version + " (<= " + previous.version +
      ") would silently downgrade a post-" + previous.version + " hotpack to an older published build" +
      (c === 0 ? (hashChanged ? " (same version, different SHA-256)" : " (same version, identical SHA-256)") : "") +
      "; worn sha256 " + previous.sha256 + ", registry sha256 " + release.sha256 +
      ". Choose a higher version or pass " + (c === 0 ? "--allow-downgrade or --allow-same-version" : "--allow-downgrade") + " to proceed intentionally"
    );
  }
  if (!compatible) {
    diagnostics.push(previous.name + "@" + release.version + " is incompatible with the worn hotpack; missing " + missing.join(", "));
  }
  const ok = versionAllowed && compatibilityAllowed;
  return {
    name: release.name,
    version: release.version,
    tarball: release.tarball,
    integrity: release.integrity,
    sha256: release.sha256,
    previousVersion: previous.version,
    previousSha256: previous.sha256,
    comparison,
    hashChanged,
    compatible,
    ok,
    overridden: ok && (c <= 0 || !compatible),
    diagnostics,
  };
}

function formatGraduationPlan(plan) {
  const lines = ["hotpack" + (plan.ok ? "" : " FAIL") + ": graduate dry run from " + plan.registry + " (no changes made)"];
  for (const p of plan.packages) {
    lines.push("  " + p.name + "@" + p.version + " (worn " + p.previousVersion + ")");
    lines.push("    tarball " + p.tarball);
    lines.push("    integrity " + p.integrity);
    lines.push("    sha256 " + p.sha256 + " (worn sha256 " + p.previousSha256 + "; " + (p.hashChanged ? "different" : "identical") + ")");
    lines.push("    check " + (p.ok ? (p.overridden ? "allowed by explicit override" : "passed") : "blocked") +
      "; semver " + p.comparison + "; compatibility " + (p.compatible ? "passed" : "failed"));
    for (const d of p.diagnostics) lines.push("    " + d);
  }
  return lines.join("\n");
}

function graduate(opts = {}) {
  const target = checkRoot(opts.dir || process.cwd());
  preflightTarget(target);
  const stateFile = checked(target, STATE);
  if (!lstat(stateFile)) throw new Error("this repo or seat is not wearing a hotpack");
  const stateData = readRegular(stateFile);
  const previous = parseJson(stateData, STATE);
  if (previous.kind !== "hotpack" || !Array.isArray(previous.packages) || !previous.packages.some((p) => p && p.name === "0xray")) {
    throw new Error("invalid " + STATE);
  }
  const seen = new Set();
  for (const p of previous.packages) {
    if (!p || !Object.prototype.hasOwnProperty.call(PACKAGES, p.name)) throw new Error("unsupported package in hotpack state");
    if (seen.has(p.name)) throw new Error("duplicate package in hotpack state: " + p.name);
    seen.add(p.name);
    if (typeof p.version !== "string" || !VERSION.test(p.version)) throw new Error("invalid recorded version in hotpack state for " + p.name);
    if (typeof p.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(p.sha256)) throw new Error("invalid recorded SHA-256 in hotpack state for " + p.name);
    if (!p.files || typeof p.files !== "object" || Array.isArray(p.files) || !Object.keys(p.files).length) {
      throw new Error("missing recorded file hashes in hotpack state for " + p.name);
    }
  }
  const registry = normalizeRegistry(opts.registry);
  if (opts.dryRun) {
    const tempRoot = fs.realpathSync(os.tmpdir());
    if (inside(fs.realpathSync(target), tempRoot)) {
      throw new Error("dry run requires a temporary directory outside the target seat");
    }
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-graduate-"));
  try {
    const releases = [];
    const checks = [];
    const cacheArgs = opts.dryRun ? ["--cache", path.join(temp, "npm-cache")] : [];
    for (const p of previous.packages) {
      const wanted = requestedVersion(p.name === "0xray" ? opts.version : opts.grokBotVersion);
      const raw = run("npm", ["view", p.name + "@" + wanted, "--json", "--registry", registry, ...cacheArgs], temp);
      let meta;
      try { meta = JSON.parse(raw); }
      catch { throw new Error("invalid registry metadata for " + p.name); }
      if (Array.isArray(meta)) {
        if (meta.length !== 1) throw new Error("ambiguous registry release for " + p.name);
        meta = meta[0];
      }
      if (!meta || meta.name !== p.name || typeof meta.version !== "string" || !VERSION.test(meta.version)) {
        throw new Error("published registry release not found for " + p.name + "@" + wanted);
      }
      if (VERSION.test(wanted) && meta.version !== wanted) throw new Error("registry returned a different version for " + p.name);
      const tarball = registryTarball(meta, p.name);
      const dest = fs.mkdtempSync(path.join(temp, "release-"));
      run("npm", ["pack", p.name + "@" + meta.version, "--ignore-scripts", "--pack-destination", dest, "--registry", registry, ...cacheArgs], temp);
      const packed = fs.readdirSync(dest);
      if (packed.length !== 1) throw new Error("could not download registry release for " + p.name);
      const data = readRegular(artifactPath(dest, packed[0]));
      verifyRegistryIntegrity(data, meta.dist && meta.dist.integrity);
      const files = archivePackage(data, meta);
      const release = {
        name: p.name, version: meta.version, sha256: sha(data), bytes: data.length,
        integrity: meta.dist.integrity, tarball, files,
      };
      releases.push(release);
      checks.push(graduationCheck(p, release, opts));
    }

    const ok = checks.every((p) => p.ok);
    if (opts.dryRun) {
      return { ok, kind: "graduate-plan", dryRun: true, target, registry, previousCommit: previous.commit, packages: checks };
    }
    if (!ok) {
      throw new Error("refusing to graduate; the worn hotpack was not changed:\n" +
        checks.filter((p) => !p.ok).flatMap((p) => p.diagnostics).join("\n"));
    }

    return transaction(target, () => {
      if (!readRegular(checked(target, STATE)).equals(stateData)) {
        throw new Error("hotpack state changed during graduation; retry the command");
      }
      installPackages(target, releases.map((p) => ({ name: p.name, spec: p.name + "@" + p.version })), registry);
      const packages = releases.map((p) => ({ ...recorded(p, p.files), integrity: p.integrity }));
      verifyInstalled(target, packages);
      const consumer = parseJson(readRegular(checked(target, "package.json")), "package.json");
      for (const p of releases) {
        const dep = consumer.dependencies && consumer.dependencies[p.name];
        if (dep !== p.version) throw new Error("graduation did not pin " + p.name + " to the registry release");
      }
      wearInstalled(target, previous.seat);
      verifyInstalled(target, packages);
      writeJson(checked(target, GRADUATED), {
        kind: "graduated",
        registry,
        graduatedAt: new Date().toISOString(),
        seat: previous.seat,
        previousCommit: previous.commit,
        packages,
      });
      fs.unlinkSync(checked(target, STATE));
      removePath(checked(target, ARTIFACTS, "dir"));
      return runDoctor(target);
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function doctor(opts = {}) {
  const target = checkRoot(opts.dir || process.cwd());
  const s = status({ dir: target });
  if (!s.ok) throw new Error(formatStatus(s));
  return runDoctor(target);
}

function usage(program = "0xray") {
  return [
    "usage: " + program + " hotpack <cut|wear|status|doctor|graduate> [options]",
    "",
    "Create and try a verified build before switching to a published release.",
    "",
    "  cut [--dir <repo>] [--out <dir>] [--ref <ref>] [--with-grok-bot] [--sign-key <file>]",
    "  wear <tarball|dir|hotpack-manifest.json> [--dir <target>] [--seat <seat>] [--manifest <file>] [--public-key <file>]",
    "  status [--dir <target>]",
    "  doctor [--dir <target>]",
    "  graduate [--dir <target>] [--version <version>] [--grok-bot-version <version>] [--registry <url>]",
    "           [--dry-run] [--allow-downgrade | --allow-same-version]",
    "",
    "  cut        Build a package from a Git commit and record its checksums.",
    "  wear       Verify a package and install it in the target project.",
    "  status     Show which test build is installed.",
    "  doctor     Check the installed test build for problems.",
    "  graduate   Switch from the test build to a published npm release.",
    "",
    "  --dry-run              Preview registry releases and checks without changing the project.",
    "  --allow-downgrade      Allow graduation to an older or identical version.",
    "  --allow-same-version   Allow graduation to the same version only (not an older one).",
    "",
    "All commands accept --json. Use graduate only after the release has been approved and published to npm.",
    "",
  ].join("\n");
}

function main(argv, program = "0xray") {
  const previousQuiet = quiet;
  const previousCaptured = captured;
  quiet = false;
  captured = [];
  try {
    let command = argv[0];
    if (!command || command === "help" || command === "--help" || command === "-h") {
      process.stdout.write(usage(program));
      return 0;
    }
    if (command === "install") command = "wear";
    if (command === "prove") command = "doctor";
    const allowed = {
      cut: ["dir", "out", "ref", "with-grok-bot", "sign-key", "json"],
      wear: ["dir", "seat", "manifest", "public-key", "json"],
      status: ["dir", "json"],
      doctor: ["dir", "json"],
      graduate: ["dir", "version", "grok-bot-version", "registry", "dry-run", "allow-downgrade", "allow-same-version", "json"],
    };
    if (!Object.prototype.hasOwnProperty.call(allowed, command)) throw new Error("unknown hotpack command: " + command);
    const opts = {};
    const positional = [];
    for (let i = 1; i < argv.length; i++) {
      const arg = argv[i];
      if (arg === "--help" || arg === "-h") {
        process.stdout.write(usage(program));
        return 0;
      }
      if (arg.startsWith("--")) {
        const eq = arg.indexOf("=");
        const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
        if (!allowed[command].includes(key)) throw new Error("unknown option for hotpack " + command + ": --" + key);
        const prop = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (Object.prototype.hasOwnProperty.call(opts, prop)) throw new Error("duplicate option: --" + key);
        if (["json", "with-grok-bot", "dry-run", "allow-downgrade", "allow-same-version"].includes(key)) {
          if (eq !== -1) throw new Error("--" + key + " does not take a value");
          opts[prop] = true;
        } else {
          const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
          if (value === undefined || value === "" || (eq === -1 && value.startsWith("--"))) throw new Error("--" + key + " needs a value");
          opts[prop] = value;
        }
      } else if (arg.startsWith("-")) {
        throw new Error("unknown option: " + arg);
      } else {
        positional.push(arg);
      }
    }
    quiet = Boolean(opts.json);
    if (command === "wear" ? positional.length !== 1 : positional.length !== 0) {
      throw new Error("unexpected or missing argument for hotpack " + command + "\n" + usage(program).trim());
    }
    let result;
    if (command === "cut") result = cut(opts);
    else if (command === "wear") result = wear(positional[0], opts);
    else if (command === "status") result = status(opts);
    else if (command === "doctor") result = doctor(opts);
    else result = graduate(opts);

    if (opts.json) {
      const output = captured.length ? { ...result, output: captured } : result;
      process.stdout.write(JSON.stringify(output, null, 2) + "\n");
    }
    else if (command === "cut") {
      process.stdout.write("hotpack: cut " + result.manifest.commit + " -> " + result.manifestPath + "\n");
      for (const p of result.manifest.packages) process.stdout.write("  " + p.name + "@" + p.version + " " + p.filename + " sha256 " + p.sha256 + "\n");
    } else if (command === "graduate" && opts.dryRun) {
      process.stdout.write(formatGraduationPlan(result) + "\n");
    } else process.stdout.write(formatStatus(result) + "\n");
    return result.ok ? 0 : 1;
  } catch (e) {
    const message = e && e.message ? e.message : String(e);
    // Argument parsing can fail before opts.json is known.
    if (quiet || argv.slice(1).includes("--json")) {
      const failure = { ok: false, error: message };
      if (captured.length) failure.output = captured;
      process.stdout.write(JSON.stringify(failure, null, 2) + "\n");
    }
    process.stderr.write(program + " hotpack: FAIL: " + message + "\n");
    return 1;
  } finally {
    quiet = previousQuiet;
    captured = previousCaptured;
  }
}

module.exports = { cut, wear, status, doctor, graduate, verifyHotpack, formatStatus, main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
