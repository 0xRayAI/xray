import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const cli = path.join(repoRoot, "dist/cli/index.js");
const grok = path.join(repoRoot, "grok-bot/bin/grok-bot.js");
const sha = (data: Buffer | string) => crypto.createHash("sha256").update(data).digest("hex");

function put(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function json(file: string): any {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function putJson(file: string, value: unknown): void {
  put(file, JSON.stringify(value, null, 2) + "\n");
}

let work: string;
let env: NodeJS.ProcessEnv;

function environment(base: string, offline: boolean): NodeJS.ProcessEnv {
  const home = path.join(base, "home");
  fs.mkdirSync(home, { recursive: true });
  const e: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    FOUNDRY_MACHINE_HOME: home,
    npm_config_cache: path.join(base, "npm-cache"),
    npm_config_userconfig: path.join(base, "user.npmrc"),
    npm_config_globalconfig: path.join(base, "global.npmrc"),
    npm_config_fund: "false",
    npm_config_audit: "false",
    npm_config_update_notifier: "false",
    npm_config_fetch_retries: "0",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "XRAY_SEAT"]) delete e[key];
  if (offline) e.npm_config_offline = "true";
  else delete e.npm_config_offline;
  return e;
}

function exec(cmd: string, args: string[], cwd: string, e: NodeJS.ProcessEnv = env) {
  const r = spawnSync(cmd, args, { cwd, env: e, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: r.stdout || "", err: r.stderr || "", all: (r.stdout || "") + (r.stderr || "") };
}
function must(cmd: string, args: string[], cwd: string, e: NodeJS.ProcessEnv = env): string {
  const r = exec(cmd, args, cwd, e);
  if (r.code !== 0) throw new Error(cmd + " " + args.join(" ") + " failed (" + r.code + "):\n" + r.all);
  return r.out;
}
function hp(args: string[], cwd = work, e = env) {
  return exec(process.execPath, [cli, "hotpack", ...args], cwd, e);
}
function hpOk(args: string[], cwd = work, e = env): any {
  return JSON.parse(must(process.execPath, [cli, "hotpack", ...args, "--json"], cwd, e));
}
function commit(dir: string, e = env): string {
  must("git", ["add", "-A"], dir, e);
  must("git", ["-c", "user.name=Hotpack Test", "-c", "user.email=hotpack@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-q", "--allow-empty", "-m", "fixture"], dir, e);
  return must("git", ["rev-parse", "HEAD"], dir, e).trim();
}
function init(dir: string, e = env): void {
  fs.mkdirSync(dir, { recursive: true });
  must("git", ["init", "-q", "-b", "main"], dir, e);
}

function seal(manifest: any): any {
  const copy = { ...manifest };
  delete copy.manifestSha256;
  delete copy.signature;
  manifest.manifestSha256 = sha(JSON.stringify(copy));
  return manifest;
}

type TarEntry = { name: string; data?: string; type?: string; link?: string };
function tarball(entries: TarEntry[]): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.data || "");
    const h = Buffer.alloc(512);
    h.write(entry.name, 0, 100, "utf8");
    h.write("0000644\0", 100);
    h.write("0000000\0", 108);
    h.write("0000000\0", 116);
    h.write(data.length.toString(8).padStart(11, "0") + "\0", 124);
    h.write("00000000000\0", 136);
    h.fill(32, 148, 156);
    h.write(entry.type || "0", 156);
    if (entry.link) h.write(entry.link, 157);
    h.write("ustar\0", 257);
    h.write("00", 263);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    chunks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  chunks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(chunks));
}

