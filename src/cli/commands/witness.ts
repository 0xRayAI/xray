/**
 * 0xray witness — record-only solar witness CLI command.
 *
 * Strictly downstream of green CI + Critic Strict PASS at the exact PR head SHA.
 * Fetches a signed receipt from /witness_with_solar, verifies the Ed25519 signature
 * locally against /.well-known/witness-keys.json, and atomically writes
 * .xray/state/witness-{pr}-{headSha}.json.
 *
 * Record-only: NEVER influences or overrides merge decisions.
 */

import { execFileSync } from 'node:child_process';
import {
  fetchWitnessKeys,
  witnessWithSolar,
  verifyWitnessReceiptLocally,
  resolveWitnessBaseUrl,
  assertValidPrNumber,
  assertValidHeadSha,
  writeWitnessReceipt,
  type WitnessJwksResponse,
  type WitnessWithSolarRequest,
  type WitnessWithSolarResponse,
} from '../../integrations/governance/index.js';

export interface WitnessCliOptions {
  pr?: string | number;
  head?: string;
  repo?: string;
  action?: string;
  ciGreen?: boolean;
  criticPass?: boolean;
  baseUrl?: string;
  dryRun?: boolean;
  projectRoot?: string;
  json?: boolean;
}

export interface WitnessCliDeps {
  witnessWithSolar?: (req: WitnessWithSolarRequest) => Promise<WitnessWithSolarResponse>;
  fetchWitnessKeys?: (opts?: { baseUrl?: string; timeoutMs?: number }) => Promise<WitnessJwksResponse>;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export interface WitnessCliResult {
  ok: boolean;
  exitCode: number;
  receiptPath?: string;
  witnessId?: string;
  solarStabilityBand?: string;
  jwksKid?: string;
  verifiedLocally?: boolean;
  error?: string;
}

function detectRepoSlug(cwd: string): string {
  try {
    const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const match = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
    if (match?.[1]) return match[1];
  } catch {
    // fall through to default
  }
  return '0xRayAI/xray';
}

/**
 * Execute the witness workflow with strict fail-closed gate enforcement.
 */
export async function runWitnessCommand(
  options: WitnessCliOptions,
  deps: WitnessCliDeps = {},
): Promise<WitnessCliResult> {
  const out = deps.stdout ?? ((line: string) => process.stdout.write(line + '\n'));
  const err = deps.stderr ?? ((line: string) => process.stderr.write(line + '\n'));
  const emitFailure = (message: string): WitnessCliResult => {
    if (options.json) {
      out(JSON.stringify({ ok: false, error: message }));
    } else {
      err(`witness: ${message}`);
    }
    return { ok: false, exitCode: 1, error: message };
  };

  let prNum: number;
  let headSha: string;
  try {
    prNum = assertValidPrNumber(options.pr ?? '');
    headSha = assertValidHeadSha(options.head ?? '');
  } catch (validationErr) {
    return emitFailure(
      validationErr instanceof Error ? validationErr.message : String(validationErr),
    );
  }

  const missingGates: string[] = [];
  if (options.ciGreen !== true) missingGates.push('--ci-green');
  if (options.criticPass !== true) missingGates.push('--critic-pass');
  if (missingGates.length > 0) {
    return emitFailure(
      `refusing to record witness receipt: missing required upstream gate(s): ${missingGates.join(', ')}. ` +
        '0xray witness is record-only and strictly downstream of green CI + Critic Strict PASS at exact head.',
    );
  }

  const projectRoot = options.projectRoot ?? process.cwd();
  const repo = (options.repo || '').trim() || detectRepoSlug(projectRoot);
  const baseUrl = resolveWitnessBaseUrl(options.baseUrl);
  const proposal =
    (options.action || '').trim() ||
    `Witness record for ${repo}#${prNum} @ ${headSha} (CI green + Critic Strict PASS)`;

  const callWitness = deps.witnessWithSolar ?? witnessWithSolar;
  const callJwks = deps.fetchWitnessKeys ?? fetchWitnessKeys;

  let witnessResponse: WitnessWithSolarResponse;
  let jwks: WitnessJwksResponse;
  try {
    witnessResponse = await callWitness({
      proposal,
      ...(options.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
      baseUrl,
    });
    jwks = await callJwks({ baseUrl });
  } catch (networkErr) {
    return emitFailure(
      `witness request failed: ${networkErr instanceof Error ? networkErr.message : String(networkErr)}`,
    );
  }

  const verification = verifyWitnessReceiptLocally(
    {
      receipt: witnessResponse.receipt,
      signature: witnessResponse.signature,
      keyId: witnessResponse.keyId,
    },
    jwks,
    { expectedProposal: proposal },
  );

  if (!verification.verified) {
    return emitFailure(
      `local Ed25519 verification failed (${verification.reason ?? 'unknown'}): ${verification.error ?? 'invalid receipt'}`,
    );
  }

  let receiptPath: string;
  try {
    receiptPath = writeWitnessReceipt(
      {
        repo,
        pr: prNum,
        headSha,
        ciGreen: true,
        criticPass: true,
        verifiedLocally: true,
        jwksKid: verification.keyId ?? witnessResponse.keyId,
        receipt: witnessResponse.receipt,
        signature: witnessResponse.signature,
      },
      projectRoot,
    );
  } catch (writeErr) {
    return emitFailure(
      `failed to persist witness receipt: ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`,
    );
  }

  const result: WitnessCliResult = {
    ok: true,
    exitCode: 0,
    receiptPath,
    witnessId: witnessResponse.receipt.witnessId,
    solarStabilityBand: witnessResponse.receipt.solarStabilityBand,
    jwksKid: verification.keyId ?? witnessResponse.keyId,
    verifiedLocally: true,
  };

  if (options.json) {
    out(JSON.stringify(result, null, 2));
  } else {
    out(
      `Recorded verified witness receipt (record-only, non-gating): ${receiptPath}\n` +
        `  witnessId: ${result.witnessId}\n` +
        `  solarStabilityBand: ${result.solarStabilityBand}\n` +
        `  jwksKid: ${result.jwksKid}\n` +
        `  verifiedLocally: true`,
    );
  }

  return result;
}

export async function witnessCommand(options: WitnessCliOptions): Promise<number> {
  const result = await runWitnessCommand(options);
  return result.exitCode;
}
