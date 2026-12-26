import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

function put(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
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

const engine = path.join(repoRoot, "scripts/node/hotpack.cjs");

describe("hotpack JSON output (#1523)", { retry: 0, timeout: 60000 }, () => {
  let registry: ChildProcess | undefined;
  let url: string;
  let source: string;
  let target: string;
  let template: string;
  let artifact: string;
  let releases: string;

  const wearScript = [
    'const fs=require("fs"),path=require("path");',
    'const t=process.argv[2];',
    'console.log("inner wear human report");',
    'console.error("inner wear warning");',
    'if(fs.existsSync(path.join(t,"fail-wear"))){console.error("wear failure detail");process.exit(1);}',
    'fs.writeFileSync(path.join(t,"worn.txt"),"worn");',
  ].join("\n");
  const doctorScript = [
    'const fs=require("fs");',
    'console.log("inner doctor human report");',
    'console.error("inner doctor warning");',
    'if(fs.existsSync("fail-doctor")){console.error("doctor failure detail");process.exit(1);}',
  ].join("\n");

  function clean(args: string[], binary = cli): any {
    const argv = binary === engine ? [binary, ...args, "--json"] : [binary, "hotpack", ...args, "--json"];
    const r = exec(process.execPath, argv, work);
    expect(r.code, r.all).toBe(0);
    const value = JSON.parse(r.out);
    expect(value.ok, r.all).toBe(true);
    expect(r.err.trim(), args.join(" ") + ": " + r.all).toBe("");
    return value;
  }

  function failed(args: string[], detail: RegExp): void {
    const r = hp([...args, "--json"]);
    expect(r.code, r.all).not.toBe(0);
    const value = JSON.parse(r.out);
    expect(value.ok).toBe(false);
    expect(value.error).toMatch(detail);
  }

  beforeAll(async () => {
    work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-1523-")));
    env = environment(work, true);
    source = path.join(work, "source");
    template = path.join(work, "template");
    artifact = path.join(work, "artifact");
    releases = path.join(work, "releases");
    fs.mkdirSync(releases);
    init(source);
    putJson(path.join(source, "package.json"), {
      name: "0xray", version: "4.2.6", files: ["scripts/", "dist/"],
      scripts: {
        build: "node -e \"if(require('fs').existsSync('.git/fail-build')){console.error('build failure detail');process.exit(1)}console.log('inner build human report')\"",
      },
    });
    put(path.join(source, "scripts/node/wear-cursor-hooks.cjs"), wearScript);
    put(path.join(source, "scripts/node/hotpack.cjs"), "// hotpack engine\n");
    put(path.join(source, "dist/cli/index.js"), doctorScript);
    put(path.join(source, ".gitignore"), "node_modules/\n.xray/state/\n");
    commit(source);
    hpOk(["cut", "--dir", source, "--out", artifact]);
    init(template);
    hpOk(["wear", artifact, "--dir", template, "--seat", "forge"]);

    const server = [
      'const http=require("http"),fs=require("fs"),path=require("path");',
      'const root=process.argv[1];',
      'const s=http.createServer((req,res)=>{',
      'const u=decodeURIComponent((req.url||"").split("?")[0]);',
      'if(u==="/0xray"){res.setHeader("content-type","application/json");res.end(fs.readFileSync(path.join(root,"registry.json")));return;}',
      'if(u==="/release.tgz"){res.end(fs.readFileSync(path.join(root,"release.tgz")));return;}',
      'res.statusCode=404;res.end(JSON.stringify({error:"not found"}));',
      '});',
      's.listen(0,"127.0.0.1",()=>console.log(s.address().port));',
    ].join("\n");
    registry = spawn(process.execPath, ["-e", server, releases], { stdio: ["ignore", "pipe", "inherit"] });
    const port = await new Promise<string>((resolve, reject) => {
      registry!.stdout!.once("data", (d) => resolve(String(d).trim()));
      registry!.once("error", reject);
      registry!.once("exit", (code) => reject(new Error("registry exited " + code)));
    });
    url = "http://127.0.0.1:" + port + "/";
    const data = tarball(Object.entries({
      "package.json": JSON.stringify({ name: "0xray", version: "5.0.0" }),
      "scripts/node/wear-cursor-hooks.cjs": wearScript,
      "scripts/node/hotpack.cjs": "// hotpack engine\n",
      "dist/cli/index.js": doctorScript,
    }).map(([name, data]) => ({ name: "package/" + name, data })));
    put(path.join(releases, "release.tgz"), data);
    putJson(path.join(releases, "registry.json"), {
      name: "0xray",
      "dist-tags": { latest: "5.0.0" },
      versions: {
        "5.0.0": {
          name: "0xray", version: "5.0.0",
          dist: {
            integrity: "sha512-" + crypto.createHash("sha512").update(data).digest("base64"),
            shasum: crypto.createHash("sha1").update(data).digest("hex"),
            tarball: url + "release.tgz",
          },
        },
      },
    });
    delete env.npm_config_offline;
    env.npm_config_registry = url;
  }, 60000);

  beforeEach(() => {
    target = path.join(work, "seat");
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(template, target, { recursive: true, verbatimSymlinks: true });
  });

  afterAll(() => {
    if (registry) registry.kill();
    if (work) fs.rmSync(work, { recursive: true, force: true });
  });

  it("cuts with one JSON document and empty stderr", () => {
    const c = clean(["cut", "--dir", source, "--out", path.join(work, "cut-json")]);
    expect(c.manifest.kind).toBe("hotpack");
    expect(c.output).toHaveLength(1);
    expect(c.output[0].step).toBe("build");
    expect(c.output[0].stdout).toContain("inner build human report");
    expect(c.output[0].stderr).toBe("");
  });

  it("wears, reports status, and runs doctor with clean JSON output", () => {
    const fresh = path.join(work, "fresh");
    fs.rmSync(fresh, { recursive: true, force: true });
    const worn = clean(["wear", artifact, "--dir", fresh, "--seat", "forge"]);
    expect(worn).toMatchObject({ kind: "hotpack", integrity: "verified" });
    expect(worn.output).toEqual([
      { step: "wear", stdout: "inner wear human report\n", stderr: "inner wear warning\n" },
      { step: "doctor", stdout: "inner doctor human report\n", stderr: "inner doctor warning\n" },
    ]);
    const s = clean(["status", "--dir", fresh]);
    expect(s.integrity).toBe("verified");
    expect(s.output).toBeUndefined();
    const d = clean(["doctor", "--dir", fresh]);
    expect(d.output).toEqual([
      { step: "doctor", stdout: "inner doctor human report\n", stderr: "inner doctor warning\n" },
    ]);
  });

  it("previews and completes graduation with clean JSON output", () => {
    const before = fs.readFileSync(path.join(target, ".xray/state/hotpack.json"));
    const plan = clean(["graduate", "--dir", target, "--registry", url, "--dry-run"]);
    expect(plan).toMatchObject({ kind: "graduate-plan", dryRun: true });
    expect(fs.readFileSync(path.join(target, ".xray/state/hotpack.json")).equals(before)).toBe(true);
    const done = clean(["graduate", "--dir", target, "--registry", url]);
    expect(done).toMatchObject({ kind: "graduated", integrity: "verified" });
    expect(done.output.map((entry: any) => entry.step)).toEqual(["wear", "doctor"]);
    expect(clean(["status", "--dir", target]).kind).toBe("graduated");
  });

  it.each([
    ["grok-bot", grok],
    ["direct engine", engine],
  ])("keeps JSON output clean through %s", (_name, binary) => {
    clean(["wear", artifact, "--dir", target, "--seat", "forge"], binary);
    clean(["doctor", "--dir", target], binary);
    clean(["status", "--dir", target], binary);
  });

  it("preserves human output without --json", () => {
    const worn = hp(["wear", artifact, "--dir", target, "--seat", "forge"]);
    expect(worn.code, worn.all).toBe(0);
    expect(worn.out).toContain("inner wear human report");
    expect(worn.out).toContain("inner doctor human report");
    expect(worn.err).toBe("");
    const d = hp(["doctor", "--dir", target]);
    expect(d.code, d.all).toBe(0);
    expect(d.out).toContain("inner doctor human report");
    const c = hp(["cut", "--dir", source, "--out", path.join(work, "cut-human")]);
    expect(c.code, c.all).toBe(0);
    expect(c.out).toContain("inner build human report");
  });

  it("returns structured failures and preserves rollback", () => {
    const before = fs.readFileSync(path.join(target, ".xray/state/hotpack.json"));
    put(path.join(target, "fail-doctor"), "fail");
    failed(["doctor", "--dir", target], /doctor failure detail/);
    failed(["wear", artifact, "--dir", target, "--seat", "forge"], /doctor failure detail/);
    failed(["graduate", "--dir", target, "--registry", url], /doctor failure detail/);
    expect(fs.readFileSync(path.join(target, ".xray/state/hotpack.json")).equals(before)).toBe(true);
    fs.rmSync(path.join(target, "fail-doctor"));

    put(path.join(target, "fail-wear"), "fail");
    failed(["wear", artifact, "--dir", target, "--seat", "forge"], /wear failure detail/);
    fs.rmSync(path.join(target, "fail-wear"));

    put(path.join(source, ".git/fail-build"), "fail");
    try {
      failed(["cut", "--dir", source, "--out", path.join(work, "cut-fail")], /build failure detail/);
    } finally {
      fs.rmSync(path.join(source, ".git/fail-build"));
    }
    failed(["graduate", "--dir", target, "--registry", url, "--version", "1.x"], /graduate requires a published version/);
    failed(["doctor", "--dir", target, "--unknown"], /unknown option/);

    const human = hp(["doctor", "--dir", path.join(work, "missing")]);
    expect(human.code).not.toBe(0);
    expect(human.out).toBe("");
    expect(human.err).toContain("FAIL");

    put(path.join(target, "node_modules/0xray/dist/cli/index.js"), "tampered");
    failed(["status", "--dir", target], /.+/);
  });
});
