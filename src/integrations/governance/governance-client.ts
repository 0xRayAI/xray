/**
 * Governance HTTP Client
 *
 * Client for calling the chrono-warp-drive Dynamo governance endpoint.
 * Handles HTTP requests, retries, and response validation.
 *
 * @since 2026-05-11
 */

import { createHash, createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import type {
  GovernanceCheckResponse,
  SolarStabilityBand,
  WitnessJwksResponse,
  WitnessPublicJwk,
  WitnessReceipt,
  WitnessVerificationInput,
  WitnessVerificationOptions,
  WitnessVerificationResult,
  WitnessWithSolarRequest,
  WitnessWithSolarResponse,
  SolarGovernanceCheckRequest,
  SolarGovernanceCheckResponse,
  GovernanceClientConfig,
  GovernanceClientStats,
} from './types.js';
import {
  GovernanceError,
  GovernanceErrorCode,
  GovernanceTimeoutError,
  GovernanceNetworkError,
  WITNESS_RECEIPT_SCHEMA,
  resolveWitnessBaseUrl,
} from './types.js';
import { frameworkLogger } from '../../core/framework-logger.js';

/**
 * HTTP client for governance endpoint
 */
export class GovernanceClient {
  private config: GovernanceClientConfig;
  private stats: GovernanceClientStats;

  constructor(config: Partial<GovernanceClientConfig> = {}) {
    this.config = {
      baseUrl: process.env.GOVERNANCE_ENDPOINT || '',
      timeoutMs: 10000,
      retryAttempts: 3,
      retryDelayMs: 1000,
      ...config,
    };
    this.stats = {
      requestsTotal: 0,
      requestsSucceeded: 0,
      requestsFailed: 0,
      averageResponseTimeMs: 0,
      errors: 0,
    };
  }

  /**
   * Call any Dynamo MCP tool via call_connected_tool proxy
   */
  private async callTool(
    toolName: string,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const url = `${this.config.baseUrl}/call_connected_tool`;
    return this.makeJsonRequest(url, { tool_name: toolName, params });
  }

  /**
   * Check a proposal with solar-enhanced governance (govern_with_solar tool)
   *
   * Brings real-time solar context from NOAA GOES into governance decisions,
   * automatically adjusting vote weight and adding warnings based on current
   * solar activity (quiet / moderate / active / storm).
   */
  async governWithSolar(
    request: SolarGovernanceCheckRequest,
  ): Promise<SolarGovernanceCheckResponse> {
    const startTime = Date.now();
    this.stats.requestsTotal++;

    frameworkLogger.log(
      'governance-client',
      'solar-check-start',
      'info',
      {
        proposalPreview: request.proposal.slice(0, 80),
        baseVoteWeight: request.baseVoteWeight ?? 1.0,
      },
    );

    try {
      const raw = await this.callTool('govern_with_solar', {
        proposal: request.proposal,
        baseVoteWeight: request.baseVoteWeight ?? 1.0,
        ...(request.sharePublicly !== undefined && { sharePublicly: request.sharePublicly }),
        ...(request.spectralQuality !== undefined && { spectralQuality: request.spectralQuality }),
      });
      const result = raw.result as Record<string, unknown>;

      frameworkLogger.log(
        'governance-client',
        'solar-governance-raw',
        'debug',
        { rawResponse: JSON.stringify(raw) },
      );

      const response: SolarGovernanceCheckResponse = {
        originalRecommendation: result.originalRecommendation as string,
        solarContext: result.solarContext as SolarGovernanceCheckResponse['solarContext'],
        adjustedVoteWeight: result.adjustedVoteWeight as number,
        finalRecommendation: result.finalRecommendation as string,
        confidenceAdjustment: result.confidenceAdjustment as number,
        trinitariumMoralScore: result.trinitariumMoralScore as number | undefined,
        moralTension: result.moralNumerologicalTension as SolarGovernanceCheckResponse['moralTension'],
        trinitariumGematriaFusion: result.trinitariumGematriaFusion as number | undefined,
        detectedVirtues: Array.isArray(result.trinitariumDetectedVirtues) ? result.trinitariumDetectedVirtues as string[] : undefined,
        detectedConcerns: Array.isArray(result.trinitariumDetectedConcerns) ? result.trinitariumDetectedConcerns as string[] : undefined,
        ...(result.recommendation !== undefined && { recommendation: result.recommendation as string }),
        ...(result.confidence !== undefined && { confidence: result.confidence as number }),
        ...(result.resonanceScore !== undefined && { resonanceScore: result.resonanceScore as number }),
        ...(result.structuralResonance !== undefined && { structuralResonance: result.structuralResonance as number }),
        ...(result.proximity !== undefined && { proximity: result.proximity as number }),
        ...(result.phaseAlignment !== undefined && { phaseAlignment: result.phaseAlignment as number }),
        ...(result.vortexAlignment !== undefined && { vortexAlignment: result.vortexAlignment as number }),
        ...(result.synchronization !== undefined && { synchronization: result.synchronization as number }),
        ...(result.signalTiming !== undefined && { signalTiming: result.signalTiming as string }),
        ...(result.hammerReason !== undefined && { hammerReason: result.hammerReason as string }),
        ...(result.neuralContextUsed !== undefined && { neuralContextUsed: result.neuralContextUsed as boolean }),
        ...(result.spectralQuality !== undefined && { spectralQuality: result.spectralQuality as number }),
      };

      if (!this.isValidSolarResponse(response)) {
        throw new GovernanceError(
          'Invalid solar governance response structure',
          GovernanceErrorCode.INVALID_RESPONSE,
          false,
          { response },
        );
      }

      const duration = Date.now() - startTime;
      this.updateResponseTime(duration);
      this.stats.requestsSucceeded++;
      this.stats.lastRequestAt = Date.now();

      frameworkLogger.log(
        'governance-client',
        'solar-check-success',
        'info',
        {
          solarActivityLevel: response.solarContext.solarActivityLevel,
          adjustedVoteWeight: response.adjustedVoteWeight,
          confidenceAdjustment: response.confidenceAdjustment,
          durationMs: duration,
        },
      );

      return response;
    } catch (error) {
      this.stats.requestsFailed++;
      this.stats.errors++;

      frameworkLogger.log(
        'governance-client',
        'solar-check-error',
        'error',
        {
          error: error instanceof Error ? error.message : String(error),
        },
      );

      throw error;
    }
  }

  /**
   * Evaluate a proposal with standard governance (evaluate_governance tool)
   *
   * For purely technical or low-level protocol decisions where external
   * solar modifiers are undesired.
   */
  async evaluateGovernance(
    params: {
      proposalId: string;
      proposalText: string;
      agentReviews: string[];
      codeDiff?: string;
      historicalSignalIds?: string[];
    },
  ): Promise<GovernanceCheckResponse> {
    const startTime = Date.now();
    this.stats.requestsTotal++;

    frameworkLogger.log(
      'governance-client',
      'evaluate-start',
      'info',
      {
        proposalId: params.proposalId,
        proposalPreview: params.proposalText.slice(0, 80),
        agentReviewCount: params.agentReviews.length,
      },
    );

    try {
      const raw = await this.callTool('evaluate_governance', {
        proposalId: params.proposalId,
        proposalText: params.proposalText,
        agentReviews: params.agentReviews,
        ...(params.codeDiff ? { codeDiff: params.codeDiff } : {}),
        ...(params.historicalSignalIds ? { historicalSignalIds: params.historicalSignalIds } : {}),
      });
      const result = raw.result as Record<string, unknown>;
      const diagnostics = result.diagnostics as Record<string, unknown> | undefined;

      const response: GovernanceCheckResponse = {
        success: true,
        proposalId: (result.proposalId as string) || '',
        governanceIsotopeId: (result.governanceIsotopeId as string) || `evaluate-${Date.now()}`,
        resonanceScore: (result.resonanceScore as number) ?? 0,
        isotopicRatio: (diagnostics?.isotopicRatio as number) ?? (result.isotopicRatio as number) ?? 0,
        vortexVolume: (diagnostics?.vortexVolume as number) ?? (result.vortexVolume as number) ?? 0,
        historicalCoherence: (diagnostics?.historicalCoherence as number) ?? (result.historicalCoherence as number) ?? 0,
        recommendation: result.recommendation as 'PASS' | 'NEEDS_REVISION' | 'REJECT',
        confidence: result.confidence as number,
        voteWeight: result.voteWeight as number,
        reasons: Array.isArray(result.reasons)
          ? (result.reasons as string[])
          : [result.reason as string, result.reasoning as string].filter(Boolean),
      };

      if (!this.isValidResponse(response)) {
        throw new GovernanceError(
          'Invalid evaluate governance response structure',
          GovernanceErrorCode.INVALID_RESPONSE,
          false,
          { response },
        );
      }

      const duration = Date.now() - startTime;
      this.updateResponseTime(duration);
      this.stats.requestsSucceeded++;
      this.stats.lastRequestAt = Date.now();

      frameworkLogger.log(
        'governance-client',
        'evaluate-success',
        'info',
        {
          recommendation: response.recommendation,
          confidence: response.confidence,
          voteWeight: response.voteWeight,
          durationMs: duration,
        },
      );

      return response;
    } catch (error) {
      this.stats.requestsFailed++;
      this.stats.errors++;

      frameworkLogger.log(
        'governance-client',
        'evaluate-error',
        'error',
        {
          error: error instanceof Error ? error.message : String(error),
        },
      );

      throw error;
    }
  }

  /**
   * Make HTTP request with retries and exponential backoff
   */
  private async makeJsonRequest(
    url: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    let lastError: Error | undefined;

    if (!this.config.baseUrl) {
      throw new GovernanceError(
        'Governance endpoint not configured. Set GOVERNANCE_ENDPOINT environment variable.',
        GovernanceErrorCode.CONFIG_INVALID,
        false,
        { hint: 'export GOVERNANCE_ENDPOINT=https://your-governance-endpoint.com' },
      );
    }

    for (let attempt = 0; attempt < (this.config.retryAttempts || 1); attempt++) {
      try {
        return await this.doJsonRequest(url, body);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (error instanceof GovernanceError && !error.recoverable) {
          throw error;
        }

        if (attempt < (this.config.retryAttempts || 1) - 1) {
          const delay = (this.config.retryDelayMs || 1000) * Math.pow(2, attempt);
          await this.delay(delay);
        }
      }
    }

    throw lastError || new GovernanceError(
      'All request attempts failed',
      GovernanceErrorCode.REQUEST_FAILED,
      false,
    );
  }

  /**
   * Validate solar governance response structure with range checks
   */
  private isValidSolarResponse(response: unknown): boolean {
    if (typeof response !== 'object' || response === null) return false;
    const r = response as Record<string, unknown>;

    const hasSolarContext =
      typeof r.solarContext === 'object' && r.solarContext !== null;
    if (!hasSolarContext) return false;

    const sc = r.solarContext as Record<string, unknown>;
    const validLevels = ['quiet', 'moderate', 'active', 'storm'];

    return (
      typeof r.originalRecommendation === 'string' &&
      typeof sc.solarActivityLevel === 'string' &&
      validLevels.includes(sc.solarActivityLevel) &&
      ((typeof sc.solarIsotopicResonance === 'number' &&
        sc.solarIsotopicResonance >= 0 &&
        sc.solarIsotopicResonance <= 1) ||
       typeof sc.solarResonance === 'number') &&
      typeof sc.solarActivityModifier === 'number' &&
      sc.solarActivityModifier >= -1 &&
      sc.solarActivityModifier <= 1 &&
      typeof sc.recommendation === 'string' &&
      typeof r.adjustedVoteWeight === 'number' &&
      r.adjustedVoteWeight >= 0.5 &&
      r.adjustedVoteWeight <= 1.5 &&
      typeof r.finalRecommendation === 'string' &&
      typeof r.confidenceAdjustment === 'number'
    );
  }

  private async doJsonRequest(
    url: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new GovernanceError(
          `HTTP ${response.status}: ${response.statusText}`,
          GovernanceErrorCode.REQUEST_FAILED,
          response.status >= 500,
          { status: response.status, statusText: response.statusText },
        );
      }

      return await response.json() as Record<string, unknown>;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof GovernanceError) throw error;

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new GovernanceTimeoutError(this.config.timeoutMs);
        }
        throw new GovernanceNetworkError(url, error);
      }

      throw new GovernanceError(
        String(error),
        GovernanceErrorCode.REQUEST_FAILED,
        true,
      );
    }
  }

  /**
   * Validate governance response structure
   */
  private isValidResponse(response: unknown): boolean {
    if (typeof response !== 'object' || response === null) return false;
    const r = response as Record<string, unknown>;
    
    return (
      typeof r.proposalId === 'string' &&
      typeof r.governanceIsotopeId === 'string' &&
      typeof r.resonanceScore === 'number' &&
      typeof r.recommendation === 'string' &&
      ['PASS', 'NEEDS_REVISION', 'REJECT'].includes(r.recommendation) &&
      typeof r.confidence === 'number' &&
      typeof r.voteWeight === 'number' &&
      Array.isArray(r.reasons) &&
      r.reasons.every((r: unknown) => typeof r === 'string')
    );
  }

  /**
   * Update average response time
   */
  private updateResponseTime(durationMs: number): void {
    const total = this.stats.requestsSucceeded;
    this.stats.averageResponseTimeMs = 
      (this.stats.averageResponseTimeMs * (total - 1) + durationMs) / total;
  }

  /**
   * Delay utility
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get client statistics
   */
  getStats(): GovernanceClientStats {
    return { ...this.stats };
  }

  /**
   * Update client configuration
   */
  updateConfig(config: Partial<GovernanceClientConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats = {
      requestsTotal: 0,
      requestsSucceeded: 0,
      requestsFailed: 0,
      averageResponseTimeMs: 0,
      errors: 0,
    };
  }

  /**
   * Fetch active Ed25519 witness public keys from /.well-known/witness-keys.json
   */
  async fetchWitnessKeys(options: { baseUrl?: string; timeoutMs?: number } = {}): Promise<WitnessJwksResponse> {
    const baseUrl = options.baseUrl ?? (this.config.baseUrl || undefined);
    return fetchWitnessKeys({
      ...(baseUrl ? { baseUrl } : {}),
      timeoutMs: options.timeoutMs ?? this.config.timeoutMs,
    });
  }

  /**
   * Request a signed solar witness receipt from POST /witness_with_solar
   */
  async witnessWithSolar(request: WitnessWithSolarRequest): Promise<WitnessWithSolarResponse> {
    const baseUrl = request.baseUrl ?? (this.config.baseUrl || undefined);
    return witnessWithSolar({
      ...request,
      ...(baseUrl ? { baseUrl } : {}),
      timeoutMs: request.timeoutMs ?? this.config.timeoutMs,
    });
  }

  /**
   * Independently verify a witness receipt locally against a JWKS keyset
   */
  verifyWitnessReceiptLocally(
    payload: WitnessVerificationInput,
    jwks: WitnessJwksResponse,
    options: WitnessVerificationOptions = {},
  ): WitnessVerificationResult {
    return verifyWitnessReceiptLocally(payload, jwks, options);
  }
}
// ============================================================================
// Witness Not Judge Helpers (single-definition SSOT)
// ============================================================================

