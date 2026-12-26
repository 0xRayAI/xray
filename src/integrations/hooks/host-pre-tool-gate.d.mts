import type { Readable } from 'node:stream';
import type { DelegationGateFeatures, PreToolGateResult, ToolGateInput } from '../../nucleus/delegation-gate.js';

export type PreToolHost = 'grok' | 'cursor' | 'hermes' | 'opencode' | 'openclaw' | 'codex' | 'claude';

export interface HostPreToolContext {
  projectRoot: string;
  sessionId?: string | null;
  features?: DelegationGateFeatures;
  command?: string;
}

export interface HostPreToolRoute {
  agent?: string;
  gate?: string;
  hookSpecificOutput?: { hookEventName?: string; additionalContext?: string };
  [key: string]: unknown;
}

export interface HostPreToolDecision {
  allow: boolean;
  reason?: string;
  gate?: string;
  hint?: unknown;
  stage?: 'core' | 'extra' | 'lens' | 'error';
  core?: PreToolGateResult;
  lens?: { decision?: string; reason?: string; gate?: string } | null;
  route?: HostPreToolRoute | null;
  error?: unknown;
}

export interface HostGateModule {
  evaluatePreToolGate: (...args: any[]) => unknown;
  loadDelegationGateFeatures: (...args: any[]) => unknown;
}

export interface HostSpeakModule {
  lensBeforeResearch: (root: string, tool: string, spoken: string) => unknown;
  repertoireRoute: (operation: string) => unknown;
}

export interface HostPreToolDependencies {
  gate?: HostGateModule;
  loadGate?: () => HostGateModule | Promise<HostGateModule>;
  loadSpeak?: () => HostSpeakModule | Promise<HostSpeakModule>;
  extraCheck?: (tool: string, args: ToolGateInput, content: string) => string | null | undefined;
  routeAfterLensNotice?: boolean;
  timeoutMs?: number;
}

export type HostPreToolGate = (
  toolName: string,
  toolInput: ToolGateInput | undefined,
  context: HostPreToolContext,
  dependencies?: HostPreToolDependencies,
) => Promise<HostPreToolDecision>;

export const DEFAULT_PRE_TOOL_TIMEOUT_MS: number;
export function createHostPreToolGate(host: PreToolHost, defaults?: HostPreToolDependencies): HostPreToolGate;
export function createSyncHostPreToolGate(
  host: PreToolHost,
  defaults?: HostPreToolDependencies,
): (toolName: string, toolInput: ToolGateInput | undefined, context: HostPreToolContext, dependencies?: HostPreToolDependencies) => HostPreToolDecision;
export function loadSpeakFromPath(file: string): Promise<HostSpeakModule>;
export function runHostPreToolHook(host: 'claude' | 'codex', evaluate: HostPreToolGate, stdin?: Readable): Promise<number>;
