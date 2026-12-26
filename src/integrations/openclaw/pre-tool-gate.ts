/**
 * OpenClaw host-agent PreToolUse adapter.
 * Platform still lacks a native consumer tool-block API; this SSOT is what
 * install writes to ~/.openclaw/hooks and what the integration uses on tool.before.
 */
import { createRequire } from 'node:module';
import {
  evaluatePreToolGate as evaluateCorePreToolGate,
  loadDelegationGateFeatures,
  type ToolGateInput,
} from '../../nucleus/delegation-gate.js';
import {
  createSyncHostPreToolGate,
  type HostSpeakModule,
} from '../hooks/host-pre-tool-gate.mjs';

const require = createRequire(import.meta.url);

export const evaluatePreToolGate = createSyncHostPreToolGate('openclaw', {
  gate: { evaluatePreToolGate: evaluateCorePreToolGate, loadDelegationGateFeatures },
  loadSpeak: () => require('../hooks/pre-tool-speak.mjs') as HostSpeakModule,
});

export interface OpenClawPreToolContext {
  projectRoot: string;
  sessionId: string;
}

export interface OpenClawPreToolDecision {
  action: 'block' | 'allow';
  allow: boolean;
  reason?: string;
  gate?: string;
  hint?: unknown;
  warn?: boolean;
}

export function evaluateOpenClawHostPreTool(
  toolName: string,
  args: ToolGateInput,
  ctx: OpenClawPreToolContext,
): OpenClawPreToolDecision {
  const outcome = evaluatePreToolGate(toolName, args, {
    projectRoot: ctx.projectRoot,
    sessionId: ctx.sessionId,
  });

  if (outcome.allow !== true) {
    const blocked: OpenClawPreToolDecision = {
      action: 'block',
      allow: false,
    };
    if (outcome.reason !== undefined) blocked.reason = outcome.reason;
    if (outcome.gate !== undefined) blocked.gate = outcome.gate;
    if (outcome.hint) blocked.hint = outcome.hint;
    return blocked;
  }

  const allowed: OpenClawPreToolDecision = {
    action: 'allow',
    allow: true,
  };
  if (outcome.reason) {
    allowed.reason = outcome.reason;
    allowed.warn = true;
  }
  if (outcome.gate) allowed.gate = outcome.gate;
  if (outcome.hint) allowed.hint = outcome.hint;
  return allowed;
}
