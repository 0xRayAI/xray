import { beforeEach, describe, expect, it, vi } from "vitest";

const loads: number[] = [];

vi.mock("../../enforcement/loaders/loader-orchestrator.js", () => ({
  LoaderOrchestrator: class {
    loadAllRules(): Promise<{ rules: never[]; successfulLoaders: number; failedLoaders: number }> {
      loads.push(1);
      return Promise.resolve({ rules: [], successfulLoaders: 0, failedLoaders: 0 });
    }
  },
}));

import { RuleEnforcer } from "../../enforcement/rule-enforcer.js";
import type { RuleValidationContext } from "../../enforcement/types.js";

const context = { filePath: "src/example.ts" } as RuleValidationContext;

describe("rule enforcer single load and blocking terms", () => {
  beforeEach(() => {
    loads.length = 0;
  });

  it("marks zero-tolerance terms blocking", () => {
    const enforcer = new RuleEnforcer();
    for (const id of ["security-by-design", "import-consistency", "module-system-consistency"]) {
      expect(enforcer.getRule(id)?.severity).toBe("blocking");
    }
  });

  it("uses one in-flight async load", async () => {
    const enforcer = new RuleEnforcer();
    await Promise.all([
      enforcer.validateOperation("write", context),
      enforcer.validateOperation("write", context),
    ]);
    expect(loads).toEqual([1]);
  });
});
