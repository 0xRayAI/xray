import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build, proofCheck } from './tree-tool.mjs';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), 'tree-tool.mjs');
const sha = (s) => createHash('sha256').update(s).digest('hex');

function tree(over = {}) {
  return {
    meta: {},
    components: [{
      id: 'C', name: 'One', owner: 'a',
      choices: [{
        id: 'C1', rule: 'R-1', ruleText: 'A title is required.',
        usecases: { main: 'Add a titled item.', alt: ['Press Enter.'], exc: ['Empty title.'] },
        leaves: [{ id: 'L1', path: 'type title > Add', expected: 'rule: one item shows.', gap: null }],
        ...over.choice,
      }],
    }],
  };
}

const leafOf = (t, id = 'L1') => t.components[0].choices[0].leaves.find((l) => l.id === id);

// ---- original behaviour (kept) --------------------------------------------------------
test('a complete choice passes', () => {
  assert.deepEqual(build(tree()), []);
});

test('a choice with no exception path fails', () => {
  const t = tree();
  t.components[0].choices[0].usecases = { main: 'Add a titled item.', alt: [], exc: [] };
  assert.ok(build(t).some((s) => s.includes('no alternate or exception')));
});

test('a walked leaf that does not cite a rule fails', () => {
  const t = tree();
  leafOf(t).expected = 'the screen shows one item';
  assert.ok(build(t).some((s) => s.includes('does not cite a rule')));
});

test('an open rule gap may ask the owner', () => {
  const t = tree();
  const leaf = leafOf(t);
  leaf.expected = 'ASK OWNER: is there a max length?';
  leaf.gap = 'RULE-GAP';
  leaf.gapStatus = 'OPEN';
  assert.deepEqual(build(t), []);
});

test('a tree without invariants keeps the original root formula', () => {
  const t = tree();
  build(t);
  const lh = sha('A title is required.|type title > Add|rule: one item shows.').slice(0, 16);
  assert.equal(t.components[0].choices[0].leaves[0].hash, lh);
  assert.equal(t.meta.root, sha(sha(sha(lh).slice(0, 16)).slice(0, 16)).slice(0, 16));
  assert.equal(t.meta.invariantsHash, undefined);
});

// ---- fixture repo ---------------------------------------------------------------------
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'tree-tool-'));
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'tests'));
  writeFileSync(join(dir, 'src', 'a.js'), ['export function loadPdf(p) {', '  return p;', '}', 'const pageCount = 1;', 'export function regenerate() {}', ''].join('\n'));
  writeFileSync(join(dir, 'tests', 'pdf.test.js'), "test('reopened job keeps page count', () => {});\ntest('chat path regenerates', () => {});\n");
  writeFileSync(join(dir, 'RULES.md'), '# Rules\n\n## R-1 title\n- R-2 carries\n');
  return dir;
}

function withInv(t) {
  t.invariants = [{
    id: 'INV-1', rule: 'R-2', carries: 'page count survives reopen',
    sites: ['src/a.js:1#loadPdf', { file: 'src/a.js', line: 5, symbol: 'regenerate' }],
    edges: ['empty job', 'restore fails'],
  }];
  return t;
}

function run(args, cwd) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', cwd });
  return { code: r.status, out: r.stdout + r.stderr };
}

function writeTree(dir, t, name = 'tree.json') {
  const p = join(dir, name);
  writeFileSync(p, JSON.stringify(t, null, 1));
  return p;
}

// ---- part 1: invariants ----------------------------------------------------------------
test('invariants are validated and hashed into the root', () => {
  const plain = tree(); build(plain);
  const t = withInv(tree());
  assert.deepEqual(build(t), []);
  assert.ok(t.invariants[0].hash);
  assert.ok(t.meta.invariantsHash);
  assert.notEqual(t.meta.root, plain.meta.root);
});

test('dropping an invariant site changes the root', () => {
  const a = withInv(tree()); build(a);
  const b = withInv(tree()); b.invariants[0].sites.pop(); build(b);
  assert.notEqual(a.meta.root, b.meta.root);
});

test('changing an invariant edge or carries changes the root', () => {
  const a = withInv(tree()); build(a);
  const b = withInv(tree()); b.invariants[0].edges.push('all ignored'); build(b);
  const c = withInv(tree()); c.invariants[0].carries = 'something else'; build(c);
  assert.notEqual(a.meta.root, b.meta.root);
  assert.notEqual(a.meta.root, c.meta.root);
});

