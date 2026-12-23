import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REQUIRED_PACK_PATHS } from "../../../scripts/foundry/assert-packed-dist-cli.mjs";

function source(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("host extractors and packed servers", () => {
  it("reads content, target_file, and filePath", () => {
    for (const rel of [
      "src/integrations/grok/hooks/grok-hook-utils.js",
      "src/integrations/cursor/hooks/cursor-hook-utils.js",
    ]) {
      const text = source(rel);
      expect(text, rel).toContain("if (toolInput.content)");
      expect(text, rel).toContain("if (toolInput.filePath)");
      expect(text, rel).toContain("if (toolInput.target_file)");
    }
  });

  it("requires the governance and enforcer server files in the pack", () => {
    for (const rel of [
      "dist/mcps/governance.server.js",
      "dist/mcps/enforcer-tools.server.js",
      "dist/mcps/registry.json",
    ]) {
      expect(REQUIRED_PACK_PATHS).toContain(rel);
    }
    expect(REQUIRED_PACK_PATHS).not.toContain("dist/scripts/integration.js");
  });

  it("resolves installed host hooks from the package root", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { resolveSpeakPath } = await import(
      "../../integrations/openclaw/hooks/pre-tool-gate-runtime.mjs"
    );
    const root = mkdtempSync(join(tmpdir(), "xray-hook-root-"));
    const prevAi = process.env.XRAY_AI_PATH;
    const prevRoot = process.env.XRAY_ROOT;
    try {
      const speak = join(root, "src/integrations/hooks/pre-tool-speak.mjs");
      mkdirSync(join(root, "src/integrations/hooks"), { recursive: true });
      writeFileSync(speak, "export {}\n");
      process.env.XRAY_AI_PATH = root;
      delete process.env.XRAY_ROOT;
      expect(resolveSpeakPath()).toBe(speak);
      const openclaw = source("src/integrations/openclaw/hooks/pre-tool-gate-runtime.mjs");
      const hermes = source("src/integrations/hermes-agent/bridge.mjs");
      expect(openclaw).not.toContain("../../hooks/pre-tool-speak.mjs");
      expect(hermes).not.toContain("../hooks/pre-tool-speak.mjs");
    } finally {
      if (prevAi === undefined) delete process.env.XRAY_AI_PATH;
      else process.env.XRAY_AI_PATH = prevAi;
      if (prevRoot === undefined) delete process.env.XRAY_ROOT;
      else process.env.XRAY_ROOT = prevRoot;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
