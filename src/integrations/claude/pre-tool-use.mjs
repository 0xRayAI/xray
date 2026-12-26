#!/usr/bin/env node
/**
 * Claude Code PreToolUse adapter.
 * Load the shared seam dynamically so a missing module still blocks the tool.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const seam = import('../hooks/host-pre-tool-gate.mjs');
seam.catch(() => {});

export async function evaluatePreToolGate(toolName, toolInput, context, dependencies) {
  try {
    const { createHostPreToolGate } = await seam;
    return await createHostPreToolGate('claude')(toolName, toolInput, context, dependencies);
  } catch (err) {
    return {
      allow: false,
      gate: 'hook-error',
      reason: '0xRay pre-tool gate failed to load: ' + (err instanceof Error ? err.message : String(err)),
    };
  }
}

let direct = false;
try {
  direct = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
} catch {
  direct = false;
}

if (direct) {
  try {
    const { runHostPreToolHook } = await seam;
    process.exitCode = await runHostPreToolHook('claude', evaluatePreToolGate);
  } catch (err) {
    const reason = '0xRay pre-tool gate failed to load';
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }) + '\n');
    process.stderr.write(reason + '\n');
    process.exitCode = 2;
  }
}
