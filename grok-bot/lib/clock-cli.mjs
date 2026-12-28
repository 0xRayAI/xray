// Thin client for the Bifrost Earpiece beat clock (0xRayAI/xray#607, Pass 1).
// Bifrost owns the clock state and the ring buffer. This client keeps no state between runs.
// Node built-ins only. Seat keys and the ingest secret are read, sent, and never printed.
// Clock reads and pushes never wake a seat: the board serves /clock by poll only.

import fs from 'node:fs';
import path from 'node:path';

export const SECTIONS = Object.freeze(['intro', 'verse', 'build', 'drop', 'break', 'outro']);
export const MAX_BODY_BYTES = 4096;
export const MAX_ACCENTS = 16;
const DEFAULT_SEAT = 'sound';
const SEAT_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const METER_RE = /^\d{1,2}\/\d{1,2}$/;
const WAVE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const TIMEOUT_MS = 20000;
const DEFAULT_INTERVAL_MS = 1000;
const MIN_INTERVAL_MS = 50;

export const USAGE = `usage: grok-bot clock <status|push|watch> [options]

Thin client for the Earpiece beat clock on the Bifrost board. Sound publishes a
tiny JSON beat and syncopation state; seats read or watch it. No raw audio ever
crosses the board, and clock ticks never wake a seat.

commands:
  status                                  show the latest beat, section, wave, and syncopation
  push                                    publish a beat state (sound seat key or owner ingest)
  watch                                   poll ?sinceTick=<n> and log bar, beat, section, kick, drop changes

options:
  --url <url>       board URL (default: LIVE_URL)
  --seat <seat>     seat whose <SEAT_KEYS_DIR>/<seat>.key is sent (push default: sound)
  --ingest          push with the owner ingest secret (INGEST_SECRET) instead of a seat key
  --json            print the board's JSON reply (watch: one JSON line per change)
  --help, -h        show this help
`;

const SUB_USAGE = {
  status: `usage: grok-bot clock status [--since-tick <n>] [--seat <seat>] [--url <url>] [--json]

Read GET /clock. With --since-tick <n>, ask only for ring hits newer than tick n.
A seat key is sent only when --seat <seat> names one (for boards that gate reads).
`,
  push: `usage: grok-bot clock push --bpm <n> --meter <n/n> --bar <n> --beat <n> --section <s>
                          [--playing true|false] [--kick] [--drop] [--position-ms <n>]
                          [--wave <w>] [--syncopation '<json>'] [--seat <seat>] [--ingest]
                          [--url <url>] [--json]

Publish POST /clock with the seat key from <SEAT_KEYS_DIR>/<seat>.key (default seat: sound),
or with --ingest and INGEST_SECRET. Sections: ${SECTIONS.join(', ')}.
bpm is 20..300, bar is an integer >= 1, and --playing defaults to true.
--syncopation is {"accents":[<=16 numbers in 0..1],"offbeatRatio":0..1,"phase":0..1}.
A body over ${MAX_BODY_BYTES} bytes is refused before it is sent.
`,
  watch: `usage: grok-bot clock watch [--interval-ms <ms>] [--since-tick <n>] [--once | --count <n>]
                            [--seat <seat>] [--log <path>] [--url <url>] [--json]

Poll GET /clock?sinceTick=<last tick> every --interval-ms (default ${DEFAULT_INTERVAL_MS}, min ${MIN_INTERVAL_MS}).
Logs the first state and then each bar, beat, section, playing, kick, or drop change.
--count <n> counts polls. Stops after --once, after --count polls, or on SIGINT/SIGTERM.
`,
};

const VALUE_FLAGS = new Set([
  '--url', '--seat', '--since-tick', '--bpm', '--meter', '--bar', '--beat', '--section', '--playing',
  '--position-ms', '--wave', '--syncopation', '--interval-ms', '--count', '--log',
]);
const BOOL_FLAGS = new Set(['--json', '--ingest', '--kick', '--drop', '--once', '--help', '-h']);
const ALLOWED = {
  status: new Set(['--since-tick', '--seat', '--url', '--json']),
  push: new Set([
    '--bpm', '--meter', '--bar', '--beat', '--section', '--playing', '--kick', '--drop', '--position-ms',
    '--wave', '--syncopation', '--seat', '--ingest', '--url', '--json',
  ]),
  watch: new Set(['--interval-ms', '--since-tick', '--once', '--count', '--seat', '--log', '--url', '--json']),
};

class CliError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

function fail(message, code = 2) {
  throw new CliError(message, code);
}

