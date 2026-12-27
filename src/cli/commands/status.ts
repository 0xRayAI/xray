/**
 * Status CLI Command
 *
 * Shows comprehensive framework status including:
 * - OpenCode installation status
 * - Installed skills
 * - Configured agents
 * - Health metrics
 * - Inference engine status
 *
 * Usage: npx 0xray status
 */

import { readdirSync, existsSync, readFileSync } from "fs";
import { createRequire } from "node:module";
import { join } from "path";
import { getConfigDir } from "../../core/config-paths.js";
import { featuresConfigLoader } from "../../core/features-config.js";
import { formatGogglesStatus, probeGoggles } from "../goggles-status.js";
import type { GogglesStatus } from "../goggles-status.js";

interface StatusReport {
  opencode: {
    installed: boolean;
    configFound: boolean;
  };
  skills: {
    count: number;
    names: string[];
  };
  agents: {
    count: number;
    names: string[];
  };
  health: {
    logPath: string;
    logExists: boolean;
    recentEntries: number;
  };
  inference: {
    active: boolean;
    lastTuning: string | null;
    outcomesCount: number;
    patternsCount: number;
  };
  goggles: GogglesStatus;
}

function getSkillsList(cwd: string): { count: number; names: string[] } {
  const skills: string[] = [];
  const configDir = getConfigDir(cwd);

  const integrationsPath = join(configDir, "integrations");
  if (existsSync(integrationsPath)) {
    const integrationDirs = readdirSync(integrationsPath).filter((f) =>
      existsSync(join(integrationsPath, f, "SKILL.md"))
    );
    skills.push(...integrationDirs);
  }

  const skillsPath = join(configDir, "skills");
  if (existsSync(skillsPath)) {
    const skillDirs = readdirSync(skillsPath).filter((f) =>
      existsSync(join(skillsPath, f, "SKILL.md"))
    );
    skills.push(...skillDirs);
  }

  const opencodeSkillsPath = join(cwd, ".opencode", "skills");
  if (existsSync(opencodeSkillsPath)) {
    const skillDirs = readdirSync(opencodeSkillsPath).filter((f) =>
      existsSync(join(opencodeSkillsPath, f, "SKILL.md"))
    );
    skills.push(...skillDirs);
  }

  const uniqueSkills = [...new Set(skills)];
  return { count: uniqueSkills.length, names: uniqueSkills.sort() };
}

function getAgentsList(cwd: string): { count: number; names: string[] } {
  const agentsFromSkills = [
    "architect",
    "security-auditor",
    "code-reviewer",
    "refactorer",
    "testing-lead",
    "bug-triage-specialist",
    "researcher",
  ];
  const configuredAgents: string[] = [];

  const configDir = getConfigDir(cwd);
  const agentsConfigPath = join(configDir, "xray", "agents.json");
  if (existsSync(agentsConfigPath)) {
    try {
      const config = JSON.parse(readFileSync(agentsConfigPath, "utf-8"));
      if (config.agents) {
        configuredAgents.push(...Object.keys(config.agents));
      }
    } catch { /* ignore */ }
  }

  try {
    const features = featuresConfigLoader.loadConfig();
    if (features.agent_management?.disabled_agents) {
      const disabled = features.agent_management.disabled_agents;
      agentsFromSkills.forEach((agent) => {
        if (!disabled.includes(agent) && !configuredAgents.includes(agent)) {
          configuredAgents.push(agent);
        }
      });
    }
  } catch { /* ignore */ }

  if (configuredAgents.length === 0) {
    configuredAgents.push(...agentsFromSkills);
  }

  return {
    count: configuredAgents.length,
    names: [...new Set(configuredAgents)].sort(),
  };
}

function getHealthMetrics(cwd: string): {
  logPath: string;
  logExists: boolean;
  recentEntries: number;
} {
  const logPath = join(cwd, "logs", "framework", "activity.log");
  const logExists = existsSync(logPath);
  let recentEntries = 0;

  if (logExists) {
    try {
      const content = readFileSync(logPath, "utf-8");
      recentEntries = content.split("\n").filter((l) => l.trim()).length;
    } catch { /* ignore */ }
  }

  return { logPath, logExists, recentEntries };
}

function getInferenceStatus(cwd: string): {
  active: boolean;
  lastTuning: string | null;
  outcomesCount: number;
  patternsCount: number;
} {
  let active = false;
  let lastTuning: string | null = null;
  let outcomesCount = 0;
  let patternsCount = 0;

  try {
    const inferenceDir = join(getConfigDir(cwd), "xray", "inference");
    const tunerStatusPath = join(inferenceDir, "tuner-status.json");
    if (existsSync(tunerStatusPath)) {
      const status = JSON.parse(readFileSync(tunerStatusPath, "utf-8"));
      active = status.running ?? false;
      lastTuning = status.lastTuningTime
        ? new Date(status.lastTuningTime).toISOString()
        : null;
    }

    const outcomesPath = join(inferenceDir, "outcomes.json");
    if (existsSync(outcomesPath)) {
      const outcomes = JSON.parse(readFileSync(outcomesPath, "utf-8"));
      outcomesCount = Array.isArray(outcomes) ? outcomes.length : 0;
    }

    const patternsPath = join(inferenceDir, "patterns.json");
    if (existsSync(patternsPath)) {
      const patterns = JSON.parse(readFileSync(patternsPath, "utf-8"));
      patternsCount = Array.isArray(patterns) ? patterns.length : 0;
    }
  } catch { /* ignore */ }

  return { active, lastTuning, outcomesCount, patternsCount };
}

