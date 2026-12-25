/**
 * LLM governance provider types (leaf module).
 *
 * Moved out of llm-governance-provider.ts so local-confer.ts can use them without
 * importing llm-governance-provider.ts, which imports local-confer.ts (#1477).
 * llm-governance-provider.ts re-exports them for backward compatibility.
 */

export type GovernanceRole = "code-review" | "security-audit" | "researcher" | "architect";

export type GovernanceMiss = "not-configured" | "error" | "timeout" | "empty" | "unparseable";

export interface GovernanceAttempt {
  vote: GovernanceVote | null;
  miss: GovernanceMiss | null;
}

export interface GovernanceVote {
  decision: "approve" | "reject" | "abstain" | "needs_revision";
  confidence: number;
  reasoning: string;
}
