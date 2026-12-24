import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// Overlay 1 (#1464): layer DAG + circular-import ratchet, ratchet burn-down, single-writer ratchet.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dagScript = path.join(repoRoot, 'scripts/check-layer-dag.mjs');
const burndownScript = path.join(repoRoot, 'scripts/check-ratchet-burndown.mjs');
const writerHelper = path.join(repoRoot, 'grok-bot/templates/house/kits/tree-walker-kit/tools/single-writer-ratchet.mjs');

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function fixture(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'overlay1-'));
  dirs.push(dir);
  return dir;
}

function put(dir: string, rel: string, body: string) {
  const p = path.join(dir, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
}

function run(script: string, cwd: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

describe('Overlay 1: check-layer-dag', () => {
  it('passes on an acyclic downward-only graph', () => {
    const dir = fixture();
    put(dir, 'src/types/a.ts', 'export type A = string;\n');
    put(dir, 'src/lib/b.ts', "import { A } from '../types/a';\nexport const b: A = 'b';\n");
    put(dir, 'src/components/c.tsx', "import { b } from '../lib/b';\nexport const c = b;\n");
    const r = run(dagScript, dir);
    expect(r.out).toContain('new=0');
    expect(r.status).toBe(0);
  });

  it('fails RED on an upward layer import (lib -> components)', () => {
    const dir = fixture();
    put(dir, 'src/components/c.tsx', 'export const c = 1;\n');
    put(dir, 'src/lib/b.ts', "import { c } from '../components/c';\nexport const b = c;\n");
    const r = run(dagScript, dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/NEW UPWARD IMPORT: src\/lib\/b\.ts -> src\/components\/c\.tsx/);
  });

  it('fails RED on a circular import', () => {
    const dir = fixture();
    put(dir, 'src/lib/a.ts', "import { b } from './b';\nexport const a = b;\n");
    put(dir, 'src/lib/b.ts', "import { a } from './a';\nexport const b = 1;\n");
    const r = run(dagScript, dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/NEW CIRCULAR IMPORT: src\/lib\/a\.ts -> src\/lib\/b\.ts -> src\/lib\/a\.ts/);
  });

  it('passes when the upward import and the cycle are allowlisted', () => {
    const dir = fixture();
    put(dir, 'src/components/c.tsx', 'export const c = 1;\n');
    put(dir, 'src/lib/b.ts', "import { c } from '../components/c';\nimport { a } from './a';\nexport const b = c + a;\n");
    put(dir, 'src/lib/a.ts', "import { b } from './b';\nexport const a = 1;\n");
    expect(run(dagScript, dir).status).toBe(1);
    const w = run(dagScript, dir, '--write-baseline');
    expect(w.status).toBe(0);
    expect(existsSync(path.join(dir, 'scripts/layer-dag-allowlist.json'))).toBe(true);
    const r = run(dagScript, dir);
    expect(r.out).toContain('upward=1 (new=0)');
    expect(r.out).toContain('cycles=1 (new=0)');
    expect(r.status).toBe(0);
  });

  it('ignores type-only imports for layer direction', () => {
    const dir = fixture();
    put(dir, 'src/components/c.tsx', 'export type C = number;\n');
    put(dir, 'src/lib/b.ts', "import type { C } from '../components/c';\nexport const b: C = 1;\n");
    expect(run(dagScript, dir).status).toBe(0);
  });

  it('passes on this repo with new=0', () => {
    const r = run(dagScript, repoRoot);
    expect(r.out).toContain('(new=0)');
    expect(r.status).toBe(0);
  });
});

describe('Overlay 1: check-ratchet-burndown', () => {
  function debtFixture(): string {
    const dir = fixture();
    put(dir, 'src/components/c.tsx', 'export const c = 1;\n');
    put(dir, 'src/lib/b.ts', "import { c } from '../components/c';\nexport const b = c;\n");
    put(dir, 'src/lib/x.ts', "import { y } from './y';\nexport const x = y;\n");
    put(dir, 'src/lib/y.ts', "import { x } from './x';\nexport const y = 1;\n");
    expect(run(dagScript, dir, '--write-baseline').status).toBe(0);
    return dir;
  }

  it('passes while the baseline holds steady', () => {
    const dir = debtFixture();
    const r = run(burndownScript, dir);
    expect(r.out).toContain('RATCHET_BURNDOWN');
    expect(r.status).toBe(0);
  });

  it('fails RED when the baseline grows past its recorded high-water count', () => {
    const dir = debtFixture();
    const p = path.join(dir, 'scripts/layer-dag-allowlist.json');
    const base = readJson(p);
    base.upwardViolations.push('src/lib/made-up.ts -> src/components/made-up.tsx (lib -> components)');
    writeFileSync(p, JSON.stringify(base, null, 2));
    const r = run(burndownScript, dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/BASELINE GREW/);
  });

  it('fails RED when current debt regresses past the baseline', () => {
    const dir = debtFixture();
    put(dir, 'src/lib/d.ts', "import { c } from '../components/c';\nexport const d = c;\n");
    const r = run(burndownScript, dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/REGRESSION/);
  });

  it('--prune-baseline removes drained entries and lowers the high-water count', () => {
    const dir = debtFixture();
    // Drain the upward import.
    put(dir, 'src/lib/b.ts', 'export const b = 1;\n');
    const before = readJson(path.join(dir, 'scripts/layer-dag-allowlist.json'));
    expect(before.upwardViolations.length).toBe(1);
    const r = run(burndownScript, dir, '--prune-baseline');
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/drained=1/);
    const after = readJson(path.join(dir, 'scripts/layer-dag-allowlist.json'));
    expect(after.upwardViolations).toEqual([]);
    expect(after.cycles.length).toBe(1);
    expect(after.highWater.upwardViolations).toBe(0);
    // The pruned entry cannot come back: re-introducing it is a new violation.
    put(dir, 'src/lib/b.ts', "import { c } from '../components/c';\nexport const b = c;\n");
    expect(run(dagScript, dir).status).toBe(1);
  });

  it('passes on this repo', () => {
    expect(run(burndownScript, repoRoot).status).toBe(0);
  });

  function grownFixture(): string {
    const dir = debtFixture();
    const p = path.join(dir, 'scripts/layer-dag-allowlist.json');
    const base = readJson(p);
    base.highWater.cycles = 0;
    writeFileSync(p, JSON.stringify(base, null, 2));
    return dir;
  }

  it('--prune-baseline cannot launder a grown baseline (burn-down)', () => {
    const dir = grownFixture();
    expect(run(burndownScript, dir).out).toMatch(/BASELINE GREW/);
    const r = run(burndownScript, dir, '--prune-baseline');
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/BASELINE GREW/);
    expect(readJson(path.join(dir, 'scripts/layer-dag-allowlist.json')).highWater.cycles).toBe(0);
    expect(run(burndownScript, dir).status).toBe(1);
  });

  it('check-layer-dag --prune-baseline cannot raise a high-water count', () => {
    const dir = grownFixture();
    const r = run(dagScript, dir, '--prune-baseline');
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/BASELINE GREW/);
    expect(readJson(path.join(dir, 'scripts/layer-dag-allowlist.json')).highWater.cycles).toBe(0);
    expect(run(burndownScript, dir).status).toBe(1);
  });
});

