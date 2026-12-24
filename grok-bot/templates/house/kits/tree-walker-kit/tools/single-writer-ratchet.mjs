#!/usr/bin/env node
// single-writer-ratchet.mjs: Overlay 1 reusable client + server single-writer ratchet (#1464).
// Node 18+, no dependencies.
//
//   node single-writer-ratchet.mjs [--root <dir>] [--config scripts/single-writer-boundaries.json]
//
// A boundary names one guarded store/state write (a regex for the write call), the owner file(s)
// allowed to make it, and an optional allowlist of legacy extra writers. Any other source file
// under the boundary roots that matches the write regex, outside comments, is a violation.
//
// Config shape:
//   { "boundaries": [ { "name": "...", "roots": ["src"], "write": "<regex>",
//                       "owners": ["src/..."], "allowlist": [], "highWater": 0 } ] }
// Tests import { checkSingleWriters } from this file.
import fs from 'node:fs';
import path from 'node:path';

const EXTS = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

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

function walk(dir, root, out) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === '__tests__' || ent.name === 'node_modules' || ent.name === 'dist') continue;
      walk(full, root, out);
      continue;
    }
    if (!EXTS.test(ent.name) || /\.(test|spec)\./.test(ent.name) || ent.name.endsWith('.d.ts')) continue;
    out.push(path.relative(root, full).split(path.sep).join('/'));
  }
}

export function checkSingleWriters({ repo = process.cwd(), boundaries = [] } = {}) {
  const violations = [];
  const writers = {};
  for (const b of boundaries) {
    const re = new RegExp(b.write, 's');
    const owners = new Set(b.owners ?? []);
    const allowed = new Set(b.allowlist ?? []);
    const files = [];
    for (const r of b.roots ?? ['src']) walk(path.resolve(repo, r), repo, files);
    const hits = [];
    for (const rel of [...new Set(files)].sort()) {
      const src = stripComments(fs.readFileSync(path.resolve(repo, rel), 'utf8'));
      if (!re.test(src)) continue;
      hits.push(rel);
      if (owners.has(rel) || allowed.has(rel)) continue;
      violations.push(`${b.name}: ${rel} writes a boundary owned by ${[...owners].join(', ')}`);
    }
    writers[b.name] = hits;
  }
  return { ok: violations.length === 0, violations, writers };
}

function main() {
  const argv = process.argv.slice(2);
  const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
  const repo = path.resolve(opt('--root', process.cwd()));
  const cfg = path.resolve(repo, opt('--config', 'scripts/single-writer-boundaries.json'));
  if (!fs.existsSync(cfg)) {
    process.stderr.write(`single-writer-ratchet: config ${cfg} not found\n`);
    return 2;
  }
  const res = checkSingleWriters({ repo, boundaries: JSON.parse(fs.readFileSync(cfg, 'utf8')).boundaries ?? [] });
  const lines = [`SINGLE_WRITER_CHECK: boundaries=${Object.keys(res.writers).length} violations=${res.violations.length}`];
  for (const [name, hits] of Object.entries(res.writers)) lines.push(`  ${name}: writers ${hits.join(', ') || 'none'}`);
  for (const v of res.violations) lines.push(`  VIOLATION: ${v}`);
  lines.push(`RESULT ${res.ok ? 'PASS' : 'FAIL'}`);
  process.stdout.write(lines.join('\n') + '\n');
  return res.ok ? 0 : 1;
}

// Run as a CLI when executed directly or through the thin repo wrapper of the same name.
const invoked = Boolean(process.argv[1]) && path.basename(process.argv[1]) === 'single-writer-ratchet.mjs';
if (invoked) process.exit(main());