export function getStatusReport(cwd: string = process.cwd(), packageRoot: string = cwd): StatusReport {
  const opencodeConfigPath = join(cwd, "opencode.json");
  const cwdSkills = getSkillsList(cwd);
  const agents = getAgentsList(cwd);
  const health = getHealthMetrics(cwd);
  const inference = getInferenceStatus(cwd);

  return {
    opencode: {
      installed: existsSync(join(cwd, "node_modules", "0xray")),
      configFound: existsSync(opencodeConfigPath) || existsSync(join(cwd, ".opencode", "enforcer-config.json")),
    },
    skills: cwdSkills,
    agents,
    health,
    inference,
    goggles: probeGoggles(packageRoot, cwd),
  };
}

export function printStatus(report: StatusReport): void {
  const opencodeStatus = report.opencode.installed
    ? "✅ Installed"
    : "ℹ️  Not installed locally";
  const configStatus = report.opencode.configFound 
    ? "✅ Found" 
    : report.opencode.installed 
      ? "ℹ️  Not created yet (optional)"
      : "ℹ️  Not created yet";
  const logStatus = report.health.logExists
    ? `✅ ${report.health.recentEntries} entries`
    : "⚠️  No activity log";
  const inferenceStatus = report.inference.active ? "✅ Active" : "ℹ️  Idle";
  const healthStatus = report.health.recentEntries > 100
    ? "Good"
    : report.health.recentEntries > 0
    ? "Fair"
    : "No data";

  console.log("");
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║" + "0xray Status".padStart(31).padEnd(50) + "║");
  console.log("╚══════════════════════════════════════════════════╝");
  console.log("");
  console.log("📦 0xray package: " + opencodeStatus);
  console.log(`📄 Config:  ${configStatus}`);
  console.log(`📦 Skills:  ${report.skills.count} loaded`);
  console.log(`🤖 Agents:  ${report.agents.count} configured`);
  console.log(
    `⚙️  Inference: ${inferenceStatus} (${report.inference.outcomesCount} outcomes, ${report.inference.patternsCount} patterns)`
  );
  console.log(`📊 Health:  ${healthStatus}`);
  console.log("");

  process.stdout.write(formatGogglesStatus(report.goggles).map((line) =>
    report.goggles.organPresent && line === "Goggles: worn"
      ? "Project guidance: available"
      : line === "Goggles: not found" ? "Project guidance: not found" : line
  ).join("\n") + "\n");

  if (report.skills.names.length > 0) {
    console.log("Installed Skills:");
    const cols = 4;
    const rows = Math.ceil(report.skills.names.length / cols);
    for (let i = 0; i < rows; i++) {
      const row = report.skills.names.slice(i * cols, (i + 1) * cols);
      console.log("  " + row.map((s) => `• ${s}`).join("  "));
    }
    console.log("");
  }

  if (report.agents.names.length > 0) {
    console.log("Agents:");
    const cols = 4;
    const rows = Math.ceil(report.agents.names.length / cols);
    for (let i = 0; i < rows; i++) {
      const row = report.agents.names.slice(i * cols, (i + 1) * cols);
      console.log("  " + row.map((a) => `• ${a}`).join("  "));
    }
    console.log("");
  }

  if (report.inference.lastTuning) {
    console.log(`Last tuning: ${report.inference.lastTuning}`);
    console.log("");
  }
}

export async function statusCommand(packageRoot: string = process.cwd()): Promise<void> {
  const cwd = process.cwd();
  const report = getStatusReport(cwd, packageRoot);
  printStatus(report);
  const suitSeat = createRequire(import.meta.url)("../../../scripts/node/suit-seat.cjs") as {
    suitIsWorn: (cwd: string) => boolean;
  };
  const hotpack = createRequire(import.meta.url)("../../../scripts/node/hotpack.cjs") as {
    status: (opts: { dir: string }) => { ok: boolean; kind: string };
    formatStatus: (report: { ok: boolean; kind: string }) => string;
  };
  const current = hotpack.status({ dir: cwd });
  if (current.kind !== "none") {
    console.log(hotpack.formatStatus(current));
    if (!current.ok) process.exitCode = 1;
  }
  console.log("");
  let ownPackage = false;
  try {
    ownPackage = (JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { name?: string }).name === "0xray";
  } catch { /* A project does not need a package.json before setup. */ }
  const installed = report.opencode.installed || ownPackage;
  if (!suitSeat.suitIsWorn(cwd)) {
    console.log("0xray setup: Not set up");
    console.log(installed
      ? "Next: npx 0xray wear"
      : "Next: npm install 0xray@latest, then npx 0xray wear");
  } else if (!existsSync(join(cwd, ".cursor", "hooks.json"))) {
    console.log("0xray setup: Project files installed");
    console.log("Cursor hooks: Restored or not installed");
    console.log("Next: npx 0xray wear to enable Cursor hooks, or npx 0xray doctor to check the project");
  } else {
    console.log("0xray setup: Ready");
    console.log("Next: Open this project with your AI coding agent and start with AGENTS.md.");
    console.log("To add skills or upgrade: npx 0xray upskill --help");
  }
}

export default statusCommand;
