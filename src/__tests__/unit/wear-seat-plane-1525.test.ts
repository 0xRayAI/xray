import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const requireCjs = createRequire(import.meta.url);
const suit = requireCjs(path.join(repoRoot, "scripts/node/suit-seat.cjs"));

let work: string;
let source: string;
let packed: string;
let env: NodeJS.ProcessEnv;
let counter = 0;

function put(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function putJson(file: string, value: unknown): void {
  put(file, JSON.stringify(value, null, 2) + "\n");
}
function must(cmd: string, args: string[], cwd: string, e: NodeJS.ProcessEnv = env): string {
  const r = spawnSync(cmd, args, { cwd, env: e, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(cmd + " " + args.join(" ") + " failed (" + r.status + "):\n" + r.stdout + r.stderr);
  return r.stdout;
}
function project(plant = "mill"): string {
  const dir = path.join(work, "project-" + ++counter);
  putJson(path.join(dir, "package.json"), { name: "consumer", version: "0.0.0", private: true });
  putJson(path.join(dir, ".xray", "foundry-inventory.json"), { plant: [plant] });
  return dir;
}
function station(dir: string): string {
  return path.join(dir, ".xray", "state", "STATION.md");
}
function planes(dir: string): string[] {
  return fs.readFileSync(station(dir), "utf8").split(/\r?\n/).filter((line) => line.trim().startsWith("Plane:"));
}
function wear(dir: string, seat?: string, e: NodeJS.ProcessEnv = env): void {
  const args = [path.join(repoRoot, "scripts/node/hotpack.cjs"), "wear", packed, "--dir", dir, "--json"];
  if (seat) args.push("--seat", seat);
  must(process.execPath, args, work, e);
}

const expected: Record<string, string> = {
  forge: "integration",
  critic: "integration",
  rivet: "integration",
  mill: "integration",
  arch1: "integration",
  dynamo: "integration",
  herald: "distribution",
  magnet: "distribution",
  near: "distribution",
  nibbler: "distribution",
  sound: "distribution",
  lookout: "distribution",
  voice: "distribution",
  "x-growth": "distribution",
  blinky: "core",
  sync: "core",
};

describe("wear seat-to-plane mapping (#1525)", { retry: 0, timeout: 60000 }, () => {
  beforeAll(() => {
    work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-seat-plane-1525-")));
    const home = path.join(work, "home");
    fs.mkdirSync(home);
    env = {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      FOUNDRY_MACHINE_HOME: home,
      npm_config_cache: path.join(work, "npm-cache"),
      npm_config_userconfig: path.join(work, "user.npmrc"),
      npm_config_globalconfig: path.join(work, "global.npmrc"),
      npm_config_offline: "true",
      npm_config_fund: "false",
      npm_config_audit: "false",
      npm_config_update_notifier: "false",
      GIT_CONFIG_NOSYSTEM: "1",
    };
    for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "XRAY_SEAT", "XRAY_WEAR_SEAT"]) delete env[key];

    // Keep real packing, but install the local tarball without repeated npm resolution.
    const bin = path.join(work, "bin");
    const realNpm = must("which", ["npm"], work).trim();
    put(path.join(bin, "npm"), [
      "#!" + process.execPath,
      'const fs=require("fs"),path=require("path"),cp=require("child_process");',
      "const args=process.argv.slice(2);",
      'if(args[0]==="install"){',
      '  for(const arg of args.slice(1)){',
      '    if(!arg.endsWith(".tgz"))continue;',
      '    const dest=path.join(process.cwd(),"node_modules","0xray");',
      '    fs.mkdirSync(dest,{recursive:true});',
      '    cp.execFileSync("tar",["-xzf",arg,"-C",dest,"--strip-components=1"]);',
      "  }",
      "}else{",
      "  const r=cp.spawnSync(" + JSON.stringify(realNpm) + ',args,{stdio:"inherit"});',
      "  process.exit(r.status===null?1:r.status);",
      "}",
      "",
    ].join("\n"));
    fs.chmodSync(path.join(bin, "npm"), 0o755);
    env.PATH = bin + path.delimiter + (env.PATH || "");

    source = path.join(work, "source");
    putJson(path.join(source, "package.json"), { name: "0xray", version: "1.0.0", files: ["scripts/", "dist/"] });
    for (const rel of ["scripts/node/suit-seat.cjs", "scripts/foundry/mill-plant.cjs"]) {
      put(path.join(source, rel), fs.readFileSync(path.join(repoRoot, rel), "utf8"));
    }
    put(path.join(source, "scripts/node/wear-cursor-hooks.cjs"),
      'const path=require("path");require("./suit-seat.cjs").seedSuitPages(path.resolve(process.argv[2]),path.resolve(__dirname,"../.."));\n');
    put(path.join(source, "dist/cli/index.js"), 'console.log("doctor ok");\n');
    put(path.join(source, ".gitignore"), "node_modules/\n.xray/state/\n");
    must("git", ["init", "-q", "-b", "main"], source);
    must("git", ["add", "-A"], source);
    must("git", ["-c", "user.name=Wear Test", "-c", "user.email=wear@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "fixture"], source);
    packed = JSON.parse(must(process.execPath, [path.join(repoRoot, "scripts/node/hotpack.cjs"), "cut", "--dir", source, "--json"], work)).out;
  }, 60000);

  afterAll(() => {
    if (work) fs.rmSync(work, { recursive: true, force: true });
  });

  it.each(["herald", "critic", "forge", "rivet"])("--seat %s writes its canonical plane", (seat) => {
    const dir = project("mill");
    wear(dir, seat);
    expect(planes(dir)).toEqual(["Plane: " + expected[seat]]);
  });

  it("writes distribution for an existing Herald card without a Plane line", () => {
    const dir = project("herald");
    put(station(dir), "# Station\n\nIntent: keep this\nWorking: history\n");
    wear(dir, "herald", { ...env, XRAY_SEAT: "forge" });
    expect(planes(dir)).toEqual(["Plane: distribution"]);
    expect(fs.readFileSync(station(dir), "utf8")).toContain("Working: history\n");
  });

  it("re-wears without duplicating Plane lines and repairs the old dev fallback", () => {
    const dir = project("herald");
    wear(dir, "herald");
    const first = fs.readFileSync(station(dir), "utf8");
    wear(dir, "herald");
    expect(fs.readFileSync(station(dir), "utf8")).toBe(first);
    expect(planes(dir)).toEqual(["Plane: distribution"]);

    put(station(dir), "# Station\r\n\r\nIntent: keep this\r\nPlane: dev\r\nWorking: history\r\n");
    wear(dir, "herald");
    expect(fs.readFileSync(station(dir), "utf8")).toBe("# Station\r\n\r\nIntent: keep this\r\nPlane: distribution\r\nWorking: history\r\n");

    put(station(dir), "# Station\n\nIntent: keep this\nPlane: live\nWorking: history\n");
    wear(dir, "forge");
    wear(dir, "forge");
    expect(fs.readFileSync(station(dir), "utf8")).toBe("# Station\n\nIntent: keep this\nPlane: live\nWorking: history\n");
  });

  it("maps every canonical seat and agrees with the fleet routing roster", () => {
    const routing = JSON.parse(fs.readFileSync(path.join(repoRoot, "house/live/feed/routing/inbox-roles.json"), "utf8")).routing;
    const roster = JSON.parse(fs.readFileSync(path.join(repoRoot, "house/live/feed/fleet-roster.json"), "utf8"));
    const translate: Record<string, string> = { eng: "integration", dist: "distribution", core: "core" };
    for (const seat of roster.seats as string[]) expect(expected[seat], seat).toBeTruthy();
    for (const [seat, entry] of Object.entries(routing) as [string, { plane: string }][]) {
      expect(expected[seat], seat).toBe(translate[entry.plane]);
    }
    for (const [seat, plane] of Object.entries(expected)) {
      const dir = project(seat === "herald" ? "herald" : "mill");
      putJson(path.join(dir, ".xray", "state", "hotpack.json"), { kind: "hotpack", seat });
      suit.seedSuitPages(dir, source);
      expect(planes(dir), seat).toEqual(["Plane: " + plane]);
      suit.seedSuitPages(dir, source);
      expect(planes(dir), seat).toEqual(["Plane: " + plane]);
    }
  });

  it("uses recorded seats and the Herald plant during ordinary wear", () => {
    const herald = project("herald");
    suit.seedSuitPages(herald, source);
    expect(planes(herald)).toEqual(["Plane: distribution"]);

    const graduated = project();
    putJson(path.join(graduated, ".xray", "state", "hotpack-graduated.json"), { kind: "graduated", seat: "herald" });
    suit.seedSuitPages(graduated, source);
    expect(planes(graduated)).toEqual(["Plane: distribution"]);

    const upskill = project();
    putJson(path.join(upskill, ".xray", "upskill-lock.json"), { seat: "lookout" });
    suit.seedSuitPages(upskill, source);
    expect(planes(upskill)).toEqual(["Plane: distribution"]);
  });

  it("keeps existing behavior for unknown seats and preserves an indented Plane line", () => {
    const unknown = project("mill");
    putJson(path.join(unknown, ".xray", "state", "hotpack.json"), { kind: "hotpack", seat: "custom-seat" });
    suit.seedSuitPages(unknown, source);
    expect(planes(unknown)).toEqual(["Plane: integration"]);

    const plain = project("custom-plant");
    suit.seedSuitPages(plain, source);
    expect(planes(plain)).toEqual(["Plane: dev"]);

    const indented = project("herald");
    put(station(indented), "# Station\n\n  Plane: distribution\n");
    suit.seedSuitPages(indented, source);
    expect(planes(indented)).toEqual(["  Plane: distribution"]);
  });
});
