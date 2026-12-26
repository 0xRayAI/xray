import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
let tmp: string;

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env, TMPDIR: tmp, EXO_BOARD_NO_DEFAULT_KEYS: '1' };
  for (const k of ['CI', 'GITHUB_ACTIONS', 'LIVE_URL', 'SEAT_KEY', 'SEAT_KEYS_DIR', 'SEAT_KEY_FILE', 'SEAT_KEYS', 'EXO_SEAT', 'SEAT', 'EXO_BOARD_RECEIPT_FILE', 'WITNESS_ENDPOINT', 'GOVERNANCE_ENDPOINT', 'FOUNDRY_ROOT']) delete e[k];
  return { ...e, ...extra };
}
function put(base: string, rel: string, data: string | Buffer): string {
  const p = path.join(base, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  return p;
}
function get(base: string, rel: string): string { return fs.readFileSync(path.join(base, rel), 'utf8'); }
function run(cmd: string, args: string[], cwd = repo, extra: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { cwd, env: env(extra), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
function ok(r: { code: number | null; out: string }) {
  expect(r.code, r.out).toBe(0);
}
function fail(r: { code: number | null; out: string }) {
  expect(r.code, r.out).not.toBe(0);
}

beforeEach(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'track-b-1505-'))); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('Suit v5 (#1505)', () => {
  it('installs the compiled gate spine and default CI, and runs it from the exit gate', () => {
    const seat = path.join(tmp, 'seat');
    const doctor = require(path.join(repo, 'grok-bot/lib/seat-doctor.cjs'));
    expect(doctor.initHouse({ dir: seat }).ok).toBe(true);
    const manifest = JSON.parse(get(seat, 'house/exo/suit.json'));
    expect(manifest.suit_version).toBe('5');
    expect(manifest.gates).toEqual(['merkle', 'dag', 'burndown', 'writers', 'ui-contracts', 'dist-boot', 'exo-e2e', 'board-reflection']);
    expect(get(seat, '.github/workflows/exo-suit.yml')).toContain('node house/exo/suit-gate.mjs check --ci');
    expect(get(seat, 'house/exo/SUIT-RECEIPT.md')).toContain('head_sha');

    const gate = path.join(seat, 'house/exo/suit-gate.mjs');
    const ci = run(process.execPath, [gate, 'check', '--root', seat, '--ci'], seat);
    ok(ci);
    for (const name of manifest.gates) expect(ci.out).toContain('SUIT_GATE ' + name + ': PASS');

    const notes = put(seat, '.xray/state/NOTES.md', '# Notes\n');
    const exit = path.join(repo, 'house/live/tools/exit-gate.mjs');
    ok(run(process.execPath, [exit, notes], seat));

    const tree = JSON.parse(get(seat, 'house/exo/merkle/tree.json'));
    tree.components[0].choices[0].leaves[0].hash = '0000000000000000';
    put(seat, 'house/exo/merkle/tree.json', JSON.stringify(tree));
    const broken = run(process.execPath, [exit, notes], seat);
    fail(broken);
    expect(broken.out).toContain('SUIT_GATE merkle: FAIL');

    fs.rmSync(gate);
    const missing = run(process.execPath, [exit, notes], seat);
    fail(missing);
    expect(missing.out).toContain('Suit v5 exit gate missing');
  }, 60000);

  it('keeps OP-PROC to a one-page Constitution and migrates onboarding skills', () => {
    const constitution = get(repo, 'grok-bot/OP-PROC.md');
    expect(constitution).toMatch(/Constitution/);
    expect(constitution.split('\n').length).toBeLessThanOrEqual(60);
    expect(constitution.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(650);
    expect(constitution).toContain('suit-gate.mjs');
    const onboarding = fs.readdirSync(path.join(repo, 'teleport/onboarding')).sort();
    expect(onboarding).toHaveLength(6);
    for (const name of onboarding) {
      const text = get(repo, 'teleport/onboarding/' + name + '/SKILL.md');
      expect(text).toContain('new-seat');
      expect(text).toContain('takeover');
      expect(text).toContain('0xray upskill');
      expect(text).toContain('64 bytes');
    }
    for (const f of ['.agents/skills/suit-wear/SKILL.md', 'grok-bot/skills/setup-house/SKILL.md', 'grok-bot/skills/station/SKILL.md']) {
      expect(get(repo, f)).toContain('house/exo/suit-gate.mjs boot');
    }
  });
});

describe('Teleport v5 (#1505)', () => {
  const script = (name: string) => path.join(repo, 'teleport/scripts/teleport-' + name + '.sh');
  function fixture() {
    const src = path.join(tmp, 'src');
    put(src, 'suit/hello.md', 'hello\n');
    put(src, 'suit/forge.key', randomBytes(32).toString('hex'));
    const manifest = put(tmp, 'manifest.md', 'MOVE suit\n');
    return { src, manifest, bundle: path.join(tmp, 'bundle.tar.gz') };
  }
  function pack(f: ReturnType<typeof fixture>, extra: string[] = []) {
    return run('bash', [script('pack'), '--root', f.src, '--manifest', f.manifest, '--out', f.bundle, ...extra]);
  }
  function unpack(f: ReturnType<typeof fixture>, dest: string, extra: string[] = [], withHash = true) {
    const args = [script('unpack'), f.bundle, '--dest', dest];
    if (withHash) args.push('--sha256', sha(fs.readFileSync(f.bundle)));
    return run('bash', [...args, ...extra]);
  }
  function rewrite(f: ReturnType<typeof fixture>, fn: (dir: string) => void) {
    const dir = fs.mkdtempSync(path.join(tmp, 'rewrite-'));
    ok(run('tar', ['-xzf', f.bundle, '-C', dir]));
    fn(dir);
    fs.rmSync(f.bundle);
    ok(run('tar', ['-czf', f.bundle, '-C', dir, '.']));
  }
  function refreshDigests(dir: string) {
    const helper = path.join(repo, 'teleport/scripts/teleport-v5.py');
    const code = [
      'import importlib.util,json,sys,os',
      's=importlib.util.spec_from_file_location("t",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m)',
      'p=os.path.join(sys.argv[2],m.RECEIPT); r=json.load(open(p)); r["files"]=m.inventory(sys.argv[2]); json.dump(r,open(p,"w"))',
    ].join('\n');
    ok(run('python3', ['-c', code, helper, dir]));
  }

  it.each(['new-seat', 'takeover'])('packs and unpacks a verified %s bundle', (mode) => {
    const f = fixture();
    const seat = mode === 'new-seat' ? 'child' : 'forge';
    ok(pack(f, ['--mode', mode, '--seat', seat, '--parent-seat', 'forge']));
    const dest = path.join(tmp, 'dest');
    const r = unpack(f, dest, ['--mode', mode]);
    ok(r);
    expect(r.out).toContain('local check:merkle --strict');
    const receipt = JSON.parse(get(dest, '.teleport-receipt.json'));
    expect(receipt).toMatchObject({ schema: '0xray-teleport-v5', suit_version: '5', mode, seat });
    expect(receipt.head_sha).toMatch(/^[0-9a-f]{40}$/);
    expect(fs.existsSync(path.join(dest, 'suit/forge.key'))).toBe(false);
  }, 30000);

  it('rejects a bundle packed for another seat during verification and unpacking', () => {
    const f = fixture();
    ok(pack(f, ['--mode', 'new-seat', '--seat', 'other', '--parent-seat', 'forge']));
    const keys = path.join(tmp, 'keys');
    put(keys, 'other.key', randomBytes(32).toString('hex'));
    put(keys, 'child.key', randomBytes(32).toString('hex'));
    const e = { SEAT_KEYS_DIR: keys };
    const hash = sha(fs.readFileSync(f.bundle));

    const verify = run('bash', [script('verify'), f.bundle, '--sha256', hash, '--seat', 'child'], repo, e);
    fail(verify);
    expect(verify.out).toContain('OK   seat key 64 bytes');
    expect(verify.out).toContain('receipt seat does not match expected seat');
    expect(verify.out).toContain('TELEPORT VERIFY: FAIL');

    const dest = path.join(tmp, 'child');
    const unpacked = run('bash', [script('unpack'), f.bundle, '--dest', dest, '--sha256', hash, '--seat', 'child'], repo, e);
    fail(unpacked);
    expect(unpacked.out).toContain('receipt seat does not match expected seat');
    expect(unpacked.out).toContain('UNPACK REFUSED');
    expect(fs.existsSync(dest)).toBe(false);

    ok(run('bash', [script('verify'), f.bundle, '--sha256', hash, '--seat', 'other'], repo, e));
    const matching = path.join(tmp, 'other');
    ok(run('bash', [script('unpack'), f.bundle, '--dest', matching, '--sha256', hash, '--seat', 'other'], repo, e));
    expect(JSON.parse(get(matching, '.teleport-receipt.json')).seat).toBe('other');
  }, 30000);

  it('requires the bundle hash and a valid receipt schema', () => {
    const f = fixture();
    ok(pack(f));
    const dest = path.join(tmp, 'dest');
    fail(unpack(f, dest, [], false));
    fail(run('bash', [script('unpack'), f.bundle, '--dest', dest, '--sha256', '0'.repeat(64)]));
    fail(unpack(f, dest, ['--head-sha', '1'.repeat(40)]));
    const original = fs.readFileSync(f.bundle);
    for (const field of ['head_sha', 'suit_version']) {
      fs.writeFileSync(f.bundle, original);
      rewrite(f, (dir) => {
        const r = JSON.parse(get(dir, '.teleport-receipt.json'));
        delete r[field];
        put(dir, '.teleport-receipt.json', JSON.stringify(r));
      });
      const r = unpack(f, dest);
      fail(r);
      expect(r.out).toContain('receipt schema mismatch');
    }
    fs.writeFileSync(f.bundle, original);
    rewrite(f, (dir) => put(dir, 'suit/hello.md', 'tampered\n'));
    expect(unpack(f, dest).out).toContain('does not match receipt');
    expect(fs.existsSync(dest)).toBe(false);
  }, 30000);

  it('reruns local Merkle verification instead of trusting a bundled PASS receipt', () => {
    const f = fixture();
    ok(pack(f));
    rewrite(f, (dir) => {
      const tree = JSON.parse(get(dir, '.teleport-merkle/tree.json'));
      tree.components[0].choices[0].leaves[0].hash = '0000000000000000';
      put(dir, '.teleport-merkle/tree.json', JSON.stringify(tree));
      put(dir, 'suit/SUIT-RECEIPT.md', 'Discipline receipt: PASS\n');
      refreshDigests(dir);
    });
    const dest = path.join(tmp, 'dest');
    const r = unpack(f, dest);
    fail(r);
    expect(r.out).toContain('local check:merkle --strict failed');
    expect(fs.existsSync(dest)).toBe(false);
  }, 30000);

  it('allows a flagged secret only with an explicit CLI flag on each step', () => {
    const f = fixture();
    put(f.src, 'suit/fixture.md', 'pass' + 'word = "FAKE-PLACEHOLDER-VALUE-123"\n');
    expect(pack(f).code).toBe(5);
    ok(pack(f, ['--allow-secret', 'suit/fixture.md']));
    const dest = path.join(tmp, 'dest');
    fail(run('bash', [script('verify'), f.bundle]));
    fail(unpack(f, dest));
    expect(fs.existsSync(dest)).toBe(false);
    ok(unpack(f, dest, ['--allow-secret', 'suit/fixture.md']));
  }, 30000);

  it('requires an exact 64-byte seat key without a trailing newline in Teleport and boot', () => {
    const f = fixture();
    ok(pack(f));
    const value = randomBytes(32).toString('hex');
    const keys = path.join(tmp, 'keys');
    const key = put(keys, 'child.key', value);
    const seat = path.join(tmp, 'seat');
    fs.cpSync(path.join(repo, 'grok-bot/templates/house'), path.join(seat, 'house'), { recursive: true });
    const boot = () => run(process.execPath, [path.join(seat, 'house/exo/suit-gate.mjs'), 'boot', '--root', seat, '--seat', 'child'], seat, { SEAT_KEYS_DIR: keys });

    const good = run('bash', [script('verify'), '--seat', 'child', '--key-sha256', sha(value)], repo, { SEAT_KEYS_DIR: keys });
    ok(good);
    expect(good.out).toContain(sha(value));
    expect(good.out).not.toContain(value);
    ok(boot());
    fail(run('bash', [script('verify'), '--key-file', key, '--key-sha256', '0'.repeat(64)]));

    for (const bad of [value + '\n', value.slice(1), value + 'a']) {
      fs.writeFileSync(key, bad);
      fail(run('bash', [script('verify'), '--key-file', key]));
      fail(run('bash', [script('verify'), f.bundle, '--key-file', key]));
      fail(boot());
    }
  }, 30000);
});

describe('0xray upskill (#1505)', () => {
  const load = () => require(path.join(repo, 'scripts/node/upskill.cjs'));

  function sourceCopy(): string {
    const src = path.join(tmp, 'source');
    fs.mkdirSync(src);
    const pkg = JSON.parse(get(repo, 'package.json'));
    const files = [
      'dist/', 'scripts/foundry/', 'scripts/node/upskill.cjs', 'scripts/node/upskill-pins.json',
      'grok-bot/templates/house/', 'grok-bot/skills/0xray-exo-merkle-discipline/',
      'disciplines/',
      'grok-bot/skills/station/', 'grok-bot/skills/survive-compact/', 'grok-bot/skills/seat-label/',
      'teleport/onboarding/', 'house/live/tools/exit-gate.mjs', 'house/live/tools/packet-body.mjs',
      'xray/features.json',
    ];
    // Keep the fixture core small; the real package is covered by the Day-0 CLI test.
    const fixtureFiles = files.filter((f) => f !== 'dist/');
    for (const f of fixtureFiles) {
      const from = path.join(repo, f);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(src, f), { recursive: true });
    }
    put(src, 'package.json', JSON.stringify({ name: '0xray', version: pkg.version, type: 'module', files: fixtureFiles }));
    return src;
  }

  it('Day-0 installs core, suit and Discipline #1 through the CLI and verifies both gates', () => {
    const target = path.join(tmp, 'project');
    const r = run(process.execPath, [path.join(repo, 'scripts/node/upskill.cjs'), target, '--init', '--seat', 'forge', '--json']);
    ok(r);
    const result = JSON.parse(r.out);
    expect(result.mode).toBe('init');
    expect(result.gates).toEqual({
      'foundry inspect --skip-live': 'PASS',
      'check:merkle --strict': 'PASS',
      'suit-v5': 'PASS',
    });
    const version = JSON.parse(get(repo, 'package.json')).version;
    expect(JSON.parse(get(target, 'package.json')).dependencies['0xray']).toBe(version);
    expect(JSON.parse(get(target, 'node_modules/0xray/package.json')).version).toBe(version);
    expect(fs.existsSync(path.join(target, 'house/exo/suit-gate.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(target, '.github/workflows/exo-suit.yml'))).toBe(true);
    for (const host of ['.agents/skills', '.opencode/skills', '.grok/plugins/0xray/skills', '.hermes/plugins/xray-hermes/skills', '.openclaw/skills', '.claude/skills']) {
      expect(get(target, host + '/0xray-exo-merkle-discipline/SKILL.md')).toBe(get(repo, 'grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md'));
      expect(get(target, host + '/forge-getting-started/SKILL.md')).toBe(get(repo, 'teleport/onboarding/forge-getting-started/SKILL.md'));
    }
    const lock = JSON.parse(get(target, '.xray/upskill-lock.json'));
    expect(lock.components['discipline:0xray-exo-merkle-discipline'].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(lock.components.suit.version).toBe('5');
    expect(get(target, 'disciplines/0xray-exo-merkle-discipline/discipline.json')).toBe(get(repo, 'disciplines/0xray-exo-merkle-discipline/discipline.json'));
    expect(get(repo, 'src/cli/index.ts')).toContain('registerUpskill(program, packageRoot)');
  }, 60000);

  it('Day-N diffs, backs up before migration, and preserves keys, state and governance', async () => {
    const u = load();
    const src = sourceCopy();
    const target = path.join(tmp, 'project');
    await u.upskill({ source: src, dir: target, env: env() });

    const protectedFiles: Record<string, string> = {
      'seat-keys/forge.key': randomBytes(32).toString('hex'),
      'house/forge.key': randomBytes(32).toString('hex'),
      '.xray/state/STATION.md': 'station state\n',
      '.xray/state/NOTES.md': 'notes state\n',
      'house/STATION.md': 'house station\n',
      'house/NOTES.md': 'house notes\n',
      '.xray/state/witness-1-abc.json': '{"receipt":"keep"}\n',
      'house/WAVEBOARD.md': 'local board\n',
    };
    for (const [f, v] of Object.entries(protectedFiles)) put(target, f, v);
    const governance = { enabled: false, request_timeout_ms: 1234, custom: { keep: true } };
    const features = JSON.stringify({ inference_governance: governance, cache_settings: { enabled: false } }, null, 2);
    put(target, '.xray/features.json', features);
    put(target, '.xray/config.json', JSON.stringify({
      token_management: { max_tokens: 321 },
      cache_settings: { enabled: true, ttl: 9 },
      inference_governance: { enabled: true },
    }));

    const marker = path.join(tmp, 'postinstall-ran');
    put(src, 'grok-bot/templates/house/CADENCE.md', get(src, 'grok-bot/templates/house/CADENCE.md') + '\nUpdated cadence.\n');
    put(src, 'grok-bot/skills/station/SKILL.md', get(src, 'grok-bot/skills/station/SKILL.md') + '\nUpdated station skill.\n');
    put(src, 'grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md', get(src, 'grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md') + '\nUpdated discipline.\n');
    put(src, 'grok-bot/skills/station/package.json', JSON.stringify({ scripts: { postinstall: 'touch ' + marker } }));
    u.writePins(src);
    put(target, 'house/ROLE-MAP.md', 'local role map\n');

    const dry = await u.upskill({ source: src, dir: target, dryRun: true, env: env() });
    expect(dry.mode).toBe('upgrade');
    expect(dry.diff).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'house/CADENCE.md', action: 'update' }),
      expect.objectContaining({ path: '.agents/skills/station/SKILL.md', action: 'update' }),
      expect.objectContaining({ path: 'house/exo/disciplines/0xray-exo-merkle-discipline/SKILL.md', action: 'update' }),
      expect.objectContaining({ path: 'house/ROLE-MAP.md', action: 'conflict' }),
    ]));
    expect(get(target, '.xray/features.json')).toBe(features);

    const result = await u.upskill({ source: src, dir: target, env: env() });
    expect(result.ok).toBe(true);
    expect(get(target, 'house/CADENCE.md')).toContain('Updated cadence.');
    expect(get(target, 'house/ROLE-MAP.md')).toBe('local role map\n');
    const migrated = JSON.parse(get(target, '.xray/features.json'));
    expect(migrated.inference_governance).toEqual(governance);
    expect(migrated.token_management).toEqual({ max_tokens: 321 });
    expect(migrated.cache_settings).toEqual({ enabled: false, ttl: 9 });
    expect(get(path.join(target, result.backup), 'files/.xray/features.json')).toBe(features);
    expect(get(path.join(target, result.backup), 'files/house/CADENCE.md')).not.toContain('Updated cadence.');
    for (const [f, v] of Object.entries(protectedFiles)) expect(get(target, f)).toBe(v);
    expect(fs.existsSync(marker)).toBe(false);
    expect(result.warnings.join('\n')).toContain('ignored lifecycle hooks');
  }, 60000);

  it('rejects traversal, escaping symlinks and unpinned template changes before writing', async () => {
    const u = load();
    const src = sourceCopy();
    const target = path.join(tmp, 'project');
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(target);
    fs.mkdirSync(outside);

    for (const bad of ['../outside/x', '/tmp/x', 'a/../../x', 'a\\..\\x']) expect(() => u.safeRel(bad)).toThrow(/unsafe path/);
    await expect(u.upskill({ source: src, dir: target + '/../outside', env: env() })).rejects.toThrow(/unsafe target/);

    fs.symlinkSync(outside, path.join(target, 'house'));
    await expect(u.upskill({ source: src, dir: target, env: env() })).rejects.toThrow(/escaping.*symlink/);
    expect(fs.readdirSync(outside)).toEqual([]);
    fs.unlinkSync(path.join(target, 'house'));

    const link = path.join(src, 'grok-bot/templates/house/escape.md');
    fs.symlinkSync(path.join(outside, 'missing'), link);
    await expect(u.upskill({ source: src, dir: target, env: env() })).rejects.toThrow(/symlink/);
    fs.unlinkSync(link);

    put(src, 'grok-bot/templates/house/CADENCE.md', 'unapproved change\n');
    await expect(u.upskill({ source: src, dir: target, env: env() })).rejects.toThrow(/digest mismatch/);
    fs.copyFileSync(path.join(repo, 'grok-bot/templates/house/CADENCE.md'), path.join(src, 'grok-bot/templates/house/CADENCE.md'));

    put(target, '.xray/upskill-lock.json', JSON.stringify({
      schema: '0xray-upskill-lock-v1', components: {}, files: { '../outside/x': '0'.repeat(64) },
    }));
    await expect(u.upskill({ source: src, dir: target, env: env() })).rejects.toThrow(/unsafe path/);
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(fs.existsSync(path.join(target, 'house'))).toBe(false);
  }, 60000);

  it('rolls back an upgrade when local verification fails', async () => {
    const u = load();
    const src = sourceCopy();
    const target = path.join(tmp, 'project');
    await u.upskill({ source: src, dir: target, env: env() });
    const tree = JSON.parse(get(target, 'house/exo/merkle/tree.json'));
    tree.components[0].choices[0].leaves[0].hash = '0000000000000000';
    put(target, 'house/exo/merkle/tree.json', JSON.stringify(tree));
    const before = get(target, 'house/CADENCE.md');
    put(src, 'grok-bot/templates/house/CADENCE.md', before + '\nnew version\n');
    u.writePins(src);
    await expect(u.upskill({ source: src, dir: target, env: env() })).rejects.toThrow(/verification failed/);
    expect(get(target, 'house/CADENCE.md')).toBe(before);
  }, 60000);

  it('checks Witness JWKS read-only without secrets and soft-warns when offline', async () => {
    const u = load();
    const requests: Array<{ method?: string; url?: string; headers: http.IncomingHttpHeaders }> = [];
    const server = http.createServer((req, res) => {
      requests.push({ method: req.method, url: req.url, headers: req.headers });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'public' }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    const endpoint = 'http://127.0.0.1:' + address.port;
    const e = env({ WITNESS_ENDPOINT: endpoint, DYNAMO_RECEIPT_KEY: 'server-only-test', VORTEX_SIGNING_KEY: 'server-only-test', MCP_WRITE_API_KEY: 'server-only-test' });
    try {
      expect(await u.witnessCheck({ inference_governance: { enabled: false } }, { env: e })).toEqual({ status: 'disabled' });
      expect(requests).toHaveLength(0);
      expect(await u.witnessCheck({ inference_governance: { enabled: true } }, { env: e })).toEqual({ status: 'ok', keys: 1 });
      expect(requests[0].method).toBe('GET');
      expect(requests[0].url).toBe('/.well-known/witness-keys.json');
      expect(requests[0].headers.authorization).toBeUndefined();
      expect(JSON.stringify(requests[0].headers)).not.toContain('server-only-test');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const offline = await u.witnessCheck({ inference_governance: { enabled: true } }, { env: e, timeoutMs: 1000 });
    expect(offline.status).toBe('warn');
  }, 30000);
});
