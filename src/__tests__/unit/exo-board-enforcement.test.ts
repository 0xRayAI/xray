import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { spawn } from 'node:child_process';

function runNode(args: string[], opts: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env: opts.env, cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (c) => out.push(Buffer.from(c)));
    child.stderr.on('data', (c) => err.push(Buffer.from(c)));
    child.on('error', reject);
    child.on('close', (code) => resolve({ status: code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
  });
}
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const EMIT_SCRIPT = path.join(ROOT, 'scripts', 'emit-board-beat.mjs');
const CHECK_SCRIPT = path.join(ROOT, 'scripts', 'check-board-and-reflection.mjs');
const DAG_SCRIPT = path.join(ROOT, 'scripts', 'check-layer-dag.mjs');

interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

async function startMockBoard(handler?: (req: RecordedRequest, res: ServerResponse) => void) {
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.from(c)));
    req.on('end', async () => {
      const rec: RecordedRequest = {
        method: req.method || 'GET',
        url: req.url || '/',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(rec);
      if (handler) {
        handler(rec, res);
        return;
      }
      if (rec.method === 'POST' && rec.url === '/activity') {
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function cleanEnv(extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    EXO_BOARD_NO_DEFAULT_KEYS: '1',
  };
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) env[k] = v;
  }
  return env;
}

describe('eXo PR 6 — Layer 1: emit-board-beat.mjs (Bifrost auth & schema alignment)', async () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(path.join(tmpdir(), 'exo-board-pr6-'));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('posts a valid Bifrost turn/tick beat to LIVE_URL/activity using SEAT_KEYS_DIR/<seat>.key', async () => {
    const board = await startMockBoard();
    try {
      const keysDir = path.join(workDir, 'keys');
      mkdirSync(keysDir, { recursive: true });
      const secretKey = 'test-seat-key-0123456789abcdef0123456789abcdef';
      writeFileSync(path.join(keysDir, 'forge.key'), secretKey + '\n', 'utf8');
      const receiptFile = path.join(workDir, 'beats.jsonl');

      const res = await runNode([
          EMIT_SCRIPT,
          '--gate', 'dag',
          '--status', 'pass',
          '--ref', '0xRayAI/xray#1475',
          '--seat', 'forge',
          '--receipt-file', receiptFile,
          '--json',
        ],
        {
          env: cleanEnv({ LIVE_URL: board.url, SEAT_KEYS_DIR: keysDir }),
        },
      );

      expect(res.status).toBe(0);
      expect(board.requests).toHaveLength(1);
      const req = board.requests[0];
      expect(req.method).toBe('POST');
      expect(req.url).toBe('/activity');
      expect(req.headers.authorization).toBe(`Bearer ${secretKey}`);
      expect(req.body.includes('\n')).toBe(false);
      expect(Buffer.byteLength(req.body, 'utf8')).toBeLessThanOrEqual(1024);

      const payload = JSON.parse(req.body);
      expect(payload.kind).toBe('turn');
      expect(payload.action).toBe('tick');
      expect(payload.t_ct).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
      expect(payload.tag).toBe('gate:dag:pass');
      expect(payload.tag.length).toBeLessThanOrEqual(40);
      // note is only accepted by server.mjs for kind === 'prompt'
      expect(payload.note).toBeUndefined();

      // Secret hygiene: key must never appear in stdout, stderr, or local receipt file
      expect(res.stdout).not.toContain(secretKey);
      expect(res.stderr).not.toContain(secretKey);
      const receiptRaw = readFileSync(receiptFile, 'utf8');
      expect(receiptRaw).not.toContain(secretKey);
      const receipt = JSON.parse(receiptRaw.trim());
      expect(receipt.posted).toBe(true);
      expect(receipt.httpStatus).toBe(202);
      expect(receipt.gate).toBe('dag');
      expect(receipt.status).toBe('pass');
      expect(receipt.ref).toBe('0xRayAI/xray#1475');
    } finally {
      await board.close();
    }
  });

  it('rejects GH_TOKEN / ghs_* tokens and ignores LIVE_BOARD_URL (Negative Test First)', async () => {
    const board = await startMockBoard();
    try {
      // 1. LIVE_BOARD_URL + GH_TOKEN (old broken Comment 5 env vars) must NOT post
      const resLegacy = await runNode([EMIT_SCRIPT, '--gate', 'merkle', '--status', 'pass', '--json'],
        {
          env: cleanEnv({
            LIVE_BOARD_URL: board.url,
            GH_TOKEN: 'ghs_fakeInstallationTokenShouldNeverBeUsed',
          }),
        },
      );
      expect(resLegacy.status).toBe(0);
      expect(board.requests).toHaveLength(0);
      const parsedLegacy = JSON.parse(resLegacy.stdout.trim());
      expect(parsedLegacy.skipped).toBe(true);

      // 2. Passing a ghs_* token in SEAT_KEY with --require-board must fail loudly without leaking it
      const fakeGhs = 'ghs_secretBuilderTokenNeverAllowedHere123';
      const resGhs = await runNode([EMIT_SCRIPT, '--gate', 'merkle', '--status', 'pass', '--require-board'],
        {
          env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: fakeGhs }),
        },
      );
      expect(resGhs.status).toBe(1);
      expect(board.requests).toHaveLength(0);
      expect(resGhs.stdout + resGhs.stderr).not.toContain(fakeGhs);
      expect(resGhs.stderr).toMatch(/ghs_/i);
    } finally {
      await board.close();
    }
  });

  it('gracefully skips offline/unconfigured runs (exit 0) and fails loudly under --require-board (exit 1)', async () => {
    const receiptFile = path.join(workDir, 'offline.jsonl');
    const resSoft = await runNode([EMIT_SCRIPT, '--gate', 'dist-boot', '--status', 'pass', '--receipt-file', receiptFile, '--json'],
      { env: cleanEnv() },
    );
    expect(resSoft.status).toBe(0);
    const softJson = JSON.parse(resSoft.stdout.trim());
    expect(softJson.skipped).toBe(true);
    const saved = JSON.parse(readFileSync(receiptFile, 'utf8').trim());
    expect(saved.posted).toBe(false);
    expect(saved.skipped).toBe(true);

    const resStrict = await runNode([EMIT_SCRIPT, '--gate', 'dist-boot', '--status', 'pass', '--require-board'],
      { env: cleanEnv() },
    );
    expect(resStrict.status).toBe(1);
    expect(resStrict.stderr).toMatch(/LIVE_URL|seat key/i);
  });

  it('handles non-2xx board responses cleanly without leaking SEAT_KEY', async () => {
    const board = await startMockBoard((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
    });
    try {
      const secret = 'super-secret-seat-key-do-not-print';
      const res = await runNode([EMIT_SCRIPT, '--gate', 'dag', '--status', 'fail', '--require-board'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: secret }) },
      );
      expect(res.status).toBe(1);
      expect(res.stdout + res.stderr).not.toContain(secret);
      expect(res.stderr).toMatch(/HTTP 401/);
    } finally {
      await board.close();
    }
  });

  it('sanitizes tag against server.mjs ACT_BANNED (body|text|message) and caps tag <= 40 chars', async () => {
    const board = await startMockBoard();
    try {
      const res = await runNode([
          EMIT_SCRIPT,
          '--gate', 'dag',
          '--status', 'pass',
          '--tag', 'body-text-message-very-long-tag-that-exceeds-forty-characters-by-far',
        ],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key-abc' }) },
      );
      expect(res.status).toBe(0);
      expect(board.requests).toHaveLength(1);
      const payload = JSON.parse(board.requests[0].body);
      expect(payload.tag.length).toBeLessThanOrEqual(40);
      expect(/body|text|message/i.test(payload.tag)).toBe(false);
    } finally {
      await board.close();
    }
  });

  it('auto-emits a board beat when check-layer-dag.mjs runs with LIVE_URL + SEAT_KEY', async () => {
    const board = await startMockBoard();
    try {
      const res = await runNode([DAG_SCRIPT], {
        cwd: ROOT,
        env: cleanEnv({
          LIVE_URL: board.url,
          SEAT_KEY: 'valid-seat-key-for-dag',
          EXO_BOARD_REF: '0xRayAI/xray#1475',
        }),
      });
      expect(res.status).toBe(0);
      expect(board.requests).toHaveLength(1);
      const payload = JSON.parse(board.requests[0].body);
      expect(payload.kind).toBe('turn');
      expect(payload.action).toBe('tick');
      expect(payload.tag).toBe('gate:dag:pass');
    } finally {
      await board.close();
    }
  });
});

