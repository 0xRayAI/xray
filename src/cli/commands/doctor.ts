/**
 * Framework doctor. Worn is features.json plus the fastened plant's skills.
 * A missing git checkout does not make a worn suit "not worn".
 * goggles.enabled false fails the command. A missing key stays on.
 * Every entry in the issues list is a hard error and exits 1 (#1482).
 * Informational findings (no config directory, a stray .mcp.json) are
 * warnings only and never change the exit code.
 */
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getConfigDir } from "../../core/config-paths.js";

const requireCjs = createRequire(import.meta.url);
const suitSeat = requireCjs("../../../scripts/node/suit-seat.cjs") as {
  gogglesDisabled: (cwd: string) => boolean;
  wearLine: (cwd: string) => string;
  suitIsWorn: (cwd: string) => boolean;
};

const hotpack = requireCjs("../../../scripts/node/hotpack.cjs") as {
  status: (opts: { dir: string }) => { ok: boolean; kind: string };
  formatStatus: (report: { ok: boolean; kind: string }) => string;
};

export type DoctorResult = {
  text: string;
  exitCode: number;
};

export function runDoctor(cwd: string, nodeVersion: string = process.version): DoctorResult {
  const lines: string[] = [
    "🩺 0xray Doctor",
    "===============================",
    "",
  ];
  const issues: string[] = [];
  const fixes: string[] = [];

  if (!nodeMeetsPatchedLts(nodeVersion)) {
    issues.push("Node.js version too old");
    fixes.push("Upgrade to Node.js 24.22.3+");
  } else {
    lines.push(`✅ Node.js version: ${nodeVersion}`);
  }

  const packageExists = existsSync(join(cwd, "node_modules", "0xray"));
  if (!packageExists) {
    issues.push("0xray package not installed");
    fixes.push("Run: npm install 0xray@latest");
  } else {
    lines.push("✅ 0xray package installed");
  }

  const repertoire = repertoireOnDisk(cwd);
  if (repertoire) {
    lines.push(`✅ repertoire: @0xray/repertoire@${repertoire}`);
  } else {
    issues.push("repertoire missing (built-in 0xray tools)");
    fixes.push("Run: npx 0xray wear");
  }

  const worn = suitSeat.suitIsWorn(cwd);
  lines.push(suitSeat.wearLine(cwd));

  const hotpackStatus = hotpack.status({ dir: cwd });
  if (hotpackStatus.kind !== "none") {
    const line = hotpack.formatStatus(hotpackStatus);
    if (hotpackStatus.ok) lines.push(line);
    else {
      issues.push(line);
      fixes.push("Run: 0xray hotpack status");
    }
  }

  const opencodeExists = existsSync(join(cwd, "opencode.json"));
  const configDir = getConfigDir(cwd);
  const configDirExists = existsSync(configDir);
  if (opencodeExists) {
    lines.push("✅ opencode configuration found");
  } else if (configDirExists) {
    lines.push(`✅ Configuration directory found: ${configDir}`);
  } else {
    lines.push(worn
      ? "ℹ️  No opencode.json or config directory found (run: npx 0xray fix to create)"
      : "ℹ️  No opencode.json or config directory found. Run npx 0xray wear to set up this project.");
  }

  if (existsSync(join(cwd, ".mcp.json"))) {
    const mcpWiring = requireCjs("../../../scripts/node/bridge-mcp-wiring.cjs") as {
      isFrameworkProjectMcpJson: (cwd: string) => boolean;
    };
    if (mcpWiring.isFrameworkProjectMcpJson(cwd)) {
      lines.push("✅ Found .mcp.json - framework MCP servers installed by wear");
    } else {
      lines.push("ℹ️ Found .mcp.json - may conflict with framework");
      fixes.push("Consider removing .mcp.json or excluding framework servers");
    }
  }

  const notes = join(cwd, ".xray", "state", "NOTES.md");
  const gate = [join(cwd, "house", "live", "tools", "exit-gate.mjs"), join(cwd, "node_modules", "0xray", "house", "live", "tools", "exit-gate.mjs")].find((file) => existsSync(file));
  if (gate && existsSync(notes)) {
    const ran = spawnSync(process.execPath, [gate, notes], { encoding: "utf8" });
    const stderr = ran.stderr || "";
    if (ran.error || ran.signal) {
      issues.push(`exit gate crashed: ${ran.signal || ran.error?.message || "no status"}`);
      fixes.push("Rebuild 0xray so the packed exit gate can load its modules");
    } else if (/ERR_MODULE_NOT_FOUND/.test(stderr)) {
      issues.push("exit gate crashed: a packed module is missing");
      fixes.push("Rebuild 0xray so the packed exit gate can load its modules");
    } else if (ran.status !== 0) {
      issues.push("exit gate: a named defect has no GitHub issue, pull, or comment");
      fixes.push("Open or comment the GitHub item, then put repo#n on the newest NOTES section");
    } else {
      lines.push("✅ Project notes check");
    }
  }

  const gogglesOff = suitSeat.gogglesDisabled(cwd);
  if (gogglesOff) {
    issues.push("Project guidance (goggles) is turned off");
    fixes.push("Set goggles.enabled to true in .xray/features.json");
  }

  lines.push("");
  if (issues.length === 0) {
    if (worn) {
      lines.push("🎉 No issues found! 0xray is ready.");
      lines.push("");
      lines.push("Next: npx 0xray validate");
    } else {
      lines.push("ℹ️  No issues found, but 0xray is not set up in this project yet.");
      lines.push("");
      lines.push("Next: npx 0xray wear");
    }
  } else {
    lines.push("⚠️ Issues found:");
    issues.forEach((issue, i) => {
      lines.push(`  ${i + 1}. ${issue}`);
    });
    lines.push("");
    lines.push("🔧 To resolve these issues:");
    const steps = [...new Set(fixes)];
    if (steps.length === 0) steps.push("Run: npx 0xray fix");
    steps.forEach((fix) => {
      lines.push("  • " + fix);
    });
    lines.push("");
    lines.push("Then run npx 0xray doctor again.");
  }
  lines.push("");
  return { text: `${lines.join("\n")}\n`, exitCode: issues.length > 0 ? 1 : 0 };
}

function repertoireOnDisk(cwd: string): string | null {
  const candidates = [
    ["node_modules", "@0xray", "repertoire", "package.json"],
    ["node_modules", "0xray", "vendor", "@0xray", "repertoire", "package.json"],
    ["vendor", "@0xray", "repertoire", "package.json"],
  ];
  for (const parts of candidates) {
    const file = join(cwd, ...parts);
    if (!existsSync(file)) continue;
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (parsed && typeof parsed === "object" && "version" in parsed && typeof parsed.version === "string") {
        return parsed.version;
      }
    } catch {
      return "?";
    }
    return "?";
  }
  return null;
}

/** 11 Nov 2026 patched LTS. 24.22.1 and Node 18/20/22 stay below this floor. */
function nodeMeetsPatchedLts(nodeVersion: string): boolean {
  const parts = nodeVersion.replace(/^v/, "").split(".");
  const major = parseInt(parts[0] || "0", 10);
  const minor = parseInt(parts[1] || "0", 10);
  const patch = parseInt(parts[2] || "0", 10);
  if (major !== 24) return major > 24;
  if (minor !== 22) return minor > 22;
  return patch >= 3;
}
