#!/usr/bin/env node
// merkle-tree-check.mjs: strict Merkle domain-map and walk-record check (#1395). Node 18+, no dependencies.
//
//   node merkle-tree-check.mjs [--strict] [--repo <dir>] [--trees <dir> | --tree <tree.json>] [--walks <dir>] [--json <out.json>]
//
// Defaults (from the current directory): --trees docs/merkle, --walks docs/merkle/walks, --repo .
// Every <dir>/<domain>/tree.json under --trees is checked with the RULES.md beside it.
//
// Built on the tree-walker kit tool tree-tool.mjs (build, proofCheck, codeHashOf, parseSteps,
// bindCheck, receiptOf, requiredTier, TIERS). It adds the checks tree-tool check does not make:
//   1. stored hashes: every stored leaf, choice, component and invariant hash, meta.invariantsHash
//      and meta.root must equal the recomputed value (tree-tool check recomputes but does not compare);
//   2. stored codeHash on every leaf and invariant that records one must equal the live site files;
//   3. every STEPS-*.md walk record under --walks is bound to the tree that holds its leaves and
//      verified with the tree-tool verify rules (hash chain, LEAF binding, leafHash, codeHash,
//      receipt hash, receipt root); --strict also requires an issued PASS receipt and PASS leaves,
//      and rejects records labeled HISTORICAL-BINDING or LEGACY-WALK;
//   4. tier: a LEAF line may record "tier <unit|integration|e2e|live-walk>"; a tier below the
//      leaf's requiredTier (leaf.gate, default e2e) fails in --strict.
// A walk record whose leaves are in no checked tree fails.
//
// Exit code 0 = RESULT PASS, 1 = RESULT FAIL, 2 = bad usage.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitBoardBeat } from './emit-board-beat.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const toolCandidates = [
  resolve(here, 'tree-tool.mjs'),
  resolve(here, '../../grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs'),
];
const toolPath = toolCandidates.find((p) => existsSync(p));
if (!toolPath) {
  process.stderr.write('merkle-tree-check: tree-tool.mjs not found next to this script or in the tree-walker kit\n');
  process.exit(2);
}
const tool = await import(toolPath);

const argv = process.argv.slice(2);
const VALUE_FLAGS = ['--repo', '--trees', '--tree', '--walks', '--json'];
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (VALUE_FLAGS.includes(a)) { i++; continue; }
  if (a === '--strict' || a === '--help') continue;
  process.stderr.write(`merkle-tree-check: unknown argument ${a}\n`);
  process.exit(2);
}
if (argv.includes('--help')) {
  process.stdout.write('usage: merkle-tree-check.mjs [--strict] [--repo <dir>] [--trees <dir> | --tree <tree.json>] [--walks <dir>] [--json <out.json>]\n');
  process.exit(0);
}
const strict = argv.includes('--strict');
const repo = resolve(opt('--repo', process.cwd()));
const oneTree = opt('--tree', null);
const treesDir = opt('--trees', 'docs/merkle');
const walksDir = resolve(repo, opt('--walks', 'docs/merkle/walks'));
const jsonOut = opt('--json', null);

const clone = (o) => JSON.parse(JSON.stringify(o));
const leavesOf = (t) => (t.components ?? []).flatMap((c) => (c.choices ?? []).flatMap((x) => (x.leaves ?? []).map((l) => ({ c, x, l }))));
const sitesOf = (l) => [].concat(l.codeRef ? (Array.isArray(l.codeRef) ? l.codeRef : [l.codeRef]) : [], Array.isArray(l.sites) ? l.sites : (l.sites ? [l.sites] : []));
const rel = (p) => relative(repo, p) || p;

function findTrees() {
  if (oneTree) return [resolve(repo, oneTree)];
  const base = resolve(repo, treesDir);
  if (!existsSync(base)) return [];
  if (existsSync(join(base, 'tree.json'))) return [join(base, 'tree.json')];
  return readdirSync(base).sort().map((d) => join(base, d, 'tree.json')).filter((p) => existsSync(p));
}

function findWalks(d, out = []) {
  if (!existsSync(d)) return out;
  for (const e of readdirSync(d).sort()) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) findWalks(p, out);
    else if (/^STEPS-.*\.(md|txt)$/.test(e)) out.push(p);
  }
  return out;
}

const failures = [];
const report = [];
const trees = [];

