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


describe("hotpack graduate guard and dry run (#1521)", { retry: 0, timeout: 60000 }, () => {
  let registry: ChildProcess | undefined;
  let url: string;
  let target: string;
  let template: string;
  let releases: string;
  let worn: any;

  const names = ["0xray", "@0xray/grok-bot"];
  const integrity = (data: Buffer) => "sha512-" + crypto.createHash("sha512").update(data).digest("base64");

  function releaseData(name: string, version: string, compatible = true): Buffer {
    const files: Record<string, string> = {
      "package.json": JSON.stringify({ name, version }),
      "marker.txt": "published " + name + "@" + version + "\n",
    };
    if (name === "0xray") {
      files["scripts/node/wear-cursor-hooks.cjs"] =
        'const fs=require("fs"),path=require("path");fs.writeFileSync(path.join(process.argv[2],"worn.txt"),fs.readFileSync(path.join(__dirname,"../../marker.txt")));\n';
      files["dist/cli/index.js"] = 'console.log("doctor ok");\n';
      if (compatible) files["scripts/node/hotpack.cjs"] = "// hotpack engine\n";
    } else if (compatible) {
      files["lib/hotpack.cjs"] = "// hotpack engine\n";
    }
    return tarball(Object.entries(files).map(([file, data]) => ({ name: "package/" + file, data })));
  }

  function filename(name: string, version: string): string {
    return name.replace("@", "").replace("/", "-") + "-" + version + ".tgz";
  }

  function publish(core = "5.0.0", bot = "0.1.43", options: { compatible?: boolean; badIntegrity?: boolean } = {}): void {
    const db: Record<string, any> = {};
    const selected: Record<string, string> = { "0xray": core, "@0xray/grok-bot": bot };
    for (const name of names) {
      const versions: Record<string, any> = {};
      const list = name === "0xray"
        ? ["4.2.5", "4.2.6", "4.2.7-rc.1", "4.2.7", "4.10.0", "5.0.0"]
        : ["0.1.41", "0.1.42", "0.1.43"];
      for (const version of list) {
        const data = releaseData(name, version, options.compatible !== false);
        const file = filename(name, version);
        put(path.join(releases, file), data);
        versions[version] = {
          name, version,
          dist: {
            integrity: options.badIntegrity ? integrity(Buffer.from("wrong")) : integrity(data),
            shasum: crypto.createHash("sha1").update(data).digest("hex"),
            tarball: url + "tarballs/" + file,
          },
        };
      }
      db[name] = { name, "dist-tags": { latest: selected[name] }, versions };
    }
    putJson(path.join(releases, "registry.json"), db);
  }

  function snapshot(root = target): Record<string, string> {
    const out: Record<string, string> = {};
    function walk(dir: string): void {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        const rel = path.relative(root, file);
        if (entry.isSymbolicLink()) out[rel] = "link:" + fs.readlinkSync(file);
        else if (entry.isDirectory()) { out[rel + "/"] = "dir"; walk(file); }
        else out[rel] = sha(fs.readFileSync(file));
      }
    }
    walk(root);
    return out;
  }

  function graduate(extra: string[] = [], binary = cli) {
    return exec(process.execPath, [binary, "hotpack", "graduate", "--dir", target, "--registry", url, ...extra], work);
  }

  function expectGraduated(core: string, bot: string): void {
    expect(fs.existsSync(path.join(target, ".xray/state/hotpack.json"))).toBe(false);
    expect(fs.existsSync(path.join(target, ".xray/state/hotpack-artifacts"))).toBe(false);
    expect(json(path.join(target, "package.json")).dependencies).toEqual({ "0xray": core, "@0xray/grok-bot": bot });
    expect(json(path.join(target, "node_modules/0xray/package.json")).version).toBe(core);
    expect(json(path.join(target, "node_modules/@0xray/grok-bot/package.json")).version).toBe(bot);
    expect(json(path.join(target, ".xray/state/hotpack-graduated.json")).kind).toBe("graduated");
  }

  beforeAll(async () => {
    work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-1521-")));
    env = environment(work, true);
    const source = path.join(work, "source");
    template = path.join(work, "template");
    releases = path.join(work, "releases");
    fs.mkdirSync(releases);
    init(source);
    putJson(path.join(source, "package.json"), { name: "0xray", version: "4.2.6", files: ["scripts/", "dist/", "marker.txt"] });
    put(path.join(source, "marker.txt"), "hotpack\n");
    put(path.join(source, "scripts/node/wear-cursor-hooks.cjs"),
      'const fs=require("fs"),path=require("path");fs.writeFileSync(path.join(process.argv[2],"worn.txt"),fs.readFileSync(path.join(__dirname,"../../marker.txt")));\n');
    put(path.join(source, "scripts/node/hotpack.cjs"), "// hotpack engine\n");
    put(path.join(source, "dist/cli/index.js"), 'console.log("doctor ok");\n');
    putJson(path.join(source, "grok-bot/package.json"), { name: "@0xray/grok-bot", version: "0.1.42", files: ["lib/"] });
    put(path.join(source, "grok-bot/lib/hotpack.cjs"), "// hotpack engine\n");
    put(path.join(source, ".gitignore"), "node_modules/\n.xray/state/\n");
    commit(source);
    const c = hpOk(["cut", "--dir", source, "--with-grok-bot"]);
    init(template);
    hpOk(["wear", c.out, "--dir", template, "--seat", "forge"]);
    worn = json(path.join(template, ".xray/state/hotpack.json"));

    const server = [
      'const http=require("http"),fs=require("fs"),path=require("path");',
      'const root=process.argv[1];',
      'const s=http.createServer((req,res)=>{',
      'const u=decodeURIComponent((req.url||"").split("?")[0]);',
      'const db=JSON.parse(fs.readFileSync(path.join(root,"registry.json"),"utf8"));',
      'if(db[u.slice(1)]){res.setHeader("content-type","application/json");res.end(JSON.stringify(db[u.slice(1)]));return;}',
      'if(u.startsWith("/tarballs/")){const f=path.join(root,path.basename(u));if(fs.existsSync(f)){res.end(fs.readFileSync(f));return;}}',
      'res.statusCode=404;res.end(JSON.stringify({error:"not found"}));',
      '});',
      's.listen(0,"127.0.0.1",()=>console.log(s.address().port));',
    ].join("\n");
    putJson(path.join(releases, "registry.json"), {});
    registry = spawn(process.execPath, ["-e", server, releases], { stdio: ["ignore", "pipe", "inherit"] });
    const port = await new Promise<string>((resolve, reject) => {
      registry!.stdout!.once("data", (d) => resolve(String(d).trim()));
      registry!.once("error", reject);
      registry!.once("exit", (code) => reject(new Error("registry exited " + code)));
    });
    url = "http://127.0.0.1:" + port + "/";
    delete env.npm_config_offline;
    env.npm_config_registry = url;
  }, 60000);

  beforeEach(() => {
    target = path.join(work, "seat");
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(template, target, { recursive: true, verbatimSymlinks: true });
    publish();
  });

  afterAll(() => {
    if (registry) registry.kill();
    if (work) fs.rmSync(work, { recursive: true, force: true });
  });

  it("previews resolved releases as JSON and text without changing the seat", () => {
    const before = snapshot();
    const r = graduate(["--dry-run", "--json"]);
    expect(r.code, r.all).toBe(0);
    const plan = JSON.parse(r.out);
    expect(plan).toMatchObject({ ok: true, kind: "graduate-plan", dryRun: true, registry: url });
    expect(plan.packages).toHaveLength(2);
    for (const [i, name] of names.entries()) {
      const version = i === 0 ? "5.0.0" : "0.1.43";
      const data = fs.readFileSync(path.join(releases, filename(name, version)));
      expect(plan.packages[i]).toMatchObject({
        name,
        version,
        tarball: url + "tarballs/" + filename(name, version),
        integrity: integrity(data),
        sha256: sha(data),
        previousVersion: worn.packages.find((p: any) => p.name === name).version,
        previousSha256: worn.packages.find((p: any) => p.name === name).sha256,
        comparison: "newer",
        ok: true,
      });
    }
    const text = graduate(["--dry-run"], grok);
    expect(text.code, text.all).toBe(0);
    for (const p of plan.packages) {
      expect(text.out).toContain(p.name + "@" + p.version);
      expect(text.out).toContain(p.tarball);
      expect(text.out).toContain(p.integrity);
    }
    expect(text.out).toMatch(/dry.run/i);
    expect(snapshot()).toEqual(before);
  });

  it.each([
    ["same version with a different hash", "4.2.6", "0.1.43", "0xray"],
    ["older version", "4.2.5", "0.1.43", "0xray"],
    ["same grok-bot version", "5.0.0", "0.1.42", "@0xray/grok-bot"],
    ["older grok-bot version", "5.0.0", "0.1.41", "@0xray/grok-bot"],
  ])("refuses %s and leaves the seat untouched", (_label, core, bot, blocked) => {
    publish(core, bot);
    const before = snapshot();
    const r = graduate();
    expect(r.code, r.all).not.toBe(0);
    expect(r.err).toContain(blocked);
    expect(r.err).toMatch(/silently downgrade/i);
    expect(r.err).toContain("--allow-downgrade");
    expect(snapshot()).toEqual(before);

    const preview = graduate(["--dry-run", "--json"]);
    expect(preview.code, preview.all).not.toBe(0);
    const plan = JSON.parse(preview.out);
    expect(plan).toMatchObject({ ok: false, dryRun: true });
    expect(plan.packages.find((p: any) => p.name === blocked)).toMatchObject({ ok: false, hashChanged: true });
    expect(snapshot()).toEqual(before);
  });

  it.each([
    ["4.2.6", "0.1.42"],
    ["4.2.5", "0.1.41"],
  ])("allows an explicit downgrade to %s and %s", (core, bot) => {
    publish(core, bot);
    const before = snapshot();
    const preview = graduate(["--dry-run", "--allow-downgrade", "--json"]);
    expect(preview.code, preview.all).toBe(0);
    expect(JSON.parse(preview.out)).toMatchObject({ ok: true, dryRun: true });
    expect(snapshot()).toEqual(before);
    const r = graduate(["--allow-downgrade", "--json"]);
    expect(r.code, r.all).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, kind: "graduated" });
    expectGraduated(core, bot);
  });

  it("limits --allow-same-version to equal versions", () => {
    publish("4.2.5", "0.1.43");
    const before = snapshot();
    const older = graduate(["--allow-same-version"]);
    expect(older.code, older.all).not.toBe(0);
    expect(snapshot()).toEqual(before);

    publish("4.2.6", "0.1.42");
    const same = graduate(["--allow-same-version", "--version", "4.2.6", "--grok-bot-version", "0.1.42", "--json"]);
    expect(same.code, same.all).toBe(0);
    expectGraduated("4.2.6", "0.1.42");
  });

  it("graduates normally to strictly higher registry versions", () => {
    const r = graduate(["--json"]);
    expect(r.code, r.all).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, kind: "graduated", integrity: "verified" });
    expectGraduated("5.0.0", "0.1.43");
  });

  it("uses semantic version precedence, including prereleases and build metadata", () => {
    const before = snapshot();
    const stateFile = path.join(target, ".xray/state/hotpack.json");
    const originalState = fs.readFileSync(stateFile);
    const buildState = json(stateFile);
    buildState.packages.find((p: any) => p.name === "0xray").version = "4.2.6+build.1";
    putJson(stateFile, buildState);
    const build = graduate(["--dry-run", "--json", "--version", "4.2.6"]);
    expect(build.code, build.all).not.toBe(0);
    expect(JSON.parse(build.out).packages[0].comparison).toBe("same");

    buildState.packages.find((p: any) => p.name === "0xray").version = "4.2.7";
    putJson(stateFile, buildState);
    const pre = graduate(["--dry-run", "--json", "--version", "4.2.7-rc.1"]);
    expect(pre.code, pre.all).not.toBe(0);
    expect(JSON.parse(pre.out).packages[0].comparison).toBe("older");
    fs.writeFileSync(stateFile, originalState);
    const newerPre = graduate(["--dry-run", "--json", "--version", "4.2.7-rc.1"]);
    expect(newerPre.code, newerPre.all).toBe(0);
    expect(JSON.parse(newerPre.out).packages[0].comparison).toBe("newer");

    const numeric = graduate(["--dry-run", "--json", "--version", "4.10.0"]);
    expect(numeric.code, numeric.all).toBe(0);
    expect(JSON.parse(numeric.out).packages[0].comparison).toBe("newer");

    const state = json(stateFile);
    state.packages.find((p: any) => p.name === "0xray").version = "4.9.0";
    putJson(stateFile, state);
    const older = graduate(["--dry-run", "--json", "--version", "4.2.7"]);
    expect(older.code, older.all).not.toBe(0);
    expect(JSON.parse(older.out).packages[0].comparison).toBe("older");
    const newer = graduate(["--dry-run", "--json", "--version", "4.10.0"]);
    expect(newer.code, newer.all).toBe(0);
    fs.writeFileSync(stateFile, originalState);
    expect(snapshot()).toEqual(before);
  });

  it("refuses a newer release that drops the hotpack engine", () => {
    publish("5.0.0", "0.1.43", { compatible: false });
    const before = snapshot();
    const r = graduate();
    expect(r.code, r.all).not.toBe(0);
    expect(r.err).toMatch(/incompatible/i);
    expect(r.err).toContain("scripts/node/hotpack.cjs");
    const preview = graduate(["--dry-run", "--json"]);
    expect(preview.code, preview.all).not.toBe(0);
    expect(JSON.parse(preview.out).packages[0]).toMatchObject({ ok: false, compatible: false });
    expect(snapshot()).toEqual(before);
  });

  it("fails closed on invalid recorded versions and never bypasses integrity", () => {
    publish("4.2.6", "0.1.42", { badIntegrity: true });
    let before = snapshot();
    for (const flags of [["--allow-downgrade"], ["--dry-run", "--allow-downgrade", "--json"]]) {
      const r = graduate(flags);
      expect(r.code, r.all).not.toBe(0);
      expect(r.err).toMatch(/integrity mismatch|EINTEGRITY/);
      expect(snapshot()).toEqual(before);
    }
    publish();
    const stateFile = path.join(target, ".xray/state/hotpack.json");
    const state = json(stateFile);
    delete state.packages[0].version;
    putJson(stateFile, state);
    before = snapshot();
    const invalid = graduate(["--allow-downgrade"]);
    expect(invalid.code, invalid.all).not.toBe(0);
    expect(invalid.err).toMatch(/invalid.*version/i);
    expect(snapshot()).toEqual(before);
  });

  it("documents the graduate options and rejects them on other commands", () => {
    const help = exec(process.execPath, [cli, "hotpack", "graduate", "--help"], work);
    expect(help.code).toBe(0);
    for (const flag of ["--dry-run", "--allow-downgrade", "--allow-same-version"]) expect(help.out).toContain(flag);
    const before = snapshot();
    const wrong = hp(["status", "--dir", target, "--dry-run"]);
    expect(wrong.code).not.toBe(0);
    const valued = graduate(["--dry-run=false"]);
    expect(valued.code).not.toBe(0);
    expect(snapshot()).toEqual(before);
  });
});
