import type { Command } from "commander";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

export function registerHotpack(program: Command, packageRoot: string): void {
  program
    .command("hotpack [args...]")
    .description("Create, install, check, or switch from a verified test build")
    .helpOption(false)
    .allowUnknownOption()
    .allowExcessArguments()
    .action((args: string[]) => {
      const script = join(packageRoot, "scripts", "node", "hotpack.cjs");
      const result = spawnSync(process.execPath, [script, ...args], { stdio: "inherit", cwd: process.cwd() });
      if (result.error) console.error("0xray hotpack: FAIL: " + result.error.message);
      process.exitCode = result.status ?? 1;
    });
}
