/**
 * Inference Governance Integration
 *
 * Integrates chrono-warp-drive Dynamo governance endpoint for external
 * inference checking in governance decision-making.
 *
 * @since 2026-05-11
 */

import { BaseIntegration } from '../base/index.js';
import type {
  GovernanceIntegrationConfig,
  GovernanceCheckResponse,
  GovernanceVoteResult,
  SolarGovernanceCheckResponse,
  SolarGovernanceVoteResult,
  BatchGovernanceCheck,
} from './types.js';
import { DEFAULT_GOVERNANCE_CONFIG, resolveDynamoBaseUrl } from './types.js';
import { GovernanceClient } from './governance-client.js';
import type { InferenceProposal } from '../../inference/inference-cycle.js';
import { frameworkLogger } from '../../core/framework-logger.js';
import { featuresConfigLoader } from '../../core/features-config.js';

const SOLAR_VERDICTS = ['PASS', 'NEEDS_REVISION', 'REJECT'] as const;
type SolarVerdict = (typeof SOLAR_VERDICTS)[number];

function isSolarVerdict(value: string | undefined): value is SolarVerdict {
  return value === 'PASS' || value === 'NEEDS_REVISION' || value === 'REJECT';
}

/**
 * Dynamo's `recommendation` is the decision.
 * A missing or unrecognized verdict fails closed. Solar mood is not a verdict.
 */
function readSolarVerdict(response: SolarGovernanceCheckResponse): SolarVerdict {
  if (isSolarVerdict(response.recommendation)) {
    return response.recommendation;
  }
  return 'NEEDS_REVISION';
}

/**
 * Main Governance Integration class
 * 
 * Provides external governance checking for inference proposals via the
 * chrono-warp-drive Dynamo /governance endpoint.
 */
export class InferenceGovernanceIntegration extends BaseIntegration {
  private client: GovernanceClient | null = null;
  private configData: GovernanceIntegrationConfig = DEFAULT_GOVERNANCE_CONFIG;

  constructor() {
    super('inference-governance', '1.0.0', { 
      enabled: false, 
      debug: false, 
      logLevel: 'info' 
    });
  }

  /**
   * Perform integration-specific initialization
   */
  protected async performInitialization(): Promise<void> {
    await this.loadConfig();

    if (!this.configData.enabled) {
      await this.log('info', 'Governance integration disabled in configuration');
      return;
    }

    await this.log('info', 'Initializing governance client...');

    this.client = new GovernanceClient({
      baseUrl: this.configData.endpointUrl.replace(/\/governance$/, ''),
      timeoutMs: this.configData.requestTimeoutMs,
    });

    await this.log('success', 'Governance client initialized', {
      endpoint: this.configData.endpointUrl,
      timeout: this.configData.requestTimeoutMs,
    });
  }

  /**
   * Perform integration-specific shutdown
   */
  protected async performShutdown(): Promise<void> {
    await this.log('info', 'Shutting down governance integration');
    this.client = null;
  }

  /**
   * Perform health check
   */
  protected async performHealthCheck(): Promise<{ 
    healthy: boolean; 
    message: string; 
    details?: Record<string, unknown> 
  }> {
    if (!this.client) {
      return {
        healthy: false,
        message: 'Governance client not initialized',
      };
    }

    const stats = this.client.getStats();
    
    // Healthy if we have no recent errors
    const isHealthy = stats.errors === 0 || stats.requestsSucceeded > stats.errors;

    return {
      healthy: isHealthy,
      message: isHealthy 
        ? 'Governance client healthy' 
        : 'Governance client has errors',
      details: {
        requestsTotal: stats.requestsTotal,
        requestsSucceeded: stats.requestsSucceeded,
        requestsFailed: stats.requestsFailed,
        errors: stats.errors,
        averageResponseTimeMs: stats.averageResponseTimeMs,
      },
    };
  }

  /**
   * Check if governance is enabled and available
   */
  isAvailable(): boolean {
    return this.client !== null && this.status === 'initialized';
  }

