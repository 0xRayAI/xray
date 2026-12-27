import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const bin = path.join(root, 'grok-bot', 'bin', 'grok-bot.js');
const ponderPath = path.join(root, 'grok-bot', 'lib', 'ponder.mjs');

type Run = { status: number | null; stdout: string; stderr: string };

function tmp(): string {
  return mkdtempSync(path.join(tmpdir(), 'ponder-'));
}

function run(args: string[], cwd: string, input?: string): Run {
  const res = spawnSync(process.execPath, [bin, 'ponder', ...args], {
    cwd,
    encoding: 'utf8',
    input: input ?? '',
    env: { ...process.env },
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function cardsFile(dir: string, cards: unknown, name = 'cards.json'): string {
  const file = path.join(dir, name);
  writeFileSync(file, JSON.stringify(cards));
  return file;
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(dir, full));
    }
  };
  walk(dir);
  return out.sort();
}

const A = {
  key: '0xRayAI/xray#1',
  url: 'https://github.com/0xRayAI/xray/issues/1',
  state: 'open',
  title: 'Hotpack wear doctor',
  files: ['src/cli/wear.ts'],
  plates: ['station-card'],
  skills: ['station'],
};
const B = {
  key: '0xRayAI/xray#2',
  url: 'https://github.com/0xRayAI/xray/issues/2',
  state: 'open',
  title: 'Wear validate',
  files: ['./src/cli/wear.ts'],
  plates: ['station-card'],
};

