/**
 * Shared direct-entry helper used by OpenClaw PreToolUse runtime and integration.ts.
 */
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * True when `entry` (typically `process.argv[1]`) resolves via `realpathSync`
 * to the same file URL as `moduleUrl` (`import.meta.url`).
 */
export function moduleInvokedDirectly(entry, moduleUrl) {
  if (!entry) return false;
  let resolved = resolve(entry);
  try {
    resolved = realpathSync(entry);
  } catch {
    /* a missing file keeps the path that was passed */
  }
  try {
    return pathToFileURL(resolved).href === moduleUrl;
  } catch {
    return false;
  }
}
