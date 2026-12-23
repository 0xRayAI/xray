import fs from "node:fs";
import { pathToFileURL } from "node:url";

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
  if (!entry) return false;
  try {
    return moduleUrl === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}