const TELEMETRY_WINDOW_MS = 5 * 60 * 1000;
const VALID_SOLAR_BANDS: readonly SolarStabilityBand[] = ['QUIET', 'MODERATE', 'ACTIVE', 'STORM'];
const VALID_FLARE_CLASSES = new Set(['A', 'B', 'C', 'M', 'X']);
const DEFAULT_WITNESS_TIMEOUT_MS = 10000;

/**
 * Deterministic canonical JSON matching chrono-warp-drive's witness signing format.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Canonicalize witness action text exactly as chrono-warp-drive does
 * (witnessSolar.ts normalizeActionText): Unicode NFC, trim, collapse whitespace.
 */
export function canonicalizeWitnessAction(proposal: string): string {
  return proposal.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function decodeBase64Url(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4));
  const buf = Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
  return buf.length > 0 ? buf : null;
}

function computeTelemetryWindowId(observedAtMs: number): string {
  const start = Math.floor(observedAtMs / TELEMETRY_WINDOW_MS) * TELEMETRY_WINDOW_MS;
  return new Date(start).toISOString();
}

export const MAX_WITNESS_RESPONSE_BYTES = 1024 * 1024;

/**
 * Parse a JSON response body, rejecting payloads over MAX_WITNESS_RESPONSE_BYTES.
 * Reads the body stream chunk by chunk so an oversized body is aborted early.
 * Falls back to response.json() only when no readable body stream exists.
 */
