import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const model = requireCjs(path.join(root, 'grok-bot/lib/near-model.cjs')) as {
  nearModelDecision: (input: { visibility?: string; claimEnclave?: boolean; attestationChecked?: boolean }, env?: Record<string, string | undefined>) => { allow: boolean; reason?: string; endpoint?: string; attestation?: string };
};

const SECRET = 'near-ai-key-not-for-logs';

describe('near model decision', () => {
  it('refuses a public job', () => {
    const decision = model.nearModelDecision({ visibility: 'public' }, { NEAR_AI_API_KEY: SECRET });
    expect(decision.allow).toBe(false);
    expect(decision.reason).toBe('a public job does not call NEAR AI Cloud');
    expect(JSON.stringify(decision)).not.toContain(SECRET);
  });

  it('refuses a private brief when the mill has no key', () => {
    const decision = model.nearModelDecision({ visibility: 'private' }, {});
    expect(decision.allow).toBe(false);
    expect(decision.reason).toBe('NEAR_AI_API_KEY is not on this mill');
  });

  it('allows a private brief and still withholds the key', () => {
    const decision = model.nearModelDecision({ visibility: 'private' }, { NEAR_AI_API_KEY: SECRET });
    expect(decision.allow).toBe(true);
    expect(decision.endpoint).toBe(model.CLOUD_COMPLETIONS);
    expect(JSON.stringify(decision)).not.toContain(SECRET);
  });

  it('refuses an enclave claim until the attestation report is checked', () => {
    const open = model.nearModelDecision({ visibility: 'private', claimEnclave: true }, { NEAR_AI_API_KEY: SECRET });
    expect(open.allow).toBe(false);
    expect(open.reason).toBe('an enclave claim needs the attestation report checked first');
    const checked = model.nearModelDecision(
      { visibility: 'private', claimEnclave: true, attestationChecked: true },
      { NEAR_AI_API_KEY: SECRET },
    );
    expect(checked.allow).toBe(true);
    expect(checked.attestation).toBe(model.ATTESTATION_REPORT);
  });

  it('the mill skill names the decision and keeps the till off Agent Market', () => {
    const skill = readFileSync(path.join(root, 'grok-bot/skills/near-mill/SKILL.md'), 'utf8');
    expect(skill).toContain('nearModelDecision');
    expect(skill).toContain('A public job does not call it');
    expect(skill).toContain('does not boot IronClaw');
    expect(skill).toContain('does not list on Agent Market');
    expect(skill).not.toMatch(/dial/i);
    expect(skill).not.toMatch(/\bplanes\b/i);
  });
});
