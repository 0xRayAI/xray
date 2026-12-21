import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, parseSteps, receiptOf } from './tree-tool.mjs';

const toolPath = join(dirname(fileURLToPath(import.meta.url)), 'tree-tool.mjs');
const nodeHash = (prev, action, observed) =>
  createHash('sha256').update(prev + '|' + action + '|' + observed).digest('hex').slice(0, 12);

function tree(over = {}) {
  return {
    meta: {},
    ...(over.rules ? { rules: over.rules } : {}),
    components: [{
      id: 'C', name: 'One', owner: 'a',
      choices: [{
        id: 'C1', rule: 'R-1', ruleText: 'A title is required.',
        usecases: { main: 'Add a titled item.', alt: ['Press Enter.'], exc: ['Empty title.'] },
        leaves: [{ id: 'L1', path: 'type title > Add', expected: 'rule: one item shows.', gap: null, ...over.leaf }],
        ...over.choice,
      }],
    }],
  };
}

test('a complete choice passes', () => {
  const issues = build(tree());
  assert.deepEqual(issues, []);
});

test('a choice with no exception path fails', () => {
  const t = tree();
  t.components[0].choices[0].usecases = { main: 'Add a titled item.', alt: [], exc: [] };
  const issues = build(t);
  assert.ok(issues.some((s) => s.includes('no alternate or exception')));
});

test('a walked leaf that does not cite a rule fails', () => {
  const t = tree();
  t.components[0].choices[0].leaves[0].expected = 'the screen shows one item';
  const issues = build(t);
  assert.ok(issues.some((s) => s.includes('does not cite a rule')));
});

test('an open rule gap may ask the owner', () => {
  const t = tree();
  const leaf = t.components[0].choices[0].leaves[0];
  leaf.expected = 'ASK OWNER: is there a max length?';
  leaf.gap = 'RULE-GAP';
  leaf.gapStatus = 'OPEN';
  assert.deepEqual(build(t), []);
});

test('top-level rules map validates single and composite R-A+R-B rule ids', () => {
  const ok = tree({
    rules: { 'R-A': 'Rule A', 'R-B': 'Rule B' },
    choice: { rule: 'R-A+R-B' },
    leaf: { expected: 'rule: R-A+R-B holds.' },
  });
  assert.deepEqual(build(ok), []);

  const bad = tree({
    rules: { 'R-A': 'Rule A' },
    choice: { rule: 'R-A+R-MISSING' },
    leaf: { expected: 'rule: R-A+R-MISSING holds.' },
  });
  const issues = build(bad);
  assert.ok(issues.some((s) => s.includes('unknown rule R-MISSING')));
});