  /**
   * Start the Dynamo client when a caller required external governance
   * and boot skipped it because inference_governance.enabled is false.
   */
  async ensureDynamoClient(): Promise<void> {
    if (this.status !== 'initialized') {
      await this.initialize();
    }
    if (this.client !== null) {
      return;
    }

    const endpoint = resolveDynamoBaseUrl(this.configData.endpointUrl);
    this.client = new GovernanceClient({
      baseUrl: endpoint,
      timeoutMs: this.configData.requestTimeoutMs,
    });

    await this.log('info', 'Dynamo client armed for required external governance', {
      endpoint,
    });
  }

  /**
   * Check a single inference proposal via the appropriate governance tool
   *
   * Routes to govern_with_solar (strategic proposals) or evaluate_governance
   * (technical proposals) based on proposal type.
   */
  async checkProposal(
    proposal: InferenceProposal,
    agentReviews: string[] = [],
    historicalIds: string[] = [],
  ): Promise<GovernanceVoteResult> {
    if (!this.isAvailable()) {
      throw new Error('Governance integration not available');
    }

    const isTechnical = proposal.type === 'fix' || proposal.type === 'guard';
    if (isTechnical) {
      return this.evaluateProposal(proposal, agentReviews, historicalIds);
    }
    return this.governWithSolarProposal(proposal);
  }

  /**
   * Route: evaluate_governance — for purely technical proposals (fix, guard)
   */
  private async evaluateProposal(
    proposal: InferenceProposal,
    agentReviews: string[],
    historicalIds: string[],
  ): Promise<GovernanceVoteResult> {
    // Live evaluate_governance schema requires agentReviews minItems 1.
    // An empty list is aligned to one UNREVIEWED review so the call is not rejected on first use.
    const reviews = agentReviews.length > 0
      ? agentReviews
      : ['UNREVIEWED: no agent review submitted'];
    const response = await this.client!.evaluateGovernance({
      proposalId: proposal.id,
      proposalText: `${proposal.title}\n\n${proposal.description}`,
      agentReviews: reviews,
      historicalSignalIds: historicalIds,
    });
    return this.applyDecisionLogic(response);
  }

  /**
   * Route: govern_with_solar — for strategic proposals (refactor, codify, automate)
   *
   * Brings real-time NOAA GOES solar context into the decision, adjusting
   * vote weight and adding warnings based on current solar activity.
   */
  private async governWithSolarProposal(
    proposal: InferenceProposal,
  ): Promise<SolarGovernanceVoteResult> {
    frameworkLogger.log(
      'inference-governance',
      'solar-check-start',
      'info',
      {
        proposalId: proposal.id,
        proposalTitle: proposal.title,
      },
    );

    const solarResponse = await this.client!.governWithSolar({
      proposal: `${proposal.title}\n\n${proposal.description}`,
      baseVoteWeight: this.configData.decisionLogic.voteWeightMultiplier,
    });

    const adjustment = solarResponse.confidenceAdjustment;
    const recommendation = readSolarVerdict(solarResponse);
    const resonanceScore = solarResponse.resonanceScore
      ?? solarResponse.structuralResonance
      ?? solarResponse.solarContext.solarIsotopicResonance
      ?? solarResponse.solarContext.solarResonance
      ?? 0;
    const confidence = typeof solarResponse.confidence === 'number'
      ? Math.max(0, Math.min(1, solarResponse.confidence))
      : Math.max(0, Math.min(1, proposal.confidence));

    const reasons: string[] = [
      solarResponse.solarContext.recommendation,
      `Solar activity: ${solarResponse.solarContext.solarActivityLevel} (adjustment: ${(adjustment * 100).toFixed(0)}%, resonance: ${resonanceScore.toFixed(4)})`,
      `Dynamo recommendation: ${recommendation}`,
    ];
    if (solarResponse.finalRecommendation && solarResponse.finalRecommendation !== solarResponse.originalRecommendation) {
      reasons.push(solarResponse.finalRecommendation);
    }

    // Trinitarium Moral Overlay — add moral tension to reasoning
    if (solarResponse.moralTension) {
      reasons.push(`Moral tension: ${solarResponse.moralTension}${solarResponse.trinitariumMoralScore != null ? ` (${(solarResponse.trinitariumMoralScore * 100).toFixed(0)}%)` : ''}`);
      if (solarResponse.detectedConcerns && solarResponse.detectedConcerns.length > 0) {
        reasons.push(`Moral concerns: ${solarResponse.detectedConcerns.join(', ')}`);
      }
    }

    const mappedResponse: GovernanceCheckResponse = {
      success: true,
      proposalId: proposal.id,
      governanceIsotopeId: `solar-${solarResponse.solarContext.solarActivityLevel}`,
      resonanceScore,
      isotopicRatio: 0,
      vortexVolume: 0,
      historicalCoherence: 0,
      recommendation,
      confidence,
      voteWeight: solarResponse.adjustedVoteWeight,
      reasons,
    };

    const baseResult = this.applyDecisionLogic(mappedResponse);

    const solarResult: SolarGovernanceVoteResult = {
      ...baseResult,
      solarContext: solarResponse.solarContext,
      solarConfidenceAdjustment: solarResponse.confidenceAdjustment,
      moralTension: solarResponse.moralTension,
      moralScore: solarResponse.trinitariumMoralScore,
      moralFusion: solarResponse.trinitariumGematriaFusion,
      detectedVirtues: solarResponse.detectedVirtues,
      detectedConcerns: solarResponse.detectedConcerns,
    };

    frameworkLogger.log(
      'inference-governance',
      'solar-check-complete',
      'info',
      {
        proposalId: proposal.id,
        solarActivityLevel: solarResponse.solarContext.solarActivityLevel,
        adjustedVoteWeight: solarResponse.adjustedVoteWeight,
        confidenceAdjustment: solarResponse.confidenceAdjustment,
        passed: solarResult.passed,
      },
    );

    return solarResult;
  }

