import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const cli = path.join(root, "dist/cli/index.js");

let base: string;
let home: string;
let project: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-day0-1535-")));
  home = path.join(base, "home");
  project = path.join(base, "project");
  const tmp = path.join(base, "tmp");
  for (const dir of [home, project, tmp]) fs.mkdirSync(dir);
  env = {
    PATH: [path.dirname(process.execPath), "/usr/local/bin", "/usr/bin", "/bin"].join(path.delimiter),
    HOME: home,
    USERPROFILE: home,
    TMPDIR: tmp,
    LANG: "C.UTF-8",
    NO_COLOR: "1",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: base,
  };
});

afterEach(() => {
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

function run(...args: string[]) {
  const local = path.join(project, "node_modules", "0xray", "dist", "cli", "index.js");
  const r = spawnSync(process.execPath, [fs.existsSync(local) ? local : cli, ...args], {
    cwd: project,
    env,
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", all: (r.stdout || "") + (r.stderr || "") };
}

function ok(...args: string[]) {
  const r = run(...args);
  expect(r.status, `0xray ${args.join(" ")}\n${r.all}`).toBe(0);
  return r;
}

function installPackage() {
  const pkg = path.join(project, "node_modules", "0xray");
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(project, "package.json"), JSON.stringify({ name: "consumer", private: true }));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { files: string[] };
  const entries = ["package.json", ...manifest.files.filter((f) => !f.startsWith("!"))];
  for (const entry of entries) {
    const from = path.join(root, entry);
    const to = path.join(pkg, entry);
    if (!fs.existsSync(from) || fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, {
      recursive: true,
      filter: (src) => !src.endsWith(".map") && !src.includes("__pycache__"),
    });
  }
  const deps = fs.realpathSync(path.join(root, "node_modules"));
  for (const dep of fs.readdirSync(deps)) {
    if (dep === "0xray" || dep === ".bin" || dep === ".cache") continue;
    fs.symlinkSync(path.join(deps, dep), path.join(project, "node_modules", dep));
  }
}

const INTERNAL = /leftover init\.sh|init\.sh leftover|Mac init\.sh|fastened|missing plant|repertoire organ|Durable has no Hold|REQUIRED_PACK_PATHS|exo dogfood|Same organ as look|LENS\.md|Chat is not a receipt|Dist GO|solar witness|Critic Strict PASS|Suit v5/i;

function expectClean(text: string) {
  expect(text).not.toMatch(INTERNAL);
  expect(text).not.toMatch(/(?:npx|npm install|npm i)\s+xray(?:\s|$)/);
  expect(text).not.toMatch(/Agent Fleet(?: template)?\s+v?\d/i);
}

describe("#1535 Day-0 external user CLI surface", { retry: 0, timeout: 120000 }, () => {
  it("leads top-level help with the Day-0 workflow in plain English", () => {
    const help = ok("--help").stdout;
    const start = help.indexOf("Day-0 Quick Start:");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(start).toBeLessThan(help.indexOf("Options:"));
    const end = help.indexOf("Options:");
    const quick = help.slice(start, end);
    const order = ["wear", "doctor", "validate", "status", "upskill", "hotpack", "unwear"];
    let previous = -1;
    for (const name of order) {
      const match = new RegExp(`npx 0xray ${name}\\s+\\S`).exec(quick);
      expect(match, name).not.toBeNull();
      expect(match!.index, name).toBeGreaterThan(previous);
      previous = match!.index;
    }
    expect(quick).toContain("npm install 0xray@latest");
    expect(help).toContain("Setup and integrations:");
    expect(help).toContain("Monitoring and diagnostics:");
    expect(help).toContain("Skills and MCP servers:");
    expect(help).toContain("Advanced commands:");
    expectClean(help);
    expect(ok("help").stdout).toBe(help);
  });

  it("explains upskill and hotpack without internal fleet terminology", () => {
    const upskill = ok("upskill", "--help").stdout;
    const hotpack = ok("hotpack", "--help").stdout;
    expectClean(upskill + hotpack);
    expect(upskill).toContain("npx 0xray upskill --dry-run");
    for (const flag of ["--dir", "--init", "--upgrade", "--dry-run", "--diff", "--seat", "--pin", "--overwrite-local", "--allow-downgrade", "--json"]) {
      expect(upskill).toContain(flag);
    }
    for (const sub of ["cut", "wear", "status", "doctor", "graduate"]) {
      expect(hotpack).toMatch(new RegExp(`^\\s+${sub}\\s`, "m"));
    }
    expect(hotpack).toContain("published");
    expect(hotpack).toContain("--json");
  });

  it.each(["git", "non-git"])("guides a cold user through wear, checks, status, and unwear in a %s project", (kind) => {
    if (kind === "git") {
      const init = spawnSync("git", ["init", "-q"], { cwd: project, env, encoding: "utf8" });
      expect(init.status, init.stderr).toBe(0);
    }
    installPackage();

    const before = ok("status").stdout;
    expect(before).toContain("0xray setup: Not set up");
    expect(before).toContain("npx 0xray wear");
    expect(before).not.toContain("⚠️");

    const beforeDoctor = ok("doctor").stdout;
    expect(beforeDoctor).toContain("Next: npx 0xray wear");
    expect(beforeDoctor).not.toContain("Framework is healthy");

    const beforeValidate = run("validate");
    expect(beforeValidate.status).toBe(1);
    expect(beforeValidate.stdout).toContain("Next: npx 0xray wear");
    expectClean(beforeValidate.all);

    const wear = ok("wear");
    expect(wear.stdout).toContain("0xray is set up in this project");
    expect(wear.stdout).toContain("Next: npx 0xray doctor");
    expect(wear.stderr).toBe("");
    expectClean(wear.all);
    expect(fs.existsSync(path.join(project, "house"))).toBe(false);

    const doctor = ok("doctor");
    expect(doctor.stdout).toContain("Next: npx 0xray validate");
    expectClean(doctor.all);

    const validate = ok("validate");
    expect(validate.stdout).toContain("Wear checks passed");
    expect(validate.stdout).toContain("Next: npx 0xray status");
    expectClean(validate.all);

    const status = ok("status");
    expect(status.stdout).toContain("0xray setup: Ready");
    expect(status.stdout).toContain("AGENTS.md");
    expect(status.stdout).not.toContain("⚠️");
    expectClean(status.all);

    const unwear = ok("unwear");
    expect(unwear.stderr).toBe("");
    expect(unwear.stdout).toContain("Restored Cursor hooks");
    expect(unwear.stdout).toContain("npx 0xray wear");
    expect(fs.existsSync(path.join(project, ".cursor", "hooks.json"))).toBe(false);

    const after = ok("status");
    expect(after.stdout).toContain("Cursor hooks: Restored or not installed");
    expectClean(after.all);
  });

  it("gives correct installation steps when 0xray is not installed locally", () => {
    const doctor = run("doctor");
    const validate = run("validate");
    expect(doctor.status).toBe(1);
    expect(validate.status).toBe(1);
    for (const r of [doctor, validate]) {
      expect(r.all).toContain("npm install 0xray@latest");
      expectClean(r.all);
    }
    expect(doctor.stdout).not.toContain("npx 0xray fix");
  });

  it("restores existing non-git hooks and refuses to overwrite later edits", () => {
    installPackage();
    const hooks = path.join(project, ".cursor", "hooks.json");
    fs.mkdirSync(path.dirname(hooks), { recursive: true });
    const original = '{\n  // keep my hooks\n  "version": 1,\n  "hooks": {}\n}\n';
    fs.writeFileSync(hooks, original);
    ok("wear");
    const worn = fs.readFileSync(hooks, "utf8");
    fs.writeFileSync(hooks, worn + "\n");
    const refused = run("unwear");
    expect(refused.status).toBe(1);
    expect(fs.readFileSync(hooks, "utf8")).toBe(worn + "\n");
    expect(fs.existsSync(path.join(project, ".xray", "state", "cursor-hook-wear", "meta.json"))).toBe(true);
    fs.writeFileSync(hooks, original === worn ? original : worn);
    ok("unwear");
    expect(fs.readFileSync(hooks, "utf8")).toBe(original);
  });
});
