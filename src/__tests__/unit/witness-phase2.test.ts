/**
 * Phase 2 Witness Not Judge Unit Tests
 *
 * Covers:
 * - canonicalJson + independent Ed25519 verification (including live Phase 1 fixture)
 * - tampering rejections (band, action, timestamp, telemetry, signature, kid, trust, non-Ed25519 JWK)
 * - .xray/state/witness-{pr}-{headSha}.json atomic write/read + path traversal rejection
 * - 0xray witness CLI gate enforcement (--ci-green, --critic-pass, local verification)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import {
  GovernanceClient,
  canonicalJson,
  fetchWitnessKeys,
  witnessWithSolar,
  verifyWitnessReceiptLocally,
  canonicalizeWitnessAction,
  MAX_WITNESS_RESPONSE_BYTES,
  witnessReceiptPath,
  writeWitnessReceipt,
  loadWitnessReceipt,
  WITNESS_RECEIPT_SCHEMA,
  WITNESS_TRUST_DISCLOSURE,
  WITNESS_RECEIPT_RECORD_SCHEMA_VERSION,
  type WitnessJwksResponse,
  type WitnessPublicJwk,
  type WitnessReceipt,
  type WitnessWithSolarResponse,
} from '../../integrations/governance/index.js';
import { runWitnessCommand } from '../../cli/commands/witness.js';

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeSignedFixture(
  overrides?: Partial<WitnessReceipt>,
  action = 'Witness record for 0xRayAI/xray#1402 @ abcdef1',
) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const exported = publicKey.export({ format: 'jwk' }) as { kty: string; crv: string; x: string };
  const kid = 'test-ed25519-kid-01';
  const jwk: WitnessPublicJwk = {
    kty: exported.kty,
    crv: exported.crv,
    x: exported.x,
    kid,
    use: 'sig',
    alg: 'EdDSA',
  };
  const jwks: WitnessJwksResponse = { keys: [jwk] };

  const observedAt = '2026-12-18T22:16:00.000Z';
  const telemetryWindow = '2026-12-18T22:15:00.000Z';
  const values = {
    kpIndex: 1,
    flareClass: 'B',
    xrayFlux: 1.2e-7,
    xrayShort: 1.0e-9,
    protonFlux: 0.25,
    imfBz: 0.96,
  };
  const bzSource = 'https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json';
  const bzObservedAt = '2026-12-18T22:15:00.000Z';
  const snapshotHash = sha256Hex(
    canonicalJson({
      observedAt,
      telemetryWindow,
      values,
      bzObservedAt,
      bzSource,
    }),
  );

  const canonicalAction = action;
  const receipt: WitnessReceipt = {
    schema: WITNESS_RECEIPT_SCHEMA,
    kind: 'witness',
    witnessId: 'wtn_test-0001',
    evaluatedAtMs: 1797632396933,
    evaluatedAt: '2026-12-18T22:19:56.933Z',
    canonicalAction,
    actionHash: sha256Hex(canonicalAction),
    telemetryWindow,
    solarStabilityBand: 'QUIET',
    solarProvenance: {
      snapshotHash,
      source: 'NOAA_SWPC',
      transport: 'operator-attested-tls',
      signedBySource: false,
      telemetryWindow,
      observedAt,
      bzSource,
      bzObservedAt,
      values,
    },
    trust: {
      kind: 'operator-attested-tls-observation',
      source: 'NOAA_SWPC',
      signedFeed: false,
      safetyAuthority: false,
      disclosure: WITNESS_TRUST_DISCLOSURE,
    },
    keyId: kid,
    alg: 'EdDSA',
    ...overrides,
  };

  const signature = b64url(sign(null, Buffer.from(canonicalJson(receipt), 'utf8'), privateKey));
  const response: WitnessWithSolarResponse = {
    success: true,
    witness: true,
    receipt,
    signature,
    keyId: kid,
  };

  return { jwks, jwk, receipt, signature, keyId: kid, response, privateKey };
}

describe('Phase 2 Witness Not Judge — canonicalJson & local Ed25519 verification', () => {
  it('canonicalJson sorts nested object keys deterministically while preserving array order', () => {
    const a = { z: 1, a: { d: 4, b: [3, 1, 2] } };
    const b = { a: { b: [3, 1, 2], d: 4 }, z: 1 };
    expect(canonicalJson(a)).toBe('{"a":{"b":[3,1,2],"d":4},"z":1}');
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it('verifies a valid Ed25519 signed witness receipt locally', () => {
    const { response, jwks } = makeSignedFixture();
    const res = verifyWitnessReceiptLocally(response, jwks);
    expect(res).toEqual({
      verified: true,
      keyId: response.keyId,
      witnessId: response.receipt.witnessId,
      actionHash: response.receipt.actionHash,
      snapshotHash: response.receipt.solarProvenance.snapshotHash,
      solarStabilityBand: 'QUIET',
    });
  });

  it('verifies an exact live Phase 1 receipt & JWKS from hammer.rippel.ai', () => {
    const liveJwks: WitnessJwksResponse = {
      keys: [
        {
          kty: 'OKP',
          crv: 'Ed25519',
          x: 'Rs8FJEfIVmPlscyRlNAhXaOkABf-m2DjYbfgrKhwfR0',
          kid: 'YvReMTVoitCewDyp7RDlwtz3mv6VO3wdlkGZT8RgsyM',
          use: 'sig',
          alg: 'EdDSA',
        },
      ],
    };
    const livePayload: WitnessWithSolarResponse = {
      success: true,
      witness: true,
      receipt: {
        schema: 'witness-receipt-v1',
        kind: 'witness',
        witnessId: 'wtn_09a2d0bd-81a8-4f96-b9bc-08af5a431e7e',
        evaluatedAtMs: 1797632396933,
        evaluatedAt: '2026-12-18T22:19:56.933Z',
        canonicalAction: 'Phase 1 live verification probe',
        actionHash: 'a1e027f6f6ce7f4822774090b0c2a67dff4dd6b770982798b6d97a0be1a2db50',
        telemetryWindow: '2026-12-18T22:15:00.000Z',
        solarStabilityBand: 'QUIET',
        solarProvenance: {
          snapshotHash: '902cb6289212c344e680356e0d2f4aa2d4f5d0f141b0cbd2eaccfd4596cf7f0f',
          source: 'NOAA_SWPC',
          transport: 'operator-attested-tls',
          signedBySource: false,
          telemetryWindow: '2026-12-18T22:15:00.000Z',
          observedAt: '2026-12-18T22:16:00.000Z',
          bzSource: 'https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json',
          bzObservedAt: '2026-12-18T22:15:00.000Z',
          values: {
            kpIndex: 0,
            flareClass: 'B',
            xrayFlux: 1.2957400485902326e-7,
            xrayShort: 9.999999717180685e-10,
            protonFlux: 0.24576199054718018,
            imfBz: 0.96,
          },
        },
        trust: {
          kind: 'operator-attested-tls-observation',
          source: 'NOAA_SWPC',
          signedFeed: false,
          safetyAuthority: false,
          disclosure:
            'Telemetry is an operator-attested TLS observation of NOAA SWPC. NOAA SWPC feeds are unsigned TLS. This receipt records that observation and does not claim safety authority.',
        },
        keyId: 'YvReMTVoitCewDyp7RDlwtz3mv6VO3wdlkGZT8RgsyM',
        alg: 'EdDSA',
      },
      signature:
        'GOGjGHRqFo5bOWM9IhdJo22A0yqeAWQA3jZlsLHUasLdhauB-KJ-Rvlbg0WZkjGvW3YdHXJa9EWT4N1Nrl19CA',
      keyId: 'YvReMTVoitCewDyp7RDlwtz3mv6VO3wdlkGZT8RgsyM',
    };

    const res = verifyWitnessReceiptLocally(livePayload, liveJwks);
    expect(res.verified).toBe(true);
    expect(res.keyId).toBe('YvReMTVoitCewDyp7RDlwtz3mv6VO3wdlkGZT8RgsyM');
    expect(res.solarStabilityBand).toBe('QUIET');
  });

  it('rejects tampered solarStabilityBand', () => {
    const { response, jwks } = makeSignedFixture();
    const tampered = {
      ...response,
      receipt: { ...response.receipt, solarStabilityBand: 'STORM' as const },
    };
    const res = verifyWitnessReceiptLocally(tampered, jwks);
    expect(res.verified).toBe(false);
    expect(res.reason).toBe('bad_signature');
  });

  it('rejects tampered canonicalAction (with or without recomputed actionHash)', () => {
    const { response, jwks } = makeSignedFixture();
    const tamperedAction = {
      ...response,
      receipt: { ...response.receipt, canonicalAction: 'Tampered action' },
    };
    expect(verifyWitnessReceiptLocally(tamperedAction, jwks)).toMatchObject({
      verified: false,
      reason: 'tampered_action',
    });

    const recomputedHash = {
      ...response,
      receipt: {
        ...response.receipt,
        canonicalAction: 'Tampered action',
        actionHash: sha256Hex('Tampered action'),
      },
    };
    expect(verifyWitnessReceiptLocally(recomputedHash, jwks)).toMatchObject({
      verified: false,
      reason: 'bad_signature',
    });
  });

  it('rejects tampered timestamp (evaluatedAt / evaluatedAtMs)', () => {
    const { response, jwks } = makeSignedFixture();
    const tamperedTs = {
      ...response,
      receipt: {
        ...response.receipt,
        evaluatedAtMs: response.receipt.evaluatedAtMs + 1000,
      },
    };
    expect(verifyWitnessReceiptLocally(tamperedTs, jwks)).toMatchObject({
      verified: false,
      reason: 'bad_signature',
    });
  });

  it('rejects tampered telemetry values', () => {
    const { response, jwks } = makeSignedFixture();
    const tamperedTelemetry = {
      ...response,
      receipt: {
        ...response.receipt,
        solarProvenance: {
          ...response.receipt.solarProvenance,
          values: { ...response.receipt.solarProvenance.values, kpIndex: 8 },
        },
      },
    };
    expect(verifyWitnessReceiptLocally(tamperedTelemetry, jwks)).toMatchObject({
      verified: false,
      reason: 'tampered_telemetry',
    });
  });

  it('rejects tampered signature', () => {
    const { response, jwks } = makeSignedFixture();
    const flipped =
      (response.signature[0] === 'A' ? 'B' : 'A') + response.signature.slice(1);
    expect(
      verifyWitnessReceiptLocally({ ...response, signature: flipped }, jwks),
    ).toMatchObject({
      verified: false,
      reason: 'bad_signature',
    });
  });

  it('rejects mismatched or unknown kid', () => {
    const { response, jwks } = makeSignedFixture();
    expect(
      verifyWitnessReceiptLocally({ ...response, keyId: 'other-kid' }, jwks),
    ).toMatchObject({
      verified: false,
      reason: 'unknown_key',
    });
    expect(verifyWitnessReceiptLocally(response, { keys: [] })).toMatchObject({
      verified: false,
      reason: 'unknown_key',
    });
  });

  it('rejects receipts claiming safetyAuthority or signedFeed', () => {
    const { response, jwks } = makeSignedFixture();
    const unsafeTrust = {
      ...response,
      receipt: {
        ...response.receipt,
        trust: {
          ...response.receipt.trust,
          safetyAuthority: true as unknown as false,
        },
      },
    };
    expect(verifyWitnessReceiptLocally(unsafeTrust, jwks)).toMatchObject({
      verified: false,
      reason: 'invalid_trust',
    });

    const signedFeedTrust = {
      ...response,
      receipt: {
        ...response.receipt,
        trust: {
          ...response.receipt.trust,
          signedFeed: true as unknown as false,
        },
      },
    };
    expect(verifyWitnessReceiptLocally(signedFeedTrust, jwks)).toMatchObject({
      verified: false,
      reason: 'invalid_trust',
    });
  });

  it('rejects non-Ed25519 JWK even when kid matches', () => {
    const { response } = makeSignedFixture();
    const { publicKey: ecPub } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const ecJwk = ecPub.export({ format: 'jwk' }) as WitnessPublicJwk;
    const ecJwks: WitnessJwksResponse = {
      keys: [{ ...ecJwk, kid: response.keyId }],
    };
    expect(verifyWitnessReceiptLocally(response, ecJwks)).toMatchObject({
      verified: false,
      reason: 'invalid_key_type',
    });
  });
});

describe('Phase 2 Witness HTTP client helpers', () => {
  const originalFetch = globalThis.fetch;
  const originalDryRun = process.env.DRY_RUN;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalDryRun === undefined) delete process.env.DRY_RUN;
    else process.env.DRY_RUN = originalDryRun;
    vi.restoreAllMocks();
  });

  it('fetchWitnessKeys fetches /.well-known/witness-keys.json from custom baseUrl', async () => {
    const { jwks } = makeSignedFixture();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => jwks,
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await fetchWitnessKeys({ baseUrl: 'https://witness.example.test/' });
    expect(result).toEqual(jwks);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://witness.example.test/.well-known/witness-keys.json',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('witnessWithSolar sends POST /witness_with_solar and honors DRY_RUN env', async () => {
    const { response } = makeSignedFixture();
    process.env.DRY_RUN = '1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => response,
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const client = new GovernanceClient({ baseUrl: 'https://witness.example.test' });
    const res = await client.witnessWithSolar({ proposal: 'test witness' });
    expect(res.witness).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://witness.example.test/witness_with_solar',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ proposal: 'test witness', dryRun: true }),
      }),
    );
  });
});

describe('Phase 2 Witness receipt persistence (.xray/state/witness-{pr}-{headSha}.json)', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-witness-receipt-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('atomically writes and loads a verified witness receipt with schemaVersion 1', () => {
    const { response } = makeSignedFixture();
    const writtenPath = writeWitnessReceipt(
      {
        repo: '0xRayAI/xray',
        pr: 1402,
        headSha: 'AbCdEf1234567',
        ciGreen: true,
        criticPass: true,
        verifiedLocally: true,
        jwksKid: response.keyId,
        receipt: response.receipt,
        signature: response.signature,
      },
      tmpRoot,
    );

    expect(writtenPath).toBe(
      path.join(tmpRoot, '.xray', 'state', 'witness-1402-abcdef1234567.json'),
    );
    expect(fs.existsSync(writtenPath)).toBe(true);
    const stateFiles = fs.readdirSync(path.dirname(writtenPath));
    expect(stateFiles).toEqual(['witness-1402-abcdef1234567.json']);

    const loaded = loadWitnessReceipt(1402, 'abcdef1234567', tmpRoot);
    expect(loaded).not.toBeNull();
    expect(loaded?.schemaVersion).toBe(WITNESS_RECEIPT_RECORD_SCHEMA_VERSION);
    expect(loaded?.repo).toBe('0xRayAI/xray');
    expect(loaded?.pr).toBe(1402);
    expect(loaded?.headSha).toBe('abcdef1234567');
    expect(loaded?.ciGreen).toBe(true);
    expect(loaded?.criticPass).toBe(true);
    expect(loaded?.verifiedLocally).toBe(true);
    expect(loaded?.jwksKid).toBe(response.keyId);
    expect(loaded?.signature).toBe(response.signature);
    expect(loaded?.receipt.witnessId).toBe(response.receipt.witnessId);
    expect(typeof loaded?.recordedAt).toBe('string');
  });

  it('rejects path traversal and malformed pr/headSha inputs', () => {
    for (const badPr of ['../12', '0', '-5', '12/34', '12.5', 'abc', '']) {
      expect(() => witnessReceiptPath(badPr, 'abcdef1', tmpRoot)).toThrow(/Invalid PR number/);
      expect(() => loadWitnessReceipt(badPr, 'abcdef1', tmpRoot)).toThrow(/Invalid PR number/);
    }
    for (const badSha of ['../etc/passwd', 'abc/def', '123456', 'ggggggg', 'deadbeef;rm', '']) {
      expect(() => witnessReceiptPath(42, badSha, tmpRoot)).toThrow(/Invalid head SHA/);
      expect(() => loadWitnessReceipt(42, badSha, tmpRoot)).toThrow(/Invalid head SHA/);
    }
  });

  it('refuses to write receipt when ciGreen, criticPass, or verifiedLocally is false', () => {
    const { response } = makeSignedFixture();
    const base = {
      repo: '0xRayAI/xray',
      pr: 99,
      headSha: 'abcdef1',
      ciGreen: true,
      criticPass: true,
      verifiedLocally: true,
      jwksKid: response.keyId,
      receipt: response.receipt,
      signature: response.signature,
    };

    expect(() => writeWitnessReceipt({ ...base, ciGreen: false }, tmpRoot)).toThrow(/ciGreen/);
    expect(() => writeWitnessReceipt({ ...base, criticPass: false }, tmpRoot)).toThrow(/criticPass/);
    expect(() => writeWitnessReceipt({ ...base, verifiedLocally: false }, tmpRoot)).toThrow(
      /verifiedLocally/,
    );
  });
});

describe('Phase 2 CLI 0xray witness gate enforcement', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-witness-cli-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('fails closed without calling witness or writing receipt when --ci-green is missing', async () => {
    const witnessSpy = vi.fn();
    const jwksSpy = vi.fn();
    const errors: string[] = [];

    const result = await runWitnessCommand(
      {
        pr: '1402',
        head: 'abcdef1',
        criticPass: true,
        projectRoot: tmpRoot,
      },
      {
        witnessWithSolar: witnessSpy,
        fetchWitnessKeys: jwksSpy,
        stderr: (line) => errors.push(line),
      },
    );

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(witnessSpy).not.toHaveBeenCalled();
    expect(jwksSpy).not.toHaveBeenCalled();
    expect(loadWitnessReceipt(1402, 'abcdef1', tmpRoot)).toBeNull();
    expect(errors.join('\n')).toContain('--ci-green');
  });

  it('fails closed without calling witness or writing receipt when --critic-pass is missing', async () => {
    const witnessSpy = vi.fn();
    const jwksSpy = vi.fn();
    const errors: string[] = [];

    const result = await runWitnessCommand(
      {
        pr: '1402',
        head: 'abcdef1',
        ciGreen: true,
        projectRoot: tmpRoot,
      },
      {
        witnessWithSolar: witnessSpy,
        fetchWitnessKeys: jwksSpy,
        stderr: (line) => errors.push(line),
      },
    );

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(witnessSpy).not.toHaveBeenCalled();
    expect(jwksSpy).not.toHaveBeenCalled();
    expect(loadWitnessReceipt(1402, 'abcdef1', tmpRoot)).toBeNull();
    expect(errors.join('\n')).toContain('--critic-pass');
  });

  it('fails closed and writes nothing when local Ed25519 verification fails', async () => {
    const { response, jwks } = makeSignedFixture();
    const tampered: WitnessWithSolarResponse = {
      ...response,
      receipt: { ...response.receipt, solarStabilityBand: 'STORM' },
    };
    const errors: string[] = [];

    const result = await runWitnessCommand(
      {
        pr: '1402',
        head: 'abcdef1',
        ciGreen: true,
        criticPass: true,
        projectRoot: tmpRoot,
      },
      {
        witnessWithSolar: vi.fn().mockResolvedValue(tampered),
        fetchWitnessKeys: vi.fn().mockResolvedValue(jwks),
        stderr: (line) => errors.push(line),
      },
    );

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(loadWitnessReceipt(1402, 'abcdef1', tmpRoot)).toBeNull();
    expect(errors.join('\n')).toContain('local Ed25519 verification failed');
  });

  it('writes verified receipt when both --ci-green and --critic-pass pass', async () => {
    const { response, jwks } = makeSignedFixture();
    const witnessSpy = vi.fn().mockResolvedValue(response);
    const jwksSpy = vi.fn().mockResolvedValue(jwks);
    const outputs: string[] = [];

    const result = await runWitnessCommand(
      {
        pr: '1402',
        head: 'abcdef123456',
        repo: '0xRayAI/xray',
        action: 'Witness record for 0xRayAI/xray#1402 @ abcdef1',
        ciGreen: true,
        criticPass: true,
        dryRun: true,
        projectRoot: tmpRoot,
      },
      {
        witnessWithSolar: witnessSpy,
        fetchWitnessKeys: jwksSpy,
        stdout: (line) => outputs.push(line),
      },
    );

    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.verifiedLocally).toBe(true);
    expect(result.jwksKid).toBe(response.keyId);
    expect(witnessSpy).toHaveBeenCalledWith(
      expect.objectContaining({ dryRun: true }),
    );

    const saved = loadWitnessReceipt(1402, 'abcdef123456', tmpRoot);
    expect(saved).not.toBeNull();
    expect(saved?.ciGreen).toBe(true);
    expect(saved?.criticPass).toBe(true);
    expect(saved?.verifiedLocally).toBe(true);
    expect(saved?.jwksKid).toBe(response.keyId);
    expect(outputs.join('\n')).toContain('record-only, non-gating');
  });
});

describe('Phase 2 Critic fix — requested-action binding (receipt substitution)', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-witness-bind-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('canonicalizeWitnessAction matches Phase 1 (NFC, trim, collapse whitespace)', () => {
    expect(canonicalizeWitnessAction('  merge   PR\t1403\nat b7759590 ')).toBe('merge PR 1403 at b7759590');
    expect(canonicalizeWitnessAction('cafe\u0301')).toBe('caf\u00e9');
  });

  it('accepts a valid receipt bound to the requested proposal', () => {
    const { response, jwks } = makeSignedFixture();
    expect(
      verifyWitnessReceiptLocally(response, jwks, {
        expectedProposal: 'Witness record for 0xRayAI/xray#1402 @ abcdef1',
      }).verified,
    ).toBe(true);
  });

  it('rejects a validly signed receipt for a different action with action_mismatch', () => {
    const { response, jwks } = makeSignedFixture(
      undefined,
      'Totally unrelated action: delete production database',
    );
    // Signature itself is valid; only the requested-action binding catches substitution.
    expect(verifyWitnessReceiptLocally(response, jwks).verified).toBe(true);
    expect(
      verifyWitnessReceiptLocally(response, jwks, { expectedProposal: 'merge PR 1403 at b7759590' }),
    ).toMatchObject({ verified: false, reason: 'action_mismatch' });
    const client = new GovernanceClient();
    expect(
      client.verifyWitnessReceiptLocally(response, jwks, { expectedProposal: 'merge PR 1403 at b7759590' }),
    ).toMatchObject({ verified: false, reason: 'action_mismatch' });
  });

  it('rejects an empty expectedProposal (fails closed)', () => {
    const { response, jwks } = makeSignedFixture();
    expect(verifyWitnessReceiptLocally(response, jwks, { expectedProposal: '   ' })).toMatchObject({
      verified: false,
      reason: 'action_mismatch',
    });
  });

  it('accepts whitespace/Unicode-NFD variants equivalent to the signed NFC action', () => {
    const { response, jwks } = makeSignedFixture(undefined, 'Witness caf\u00e9 deploy of PR 1403');
    const res = verifyWitnessReceiptLocally(response, jwks, {
      expectedProposal: '  Witness   cafe\u0301\tdeploy\nof   PR 1403  ',
    });
    expect(res.verified).toBe(true);
  });

  it('0xray witness exits non-zero and writes nothing when the server substitutes a receipt for another action', async () => {
    const { response, jwks } = makeSignedFixture(
      undefined,
      'Totally unrelated action: delete production database',
    );
    const errors: string[] = [];
    const result = await runWitnessCommand(
      {
        pr: '1403',
        head: 'b7759590',
        repo: '0xRayAI/xray',
        action: 'merge PR 1403 at b7759590',
        ciGreen: true,
        criticPass: true,
        projectRoot: tmpRoot,
      },
      {
        witnessWithSolar: vi.fn().mockResolvedValue(response),
        fetchWitnessKeys: vi.fn().mockResolvedValue(jwks),
        stderr: (line) => errors.push(line),
      },
    );
    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(errors.join('\n')).toContain('action_mismatch');
    expect(loadWitnessReceipt(1403, 'b7759590', tmpRoot)).toBeNull();
    const stateDir = path.join(tmpRoot, '.xray', 'state');
    expect(fs.existsSync(stateDir) ? fs.readdirSync(stateDir) : []).toEqual([]);
  });

  it('0xray witness binds the default proposal and accepts an equivalent NFD/whitespace variant', async () => {
    const defaultAction = 'Witness record for 0xRayAI/xray#1403 @ b7759590 (CI green + Critic Strict PASS)';
    const { response, jwks } = makeSignedFixture(undefined, defaultAction);
    const result = await runWitnessCommand(
      { pr: '1403', head: 'b7759590', repo: '0xRayAI/xray', ciGreen: true, criticPass: true, projectRoot: tmpRoot },
      { witnessWithSolar: vi.fn().mockResolvedValue(response), fetchWitnessKeys: vi.fn().mockResolvedValue(jwks) },
    );
    expect(result.ok).toBe(true);

    const nfd = makeSignedFixture(undefined, 'Witness caf\u00e9 deploy');
    const nfdResult = await runWitnessCommand(
      {
        pr: '1404',
        head: 'b7759590',
        repo: '0xRayAI/xray',
        action: ' Witness  cafe\u0301   deploy ',
        ciGreen: true,
        criticPass: true,
        projectRoot: tmpRoot,
      },
      { witnessWithSolar: vi.fn().mockResolvedValue(nfd.response), fetchWitnessKeys: vi.fn().mockResolvedValue(nfd.jwks) },
    );
    expect(nfdResult.ok).toBe(true);
    expect(loadWitnessReceipt(1404, 'b7759590', tmpRoot)).not.toBeNull();
  });
});

describe('Phase 2 witness response body cap', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function streamResponse(text: string, headers: Record<string, string> = {}): Response {
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.byteLength; i += 65536) {
          controller.enqueue(bytes.slice(i, i + 65536));
        }
        controller.close();
      },
    });
    return { ok: true, status: 200, statusText: 'OK', headers: new Headers(headers), body } as unknown as Response;
  }

  it('caps witness responses at 1 MB', () => {
    expect(MAX_WITNESS_RESPONSE_BYTES).toBe(1024 * 1024);
  });

  it('rejects an oversized streamed JWKS body cleanly', async () => {
    const { jwks } = makeSignedFixture();
    const padded = JSON.stringify({ ...jwks, pad: 'x'.repeat(MAX_WITNESS_RESPONSE_BYTES) });
    globalThis.fetch = vi.fn().mockResolvedValue(streamResponse(padded)) as unknown as typeof fetch;
    await expect(fetchWitnessKeys({ baseUrl: 'https://witness.example.test' })).rejects.toThrow(
      /exceeds 1048576 bytes/,
    );
  });

  it('rejects an oversized witness_with_solar body declared via content-length', async () => {
    const { response } = makeSignedFixture();
    globalThis.fetch = vi.fn().mockResolvedValue(
      streamResponse(JSON.stringify(response), { 'content-length': String(MAX_WITNESS_RESPONSE_BYTES + 1) }),
    ) as unknown as typeof fetch;
    await expect(
      witnessWithSolar({ proposal: 'test witness', baseUrl: 'https://witness.example.test' }),
    ).rejects.toThrow(/exceeds 1048576 bytes/);
  });

  it('parses a normal streamed body within the cap', async () => {
    const { jwks } = makeSignedFixture();
    globalThis.fetch = vi.fn().mockResolvedValue(streamResponse(JSON.stringify(jwks))) as unknown as typeof fetch;
    await expect(fetchWitnessKeys({ baseUrl: 'https://witness.example.test' })).resolves.toEqual(jwks);

    const { response } = makeSignedFixture();
    globalThis.fetch = vi.fn().mockResolvedValue(streamResponse(JSON.stringify(response))) as unknown as typeof fetch;
    const res = await witnessWithSolar({ proposal: 'test witness', baseUrl: 'https://witness.example.test' });
    expect(res.receipt.witnessId).toBe(response.receipt.witnessId);
  });
});