describe('grok-bot ponder (#389)', () => {
  it('is pure ESM with no network, model, or GitHub calls', () => {
    const src = readFileSync(ponderPath, 'utf8');
    for (const banned of ['fetch(', 'http://', 'https://api', 'node:http', 'node:https', 'child_process', 'openai', 'LIVE_URL']) {
      expect(src).not.toContain(banned);
    }
    const pkg = JSON.parse(readFileSync(path.join(root, 'grok-bot', 'package.json'), 'utf8')) as { files: string[] };
    expect(pkg.files).toContain('lib');
    const scripts = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(scripts.scripts['test:grok-bot']).toContain('src/__tests__/unit/grok-bot-ponder.test.ts');
  });

  it('prints help to stdout with exit 0 and empty stderr', () => {
    const dir = tmp();
    for (const flag of ['--help', '-h']) {
      const res = run([flag], dir);
      expect(res.status).toBe(0);
      expect(res.stderr).toBe('');
      expect(res.stdout).toContain('usage: grok-bot ponder --cards <path|->');
      expect(res.stdout).toContain('--write');
    }
    expect(listFiles(dir)).toEqual([]);
  });

  it('reports no hit and writes nothing when open cards share nothing', () => {
    const dir = tmp();
    const file = cardsFile(dir, [
      { key: 'r#1', state: 'open', title: 'alpha', files: ['a.ts'] },
      { key: 'r#2', state: 'open', title: 'bravo', files: ['b.ts'] },
    ]);
    const res = run(['--cards', file, '--json', '--write'], dir);
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');
    const out = JSON.parse(res.stdout);
    expect(out.hit).toBe(false);
    expect(out.topPair).toBeNull();
    expect(out.written).toBeNull();
    expect(existsSync(path.join(dir, 'docs'))).toBe(false);
    expect(existsSync(path.join(dir, '.xray'))).toBe(false);
  });

  it('ignores closed, merged, and done cards', () => {
    const dir = tmp();
    const file = cardsFile(dir, {
      cards: [
        { ...A },
        { ...B, state: 'closed' },
        { ...B, key: '0xRayAI/xray#3', stage: 'done' },
        { ...B, key: '0xRayAI/xray#4', state: 'merged' },
        { ...B, key: '0xRayAI/xray#5', beats: [{ what: 'merged' }] },
      ],
    });
    const res = run(['--cards', file, '--json'], dir);
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out.openCards).toBe(1);
    expect(out.hit).toBe(false);
    expect(out.topPair).toBeNull();
  });

  it('ranks deterministically and keeps only the top pair', async () => {
    const ponder = await import(ponderPath);
    const cards = [
      { key: 'r#b', state: 'open', files: ['x.ts'] },
      { key: 'r#a', state: 'open', files: ['x.ts'] },
      { key: 'r#d', state: 'open', files: ['y.ts'] },
      { key: 'r#c', state: 'open', files: ['y.ts'] },
      { key: 'r#e', state: 'open', files: ['x.ts', 'y.ts'], plates: ['p'] },
      { key: 'r#f', state: 'open', files: ['x.ts', 'y.ts'], plates: ['p'] },
    ];
    const ranked = ponder.rankPairs(cards, 2);
    expect(ranked.pairs[0].pairKey).toBe('r#e::r#f');
    expect(ranked.pairs[0].score).toBe(11);
    // Equal score and equal shared counts: pairKey ascending breaks the tie.
    const tie = ponder.rankPairs(cards.slice(0, 4), 2);
    expect(tie.pairs.map((p: { pairKey: string }) => p.pairKey)).toEqual(['r#a::r#b', 'r#c::r#d']);
    const shuffled = ponder.rankPairs([...cards].reverse(), 2);
    expect(shuffled.pairs.map((p: { pairKey: string }) => p.pairKey)).toEqual(
      ranked.pairs.map((p: { pairKey: string }) => p.pairKey),
    );

    const dir = tmp();
    const file = cardsFile(dir, cards);
    const res = run(['--cards', file, '--json'], dir);
    const out = JSON.parse(res.stdout);
    expect(out.topPair.pairKey).toBe('r#e::r#f');
    expect(out.pairsConsidered).toBe(ranked.pairs.length);
    expect(Array.isArray(out.topPair)).toBe(false);
  });

  it('scores one shared term below the default minimum and two at it', async () => {
    const ponder = await import(ponderPath);
    const one = ponder.rankPairs(
      [
        { key: 'r#1', title: 'ledger rotation' },
        { key: 'r#2', title: 'ledger pruning' },
      ],
      2,
    );
    expect(one.pairs).toHaveLength(0);
    const two = ponder.rankPairs(
      [
        { key: 'r#1', title: 'ledger rotation wake' },
        { key: 'r#2', title: 'ledger pruning wake' },
      ],
      2,
    );
    expect(two.pairs).toHaveLength(1);
    expect(two.pairs[0].score).toBe(2);
    expect(two.pairs[0].shared.terms).toEqual(['ledger', 'wake']);
  });

  it('dry run is the default and does not touch disk', () => {
    const dir = tmp();
    const file = cardsFile(dir, [A, B]);
    const before = listFiles(dir);
    const res = run(['--cards', file], dir);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('These connect because');
    expect(res.stdout).toContain('dry run');
    expect(listFiles(dir)).toEqual(before);
  });

  it('--write files one note with the frontmatter schema and a ledger entry', () => {
    const dir = tmp();
    const file = cardsFile(dir, { cards: [A, B] });
    const res = run(['--cards', file, '--write', '--json'], dir);
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');
    const out = JSON.parse(res.stdout);
    expect(out.hit).toBe(true);
    expect(out.dryRun).toBe(false);
    expect(out.written).toMatch(/^docs\/reflections\/ponder\/\d{4}-\d{2}-\d{2}-0xrayai-xray-1-0xrayai-xray-2\.md$/);

    const note = readFileSync(path.join(dir, out.written), 'utf8');
    const fm = note.split('---\n')[1];
    expect(note.startsWith('---\n')).toBe(true);
    expect(fm).toMatch(/^date: "\d{4}-\d{2}-\d{2}"$/m);
    expect(fm).toContain('pair: "0xrayai/xray#1::0xrayai/xray#2"');
    expect(fm).toContain('score: 8');
    expect(fm).toContain('  files:\n    - "src/cli/wear.ts"');
    expect(fm).toContain('  plates:\n    - "station-card"');
    expect(fm).toContain('  skills: []');
    expect(fm).toContain('  terms:\n    - "wear"');
    expect(fm).toContain('source: "grok-bot ponder"');
    const body = note.split('---\n')[2];
    expect(body).toContain('These connect because');
    expect(body).toContain('https://github.com/0xRayAI/xray/issues/1');
    expect(body).toContain('https://github.com/0xRayAI/xray/issues/2');

    const expectedHash = createHash('sha256')
      .update(
        JSON.stringify({
          pairKey: '0xrayai/xray#1::0xrayai/xray#2',
          files: ['src/cli/wear.ts'],
          plates: ['station-card'],
          skills: [],
          terms: ['wear'],
        }),
      )
      .digest('hex');
    expect(fm).toContain(`signalHash: "${expectedHash}"`);
    expect(out.topPair.signalHash).toBe(expectedHash);

    const ledger = JSON.parse(readFileSync(path.join(dir, '.xray/state/ponder-ledger.json'), 'utf8'));
    expect(Object.keys(ledger)).toEqual(['0xrayai/xray#1::0xrayai/xray#2']);
    expect(ledger['0xrayai/xray#1::0xrayai/xray#2'].signalHash).toBe(expectedHash);
    expect(Number.isFinite(Date.parse(ledger['0xrayai/xray#1::0xrayai/xray#2'].lastWrittenAt))).toBe(true);
    expect(readdirSync(path.join(dir, 'docs/reflections/ponder'))).toHaveLength(1);
  });

  it('suppresses duplicates and cooldown, then writes again after cooldown with changed signals', () => {
    const dir = tmp();
    const file = cardsFile(dir, [A, B]);
    expect(run(['--cards', file, '--write', '--json'], dir).status).toBe(0);
    const ledgerPath = path.join(dir, '.xray/state/ponder-ledger.json');
    const noteDir = path.join(dir, 'docs/reflections/ponder');
    const firstLedger = readFileSync(ledgerPath, 'utf8');

    const dup = run(['--cards', file, '--write', '--json'], dir);
    expect(dup.status).toBe(0);
    expect(JSON.parse(dup.stdout).suppressed).toBe('duplicate');
    expect(readFileSync(ledgerPath, 'utf8')).toBe(firstLedger);

    // Changed signals, still inside the 24h cooldown.
    const changed = cardsFile(dir, [A, { ...B, skills: ['station'] }], 'changed.json');
    const cool = run(['--cards', changed, '--write', '--json'], dir);
    expect(cool.status).toBe(0);
    expect(JSON.parse(cool.stdout).suppressed).toBe('cooldown');
    expect(readFileSync(ledgerPath, 'utf8')).toBe(firstLedger);

    // Same signals after the cooldown has expired: still a duplicate.
    const ledger = JSON.parse(firstLedger);
    const key = '0xrayai/xray#1::0xrayai/xray#2';
    ledger[key].lastWrittenAt = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    writeFileSync(ledgerPath, JSON.stringify(ledger));
    const oldDup = run(['--cards', file, '--write', '--json'], dir);
    expect(JSON.parse(oldDup.stdout).suppressed).toBe('duplicate');

    // Changed signals after cooldown: write and update the ledger.
    const before = JSON.parse(readFileSync(ledgerPath, 'utf8'))[key].signalHash;
    const post = run(['--cards', changed, '--write', '--json'], dir);
    expect(post.status).toBe(0);
    const postOut = JSON.parse(post.stdout);
    expect(postOut.suppressed).toBeNull();
    expect(postOut.written).toBeTruthy();
    const after = JSON.parse(readFileSync(ledgerPath, 'utf8'))[key];
    expect(after.signalHash).not.toBe(before);
    expect(Date.now() - Date.parse(after.lastWrittenAt)).toBeLessThan(60_000);
    expect(readdirSync(noteDir).length).toBeGreaterThanOrEqual(1);
    const written = readFileSync(path.join(dir, postOut.written), 'utf8');
    expect(written).toContain('  skills:\n    - "station"');
  });

  it('honors --cooldown-hours 0 for changed signals', () => {
    const dir = tmp();
    const file = cardsFile(dir, [A, B]);
    run(['--cards', file, '--write'], dir);
    const changed = cardsFile(dir, [A, { ...B, skills: ['station'] }], 'changed.json');
    const res = run(['--cards', changed, '--write', '--json', '--cooldown-hours', '0'], dir);
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout).suppressed).toBeNull();
  });

  it('reads cards from stdin and keeps --json stdout parseable with empty stderr', () => {
    const dir = tmp();
    const res = run(['--cards', '-', '--json'], dir, JSON.stringify([A, B]));
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');
    const out = JSON.parse(res.stdout);
    expect(out.hit).toBe(true);
    expect(out.topPair.pairKey).toBe('0xrayai/xray#1::0xrayai/xray#2');
    expect(listFiles(dir)).toEqual([]);
  });

  it('fails closed on missing or malformed input and invalid flags', () => {
    const dir = tmp();
    const cases: Array<{ args: string[]; input?: string }> = [
      { args: [] },
      { args: ['--cards', 'missing.json'] },
      { args: ['--cards', '-'], input: '{bad' },
      { args: ['--cards', '-'], input: '{"nope": 1}' },
      { args: ['--cards', '-'], input: '[1, 2]' },
      { args: ['--cards', '-', '--min-score', 'abc'], input: '[]' },
      { args: ['--cards', '-', '--min-score', '-1'], input: '[]' },
      { args: ['--cards', '-', '--cooldown-hours', '-2'], input: '[]' },
      { args: ['--cards', '-', '--cooldown-hours'], input: '[]' },
      { args: ['--cards', '-', '--bogus'], input: '[]' },
    ];
    for (const c of cases) {
      const res = run([...c.args, '--write'], dir, c.input);
      expect(res.status, c.args.join(' ')).not.toBe(0);
      expect(res.stdout, c.args.join(' ')).toBe('');
      expect(res.stderr, c.args.join(' ')).toMatch(/^ponder: /);
    }
    expect(existsSync(path.join(dir, 'docs'))).toBe(false);
    expect(existsSync(path.join(dir, '.xray'))).toBe(false);
  });

  it('fails closed on a corrupt ledger instead of overwriting it', () => {
    const dir = tmp();
    const file = cardsFile(dir, [A, B]);
    mkdirSync(path.join(dir, '.xray/state'), { recursive: true });
    writeFileSync(path.join(dir, '.xray/state/ponder-ledger.json'), '{nope');
    const res = run(['--cards', file, '--write'], dir);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('ledger');
    expect(readFileSync(path.join(dir, '.xray/state/ponder-ledger.json'), 'utf8')).toBe('{nope');
    expect(existsSync(path.join(dir, 'docs'))).toBe(false);
  });

  it('adds the Voice-approved ponder row to the lexicon', () => {
    const lex = readFileSync(path.join(root, 'grok-bot', 'LEXICON.md'), 'utf8');
    expect(lex).toContain(
      '| **ponder** | Practices | Cheap-first cross-correlation pass across open cards: checks shared files, plates, skills, or key terms, ranks overlaps, and writes one short connection note to docs/reflections/ponder/ when a pair hits. |',
    );
  });
});

