import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const cli = path.join(repoRoot, "dist/cli/index.js");

function put(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(root)) return out;
  const walk = (dir: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const abs = path.join(dir, name);
      const rel = path.relative(root, abs).split(path.sep).join("/");
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) out[rel] = "symlink:" + fs.readlinkSync(abs);
      else if (st.isDirectory()) {
        out[rel] = "directory:" + (st.mode & 0o7777);
        walk(abs);
      } else {
        out[rel] = "file:" + (st.mode & 0o7777) + ":" + fs.readFileSync(abs).toString("base64");
      }
    }
  };
  walk(root);
  return out;
}

const legacy = 'XRAY_AI_PATH="/tmp" node node_modules/0xray/dist/integrations/cursor/hooks/pre-tool-use.js';

describe("hotpack failed wear rollback and trust (#1520)", { retry: 0, timeout: 120000 }, () => {
  let base: string;
  let work: string;
  let home: string;
  let target: string;
  let pack: string;
  let legacyPack: string;
  let env: NodeJS.ProcessEnv;

  function exec(cmd: string, args: string[], cwd: string) {
    const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return { code: r.status, out: r.stdout || "", err: r.stderr || "", all: (r.stdout || "") + (r.stderr || "") };
  }
  function must(cmd: string, args: string[], cwd: string): string {
    const r = exec(cmd, args, cwd);
    if (r.code !== 0) throw new Error(cmd + " " + args.join(" ") + " failed (" + r.code + "):\n" + r.all);
    return r.out;
  }
  function wear(dir = target, artifact = pack) {
    return exec(process.execPath, [cli, "hotpack", "wear", artifact, "--dir", dir, "--seat", "forge", "--json"], work);
  }
  const trustFile = () => path.join(home, ".grok", "trusted_folders.toml");

  function cutFixture(name: string, oldPackage = false): string {
    const source = path.join(base, name);
    fs.mkdirSync(source, { recursive: true });
    must("git", ["init", "-q", "-b", "main"], source);
    put(path.join(source, "package.json"), JSON.stringify({
      name: "0xray",
      version: "1.0.0",
      files: ["scripts/", "dist/", "AGENTS-consumer.md"],
    }));
    put(path.join(source, ".gitignore"), "node_modules/\n.xray/\n");

    const files = must("git", ["ls-files", "-z", "scripts/node", "scripts/foundry", "scripts/mjs"], repoRoot)
      .split("\0").filter(Boolean);
    for (const rel of files) {
      const from = path.join(repoRoot, rel);
      if (!fs.existsSync(from) || !fs.lstatSync(from).isFile()) continue;
      put(path.join(source, rel), fs.readFileSync(from));
    }
    const hooks = path.join(repoRoot, "src/integrations/cursor/hooks");
    for (const name of fs.readdirSync(hooks)) {
      if (name.endsWith(".sh") || name === "hooks.json") {
        put(path.join(source, "dist/integrations/cursor/hooks", name), fs.readFileSync(path.join(hooks, name)));
      }
    }
    put(path.join(source, "AGENTS-consumer.md"), "# Consumer\n");
    // The Grok bridge only registers trust when the package ships a Grok plugin.
    fs.cpSync(path.join(repoRoot, "src/integrations/grok/plugin/0xray"), path.join(source, "src/integrations/grok/plugin/0xray"), { recursive: true });
    const pkg = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
    pkg.files.push("src/integrations/grok/plugin/");
    put(path.join(source, "package.json"), JSON.stringify(pkg));

    if (oldPackage) {
      // Older hotpacks have no preflight hook for the engine and write trust immediately.
      fs.rmSync(path.join(source, "scripts/node/cursor-legacy-hooks.cjs"), { force: true });
      put(path.join(source, "scripts/node/wear-cursor-hooks.cjs"), [
        'const fs=require("fs"),path=require("path");',
        'const t=path.resolve(process.argv[2]);',
        'fs.mkdirSync(path.join(t,"node_modules","transitive-dep"),{recursive:true});',
        'fs.writeFileSync(path.join(t,"node_modules","transitive-dep","index.js"),"dep");',
        'fs.symlinkSync(path.join(t,"node_modules","0xray","dist"),path.join(t,"dist"));',
        'fs.symlinkSync(path.join(t,"node_modules","0xray","scripts"),path.join(t,"scripts"));',
        'fs.writeFileSync(path.join(t,".mcp.json"),"changed");',
        'const h=path.join(process.env.HOME,".grok");fs.mkdirSync(h,{recursive:true});',
        'fs.appendFileSync(path.join(h,"trusted_folders.toml"),"[folders."+JSON.stringify(t)+"]\\ntrusted = true\\n");',
      ].join("\n"));
    }

    put(path.join(source, "dist/cli/index.js"), [
      'const fs=require("fs"),path=require("path");',
      'const trust=path.join(process.env.HOME,".grok","trusted_folders.toml");',
      'fs.writeFileSync(path.join(process.env.HOME,"doctor-observation"),fs.existsSync(trust)?fs.readFileSync(trust,"utf8"):"<absent>");',
      'if(fs.existsSync(path.join(process.cwd(),"fail-doctor"))||process.env.HOTPACK_TEST_FAIL_DOCTOR==="1"){',
      '  fs.writeFileSync(path.join(process.cwd(),"generated-by-doctor"),"partial");',
      '  console.error("doctor failed");process.exit(1);',
      '}',
      'console.log("doctor ok");',
    ].join("\n"));

    must("git", ["add", "-A"], source);
    must("git", ["-c", "user.name=Hotpack Test", "-c", "user.email=hotpack@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "fixture"], source);
    const out = path.join(base, name + "-pack");
    must(process.execPath, [cli, "hotpack", "cut", "--dir", source, "--out", out, "--json"], base);
    return out;
  }

  function setEnv(dir: string): void {
    home = path.join(dir, "home");
    fs.mkdirSync(home, { recursive: true });
    env = {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      FOUNDRY_MACHINE_HOME: home,
      npm_config_cache: path.join(base, "npm-cache"),
      npm_config_userconfig: path.join(base, "user.npmrc"),
      npm_config_globalconfig: path.join(base, "global.npmrc"),
      npm_config_fund: "false",
      npm_config_audit: "false",
      npm_config_offline: "true",
      npm_config_update_notifier: "false",
      npm_config_fetch_retries: "0",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CEILING_DIRECTORIES: dir,
    };
    for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "XRAY_SEAT", "CURSOR_PROJECT_DIR", "XRAY_MACHINE_BRIDGES", "XRAY_HOTPACK_DEFER_TRUST"]) delete env[key];
  }

  beforeAll(() => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-1520-")));
    setEnv(base);
    pack = cutFixture("source");
    legacyPack = cutFixture("older-source", true);
  }, 120000);

  afterAll(() => {
    if (base) fs.rmSync(base, { recursive: true, force: true });
  });

  beforeEach(() => {
    work = fs.realpathSync(fs.mkdtempSync(path.join(base, "case-")));
    setEnv(work);
    target = path.join(work, "seat");
    fs.mkdirSync(target);
  });

  afterEach(() => {
    if (work) fs.rmSync(work, { recursive: true, force: true });
  });

  function expectNoNewTrust(): void {
    const text = fs.existsSync(trustFile()) ? fs.readFileSync(trustFile(), "utf8") : "";
    expect(text).not.toContain(target);
    expect(text).not.toContain("trusted = true");
  }

  it.each([
    ["git", true],
    ["non-git", false],
  ])("refuses a user-modified legacy Cursor hook in a %s directory without leaving files or trust", (_name, isGit) => {
    if (isGit) must("git", ["init", "-q"], target);
    put(path.join(target, ".cursor/hooks.json"), JSON.stringify({
      version: 1,
      hooks: { preToolUse: [{ command: legacy + " && ./my-hook.sh" }] },
    }, null, 2) + "\n");
    put(path.join(target, "user.txt"), "keep me\n");
    const before = tree(target);
    const homeBefore = tree(home);

    const r = wear();
    expect(r.code, r.all).not.toBe(0);
    expect(r.all).toMatch(/user-modified legacy XRAY_AI_PATH=/);
    expect(tree(target)).toEqual(before);
    for (const link of ["dist", "scripts"]) {
      expect(() => fs.lstatSync(path.join(target, link))).toThrow();
    }
    expectNoNewTrust();
    expect(tree(home)).toEqual(homeBefore);
  });

  it.each([
    ["git", true],
    ["non-git", false],
  ])("restores an existing %s target and trust file when doctor fails", (_name, isGit) => {
    if (isGit) must("git", ["init", "-q"], target);
    put(path.join(target, "package.json"), JSON.stringify({ name: "consumer", version: "1.0.0", private: true }) + "\n");
    put(path.join(target, "AGENTS.md"), "user instructions\n");
    put(path.join(target, ".mcp.json"), '{"mcpServers":{}}\n');
    put(path.join(target, ".xray/state/NOTES.md"), "user notes\n");
    put(path.join(target, "node_modules/existing-dep/index.js"), "existing dependency\n");
    put(path.join(target, "fail-doctor"), "1");
    fs.mkdirSync(path.join(target, "empty-dir"));
    const outside = path.join(work, "outside");
    put(path.join(outside, "keep.txt"), "outside\n");
    fs.symlinkSync(outside, path.join(target, "external-link"));
    fs.symlinkSync("missing", path.join(target, "dangling-link"));
    put(trustFile(), '# existing trust\n[folders."/some/other/project"]\ntrusted = true\n');
    fs.chmodSync(trustFile(), 0o600);

    const before = tree(target);
    const trustBefore = fs.readFileSync(trustFile());
    const outsideBefore = tree(outside);

    const r = wear();
    expect(r.code, r.all).not.toBe(0);
    expect(r.all).toMatch(/doctor failed/);
    expect(fs.readFileSync(path.join(home, "doctor-observation"), "utf8")).toBe(trustBefore.toString("utf8"));
    expect(tree(target)).toEqual(before);
    expect(fs.readFileSync(trustFile())).toEqual(trustBefore);
    expect(fs.statSync(trustFile()).mode & 0o777).toBe(0o600);
    expect(tree(outside)).toEqual(outsideBefore);
  });

  it("removes a newly created target and does not create trust when the first wear fails late", () => {
    fs.rmSync(target, { recursive: true });
    const nested = path.join(work, "new-parent", "seat");
    env.HOTPACK_TEST_FAIL_DOCTOR = "1";
    const r = wear(nested);
    expect(r.code, r.all).not.toBe(0);
    expect(r.all).toMatch(/doctor failed/);
    expect(fs.existsSync(path.join(work, "new-parent"))).toBe(false);
    expect(fs.readFileSync(path.join(home, "doctor-observation"), "utf8")).toBe("<absent>");
    expectNoNewTrust();
    expect(fs.existsSync(path.join(home, ".grok"))).toBe(false);
  });

  it("rolls back an older hotpack that writes trust before doctor fails", () => {
    must("git", ["init", "-q"], target);
    put(path.join(target, "fail-doctor"), "1");
    put(path.join(target, ".mcp.json"), "original\n");
    const before = tree(target);
    const r = wear(target, legacyPack);
    expect(r.code, r.all).not.toBe(0);
    expect(r.all).toMatch(/doctor failed/);
    expect(fs.readFileSync(path.join(home, "doctor-observation"), "utf8")).toContain("trusted = true");
    expect(tree(target)).toEqual(before);
    expectNoNewTrust();
    expect(fs.existsSync(path.join(home, ".grok"))).toBe(false);
  });

  it("restores shared git excludes when wearing into a linked worktree fails", () => {
    const main = path.join(work, "main");
    fs.mkdirSync(main);
    must("git", ["init", "-q", "-b", "main"], main);
    put(path.join(main, "README.md"), "main\n");
    must("git", ["add", "-A"], main);
    must("git", ["-c", "user.name=Hotpack Test", "-c", "user.email=hotpack@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "fixture"], main);
    fs.rmSync(target, { recursive: true });
    must("git", ["worktree", "add", "-q", "-b", "seat", target], main);
    put(path.join(target, "fail-doctor"), "1");
    const before = tree(target);
    const exclude = path.join(main, ".git/info/exclude");
    const excludeBefore = fs.readFileSync(exclude);

    const r = wear();
    expect(r.code, r.all).not.toBe(0);
    expect(r.all).toMatch(/doctor failed/);
    expect(tree(target)).toEqual(before);
    expect(fs.readFileSync(exclude)).toEqual(excludeBefore);
    expectNoNewTrust();
  });

  it("grants trust after a successful wear and migrates known legacy hooks", () => {
    must("git", ["init", "-q"], target);
    put(path.join(target, ".cursor/hooks.json"), JSON.stringify({
      version: 1,
      hooks: { preToolUse: [{ command: legacy }] },
    }));
    const r = wear();
    expect(r.code, r.all).toBe(0);
    expect(fs.readFileSync(path.join(home, "doctor-observation"), "utf8")).toBe("<absent>");
    expect(fs.readFileSync(trustFile(), "utf8")).toContain(target);
    expect(fs.readFileSync(trustFile(), "utf8")).toContain("trusted = true");
    expect(fs.readFileSync(path.join(target, ".cursor/hooks.json"), "utf8")).not.toContain("XRAY_AI_PATH=");
    expect(fs.readdirSync(path.join(target, ".xray/state")).filter((n) => n.includes("hotpack-transaction") || n === "hotpack.lock")).toEqual([]);
  });
});