function parse(argv) {
  const opts = { flags: {}, bools: new Set(), help: false, sub: null };
  let i = 0;
  if (argv.length && !argv[i].startsWith('-')) {
    opts.sub = argv[i];
    i += 1;
  }
  for (; i < argv.length; i += 1) {
    const arg = argv[i];
    if (BOOL_FLAGS.has(arg)) {
      if (arg === '--help' || arg === '-h') opts.help = true;
      else if (opts.bools.has(arg)) fail(`${arg} given twice`);
      else opts.bools.add(arg);
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value == null || (value.startsWith('--'))) fail(`${arg} needs a value`);
      if (Object.prototype.hasOwnProperty.call(opts.flags, arg)) fail(`${arg} given twice`);
      opts.flags[arg] = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) fail(`unknown option ${arg}`);
    fail(`unexpected argument ${arg}`);
  }
  return opts;
}

function seatValue(raw, flag) {
  const id = String(raw || '').trim().toLowerCase();
  if (!SEAT_RE.test(id)) fail(`${flag} must be a seat name (lowercase letters, digits, hyphens)`);
  return id;
}

function intValue(raw, flag, min) {
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) fail(`${flag} must be a whole number`);
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < min) fail(`${flag} must be at least ${min}`);
  return n;
}

function numValue(raw, flag, { min = -Infinity, max = Infinity, exclusiveMin = false } = {}) {
  const n = Number(String(raw).trim());
  if (String(raw).trim() === '' || !Number.isFinite(n)) fail(`${flag} must be a number`);
  if (exclusiveMin ? n <= min : n < min) fail(`${flag} must be ${exclusiveMin ? 'greater than' : 'at least'} ${min}`);
  if (n > max) fail(`${flag} must be at most ${max}`);
  return n;
}

function boardUrl(opts, env) {
  const raw = (opts.flags['--url'] || env.LIVE_URL || '').trim();
  if (!raw) fail('no board URL: pass --url or set LIVE_URL');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail('board URL is not a valid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') fail('board URL must be http or https');
  return raw.replace(/\/+$/, '');
}

function readTrimmed(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    return text || '';
  } catch {
    return '';
  }
}

function seatKey(seat, env) {
  const keysDir = String(env.SEAT_KEYS_DIR || '').trim();
  if (!keysDir) return '';
  return readTrimmed(path.join(keysDir, `${seat}.key`));
}

/** Headers for a push. Never includes the secret in any thrown message. */
export function pushAuthHeaders(opts, env) {
  if (opts.bools.has('--ingest')) {
    const ingestSecret = String(env.INGEST_SECRET || '').trim();
    if (!ingestSecret) fail('--ingest needs INGEST_SECRET');
    return { 'X-Live-Ingest': ingestSecret };
  }
  const seat = opts.flags['--seat'] != null ? seatValue(opts.flags['--seat'], '--seat') : DEFAULT_SEAT;
  const key = seatKey(seat, env);
  if (key) return { Authorization: `Bearer ${key}` };
  if (!String(env.SEAT_KEYS_DIR || '').trim()) fail('no auth: SEAT_KEYS_DIR is not set');
  fail(`no auth: no key for seat ${seat}`);
}

/** Optional read auth: a bearer only when --seat names a seat whose key exists. */
export function readAuthHeaders(opts, env) {
  if (opts.flags['--seat'] == null) return {};
  const seat = seatValue(opts.flags['--seat'], '--seat');
  const key = seatKey(seat, env);
  return key ? { Authorization: `Bearer ${key}` } : {};
}

function unitNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    fail(`--syncopation ${name} must be a number in 0..1`);
  }
}

export function parseSyncopation(raw) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    fail('--syncopation must be JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('--syncopation must be a JSON object');
  const keys = Object.keys(value);
  const allowed = new Set(['accents', 'offbeatRatio', 'phase']);
  for (const k of keys) if (!allowed.has(k)) fail(`--syncopation has unknown field ${k}`);
  if (!Array.isArray(value.accents)) fail('--syncopation needs accents (an array)');
  if (value.accents.length > MAX_ACCENTS) fail(`--syncopation accents holds at most ${MAX_ACCENTS} values`);
  value.accents.forEach((a, i) => unitNumber(a, `accents[${i}]`));
  if (!('offbeatRatio' in value)) fail('--syncopation needs offbeatRatio');
  unitNumber(value.offbeatRatio, 'offbeatRatio');
  if (!('phase' in value)) fail('--syncopation needs phase');
  unitNumber(value.phase, 'phase');
  return value;
}