  /**
   * Check multiple proposals with external governance
   */
  async checkProposals(
    proposals: InferenceProposal[],
    agentReviews: string[] = [],
    historicalIds: string[] = [],
  ): Promise<BatchGovernanceCheck> {
    if (!this.isAvailable()) {
      throw new Error('Governance integration not available');
    }

    const batchId = `governance-batch-${Date.now()}`;
    const timestamp = Date.now();

    frameworkLogger.log(
      'inference-governance',
      'batch-check-start',
      'info',
      { batchId, proposalCount: proposals.length },
    );

    const results: GovernanceVoteResult[] = [];

    for (const proposal of proposals) {
      try {
        const result = await this.checkProposal(proposal, agentReviews, historicalIds);
        results.push(result);
      } catch (error) {
        frameworkLogger.log(
          'inference-governance',
          'check-proposal-error',
          'warning',
          {
            proposalId: proposal.id,
            error: error instanceof Error ? error.message : String(error),
          },
        );
        
        // Fallback to local decision
        results.push(this.createFallbackVote(proposal));
      }
    }

    frameworkLogger.log(
      'inference-governance',
      'batch-check-complete',
      'info',
      {
        batchId,
        proposalCount: proposals.length,
        passedCount: results.filter(r => r.passed).length,
      },
    );

    return {
      proposals,
      results,
      batchId,
      timestamp,
    };
  }

  /**
   * Apply decision logic based on governance response
   */
  private applyDecisionLogic(response: GovernanceCheckResponse): GovernanceVoteResult {
    const { decisionLogic } = this.configData;
    
    let vote: 'YES' | 'NO' | 'ABSTAIN';
    let passed: boolean;

    switch (response.recommendation) {
      case 'PASS':
        vote = 'YES';
        passed = true;
        break;
      
      case 'REJECT':
        vote = 'NO';
        passed = false;
        break;
      
      case 'NEEDS_REVISION':
      default:
        vote = 'ABSTAIN';
        passed = false;
        break;
    }

    // Calculate weighted vote
    const weight = response.voteWeight * decisionLogic.voteWeightMultiplier;

    // Build reason string
    const reason = [
      `Governance ${response.recommendation} (confidence: ${(response.confidence * 100).toFixed(1)}%)`,
      ...response.reasons.slice(0, 2), // Include up to 2 reasons
    ].join('; ');

    return {
      vote,
      weight,
      reason,
      governanceResponse: response,
      passed,
    };
  }

