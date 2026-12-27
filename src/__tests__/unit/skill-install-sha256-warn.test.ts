import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const state = vi.hoisted(() => ({
  populate: null as null | ((dir: string) => void),
  project: "",
}));

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const fsp = await import("fs");
  const p = await import("path");

  function simulate(file: string, args: string[]) {
    const tmp = p.join(state.project, ".opencode", "_tmp", "install");
    const extracted = p.join(tmp, "_repo");
    if (file === "gh" && args[0] === "auth") return Buffer.from("");
    if (file === "gh" || file === "git") {
      state.populate?.(extracted);
      return Buffer.from("");
    }
    throw new Error("Unexpected mocked command: " + file);
  }

  const mocked = {
    execSync: (command: string) => {
      const [file = "", ...args] = command.split(" ");
      return simulate(file, args);
    },
    execFileSync: (file: string, args: string[] = []) => simulate(file, args),
    spawnSync: () => { throw new Error("Unexpected spawnSync in skill install test"); },
    exec: () => { throw new Error("Unexpected exec in skill install test"); },
    execFile: () => { throw new Error("Unexpected execFile in skill install test"); },
    spawn: () => { throw new Error("Unexpected spawn in skill install test"); },
  };
  return { ...actual, ...mocked, default: { ...actual, ...mocked } };
});

import { skillInstallCommand, skillRegistryCommand, syncBuiltinSkills } from "../../cli/commands/skill-install.js";

let sandbox: string;
let originalCwd: string;
const warnings: string[] = [];

function writeSkill(dir: string, name = "example"): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "SKILL.md"),
    "---\nname: " + name + "\ndescription: Test skill\n---\n\nContent of " + name + "\n",
  );
}

function installed(): string[] {
  const dir = path.join(state.project, ".opencode", "skills");
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

function contentHashFromLogs(): string {
  const logs = vi.mocked(console.log).mock.calls.flat().map(String);
  const line = logs.find((entry) => entry.includes("Content SHA-256:"));
  expect(line).toBeDefined();
  const hash = line!.trim().split(" ").pop()!;
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  return hash;
}

function unpinnedWarnings(): string[] {
  return warnings.filter((line) => line.includes("unpinned remote skill"));
}

beforeEach(() => {
  originalCwd = process.cwd();
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skill-sha256-warn-")));
  state.project = path.join(sandbox, "project");
  fs.mkdirSync(state.project);
  state.populate = (dir) => {
    writeSkill(path.join(dir, "skills", "root-skill"), "root-skill");
  };
  process.chdir(state.project);
  warnings.length = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  });
});

afterEach(() => {
  process.chdir(originalCwd);
  vi.restoreAllMocks();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe("unpinned remote skill SHA-256 warning (#1546)", () => {
  it("warns with the computed digest and --sha256 hint, and still installs", async () => {
    await skillInstallCommand("owner/repo");
    const hash = contentHashFromLogs();
    expect(installed()).toContain("repo--root-skill");
    expect(unpinnedWarnings()).toEqual([
      "Warning: unpinned remote skill (sha256: " + hash + "); pass --sha256 to pin",
    ]);
  });

  it("does not warn when --sha256 matches the downloaded content", async () => {
    await skillInstallCommand("owner/repo");
    const hash = contentHashFromLogs();
    warnings.length = 0;
    vi.mocked(console.log).mockClear();

    await skillInstallCommand("owner/repo", { sha256: hash });
    expect(installed()).toContain("repo--root-skill");
    expect(unpinnedWarnings()).toEqual([]);
  });

  it("does not warn when the registry source carries a matching sha256 pin", async () => {
    await skillInstallCommand("owner/repo");
    const hash = contentHashFromLogs();
    await skillRegistryCommand("add", { name: "pinned", url: "https://github.com/owner/repo", sha256: hash });
    warnings.length = 0;

    await skillInstallCommand("pinned");
    expect(installed()).toContain("pinned--root-skill");
    expect(unpinnedWarnings()).toEqual([]);
  });

  it("does not warn when syncing local bundled skills", () => {
    const target = path.join(state.project, "bundled-skills");
    const copied = syncBuiltinSkills(target);
    expect(copied).toBeGreaterThan(0);
    expect(unpinnedWarnings()).toEqual([]);
  });
});
