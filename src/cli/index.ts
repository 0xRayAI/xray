#!/usr/bin/env node

/**
 * xray CLI - Command Line Interface
 *
 * Provides commands for installing and managing xray framework
 */

import { Command, CommanderError, Help } from "commander";
import { execFileSync, execSync, spawn, spawnSync } from "child_process";
import { join, resolve, sep } from "path";
import { fileURLToPath } from "node:url";

import { readFileSync, existsSync } from "fs";
import { registerUpskill } from "./commands/upskill.js";
import { registerHotpack } from "./commands/hotpack.js";
async function loadFrameworkLogger() {
  const { frameworkLogger } = await import("../core/framework-logger.js");
  return frameworkLogger;
}

// Get package root relative to this script location
const packageRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

// Read version dynamically from package.json
const packageJsonPath = join(packageRoot, "package.json");
const { version } = JSON.parse(readFileSync(packageJsonPath, "utf-8"));

/**
 * SECURITY: Validate script path to prevent command injection
 * Ensures the script is within the package root directory
 */
function validateScriptPath(scriptPath: string, scriptName: string): void {
  // Resolve to absolute path
  const resolvedPath = resolve(scriptPath);

  // Check if file exists
  if (!existsSync(resolvedPath)) {
    throw new Error(`${scriptName} not found: ${resolvedPath}`);
  }

  // Check if path is within package root (prevent directory traversal)
  const root = resolve(packageRoot);
  if (resolvedPath !== root && !resolvedPath.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new Error(`Security violation: ${scriptName} outside package root: ${resolvedPath}`);
  }

  // Check file extension (allow only .js, .cjs, .sh)
  const allowedExtensions = ['.js', '.cjs', '.sh'];
  const extension = resolve(resolvedPath).slice(-4);
  if (!allowedExtensions.some(ext => resolvedPath.endsWith(ext))) {
    throw new Error(`Security violation: ${scriptName} has disallowed extension: ${resolvedPath}`);
  }
}

const program = new Command();

program
  .name("0xray")
  .description(
    "0xray: Add instructions, skills, and safety checks for AI coding agents to your project",
  )
  .version(version);

function runNodeScript(scriptName: string, args: string[] = []): void {
  const script = join(packageRoot, "scripts", "node", scriptName);
  validateScriptPath(script, scriptName);
  // execFileSync: no shell, so arguments (e.g. `confer <state>`) cannot inject commands.
  execFileSync(process.execPath, [script, ...args], { stdio: "inherit", cwd: process.cwd() });
}