export function buildPushBody(opts) {
  for (const flag of ['--bpm', '--meter', '--bar', '--beat', '--section']) {
    if (opts.flags[flag] == null) fail(`push needs ${flag}`);
  }
  const meter = String(opts.flags['--meter']).trim();
  if (!METER_RE.test(meter)) fail('--meter must look like 4/4');
  const numerator = Number(meter.split('/')[0]);
  const beatMax = Math.min(numerator, 32);
  const beat = intValue(opts.flags['--beat'], '--beat', 1);
  if (beat > beatMax) fail(`--beat must be 1..${beatMax}`);
  let playing = true;
  if (opts.flags['--playing'] != null) {
    const p = String(opts.flags['--playing']).trim().toLowerCase();
    if (p !== 'true' && p !== 'false') fail('--playing must be true or false');
    playing = p === 'true';
  }
  const body = {
    bpm: numValue(opts.flags['--bpm'], '--bpm', { min: 20, max: 300 }),
    meter,
    bar: intValue(opts.flags['--bar'], '--bar', 1),
    beat,
    section: String(opts.flags['--section']).trim().toLowerCase(),
    playing,
  };
  if (!SECTIONS.includes(body.section)) fail(`--section must be one of ${SECTIONS.join(', ')}`);
  if (opts.bools.has('--kick')) body.kick = true;
  if (opts.bools.has('--drop')) body.drop = true;
  if (opts.flags['--position-ms'] != null) body.positionMs = intValue(opts.flags['--position-ms'], '--position-ms', 0);
  if (opts.flags['--wave'] != null) {
    const wave = String(opts.flags['--wave']).trim();
    if (!WAVE_RE.test(wave)) fail('--wave must be a wave id such as W14');
    body.wave = wave;
  }
  if (opts.flags['--syncopation'] != null) {
    if (Buffer.byteLength(opts.flags['--syncopation'], 'utf8') > MAX_BODY_BYTES) fail(`clock payload is over ${MAX_BODY_BYTES} bytes`);
    body.syncopation = parseSyncopation(opts.flags['--syncopation']);
  }
  const text = JSON.stringify(body);
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) fail(`clock payload is over ${MAX_BODY_BYTES} bytes`);
  return text;
}

function clockPath(sinceTick) {
  return sinceTick == null ? '/clock' : `/clock?sinceTick=${sinceTick}`;
}

async function call(base, method, reqPath, headers, body) {
  const init = {
    method,
    headers: { Accept: 'application/json', ...headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (body != null) {
    init.headers['Content-Type'] = 'application/json';
    init.body = body;
  }
  let res;
  try {
    res = await fetch(base + reqPath, init);
  } catch (err) {
    const why = err && err.name === 'TimeoutError' ? 'timed out' : 'could not reach the board';
    fail(`${method} ${reqPath}: ${why}`, 1);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.status >= 300 && res.status < 400) {
    fail(`${method} ${reqPath}: board answered ${res.status} redirect (not followed)`, 1);
  }
  if (res.status < 200 || res.status >= 300) {
    const detail = data && typeof data.error === 'string' ? data.error : res.statusText || 'request failed';
    fail(`${method} ${reqPath}: board answered ${res.status}: ${detail}`, 1);
  }
  if (!data || typeof data !== 'object') fail(`${method} ${reqPath}: board reply was not JSON`, 1);
  return { text, data };
}

function show(value, fallback = '-') {
  return value == null || value === '' ? fallback : String(value);
}

/** The beat inside a board envelope, or the payload when a test double is already flat. */
export function boardBeat(payload) {
  if (payload && typeof payload === 'object' && payload.state && typeof payload.state === 'object' && !Array.isArray(payload.state)) {
    return payload.state;
  }
  return payload && typeof payload === 'object' ? payload : {};
}

/** Ring hits when the board sent some, otherwise the one current beat. */
export function boardFrames(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const source = Array.isArray(payload.ring) ? payload.ring
    : Array.isArray(payload.hits) ? payload.hits
    : Array.isArray(payload.events) ? payload.events
    : null;
  if (source && source.length) return source.filter((hit) => hit && typeof hit === 'object');
  return [boardBeat(payload)];
}

function syncText(sync) {
  if (!sync || typeof sync !== 'object') return 'none';
  const parts = [];
  if (Array.isArray(sync.accents)) parts.push(`accents [${sync.accents.join(',')}]`);
  if (sync.offbeatRatio != null) parts.push(`offbeat ${sync.offbeatRatio}`);
  if (sync.phase != null) parts.push(`phase ${sync.phase}`);
  return parts.length ? parts.join(' ') : 'none';
}

export function summaryLine(view) {
  const shots = [];
  if (view.kick) shots.push('kick');
  if (view.drop) shots.push('drop');
  const parts = [
    `wave ${show(view.wave, 'none')}`,
    `bpm ${show(view.bpm)}`,
    `meter ${show(view.meter)}`,
    `bar:beat ${show(view.bar)}:${show(view.beat)}`,
    `section ${show(view.section)}`,
    `playing ${view.playing === true ? 'yes' : view.playing === false ? 'no' : '-'}`,
    `tick ${show(view.tick)}`,
    `one-shots ${shots.length ? shots.join('+') : 'none'}`,
    `syncopation ${syncText(view.syncopation)}`,
  ];
  return parts.join(' | ');
}

function signature(view) {
  return JSON.stringify([view.bar, view.beat, view.section, view.playing === true, Boolean(view.kick), Boolean(view.drop)]);
}

function tickOf(view, fallback) {
  return Number.isSafeInteger(view.tick) && view.tick >= 0 ? view.tick : fallback;
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal.stopped) return resolve();
    const timer = setTimeout(() => {
      signal.waiters.delete(done);
      resolve();
    }, ms);
    function done() {
      clearTimeout(timer);
      resolve();
    }
    signal.waiters.add(done);
  });
}

