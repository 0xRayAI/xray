import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkConfigurationFiles } from "../../cli/health-checks.js";

describe("CLI health checkConfigurationFiles (#1457)", () => {
  it("passes when no optional consumer config files are present", () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-health-empty-"));
    try {
      const res = checkConfigurationFiles(dir);
      expect(res.ok).toBe(true);
      expect(res.checkedFiles).toEqual([]);
      expect(res.invalidFiles).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes when present consumer config files are valid JSON objects", () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-health-valid-"));
    try {
      mkdirSync(join(dir, ".xray"), { recursive: true });
      writeFileSync(join(dir, "opencode.json"), JSON.stringify({ model: "ok" }));
      writeFileSync(join(dir, ".xray", "features.json"), JSON.stringify({ enabled: true }));
      const res = checkConfigurationFiles(dir);
      expect(res.ok).toBe(true);
      expect(res.checkedFiles).toEqual(["opencode.json", ".xray/features.json"]);
      expect(res.invalidFiles).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails when a present config file contains corrupt JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-health-corrupt-"));
    try {
      mkdirSync(join(dir, ".xray"), { recursive: true });
      writeFileSync(join(dir, ".xray", "config.json"), "{ not-valid-json");
      const res = checkConfigurationFiles(dir);
      expect(res.ok).toBe(false);
      expect(res.invalidFiles).toEqual([".xray/config.json"]);
      expect(res.message).toContain(".xray/config.json");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails when a present config file is valid JSON but not a plain object", () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-health-nonobj-"));
    try {
      writeFileSync(join(dir, "opencode.json"), "[]");
      const res = checkConfigurationFiles(dir);
      expect(res.ok).toBe(false);
      expect(res.invalidFiles).toEqual(["opencode.json"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
