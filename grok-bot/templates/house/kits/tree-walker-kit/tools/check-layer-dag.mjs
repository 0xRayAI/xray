#!/usr/bin/env node
// check-layer-dag.mjs: Overlay 1 repo-wide one-way layer DAG + circular-import ratchet (#1464).
// Node 18+, no dependencies.
//
//   node check-layer-dag.mjs [--root <dir>] [--src <dir>] [--allowlist <file>] [--layers <file>]
//                            [--write-baseline] [--prune-baseline]
//
// Layers (low -> high) default to: types (0) -> lib (1) -> stores (2) -> hooks (3) -> components (4).
// A file's layer is the first path segment under --src (default src). A repo whose folders differ
// maps them with --layers <json>: { "src/utils": "lib", "src/ui": "components" } (path prefix -> layer).
// Files outside every layer are still checked for cycles.
// Core subsystem layers (inference, governance, autonomous-engine) share the components rank;
// host adapters sit above them (adapters: 5). Unknown layer names fail closed.
//
// Static relative imports and re-exports count; "import type" / "export type" do not.
// Fails (exit 1) on any upward layer import or static cycle not listed in the allowlist
// (default scripts/layer-dag-allowlist.json). --write-baseline records the current debt and its
// high-water counts. --prune-baseline drops allowlist entries that no longer occur and lowers the
// high-water counts (monotonic burn-down).
import fs from 'node:fs';
import path from 'node:path';
import { emitBoardBeat } from './emit-board-beat.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const root = path.resolve(opt('--root', process.cwd()));
const srcName = opt('--src', 'src');
const SRC_ROOT = path.resolve(root, srcName);
const ALLOWLIST_PATH = path.resolve(root, opt('--allowlist', 'scripts/layer-dag-allowlist.json'));
const layersFile = opt('--layers', 'scripts/layer-dag-layers.json');
const LAYERS_PATH = path.resolve(root, layersFile);

export const LAYER_RANK = {
  types: 0, lib: 1, stores: 2, hooks: 3,
  // The three core subsystems are peers: they share one rank and may call each other.
  inference: 4, governance: 4, 'autonomous-engine': 4,
  components: 4,
  adapters: 5,
};
const layerMap = fs.existsSync(LAYERS_PATH) ? JSON.parse(fs.readFileSync(LAYERS_PATH, 'utf8')) : {};
if (!layerMap || typeof layerMap !== 'object' || Array.isArray(layerMap)) {
  throw new Error('Invalid layer map: ' + LAYERS_PATH);
}
for (const [prefix, layer] of Object.entries(layerMap)) {
  if (typeof layer !== 'string' || !Object.prototype.hasOwnProperty.call(LAYER_RANK, layer)) {
    throw new Error('Unknown layer for ' + prefix + ': ' + String(layer));
  }
}
const EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

// Static import / re-export of a relative specifier. Group 1 is "type" for type-only statements.
const STATIC_IMPORT_RE = /(?:^|[;\n])\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

export function stripComments(src) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; out += ' '; continue; }
    out += c;
    i++;
  }
  return out;
}

const relOf = (file) => path.relative(root, file).split(path.sep).join('/');

function layerOf(rel) {
  let best = null;
  for (const [prefix, layer] of Object.entries(layerMap)) {
    const p = prefix.replace(/\/+$/, '');
    if ((rel === p || rel.startsWith(p + '/')) && (!best || p.length > best[0].length)) best = [p, layer];
  }
  if (best) return Object.prototype.hasOwnProperty.call(LAYER_RANK, best[1]) ? best[1] : null;
  const parts = rel.split('/');
  const seg = parts[0] === srcName ? parts[1] : null;
  return seg && Object.prototype.hasOwnProperty.call(LAYER_RANK, seg) ? seg : null;
}

function resolveRel(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const cands = [base];
  const jsToTs = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts', '.ts'], '.cjs': ['.cts', '.ts'], '.jsx': ['.tsx'] };
  for (const [js, tss] of Object.entries(jsToTs)) if (base.endsWith(js)) for (const t of tss) cands.push(base.slice(0, -js.length) + t);
  for (const e of EXTS) cands.push(base + e);
  for (const e of EXTS) cands.push(path.join(base, 'index' + e));
  for (const cand of cands) if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  return null;
}

// Shared source-file walk for the kit tools: absolute paths of non-test source files under dir.
export function walkSourceFiles(dir, root, out, absolute = true) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === '__tests__' || ent.name === 'node_modules' || ent.name === 'dist') continue;
      walkSourceFiles(full, root, out, absolute);
      continue;
    }
    if (!/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(ent.name) || /\.(test|spec)\./.test(ent.name) || ent.name.endsWith('.d.ts')) continue;
    out.push(absolute ? full : path.relative(root, full).split(path.sep).join('/'));
  }
  return out;
}

