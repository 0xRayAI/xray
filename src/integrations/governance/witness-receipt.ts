/**
 * Witness Receipt Persistence SSOT — record-only receipts downstream of green CI + Critic Strict PASS.
 * Receipts live at .xray/state/witness-{pr}-{headSha}.json.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { WitnessReceipt } from './types.js';

export const WITNESS_RECEIPT_RECORD_SCHEMA_VERSION = 1 as const;

export interface PersistedWitnessReceipt {
  schemaVersion: typeof WITNESS_RECEIPT_RECORD_SCHEMA_VERSION;
  repo: string;
  pr: number;
  headSha: string;
  ciGreen: boolean;
  criticPass: boolean;
  verifiedLocally: boolean;
  jwksKid: string;
  receipt: WitnessReceipt;
  signature: string;
  recordedAt: string;
}

export type WriteWitnessReceiptInput = Omit<
  PersistedWitnessReceipt,
  'schemaVersion' | 'recordedAt'
> & {
  recordedAt?: string;
};

const PR_NUMBER_PATTERN = /^[1-9]\d*$/;
const HEAD_SHA_PATTERN = /^[0-9a-f]{7,40}$/i;

/**
 * Validate PR number as a positive integer (rejects traversal or non-numeric strings).
 */
export function assertValidPrNumber(pr: number | string): number {
  const raw = typeof pr === 'number' ? String(pr) : String(pr ?? '').trim();
  if (!PR_NUMBER_PATTERN.test(raw)) {
    throw new Error(`Invalid PR number: ${JSON.stringify(pr)}. Expected a positive integer.`);
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid PR number: ${JSON.stringify(pr)}. Expected a positive safe integer.`);
  }
  return parsed;
}

/**
 * Validate commit head SHA as 7-40 hex characters (strictly rejects path traversal).
 */
export function assertValidHeadSha(headSha: string): string {
  const raw = String(headSha ?? '').trim();
  if (!HEAD_SHA_PATTERN.test(raw)) {
    throw new Error(
      `Invalid head SHA: ${JSON.stringify(headSha)}. Expected 7-40 hexadecimal characters.`,
    );
  }
  return raw.toLowerCase();
}

/**
 * Resolve .xray/state/witness-{pr}-{headSha}.json with strict path-traversal prevention.
 */
export function witnessReceiptPath(
  pr: number | string,
  headSha: string,
  projectRoot = process.cwd(),
): string {
  const prNum = assertValidPrNumber(pr);
  const sha = assertValidHeadSha(headSha);
  const stateDir = path.resolve(projectRoot, '.xray', 'state');
  const fileName = `witness-${prNum}-${sha}.json`;
  const target = path.resolve(stateDir, fileName);

  if (!target.startsWith(stateDir + path.sep)) {
    throw new Error(`Security violation: witness receipt path escapes .xray/state: ${target}`);
  }
  return target;
}

/**
 * Load a persisted witness receipt from .xray/state/witness-{pr}-{headSha}.json.
 * Throws on invalid/traversal pr or headSha; returns null if file does not exist or cannot be parsed.
 */
export function loadWitnessReceipt(
  pr: number | string,
  headSha: string,
  projectRoot = process.cwd(),
): PersistedWitnessReceipt | null {
  const receiptPath = witnessReceiptPath(pr, headSha, projectRoot);
  if (!fs.existsSync(receiptPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(receiptPath, 'utf8')) as Partial<PersistedWitnessReceipt>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== WITNESS_RECEIPT_RECORD_SCHEMA_VERSION ||
      typeof parsed.pr !== 'number' ||
      typeof parsed.headSha !== 'string' ||
      typeof parsed.jwksKid !== 'string' ||
      typeof parsed.signature !== 'string' ||
      !parsed.receipt
    ) {
      return null;
    }
    return parsed as PersistedWitnessReceipt;
  } catch {
    return null;
  }
}

/**
 * Atomically persist a locally verified witness receipt to .xray/state/witness-{pr}-{headSha}.json.
 * Fails closed if CI gate, Critic gate, or local Ed25519 verification is not true.
 */
export function writeWitnessReceipt(
  record: WriteWitnessReceiptInput,
  projectRoot = process.cwd(),
): string {
  const prNum = assertValidPrNumber(record.pr);
  const sha = assertValidHeadSha(record.headSha);

  if (record.ciGreen !== true) {
    throw new Error('Refusing to write witness receipt: ciGreen must be true.');
  }
  if (record.criticPass !== true) {
    throw new Error('Refusing to write witness receipt: criticPass must be true.');
  }
  if (record.verifiedLocally !== true) {
    throw new Error('Refusing to write witness receipt: verifiedLocally must be true.');
  }
  if (typeof record.jwksKid !== 'string' || record.jwksKid.trim().length === 0) {
    throw new Error('Refusing to write witness receipt: jwksKid is required.');
  }
  if (typeof record.signature !== 'string' || record.signature.trim().length === 0) {
    throw new Error('Refusing to write witness receipt: signature is required.');
  }
  if (!record.receipt || typeof record.receipt !== 'object') {
    throw new Error('Refusing to write witness receipt: receipt object is required.');
  }

  const targetPath = witnessReceiptPath(prNum, sha, projectRoot);
  const stateDir = path.dirname(targetPath);
  fs.mkdirSync(stateDir, { recursive: true });

  const payload: PersistedWitnessReceipt = {
    schemaVersion: WITNESS_RECEIPT_RECORD_SCHEMA_VERSION,
    repo: (record.repo || '').trim() || '0xRayAI/xray',
    pr: prNum,
    headSha: sha,
    ciGreen: true,
    criticPass: true,
    verifiedLocally: true,
    jwksKid: record.jwksKid.trim(),
    receipt: record.receipt,
    signature: record.signature,
    recordedAt: record.recordedAt ?? new Date().toISOString(),
  };

  const tmpPath = path.join(
    stateDir,
    `witness-${prNum}-${sha}.${process.pid}.${randomUUID()}.tmp`,
  );
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o644 });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  return targetPath;
}
