import fs from "node:fs";

export function directRunEntry(): string {
  const entry = process.argv[1];
  if (!entry) return "";
  try {
    return fs.realpathSync(entry);
  } catch {
    return "";
  }
}

export function isDirectRun(moduleUrl: string): boolean {
  const entry = directRunEntry();
  return entry.length > 0 && moduleUrl === `file://${entry}`;
}
