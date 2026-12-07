'use strict';
// `grok-bot seat-wake <seat>` prints the inbox wake a canonical seat installs.
// The shell block is the first ```bash fence in templates/house/fleet/WAKE-ROUTINE.md
// with <seat> replaced and nothing else in that fence changed.
// house/fleet/WAKE-ROUTINE.md is the 0xRay checkout: it defaults LIVE_URL, fast-forwards
// XRAY_MAIN, and runs house/live/tools/live-inbox. live-inbox itself requires LIVE_URL
// and SEAT_KEYS_DIR and names the template export line, so this command follows the tool
// and the template that ships in the kit.
const fs = require('node:fs');
const path = require('node:path');

const CANONICAL_SEATS = Object.freeze(['forge', 'critic', 'blinky', 'nibbler', 'herald', 'arch1']);
const TEMPLATE_REL = path.join('templates', 'house', 'fleet', 'WAKE-ROUTINE.md');

function usageText() {
  return `usage: grok-bot seat-wake <seat> [--board <url>] [--out <file>]

Print the Bifrost inbox wake for one canonical seat.
The board URL is --board, else BOARD, else LIVE_URL.
Canonical seats: ${CANONICAL_SEATS.join(', ')}.
A missing board URL or any other seat id exits 2.
The printout names WAKE_KEY_<SEAT> and $SEAT_KEYS_DIR/<seat>.key. It does not read or print a key.
`;
}

function wakeKeyEnv(seat) {
  return `WAKE_KEY_${seat.toUpperCase().replace(/-/g, '_')}`;
}

function boardOrigin(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.search || url.hash) return null;
  if (!url.hostname) return null;
  const pathname = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
  return `${url.protocol}//${url.host}${pathname}`;
}

function routineBlock(templateText, seat) {
  const match = templateText.match(/```bash\n([\s\S]*?)\n```/);
  if (!match) return null;
  return match[1].replaceAll('<seat>', seat);
}

function renderSeatWake({ seat, board, routine }) {
  const keyEnv = wakeKeyEnv(seat);
  return [
    `seat: ${seat}`,
    `board: ${board}`,
    `key_env: ${keyEnv}`,
    `seat_key: $SEAT_KEYS_DIR/${seat}.key`,
    'webhook_header: Authorization',
    `webhook_auth: Authorization: Bearer $${keyEnv}`,
    '',
    `# Export LIVE_URL on the line before the block. SEAT_KEYS_DIR is the folder that holds ${seat}.key. The key value stays in that file and in ${keyEnv}.`,
    `export LIVE_URL='${board}'`,
    '',
    `# Routine from templates/house/fleet/WAKE-ROUTINE.md. The seat id in this block is ${seat}. Nothing else in the block is changed.`,
    '```bash',
    routine,
    '```',
    '',
    '# SEAT_WEBHOOKS entry. url is the webhook the seat creates. key_env names the env var. The key is not in this JSON.',
    JSON.stringify({ [seat]: { url: '<webhook url>', key_env: keyEnv } }),
    '',
    `# Verify. GET /healthz needs no auth. wakes.${seat} is ok, fail, no_key, or idle. idle means ${keyEnv} is set and nothing has been sent since the server started. The body has no URL and no key.`,
    `GET ${board}/healthz`,
    '',
  ].join('\n');
}

function leakedSecret(text, env) {
  for (const [name, value] of Object.entries(env || {})) {
    if (typeof value !== 'string' || value.length < 8) continue;
    if (name === 'BOARD' || name === 'LIVE_URL') continue;
    if (!/(KEY|TOKEN|SECRET|PASSWORD|PEM)/i.test(name)) continue;
    if (text.includes(value)) return name;
  }
  return null;
}

function parseArgs(argv) {
  const out = { help: false, seat: '', board: '', outPath: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (arg === '--board' || arg === '--out') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        return { error: `${arg} needs a value` };
      }
      if (arg === '--board') out.board = value;
      else out.outPath = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) return { error: `unknown flag ${arg}` };
    if (out.seat) return { error: `unknown argument ${arg}` };
    out.seat = arg;
  }
  return out;
}

function runSeatWakeCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  const kitRoot = io.kitRoot || path.resolve(__dirname, '..');
  const parsed = parseArgs(argv);
  if (parsed.error) {
    stderr.write(`seat-wake: ${parsed.error}\n`);
    stderr.write(usageText());
    return 2;
  }
  if (parsed.help) {
    stdout.write(usageText());
    return 0;
  }
  const seat = parsed.seat.toLowerCase();
  if (!CANONICAL_SEATS.includes(seat)) {
    const named = parsed.seat ? `${parsed.seat} is not a canonical seat` : 'seat id is required';
    stderr.write(`seat-wake: ${named} (${CANONICAL_SEATS.join(', ')})\n`);
    return 2;
  }
  const rawBoard = [parsed.board, env.BOARD, env.LIVE_URL]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .find((value) => value.length > 0) || '';
  if (!rawBoard) {
    stderr.write('seat-wake: set the board URL with --board, BOARD, or LIVE_URL\n');
    return 2;
  }
  const board = boardOrigin(rawBoard);
  if (!board) {
    stderr.write('seat-wake: board URL must be an http(s) origin with no user, query, or fragment\n');
    return 2;
  }
  const templatePath = path.join(kitRoot, TEMPLATE_REL);
  let templateText;
  try {
    templateText = fs.readFileSync(templatePath, 'utf8');
  } catch {
    stderr.write(`seat-wake: wake routine is missing from this kit (${TEMPLATE_REL})\n`);
    return 1;
  }
  const routine = routineBlock(templateText, seat);
  if (!routine || routine.includes('<seat>')) {
    stderr.write(`seat-wake: wake routine bash block is missing from ${TEMPLATE_REL}\n`);
    return 1;
  }
  const text = renderSeatWake({ seat, board, routine });
  const leak = leakedSecret(text, env);
  if (leak) {
    stderr.write(`seat-wake: refused to print ${leak}\n`);
    return 2;
  }
  if (parsed.outPath) {
    try {
      fs.writeFileSync(parsed.outPath, text, { encoding: 'utf8', mode: 0o644 });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      stderr.write(`seat-wake: could not write ${parsed.outPath} (${message})\n`);
      return 1;
    }
  }
  stdout.write(text);
  return 0;
}

module.exports = {
  CANONICAL_SEATS,
  boardOrigin,
  renderSeatWake,
  routineBlock,
  runSeatWakeCli,
  usageText,
  wakeKeyEnv,
};
