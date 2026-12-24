import { existsSync, readFileSync } from "fs";
import { join } from "path";

export interface ConfigCheckResult {
  ok: boolean;
  checkedFiles: string[];
  invalidFiles: string[];
  message: string;
}

const OPTIONAL_CONSUMER_CONFIGS = [
  "opencode.json",
  ".opencode/enforcer-config.json",
  ".xray/config.json",
  ".xray/features.json",
] as const;

/**
 * Validates any optional consumer JSON configuration files present in `cwd`.
 * - Missing config files are valid (consumer configuration is optional).
 * - Present config files must be readable and parse to a plain JSON object.
 */
export function checkConfigurationFiles(cwd: string): ConfigCheckResult {
  const checkedFiles: string[] = [];
  const invalidFiles: string[] = [];

  for (const rel of OPTIONAL_CONSUMER_CONFIGS) {
    const abs = join(cwd, rel);
    if (!existsSync(abs)) continue;
    checkedFiles.push(rel);
    try {
      const parsed: unknown = JSON.parse(readFileSync(abs, "utf8"));
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        invalidFiles.push(rel);
      }
    } catch {
      invalidFiles.push(rel);
    }
  }

  if (invalidFiles.length > 0) {
    return {
      ok: false,
      checkedFiles,
      invalidFiles,
      message: `❌ Invalid configuration file(s): ${invalidFiles.join(", ")}`,
    };
  }
  if (checkedFiles.length === 0) {
    return {
      ok: true,
      checkedFiles,
      invalidFiles,
      message: "✅ No consumer configuration files present (optional)",
    };
  }
  return {
    ok: true,
    checkedFiles,
    invalidFiles,
    message: `✅ Configuration files valid (${checkedFiles.join(", ")})`,
  };
}
