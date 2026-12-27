// Ponder: cheap-first cross-correlation of open cards (#389).
// Zero model calls, zero network. Reads a cards file, ranks overlapping pairs,
// and writes at most one short connection note when --write is passed.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chicagoParts } from './pulsar-game.mjs';

export const DEFAULT_OUT = 'docs/reflections/ponder';
export const DEFAULT_LEDGER = '.xray/state/ponder-ledger.json';
export const DEFAULT_MIN_SCORE = 2;
export const DEFAULT_COOLDOWN_HOURS = 24;
export const WEIGHTS = Object.freeze({ files: 4, plates: 3, skills: 3, terms: 1 });
export const SOURCE = 'grok-bot ponder';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'any', 'can', 'had', 'her', 'was', 'one',
  'our', 'out', 'has', 'have', 'him', 'his', 'how', 'its', 'may', 'new', 'now', 'old', 'see', 'two',
  'way', 'who', 'did', 'get', 'let', 'put', 'say', 'she', 'too', 'use', 'with', 'that', 'this',
  'from', 'they', 'them', 'then', 'than', 'were', 'been', 'will', 'would', 'should', 'could',
  'into', 'onto', 'over', 'under', 'after', 'before', 'about', 'again', 'also', 'each', 'more',
  'most', 'other', 'some', 'such', 'only', 'same', 'when', 'where', 'which', 'while', 'what',
  'why', 'your', 'their', 'there', 'these', 'those', 'here', 'does', 'done', 'being', 'because',
  'between', 'both', 'just', 'like', 'make', 'made', 'must', 'need', 'needs', 'per', 'via', 'off',
  'yet', 'still', 'every', 'without', 'within', 'card', 'cards', 'issue', 'issues',
]);

export const USAGE = `usage: grok-bot ponder --cards <path|-> [options]

Cheap-first cross-correlation across open cards. Finds the top pair of open cards
that share files, plates, skills, or key terms, and prints one short connection note.
With --write, skips pairs already written or cooling down and writes the highest-ranked
remaining pair. Note dates use America/Chicago time.
Dry-run by default: nothing is written unless --write is passed.

options:
  --cards <path|->        JSON array of cards, or { "cards": [...] }; "-" reads stdin (required)
  --out <dir>             note directory (default ${DEFAULT_OUT})
  --ledger <path>         no-spam ledger (default ${DEFAULT_LEDGER})
  --write                 write the note and update the ledger
  --json                  print structured JSON on stdout
  --min-score <n>         minimum pair score (default ${DEFAULT_MIN_SCORE})
  --cooldown-hours <n>    hours before a changed pair may be written again (default ${DEFAULT_COOLDOWN_HOURS})
  --help, -h              show this help
`;

class PonderError extends Error {}

function fail(message) {
  throw new PonderError(message);
}

export function cardKey(card) {
  if (!card || typeof card !== 'object') return '';
  if (typeof card.key === 'string' && card.key.trim()) return card.key.trim().toLowerCase();
  if (card.repo && card.number != null && card.number !== '') {
    return `${String(card.repo).trim().toLowerCase()}#${card.number}`;
  }
  if (typeof card.url === 'string' && card.url.trim()) return card.url.trim().toLowerCase();
  if (typeof card.id === 'string' && card.id.trim()) return card.id.trim().toLowerCase();
  if (typeof card.id === 'number') return String(card.id);
  return '';
}

export function isOpenCard(card) {
  if (!card || typeof card !== 'object') return false;
  const state = String(card.state || '').toLowerCase();
  const stage = String(card.stage || '').toLowerCase();
  const status = String(card.status || '').toLowerCase();
  if (['closed', 'merged', 'done'].includes(state)) return false;
  if (['closed', 'merged', 'done'].includes(stage)) return false;
  if (['closed', 'merged', 'done'].includes(status)) return false;
  if (card.merged === true || card.closed === true) return false;
  if (card.merged_at || card.closed_at) return false;
  const beats = Array.isArray(card.beats) ? card.beats : [];
  return !beats.some((beat) => {
    const what = String((beat && (beat.what || beat.kind)) || '').toLowerCase();
    return what === 'merged' || what.startsWith('merged ');
  });
}