export function scanDag({ srcRoot = SRC_ROOT } = {}) {
  const files = walkSourceFiles(srcRoot, root, []);

  const edges = new Map();
  const upwardViolations = [];
  for (const file of files) {
    const fromRel = relOf(file);
    const fromLayer = layerOf(fromRel);
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    const deps = [];
    const specs = [];
    let m;
    STATIC_IMPORT_RE.lastIndex = 0;
    while ((m = STATIC_IMPORT_RE.exec(src)) !== null) specs.push({ spec: m[2], typeOnly: Boolean(m[1]) });
    DYNAMIC_IMPORT_RE.lastIndex = 0;
    while ((m = DYNAMIC_IMPORT_RE.exec(src)) !== null) specs.push({ spec: m[1], typeOnly: false, dynamic: true });
    for (const { spec, typeOnly } of specs) {
      const next = resolveRel(file, spec);
      if (!next) continue;
      const toRel = relOf(next);
      if (toRel === fromRel) continue;
      if (!deps.includes(toRel)) deps.push(toRel);
      if (typeOnly) continue;
      const toLayer = layerOf(toRel);
      if (fromLayer && toLayer && LAYER_RANK[fromLayer] < LAYER_RANK[toLayer]) {
        const v = `${fromRel} -> ${toRel} (${fromLayer} -> ${toLayer})`;
        if (!upwardViolations.includes(v)) upwardViolations.push(v);
      }
    }
    edges.set(fromRel, deps);
  }

  // Tarjan strongly connected components: every file in a component of 2+ files (or a self-loop)
  // is in a cycle. The cycle is named by its sorted members, so it stays stable across edits.
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  const strong = (v) => {
    idx.set(v, index); low.set(v, index); index++;
    stack.push(v); onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!edges.has(w)) continue;
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || (edges.get(v) ?? []).includes(v)) cycles.push([...comp.sort(), comp.sort()[0]].join(' -> '));
    }
  };
  for (const v of [...edges.keys()].sort()) if (!idx.has(v)) strong(v);

  return { files: files.length, upwardViolations: upwardViolations.sort(), cycles: cycles.sort() };
}

export function readAllowlist(p = ALLOWLIST_PATH) {
  if (!fs.existsSync(p)) return { upwardViolations: [], cycles: [], highWater: { upwardViolations: 0, cycles: 0 } };
  const a = JSON.parse(fs.readFileSync(p, 'utf8'));
  return { ...a, upwardViolations: a.upwardViolations ?? [], cycles: a.cycles ?? [] };
}

export function writeAllowlist(a, p = ALLOWLIST_PATH) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const out = {
    upwardViolations: [...a.upwardViolations].sort(),
    cycles: [...a.cycles].sort(),
    highWater: a.highWater ?? { upwardViolations: a.upwardViolations.length, cycles: a.cycles.length },
  };
  fs.writeFileSync(p, JSON.stringify(out, null, 2) + '\n');
}

function main() {
  const cur = scanDag();
  if (argv.includes('--write-baseline')) {
    writeAllowlist({ upwardViolations: cur.upwardViolations, cycles: cur.cycles, highWater: { upwardViolations: cur.upwardViolations.length, cycles: cur.cycles.length } });
    process.stdout.write(`LAYER_DAG_BASELINE_WRITTEN: files=${cur.files} upward=${cur.upwardViolations.length} cycles=${cur.cycles.length}\n`);
    return 0;
  }
  const baseline = readAllowlist();
  if (argv.includes('--prune-baseline')) {
    const up = baseline.upwardViolations.filter((v) => cur.upwardViolations.includes(v));
    const cy = baseline.cycles.filter((c) => cur.cycles.includes(c));
    const drained = (baseline.upwardViolations.length - up.length) + (baseline.cycles.length - cy.length);
    // Refuse to prune while the ratchet fails: new debt outside the allowlist, or BASELINE GREW.
    const hw = baseline.highWater;
    const refusals = [];
    if (hw) {
      for (const k of ['upwardViolations', 'cycles']) {
        if (Number.isFinite(hw[k]) && baseline[k].length > hw[k]) refusals.push('BASELINE GREW: layer-dag allowlist ' + k + ' has ' + baseline[k].length + ' entries, high-water is ' + hw[k]);
      }
    }
    const allowedUp = new Set(baseline.upwardViolations);
    const allowedCyc = new Set(baseline.cycles);
    for (const v of cur.upwardViolations.filter((x) => !allowedUp.has(x))) refusals.push('NEW UPWARD IMPORT: ' + v);
    for (const c of cur.cycles.filter((x) => !allowedCyc.has(x))) refusals.push('NEW CIRCULAR IMPORT: ' + c);
    if (refusals.length > 0) {
      for (const f of refusals) process.stderr.write(f + '\n');
      process.stderr.write('LAYER_DAG_BASELINE_PRUNE_REFUSED: new debt or BASELINE GREW\n');
      return 1;
    }
    // The high-water count only ever moves down.
    const lower = (prev, remaining) => (Number.isFinite(prev) ? Math.min(prev, remaining) : remaining);
    writeAllowlist({
      upwardViolations: up,
      cycles: cy,
      highWater: { upwardViolations: lower(hw ? hw.upwardViolations : undefined, up.length), cycles: lower(hw ? hw.cycles : undefined, cy.length) },
    });
    process.stdout.write(`LAYER_DAG_BASELINE_PRUNED: drained=${drained} upward=${up.length} cycles=${cy.length}\n`);
    return 0;
  }
  const allowedUp = new Set(baseline.upwardViolations);
  const allowedCyc = new Set(baseline.cycles);
  const newUp = cur.upwardViolations.filter((v) => !allowedUp.has(v));
  const newCyc = cur.cycles.filter((c) => !allowedCyc.has(c));
  process.stdout.write(`LAYER_DAG_CHECK: files=${cur.files} upward=${cur.upwardViolations.length} (new=${newUp.length}) cycles=${cur.cycles.length} (new=${newCyc.length})\n`);
  if (newUp.length > 0 || newCyc.length > 0) {
    for (const v of newUp) process.stderr.write(`NEW UPWARD IMPORT: ${v}\n`);
    for (const c of newCyc) process.stderr.write(`NEW CIRCULAR IMPORT: ${c}\n`);
    return 1;
  }
  return 0;
}

// Run as a CLI when executed directly or through the thin repo wrapper of the same name.
const invoked = Boolean(process.argv[1]) && path.basename(process.argv[1]) === 'check-layer-dag.mjs';
if (invoked) {
  const code = main();
  emitBoardBeat({ gate: 'dag', status: code === 0 ? 'pass' : 'fail' }).catch(() => {}).finally(() => process.exit(code));
}
