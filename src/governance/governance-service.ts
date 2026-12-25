/**
 * GovernanceService
 *
 * Central orchestrator for governance.
 *
 * Architecture:
 *   - Internal Layer: 3 real skill MCPs (code-review, security-audit, researcher)
 *     → Internal deliberation based on knowledge and code patterns.
 *
 *   - External Filter: Dynamo Solar SSOT
 *     → Single Source of Truth governance signal based on sunlight physics,
 *       a neural net, and temporal first principles. This is a required check.
 *
 *   - Merge Layer: governance-core.ts (weighted voting + PHI/TAU matrix)
 *
 * Dynamo Solar SSOT is treated as a mandatory external filter (not optional, not a fallback).
 */

import { mcpClientManager } from '../mcps/mcp-client.js';
import { callInProcessSkill, type MCPToolResult } from '../mcps/in-process-skill-registry.js';
import {
  getGovernanceIntegration,
  type InferenceGovernanceIntegration,
} from '../integrations/governance/index.js';
import type { InferenceProposal } from '../inference/inference-cycle.js';
import {
  GovernanceProposal,
  GovernanceVote,
  GovernanceResult,
  GovernanceContext,
  GovernOptions,
  GovernanceRequest,
  GovernanceResponse,
} from './governance-types.js';
import {
  applyDecisionMatrix,
  calculateMetamorphosisScore,
  mergeVotes,
} from './governance-core.js';
import { frameworkLogger } from '../core/framework-logger.js';
import { parseVote } from './llm-governance-provider.js';
import { featuresConfigLoader, type InferenceGovernanceConfig } from '../core/features-config.js';
import { lensPlane } from '../integrations/hooks/goggles-pipeline.mjs';

export class GovernanceService {
  constructor() {
    // We deliberately do *not* cache the integration here.
    // On Vercel / serverless, initializeGovernanceIntegration() may be called
    // after the first getGovernanceService() instance is created.
    // We always fetch fresh via getGovernanceIntegration() on each govern() call.
  }

  /**
   * Main entry point: Govern a set of proposals.
   *
   * Flow:
   *   1. Internal deliberation → 3 real skill MCPs (code-review, security-audit, researcher)
   *   2. External filter       → Dynamo Solar SSOT (via InferenceGovernanceIntegration)
   *   3. Merge                 → governance-core.ts (weighted + PHI/TAU logic)
   *
   * Dynamo Solar SSOT is treated as a hard requirement by default.
   */
  async govern(request: GovernanceRequest): Promise<GovernanceResponse> {
    const { proposals, context, options } = request;
    const requireExternal = this.resolveRequireExternalDynamo(options?.requireExternalDynamo);
    const timeoutMs = options?.timeoutMs ?? 90000;
    const maxAbstentionThreshold = options?.maxAbstentionThreshold ?? 1.0;

    frameworkLogger.log('governance-service', 'govern-start', 'info', {
      proposalCount: proposals.length,
      context,
      requireExternalDynamo: requireExternal,
      timeoutMs,
    });

    // Early validation: Dynamo Solar SSOT is a hard requirement
    if (requireExternal) {
      const integration = getGovernanceIntegration();
      if (!integration?.isAvailable?.()) {
        const message =
          'Dynamo Solar SSOT is required but InferenceGovernanceIntegration is not available. ' +
          'Call initializeGovernanceIntegration() early in application startup.';

        frameworkLogger.log('governance-service', 'dynamo-solar-ssot-unavailable', 'error', { message });
        throw new Error(message);
      }
    }

    // Run governance with end-to-end timeout
    const result = await this.runGovernanceWithTimeout(
      proposals,
      context,
      requireExternal,
      timeoutMs,
      options?.metamorphosisThreshold,
    );

    // Check abstention threshold
    if (result.results.length > 0 && maxAbstentionThreshold < 1.0) {
      const totalVotes = result.results.reduce((sum, r) => sum + r.votes.length, 0);
      const abstentions = result.results.reduce(
        (sum, r) => sum + r.votes.filter(v => v.decision === 'abstain').length, 0,
      );
      const abstentionRatio = totalVotes > 0 ? abstentions / totalVotes : 0;
      if (abstentionRatio > maxAbstentionThreshold) {
        const message =
          `Abstention ratio ${abstentionRatio.toFixed(2)} exceeds threshold ${maxAbstentionThreshold} — ` +
          'too many governance servers unavailable';
        frameworkLogger.log('governance-service', 'abstention-threshold-exceeded', 'error', {
          abstentionRatio,
          maxAbstentionThreshold,
        });
        throw new Error(message);
      }
    }

    const approved = result.results.filter(r => r.finalDecision === 'approve').length;
    const needsRevision = result.results.filter(r => r.finalDecision === 'needs_revision').length;
    const rejected = result.results.filter(r => r.finalDecision === 'reject').length;
    const abstained = result.results.filter(r => r.finalDecision === 'abstain').length;

    return {
      results: result.results,
      overallDecision: approved > proposals.length * 0.6
        ? 'approve'
        : rejected > approved ? 'reject'
        : abstained > 0 && abstained === proposals.length ? 'reject' : 'needs_revision',
      summary: {
        total: proposals.length,
        approved,
        needsRevision,
        rejected,
      },
    };
  }

