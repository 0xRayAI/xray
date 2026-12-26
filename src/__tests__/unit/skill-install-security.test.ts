import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

interface Call {
  file: string;
  args: string[];
  options: { env?: Record<string, string | undefined>; shell?: boolean };
  legacyShell: boolean;
}

const state = vi.hoisted(() => ({
  calls: [] as Call[],
  mode: "gh" as "gh" | "git" | "tar",
  populate: null as null | ((dir: string) => void),
  project: "",
}));

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const fsp = await import("fs");
  const p = await import("path");

  // Never execute a real process: the base revision interpolates input into a shell.
  function simulate(file: string, args: string[], options: Call["options"] = {}, legacyShell = false) {
    state.calls.push({ file, args, options, legacyShell });
    const tmp = p.join(state.project, ".opencode", "_tmp", "install");
    const extracted = p.join(tmp, "_repo");
    if (file === "gh" && args[0] === "auth") {
      if (state.mode !== "gh") throw new Error("gh unavailable");
      return Buffer.from("");
    }
    if (file === "gh" || file === "git") {
      if (file === "git" && state.mode === "tar") throw new Error("git unavailable");
      state.populate?.(extracted);
      return Buffer.from("");
    }
    if (file === "curl") {
      if (state.mode !== "tar") throw new Error("curl unavailable");
      fsp.writeFileSync(p.join(tmp, "_repo.tar.gz"), Buffer.alloc(200));
      return Buffer.from("");
    }
    if (file === "tar") {
      state.populate?.(p.join(tmp, "repo-main"));
      return Buffer.from("");
    }
    if (file === "rm") {
      fsp.rmSync(tmp, { recursive: true, force: true });
      return Buffer.from("");
    }
    throw new Error("Unexpected mocked command: " + file);
  }

  const mocked = {
    execSync: (command: string, options?: Call["options"]) => {
      const [file = "", ...args] = command.split(" ");
      return simulate(file, args, options, true);
    },
    execFileSync: (file: string, args: string[] = [], options?: Call["options"]) =>
      simulate(file, args, options, false),
    spawnSync: () => { throw new Error("Unexpected spawnSync in skill install test"); },
    exec: () => { throw new Error("Unexpected exec in skill install test"); },
    execFile: () => { throw new Error("Unexpected execFile in skill install test"); },
    spawn: () => { throw new Error("Unexpected spawn in skill install test"); },
  };
  return { ...actual, ...mocked, default: { ...actual, ...mocked } };
});

import { skillInstallCommand, skillRegistryCommand } from "../../cli/commands/skill-install.js";
import { SkillInvocationServer } from "../../mcps/knowledge-skills/skill-invocation.server.js";

type McpHandlers = {
  handlers: Record<string, (args: Record<string, unknown>) => Promise<unknown>>;
};

let sandbox: string;
let outside: string;
let originalCwd: string;

function writeSkill(dir: string, name = "example"): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "SKILL.md"),
    "---\nname: " + name + "\ndescription: Test skill\n---\n\nContent of " + name + "\n",
  );
}

function skillsDir(): string {
  return path.join(state.project, ".opencode", "skills");
}

function installed(): string[] {
  return fs.existsSync(skillsDir()) ? fs.readdirSync(skillsDir()).sort() : [];
}

function localRegistry(sources: Array<{ name: string; url: string }>): string {
  const dir = path.join(state.project, ".xray");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "skill-registry.json");
  fs.writeFileSync(file, JSON.stringify({ sources }));
  return file;
}

function mcp(tool: string, args: Record<string, unknown>): Promise<unknown> {
  const server = new SkillInvocationServer() as unknown as McpHandlers;
  const handler = server.handlers[tool];
  if (!handler) return Promise.reject(new Error("Unknown tool: " + tool));
  return handler(args);
}

