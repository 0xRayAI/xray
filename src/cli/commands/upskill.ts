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
    .description("Install or upgrade 0xray core, Suit v5, skills and Discipline #1, then verify the compiled gates")
    .option("--dir <dir>", "target project directory")
    .option("--init", "Day-0 onboarding for a new project")
    .option("--upgrade", "Day-N upgrade of an existing project")
    .option("--dry-run", "show the changes without writing anything")
    .option("--diff", "show differences between the installed and packaged suit, skills and Disciplines")
    .option("--seat <seat>", "seat name recorded in the suit lock")
    .option("--pin <sha256>", "require this pinned template and Discipline digest")
    .option("--overwrite-local", "replace locally modified managed files after backing them up")
    .option("--allow-downgrade", "allow installing an older 0xray version")
    .option("--json", "print a JSON result")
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
