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


describe("malformed Cursor hooks fail closed (#1532)", { retry: 0, timeout: 120000 }, () => {
  let base: string;
  let work: string;
  let home: string;
  let target: string;
  let pack: string;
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

  function cutFixture(name: string): string {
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
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "xray-hotpack-1532-")));
    setEnv(base);
    pack = cutFixture("source");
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

  function plainWear(dir = target): ReturnType<typeof exec> {
    const pkg = path.join(dir, "node_modules", "0xray");
    if (!fs.existsSync(pkg)) fs.cpSync(path.join(base, "source"), pkg, {
      recursive: true,
      filter: (from) => path.relative(path.join(base, "source"), from) !== ".git",
    });
    return exec(process.execPath, [path.join(pkg, "scripts/node/wear-cursor-hooks.cjs"), dir], dir);
  }

  const malformed: Array<[string, string]> = [
    ["invalid JSON", "not valid json"],
    ["empty file", ""],
    ["array root", "[]"],
    ["null root", "null"],
    ["invalid JSONC", "// comment\n{ broken"],
    ["unclosed comment", "{} /* unclosed"],
    ["duplicate keys", '{"version":1,"version":1}'],
    ["non-object hooks", '{"version":1,"hooks":[]}'],
    ["non-array event", '{"version":1,"hooks":{"preToolUse":{}}}'],
  ];

  it.each([
    ["git", true],
    ["non-git", false],
  ])("hotpack wear fails closed on malformed Cursor hooks in a %s directory", (_name, isGit) => {
    if (isGit) must("git", ["init", "-q"], target);
    put(path.join(target, "user.txt"), "keep me\n");
    fs.symlinkSync("missing-user-target", path.join(target, "user-link"));

    for (const [label, body] of malformed) {
      put(path.join(target, ".cursor/hooks.json"), body);
      const before = tree(target);
      const homeBefore = tree(home);
      const r = wear();
      expect(r.code, label + ": " + r.all).not.toBe(0);
      expect(r.all, label).toMatch(/cursor-wear: refusing to edit .*hooks\.json/);
      expect(JSON.parse(r.out).ok, label).toBe(false);
      expect(tree(target), label).toEqual(before);
      expect(tree(home), label).toEqual(homeBefore);
      expect(fs.existsSync(trustFile()), label).toBe(false);
    }
  });

  it.each([
    ["git", true],
    ["non-git", false],
  ])("plain wear fails closed on malformed Cursor hooks in a %s directory", (_name, isGit) => {
    if (isGit) must("git", ["init", "-q"], target);
    put(path.join(target, "package.json"), JSON.stringify({ name: "consumer", version: "1.0.0", private: true }));
    put(path.join(target, "user.txt"), "keep me\n");
    fs.cpSync(path.join(base, "source"), path.join(target, "node_modules", "0xray"), {
      recursive: true,
      filter: (from) => path.relative(path.join(base, "source"), from) !== ".git",
    });

    for (const [label, body] of malformed) {
      put(path.join(target, ".cursor/hooks.json"), body);
      const before = tree(target);
      const homeBefore = tree(home);
      const r = plainWear();
      expect(r.code, label + ": " + r.all).not.toBe(0);
      expect(r.all, label).toMatch(/cursor-wear: refusing to edit .*hooks\.json/);
      expect(tree(target), label).toEqual(before);
      expect(tree(home), label).toEqual(homeBefore);
      expect(fs.existsSync(trustFile()), label).toBe(false);
    }
  });

  it.each([
    ["git", true],
    ["non-git", false],
  ])("preserves a previously worn %s directory and existing trust when hooks become malformed", (_name, isGit) => {
    if (isGit) must("git", ["init", "-q"], target);
    put(path.join(target, ".cursor/hooks.json"), '// keep this comment\n{"version":1,"hooks":{}}\n');
    const first = wear();
    expect(first.code, first.all).toBe(0);
    expect(fs.readFileSync(path.join(target, ".cursor/hooks.json"), "utf8")).toContain("// keep this comment");
    expect(fs.readFileSync(trustFile(), "utf8")).toContain(target);

    put(trustFile(), '# existing trust\n[folders."/some/other/project"]\ntrusted = true\n');
    put(path.join(target, ".cursor/hooks.json"), "not valid json");
    const before = tree(target);
    const trustBefore = fs.readFileSync(trustFile());

    for (const run of [() => wear(), () => plainWear()]) {
      const r = run();
      expect(r.code, r.all).not.toBe(0);
      expect(r.all).toMatch(/cursor-wear: .*hooks\.json/);
      expect(tree(target)).toEqual(before);
      expect(fs.readFileSync(trustFile())).toEqual(trustBefore);
    }
  });
});
