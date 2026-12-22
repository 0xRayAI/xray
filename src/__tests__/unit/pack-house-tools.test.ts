import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PACKED = [
  "house/live/tools/exit-gate.mjs",
  "house/live/tools/packet-body.mjs",
  "house/live/feed/cloud_line.py",
  "house/live/tools/live-inbox",
];

describe("packed house tools", () => {
  it("ships exit-gate with packet-body and the cloud line", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { files: string[] };
    for (const rel of PACKED) {
      expect(pkg.files, rel).toContain(rel);
      expect(existsSync(join(process.cwd(), rel)), rel).toBe(true);
    }
  });

  it("exports the nucleus barrel", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { exports: Record<string, unknown> };
    expect(pkg.exports["./nucleus"]).toBeDefined();
  });
});