// ---- trees ---------------------------------------------------------------------------------
for (const treePath of findTrees()) {
  const name = rel(treePath);
  const problems = { structure: [], stored: [], code: [], proof: [] };
  let raw;
  try {
    raw = JSON.parse(readFileSync(treePath, 'utf8'));
  } catch (e) {
    failures.push(`${name}: not valid JSON (${e.message})`);
    report.push(`Tree ${name}: not valid JSON`);
    continue;
  }
  if (!Array.isArray(raw.components)) {
    failures.push(`${name}: no components[]`);
    report.push(`Tree ${name}: no components[]`);
    continue;
  }
  const stored = clone(raw);
  const t = clone(raw);
  const issues = tool.build(t);
  problems.structure.push(...issues);
  const rulesPath = join(dirname(treePath), stored.meta?.rulesFile ?? 'RULES.md');
  const rulesText = existsSync(rulesPath) ? readFileSync(rulesPath, 'utf8') : undefined;
  problems.proof.push(...tool.proofCheck(clone(t), { repo, rulesText }));

  // 1. stored hashes must equal the recomputed hashes.
  const cmp = (what, a, b) => { if (a !== b) problems.stored.push(`${what}: stored hash ${a ?? 'none'}, computed ${b}`); };
  if (stored.meta?.root !== undefined || strict) cmp('root', stored.meta?.root, t.meta.root);
  if (stored.meta?.invariantsHash !== undefined) cmp('meta.invariantsHash', stored.meta.invariantsHash, t.meta.invariantsHash);
  (t.components ?? []).forEach((c, i) => {
    const sc = stored.components[i];
    if (sc.hash !== undefined) cmp(`component ${c.id}`, sc.hash, c.hash);
    (c.choices ?? []).forEach((x, j) => {
      const sx = sc.choices[j];
      if (sx.hash !== undefined) cmp(`choice ${x.id}`, sx.hash, x.hash);
      (x.leaves ?? []).forEach((l, k) => {
        const sl = sx.leaves[k];
        if (sl.hash !== undefined || strict) cmp(`leaf ${l.id}`, sl.hash, l.hash);
      });
    });
  });
  (t.invariants ?? []).forEach((inv, i) => {
    const si = stored.invariants[i];
    if (si?.hash !== undefined) cmp(`invariant ${inv.id}`, si.hash, inv.hash);
  });

  // 2. stored codeHash must equal the live site files.
  const liveCode = (what, item) => {
    if (item.codeHash === undefined) return;
    const live = tool.codeHashOf(repo, sitesOf(item));
    if (live !== undefined && item.codeHash !== live) problems.code.push(`${what}: stored codeHash ${item.codeHash}, live files ${live}`);
  };
  for (const { l } of leavesOf(stored)) liveCode(`leaf ${l.id}`, l);
  for (const inv of stored.invariants ?? []) liveCode(`invariant ${inv.id}`, inv);

  const leafCount = leavesOf(t).length;
  const broken = (t.invariants ?? []).filter((i) => i.status === 'broken').length;
  trees.push({ path: treePath, name, tree: t, stored, problems, leafCount });

  const all = [...problems.structure, ...problems.stored, ...problems.code, ...problems.proof];
  report.push(`Tree ${name}: root ${t.meta.root} | leaves ${leafCount}${Array.isArray(t.invariants) ? ` | invariants ${t.invariants.length} (${broken} broken)` : ''} | stored-hash drift ${problems.stored.length} | stale codeHash ${problems.code.length} | issues ${problems.structure.length + problems.proof.length}`);
  for (const p of problems.structure) report.push(`    structure: ${p}`);
  for (const p of problems.stored) report.push(`    stored: ${p}`);
  for (const p of problems.code) report.push(`    code: ${p}`);
  for (const p of problems.proof) report.push(`    proof: ${p}`);
  if (all.length) failures.push(`${name}: ${all.length} tree problem(s)`);
}
if (trees.length === 0 && failures.length === 0) failures.push(`no tree.json found under ${oneTree ?? treesDir}`);

