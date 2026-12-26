import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as path from "path";
import * as os from "os";

const trace = vi.hoisted(() => ({
  enabled: false,
  access: [] as Array<{ op: string; file: string }>,
  processes: 0,
}));

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  const p = await import("path");
  const record = (op: string, file: unknown) => {
    if (!trace.enabled || typeof file !== "string") return;
    let resolved = p.resolve(file);
    try { resolved = actual.realpathSync(file); } catch { /* missing */ }
    trace.access.push({ op, file: resolved });
  };
  const wrap = <K extends keyof typeof actual>(key: K): any =>
    (...args: any[]) => {
      record(String(key), args[0]);
      return (actual[key] as any)(...args);
    };
  const wrapped = {
    ...actual,
    readFileSync: wrap("readFileSync"),
    readdirSync: wrap("readdirSync"),
    opendirSync: wrap("opendirSync"),
    openSync: wrap("openSync"),
    statSync: wrap("statSync"),
  };
  return { ...wrapped, default: wrapped };
});

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const block = () => {
    trace.processes++;
    throw new Error("Process execution disabled in security regression test");
  };
  const mocked = { execSync: block, execFileSync: block, spawnSync: block, exec: block, execFile: block, spawn: block };
  return { ...actual, ...mocked, default: { ...actual, ...mocked } };
});

import * as fs from "fs";
import TestingStrategy from "../../mcps/knowledge-skills/testing-strategy.server.js";
import { XrayCodeReviewServer } from "../../mcps/knowledge-skills/code-review.server.js";
import { XraySecurityAuditServer } from "../../mcps/knowledge-skills/security-audit.server.js";
import { XrayDatabaseDesignServer } from "../../mcps/knowledge-skills/database-design.server.js";
import CodeAnalyzer from "../../mcps/knowledge-skills/code-analyzer.server.js";
import { XrayPerformanceOptimizationServer } from "../../mcps/knowledge-skills/performance-optimization.server.js";
import ProjectAnalysis from "../../mcps/knowledge-skills/project-analysis.server.js";
import { XrayRefactoringStrategiesServer } from "../../mcps/knowledge-skills/refactoring-strategies.server.js";
import { XrayDocumentationGenerationServer } from "../../mcps/knowledge-skills/tech-writer.server.js";
import { SkillInvocationServer } from "../../mcps/knowledge-skills/skill-invocation.server.js";

let sandbox: string;
let project: string;
let outside: string;
let originalCwd: string;