test('coverage and --repo validate owner, code, and coverageFiles on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tree-tool-repo-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src/controller.ts'), 'export const ok = true;\n');
    writeFileSync(join(dir, 'src/controller.test.ts'), 'export const testOk = true;\n');

    const good = tree({
      leaf: {
        owner: 'src/controller.ts:decide',
        code: 'src/controller.ts#decide',
        coverage: 'covered',
        coverageFiles: ['src/controller.test.ts'],
      },
    });
    assert.deepEqual(build(good, { repo: dir }), []);

    const missingOwner = tree({
      leaf: {
        owner: 'src/missing.ts:decide',
        coverage: 'covered',
        coverageFiles: ['src/missing.test.ts'],
      },
    });
    const repoIssues = build(missingOwner, { repo: dir });
    assert.ok(repoIssues.some((s) => s.includes('owner file not found: src/missing.ts')));
    assert.ok(repoIssues.some((s) => s.includes('coverageFile not found: src/missing.test.ts')));

    const coveredEmpty = tree({ leaf: { coverage: 'covered', coverageFiles: [] } });
    assert.ok(build(coveredEmpty).some((s) => s.includes('marked covered but has empty coverageFiles')));

    const uncoveredNonEmpty = tree({ leaf: { coverage: 'uncovered', coverageFiles: ['src/controller.test.ts'] } });
    assert.ok(build(uncoveredNonEmpty).some((s) => s.includes('marked uncovered but lists coverageFiles')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI check supports --strict, --repo, and --json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tree-tool-cli-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src/app.ts'), 'export const a = 1;\n');
    writeFileSync(join(dir, 'src/app.test.ts'), 'export const t = 1;\n');
    const treeFile = join(dir, 'tree.json');
    writeFileSync(treeFile, JSON.stringify(tree({
      rules: { 'R-1': 'Title required' },
      leaf: { owner: 'src/app.ts:a', coverage: 'covered', coverageFiles: ['src/app.test.ts'] },
    })));
    const out = execFileSync(process.execPath, [toolPath, 'check', treeFile, '--strict', '--repo', dir, '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(out);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.leaves, 1);
    assert.deepEqual(parsed.issues, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verify accepts click alias and valid branching prev, and rejects dangling prev', () => {
  const h1 = nodeHash('000000000000', 'open form', 'form shown');
  const h2 = nodeHash(h1, 'submit valid', 'item added');
  const h3 = nodeHash(h1, 'submit empty', 'error shown');
  const rec = receiptOf([{ id: 'L1', hash: h2 }, { id: 'L2', hash: h3 }]);
  const steps = [
    `NODE N1 | prev 000000000000 | click open form | observed form shown | hash ${h1}`,
    `NODE N2 | prev ${h1} | action submit valid | observed item added | hash ${h2}`,
    `LEAF L1 | last ${h2} | PASS`,
    `NODE N3 | prev ${h1} | click submit empty | observed error shown | hash ${h3}`,
    `LEAF L2 | last ${h3} | PASS`,
    `RECEIPT | receipt ${rec} | PASS`,
  ].join('\n');

  const parsed = parseSteps(steps);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.nodes.length, 3);
  assert.equal(parsed.leaves.length, 2);

  const dir = mkdtempSync(join(tmpdir(), 'tree-tool-steps-'));
  try {
    const okFile = join(dir, 'STEPS-ok.md');
    writeFileSync(okFile, steps + '\n');
    const okRes = spawnSync(process.execPath, [toolPath, 'verify', okFile], { encoding: 'utf8' });
    assert.equal(okRes.status, 0);
    assert.ok(okRes.stdout.includes('chain ok'));

    const badHash = nodeHash('deadbeef1234', 'jump', 'nowhere');
    const badFile = join(dir, 'STEPS-bad.md');
    writeFileSync(badFile, `NODE N1 | prev deadbeef1234 | action jump | observed nowhere | hash ${badHash}\n`);
    const badRes = spawnSync(process.execPath, [toolPath, 'verify', badFile], { encoding: 'utf8' });
    assert.equal(badRes.status, 1);
    assert.ok(badRes.stdout.includes('not a prior verified node hash'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--repo handles multi-file semicolon/comma refs and ignores slash prose like N/A', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tree-tool-multi-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src/a.ts'), 'export const a = 1;\n');
    writeFileSync(join(dir, 'src/b.ts'), 'export const b = 2;\n');

    const okMulti = tree({
      leaf: {
        owner: 'src/a.ts:10; src/b.ts:20',
        code: 'src/a.ts, src/b.ts (helper)',
      },
    });
    assert.deepEqual(build(okMulti, { repo: dir }), []);

    const missingSecond = tree({
      leaf: { owner: 'src/a.ts:10; src/nope.ts:20' },
    });
    const issues = build(missingSecond, { repo: dir });
    assert.ok(issues.some((m) => m.includes('owner file not found: src/nope.ts')));

    const prose = tree({ leaf: { owner: 'N/A', code: 'UI only / no backend' } });
    assert.deepEqual(build(prose, { repo: dir }), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verify does not allow a node with a dangling prev to act as a valid parent', () => {
  const bad1 = nodeHash('deadbeef1234', 'step1', 'obs1');
  const child = nodeHash(bad1, 'step2', 'obs2');
  const parsed = parseSteps([
    `NODE N1 | prev deadbeef1234 | action step1 | observed obs1 | hash ${bad1}`,
    `NODE N2 | prev ${bad1} | action step2 | observed obs2 | hash ${child}`,
  ].join('\n'));
  assert.equal(parsed.errors.length, 2);
  assert.ok(parsed.errors[0].includes('node N1'));
  assert.ok(parsed.errors[1].includes('node N2'));
});

test('CLI rejects --repo with a missing value with exit code 2', () => {
  const res1 = spawnSync(process.execPath, [toolPath, 'check', 'tree.json', '--repo'], { encoding: 'utf8' });
  assert.equal(res1.status, 2);
  const res2 = spawnSync(process.execPath, [toolPath, 'check', 'tree.json', '--repo', '--strict'], { encoding: 'utf8' });
  assert.equal(res2.status, 2);
});
