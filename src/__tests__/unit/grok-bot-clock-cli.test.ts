import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const bin = path.join(root, 'grok-bot', 'bin', 'grok-bot.js');
const libPath = path.join(root, 'grok-bot', 'lib', 'clock-cli.mjs');
const skillPath = path.join(root, 'grok-bot', 'skills', 'earpiece', 'SKILL.md');

type Run = { status: number | null; stdout: string; stderr: string };
type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };

const SOUND_KEY = 'seat-key-for-sound-test-only';
const FORGE_KEY = 'seat-key-for-forge-test-only';
const INGEST = 'ingest-secret-for-test-only';

const STATE = {
  bpm: 120,
  meter: '4/4',
  bar: 3,
  beat: 2,
  section: 'build',
  playing: true,
  tick: 10,
  positionMs: 5400,
  wave: 'W14',
  kick: true,
  drop: false,
  syncopation: { accents: [0, 0.5], offbeatRatio: 0.25, phase: 0.1 },
  hits: [],
};

let server: http.Server;
let base = '';
let seen: Seen[] = [];
let reply: { status: number; body: unknown; location?: string } = { status: 200, body: STATE };
let onGet: ((url: string, n: number) => unknown) | null = null;
let keysDir = '';
let getCount = 0;

beforeEach(async () => {
  seen = [];
  reply = { status: 200, body: STATE };
  onGet = null;
  getCount = 0;
  keysDir = mkdtempSync(path.join(tmpdir(), 'clock-cli-keys-'));
  writeFileSync(path.join(keysDir, 'sound.key'), SOUND_KEY + '\n');
  writeFileSync(path.join(keysDir, 'forge.key'), FORGE_KEY + '\n');
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      seen.push({ method: req.method || '', url: req.url || '', headers: req.headers, body });
      if (reply.location) {
        res.writeHead(reply.status, { location: reply.location });
        res.end();
        return;
      }
      let out = reply.body;
      if (req.method === 'GET' && onGet) {
        out = onGet(req.url || '', getCount);
        getCount += 1;
      }
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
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
    const child = spawn(process.execPath, [bin, 'clock', ...args], { env: childEnv });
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
  for (const secret of [SOUND_KEY, FORGE_KEY, INGEST]) {
    expect(out.stdout).not.toContain(secret);
    expect(out.stderr).not.toContain(secret);
  }
}

const PUSH = ['push', '--bpm', '120', '--meter', '4/4', '--bar', '3', '--beat', '2', '--section', 'build'];

describe('grok-bot clock thin client (xray#607)', () => {
  it('uses only Node built-ins and sets redirect manual', () => {
    const src = readFileSync(libPath, 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) expect(spec.startsWith('node:')).toBe(true);
    expect(src).toContain("redirect: 'manual'");
  });

  it('ships the earpiece skill with no mcp frontmatter and packs it', () => {
    expect(existsSync(skillPath)).toBe(true);
    const skill = readFileSync(skillPath, 'utf8');
    expect(skill).toMatch(/^---\nname: earpiece\n/);
    expect(skill).not.toMatch(/^mcp:/m);
    expect(skill).toContain('grok-bot clock push');
    expect(skill).toContain('grok-bot clock watch');
    const pkg = JSON.parse(readFileSync(path.join(root, 'grok-bot', 'package.json'), 'utf8'));
    expect(pkg.files).toContain('skills/earpiece');
  });

  it.each([['--help'], ['status', '--help'], ['push', '-h'], ['watch', '--help']])(
    'help %j exits 0 with usage on stdout',
    async (...args: string[]) => {
      const out = await run(args);
      expect(out.status).toBe(0);
      expect(out.stdout).toMatch(/^usage: grok-bot clock/);
      expect(out.stderr).toBe('');
      expect(seen).toHaveLength(0);
    },
  );

  it('status prints one line from GET /clock with no auth by default', async () => {
    const out = await run(['status'], { LIVE_URL: base + '/' });
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('GET');
    expect(seen[0].url).toBe('/clock');
    expect(seen[0].headers.authorization).toBeUndefined();
    expect(out.stdout.trim().split('\n')).toHaveLength(1);
    for (const part of ['wave W14', 'bpm 120', 'meter 4/4', 'bar:beat 3:2', 'section build', 'playing yes', 'one-shots kick', 'accents [0,0.5]']) {
      expect(out.stdout).toContain(part);
    }
  });

  it('status --since-tick sends ?sinceTick and --json prints the board JSON', async () => {
    const out = await run(['status', '--since-tick', '7', '--json', '--url', base]);
    expect(out.status).toBe(0);
    expect(seen[0].url).toBe('/clock?sinceTick=7');
    expect(JSON.parse(out.stdout)).toEqual(STATE);
  });

  it('status --seat sends that seat key when the board gates reads', async () => {
    const out = await run(['status', '--seat', 'forge', '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(0);
    expect(seen[0].headers.authorization).toBe('Bearer ' + FORGE_KEY);
    noLeak(out);
  });

  it('status and push read the beat nested under state', async () => {
    const beat = { ...STATE, hits: undefined };
    delete beat.hits;
    reply = {
      status: 200,
      body: { ok: true, state: beat, ring: [beat], wave: 'W14', updatedAt: '2026-12-28T00:00:00.000Z' },
    };
    const status = await run(['status', '--url', base]);
    expect(status.status).toBe(0);
    expect(status.stdout).toContain('bpm 120');
    expect(status.stdout).toContain('bar:beat 3:2');
    expect(status.stdout).toContain('playing yes');
    const pushed = await run([...PUSH, '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(pushed.status).toBe(0);
    expect(JSON.parse(seen[1].body).playing).toBe(true);
    expect(pushed.stdout).toContain('bpm 120');
  });

  it('watch follows ring ticks inside the board envelope', async () => {
    const beat = { bpm: 120, meter: '4/4', bar: 4, beat: 1, section: 'drop', playing: true, tick: 8, wave: 'W15', kick: false, drop: true };
    onGet = () => ({ ok: true, state: beat, ring: [beat], wave: 'W15', updatedAt: beat });
    const out = await run(['watch', '--count', '2', '--interval-ms', '50', '--url', base]);
    expect(out.status).toBe(0);
    expect(seen.map((s) => s.url)).toEqual(['/clock', '/clock?sinceTick=8']);
    expect(out.stdout).toContain('bar:beat 4:1');
    expect(out.stdout).toContain('section drop');
  });

  it('push sends the beat state with the sound seat key by default', async () => {
    const out = await run(
      [...PUSH, '--playing', 'true', '--kick', '--position-ms', '5400', '--wave', 'W14', '--syncopation', '{"accents":[0,0.5],"offbeatRatio":0.25,"phase":0.1}', '--url', base],
      { SEAT_KEYS_DIR: keysDir },
    );
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('POST');
    expect(seen[0].url).toBe('/clock');
    expect(seen[0].headers.authorization).toBe('Bearer ' + SOUND_KEY);
    expect(seen[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(seen[0].body)).toEqual({
      bpm: 120,
      meter: '4/4',
      bar: 3,
      beat: 2,
      section: 'build',
      playing: true,
      kick: true,
      positionMs: 5400,
      wave: 'W14',
      syncopation: { accents: [0, 0.5], offbeatRatio: 0.25, phase: 0.1 },
    });
    noLeak(out);
  });

  it('push --seat uses that seat key and --ingest sends X-Live-Ingest', async () => {
    const seat = await run([...PUSH, '--seat', 'forge', '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(seat.status).toBe(0);
    expect(seen[0].headers.authorization).toBe('Bearer ' + FORGE_KEY);
    const ingest = await run([...PUSH, '--ingest', '--json', '--url', base], { SEAT_KEYS_DIR: keysDir, INGEST_SECRET: INGEST });
    expect(ingest.status).toBe(0);
    expect(seen[1].headers['x-live-ingest']).toBe(INGEST);
    expect(seen[1].headers.authorization).toBeUndefined();
    noLeak(seat);
    noLeak(ingest);
  });

  it('push fails closed without a key and sends nothing', async () => {
    const out = await run([...PUSH, '--url', base], { SEAT_KEYS_DIR: keysDir + '/none' });
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('no auth');
    expect(seen).toHaveLength(0);
  });

  it('push refuses a body over 4 KiB before sending', async () => {
    const big = JSON.stringify({ accents: [0.5], phase: 0, note: 'x'.repeat(5000) });
    const out = await run([...PUSH, '--syncopation', big, '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('over 4096 bytes');
    expect(seen).toHaveLength(0);
    noLeak(out);
  });

  it.each([
    [['push', '--bpm', '120', '--meter', '4/4', '--bar', '1', '--beat', '1'], 'push needs --section'],
    [[...PUSH.slice(0, -1), 'chorus'], '--section must be one of'],
    [[...PUSH.slice(0, 2), 'fast', ...PUSH.slice(3)], '--bpm must be a number'],
    [[...PUSH, '--playing', 'maybe'], '--playing must be true or false'],
    [['push', '--bpm', '10', '--meter', '4/4', '--bar', '3', '--beat', '2', '--section', 'build'], '--bpm must be at least 20'],
    [['push', '--bpm', '301', '--meter', '4/4', '--bar', '3', '--beat', '2', '--section', 'build'], '--bpm must be at most 300'],
    [['push', '--bpm', '120', '--meter', '4/4', '--bar', '0', '--beat', '2', '--section', 'build'], '--bar must be at least 1'],
    [['push', '--bpm', '120', '--meter', '4/4', '--bar', '3', '--beat', '5', '--section', 'build'], '--beat must be 1..4'],
    [[...PUSH, '--syncopation', '{"accents":[1.5]}'], 'accents[0] must be a number in 0..1'],
    [[...PUSH, '--syncopation', '{"accents":[0.5],"offbeatRatio":0.2}'], '--syncopation needs phase'],
    [[...PUSH, '--syncopation', '{"accents":[0.5],"offbeatRatio":0.2,"phase":1.2}'], 'phase must be a number in 0..1'],
    [[...PUSH, '--syncopation', JSON.stringify({ accents: new Array(17).fill(0.5) })], 'at most 16'],
    [[...PUSH, '--syncopation', '{"subdivision":4}'], 'unknown field subdivision'],
    [[...PUSH, '--seat', '../sound'], '--seat must be a seat name'],
    [['status', '--bogus'], 'unknown option --bogus'],
    [['dance'], 'unknown command dance'],
    [['status', '--kick'], '--kick is not an option for status'],
  ])('rejects bad input %j before any request', async (args, message) => {
    const out = await run([...(args as string[]), '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(2);
    expect(out.stderr).toContain(message as string);
    expect(seen).toHaveLength(0);
  });

  it.each([
    [400, 'invalid clock payload'],
    [401, 'unauthorized'],
    [403, 'clock writes are sound or owner only'],
    [413, 'clock payload too large'],
  ])('surfaces HTTP %i on stderr without leaking the key', async (status, error) => {
    reply = { status: status as number, body: { error } };
    const out = await run([...PUSH, '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(out.stderr).toContain('board answered ' + status + ': ' + error);
    noLeak(out);
  });

  it('does not follow a redirect, so the key never reaches another host', async () => {
    reply = { status: 302, body: null, location: base + '/elsewhere' };
    const out = await run([...PUSH, '--url', base], { SEAT_KEYS_DIR: keysDir });
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('redirect (not followed)');
    expect(seen).toHaveLength(1);
    noLeak(out);
  });

  it('watch --count 2 polls twice and asks for hits newer than the last tick', async () => {
    onGet = (_url, n) =>
      n === 0
        ? { ...STATE, tick: 10, bar: 3, beat: 2 }
        : { ...STATE, tick: 12, bar: 3, beat: 4, kick: false, hits: [{ tick: 11, bar: 3, beat: 3, kick: false }, { tick: 12, bar: 3, beat: 4, kick: false }] };
    const log = path.join(keysDir, 'watch.log');
    const out = await run(['watch', '--count', '2', '--interval-ms', '50', '--log', log, '--url', base]);
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(seen.map((s) => s.url)).toEqual(['/clock', '/clock?sinceTick=10']);
    const lines = out.stdout.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('bar:beat 3:2');
    expect(lines[1]).toContain('bar:beat 3:3');
    expect(lines[2]).toContain('bar:beat 3:4');
    expect(readFileSync(log, 'utf8')).toBe(out.stdout);
  });

  it('watch --once polls once, honors --since-tick, and stays quiet when nothing changes', async () => {
    const once = await run(['watch', '--once', '--since-tick', '4', '--json', '--url', base]);
    expect(once.status).toBe(0);
    expect(seen.map((s) => s.url)).toEqual(['/clock?sinceTick=4']);
    expect(JSON.parse(once.stdout.trim())).toMatchObject({ tick: 10, bar: 3 });
    const quiet = await run(['watch', '--count', '3', '--interval-ms', '50', '--url', base]);
    expect(quiet.status).toBe(0);
    expect(quiet.stdout.trim().split('\n')).toHaveLength(1);
  });

  it('watch stops cleanly on SIGINT', async () => {
    const childEnv: NodeJS.ProcessEnv = { ...process.env };
    delete childEnv.SEAT_KEYS_DIR;
    const child = spawn(process.execPath, [bin, 'clock', 'watch', '--interval-ms', '50', '--url', base], { env: childEnv });
    let stdout = '';
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    child.kill('SIGINT');
    const status = await new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
    expect(status).toBe(0);
    expect(stdout).toContain('bar:beat 3:2');
    expect(seen.length).toBeGreaterThanOrEqual(2);
  });
});