  /**
   * Create fallback vote when governance is unavailable
   */
  private createFallbackVote(proposal: InferenceProposal): GovernanceVoteResult {
    return {
      vote: 'ABSTAIN',
      weight: 1.0,
      reason: 'Fallback: governance endpoint unavailable — fail closed',
      governanceResponse: {
        success: false,
        proposalId: proposal.id,
        governanceIsotopeId: 'fallback',
        resonanceScore: 0,
        isotopicRatio: 0,
        vortexVolume: 0,
        historicalCoherence: 0,
        recommendation: 'NEEDS_REVISION',
        confidence: proposal.confidence,
        voteWeight: 1.0,
        reasons: ['Governance endpoint unavailable — fail closed, not a local pass'],
      },
      passed: false,
    };
  }

  /**
   * Load configuration from features.json
   */
  private async loadConfig(): Promise<void> {
    try {
      const features = featuresConfigLoader.loadConfig() as any;
      const inferenceGovernance = features.inference_governance;

      if (inferenceGovernance) {
        this.configData = {
          ...DEFAULT_GOVERNANCE_CONFIG,
          enabled: inferenceGovernance.enabled ?? false,
          endpointUrl: inferenceGovernance.endpoint_url ?? DEFAULT_GOVERNANCE_CONFIG.endpointUrl,
          requestTimeoutMs: inferenceGovernance.request_timeout_ms ?? DEFAULT_GOVERNANCE_CONFIG.requestTimeoutMs,
          minConfidenceThreshold: inferenceGovernance.min_confidence_threshold ?? DEFAULT_GOVERNANCE_CONFIG.minConfidenceThreshold,
          decisionLogic: {
            passConfidenceMin: inferenceGovernance.decision_logic?.pass_confidence_min ?? DEFAULT_GOVERNANCE_CONFIG.decisionLogic.passConfidenceMin,
            revisionConfidenceMax: inferenceGovernance.decision_logic?.revision_confidence_max ?? DEFAULT_GOVERNANCE_CONFIG.decisionLogic.revisionConfidenceMax,
            voteWeightMultiplier: inferenceGovernance.decision_logic?.vote_weight_multiplier ?? DEFAULT_GOVERNANCE_CONFIG.decisionLogic.voteWeightMultiplier,
          },
        };
      }

      await this.log('info', 'Configuration loaded', {
        enabled: this.configData.enabled,
        endpoint: this.configData.endpointUrl,
      });
    } catch (error) {
      await this.log('error', 'Failed to load configuration', {
        error: error instanceof Error ? error.message : String(error),
      });
      this.configData = DEFAULT_GOVERNANCE_CONFIG;
    }
  }

  /**
   * Get governance-specific configuration
   */
  getGovernanceConfig(): GovernanceIntegrationConfig {
    return { ...this.configData };
  }

  /**
   * Get client statistics
   */
  getClientStats() {
    return this.client?.getStats() ?? {
      requestsTotal: 0,
      requestsSucceeded: 0,
      requestsFailed: 0,
      averageResponseTimeMs: 0,
      errors: 0,
    };
  }
}

// ============================================================================
// Global Integration Instance
// ============================================================================

let globalIntegration: InferenceGovernanceIntegration | null = null;

/**
 * Initialize the global governance integration
 */
export async function initializeGovernanceIntegration(): Promise<InferenceGovernanceIntegration> {
  if (globalIntegration) {
    return globalIntegration;
  }

  globalIntegration = new InferenceGovernanceIntegration();
  await globalIntegration.initialize();
  return globalIntegration;
}

/**
 * Get the global governance integration
 */
export function getGovernanceIntegration(): InferenceGovernanceIntegration | null {
  return globalIntegration;
}

/**
 * Shutdown the global governance integration
 */
export async function shutdownGovernanceIntegration(): Promise<void> {
  if (globalIntegration) {
    await globalIntegration.shutdown();
    globalIntegration = null;
  }
}

// ============================================================================
// Exports
// ============================================================================

export * from './types.js';
export * from './governance-client.js';
export * from './witness-receipt.js';
