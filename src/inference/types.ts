/**
 * Inference cycle types (leaf module).
 *
 * InferenceProposal, InferenceCycleResult, CyclePhase, and AgentInvoker live here so
 * proposal-applier, inference-agent-invoker, inference-applier, and
 * inference-proposal-generator can depend on them without importing inference-cycle.ts,
 * which imports those modules (circular imports, #1477).
 * inference-cycle.ts re-exports them for backward compatibility.
 */

import type { DeployVerificationResult } from "./deploy-verifier.js";

export interface InferenceProposal {
  id: string;
  type: "fix" | "refactor" | "automate" | "guard" | "codify";
  title: string;
  description: string;
  evidence: string[];
  confidence: number;
  source: "recurring_problem" | "recurring_pattern" | "wrong_turn";
  status: "pending" | "approved" | "rejected" | "applied" | "failed";
  /** Repertoire signals the sessions behind this proposal already named. */
  namedSignals?: string[];
  /** Approaches, solutions, or the wrong turn from those sessions. */
  lesson?: string;
}

export interface InferenceCycleResult {
  cycleId: string;
  triggered: boolean;
  triggerReason: string;
  corpusSummary: {
    sessions: number;
    totalCommits: number;
    recurringPatterns: number;
    recurringProblems: number;
  };
  proposals: InferenceProposal[];
  votes: {
    proposalId: string;
    decision: string;
    confidence: number;
    details: string[];
  }[];
  deployVerification?: DeployVerificationResult | undefined;
  phase: CyclePhase;
  completedAt: string;
  duration: number;
}

export type CyclePhase =
  | "idle"
  | "collecting"
  | "proposing"
  | "governing"
  | "applying"
  | "deploying"
  | "verifying"
  | "complete"
  | "failed";

export type AgentInvoker = (agentName: string, prompt: string) => Promise<string>;
