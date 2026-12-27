// Thin client for the live Bifrost pulsar (0xRayAI/bifrost#175, #176).
// Bifrost owns the holder, score table, lockouts, and hammer. This client keeps no state.
// Node built-ins only. Seat keys and the ingest secret are read, sent, and never printed.

import fs from 'node:fs';
import path from 'node:path';

export const VERDICTS = Object.freeze(['yes', 'no', 'unreviewed']);
export const ACTIONS = Object.freeze(['admit', 'exclude']);
const SEAT_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TIMEOUT_MS = 20000;

export const USAGE = `usage: grok-bot pulsar <status|pass|confer|hammer> [options]

Thin client for the live pulsar on the Bifrost board. The board keeps the holder,
score table, lockouts, and hammer; this command only reads and sends.

commands:
  status                                  show the holder, wave, eligible order, and lockouts
  pass --seat <target>                    hand the pulsar to a seat while nobody holds it
  confer --verdict <yes|no|unreviewed>    record the review seat's wave-end verdict
  hammer --action <admit|exclude> --seat <target>
                                          one override of the last recorded confer

options:
  --url <url>       board URL (default: LIVE_URL)
  --as <seat>       act as this seat, using <SEAT_KEYS_DIR>/<seat>.key
  --ingest          send the owner ingest secret (INGEST_SECRET) instead of a seat key
  --json            print the board's JSON reply on stdout
  --help, -h        show this help

Pass, confer, and hammer need a seat key or the ingest secret. The board decides
who may do what: pass is owner or coordinator, confer is the review seat only,
hammer is owner or review seat and never the current holder.
`;

const SUB_USAGE = {
  status: `usage: grok-bot pulsar status [--url <url>] [--json]

Show who holds the pulsar, the board wave, whether the hold is active, the
eligible order, and any lockouts. Read-only; no key needed.
`,
  pass: `usage: grok-bot pulsar pass --seat <target> [--wave <wave>] [--as <seat>] [--ingest] [--url <url>] [--json]

Hand the pulsar to <target> while nobody holds it. Owner or coordinator only.
--wave is accepted for callers; the board stamps the hold with its own current wave.
`,
  confer: `usage: grok-bot pulsar confer --verdict <yes|no|unreviewed> [--note <text>] [--as <seat>] [--url <url>] [--json]

Record the wave-end verdict on the holder. Review seat only.
--note is accepted for callers; the board does not store a confer note.
`,
  hammer: `usage: grok-bot pulsar hammer --action <admit|exclude> --seat <target> [--reason <text>] [--as <seat>] [--ingest] [--url <url>] [--json]

One override of the last recorded confer: admit gives <target> the pulsar,
exclude passes over <target>. Owner or review seat, never the current holder.
--reason is accepted for callers; the board does not store a hammer reason.
`,
};

const VALUE_FLAGS = new Set(['--url', '--seat', '--wave', '--as', '--verdict', '--note', '--action', '--reason']);
const BOOL_FLAGS = new Set(['--json', '--ingest', '--help', '-h']);
const ALLOWED = {
  status: new Set(['--url', '--json']),
  pass: new Set(['--seat', '--wave', '--as', '--ingest', '--url', '--json']),
  confer: new Set(['--verdict', '--note', '--as', '--ingest', '--url', '--json']),
  hammer: new Set(['--action', '--seat', '--reason', '--as', '--ingest', '--url', '--json']),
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
  const opts = { flags: {}, json: false, ingest: false, help: false };
  let i = 0;
  let sub = null;
  if (argv.length && !argv[i].startsWith('-')) {
    sub = argv[i];
    i += 1;
  }
  for (; i < argv.length; i += 1) {
    const arg = argv[i];
    if (BOOL_FLAGS.has(arg)) {
      if (arg === '--json') opts.json = true;
      else if (arg === '--ingest') opts.ingest = true;
      else opts.help = true;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value == null || (value.startsWith('-') && value !== '-')) fail(`${arg} needs a value`);
      if (Object.prototype.hasOwnProperty.call(opts.flags, arg)) fail(`${arg} given twice`);
      opts.flags[arg] = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) fail(`unknown option ${arg}`);
    fail(`unexpected argument ${arg}`);
  }
  opts.sub = sub;
  return opts;
}