describe('Overlay 1: single-writer ratchet', () => {
  async function helper() {
    return import(pathToFileURL(writerHelper).href);
  }

  const boundary = {
    name: 'state-file',
    roots: ['src'],
    write: 'writeState\\s*\\(',
    owners: ['src/state/state-manager.ts'],
    allowlist: [],
  };

  it('passes when only the allowlisted owner writes the guarded boundary', async () => {
    const dir = fixture();
    put(dir, 'src/state/state-manager.ts', 'export function writeState(v: string) { return v; }\n');
    put(dir, 'src/cli/use.ts', "import { writeState } from '../state/state-manager';\nexport const r = writeState;\n");
    const { checkSingleWriters } = await helper();
    const res = checkSingleWriters({ repo: dir, boundaries: [boundary] });
    expect(res.violations).toEqual([]);
    expect(res.ok).toBe(true);
  });

  it('fails RED when a second file writes the guarded boundary', async () => {
    const dir = fixture();
    put(dir, 'src/state/state-manager.ts', 'export function writeState(v: string) { return v; }\n');
    put(dir, 'src/cli/rogue.ts', "declare function writeState(v: string): void;\nexport const r = () => writeState('x');\n");
    const { checkSingleWriters } = await helper();
    const res = checkSingleWriters({ repo: dir, boundaries: [boundary] });
    expect(res.ok).toBe(false);
    expect(res.violations).toEqual(['state-file: src/cli/rogue.ts writes a boundary owned by src/state/state-manager.ts']);
  });

  it('does not count a write that appears only in a comment, and honors a legacy allowlist entry', async () => {
    const dir = fixture();
    put(dir, 'src/state/state-manager.ts', 'export function writeState(v: string) { return v; }\n');
    put(dir, 'src/cli/comment.ts', "// writeState('x')\nexport const a = 1;\n");
    put(dir, 'src/cli/legacy.ts', "declare function writeState(v: string): void;\nwriteState('x');\n");
    const { checkSingleWriters } = await helper();
    const res = checkSingleWriters({ repo: dir, boundaries: [{ ...boundary, allowlist: ['src/cli/legacy.ts'] }] });
    expect(res.violations).toEqual([]);
  });

  it('holds on this repo for the configured boundaries', async () => {
    const cfg = path.join(repoRoot, 'scripts/single-writer-boundaries.json');
    expect(existsSync(cfg)).toBe(true);
    const { checkSingleWriters } = await helper();
    const res = checkSingleWriters({ repo: repoRoot, boundaries: readJson(cfg).boundaries });
    expect(res.violations).toEqual([]);
  });
});
