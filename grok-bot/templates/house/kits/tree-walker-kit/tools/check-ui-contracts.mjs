#!/usr/bin/env node
// check-ui-contracts.mjs: Overlay 2 (UI/UX) + Overlay 3 (error, warning & live-contract) gates (#1465).
// Node 18+, no dependencies.
//
//   node check-ui-contracts.mjs [--root <dir>] [--config scripts/ui-contracts.json]
//
// Config (scripts/ui-contracts.json); every section is optional:
//   {
//     "stateOwners":   [ { "flag": "reviewFlag", "roots": ["src/components", "src/hooks"] } ],
//     "jsxGates":      [ { "roots": ["src/components"], "forbidden": ["recipientFlag"], "predicate": "getReviewRowActions" } ],
//     "contracts":     [ { "module": "src/lib/external-api-contracts.ts" } ],
//     "contradictions":[ { "id": "dead-field-write", "pattern": "<regex>", "roots": ["src"] } ],
//     "warningBanner": { "marker": "data-warning-banner", "slotAttr": "data-warning-slot", "allowedSlot": "footer", "roots": ["src/components"] },
//     "brandLeaks":    { "roots": ["src/components"], "patterns": ["<internal brand>"] }
//   }
//
// Overlay 2:
//   - STATE OWNERS: at most one file may declare local useState for each guarded shared flag.
//   - JSX GATE: a .tsx component may not branch in JSX on a forbidden row field directly; it must
//     render from a pure truth-table / transition predicate.
// Overlay 3:
//   - CONTRACT NOT LEAF: the external API contract module has zero runtime imports.
//   - CONTRADICTION: no source file keeps a handler branch that a live probe disproved.
//   - WARNING BANNER: at most one banner, rendered only in the allowed slot.
//   - BRAND LEAK: no internal brand strings in user-facing components.
// Comments are ignored. Prints RESULT PASS (exit 0) or RESULT FAIL (exit 1).
import fs from 'node:fs';
import path from 'node:path';
import { stripComments, walkSourceFiles } from './check-layer-dag.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const root = path.resolve(opt('--root', process.cwd()));
const configPath = path.resolve(root, opt('--config', 'scripts/ui-contracts.json'));
const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};

const escapeRe = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

// Files under the given roots (relative to root), comments stripped.
function sources(roots = ['src'], filter = () => true) {
  const out = [];
  for (const r of roots) {
    const files = [];
    walkSourceFiles(path.resolve(root, r), root, files, false);
    for (const rel of files) {
      if (!filter(rel)) continue;
      out.push({ rel, src: stripComments(fs.readFileSync(path.resolve(root, rel), 'utf8')) });
    }
  }
  return [...new Map(out.map((f) => [f.rel, f])).values()].sort((a, b) => a.rel.localeCompare(b.rel));
}

const failures = [];
const summary = [];

// Overlay 2: <= 1 useState owner per shared flag.
for (const rule of config.stateOwners ?? []) {
  const flag = escapeRe(rule.flag);
  const decl = new RegExp('(?:const|let|var)\\s*\\[\\s*' + flag + '\\s*,[^\\]]*\\]\\s*=\\s*(?:React\\.)?useState\\b');
  const owners = sources(rule.roots ?? ['src/components', 'src/hooks']).filter((f) => decl.test(f.src)).map((f) => f.rel);
  summary.push('stateOwners[' + rule.flag + ']=' + owners.length);
  if (owners.length > 1) failures.push('STATE OWNERS: ' + rule.flag + ' has ' + owners.length + ' useState owners (max 1): ' + owners.join(', '));
}

