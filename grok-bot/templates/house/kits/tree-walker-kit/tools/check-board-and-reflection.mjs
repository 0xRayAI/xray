#!/usr/bin/env node
// Layers 2 & 4 Mechanical Board-Presence, Reflection, Burn-Down & Turn Exit Gate (eXo PR 6).
// - Verifies board card beat presence via GET $LIVE_URL/cards?seat=<seat|all> and/or local JSONL receipts.
// - Enforces required passing receipts and freshness (--max-age-minutes).
// - Enforces ratchet burn-down (--check-burndown) and Negative-Test-First (--require-test-with-src).
// - Enforces Layer 4 station turn exit gate (--check-turn-beat --turn-start <ISO>).
// - Never prints, echoes, or writes any secret value.

import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { resolveSeatKey, isValidSeatId } from './emit-board-beat.mjs';

function parseNonNegInt(raw, flagName) {
  if (raw == null || !/^\d+$/.test(String(raw))) {
    throw new Error(`${flagName} must be a non-negative integer (got ${JSON.stringify(raw)})`);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`${flagName} out of range`);
  }
  return n;
}

export function parseCliArgs(argv) {
  const opts = {
    requireReceipts: [],
    minBeats: 0,
    maxAgeMinutes: 1440,
    requireBoard: false,
    checkBurndown: false,
    requireTestWithSrc: false,
    checkTurnBeat: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--ref') opts.ref = argv[++i];
    else if (a === '--seat') opts.seat = argv[++i];
    else if (a === '--board-url') opts.boardUrl = argv[++i];
    else if (a === '--seat-key-file') opts.seatKeyFile = argv[++i];
    else if (a === '--receipt-file') opts.receiptFile = argv[++i];
    else if (a === '--min-beats') opts.minBeats = parseNonNegInt(argv[++i], '--min-beats');
    else if (a === '--max-age-minutes') opts.maxAgeMinutes = parseNonNegInt(argv[++i], '--max-age-minutes');
    else if (a === '--require-receipt') {
      const val = argv[++i];
      if (!val) throw new Error('--require-receipt requires a value');
      opts.requireReceipts.push(val);
    }
    else if (a === '--require-board') opts.requireBoard = true;
    else if (a === '--check-burndown') opts.checkBurndown = true;
    else if (a === '--allowlist') opts.allowlist = argv[++i];
    else if (a === '--require-test-with-src') opts.requireTestWithSrc = true;
    else if (a === '--changed-files') opts.changedFiles = argv[++i];
    else if (a === '--git-base') opts.gitBase = argv[++i];
    else if (a === '--check-turn-beat') opts.checkTurnBeat = true;
    else if (a === '--turn-start') opts.turnStart = argv[++i];
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

function readReceiptFile(filePath) {
  if (!filePath || !existsSync(filePath)) return [];
  const raw = readFileSync(filePath, 'utf8');
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object') rows.push(obj);
    } catch {
      // Ignore malformed trailing lines
    }
  }
  return rows;
}

function cardMatchesRef(card, ref) {
  if (!card || !ref) return false;
  const want = String(ref).trim().toLowerCase();
  const candidates = [card.id, card.ref, card.tag, card.key, card.title, card.url, card.pr]
    .filter((v) => v != null)
    .map((v) => String(v).trim().toLowerCase());
  if (candidates.some((c) => c === want || c.endsWith('/' + want) || c.includes(want))) return true;
  if (card.repo && card.number != null) {
    if (`${String(card.repo).toLowerCase()}#${card.number}` === want) return true;
  }
  return false;
}

const CARD_CTX = Symbol('cardContext');

function isNudgeBeat(beat) {
  return Boolean(beat && typeof beat === 'object' && (beat.nudge === true || /^nudge\b/i.test(String(beat.what || ''))));
}

// Live Bifrost cardsView beats: tag each beat with its card so seatless card beats can be
// attributed to card.owner and card.last_beat_t can serve as a timestamp fallback.
function extractCardBeats(card) {
  if (!card || typeof card !== 'object') return [];
  const ctx = {
    owner: card.owner ?? card.seat ?? null,
    lastBeatT: card.last_beat_t ?? null,
  };
  let beats = null;
  for (const key of ['beats', 'activity', 'events', 'history']) {
    if (Array.isArray(card[key])) { beats = card[key]; break; }
  }
  if (!beats || beats.length === 0) {
    if (ctx.lastBeatT == null) return [];
    // Card exposes no beats: represent it by its last_beat_t, attributed to the card owner.
    return [{ t: ctx.lastBeatT, [CARD_CTX]: ctx, __cardFallback: true }];
  }
  return beats
    .filter((b) => b && typeof b === 'object')
    .map((b) => ({ ...b, [CARD_CTX]: ctx }));
}