beforeEach(() => {
  originalCwd = process.cwd();
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skill-install-security-")));
  state.project = path.join(sandbox, "project");
  outside = path.join(sandbox, "outside");
  fs.mkdirSync(state.project);
  writeSkill(path.join(outside, "skills", "private-skill"), "private-skill");
  state.calls = [];
  state.mode = "gh";
  state.populate = (dir) => {
    writeSkill(path.join(dir, "skills", "root-skill"), "root-skill");
    writeSkill(path.join(dir, "nested", "skills", "nested-skill"), "nested-skill");
  };
  process.chdir(state.project);
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  process.chdir(originalCwd);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const shellPayloads = [
  "owner/repo; touch /tmp/pwn",
  "$(id)",
  "\x60id\x60",
  "owner/$(id)",
  "owner/\x60id\x60",
  "owner/repo | cat",
  "owner/repo && id",
  "owner/repo\nid",
  "https://github.com/owner/repo;touch /tmp/pwn",
  "https://github.com/owner/$(id)",
];

const flagPayloads = [
  "--upload-pack=touch",
  "-c core.sshCommand=id",
  "-owner/repo",
  "owner/-repo",
  "https://github.com/--upload-pack=x/repo",
  "https://github.com/owner/-repo",
];

const disallowedUrls = [
  "file:///tmp/repo",
  "ext::sh -c id",
  "ssh://git@github.com/owner/repo.git",
  "git@github.com:owner/repo.git",
  "http://github.com/owner/repo",
  "https://example.com/owner/repo",
  "https://github.com.example.com/owner/repo",
  "https://example.com/github.com/owner/repo",
  "https://github.com@example.com/owner/repo",
  "https://user@github.com/owner/repo",
  "https://github.com:444/owner/repo",
  "https://github.com/owner/repo?x=1",
  "https://github.com/owner/repo#fragment",
  "https://github.com/owner/%2e%2e",
  "https://github.com/owner/../repo",
  "../repo",
  "owner/..",
  "owner/.",
  "owner/re..po",
  " owner/repo",
  "owner/repo ",
];

describe("skill-install security (#1493)", () => {
  it.each([...shellPayloads, ...flagPayloads, ...disallowedUrls])(
    "rejects unsafe source before spawning or deleting skills: %s",
    async (source) => {
      writeSkill(path.join(skillsDir(), "repo--existing"), "existing");
      await expect(skillInstallCommand(source)).rejects.toThrow();
      expect(state.calls).toEqual([]);
      expect(installed()).toEqual(["repo--existing"]);
    },
  );

  it.each(["../../etc/passwd", "/etc/passwd", "nested/../../outside", "..", "..\\outside", "C:\\Windows", "nested/\0bad"])(
    "rejects escaping opts.path before spawning: %s",
    async (subpath) => {
      writeSkill(path.join(skillsDir(), "repo--existing"), "existing");
      await expect(skillInstallCommand("owner/repo", { path: subpath })).rejects.toThrow();
      expect(state.calls).toEqual([]);
      expect(installed()).toEqual(["repo--existing"]);
    },
  );

  it("rejects a symlink subpath that escapes the clone root", async () => {
    state.populate = (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.symlinkSync(outside, path.join(dir, "escape"), "dir");
    };
    writeSkill(path.join(skillsDir(), "repo--existing"), "existing");
    await expect(skillInstallCommand("owner/repo", { path: "escape" })).rejects.toThrow();
    expect(installed()).toEqual(["repo--existing"]);
  });

  it("rejects a symlink to a sibling directory with the same prefix", async () => {
    state.populate = (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      const sibling = dir + "-evil";
      writeSkill(path.join(sibling, "skills", "private-skill"), "private-skill");
      fs.symlinkSync(sibling, path.join(dir, "escape"), "dir");
    };
    await expect(skillInstallCommand("owner/repo", { path: "escape" })).rejects.toThrow();
    expect(installed()).toEqual([]);
  });

  it("rejects an automatically detected skills directory symlinked outside the clone", async () => {
    state.populate = (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.symlinkSync(path.join(outside, "skills"), path.join(dir, "skills"), "dir");
    };
    await expect(skillInstallCommand("owner/repo")).rejects.toThrow();
    expect(installed()).toEqual([]);
  });

  it("rejects a SKILL.md symlink that reads outside the clone", async () => {
    state.populate = (dir) => {
      fs.mkdirSync(path.join(dir, "skills", "leak"), { recursive: true });
      fs.symlinkSync(path.join(outside, "skills", "private-skill", "SKILL.md"), path.join(dir, "skills", "leak", "SKILL.md"));
    };
    await expect(skillInstallCommand("owner/repo")).rejects.toThrow();
    expect(installed()).toEqual([]);
  });

  it("rejects registry names that traverse out of the skills destination", async () => {
    localRegistry([{ name: "../../escaped", url: "https://github.com/owner/repo" }]);
    await expect(skillInstallCommand("../../escaped")).rejects.toThrow();
    expect(state.calls).toEqual([]);
    expect(fs.existsSync(path.join(state.project, "escaped--root-skill"))).toBe(false);
  });

  it("rejects an existing destination skill directory symlinked outside", async () => {
    fs.mkdirSync(skillsDir(), { recursive: true });
    fs.symlinkSync(outside, path.join(skillsDir(), "repo--root-skill"), "dir");
    await expect(skillInstallCommand("owner/repo")).rejects.toThrow();
    expect(fs.existsSync(path.join(outside, "SKILL.md"))).toBe(false);
  });

  it("rejects unsafe URLs stored in the local registry", async () => {
    localRegistry([{ name: "custom", url: "file:///tmp/repo" }]);
    await expect(skillInstallCommand("custom")).rejects.toThrow();
    expect(state.calls).toEqual([]);
  });

  it("does not save unsafe registry entries", async () => {
    await expect(skillRegistryCommand("add", { name: "custom", url: "ext::sh -c id" })).rejects.toThrow();
    await expect(skillRegistryCommand("add", { name: "../custom", url: "https://github.com/owner/repo" })).rejects.toThrow();
    expect(fs.existsSync(path.join(state.project, ".xray", "skill-registry.json"))).toBe(false);
  });

  it.each(["gh", "git", "tar"] as const)("strips ambient secrets from every %s download process", async (mode) => {
    state.mode = mode;
    const secrets = {
      XRAY_API_KEY: "test-xray-secret",
      GITHUB_TOKEN: "test-github-secret",
      GH_TOKEN: "test-gh-secret",
      AWS_SECRET_ACCESS_KEY: "test-aws-secret",
      OPENAI_API_KEY: "test-openai-secret",
      SEAT_KEY: "test-seat-secret",
      GIT_SSH_COMMAND: "test-command",
    };
    for (const [key, value] of Object.entries(secrets)) vi.stubEnv(key, value);
    vi.stubEnv("LANG", "C.UTF-8");

    await skillInstallCommand("owner/repo");

    expect(state.calls.length).toBeGreaterThan(0);
    for (const call of state.calls) {
      expect(call.legacyShell, call.file).toBe(false);
      expect(call.options.shell, call.file).toBe(false);
      expect(call.options.env, call.file).toBeDefined();
      for (const key of Object.keys(secrets)) {
        expect(call.options.env, call.file).not.toHaveProperty(key);
      }
      expect(call.options.env?.PATH).toBe(process.env.PATH);
      expect(call.options.env?.LANG).toBe("C.UTF-8");
      expect(call.options.env?.GIT_TERMINAL_PROMPT).toBe("0");
    }
    expect(installed()).toEqual(["repo--root-skill"]);
  });

  it.each([
    "owner/repo",
    "https://github.com/owner/repo",
    "https://github.com/owner/repo.git",
    "https://github.com/owner/repo/",
  ])("installs a valid source and subpath: %s", async (source) => {
    state.mode = "git";
    await skillInstallCommand(source, { path: "nested" });
    expect(installed()).toEqual(["repo--nested-skill"]);
    const git = state.calls.find((c) => c.file === "git");
    expect(git).toBeDefined();
    expect(git!.legacyShell).toBe(false);
    expect(git!.options.shell).toBe(false);
    const sep = git!.args.indexOf("--");
    expect(sep).toBeGreaterThanOrEqual(0);
    expect(git!.args.slice(sep + 1)).toEqual([
      "https://github.com/owner/repo.git",
      path.join(state.project, ".opencode", "_tmp", "install", "_repo"),
    ]);
    expect(fs.existsSync(path.join(state.project, ".opencode", "_tmp", "install"))).toBe(false);
  });

  it("supports dotted repository names, legacy single-word sources, and bundled registry names", async () => {
    await skillInstallCommand("owner/my.repo");
    await skillInstallCommand("single-repo");
    await skillInstallCommand("anthropic-skills");
    expect(installed()).toEqual([
      "anthropic-skills--root-skill",
      "my.repo--root-skill",
      "single-repo--root-skill",
    ]);
  });

  it("allows an internal symlink and refreshes previously installed skills", async () => {
    state.populate = (dir) => {
      writeSkill(path.join(dir, "nested", "skills", "nested-skill"), "nested-skill");
      fs.symlinkSync(path.join(dir, "nested"), path.join(dir, "internal"), "dir");
    };
    writeSkill(path.join(skillsDir(), "repo--old"), "old");
    writeSkill(path.join(skillsDir(), "other--keep"), "keep");
    await skillInstallCommand("owner/repo", { path: "internal" });
    expect(installed()).toEqual(["other--keep", "repo--nested-skill"]);
  });

  it("no longer exposes MCP install and registry mutation tools", async () => {
    await expect(mcp("install-skill", { source: "owner/repo; touch /tmp/pwn" })).rejects.toThrow();
    await expect(mcp("install-skill", { source: "file:///tmp/repo" })).rejects.toThrow();
    await expect(mcp("install-skill", { source: "owner/repo", path: "../../outside" })).rejects.toThrow();
    await expect(mcp("install-skill", { source: "" })).rejects.toThrow();
    await expect(mcp("install-skill", { source: 42 } as unknown as Record<string, unknown>)).rejects.toThrow();
    await expect(mcp("skill-registry-add", { name: "custom", url: "http://github.com/owner/repo" })).rejects.toThrow();
    await expect(mcp("install-skill", { source: "https://github.com/owner/repo", path: "nested" })).rejects.toThrow();
    expect(installed()).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it("verifies pinned content hashes before replacing installed skills", async () => {
    await skillInstallCommand("owner/repo");
    const logs = vi.mocked(console.log).mock.calls.flat().map(String);
    const line = logs.find((entry) => entry.includes("Content SHA-256:"));
    expect(line).toBeDefined();
    const hash = line!.trim().split(" ").pop()!;
    expect(hash).toMatch(/^[a-f0-9]{64}$/);

    await skillRegistryCommand("add", { name: "pinned", url: "https://github.com/owner/repo", sha256: hash });
    await skillInstallCommand("pinned");
    expect(installed()).toContain("pinned--root-skill");

    state.populate = (dir) => writeSkill(path.join(dir, "skills", "changed"), "changed");
    await expect(skillInstallCommand("pinned")).rejects.toThrow(/hash verification failed/);
    await expect(skillInstallCommand("owner/repo", { sha256: "0".repeat(64) })).rejects.toThrow(/hash verification failed/);
    expect(installed()).toEqual(["pinned--root-skill", "repo--root-skill"]);
  });

  it("rejects symlinked installer and registry directories before making changes", async () => {
    fs.symlinkSync(outside, path.join(state.project, ".opencode"), "dir");
    await expect(skillInstallCommand("owner/repo")).rejects.toThrow(/symbolic links/);
    expect(state.calls).toEqual([]);

    fs.symlinkSync(outside, path.join(state.project, ".xray"), "dir");
    await expect(skillRegistryCommand("add", { name: "custom", url: "https://github.com/owner/repo" })).rejects.toThrow(/symbolic links/);
    await expect(skillRegistryCommand("remove", { name: "custom" })).rejects.toThrow(/symbolic links/);
    expect(fs.existsSync(path.join(outside, "skill-registry.json"))).toBe(false);
  });
});