// ---- walk records --------------------------------------------------------------------------
const walkFiles = findWalks(walksDir);
let issued = 0;
let historical = 0;
const tierRank = (x) => tool.TIERS.indexOf(x);
for (const f of walkFiles) {
  const name = rel(f);
  const body = readFileSync(f, 'utf8');
  const steps = tool.parseSteps(body);
  const problems = [];
  problems.push(...steps.errors);

  const ids = steps.leaves.map((lf) => lf.leaf_id || lf.id);
  const owner = trees.find((tr) => ids.length && ids.every((id) => leavesOf(tr.tree).some(({ l }) => l.id === id)));
  if (!owner) problems.push(`no checked tree holds every leaf this record names (${ids.join(', ') || 'none'})`);
  else problems.push(...tool.bindCheck(steps, clone(owner.tree), repo));

  // receipt hash and verdict consistency (the tree-tool verify rules).
  const allPass = steps.leaves.length > 0 && steps.leaves.every((l) => l.result === 'PASS');
  if (steps.leaves.length === 0) problems.push('no LEAF line tying it to a leaf');
  if (!steps.receipt && !problems.includes('no RECEIPT line to bind to the tree')) problems.push('no RECEIPT line');
  if (steps.receipt) {
    if (allPass && steps.receipt.verdict !== 'PASS') problems.push('every leaf passed but the receipt is not issued');
    if (!allPass && steps.receipt.verdict === 'PASS') problems.push('a receipt cannot be issued while a leaf is not PASS');
    if (steps.receipt.verdict === 'PASS' && steps.receipt.hash !== tool.receiptOf(steps.leaves)) problems.push(`receipt ${steps.receipt.hash} but the leaf hashes give ${tool.receiptOf(steps.leaves)}`);
  }

  const strictProblems = [];
  if (strict) {
    if (!steps.receipt || steps.receipt.verdict !== 'PASS') strictProblems.push('strict: receipt is not issued');
    if (steps.leaves.length === 0) strictProblems.push('strict: no leaf recorded');
    for (const lf of steps.leaves) if (lf.result !== 'PASS') strictProblems.push(`strict: leaf ${lf.id} is not proof of the current build (${lf.result})`);
    for (const line of body.split('\n')) {
      const m = /^(HISTORICAL-BINDING|LEGACY-WALK)\b/.exec(line);
      if (m) strictProblems.push(`strict: labeled ${m[1]}, which marks the record as history, not proof of the current build`);
    }
    // 4. tier recorded on a LEAF line must meet the leaf's required tier.
    if (owner) {
      const byId = new Map(leavesOf(owner.tree).map(({ l }) => [l.id, l]));
      for (const line of body.split('\n')) {
        if (!line.startsWith('LEAF ')) continue;
        const parts = line.split(' | ');
        const tierPart = parts.find((p) => p.startsWith('tier '));
        if (!tierPart) continue;
        const tier = tierPart.slice(5).trim();
        const id = parts[0].slice(5).trim();
        const leaf = byId.get(id);
        if (tierRank(tier) < 0) { strictProblems.push(`strict: leaf ${id} records unknown tier ${tier} (one of ${tool.TIERS.join(', ')})`); continue; }
        if (!leaf) continue;
        const need = tool.requiredTier(leaf);
        if (tierRank(tier) < tierRank(need)) strictProblems.push(`strict: leaf ${id} receipt tier ${tier} is below the tier the leaf requires ${need}`);
      }
    }
  }
  problems.push(...strictProblems);
  const isHistorical = strictProblems.length > 0;
  if (isHistorical) historical++;
  else if (steps.receipt?.verdict === 'PASS' && problems.length === 0) issued++;
  report.push(`Walk ${name}: nodes ${steps.nodes.length} | leaves ${steps.leaves.length} | receipt ${steps.receipt ? steps.receipt.verdict : 'none'}${owner ? ` | bound to ${owner.name}` : ''} | ${problems.length ? problems.length + ' problem(s)' : 'ok'}`);
  for (const p of problems) report.push(`    walk: ${p}`);
  if (problems.length) failures.push(`${name}: ${problems.length} walk problem(s)`);
}

// ---- result --------------------------------------------------------------------------------
const result = failures.length ? 'FAIL' : 'PASS';
const out = [`Merkle tree check${strict ? ' --strict' : ''}: ${trees.length} tree(s), ${walkFiles.length} walk record(s)`, ...report];
if (strict) out.push(`  issued PASS receipts: ${issued}; historical or unissued walk records: ${historical}`);
for (const p of failures) out.push(`  ${strict ? 'strict ' : ''}FAIL: ${p}`);
out.push(`RESULT ${result}`);
process.stdout.write(out.join('\n') + '\n');
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ trees: trees.map((t) => ({ tree: t.name, root: t.tree.meta.root, problems: t.problems })), walks: walkFiles.map(rel), failures, result }, null, 2) + '\n');
await emitBoardBeat({ gate: 'merkle', status: result === 'PASS' ? 'pass' : 'fail' }).catch(() => {});
process.exit(result === 'PASS' ? 0 : 1);