// Seat a beat is attributed to:
// - its own seat when present (activity beats, receipts);
// - otherwise, for a live card beat, the card owner;
// - nudge beats never prove a seat acted.
// Local receipts without seat stay unscoped (fail closed).
function attributedSeat(beat) {
  if (!beat || typeof beat !== 'object' || isNudgeBeat(beat)) return '';
  if (beat.seat != null && String(beat.seat).trim()) return String(beat.seat).trim().toLowerCase();
  const ctx = beat[CARD_CTX];
  if (ctx && beat.seat == null && ctx.owner != null && String(ctx.owner).trim()) {
    return String(ctx.owner).trim().toLowerCase();
  }
  return '';
}

// Structured gate tag exactly as emit-board-beat.mjs writes it: gate:<gate>:<status>.
// Free-text note/label and substring tags are never gate receipts.
function structuredTag(beat) {
  const m = /^gate:([a-z0-9._-]+):(pass|fail)$/.exec(String(beat.tag || '').trim().toLowerCase());
  return m ? { gate: m[1], status: m[2] } : null;
}

function beatMatchesGate(beat, requiredName) {
  const want = String(requiredName).trim().toLowerCase();
  if (!beat || typeof beat !== 'object' || !want) return false;
  const gate = String(beat.gate || '').trim().toLowerCase();
  if (gate && gate === want) return true;
  const t = structuredTag(beat);
  if (t && t.gate === want) return true;
  // Live cardsView beats carry a structured what (e.g. "opened"); exact match only, never note/label.
  const what = String(beat.what || '').trim().toLowerCase();
  return Boolean(what && what === want && !isNudgeBeat(beat) && beat[CARD_CTX]);
}

// Fail closed: only an explicit passing status, or the exact structured tag gate:<name>:pass, counts.
function beatIsPassing(beat, requiredName) {
  const want = String(requiredName || '').trim().toLowerCase();
  const st = String(beat.status || '').trim().toLowerCase();
  const t = structuredTag(beat);
  if (t && t.status === 'fail' && (!want || t.gate === want)) return false;
  if (st) return st === 'pass' || st === 'passed' || st === 'ok';
  if (t) return t.status === 'pass' && (!want || t.gate === want);
  // A live card lifecycle beat (exact what, no status/tag) is itself the recorded board event.
  const what = String(beat.what || '').trim().toLowerCase();
  return Boolean(want && what === want && !isNudgeBeat(beat) && beat[CARD_CTX]);
}

function parseTimeValue(raw) {
  if (raw == null || raw === '') return NaN;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : NaN;
  const str = String(raw).trim();
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    return Number.isFinite(n) && n > 0 ? n : NaN;
  }
  return Date.parse(str);
}

// Live cardsView beats use numeric epoch-ms t; receipts use ISO t_ct. Fall back to card.last_beat_t.
function beatTimestampMs(beat) {
  if (!beat || typeof beat !== 'object') return NaN;
  for (const raw of [beat.t, beat.t_ct, beat.timestamp, beat.at, beat.createdAt]) {
    const ms = parseTimeValue(raw);
    if (Number.isFinite(ms)) return ms;
  }
  const ctx = beat[CARD_CTX];
  if (ctx && !isNudgeBeat(beat)) return parseTimeValue(ctx.lastBeatT);
  return NaN;
}

function isTestFile(filePath) {
  const p = String(filePath).replace(/\\/g, '/');
  return /(^|\/)__tests__\//.test(p) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
}

function isProdSourceFile(filePath) {
  const p = String(filePath).replace(/\\/g, '/');
  return /^src\//.test(p) && !isTestFile(p) && /\.[cm]?[jt]sx?$/.test(p);
}

