import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// Strict Merkle check (#1395): every docs/merkle domain tree plus its walk records.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const checker = path.join(repoRoot, 'scripts/merkle-tree/merkle-tree-check.mjs');
const D2 = 'docs/merkle/domain2-enforcement-governance-nucleus/tree.json';
const WALK = 'docs/merkle/walks/STEPS-b4dc220b-mergeVotes.md';

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function fixture(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'merkle-check-'));
  dirs.push(dir);
  // Copy every tracked file so leaf sites outside src/ (package.json, house/, scripts/, ...) resolve.
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const f of tracked) {
    const from = path.join(repoRoot, f);
    if (!existsSync(from)) continue;
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    cpSync(from, path.join(dir, f));
  }
  return dir;
}

function run(cwd: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [checker, '--strict', '--repo', cwd, ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function editTree(dir: string, fn: (t: any) => void, rel = D2) {
  const p = path.join(dir, rel);
  const t = JSON.parse(readFileSync(p, 'utf8'));
  fn(t);
  writeFileSync(p, JSON.stringify(t, null, 1) + '\n');
}

function editWalk(dir: string, fn: (s: string) => string) {
  const p = path.join(dir, WALK);
  writeFileSync(p, fn(readFileSync(p, 'utf8')));
}

const leafById = (t: any, id: string) => {
  for (const c of t.components) for (const x of c.choices) for (const l of x.leaves) if (l.id === id) return l;
  throw new Error('no leaf ' + id);
};

describe('merkle-tree-check --strict', () => {
  it('passes on the checked-in docs/merkle trees and walk records', () => {
    const r = run(repoRoot);
    expect(r.out).toContain('RESULT PASS');
    expect(r.out).not.toContain('strict FAIL');
    expect(r.status).toBe(0);
  });

  it('(a) fails on a drifted stored leaf hash in tree.json', () => {
    const dir = fixture();
    editTree(dir, (t) => { leafById(t, 'L-D2-01').hash = '0000000000000000'; });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toContain('RESULT FAIL');
    expect(r.out).toMatch(/L-D2-01.*stored hash 0000000000000000/);
  });

  it('(a2) fails on a drifted stored root in tree.json', () => {
    const dir = fixture();
    editTree(dir, (t) => { t.meta.root = 'ffffffffffffffff'; });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/root: stored hash ffffffffffffffff/);
  });

  it('(b) fails on a stale codeHash in a walk record', () => {
    const dir = fixture();
    editWalk(dir, (s) => s.replace(/codeHash [0-9a-f]{12}/, 'codeHash 000000000000'));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toContain('RESULT FAIL');
    expect(r.out).toMatch(/codeHash expired for leaf L-D2-23/);
  });

  it('(c) fails on a missing receipt in a walk record', () => {
    const dir = fixture();
    editWalk(dir, (s) => s.split('\n').filter((l) => !l.startsWith('RECEIPT ')).join('\n'));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/receipt/i);
  });

  it('(c) fails on a historical (NOT ISSUED) receipt in --strict', () => {
    const dir = fixture();
    editWalk(dir, (s) => s.replace(/^(RECEIPT .* \| )PASS$/m, '$1NOT ISSUED'));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/strict: receipt is not issued/);
  });

  it('(c) fails on a mismatched receipt root in a walk record', () => {
    const dir = fixture();
    editWalk(dir, (s) => s.replace(/^(RECEIPT .* \| root )[0-9a-f]{16}/m, '$11111111111111111'));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/receipt root 1111111111111111 does not match/);
  });

  it('(c) fails on a mismatched receipt hash in a walk record', () => {
    const dir = fixture();
    editWalk(dir, (s) => s.replace(/receipt [0-9a-f]{12} \| PASS/, 'receipt 222222222222 | PASS'));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/receipt 222222222222 but the leaf hashes give/);
  });

  it('(d) fails when a leaf whose gate needs e2e has only a unit receipt', () => {
    const dir = fixture();
    editTree(dir, (t) => { leafById(t, 'L-D2-23').gate = 'e2e'; });
    editWalk(dir, (s) => s.replace(/^(LEAF L-D2-23 \| )/m, '$1tier unit | '));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/L-D2-23.*tier unit.*requires e2e/);
  });

  it('(d) fails when a covered leaf records only a unit proof below its gate', () => {
    const dir = fixture();
    editTree(dir, (t) => {
      const l = leafById(t, 'L-D2-23');
      l.gate = 'live-walk';
      l.covered = true;
      l.proof = [{ tier: 'unit', test: 'src/__tests__/unit/tree-tool-check.test.ts::accepts the example tree' }];
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/covered by a unit proof but its gate requires live-walk/);
  });
});
