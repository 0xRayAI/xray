import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const bin = path.join(root, 'grok-bot', 'bin', 'grok-bot.js');

function run(args: string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', env });
}

describe('grok-bot live-inbox and exit-gate ship in the kit (xray#1071)', () => {
  it('uses the checkout tool when a packed copy is also present', () => {
    const { toolScript } = requireCjs(path.join(root, 'grok-bot', 'lib', 'kit-tools.cjs')) as {
      toolScript: (kitRoot: string, name: string) => string | null;
    };
    const dir = mkdtempSync(path.join(tmpdir(), 'gb-tool-'));
    try {
      const kit = path.join(dir, 'grok-bot');
      mkdirSync(path.join(kit, 'lib'), { recursive: true });
      mkdirSync(path.join(dir, 'house', 'live', 'tools'), { recursive: true });
      writeFileSync(path.join(kit, 'lib', 'live-inbox.py'), 'packed\n');
      writeFileSync(path.join(dir, 'house', 'live', 'tools', 'live-inbox'), 'source\n');
      expect(toolScript(kit, 'live-inbox')).toBe(path.join(dir, 'house', 'live', 'tools', 'live-inbox'));
      mkdirSync(path.join(dir, 'house', 'live', 'feed'), { recursive: true });
      writeFileSync(path.join(kit, 'lib', 'seat_keys.sh'), 'packed\n');
      writeFileSync(path.join(dir, 'house', 'live', 'feed', 'seat_keys.sh'), 'source\n');
      expect(toolScript(kit, 'seat-keys')).toBe(path.join(dir, 'house', 'live', 'feed', 'seat_keys.sh'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses the packed seat_keys.sh when the house tree is absent', () => {
    const { toolScript } = requireCjs(path.join(root, 'grok-bot', 'lib', 'kit-tools.cjs')) as {
      toolScript: (kitRoot: string, name: string) => string | null;
    };
    const dir = mkdtempSync(path.join(tmpdir(), 'gb-seat-pack-'));
    try {
      const kit = path.join(dir, 'grok-bot');
      mkdirSync(path.join(kit, 'lib'), { recursive: true });
      const packed = path.join(kit, 'lib', 'seat_keys.sh');
      writeFileSync(packed, 'packed\n');
      expect(toolScript(kit, 'seat-keys')).toBe(packed);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const bare = { PATH: process.env.PATH, HOME: tmpdir() };

  it('live-inbox with no board env exits 2 and names both vars', () => {
    const r = run(['live-inbox', 'coordinator'], bare);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('LIVE_URL');
    expect(r.stderr).toContain('SEAT_KEYS_DIR');
  });

  it('seat-keys mint writes a key file and does not print it', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gb-seat-'));
    try {
      const keys = path.join(dir, 'keys');
      const env = { PATH: process.env.PATH, HOME: tmpdir(), SEAT_KEYS_DIR: keys, SEAT_KEYS_SEATS: 'alpha' };
      const minted = run(['seat-keys', 'mint'], env);
      expect(minted.status).toBe(0);
      const secret = readFileSync(path.join(keys, 'alpha.key'), 'utf8').trim();
      expect(secret.length).toBeGreaterThan(0);
      expect(minted.stdout).not.toContain(secret);
      expect(minted.stderr).not.toContain(secret);
      expect(minted.stdout).toContain('alpha.key');
      const usage = run(['seat-keys'], env);
      expect(usage.status).toBe(2);
      expect(usage.stderr).toContain('usage:');
      expect(usage.stdout).not.toContain(secret);
      expect(usage.stderr).not.toContain(secret);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exit-gate passes a backed NOTES section and fails an unbacked bug', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gb-gate-'));
    try {
      const ok = path.join(dir, 'ok.md');
      writeFileSync(ok, '## turn\n- shipped org/app#12\n');
      expect(run(['exit-gate', ok], bare).status).toBe(0);
      const bad = path.join(dir, 'bad.md');
      writeFileSync(bad, '## turn\n- bug: the wake drops a line\n');
      expect(run(['exit-gate', bad], bare).status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the packed kit ships packet-body and cloud_line, and the gate passes', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gb-pack-'));
    try {
      const pack = spawnSync('npm', ['pack', '--pack-destination', dir], {
        cwd: path.join(root, 'grok-bot'),
        encoding: 'utf8',
      });
      expect(pack.status).toBe(0);
      const tgz = readdirSync(dir).find((name) => name.endsWith('.tgz'));
      expect(tgz).toBeTruthy();
      const listing = spawnSync('tar', ['-tzf', path.join(dir, tgz as string)], { encoding: 'utf8' });
      expect(listing.stdout).toContain('package/lib/packet-body.mjs');
      expect(listing.stdout).toContain('package/lib/work-freshness.mjs');
      expect(listing.stdout).toContain('package/lib/cloud_line.py');
      expect(listing.stdout).toContain('package/lib/seat_keys.sh');
      const verbose = spawnSync('tar', ['-tvzf', path.join(dir, tgz as string)], { encoding: 'utf8' });
      const modeLine = verbose.stdout.split('\n').find((row) => row.includes('package/lib/seat_keys.sh'));
      expect(modeLine).toBeTruthy();
      expect(modeLine).toMatch(/^[^\n]*rwx/);
      spawnSync('tar', ['-xzf', path.join(dir, tgz as string), '-C', dir], { encoding: 'utf8' });
      const packedScript = path.join(dir, 'package', 'lib', 'seat_keys.sh');
      expect(statSync(packedScript).mode & 0o111).not.toBe(0);
      const keys = path.join(dir, 'keys');
      const mint = spawnSync('bash', [packedScript, 'mint'], {
        encoding: 'utf8',
        env: { ...process.env, SEAT_KEYS_DIR: keys, SEAT_KEYS_SEATS: 'alpha' },
      });
      expect(mint.status).toBe(0);
      const secret = readFileSync(path.join(keys, 'alpha.key'), 'utf8').trim();
      expect(secret.length).toBeGreaterThan(0);
      expect(mint.stdout).not.toContain(secret);
      expect(mint.stderr).not.toContain(secret);
      expect(mint.stdout).toContain('alpha.key');
      const notes = path.join(dir, 'notes.md');
      writeFileSync(notes, '## turn\n- shipped org/app#12\n');
      const gate = spawnSync(process.execPath, [path.join(dir, 'package', 'lib', 'exit-gate.mjs'), notes], {
        encoding: 'utf8',
      });
      expect(gate.status).toBe(0);
      expect(gate.stderr).not.toContain('packet-body');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('grok-bot live-inbox help (xray#1509)', () => {
  it('runs the help and fail-closed regression tests', () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', path.join(root, 'grok-bot', 'test', 'live-inbox-help-1509.test.cjs')], {
      encoding: 'utf8',
      env,
      timeout: 60000,
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});

describe('grok-bot live-inbox review claim (xray#1517)', () => {
  it('runs the atomic --claim-review / --release-review regression tests', () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', path.join(root, 'grok-bot', 'test', 'live-inbox-review-claim-1517.test.cjs')], {
      encoding: 'utf8',
      env,
      timeout: 120000,
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});

describe('grok-bot kit tools help safety (xray#1515)', () => {
  it('runs the help and fail-closed regression tests', () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', path.join(root, 'grok-bot', 'test', 'kit-tools-help-1515.test.cjs')], {
      encoding: 'utf8',
      env,
      timeout: 60000,
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});