async function readCappedJson(response: Response, url: string): Promise<unknown> {
  const tooLarge = () =>
    new GovernanceError(
      `Witness response body exceeds ${MAX_WITNESS_RESPONSE_BYTES} bytes`,
      GovernanceErrorCode.INVALID_RESPONSE,
      false,
      { url, maxBytes: MAX_WITNESS_RESPONSE_BYTES },
    );

  const declared = Number(response.headers?.get?.('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_WITNESS_RESPONSE_BYTES) throw tooLarge();

  let bytes: Uint8Array;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_WITNESS_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else if (typeof response.arrayBuffer === 'function') {
    bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_WITNESS_RESPONSE_BYTES) throw tooLarge();
  } else {
    return response.json();
  }

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new GovernanceError(
      'Witness response body is not valid JSON',
      GovernanceErrorCode.INVALID_RESPONSE,
      false,
      { url },
    );
  }
}

function isDryRunEnvEnabled(): boolean {
  const raw = (process.env.DRY_RUN || '').trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

function isValidWitnessReceiptShape(value: unknown): value is WitnessReceipt {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  const provenance = row.solarProvenance as Record<string, unknown> | undefined;
  const trust = row.trust as Record<string, unknown> | undefined;
  return (
    row.schema === WITNESS_RECEIPT_SCHEMA &&
    row.kind === 'witness' &&
    typeof row.witnessId === 'string' &&
    row.witnessId.length > 0 &&
    typeof row.evaluatedAtMs === 'number' &&
    Number.isFinite(row.evaluatedAtMs) &&
    typeof row.evaluatedAt === 'string' &&
    row.evaluatedAt.length > 0 &&
    typeof row.canonicalAction === 'string' &&
    row.canonicalAction.length > 0 &&
    typeof row.actionHash === 'string' &&
    row.actionHash.length > 0 &&
    typeof row.telemetryWindow === 'string' &&
    row.telemetryWindow.length > 0 &&
    typeof row.solarStabilityBand === 'string' &&
    (VALID_SOLAR_BANDS as readonly string[]).includes(row.solarStabilityBand) &&
    typeof row.keyId === 'string' &&
    row.keyId.length > 0 &&
    row.alg === 'EdDSA' &&
    Boolean(provenance && typeof provenance === 'object') &&
    typeof provenance?.snapshotHash === 'string' &&
    typeof provenance?.observedAt === 'string' &&
    typeof provenance?.telemetryWindow === 'string' &&
    Boolean(provenance?.values && typeof provenance.values === 'object') &&
    Boolean(trust && typeof trust === 'object')
  );
}

/**
 * Fetch Ed25519 witness JWKS from GET /.well-known/witness-keys.json.
 */
export async function fetchWitnessKeys(
  options: { baseUrl?: string; timeoutMs?: number } = {},
): Promise<WitnessJwksResponse> {
  const baseUrl = resolveWitnessBaseUrl(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_WITNESS_TIMEOUT_MS;
  const url = `${baseUrl}/.well-known/witness-keys.json`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new GovernanceError(
        `HTTP ${response.status}: ${response.statusText}`,
        GovernanceErrorCode.REQUEST_FAILED,
        response.status >= 500,
        { url, status: response.status, statusText: response.statusText },
      );
    }

    const json = (await readCappedJson(response, url)) as Partial<WitnessJwksResponse>;
    if (!json || typeof json !== 'object' || !Array.isArray(json.keys)) {
      throw new GovernanceError(
        'Invalid witness JWKS response: keys array required',
        GovernanceErrorCode.INVALID_RESPONSE,
        false,
        { url },
      );
    }
    return { keys: json.keys as WitnessPublicJwk[] };
  } catch (error) {
    if (error instanceof GovernanceError) throw error;
    if (error instanceof Error) {
      if (error.name === 'AbortError') throw new GovernanceTimeoutError(timeoutMs);
      throw new GovernanceNetworkError(url, error);
    }
    throw new GovernanceError(String(error), GovernanceErrorCode.REQUEST_FAILED, true);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Call POST /witness_with_solar to obtain a signed solar witness receipt.
 * Supports dryRun option and DRY_RUN env var; defaults to resolveWitnessBaseUrl().
 */
export async function witnessWithSolar(
  request: WitnessWithSolarRequest,
): Promise<WitnessWithSolarResponse> {
  const proposalText = (request.proposal ?? request.action ?? '').trim();
  if (!proposalText) {
    throw new GovernanceError(
      'Witness proposal text is required',
      GovernanceErrorCode.CONFIG_INVALID,
      false,
    );
  }

  const baseUrl = resolveWitnessBaseUrl(request.baseUrl);
  const timeoutMs = request.timeoutMs ?? DEFAULT_WITNESS_TIMEOUT_MS;
  const dryRun = request.dryRun ?? isDryRunEnvEnabled();
  const url = `${baseUrl}/witness_with_solar`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        proposal: proposalText,
        ...(dryRun ? { dryRun: true } : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new GovernanceError(
        `HTTP ${response.status}: ${response.statusText}`,
        GovernanceErrorCode.REQUEST_FAILED,
        response.status >= 500,
        { url, status: response.status, statusText: response.statusText },
      );
    }

    const json = (await readCappedJson(response, url)) as Partial<WitnessWithSolarResponse>;
    if (
      !json ||
      json.witness !== true ||
      !json.receipt ||
      typeof json.signature !== 'string' ||
      json.signature.length === 0 ||
      typeof json.keyId !== 'string' ||
      json.keyId.length === 0
    ) {
      throw new GovernanceError(
        'Invalid witness_with_solar response structure',
        GovernanceErrorCode.INVALID_RESPONSE,
        false,
        { url },
      );
    }

    return json as WitnessWithSolarResponse;
  } catch (error) {
    if (error instanceof GovernanceError) throw error;
    if (error instanceof Error) {
      if (error.name === 'AbortError') throw new GovernanceTimeoutError(timeoutMs);
      throw new GovernanceNetworkError(url, error);
    }
    throw new GovernanceError(String(error), GovernanceErrorCode.REQUEST_FAILED, true);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Independently verify a witness receipt locally using canonical JSON and Node's Ed25519 crypto.
 * Checks receipt shape, trust flags (safetyAuthority === false, signedFeed === false),
 * actionHash, snapshotHash + telemetryWindow, kid match, Ed25519 key type, and detached signature.
 */
export function verifyWitnessReceiptLocally(
  payload: WitnessVerificationInput,
  jwks: WitnessJwksResponse,
  options: WitnessVerificationOptions = {},
): WitnessVerificationResult {
  if (
    !payload ||
    !isValidWitnessReceiptShape(payload.receipt) ||
    typeof payload.signature !== 'string' ||
    payload.signature.length === 0
  ) {
    return { verified: false, reason: 'malformed', error: 'receipt and signature are required' };
  }

  const receipt = payload.receipt;
  const trust = receipt.trust as unknown as Record<string, unknown>;
  if (
    trust.safetyAuthority !== false ||
    trust.signedFeed !== false ||
    typeof trust.disclosure !== 'string' ||
    trust.disclosure.trim().length === 0
  ) {
    return {
      verified: false,
      reason: 'invalid_trust',
      error: 'receipt trust metadata must assert safetyAuthority === false and signedFeed === false',
    };
  }

  if (sha256Hex(receipt.canonicalAction) !== receipt.actionHash) {
    return { verified: false, reason: 'tampered_action', error: 'actionHash does not match canonicalAction' };
  }

  const values = receipt.solarProvenance.values;
  const observedAtMs = Date.parse(receipt.solarProvenance.observedAt);
  const numericValues = [
    values.kpIndex,
    values.xrayFlux,
    values.xrayShort,
    values.protonFlux,
    values.imfBz,
  ];
  if (
    !VALID_FLARE_CLASSES.has(values.flareClass) ||
    !Number.isFinite(observedAtMs) ||
    numericValues.some((v) => typeof v !== 'number' || !Number.isFinite(v))
  ) {
    return { verified: false, reason: 'malformed', error: 'telemetry values are incomplete' };
  }

  const { bzSource, bzObservedAt } = receipt.solarProvenance;
  if (
    (bzSource !== undefined && typeof bzSource !== 'string') ||
    (bzObservedAt !== undefined && typeof bzObservedAt !== 'string')
  ) {
    return { verified: false, reason: 'malformed', error: 'telemetry Bz provenance is malformed' };
  }

  const snapshotBody: Record<string, unknown> = {
    observedAt: receipt.solarProvenance.observedAt,
    telemetryWindow: receipt.telemetryWindow,
    values: {
      kpIndex: values.kpIndex,
      flareClass: values.flareClass,
      xrayFlux: values.xrayFlux,
      xrayShort: values.xrayShort,
      protonFlux: values.protonFlux,
      imfBz: values.imfBz,
    },
  };
  if (typeof bzObservedAt === 'string') snapshotBody.bzObservedAt = bzObservedAt;
  if (typeof bzSource === 'string') snapshotBody.bzSource = bzSource;

  const recomputedSnapshotHash = sha256Hex(canonicalJson(snapshotBody));
  const expectedWindow = computeTelemetryWindowId(observedAtMs);
  if (
    expectedWindow !== receipt.telemetryWindow ||
    receipt.solarProvenance.telemetryWindow !== receipt.telemetryWindow ||
    recomputedSnapshotHash !== receipt.solarProvenance.snapshotHash
  ) {
    return {
      verified: false,
      reason: 'tampered_telemetry',
      error: 'snapshotHash or telemetryWindow does not match solarProvenance',
    };
  }

  const presentedKeyId =
    typeof payload.keyId === 'string' && payload.keyId.length > 0 ? payload.keyId : receipt.keyId;
  if (presentedKeyId !== receipt.keyId) {
    return { verified: false, reason: 'unknown_key', error: 'envelope keyId does not match receipt.keyId' };
  }

  const keys = Array.isArray(jwks?.keys) ? jwks.keys : [];
  const matchingJwk = keys.find((k) => k && typeof k.kid === 'string' && k.kid === receipt.keyId);
  if (!matchingJwk) {
    return { verified: false, reason: 'unknown_key', error: `no JWKS key found for kid ${receipt.keyId}` };
  }

  if (
    matchingJwk.kty !== 'OKP' ||
    matchingJwk.crv !== 'Ed25519' ||
    typeof matchingJwk.x !== 'string' ||
    matchingJwk.x.length === 0
  ) {
    return {
      verified: false,
      reason: 'invalid_key_type',
      error: 'matching JWK is not an Ed25519 OKP public key',
    };
  }

  let publicKey;
  try {
    publicKey = createPublicKey({ key: matchingJwk as JsonWebKey, format: 'jwk' });
  } catch {
    return { verified: false, reason: 'invalid_key_type', error: 'failed to parse Ed25519 JWK' };
  }

  if (publicKey.asymmetricKeyType !== 'ed25519') {
    return {
      verified: false,
      reason: 'invalid_key_type',
      error: `expected ed25519 key, got ${String(publicKey.asymmetricKeyType)}`,
    };
  }

  const sigBytes = decodeBase64Url(payload.signature);
  if (!sigBytes || sigBytes.length !== 64) {
    return { verified: false, reason: 'bad_signature', error: 'signature must be 64-byte base64url Ed25519' };
  }

  const canonicalBytes = Buffer.from(canonicalJson(receipt), 'utf8');
  let ok = false;
  try {
    ok = verify(null, canonicalBytes, publicKey, sigBytes);
  } catch {
    ok = false;
  }

  if (!ok) {
    return { verified: false, reason: 'bad_signature', error: 'Ed25519 signature verification failed' };
  }

  // Bind the signed receipt to the action the caller actually requested (receipt substitution guard).
  if (options.expectedProposal !== undefined) {
    const expectedCanonicalAction = canonicalizeWitnessAction(options.expectedProposal);
    if (
      expectedCanonicalAction.length === 0 ||
      receipt.canonicalAction !== expectedCanonicalAction ||
      receipt.actionHash !== sha256Hex(expectedCanonicalAction)
    ) {
      return {
        verified: false,
        reason: 'action_mismatch',
        error: 'receipt canonicalAction/actionHash does not match the requested proposal',
      };
    }
  }

  return {
    verified: true,
    keyId: receipt.keyId,
    witnessId: receipt.witnessId,
    actionHash: receipt.actionHash,
    snapshotHash: receipt.solarProvenance.snapshotHash,
    solarStabilityBand: receipt.solarStabilityBand,
  };
}