async function runWatch(opts, base, headers, io) {
  const stdout = io.stdout;
  const interval = opts.flags['--interval-ms'] != null
    ? intValue(opts.flags['--interval-ms'], '--interval-ms', MIN_INTERVAL_MS)
    : DEFAULT_INTERVAL_MS;
  if (opts.bools.has('--once') && opts.flags['--count'] != null) fail('--once and --count cannot be combined');
  const limit = opts.bools.has('--once') ? 1 : opts.flags['--count'] != null ? intValue(opts.flags['--count'], '--count', 1) : Infinity;
  let since = opts.flags['--since-tick'] != null ? intValue(opts.flags['--since-tick'], '--since-tick', 0) : null;
  const logPath = opts.flags['--log'] || '';
  const json = opts.bools.has('--json');
  const stop = { stopped: false, waiters: new Set() };
  const onSignal = () => {
    stop.stopped = true;
    for (const w of [...stop.waiters]) w();
    stop.waiters.clear();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const emit = (line) => {
    stdout.write(line + '\n');
    if (logPath) fs.appendFileSync(logPath, line + '\n');
  };
  let last = null;
  let polls = 0;
  try {
    while (!stop.stopped && polls < limit) {
      const { data } = await call(base, 'GET', clockPath(since), headers);
      polls += 1;
      const frames = boardFrames(data);
      for (const frame of frames) {
        const sig = signature(frame);
        if (last === null || sig !== last) {
          emit(json ? JSON.stringify(frame) : summaryLine(frame));
          last = sig;
        }
      }
      const newest = frames.length ? frames[frames.length - 1] : boardBeat(data);
      since = tickOf(newest, since);
      if (polls < limit && !stop.stopped) await sleep(interval, stop);
    }
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
  return 0;
}

export async function runClockCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  try {
    const opts = parse(argv);
    if (opts.help) {
      stdout.write(opts.sub && SUB_USAGE[opts.sub] ? SUB_USAGE[opts.sub] : USAGE);
      return 0;
    }
    if (!opts.sub) fail('missing command (status, push, or watch)');
    if (!ALLOWED[opts.sub]) fail(`unknown command ${opts.sub}`);
    for (const flag of [...Object.keys(opts.flags), ...opts.bools]) {
      if (!ALLOWED[opts.sub].has(flag)) fail(`${flag} is not an option for ${opts.sub}`);
    }
    const base = boardUrl(opts, env);
    const json = opts.bools.has('--json');
    if (opts.sub === 'watch') return await runWatch(opts, base, readAuthHeaders(opts, env), { stdout });
    if (opts.sub === 'status') {
      const since = opts.flags['--since-tick'] != null ? intValue(opts.flags['--since-tick'], '--since-tick', 0) : null;
      const { text, data } = await call(base, 'GET', clockPath(since), readAuthHeaders(opts, env));
      stdout.write(json ? (text.endsWith('\n') ? text : `${text}\n`) : `${summaryLine(boardBeat(data))}\n`);
      return 0;
    }
    const body = buildPushBody(opts);
    const { text, data } = await call(base, 'POST', '/clock', pushAuthHeaders(opts, env), body);
    stdout.write(json ? (text.endsWith('\n') ? text : `${text}\n`) : `${summaryLine(boardBeat(data))}\n`);
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`clock: ${message}\n`);
    return err instanceof CliError ? err.code : 1;
  }
}
