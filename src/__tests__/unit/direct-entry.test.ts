import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { moduleInvokedDirectly as openClawEntry } from "../../integrations/openclaw/hooks/pre-tool-gate-runtime.mjs";
import { moduleInvokedDirectly as integrationEntry } from "../../scripts/integration.js";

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
});
