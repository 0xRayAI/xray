import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { directRunEntry, isDirectRun } from "../../mcps/direct-run.js";
import { getTaskRoutingRecommendation } from "../../enforcement/enforcer-tools.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

const SHARED_ENTRY_SERVERS = [
  "src/mcps/governance.server.ts",
  "src/mcps/knowledge-skills/log-monitor.server.ts",
  "src/mcps/knowledge-skills/growth-strategist.server.ts",
  "src/mcps/knowledge-skills/strategist.server.ts",
  "src/mcps/knowledge-skills/multimodal-looker.server.ts",
  "src/mcps/knowledge-skills/bug-triage-specialist.server.ts",
  "src/mcps/knowledge-skills/skill-invocation.server.ts",
  "src/mcps/knowledge-skills/content-creator.server.ts",
  "src/mcps/knowledge-skills/mobile-development.server.ts",
];

describe("batch 3 live routes", () => {
  it("starts every former holdout through the shared direct-run check", () => {
    for (const rel of SHARED_ENTRY_SERVERS) {
      const source = readFileSync(join(root, rel), "utf8");
      expect(source).toContain("isDirectRun(import.meta.url)");
      expect(source).not.toContain("directRunEntry()");
    }
  });

  it("matches the file URL of the running entry", () => {
    const entry = directRunEntry();
    expect(entry.length).toBeGreaterThan(0);
    expect(isDirectRun(pathToFileURL(entry).href)).toBe(true);
    expect(isDirectRun("file:///not-the-entry")).toBe(false);
  });

  it("routes pruned skill names onto live skills", () => {
    expect(getTaskRoutingRecommendation("prettier formatting").suggestedSkill).toBe("code-review");
    expect(getTaskRoutingRecommendation("bootstrap the service").suggestedSkill).toBe("architecture-patterns");
    expect(getTaskRoutingRecommendation("heap memory").suggestedSkill).toBe("performance-optimization");
    expect(getTaskRoutingRecommendation("etl batch").suggestedSkill).toBe("devops-deployment");
    expect(getTaskRoutingRecommendation("sast finding").suggestedSkill).toBe("security-audit");
    expect(getTaskRoutingRecommendation("mobx store").suggestedSkill).toBe("session-management");

    const routing = readFileSync(join(root, "src/enforcement/enforcer-tools.ts"), "utf8");
    for (const pruned of [
      "auto-format",
      "boot-orchestrator",
      "framework-compliance-audit",
      "model-health-check",
      "performance-analysis",
      "processor-pipeline",
      "security-scan",
      "state-manager",
    ]) {
      expect(routing).not.toContain(`skill: "${pruned}"`);
    }
  });

  it("install, init, and fix run project setup", () => {
    const cli = readFileSync(join(root, "src/cli/index.ts"), "utf8");
    expect(cli).not.toContain("nothing written");
    const install = cli.indexOf('.command("install")');
    const init = cli.indexOf('.command("init")');
    const fix = cli.indexOf('.command("fix")');
    expect(cli.slice(install, install + 400)).toContain('install-bridges.cjs", ["setup"]');
    expect(cli.slice(init, init + 400)).toContain('install-bridges.cjs", ["setup"]');
    expect(cli.slice(fix, fix + 400)).toContain('install-bridges.cjs", ["setup"]');
  });
});
