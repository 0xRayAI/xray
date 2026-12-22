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
      "dist/scripts/integration.js",
    ]) {
      expect(REQUIRED_PACK_PATHS).toContain(rel);
    }
  });
});