describe('eXo PR 6 — Layers 2 & 4: check-board-and-reflection.mjs', async () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(path.join(tmpdir(), 'exo-reflect-pr6-'));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('fails (Red) on missing, failing, or stale receipts and passes (Green) on fresh passing receipts', async () => {
    const receiptFile = path.join(workDir, 'beats.jsonl');
    const now = Date.now();
    const staleIso = new Date(now - 48 * 3600 * 1000).toISOString();
    const freshIso = new Date(now - 60 * 1000).toISOString();

    // Red 1: missing receipt file -> exit 1 when --require-receipt is set
    const resMissing = await runNode([
        CHECK_SCRIPT,
        '--receipt-file', receiptFile,
        '--ref', '0xRayAI/xray#1475',
        '--require-receipt', 'dag',
        '--require-board',
      ],
      { env: cleanEnv() },
    );
    expect(resMissing.status).toBe(1);
    expect(resMissing.stderr).toMatch(/EXO_BOARD_REFLECTION_FAIL/);

    // Red 2: stale receipt -> exit 1
    writeFileSync(
      receiptFile,
      JSON.stringify({ t_ct: staleIso, gate: 'dag', status: 'pass', ref: '0xRayAI/xray#1475', seat: 'forge' }) + '\n',
      'utf8',
    );
    const resStale = await runNode([
        CHECK_SCRIPT,
        '--receipt-file', receiptFile,
        '--ref', '0xRayAI/xray#1475',
        '--require-receipt', 'dag',
        '--max-age-minutes', '60',
      ],
      { env: cleanEnv() },
    );
    expect(resStale.status).toBe(1);
    expect(resStale.stderr).toMatch(/stale/i);

    // Red 3: failing receipt -> exit 1
    writeFileSync(
      receiptFile,
      JSON.stringify({ t_ct: freshIso, gate: 'dag', status: 'fail', ref: '0xRayAI/xray#1475', seat: 'forge' }) + '\n',
      'utf8',
    );
    const resFail = await runNode([
        CHECK_SCRIPT,
        '--receipt-file', receiptFile,
        '--ref', '0xRayAI/xray#1475',
        '--require-receipt', 'dag',
      ],
      { env: cleanEnv() },
    );
    expect(resFail.status).toBe(1);

    // Green: fresh passing receipts for all required gates -> exit 0
    writeFileSync(
      receiptFile,
      [
        JSON.stringify({ t_ct: freshIso, gate: 'dag', status: 'pass', ref: '0xRayAI/xray#1475', seat: 'forge' }),
        JSON.stringify({ t_ct: freshIso, gate: 'merkle', status: 'pass', ref: '0xRayAI/xray#1475', seat: 'forge' }),
      ].join('\n') + '\n',
      'utf8',
    );
    const resGreen = await runNode([
        CHECK_SCRIPT,
        '--receipt-file', receiptFile,
        '--ref', '0xRayAI/xray#1475',
        '--require-receipt', 'dag',
        '--require-receipt', 'merkle',
        '--max-age-minutes', '60',
      ],
      { env: cleanEnv() },
    );
    expect(resGreen.status).toBe(0);
    expect(resGreen.stdout).toMatch(/EXO_BOARD_REFLECTION_PASS/);
  });

  it('queries GET LIVE_URL/cards?seat=all and enforces card beat presence', async () => {
    const nowIso = new Date().toISOString();
    const board = await startMockBoard((req, res) => {
      if (req.method === 'GET' && req.url.startsWith('/cards')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            seat: 'all',
            cards: [
              {
                id: '0xRayAI/xray#1475',
                beats: [{ t_ct: nowIso, gate: 'dag', status: 'pass', tag: 'gate:dag:pass' }],
              },
              {
                id: '0xRayAI/xray#9999',
                beats: [],
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    try {
      // Card with 0 beats fails
      const resZero = await runNode([CHECK_SCRIPT, '--ref', '0xRayAI/xray#9999', '--min-beats', '1', '--require-board'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) },
      );
      expect(resZero.status).toBe(1);

      // Card with 1 fresh passing beat passes
      const resOk = await runNode([
          CHECK_SCRIPT,
          '--ref', '0xRayAI/xray#1475',
          '--min-beats', '1',
          '--require-receipt', 'dag',
          '--require-board',
        ],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) },
      );
      expect(resOk.status).toBe(0);
    } finally {
      await board.close();
    }
  });

  it('enforces Negative-Test-First when --require-test-with-src is passed', async () => {
    const resNoTest = await runNode([CHECK_SCRIPT, '--require-test-with-src', '--changed-files', 'src/core/foo.ts,README.md'],
      { env: cleanEnv() },
    );
    expect(resNoTest.status).toBe(1);
    expect(resNoTest.stderr).toMatch(/Negative Test First/i);

    const resWithTest = await runNode([
        CHECK_SCRIPT,
        '--require-test-with-src',
        '--changed-files', 'src/core/foo.ts,src/__tests__/unit/foo.test.ts',
      ],
      { env: cleanEnv() },
    );
    expect(resWithTest.status).toBe(0);
  });

  it('enforces Layer 4 station turn exit gate (last_beat_t > turn_start)', async () => {
    const receiptFile = path.join(workDir, 'turn-beats.jsonl');
    const turnStart = new Date(Date.now() - 60_000).toISOString();
    const olderBeat = new Date(Date.now() - 120_000).toISOString();
    const newerBeat = new Date(Date.now() - 10_000).toISOString();

    writeFileSync(
      receiptFile,
      JSON.stringify({ t_ct: olderBeat, gate: 'dag', status: 'pass', seat: 'forge' }) + '\n',
      'utf8',
    );
    const resOld = await runNode([CHECK_SCRIPT, '--check-turn-beat', '--turn-start', turnStart, '--seat', 'forge', '--receipt-file', receiptFile],
      { env: cleanEnv() },
    );
    expect(resOld.status).toBe(1);
    expect(resOld.stderr).toMatch(/EXO_TURN_EXIT_GATE_FAIL/);

    writeFileSync(
      receiptFile,
      JSON.stringify({ t_ct: newerBeat, gate: 'dag', status: 'pass', seat: 'forge' }) + '\n',
      'utf8',
    );
    const resNew = await runNode([CHECK_SCRIPT, '--check-turn-beat', '--turn-start', turnStart, '--seat', 'forge', '--receipt-file', receiptFile],
      { env: cleanEnv() },
    );
    expect(resNew.status).toBe(0);
  });

  it('allows note only on kind=prompt and validates numeric CLI flags on check-board-and-reflection.mjs', async () => {
    const board = await startMockBoard();
    try {
      const resPrompt = await runNode(
        [
          EMIT_SCRIPT,
          '--kind', 'prompt',
          '--action', 'sent',
          '--from', 'forge',
          '--to', 'critic',
          '--note', 'PR 6 ready for strict review',
        ],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key-prompt' }) },
      );
      expect(resPrompt.status).toBe(0);
      expect(board.requests).toHaveLength(1);
      const p = JSON.parse(board.requests[0].body);
      expect(p.kind).toBe('prompt');
      expect(p.action).toBe('sent');
      expect(p.note).toBe('PR 6 ready for strict review');
    } finally {
      await board.close();
    }

    const resBadMin = await runNode([CHECK_SCRIPT, '--min-beats', 'NaN'], { env: cleanEnv() });
    expect(resBadMin.status).toBe(2);
    const resBadAge = await runNode([CHECK_SCRIPT, '--max-age-minutes', '-5'], { env: cleanEnv() });
    expect(resBadAge.status).toBe(2);
  });

  it('enforces ratchet burn-down via --check-burndown (passes on repo allowlist, fails on regression)', async () => {
    const resRepo = await runNode([CHECK_SCRIPT, '--check-burndown'], { cwd: ROOT, env: cleanEnv() });
    expect(resRepo.status).toBe(0);

    const badAllow = path.join(workDir, 'bad-allowlist.json');
    writeFileSync(
      badAllow,
      JSON.stringify({ upwardViolations: ['a->b', 'c->d'], cycles: [], highWater: { upwardViolations: 1, cycles: 0 } }),
      'utf8',
    );
    const resBad = await runNode([CHECK_SCRIPT, '--check-burndown', '--allowlist', badAllow], { env: cleanEnv() });
    expect(resBad.status).toBe(1);
    expect(resBad.stderr).toMatch(/Burn-down regression/);
  });
});

describe('eXo PR 6 - Critic Strict FAIL 6501437610 regressions (check-board-and-reflection.mjs)', () => {
  let workDir: string;
  beforeEach(() => { workDir = mkdtempSync(path.join(tmpdir(), 'exo-critic-pr6-')); });
  afterEach(() => { rmSync(workDir, { recursive: true, force: true }); });

  const writeJsonl = (file: string, rows: unknown[]) => writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  it('fix 1: free-text note/label and missing explicit pass status never satisfy --require-receipt dag', async () => {
    const f = path.join(workDir, 'r.jsonl');
    const now = new Date().toISOString();
    const base = ['--receipt-file', f, '--require-receipt', 'dag'];

    writeJsonl(f, [{ t_ct: now, kind: 'prompt', action: 'sent', note: 'dag failed badly' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(1);

    writeJsonl(f, [{ t_ct: now, label: 'forge turn tick dag' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(1);

    // gate named but no status and no structured pass tag -> not explicitly passing
    writeJsonl(f, [{ t_ct: now, gate: 'dag' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(1);

    // substring tag is not a receipt; failing structured tag is not passing
    writeJsonl(f, [{ t_ct: now, tag: 'not-dag-pass' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(1);
    writeJsonl(f, [{ t_ct: now, tag: 'gate:dag:fail' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(1);

    // explicit pass: status or exact emitter tag gate:<name>:pass
    writeJsonl(f, [{ t_ct: now, gate: 'dag', status: 'pass' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(0);
    writeJsonl(f, [{ t_ct: now, kind: 'turn', action: 'tick', tag: 'gate:dag:pass' }]);
    expect((await runNode([CHECK_SCRIPT, ...base], { env: cleanEnv() })).status).toBe(0);
  });

  it('fix 1b: emitter tag and checker agree on the exact gate:<name>:pass format', async () => {
    const board = await startMockBoard();
    try {
      const f = path.join(workDir, 'emitted.jsonl');
      const e = await runNode([EMIT_SCRIPT, '--gate', 'merkle', '--status', 'pass', '--receipt-file', f],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(e.status).toBe(0);
      expect(JSON.parse(board.requests[0].body).tag).toBe('gate:merkle:pass');
      const c = await runNode([CHECK_SCRIPT, '--receipt-file', f, '--require-receipt', 'merkle'], { env: cleanEnv() });
      expect(c.status).toBe(0);
    } finally { await board.close(); }
  });

  it('fix 2: receipts without ref / beats without seat do not satisfy --ref / --seat', async () => {
    const f = path.join(workDir, 'u.jsonl');
    const now = new Date().toISOString();
    const turnStart = new Date(Date.now() - 60_000).toISOString();

    // Critic live repro: unscoped receipt, --ref, --seat, turn check
    writeJsonl(f, [{ t_ct: now, gate: 'merkle', status: 'pass' }]);
    const repro = await runNode([CHECK_SCRIPT, '--receipt-file', f, '--ref', '0xRayAI/xray#9999', '--seat', 'critic',
      '--require-receipt', 'merkle', '--min-beats', '1', '--check-turn-beat', '--turn-start', turnStart], { env: cleanEnv() });
    expect(repro.status).toBe(1);

    // missing ref fails when --ref set; wrong ref fails; matching ref passes
    const noRef = await runNode([CHECK_SCRIPT, '--receipt-file', f, '--ref', '0xRayAI/xray#9999', '--require-receipt', 'merkle'], { env: cleanEnv() });
    expect(noRef.status).toBe(1);
    writeJsonl(f, [{ t_ct: now, gate: 'merkle', status: 'pass', ref: '0xRayAI/xray#1', seat: 'forge' }]);
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--ref', '0xRayAI/xray#9999', '--require-receipt', 'merkle'], { env: cleanEnv() })).status).toBe(1);
    writeJsonl(f, [{ t_ct: now, gate: 'merkle', status: 'pass', ref: '0xRayAI/xray#9999', seat: 'forge' }]);
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--ref', '0xRayAI/xray#9999', '--require-receipt', 'merkle'], { env: cleanEnv() })).status).toBe(0);

    // turn exit gate: beat missing seat, or another seat, fails when --seat / EXO_SEAT set; matching seat passes
    writeJsonl(f, [{ t_ct: now, gate: 'dag', status: 'pass' }]);
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--seat', 'forge', '--check-turn-beat', '--turn-start', turnStart], { env: cleanEnv() })).status).toBe(1);
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--check-turn-beat', '--turn-start', turnStart], { env: cleanEnv({ EXO_SEAT: 'forge' }) })).status).toBe(1);
    writeJsonl(f, [{ t_ct: now, gate: 'dag', status: 'pass', seat: 'critic' }]);
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--seat', 'forge', '--check-turn-beat', '--turn-start', turnStart], { env: cleanEnv() })).status).toBe(1);
    writeJsonl(f, [{ t_ct: now, gate: 'dag', status: 'pass', seat: 'forge' }]);
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--seat', 'forge', '--check-turn-beat', '--turn-start', turnStart], { env: cleanEnv() })).status).toBe(0);
  });

  it('fix 3: --check-turn-beat with LIVE_URL fetches the live board', async () => {
    const turnStart = new Date(Date.now() - 60_000).toISOString();
    const mk = (beats: unknown[]) => startMockBoard((req, res) => {
      if (req.method === 'GET' && req.url.startsWith('/cards')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ seat: 'all', cards: [{ key: '0xRayAI/xray#1475', beats }] }));
        return;
      }
      res.writeHead(404); res.end();
    });

    const empty = await mk([]);
    try {
      const r = await runNode([CHECK_SCRIPT, '--check-turn-beat', '--turn-start', turnStart, '--seat', 'forge', '--json'],
        { env: cleanEnv({ LIVE_URL: empty.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(empty.requests.filter((q) => q.method === 'GET' && q.url.startsWith('/cards')).length).toBe(1);
      expect(r.status).toBe(1);
      expect(JSON.parse(r.stdout).summary.turnExitGate).toBe('failed');
    } finally { await empty.close(); }

    const other = await mk([{ t_ct: new Date().toISOString(), seat: 'critic', kind: 'turn', action: 'tick', tag: 'gate:dag:pass' }]);
    try {
      const r = await runNode([CHECK_SCRIPT, '--check-turn-beat', '--turn-start', turnStart, '--seat', 'forge'],
        { env: cleanEnv({ LIVE_URL: other.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(other.requests.length).toBe(1);
      expect(r.status).toBe(1);
    } finally { await other.close(); }

    const mine = await mk([
      { t_ct: new Date(Date.now() - 120_000).toISOString(), seat: 'forge', kind: 'turn', action: 'start' },
      { t_ct: new Date().toISOString(), seat: 'forge', kind: 'turn', action: 'tick', tag: 'gate:dag:pass' },
    ]);
    try {
      const r = await runNode([CHECK_SCRIPT, '--check-turn-beat', '--turn-start', turnStart, '--seat', 'forge', '--json'],
        { env: cleanEnv({ LIVE_URL: mine.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(mine.requests.length).toBe(1);
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout).summary.turnExitGate).toBe('ok');
    } finally { await mine.close(); }
  });

  it('fix 4: summary.burndown reflects only burndown-specific failures', async () => {
    const f = path.join(workDir, 'none.jsonl');
    const r = await runNode([CHECK_SCRIPT, '--check-burndown', '--receipt-file', f, '--require-receipt', 'dag', '--json'],
      { cwd: ROOT, env: cleanEnv() });
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout);
    expect(out.summary.burndown).toMatch(/^ok /);

    const badAllow = path.join(workDir, 'bad.json');
    writeFileSync(badAllow, JSON.stringify({ upwardViolations: ['a->b', 'c->d'], cycles: [], highWater: { upwardViolations: 1, cycles: 0 } }), 'utf8');
    const r2 = await runNode([CHECK_SCRIPT, '--check-burndown', '--allowlist', badAllow, '--json'], { env: cleanEnv() });
    expect(r2.status).toBe(1);
    expect(JSON.parse(r2.stdout).summary.burndown).toBe('failed');
  });
});

describe('eXo PR 6 - Critic Strict FAIL 6501462882 regressions (live cardsView shape, sanitizer, seat paths)', () => {
  let workDir: string;
  beforeEach(() => { workDir = mkdtempSync(path.join(tmpdir(), 'exo-critic2-pr6-')); });
  afterEach(() => { rmSync(workDir, { recursive: true, force: true }); });

  const KIT = path.join(ROOT, 'grok-bot', 'templates', 'house', 'kits', 'tree-walker-kit', 'tools');

  // Real Bifrost GET /cards payload shape (house/live/app/server.mjs cardsView): numeric epoch-ms t,
  // what, card-level owner + last_beat_t; only nudge and activity beats carry a per-beat seat.
  const T_OPEN = Date.now() - 3_600_000;
  const T_NUDGE = Date.now() - 1_800_000;
  const liveCards = () => ({
    seat: 'all',
    cards: [
      {
        key: '0xrayai/xray#1466', kind: 'issue', repo: '0xRayAI/xray', number: 1466,
        title: 'feat(merkle/overlays-4-5)', url: 'https://github.com/0xRayAI/xray/issues/1466',
        owner: 'critic', packet: {}, stage: 'done', state: 'closed',
        beats: [
          { t: T_OPEN, what: 'opened', url: '', id: '0xRayAI/xray!1466:open' },
          { t: T_NUDGE, what: 'nudge L1 → critic', nudge: true, level: 1, seat: 'critic', id: 'nudge:0xrayai/xray#1466:L1:' + T_OPEN },
        ],
        last_beat_t: T_OPEN, stall: false, lane: 'product',
      },
      {
        key: '0xrayai/xray#1400', kind: 'pr', repo: '0xRayAI/xray', number: 1400,
        title: 'other seat card', url: 'https://github.com/0xRayAI/xray/pull/1400',
        owner: 'arch1', packet: {}, stage: 'open', state: 'live',
        beats: [
          { t: T_OPEN + 60_000, what: 'opened', url: '', id: '0xRayAI/xray#1400:open' },
          { t: T_NUDGE, what: 'activity', via: 'activity', seat: 'forge', id: 'act:x.1', note: 'opened' },
        ],
        last_beat_t: T_OPEN + 60_000, stall: false, lane: 'product',
      },
    ],
  });

  const serveCards = (payload: unknown) => startMockBoard((req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/cards')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }
    res.writeHead(404); res.end();
  });

  it('fix A: Layer 4 --check-turn-beat reads numeric epoch-ms beat.t on live cardsView beats', async () => {
    const board = await serveCards(liveCards());
    try {
      const turnStart = new Date(T_OPEN - 60_000).toISOString();
      const r = await runNode([CHECK_SCRIPT, '--seat', 'critic', '--check-turn-beat', '--turn-start', turnStart, '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(board.requests.length).toBe(1);
      expect(JSON.parse(r.stdout).summary.turnExitGate).toBe('ok');
      expect(r.status).toBe(0);

      // A turn that starts after every beat still fails.
      const late = new Date(Date.now() + 60_000).toISOString();
      const r2 = await runNode([CHECK_SCRIPT, '--seat', 'critic', '--check-turn-beat', '--turn-start', late, '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(r2.status).toBe(1);
    } finally { await board.close(); }
  });

  it('fix A2: card.last_beat_t is the fallback timestamp when a card exposes no beats', async () => {
    const board = await serveCards({ seat: 'all', cards: [{ key: '0xrayai/xray#1500', owner: 'critic', beats: [], last_beat_t: T_OPEN }] });
    try {
      const r = await runNode([CHECK_SCRIPT, '--seat', 'critic', '--check-turn-beat', '--turn-start', new Date(T_OPEN - 60_000).toISOString(), '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(r.status).toBe(0);
      const other = await runNode([CHECK_SCRIPT, '--seat', 'forge', '--check-turn-beat', '--turn-start', new Date(T_OPEN - 60_000).toISOString(), '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(other.status).toBe(1);
    } finally { await board.close(); }
  });

  it('fix B: --require-receipt opened matches the exact structured live what, never note/label', async () => {
    const board = await serveCards(liveCards());
    try {
      const r = await runNode([CHECK_SCRIPT, '--ref', '0xRayAI/xray#1466', '--require-receipt', 'opened', '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(r.status).toBe(0);
      const rs = await runNode([CHECK_SCRIPT, '--ref', '0xRayAI/xray#1466', '--seat', 'critic', '--require-receipt', 'opened', '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(rs.status).toBe(0);
      // substring is not exact
      const sub = await runNode([CHECK_SCRIPT, '--ref', '0xRayAI/xray#1466', '--require-receipt', 'open', '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(sub.status).toBe(1);
    } finally { await board.close(); }

    // what with an explicit non-passing status fails closed
    const failing = await serveCards({ seat: 'all', cards: [{ key: '0xrayai/xray#1466', owner: 'critic', beats: [{ t: T_OPEN, what: 'opened', status: 'fail' }], last_beat_t: T_OPEN }] });
    try {
      const r = await runNode([CHECK_SCRIPT, '--ref', '0xRayAI/xray#1466', '--require-receipt', 'opened'],
        { env: cleanEnv({ LIVE_URL: failing.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(r.status).toBe(1);
    } finally { await failing.close(); }

    // free-text note/label "opened" is never a receipt
    const f = path.join(workDir, 'n.jsonl');
    writeFileSync(f, JSON.stringify({ t_ct: new Date().toISOString(), note: 'opened', label: 'opened' }) + '\n', 'utf8');
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--require-receipt', 'opened'], { env: cleanEnv() })).status).toBe(1);
  });

  it('fix C: --seat scoping attributes seatless live card beats to card.owner and ignores nudges', async () => {
    const board = await serveCards(liveCards());
    try {
      const turnStart = new Date(T_OPEN - 60_000).toISOString();
      const run = (seat: string) => runNode([CHECK_SCRIPT, '--seat', seat, '--check-turn-beat', '--turn-start', turnStart, '--json'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });

      // critic owns #1466: its seatless opened beat counts for critic
      expect((await run('critic')).status).toBe(0);
      // arch1 owns #1400: its seatless opened beat counts for arch1
      expect((await run('arch1')).status).toBe(0);
      // forge only appears as an activity beat on arch1's card -> counts for forge via beat.seat
      expect((await run('forge')).status).toBe(0);
      // a seat with no beats at all fails closed
      expect((await run('blinky')).status).toBe(1);
      // critic asking for arch1's card receipt fails: that card's beats belong to arch1
      const wrong = await runNode([CHECK_SCRIPT, '--ref', '0xRayAI/xray#1400', '--seat', 'critic', '--require-receipt', 'opened'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(wrong.status).toBe(1);
    } finally { await board.close(); }

    // nudge-only card: a nudge to blinky does not prove blinky acted
    const nudges = await serveCards({ seat: 'all', cards: [{ key: '0xrayai/xray#1501', owner: '', beats: [
      { t: Date.now(), what: 'nudge L3 → blinky', nudge: true, level: 3, seat: 'blinky', id: 'nudge:x' },
    ], last_beat_t: T_OPEN }] });
    try {
      const r = await runNode([CHECK_SCRIPT, '--seat', 'blinky', '--check-turn-beat', '--turn-start', new Date(T_OPEN - 60_000).toISOString()],
        { env: cleanEnv({ LIVE_URL: nudges.url, SEAT_KEY: 'valid-seat-key' }) });
      expect(r.status).toBe(1);
    } finally { await nudges.close(); }

    // genuinely unscoped synthetic receipt still fails closed under --seat (owner is not a receipt seat)
    const f = path.join(workDir, 'u.jsonl');
    writeFileSync(f, JSON.stringify({ t_ct: new Date().toISOString(), gate: 'dag', status: 'pass', owner: 'forge' }) + '\n', 'utf8');
    expect((await runNode([CHECK_SCRIPT, '--receipt-file', f, '--seat', 'forge', '--check-turn-beat', '--turn-start', new Date(Date.now() - 60_000).toISOString()], { env: cleanEnv() })).status).toBe(1);
  });

  it('fix D: sanitizeValue / sanitizeTag strip banned words to a fixed point', async () => {
    const mod = await import(path.join(KIT, 'emit-board-beat.mjs'));
    const banned = /body|text|message/i;
    for (const raw of ['bbodyody', 'ttextext', 'mmessagessage', 'bbbodyodyody', 'tebodxty', 'BBoOdDyody', 'mesmessagessagesage', 'bodytextmessage']) {
      expect(banned.test(mod.sanitizeValue(raw))).toBe(false);
      expect(banned.test(mod.sanitizeTag(raw, ''))).toBe(false);
    }
    expect(mod.sanitizeValue('bbodyody')).toBe('');
    expect(mod.sanitizeTag('ttextext', '')).toBe('');
    expect(mod.sanitizeTag('gate:dag:pass')).toBe('gate:dag:pass');
  });

  it('fix E: seat names outside /^[a-z0-9_-]+$/ are rejected before any key path is built', async () => {
    const mod = await import(path.join(KIT, 'emit-board-beat.mjs'));
    const root = path.join(workDir, 'trav');
    const keysDir = path.join(root, 'keys');
    mkdirSync(keysDir, { recursive: true });
    writeFileSync(path.join(root, 'secret.key'), 'planted-traversal-key\n', 'utf8');
    writeFileSync(path.join(keysDir, 'forge.key'), 'forge-key\n', 'utf8');

    for (const bad of ['../secret', 'forge/../../secret', 'a/b', '..', 'for ge', 'forge.key', 'forge$']) {
      const r = mod.resolveSeatKey({ seat: bad }, { SEAT_KEYS_DIR: keysDir, EXO_BOARD_NO_DEFAULT_KEYS: '1' });
      expect(r.invalidSeat).toBe(true);
      expect(r.key).toBe('');
    }
    expect(mod.resolveSeatKey({ seat: 'forge' }, { SEAT_KEYS_DIR: keysDir, EXO_BOARD_NO_DEFAULT_KEYS: '1' }).key).toBe('forge-key');

    const board = await startMockBoard();
    try {
      const e = await runNode([EMIT_SCRIPT, '--gate', 'dag', '--status', 'pass', '--seat', '../secret'],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEYS_DIR: keysDir }) });
      expect(e.status).toBe(2);
      expect(board.requests.length).toBe(0);
      expect(e.stderr + e.stdout).not.toContain('planted-traversal-key');

      const c = await runNode([CHECK_SCRIPT, '--seat', '../secret', '--check-turn-beat', '--turn-start', new Date().toISOString()],
        { env: cleanEnv({ LIVE_URL: board.url, SEAT_KEYS_DIR: keysDir }) });
      expect(c.status).toBe(2);
      expect(board.requests.length).toBe(0);
    } finally { await board.close(); }
  });
});
