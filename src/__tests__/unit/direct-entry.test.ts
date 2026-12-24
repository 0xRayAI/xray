import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { moduleInvokedDirectly as openClawEntry } from "../../integrations/openclaw/hooks/pre-tool-gate-runtime.mjs";
import { moduleInvokedDirectly as integrationEntry } from "../../scripts/integration.js";
import { moduleInvokedDirectly as sharedEntry } from "../../utils/runtime-helpers.mjs";
import { xrayPackageRoot } from "../../../scripts/helpers/find-project-root.mjs";

function expectRealPathMatch(check: (entry: string, moduleUrl: string) => boolean) {
  const dir = mkdtempSync(join(tmpdir(), "xray-entry-"));
  const alias = join(dir, "entry.mjs");
  writeFileSync(alias, "");
  try {
    const realUrl = pathToFileURL(realpathSync(alias)).href;
    const shownUrl = pathToFileURL(resolve(alias)).href;
    expect(check(alias, realUrl)).toBe(true);
    expect(check(alias, "file:///not-the-entry")).toBe(false);
    if (shownUrl !== realUrl) {
      expect(check(alias, shownUrl)).toBe(false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("direct module entry", () => {
  it("follows the real path for the OpenClaw hook", () => {
    expectRealPathMatch(openClawEntry);
  });

  it("follows the real path for the integration script", () => {
    expectRealPathMatch(integrationEntry);
  });

  it("shares one canonical implementation of moduleInvokedDirectly and xrayPackageRoot (#1457)", () => {
    expect(openClawEntry).toBe(sharedEntry);
    expect(integrationEntry).toBe(sharedEntry);

    const root = resolve(import.meta.dirname, "../../..");
    const openclawSrc = readFileSync(join(root, "src/integrations/openclaw/hooks/pre-tool-gate-runtime.mjs"), "utf8");
    const hermesSrc = readFileSync(join(root, "src/integrations/hermes-agent/bridge.mjs"), "utf8");
    const integrationSrc = readFileSync(join(root, "src/scripts/integration.ts"), "utf8");
    expect(openclawSrc).not.toMatch(/function\s+xrayPackageRoot\b/);
    expect(openclawSrc).not.toMatch(/function\s+moduleInvokedDirectly\b/);
    expect(hermesSrc).not.toMatch(/function\s+xrayPackageRoot\b/);
    expect(integrationSrc).not.toMatch(/function\s+moduleInvokedDirectly\b/);

    const dir = mkdtempSync(join(tmpdir(), "xray-pkgroot-"));
    try {
      const nested = join(dir, "a", "b");
      mkdirSync(nested, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "0xray" }));
      expect(xrayPackageRoot(nested)).toBe(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
