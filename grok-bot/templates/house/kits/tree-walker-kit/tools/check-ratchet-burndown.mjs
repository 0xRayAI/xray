#!/usr/bin/env node
// check-ratchet-burndown.mjs: Overlay 1 monotonic ratchet burn-down (#1464). Node 18+, no dependencies.
//
//   node check-ratchet-burndown.mjs [--root <dir>] [--files a,b | --base <ref>] [--prune-baseline]
//
// Reads the layer DAG allowlist (scripts/layer-dag-allowlist.json) and, when present, the
// single-writer boundaries (scripts/single-writer-boundaries.json).
// Fails (exit 1) when:
//   - BASELINE GREW: an allowlist holds more entries than its recorded high-water count, so legacy
//     debt was added to the baseline instead of fixed;
//   - REGRESSION: the current code has upward imports or cycles that are not in the allowlist.
// Reports drained entries (allowlisted debt that no longer occurs) and the remaining legacy debt in
// the files a change touches (--files a,b, or git diff --name-only <base>...HEAD, default origin/main).
// --prune-baseline removes drained entries and lowers the high-water counts, so the ratchet only
// moves down.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const root = path.resolve(opt('--root', process.cwd()));

const here = path.dirname(new URL(import.meta.url).pathname);
const dagTool = [path.join(here, 'check-layer-dag.mjs'), path.resolve(here, '../../grok-bot/templates/house/kits/tree-walker-kit/tools/check-layer-dag.mjs')].find((p) => fs.existsSync(p));
if (!dagTool) {
  process.stderr.write('check-ratchet-burndown: check-layer-dag.mjs not found\n');
  process.exit(2);
}
const dag = await import(pathToFileURL(dagTool).href);

const allowlistPath = path.resolve(root, 'scripts/layer-dag-allowlist.json');
const baseline = dag.readAllowlist(allowlistPath);
const cur = dag.scanDag({ srcRoot: path.resolve(root, 'src') });

const failures = [];
const out = [];

// Baseline growth: the allowlist may only shrink.
const hw = baseline.highWater ?? { upwardViolations: baseline.upwardViolations.length, cycles: baseline.cycles.length };
for (const k of ['upwardViolations', 'cycles']) {
  if (baseline[k].length > (hw[k] ?? 0)) failures.push(`BASELINE GREW: layer-dag allowlist ${k} has ${baseline[k].length} entries, high-water is ${hw[k] ?? 0}`);
}

// Writer boundary legacy allowlists: each boundary records highWater for its allowlist.
const writerPath = path.resolve(root, 'scripts/single-writer-boundaries.json');
const writer = fs.existsSync(writerPath) ? JSON.parse(fs.readFileSync(writerPath, 'utf8')) : { boundaries: [] };
for (const b of writer.boundaries ?? []) {
  const n = (b.allowlist ?? []).length;
  if (b.highWater !== undefined && n > b.highWater) failures.push(`BASELINE GREW: single-writer boundary ${b.name} allowlist has ${n} entries, high-water is ${b.highWater}`);
}

// Regression: current debt outside the allowlist.
const newUp = cur.upwardViolations.filter((v) => !baseline.upwardViolations.includes(v));
const newCyc = cur.cycles.filter((c) => !baseline.cycles.includes(c));
for (const v of newUp) failures.push(`REGRESSION: new upward import ${v}`);
for (const c of newCyc) failures.push(`REGRESSION: new circular import ${c}`);

// Drained entries.
const drainedUp = baseline.upwardViolations.filter((v) => !cur.upwardViolations.includes(v));
const drainedCyc = baseline.cycles.filter((c) => !cur.cycles.includes(c));
const drained = drainedUp.length + drainedCyc.length;

if (argv.includes('--prune-baseline')) {
  // Refuse on ANY failure, including BASELINE GREW, so pruning can never launder a grown baseline.
  if (failures.length > 0) {
    for (const f of failures) process.stderr.write(f + '\n');
    process.stderr.write('RATCHET_BURNDOWN: refusing to prune while the ratchet fails (new debt or BASELINE GREW)\n');
    process.exit(1);
  }
  const up = baseline.upwardViolations.filter((v) => cur.upwardViolations.includes(v));
  const cy = baseline.cycles.filter((c) => cur.cycles.includes(c));
  // The high-water count only ever moves down.
  const lower = (prev, remaining) => (Number.isFinite(prev) ? Math.min(prev, remaining) : remaining);
  dag.writeAllowlist({
    upwardViolations: up,
    cycles: cy,
    highWater: { upwardViolations: lower(hw.upwardViolations, up.length), cycles: lower(hw.cycles, cy.length) },
  }, allowlistPath);
  process.stdout.write(`RATCHET_BURNDOWN_PRUNED: drained=${drained} upward=${up.length} cycles=${cy.length}\n`);
  process.exit(0);
}

// Touched files.
const filesIdx = argv.indexOf('--files');
let touched = [];
if (filesIdx >= 0 && argv[filesIdx + 1]) {
  touched = argv[filesIdx + 1].split(',').map((s) => s.trim()).filter(Boolean);
} else {
  const base = opt('--base', 'origin/main');
  for (const ref of [base, 'HEAD~1']) {
    try {
      touched = execFileSync('git', ['diff', '--name-only', `${ref}...HEAD`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split('\n').map((s) => s.trim()).filter(Boolean);
      break;
    } catch { touched = []; }
  }
}
const sites = (writer.boundaries ?? []).flatMap((b) => (b.allowlist ?? []).map((f) => ({ file: f })));
const report = touched
  .map((rel) => ({
    file: rel,
    upward: baseline.upwardViolations.filter((e) => e.startsWith(`${rel} ->`)).length,
    cycles: baseline.cycles.filter((c) => c.split(' -> ').includes(rel)).length,
    writerSites: sites.filter((e) => e.file === rel).length,
  }))
  .filter((r) => r.upward > 0 || r.cycles > 0 || r.writerSites > 0);

out.push(`RATCHET_BURNDOWN: baseline upward=${baseline.upwardViolations.length} cycles=${baseline.cycles.length} | current upward=${cur.upwardViolations.length} cycles=${cur.cycles.length} | drained=${drained} | touched=${touched.length} filesWithLegacyDebt=${report.length} details=${JSON.stringify(report)}`);
for (const v of drainedUp) out.push(`  drained upward: ${v}`);
for (const c of drainedCyc) out.push(`  drained cycle: ${c}`);
for (const f of failures) out.push(`  FAIL: ${f}`);
out.push(`RESULT ${failures.length ? 'FAIL' : 'PASS'}`);
process.stdout.write(out.join('\n') + '\n');
process.exit(failures.length ? 1 : 0);
