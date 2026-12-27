import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const bin = path.join(root, 'grok-bot', 'bin', 'grok-bot.js');
const libPath = path.join(root, 'grok-bot', 'lib', 'pulsar-cli.mjs');

type Run = { status: number | null; stdout: string; stderr: string };
type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };

const SEAT_KEY = 'seat-key-for-critic-test-only';
const INGEST = 'ingest-secret-for-test-only';

const VIEW = {
  mark: '\u{1F52B}',
  holder: { seat: 'voice', wave: 'W2', claimedAt: '2026-12-26T23:00:00.000Z', mark: '\u{1F52B}' },
  active: true,
  wave: 'W2',
  awaitingConfer: false,
  order: [
    { seat: 'voice', score: 2, lastHeldAt: 1, locked: false },
    { seat: 'forge', score: 1, lastHeldAt: null, locked: false },
  ],
  next: 'voice',
  table: {},
  lockouts: [
    { seat: 'lookout', lockedUntilMs: 1, lockedUntil: '2026-12-28T15:00:00.000Z', lockedUntilWave: 'W2', failStreak: 3, score: 0 },
  ],
  lastConfer: null,
  receipts: [],
};

let server: http.Server;
let base = '';
let seen: Seen[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: VIEW };
let keysDir = '';

beforeEach(async () => {
  seen = [];
  reply = { status: 200, body: VIEW };
  keysDir = mkdtempSync(path.join(tmpdir(), 'pulsar-cli-keys-'));
  writeFileSync(path.join(keysDir, 'critic.key'), SEAT_KEY + '\n');
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      seen.push({ method: req.method || '', url: req.url || '', headers: req.headers, body });
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function run(args: string[], env: Record<string, string | undefined> = {}): Promise<Run> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.LIVE_URL;
  delete childEnv.SEAT_KEYS_DIR;
  delete childEnv.INGEST_SECRET;
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete childEnv[k];
    else childEnv[k] = v;
  }
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, 'pulsar', ...args], { env: childEnv });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function noLeak(out: Run) {
  expect(out.stdout).not.toContain(SEAT_KEY);
  expect(out.stderr).not.toContain(SEAT_KEY);
  expect(out.stdout).not.toContain(INGEST);
  expect(out.stderr).not.toContain(INGEST);
}