function toList(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((item) => toList(item));
  if (typeof value === 'object') {
    const named = value.path || value.name || value.file || value.id;
    return named == null ? [] : [String(named)];
  }
  return String(value).split(/[\n,]/);
}

function normalizePath(value) {
  return String(value)
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function normalizeLabel(value) {
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

function sortedUnique(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token) && !STOPWORDS.has(token));
}

export function extractSignals(card) {
  const files = sortedUnique(toList(card.files).map(normalizePath));
  const plates = sortedUnique(toList(card.plates).map(normalizeLabel));
  const skills = sortedUnique(toList(card.skills).map(normalizeLabel));
  const textParts = [card.title, card.body, card.summary, card.description, ...toList(card.terms), ...toList(card.labels)]
    .filter((part) => typeof part === 'string' || typeof part === 'number')
    .map(String);
  const terms = sortedUnique(textParts.flatMap((part) => tokenize(part)));
  return { files, plates, skills, terms };
}

function intersect(a, b) {
  const set = new Set(b);
  return a.filter((item) => set.has(item));
}

export function pairKeyOf(a, b) {
  return [a, b].sort().join('::');
}

export function scorePair(a, b) {
  const shared = {
    files: intersect(a.signals.files, b.signals.files),
    plates: intersect(a.signals.plates, b.signals.plates),
    skills: intersect(a.signals.skills, b.signals.skills),
    terms: intersect(a.signals.terms, b.signals.terms),
  };
  const score =
    WEIGHTS.files * shared.files.length +
    WEIGHTS.plates * shared.plates.length +
    WEIGHTS.skills * shared.skills.length +
    WEIGHTS.terms * shared.terms.length;
  return { shared, score };
}