test('invariant order does not change the root', () => {
  const a = withInv(tree()); a.invariants.push({ id: 'INV-2', rule: 'R-1', carries: 'x', sites: ['src/a.js:2'], edges: ['e'] });
  const b = structuredClone(a); b.invariants.reverse();
  build(a); build(b);
  assert.equal(a.meta.root, b.meta.root);
});

test('an invariant missing id, rule, carries, sites or edges fails', () => {
  const t = withInv(tree());
  t.invariants.push({ id: 'INV-1' });
  const issues = build(t);
  for (const w of ['duplicate invariant id', 'has no rule id', 'has no carries', 'has no sites', 'has no edges']) assert.ok(issues.some((s) => s.includes(w)), w);
});

test('a broken invariant must name its finding', () => {
  const t = withInv(tree()); t.invariants[0].status = 'broken';
  assert.ok(build(t).some((s) => s.includes('names no finding')));
  t.invariants[0].finding = 'L1';
  assert.deepEqual(build(t), []);
  t.invariants[0].status = 'maybe';
  assert.ok(build(t).some((s) => s.includes('unknown status')));
});

// ---- part 2: proof-backed check ---------------------------------------------------------
test('leafCount mismatch fails, and --write does not repair it', () => {
  const dir = fixture();
  try {
    const t = tree(); t.meta.leafCount = 2;
    assert.ok(proofCheck(t).some((s) => s.includes('meta.leafCount is 2 but the tree has 1')));
    const p = writeTree(dir, t);
    const r = run(['check', p, '--write']);
    assert.equal(r.code, 1);
    assert.equal(JSON.parse(readFileSync(p, 'utf8')).meta.leafCount, 2);
    t.meta.leafCount = 1;
    assert.deepEqual(proofCheck(t), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--rules rejects a cited R-* id missing from RULES.md', () => {
  const rules = '# Rules\n## R-1 title\n';
  const t = tree();
  assert.deepEqual(proofCheck(t, { rulesText: rules + 'R-2' }), []);
  leafOf(t).expected = 'rule: R-1 and R-9 apply.';
  assert.ok(proofCheck(t, { rulesText: rules }).some((s) => s.includes('leaf L1 cites rule R-9')));
  const c = tree(); c.components[0].choices[0].rule = 'R-7';
  assert.ok(proofCheck(c, { rulesText: rules }).some((s) => s.includes('choice C1 cites rule R-7')));
  const i = withInv(tree());
  assert.ok(proofCheck(i, { rulesText: rules }).some((s) => s.includes('invariant INV-1 cites rule R-2')));
  // without --rules the structural check stays as before
  assert.deepEqual(proofCheck(leafOf(t) && t, {}), []);
});

test('--repo rejects a site past EOF, a missing file, and a bad range', () => {
  const dir = fixture();
  try {
    const t = withInv(tree());
    leafOf(t).sites = ['src/a.js:5#regenerate', 'src/a.js:1-5'];
    assert.deepEqual(proofCheck(t, { repo: dir }), []);
    leafOf(t).sites = ['src/a.js:6'];
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('points past EOF')));
    leafOf(t).sites = [{ file: 'src/a.js', lineStart: 2, lineEnd: 9 }];
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('range ends past EOF')));
    leafOf(t).sites = ['src/a.js:0'];
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('must be >= 1')));
    leafOf(t).sites = ['src/missing.js:1'];
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('file not found')));
    leafOf(t).sites = [];
    t.invariants[0].sites = ['src/a.js:99#loadPdf'];
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.startsWith('invariant INV-1') && s.includes('past EOF')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--repo rejects a symbol that does not appear in the file', () => {
  const dir = fixture();
  try {
    const t = withInv(tree());
    leafOf(t).codeRef = { file: 'src/a.js', line: 1, symbol: 'loadPdf' };
    assert.deepEqual(proofCheck(t, { repo: dir }), []);
    leafOf(t).codeRef = 'src/a.js:1#loadPdfX';
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('names symbol loadPdfX')));
    leafOf(t).codeRef = 'src/a.js:1#load';  // prefix of a real name is not the name
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('names symbol load ')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a unit-only proof cannot mark an E2E-gated leaf covered', () => {
  const dir = fixture();
  try {
    const t = tree();
    const l = leafOf(t);
    l.covered = true;
    l.proof = { tier: 'unit', test: 'tests/pdf.test.js::reopened job keeps page count' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('unit proof but its gate requires e2e')));
    l.gate = 'e2e';
    l.proof = { tier: 'integration', test: 'tests/pdf.test.js::reopened job keeps page count' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('requires e2e')));
    l.proof = { tier: 'e2e', test: 'tests/pdf.test.js::reopened job keeps page count' };
    assert.deepEqual(proofCheck(t, { repo: dir }), []);
    l.proof = { tier: 'live-walk', test: 'tests/pdf.test.js::reopened job keeps page count' };
    assert.deepEqual(proofCheck(t, { repo: dir }), []);
    l.gate = 'unit';
    l.proof = { tier: 'unit', test: 'tests/pdf.test.js::reopened job keeps page count' };
    assert.deepEqual(proofCheck(t, { repo: dir }), []);
    l.gate = 'live-walk';
    l.proof = { tier: 'e2e', test: 'tests/pdf.test.js::reopened job keeps page count' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('requires live-walk')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('coverage needs a bound testFile::testName that exists in the repo', () => {
  const dir = fixture();
  try {
    const t = tree();
    const l = leafOf(t);
    l.covered = true;
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('names no proof')));
    l.proof = { tier: 'e2e' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('names no test')));
    l.proof = { tier: 'e2e', test: 'tests/pdf.test.js' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('is not "<testFile>::<testName>"')));
    l.proof = { tier: 'e2e', test: 'tests/none.test.js::reopened job keeps page count' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('test file tests/none.test.js not found')));
    l.proof = { tier: 'e2e', test: 'tests/pdf.test.js::chat path keeps page count' };
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('does not appear in tests/pdf.test.js')));
    l.proof = [{ tier: 'e2e', test: ['tests/pdf.test.js::reopened job keeps page count', 'tests/pdf.test.js::chat path regenerates'] }];
    assert.deepEqual(proofCheck(t, { repo: dir }), []);
    l.covered = false;
    assert.ok(proofCheck(t, { repo: dir }).some((s) => s.includes('proof but covered: false')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI check without flags stays backwards compatible; with --repo/--rules it is strict', () => {
  const dir = fixture();
  try {
    const t = withInv(tree());
    leafOf(t).sites = ['src/a.js:42#nope'];
    const p = writeTree(dir, t);
    assert.equal(run(['check', p]).code, 0);
    const strict = run(['check', p, '--repo', dir, '--rules', join(dir, 'RULES.md')]);
    assert.equal(strict.code, 1);
    assert.ok(strict.out.includes('past EOF'));
    assert.equal(run(['check', p, '--repo', join(dir, 'nope')]).code, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- part 3: bound walk receipts ---------------------------------------------------------
// hashes: optional map leaf id -> leafHash, appended to each LEAF line (required by verify --tree)
function stepsFor(leaves, receiptExtra = '', hashes = null) {
  const h1 = sha('000000000000|open|seen').slice(0, 12);
  const lines = ['NODE 1 | prev 000000000000 | action open | observed seen | hash ' + h1];
  for (const lf of leaves) {
    const id = lf.slice(5).trim().split(' ')[0];
    const lh = hashes && hashes[id] ? ' | leafHash ' + hashes[id] : '';
    lines.push(lf + ' | last ' + h1 + lh + ' | PASS');
  }
  const rec = sha(leaves.map(() => h1).join('|')).slice(0, 12);
  lines.push('RECEIPT | receipt ' + rec + (receiptExtra ? ' | ' + receiptExtra : '') + ' | PASS');
  return lines.join('\n') + '\n';
}

test('verify without --tree keeps the original chain check', () => {
  const dir = fixture();
  try {
    const p = join(dir, 'STEPS.md');
    writeFileSync(p, stepsFor(['LEAF L1']));
    assert.equal(run(['verify', p]).code, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('verify --tree binds leaf_id, build, scenario and root', () => {
  const dir = fixture();
  try {
    const t = tree();
    leafOf(t).scenario = 'two-recipients';
    build(t);
    const tp = writeTree(dir, t);
    const root = t.meta.root;
    const p = join(dir, 'STEPS.md');
    const H = { L1: leafOf(t).hash };
    const ok = (leaves, rx) => { writeFileSync(p, stepsFor(leaves, rx, H)); return run(['verify', p, '--tree', tp]); };

    assert.equal(ok(['LEAF L1 | build abc123 | scenario two-recipients'], 'build abc123 | root ' + root).code, 0);

    let r = ok(['LEAF L1 | scenario two-recipients'], 'build abc123 | root ' + root);
    assert.equal(r.code, 1); assert.ok(r.out.includes('no build'));

    r = ok(['LEAF L1 | build abc123'], 'build abc123 | root ' + root);
    assert.equal(r.code, 1); assert.ok(r.out.includes('no scenario'));

    r = ok(['LEAF L1 | build abc123 | scenario one-card'], 'build abc123 | root ' + root);
    assert.equal(r.code, 1); assert.ok(r.out.includes('requires two-recipients'));

    r = ok(['LEAF L9 | build abc123 | scenario two-recipients'], 'build abc123 | root ' + root);
    assert.equal(r.code, 1); assert.ok(r.out.includes('not in the tree'));

    r = ok(['LEAF L1 | leaf_id L9 | build abc123 | scenario two-recipients'], 'build abc123 | root ' + root);
    assert.equal(r.code, 1); assert.ok(r.out.includes('disagrees'));

    r = ok(['LEAF L1 | build abc123 | scenario two-recipients'], 'build def456 | root ' + root);
    assert.equal(r.code, 1); assert.ok(r.out.includes('does not match the leaves build'));

    r = ok(['LEAF L1 | build abc123 | scenario two-recipients'], 'build abc123 | root 0000000000000000');
    assert.equal(r.code, 1); assert.ok(r.out.includes('does not match the tree root'));

    r = ok(['LEAF L1 | build abc123 | scenario two-recipients'], '');
    assert.equal(r.code, 1); assert.ok(r.out.includes('receipt: no build') && r.out.includes('receipt: no root'));

    // the unbound record still passes the plain chain check
    writeFileSync(p, stepsFor(['LEAF L1']));
    assert.equal(run(['verify', p]).code, 0);
    assert.equal(run(['verify', p, '--tree', tp]).code, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('verify --tree rejects leaves walked on different builds', () => {
  const dir = fixture();
  try {
    const t = tree();
    t.components[0].choices[0].leaves.push({ id: 'L2', path: 'other', expected: 'rule: ok' });
    build(t);
    const tp = writeTree(dir, t);
    const p = join(dir, 'STEPS.md');
    const ls = t.components[0].choices[0].leaves;
    writeFileSync(p, stepsFor(['LEAF L1 | build abc | scenario s', 'LEAF L2 | build zzz | scenario s'], 'build abc | root ' + t.meta.root, { L1: ls[0].hash, L2: ls[1].hash }));
    const r = run(['verify', p, '--tree', tp]);
    assert.equal(r.code, 1);
    assert.ok(r.out.includes('different builds'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- stale receipt expiration (leafHash + codeHash) ---------------------------------------
function staleFixture() {
  const dir = fixture();
  const t = tree();
  const l = leafOf(t);
  l.sites = ['src/a.js:1#loadPdf'];
  l.scenario = 'reopen';
  build(t);
  const tp = writeTree(dir, t);
  run(['check', tp, '--repo', dir, '--write']);
  const stamped = JSON.parse(readFileSync(tp, 'utf8'));
  return { dir, tp, leaf: leafOf(stamped), root: stamped.meta.root };
}

function staleSteps(dir, { leafHash, codeHash, build: b = 'abc123' }) {
  const h1 = sha('000000000000|open|seen').slice(0, 12);
  const rec = sha(h1).slice(0, 12);
  const p = join(dir, 'STEPS.md');
  writeFileSync(p, [
    'NODE 1 | prev 000000000000 | action open | observed seen | hash ' + h1,
    'LEAF L1 | last ' + h1 + ' | build ' + b + ' | scenario reopen | leafHash ' + leafHash + (codeHash ? ' | codeHash ' + codeHash : '') + ' | PASS',
    'RECEIPT | receipt ' + rec + ' | build ' + b + ' | root ' + 'ROOT' + ' | PASS',
  ].join('\n') + '\n');
  return p;
}

test('check --repo stamps codeHash on leaves and invariants with sites', () => {
  const { dir, leaf } = staleFixture();
  try {
    assert.match(leaf.codeHash, /^[0-9a-f]{12}$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('verify --tree --repo passes a fresh bound receipt', () => {
  const { dir, tp, leaf, root } = staleFixture();
  try {
    const p = staleSteps(dir, { leafHash: leaf.hash, codeHash: leaf.codeHash });
    writeFileSync(p, readFileSync(p, 'utf8').replace('root ROOT', 'root ' + root));
    const r = run(['verify', p, '--tree', tp, '--repo', dir]);
    assert.equal(r.code, 0, r.out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('editing the leaf expected text expires the receipt (leafHash)', () => {
  const { dir, tp, leaf, root } = staleFixture();
  try {
    const p = staleSteps(dir, { leafHash: leaf.hash, codeHash: leaf.codeHash });
    writeFileSync(p, readFileSync(p, 'utf8').replace('root ROOT', 'root ' + root));
    const t = JSON.parse(readFileSync(tp, 'utf8'));
    leafOf(t).expected = 'rule: two items show.';
    writeFileSync(tp, JSON.stringify(t));
    const r = run(['verify', p, '--tree', tp, '--repo', dir]);
    assert.equal(r.code, 1);
    assert.ok(r.out.includes('STALE RECEIPT: leafHash expired'), r.out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('editing a referenced source file expires the receipt (codeHash)', () => {
  const { dir, tp, leaf, root } = staleFixture();
  try {
    const p = staleSteps(dir, { leafHash: leaf.hash, codeHash: leaf.codeHash });
    writeFileSync(p, readFileSync(p, 'utf8').replace('root ROOT', 'root ' + root));
    writeFileSync(join(dir, 'src', 'a.js'), readFileSync(join(dir, 'src', 'a.js'), 'utf8') + 'export function extra() {}\n');
    const r = run(['verify', p, '--tree', tp, '--repo', dir]);
    assert.equal(r.code, 1);
    assert.ok(r.out.includes('STALE RECEIPT: codeHash expired'), r.out);
    // without --repo the code check is not run, the leafHash check still is
    assert.equal(run(['verify', p, '--tree', tp]).code, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('verify --tree requires leafHash, and --repo requires codeHash when the leaf has sites', () => {
  const { dir, tp, leaf, root } = staleFixture();
  try {
    let p = staleSteps(dir, { leafHash: '', codeHash: leaf.codeHash });
    writeFileSync(p, readFileSync(p, 'utf8').replace('root ROOT', 'root ' + root).replace(' | leafHash  ', ''));
    let r = run(['verify', p, '--tree', tp, '--repo', dir]);
    assert.equal(r.code, 1); assert.ok(r.out.includes('no leafHash recorded'), r.out);
    p = staleSteps(dir, { leafHash: leaf.hash });
    writeFileSync(p, readFileSync(p, 'utf8').replace('root ROOT', 'root ' + root));
    r = run(['verify', p, '--tree', tp, '--repo', dir]);
    assert.equal(r.code, 1); assert.ok(r.out.includes('no codeHash recorded'), r.out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a historical NOT ISSUED record is not current proof', () => {
  const dir = fixture();
  try {
    const h1 = sha('000000000000|open|seen').slice(0, 12);
    const p = join(dir, 'STEPS.md');
    writeFileSync(p, [
      'HISTORICAL-BINDING | this record was written before the current build. It does not count as a pass.',
      'NODE 1 | prev 000000000000 | action open | observed seen | hash ' + h1,
      'LEAF C2-MA-01 | last ' + h1 + ' | build c43ca509 | scenario postalocity:C2-MA-01 | leafHash 17cc000c4fd72080 | codeHash e594b2242a5d | GAP: historical record, not revalidated on the current build',
      'RECEIPT STEPS-dup-audit | receipt c8ccb14dd1e6 | build c43ca509 | root 3b179aeb27cdebe1 | NOT ISSUED',
    ].join('\n') + '\n');
    const plain = run(['verify', p]);
    assert.equal(plain.code, 0, plain.out);
    assert.match(plain.out, /issued 0/);
    assert.match(plain.out, /historical 1/);
    assert.match(plain.out, /not proof/);
    assert.doesNotMatch(plain.out, /chain ok/);
    const strict = run(['verify', p, '--strict']);
    assert.equal(strict.code, 1, strict.out);
    assert.match(strict.out, /issued 0/);
    assert.match(strict.out, /strict: receipt is not issued/);
    assert.match(strict.out, /strict: leaf C2-MA-01 is not proof of the current build/);
    writeFileSync(join(dir, 'pass.md'), stepsFor(['LEAF L1']));
    const issued = run(['verify', join(dir, 'pass.md')]);
    assert.equal(issued.code, 0, issued.out);
    assert.match(issued.out, /issued 1/);
    assert.match(issued.out, /historical 0/);
    const strictPass = run(['verify', join(dir, 'pass.md'), '--strict']);
    assert.equal(strictPass.code, 0, strictPass.out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