describe('grok-bot pulsar thin client (#1540)', () => {
  it('uses only Node built-ins and keeps no local score table', () => {
    const src = readFileSync(libPath, 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) expect(spec.startsWith('node:')).toBe(true);
    expect(src).not.toMatch(/writeFileSync|pulsar\.json/);
  });

  it.each([['--help'], ['-h'], ['status', '--help'], ['pass', '-h'], ['confer', '--help'], ['hammer', '-h']])(
    'help %j exits 0 with usage on stdout and empty stderr',
    async (...args: string[]) => {
      const out = await run(args);
      expect(out.status).toBe(0);
      expect(out.stdout).toMatch(/^usage: grok-bot pulsar/);
      expect(out.stderr).toBe('');
      expect(seen).toHaveLength(0);
    },
  );

  it('status prints a plain summary from GET /pulsar with no auth', async () => {
    const out = await run(['status'], { LIVE_URL: base + '/' });
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('GET');
    expect(seen[0].url).toBe('/pulsar');
    expect(seen[0].headers.authorization).toBeUndefined();
    expect(seen[0].headers['x-live-ingest']).toBeUndefined();
    expect(out.stdout).toContain('holder: voice (wave W2)');
    expect(out.stdout).toContain('wave: W2');
    expect(out.stdout).toContain('hold: active');
    expect(out.stdout).toContain('eligible: voice (2), forge (1)');
    expect(out.stdout).toContain('lockouts: lookout until 2026-12-28T15:00:00.000Z (wave W2)');
  });

  it('status --json prints the board JSON verbatim with empty stderr', async () => {
    const out = await run(['status', '--json', '--url', base]);
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(JSON.parse(out.stdout)).toEqual(VIEW);
  });

  it('status reports an inactive hold awaiting confer', async () => {
    reply = { status: 200, body: { ...VIEW, active: false, awaitingConfer: true, wave: 'W3', holder: null, lockouts: [] } };
    const out = await run(['status', '--url', base]);
    expect(out.stdout).toContain('holder: nobody');
    expect(out.stdout).toContain('hold: no holder');
    expect(out.stdout).toContain('lockouts: none');
  });

  it('pass sends { seat } with the seat key as Authorization: Bearer', async () => {
    const out = await run(['pass', '--seat', 'Forge', '--wave', 'W3', '--as', 'critic', '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('POST');
    expect(seen[0].url).toBe('/pulsar/pass');
    expect(JSON.parse(seen[0].body)).toEqual({ seat: 'forge' });
    expect(seen[0].headers.authorization).toBe('Bearer ' + SEAT_KEY);
    expect(seen[0].headers['x-live-ingest']).toBeUndefined();
    expect(seen[0].headers['content-type']).toBe('application/json');
    noLeak(out);
  });

  it('pass --ingest sends X-Live-Ingest even when a seat key exists', async () => {
    const out = await run(['pass', '--seat', 'voice', '--as', 'critic', '--ingest', '--json', '--url', base], {
      SEAT_KEYS_DIR: keysDir,
      INGEST_SECRET: INGEST,
    });
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen[0].headers['x-live-ingest']).toBe(INGEST);
    expect(seen[0].headers.authorization).toBeUndefined();
    expect(JSON.parse(seen[0].body)).toEqual({ seat: 'voice' });
    expect(JSON.parse(out.stdout)).toEqual(VIEW);
    noLeak(out);
  });

  it('falls back to X-Live-Ingest when no seat key is found', async () => {
    const out = await run(['hammer', '--action', 'exclude', '--seat', 'forge', '--reason', 'off wave', '--as', 'nobody', '--url', base], {
      SEAT_KEYS_DIR: keysDir,
      INGEST_SECRET: INGEST,
    });
    expect(out.status).toBe(0);
    expect(seen[0].url).toBe('/pulsar/hammer');
    expect(seen[0].headers['x-live-ingest']).toBe(INGEST);
    expect(JSON.parse(seen[0].body)).toEqual({ action: 'exclude', seat: 'forge' });
    noLeak(out);
  });

  it('confer sends { verdict } with the review seat key', async () => {
    const out = await run(['confer', '--verdict', 'UNREVIEWED', '--note', 'no review yet', '--as', 'critic'], {
      LIVE_URL: base,
      SEAT_KEYS_DIR: keysDir,
    });
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen[0].method).toBe('POST');
    expect(seen[0].url).toBe('/pulsar/confer');
    expect(JSON.parse(seen[0].body)).toEqual({ verdict: 'unreviewed' });
    expect(seen[0].headers.authorization).toBe('Bearer ' + SEAT_KEY);
    noLeak(out);
  });

  it('hammer admit sends { action, seat }', async () => {
    const out = await run(['hammer', '--action', 'admit', '--seat', 'voice', '--as', 'critic', '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(0);
    expect(JSON.parse(seen[0].body)).toEqual({ action: 'admit', seat: 'voice' });
  });

  it.each([
    [409, 'pulsar is held', ['pass', '--seat', 'forge']],
    [403, 'confer is the review seat only', ['confer', '--verdict', 'yes']],
    [400, 'action must be admit or exclude', ['hammer', '--action', 'admit', '--seat', 'forge']],
    [401, 'unauthorized', ['pass', '--seat', 'forge']],
  ])('surfaces HTTP %i board error on stderr and exits non-zero', async (status, error, args) => {
    reply = { status: status as number, body: { error } };
    const out = await run([...(args as string[]), '--as', 'critic', '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).not.toBe(0);
    expect(out.stdout).toBe('');
    expect(out.stderr).toContain('board answered ' + status + ': ' + error);
    noLeak(out);
  });

  it('fails closed when no board URL is set', async () => {
    const out = await run(['status']);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('LIVE_URL');
    expect(seen).toHaveLength(0);
  });

  it('fails closed when POST auth is missing', async () => {
    const missing = await run(['pass', '--seat', 'forge', '--as', 'critic', '--url', base], { SEAT_KEYS_DIR: keysDir + '/none' });
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('no auth');
    const noSeat = await run(['confer', '--verdict', 'no', '--url', base]);
    expect(noSeat.status).toBe(2);
    expect(noSeat.stderr).toContain('no auth');
    const ingestMissing = await run(['pass', '--seat', 'forge', '--ingest', '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(ingestMissing.status).toBe(2);
    expect(ingestMissing.stderr).toContain('INGEST_SECRET');
    expect(seen).toHaveLength(0);
  });

  it.each([
    [['confer', '--verdict', 'maybe', '--as', 'critic'], 'verdict must be yes, no, or unreviewed'],
    [['hammer', '--action', 'drop', '--seat', 'forge', '--as', 'critic'], 'action must be admit or exclude'],
    [['pass', '--as', 'critic'], 'pass needs --seat'],
    [['status', '--bogus'], 'unknown option --bogus'],
    [['dance'], 'unknown command dance'],
    [['status', '--as', 'critic'], '--as is not an option for status'],
    [['pass', '--seat', '../critic', '--as', 'critic'], '--seat must be a seat name'],
  ])('rejects bad input %j before any request', async (args, message) => {
    const out = await run([...(args as string[]), '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(2);
    expect(out.stderr).toContain(message as string);
    expect(seen).toHaveLength(0);
  });
});