  private readInferenceGovernance(): InferenceGovernanceConfig | undefined {
    try {
      return featuresConfigLoader.loadConfig().inference_governance;
    } catch {
      return undefined;
    }
  }

  /** Shipped inference_governance.enabled is false. Only an explicit true turns Dynamo on. */
  private isInferenceGovernanceEnabled(): boolean {
    return this.readInferenceGovernance()?.enabled === true;
  }

  private resolveRequireExternalDynamo(explicit?: boolean): boolean {
    const ig = this.readInferenceGovernance();
    // enabled:false is the master switch: an explicit requireExternalDynamo true cannot reopen Dynamo.
    if (ig?.enabled !== true) return false;
    if (explicit !== undefined) return explicit;
    if (process.env.XRAY_LOCAL_MODE === '1' || process.env.XRAY_LOCAL_MODE === 'true') {
      return false;
    }
    if (ig.require_external_dynamo === false) return false;
    if (ig.local_mode === true) return false;
    return true;
  }

  private async runGovernanceWithTimeout(
    proposals: GovernanceProposal[],
    context: GovernanceContext | undefined,
    requireExternal: boolean,
    timeoutMs: number,
    metamorphosisThreshold = 0.7,
  ): Promise<{ results: GovernanceResult[] }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => reject(new Error(`Governance timed out after ${timeoutMs}ms`)),
        { once: true },
      );
    });
    aborted.catch(() => undefined);

    try {
      return await Promise.race([this.runGovernance(proposals, context, requireExternal, metamorphosisThreshold), aborted]);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async runGovernance(
    proposals: GovernanceProposal[],
    context: GovernanceContext | undefined,
    requireExternal: boolean,
    metamorphosisThreshold: number,
  ): Promise<{ results: GovernanceResult[] }> {
      // 1. Call the three real skill MCPs (one call per server, returns array of votes, one per proposal)
      const [codeReviewVotes, securityVotes, researcherVotes] = await Promise.all([
        this.callSkillServer("code-review", proposals, context),
        this.callSkillServer("security-audit", proposals, context),
        this.callSkillServer("researcher", proposals, context),
      ]);

      // 2. Always call external Dynamo (required) - returns array of arrays (one inner array per proposal)
      const externalVotes = await this.callExternalDynamo(proposals, requireExternal);

      // 3. Merge everything
      const results: GovernanceResult[] = proposals.map((proposal, index) => {
        const votes: GovernanceVote[] = [
          codeReviewVotes[index] || { server: "code-review", decision: "abstain", confidence: 0.3, reasoning: "missing" },
          securityVotes[index] || { server: "security-audit", decision: "abstain", confidence: 0.3, reasoning: "missing" },
          researcherVotes[index] || { server: "researcher", decision: "abstain", confidence: 0.3, reasoning: "missing" },
          ...(externalVotes[index] || []),
        ];

        const merged = mergeVotes(votes);
        const externalVote = votes.find((v) => v.server === 'external-dynamo');

        let finalDecision = merged.finalDecision;
        let averageConfidence = merged.averageConfidence;
        let moralOverride: GovernanceResult['moralOverride'] = 'none';

        if (
          externalVote &&
          (externalVote.moralTension ||
            externalVote.moralScore != null ||
            externalVote.moralFusion != null)
        ) {
          const matrixInput: Parameters<typeof applyDecisionMatrix>[0] = {
            resonance: averageConfidence,
          };
          const fusion = externalVote.moralFusion;
          if (typeof fusion === 'number' && Number.isFinite(fusion)) {
            matrixInput.isotopicRatio = fusion;
            matrixInput.moralFusion = fusion;
          }
          if (externalVote.moralTension != null) {
            matrixInput.moralTension = externalVote.moralTension;
          }
          if (externalVote.moralScore != null) {
            matrixInput.moralScore = externalVote.moralScore;
          }
          const matrix = applyDecisionMatrix(matrixInput);
          moralOverride = matrix.moralOverride ?? 'none';
          if (matrix.recommendation === 'REJECT') {
            finalDecision = 'reject';
          } else if (matrix.recommendation === 'NEEDS_REVISION' && finalDecision === 'approve') {
            finalDecision = 'needs_revision';
          } else if (matrix.recommendation === 'PASS' && finalDecision !== 'reject') {
            finalDecision = 'approve';
          }
          averageConfidence = matrix.confidence;
        }

        let metamorphosisScore: number | undefined;
        if (proposal.type === 'metamorphosis' || proposal.source === 'metamorphosis') {
          const proposalType =
            proposal.type === 'compliance'
              ? 'compliance'
              : proposal.type === 'automate' || proposal.type === 'codify'
                ? proposal.type
                : 'fix';
          const metamorphosisInput: Parameters<typeof calculateMetamorphosisScore>[0] = {
            averageConfidence,
            proposalType,
            resonanceScore: averageConfidence,
          };
          if (externalVote?.moralFusion != null) {
            metamorphosisInput.historicalCoherence = externalVote.moralFusion;
          }
          metamorphosisScore = calculateMetamorphosisScore(metamorphosisInput);
          // A reject is final. The score may only move an approve down to needs_revision.
          if (
            metamorphosisScore < metamorphosisThreshold &&
            finalDecision === 'approve' &&
            moralOverride !== 'rejected_critical'
          ) {
            finalDecision = 'needs_revision';
          }
        }

        const plane = lensPlane(`${proposal.title} ${proposal.description}`);
        const about = [proposal.title, proposal.description, ...(proposal.evidence ?? [])].join('\n');
        let reasoningSummary = merged.reasoningSummary;
        if (
          plane.files.length > 0 &&
          finalDecision === 'approve' &&
          !plane.files.some((file) => about.includes(file))
        ) {
          finalDecision = 'needs_revision';
          reasoningSummary = `${reasoningSummary} Not about ${plane.files[0]}.`.trim();
        }
        return {
          proposalId: proposal.id,
          finalDecision,
          averageConfidence,
          votes,
          reasoningSummary,
          moralOverride,
          ...(metamorphosisScore != null ? { metamorphosisScore } : {}),
        };
      });

      return { results };
  }

  private async callSkillServer(
    serverName: string,
    proposals: GovernanceProposal[],
    context?: GovernanceContext
  ): Promise<GovernanceVote[]> {
    const votes: GovernanceVote[] = [];
    const useInProcess =
      process.env.VERCEL === '1' ||
      !!process.env.RAILWAY_ENVIRONMENT ||
      process.env.XRAY_GOVERNANCE_IN_PROCESS === '1';

    for (const proposal of proposals) {
      try {
        let text = '';

        if (useInProcess) {
          // Vercel / serverless path — use in-process skill instances (no child processes)
          const result = await this.callInProcessSkillWithTimeout(serverName, {
            proposalTitle: proposal.title,
            proposalDescription: proposal.description,
            evidence: proposal.evidence || [],
            proposalType: proposal.type,
            context,
          });
          text = (result as MCPToolResult)?.content?.[0]?.text || '';
        } else {
          // Normal path — real MCP transport
          const result = await mcpClientManager.callServerTool(serverName, 'analyze_proposal', {
            proposalTitle: proposal.title,
            proposalDescription: proposal.description,
            evidence: proposal.evidence || [],
            proposalType: proposal.type,
            context,
          });
          text = (result as MCPToolResult)?.content?.[0]?.text || '';
        }

        const vote = this.parseVoteFromText(serverName, text);
        votes.push(vote);
      } catch (error) {
        frameworkLogger.log('governance-service', 'skill-call-error', 'error', {
          server: serverName,
          proposal: proposal.title,
          error: error instanceof Error ? error.message : String(error),
          mode: useInProcess ? 'in-process' : 'mcp',
        });

        votes.push({
          server: serverName,
          decision: 'abstain',
          confidence: 0.3,
          reasoning: `Call to ${serverName} failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        });
      }
    }

    return votes;
  }

  private async callExternalDynamo(
    proposals: GovernanceProposal[],
    requireExternal: boolean
  ): Promise<GovernanceVote[][]> {
    const results: GovernanceVote[][] = [];
    const integration = getGovernanceIntegration();

    const integrationAvailable = integration?.isAvailable?.() === true;

    // enabled:false must make zero outbound Dynamo calls, even if a client is already armed.
    if (!this.isInferenceGovernanceEnabled()) {
      for (const proposal of proposals) {
        results.push([{
          server: 'external-dynamo',
          decision: 'abstain',
          confidence: 0.2,
          reasoning: 'inference_governance.enabled is false — Dynamo not called',
        }]);
      }
      return results;
    }

    if (!integrationAvailable) {
      const message =
        'Dynamo Solar SSOT is required but InferenceGovernanceIntegration is not available or not initialized. ' +
        'Call initializeGovernanceIntegration() early during application bootstrap.';

      frameworkLogger.log('governance-service', 'dynamo-solar-ssot-unavailable', 'error', {
        requireExternal,
        message,
      });

      if (requireExternal) {
        throw new Error(message);
      }

      // If external is not strictly required, return abstain votes
      for (const proposal of proposals) {
        results.push([{
          server: 'external-dynamo',
          decision: 'abstain',
          confidence: 0.2,
          reasoning: 'InferenceGovernanceIntegration not available',
        }]);
      }
      return results;
    }

    // Integration is available — use it exclusively (no fallback)
    for (const proposal of proposals) {
      try {
        const inferenceType = (
          proposal.type === 'strategic' || proposal.type === 'compliance'
            ? 'refactor'
            : proposal.type
        ) as InferenceProposal['type'];
        const inferenceProposal: InferenceProposal = {
          id: proposal.id,
          type: inferenceType,
          title: proposal.title,
          description: proposal.description,
          evidence: proposal.evidence || [],
          confidence: proposal.confidence || 0.8,
          source: 'recurring_pattern',
          status: 'pending',
        };

        const result = await integration!.checkProposal(inferenceProposal);

        results.push([{
          server: 'external-dynamo',
          decision: result.vote === 'YES' ? 'approve' : result.vote === 'NO' ? 'reject' : 'needs_revision',
          confidence: result.governanceResponse?.confidence ?? 0.85,
          reasoning: result.reason || 'Dynamo Solar SSOT filter decision',
          weight: typeof result.weight === 'number' ? result.weight : 1.1,
          moralTension: result.moralTension,
          moralScore: result.moralScore,
          moralFusion: result.moralFusion,
          detectedVirtues: result.detectedVirtues,
          detectedConcerns: result.detectedConcerns,
        }]);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        frameworkLogger.log('governance-service', 'external-dynamo-error', 'error', { error: msg });

        if (requireExternal) {
          throw new Error(`External Dynamo governance is required but failed: ${msg}`);
        }

        results.push([{
          server: 'external-dynamo',
          decision: 'abstain',
          confidence: 0.3,
          reasoning: `External governance call failed: ${msg}`,
        }]);
      }
    }

    return results;
  }

  private async callInProcessSkillWithTimeout(
    serverName: string,
    args: Record<string, unknown>,
    timeoutMs = 30000,
  ): Promise<unknown> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        callInProcessSkill(serverName, 'analyze_proposal', args),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`In-process skill ${serverName} timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private parseVoteFromText(server: string, text: string): GovernanceVote {
    const parsed = parseVote(text);
    if (!parsed) {
      return { server, decision: 'abstain', confidence: 0.5, reasoning: 'No reasoning provided' };
    }
    return { server, decision: parsed.decision, confidence: parsed.confidence, reasoning: parsed.reasoning };
  }
}

// Singleton for convenience
let governanceServiceInstance: GovernanceService | null = null;

export function getGovernanceService(): GovernanceService {
  if (!governanceServiceInstance) {
    governanceServiceInstance = new GovernanceService();
  }
  return governanceServiceInstance;
}