function seatValue(raw, flag) {
  const id = String(raw || '').trim().toLowerCase();
  if (!SEAT_RE.test(id)) fail(`${flag} must be a seat name (lowercase letters, digits, hyphens)`);
  return id;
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

/** Returns headers for a POST. Never includes the secret in any thrown message. */
export function authHeaders(opts, env) {
  const ingestSecret = String(env.INGEST_SECRET || '').trim();
  const as = opts.flags['--as'] != null ? seatValue(opts.flags['--as'], '--as') : '';
  const keysDir = String(env.SEAT_KEYS_DIR || '').trim();
  let key = '';
  if (as && keysDir) key = readTrimmed(path.join(keysDir, `${as}.key`));
  if (opts.ingest) {
    if (!ingestSecret) fail('--ingest needs INGEST_SECRET');
    return { 'X-Live-Ingest': ingestSecret };
  }
  if (key) return { Authorization: `Bearer ${key}` };
  if (ingestSecret) return { 'X-Live-Ingest': ingestSecret };
  if (!as) fail('no auth: pass --as <seat> to use <SEAT_KEYS_DIR>/<seat>.key, or --ingest with INGEST_SECRET');
  if (!keysDir) fail('no auth: SEAT_KEYS_DIR is not set');
  fail(`no auth: no key for seat ${as}`);
}

function buildRequest(opts) {
  const sub = opts.sub;
  if (sub === 'status') return { method: 'GET', path: '/pulsar' };
  if (sub === 'pass') {
    if (opts.flags['--seat'] == null) fail('pass needs --seat <target>');
    return { method: 'POST', path: '/pulsar/pass', body: { seat: seatValue(opts.flags['--seat'], '--seat') } };
  }
  if (sub === 'confer') {
    if (opts.flags['--verdict'] == null) fail('confer needs --verdict <yes|no|unreviewed>');
    const verdict = String(opts.flags['--verdict']).trim().toLowerCase();
    if (!VERDICTS.includes(verdict)) fail('verdict must be yes, no, or unreviewed');
    return { method: 'POST', path: '/pulsar/confer', body: { verdict } };
  }
  if (sub === 'hammer') {
    if (opts.flags['--action'] == null) fail('hammer needs --action <admit|exclude>');
    const action = String(opts.flags['--action']).trim().toLowerCase();
    if (!ACTIONS.includes(action)) fail('action must be admit or exclude');
    if (opts.flags['--seat'] == null) fail('hammer needs --seat <target>');
    return { method: 'POST', path: '/pulsar/hammer', body: { action, seat: seatValue(opts.flags['--seat'], '--seat') } };
  }
  fail(sub ? `unknown command ${sub}` : 'missing command (status, pass, confer, or hammer)');
}

function heldText(view) {
  const h = view && view.holder;
  if (!h || !h.seat) return 'nobody';
  return `${h.seat} (wave ${h.wave || '?'})`;
}

export function summaryText(view) {
  const lines = [];
  lines.push(`holder: ${heldText(view)}`);
  lines.push(`wave: ${view.wave || 'none'}`);
  const state = !view.holder ? 'no holder' : view.active ? 'active' : 'inactive (awaiting confer)';
  lines.push(`hold: ${state}`);
  const order = Array.isArray(view.order) ? view.order : [];
  lines.push(`eligible: ${order.length ? order.map((r) => `${r.seat} (${r.score})`).join(', ') : 'none'}`);
  lines.push(`next: ${view.next || 'none'}`);
  const lockouts = Array.isArray(view.lockouts) ? view.lockouts : [];
  lines.push(
    `lockouts: ${
      lockouts.length
        ? lockouts.map((l) => `${l.seat} until ${l.lockedUntil || '?'}${l.lockedUntilWave ? ` (wave ${l.lockedUntilWave})` : ''}`).join(', ')
        : 'none'
    }`,
  );
  const lc = view.lastConfer;
  if (lc && lc.seat) lines.push(`last confer: ${lc.seat} ${lc.verdict || '?'} (wave ${lc.wave || '?'})`);
  return `${lines.join('\n')}\n`;
}

async function call(base, req, headers) {
  const init = {
    method: req.method,
    headers: { Accept: 'application/json', ...headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (req.body) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(req.body);
  }
  let res;
  try {
    res = await fetch(base + req.path, init);
  } catch (err) {
    const why = err && err.name === 'TimeoutError' ? 'timed out' : 'could not reach the board';
    fail(`${req.method} ${req.path}: ${why}`, 1);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.status < 200 || res.status >= 300) {
    const detail = data && typeof data.error === 'string' ? data.error : res.statusText || 'request failed';
    fail(`${req.method} ${req.path}: board answered ${res.status}: ${detail}`, 1);
  }
  if (!data || typeof data !== 'object') fail(`${req.method} ${req.path}: board reply was not JSON`, 1);
  return { text, data };
}

export async function runPulsarCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  try {
    const opts = parse(argv);
    if (opts.help) {
      stdout.write(opts.sub && SUB_USAGE[opts.sub] ? SUB_USAGE[opts.sub] : USAGE);
      return 0;
    }
    if (opts.sub && !ALLOWED[opts.sub]) fail(`unknown command ${opts.sub}`);
    if (!opts.sub) fail('missing command (status, pass, confer, or hammer)');
    for (const flag of [...Object.keys(opts.flags), ...(opts.ingest ? ['--ingest'] : [])]) {
      if (!ALLOWED[opts.sub].has(flag)) fail(`${flag} is not an option for ${opts.sub}`);
    }
    const req = buildRequest(opts);
    const base = boardUrl(opts, env);
    const headers = req.method === 'POST' ? authHeaders(opts, env) : {};
    const { text, data } = await call(base, req, headers);
    if (opts.json) stdout.write(text.endsWith('\n') ? text : `${text}\n`);
    else stdout.write(summaryText(data));
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`pulsar: ${message}\n`);
    return err instanceof CliError ? err.code : 1;
  }
}