export function signalHashOf(pairKey, shared) {
  const canonical = JSON.stringify({
    pairKey,
    files: [...shared.files].sort(),
    plates: [...shared.plates].sort(),
    skills: [...shared.skills].sort(),
    terms: [...shared.terms].sort(),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function comparePairs(x, y) {
  return (
    y.score - x.score ||
    y.shared.files.length - x.shared.files.length ||
    y.shared.plates.length - x.shared.plates.length ||
    y.shared.skills.length - x.shared.skills.length ||
    (x.pairKey < y.pairKey ? -1 : x.pairKey > y.pairKey ? 1 : 0)
  );
}

function cardRef(card) {
  const url = typeof card.url === 'string' && card.url.trim() ? card.url.trim() : '';
  return url ? `${card.key} (${url})` : card.key;
}

function listOrNone(values) {
  return values.length ? values.join(', ') : 'none';
}

export function connectionNote(pair) {
  const s = pair.shared;
  return (
    `These connect because ${cardRef(pair.a)} and ${cardRef(pair.b)} share ` +
    `${s.files.length} file(s), ${s.plates.length} plate(s), ${s.skills.length} skill(s), and ${s.terms.length} term(s) ` +
    `(score ${pair.score}). ` +
    `Shared files: ${listOrNone(s.files)}. Shared plates: ${listOrNone(s.plates)}. ` +
    `Shared skills: ${listOrNone(s.skills)}. Shared terms: ${listOrNone(s.terms)}.`
  );
}

export function parseCards(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    fail(`ponder: cards input is not valid JSON (${err instanceof Error ? err.message : String(err)})`);
  }
  const cards = Array.isArray(data) ? data : data && typeof data === 'object' && Array.isArray(data.cards) ? data.cards : null;
  if (!cards) fail('ponder: cards input must be a JSON array or an object with a "cards" array');
  cards.forEach((card, index) => {
    if (!card || typeof card !== 'object' || Array.isArray(card)) fail(`ponder: card at index ${index} is not an object`);
  });
  return cards;
}

export function rankPairs(cards, minScore) {
  const open = [];
  const seen = new Set();
  for (const card of cards) {
    if (!isOpenCard(card)) continue;
    const key = cardKey(card);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    open.push({ key, url: typeof card.url === 'string' ? card.url.trim() : '', signals: extractSignals(card) });
  }
  const pairs = [];
  for (let i = 0; i < open.length; i += 1) {
    for (let j = i + 1; j < open.length; j += 1) {
      const a = open[i];
      const b = open[j];
      if (a.key === b.key) continue;
      const { shared, score } = scorePair(a, b);
      if (score < minScore || score <= 0) continue;
      const [first, second] = [a, b].sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
      const pairKey = pairKeyOf(a.key, b.key);
      pairs.push({ a: first, b: second, pairKey, shared, score, signalHash: signalHashOf(pairKey, shared) });
    }
  }
  pairs.sort(comparePairs);
  return { openCount: open.length, pairs };
}

function readLedger(ledgerPath) {
  let text;
  try {
    text = fs.readFileSync(ledgerPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return {};
    fail(`ponder: cannot read ledger ${ledgerPath}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    fail(`ponder: ledger ${ledgerPath} is not valid JSON`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(`ponder: ledger ${ledgerPath} must be a JSON object`);
  return data;
}

export function suppressionFor(entry, signalHash, nowMs, cooldownHours) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.signalHash === signalHash) return 'duplicate';
  const last = Date.parse(String(entry.lastWrittenAt || ''));
  if (Number.isFinite(last) && nowMs - last < cooldownHours * 3600 * 1000) return 'cooldown';
  return null;
}

export function slugFor(pairKey) {
  const slug = pairKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'pair';
}

function yamlString(value) {
  return JSON.stringify(String(value));
}

function yamlList(name, values) {
  if (!values.length) return [`  ${name}: []`];
  return [`  ${name}:`, ...values.map((value) => `    - ${yamlString(value)}`)];
}

export function renderNote(pair, date) {
  const lines = [
    '---',
    `date: ${yamlString(date)}`,
    `pair: ${yamlString(pair.pairKey)}`,
    `score: ${pair.score}`,
    `signalHash: ${yamlString(pair.signalHash)}`,
    'shared:',
    ...yamlList('files', pair.shared.files),
    ...yamlList('plates', pair.shared.plates),
    ...yamlList('skills', pair.shared.skills),
    ...yamlList('terms', pair.shared.terms),
    `source: ${yamlString(SOURCE)}`,
    '---',
    '',
    connectionNote(pair),
    '',
  ];
  return lines.join('\n');
}

function writeAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, filePath);
}

function parseNumberFlag(name, raw, { min }) {
  if (raw == null || raw === '' || String(raw).startsWith('--')) fail(`ponder: ${name} needs a number`);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) fail(`ponder: ${name} must be a number >= ${min} (got ${raw})`);
  return value;
}

export function parseArgs(argv) {
  const opts = {
    cards: null,
    out: DEFAULT_OUT,
    ledger: DEFAULT_LEDGER,
    write: false,
    json: false,
    minScore: DEFAULT_MIN_SCORE,
    cooldownHours: DEFAULT_COOLDOWN_HOURS,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    let arg = argv[i];
    let inline = null;
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq > 2) {
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const takeValue = () => {
      if (inline != null) return inline;
      const next = argv[i + 1];
      if (next == null) fail(`ponder: ${arg} needs a value`);
      i += 1;
      return next;
    };
    switch (arg) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--cards':
        opts.cards = takeValue();
        break;
      case '--out':
        opts.out = takeValue();
        break;
      case '--ledger':
        opts.ledger = takeValue();
        break;
      case '--write':
        if (inline != null) fail('ponder: --write takes no value');
        opts.write = true;
        break;
      case '--json':
        if (inline != null) fail('ponder: --json takes no value');
        opts.json = true;
        break;
      case '--min-score':
        opts.minScore = parseNumberFlag('--min-score', takeValue(), { min: 0 });
        break;
      case '--cooldown-hours':
        opts.cooldownHours = parseNumberFlag('--cooldown-hours', takeValue(), { min: 0 });
        break;
      default:
        fail(`ponder: unknown argument ${arg}`);
    }
  }
  return opts;
}

function readCardsInput(cardsArg, io) {
  if (cardsArg == null || cardsArg === '') fail('ponder: --cards <path|-> is required');
  if (cardsArg === '-') {
    if (typeof io.stdin === 'string') return io.stdin;
    try {
      return fs.readFileSync(0, 'utf8');
    } catch {
      fail('ponder: cannot read cards from stdin');
    }
  }
  const file = path.resolve(io.cwd, cardsArg);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    fail(`ponder: cannot read cards file ${cardsArg}`);
  }
}

function publicPair(pair) {
  if (!pair) return null;
  return {
    pairKey: pair.pairKey,
    cards: [
      { key: pair.a.key, url: pair.a.url || null },
      { key: pair.b.key, url: pair.b.url || null },
    ],
    score: pair.score,
    shared: pair.shared,
    signalHash: pair.signalHash,
    note: connectionNote(pair),
  };
}

export function runPonder(opts, io = {}) {
  const cwd = io.cwd || process.cwd();
  const now = io.now instanceof Date ? io.now : io.now != null ? new Date(io.now) : new Date();
  const cards = parseCards(readCardsInput(opts.cards, { cwd, stdin: io.stdin }));
  const { openCount, pairs } = rankPairs(cards, opts.minScore);
  let top = pairs[0] || null;
  const result = {
    hit: !!top,
    topPair: publicPair(top),
    openCards: openCount,
    pairsConsidered: pairs.length,
    minScore: opts.minScore,
    dryRun: !opts.write,
    suppressed: null,
    written: null,
    ledgerUpdated: false,
  };
  if (!top || !opts.write) return result;

  const ledgerPath = path.resolve(cwd, opts.ledger);
  const ledger = readLedger(ledgerPath);
  const suppression = (pair) => suppressionFor(ledger[pair.pairKey], pair.signalHash, now.getTime(), opts.cooldownHours);
  const selected = pairs.find((pair) => !suppression(pair));
  if (!selected) {
    result.suppressed = suppression(top);
    return result;
  }
  top = selected;
  result.topPair = publicPair(top);
  const local = chicagoParts(now.getTime());
  const date = `${String(local.year).padStart(4, '0')}-${String(local.month).padStart(2, '0')}-${String(local.day).padStart(2, '0')}`;
  const notePath = path.resolve(cwd, opts.out, `${date}-${slugFor(top.pairKey)}.md`);
  writeAtomic(notePath, renderNote(top, date));
  ledger[top.pairKey] = { lastWrittenAt: now.toISOString(), signalHash: top.signalHash };
  writeAtomic(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);
  result.written = path.relative(cwd, notePath) || notePath;
  result.ledgerUpdated = true;
  return result;
}

function humanText(result) {
  if (!result.hit) return `ponder: no pair of open cards scores ${result.minScore} or more (${result.openCards} open cards).\n`;
  const lines = [result.topPair.note];
  if (result.suppressed) lines.push(`ponder: not written (${result.suppressed}).`);
  else if (result.written) lines.push(`ponder: wrote ${result.written}`);
  else lines.push('ponder: dry run, nothing written (pass --write to file the note).');
  return `${lines.join('\n')}\n`;
}

export function runPonderCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      stdout.write(USAGE);
      return 0;
    }
    const result = runPonder(opts, io);
    stdout.write(opts.json ? `${JSON.stringify(result, null, 2)}\n` : humanText(result));
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`${message.startsWith('ponder:') ? message : `ponder: ${message}`}\n`);
    return err instanceof PonderError ? 2 : 1;
  }
}