function resolveChangedFiles(opts) {
  if (typeof opts.changedFiles === 'string') {
    return opts.changedFiles
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (opts.gitBase) {
    const out = execFileSync('git', ['diff', '--name-only', `${opts.gitBase}...HEAD`], {
      encoding: 'utf8',
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export async function runCheck(opts, env = process.env) {
  const failures = [];
  const summary = {
    board: 'skipped',
    beatsFound: 0,
    burndown: 'skipped',
    negativeTestFirst: 'skipped',
    turnExitGate: 'skipped',
  };

  const url = String(opts.boardUrl || env.LIVE_URL || '').trim().replace(/\/+$/, '');
  const receiptFile = opts.receiptFile || env.EXO_BOARD_RECEIPT_FILE || '';
  const ref = String(opts.ref || env.EXO_BOARD_REF || env.EXO_CARD_TAG || '').trim();
  const requireBoard = Boolean(opts.requireBoard || env.EXO_BOARD_STRICT === '1');
  const nowMs = Date.now();
  const maxAgeMs = opts.maxAgeMinutes * 60 * 1000;

  let collectedBeats = [];
  let hadBoardSource = false;

  // 1. Live board GET /cards?seat=<seat|all>
  if (url && (ref || opts.requireReceipts.length > 0 || opts.minBeats > 0 || requireBoard || opts.checkTurnBeat)) {
    hadBoardSource = true;
    const { key, seat, rejectedGhs, invalidSeat } = resolveSeatKey(opts, env);
    if (invalidSeat) {
      failures.push('Seat must match /^[a-z0-9_-]+$/');
      summary.board = 'failed';
    } else if (rejectedGhs) {
      failures.push('ghs_* tokens are not valid seat keys for GET /cards');
      summary.board = 'failed';
    } else {
      const wantSeat = opts.seat || seat || 'all';
      const headers = {};
      if (key) headers.Authorization = `Bearer ${key}`;
      try {
        const res = await fetch(`${url}/cards?seat=${encodeURIComponent(wantSeat)}`, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
          failures.push(`GET /cards failed with HTTP ${res.status}`);
          summary.board = `http_${res.status}`;
        } else {
          const data = await res.json();
          const cards = Array.isArray(data && data.cards) ? data.cards : [];
          if (ref) {
            const card = cards.find((c) => cardMatchesRef(c, ref));
            if (!card) {
              failures.push(`Board card not found for ref ${ref}`);
              summary.board = 'card_missing';
            } else {
              collectedBeats.push(...extractCardBeats(card));
              summary.board = 'checked';
            }
          } else {
            for (const c of cards) collectedBeats.push(...extractCardBeats(c));
            summary.board = 'checked';
          }
        }
      } catch (err) {
        const msg = String(err && err.message ? err.message : err).split('\n')[0];
        failures.push(`GET /cards network error: ${msg}`);
        summary.board = 'network_error';
      }
    }
  }

  // 2. Local JSONL receipt file
  if (receiptFile) {
    hadBoardSource = true;
    const rows = readReceiptFile(receiptFile);
    // Fail closed: with --ref, a receipt must carry that exact ref.
    const matching = ref
      ? rows.filter((r) => r.ref != null && String(r.ref).trim().toLowerCase() === ref.toLowerCase())
      : rows;
    collectedBeats.push(...matching);
    if (summary.board === 'skipped') summary.board = 'receipt_file';
  }

  // Fail closed: with --seat / EXO_SEAT, a beat must carry that exact seat (receipts, min-beats, turn gate).
  const scopeSeat = String(opts.seat || env.EXO_SEAT || '').trim().toLowerCase();
  if (scopeSeat) {
    // Fail closed: a beat counts for a seat only if it is attributed to exactly that seat.
    collectedBeats = collectedBeats.filter((b) => attributedSeat(b) === scopeSeat);
  } else {
    // Nudge beats never count as board evidence that a seat acted.
    collectedBeats = collectedBeats.filter((b) => !isNudgeBeat(b));
  }

  summary.beatsFound = collectedBeats.length;

  const needsBoardEvidence = opts.requireReceipts.length > 0 || opts.minBeats > 0 || requireBoard;
  if (needsBoardEvidence && !hadBoardSource) {
    failures.push('Board or receipt evidence required (--require-board) but neither LIVE_URL nor --receipt-file is configured');
  } else if (hadBoardSource) {
    if (opts.minBeats > 0 && collectedBeats.length < opts.minBeats) {
      failures.push(`Card ${ref || '(any)'} has ${collectedBeats.length} beat(s); required at least ${opts.minBeats}`);
    }
    for (const reqGate of opts.requireReceipts) {
      const matches = collectedBeats.filter((b) => beatMatchesGate(b, reqGate));
      if (matches.length === 0) {
        failures.push(`Missing required receipt for "${reqGate}"`);
        continue;
      }
      const passing = matches.filter((b) => beatIsPassing(b, reqGate));
      if (passing.length === 0) {
        failures.push(`Receipt for "${reqGate}" has failing status`);
        continue;
      }
      const freshest = passing.reduce((best, b) => {
        const t = beatTimestampMs(b);
        return Number.isFinite(t) && t > best ? t : best;
      }, -Infinity);
      if (!Number.isFinite(freshest)) {
        failures.push(`Receipt for "${reqGate}" has invalid or missing timestamp`);
      } else if (nowMs - freshest > maxAgeMs) {
        failures.push(`Receipt for "${reqGate}" is stale (older than ${opts.maxAgeMinutes}m)`);
      }
    }
  }

  // 3. Ratchet burn-down check
  if (opts.checkBurndown) {
    const allowlistPath = path.resolve(opts.allowlist || 'scripts/layer-dag-allowlist.json');
    if (!existsSync(allowlistPath)) {
      summary.burndown = 'no_allowlist';
    } else {
      try {
        const data = JSON.parse(readFileSync(allowlistPath, 'utf8'));
        const up = Array.isArray(data.upwardViolations) ? data.upwardViolations.length : 0;
        const cy = Array.isArray(data.cycles) ? data.cycles.length : 0;
        const hw = data.highWater || {};
        if (Number.isFinite(hw.upwardViolations) && up > hw.upwardViolations) {
          failures.push(`Burn-down regression: upwardViolations (${up}) > highWater (${hw.upwardViolations})`);
        }
        if (Number.isFinite(hw.cycles) && cy > hw.cycles) {
          failures.push(`Burn-down regression: cycles (${cy}) > highWater (${hw.cycles})`);
        }
        const burndownFailed =
          (Number.isFinite(hw.upwardViolations) && up > hw.upwardViolations) ||
          (Number.isFinite(hw.cycles) && cy > hw.cycles);
        summary.burndown = burndownFailed ? 'failed' : `ok (upward=${up}, cycles=${cy})`;
      } catch (err) {
        failures.push(`Invalid allowlist JSON at ${allowlistPath}: ${err.message}`);
        summary.burndown = 'failed';
      }
    }
  }

  // 4. Negative-Test-First check
  if (opts.requireTestWithSrc) {
    const files = resolveChangedFiles(opts);
    const prodChanged = files.filter(isProdSourceFile);
    const testChanged = files.filter(isTestFile);
    if (prodChanged.length > 0 && testChanged.length === 0) {
      failures.push(
        `Negative Test First violation: ${prodChanged.length} src/ file(s) changed without any test file (${prodChanged.slice(0, 3).join(', ')})`,
      );
      summary.negativeTestFirst = 'failed';
    } else {
      summary.negativeTestFirst = `ok (src=${prodChanged.length}, tests=${testChanged.length})`;
    }
  }

  // 5. Layer 4 station turn exit gate (last_beat_t > turn_start)
  if (opts.checkTurnBeat) {
    const turnStartMs = Date.parse(String(opts.turnStart || ''));
    if (!Number.isFinite(turnStartMs)) {
      failures.push('EXO_TURN_EXIT_GATE_FAIL: --turn-start must be a valid ISO timestamp');
      summary.turnExitGate = 'failed';
    } else {
      // Seat scoping already applied to collectedBeats above (fail closed on missing seat).
      const wantSeat = scopeSeat;
      const seatBeats = collectedBeats;
      const latestMs = seatBeats.reduce((best, b) => {
        const t = beatTimestampMs(b);
        return Number.isFinite(t) && t > best ? t : best;
      }, -Infinity);
      if (!Number.isFinite(latestMs) || latestMs <= turnStartMs) {
        failures.push(
          `EXO_TURN_EXIT_GATE_FAIL: no board beat newer than turn start (${opts.turnStart}) for seat ${wantSeat || '(any)'}`,
        );
        summary.turnExitGate = 'failed';
      } else {
        summary.turnExitGate = 'ok';
      }
    }
  }

  return { ok: failures.length === 0, failures, summary };
}

export async function runCli(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    process.stderr.write(`EXO_BOARD_REFLECTION_USAGE: ${err.message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(
      'Usage: check-board-and-reflection.mjs [--ref <owner/repo#num>] [--seat <seat>] [--receipt-file <path>] [--min-beats <N>] [--require-receipt <gate>] [--max-age-minutes <M>] [--require-board] [--check-burndown] [--require-test-with-src --changed-files <csv>|--git-base <ref>] [--check-turn-beat --turn-start <ISO>] [--json]\n',
    );
    return 0;
  }
  const cliSeat = String(opts.seat || process.env.EXO_SEAT || '').trim().toLowerCase();
  if (cliSeat && !isValidSeatId(cliSeat)) {
    process.stderr.write('EXO_BOARD_REFLECTION_USAGE: --seat must match /^[a-z0-9_-]+$/\n');
    return 2;
  }
  const result = await runCheck(opts);
  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else if (result.ok) {
    process.stdout.write(
      `EXO_BOARD_REFLECTION_PASS: board=${result.summary.board} beats=${result.summary.beatsFound} burndown=${result.summary.burndown} ntf=${result.summary.negativeTestFirst} turn=${result.summary.turnExitGate}\n`,
    );
  } else {
    for (const f of result.failures) {
      process.stderr.write(`EXO_BOARD_REFLECTION_FAIL: ${f}\n`);
    }
  }
  return result.ok ? 0 : 1;
}

const invoked = Boolean(process.argv[1]) && path.basename(process.argv[1]) === 'check-board-and-reflection.mjs';
if (invoked) {
  runCli().then((code) => process.exit(code));
}
