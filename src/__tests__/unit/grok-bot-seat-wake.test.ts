import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requireCjs = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const kit = path.join(root, 'grok-bot');
const { CANONICAL_SEATS, runSeatWakeCli } = requireCjs(path.join(kit, 'lib', 'seat-wake.cjs')) as {
  CANONICAL_SEATS: readonly string[];
  runSeatWakeCli: (
    argv: string[],
    io?: {
      stdout?: { write: (chunk: string) => void };
      stderr?: { write: (chunk: string) => void };
      env?: Record<string, string | undefined>;
      kitRoot?: string;
    },
  ) => number;
};

const BOARD = 'https://board.example';
const SECRET = 'seat-key-value-not-for-print';

function capture(argv: string[], env: Record<string, string | undefined> = {}): { code: number; out: string; err: string } {
  let out = '';
  let err = '';
  const code = runSeatWakeCli(argv, {
    stdout: { write: (chunk: string) => { out += chunk; } },
    stderr: { write: (chunk: string) => { err += chunk; } },
    env,
    kitRoot: kit,
  });
  return { code, out, err };
}

function templateRoutine(seat: string): string {
  const text = readFileSync(path.join(kit, 'templates', 'house', 'fleet', 'WAKE-ROUTINE.md'), 'utf8');
  const match = text.match(/```bash\n([\s\S]*?)\n```/);
  if (!match) throw new Error('template bash block missing');
  return match[1].replaceAll('<seat>', seat);
}

describe('grok-bot seat-wake', () => {
  it('prints the template routine for each canonical seat', () => {
    expect([...CANONICAL_SEATS]).toEqual(['forge', 'critic', 'blinky', 'nibbler', 'herald', 'arch1']);
    for (const seat of CANONICAL_SEATS) {
      const { code, out, err } = capture([seat, '--board', BOARD]);
      expect(err, seat).toBe('');
      expect(code, seat).toBe(0);
      expect(out, seat).toContain(templateRoutine(seat));
      expect(out, seat).not.toContain('<seat>');
      expect(out, seat).toContain(`seat: ${seat}`);
      expect(out, seat).toContain(`board: ${BOARD}`);
      expect(out, seat).toContain(`export LIVE_URL='${BOARD}'`);
      expect(out, seat).toContain(`key_env: WAKE_KEY_${seat.toUpperCase()}`);
      expect(out, seat).toContain(`seat_key: $SEAT_KEYS_DIR/${seat}.key`);
      expect(out, seat).toContain(`"key_env":"WAKE_KEY_${seat.toUpperCase()}"`);
      expect(out, seat).toContain('"<webhook url>"');
      expect(out, seat).toContain(`GET ${BOARD}/healthz`);
      expect(out, seat).toContain(`wakes.${seat} is ok, fail, no_key, or idle`);
      expect(out, seat).not.toContain(SECRET);
    }
  });

  it('takes the board from --board, else BOARD, else LIVE_URL', () => {
    const fromFlag = capture(['forge', '--board', 'https://flag.example'], {
      BOARD: 'https://board-env.example',
      LIVE_URL: 'https://live.example',
    });
    expect(fromFlag.code).toBe(0);
    expect(fromFlag.out).toContain('board: https://flag.example');
    expect(fromFlag.out).not.toContain('https://board-env.example');
    expect(fromFlag.out).not.toContain('https://live.example');

    const fromBoard = capture(['Critic'], { BOARD: 'https://board-env.example/', LIVE_URL: 'https://live.example' });
    expect(fromBoard.code).toBe(0);
    expect(fromBoard.out).toContain('seat: critic');
    expect(fromBoard.out).toContain('board: https://board-env.example');
    expect(fromBoard.out).toContain('WAKE_KEY_CRITIC');

    const fromLive = capture(['blinky'], { BOARD: '   ', LIVE_URL: 'https://live.example/board/' });
    expect(fromLive.code).toBe(0);
    expect(fromLive.out).toContain('board: https://live.example/board');
    expect(fromLive.out).toContain('GET https://live.example/board/healthz');
  });

  it('fails closed on a non-canonical seat or a missing board', () => {
    for (const seat of ['mill', 'sound', 'magnet', 'near', 'builder', 'coord', 'Forge-extra']) {
      const { code, out, err } = capture([seat, '--board', BOARD]);
      expect(code, seat).toBe(2);
      expect(out, seat).toBe('');
      expect(err, seat).toContain('is not a canonical seat');
      expect(err, seat).toContain('forge, critic, blinky, nibbler, herald, arch1');
    }
    const missingSeat = capture(['--board', BOARD]);
    expect(missingSeat.code).toBe(2);
    expect(missingSeat.err).toContain('seat id is required');
    const missingBoard = capture(['herald'], {});
    expect(missingBoard.code).toBe(2);
    expect(missingBoard.out).toBe('');
    expect(missingBoard.err).toContain('set the board URL with --board, BOARD, or LIVE_URL');
  });

  it('refuses a board URL that carries a user, query, or fragment and does not echo it', () => {
    const cases = [
      `https://user:${SECRET}@board.example`,
      `https://board.example/hook?token=${SECRET}`,
      `https://board.example/hook#${SECRET}`,
      'ftp://board.example',
    ];
    for (const raw of cases) {
      const { code, out, err } = capture(['nibbler', '--board', raw]);
      expect(code, raw).toBe(2);
      expect(out, raw).toBe('');
      expect(err, raw).toContain('board URL must be an http(s) origin with no user, query, or fragment');
      expect(err, raw).not.toContain(SECRET);
    }
  });

  it('does not print a seat key or the key directory', () => {
    const keysDir = '/tmp/seat-keys-dir-should-stay-out';
    const { code, out, err } = capture(['arch1', '--board', BOARD], {
      WAKE_KEY_ARCH1: SECRET,
      SEAT_KEYS_DIR: keysDir,
      LIVE_TOKEN: SECRET,
    });
    expect(code).toBe(0);
    expect(err).toBe('');
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain(keysDir);
    expect(out).toContain('WAKE_KEY_ARCH1');
    expect(out).toContain('$SEAT_KEYS_DIR/arch1.key');
  });

  it('writes the same text with --out', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'seat-wake-'));
    const file = path.join(dir, 'forge.wake.txt');
    try {
      const { code, out } = capture(['forge', '--board', BOARD, '--out', file]);
      expect(code).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(out);
      expect(out).toContain("inbox forge");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('help exits 0 and the bin dispatches the command', () => {
    const help = capture(['--help']);
    expect(help.code).toBe(0);
    expect(help.out).toContain('usage: grok-bot seat-wake <seat>');
    const bin = path.join(kit, 'bin', 'grok-bot.js');
    const run = spawnSync(process.execPath, [bin, 'seat-wake', 'forge', '--board', BOARD], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('seat: forge');
    expect(run.stdout).toContain('GET https://board.example/healthz');
    expect(run.stdout).not.toContain(SECRET);
    const doctor = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' });
    expect(doctor.status).toBe(0);
    expect(doctor.stdout).toContain('seat-wake <seat>');
  });
});