describe("hotpack workflow (#1511)", { retry: 0, timeout: 60000 }, () => {
  let source: string;
  let target: string;
  let registry: ChildProcess | undefined;

  beforeEach(() => {
    work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-test-")));
    env = environment(work, true);
    source = path.join(work, "source");
    target = path.join(work, "seat");
    init(source);
    putJson(path.join(source, "package.json"), {
      name: "0xray",
      version: "1.0.0",
      files: ["scripts/", "dist/", "marker.txt"],
    });
    put(path.join(source, "marker.txt"), "hotpack\n");
    put(path.join(source, "scripts/node/wear-cursor-hooks.cjs"),
      'const fs=require("fs"),path=require("path");const t=path.resolve(process.argv[2]||process.cwd());fs.writeFileSync(path.join(t,"worn.txt"),fs.readFileSync(path.join(__dirname,"../../marker.txt")));\n');
    put(path.join(source, "dist/cli/index.js"),
      'const fs=require("fs");if(fs.existsSync("fail-doctor")){console.error("doctor failed");process.exit(1);}console.log("doctor ok");\n');
    putJson(path.join(source, "grok-bot/package.json"), { name: "@0xray/grok-bot", version: "1.0.0", files: ["index.txt"] });
    put(path.join(source, "grok-bot/index.txt"), "grok\n");
    put(path.join(source, ".gitignore"), "node_modules/\n.xray/state/\n");
    commit(source);
  });

  afterEach(() => {
    if (registry) {
      registry.kill();
      registry = undefined;
    }
    fs.rmSync(work, { recursive: true, force: true });
  });

  function cut(extra: string[] = []): any {
    return hpOk(["cut", "--dir", source, ...extra]);
  }
  function editManifest(c: any, fn: (m: any) => void): void {
    const m = json(c.manifestPath);
    fn(m);
    putJson(c.manifestPath, seal(m));
  }
  function refused(args: string[], pattern: RegExp): void {
    const r = hp(args);
    expect(r.code, r.all).not.toBe(0);
    expect(r.all).toMatch(pattern);
  }

  it("refuses modified, staged, and untracked changes when cutting", () => {
    const out = path.join(work, "out");
    put(path.join(source, "marker.txt"), "changed\n");
    refused(["cut", "--dir", source, "--out", out], /dirty tree/);
    must("git", ["add", "marker.txt"], source);
    refused(["cut", "--dir", source, "--out", out], /dirty tree/);
    must("git", ["reset", "-q", "--hard", "HEAD"], source);
    put(path.join(source, "untracked.txt"), "new\n");
    refused(["cut", "--dir", source, "--out", out], /dirty tree/);
    fs.rmSync(path.join(source, "untracked.txt"));
    must("git", ["update-index", "--assume-unchanged", "marker.txt"], source);
    put(path.join(source, "marker.txt"), "hidden\n");
    refused(["cut", "--dir", source, "--out", out], /index flags hide changes/);
    expect(fs.existsSync(out)).toBe(false);
    refused(["cut", "--dir", source, "--allow-dirty"], /unknown option/);
  });

  it("cuts a clean commit into a deterministic directory with verified hashes", () => {
    const head = must("git", ["rev-parse", "HEAD"], source).trim();
    const c = cut();
    expect(c.out).toBe(path.join(source, ".xray/state/hotpacks", head));
    expect(c.manifest).toMatchObject({ kind: "hotpack", commit: head, ref: "main" });
    expect(Number.isNaN(Date.parse(c.manifest.cutAt))).toBe(false);
    expect(c.manifest.packages).toHaveLength(1);
    const p = c.manifest.packages[0];
    const data = fs.readFileSync(path.join(c.out, p.filename));
    expect(p).toEqual({ name: "0xray", version: "1.0.0", filename: "0xray-1.0.0.tgz", sha256: sha(data), bytes: data.length });
    expect(json(c.manifestPath)).toEqual(c.manifest);

    const both = JSON.parse(must(process.execPath, [grok, "hotpack", "cut", "--dir", source, "--with-grok-bot", "--json"], work));
    expect(both.out).toBe(c.out);
    expect(both.manifest.packages.map((x: any) => x.name)).toEqual(["0xray", "@0xray/grok-bot"]);
    expect(fs.readdirSync(c.out).sort()).toEqual(["0xray-1.0.0.tgz", "0xray-grok-bot-1.0.0.tgz", "hotpack-manifest.json"]);
    expect(must("git", ["status", "--porcelain"], source)).toBe("");
  });

  it("refuses to cut when packing makes the source tree dirty", () => {
    const pkg = json(path.join(source, "package.json"));
    pkg.scripts = { prepack: "node -e \"require('fs').writeFileSync('changed-by-pack','x')\"" };
    putJson(path.join(source, "package.json"), pkg);
    commit(source);
    refused(["cut", "--dir", source], /dirty tree/);
    const head = must("git", ["rev-parse", "HEAD"], source).trim();
    expect(fs.existsSync(path.join(source, ".xray/state/hotpacks", head, "hotpack-manifest.json"))).toBe(false);
  });

  it("fails closed on tampered tarballs and missing manifests", () => {
    const c = cut();
    const file = path.join(c.out, c.manifest.packages[0].filename);
    const original = fs.readFileSync(file);
    const changed = Buffer.from(original);
    changed[changed.length - 1] ^= 1;
    fs.writeFileSync(file, changed);
    refused(["wear", file, "--dir", target], /SHA-256 mismatch/);
    expect(fs.existsSync(target)).toBe(false);

    fs.writeFileSync(file, original);
    editManifest(c, (m) => { m.packages[0].sha256 = "0".repeat(64); });
    refused(["wear", file, "--dir", target], /SHA-256 mismatch/);

    fs.rmSync(c.manifestPath);
    refused(["wear", file, "--dir", target], /missing hotpack manifest/);
    expect(fs.existsSync(target)).toBe(false);
  });

  it("refuses path traversal in manifest filenames and archives", () => {
    const c = cut();
    const original = json(c.manifestPath);
    for (const filename of ["../0xray-1.0.0.tgz", "..\\0xray-1.0.0.tgz", path.join(c.out, "0xray-1.0.0.tgz"), "sub/0xray.tgz"]) {
      putJson(c.manifestPath, original);
      editManifest(c, (m) => { m.packages[0].filename = filename; });
      refused(["wear", c.out, "--dir", target], /unsafe hotpack filename/);
    }
    putJson(c.manifestPath, original);
    const p = original.packages[0];
    const pkg = JSON.stringify({ name: p.name, version: p.version });
    const cases: Array<[TarEntry, RegExp]> = [
      [{ name: "package/../../escaped.txt", data: "x" }, /unsafe path/],
      [{ name: "package/link", type: "2", link: "/tmp" }, /refusing link/],
      [{ name: "package/hardlink", type: "1", link: "package/package.json" }, /refusing link/],
    ];
    for (const [entry, pattern] of cases) {
      const data = tarball([{ name: "package/package.json", data: pkg }, entry]);
      fs.writeFileSync(path.join(c.out, p.filename), data);
      editManifest(c, (m) => { m.packages[0].sha256 = sha(data); m.packages[0].bytes = data.length; });
      refused(["wear", c.out, "--dir", target], pattern);
    }
    expect(fs.existsSync(target)).toBe(false);
  });

  it("refuses symlinked artifacts, manifests, and target directories", () => {
    const c = cut();
    const file = path.join(c.out, c.manifest.packages[0].filename);
    const outside = path.join(work, "outside");
    fs.mkdirSync(outside);
    const moved = path.join(outside, "package.tgz");
    fs.renameSync(file, moved);
    fs.symlinkSync(moved, file);
    refused(["wear", c.out, "--dir", target], /refusing symlink/);
    refused(["wear", file, "--dir", target], /refusing symlink/);
    fs.rmSync(file);
    fs.renameSync(moved, file);

    const movedManifest = path.join(outside, "manifest.json");
    fs.renameSync(c.manifestPath, movedManifest);
    fs.symlinkSync(movedManifest, c.manifestPath);
    refused(["wear", file, "--dir", target], /refusing symlink/);
    fs.rmSync(c.manifestPath);
    fs.renameSync(movedManifest, c.manifestPath);

    fs.mkdirSync(target);
    fs.symlinkSync(outside, path.join(target, "node_modules"));
    refused(["wear", c.out, "--dir", target], /refusing symlink/);
    fs.rmSync(path.join(target, "node_modules"));
    fs.symlinkSync(outside, path.join(target, ".xray"));
    refused(["wear", c.out, "--dir", target], /refusing symlink/);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("verifies optional Ed25519 signatures", () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    const priv = path.join(work, "signing-private");
    const pub = path.join(work, "signing-public");
    put(priv, privateKey.export({ type: "pkcs8", format: "pem" }) as string);
    put(pub, publicKey.export({ type: "spki", format: "pem" }) as string);
    const c = cut(["--sign-key", priv]);
    refused(["wear", c.out, "--dir", target], /requires --public-key/);

    const other = crypto.generateKeyPairSync("ed25519").publicKey;
    const wrong = path.join(work, "wrong-public");
    put(wrong, other.export({ type: "spki", format: "pem" }) as string);
    refused(["wear", c.out, "--dir", target, "--public-key", wrong], /signature verification failed/);

    const worn = hpOk(["wear", c.out, "--dir", target, "--seat", "forge", "--public-key", pub]);
    expect(worn).toMatchObject({ ok: true, kind: "hotpack", integrity: "verified" });
  });

  async function startRegistry(releaseDir: string): Promise<string> {
    const server = [
      'const http=require("http"),fs=require("fs"),path=require("path");',
      'const root=process.argv[1];',
      'const s=http.createServer((req,res)=>{',
      'const u=decodeURIComponent((req.url||"").split("?")[0]);',
      'const db=JSON.parse(fs.readFileSync(path.join(root,"registry.json"),"utf8"));',
      'const base="http://127.0.0.1:"+s.address().port;',
      'const name=u.slice(1);',
      'if(db[name]){const d=db[name];d.versions[d["dist-tags"].latest].dist.tarball=base+"/tarballs/"+d.filename;res.setHeader("content-type","application/json");res.end(JSON.stringify(d));return;}',
      'if(u.startsWith("/tarballs/")){const f=path.join(root,path.basename(u));if(fs.existsSync(f)){res.end(fs.readFileSync(f));return;}}',
      'res.statusCode=404;res.end(JSON.stringify({error:"not found"}));',
      '});',
      's.listen(0,"127.0.0.1",()=>console.log(s.address().port));',
    ].join("\n");
    registry = spawn(process.execPath, ["-e", server, releaseDir], { stdio: ["ignore", "pipe", "inherit"] });
    const port = await new Promise<string>((resolve, reject) => {
      registry!.stdout!.once("data", (d) => resolve(String(d).trim()));
      registry!.once("error", reject);
      registry!.once("exit", (code) => reject(new Error("registry exited " + code)));
    });
    return "http://127.0.0.1:" + port + "/";
  }

  it("wears, reports tampering, rolls back failed changes, and graduates only on command", async () => {
    const c = cut(["--with-grok-bot"]);
    init(target);
    const worn = hpOk(["wear", path.join(c.out, c.manifest.packages[0].filename), "--dir", target, "--seat", "critic"]);
    expect(worn).toMatchObject({ ok: true, kind: "hotpack", commit: c.manifest.commit, seat: "critic" });
    expect(fs.readFileSync(path.join(target, "worn.txt"), "utf8")).toBe("hotpack\n");
    const stateFile = path.join(target, ".xray/state/hotpack.json");
    const state = json(stateFile);
    expect(state).toMatchObject({ commit: c.manifest.commit, sha256: c.manifest.packages[0].sha256, seat: "critic" });
    expect(typeof state.wornAt).toBe("string");
    expect(fs.existsSync(path.join(target, state.tarball))).toBe(true);

    // Rewear the same version with different contents: the installed bytes must change.
    put(path.join(source, "marker.txt"), "second\n");
    commit(source);
    const second = cut(["--with-grok-bot"]);
    hpOk(["wear", second.out, "--dir", target, "--seat", "critic"]);
    expect(fs.readFileSync(path.join(target, "node_modules/0xray/marker.txt"), "utf8")).toBe("second\n");
    const before = fs.readFileSync(stateFile, "utf8");

    put(path.join(target, "fail-doctor"), "1");
    refused(["wear", c.out, "--dir", target], /doctor failed/);
    expect(fs.readFileSync(stateFile, "utf8")).toBe(before);
    expect(fs.readFileSync(path.join(target, "node_modules/0xray/marker.txt"), "utf8")).toBe("second\n");
    fs.rmSync(path.join(target, "fail-doctor"));

    const installed = path.join(target, "node_modules/0xray/marker.txt");
    fs.writeFileSync(installed, "tampered\n");
    const bad = hp(["status", "--dir", target, "--json"]);
    expect(bad.code).toBe(1);
    expect(JSON.parse(bad.out)).toMatchObject({ ok: false, integrity: "failed" });
    expect(exec(process.execPath, [cli, "doctor"], target).code).not.toBe(0);
    fs.writeFileSync(installed, "second\n");

    // Publish fixture releases to a local registry. Status and doctor must not graduate.
    put(path.join(source, "marker.txt"), "release\n");
    for (const file of [path.join(source, "package.json"), path.join(source, "grok-bot/package.json")]) {
      putJson(file, { ...json(file), version: "1.0.1" });
    }
    commit(source);
    const release = cut(["--with-grok-bot", "--out", path.join(work, "release")]);
    const db: Record<string, any> = {};
    for (const p of release.manifest.packages) {
      const data = fs.readFileSync(path.join(release.out, p.filename));
      db[p.name] = {
        name: p.name,
        filename: p.filename,
        "dist-tags": { latest: p.version },
        versions: {
          [p.version]: {
            name: p.name,
            version: p.version,
            dist: {
              integrity: "sha512-" + crypto.createHash("sha512").update(data).digest("base64"),
              shasum: crypto.createHash("sha1").update(data).digest("hex"),
              tarball: "",
            },
          },
        },
      };
    }
    putJson(path.join(release.out, "registry.json"), db);
    const url = await startRegistry(release.out);
    delete env.npm_config_offline;
    env.npm_config_registry = url;

    expect(hpOk(["status", "--dir", target]).kind).toBe("hotpack");
    hpOk(["doctor", "--dir", target]);
    expect(fs.existsSync(stateFile)).toBe(true);

    refused(["graduate", "--dir", target, "--version", "9.9.9", "--registry", url], /npm view failed|not found/);
    expect(fs.readFileSync(stateFile, "utf8")).toBe(before);

    const graduated = hpOk(["graduate", "--dir", target, "--version", "1.0.1", "--grok-bot-version", "1.0.1", "--registry", url]);
    expect(graduated).toMatchObject({ ok: true, kind: "graduated", integrity: "verified", registry: url });
    expect(fs.existsSync(stateFile)).toBe(false);
    expect(fs.existsSync(path.join(target, ".xray/state/hotpack-artifacts"))).toBe(false);
    expect(json(path.join(target, "package.json")).dependencies).toEqual({ "0xray": "1.0.1", "@0xray/grok-bot": "1.0.1" });
    expect(fs.readFileSync(installed, "utf8")).toBe("release\n");
    expect(fs.readdirSync(path.join(target, ".xray/state")).filter((n) => n.includes("hotpack-transaction") || n === "hotpack.lock" || n.endsWith(".tmp"))).toEqual([]);
    refused(["graduate", "--dir", target, "--registry", url], /not wearing a hotpack/);
  });
});

describe("hotpack end to end with the real packages", { retry: 0 }, () => {
  let base: string;
  let e: NodeJS.ProcessEnv;

  beforeAll(() => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-e2e-")));
    e = environment(base, false);
  });
  afterAll(() => {
    if (base) fs.rmSync(base, { recursive: true, force: true });
  });

  it("cuts, wears into a fresh repo, validates, and graduates to the npm registry", { timeout: 240000 }, () => {
    const source = path.join(base, "source");
    const target = path.join(base, "consumer");
    // Snapshot the working tree so the same test also runs before the change is committed.
    must("git", ["clone", "--quiet", "--shared", "--no-checkout", repoRoot, source], base, e);
    must("git", ["checkout", "--quiet", "-B", "main", must("git", ["rev-parse", "HEAD"], repoRoot, e).trim()], source, e);
    const changed = must("git", ["ls-files", "--modified", "--deleted", "--others", "--exclude-standard", "-z"], repoRoot, e)
      .split("\0").filter(Boolean);
    for (const rel of new Set(changed)) {
      const from = path.join(repoRoot, rel);
      const to = path.join(source, rel);
      fs.rmSync(to, { recursive: true, force: true });
      let st: fs.Stats;
      try { st = fs.lstatSync(from); } catch { continue; }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to);
      else if (st.isFile()) fs.copyFileSync(from, to);
    }
    const head = commit(source, e);
    fs.symlinkSync(fs.realpathSync(path.join(repoRoot, "node_modules")), path.join(source, "node_modules"));

    const c = hpOk(["cut", "--dir", source, "--with-grok-bot"], base, e);
    expect(c.manifest.commit).toBe(head);
    expect(c.manifest.packages).toHaveLength(2);
    for (const p of c.manifest.packages) {
      expect(sha(fs.readFileSync(path.join(c.out, p.filename)))).toBe(p.sha256);
    }

    init(target, e);
    putJson(path.join(target, "package.json"), { name: "hotpack-consumer", version: "1.0.0", private: true });
    const worn = hpOk(["wear", path.join(c.out, c.manifest.packages[0].filename), "--dir", target, "--seat", "forge"], base, e);
    expect(worn).toMatchObject({ ok: true, kind: "hotpack", commit: head, integrity: "verified" });

    const status = hpOk(["status", "--dir", target], base, e);
    expect(status.commit).toBe(head);
    expect(status.sha256).toBe(c.manifest.packages[0].sha256);
    expect(must(process.execPath, [cli, "doctor"], target, e)).toContain(head);
    expect(must(process.execPath, [cli, "status"], target, e)).toContain(head);
    expect(must(process.execPath, [cli, "validate"], target, e)).toContain("Wear checks passed");

    const standalone = path.join(target, "node_modules/@0xray/grok-bot");
    expect(fs.readFileSync(path.join(standalone, "lib/hotpack.cjs"), "utf8"))
      .toBe(fs.readFileSync(path.join(repoRoot, "scripts/node/hotpack.cjs"), "utf8"));
    const grokStatus = JSON.parse(must(process.execPath, [path.join(standalone, "bin/grok-bot.js"), "hotpack", "status", "--dir", target, "--json"], target, e));
    expect(grokStatus.commit).toBe(head);

    const stateBefore = fs.readFileSync(path.join(target, ".xray/state/hotpack.json"), "utf8");
    const preview = hp(["graduate", "--dir", target, "--dry-run", "--json"], base, e);
    const plan = JSON.parse(preview.out);
    expect(plan, preview.all).toMatchObject({ kind: "graduate-plan", dryRun: true });
    expect(preview.code, preview.all).toBe(plan.ok ? 0 : 1);
    expect(fs.readFileSync(path.join(target, ".xray/state/hotpack.json"), "utf8")).toBe(stateBefore);
    const override: string[] = [];
    if (!plan.ok) {
      // The current npm release may still be the hotpack's base version.
      expect(plan.packages.some((p: any) => p.comparison !== "newer")).toBe(true);
      const refused = hp(["graduate", "--dir", target], base, e);
      expect(refused.code, refused.all).not.toBe(0);
      expect(refused.err).toMatch(/refusing to graduate/);
      expect(fs.readFileSync(path.join(target, ".xray/state/hotpack.json"), "utf8")).toBe(stateBefore);
      override.push("--allow-downgrade");
    }
    const graduated = hpOk(["graduate", "--dir", target, ...override], base, e);
    expect(graduated).toMatchObject({ ok: true, kind: "graduated", integrity: "verified", registry: "https://registry.npmjs.org/" });
    expect(fs.existsSync(path.join(target, ".xray/state/hotpack.json"))).toBe(false);
    expect(fs.existsSync(path.join(target, ".xray/state/hotpack-artifacts"))).toBe(false);
    const deps = json(path.join(target, "package.json")).dependencies;
    for (const p of graduated.packages) expect(deps[p.name]).toBe(p.version);
    expect(hpOk(["status", "--dir", target], base, e).kind).toBe("graduated");
    expect(must(process.execPath, [cli, "status"], target, e)).toContain("graduated to npm registry release");
    expect(must(process.execPath, [cli, "validate"], target, e)).toContain("Wear checks passed");
  });
});
