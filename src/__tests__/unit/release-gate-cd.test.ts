import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clearingRootPreflight,
  gateCRefusal,
  provePublishedRelease,
} from '../../../scripts/foundry/release-gate.mjs';

describe('release gate C and D', () => {
  it('refuses to skip the docs check', () => {
    expect(gateCRefusal(['node', 'release-gate.mjs', '--skip-docs'])).toMatch(/Gate C cannot be skipped/);
    expect(gateCRefusal(['node', 'release-gate.mjs'])).toBeNull();
  });

  it('requires npm, an annotated tag at HEAD, and a GitHub Release', () => {
    const complete = {
      version: '9.9.9',
      listed: true,
      tagAnnotated: true,
      tagMatchesHead: true,
      releaseUrl: 'https://github.com/0xRayAI/xray/releases/tag/v9.9.9',
    };
    expect(provePublishedRelease(complete)).toEqual([]);
    const missing = provePublishedRelease({
      ...complete,
      listed: false,
      tagAnnotated: false,
      tagMatchesHead: false,
      releaseUrl: '',
    });
    expect(missing).toHaveLength(4);
  });

  it('exits non-zero when the docs check is skipped', () => {
    const script = path.join(process.cwd(), 'scripts/foundry/release-gate.mjs');
    const result = spawnSync(process.execPath, [script, '--skip-docs'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toMatch(/Gate C cannot be skipped/);
  });

  it('names the pinned clearing setup when CLEARING_ROOT is missing or wrong (xray#1591)', () => {
    const pin = 'ee6089b45cb050e2db0d1bb8f1a2f9c061592aac';
    const unset = clearingRootPreflight({}, pin, () => 'unused');
    expect(unset).toMatch(/CLEARING_ROOT is not set/);
    expect(unset).toContain(`checkout ${pin}`);
    expect(unset).toContain('npm ci && npx tsc --pretty false');
    expect(unset).toContain('export CLEARING_ROOT=');
    const wrong = clearingRootPreflight({ CLEARING_ROOT: '/tmp/nope' }, pin, () => {
      throw new Error(`clearing ${pin} is not present`);
    });
    expect(wrong).toMatch(/CLEARING_ROOT=\/tmp\/nope is not usable: clearing ee6089b4/);
    expect(clearingRootPreflight({ CLEARING_ROOT: '/tmp/ok' }, pin, () => '/tmp/ok/base-settle.js')).toBeNull();
  });

  it('fails the full gate before the build when CLEARING_ROOT is unset (xray#1591)', () => {
    const script = path.join(process.cwd(), 'scripts/foundry/release-gate.mjs');
    const env = { ...process.env };
    delete env.CLEARING_ROOT;
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8', env, timeout: 20000 });
    expect(result.status).toBe(1);
    const out = `${result.stdout}${result.stderr}`;
    expect(out).toMatch(/CLEARING_ROOT is not set/);
    expect(out).not.toMatch(/1\/8 Build/);
  });
});