describe('grok-bot ponder fall-through and Chicago date (#1539)', () => {
  const NOW = '2026-12-27T03:30:00Z'; // 2026-12-26 21:30 America/Chicago
  const top = [
    { key: 'a', files: ['x.ts', 'y.ts'] },
    { key: 'b', files: ['x.ts', 'y.ts'] },
  ];
  const second = [
    { key: 'c', files: ['z.ts'] },
    { key: 'd', files: ['z.ts'] },
  ];
  const third = [
    { key: 'e', plates: ['shared-plate'] },
    { key: 'f', plates: ['shared-plate'] },
  ];
  const changedTop = [
    { key: 'a', files: ['x.ts', 'y.ts', 'w.ts'] },
    { key: 'b', files: ['x.ts', 'y.ts', 'w.ts'] },
  ];

  async function setup(cards: unknown[]) {
    const ponder = await import(ponderPath);
    const dir = tmp();
    const args = ['--cards', 'cards.json', '--out', 'out', '--ledger', 'ledger.json', '--write'];
    const setCards = (next: unknown[]) => cardsFile(dir, next);
    setCards(cards);
    const cli = (now: string | Date = NOW, json = true) => {
      let stdout = '';
      let stderr = '';
      const status = ponder.runPonderCli([...args, ...(json ? ['--json'] : [])], {
        cwd: dir,
        now,
        stdout: { write: (s: string) => { stdout += s; } },
        stderr: { write: (s: string) => { stderr += s; } },
      }) as number;
      return { status, stdout, stderr };
    };
    const ledger = () => JSON.parse(readFileSync(path.join(dir, 'ledger.json'), 'utf8'));
    const notes = () => (existsSync(path.join(dir, 'out')) ? readdirSync(path.join(dir, 'out')).sort() : []);
    return { ponder, dir, setCards, cli, ledger, notes };
  }

  it.each(['duplicate', 'cooldown'] as const)('falls through a %s top pair and writes only the next eligible pair', async (reason) => {
    const t = await setup(top);
    const first = t.cli();
    expect(first.status).toBe(0);
    const firstPath = path.join(t.dir, JSON.parse(first.stdout).written);
    const firstLedger = t.ledger();
    const firstNote = readFileSync(firstPath, 'utf8');
    const firstNotes = t.notes();

    const cards = [...third, ...second, ...(reason === 'cooldown' ? changedTop : top)];
    t.setCards(cards);
    const ranked = t.ponder.rankPairs(cards, 2).pairs;
    expect(ranked.map((p: { pairKey: string }) => p.pairKey)).toEqual(['a::b', 'c::d', 'e::f']);
    expect(t.ponder.suppressionFor(firstLedger['a::b'], ranked[0].signalHash, Date.parse(NOW), 24)).toBe(reason);

    const later = '2026-12-27T03:45:00.000Z';
    const res = t.cli(later);
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');
    const out = JSON.parse(res.stdout);
    expect(out.hit).toBe(true);
    expect(out.suppressed).toBeNull();
    expect(out.topPair.pairKey).toBe('c::d');
    expect(out.written).toMatch(/^out\/\d{4}-\d{2}-\d{2}-c-d\.md$/);
    expect(out.ledgerUpdated).toBe(true);
    expect(out.pairsConsidered).toBe(3);
    expect(t.notes()).toEqual([...firstNotes, path.basename(out.written)].sort());
    expect(readFileSync(path.join(t.dir, out.written), 'utf8')).toContain('pair: "c::d"');
    expect(readFileSync(firstPath, 'utf8')).toBe(firstNote);
    expect(t.ledger()).toEqual({
      ...firstLedger,
      'c::d': { lastWrittenAt: later, signalHash: ranked[1].signalHash },
    });

    // The next run skips both suppressed pairs and writes only the third.
    const next = t.cli(later, false);
    expect(next.status).toBe(0);
    expect(next.stdout).toContain('e and f share');
    expect(next.stdout).toMatch(/ponder: wrote out\/\d{4}-\d{2}-\d{2}-e-f\.md/);
    expect(t.notes()).toHaveLength(3);
    expect(Object.keys(t.ledger()).sort()).toEqual(['a::b', 'c::d', 'e::f']);
  });

  it.each(['duplicate', 'cooldown'] as const)('writes nothing when all pairs are suppressed and reports the top pair (%s)', async (reason) => {
    const t = await setup([...top, ...second]);
    // Seed both pairs directly so this case is independent of fall-through.
    const ranked = t.ponder.rankPairs([...top, ...second], 2).pairs;
    const seed: Record<string, { lastWrittenAt: string; signalHash: string }> = {};
    for (const pair of ranked) seed[pair.pairKey] = { lastWrittenAt: NOW, signalHash: pair.signalHash };
    // Give the lower pair the opposite suppression reason to prove the top pair's reason wins.
    if (reason === 'duplicate') seed['c::d'].signalHash = 'previous-signal';
    else seed['a::b'].signalHash = 'previous-signal';
    const ledgerPath = path.join(t.dir, 'ledger.json');
    const before = JSON.stringify(seed);
    writeFileSync(ledgerPath, before);

    const res = t.cli();
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');
    const out = JSON.parse(res.stdout);
    expect(out.suppressed).toBe(reason);
    expect(out.topPair.pairKey).toBe('a::b');
    expect(out.written).toBeNull();
    expect(out.ledgerUpdated).toBe(false);
    expect(readFileSync(ledgerPath, 'utf8')).toBe(before);
    expect(t.notes()).toEqual([]);

    const human = t.cli(NOW, false);
    expect(human.status).toBe(0);
    expect(human.stdout).toContain(`ponder: not written (${reason}).`);
    expect(readFileSync(ledgerPath, 'utf8')).toBe(before);
    expect(t.notes()).toEqual([]);
  });

  it.each([
    ['2026-12-27T03:30:00Z', '2026-12-26'], // winter evening, CST
    ['2026-12-27T05:59:59Z', '2026-12-26'],
    ['2026-12-27T06:00:00Z', '2026-12-27'], // Chicago midnight
    ['2026-07-02T04:30:00Z', '2026-07-01'], // summer evening, CDT
    ['2026-07-02T05:00:00Z', '2026-07-02'],
  ])('dates the note in America/Chicago at %s', async (now, expected) => {
    const t = await setup(top);
    const res = t.cli(new Date(now));
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');
    const out = JSON.parse(res.stdout);
    expect(out.written).toBe(`out/${expected}-a-b.md`);
    expect(t.notes()).toEqual([`${expected}-a-b.md`]);
    expect(readFileSync(path.join(t.dir, out.written), 'utf8')).toContain(`\ndate: "${expected}"\n`);
    // Ledger timestamps remain absolute UTC instants for cooldown calculations.
    expect(t.ledger()['a::b'].lastWrittenAt).toBe(new Date(now).toISOString());
  });
});
