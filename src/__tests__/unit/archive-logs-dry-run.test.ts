import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { archiveLogFiles } from "../../cli/commands/archive-logs.js";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("archiveLogFiles dry run", () => {
  it("passes dryRun and writes no archive", async () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-archive-"));
    dirs.push(dir);
    const framework = join(dir, "logs", "framework");
    mkdirSync(framework, { recursive: true });
    const logPath = join(framework, "activity.log");
    writeFileSync(logPath, "keep this line\n");
    const before = readFileSync(logPath, "utf8");
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const result = await archiveLogFiles(
        {
          maxFileSizeMB: 0,
          rotationIntervalHours: 24,
          compressionEnabled: true,
          maxArchives: 10,
        },
        "dry-test",
        true,
      );
      expect(result.archived).toBe(0);
      expect(result.errors).toEqual([]);
      expect(readFileSync(logPath, "utf8")).toBe(before);
      expect(readdirSync(framework)).toEqual(["activity.log"]);
    } finally {
      process.chdir(previous);
    }
  });
});
