import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const bridge = path.join(root, "src/integrations/hermes-agent/bridge.mjs");

describe.skipIf(process.platform === "win32")("Hermes skill installer security (#1493)", () => {
  let dir: string;
  let log: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-skill-security-"));
    log = path.join(dir, "calls.jsonl");
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    fs.symlinkSync(process.execPath, path.join(bin, "node"));
    fs.writeFileSync(
      path.join(bin, "npx"),
      "#!" + process.execPath + "\n" +
      "require('fs').appendFileSync(" + JSON.stringify(log) + ", JSON.stringify({args:process.argv.slice(2),secret:process.env.GITHUB_TOKEN || null})+'\\n');\n",
      { mode: 0o755 },
    );
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function run(payload: Record<string, unknown>): Record<string, unknown> {
    const output = execFileSync(process.execPath, [bridge, "--cwd", dir], {
      encoding: "utf8",
      input: JSON.stringify(payload),
      timeout: 20000,
      env: {
        PATH: path.join(dir, "bin") + ":/usr/bin:/bin",
        HOME: dir,
        XRAY_ROOT: dir,
        GITHUB_TOKEN: "test-github-secret",
      },
    });
    return JSON.parse(output.trim().split("\n").pop()!);
  }

  function calls(): Array<{ args: string[]; secret: string | null }> {
    return fs.existsSync(log)
      ? fs.readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line))
      : [];
  }

  it("passes a valid source as one argument without forwarding secrets", () => {
    expect(run({ command: "skill-install", source: "owner/repo" }).status).toBe("ok");
    expect(calls()).toEqual([{ args: ["0xray", "skill:install", "--", "owner/repo"], secret: null }]);
  });

  it.each(["owner/repo; touch marker", "$(id)", "\x60id\x60", "--upload-pack=id"])(
    "rejects unsafe source: %s",
    (source) => {
      expect(run({ command: "skill-install", source }).error).toBeDefined();
      expect(calls()).toEqual([]);
    },
  );

  it("rejects shell syntax in registry actions", () => {
    expect(run({ command: "skill-registry", action: "list; touch marker" }).error).toBeDefined();
    expect(calls()).toEqual([]);
  });
});