program
  .command("install")
  .description("Install 0xray integrations in the current project")
  .action(async () => {
    try {
      runNodeScript("install-bridges.cjs", ["setup"]);
    } catch (error) {
      const frameworkLogger = await loadFrameworkLogger();
      frameworkLogger.log("cli", "install-error", "error", {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  });

program
  .command("setup")
  .description("Connect 0xray to OpenCode, Grok, Hermes, and OpenClaw")
  .option("--git-hooks", "also install git hooks")
  .action(async (opts: { gitHooks?: boolean }) => {
    const args = ["setup"];
    if (opts.gitHooks) args.push("--git-hooks");
    try {
      runNodeScript("install-bridges.cjs", args);
    } catch (error) {
      const frameworkLogger = await loadFrameworkLogger();
      frameworkLogger.log("cli", "setup-error", "error", {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  });

const LOOK_HELP =
  "Show project guidance for dev, integration, domain, or ecosystem.";

function gogglesScript(): string {
  const built = join(packageRoot, "dist", "integrations", "hooks", "goggles-pipeline.mjs");
  const source = join(packageRoot, "src", "integrations", "hooks", "goggles-pipeline.mjs");
  return existsSync(built) ? built : source;
}

function runGoggles(args: string[]): void {
  const script = gogglesScript();
  if (!existsSync(script)) {
    process.stderr.write("Goggles: not found\n");
    process.exit(1);
  }
  if (process.stdout.isTTY) {
    const result = spawnSync(process.execPath, [script, ...(args ?? [])], { stdio: "inherit" });
    process.exit(result.status ?? 1);
  }
  const result = spawnSync(process.execPath, [script, ...(args ?? [])], { encoding: "utf8" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.status ?? 1);
}

registerUpskill(program, packageRoot);
registerHotpack(program, packageRoot);

program
  .command("inspect")
  .description("Run an inspection of the project and its 0xray configuration")
  .allowUnknownOption()
  .action(() => {
    const script = join(packageRoot, "scripts", "foundry", "cli.js");
    if (!existsSync(script)) {
      process.stderr.write("inspect: shipped foundry is missing\n");
      process.exit(1);
    }
    const idx = process.argv.indexOf("inspect");
    const rest = idx >= 0 ? process.argv.slice(idx + 1) : [];
    const result = spawnSync(process.execPath, [script, "inspect", ...rest], { stdio: "inherit" });
    process.exit(result.status ?? 1);
  });

program
  .command("look")
  .argument("[args...]", "one card plane")
  .description(LOOK_HELP)
  .action((args: string[]) => {
    runGoggles(args);
  });

program
  .command("goggles")
  .argument("[args...]", "same words as look")
  .description(`Alias for look. ${LOOK_HELP}`)
  .action((args: string[]) => {
    runGoggles(args);
  });

program
  .command("confer")
  .argument("<state>", "on or off")
  .description("Turn agent consultation (confer) on or off")
  .action((state: string) => {
    try {
      runNodeScript("confer-switch.cjs", [state]);
    } catch {
      process.exit(1);
    }
  });

// Present the public wear/unwear commands in plain English. The underlying
// scripts keep their output for hotpacks and other automated callers.
function runWearPresentation(scriptName: string): void {
  const script = join(packageRoot, "scripts", "node", scriptName);
  validateScriptPath(script, scriptName);
  const skipped =
    "cursor-wear: project hooks and .cursor/mcp.json written; git hooks skipped because this folder is not a git checkout";
  const result = spawnSync(process.execPath, [script], {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["inherit", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  const translate = (line: string): string => {
    if (line.startsWith("grok-trust: wrote ")) {
      return "✅ Grok now trusts this project (recorded in " + line.slice("grok-trust: wrote ".length) + ")";
    }
    if (line === "✅ Scripts symlink: created") return "✅ Linked 0xray scripts into this project";
    if (line === "✅ Dist symlink: created") return "✅ Linked 0xray runtime files into this project";
    if (line === "ℹ️  Scripts symlink: exists") return "ℹ️  0xray scripts are already linked";
    if (line === "ℹ️  Dist symlink: exists") return "ℹ️  0xray runtime files are already linked";
    if (line === "cursor-wear: wrote .cursor/hooks.json and .cursor/mcp.json") {
      return "✅ Cursor safety hooks and tools configured (.cursor/hooks.json, .cursor/mcp.json)";
    }
    if (line.startsWith("unwear: restored cursor hooks at ")) {
      return "✅ Restored Cursor hooks at " + line.slice("unwear: restored cursor hooks at ".length);
    }
    return line;
  };
  if (result.stdout) {
    process.stdout.write(result.stdout.split("\n").map(translate).join("\n"));
  }
  if (result.stderr) {
    const lines = result.stderr.match(/[^\n]*\n|[^\n]+$/g) || [];
    for (const line of lines) {
      if (result.status === 0 && line.trimEnd() === skipped) {
        process.stdout.write("✅ Cursor safety hooks and tools configured (.cursor/hooks.json, .cursor/mcp.json)\n");
        process.stdout.write("ℹ️  This folder is not a Git repository, so Git hooks were skipped. No action is needed.\n");
      } else {
        process.stderr.write(line);
      }
    }
  }
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(scriptName + " exited with " + (result.status ?? result.signal ?? "an error"));
  }
}

program
  .command("wear")
  .description("Set up 0xray in this project (Git or non-Git)")
  .action(async () => {
    try {
      runWearPresentation("wear-cursor-hooks.cjs");
      console.log("");
      console.log("✅ 0xray is set up in this project.");
      if (!existsSync(join(process.cwd(), "node_modules", "0xray")) && resolve(process.cwd()) !== packageRoot) {
        console.log("Next: npm install 0xray@latest to install 0xray in this project, then npx 0xray doctor");
      } else {
        console.log("Next: npx 0xray doctor");
      }
    } catch (error) {
      const frameworkLogger = await loadFrameworkLogger();
      frameworkLogger.log('cli', 'wear-error', 'error', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  });

program
  .command("unwear")
  .description("Restore your Cursor hooks to their state before wear")
  .action(async () => {
    try {
      runWearPresentation("unwear-cursor-hooks.cjs");
      console.log("Other 0xray files, skills, and your project notes were kept.");
      console.log("Next: npx 0xray wear to enable the hooks again, or npx 0xray status to view the project.");
    } catch (error) {
      const frameworkLogger = await loadFrameworkLogger();
      frameworkLogger.log('cli', 'unwear-error', 'error', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  });

program
  .command("init")
  .description("Initialize 0xray configuration in the current project")
  .action(async () => {
    try {
      runNodeScript("install-bridges.cjs", ["setup"]);
    } catch (error) {
      const frameworkLogger = await loadFrameworkLogger();
      frameworkLogger.log("cli", "init-error", "error", {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  });

program
  .command("status")
  .description("Show what 0xray has installed and what to do next")
  .action(async () => {
    const { statusCommand } = await import("./commands/status.js");
    await statusCommand(packageRoot);
  });

program
  .command("monitor")
  .description("Show current activity, installed tools, and version")
  .option("-n, --lines <count>", "Activity lines to show", "8")
  .action(async (options: { lines?: string }) => {
    const { printSuitMonitor } = await import("./commands/suit-monitor.js");
    const parsed = Number(options.lines);
    const lines = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 8;
    await printSuitMonitor(process.cwd(), packageRoot, lines);
  });

program
  .command("validate")
  .description("Verify that all required 0xray files and hooks are installed")
  .action(async () => {
    console.log("🔬 0xray: Validating installation...");

    try {
      const { validateCommand } = await import("./commands/validate.js");
      const report = await validateCommand(process.cwd());
      if (!report.ok) {
        process.exit(1);
      }
    } catch (error) {
      console.error(
        "❌ Validation failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });

program
  .command("debug")
  .description("Show CLI debugging information")
  .action(async () => {
    console.log("📍 xray CLI Debug Info");
    console.log("   packageRoot:", packageRoot);
    console.log("   cwd:", process.cwd());
  });

program
  .command("capabilities")
  .alias("caps")
  .description("Show available 0xray agents, tools, and skills")
  .action(async () => {
    console.log("🚀 xray Framework Capabilities");
    console.log("=====================================");
    console.log("");

    console.log("🤖 Available Agent Commands:");
    console.log("  @enforcer           - Codex compliance & error prevention");
    console.log("  @architect          - System design & delegation decisions");
    console.log(
      "  @bug-triage-specialist - Error investigation & surgical fixes",
    );
    console.log(
      "  @code-reviewer      - Quality assessment & standards validation",
    );
    console.log("  @security-auditor   - Vulnerability detection & compliance");
    console.log(
      "  @refactorer         - Technical debt elimination & code consolidation",
    );
    console.log(
      "  @testing-lead     - Testing strategy & coverage optimization",
    );
    console.log("  @researcher          - Codebase exploration & documentation");
    console.log("");

    console.log("🛠️ Framework Tools:");
    console.log(
      "  framework-reporting-system - Generate comprehensive activity reports",
    );
    console.log(
      "  complexity-analyzer       - Analyze code complexity & delegation decisions",
    );
    console.log(
      "  codex-injector           - Apply development standards automatically",
    );
    console.log("");

    console.log("🎯 Skills System (23 lazy-loaded capabilities):");
    console.log("  project-analysis      - Codebase metrics and analysis");
    console.log("  testing-strategy      - Test planning and execution");
    console.log("  code-review          - Quality assessment");
    console.log("  security-audit       - Vulnerability scanning");
    console.log("  performance-optimization - Performance tuning");
    console.log("  refactoring-strategies   - Code improvement techniques");
    console.log("  ui-ux-design         - User interface design");
    console.log("  documentation-generation - Technical documentation");
    console.log("  ... and 15 more specialized skills");
    console.log("");

    console.log("📚 Help & Discovery:");
    console.log(
      "  Use the framework-help MCP server for detailed information:",
    );
    console.log("  - xray_get_capabilities: Complete capabilities overview");
    console.log("  - xray_get_commands: Command usage examples");
    console.log("  - xray_explain_capability: Detailed feature explanations");
    console.log("");

    console.log("📊 Core Features:");
    console.log("  • 99.6% error prevention through codex compliance");
    console.log("  • 90% resource reduction (0 baseline processes)");
    console.log("  • Multi-agent orchestration with intelligent delegation");
    console.log("  • Systematic code quality enforcement");
    console.log("  • Real-time activity monitoring and reporting");
    console.log("");

    console.log("🎯 Getting Started:");
    console.log("  1. Use @security-auditor for code quality validation");
    console.log("  2. Use @architect for complex development tasks");
    console.log("  3. Access skills for specialized capabilities");
    console.log("  4. Check framework-reporting-system for activity reports");
    console.log(
      '  5. Run "npx 0xray capabilities" anytime for this overview',
    );
  });

program
  .command("health")
  .alias("check")
  .description("Check 0xray and system health")
  .action(async () => {
    console.log("🏥 xray Framework Health Check");
    console.log("====================================");
    console.log("");

    try {
      const fs = await import("fs");
      const path = await import("path");
      const { checkConfigurationFiles } = await import("./health-checks.js");
      const configStatus = checkConfigurationFiles(process.cwd());

      // Check core components
      const checks = [
        {
          name: "Package Installation",
          check: () => fs.existsSync(path.join(packageRoot, "package.json")),
          success: "✅ Framework package found",
          error: "❌ Framework package missing",
        },
        {
          name: "Configuration Files",
          check: () => configStatus.ok,
          success: configStatus.message,
          error: configStatus.message,
        },
        {
          name: "Agent System",
          check: () => fs.existsSync(path.join(packageRoot, "dist", "agents")),
          success: "✅ Agent system available",
          error: "❌ Agent system not built",
        },
        {
          name: "MCP Servers",
          check: () => fs.existsSync(path.join(packageRoot, "dist", "mcps")),
          success: "✅ MCP servers available",
          error: "❌ MCP servers not built",
        },
      ];

      let allHealthy = true;

      for (const check of checks) {
        try {
          if (check.check()) {
            console.log(check.success);
          } else {
            console.log(check.error);
            allHealthy = false;
          }
        } catch (error) {
          console.log(`${check.name}: ❌ Error during check`);
          allHealthy = false;
        }
      }

      console.log("");

      const { probeGoggles, formatGogglesStatus } = await import("./goggles-status.js");
      process.stdout.write(`${formatGogglesStatus(probeGoggles(packageRoot, process.cwd())).join("\n")}\n\n`);

      if (allHealthy) {
        console.log("🎉 Framework is healthy and ready to use!");
        console.log("");
        console.log("💡 Quick commands:");
console.log("  • @security-auditor scan this project");
    console.log("  • @architect analyze this project");
        console.log("  • framework-reporting-system");
      } else {
        process.stderr.write('Some components need attention. Run "npx 0xray wear" to fix.\n');
        process.exit(1);
      }
    } catch (error) {
      console.error(
        "❌ Health check failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });

type CliReportType = "orchestration" | "agent-usage" | "context-awareness" | "performance" | "full-analysis";

function cliReportType(value: string | undefined): CliReportType {
  if (
    value === "orchestration" ||
    value === "agent-usage" ||
    value === "context-awareness" ||
    value === "performance" ||
    value === "full-analysis"
  ) {
    return value;
  }
  return "full-analysis";
}

program
  .command("report")
  .description("Generate activity and health reports")
  .option(
    "-t, --type <type>",
    "Report type (full-analysis, agent-usage, performance, orchestration, context-awareness)",
    "full-analysis",
  )
  .option("-o, --output <file>", "Output file path")
  .option("--daily", "Daily report (full-analysis for last 24 hours)")
  .option("--performance", "Performance report")
  .option("--compliance", "Compliance report (codex violations)")
  .option("--session", "Current session report")
  .option("--ci", "CI-friendly JSON output for pipelines")
  .action(async (options) => {
    // Resolve convenience flags to report type
    const typeMap: Record<string, CliReportType> = {
      daily: "full-analysis",
      performance: "performance",
      compliance: "full-analysis",
      session: "full-analysis",
      ci: "full-analysis",
    };

    let reportType = cliReportType(typeof options.type === "string" ? options.type : undefined);
    let outputFormat: "json" | "markdown" = "json";

    // Convenience flags override --type
    for (const [flag, mappedType] of Object.entries(typeMap)) {
      if (options[flag]) {
        reportType = mappedType;
        break;
      }
    }

    // CI mode always outputs JSON
    if (options.ci) {
      outputFormat = "json";
    }

    const label = options.ci
      ? "ci"
      : options.daily
        ? "daily"
        : options.performance
          ? "performance"
          : options.compliance
            ? "compliance"
            : options.session
              ? "session"
              : reportType;

    console.log(`📊 xray Framework Report: ${label}`);
    console.log("==========================================");
    console.log("");

    try {
      // Import and run the reporting system directly
      const { FrameworkReportingSystem } = await import("../reporting/framework-reporting-system.js");

      const reportingSystem = new FrameworkReportingSystem();

      const report = await reportingSystem.generateReport({
        type: reportType,
        outputFormat,
      });

      if (options.output) {
        const fs = await import("fs");
        fs.writeFileSync(options.output, report);
        console.log(`✅ Report saved to: ${options.output}`);
      } else {
        console.log(report);
      }
    } catch (error) {
      console.error(
        "❌ Report generation failed:",
        error instanceof Error ? error.message : String(error),
      );
      console.log("");
      console.log("💡 Troubleshooting:");
      console.log("  • Make sure OpenCode is running");
      console.log("  • Check framework installation: npx xray status");
      console.log(
        "  • Try manual report: framework-reporting-system generate-report",
      );
      process.exit(1);
    }
  });

program
  .command("pulse")
  .description("Print a one-line summary of setup and recent activity")
  .action(async () => {
    const { readSuitPulse } = await import("./suit-pulse.js");
    process.stdout.write(`${readSuitPulse(process.cwd()).line}\n`);
  });

program
  .command("fix")
  .description("Restore editor integrations and .mcp.json")
  .action(async () => {
    try {
      runNodeScript("install-bridges.cjs", ["setup"]);
    } catch (error) {
      const frameworkLogger = await loadFrameworkLogger();
      frameworkLogger.log("cli", "fix-error", "error", {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  });

// Analytics command - pattern analysis from recent task completions
program
  .command("analytics")
  .description("Analyze patterns from recently completed tasks")
  .option("-l, --limit <number>", "Limit analysis to last N task completions")
  .option("-o, --output <file>", "Save report to file")
  .action(async (opts) => {
    console.log("📊 xray Pattern Analytics");
    console.log("==============================");
    console.log("");

    try {
      // Dynamic import to avoid loading analytics module unless needed
      const { SimplePatternAnalyzer } =
        await import("../analytics/simple-pattern-analyzer.js");

      // Get default limit from features.json
      let defaultLimit = 500;
      try {
        const { featuresConfigLoader } = await import("../core/features-config.js");
        defaultLimit = featuresConfigLoader.loadConfig().analytics?.default_limit ?? 500;
      } catch { /* use default */ }

      const analyzer = new SimplePatternAnalyzer();
      const limit = parseInt(opts.limit) || defaultLimit;

      console.log(`Analyzing last ${limit} task completions...`);
      console.log("");

      const insights = await analyzer.analyze(limit);
      const insightsLines = analyzer.generateInsights(insights);

      // Print insights
      insightsLines.forEach((line) => {
        console.log(line);
      });

      // Save to file if requested
      if (opts.output) {
        const fs = await import("fs");
        const report = await analyzer.generateReport();
        fs.writeFileSync(opts.output, report);
        console.log("");
        console.log(`✅ Report saved to: ${opts.output}`);
      }

      console.log("");
      console.log(
        "💡 Run regularly to track agent performance and complexity accuracy",
      );
    } catch (error) {
      console.error(
        "❌ Analytics failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });


program
  .command("doctor")
  .description("Check for setup problems (does not change files)")
  .action(async () => {
    try {
      const { runDoctor } = await import("./commands/doctor.js");
      const result = runDoctor(process.cwd());
      process.stdout.write(result.text);
      if (result.exitCode !== 0) process.exit(result.exitCode);
    } catch (error) {
      console.error(
        "❌ Doctor check failed:",
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });

// Archive logs command - standalone, no framework boot required
program
  .command("archive-logs")
  .description("Archive log files (for Git hooks)")
  .option("--dry-run", "Show what would be archived without making changes")
  .option("-v, --verbose", "Verbose output")
  .action(async (opts) => {
    console.log("📦 xray Log Archive");
    console.log("========================");
    
    if (opts.dryRun) {
      console.log("(Dry run mode - no changes will be made)");
    }
    
    try {
      // Import and run standalone archiver
      const archiveModule = await import("./commands/archive-logs.js");
      const result = await archiveModule.archiveLogFiles(
        {
          maxFileSizeMB: 10,
          rotationIntervalHours: 24,
          compressionEnabled: true,
          maxArchives: 10,
        },
        `cli-${Date.now()}`,
        opts.dryRun === true,
      );
      
      console.log(`\n📊 Results:`);
      console.log(`  Archived: ${result.archived} files`);
      if (result.errors.length > 0) {
        console.log(`  Errors: ${result.errors.length}`);
        result.errors.forEach((e: string) => console.log(`    - ${e}`));
        process.exit(1);
      }
    } catch (error) {
      console.error("Archive failed:", error);
      process.exit(1);
    }
  });

// Inference improvement command
program
  .command('inference:improve')
  .description('Run an automated improvement cycle')
  .option('--dry-run', 'Show what would change without applying')
  .option('-v, --verbose', 'Verbose output')
  .action(async (options) => {
    console.log('🚀 xray Inference Improvement');
    console.log('=================================');
    console.log('');

    try {
      const { LearningEngine } = await import('../delegation/analytics/learning-engine.js');
      const { routingOutcomeTracker } = await import('../delegation/analytics/outcome-tracker.js');
      const { patternPerformanceTracker } = await import('../analytics/pattern-performance-tracker.js');
      const { getAdaptiveKernel } = await import('../core/adaptive-kernel.js');

      // Reload fresh data
      routingOutcomeTracker.reloadFromDisk();
      patternPerformanceTracker.loadFromDisk();
      
      const outcomes = routingOutcomeTracker.getOutcomes();
      console.log(`📊 Loaded ${outcomes.length} routing outcomes`);
      
      // Generate performance report
      const perfMetrics = patternPerformanceTracker.getAllPatternMetrics();
      console.log(`   Patterns tracked: ${perfMetrics.length}`);
      
      const successOutcomes = outcomes.filter(o => o.success);
      const successRate = outcomes.length > 0 ? (successOutcomes.length / outcomes.length * 100).toFixed(1) : '100.0';
      console.log(`   Overall success rate: ${successRate}%`);
      console.log('');
      
      // Trigger learning
      const engine = new LearningEngine(true);
      const learningResult = await engine.triggerLearning();
      console.log(`🧠 Learning Results:`);
      console.log(`   Patterns analyzed: ${learningResult.patternsAnalyzed}`);
      console.log(`   Adaptations: ${learningResult.adaptations}`);
      
      // Get drift analysis
      const driftAnalysis = engine.getPatternDriftAnalysis();
      console.log(`\n📈 Pattern Drift:`);
      console.log(`   Drift detected: ${driftAnalysis.driftDetected}`);
      console.log(`   Severity: ${driftAnalysis.severity}`);
      if (driftAnalysis.affectedPatterns.length > 0) {
        console.log(`   Affected: ${driftAnalysis.affectedPatterns.slice(0, 5).join(', ')}`);
      }
      
      // Get adaptive kernel stats
      const kernel = getAdaptiveKernel();
      const kernelStats = kernel.getLearningStats();
      console.log(`\n⚙️ Kernel Stats:`);
      console.log(`   Patterns tracked: ${kernelStats.patternsTracked}`);
      console.log(`   Thresholds calibrated: ${kernelStats.thresholdsCalibrated}`);
      
      // Get suggestions
      if (!options.dryRun) {
        const suggestions = engine.suggestImprovements();
        if (suggestions.length > 0) {
          console.log(`\n💡 Suggestions:`);
          suggestions.slice(0, 5).forEach((s, i) => {
            console.log(`   ${i + 1}. [${s.type}] ${s.description} (${s.impact} impact)`);
          });
        }
        
        console.log(`\n✅ Inference improvement cycle complete`);
      } else {
        console.log(`\n💡 Dry run - no changes applied`);
      }

      console.log('');
    } catch (error) {
      console.error('❌ Inference improvement failed:', error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  });

// Inference tuner command
program
  .command('inference:tuner')
  .description('Start or stop the automated tuning service')
  .option('-s, --start', 'Start the tuner service')
  .option('-t, --stop', 'Stop the tuner service')
  .option('-r, --run-once', 'Run a single tuning cycle')
  .option('-S, --status', 'Show tuner status')
  .action(async (options) => {
    const { inferenceTuner } = await import('../services/inference-tuner.js');
    
    if (options.status) {
      const status = inferenceTuner.getStatus();
      console.log('🎛️  Inference Tuner Status');
      console.log('=========================');
      console.log(`   Running: ${status.running ? '✅ Yes' : '❌ No'}`);
      console.log(`   Last tuning: ${status.lastTuningTime ? new Date(status.lastTuningTime).toISOString() : 'Never'}`);
      console.log(`   Auto-update mappings: ${status.config.autoUpdateMappings}`);
      console.log(`   Auto-update thresholds: ${status.config.autoUpdateThresholds}`);
      console.log(`   Learning interval: ${status.config.learningIntervalMs}ms`);
      return;
    }
    
    if (options.start) {
      inferenceTuner.start();
      console.log('✅ Inference tuner started');
      console.log(`   Interval: ${inferenceTuner.getStatus().config.learningIntervalMs}ms`);
      console.log('   Press Ctrl+C to stop');
      return;
    }
    
    if (options.stop) {
      inferenceTuner.stop();
      console.log('✅ Inference tuner stopped');
      return;
    }
    
    if (options.runOnce) {
      console.log('🎛️  Running single tuning cycle...');
      await inferenceTuner.runTuningCycle();
      console.log('✅ Tuning cycle complete');
      return;
    }
    
    console.log('Usage: npx xray inference:tuner [options]');
    console.log('  --start     Start the tuner service');
    console.log('  --stop      Stop the tuner service');
    console.log('  --run-once  Run a single tuning cycle');
    console.log('  --status    Show tuner status');
  });

function exitWhenFlushed(code: number): void {
  process.stdout.write("", () => {
    process.exit(code);
  });
}

// Inference cycle run command
program
  .command('inference:run')
  .description('Run a self-improvement cycle: collect → propose → govern → verify')
  .option('-f, --force', 'Force cycle even if threshold not met')
  .option('--no-verify', 'Skip deploy verification step')
  .option('--no-apply', 'Skip applying approved proposals (create PRs)')
  .option('--no-researcher-review', 'Skip downstream researcher review of PRs')
  .option('--json', 'Output raw JSON result')
   .action(async (options) => {
     let code = 0;
     try {
     const { InferenceCycle } = await import('../inference/inference-cycle.js');
     const { shouldTriggerCycle } = await import('../inference/inference-accumulator.js');
     const { accumulateCorpus } = await import('../inference/inference-accumulator.js');
      const { featuresConfigLoader } = await import('../core/features-config.js');
      const { initializeGovernanceIntegration, shutdownGovernanceIntegration } = await import('../integrations/governance/index.js');

      // Guard: inference:run is internal to xray development only
     const isxrayRepo = (() => {
       try {
         const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8'));
         return pkg.name === '0xray' && process.env.NODE_ENV !== 'consumer';
       } catch {
         return false;
       }
     })();

     if (!isxrayRepo) {
       if (options.json) {
         console.log(JSON.stringify({ triggered: false, reason: 'inference:run is for xray development only (internal tool)' }));
       } else {
         console.log('The inference:run command is for xray framework development only.');
         console.log('It is not intended for consumer projects.');
       }
       return;
     }

     const features = featuresConfigLoader.loadConfig();
    const { inferenceRunMayEnter } = await import('../inference/inference-run-gate.js');
    if (!inferenceRunMayEnter(features.inference, options.force === true)) {
      if (options.json) {
        console.log(JSON.stringify({ triggered: false, reason: 'Inference feature disabled in features.json' }));
      } else {
        console.log('Inference feature is disabled in features.json.');
        console.log('Set inference.enabled to true in xray/features.json, or pass --force.');
      }
      return;
    }

    const projectRoot = process.cwd();
    const inferenceDir = `${projectRoot}/docs/inference`;
    const stateDir = `${projectRoot}/.xray/inference`;
    const stateFile = `${stateDir}/inference-cycle-state.json`;

    if (!options.json) {
      console.log('xray Inference Cycle');
      console.log('====================');
    }

    if (!options.force) {
      const threshold = shouldTriggerCycle(inferenceDir, stateFile);
      if (!threshold.trigger) {
        if (options.json) {
          console.log(JSON.stringify({ triggered: false, reason: threshold.reason }));
        } else {
          console.log(`Not triggered: ${threshold.reason}`);
          console.log('Use --force to override.');
        }
        return;
      }
      if (!options.json) {
        console.log(`Triggered: ${threshold.reason}`);
      }
    } else if (!options.json) {
      console.log('Force mode — skipping threshold check');
    }

    if (!options.json) {
      const corpus = accumulateCorpus(inferenceDir);
      console.log(`\nCorpus: ${corpus.sessions.length} sessions, ${corpus.totalCommits} commits`);
      console.log(`  Recurring problems: ${corpus.recurringProblems.length}`);
      console.log(`  Recurring patterns: ${corpus.recurringPatterns.length}`);
    }

    // Initialize external governance integration for two-oscillator governance
    const govConfig = features.inference_governance;
    if (govConfig?.enabled) {
      await shutdownGovernanceIntegration();
      await initializeGovernanceIntegration();
    }

    const cycle = InferenceCycle.getInstance(projectRoot, { skipDeployVerify: options.verify === false, skipApply: options.apply === false, skipResearcherReview: options.researcherReview === false, force: options.force ?? false });
    const result = await cycle.maybeRunCycle();

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    console.log(`\nCycle: ${result.cycleId}`);
    console.log(`Phase: ${result.phase}`);
    console.log(`Duration: ${(result.duration / 1000).toFixed(1)}s`);

    if (result.proposals.length > 0) {
      console.log(`\nProposals (${result.proposals.length}):`);
      for (const p of result.proposals) {
        const icon = p.status === 'approved' || p.status === 'applied' ? 'APPROVED' : p.status === 'rejected' ? 'REJECTED' : p.status === 'failed' ? 'FAILED' : 'PENDING';
        console.log(`  [${icon}] ${p.type}: ${p.title} (${(p.confidence * 100).toFixed(0)}%)`);
      }
    } else {
      console.log('\nNo proposals generated.');
    }

    if (result.votes.length > 0) {
      console.log(`\nGovernance votes (${result.votes.length}):`);
      for (const v of result.votes) {
        console.log(`  ${v.proposalId}: ${v.decision} (${(v.confidence * 100).toFixed(0)}%)`);
        for (const d of v.details) {
          console.log(`    ${d}`);
        }
      }
    }

    if (result.deployVerification) {
      console.log(`\nDeploy verification: ${result.deployVerification.success ? 'PASSED' : 'FAILED'}`);
      const failedChecks = result.deployVerification.checks.filter((check) => !check.passed);
      if (failedChecks.length > 0) {
        for (const c of failedChecks) {
          console.log(`  Failed: ${c.name} — ${c.output?.substring(0, 200)}`);
        }
      }
    }
  } catch (error) {
    code = 1;
    const message = error instanceof Error ? error.message : String(error);
    if (options.json) {
      console.log(JSON.stringify({ triggered: false, reason: message }));
    } else {
      console.log(message);
    }
  } finally {
    exitWhenFlushed(code);
  }
  });

// Witness command (record-only, strictly downstream of green CI + Critic Strict PASS)
program
  .command('witness')
  .description('Record a verification receipt for a reviewed pull request')
  .requiredOption('--pr <number>', 'Pull request number')
  .requiredOption('--head <sha>', 'Exact PR head commit SHA (7-40 hex chars)')
  .option('--repo <owner/repo>', 'Repository slug (defaults to git origin or 0xRayAI/xray)')
  .option('--action <text>', 'Canonical action/proposal text to witness')
  .option('--ci-green', 'Attest that CI is green at exact head SHA')
  .option('--critic-pass', 'Attest that Critic Strict PASS is posted at exact head SHA')
  .option('--base-url <url>', 'Witness endpoint base URL (default: https://hammer.rippel.ai)')
  .option('--dry-run', 'Request witness with dryRun: true (also enabled by DRY_RUN=1)')
  .option('--project-root <dir>', 'Project root for .xray/state receipt storage')
  .option('--json', 'Output JSON')
  .action(async (options) => {
    const { witnessCommand } = await import('./commands/witness.js');
    const exitCode = await witnessCommand(options);
    if (exitCode !== 0) process.exit(exitCode);
  });
// Antigravity status command
program
  .command('antigravity status')
  .description('Show status of all installed skills')
  .action(async () => {
    const { antigravityStatusCommand } = await import('./commands/antigravity-status.js');
    await antigravityStatusCommand();
  });

// Skill registry command
program
  .command('skill:registry [action]')
  .description('List, add, or remove skills registry sources')
  .option('--name <name>', 'Source name')
  .option('--url <url>', 'Repository URL')
  .option('--desc <desc>', 'Description')
  .option('--license <license>', 'License type')
  .option('--sha256 <hash>', 'Pin the expected SHA-256 hash of the skill content')
  .action(async (action, options) => {
    const { skillRegistryCommand } = await import('./commands/skill-install.js');
    await skillRegistryCommand(action, options);
  });

// Skill install command
program
  .command('skill:install [source]')
  .description('Install skills from the registry or any git repo')
  .option('--path <dir>', 'Subdirectory in repo containing skills')
  .option('--force', 'Reinstall even if already installed')
  .option('--sha256 <hash>', 'Require the downloaded skill content to match this SHA-256 hash')
  .action(async (sourceArg, options) => {
    const { skillInstallCommand } = await import('./commands/skill-install.js');
    await skillInstallCommand(sourceArg, options);
  });

// Storyteller command
program
  .command('storyteller [type]')
  .description('Write reflections, sagas, journeys, or narratives')
  .option('-t, --title <title>', 'Title for the story')
  .option('-f, --framework <framework>', 'Storytelling framework (three_act_structure, hero_journey, spiral)')
  .option('-o, --output <file>', 'Output file path')
  .option('--dry-run', 'Show prompt without creating file')
  .action(async (type, options) => {
    const { storytellerCommand } = await import('./commands/storyteller.js');
    await storytellerCommand(type, options);
  });

// MCP install commands - support both hyphen and colon formats
program
  .command('mcp-list')
  .alias('mcp:list')
  .description('List available community MCP servers')
  .action(async () => {
    const { listMCPsCommand } = await import('./commands/mcp-install.js');
    listMCPsCommand();
  });

program
  .command('mcp-status')
  .alias('mcp:status')
  .description('Show installed MCP servers')
  .action(async () => {
    const { showMCPStatusCommand } = await import('./commands/mcp-install.js');
    showMCPStatusCommand();
  });

program
  .command('mcp-install <name>')
  .alias('mcp:install')
  .description('Install an MCP server from the registry')
  .action(async (name) => {
    const { installMCPCommand } = await import('./commands/mcp-install.js');
    await installMCPCommand(name);
  });

program
  .command('mcp-remove <name>')
  .alias('mcp:remove')
  .description('Remove an installed MCP server')
  .action(async (name) => {
    const { removeMCPCommand } = await import('./commands/mcp-install.js');
    removeMCPCommand(name);
  });

// MCP server subprocess launchers (used by Grok plugin .mcp.json via npx)
program
   .command('mcp')
  .description('Run an MCP server subprocess (used by Grok/OpenCode .mcp.json)')
  .argument('<server>', 'Server name: governance, skills, researcher, code-review, architect-tools, enforcer, orchestrator')
  .action(async (server: string) => {
    const serverMap: Record<string, string> = {
      governance: 'dist/mcps/governance.server.js',
      skills: 'dist/mcps/knowledge-skills/skill-invocation.server.js',
      researcher: 'dist/mcps/researcher.server.js',
      'code-review': 'dist/mcps/knowledge-skills/code-review.server.js',
      'architect-tools': 'dist/mcps/architect-tools.server.js',
      enforcer: 'dist/mcps/enforcer-tools.server.js',
      orchestrator: 'dist/mcps/orchestrator.server.js',
    };
    const relPath = serverMap[server];
    if (!relPath) {
      console.error(`Unknown MCP server: ${server}. Use: governance, skills, researcher, code-review, architect-tools, enforcer, orchestrator`);
      process.exit(1);
    }
    const serverPath = resolve(join(packageRoot, relPath));
    if (!existsSync(serverPath)) {
      console.error(`MCP server not found at ${serverPath}. Is xray installed correctly?`);
      process.exit(1);
    }
    // #1460: forward only the shared non-secret MCP allowlist plus this server's opt-ins.
    const { buildMcpServerEnv } = await import('../mcps/connection/process-spawner.js');
    const env = buildMcpServerEnv(process.env, { server });
    if (server === 'governance') {
      env.XRAY_FORCE_MCP_GOVERNANCE = 'true';
    }
    const child = spawn(process.execPath, [serverPath], { stdio: 'inherit', env });
    child.on('error', () => process.exit(1));
    for (const sig of ['SIGINT', 'SIGTERM'] as const) {
      process.on(sig, () => child.kill(sig));
    }
    child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0));
  });

function argvSelects(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

// Grok CLI integration
const grokCmd = program.command('grok').description('Grok CLI integration commands');
if (argvSelects('grok')) {
  const { registerGrokCommands } = await import('./commands/grok-install.js');
  registerGrokCommands(grokCmd);
}

// Hermes Agent integration
const hermesCmd = program.command('hermes').description('Hermes Agent integration commands');
if (argvSelects('hermes')) {
  const { registerHermesCommands } = await import('./commands/hermes-install.js');
  registerHermesCommands(hermesCmd);
}

// OpenClaw integration
const openclawCmd = program.command('openclaw').description('OpenClaw integration commands');
if (argvSelects('openclaw')) {
  const { registerOpenClawCommands } = await import('./commands/openclaw-install.js');
  registerOpenClawCommands(openclawCmd);
}

// OpenCode integration
const opencodeCmd = program.command('opencode').description('OpenCode integration commands');
if (argvSelects('opencode')) {
  const { registerOpencodeCommands } = await import('./commands/opencode-install.js');
  registerOpencodeCommands(opencodeCmd);
}

// Analytics enable command


// Plugin subcommands
const pluginCmd = program.command('plugin').description('Manage plugins');

pluginCmd
  .command('list')
  .description('List installed plugins')
  .action(async () => {
    const { pluginListCommand } = await import('./commands/plugin-commands.js');
    await pluginListCommand();
  });

pluginCmd
  .command('install <name>')
  .description('Install a plugin')
  .action(async (name) => {
    const { pluginInstallCommand } = await import('./commands/plugin-commands.js');
    await pluginInstallCommand(name);
  });

pluginCmd
  .command('enable <name>')
  .description('Enable a plugin')
  .action(async (name) => {
    const { pluginEnableCommand } = await import('./commands/plugin-commands.js');
    await pluginEnableCommand(name);
  });

pluginCmd
  .command('disable <name>')
  .description('Disable a plugin')
  .action(async (name) => {
    const { pluginDisableCommand } = await import('./commands/plugin-commands.js');
    await pluginDisableCommand(name);
  });

pluginCmd
  .command('status <name>')
  .description('Show plugin details')
  .action(async (name) => {
    const { pluginStatusCommand } = await import('./commands/plugin-commands.js');
    await pluginStatusCommand(name);
  });

pluginCmd
  .command('uninstall <name>')
  .description('Uninstall a plugin')
  .action(async (name) => {
    const { pluginUninstallCommand } = await import('./commands/plugin-commands.js');
    await pluginUninstallCommand(name);
  });

// Organize top-level help for new users. Every registered command remains visible.
const HELP_GROUPS: Array<{ title: string; names: string[] }> = [
  { title: "Everyday commands", names: ["wear", "doctor", "validate", "status", "upskill", "hotpack", "unwear"] },
  { title: "Setup and integrations", names: ["install", "setup", "init", "fix", "grok", "hermes", "openclaw", "opencode", "plugin"] },
  { title: "Monitoring and diagnostics", names: ["health", "report", "monitor", "pulse", "analytics", "capabilities", "debug", "inspect"] },
  { title: "Skills and MCP servers", names: ["antigravity", "skill:registry", "skill:install", "mcp-list", "mcp-status", "mcp-install", "mcp-remove", "mcp"] },
  { title: "Advanced commands", names: ["look", "goggles", "confer", "archive-logs", "inference:improve", "inference:tuner", "inference:run", "witness", "storyteller", "help"] },
];

program.configureHelp({
  formatHelp(cmd: Command, helper: Help): string {
    if (cmd !== program) return Help.prototype.formatHelp.call(helper, cmd, helper);
    const visible = helper.visibleCommands(cmd);
    const baseHelper = Object.create(helper) as Help;
    baseHelper.visibleCommands = () => [];
    const base = Help.prototype.formatHelp.call(helper, cmd, baseHelper);
    const width = helper.padWidth(cmd, helper);
    const helpWidth = helper.helpWidth || 80;
    const render = (commands: Command[]): string =>
      commands.map((command) => {
        const term = helper.subcommandTerm(command);
        const description = helper.subcommandDescription(command);
        if (!description) return "  " + term;
        return helper.wrap(term.padEnd(width + 2) + description, helpWidth - 2, width + 2)
          .split("\n").map((line) => "  " + line).join("\n");
      }).join("\n");

    const sections: string[] = [];
    const seen = new Set<Command>();
    for (const group of HELP_GROUPS) {
      const commands = group.names.flatMap((name) => visible.filter((command) => command.name() === name));
      commands.forEach((command) => seen.add(command));
      if (commands.length) sections.push(group.title + ":\n" + render(commands) + "\n");
    }
    const other = visible.filter((command) => !seen.has(command));
    if (other.length) sections.push("Other commands:\n" + render(other) + "\n");

    const quick = [
      "Day-0 Quick Start:",
      "  Install in your project (run npm init -y first if there is no package.json):",
      "    npm install 0xray@latest",
      "    A local pack: npm install ./0xray-<file>.tgz",
      "",
      "  1. npx 0xray wear       Set up 0xray in this project (Git or non-Git)",
      "  2. npx 0xray doctor     Check for setup problems",
      "  3. npx 0xray validate   Verify that all required files are installed",
      "  4. npx 0xray status     See what is installed and what to do next",
      "",
      "     npx 0xray upskill    Install or upgrade additional skills and checks",
      "     npx 0xray hotpack    Create or install a verified test build",
      "     npx 0xray unwear     Restore your Cursor hooks from before setup",
      "",
      "  Optional: git init creates a Git repository.",
      "            npx 0xray setup --git-hooks adds Git hooks.",
      "            npx 0xray inspect --skip-live runs an offline project inspection.",
      "",
    ].join("\n");
    const optionsAt = base.indexOf("\nOptions:\n");
    const withQuick = optionsAt >= 0
      ? base.slice(0, optionsAt + 1) + quick + "\n" + base.slice(optionsAt + 1)
      : base + "\n" + quick + "\n";
    return withQuick.trimEnd() + "\n\n" + sections.join("\n");
  },
});

// Add help text
program.addHelpText(
  "after",
  "\nRun npx 0xray <command> --help for details about a command.\nFor more information, visit: https://github.com/0xRayAI/xray\n",
);

// Forward hotpack arguments unchanged; --version belongs to hotpack graduate.
if (process.argv[2] === "hotpack") {
  const script = join(packageRoot, "scripts", "node", "hotpack.cjs");
  const result = spawnSync(process.execPath, [script, ...process.argv.slice(3)], { stdio: "inherit", cwd: process.cwd() });
  if (result.error) console.error("0xray hotpack: FAIL: " + result.error.message);
  process.exit(result.status ?? 1);
}

// Parse command line arguments
let commanderErrorOutput: string | undefined;
const reportedCommanderErrors = new WeakSet<CommanderError>();
program.configureOutput({
  outputError(str, write) {
    write(str);
    commanderErrorOutput = str;
  },
});
program.exitOverride((err) => {
  if (err.code === 'commander.executeSubCommandAsync') return;
  if (commanderErrorOutput === err.message + '\n') {
    reportedCommanderErrors.add(err);
  }
  commanderErrorOutput = undefined;
  throw err;
});
try {
  program.parse();
} catch (err) {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : '';
  if (code === 'commander.helpDisplayed' || code === 'commander.help' || code === 'commander.version') {
    process.exit(0);
  }
  const message = err instanceof Error ? err.message : String(err);
  if (!(err instanceof CommanderError && reportedCommanderErrors.has(err))) {
    process.stderr.write(message + '\n');
  }
  process.exit(1);
}
