#!/usr/bin/env node
// Layer 1 Mechanical Board Beat Emitter (eXo PR 6).
// Zero-dependency emitter aligned with house/live/app/server.mjs POST /activity:
// - Uses LIVE_URL + seat key (SEAT_KEY / SEAT_KEYS_DIR/<seat>.key / /home/box/seat-keys/<seat>/<seat>.key).
// - NEVER reads LIVE_BOARD_URL or GH_TOKEN, and rejects ghs_* Builder installation tokens.
// - Never prints, echoes, or writes any secret value.
// - Defaults to kind="turn", action="tick" (accepted by house/live/app/server.mjs and push_payload.py).

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ACT_KINDS = Object.freeze({
  prompt: ['received', 'sent'],
  turn: ['start', 'end', 'tick'],
  subagent: ['start', 'end', 'tick'],
  watcher: ['start', 'end', 'tick'],
  cloud_agent: ['launch', 'reply', 'finished', 'cancel'],
  agent: ['launch', 'reply', 'finish', 'cancel'],
});

const ACT_BANNED_RE = /body|text|message/gi;
const ACT_VALUE_DISALLOWED_RE = /[^A-Za-z0-9 ._:@#+\/-]/g;
const ACT_NOTE_DISALLOWED_RE = /[^A-Za-z0-9 ._:@#+\/?',;!()>\-]/g;

export function formatChicagoIso(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return formatChicagoIso(new Date());
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const localMs = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  const utcWholeSecMs = Math.floor(d.getTime() / 1000) * 1000;
  const offsetMin = Math.round((localMs - utcWholeSecMs) / 60000);
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const oh = String(Math.floor(absMin / 60)).padStart(2, '0');
  const om = String(absMin % 60).padStart(2, '0');
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${sign}${oh}:${om}`;
}

// Single-pass removal can re-form a banned word from the surrounding characters
// ("bbodyody" -> "body"), so strip until the string stops changing.
export function stripBannedWords(raw) {
  let s = String(raw ?? '');
  for (let prev = null; prev !== s; ) {
    prev = s;
    s = s.replace(ACT_BANNED_RE, '');
  }
  return s;
}

export function sanitizeValue(raw, maxLen = 80) {
  let s = stripBannedWords(raw)
    .replace(ACT_VALUE_DISALLOWED_RE, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .trim();
  if (s.length > maxLen) s = s.slice(0, maxLen).replace(/-+$/g, '').trim();
  // Removing disallowed characters turns them into '-', which can join fragments; re-strip to a fixed point.
  s = stripBannedWords(s).replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '').trim();
  return s;
}

export function sanitizeTag(raw, fallback = 'gate:beat') {
  const cleaned = sanitizeValue(raw, 40);
  return cleaned || fallback;
}

export function sanitizeNote(raw) {
  let s = String(raw ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(ACT_NOTE_DISALLOWED_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (s.length > 240) s = s.slice(0, 240).trim();
  return s;
}

function readKeyFile(filePath) {
  try {
    if (!filePath || !existsSync(filePath)) return '';
    return readFileSync(filePath, 'utf8').trim();
  } catch {
    return '';
  }
}

// Seat ids are joined into key file paths, so only plain ids are accepted (no '/', '.', spaces, ...).
export const SEAT_ID_RE = /^[a-z0-9_-]+$/;

export function isValidSeatId(seat) {
  return SEAT_ID_RE.test(String(seat ?? ''));
}

export function resolveSeatKey(opts = {}, env = process.env) {
  const seat = String(opts.seat || env.EXO_SEAT || env.SEAT || '').trim().toLowerCase();
  if (seat && !isValidSeatId(seat)) {
    // Reject before any path.join / readFileSync so a seat can never traverse out of its key directory.
    return { key: '', seat: '', rejectedGhs: false, invalidSeat: true };
  }
  const candidates = [];

  if (typeof opts.seatKey === 'string' && opts.seatKey.trim()) {
    candidates.push(opts.seatKey.trim());
  }
  if (typeof env.SEAT_KEY === 'string' && env.SEAT_KEY.trim()) {
    candidates.push(env.SEAT_KEY.trim());
  }
  const explicitFile = opts.seatKeyFile || env.SEAT_KEY_FILE;
  if (explicitFile) {
    const val = readKeyFile(explicitFile);
    if (val) candidates.push(val);
  }
  if (seat && env.SEAT_KEYS_DIR) {
    const dir = env.SEAT_KEYS_DIR.trim();
    for (const p of [path.join(dir, `${seat}.key`), path.join(dir, seat, `${seat}.key`)]) {
      const val = readKeyFile(p);
      if (val) candidates.push(val);
    }
  }
  const allowDefaults = opts.useDefaultKeyPaths !== false && env.EXO_BOARD_NO_DEFAULT_KEYS !== '1';
  if (seat && allowDefaults) {
    for (const p of [
      path.join('/home/box/seat-keys', seat, `${seat}.key`),
      path.join('/home/box/seat-keys', `${seat}.key`),
    ]) {
      const val = readKeyFile(p);
      if (val) candidates.push(val);
    }
  }

  for (const raw of candidates) {
    if (raw.startsWith('ghs_')) {
      return { key: '', seat, rejectedGhs: true, invalidSeat: false };
    }
    if (raw.length > 0) {
      return { key: raw, seat, rejectedGhs: false, invalidSeat: false };
    }
  }
  return { key: '', seat, rejectedGhs: false, invalidSeat: false };
}

export function buildActivityPayload(opts = {}) {
  const kind = String(opts.kind || 'turn').trim();
  const allowedActions = ACT_KINDS[kind];
  if (!allowedActions) {
    throw new Error(`Invalid Bifrost activity kind: ${kind}`);
  }
  const action = String(opts.action || (kind === 'turn' ? 'tick' : allowedActions[0])).trim();
  if (!allowedActions.includes(action)) {
    throw new Error(`Invalid Bifrost activity action "${action}" for kind "${kind}"`);
  }
  const gate = opts.gate ? sanitizeValue(opts.gate, 24) : '';
  const status = opts.status ? sanitizeValue(opts.status, 12) : '';
  const defaultTag = gate && status ? `gate:${gate}:${status}` : gate ? `gate:${gate}` : '';
  const rawTag = opts.tag != null ? opts.tag : defaultTag;

  const payload = {
    t_ct: formatChicagoIso(opts.now || new Date()),
    kind,
    action,
  };
  if (rawTag) payload.tag = sanitizeTag(rawTag);
  if (opts.seat) {
    const cleanSeat = sanitizeValue(opts.seat, 40);
    if (cleanSeat) payload.seat = cleanSeat;
  }
  if (kind === 'prompt' && opts.note) {
    const cleanNote = sanitizeNote(opts.note);
    if (cleanNote) payload.note = cleanNote;
  }
  if (kind === 'prompt' && opts.from) {
    const cleanFrom = sanitizeValue(opts.from, 40);
    if (cleanFrom) payload.from = cleanFrom;
  }
  if (opts.to) {
    const cleanTo = sanitizeValue(opts.to, 40);
    if (cleanTo) payload.to = cleanTo;
  }
  return payload;
}

function appendReceipt(receiptFile, entry) {
  if (!receiptFile) return;
  try {
    mkdirSync(path.dirname(path.resolve(receiptFile)), { recursive: true });
    appendFileSync(receiptFile, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // Best-effort local receipt logging; never throw secret or crash gate.
  }
}

export async function emitBoardBeat(opts = {}, env = process.env) {
  const url = String(opts.url || env.LIVE_URL || '').trim().replace(/\/+$/, '');
  const requireBoard = Boolean(opts.requireBoard || env.EXO_BOARD_STRICT === '1');
  const receiptFile = opts.receiptFile || env.EXO_BOARD_RECEIPT_FILE || '';
  const ref = String(opts.ref || env.EXO_BOARD_REF || env.EXO_CARD_TAG || '').trim();
  const gate = String(opts.gate || '').trim();
  const status = String(opts.status || '').trim();
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0
    ? Number(opts.timeoutMs)
    : 5000;

  const { key, seat, rejectedGhs, invalidSeat } = resolveSeatKey(opts, env);
  if (invalidSeat) {
    return { ok: false, posted: false, skipped: false, reason: 'invalid_seat', error: 'Seat must match /^[a-z0-9_-]+$/' };
  }
  const payload = buildActivityPayload({ ...opts, seat: opts.seat || seat || undefined });

  const baseReceipt = {
    t_ct: payload.t_ct,
    gate: gate || undefined,
    status: status || undefined,
    kind: payload.kind,
    action: payload.action,
    tag: payload.tag,
    ref: ref || undefined,
    seat: seat || undefined,
    counts: opts.counts || undefined,
  };

  if (rejectedGhs) {
    const reason = 'invalid_ghs_token';
    const error = 'ghs_* tokens are not valid seat keys; provide SEAT_KEY or SEAT_KEYS_DIR/<seat>.key';
    appendReceipt(receiptFile, { ...baseReceipt, posted: false, skipped: !requireBoard, reason });
    return { ok: !requireBoard, posted: false, skipped: !requireBoard, reason, error, payload };
  }

  if (!url || !key) {
    const reason = !url ? 'missing_live_url' : 'missing_seat_key';
    const error = !url
      ? 'LIVE_URL is not configured'
      : 'Seat key is not configured (set SEAT_KEY or SEAT_KEYS_DIR/<seat>.key)';
    appendReceipt(receiptFile, { ...baseReceipt, posted: false, skipped: true, reason });
    return { ok: !requireBoard, posted: false, skipped: true, reason, error, payload };
  }

  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body, 'utf8') > 1024) {
    const error = 'Activity payload exceeds Bifrost ACT_MAX_BODY (1024 bytes)';
    appendReceipt(receiptFile, { ...baseReceipt, posted: false, skipped: false, reason: 'payload_too_large' });
    return { ok: false, posted: false, skipped: false, reason: 'payload_too_large', error, payload };
  }

  try {
    const fetchFn = opts.fetchImpl || globalThis.fetch;
    const res = await fetchFn(`${url}/activity`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ok = res.ok;
    const httpStatus = res.status;
    appendReceipt(receiptFile, {
      ...baseReceipt,
      posted: ok,
      skipped: false,
      httpStatus,
      reason: ok ? 'posted' : `http_${httpStatus}`,
    });
    if (!ok) {
      return {
        ok: false,
        posted: false,
        skipped: false,
        httpStatus,
        reason: `http_${httpStatus}`,
        error: `Board beat rejected: HTTP ${httpStatus}`,
        payload,
      };
    }
    return { ok: true, posted: true, skipped: false, httpStatus, reason: 'posted', payload };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err).split('\n')[0];
    appendReceipt(receiptFile, { ...baseReceipt, posted: false, skipped: false, reason: 'network_error' });
    return {
      ok: false,
      posted: false,
      skipped: false,
      reason: 'network_error',
      error: `Board beat network error: ${msg}`,
      payload,
    };
  }
}

function parseCliArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--gate') opts.gate = argv[++i];
    else if (a === '--status') opts.status = argv[++i];
    else if (a === '--tag') opts.tag = argv[++i];
    else if (a === '--ref') opts.ref = argv[++i];
    else if (a === '--seat') opts.seat = argv[++i];
    else if (a === '--kind') opts.kind = argv[++i];
    else if (a === '--action') opts.action = argv[++i];
    else if (a === '--note') opts.note = argv[++i];
    else if (a === '--from') opts.from = argv[++i];
    else if (a === '--to') opts.to = argv[++i];
    else if (a === '--url') opts.url = argv[++i];
    else if (a === '--seat-key-file') opts.seatKeyFile = argv[++i];
    else if (a === '--receipt-file') opts.receiptFile = argv[++i];
    else if (a === '--require-board') opts.requireBoard = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

export async function runCli(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    process.stderr.write(`EXO_BOARD_BEAT_USAGE: ${err.message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(
      'Usage: emit-board-beat.mjs --gate <name> --status <pass|fail> [--tag <tag>] [--ref <owner/repo#num>] [--seat <seat>] [--kind <turn|prompt>] [--action <tick|sent>] [--note <text>] [--receipt-file <path>] [--require-board] [--json]\n',
    );
    return 0;
  }
  const cliSeat = String(opts.seat || process.env.EXO_SEAT || process.env.SEAT || '').trim().toLowerCase();
  if (cliSeat && !isValidSeatId(cliSeat)) {
    process.stderr.write('EXO_BOARD_BEAT_USAGE: --seat must match /^[a-z0-9_-]+$/\n');
    return 2;
  }
  const result = await emitBoardBeat(opts);
  if (opts.json) {
    process.stdout.write(JSON.stringify(result) + '\n');
  } else if (!result.ok && result.error) {
    process.stderr.write(`EXO_BOARD_BEAT_FAIL: ${result.error}\n`);
  } else if (result.posted) {
    process.stdout.write(`EXO_BOARD_BEAT_OK: ${result.payload.kind}/${result.payload.action} tag=${result.payload.tag || ''} http=${result.httpStatus}\n`);
  }
  if (!result.ok && (opts.requireBoard || process.env.EXO_BOARD_STRICT === '1')) {
    return 1;
  }
  return result.ok ? 0 : 0;
}

const invoked = Boolean(process.argv[1]) && path.basename(process.argv[1]) === 'emit-board-beat.mjs';
if (invoked) {
  runCli().then((code) => process.exit(code));
}
