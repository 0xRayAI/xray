import type { Command } from "commander";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

interface UpskillCliOptions {
  dir?: string;
  init?: boolean;
  upgrade?: boolean;
  dryRun?: boolean;
  diff?: boolean;
  seat?: string;
  pin?: string;
  overwriteLocal?: boolean;
  allowDowngrade?: boolean;
  json?: boolean;
}

export function registerUpskill(program: Command, packageRoot: string): void {
  program
    .command("upskill [directory]")
    .description("Install or upgrade 0xray, additional skills, and project checks, then verify the installation")
    .option("--dir <dir>", "target project directory")
    .option("--init", "set up a new project")
    .option("--upgrade", "upgrade an existing project")
    .option("--dry-run", "show the changes without writing anything")
    .option("--diff", "show differences between installed and available project files, skills, and checks")
    .option("--seat <seat>", "optional name for the agent using this project")
    .option("--pin <sha256>", "require the installed files to match this SHA-256 checksum")
    .option("--overwrite-local", "replace locally modified managed files after backing them up")
    .option("--allow-downgrade", "allow installing an older 0xray version")
    .option("--json", "print a JSON result")
    .addHelpText("after", "\nExamples:\n  npx 0xray upskill --dry-run   Preview changes without writing files\n  npx 0xray upskill --init      Set up a new project\n  npx 0xray upskill --upgrade   Upgrade an existing project\n")
    .action((directory: string | undefined, opts: UpskillCliOptions) => {
      if (directory && opts.dir) {
        console.error("0xray upskill: FAIL: specify the target only once");
        process.exitCode = 2;
        return;
      }
      const args: string[] = [];
      const target = directory || opts.dir;
      if (target) args.push("--dir", target);
      if (opts.init) args.push("--init");
      if (opts.upgrade) args.push("--upgrade");
      if (opts.dryRun || opts.diff) args.push("--dry-run");
      if (opts.seat) args.push("--seat", opts.seat);
      if (opts.pin) args.push("--pin", opts.pin);
      if (opts.overwriteLocal) args.push("--overwrite-local");
      if (opts.allowDowngrade) args.push("--allow-downgrade");
      if (opts.json) args.push("--json");
      const script = join(packageRoot, "scripts", "node", "upskill.cjs");
      const result = spawnSync(process.execPath, [script, ...args], { stdio: "inherit", cwd: process.cwd() });
      process.exitCode = result.status ?? 1;
    });
}