function put(base: string, file: string, content: string): string {
  const full = path.join(base, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

function fixture(base: string, marker: string): void {
  put(base, "src/index.ts", "export function " + marker + "() { return 1; }\n");
  put(base, "src/index.test.ts", "import { test } from 'vitest';\ntest('" + marker + "', () => {});\n");
  put(base, "schema.sql", "CREATE TABLE " + marker + " (id INTEGER);\n");
  put(base, "docs/readme.md", "# " + marker + "\nTODO: update documentation\n");
  put(base, "package.json", JSON.stringify({ dependencies: { [marker.toLowerCase()]: "1.0.0" } }));
}

beforeEach(() => {
  trace.enabled = false;
  originalCwd = process.cwd();
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-p1-")));
  project = path.join(sandbox, "project");
  outside = path.join(sandbox, "project-outside");
  fixture(project, "InsideMarker");
  fixture(outside, "OutsideMarker");
  fs.symlinkSync(outside, path.join(project, "linked"), "dir");
  fs.symlinkSync(path.join(outside, "src", "index.ts"), path.join(project, "src", "linked.ts"));
  process.chdir(project);
  trace.access = [];
  trace.processes = 0;
});

afterEach(() => {
  trace.enabled = false;
  process.chdir(originalCwd);
  vi.restoreAllMocks();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

async function call(server: any, tool: string, args: Record<string, unknown>): Promise<any> {
  trace.enabled = true;
  try {
    return await server.handlers[tool](args);
  } catch (error) {
    return { isError: true, error: String(error) };
  } finally {
    trace.enabled = false;
  }
}

function outsideAccess(): string[] {
  return trace.access
    .filter(({ file }) => file === outside || file.startsWith(outside + path.sep))
    .map(({ op, file }) => op + ":" + path.relative(sandbox, file));
}

function readsOf(file: string): number {
  return trace.access.filter((a) =>
    a.file === file && (a.op === "readFileSync" || a.op === "openSync"),
  ).length;
}

describe("P1-1 testing-strategy generated test writes", () => {
  const generate = (extra: Record<string, unknown> = {}) =>
    call(new TestingStrategy(), "generate-test-file", {
      sourceFile: "src/index.ts",
      sourceContent: "",
      exports: [{ name: "InsideMarker", type: "function" }],
      testFilePath: "tests/generated.test.ts",
      ...extra,
    });

  it("returns generated content by default and creates a new test only on explicit write", async () => {
    const preview = await generate();
    expect(fs.existsSync(path.join(project, "tests"))).toBe(false);
    expect(JSON.stringify(preview)).toContain("InsideMarker");
    const written = await generate({ write: true });
    expect(written.isError).not.toBe(true);
    expect(fs.readFileSync(path.join(project, "tests/generated.test.ts"), "utf8")).toContain("InsideMarker");
  });

  it("rejects outside paths, traversal, symlinks, non-test files, and overwrites", async () => {
    const existing = put(project, "existing.test.ts", "original");
    const cases = [
      { testFilePath: path.join(outside, "new.test.ts") },
      { testFilePath: "../project-outside/new.test.ts" },
      { directory: outside, testFilePath: "new.test.ts" },
      { testFilePath: "linked/new/file.test.ts" },
      { testFilePath: "src/index.ts" },
      { testFilePath: ".git/hooks/pre-commit.test.ts" },
      { testFilePath: existing },
    ];
    for (const c of cases) {
      const result = await generate({ ...c, write: true });
      expect(result.isError, JSON.stringify(c)).toBe(true);
    }
    expect(fs.readdirSync(outside).sort()).toEqual(["docs", "package.json", "schema.sql", "src"]);
    expect(fs.readFileSync(existing, "utf8")).toBe("original");
    expect(fs.readFileSync(path.join(project, "src/index.ts"), "utf8")).toContain("InsideMarker");
  });
});

interface ReadCase {
  id: string;
  create: () => any;
  tool: string;
  args: (base: string) => Record<string, unknown>;
  expected: string;
}

const cases: ReadCase[] = [
  {
    id: "P1-2 code-review",
    create: () => new XrayCodeReviewServer(),
    tool: "analyze_code_quality",
    args: (b) => ({ filePath: path.join(b, "src/index.ts") }),
    expected: "src/index.ts",
  },
  {
    id: "P1-3 security-audit",
    create: () => new XraySecurityAuditServer(),
    tool: "audit_security",
    args: (b) => ({ files: [path.join(b, "src/index.ts")] }),
    expected: "src/index.ts",
  },
  {
    id: "P1-4 database-design",
    create: () => new XrayDatabaseDesignServer(),
    tool: "analyze_schema",
    args: (b) => ({ schemaFile: path.join(b, "schema.sql") }),
    expected: "schema.sql",
  },
  {
    id: "P1-5 code-analyzer",
    create: () => new CodeAnalyzer(),
    tool: "find_patterns",
    args: (b) => ({ basePath: b, pattern: "Marker" }),
    expected: "src/index.ts",
  },
  {
    id: "P1-6 performance-optimization",
    create: () => new XrayPerformanceOptimizationServer(),
    tool: "profile-application",
    args: (b) => ({ projectRoot: b }),
    expected: "src/index.ts",
  },
  {
    id: "P1-7 project-analysis",
    create: () => new ProjectAnalysis(),
    tool: "assess-project-complexity",
    args: (b) => ({ projectRoot: b }),
    expected: "src/index.ts",
  },
  {
    id: "P1-8 refactoring-strategies",
    create: () => new XrayRefactoringStrategiesServer(),
    tool: "suggest_refactoring",
    args: (b) => ({ filePath: path.join(b, "src/index.ts") }),
    expected: "src/index.ts",
  },
  {
    id: "P1-9 tech-writer",
    create: () => new XrayDocumentationGenerationServer(),
    tool: "generate_code_documentation",
    args: (b) => ({ codePath: b, language: "typescript" }),
    expected: "src/index.ts",
  },
  {
    id: "P1-10 testing-strategy",
    create: () => new TestingStrategy(),
    tool: "analyze-test-coverage",
    args: (b) => ({ projectRoot: b }),
    expected: "src/index.test.ts",
  },
];

describe.each(cases)("$id", (c) => {
  it("reads allowed workspace files and rejects outside and symlinked paths", async () => {
    const server = c.create();
    await call(server, c.tool, c.args(project));
    expect(readsOf(path.join(project, c.expected))).toBeGreaterThan(0);
    expect(outsideAccess()).toEqual([]);

    trace.access = [];
    const denied = await call(server, c.tool, c.args(outside));
    expect(denied.isError).toBe(true);
    expect(outsideAccess()).toEqual([]);

    trace.access = [];
    const linked = await call(server, c.tool, c.args(path.join(project, "linked")));
    expect(linked.isError).toBe(true);
    expect(outsideAccess()).toEqual([]);
  });

  it("does not read oversized files", async () => {
    const file = path.join(project, c.expected);
    fs.appendFileSync(file, "\n" + " ".repeat(2 * 1024 * 1024 + 1));
    const server = c.create();
    await call(server, c.tool, c.args(project));
    expect(readsOf(file)).toBe(0);
  });
});

describe("duplicate filesystem entry points", () => {
  it("P1-2 and P1-3 reject traversal and sensitive files in every review tool", async () => {
    const review = new XrayCodeReviewServer();
    const audit = new XraySecurityAuditServer();
    const secret = put(project, ".env", "TEST_ONLY=value\n");
    for (const [server, tool] of [
      [review, "analyze_code_quality"],
      [review, "check_best_practices"],
      [audit, "check_vulnerability"],
    ] as const) {
      for (const filePath of ["../project-outside/src/index.ts", secret, "src/linked.ts"]) {
        const result = await call(server, tool, { filePath });
        expect(result.isError).toBe(true);
      }
    }
    expect((await call(review, "review_pull_request", { files: [secret] })).isError).toBe(true);
    expect((audit as any).getNextLines(secret, 0, 2)).toEqual([]);
    expect(readsOf(secret)).toBe(0);
    expect(outsideAccess()).toEqual([]);
  });

  it("P1-4 and P1-8 protect secondary schema and package reads", async () => {
    await call(new XrayDatabaseDesignServer(), "optimize_query", {
      query: "SELECT 1",
      schemaContext: path.join(outside, "schema.sql"),
    });
    const refactor = new XrayRefactoringStrategiesServer();
    await call(refactor, "modernize_codebase", { codePath: outside });
    expect(outsideAccess()).toEqual([]);
  });

  it("P1-5 code-analyzer contains all listing and analysis tools", async () => {
    const server = new CodeAnalyzer();
    const requests: Array<[string, Record<string, unknown>]> = [
      ["analyze_code", { files: [path.join(outside, "src/index.ts")] }],
      ["detect_code_smells", { files: [path.join(outside, "src/index.ts")] }],
      ["extract_metrics", { filePath: path.join(outside, "src/index.ts") }],
      ["explore_codebase", { basePath: outside, patterns: ["*.ts"] }],
      ["get_file_structure", { path: outside }],
      ["analyze_dependencies", { rootDir: outside }],
      ["find_duplicates", { directory: outside }],
    ];
    for (const [tool, args] of requests) {
      expect((await call(server, tool, args)).isError, tool).toBe(true);
    }
    expect(outsideAccess()).toEqual([]);
  });

  it("P1-6 performance-optimization rejects a test file outside the project", async () => {
    const server = new XrayPerformanceOptimizationServer();
    const result = await call(server, "benchmark-code", {
      projectRoot: project,
      testFile: "../project-outside/src/index.ts",
      iterations: 1,
      warmupRuns: 0,
    });
    expect(result.isError).toBe(true);
    expect(outsideAccess()).toEqual([]);
  });

  it("P1-5 and P1-7 clamp caller-controlled traversal depth", async () => {
    let dir = project;
    for (let i = 0; i < 14; i++) {
      dir = path.join(dir, "d" + i);
      put(dir, "deep.ts", "export const deep = 1;\n");
    }
    const deep = path.join(dir, "deep.ts");

    trace.access = [];
    await call(new CodeAnalyzer(), "get_file_structure", { path: project, maxDepth: 1000 });
    expect(trace.access.some((a) => a.file === path.join(project, "d0"))).toBe(true);
    expect(trace.access.some((a) => a.file === dir)).toBe(false);

    trace.access = [];
    await call(new ProjectAnalysis(), "analyze-project-structure", {
      projectRoot: project,
      maxDepth: 1000,
      includeMetrics: false,
    });
    expect(trace.access.some((a) => a.file === path.join(project, "d0"))).toBe(true);
    expect(trace.access.some((a) => a.file === dir)).toBe(false);

    trace.access = [];
    await call(new XrayDocumentationGenerationServer(), "generate_code_documentation", {
      codePath: project,
      language: "typescript",
    });
    expect(readsOf(deep)).toBe(0);
  });

  it("P1-10 testing-strategy protects indirect language detection and source reads", async () => {
    fs.unlinkSync(path.join(project, "package.json"));
    fs.symlinkSync(path.join(outside, "package.json"), path.join(project, "package.json"));
    const server = new TestingStrategy();
    await call(server, "analyze-test-coverage", { projectRoot: project });
    const gaps = await call(server, "identify-test-gaps", {
      projectRoot: project,
      sourceFiles: [path.join(outside, "src/index.ts")],
      existingTests: [],
    });
    expect(gaps.isError).toBe(true);
    expect(outsideAccess()).toEqual([]);
  });
});

describe("P1-11 privileged skill installation and registry mutation", () => {
  it("does not advertise or dispatch installer or registry mutation tools", async () => {
    const server: any = new SkillInvocationServer();
    const names = server.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("skill-registry-list");
    const registry = put(project, ".xray/skill-registry.json", JSON.stringify({
      sources: [{ name: "existing", url: "https://github.com/owner/repo" }],
    }));
    const before = fs.readFileSync(registry, "utf8");

    for (const tool of ["install-skill", "skill-registry-add", "skill-registry-remove"]) {
      expect(names).not.toContain(tool);
      expect(server.handlers[tool]).toBeUndefined();
      const args = { source: "owner/repo", name: "existing", url: "https://github.com/owner/repo" };
      const dispatch = server.server._requestHandlers.get("tools/call");
      await expect(dispatch({ method: "tools/call", params: { name: tool, arguments: args } }, {})).rejects.toThrow();
      const forwarded = await call(server, "invoke-skill", {
        skillName: "skill-invocation",
        toolName: tool,
        args,
      });
      expect(forwarded.isError).toBe(true);
    }
    expect(trace.processes).toBe(0);
    expect(fs.readFileSync(registry, "utf8")).toBe(before);
  });
});
