import * as fs from "fs";
import * as path from "path";
import { shouldTriggerCycle, accumulateCorpus, InferenceCorpus } from "./inference-accumulator.js";
import { DeployVerifier, DeployVerificationResult } from "./deploy-verifier.js";
import { frameworkLogger } from "../core/framework-logger.js";
import { featuresConfigLoader } from "../core/features-config.js";
import { mcpClientManager } from "../mcps/mcp-client.js";
import { getConfigDir } from "../core/config-paths.js";
import { generateProposals } from "./inference-proposal-generator.js";
import { applyProposals as applyProposalsEx } from "./inference-applier.js";
import { applyDecisionMatrix } from "../governance/governance-core.js";
import { recordLesson } from "../memory-routing/record-lesson.js";
import { writeLessonPickup } from "../memory-routing/lesson-pickup.js";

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

const CYCLE_STATE_FILE = "inference-cycle-state.json";
const CYCLE_HISTORY_FILE = "inference-cycle-history.json";
const GRADED_LESSON_IDS_FILE = "inference-cycle-graded-ids.json";
const HISTORY_CAP = 50;
const LESSON_ID_PREFIXES = ["named:", "pattern:", "problem:", "wrong:"] as const;

function isLessonProposalId(id: string): boolean {
  return LESSON_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

function lessonIdsFromUnknown(parsed: unknown): string[] {
  if (!Array.isArray(parsed)) return [];
  const ids: string[] = [];
  for (const item of parsed) {
    if (typeof item === "string" && isLessonProposalId(item)) ids.push(item);
  }
  return ids;
}

export type AgentInvoker = (agentName: string, prompt: string) => Promise<string>;

export interface InferenceCycleOptions {
  skipDeployVerify?: boolean;
  skipApply?: boolean;
  skipResearcherReview?: boolean;
  force?: boolean;
}

interface GovernanceToolPayload {
  content?: Array<{ text?: string }>;
}

interface GovernanceWireVote {
  server?: string;
  decision?: string;
  confidence?: number;
}

interface GovernanceWireResult {
  finalDecision?: string;
  averageConfidence?: number;
  votes?: GovernanceWireVote[];
}

interface GovernanceWirePayload {
  results?: GovernanceWireResult[];
  overallDecision?: string;
}

function governanceToolText(result: unknown): string {
  if (typeof result !== "object" || result === null || !("content" in result)) {
    return "";
  }
  const content = (result as GovernanceToolPayload).content;
  const text = content?.[0]?.text;
  return typeof text === "string" ? text : "";
}

function governanceToolIsError(result: unknown): boolean {
  if (typeof result !== "object" || result === null || !("isError" in result)) {
    return false;
  }
  return (result as { isError?: unknown }).isError === true;
}

export class InferenceCycle {
  private static instances = new Map<string, InferenceCycle>();
  private static reEntryLock = false;
  private static governedProposalIds = new Set<string>();

  static getInstance(projectRoot?: string, options?: InferenceCycleOptions): InferenceCycle {
    const root = path.resolve(projectRoot || process.cwd());
    const existing = InferenceCycle.instances.get(root);
    if (existing) {
      if (options) {
        existing.options = { ...existing.options, ...options };
      } else if (existing.options.skipApply) {
        const { skipApply: _skipApply, ...rest } = existing.options;
        existing.options = rest;
      }
      return existing;
    }
    const created = new InferenceCycle(root, undefined, options);
    InferenceCycle.instances.set(root, created);
    return created;
  }

  static resetInstance(): void {
    InferenceCycle.instances.clear();
    InferenceCycle.reEntryLock = false;
    InferenceCycle.governedProposalIds.clear();
  }

  private inferenceDir: string;
  private stateDir: string;
  private projectRoot: string;
  private phase: CyclePhase = "idle";
  private opencodeAvailable: boolean | null = null;
  private agentInvoker: AgentInvoker | null;
  private options: InferenceCycleOptions;

  constructor(projectRoot?: string, agentInvoker?: AgentInvoker, options?: InferenceCycleOptions) {
    this.projectRoot = projectRoot || process.cwd();
    this.inferenceDir = path.join(this.projectRoot, "docs", "inference");
    this.stateDir = path.join(this.projectRoot, ".xray", "inference");
    this.agentInvoker = agentInvoker ?? null;
    this.options = options ?? {};
  }

  async governExternalProposals(proposals: InferenceProposal[]): Promise<InferenceCycleResult> {
    if (InferenceCycle.reEntryLock) {
      const blockedId = `blocked-${Date.now()}`;
      frameworkLogger.log("inference-cycle", "external-re-entry-blocked", "warning", {});
      return this.buildBlockedResult(blockedId, "Cycle in progress — external governance blocked");
    }
    InferenceCycle.reEntryLock = true;

    const startTime = Date.now();
    const cycleId = `external-${Date.now()}`;

    try {
      frameworkLogger.log("inference-cycle", "external-governance-start", "info", {
        cycleId,
        proposalCount: proposals.length,
      });

      this.setPhase("governing");
      let votes: InferenceCycleResult["votes"] = [];
      try {
        votes = await this.governProposals(proposals);
      } catch (e) {
        frameworkLogger.log("inference-cycle", "govern-proposals-error", "error", {
          error: (e as Error).message,
          stack: (e as Error).stack?.substring(0, 500),
        });
        for (const proposal of proposals) {
          votes.push({
            proposalId: proposal.id,
            decision: "reject",
            confidence: 0,
            details: [`rejected: external governance error: ${(e as Error).message}`],
          });
        }
      }

      const approved = proposals.filter(
        (p) => votes.find((v) => v.proposalId === p.id && v.decision === "approve"),
      );
      for (const p of approved) p.status = "approved";
      for (const p of proposals.filter((p) => p.status !== "approved")) p.status = "rejected";

      for (const p of proposals) InferenceCycle.governedProposalIds.add(p.id);

      this.recordGovernedLessons(cycleId, proposals, votes);

      this.setPhase("complete");
      this.saveCycleState(cycleId);

      const result = this.buildResult(cycleId, true, "external proposals", startTime, undefined, proposals, votes);
      this.appendHistory(result);

      frameworkLogger.log("inference-cycle", "external-governance-complete", "info", {
        cycleId,
        approved: approved.length,
        rejected: proposals.length - approved.length,
      });

      return result;
    } finally {
      InferenceCycle.reEntryLock = false;
    }
  }

  async maybeRunCycle(): Promise<InferenceCycleResult> {
    if (InferenceCycle.reEntryLock) {
      const blockedId = `blocked-${Date.now()}`;
      frameworkLogger.log("inference-cycle", "re-entry-blocked", "warning", {});
      return this.buildBlockedResult(blockedId, "Cycle already in progress — re-entry blocked");
    }
    InferenceCycle.reEntryLock = true;

    const startTime = Date.now();
    const cycleId = `cycle-${Date.now()}`;

    try {
      this.setPhase("collecting");

      const lastCycleFile = path.join(this.stateDir, CYCLE_STATE_FILE);
      const threshold = this.options.force ? { trigger: true, reason: "force flag set" } : shouldTriggerCycle(this.inferenceDir, lastCycleFile);

      if (!threshold.trigger) {
        this.setPhase("idle");
        return this.buildResult(cycleId, false, threshold.reason, startTime);
      }

      frameworkLogger.log("inference-cycle", "cycle-triggered", "info", {
        cycleId,
        reason: threshold.reason,
      });

      const corpus = accumulateCorpus(this.inferenceDir);

      this.setPhase("proposing");
      const proposals = generateProposals(corpus, this.loadHistory());

      if (proposals.length === 0) {
        this.setPhase("complete");
        this.saveCycleState(cycleId);
        const emptyResult = this.buildResult(cycleId, true, threshold.reason, startTime, corpus, proposals);
        this.appendHistory(emptyResult);
        return emptyResult;
      }

      this.setPhase("governing");
      let votes: InferenceCycleResult["votes"] = [];
      try {
        votes = await this.governProposals(proposals);
      } catch (e) {
        frameworkLogger.log("inference-cycle", "govern-proposals-error", "error", {
          error: (e as Error).message,
          stack: (e as Error).stack?.substring(0, 500),
        });
        for (const proposal of proposals) {
          votes.push({
            proposalId: proposal.id,
            decision: "reject",
            confidence: 0,
            details: [`rejected: governance error: ${(e as Error).message}`],
          });
        }
      }

      // Track governed proposals for dedup across cycles
      for (const p of proposals) InferenceCycle.governedProposalIds.add(p.id);

      const approved = proposals.filter(
        (p) => votes.find((v) => v.proposalId === p.id && v.decision === "approve"),
      );

      for (const p of approved) {
        p.status = "approved";
      }

      for (const p of proposals.filter((p) => p.status !== "approved")) {
        p.status = "rejected";
      }

      this.recordGovernedLessons(cycleId, proposals, votes);

      if (approved.length > 0) {
        if (!this.options.skipApply) {
          this.setPhase("applying");
          await applyProposalsEx(approved, this.projectRoot, this.agentInvoker, this.options);
        }

        let deployResult: DeployVerificationResult | undefined;

        if (!this.options.skipDeployVerify) {
          this.setPhase("deploying");
          const verifier = new DeployVerifier(this.projectRoot);
          deployResult = verifier.quickVerify();

          this.setPhase("verifying");

          if (deployResult.success) {
            for (const p of approved) {
              p.status = "applied";
            }
          } else {
            const failureReasons = deployResult.checks
              .filter((c) => !c.passed)
              .map((c) => c.output)
              .join("; ");
            frameworkLogger.log("inference-cycle", "deploy-failed", "warning", {
              checks: deployResult.checks.map((c) => ({ name: c.name, passed: c.passed })),
              failureReasons,
            });
          }
        } else {
          for (const p of approved) {
            p.status = "approved";
          }
        }

        this.setPhase("complete");
        this.saveCycleState(cycleId);
        this.appendHistory(this.buildResult(cycleId, true, threshold.reason, startTime, corpus, proposals, votes, deployResult));

        return this.buildResult(cycleId, true, threshold.reason, startTime, corpus, proposals, votes, deployResult);
      }

      this.setPhase("complete");
      this.saveCycleState(cycleId);
      this.appendHistory(this.buildResult(cycleId, true, threshold.reason, startTime, corpus, proposals, votes));

      return this.buildResult(cycleId, true, threshold.reason, startTime, corpus, proposals, votes);
    } finally {
      InferenceCycle.reEntryLock = false;
    }
  }

  /** Approve or reject grades the signals that proposal's sessions already named. needs-revision does not write. */
  private recordGovernedLessons(
    cycleId: string,
    proposals: InferenceProposal[],
    votes: InferenceCycleResult["votes"],
  ): void {
    const alreadyGraded = new Set(
      this.loadHistory().flatMap((cycle) => (cycle.proposals ?? []).map((proposal) => proposal.id)),
    );
    for (const proposal of proposals) {
      if (alreadyGraded.has(proposal.id)) continue;
      const vote = votes.find((item) => item.proposalId === proposal.id);
      if (!vote) continue;
      if (vote.decision !== "approve" && vote.decision !== "reject") continue;
      if (vote.details.some((line) => line.includes("governance error"))) continue;

      const named = proposal.namedSignals ?? [];
      const taught = recordLesson({
        operation: [proposal.title, proposal.description, ...proposal.evidence].join("\n"),
        success: vote.decision === "approve",
        taskId: proposal.id,
        assignedAgent: "inference-cycle",
        sessionId: cycleId,
        signals: named,
        lesson: proposal.lesson ?? "",
      });
      if (taught.length > 0) {
        frameworkLogger.log("inference-cycle", "lesson-recorded", "info", {
          proposalId: proposal.id,
          decision: vote.decision,
          signals: taught,
        });
      }
    }
    writeLessonPickup(this.projectRoot);
  }

  private async governProposals(proposals: InferenceProposal[]): Promise<InferenceCycleResult["votes"]> {
    // Governance MCP is the sole governance path (governance.server.ts + GovernanceService).
    // It calls individual skill MCPs (code-review, security-audit, researcher) internally
    // and integrates with external Dynamo Solar SSOT.
    const useGovernanceMcp = process.env.XRAY_FORCE_MCP_GOVERNANCE === 'true' ||
      this.isGovernanceMcpPreferred();

    if (!useGovernanceMcp) {
      return this.governWithLocalMatrix(proposals);
    }

    const governanceMcpTimeoutMs = 90_000;
    const result = await Promise.race([
      mcpClientManager.callServerTool("governance", "govern_proposals", {
        proposals: proposals.map(p => ({
          id: p.id,
          type: p.type,
          title: p.title,
          description: p.description,
          evidence: p.evidence || [],
          source: p.source || "inference",
          confidence: p.confidence || 0.8,
        })),
        context: { source: "inference-cycle" },
        options: { require_external: true },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Governance MCP timed out after ${governanceMcpTimeoutMs / 1000}s`)),
          governanceMcpTimeoutMs,
        )
      ),
    ]);

    const text = governanceToolText(result);
    if (governanceToolIsError(result)) {
      throw new Error(text || "Governance MCP returned an error");
    }
    const parsed = this.parseGovernanceMcpResponse(text, proposals);
    frameworkLogger.log("inference-cycle", "governance-mcp-primary-path", "info", {
      proposalCount: proposals.length,
      overall: parsed.overallDecision,
    });
    return parsed.votes;
  }

  /** Flag off: the local matrix is the pass. Dynamo is not called and the miss is not stored as a reject. */
  private governWithLocalMatrix(proposals: InferenceProposal[]): InferenceCycleResult["votes"] {
    return proposals.map((proposal) => {
      const resonance = Number.isFinite(proposal.confidence) ? proposal.confidence : 0.8;
      const matrix = applyDecisionMatrix({ resonance });
      const decision = matrix.recommendation === "PASS"
        ? "approve"
        : matrix.recommendation === "REJECT"
          ? "reject"
          : "needs_revision";
      return {
        proposalId: proposal.id,
        decision,
        confidence: matrix.confidence,
        details: ["local-matrix: inference_governance disabled", ...matrix.reasons],
      };
    });
  }

  private isGovernanceMcpPreferred(): boolean {
    try {
      const config = featuresConfigLoader.loadConfig();
      const inferenceGov = (config as { inference_governance?: { enabled?: boolean } }).inference_governance;
      return inferenceGov?.enabled ?? true;
    } catch {
      return true;
    }
  }

  private parseGovernanceMcpResponse(text: string, proposals: InferenceProposal[]): {
    votes: InferenceCycleResult["votes"];
    overallDecision: string;
  } {
    // The governance MCP returns a GovernanceResponse JSON
    try {
      const data = JSON.parse(text) as GovernanceWirePayload;
      const results = data.results || [];
      const votes = proposals.map((p, i) => {
        const r = results[i] || {};
        return {
          proposalId: p.id,
          decision: (r.finalDecision === 'approve' ? 'approve' : r.finalDecision === 'reject' ? 'reject' : 'needs_revision'),
          confidence: r.averageConfidence || 0.75,
          details: (r.votes || []).map((v: GovernanceWireVote) => `${v.server}: ${v.decision} (${v.confidence})`),
        };
      });
      return { votes, overallDecision: data.overallDecision || "needs_revision" };
    } catch {
      const preview = text.substring(0, 300);
      frameworkLogger.log('inference-cycle', 'governance-mcp-parse-failed', 'warning', {
        textPreview: preview,
        proposalCount: proposals.length,
      });
      throw new Error(`governance-mcp: unreadable vote: ${preview || "empty governance response"}`);
    }
  }

  private extractTextFromNdjson(output: string): string {
    const texts: string[] = [];
    for (const line of output.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed);
        if (obj.type === "text" && obj.part?.text) {
          texts.push(obj.part.text);
        }
      } catch {
        // skip non-JSON lines
      }
    }
    return texts.join("\n").trim();
  }

  private resolveOpencodeRoot(): string {
    const configDir = getConfigDir(this.projectRoot);
    if (configDir.includes(".xray") || configDir.includes("xray")) {
      return path.dirname(configDir);
    }
    let dir = this.projectRoot;
    for (let i = 0; i < 10; i++) {
      if (fs.existsSync(path.join(dir, ".opencode"))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    const cwd = process.cwd();
    if (fs.existsSync(path.join(cwd, ".opencode"))) return cwd;
    return this.projectRoot;
  }

  private setPhase(phase: CyclePhase): void {
    this.phase = phase;
    frameworkLogger.log("inference-cycle", "phase-change", "info", { phase });
  }

  getPhase(): CyclePhase {
    return this.phase;
  }

  private saveCycleState(cycleId: string): void {
    if (!fs.existsSync(this.stateDir)) {
      fs.mkdirSync(this.stateDir, { recursive: true });
    }
    fs.writeFileSync(
      path.join(this.stateDir, CYCLE_STATE_FILE),
      JSON.stringify({
        cycleId,
        completedAt: new Date().toISOString(),
        phase: this.phase,
      }),
    );
  }

  private appendHistory(result: InferenceCycleResult): void {
    if (!fs.existsSync(this.stateDir)) {
      fs.mkdirSync(this.stateDir, { recursive: true });
    }
    const historyPath = path.join(this.stateDir, CYCLE_HISTORY_FILE);
    let history: InferenceCycleResult[] = [];
    if (fs.existsSync(historyPath)) {
      try {
        history = JSON.parse(fs.readFileSync(historyPath, "utf-8"));
      } catch {
        history = [];
      }
    }
    history.push(result);
    const dropped = history.length > HISTORY_CAP ? history.slice(0, history.length - HISTORY_CAP) : [];
    if (history.length > HISTORY_CAP) history = history.slice(-HISTORY_CAP);
    this.retainDroppedLessonIds(dropped, history);
    fs.writeFileSync(historyPath, JSON.stringify(history, null, 2));
  }

  /** Lesson ids that leave the 50-entry window stay covered. Empty cycles do not erase them. */
  private retainDroppedLessonIds(dropped: InferenceCycleResult[], kept: InferenceCycleResult[]): void {
    if (dropped.length === 0) return;
    const keptIds = new Set(kept.flatMap((cycle) => (cycle.proposals ?? []).map((proposal) => proposal.id)));
    const retained = new Set(this.readRetainedLessonIds());
    let changed = false;
    for (const cycle of dropped) {
      for (const proposal of cycle.proposals ?? []) {
        if (!isLessonProposalId(proposal.id)) continue;
        if (keptIds.has(proposal.id) || retained.has(proposal.id)) continue;
        retained.add(proposal.id);
        changed = true;
      }
    }
    if (!changed) return;
    if (!fs.existsSync(this.stateDir)) {
      fs.mkdirSync(this.stateDir, { recursive: true });
    }
    fs.writeFileSync(
      path.join(this.stateDir, GRADED_LESSON_IDS_FILE),
      JSON.stringify([...retained].sort(), null, 2),
    );
  }

  private readRetainedLessonIds(): string[] {
    const file = path.join(this.stateDir, GRADED_LESSON_IDS_FILE);
    if (!fs.existsSync(file)) return [];
    try {
      return lessonIdsFromUnknown(JSON.parse(fs.readFileSync(file, "utf-8")));
    } catch {
      return [];
    }
  }

  private retainedLessonCycle(ids: string[]): InferenceCycleResult {
    return {
      cycleId: "retained-lessons",
      triggered: false,
      triggerReason: "lesson ids kept past the history cap",
      corpusSummary: { sessions: 0, totalCommits: 0, recurringPatterns: 0, recurringProblems: 0 },
      proposals: ids.map((id) => ({
        id,
        type: "codify" as const,
        title: id,
        description: "",
        evidence: [],
        confidence: 0,
        source: "recurring_pattern" as const,
        status: "pending" as const,
      })),
      votes: [],
      phase: "complete",
      completedAt: "1970-01-01T00:00:00.000Z",
      duration: 0,
    };
  }

  private loadHistory(): InferenceCycleResult[] {
    const historyPath = path.join(this.stateDir, CYCLE_HISTORY_FILE);
    let history: InferenceCycleResult[] = [];
    if (fs.existsSync(historyPath)) {
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(historyPath, "utf-8"));
        history = Array.isArray(parsed) ? parsed as InferenceCycleResult[] : [];
      } catch {
        history = [];
      }
    }
    const present = new Set(history.flatMap((cycle) => (cycle.proposals ?? []).map((proposal) => proposal.id)));
    const missing = this.readRetainedLessonIds().filter((id) => !present.has(id));
    if (missing.length === 0) return history;
    return [this.retainedLessonCycle(missing), ...history];
  }

  private buildBlockedResult(cycleId: string, reason: string): InferenceCycleResult {
    return {
      cycleId,
      triggered: false,
      triggerReason: reason,
      corpusSummary: { sessions: 0, totalCommits: 0, recurringPatterns: 0, recurringProblems: 0 },
      proposals: [],
      votes: [],
      phase: "idle",
      completedAt: new Date().toISOString(),
      duration: 0,
    };
  }

  private buildResult(
    cycleId: string,
    triggered: boolean,
    reason: string,
    startTime: number,
    corpus?: InferenceCorpus,
    proposals?: InferenceProposal[],
    votes?: InferenceCycleResult["votes"],
    deployVerification?: DeployVerificationResult,
  ): InferenceCycleResult {
    return {
      cycleId,
      triggered,
      triggerReason: reason,
      corpusSummary: corpus
        ? {
            sessions: corpus.sessions.length,
            totalCommits: corpus.totalCommits,
            recurringPatterns: corpus.recurringPatterns.length,
            recurringProblems: corpus.recurringProblems.length,
          }
        : { sessions: 0, totalCommits: 0, recurringPatterns: 0, recurringProblems: 0 },
      proposals: proposals || [],
      votes: votes || [],
      deployVerification,
      phase: this.phase,
      completedAt: new Date().toISOString(),
      duration: Date.now() - startTime,
    };
  }
}