// Overlay 2: static JSX-gate ban.
for (const rule of config.jsxGates ?? []) {
  const fields = (rule.forbidden ?? []).map(escapeRe).join('|');
  if (!fields) continue;
  const field = new RegExp('\\b(?:' + fields + ')\\b');
  let hits = 0;
  for (const f of sources(rule.roots ?? ['src/components'], (rel) => rel.endsWith('.tsx') || rel.endsWith('.jsx'))) {
    // JSX expression containers: {...}. Flag any container that reads a forbidden field.
    for (const m of f.src.matchAll(/\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) {
      const expr = m[1];
      const hit = expr.match(field);
      if (!hit) continue;
      hits++;
      failures.push('JSX GATE: ' + f.rel + ' branches in JSX on ' + hit[0] + '; use the pure predicate ' + (rule.predicate ?? 'truth table') + '() instead');
    }
  }
  summary.push('jsxGates=' + hits);
}

// Overlay 3: contract modules must be leaves (zero runtime imports).
for (const rule of config.contracts ?? []) {
  const p = path.resolve(root, rule.module);
  if (!fs.existsSync(p)) {
    failures.push('CONTRACT MISSING: ' + rule.module);
    continue;
  }
  const src = stripComments(fs.readFileSync(p, 'utf8'));
  const specs = [];
  for (const m of src.matchAll(/(?:^|[;\n])\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g)) if (!m[1]) specs.push(m[2]);
  for (const m of src.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
  for (const m of src.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
  for (const s of specs) failures.push('CONTRACT NOT LEAF: ' + rule.module + ' imports ' + s);
  summary.push('contract[' + rule.module + '].imports=' + specs.length);
}

// Overlay 3: contradiction / dead-branch scan.
for (const rule of config.contradictions ?? []) {
  const re = new RegExp(rule.pattern);
  let hits = 0;
  for (const f of sources(rule.roots ?? ['src'])) {
    if (!re.test(f.src)) continue;
    hits++;
    failures.push('CONTRADICTION ' + rule.id + ': ' + f.rel + ' keeps a branch the live contract disproved');
  }
  summary.push('contradictions[' + rule.id + ']=' + hits);
}

// Overlay 3: single warning-banner slot.
if (config.warningBanner) {
  const b = config.warningBanner;
  const marker = new RegExp('\\b' + escapeRe(b.marker) + '\\b', 'g');
  const slot = b.slotAttr ? new RegExp("\\b" + escapeRe(b.slotAttr) + "\\s*=\\s*[\"']([^\"']+)[\"']") : null;
  const banners = [];
  for (const f of sources(b.roots ?? ['src/components'])) {
    for (const m of f.src.matchAll(marker)) {
      // Read the enclosing tag to find its slot.
      const start = f.src.lastIndexOf('<', m.index);
      const end = f.src.indexOf('>', m.index);
      const tag = f.src.slice(Math.max(start, 0), end < 0 ? undefined : end);
      const s = slot ? tag.match(slot) : null;
      banners.push({ rel: f.rel, slot: s ? s[1] : null });
    }
  }
  summary.push('warningBanners=' + banners.length);
  if (banners.length > 1) failures.push('WARNING BANNER: ' + banners.length + ' banners rendered (max 1): ' + banners.map((x) => x.rel + '@' + (x.slot ?? 'none')).join(', '));
  for (const x of banners) {
    if (b.allowedSlot && x.slot !== b.allowedSlot) failures.push('WARNING BANNER: ' + x.rel + ' renders the banner in slot ' + (x.slot ?? 'none') + ', allowed slot is ' + b.allowedSlot);
  }
}

// Overlay 3: internal brand-leak scan.
if (config.brandLeaks) {
  const pats = (config.brandLeaks.patterns ?? []).map((p) => new RegExp(p, 'i'));
  let hits = 0;
  for (const f of sources(config.brandLeaks.roots ?? ['src/components'])) {
    for (const re of pats) {
      if (!re.test(f.src)) continue;
      hits++;
      failures.push('BRAND LEAK: ' + f.rel + ' contains an internal brand string matching ' + re.source);
    }
  }
  summary.push('brandLeaks=' + hits);
}

const lines = ['UI_CONTRACTS_CHECK: config=' + (fs.existsSync(configPath) ? path.relative(root, configPath) : 'none') + (summary.length ? ' ' + summary.join(' ') : '')];
for (const f of failures) lines.push('  FAIL: ' + f);
lines.push('RESULT ' + (failures.length ? 'FAIL' : 'PASS'));
process.stdout.write(lines.join('\n') + '\n');
process.exit(failures.length ? 1 : 0);
