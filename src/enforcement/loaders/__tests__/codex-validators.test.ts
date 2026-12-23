/**
 * Codex Loader Validator Tests
 * 
 * Tests the actual codex term validators with real codex.json
 * These tests require the real .xray/codex.json to exist
 * 
 * @module enforcement/loaders/__tests__/codex-validators.test
 */

import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import { resolveCodexPath } from "../../../core/config-paths.js";
import { CodexLoader, STATIC_OWNED_TERMS } from "../codex-loader.js";

describe("CodexLoader Validators - Real Tests", () => {
  it("loads each codex term once and skips terms a static rule already owns", async () => {
    const candidates = resolveCodexPath();
    const codexFile = candidates.find(p => existsSync(p)) || candidates[0];
    const raw = JSON.parse(readFileSync(codexFile, "utf-8"));
    const expectedCount = Object.keys(raw.terms).length - STATIC_OWNED_TERMS.size;

    const loader = new CodexLoader();
    const rules = await loader.load();
    expect(rules.length).toBe(expectedCount);
    for (const termNum of STATIC_OWNED_TERMS) {
      expect(rules.find(r => r.id === `codex-${termNum}`)).toBeUndefined();
    }
    expect(rules.find(r => r.id === "codex-1")).toBeDefined();
    expect(rules.find(r => r.id === "codex-11")).toBeDefined();
  });

  describe("Term 12: Early Returns and Guard Clauses", () => {
    it("should detect excessive nesting depth (>5 levels)", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-12");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "function f(){\nif(a){\nif(b){\nif(c){\nif(d){\nif(e){\nif(f){\nreturn 1;}}}}}}}",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(false);
    });

    it("should pass for code with guard clauses", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-12");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "function f() { if (!x) return error; return work(); }",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(true);
    });
  });

  describe("Term 19: Small, Focused Functions", () => {
    it("should detect functions exceeding 30 lines", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-19");
      expect(rule).toBeDefined();
      const longCode = "function f() {\n" + "  const x = 1;\n".repeat(35) + "}";
      
      const result = await rule!.validator({
        newCode: longCode,
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(false);
    });

    it("should pass for small functions", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-19");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "function f() { return 1; }",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(true);
    });

    it("should still flag a later long function after short ones", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-19");
      expect(rule).toBeDefined();
      const shortFns = Array.from({ length: 12 }, (_, i) => `function s${i}() { return ${i}; }`).join("\n");
      const longFn = "function large() {\n" + "  const x = 1;\n".repeat(35) + "}";

      const result = await rule!.validator({
        newCode: `${shortFns}\n${longFn}`,
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(false);
      expect(result.message).toContain("lines");
    });
  });

  describe("Term 16: DRY - Don't Repeat Yourself", () => {
    it("should detect repeated code patterns", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-16");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "const a = 1;\nconst b = 2;\nconst a = 1;\nconst b = 2;",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(false);
    });

    it("should pass for unique code", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-16");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "const a = 1; const b = 2;",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(true);
    });
  });

  describe("Term 2: No Patches/Boiler/Stubs/Bridge Code", () => {
    it("flags a temporary patch, boilerplate, bridge, or unfinished implementation", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-2");
      expect(rule).toBeDefined();

      const result = await rule!.validator({
        newCode: "function f() {\n  // PATCH: temporary\n  return 1;\n}",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(false);
    });

    it("passes code that has a permanent implementation", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-2");
      expect(rule).toBeDefined();

      const result = await rule!.validator({
        newCode: "function f() { return 1; }",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(true);
    });
  });

  describe("Term 13: Error Boundaries and Graceful Degradation", () => {
    it("should detect async without try-catch", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-13");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "async function f() { return fetch('/').then(r => r.json()); }",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(false);
    });

    it("should pass for async with error handling", async () => {
      const loader = new CodexLoader();
      const rules = await loader.load();
      const rule = rules.find(r => r.id === "codex-13");
      expect(rule).toBeDefined();
      
      const result = await rule!.validator({
        newCode: "async function f() { try { return await x(); } catch(e) {} }",
        operation: "write",
        files: []
      });
      expect(result.passed).toBe(true);
    });
  });
});